// scripts/lib/zernio.mjs: Zernio SDK client and safety helpers for Adapt To Life.
// Integrated per https://zernio.com/agent-quickstart.md using @zernio/node.
// Never hardcodes secrets: reads ZERNIO_API_KEY from env, or optionally from
// 1Password ("Zernio API Keys" in the Engineering vault) in memory only.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import Zernio from "@zernio/node";

export const OP_ITEM_NAME = "Zernio API Keys";
export const OP_VAULT_NAME = "Engineering";
export const OP_FIELD_LABEL = "credential";
export const MIN_SCHEDULE_LEAD_MS = 10 * 60 * 1000;
export const DEFAULT_TIMEZONE = "America/Chicago";
export const WATCH_HUB_VIDEO_RE = /^https:\/\/videos\.adapttolife\.org\/v\/[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?\.mp4$/;
export const WATCH_HUB_POSTER_RE = /^https:\/\/videos\.adapttolife\.org\/poster\/[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?\.jpg$/;

const CANONICAL_PLATFORMS = new Set(["instagram", "facebook", "linkedin", "twitter", "youtube"]);
const STAGE_A_FORBIDDEN_KEYS = [
  "publishNow",
  "scheduledFor",
  "requiresApproval",
  "queuedFromProfile",
  "queueId",
  "dryRun",
];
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

/** Deterministic RFC 4122 UUIDv5 Idempotency-Key over postId + body sha16. */
export function buildIdempotencyKey(externalId, body) {
  const postId = String(externalId || "").trim();
  if (!postId) throw new Error("EMPTY_EXTERNAL_ID: externalId is required for Idempotency-Key.");
  const bodySha16 = createHash("sha256").update(stableJson(body)).digest("hex").slice(0, 16);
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

export async function fetchAllAnalyticsPosts(client, { limit = 100, maxPages = 10 } = {}) {
  const posts = [];
  let overview = null;
  for (let page = 1; page <= maxPages; page += 1) {
    const res = await client.analytics.getAnalytics({ query: { limit, page } });
    const data = res?.data ?? res ?? {};
    if (page === 1 && data.overview) overview = data.overview;
    const batch = Array.isArray(data.posts) ? data.posts : [];
    posts.push(...batch);
    const totalPages = data.pagination?.pages ?? 1;
    if (page >= totalPages || batch.length === 0) break;
  }
  return { overview, posts };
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
    const an = p?.analytics || {};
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
    .sort((a, b) => (b?.analytics?.views || 0) - (a?.analytics?.views || 0))
    .slice(0, 10)
    .map((p) => {
      const an = p?.analytics || {};
      return {
        id: p._id || p.id || null,
        publishedAt: (p.publishedAt || "").slice(0, 10),
        platform: p.platform || p.platforms?.[0]?.platform || "unknown",
        views: an.views || 0,
        reach: an.reach || 0,
        likes: an.likes || 0,
        comments: an.comments || 0,
        shares: an.shares || 0,
        saves: an.saves || 0,
        avgWatchSec: an.igReelsAvgWatchTime ? Number((an.igReelsAvgWatchTime / 1000).toFixed(1)) : null,
        caption: String(p.content || "").replace(/\s+/g, " ").trim(),
      };
    });

  return { days, totals, byPlatform, topPosts };
}

/**
 * Stage A (unattended draft staging) per Zernio OpenAPI v1.20261205:
 * Always emits `isDraft: true` ONLY — never combines `isDraft` with
 * `requiresApproval` (invalid per Zernio OpenAPI), and refuses `publishNow`,
 * `scheduledFor`, `queuedFromProfile`, `queueId`, `dryRun`, and Drive URLs.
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

  const content = String(input.content || "").trim();
  if (!content) {
    throw new Error("EMPTY_CONTENT: Post content is required.");
  }
  if (!Array.isArray(input.platforms) || input.platforms.length === 0) {
    throw new Error("UNKNOWN_ACCOUNT: At least one target platform with accountId is required.");
  }

  const platforms = input.platforms.map((target) => {
    if (!target?.platform || !target?.accountId) {
      throw new Error("UNKNOWN_ACCOUNT: Each platform target must include platform and accountId.");
    }
    if (target.scheduledFor !== undefined) {
      throw new Error("SCHEDULE_NEEDS_ALEC_YES: Per-platform scheduledFor is forbidden in Stage A drafts.");
    }
    const platform = normalizeZernioPlatform(target.platform);
    const out = { platform, accountId: String(target.accountId).trim() };
    if (target.platformSpecificData && typeof target.platformSpecificData === "object") {
      out.platformSpecificData = { ...target.platformSpecificData };
    }
    return out;
  });

  const mediaItems = [];
  if (Array.isArray(input.mediaItems) && input.mediaItems.length > 0) {
    for (const item of input.mediaItems) {
      const url = String(item?.url || "").trim();
      if (!WATCH_HUB_VIDEO_RE.test(url)) {
        throw new Error(
          `MEDIA_NOT_WATCH_HUB: Zernio media must be a Watch Hub URL (https://videos.adapttolife.org/v/<slug>.mp4), got "${url}".`,
        );
      }
      const clean = { type: item.type === "image" ? "image" : "video", url };
      if (item.thumbnail) {
        const thumb = String(item.thumbnail).trim();
        if (!WATCH_HUB_POSTER_RE.test(thumb)) {
          throw new Error(`MEDIA_NOT_WATCH_HUB: thumbnail must be a Watch Hub poster URL, got "${thumb}".`);
        }
        clean.thumbnail = thumb;
      }
      mediaItems.push(clean);
    }
  }

  if (platforms.some((p) => p.platform === "instagram") && mediaItems.length === 0) {
    throw new Error("INSTAGRAM_NEEDS_MEDIA: Instagram drafts require at least one Watch Hub media item.");
  }

  const body = {
    content,
    platforms,
    isDraft: true,
  };
  if (mediaItems.length > 0) body.mediaItems = mediaItems;
  if (input.externalId) body.externalId = String(input.externalId).trim();
  if (Array.isArray(input.tags) && input.tags.length > 0) body.tags = input.tags;
  if (input.metadata && typeof input.metadata === "object") body.metadata = input.metadata;

  return body;
}

/**
 * Stage B (hold a draft for approval with a scheduled time, only after Alec's
 * explicit yes): PUT /v1/posts/{postId}.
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
    scheduledFor: rawTime,
    timezone: String(input.timezone || DEFAULT_TIMEZONE).trim(),
    requiresApproval: true,
  };
}

/** Stage C (approve or reject a held post): POST /v1/posts/{postId}/review. */
export function buildReviewDecisionPayload({ decision, alecYes } = {}) {
  if (!String(alecYes || "").trim()) {
    throw new Error("SCHEDULE_NEEDS_ALEC_YES: Alec's explicit approval reference (alecYes) is required.");
  }
  if (decision !== "approve" && decision !== "reject") {
    throw new Error(`INVALID_COMBINATION: review decision must be "approve" or "reject", got "${decision}".`);
  }
  return { decision };
}

export async function createSafeDraftPost(client, input) {
  const body = buildSafeDraftPostPayload(input);
  const headers = body.externalId ? { "Idempotency-Key": buildIdempotencyKey(body.externalId, body) } : undefined;
  const res = await client.posts.createPost({ body, ...(headers ? { headers } : {}) });
  return res?.data ?? res;
}
