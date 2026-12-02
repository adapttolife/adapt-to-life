// GET /admin/api/asnm/analytics/summary?days=7|30|90|365
//
// One read for the Mission Control Traffic page: ASNM beta activity and the
// feedback loop straight from ASNM_DB, plus Umami traffic when it is wired.
//
// Two rules shape everything here:
//   1. The D1 half always answers. ASNM_DB may predate migration 0030 (no
//      intent / is_public / vote_count, no beta_testers.last_seen_at), so each
//      query that touches a newer column has an older fallback.
//   2. Umami is optional. Missing settings, a timeout or a 500 returns
//      `umami: { connected: false }`; it never fails the endpoint.

const CACHE = "private, no-store";
const RANGES = new Set([7, 30, 90, 365]);
const UMAMI_TIMEOUT_MS = 5000;
const UMAMI_EVENTS = [
  "fb_open",
  "fb_submit",
  "search_zero",
  "outbound_click",
  "map_open",
];
const DAY_MS = 86400000;

export const ASNM_ANALYTICS_PATH = "/admin/api/asnm/analytics/summary";

function reply(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": CACHE },
  });
}

export function analyticsDays(raw) {
  const n = Number(raw);
  return RANGES.has(n) ? n : 30;
}

const num = (v) => {
  if (v && typeof v === "object") v = v.value;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

// A column or table that a migration has not added yet. Anything else is a
// real failure and should surface.
const missingSchema = (error) =>
  /no such (column|table)/i.test(String(error?.message || error));

async function newerOrOlder(newer, older) {
  try {
    return await newer();
  } catch (error) {
    if (!missingSchema(error)) throw error;
    return older();
  }
}

async function all(db, sql, ...binds) {
  const stmt = db.prepare(sql);
  const { results } = await (binds.length ? stmt.bind(...binds) : stmt).all();
  return results || [];
}

async function first(db, sql, ...binds) {
  const stmt = db.prepare(sql);
  return (await (binds.length ? stmt.bind(...binds) : stmt).first()) || {};
}

// Every day in the window, so a quiet day draws as zero instead of vanishing
// and the sparkline's x axis means the same thing on every page.
export function fillDays(rows, days, now = Date.now()) {
  const byDay = new Map(rows.map((r) => [String(r.day).slice(0, 10), num(r.n)]));
  const out = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const day = new Date(now - i * DAY_MS).toISOString().slice(0, 10);
    out.push({ day, n: byDay.get(day) || 0 });
  }
  return out;
}

async function betaSummary(db, now) {
  const d7 = new Date(now - 7 * DAY_MS).toISOString();
  const d30 = new Date(now - 30 * DAY_MS).toISOString();
  return newerOrOlder(
    async () => {
      const t = await first(
        db,
        `SELECT count(*) AS total,
                coalesce(sum(enabled = 1), 0) AS enabled,
                coalesce(sum(last_seen_at >= ?), 0) AS active7,
                coalesce(sum(last_seen_at >= ?), 0) AS active30
         FROM beta_testers`,
        d7,
        d30,
      );
      const newest = await all(
        db,
        `SELECT email, name, organization, enabled, created_at, last_seen_at
         FROM beta_testers ORDER BY created_at DESC LIMIT 6`,
      );
      return {
        total: num(t.total),
        enabled: num(t.enabled),
        active7: num(t.active7),
        active30: num(t.active30),
        lastSeenTracked: true,
        newest: newest.map((r) => ({ ...r, enabled: num(r.enabled) === 1 })),
      };
    },
    async () => {
      const t = await first(
        db,
        `SELECT count(*) AS total, coalesce(sum(enabled = 1), 0) AS enabled
         FROM beta_testers`,
      );
      const newest = await all(
        db,
        `SELECT email, enabled, created_at FROM beta_testers
         ORDER BY created_at DESC LIMIT 6`,
      );
      return {
        total: num(t.total),
        enabled: num(t.enabled),
        active7: 0,
        active30: 0,
        lastSeenTracked: false,
        newest: newest.map((r) => ({
          ...r,
          name: "",
          organization: null,
          last_seen_at: null,
          enabled: num(r.enabled) === 1,
        })),
      };
    },
  );
}

async function feedbackSummary(db, days, now) {
  const since = new Date(now - days * DAY_MS).toISOString();
  // Before 0030 the only type column is item_type (bug | enhancement), and an
  // enhancement is what the newer schema calls a suggestion.
  const legacyIntent = "CASE item_type WHEN 'bug' THEN 'bug' ELSE 'suggestion' END";

  const window = async (intentExpr, publicExpr) => {
    const t = await first(
      db,
      `SELECT count(*) AS total,
              coalesce(sum(${intentExpr} = 'bug'), 0) AS bugs,
              coalesce(sum(${intentExpr} = 'feature'), 0) AS features,
              coalesce(sum(${intentExpr} = 'suggestion'), 0) AS suggestions,
              coalesce(sum(${publicExpr}), 0) AS published
       FROM feedback_items WHERE created_at >= ?`,
      since,
    );
    return t;
  };

  const totals = await newerOrOlder(
    () => window("intent", "is_public = 1"),
    () => window(legacyIntent, "0"),
  );
  const community = await newerOrOlder(
    async () => {
      await first(
        db,
        "SELECT intent, is_public, vote_count FROM feedback_items LIMIT 1",
      );
      return true;
    },
    async () => false,
  );
  // Shipped means it reached complete inside the window, whenever it was filed.
  const shipped = await first(
    db,
    `SELECT count(*) AS n FROM feedback_items
     WHERE status = 'complete' AND coalesce(resolved_at, updated_at) >= ?`,
    since,
  );
  const components = await all(
    db,
    `SELECT component AS k, count(*) AS n FROM feedback_items
     WHERE created_at >= ? GROUP BY component ORDER BY n DESC, k LIMIT 8`,
    since,
  );
  const daily = await all(
    db,
    `SELECT substr(created_at, 1, 10) AS day, count(*) AS n FROM feedback_items
     WHERE created_at >= ? GROUP BY day ORDER BY day`,
    since,
  );
  const topVoted = community
    ? await all(
        db,
        `SELECT id, ticket_code, coalesce(public_title, title) AS title, intent, status,
                planned_at, vote_count
         FROM feedback_items WHERE is_public = 1
         ORDER BY vote_count DESC, created_at DESC LIMIT 8`,
      )
    : [];

  const bugs = num(totals.bugs);
  const features = num(totals.features);
  const suggestions = num(totals.suggestions);
  return {
    community,
    total: num(totals.total),
    bugs,
    features,
    suggestions,
    shipped: num(shipped.n),
    published: num(totals.published),
    intents: [
      { k: "Bugs", n: bugs },
      { k: "Features", n: features },
      { k: "Suggestions", n: suggestions },
    ],
    components: components.map((r) => ({ k: String(r.k || "other"), n: num(r.n) })),
    daily: fillDays(daily, days, now),
    topVoted: topVoted.map((r) => ({ ...r, vote_count: num(r.vote_count) })),
  };
}

export function umamiConfigured(env) {
  return Boolean(
    env.UMAMI_HOST &&
    env.UMAMI_WEBSITE_ID &&
    env.UMAMI_ACCESS_CLIENT_ID &&
    env.UMAMI_ACCESS_CLIENT_SECRET &&
    env.UMAMI_API_TOKEN,
  );
}

async function umamiGet(env, path, params, fetcher) {
  const host = String(env.UMAMI_HOST).replace(/\/+$/, "");
  const url = new URL(
    `${host}/api/websites/${encodeURIComponent(env.UMAMI_WEBSITE_ID)}${path}`,
  );
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  const response = await fetcher(url.toString(), {
    headers: {
      Accept: "application/json",
      "CF-Access-Client-Id": env.UMAMI_ACCESS_CLIENT_ID,
      "CF-Access-Client-Secret": env.UMAMI_ACCESS_CLIENT_SECRET,
      Authorization: `Bearer ${env.UMAMI_API_TOKEN}`,
    },
    signal: AbortSignal.timeout(UMAMI_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Umami ${path} answered ${response.status}`);
  return response.json();
}

const metricRows = (rows, limit = 10) =>
  (Array.isArray(rows) ? rows : [])
    .map((r) => ({ k: String(r?.x ?? "") || "(none)", n: num(r?.y) }))
    .filter((r) => r.n > 0)
    .slice(0, limit);

async function umamiSummary(env, days, now, fetcher) {
  const host = env.UMAMI_HOST || null;
  if (!umamiConfigured(env)) return { connected: false, configured: false, host };

  const range = { startAt: now - days * DAY_MS, endAt: now };
  const metric = (type, extra = {}) =>
    umamiGet(env, "/metrics", { ...range, type, limit: 10, ...extra }, fetcher);
  const calls = {
    stats: umamiGet(env, "/stats", range, fetcher),
    pageviews: umamiGet(
      env,
      "/pageviews",
      { ...range, unit: "day", timezone: "America/Chicago" },
      fetcher,
    ),
    // Umami renamed the url metric to path; older servers only know url.
    pages: metric("path").catch(() => metric("url")),
    referrers: metric("referrer"),
    devices: metric("device"),
    browsers: metric("browser"),
    events: metric("event", { limit: 50 }),
  };
  const keys = Object.keys(calls);
  const settled = await Promise.allSettled(Object.values(calls));
  const got = {};
  const failed = [];
  settled.forEach((s, i) => {
    if (s.status === "fulfilled") got[keys[i]] = s.value;
    else failed.push(keys[i]);
  });
  if (!got.stats && !got.pageviews) {
    if (failed.length) console.error("Umami summary unavailable", failed.join(", "));
    return {
      connected: false,
      configured: true,
      host,
      error: "Umami did not answer.",
    };
  }

  const s = got.stats || {};
  const visits = num(s.visits);
  const totaltime = num(s.totaltime);
  const daily = (got.pageviews?.pageviews || []).map((r) => ({
    day: String(r?.x ?? "").slice(0, 10),
    n: num(r?.y),
  }));
  const events = metricRows(got.events, 50);
  const tracked = UMAMI_EVENTS.map((name) => ({
    k: name,
    n: events.find((e) => e.k === name)?.n || 0,
  }));
  return {
    connected: true,
    configured: true,
    host,
    partial: failed,
    stats: {
      pageviews: num(s.pageviews),
      visitors: num(s.visitors),
      visits,
      bounces: num(s.bounces),
      totaltime,
      avgVisitSeconds: visits ? Math.round(totaltime / visits) : 0,
    },
    daily: daily.length ? fillDays(daily, days, now) : [],
    pages: metricRows(got.pages),
    referrers: metricRows(got.referrers),
    devices: metricRows(got.devices),
    browsers: metricRows(got.browsers),
    events: tracked,
    otherEvents: events.filter((e) => !UMAMI_EVENTS.includes(e.k)).slice(0, 10),
  };
}

export async function asnmAnalyticsSummary(
  env,
  days,
  { now = Date.now(), fetcher = fetch } = {},
) {
  const db = env.ASNM_DB;
  const [beta, feedback, umami] = await Promise.all([
    betaSummary(db, now).catch((error) => {
      console.error("ASNM analytics beta summary failed", error);
      return null;
    }),
    feedbackSummary(db, days, now).catch((error) => {
      console.error("ASNM analytics feedback summary failed", error);
      return null;
    }),
    umamiSummary(env, days, now, fetcher).catch((error) => {
      console.error("ASNM analytics Umami summary failed", error);
      return { connected: false, configured: true, host: env.UMAMI_HOST || null };
    }),
  ]);
  return {
    ok: true,
    days,
    since: new Date(now - days * DAY_MS).toISOString(),
    generated_at: new Date(now).toISOString(),
    beta,
    feedback,
    umami,
  };
}

// The caller has already checked the admin session.
export async function handleAsnmAnalytics(request, env, url, options) {
  if (url.pathname !== ASNM_ANALYTICS_PATH) return null;
  if (request.method !== "GET")
    return reply({ ok: false, error: "Method not allowed." }, 405);
  if (!env.ASNM_DB)
    return reply({ ok: false, error: "ASNM database unavailable." }, 503);
  const days = analyticsDays(url.searchParams.get("days"));
  return reply(await asnmAnalyticsSummary(env, days, options));
}
