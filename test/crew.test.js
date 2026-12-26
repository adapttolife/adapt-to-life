// The athlete portal (src/crew.js, scripts/lib/crew-pack.mjs), offline, on the
// real schema: who gets in, what they see, and when the limits step in.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../src/index.js";
import { handleCrew, LIMITS, networkOf, sweepCrew } from "../src/crew.js";
import { RATE_LIMITED } from "../src/turnstile.js";
import {
  captionProblems,
  membersSql,
  postRow,
  postSql,
  removeSql,
  voiceProblems,
} from "../scripts/lib/crew-pack.mjs";
import { sqliteD1 } from "./helpers/form-db.js";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const NOW = Date.parse("2026-12-24T18:00:00Z");
const HOUR = 3600_000;
const ORIGIN = "https://adapttolife.org";
const CAPTION =
  "Come play with the crew. Learn to Play Hybrid is Saturday, January 30, 1 to 3 p.m. at The Picklr Mount Prospect. It’s free and every level is welcome.";
const PACK = {
  id: "picklr",
  kind: "pack",
  title: "Learn to Play Hybrid",
  video_slug: "picklr-video",
  caption: CAPTION,
  live_at: "2026-12-23T18:15:00-06:00",
};

let env, mail, realFetch;
beforeEach(() => {
  const db = sqliteD1(read("schema/crew.sql"));
  db.sql.exec(
    membersSql([
      {
        slug: "test-one",
        name: "Test One",
        ig_account: "private",
        emails: ["one@example.test", "One.Work@example.test"],
      },
      { slug: "test-two", name: "Test O'Two", emails: ["two@example.test"] },
    ]).sql,
  );
  db.sql.exec(postSql(postRow(PACK).row));
  env = {
    CREW_DB: db,
    ENV_NAME: "production",
    TURNSTILE_MODE: "off",
    FORM_LIMITER: { limit: async () => ({ success: true }) },
    MAIL_TRANSPORT: "resend",
    MAIL_FROM_DOMAINS: "mail.adapttolife.org",
    RESEND_API_KEY: "re_test",
    INTAKE_INBOX: "hello@adapttolife.org",
  };
  mail = [];
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    assert.match(
      String(url),
      /^https:\/\/api\.resend\.com\//,
      `unexpected call to ${url}`,
    );
    mail.push(JSON.parse(init.body));
    return Response.json({ id: "email_1" });
  };
});
afterEach(() => (globalThis.fetch = realFetch));

async function call(
  action,
  { body, cookie, ip = "203.0.113.5", now = NOW, origin = ORIGIN, method } = {},
) {
  const waits = [];
  const url = new URL(`${ORIGIN}/api/crew/${action}`);
  const headers = { "CF-Connecting-IP": ip };
  if (cookie) headers.Cookie = cookie;
  if (body && origin) headers.Origin = origin;
  const res = await handleCrew(
    new Request(url, {
      method: method || (body ? "POST" : "GET"),
      headers,
      body: body ? JSON.stringify(body) : undefined,
    }),
    env,
    url,
    { waitUntil: (p) => waits.push(p) },
    now,
  );
  await Promise.all(waits);
  return {
    status: res.status,
    data: await res.json(),
    set: res.headers.get("Set-Cookie"),
    res,
  };
}
async function signIn(email = "one@example.test", opts = {}) {
  const r = await call("sign-in", { body: { email }, ...opts });
  assert.equal(r.status, 200, r.data.error);
  return r.set.split(";")[0];
}
// Nobody signed in is a plain answer, never a failed request.
async function assertSignedOut(opts) {
  const { status, data } = await call("me", opts);
  assert.deepEqual([status, data], [200, { ok: true, member: null }]);
}

test("an email on the list gets in, in any case, and is remembered for 90 days", async () => {
  const r = await call("sign-in", { body: { email: " ONE.work@Example.test " } });
  assert.equal(r.status, 200);
  assert.match(
    r.set,
    /^__Host-atl_crew=[0-9a-f]{64}; HttpOnly; Secure; SameSite=Lax; Path=\/; Max-Age=7776000$/,
  );
  const cookie = r.set.split(";")[0];
  assert.equal((await call("me", { cookie })).data.member.name, "Test One");
  assert.equal(
    (await call("me", { cookie, now: NOW + 89 * 24 * HOUR })).data.member.name,
    "Test One",
  );
  await assertSignedOut({ cookie, now: NOW + 91 * 24 * HOUR });
  // The database never holds a usable cookie.
  const { token_hash } = env.CREW_DB.sql
    .prepare("SELECT token_hash FROM crew_sessions")
    .get();
  assert.ok(!cookie.includes(token_hash));
});

test("anyone else is refused, and nothing shows without signing in", async () => {
  const r = await call("sign-in", { body: { email: "stranger@example.test" } });
  assert.equal(r.status, 403);
  assert.equal(r.set, null);
  await assertSignedOut();
  await assertSignedOut({ cookie: `__Host-atl_crew=${"0".repeat(64)}` });
  assert.equal(
    (await call("tap", { body: { kind: "video", post: "picklr" } })).status,
    401,
  );
  assert.equal((await call("sign-in", { body: { email: "nope" } })).status, 400);
  assert.equal(
    (await call("sign-in", { body: { email: "one@example.test", company: "bot" } }))
      .status,
    400,
  );
});

test("a post from another site is refused, and so is the wrong method", async () => {
  const body = { email: "one@example.test" };
  assert.equal(
    (await call("sign-in", { body, origin: "https://evil.example" })).status,
    403,
  );
  assert.equal((await call("sign-in", { body, origin: null })).status, 403);
  assert.equal((await call("sign-in")).status, 405);
  assert.equal((await call("constructor")).status, 404);
});

test("the bot check and the shared rate limit both stop a sign-in", async () => {
  const body = { email: "one@example.test" };
  env.TURNSTILE_MODE = "";
  assert.equal((await call("sign-in", { body })).status, 403);
  env.FORM_LIMITER.limit = async () => ({ success: false });
  assert.equal((await call("sign-in", { body })).status, 429);
});

test("ten wrong emails close the door to that network only, for an hour", async () => {
  for (let i = 0; i < LIMITS.missesPerNetwork; i++)
    assert.equal(
      (await call("sign-in", { body: { email: `x${i}@example.test` } })).status,
      403,
    );
  const body = { email: "one@example.test" };
  assert.equal((await call("sign-in", { body })).status, 429);
  assert.equal((await call("sign-in", { body, ip: "198.51.100.9" })).status, 200);
  assert.equal((await call("sign-in", { body, now: NOW + HOUR + 1000 })).status, 200);
  const rows = JSON.stringify(
    env.CREW_DB.sql.prepare("SELECT * FROM crew_events").all(),
  );
  assert.ok(
    !rows.includes("203.0.113.5") && !rows.includes("@"),
    "no IP or email is kept",
  );
});

test("a spread of wrong emails sends one alert, not one per try", async () => {
  for (let i = 0; i < LIMITS.missesOverall + 5; i++)
    await call("sign-in", {
      body: { email: `x${i}@example.test` },
      ip: `198.51.100.${i}`,
    });
  assert.equal(mail.length, 1);
  assert.equal([mail[0].to].flat()[0], "hello@adapttolife.org");
  await signIn("one@example.test", { ip: "192.0.2.1" });
});

test("a pack shows its files, its caption and each person's own version", async () => {
  env.CREW_DB.sql.exec(
    postSql(
      postRow({ ...PACK, captions: { "test-one": CAPTION.replace("the crew", "me") } })
        .row,
    ),
  );
  const one = (await call("me", { cookie: await signIn() })).data;
  const two = (await call("me", { cookie: await signIn("two@example.test") })).data;
  assert.match(one.packs[0].caption, /^Come play with me\./);
  assert.equal(two.packs[0].caption, CAPTION);
  assert.equal(
    one.packs[0].cover_url,
    "https://videos.adapttolife.org/poster/picklr-video.jpg",
  );
  assert.equal(one.member.ig_account, "private");
  assert.equal(two.member.ig_account, null);
  assert.equal(
    two.upload_url,
    "https://videos.adapttolife.org/share?from=Test+O%27Two&role=athlete",
  );
  assert.ok(
    !JSON.stringify([one, two]).includes("@example.test"),
    "no email is sent to the page",
  );
});

test("a pack waits for its time, then leaves at its end", async () => {
  env.CREW_DB.sql.exec(
    postSql(postRow({ ...PACK, ends_at: "2026-12-26T00:00:00Z" }).row),
  );
  const cookie = await signIn("one@example.test", {
    now: Date.parse("2026-12-23T00:00:00Z"),
  });
  const at = async (t) =>
    (await call("me", { cookie, now: Date.parse(t) })).data.packs.length;
  assert.equal(await at("2026-12-24T00:14:00Z"), 0);
  assert.equal(await at("2026-12-24T00:16:00Z"), 1);
  assert.equal(await at("2026-12-26T00:01:00Z"), 0);
  const early = await call("tap", {
    cookie,
    now: Date.parse("2026-12-23T20:00:00Z"),
    body: { kind: "video", post: "picklr" },
  });
  assert.equal(early.status, 404);
});

test("at most three updates show, and never another lane's posts", async () => {
  for (let i = 0; i < 5; i++)
    env.CREW_DB.sql.exec(
      postSql(
        postRow({
          id: `u${i}`,
          kind: "update",
          title: `Update ${i}`,
          live_at: "2026-12-20T00:00:00Z",
        }).row,
      ),
    );
  env.CREW_DB.sql.exec("UPDATE crew_posts SET lane = 'volunteer' WHERE id = 'picklr'");
  const { data } = await call("me", { cookie: await signIn() });
  assert.equal(data.updates.length, 3);
  assert.equal(data.packs.length, 0);
});

test("thirty videos in an hour pause one person and tell us once", async () => {
  const cookie = await signIn();
  const video = (c, now) =>
    call("tap", { cookie: c, now, body: { kind: "video", post: "picklr" } });
  const first = await video(cookie);
  assert.equal(
    first.data.video_url,
    "https://videos.adapttolife.org/v/picklr-video.mp4",
  );
  for (let i = 1; i < LIMITS.videosPerMember; i++)
    assert.equal((await video(cookie)).status, 200);
  assert.equal((await video(cookie)).status, 429);
  assert.equal((await video(cookie)).status, 429);
  assert.equal(mail.length, 1);
  assert.equal((await video(await signIn("two@example.test"))).status, 200);
  assert.equal(
    (await call("tap", { cookie, body: { kind: "caption", post: "picklr" } })).status,
    200,
  );
  assert.equal((await video(cookie, NOW + HOUR + 1000)).status, 200);
});

test("a hundred videos across the crew tell us and stop nobody", async () => {
  const add = env.CREW_DB.sql.prepare(
    "INSERT INTO crew_events (id, kind, member_id, created_at) VALUES (?, 'video', 'someone', ?)",
  );
  for (let i = 1; i < LIMITS.videosOverall; i++)
    add.run(`e${i}`, new Date(NOW - 1000).toISOString());
  const r = await call("tap", {
    cookie: await signIn(),
    body: { kind: "video", post: "picklr" },
  });
  assert.equal(r.status, 200);
  assert.equal(mail.length, 1);
});

test("an alert that cannot be sent never blocks the crew", async () => {
  env.MAIL_TRANSPORT = "none";
  const add = env.CREW_DB.sql.prepare(
    "INSERT INTO crew_events (id, kind, member_id, created_at) VALUES (?, 'video', 'someone', ?)",
  );
  for (let i = 0; i < LIMITS.videosOverall; i++)
    add.run(`e${i}`, new Date(NOW - 1000).toISOString());
  const r = await call("tap", {
    cookie: await signIn(),
    body: { kind: "video", post: "picklr" },
  });
  assert.equal(r.status, 200);
});

test("removing a person signs them out and keeps them out", async () => {
  const cookie = await signIn();
  env.CREW_DB.sql.exec(removeSql("test-one"));
  await assertSignedOut({ cookie });
  assert.equal(
    (await call("sign-in", { body: { email: "one@example.test" } })).status,
    403,
  );
});

test("signing out ends that sign-in", async () => {
  const cookie = await signIn();
  const out = await call("sign-out", { cookie, body: {} });
  assert.match(out.set, /Max-Age=0$/);
  await assertSignedOut({ cookie });
});

test("dropping an email from the members file signs that person out; adding one does not", async () => {
  const cookie = await signIn("two@example.test");
  const person = { slug: "test-two", name: "Test Two" };
  env.CREW_DB.sql.exec(
    membersSql([{ ...person, emails: ["two@example.test", "new@example.test"] }]).sql,
  );
  assert.ok((await call("me", { cookie })).data.member);
  env.CREW_DB.sql.exec(membersSql([{ ...person, emails: ["new@example.test"] }]).sql);
  await assertSignedOut({ cookie });
  assert.equal(
    (await call("sign-in", { body: { email: "two@example.test" } })).status,
    403,
  );
  await signIn("one@example.test"); // people not in the file are untouched
});

test("the sweep forgets old activity and expired sign-ins, and keeps the rest", async () => {
  const cookie = await signIn();
  await sweepCrew(env, NOW + 31 * 24 * HOUR);
  assert.equal(
    env.CREW_DB.sql.prepare("SELECT COUNT(*) n FROM crew_events").get().n,
    0,
  );
  assert.ok((await call("me", { cookie, now: NOW + 31 * 24 * HOUR })).data.member);
  await sweepCrew(env, NOW + 91 * 24 * HOUR);
  assert.equal(
    env.CREW_DB.sql.prepare("SELECT COUNT(*) n FROM crew_sessions").get().n,
    0,
  );
  await sweepCrew({});
});

test("the site Worker routes to it, and answers plainly before the database is bound", async () => {
  const res = await worker.fetch(new Request(`${ORIGIN}/api/crew/me`), env, {});
  assert.deepEqual(await res.json(), { ok: true, member: null });
  assert.equal(res.headers.get("Cache-Control"), "private, no-store");
  assert.equal(
    (await worker.fetch(new Request(`${ORIGIN}/api/crew/me`), {}, {})).status,
    503,
  );
});

test("an IPv6 home counts as one network", () => {
  assert.equal(
    networkOf("2001:0db8:1:2:aaaa::1"),
    networkOf("2001:db8:1:2:bbbb:0:0:9"),
  );
  assert.notEqual(networkOf("2001:db8:1:2::1"), networkOf("2001:db8:1:3::1"));
  assert.equal(networkOf("203.0.113.5"), "203.0.113.5");
});

test("caption rules: length, lines, web addresses", () => {
  assert.deepEqual(captionProblems(CAPTION), []);
  assert.deepEqual(
    captionProblems(
      "The 2027 US Open Pickleball lottery is open January 13 to 19. It’s free to enter and every entry gets the same shot. Link in the @adapt_to_life_org bio.",
    ),
    [],
  );
  assert.match(captionProblems("Too short.")[0], /2 words/);
  assert.match(captionProblems(CAPTION.replaceAll(". ", ".\n")).join(), /two lines/);
  for (const address of ["https://a.b/c", "adapttolife.org/links", "bit.ly/x"])
    assert.match(
      captionProblems(CAPTION.replace("the crew", `${address} with us`)).join(),
      new RegExp(`web address \\(${address}\\)`),
    );
  assert.deepEqual(captionProblems(CAPTION.replace("the crew", "@atc.mobility")), []);
});

test("the house voice: no dashes, emoji, hashtags, or standing and walking words", () => {
  for (const [text, problem] of [
    ["The lottery is open \u2014 enter now", /a dash/],
    ["January 13\u201319", /a dash/],
    ["Every first-timer is welcome", /a dash/],
    ["Free 🎉", /an emoji/],
    ["Go team 🇺🇸", /an emoji/],
    ["1\ufe0f\u20e3 Save it", /an emoji/],
    ["Free #pickleball", /a hashtag/],
    ["A standing ovation for Juan", /standing or walking/],
    ["Juan walks you through it", /standing or walking/],
    ["Step up to the line", /standing or walking/],
    ["Step\nonto the court", /standing or walking/],
    ["Set foot on court", /standing or walking/],
    ["Back on our own two feet", /standing or walking/],
    ["Put your best foot forward", /standing or walking/],
    ["Off on the right foot, and finding our footing", /standing or walking/],
    ["They swept us off our feet", /standing or walking/],
    ["Great footwork from the standouts", /standing or walking/],
    ["A standout weekend", /standing or walking/],
  ])
    assert.match(voiceProblems(text).join(), problem, text);
  for (const text of [
    "We understand. An outstanding night with @adapt_to_life_org, 1 to 3 p.m.",
    "Wheelchair and standing players share court #4 with Selkirk® paddles.",
    "A free wheelchair and standing clinic. Bring a standing partner.",
    "Wheelchair athletes and standing athletes play together. Wheelchair or standing, come play.",
    "Wheelchair, standing and hybrid games. Bring a friend or a standing teammate.",
    "Two feet from the net, step one is the serve.",
  ])
    assert.deepEqual(voiceProblems(text), []);
  // Everything the crew sees is checked, not just captions.
  const { problems } = postRow({
    id: "u",
    kind: "update",
    title: "Walk in night",
    body: "Free \u2014 for all",
    link: "https://adapttolife.org/events",
    link_label: "Sign up 🎉",
    live_at: PACK.live_at,
  });
  assert.deepEqual(
    problems.map((p) => p.split(":")[0]),
    ["title", "body", "link_label"],
  );
  assert.deepEqual(postRow({ ...PACK, location_tip: "Winston-Salem" }).problems, []);
});

test("every word on the page itself keeps the house voice", () => {
  const html = read("public/crew.html")
    .replace(/<(script|style|svg)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/g, "")
    .replace(/&[mn]dash;/g, "\u2014");
  const page = [
    ...html.matchAll(/>([^<]*\w[^<]*)/g),
    ...html.matchAll(/(?:name="description" content|placeholder)="([^"]+)/g),
  ].map((m) => m[1].trim());
  // What the scripts can say: every quoted text with a space in it.
  const said = ["public/js/crew.js", "src/crew.js"].flatMap((file) =>
    [
      ...read(file)
        .replace(/^\s*\/\/.*$/gm, "")
        .matchAll(/"((?:[^"\\\n]|\\.)*)"/g),
    ]
      .map((m) => m[1])
      .filter((text) => text.includes(" ") && text !== "private, no-store"),
  );
  for (const known of ["Continue", "you@example.com", "Coming up"])
    assert.ok(page.includes(known), `the check reads "${known}"`);
  for (const known of [
    "In Instagram, tap Tag people, then Invite collaborators, and pick us.",
    "That’s a lot of tries. Please wait an hour, or text Alec.",
  ])
    assert.ok(said.includes(known), `the check reads "${known}"`);
  for (const text of [...page, ...said, RATE_LIMITED.error])
    assert.deepEqual(voiceProblems(text), [], text);
});

test("a post file with a mistake is refused in words", () => {
  const bad = postRow({
    ...PACK,
    live_at: "2026-12-23 18:15",
    video_slug: "../x",
    link: "http://a.b",
  });
  assert.equal(bad.problems.length, 4);
  assert.match(
    membersSql([{ slug: "a", name: "A", emails: [] }]).problems[0],
    /no email/,
  );
  assert.match(
    membersSql([
      { slug: "a", name: "A", emails: ["x@example.test"] },
      { slug: "b", name: "B", emails: ["X@example.test"] },
    ]).problems[0],
    /share an email/,
  );
});

test("the page is unlisted, and the migration builds the same tables as the schema", () => {
  const page = read("public/crew.html");
  assert.match(page, /<meta name="robots" content="noindex, nofollow">/);
  for (const f of [
    "public/sitemap.xml",
    "public/llms.txt",
    "public/index.html",
    "public/events.html",
  ])
    assert.ok(
      !/["/]crew["<\s]/.test(read(f).replace(/videos\/crew/g, "")),
      `${f} links to /crew`,
    );
  const body = (s) => s.slice(s.indexOf("-- One row per person"));
  assert.equal(
    body(read("schema/migrations/2026-12-22-crew-initial.sql")),
    body(read("schema/crew.sql")),
  );
});

test("one network using up a person's videos never pauses that person elsewhere", async () => {
  const cookie = await signIn("one@example.test");
  const video = (ip) =>
    call("tap", { body: { kind: "video", post: "picklr" }, cookie, ip });
  for (let i = 0; i < LIMITS.videosPerMember; i++)
    assert.equal((await video("198.51.100.9")).status, 200);
  assert.equal((await video("198.51.100.9")).status, 429);
  assert.equal((await video("203.0.113.5")).status, 200);
});

test("other taps stop being counted after a while, and still answer ok", async () => {
  const cookie = await signIn("one@example.test");
  for (let i = 0; i < LIMITS.tapsPerMember + 5; i++)
    assert.equal((await call("tap", { body: { kind: "upload" }, cookie })).status, 200);
  const { n } = env.CREW_DB.sql
    .prepare("SELECT COUNT(*) AS n FROM crew_events WHERE kind = 'upload'")
    .get();
  assert.equal(n, LIMITS.tapsPerMember);
});

test("the crew file takes a repeated address, an empty account type and a moved address", () => {
  const person = (slug, emails, more = {}) => ({ slug, name: slug, emails, ...more });
  const { sql, problems } = membersSql([
    person("test-one", ["Two@example.test", "two@example.test"], { ig_account: "" }),
    person("test-two", ["new.two@example.test"]),
  ]);
  assert.deepEqual(problems, []);
  env.CREW_DB.sql.exec(sql);
  const rows = env.CREW_DB.sql
    .prepare(
      "SELECT m.slug, e.email FROM crew_emails e JOIN crew_members m ON m.id = e.member_id ORDER BY m.slug",
    )
    .all();
  assert.deepEqual(
    rows.map((r) => `${r.slug} ${r.email}`),
    ["test-one two@example.test", "test-two new.two@example.test"],
  );
  assert.match(
    membersSql([person("a", ["a@example.test"]), person("a", ["b@example.test"])])
      .problems[0],
    /twice/,
  );
});

test("the live site sends noindex for the portal as a header too", () => {
  const headers = read("public/_headers");
  for (const page of ["/crew", "/crew.html"])
    assert.match(
      headers,
      new RegExp(
        `^${page.replace(".", "\\.")}\\n  X-Robots-Tag: noindex, nofollow$`,
        "m",
      ),
    );
});
