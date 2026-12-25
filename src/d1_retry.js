// One door for retrying transient Cloudflare D1 platform errors on idempotent
// operations.
//
// Cloudflare D1 occasionally returns transient internal/storage errors during
// Durable Object restarts or migrations (typically 1-3s). Retrying with bounded
// backoff absorbs brief blips without hiding sustained outages or SQL/schema
// bugs. Absorbed retries log at info level without error keywords so log-based
// issue trackers only alert when retries are exhausted.

export const MAX_ATTEMPTS = 4;
const BASE_BACKOFF_MS = 500;
const JITTER_MS = 200;

const TRANSIENT_D1_RE =
  /D1_ERROR:\s*(?:internal error|Internal error while starting up D1 DB|Cannot resolve D1 DB due to transient issue|.*(?:storage caused object to be reset|overloaded|temporarily unavailable|network connection lost|reset because its code was updated))/i;

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function isTransientD1Error(err) {
  if (!err) return false;
  const parts = [err?.message, err?.cause?.message, typeof err === "string" ? err : ""];
  return parts.some((text) => typeof text === "string" && TRANSIENT_D1_RE.test(text));
}

export async function withD1Retry(fn, opts = {}) {
  const {
    maxAttempts = MAX_ATTEMPTS,
    sleep = defaultSleep,
    random = Math.random,
  } = opts || {};

  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (!isTransientD1Error(err) || attempt >= maxAttempts) throw err;
      const delay =
        BASE_BACKOFF_MS * 2 ** (attempt - 1) + Math.floor(random() * JITTER_MS);
      console.log(
        `d1_retry: transient D1 blip on attempt ${attempt}/${maxAttempts}, retrying in ${delay}ms`,
      );
      await sleep(delay);
    }
  }
}
