import { recordGift, recoverDonorEmails } from "./givebutter_webhook.js";
import { givebutterFetch } from "./givebutter_fetch.js";
import { withD1Retry } from "./d1_retry.js";

const TRANSACTIONS_API = "https://api.givebutter.com/v1/transactions";
const MAX_STABILIZATION_PASSES = 3;
const MAX_PAGES_PER_PASS = 100;

// The webhook is a latency optimization. This scheduled reconciliation is the
// completion owner: every successful Givebutter transaction at or after ATL's
// explicit activation boundary must exist in donor_gifts, regardless of webhook
// delivery. The transaction id is the idempotency key shared by both paths.
export async function reconcileGivebutterTransactions(env, opts = {}) {
  const out = {
    ok: false,
    passes: 0,
    pages: 0,
    scanned: 0,
    eligible: 0,
    written: 0,
    error: null,
  };
  if (!env.WAIVERS_DB) {
    out.error = "no D1 binding";
    return out;
  }
  if (!env.GIVEBUTTER_API_KEY) {
    out.error = "no GIVEBUTTER_API_KEY";
    return out;
  }
  if (!env.GIVEBUTTER_DONOR_CUTOFF) {
    out.error = "no GIVEBUTTER_DONOR_CUTOFF";
    return out;
  }

  const cutoff = new Date(env.GIVEBUTTER_DONOR_CUTOFF);
  const before = new Date(opts.before || Date.now());
  if (!Number.isFinite(cutoff.getTime())) {
    out.error = "invalid GIVEBUTTER_DONOR_CUTOFF";
    return out;
  }
  if (!Number.isFinite(before.getTime())) {
    out.error = "invalid reconciliation upper bound";
    return out;
  }

  const fetcher = opts.fetch || fetch;
  const sleep = opts.sleep;
  const retryOpts = sleep ? { sleep } : undefined;
  const providerAfter = new Date(cutoff.getTime() - 1).toISOString();
  const providerBefore = before.toISOString();
  const ensured = new Set();
  const state = { knownIds: null };
  let priorSignature = null;

  try {
    for (let pass = 1; pass <= MAX_STABILIZATION_PASSES; pass++) {
      out.passes = pass;
      const ids = await scanStableRange({
        env,
        fetcher,
        sleep,
        retryOpts,
        cutoff,
        before,
        providerAfter,
        providerBefore,
        ensured,
        state,
        out,
      });
      const signature = [...ids].sort().join("\n");
      if (signature === priorSignature) {
        out.ok = true;
        return out;
      }
      priorSignature = signature;
    }
    out.error = "givebutter collection did not stabilize";
    return out;
  } catch (err) {
    out.error = String(err?.message || err);
    return out;
  }
}

async function loadKnownTransactionIds(env, retryOpts) {
  const res = await withD1Retry(
    () => env.WAIVERS_DB.prepare("SELECT transaction_id FROM donor_gifts").all(),
    retryOpts,
  );
  return new Set(
    (res?.results || [])
      .map((row) => String(row?.transaction_id ?? "").trim())
      .filter(Boolean),
  );
}

async function scanStableRange({
  env,
  fetcher,
  sleep,
  retryOpts,
  cutoff,
  before,
  providerAfter,
  providerBefore,
  ensured,
  state,
  out,
}) {
  const ids = new Set();
  for (let page = 1; ; page++) {
    const url = new URL(TRANSACTIONS_API);
    url.searchParams.set("per_page", "100");
    url.searchParams.set("page", String(page));
    url.searchParams.set("transactedAfter", providerAfter);
    url.searchParams.set("transactedBefore", providerBefore);
    url.searchParams.set("sortByDesc", "transacted_at");
    const response = await givebutterFetch(
      url,
      {
        headers: {
          Authorization: `Bearer ${env.GIVEBUTTER_API_KEY}`,
          Accept: "application/json",
        },
      },
      { fetch: fetcher, sleep },
    );
    if (!response.ok) throw new Error(`givebutter ${response.status}`);
    const body = await response.json();
    if (
      !Array.isArray(body.data) ||
      !Number.isInteger(body.meta?.current_page) ||
      !Number.isInteger(body.meta?.last_page) ||
      body.meta.current_page !== page ||
      body.meta.last_page < page
    ) {
      throw new Error("invalid givebutter pagination");
    }
    if (body.meta.last_page > MAX_PAGES_PER_PASS) {
      throw new Error("givebutter pagination exceeds Cloudflare budget");
    }
    out.pages++;

    for (const transaction of body.data) {
      out.scanned++;
      if (transaction?.status !== "succeeded") continue;
      const transactedAt = new Date(transaction.transacted_at);
      if (!Number.isFinite(transactedAt.getTime()))
        throw new Error("invalid transaction timestamp");
      if (transactedAt < cutoff || transactedAt >= before) continue;
      const id = String(transaction.id ?? "").trim();
      if (!id) throw new Error("missing transaction id");
      ids.add(id);
      if (ensured.has(id)) continue;
      out.eligible++;
      if (state.knownIds === null) {
        state.knownIds = await loadKnownTransactionIds(env, retryOpts);
      }
      // Safe to skip: recordGift is a no-op for existing transaction_id rows
      // (ON CONFLICT DO NOTHING, with all side effects gated on inserted).
      if (!state.knownIds.has(id)) {
        const gift = await recordGift(env, transaction, retryOpts);
        state.knownIds.add(id);
        if (gift.inserted) out.written++;
      }
      ensured.add(id);
    }

    if (page >= body.meta.last_page) return ids;
  }
}

// One scheduled owner sequences discovery before closure. A Givebutter outage is
// preserved as a red receipt, but cannot strand transactions already durable in
// D1: email recovery still runs. The Google Sheet CRM reads donor_gifts directly,
// so there is no second projection to close (ClickUp was retired 2026-10-02).
export async function reconcileDonorJourney(env, opts = {}) {
  const retryOpts = opts.sleep ? { sleep: opts.sleep } : undefined;
  const reconcile =
    opts.reconcile || ((e) => reconcileGivebutterTransactions(e, retryOpts));
  const recoverEmails = opts.recoverEmails || ((e) => recoverDonorEmails(e, retryOpts));
  const writeReceipt =
    opts.writeReceipt || ((e, r) => persistDonorJourneyReceipt(e, r, retryOpts));

  const reconciliation = await outcome(() => reconcile(env));
  const email = await outcome(() => recoverEmails(env));
  const base = {
    ok: reconciliation.ok === true && email.ok === true,
    completedAt: new Date().toISOString(),
    reconciliation,
    email,
  };
  const receipt = await outcome(() => writeReceipt(env, receiptPayload(base)));
  return { ...base, ok: base.ok && receipt.ok === true, receipt };
}

export async function persistDonorJourneyReceipt(env, receipt, opts = {}) {
  if (!env.WAIVERS_DB) return { ok: false, error: "no D1 binding" };
  const retryOpts = opts.sleep ? { sleep: opts.sleep } : undefined;
  await withD1Retry(
    () =>
      env.WAIVERS_DB.prepare(
        `INSERT INTO qr_sync_state (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
         WHERE qr_sync_state.updated_at IS NULL OR excluded.updated_at >= qr_sync_state.updated_at`,
      )
        .bind(
          "givebutter_donor_journey_last_receipt",
          JSON.stringify(receipt),
          receipt.completedAt,
        )
        .run(),
    retryOpts,
  );
  return { ok: true, completedAt: receipt.completedAt };
}

function receiptPayload(result) {
  return {
    version: 2,
    ok: result.ok,
    completedAt: result.completedAt,
    reconciliation: pick(result.reconciliation, [
      "ok",
      "passes",
      "pages",
      "scanned",
      "eligible",
      "written",
      "error",
    ]),
    email: pick(result.email, ["ok", "scanned", "sent", "queued", "failed", "error"]),
  };
}

function pick(source, keys) {
  return Object.fromEntries(
    keys.filter((key) => source?.[key] !== undefined).map((key) => [key, source[key]]),
  );
}

async function outcome(fn) {
  try {
    const result = await fn();
    return result && typeof result === "object" ? result : { ok: true };
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}
