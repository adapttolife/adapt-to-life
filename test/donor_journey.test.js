import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import {
  buildStewardshipPayload,
  checkFundMilestones,
  donorFollowupStep,
  donorHistory,
  giftImpactLine,
  isWorkEmail,
  renderDonorFollowupEmail,
  runDonorFollowups,
  scheduleDonorFollowups,
} from "../src/donor_journey.js";
import { sendDonorThankYou } from "../src/givebutter_webhook.js";

function sqliteD1(sql) {
  const s = new DatabaseSync(":memory:");
  s.exec(sql);
  return {
    s,
    db: {
      prepare(q) {
        const stmt = s.prepare(q);
        let a = [];
        return {
          bind(...v) {
            a = v;
            return this;
          },
          async first() {
            return stmt.get(...a) ?? null;
          },
          async all() {
            return { results: stmt.all(...a) };
          },
          async run() {
            return { meta: { changes: Number(stmt.run(...a).changes) } };
          },
        };
      },
    },
  };
}

function makeDonorDb() {
  const schema =
    readFileSync(new URL("../schema/donor_gifts.sql", import.meta.url), "utf8") +
    "\nCREATE TABLE IF NOT EXISTS qr_sync_state (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT);";
  return sqliteD1(schema);
}

test("giftImpactLine maps verified amounts cleanly without calculator math or entry-fee phrasing", () => {
  const cases = [
    [{ amount: 15, recurring: false, campaignId: "683765" }, "Your $15 gift covers a night on court for one athlete."],
    [{ amount: 60, recurring: false, campaignId: "683765" }, "Your $60 gift covers four nights on court for one athlete."],
    [{ amount: 129, recurring: false, campaignId: "683765" }, "Your $129 gift covers a month of unlimited sessions for one athlete training to compete."],
    [{ amount: 225, recurring: false, campaignId: "683765" }, "Your $225 gift covers a full night on court for up to 15 athletes."],
    [{ amount: 275, recurring: false, campaignId: "683765" }, "Your $275 gift covers a full night on court for up to 15 athletes, with more toward the weeks ahead."],
    [{ amount: 15, recurring: true, campaignId: "683765" }, "Your $15 monthly gift covers a night on court every month for one athlete."],
    [{ amount: 60, recurring: true, campaignId: "683765" }, "Your $60 monthly gift covers four nights on court every month for one athlete."],
    [{ amount: 1000, recurring: false, campaignId: "683765" }, "Your $1,000 gift covers about one tournament trip for an athlete."],
    [{ amount: 100, recurring: false, campaignId: "other" }, ""],
  ];
  for (const [gift, want] of cases) {
    const got = giftImpactLine(gift);
    assert.equal(got, want);
    assert.ok(!/puts an athlete on court/i.test(got), "never entry-fee phrasing");
    assert.ok(!/×|at \$/i.test(got), "no calculator math");
  }
});

test("isWorkEmail flags work domains and ignores consumer webmail", () => {
  assert.equal(isWorkEmail("jen.shapiro@lifestyle-essentials.net"), true);
  assert.equal(isWorkEmail("cindy@818capitalgroup.com"), true);
  assert.equal(isWorkEmail("gailwol@gmail.com"), false);
  assert.equal(isWorkEmail("person@yahoo.com"), false);
  assert.equal(isWorkEmail("person@icloud.com"), false);
  assert.equal(isWorkEmail("person@att.net"), false);
});

test("buildStewardshipPayload surfaces repeat history, major-gift cue, work email, and live progress", () => {
  const payload = buildStewardshipPayload(
    {
      amount: 200,
      email: "jen@company-co.com",
      campaignTitle: "Hustle & Heart Fund",
      recurring: false,
      communicationOptIn: false,
      transactionId: "tx-2",
    },
    { priorCount: 1, priorTotal: 275 },
    { total: 11183, goal: 50000, yearRaised: 6204, yearGoal: 27180 },
  );
  assert.equal(payload["Donor history"], "Repeat donor (2 gifts, $475 total)");
  assert.match(payload["Stewardship cue"], /30 second personal thank you video/);
  assert.match(payload["Stewardship cue"], /corporate matching/);
  assert.equal(
    payload["Campaign standing"],
    "$11,183 toward $50,000 (Every week: $6,204 of $27,180)",
  );
});

test("sendDonorThankYou recognizes repeat donors and includes impact, court reel, and matching P.S.", async () => {
  const { s, db } = makeDonorDb();
  s.prepare(
    `INSERT INTO donor_gifts
      (transaction_id, first_name, last_name, email, amount, donated, campaign_id,
       campaign_title, communication_opt_in, recurring, transacted_at, email_status,
       created_at, updated_at)
     VALUES ('tx-1','Gail','Wolf','gailwol@gmail.com',275,275,'683765','Hustle & Heart Fund',
             0,0,'2026-12-05T01:18:52Z','sent','2026-12-05T01:18:52Z','2026-12-05T01:18:52Z')`,
  ).run();

  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("api.resend.com/emails")) {
      sent.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ id: "em-1" }), { status: 200 });
    }
    if (String(url).includes("api.givebutter.com/v1/campaigns/")) {
      return new Response(JSON.stringify({ raised: 2979, donors: 33 }), { status: 200 });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  try {
    const env = {
      ENV_NAME: "production",
      MAIL_TRANSPORT: "resend",
      RESEND_API_KEY: "re_test",
      MAIL_FROM_DOMAINS: "mail.adapttolife.org",
      GIVEBUTTER_API_KEY: "gb_test",
      SEND6_SET_ASIDE: "4979",
      SEND6_ONLINE_COUNTED: "1975",
      WAIVERS_DB: db,
    };
    const hist = await donorHistory(env, "gailwol@gmail.com", "tx-2");
    assert.equal(hist.priorCount, 1);
    assert.equal(hist.priorTotal, 275);

    await sendDonorThankYou(env, {
      transactionId: "tx-2",
      firstName: "Gail",
      email: "gailwol@gmail.com",
      amount: 200,
      campaignId: "683765",
      recurring: false,
      communicationOptIn: false,
    });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].from, "Alec at Adapt To Life <hello@mail.adapttolife.org>");
    assert.equal(sent[0].subject, "Thank you again for backing the crew");
    assert.match(sent[0].text, /Thank you for coming back to back the crew/);
    assert.match(sent[0].text, /\$11,183 toward our \$50,000 goal/);
    assert.match(sent[0].text, /videos\.adapttolife\.org\/watch\/crew-hype-15s/);
    assert.match(sent[0].text, /adapttolife\.org\/corporate-matching/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("scheduleDonorFollowups only enrolls communication_opt_in=1 gifts after cutoff", async () => {
  const { s, db } = makeDonorDb();
  const env = { WAIVERS_DB: db, DONOR_FOLLOWUP_CUTOFF: "2026-11-29T00:00:00Z" };

  // Opt-out donor gets nothing scheduled.
  assert.equal(
    (
      await scheduleDonorFollowups(env, {
        transactionId: "tx-optout",
        email: "no@example.com",
        communicationOptIn: false,
        recurring: false,
        transactedAt: "2026-12-05T01:00:00Z",
      })
    ).scheduled,
    0,
  );
  // Pre-cutoff donor gets nothing scheduled.
  assert.equal(
    (
      await scheduleDonorFollowups(env, {
        transactionId: "tx-old",
        email: "old@example.com",
        communicationOptIn: true,
        recurring: false,
        transactedAt: "2026-10-20T01:00:00Z",
      })
    ).scheduled,
    0,
  );
  // Opt-in one-time donor gets resend_sync, day14_impact, day45_monthly.
  assert.equal(
    (
      await scheduleDonorFollowups(env, {
        transactionId: "tx-once",
        email: "yes@example.com",
        communicationOptIn: true,
        recurring: false,
        transactedAt: "2026-12-05T01:00:00Z",
      })
    ).scheduled,
    3,
  );
  // Opt-in recurring donor skips day45_monthly.
  assert.equal(
    (
      await scheduleDonorFollowups(env, {
        transactionId: "tx-rec",
        email: "monthly@example.com",
        communicationOptIn: true,
        recurring: true,
        transactedAt: "2026-12-05T01:00:00Z",
      })
    ).scheduled,
    2,
  );
  const rows = s.prepare("SELECT transaction_id, step FROM donor_followups ORDER BY transaction_id, step").all();
  assert.deepEqual(
    rows.map((r) => `${r.transaction_id}:${r.step}`),
    [
      "tx-once:day14_impact",
      "tx-once:day45_monthly",
      "tx-once:resend_sync",
      "tx-rec:day14_impact",
      "tx-rec:resend_sync",
    ],
  );
});

test("donorFollowupStep and renderDonorFollowupEmail share unified shell with no dashes and Day-14 has zero ask", () => {
  const d14 = donorFollowupStep("day14_impact", { firstName: "Heather" });
  const d45 = donorFollowupStep("day45_monthly", { firstName: "Heather" });
  const text14 = d14.paragraphs.map((p) => (typeof p === "string" ? p : p.text)).join(" ");
  const text45 = d45.paragraphs.map((p) => (typeof p === "string" ? p : p.text)).join(" ");
  assert.ok(!/—|–/.test(text14 + text45), "no em/en dashes");
  assert.ok(!/donate/i.test(text14), "Day-14 is pure impact proof, zero ask");
  assert.ok(text45.includes("$15 a month covers a night on court every month"));

  const r14 = renderDonorFollowupEmail("day14_impact", { firstName: "Heather" }, {
    unsubUrl: "https://adapttolife.org/unsubscribe?test=1",
    postal: "Adapt To Life NFP, 1509 N Milwaukee Ave, Libertyville, IL 60048",
  });
  const r45 = renderDonorFollowupEmail("day45_monthly", { firstName: "Heather" }, {
    unsubUrl: "https://adapttolife.org/unsubscribe?test=1",
    postal: "Adapt To Life NFP, 1509 N Milwaukee Ave, Libertyville, IL 60048",
  });
  for (const r of [r14, r45]) {
    assert.ok(!/—|–/.test(r.text + r.html), "no em/en dashes in rendered follow-up");
    assert.match(r.html, /ADAPT TO LIFE/);
    assert.match(r.html, /border-top:4px solid #ff5c39/);
    assert.ok(r.html.indexOf("Hi Heather,") < r.html.indexOf("Unsubscribe"), "unsubscribe sits in footer");
  }
  assert.ok(!/donate/i.test(r14.text + r14.html), "rendered Day-14 has zero ask");
});

test("runDonorFollowups skips day45_monthly if the donor became recurring later", async () => {
  const { s, db } = makeDonorDb();
  s.prepare(
    `INSERT INTO donor_gifts
      (transaction_id, first_name, last_name, email, amount, donated, campaign_id,
       campaign_title, communication_opt_in, recurring, transacted_at, email_status,
       created_at, updated_at)
     VALUES
      ('tx-1','Sam','Lee','sam@example.com',60,60,'683765','Hustle & Heart Fund',1,0,'2026-12-01T00:00:00Z','sent','2026-12-01T00:00:00Z','2026-12-01T00:00:00Z'),
      ('tx-2','Sam','Lee','sam@example.com',15,15,'683765','Hustle & Heart Fund',1,1,'2026-12-20T00:00:00Z','sent','2026-12-20T00:00:00Z','2026-12-20T00:00:00Z')`,
  ).run();
  s.prepare(
    `INSERT INTO donor_followups
      (transaction_id, step, email, due_at, status, created_at, updated_at)
     VALUES ('tx-1','day45_monthly','sam@example.com','2027-01-15T00:00:00Z','pending','2026-12-01T00:00:00Z','2026-12-01T00:00:00Z')`,
  ).run();

  const res = await runDonorFollowups(
    {
      ENV_NAME: "production",
      MAIL_TRANSPORT: "resend",
      RESEND_API_KEY: "re_test",
      MAIL_FROM_DOMAINS: "mail.adapttolife.org",
      WAIVERS_DB: db,
    },
    { now: new Date("2027-01-16T00:00:00Z") },
  );
  assert.equal(res.skipped, 1);
  assert.equal(res.sent, 0);
  const row = s.prepare("SELECT status, last_error FROM donor_followups WHERE transaction_id='tx-1'").get();
  assert.equal(row.status, "skipped");
  assert.equal(row.last_error, "donor already recurring");
});

test("checkFundMilestones alerts hello@ once per milestone crossed", async () => {
  const { db } = makeDonorDb();
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("api.resend.com/emails")) {
      sent.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ id: "em-m" }), { status: 200 });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  try {
    const env = {
      ENV_NAME: "production",
      MAIL_TRANSPORT: "resend",
      RESEND_API_KEY: "re_test",
      MAIL_FROM_DOMAINS: "mail.adapttolife.org",
      INTAKE_INBOX: "hello@adapttolife.org",
      WAIVERS_DB: db,
    };
    const live = { total: 13000, goal: 50000, yearRaised: 8021, yearGoal: 27180, donors: 36 };
    const first = await checkFundMilestones(env, { live });
    assert.deepEqual(first.notified, ["total_12500"]);
    assert.equal(sent.length, 1);
    assert.match(sent[0].subject, /\$12,500/);
    assert.ok(!/#/.test(sent[0].text), "social caption has zero hashtags");

    // Re-running at the same level notifies nothing.
    const second = await checkFundMilestones(env, { live });
    assert.deepEqual(second.notified, []);
    assert.equal(sent.length, 1);
  } finally {
    globalThis.fetch = realFetch;
  }
});
