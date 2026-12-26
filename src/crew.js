// The athlete portal: /api/crew/*, behind adapttolife.org/crew (public/crew.html).
//
// Sign-in is an email on our list and nothing else, on purpose (Alec, Dec 21
// 2026). Anyone who knows a crew member's address can therefore open the page,
// so nothing here may be private: finished videos, captions, and updates
// written as if public. A page that shows private plans or personal details
// needs an emailed link first. Uploads go through the open /share page, with
// its own release checkbox and limits, and are never treated as proof of who
// sent them. docs/CREW-PORTAL.md has the whole picture.
import { overFormLimit, RATE_LIMITED, verifyTurnstile } from "./turnstile.js";
import { sendMail } from "./mail-transport.js";
import { withD1Retry } from "./d1_retry.js";

const COOKIE = "__Host-atl_crew";
const SESSION_DAYS = 90;
const VIDEOS = "https://videos.adapttolife.org";
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

export const LIMITS = {
  missesPerNetwork: 10, // wrong emails from one network in an hour: refuse it
  missesOverall: 30, // wrong emails from everywhere in an hour: tell us
  videosPerMember: 30, // videos one person starts from one network in an hour: pause that network
  tapsPerMember: 200, // other taps one person makes in an hour: stop counting them
  videosOverall: 100, // videos everyone starts in an hour: tell us
};
const METHODS = new Map([
  ["me", "GET"],
  ["sign-in", "POST"],
  ["sign-out", "POST"],
  ["tap", "POST"],
]);
const TAPS = new Set(["video", "cover", "caption", "upload"]);

const iso = (ms) => new Date(ms).toISOString();

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
      ...headers,
    },
  });
}

const hex = (bytes) =>
  Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");

async function sha256(text) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

export function cleanEmail(value) {
  const email = String(value || "")
    .trim()
    .toLowerCase();
  return email.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : "";
}

// One home or phone holds a whole IPv6 /64, so count that, not the address.
export function networkOf(ip) {
  const s = String(ip || "unknown").toLowerCase();
  if (!s.includes(":")) return s;
  const [head, tail] = s.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const full =
    tail === undefined
      ? left
      : [
          ...left,
          ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"),
          ...right,
        ];
  return full
    .slice(0, 4)
    .map((part) => part.replace(/^0+(?=.)/, ""))
    .join(":");
}

async function networkHash(env, request) {
  const row = await env.CREW_DB.prepare(
    "SELECT value FROM crew_settings WHERE key = 'network_salt'",
  ).first();
  if (!row) throw new Error("crew: network_salt is missing");
  return sha256(`${row.value}:${networkOf(request.headers.get("CF-Connecting-IP"))}`);
}

function record(env, kind, { member = null, post = null, network = null } = {}, now) {
  return env.CREW_DB.prepare(
    "INSERT INTO crew_events (id, kind, member_id, post_id, network, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind(crypto.randomUUID(), kind, member, post, network, iso(now))
    .run();
}

async function countSince(env, kind, now, where = {}) {
  const extra = Object.keys(where)
    .map((column) => ` AND ${column} = ?`)
    .join("");
  const args = Object.values(where);
  const row = await env.CREW_DB.prepare(
    `SELECT COUNT(*) AS n FROM crew_events WHERE kind = ? AND created_at > ?${extra}`,
  )
    .bind(kind, iso(now - HOUR), ...args)
    .first();
  return Number(row?.n || 0);
}

// Tell hello@ once an hour per reason. A failed email never blocks the crew.
async function alertOnce(env, reason, text, now) {
  const key = `${reason}:${iso(now).slice(0, 13)}`;
  const claimed = await env.CREW_DB.prepare(
    "INSERT OR IGNORE INTO crew_alerts (key, created_at) VALUES (?, ?)",
  )
    .bind(key, iso(now))
    .run();
  if (!Number(claimed.meta?.changes || 0)) return;
  try {
    await sendMail(env, {
      from: "Adapt To Life <hello@mail.adapttolife.org>",
      to: env.INTAKE_INBOX,
      replyTo: "hello@adapttolife.org",
      subject: "Athlete portal: unusual activity",
      text,
      html: `<p>${text.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>`,
      idempotencyKey: `crew-alert-${key}`,
      tags: { brand: "adapttolife", kind: "crew_alert" },
    });
  } catch (err) {
    console.error("crew alert not sent:", reason, err?.message || err);
  }
}

function later(ctx, promise) {
  const safe = promise.catch((err) => console.error("crew:", err?.message || err));
  if (ctx?.waitUntil) ctx.waitUntil(safe);
  return safe;
}

function cookieToken(request) {
  const part = String(request.headers.get("Cookie") || "")
    .split(";")
    .map((p) => p.trim())
    .find((p) => p.startsWith(`${COOKIE}=`));
  const token = part ? part.slice(COOKIE.length + 1) : "";
  return /^[0-9a-f]{64}$/.test(token) ? token : "";
}

const setCookie = (token, seconds) =>
  `${COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${seconds}`;

async function currentMember(request, env, now) {
  const token = cookieToken(request);
  if (!token) return null;
  return env.CREW_DB.prepare(
    `SELECT m.id, m.slug, m.name, m.lane, m.ig_account
       FROM crew_sessions s JOIN crew_members m ON m.id = s.member_id
      WHERE s.token_hash = ? AND s.expires_at > ? AND m.active = 1`,
  )
    .bind(await sha256(token), iso(now))
    .first();
}

const NOT_ON_LIST =
  "We don’t have that email on our list. Try another one, or text Alec and he’ll add you.";
const SLOW_DOWN = "That’s a lot of tries. Please wait an hour, or text Alec.";

async function signIn(request, env, ctx, now) {
  if (await overFormLimit(env, request)) return json(RATE_LIMITED, 429);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || body.company)
    return json({ ok: false, error: "Please try again." }, 400);
  const email = cleanEmail(body.email);
  if (!email) return json({ ok: false, error: "Please enter your email." }, 400);

  const network = await networkHash(env, request);
  if ((await countSince(env, "miss", now, { network })) >= LIMITS.missesPerNetwork)
    return json({ ok: false, error: SLOW_DOWN }, 429);

  const ip = request.headers.get("CF-Connecting-IP") || "";
  if (!(await verifyTurnstile(env, body.cf_token, ip)))
    return json(
      { ok: false, error: "We couldn’t check your browser. Refresh and try again." },
      403,
    );

  const member = await env.CREW_DB.prepare(
    `SELECT m.id FROM crew_emails e JOIN crew_members m ON m.id = e.member_id
      WHERE e.email = ? AND m.active = 1`,
  )
    .bind(email)
    .first();
  if (!member) {
    await record(env, "miss", { network }, now);
    if ((await countSince(env, "miss", now)) >= LIMITS.missesOverall)
      later(
        ctx,
        alertOnce(
          env,
          "misses",
          `${LIMITS.missesOverall} or more emails that are not on the crew list were tried in the last hour. The page is still open. Any one network is refused after ${LIMITS.missesPerNetwork} tries.`,
          now,
        ),
      );
    return json({ ok: false, error: NOT_ON_LIST }, 403);
  }

  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  await env.CREW_DB.prepare(
    "INSERT INTO crew_sessions (token_hash, member_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
  )
    .bind(await sha256(token), member.id, iso(now), iso(now + SESSION_DAYS * DAY))
    .run();
  await record(env, "signin", { member: member.id, network }, now);
  return json({ ok: true }, 200, {
    "Set-Cookie": setCookie(token, SESSION_DAYS * 86400),
  });
}

async function signOut(request, env) {
  const token = cookieToken(request);
  if (token)
    await env.CREW_DB.prepare("DELETE FROM crew_sessions WHERE token_hash = ?")
      .bind(await sha256(token))
      .run();
  return json({ ok: true }, 200, { "Set-Cookie": setCookie("", 0) });
}

function captionFor(post, slug) {
  try {
    const own = JSON.parse(post.captions_json || "{}")[slug];
    if (typeof own === "string" && own) return own;
  } catch {
    console.error("crew: captions_json is not JSON on", post.id);
  }
  return post.caption || "";
}

export function uploadUrl(member) {
  const url = new URL("/share", VIDEOS);
  url.searchParams.set("from", member.name);
  url.searchParams.set("role", "athlete");
  return url.toString();
}

const LIVE =
  "lane = ? AND active = 1 AND live_at <= ? AND (ends_at IS NULL OR ends_at > ?)";

async function home(env, member, now) {
  const { results } = await env.CREW_DB.prepare(
    `SELECT * FROM crew_posts WHERE ${LIVE} ORDER BY live_at DESC, id LIMIT 40`,
  )
    .bind(member.lane, iso(now), iso(now))
    .all();
  const posts = results || [];
  return json({
    ok: true,
    member: { name: member.name, ig_account: member.ig_account || null },
    upload_url: uploadUrl(member),
    packs: posts
      .filter((p) => p.kind === "pack")
      .map((p) => ({
        id: p.id,
        title: p.title,
        caption: captionFor(p, member.slug),
        location_tip: p.location_tip || "",
        bytes: p.video_bytes || null,
        slug: p.video_slug,
        cover_url: `${VIDEOS}/poster/${p.video_slug}.jpg`,
        watch_url: `${VIDEOS}/watch/${p.video_slug}`,
      })),
    updates: posts
      .filter((p) => p.kind === "update")
      .slice(0, 3)
      .map((p) => ({
        title: p.title,
        body: p.body || "",
        link: p.link || "",
        link_label: p.link_label || "",
      })),
  });
}

async function tap(request, env, ctx, member, now) {
  const body = await request.json().catch(() => null);
  const kind = String(body?.kind || "");
  if (!TAPS.has(kind)) return json({ ok: false, error: "Unknown action." }, 400);
  let post = null;
  if (kind !== "upload") {
    post = await env.CREW_DB.prepare(
      `SELECT id, video_slug FROM crew_posts WHERE id = ? AND kind = 'pack' AND ${LIVE}`,
    )
      .bind(String(body?.post || ""), member.lane, iso(now), iso(now))
      .first();
    if (!post) return json({ ok: false, error: "That video is no longer here." }, 404);
  }
  if (kind !== "video") {
    if (
      (await countSince(env, kind, now, { member_id: member.id })) <
      LIMITS.tapsPerMember
    )
      await record(env, kind, { member: member.id, post: post?.id }, now);
    return json({ ok: true });
  }

  // Someone else who knows a person's email must not be able to use up that
  // person's videos, so the pause covers one network, not the person.
  const network = await networkHash(env, request);
  if (
    (await countSince(env, "video", now, { member_id: member.id, network })) >=
    LIMITS.videosPerMember
  ) {
    later(
      ctx,
      alertOnce(
        env,
        `member-${member.id}`,
        `${member.name}'s sign-in started ${LIMITS.videosPerMember} videos in an hour, so that network is paused until the hour passes. If that was not them, turn the person off (docs/CREW-PORTAL.md).`,
        now,
      ),
    );
    return json(
      {
        ok: false,
        error: "That’s a lot of videos in an hour. Please try again later.",
      },
      429,
    );
  }
  await record(env, "video", { member: member.id, post: post.id, network }, now);
  if ((await countSince(env, "video", now)) >= LIMITS.videosOverall)
    later(
      ctx,
      alertOnce(
        env,
        "videos",
        `The crew's page started ${LIMITS.videosOverall} or more videos in the last hour. Nothing was turned off.`,
        now,
      ),
    );
  return json({
    ok: true,
    video_url: `${VIDEOS}/v/${post.video_slug}.mp4`,
    download_url: `${VIDEOS}/dl/${post.video_slug}.mp4`,
  });
}

export async function handleCrew(request, env, url, ctx, now = Date.now()) {
  if (!env.CREW_DB) return json({ ok: false, error: "Not set up yet." }, 503);
  const action = url.pathname.slice("/api/crew/".length);
  const method = METHODS.get(action);
  if (!method) return json({ ok: false, error: "Not found." }, 404);
  if (request.method !== method)
    return json({ ok: false, error: "Method not allowed." }, 405, { Allow: method });
  // Only our own page may post here.
  if (method === "POST" && request.headers.get("Origin") !== url.origin)
    return json({ ok: false, error: "Open the page again and retry." }, 403);
  try {
    if (action === "sign-in") return await signIn(request, env, ctx, now);
    if (action === "sign-out") return await signOut(request, env);
    const member = await currentMember(request, env, now);
    // The page asks this on every visit. "Nobody yet" is an answer, not an
    // error, or every first visit would show a failed request.
    if (action === "me")
      return member ? await home(env, member, now) : json({ ok: true, member: null });
    if (!member) return json({ ok: false, error: "Sign in to continue." }, 401);
    return await tap(request, env, ctx, member, now);
  } catch (err) {
    console.error("crew request failed:", action, err?.message || err);
    return json(
      { ok: false, error: "Something went wrong on our side. Please try again." },
      500,
    );
  }
}

// Cron: forget old activity, alerts and expired sign-ins.
export async function sweepCrew(env, now = Date.now(), retryOpts) {
  if (!env.CREW_DB) return;
  const old = iso(now - 30 * DAY);
  await withD1Retry(
    () =>
      env.CREW_DB.batch([
        env.CREW_DB.prepare("DELETE FROM crew_events WHERE created_at < ?").bind(old),
        env.CREW_DB.prepare("DELETE FROM crew_alerts WHERE created_at < ?").bind(old),
        env.CREW_DB.prepare("DELETE FROM crew_sessions WHERE expires_at < ?").bind(
          iso(now),
        ),
      ]),
    retryOpts,
  );
}
