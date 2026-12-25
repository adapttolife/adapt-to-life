import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { isTransientD1Error, withD1Retry, MAX_ATTEMPTS } from "../src/d1_retry.js";
import {
  reconcileDonorJourney,
  reconcileGivebutterTransactions,
  persistDonorJourneyReceipt,
} from "../src/givebutter_reconcile.js";
import { recoverDonorEmails } from "../src/givebutter_webhook.js";
import {
  hasRefundForTransaction,
  scheduleDonorFollowups,
} from "../src/donor_journey.js";
import { syncGifts } from "../src/qr_gifts.js";
import { sweepSignups } from "../src/newsletter.js";
import { runWelcomeSeries } from "../src/newsletter-series.js";
import { sweepGovernance } from "../src/governance.js";
import { sweepCrew } from "../src/crew.js";
import { sweepForms } from "../src/forms.js";
import { recoverOriginals } from "../src/form-records.js";
import { sweepIntake } from "../src/intake.js";
import { sweepWaiverEmails, runDriveBacklog } from "../src/waiver.js";
import { runShopCrmBacklog, runShopNewsletterBacklog } from "../src/shop_contact.js";

test("isTransientD1Error matches Cloudflare D1 platform blips and rejects SQL/schema errors", () => {
  for (const msg of [
    "D1_ERROR: internal error; reference = e_synthetic_00000000000000000000000000000000",
    "D1_ERROR: Internal error while starting up D1 DB storage caused object to be reset; reference = abc",
    "D1_ERROR: Cannot resolve D1 DB due to transient issue on remote node.",
    "D1_ERROR: D1 DB is overloaded. Too many requests queued.",
    "D1_ERROR: Network connection lost.",
    "D1_ERROR: Worker was reset because its code was updated.",
  ]) {
    assert.equal(isTransientD1Error(new Error(msg)), true, msg);
  }

  for (const msg of [
    "D1_ERROR: UNIQUE constraint failed: donor_gifts.transaction_id",
    "D1_ERROR: no such table: donor_gifts",
    'D1_ERROR: near "SELEC": syntax error',
    "givebutter 503",
    "internal error",
  ]) {
    assert.equal(isTransientD1Error(new Error(msg)), false, msg);
  }
  assert.equal(isTransientD1Error(null), false);
});

test("withD1Retry retries transient D1 errors with backoff, logs at info without error keywords, and succeeds when D1 recovers", async (t) => {
  const logs = [];
  const warnings = [];
  const errors = [];
  t.mock.method(console, "log", (...args) => logs.push(args.join(" ")));
  t.mock.method(console, "warn", (...args) => warnings.push(args.join(" ")));
  t.mock.method(console, "error", (...args) => errors.push(args.join(" ")));
  let calls = 0;
  const waits = [];
  const value = await withD1Retry(
    async () => {
      calls++;
      if (calls < 4) {
        throw new Error("D1_ERROR: internal error; reference = e_test_123");
      }
      return "ok";
    },
    { sleep: async (ms) => waits.push(ms), random: () => 0 },
  );

  assert.equal(MAX_ATTEMPTS, 4);
  assert.equal(value, "ok");
  assert.equal(calls, 4);
  assert.deepEqual(waits, [500, 1000, 2000]);
  assert.equal(logs.length, 3, "each absorbed retry emits an info console.log");
  assert.equal(warnings.length, 0, "absorbed retries must not emit console.warn");
  assert.equal(errors.length, 0, "absorbed retries must not emit console.error");
  for (const line of logs) {
    assert.doesNotMatch(
      line,
      /error|d1_error/i,
      "retry info log avoids error keywords that trigger log-based issue alerts",
    );
  }
});

test("withD1Retry gives up after MAX_ATTEMPTS on sustained D1 outages", async (t) => {
  t.mock.method(console, "log", () => {});
  let calls = 0;
  await assert.rejects(
    withD1Retry(
      async () => {
        calls++;
        throw new Error("D1_ERROR: internal error; reference = e_test_stuck");
      },
      { sleep: async () => {} },
    ),
    /D1_ERROR: internal error/,
  );
  assert.equal(calls, MAX_ATTEMPTS);
});

test("withD1Retry fails immediately on non-transient SQL errors without sleeping", async () => {
  let calls = 0;
  let slept = false;
  await assert.rejects(
    withD1Retry(
      async () => {
        calls++;
        throw new Error("D1_ERROR: no such column: bogus");
      },
      { sleep: async () => (slept = true) },
    ),
    /no such column/,
  );
  assert.equal(calls, 1);
  assert.equal(slept, false);
});

test("donor journey reconciliation recovers from a transient D1 internal error", async () => {
  const gifts = new Map([["existing-1", true]]);
  const receipts = [];
  let knownAttempts = 0;
  let insertAttempts = 0;
  let emailSelectAttempts = 0;
  let receiptAttempts = 0;

  const db = {
    prepare(sql) {
      let args = [];
      return {
        bind(...values) {
          args = values;
          return this;
        },
        async all() {
          if (/SELECT transaction_id FROM donor_gifts/.test(sql)) {
            knownAttempts++;
            if (knownAttempts === 1) {
              throw new Error("D1_ERROR: internal error; reference = e_load");
            }
            return {
              results: [...gifts.keys()].map((transaction_id) => ({ transaction_id })),
            };
          }
          if (/RETURNING transaction_id, email/.test(sql)) return { results: [] };
          if (/FROM donor_gifts\s+WHERE attempt_count/.test(sql)) {
            emailSelectAttempts++;
            if (emailSelectAttempts === 1) {
              throw new Error("D1_ERROR: internal error; reference = e_email");
            }
            return { results: [] };
          }
          return { results: [] };
        },
        async first() {
          if (/COALESCE\(SUM\(CASE WHEN email_status/.test(sql)) {
            return { queued: 0, failed: 0 };
          }
          return null;
        },
        async run() {
          if (/INSERT INTO donor_gifts/.test(sql)) {
            insertAttempts++;
            if (insertAttempts === 1) {
              throw new Error("D1_ERROR: internal error; reference = e_insert");
            }
            gifts.set(String(args[0]), true);
            return { meta: { changes: 1 } };
          }
          if (/INSERT INTO qr_sync_state/.test(sql)) {
            receiptAttempts++;
            if (receiptAttempts === 1) {
              throw new Error("D1_ERROR: internal error; reference = e_receipt");
            }
            receipts.push(JSON.parse(String(args[1])));
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 0 } };
        },
      };
    },
  };

  const env = {
    WAIVERS_DB: db,
    GIVEBUTTER_API_KEY: "test-key",
    GIVEBUTTER_DONOR_CUTOFF: "2026-08-08T22:40:55Z",
    SEND_EMAIL: { send: async () => {} },
  };

  const fetcher = async () =>
    new Response(
      JSON.stringify({
        data: [
          {
            id: "existing-1",
            status: "succeeded",
            email: "old@example.org",
            amount: 50,
            donated: 50,
            campaign_id: "683765",
            transacted_at: "2026-08-10T12:00:00Z",
          },
          {
            id: "new-2",
            status: "succeeded",
            email: "new@example.org",
            amount: 25,
            donated: 25,
            campaign_id: "683765",
            transacted_at: "2026-12-23T16:30:00Z",
          },
        ],
        meta: { current_page: 1, last_page: 1 },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );

  const result = await reconcileDonorJourney(env, {
    sleep: async () => {},
    reconcile: (e) =>
      reconcileGivebutterTransactions(e, { fetch: fetcher, sleep: async () => {} }),
  });

  assert.equal(result.ok, true);
  assert.equal(result.reconciliation.ok, true);
  assert.equal(result.reconciliation.eligible, 2);
  assert.equal(result.reconciliation.written, 1);
  assert.equal(result.email.ok, true);
  assert.equal(result.receipt.ok, true);
  assert.equal(knownAttempts, 2, "preloading known IDs retried once");
  assert.equal(insertAttempts, 2, "only the new gift hit INSERT (and retried once)");
  assert.equal(emailSelectAttempts, 2, "email recovery query retried once");
  assert.equal(receiptAttempts, 2, "receipt upsert retried once");
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].ok, true);
});

test("sustained D1 outage still fails reconciliation loudly", async () => {
  const brokenDb = {
    prepare() {
      return {
        bind() {
          return this;
        },
        async all() {
          throw new Error("D1_ERROR: internal error; reference = e_always_down");
        },
        async first() {
          throw new Error("D1_ERROR: internal error; reference = e_always_down");
        },
        async run() {
          throw new Error("D1_ERROR: internal error; reference = e_always_down");
        },
      };
    },
  };
  const env = {
    WAIVERS_DB: brokenDb,
    GIVEBUTTER_API_KEY: "test-key",
    GIVEBUTTER_DONOR_CUTOFF: "2026-08-08T22:40:55Z",
    SEND_EMAIL: { send: async () => {} },
  };
  const fetcher = async () =>
    new Response(
      JSON.stringify({
        data: [
          {
            id: "tx-1",
            status: "succeeded",
            email: "a@example.org",
            amount: 50,
            donated: 50,
            campaign_id: "683765",
            transacted_at: "2026-12-23T16:30:00Z",
          },
        ],
        meta: { current_page: 1, last_page: 1 },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );

  const rec = await reconcileGivebutterTransactions(env, {
    fetch: fetcher,
    sleep: async () => {},
  });
  assert.equal(rec.ok, false);
  assert.match(rec.error, /D1_ERROR: internal error/);

  await assert.rejects(
    recoverDonorEmails(env, { sleep: async () => {} }),
    /D1_ERROR: internal error/,
  );

  await assert.rejects(
    persistDonorJourneyReceipt(
      env,
      { ok: false, completedAt: "2026-12-23T16:40:42Z" },
      {
        sleep: async () => {},
      },
    ),
    /D1_ERROR: internal error/,
  );
});

test("QR gift sync recovers from a transient D1 internal error", async () => {
  let slugAttempts = 0;
  let watermarkAttempts = 0;
  const db = {
    prepare(sql) {
      return {
        bind() {
          return this;
        },
        async all() {
          slugAttempts++;
          if (slugAttempts === 1) {
            throw new Error("D1_ERROR: internal error; reference = e_qr_slugs");
          }
          return { results: [{ slug: "chair" }] };
        },
        async first() {
          return null;
        },
        async run() {
          if (/INSERT INTO qr_sync_state/.test(sql)) {
            watermarkAttempts++;
            if (watermarkAttempts === 1) {
              throw new Error(
                "D1_ERROR: Internal error while starting up D1 DB storage caused object to be reset",
              );
            }
          }
          return { meta: { changes: 1 } };
        },
      };
    },
  };
  const fetcher = async () =>
    new Response(
      JSON.stringify({
        data: [
          {
            id: "tx-qr-1",
            status: "succeeded",
            amount: 50,
            donated: 50,
            transacted_at: "2026-12-23T16:00:00Z",
            utm_parameters: { utm_campaign: "qr-chair" },
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );

  const result = await syncGifts(
    { WAIVERS_DB: db, GIVEBUTTER_API_KEY: "test-key" },
    { fetch: fetcher, sleep: async () => {} },
  );
  assert.equal(result.ok, true);
  assert.equal(result.written, 1);
  assert.equal(slugAttempts, 2);
  assert.equal(watermarkAttempts, 2);
});

test("refund lookup and followup scheduling retry transient D1 errors instead of silently skipping", async (t) => {
  t.mock.method(console, "log", () => {});
  let refundAttempts = 0;
  let followupAttempts = 0;
  const db = {
    prepare(sql) {
      return {
        bind() {
          return this;
        },
        async first() {
          if (/FROM donor_refunds/.test(sql)) {
            refundAttempts++;
            if (refundAttempts === 1) {
              throw new Error("D1_ERROR: internal error; reference = e_refund");
            }
            return { yes: 1 };
          }
          return null;
        },
        async run() {
          if (/INSERT INTO donor_followups/.test(sql)) {
            followupAttempts++;
            if (followupAttempts === 1) {
              throw new Error("D1_ERROR: internal error; reference = e_followup");
            }
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 0 } };
        },
      };
    },
  };

  const refunded = await hasRefundForTransaction({ WAIVERS_DB: db }, "tx-refund", {
    sleep: async () => {},
  });
  assert.equal(refunded, true);
  assert.equal(refundAttempts, 2);

  const scheduled = await scheduleDonorFollowups(
    { WAIVERS_DB: db },
    {
      transactionId: "tx-optin",
      email: "donor@example.org",
      communicationOptIn: true,
      recurring: true,
      transactedAt: "2026-12-23T16:00:00Z",
    },
    { sleep: async () => {} },
  );
  assert.equal(scheduled.scheduled, 2);
  assert.equal(followupAttempts, 3, "first step retried once, second step ran once");
});

const noSleep = { sleep: async () => {}, random: () => 0 };

test("sweepSignups retries transient D1 network loss and skips UPDATE RETURNING in steady state", async (t) => {
  t.mock.method(console, "log", () => {});
  let stuckChecks = 0;
  let dueChecks = 0;
  let updates = 0;
  const db = {
    prepare(sql) {
      return {
        bind() {
          return this;
        },
        async first() {
          if (/SELECT 1 FROM newsletter_signups/.test(sql)) {
            stuckChecks++;
            if (stuckChecks === 1)
              throw new Error("D1_ERROR: Network connection lost.");
            return null;
          }
          return null;
        },
        async all() {
          if (/UPDATE newsletter_signups/.test(sql)) {
            updates++;
            return { results: [] };
          }
          if (/SELECT brand,email FROM newsletter_signups/.test(sql)) {
            dueChecks++;
            if (dueChecks === 1) throw new Error("D1_ERROR: Network connection lost.");
            return { results: [] };
          }
          return { results: [] };
        },
      };
    },
  };

  const out = await sweepSignups(
    { AGENT_MAIL_DB: db, RESEND_API_KEY: "re_test" },
    { retryOpts: noSleep },
  );
  assert.deepEqual(out, { processed: 0 });
  assert.equal(stuckChecks, 2);
  assert.equal(dueChecks, 2);
  assert.equal(updates, 0, "idle tick skips UPDATE ... RETURNING");
});

test("sweepSignups does not blindly retry UPDATE RETURNING when a stuck running row exists", async (t) => {
  t.mock.method(console, "log", () => {});
  let updates = 0;
  const db = {
    prepare(sql) {
      return {
        bind() {
          return this;
        },
        async first() {
          if (/SELECT 1 FROM newsletter_signups/.test(sql)) return { 1: 1 };
          return null;
        },
        async all() {
          if (/UPDATE newsletter_signups/.test(sql)) {
            updates++;
            throw new Error("D1_ERROR: Network connection lost.");
          }
          return { results: [] };
        },
      };
    },
  };

  await assert.rejects(
    sweepSignups(
      { AGENT_MAIL_DB: db, RESEND_API_KEY: "re_test" },
      { retryOpts: noSleep },
    ),
    /Network connection lost/,
  );
  assert.equal(
    updates,
    1,
    "UPDATE ... RETURNING runs once so review alerts are never lost",
  );
});

test("sibling scheduled cron sweepers recover from transient D1 errors", async (t) => {
  t.mock.method(console, "log", () => {});
  const failOnce = (msg = "D1_ERROR: Network connection lost.") => {
    const counts = new Map();
    return (key) => {
      const n = (counts.get(key) || 0) + 1;
      counts.set(key, n);
      if (n === 1) throw new Error(msg);
      return n;
    };
  };

  // 1. runWelcomeSeries
  const welcomeStep = failOnce();
  const welcomeDb = {
    prepare(sql) {
      return {
        bind() {
          return this;
        },
        async all() {
          welcomeStep(sql);
          return { results: [] };
        },
      };
    },
  };
  const welcomeOut = await runWelcomeSeries(
    {
      AGENT_MAIL_DB: welcomeDb,
      RESEND_API_KEY: "re_test",
      WELCOME_SERIES: "on",
      NEWSLETTER_UNSUB_SECRET: "secret",
    },
    { retryOpts: noSleep },
  );
  assert.deepEqual(welcomeOut, { ok: true, due: 0, sent: 0, failed: 0 });

  // 2. sweepGovernance
  const govStep = failOnce("D1_ERROR: internal error; reference = e_gov");
  let govUpdates = 0;
  const govDb = {
    prepare(sql) {
      return {
        bind() {
          return this;
        },
        async run() {
          if (/^\s*UPDATE\b/i.test(sql)) govUpdates++;
          govStep(sql);
          return { meta: { changes: 0 } };
        },
        async first() {
          govStep(sql);
          return null;
        },
        async all() {
          govStep(sql);
          return { results: [] };
        },
      };
    },
  };
  const govOut = await sweepGovernance({ GOV_DB: govDb }, { retryOpts: noSleep });
  assert.deepEqual(govOut, { emails: 0, invited: 0, finalized: 0, archives: 0 });
  assert.equal(govUpdates, 0, "idle governance sweep issues zero UPDATE writes");

  // 3. sweepCrew
  let crewBatches = 0;
  const crewDb = {
    prepare() {
      return {
        bind() {
          return this;
        },
      };
    },
    async batch() {
      crewBatches++;
      if (crewBatches === 1) throw new Error("D1_ERROR: Network connection lost.");
      return [];
    },
  };
  await sweepCrew({ CREW_DB: crewDb }, Date.now(), noSleep);
  assert.equal(crewBatches, 2);

  // 4. sweepForms + recoverOriginals (called directly so Promise.allSettled cannot mask failure)
  const formsCounts = new Map();
  const formsStep = (sql) => {
    const n = (formsCounts.get(sql) || 0) + 1;
    formsCounts.set(sql, n);
    if (n === 1) throw new Error("D1_ERROR: Network connection lost.");
    return n;
  };
  let formReturningUpdates = 0;
  const formsDb = {
    prepare(sql) {
      return {
        bind() {
          return this;
        },
        async run() {
          formsStep(sql);
          return { meta: { changes: 0 } };
        },
        async first() {
          formsStep(sql);
          return null;
        },
        async all() {
          if (/RETURNING/.test(sql)) formReturningUpdates++;
          formsStep(sql);
          return { results: [] };
        },
      };
    },
  };
  await sweepForms({ WAIVERS_DB: formsDb }, { retryOpts: noSleep });
  assert.equal(formReturningUpdates, 0);
  const origCounts = new Map();
  const origDb = {
    prepare(sql) {
      return {
        bind() {
          return this;
        },
        async first() {
          const n = (origCounts.get(sql) || 0) + 1;
          origCounts.set(sql, n);
          if (n === 1) throw new Error("D1_ERROR: Network connection lost.");
          return null;
        },
        async all() {
          if (/RETURNING/.test(sql)) formReturningUpdates++;
          const n = (origCounts.get(sql) || 0) + 1;
          origCounts.set(sql, n);
          if (n === 1) throw new Error("D1_ERROR: Network connection lost.");
          return { results: [] };
        },
      };
    },
  };
  await recoverOriginals({ WAIVERS_DB: origDb }, { retryOpts: noSleep });
  assert.equal(formReturningUpdates, 0);
  assert.equal(origCounts.size, 2, "recoverOriginals ran stuck check + due select");
  for (const count of origCounts.values()) assert.equal(count, 2);

  // 5. sweepIntake
  const intakeStep = failOnce();
  const intakeDb = {
    prepare(sql) {
      return {
        bind() {
          return this;
        },
        async run() {
          intakeStep(sql);
          return { meta: { changes: 0 } };
        },
        async all() {
          intakeStep(sql);
          return { results: [] };
        },
      };
    },
  };
  const intakeOut = await sweepIntake({ INTAKE: intakeDb }, 25, noSleep);
  assert.deepEqual(intakeOut, { swept: 0, sent: 0, failed: 0 });

  // 6. sweepWaiverEmails & runDriveBacklog (including retention DELETE)
  const waiverCounts = new Map();
  const waiverStep = (sql) => {
    const n = (waiverCounts.get(sql) || 0) + 1;
    waiverCounts.set(sql, n);
    if (n === 1) throw new Error("D1_ERROR: Network connection lost.");
    return n;
  };
  let waiverReturningUpdates = 0;
  let retentionDeletes = 0;
  const waiverDb = {
    prepare(sql) {
      return {
        bind() {
          return this;
        },
        async run() {
          if (/DELETE FROM waiver_documents/.test(sql)) retentionDeletes++;
          waiverStep(sql);
          return { meta: { changes: 0 } };
        },
        async first() {
          waiverStep(sql);
          return null;
        },
        async all() {
          if (/RETURNING/.test(sql)) waiverReturningUpdates++;
          waiverStep(sql);
          return { results: [] };
        },
      };
    },
  };
  const waiverOut = await sweepWaiverEmails(
    { WAIVERS_DB: waiverDb },
    { retryOpts: noSleep },
  );
  assert.deepEqual(waiverOut, { processed: 0 });
  assert.equal(waiverReturningUpdates, 0);

  const driveOut = await runDriveBacklog(
    { WAIVERS_DB: waiverDb, GOOGLE_SA_JSON: "{}", WAIVERS_DRIVE_ID: "drive-1" },
    { retryOpts: noSleep },
  );
  assert.deepEqual(driveOut, { retried: 0 });
  assert.equal(
    retentionDeletes,
    2,
    "retention DELETE retried once on transient D1 error",
  );

  // 7. runShopCrmBacklog & runShopNewsletterBacklog
  const shopStep = failOnce();
  let shopErrors = 0;
  t.mock.method(console, "error", () => {
    shopErrors++;
  });
  const shopDb = {
    prepare(sql) {
      return {
        async all() {
          shopStep(sql);
          return { results: [] };
        },
      };
    },
  };
  await runShopCrmBacklog(
    { WAIVERS_DB: shopDb, GOOGLE_SA_JSON: "{}" },
    { retryOpts: noSleep },
  );
  await runShopNewsletterBacklog(
    { WAIVERS_DB: shopDb, GOOGLE_SA_JSON: "{}" },
    { retryOpts: noSleep },
  );
  assert.equal(shopErrors, 0, "transient D1 errors in shop backlogs are absorbed");
});

test("sweepGovernance runs reclaim and redaction UPDATEs only when needed and isolates item errors", async (t) => {
  t.mock.method(console, "log", () => {});
  const errors = [];
  t.mock.method(console, "error", (...args) => errors.push(args.join(" ")));

  const seenUpdates = [];
  const attempts = new Map();
  let emailClaims = 0;
  let reachedArchiveSelect = false;

  const db = {
    prepare(sql) {
      const normalized = sql.replace(/\s+/g, " ").trim();
      return {
        bind() {
          return this;
        },
        async first() {
          if (
            normalized.startsWith(
              "SELECT 1 FROM gov_email_outbox WHERE status = 'running'",
            )
          ) {
            return { 1: 1 };
          }
          if (
            normalized.startsWith(
              "SELECT 1 FROM gov_email_outbox WHERE status = 'failed'",
            )
          ) {
            return { 1: 1 };
          }
          if (normalized.startsWith("UPDATE gov_email_outbox SET status = 'running'")) {
            emailClaims++;
            if (emailClaims === 1) {
              throw new Error("D1_ERROR: internal error; reference = e_item_fail");
            }
            return null;
          }
          return null;
        },
        async run() {
          const n = (attempts.get(normalized) || 0) + 1;
          attempts.set(normalized, n);
          if (n === 1)
            throw new Error("D1_ERROR: internal error; reference = e_upd_retry");
          seenUpdates.push(normalized);
          return { meta: { changes: 1 } };
        },
        async all() {
          if (
            normalized.startsWith(
              "SELECT id FROM gov_email_outbox WHERE status = 'pending'",
            )
          ) {
            return { results: [{ id: "mail-1" }, { id: "mail-2" }] };
          }
          if (normalized.includes("drive_attempts < ?")) {
            reachedArchiveSelect = true;
          }
          return { results: [] };
        },
      };
    },
  };

  const out = await sweepGovernance({ GOV_DB: db }, { retryOpts: noSleep });
  assert.deepEqual(out, { emails: 0, invited: 0, finalized: 0, archives: 0 });
  assert.equal(
    seenUpdates.length,
    2,
    "reclaim and redaction UPDATEs both run (and recover from transient D1 error) when rows exist",
  );
  assert.equal(emailClaims, 2, "second due email still runs after first item throws");
  assert.equal(
    reachedArchiveSelect,
    true,
    "later sweep stages still run after an individual email item throws",
  );
  assert.equal(errors.length, 1);
  assert.match(errors[0], /sweepGovernance email failed: mail-1/);
});
