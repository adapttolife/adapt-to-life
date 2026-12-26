// The athlete portal the way the crew uses it, in the engines behind Chrome and
// Safari. How to run it: browser/playwright.config.mjs.
import { readFileSync } from "node:fs";
import { expect, test as base } from "playwright/test";
import { membersSql, removeSql, voiceProblems } from "../scripts/lib/crew-pack.mjs";
import { LIMITS } from "../src/crew.js";
import { addPost, COVER, sha256, startPortal, VIDEO } from "./crew-portal.mjs";

const DEPLOYED = process.env.CREW_URL?.replace(/\/+$/, "");
const VIDEOS = "https://videos.adapttolife.org";
const TURNSTILE = "https://challenges.cloudflare.com/turnstile/v0/api.js";

// Runs in the page first: notes what moves and what is copied, and stands in
// for the save menu that a headless Safari does not have. Like the real one, it
// only opens from a fresh tap.
function watch(apple) {
  const seen = (window.seen = { moved: null, copied: null, saved: [], refuse: null });
  if (PerformanceObserver.supportedEntryTypes.includes("layout-shift")) {
    seen.moved = [];
    new PerformanceObserver((list) => {
      for (const shift of list.getEntries())
        for (const { node, previousRect: from, currentRect: to } of shift.sources)
          seen.moved.push(
            `${node?.id || node?.className || node?.nodeName} from ${from.y} to ${to.y}`,
          );
    }).observe({ type: "layout-shift", buffered: true });
  }
  const write = navigator.clipboard.writeText.bind(navigator.clipboard);
  navigator.clipboard.writeText = (text) =>
    write(text).then(() => {
      seen.copied = text;
    });
  if (!apple) return;
  const set = (name, value) =>
    Object.defineProperty(navigator, name, { value, configurable: true });
  if (apple === "iPad") {
    set("platform", "MacIntel");
    set("maxTouchPoints", 5);
  }
  set("canShare", ({ files }) => files?.length === 1);
  set("share", async ({ files: [file] }) => {
    const refuse =
      seen.refuse || (navigator.userActivation.isActive ? "" : "NotAllowedError");
    seen.refuse = null;
    if (refuse) throw new DOMException("", refuse);
    const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    const hex = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0"));
    seen.saved.push({ name: file.name, type: file.type, sha256: hex.join("") });
  });
}

// Stands in for Cloudflare's bot check, and like it gives a new token on reset.
const BOT_CHECK = `(() => {
  const give = () => setTimeout(() => {
    for (const box of document.querySelectorAll(".cf-turnstile"))
      box.innerHTML = '<div><input type="hidden" name="cf-turnstile-response" value="pass' + Math.random() + '"></div>';
  }, 150);
  window.turnstile = { reset() { document.querySelector(".cf-turnstile").innerHTML = ""; give(); } };
  give();
})()`;

const test = base.extend({
  apple: ["", { option: true }], // "iPhone" or "iPad": saves to Photos
  portal: async ({}, use) => {
    if (DEPLOYED) return use({ url: DEPLOYED });
    const portal = await startPortal();
    await use(portal);
    await portal.close();
  },
  baseURL: async ({ portal }, use) => use(portal.url),
  context: async ({ context, portal, apple, browserName }, use) => {
    await context.addInitScript(watch, apple);
    if (browserName === "chromium")
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    if (DEPLOYED) return use(context);
    const strays = [];
    await context.route(
      (url) => url.origin !== portal.url,
      (route) => {
        const url = route.request().url();
        if (/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(url))
          return route.continue();
        strays.push(url);
        return route.abort();
      },
    );
    await context.route(`${TURNSTILE}*`, (route) =>
      route.fulfill({ contentType: "text/javascript", body: BOT_CHECK }),
    );
    await context.route(`${VIDEOS}/**`, (route) => {
      const { pathname } = new URL(route.request().url());
      const [contentType, body] = pathname.startsWith("/v/")
        ? ["video/mp4", VIDEO]
        : pathname.startsWith("/poster/")
          ? ["image/png", COVER]
          : ["text/html", "<title>The video site</title>"];
      const headers = { "Access-Control-Allow-Origin": "*" };
      return route.fulfill({ contentType, body, headers });
    });
    await use(context);
    expect(strays, "nothing else is asked for").toEqual([]);
  },
  // Script errors, and any request to our own site that failed.
  faults: async ({ page, portal }, use) => {
    const faults = [];
    page.on("pageerror", (err) => faults.push(err.message));
    page.on("response", (res) => {
      if (res.status() >= 400 && res.url().startsWith(portal.url))
        faults.push(`${res.status()} ${res.url()}`);
    });
    await use(faults);
  },
});

const title = (page) => page.getByRole("heading", { level: 1 });
const button = (where, name) => where.getByRole("button", { name });
const moved = (page) => page.evaluate(() => window.seen.moved || []);
const sql = (portal, text, ...args) => portal.db.sql.prepare(text).run(...args);

async function submitEmail(page, email) {
  await page.getByLabel("Your email").fill(email);
  await button(page, "Continue").click();
}
async function signIn(page, email = "sam@example.com") {
  await page.goto("/crew");
  await submitEmail(page, email);
  await expect(title(page)).toHaveText(/^Hi, /);
}

// What has to be true of every state, on every screen.
async function looksRight(page) {
  const { words, ...found } = await page.evaluate(() => {
    const root = document.documentElement;
    const footer = document.querySelector(".cr-foot").getBoundingClientRect();
    // One rectangle for each line a link wraps onto.
    const controls = [...document.querySelectorAll("a[href], button, input")]
      .filter((el) => el.tabIndex >= 0 && el.checkVisibility())
      .flatMap((el) =>
        [...el.getClientRects()].map(({ width, height, left, right }) => ({
          name: el.textContent.trim() || el.name,
          size: [width, height].map(Math.round),
          left,
          right,
        })),
      );
    const color = (el) => getComputedStyle(el).backgroundColor;
    return {
      sideways: root.scrollWidth - root.clientWidth,
      hardToTap: controls.filter(({ size }) => Math.min(...size) < 44),
      cutOff: controls.filter((c) => c.left < 0 || c.right > innerWidth),
      underTheFooter: Math.max(0, Math.round(innerHeight - footer.bottom)),
      onePageColor: color(root) === color(document.body),
      broken: [...document.images].filter((i) => i.complete && !i.naturalWidth).length,
      words: [
        document.title,
        document.body.innerText,
        ...[...document.querySelectorAll("[placeholder]")].map((el) => el.placeholder),
      ].join("\n"),
    };
  });
  expect.soft(found).toEqual({
    sideways: 0,
    hardToTap: [],
    cutOff: [],
    underTheFooter: 0,
    onePageColor: true,
    broken: 0,
  });
  expect.soft(voiceProblems(words)).toEqual([]);
}

// Save a video or a cover the way this device does, and return what it kept.
async function save(page, card, what, apple) {
  const first = button(card, new RegExp(`^Save ${what}`));
  let file;
  if (apple) {
    await first.click();
    const toPhotos = button(card, `Save ${what} to Photos`);
    await expect(toPhotos).toBeVisible({ timeout: 60_000 });
    const menu = what === "video" ? "Save Video" : "Save Image";
    await expect(
      card.getByText(`Ready. Tap Save ${what} to Photos, then ${menu} in the menu.`),
    ).toBeVisible();
    await toPhotos.click();
    await expect(
      card.getByText(`Done. The ${what} should be in your Photos.`),
    ).toBeVisible();
    file = await page.evaluate(() => window.seen.saved.at(-1));
  } else {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      first.click(),
    ]);
    file = {
      name: download.suggestedFilename(),
      sha256: sha256(readFileSync(await download.path())),
    };
    await expect(card.getByText(`The ${what} is in your downloads.`)).toBeVisible();
  }
  await expect(button(card, `Save ${what} again`)).toBeEnabled();
  return file;
}
async function original(url) {
  if (!DEPLOYED) return sha256(url.includes("/v/") ? VIDEO : COVER);
  return sha256(Buffer.from(await (await fetch(url)).arrayBuffer()));
}

test(
  "the whole visit: sign in, save, copy, send clips, come back, sign out",
  { tag: ["@every", "@deployed"] },
  async ({ page, context, faults, apple }) => {
    await test.step("the sign in page", async () => {
      await page.goto("/crew");
      await expect(title(page)).toHaveText("Athlete portal");
      await expect(page.locator("meta[name=robots]")).toHaveAttribute(
        "content",
        "noindex, nofollow",
      );
      await page.waitForFunction(
        () => document.querySelector("[name=cf-turnstile-response]")?.value,
      );
      await page.waitForTimeout(300);
      expect.soft(await moved(page), "nothing moves as it loads").toEqual([]);
      await looksRight(page);
    });

    const cookie = await test.step("signing in", async () => {
      // Typed on a phone: a capital, a stray space, then Go on the keyboard.
      await page.getByLabel("Your email").fill("Sam@Example.com ");
      await page.keyboard.press("Enter");
      await expect(title(page)).toHaveText("Hi, Sam.");
      await expect(title(page)).toBeFocused();
      await expect(title(page)).toHaveCSS("outline-style", "none");
      expect(await page.evaluate(() => scrollY)).toBe(0);
      const found = (await context.cookies()).find((c) => c.name === "__Host-atl_crew");
      expect(found).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax" });
      const days = (found.expires - Date.now() / 1000) / 86_400;
      expect(Math.round(days)).toBe(90);
      return found;
    });

    const me = await (await page.request.get("/api/crew/me")).json();
    const [pack] = me.packs;
    const card = page.getByRole("article", { name: pack.title });

    await test.step("what is ready to post", async () => {
      await expect(page.getByRole("article")).toHaveCount(me.packs.length);
      for (const { caption } of me.packs)
        await expect(page.getByText(caption, { exact: true })).toBeVisible();
      await expect(card.getByText("Invite @adapt_to_life_org")).toBeVisible();
      await expect(card.getByText(pack.location_tip)).toBeVisible();
      await expect(card.getByRole("link", { name: "Watch it first" })).toHaveAttribute(
        "href",
        `${VIDEOS}/watch/${pack.slug}`,
      );
      for (const update of me.updates)
        await expect(
          page.getByRole("link", { name: update.link_label }),
        ).toHaveAttribute("href", update.link);
      await looksRight(page);
    });

    await test.step("saving the video and its cover", async () => {
      expect(await save(page, card, "video", apple)).toMatchObject({
        name: `${pack.slug}.mp4`,
        sha256: await original(`${VIDEOS}/v/${pack.slug}.mp4`),
      });
      expect(await save(page, card, "cover", apple)).toMatchObject({
        name: `${pack.slug}-cover.jpg`,
        sha256: await original(pack.cover_url),
      });
    });

    await test.step("copying the caption", async () => {
      await button(card, "Copy caption").click();
      await expect(button(card, "Copied")).toBeVisible();
      expect(await page.evaluate(() => window.seen.copied)).toBe(pack.caption);
      await expect(button(card, "Copy caption")).toBeVisible();
    });

    await test.step("sending clips", async () => {
      const links = [
        page.getByRole("link", { name: "Send us your clips" }), // no scrolling
        page.getByRole("link", { name: "Send clips" }),
      ];
      for (const link of links)
        await expect(link).toHaveAttribute(
          "href",
          `${VIDEOS}/share?from=Sam+Example&role=athlete`,
        );
      await page.evaluate(() => scrollTo(0, 0));
      await expect(links[0]).toBeInViewport({ ratio: 1 });
      const [upload] = await Promise.all([
        page.waitForEvent("popup"),
        links[0].click(),
      ]);
      await upload.waitForLoadState();
      if (DEPLOYED)
        await expect(upload.getByLabel("Your name")).toHaveValue("Sam Example");
      await upload.close();
      await looksRight(page);
    });

    await test.step("coming back later", async () => {
      await page.reload();
      await expect(title(page)).toHaveText("Hi, Sam.");
      await page.waitForTimeout(300);
      expect.soft(await moved(page), "nothing moves as it loads").toEqual([]);
    });

    await test.step("signing out", async () => {
      await button(page, "Sign out").click();
      await expect(title(page)).toHaveText("Athlete portal");
      expect((await context.cookies()).map((c) => c.name)).not.toContain(cookie.name);
      const replay = await page.request.get("/api/crew/me", {
        headers: { Cookie: `${cookie.name}=${cookie.value}` },
      });
      expect((await replay.json()).member, "the old sign in is dead").toBeNull();
    });
    expect(faults).toEqual([]);
  },
);

test(
  "a wrong email gets a plain answer, and the right one still works",
  { tag: ["@every", "@deployed"] },
  async ({ page }, info) => {
    test.skip(!!DEPLOYED && info.project.name !== "iPhone", "ten wrong emails an hour");
    await page.goto("/crew");
    await button(page, "Continue").click();
    await expect(page.getByRole("alert")).toHaveText("Please enter your email.");
    await expect(page.getByLabel("Your email")).toBeFocused();
    await submitEmail(page, "stranger@example.com");
    await expect(page.getByRole("alert")).toHaveText(
      "We don’t have that email on our list. Try another one, or text Alec and he’ll add you.",
    );
    await looksRight(page);
    await submitEmail(page, "sam@example.com");
    await expect(title(page)).toHaveText("Hi, Sam.");
  },
);

test("long names and titles still fit", { tag: "@every" }, async ({ page, portal }) => {
  const long = "<b>The Wheelchair Doubles Championships</b> of Northwest Indiana";
  portal.db.sql.exec(
    membersSql([
      {
        slug: "sam-example",
        name: "Maximiliana-Alexandrina Featherstonehaugh",
        emails: ["sam@example.com"],
      },
    ]).sql,
  );
  sql(portal, "UPDATE crew_posts SET title = ?, link_label = ?", long, long);
  await signIn(page);
  await expect(title(page)).toHaveText("Hi, Maximiliana-Alexandrina.");
  await expect(
    page.getByRole("article").first().getByRole("heading").first(),
  ).toHaveText(long);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(0);
});

test("nothing to post: it says so, and sending clips is right there", async ({
  page,
  portal,
  faults,
}) => {
  portal.db.sql.exec("DELETE FROM crew_posts");
  await signIn(page);
  await expect(page.getByText("Nothing to post right now.")).toBeVisible();
  await expect(page.getByText("Post these from your own account.")).toBeHidden();
  await expect(page.getByText("Coming up")).toBeHidden();
  await expect(page.getByRole("link", { name: "Send clips" })).toBeInViewport({
    ratio: 1,
  });
  await looksRight(page);
  expect(faults).toEqual([]);
});

test("a private account is told to tag us, and one we don't know gets both", async ({
  page,
}) => {
  await signIn(page, "pat@example.com");
  const first = page.getByRole("article").first();
  await expect(first.getByText("Tag @adapt_to_life_org")).toBeVisible();
  await expect(first.getByText("Your account is private, so tag us")).toBeVisible();
  await button(page, "Sign out").click();
  await expect(title(page)).toHaveText("Athlete portal");
  await submitEmail(page, "kit@example.com");
  await expect(first.getByText("Tag @adapt_to_life_org")).toBeVisible();
  await expect(first.getByText("If your account is public, invite us")).toBeVisible();
  await looksRight(page);
});

test("a slow answer says one moment, then nothing moves", async ({ page }) => {
  await page.route("**/api/crew/me", async (route) => {
    await new Promise((later) => setTimeout(later, 2000));
    await route.continue();
  });
  await page.goto("/crew");
  await expect(page.getByText("One moment…")).toBeVisible();
  await expect(title(page)).toHaveText("Athlete portal");
  await expect(page.getByText("One moment…")).toBeHidden();
  await expect(page.getByText("Questions? Text Alec")).toBeVisible();
  expect(await moved(page)).toEqual([]);
});

test("with no connection it says so, and says who to ask", async ({ page }) => {
  await page.route("**/api/crew/me", (route) => route.abort());
  await page.goto("/crew");
  await expect(
    page.getByText("We couldn’t reach the page. Check your connection and try again."),
  ).toBeVisible();
  await expect(page.getByText("Questions? Text Alec")).toBeVisible();
  await looksRight(page);
});

test("trouble at sign in is said in plain words, and Continue comes back", async ({
  page,
  portal,
}) => {
  const alert = page.getByRole("alert");
  const trying = async (says) => {
    await submitEmail(page, "sam@example.com");
    await expect(alert).toHaveText(says);
    await expect(button(page, "Continue")).toBeEnabled();
    await expect(page.getByLabel("Your email")).toHaveValue("sam@example.com");
  };
  await page.goto("/crew");
  await page.route("**/api/crew/sign-in", (route) => route.abort(), { times: 1 });
  await trying("We couldn’t reach the page. Check your connection and try again.");
  portal.tooManyPosts = true;
  await trying(
    "Too many submissions from your network. Please wait a minute and try again.",
  );
  portal.tooManyPosts = false;
  // Signed in, but the browser would not keep the cookie.
  await page.route(
    "**/api/crew/sign-in",
    (route) => route.fulfill({ json: { ok: true } }),
    { times: 1 },
  );
  await trying("Your browser blocked the sign in. Allow cookies and try again.");
  for (let i = 0; i < LIMITS.missesPerNetwork; i++) {
    await page.request.post("/api/crew/sign-in", {
      headers: { Origin: portal.url },
      data: { email: `stranger${i}@example.com`, cf_token: `pass-extra-${i}` },
    });
  }
  await trying("That’s a lot of tries. Please wait an hour, or text Alec.");
  await looksRight(page);
});

test("if the bot check never loads, it says what to do", async ({ page, context }) => {
  await context.route(`${TURNSTILE}*`, (route) => route.abort());
  await page.goto("/crew");
  await submitEmail(page, "sam@example.com");
  await expect(button(page, "One moment…")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveText(
    "We couldn’t check your browser. Refresh and try again.",
    { timeout: 12_000 },
  );
});

test("a video that will not finish says so, and a second try works", async ({
  page,
  apple,
}) => {
  await signIn(page);
  const card = page.getByRole("article").first();
  const getVideo = button(card, /^Save video/);
  const headers = { "Access-Control-Allow-Origin": "*" };
  const failures = [
    (route) => route.fulfill({ status: 503, headers }),
    (route) => route.abort(),
    (route) =>
      // The connection drops halfway.
      route.fulfill({
        headers: { ...headers, "Content-Length": String(VIDEO.length) },
        body: VIDEO.subarray(0, 5000),
      }),
  ];
  for (const fail of failures) {
    await page.route(`${VIDEOS}/v/**`, fail, { times: 1 });
    await getVideo.click();
    await expect(
      card.getByText("That didn’t finish loading. Tap to try again."),
    ).toBeVisible();
    await expect(
      card.getByRole("link", { name: "Open the file instead" }),
    ).toHaveAttribute("href", `${VIDEOS}/dl/made-up-hybrid.mp4`);
    await expect(getVideo).toHaveText("Save video (1 MB)");
  }
  await looksRight(page);
  const file = await save(page, card, "video", apple);
  expect(file.sha256).toBe(sha256(VIDEO));
});

test("a video that is paused or gone says why, and a removed person is signed out", async ({
  page,
  portal,
}) => {
  await signIn(page);
  const card = page.getByRole("article").first();
  const { id, network } = portal.db.sql
    .prepare("SELECT member_id AS id, network FROM crew_events WHERE kind = 'signin'")
    .get();
  for (let i = 0; i < LIMITS.videosPerMember; i++)
    sql(
      portal,
      "INSERT INTO crew_events (id, kind, member_id, network, created_at) VALUES (?, 'video', ?, ?, ?)",
      `made-up-${i}`,
      id,
      network,
      new Date().toISOString(),
    );
  await button(card, /^Save video/).click();
  await expect(
    card.getByText("That’s a lot of videos in an hour. Please try again later."),
  ).toBeVisible();
  portal.db.sql.exec("DELETE FROM crew_events; UPDATE crew_posts SET active = 0");
  await button(card, /^Save video/).click();
  await expect(card.getByText("That video is no longer here.")).toBeVisible();
  await looksRight(page);
  portal.db.sql.exec(removeSql("sam-example"));
  await button(card, /^Save video/).click();
  await expect(title(page)).toHaveText("Athlete portal");
});

test("closing or losing the save menu never loses the video", async ({
  page,
  apple,
}) => {
  test.skip(!apple, "only an iPhone or iPad has the menu");
  await signIn(page);
  const card = page.getByRole("article").first();
  await button(card, /^Save video/).click();
  const toPhotos = button(card, "Save video to Photos");
  const tap = async (refuse) => {
    await page.evaluate((name) => (window.seen.refuse = name), refuse);
    await toPhotos.click();
    await expect(toPhotos).toBeEnabled();
  };
  await tap("AbortError"); // they closed it
  await expect(card.getByText("Ready. Tap Save video to Photos, then")).toBeVisible();
  await tap("NotAllowedError"); // the tap was too old
  await expect(card.getByText("Ready. Tap Save video to Photos.")).toBeVisible();
  await tap("DataError");
  await expect(card.getByText("Your phone didn’t open the save menu.")).toBeVisible();
  await expect(card.getByRole("link", { name: "Open the file instead" })).toBeVisible();
  await looksRight(page);
  await toPhotos.click();
  await expect(
    card.getByText("Done. The video should be in your Photos."),
  ).toBeVisible();
});

test("a blocked copy says how to copy by hand", async ({ page }) => {
  await signIn(page);
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error("blocked"));
  });
  const card = page.getByRole("article").first();
  await button(card, "Copy caption").click();
  await expect(
    card.getByText(
      "Your browser blocked the copy. Press and hold the words to copy them.",
    ),
  ).toBeVisible();
});

test("only Instagram's and Facebook's own browsers get the open in Safari note", async ({
  page,
  browser,
  portal,
}) => {
  await signIn(page);
  const note = "which can’t save videos";
  await expect(page.getByText(note)).toBeHidden();
  const inside = await browser.newContext({
    baseURL: portal.url,
    ignoreHTTPSErrors: true,
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 400.0.0.0",
    viewport: { width: 390, height: 700 },
    storageState: await page.context().storageState(),
  });
  const again = await inside.newPage();
  await again.goto("/crew");
  await expect(again.getByText(note)).toBeInViewport();
  await inside.close();
});

test("the keyboard reaches everything in order, with a ring you can see", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Safari only tabs to links if asked");
  const next = async () => {
    await page.keyboard.press("Tab");
    return page.evaluate(() => {
      const el = document.activeElement;
      const { outlineStyle, outlineWidth } = getComputedStyle(el);
      const ring = outlineStyle !== "none" && parseFloat(outlineWidth) >= 2;
      return `${el.name || el.textContent.trim()}${ring ? "" : " (no ring)"}`;
    });
  };
  const order = async (length) => {
    const names = [];
    while (names.length < length) names.push(await next());
    return names;
  };
  await page.goto("/crew");
  await expect(title(page)).toHaveText("Athlete portal");
  expect(await order(4)).toEqual([
    "Adapt To Life",
    "email",
    "Continue",
    "hello@adapttolife.org",
  ]);
  await page.getByLabel("Your email").focus();
  await page.keyboard.type("sam@example.com");
  await page.keyboard.press("Enter");
  await expect(title(page)).toBeFocused();
  const pack = ["Watch it first", "Save video (1 MB)", "Save cover", "Copy caption"];
  expect(await order(11)).toEqual([
    "Send us your clips",
    ...pack,
    ...pack,
    "Send clips",
    "Dates and how to enter",
  ]);
});
