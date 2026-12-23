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

test("withD1Retry retries transient D1 errors with backoff, warns, and succeeds when D1 recovers", async (t) => {
  const warnings = [];
  t.mock.method(console, "warn", (...args) => warnings.push(args.join(" ")));
  let calls = 0;
  const waits = [];
  const value = await withD1Retry(
    async () => {
      calls++;
      if (calls < 3) {
        throw new Error("D1_ERROR: internal error; reference = e_test_123");
      }
      return "ok";
    },
    { sleep: async (ms) => waits.push(ms), random: () => 0 },
  );

  assert.equal(value, "ok");
  assert.equal(calls, 3);
  assert.deepEqual(waits, [250, 500]);
  assert.equal(warnings.length, 2, "each absorbed retry emits a console.warn");
});

test("withD1Retry gives up after MAX_ATTEMPTS on sustained D1 outages", async () => {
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
  t.mock.method(console, "warn", () => {});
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
