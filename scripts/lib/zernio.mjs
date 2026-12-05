// scripts/lib/zernio.mjs: Zernio SDK client and safety helpers for Adapt To Life.
// Integrated per https://zernio.com/agent-quickstart.md using @zernio/node.
// Never hardcodes secrets: reads ZERNIO_API_KEY from env, or optionally from
// 1Password ("Zernio API Keys" in the Engineering vault) in memory only.
import { execFileSync } from "node:child_process";
import Zernio from "@zernio/node";

export const OP_ITEM_NAME = "Zernio API Keys";
export const OP_VAULT_NAME = "Engineering";
export const OP_FIELD_LABEL = "credential";
export const MIN_SCHEDULE_LEAD_MS = 10 * 60 * 1000;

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

export function buildSafeDraftPostPayload(input, { now = new Date() } = {}) {
  if (!input || typeof input !== "object") {
    throw new Error("Post input object is required.");
  }
  if (input.publishNow) {
    throw new Error("Refused: publishNow is disabled. Drafts must go through approval first.");
  }
  const content = String(input.content || "").trim();
  if (!content) {
    throw new Error("Post content is required.");
  }
  if (!Array.isArray(input.platforms) || input.platforms.length === 0) {
    throw new Error("At least one target platform with accountId is required.");
  }
  for (const target of input.platforms) {
    if (!target?.platform || !target?.accountId) {
      throw new Error("Each platform target must include platform and accountId.");
    }
  }

  const body = {
    content,
    platforms: input.platforms.map((t) => ({
      platform: t.platform,
      accountId: t.accountId,
    })),
    requiresApproval: true,
  };

  if (input.scheduledFor) {
    const ts = Date.parse(input.scheduledFor);
    if (!Number.isFinite(ts)) {
      throw new Error(`Invalid scheduledFor timestamp: ${input.scheduledFor}`);
    }
    if (ts < now.getTime() + MIN_SCHEDULE_LEAD_MS) {
      throw new Error("Refused: scheduledFor must be at least 10 minutes in the future.");
    }
    body.scheduledFor = new Date(ts).toISOString();
    if (input.timezone) body.timezone = input.timezone;
  } else {
    body.isDraft = true;
  }

  if (input.externalId) body.externalId = String(input.externalId);
  if (Array.isArray(input.tags) && input.tags.length > 0) body.tags = input.tags;
  if (Array.isArray(input.mediaItems) && input.mediaItems.length > 0) body.mediaItems = input.mediaItems;

  return body;
}

export async function createSafeDraftPost(client, input, opts = {}) {
  const body = buildSafeDraftPostPayload(input, opts);
  const res = await client.posts.createPost({ body });
  return res?.data ?? res;
}
