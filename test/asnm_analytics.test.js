// GET /admin/api/asnm/analytics/summary: the Mission Control Traffic page.
//
// The D1 half runs real SQL against an in-memory SQLite copy of the live ASNM
// tables (with and without migration 0030), and the Umami half runs against a
// stubbed fetch, so these pin both the numbers and the "never fail" promise.
import assert from "node:assert/strict";
import test from "node:test";

import worker from "../src/index.js";
import { consumeLogin, requestLogin } from "../src/asnm_admin_auth.js";
import {
  asnmAnalyticsSummary,
  fillDays,
  analyticsDays,
} from "../src/asnm_analytics.js";
import { sqliteD1 } from "./helpers/form-db.js";

const SECRET = "test-admin-secret";
const NOW = Date.parse("2026-12-02T18:00:00.000Z");
const DAY = 86400000;
const iso = (daysAgo) => new Date(NOW - daysAgo * DAY).toISOString();

const AUTH_TABLES = `
CREATE TABLE admin_login_tokens (id TEXT PRIMARY KEY, token_hash TEXT, email TEXT,
  expires_at TEXT, created_at TEXT, used_at TEXT);
CREATE TABLE admin_sessions (id TEXT PRIMARY KEY, email TEXT, expires_at TEXT,
  created_at TEXT, revoked_at TEXT);`;

// The live shapes, read from asnm-db on 2026-12-02.
const BETA_OLD = `CREATE TABLE beta_testers (
  email TEXT PRIMARY KEY COLLATE NOCASE,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '', organization TEXT, phone TEXT);`;
const BETA_NEW = BETA_OLD.replace("phone TEXT)", "phone TEXT, last_seen_at TEXT)");
const FEEDBACK_OLD = `CREATE TABLE feedback_items (
  id TEXT PRIMARY KEY, ticket_code TEXT NOT NULL UNIQUE,
  item_type TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new', priority TEXT NOT NULL DEFAULT 'medium',
  severity TEXT NOT NULL DEFAULT 'medium', reported_by_email TEXT,
  reported_by_name TEXT NOT NULL DEFAULT '', component TEXT NOT NULL DEFAULT 'other',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, resolved_at TEXT, closed_at TEXT);`;
const FEEDBACK_NEW = FEEDBACK_OLD.replace(
  "closed_at TEXT)",
  `closed_at TEXT, intent TEXT NOT NULL DEFAULT 'bug', source TEXT, context_json TEXT,
   reporter_kind TEXT NOT NULL DEFAULT 'tester', build_id TEXT,
   is_public INTEGER NOT NULL DEFAULT 0, public_title TEXT, public_note TEXT,
   planned_at TEXT, vote_count INTEGER NOT NULL DEFAULT 0)`,
);

function seed(db, { community = true, lastSeen = true } = {}) {
  const testers = [
    ["a@x.org", 1, iso(40), iso(1)],
    ["b@x.org", 1, iso(20), iso(10)],
    ["c@x.org", 0, iso(2), null],
    ["d@x.org", 1, iso(1), iso(0.5)],
  ];
  for (const [email, enabled, created, seen] of testers) {
    if (lastSeen)
      db.sql
        .prepare(
          "INSERT INTO beta_testers (email, enabled, created_at, updated_at, name, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .run(email, enabled, created, created, email.slice(0, 1).toUpperCase(), seen);
    else
      db.sql
        .prepare(
          "INSERT INTO beta_testers (email, enabled, created_at, updated_at, name) VALUES (?, ?, ?, ?, ?)",
        )
        .run(email, enabled, created, created, email.slice(0, 1).toUpperCase());
  }
  // [code, item_type, intent, status, component, createdDaysAgo, resolvedDaysAgo, public, votes]
  const items = [
    ["ASNM-000001", "bug", "bug", "new", "map", 1, null, 0, 0],
    ["ASNM-000002", "bug", "bug", "complete", "map", 3, 1, 1, 7],
    ["ASNM-000003", "enhancement", "feature", "open", "search", 5, null, 1, 12],
    ["ASNM-000004", "enhancement", "suggestion", "open", "listing", 6, null, 0, 0],
    ["ASNM-000005", "bug", "bug", "complete", "search", 50, 2, 1, 3],
    ["ASNM-000006", "bug", "bug", "new", "map", 45, null, 0, 0],
  ];
  for (const [
    code,
    type,
    intent,
    status,
    component,
    ago,
    resolved,
    pub,
    votes,
  ] of items) {
    const base = [
      code,
      code,
      type,
      `Title ${code}`,
      "Desc",
      status,
      component,
      iso(ago),
      iso(ago),
    ];
    const resolvedAt = resolved === null ? null : iso(resolved);
    if (community)
      db.sql
        .prepare(
          `INSERT INTO feedback_items (id, ticket_code, item_type, title, description, status, component,
             created_at, updated_at, resolved_at, intent, is_public, public_title, vote_count)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(...base, resolvedAt, intent, pub, pub ? `Public ${code}` : null, votes);
    else
      db.sql
        .prepare(
          `INSERT INTO feedback_items (id, ticket_code, item_type, title, description, status, component,
             created_at, updated_at, resolved_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(...base, resolvedAt);
  }
}

function asnmDb({ community = true, lastSeen = true } = {}) {
  const db = sqliteD1(
    AUTH_TABLES +
      (lastSeen ? BETA_NEW : BETA_OLD) +
      (community ? FEEDBACK_NEW : FEEDBACK_OLD),
  );
  seed(db, { community, lastSeen });
  return db;
}

const UMAMI_ENV = {
  UMAMI_HOST: "https://analytics.example.org/",
  UMAMI_WEBSITE_ID: "site-1",
  UMAMI_ACCESS_CLIENT_ID: "cf-id",
  UMAMI_ACCESS_CLIENT_SECRET: "cf-secret",
  UMAMI_API_TOKEN: "umami-token",
};

function umamiFetch({ status = 200, calls = [] } = {}) {
  const fetcher = async (input, init = {}) => {
    const url = new URL(String(input));
    calls.push({ url, headers: new Headers(init.headers), signal: init.signal });
    if (status !== 200) return new Response("boom", { status });
    const path = url.pathname.replace("/api/websites/site-1", "");
    const type = url.searchParams.get("type");
    const body =
      path === "/stats"
        ? {
            pageviews: { value: 1200 },
            visitors: 300,
            visits: 400,
            bounces: 120,
            totaltime: 48000,
          }
        : path === "/pageviews"
          ? {
              pageviews: [
                { x: "2026-11-30 00:00:00", y: 100 },
                { x: "2026-12-01 00:00:00", y: 250 },
              ],
            }
          : type === "path"
            ? [
                { x: "/", y: 500 },
                { x: "/map", y: 200 },
              ]
            : type === "referrer"
              ? [{ x: "google.com", y: 90 }]
              : type === "device"
                ? [
                    { x: "mobile", y: 250 },
                    { x: "desktop", y: 150 },
                  ]
                : type === "browser"
                  ? [{ x: "safari", y: 210 }]
                  : type === "event"
                    ? [
                        { x: "fb_submit", y: 4 },
                        { x: "search_zero", y: 9 },
                        { x: "signup", y: 2 },
                      ]
                    : [];
    return Response.json(body);
  };
  return fetcher;
}

async function signedIn(db) {
  const raw = await requestLogin(db, "admin@adapttolife.org");
  const issued = await consumeLogin(db, raw, SECRET, { secure: false });
  return issued.cookie.split(";")[0];
}

test("the summary needs an admin session", async () => {
  const db = asnmDb();
  const response = await worker.fetch(
    new Request("https://adapttolife.org/admin/api/asnm/analytics/summary?days=30"),
    { ASNM_DB: db, ADMIN_AUTH_SIGNING_KEY: SECRET },
    {},
  );
  assert.equal(response.status, 401);
  assert.equal((await response.json()).ok, false);
});

test("a signed-in admin gets the D1 summary and Umami reads as not connected on staging", async () => {
  const db = asnmDb();
  const cookie = await signedIn(db);
  const response = await worker.fetch(
    new Request("https://adapttolife.org/admin/api/asnm/analytics/summary?days=7", {
      headers: { Cookie: cookie },
    }),
    { ASNM_DB: db, ADMIN_AUTH_SIGNING_KEY: SECRET },
    {},
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.days, 7);
  assert.equal(body.beta.total, 4);
  assert.deepEqual(body.umami, { connected: false, configured: false, host: null });
});

test("beta and feedback aggregate over the chosen window", async () => {
  const db = asnmDb();
  const s = await asnmAnalyticsSummary({ ASNM_DB: db }, 30, { now: NOW });

  assert.equal(s.beta.total, 4);
  assert.equal(s.beta.enabled, 3);
  assert.equal(s.beta.active7, 2);
  assert.equal(s.beta.active30, 3);
  assert.equal(s.beta.lastSeenTracked, true);
  assert.equal(s.beta.newest[0].email, "d@x.org");
  assert.equal(s.beta.newest[0].enabled, true);

  const f = s.feedback;
  assert.equal(f.community, true);
  assert.equal(f.total, 4);
  assert.equal(f.bugs, 2);
  assert.equal(f.features, 1);
  assert.equal(f.suggestions, 1);
  assert.equal(f.published, 2);
  // ASNM-000005 was filed 50 days ago and shipped 2 days ago: it counts.
  assert.equal(f.shipped, 2);
  assert.deepEqual(f.components[0], { k: "map", n: 2 });
  assert.equal(f.daily.length, 30);
  assert.equal(f.daily.at(-1).day, "2026-12-02");
  assert.equal(
    f.daily.reduce((t, d) => t + d.n, 0),
    4,
  );
  assert.deepEqual(
    f.topVoted.map((i) => [i.ticket_code, i.title, i.vote_count]),
    [
      ["ASNM-000003", "Public ASNM-000003", 12],
      ["ASNM-000002", "Public ASNM-000002", 7],
      ["ASNM-000005", "Public ASNM-000005", 3],
    ],
  );
  assert.equal(s.umami.connected, false);
});

test("Umami fills in pageviews, pages, referrers, devices and events when connected", async () => {
  const db = asnmDb();
  const calls = [];
  const s = await asnmAnalyticsSummary({ ASNM_DB: db, ...UMAMI_ENV }, 7, {
    now: NOW,
    fetcher: umamiFetch({ calls }),
  });
  const u = s.umami;
  assert.equal(u.connected, true);
  assert.deepEqual(u.stats, {
    pageviews: 1200,
    visitors: 300,
    visits: 400,
    bounces: 120,
    totaltime: 48000,
    avgVisitSeconds: 120,
  });
  assert.equal(u.daily.length, 7);
  assert.equal(u.daily.find((d) => d.day === "2026-12-01").n, 250);
  assert.deepEqual(u.pages[0], { k: "/", n: 500 });
  assert.deepEqual(u.referrers, [{ k: "google.com", n: 90 }]);
  assert.equal(u.devices.length, 2);
  assert.deepEqual(
    u.events.map((e) => [e.k, e.n]),
    [
      ["fb_open", 0],
      ["fb_submit", 4],
      ["search_zero", 9],
      ["outbound_click", 0],
      ["map_open", 0],
    ],
  );
  assert.deepEqual(u.otherEvents, [{ k: "signup", n: 2 }]);
  assert.deepEqual(u.partial, []);

  assert.equal(calls.length, 7);
  for (const c of calls) {
    assert.equal(c.url.origin, "https://analytics.example.org");
    assert.ok(c.url.pathname.startsWith("/api/websites/site-1/"));
    assert.equal(c.headers.get("CF-Access-Client-Id"), "cf-id");
    assert.equal(c.headers.get("CF-Access-Client-Secret"), "cf-secret");
    assert.equal(c.headers.get("Authorization"), "Bearer umami-token");
    assert.ok(c.signal, "every Umami call carries a timeout");
    assert.equal(c.url.searchParams.get("endAt"), String(NOW));
  }
  // The D1 half is unaffected.
  assert.equal(s.feedback.total, 4);
});

test("missing Umami secrets read as not connected, never an error", async () => {
  const db = asnmDb();
  let called = false;
  const s = await asnmAnalyticsSummary(
    {
      ASNM_DB: db,
      UMAMI_HOST: UMAMI_ENV.UMAMI_HOST,
      UMAMI_WEBSITE_ID: UMAMI_ENV.UMAMI_WEBSITE_ID,
    },
    30,
    {
      now: NOW,
      fetcher: async () => {
        called = true;
        return Response.json({});
      },
    },
  );
  assert.equal(called, false);
  assert.equal(s.ok, true);
  assert.equal(s.umami.connected, false);
  assert.equal(s.umami.configured, false);
  assert.equal(s.beta.total, 4);
});

test("Umami answering 500 or throwing degrades to not connected", async () => {
  const db = asnmDb();
  const env = { ASNM_DB: db, ...UMAMI_ENV };
  const quiet = console.error;
  console.error = () => {};
  try {
    const down = await asnmAnalyticsSummary(env, 30, {
      now: NOW,
      fetcher: umamiFetch({ status: 500 }),
    });
    assert.equal(down.ok, true);
    assert.equal(down.umami.connected, false);
    assert.equal(down.umami.configured, true);
    assert.equal(down.feedback.total, 4);

    const thrown = await asnmAnalyticsSummary(env, 30, {
      now: NOW,
      fetcher: async () => {
        throw new Error("timed out");
      },
    });
    assert.equal(thrown.umami.connected, false);
    assert.equal(thrown.beta.total, 4);

    // Through the Worker, the endpoint still answers 200.
    const cookie = await signedIn(db);
    const original = globalThis.fetch;
    globalThis.fetch = async () => new Response("down", { status: 500 });
    try {
      const response = await worker.fetch(
        new Request("https://adapttolife.org/admin/api/asnm/analytics/summary", {
          headers: { Cookie: cookie },
        }),
        { ...env, ADMIN_AUTH_SIGNING_KEY: SECRET },
        {},
      );
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.days, 30);
      assert.equal(body.umami.connected, false);
    } finally {
      globalThis.fetch = original;
    }
  } finally {
    console.error = quiet;
  }
});

test("before migration 0030 the summary falls back to the older columns", async () => {
  const db = asnmDb({ community: false, lastSeen: false });
  const s = await asnmAnalyticsSummary({ ASNM_DB: db }, 30, { now: NOW });

  assert.equal(s.beta.total, 4);
  assert.equal(s.beta.enabled, 3);
  assert.equal(s.beta.lastSeenTracked, false);
  assert.equal(s.beta.active7, 0);
  assert.equal(s.beta.newest[0].last_seen_at, null);

  const f = s.feedback;
  assert.equal(f.community, false);
  assert.equal(f.total, 4);
  assert.equal(f.bugs, 2);
  assert.equal(f.features, 0);
  assert.equal(f.suggestions, 2, "an old enhancement counts as a suggestion");
  assert.equal(f.published, 0);
  assert.equal(f.shipped, 2);
  assert.deepEqual(f.topVoted, []);
});

test("days is limited to the console's ranges and gaps fill with zero", () => {
  assert.equal(analyticsDays("7"), 7);
  assert.equal(analyticsDays("90"), 90);
  assert.equal(analyticsDays("365"), 365);
  assert.equal(analyticsDays("5000"), 30);
  assert.equal(analyticsDays(null), 30);
  assert.deepEqual(fillDays([{ day: "2026-12-01", n: 3 }], 3, NOW), [
    { day: "2026-11-30", n: 0 },
    { day: "2026-12-01", n: 3 },
    { day: "2026-12-02", n: 0 },
  ]);
});

test("Umami credentials are never vars, so staging stays disconnected", async () => {
  const { readFileSync } = await import("node:fs");
  const text = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  // Host and site id are public and mirrored to staging like every other var.
  assert.match(text, /"UMAMI_HOST": "https:\/\/analytics\.adaptivesportsnearme\.com"/);
  assert.match(text, /"UMAMI_WEBSITE_ID": "f8135ae5-03e3-439a-82d7-17799fb09dab"/);
  // The Access service token and API token are secrets, set on production only.
  assert.doesNotMatch(
    text,
    /"UMAMI_(ACCESS_CLIENT_ID|ACCESS_CLIENT_SECRET|API_TOKEN)":/,
  );
});
