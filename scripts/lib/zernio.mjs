// scripts/lib/zernio.mjs: Zernio API v2 SDK client and safety helpers for Adapt To Life.
// Uses @zernio/node's `client.v2` namespace (https://api.zernio.com/v2).
// Never hardcodes secrets: reads ZERNIO_API_KEY from env, or optionally from
// 1Password ("Zernio API Keys" in the Engineering vault) in memory only.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import Zernio, { ZernioV2Error, ZernioV2JobError } from "@zernio/node";

export { ZernioV2Error, ZernioV2JobError };

export const OP_ITEM_NAME = "Zernio API Keys";
export const OP_VAULT_NAME = "Engineering";
export const OP_FIELD_LABEL = "credential";
export const MIN_SCHEDULE_LEAD_MS = 10 * 60 * 1000;
export const DEFAULT_TIMEZONE = "America/Chicago";
export const MAX_METRICS_WINDOW_DAYS = 365;
export const MAX_ACCOUNT_SCOPE_BATCH = 25;
export const WATCH_HUB_VIDEO_RE = /^https:\/\/videos\.adapttolife\.org\/v\/[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?\.mp4$/;
export const WATCH_HUB_POSTER_RE = /^https:\/\/videos\.adapttolife\.org\/poster\/[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?\.jpg$/;
export const PUBLIC_IMAGE_JPEG_RE =
  /^https:\/\/(?:videos\.adapttolife\.org\/(?:poster|i)\/|adapttolife\.org\/images\/|media\.zernio\.com\/)[^\s"']+\.jpe?g$/i;
const DRIVE_HOST_RE = /(?:^|\.)(?:drive|docs)\.google\.com$/i;
const VIDEO_EXT_RE = /\.(?:mp4|mov|m4v|webm)$/i;
const IMAGE_EXT_RE = /\.(?:jpe?g|png|webp|gif)$/i;

const CANONICAL_PLATFORMS = new Set(["instagram", "facebook", "linkedin", "twitter", "youtube"]);
const STAGE_A_FORBIDDEN_KEYS = [
  "publishNow",
  "scheduledFor",
  "requiresApproval",
  "queuedFromProfile",
  "queueId",
  "dryRun",
];
const STAGE_A_ALLOWED_INPUT_KEYS = new Set([
  "content",
  "title",
  "platforms",
  "mediaItems",
  "isDraft",
  "externalId",
  "tags",
  "mentions",
  "metadata",
  "profileId",
  "visibility",
]);
const STAGE_A_ALLOWED_PLATFORM_KEYS = new Set([
  "platform",
  "accountId",
  "customContent",
  "customMedia",
  "platformOptions",
]);
const IG_ALLOWED_PLATFORM_OPTIONS = new Set([
  "contentType",
  "shareToFeed",
  "collaborators",
  "userTags",
  "locationId",
  "thumbnailUrl",
  "thumbOffset",
  "audioName",
  "firstComment",
  "trialParams",
  "isAiGenerated",
  "commentsEnabled",
  "muteAudio",
  "audioConfiguration",
  "poll",
  "isPaidPartnership",
  "brandedContentSponsors",
]);
const IG_STORY_ALLOWED_OPTIONS = new Set(["contentType", "userTags", "isAiGenerated", "muteAudio"]);
const UUID_NAMESPACE_URL = Buffer.from("6ba7b8119dad11d180b400c04fd430c8", "hex");

export function normalizeZernioPlatform(raw) {
  const key = String(raw || "").trim().toLowerCase();
  if (key === "x" || key === "twitter") return "twitter";
  if (CANONICAL_PLATFORMS.has(key)) return key;
  throw new Error(`UNKNOWN_ACCOUNT: unsupported Zernio platform "${raw}".`);
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJson(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** Canonical SHA-256 hex digest of a Stage A payload (binds approval references to exact content). */
export function computePayloadSha(body) {
  return createHash("sha256").update(stableJson(body)).digest("hex");
}

/** Deterministic RFC 4122 UUIDv5 Idempotency-Key over postId + body sha16. */
export function buildIdempotencyKey(externalId, body) {
  const postId = String(externalId || "").trim();
  if (!postId) throw new Error("EMPTY_EXTERNAL_ID: externalId is required for Idempotency-Key.");
  const bodySha16 = computePayloadSha(body).slice(0, 16);
  const name = `adapttolife.org/social/${postId}/${bodySha16}`;
  const hash = createHash("sha1").update(UUID_NAMESPACE_URL).update(name).digest();
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function resolveZernioApiKey({ env = process.env, loadFromOp = true, execOp = null } = {}) {
  const fromEnv = (env?.ZERNIO_API_KEY || "").trim();
  if (fromEnv) return fromEnv;

  if (!loadFromOp) {
    throw new Error("Missing ZERNIO_API_KEY environment variable.");
  }

  const runOp =
    execOp ||
    ((args) =>
      execFileSync("op", args, {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }));

  try {
    const token = String(
      runOp(["item", "get", OP_ITEM_NAME, "--vault", OP_VAULT_NAME, "--fields", `label=${OP_FIELD_LABEL}`, "--reveal"]),
    ).trim();
    if (!token) throw new Error("1Password returned an empty credential.");
    return token;
  } catch (err) {
    const detail = err?.message ? ` (${err.message.split("\n")[0]})` : "";
    throw new Error(
      `Needs ZERNIO_API_KEY in env or "${OP_ITEM_NAME}" in 1Password vault "${OP_VAULT_NAME}"${detail}`,
    );
  }
}

export function createZernioClient(opts = {}) {
  const apiKey = opts.apiKey || resolveZernioApiKey(opts);
  return new Zernio({ apiKey });
}

function parseRetryAfterMs(err) {
  const direct = err?.retryAfter ?? err?.details?.retryAfterSeconds;
  if (typeof direct === "number" && Number.isFinite(direct) && direct >= 0) return direct * 1000;
  const header = err?.headers?.get?.("retry-after") ?? err?.headers?.["retry-after"];
  if (header !== undefined && header !== null) {
    const secs = Number(header);
    if (Number.isFinite(secs) && secs >= 0) return secs * 1000;
    const dateMs = Date.parse(String(header));
    if (Number.isFinite(dateMs)) return Math.max(0, dateMs - Date.now());
  }
  return null;
}

/**
 * Execute a Zernio v2 call with retryable-only error handling:
 * retries ONLY when `error.retryable === true`, and waits `Retry-After` on 429 when sent.
 */
export async function withV2Retry(
  fn,
  { maxRetries = 3, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {},
) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      const retryable = err?.retryable === true;
      if (!retryable || attempt >= maxRetries) throw err;
      const retryAfterMs = err?.status === 429 ? parseRetryAfterMs(err) : null;
      const delayMs = retryAfterMs !== null ? retryAfterMs : Math.min(2 ** attempt * 1000, 30_000);
      await sleep(delayMs);
    }
  }
}

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

/**
 * List connected accounts via `GET /v2/accounts` (`client.v2.accounts.listAccounts`)
 * using cursor pagination, optionally enriched with follower counts via
 * `GET /v2/metrics/accounts` (`client.v2.metrics.getAccountMetrics`).
 */
export async function listConnectedAccounts(
  client,
  { limit = 100, maxPages = 10, includeFollowers = false } = {},
) {
  const raw = [];
  let cursor = undefined;
  for (let page = 0; page < maxPages; page += 1) {
    const query = { limit, ...(cursor ? { cursor } : {}) };
    const res = await withV2Retry(() => client.v2.accounts.listAccounts({ query }));
    const batch = Array.isArray(res?.data) ? res.data : [];
    raw.push(...batch);
    if (!res?.pagination?.hasMore || !res?.pagination?.nextCursor) break;
    cursor = res.pagination.nextCursor;
  }

  const followersById = new Map();
  if (includeFollowers && raw.length > 0 && client.v2?.metrics?.getAccountMetrics) {
    const ids = raw.map((a) => a.id).filter(Boolean);
    for (let i = 0; i < ids.length; i += MAX_ACCOUNT_SCOPE_BATCH) {
      const chunk = ids.slice(i, i + MAX_ACCOUNT_SCOPE_BATCH);
      let mCursor = undefined;
      for (let page = 0; page < maxPages; page += 1) {
        const res = await withV2Retry(() =>
          client.v2.metrics.getAccountMetrics({
            query: {
              accountId: chunk.join(","),
              metrics: "followers",
              limit: 100,
              ...(mCursor ? { cursor: mCursor } : {}),
            },
          }),
        );
        for (const row of Array.isArray(res?.data) ? res.data : []) {
          const val = row?.metrics?.followers;
          if (row?.accountId && typeof val === "number" && Number.isFinite(val)) {
            followersById.set(row.accountId, val);
          }
        }
        if (!res?.pagination?.hasMore || !res?.pagination?.nextCursor) break;
        mCursor = res.pagination.nextCursor;
      }
    }
  }

  return raw.map((a) => ({
    id: a.id,
    platform: a.platform,
    username: a.username || "",
    displayName: a.displayName || "",
    followers: followersById.has(a.id) ? followersById.get(a.id) : null,
    active: a.status === "connected",
    status: a.status || "connected",
    url: a.profileUrl || "",
  }));
}

/**
 * Fetch post analytics via `GET /v2/metrics/posts` (`client.v2.metrics.getPostMetrics`)
 * using cursor pagination (`pagination.nextCursor` until `pagination.hasMore` is false).
 */
export async function fetchAllAnalyticsPosts(
  client,
  { accountIds = null, days = null, limit = 100, maxPages = 10, now = new Date() } = {},
) {
  let ids = Array.isArray(accountIds) ? accountIds.filter(Boolean) : null;
  if (!ids) {
    const accounts = await listConnectedAccounts(client);
    ids = accounts.map((a) => a.id).filter(Boolean);
  }
  if (ids.length === 0) return { overview: null, posts: [] };

  const windowDays = days ? Math.min(Math.ceil(days), MAX_METRICS_WINDOW_DAYS) : MAX_METRICS_WINDOW_DAYS;
  const fromDate = isoDate(new Date(now.getTime() - windowDays * 86_400_000));
  const toDate = isoDate(now);

  const posts = [];
  for (let i = 0; i < ids.length; i += MAX_ACCOUNT_SCOPE_BATCH) {
    const chunk = ids.slice(i, i + MAX_ACCOUNT_SCOPE_BATCH);
    let cursor = undefined;
    for (let page = 0; page < maxPages; page += 1) {
      const query = {
        accountId: chunk.join(","),
        include: "post",
        fromDate,
        toDate,
        limit,
        ...(cursor ? { cursor } : {}),
      };
      const res = await withV2Retry(() => client.v2.metrics.getPostMetrics({ query }));
      const batch = Array.isArray(res?.data) ? res.data : [];
      posts.push(...batch);
      if (!res?.pagination?.hasMore || !res?.pagination?.nextCursor || batch.length === 0) break;
      cursor = res.pagination.nextCursor;
    }
  }
  return { overview: null, posts };
}

export function summarizeAnalytics(posts, { days = null, now = new Date() } = {}) {
  const cutoff = days ? now.getTime() - days * 86_400_000 : null;
  const filtered = posts.filter((p) => {
    if (!cutoff) return true;
    const ts = Date.parse(p?.publishedAt || p?.scheduledFor || "");
    return Number.isFinite(ts) && ts >= cutoff;
  });

  const byPlatform = {};
  const totals = {
    posts: 0,
    views: 0,
    impressions: 0,
    reach: 0,
    likes: 0,
    comments: 0,
    shares: 0,
    saves: 0,
    follows: 0,
    clicks: 0,
  };

  for (const p of filtered) {
    const plat = p?.platform || p?.platforms?.[0]?.platform || "unknown";
    const an = p?.metrics || p?.analytics || {};
    if (!byPlatform[plat]) {
      byPlatform[plat] = {
        posts: 0,
        views: 0,
        impressions: 0,
        reach: 0,
        likes: 0,
        comments: 0,
        shares: 0,
        saves: 0,
        follows: 0,
        clicks: 0,
      };
    }
    const clicks = (an.clicks || 0) + (an.websiteClicks || 0);
    const add = (target) => {
      target.posts += 1;
      target.views += an.views || 0;
      target.impressions += an.impressions || 0;
      target.reach += an.reach || 0;
      target.likes += an.likes || 0;
      target.comments += an.comments || 0;
      target.shares += an.shares || 0;
      target.saves += an.saves || 0;
      target.follows += an.follows || 0;
      target.clicks += clicks;
    };
    add(byPlatform[plat]);
    add(totals);
  }

  const topPosts = [...filtered]
    .sort((a, b) => ((b?.metrics?.views ?? b?.analytics?.views) || 0) - ((a?.metrics?.views ?? a?.analytics?.views) || 0))
    .slice(0, 10)
    .map((p) => {
      const an = p?.metrics || p?.analytics || {};
      const avgWatchMs = an.averageWatchTime ?? an.igReelsAvgWatchTime ?? null;
      return {
        id: p.id || p.postId || p.externalPostId || null,
        publishedAt: (p.publishedAt || "").slice(0, 10),
        platform: p.platform || p.platforms?.[0]?.platform || "unknown",
        views: an.views || 0,
        reach: an.reach || 0,
        likes: an.likes || 0,
        comments: an.comments || 0,
        shares: an.shares || 0,
        saves: an.saves || 0,
        avgWatchSec: typeof avgWatchMs === "number" && avgWatchMs > 0 ? Number((avgWatchMs / 1000).toFixed(1)) : null,
        caption: String(p.post?.content ?? p.content ?? "").replace(/\s+/g, " ").trim(),
      };
    });

  return { days, totals, byPlatform, topPosts };
}

function assertNoDriveUrl(url, label) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`MEDIA_NOT_WATCH_HUB: ${label} must be a valid https:// URL, got "${url}".`);
  }
  if (parsed.protocol !== "https:") {
    throw new Error(`MEDIA_NOT_WATCH_HUB: ${label} must use https://, got "${url}".`);
  }
  if (DRIVE_HOST_RE.test(parsed.hostname)) {
    throw new Error(`MEDIA_NOT_WATCH_HUB: Google Drive links are banned in ${label}, got "${url}".`);
  }
  return parsed;
}

function validateMediaList(items, label = "mediaItems") {
  const out = [];
  for (const item of items) {
    const type = item?.type === "image" ? "image" : "video";
    const url = String(item?.url || "").trim();
    const parsed = assertNoDriveUrl(url, label);
    if (type === "video") {
      if (IMAGE_EXT_RE.test(parsed.pathname)) {
        throw new Error(`MEDIA_INVALID: type="video" cannot point to an image URL ("${url}").`);
      }
      if (!WATCH_HUB_VIDEO_RE.test(url)) {
        throw new Error(
          `MEDIA_NOT_WATCH_HUB: Zernio video media must be a Watch Hub URL (https://videos.adapttolife.org/v/<slug>.mp4), got "${url}".`,
        );
      }
    } else {
      if (VIDEO_EXT_RE.test(parsed.pathname)) {
        throw new Error(`MEDIA_INVALID: type="image" cannot point to a video URL ("${url}").`);
      }
      if (!PUBLIC_IMAGE_JPEG_RE.test(url)) {
        throw new Error(
          `MEDIA_NOT_WATCH_HUB: Zernio image media must be a public ATL/Zernio JPEG (.jpg/.jpeg) URL, got "${url}".`,
        );
      }
    }
    const clean = { type, url };
    if (item.thumbnail) {
      const thumb = String(item.thumbnail).trim();
      if (!WATCH_HUB_POSTER_RE.test(thumb)) {
        throw new Error(`MEDIA_NOT_WATCH_HUB: thumbnail must be a Watch Hub poster URL, got "${thumb}".`);
      }
      clean.thumbnail = thumb;
    }
    if (typeof item.altText === "string" && item.altText.trim()) {
      clean.altText = item.altText.trim();
    }
    out.push(clean);
  }
  return out;
}

function validateInstagramPlatformOptions(opts, mediaItems) {
  if (!opts || typeof opts !== "object" || Array.isArray(opts)) {
    throw new Error("INVALID_COMBINATION: Instagram platformOptions must be an object.");
  }
  const clean = { ...opts };
  const isStory = clean.contentType === "story";
  const isCarousel = mediaItems.length > 1;
  const isSinglePhoto = !isStory && mediaItems.length === 1 && mediaItems[0]?.type === "image";
  const isReel = !isStory && mediaItems.length === 1 && mediaItems[0]?.type === "video";
  const isVideoStory = isStory && mediaItems.length === 1 && mediaItems[0]?.type === "video";

  for (const key of Object.keys(clean)) {
    if (!IG_ALLOWED_PLATFORM_OPTIONS.has(key)) {
      throw new Error(`UNKNOWN_FIELD: Instagram platformOptions.${key} is refused by Zernio API v2.`);
    }
    if (isStory && !IG_STORY_ALLOWED_OPTIONS.has(key)) {
      throw new Error(`INVALID_COMBINATION: Instagram Story forbids platformOptions.${key}.`);
    }
  }
  if (clean.isAiGenerated !== undefined && clean.isAiGenerated !== false) {
    throw new Error("BRAND_RULE: platformOptions.isAiGenerated must be false or omitted for Adapt To Life.");
  }
  clean.isAiGenerated = false;

  if (clean.collaborators !== undefined) {
    if (!Array.isArray(clean.collaborators) || clean.collaborators.length > 3) {
      throw new Error("INVALID_COMBINATION: Instagram collaborators allows at most 3 usernames.");
    }
  }
  if (clean.trialParams !== undefined) {
    if (!isReel) {
      throw new Error("INVALID_COMBINATION: trialParams is only allowed on Reels.");
    }
    if (clean.trialParams?.graduationStrategy !== "MANUAL") {
      throw new Error('INVALID_COMBINATION: trialParams.graduationStrategy must be "MANUAL" (never SS_PERFORMANCE).');
    }
  }
  if (clean.locationId !== undefined && !/^\d+$/.test(String(clean.locationId))) {
    throw new Error(`INVALID_COMBINATION: locationId must be a numeric Facebook Page ID, got "${clean.locationId}".`);
  }
  if (clean.thumbnailUrl !== undefined) {
    if (!isReel) {
      throw new Error("INVALID_COMBINATION: thumbnailUrl is only allowed on Reels.");
    }
    assertNoDriveUrl(String(clean.thumbnailUrl).trim(), "platformOptions.thumbnailUrl");
  }
  if (clean.commentsEnabled === false && clean.firstComment) {
    throw new Error("INVALID_COMBINATION: firstComment cannot be set when commentsEnabled is false.");
  }
  if (clean.userTags !== undefined) {
    if (!Array.isArray(clean.userTags)) {
      throw new Error("INVALID_COMBINATION: userTags must be an array.");
    }
    for (const tag of clean.userTags) {
      if (!tag?.username) throw new Error("INVALID_COMBINATION: each userTag requires username.");
      if (isSinglePhoto || isCarousel || isVideoStory) {
        const xOk = typeof tag.x === "number" && tag.x >= 0 && tag.x <= 1;
        const yOk = typeof tag.y === "number" && tag.y >= 0 && tag.y <= 1;
        if (!xOk || !yOk) {
          throw new Error("INVALID_COMBINATION: userTags require x and y in 0..1 on photos, carousels, and video Stories.");
        }
      }
      if (isCarousel) {
        const idx = tag.mediaIndex ?? 0;
        if (!Number.isInteger(idx) || idx < 0 || idx >= mediaItems.length) {
          throw new Error(`INVALID_COMBINATION: carousel userTag mediaIndex ${idx} is out of range.`);
        }
      }
    }
  }
  return clean;
}

/**
 * Stage A (unattended draft staging) per Zernio OpenAPI v2 (`POST /v2/posts`):
 * Always emits `isDraft: true` ONLY — never combines `isDraft` with
 * `requiresApproval` (invalid per Zernio OpenAPI), refuses `publishNow`,
 * `scheduledFor`, `queuedFromProfile`, `queueId`, `dryRun`, `hashtags`,
 * unknown fields (including v1's `platformSpecificData` — use `platformOptions`),
 * and Drive URLs. Validates Instagram `platformOptions` per format and promotes
 * Reel Watch Hub posters into `platformOptions.thumbnailUrl`.
 */
export function buildSafeDraftPostPayload(input) {
  if (!input || typeof input !== "object") {
    throw new Error("Post input object is required.");
  }
  if (input.publishNow) {
    throw new Error("PUBLISH_NOW_REFUSED: publishNow is disabled. Drafts must go through approval first.");
  }
  if (input.requiresApproval) {
    throw new Error(
      "INVALID_COMBINATION: requiresApproval cannot be combined with isDraft; use buildHoldForApprovalUpdate (Stage B) with Alec's approval and scheduledFor.",
    );
  }
  if (input.scheduledFor) {
    throw new Error(
      "SCHEDULE_NEEDS_ALEC_YES: Stage A drafts never set scheduledFor; use buildHoldForApprovalUpdate (Stage B) after Alec approves a time.",
    );
  }
  for (const key of STAGE_A_FORBIDDEN_KEYS) {
    if (input[key] !== undefined && input[key] !== false) {
      throw new Error(`INVALID_COMBINATION: Stage A draft payload forbids "${key}".`);
    }
  }
  for (const key of Object.keys(input)) {
    if (!STAGE_A_ALLOWED_INPUT_KEYS.has(key) && !STAGE_A_FORBIDDEN_KEYS.includes(key)) {
      throw new Error(`UNKNOWN_FIELD: "${key}" is refused by Zernio API v2.`);
    }
  }

  if (!Array.isArray(input.platforms) || input.platforms.length === 0) {
    throw new Error("UNKNOWN_ACCOUNT: At least one target platform with accountId is required.");
  }

  const rawMediaItems = Array.isArray(input.mediaItems) && input.mediaItems.length > 0
    ? validateMediaList(input.mediaItems, "mediaItems")
    : [];

  const platforms = input.platforms.map((target) => {
    if (!target?.platform || !target?.accountId) {
      throw new Error("UNKNOWN_ACCOUNT: Each platform target must include platform and accountId.");
    }
    if (target.scheduledFor !== undefined) {
      throw new Error("SCHEDULE_NEEDS_ALEC_YES: Per-platform scheduledFor is forbidden in Stage A drafts.");
    }
    if (target.platformSpecificData !== undefined) {
      throw new Error('UNKNOWN_FIELD: Zernio v2 refuses "platformSpecificData"; use "platformOptions".');
    }
    for (const key of Object.keys(target)) {
      if (!STAGE_A_ALLOWED_PLATFORM_KEYS.has(key)) {
        throw new Error(`UNKNOWN_FIELD: platforms[] key "${key}" is refused by Zernio API v2.`);
      }
    }
    const platform = normalizeZernioPlatform(target.platform);
    const out = { platform, accountId: String(target.accountId).trim() };
    if (target.customContent !== undefined) out.customContent = target.customContent;
    let effectiveMedia = rawMediaItems;
    if (target.customMedia !== undefined) {
      if (!Array.isArray(target.customMedia) || target.customMedia.length === 0) {
        throw new Error("MEDIA_INVALID: customMedia must be a non-empty array.");
      }
      out.customMedia = validateMediaList(target.customMedia, "customMedia");
      effectiveMedia = out.customMedia;
    }
    if (platform === "instagram") {
      if (effectiveMedia.length === 0) {
        throw new Error("INSTAGRAM_NEEDS_MEDIA: Instagram drafts require at least one validated media item.");
      }
      const rawOpts = { ...(target.platformOptions && typeof target.platformOptions === "object" ? target.platformOptions : {}) };
      // Auto-promote Watch Hub Reel poster into platformOptions.thumbnailUrl (where Meta/Zernio v2 reads it)
      const isReel = rawOpts.contentType !== "story" && effectiveMedia.length === 1 && effectiveMedia[0]?.type === "video";
      if (isReel && !rawOpts.thumbnailUrl && effectiveMedia[0].thumbnail) {
        rawOpts.thumbnailUrl = effectiveMedia[0].thumbnail;
      }
      out.platformOptions = validateInstagramPlatformOptions(rawOpts, effectiveMedia);
    } else if (target.platformOptions && typeof target.platformOptions === "object") {
      out.platformOptions = { ...target.platformOptions };
    }
    return out;
  });

  const allIgStories = platforms.every(
    (p) => p.platform === "instagram" && p.platformOptions?.contentType === "story",
  );
  const content = String(input.content || "").trim();
  if (!allIgStories && !content) {
    throw new Error("EMPTY_CONTENT: Post content is required.");
  }

  const body = {
    content: allIgStories ? "" : content,
    platforms,
    isDraft: true,
  };
  if (rawMediaItems.length > 0) body.mediaItems = rawMediaItems;
  if (input.externalId) body.externalId = String(input.externalId).trim();
  if (Array.isArray(input.tags) && input.tags.length > 0) body.tags = input.tags;
  if (input.metadata && typeof input.metadata === "object") body.metadata = input.metadata;

  return body;
}

/**
 * Stage B (hold a draft for approval with a scheduled time, only after Alec's
 * explicit yes): `PATCH /v2/posts/{postId}`. In v2, `isDraft: false` is required
 * to transition a draft into `pending_approval`.
 */
export function buildHoldForApprovalUpdate(input, { now = new Date() } = {}) {
  if (!input || typeof input !== "object") {
    throw new Error("Hold-for-approval input object is required.");
  }
  if (!String(input.alecYes || "").trim()) {
    throw new Error("SCHEDULE_NEEDS_ALEC_YES: Alec's explicit approval reference (alecYes) is required.");
  }
  if (input.publishNow || input.isDraft) {
    throw new Error("INVALID_COMBINATION: Stage B update cannot set publishNow or isDraft.");
  }
  const rawTime = String(input.scheduledFor || "").trim();
  if (!rawTime || !/(?:Z|[+-]\d{2}:\d{2})$/.test(rawTime)) {
    throw new Error("SCHEDULE_TOO_SOON: scheduledFor must be an ISO timestamp with an explicit timezone offset.");
  }
  const ts = Date.parse(rawTime);
  if (!Number.isFinite(ts) || ts < now.getTime() + MIN_SCHEDULE_LEAD_MS) {
    throw new Error("SCHEDULE_TOO_SOON: scheduledFor must be at least 10 minutes in the future.");
  }
  return {
    isDraft: false,
    scheduledFor: rawTime,
    timezone: String(input.timezone || DEFAULT_TIMEZONE).trim(),
    requiresApproval: true,
  };
}

/** Stage C (approve or reject a held post): `POST /v2/posts/{postId}/reviews`. */
export function buildReviewDecisionPayload({ decision, alecYes, comment } = {}) {
  if (!String(alecYes || "").trim()) {
    throw new Error("SCHEDULE_NEEDS_ALEC_YES: Alec's explicit approval reference (alecYes) is required.");
  }
  if (decision !== "approve" && decision !== "reject") {
    throw new Error(`INVALID_COMBINATION: review decision must be "approve" or "reject", got "${decision}".`);
  }
  const payload = { decision };
  if (typeof comment === "string" && comment.trim()) payload.comment = comment.trim();
  return payload;
}

/** Stage A write via `POST /v2/posts` (`client.v2.posts.createPost`). Asserts returned status is `draft`. */
export async function createSafeDraftPost(client, input) {
  const body = buildSafeDraftPostPayload(input);
  const idempotencyKey = body.externalId ? buildIdempotencyKey(body.externalId, body) : undefined;
  const post = await withV2Retry(() =>
    client.v2.posts.createPost({ body, ...(idempotencyKey ? { idempotencyKey } : {}) }),
  );
  if (post?.status && post.status !== "draft") {
    throw new Error(`STAGE_A_NOT_DRAFT: expected status="draft" after Stage A create, got "${post.status}".`);
  }
  return post;
}

/**
 * Stage B write via `PATCH /v2/posts/{postId}` (`client.v2.posts.updatePost`).
 * Asserts returned status is `pending_approval`; if Zernio returns `scheduled`
 * (ignoring requiresApproval), immediately rolls back to `{ isDraft: true }` and throws.
 */
export async function holdPostForApproval(client, postId, input, opts = {}) {
  const body = buildHoldForApprovalUpdate(input, opts);
  const updated = await withV2Retry(() => client.v2.posts.updatePost({ path: { postId }, body }));
  if (updated?.status && updated.status !== "pending_approval") {
    if (updated.status === "scheduled" && client.v2?.posts?.updatePost) {
      await withV2Retry(() =>
        client.v2.posts.updatePost({ path: { postId }, body: { isDraft: true } }),
      );
    }
    throw new Error(
      `STAGE_B_DID_NOT_HOLD: expected status="pending_approval" after Stage B PATCH, got "${updated.status}" (reverted to draft if scheduled).`,
    );
  }
  return updated;
}

/**
 * Stage C write via `POST /v2/posts/{postId}/reviews` (`client.v2.posts.createPostReview`).
 * Refuses to approve inside the 10-minute lead window if `scheduledFor` is supplied (approving
 * a past or imminent `scheduledFor` publishes immediately). If approving starts an async publish
 * job (202), polls `GET /v2/jobs/job_post_{postId}` via `client.v2.waitForJob` until it finishes.
 */
export async function reviewHeldPost(
  client,
  postId,
  input,
  { waitForJob = true, timeoutMs = 120_000, scheduledFor = null, now = new Date() } = {},
) {
  const body = buildReviewDecisionPayload(input);
  if (body.decision === "approve" && scheduledFor) {
    const ts = Date.parse(String(scheduledFor));
    if (!Number.isFinite(ts) || ts < now.getTime() + MIN_SCHEDULE_LEAD_MS) {
      throw new Error(
        "SCHEDULE_TOO_SOON: refusing Stage C approve inside 10 minutes of scheduledFor (re-schedule first).",
      );
    }
  }
  const post = await withV2Retry(() => client.v2.posts.createPostReview({ path: { postId }, body }));
  if (waitForJob && post?.status === "publishing" && post?.id && client.v2?.waitForJob) {
    const job = await client.v2.waitForJob(`job_post_${post.id}`, { timeoutMs });
    return { post, job };
  }
  return { post, job: null };
}
