import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveZernioApiKey,
  buildSafeDraftPostPayload,
  buildHoldForApprovalUpdate,
  buildReviewDecisionPayload,
  buildIdempotencyKey,
  summarizeAnalytics,
} from "../scripts/lib/zernio.mjs";

test("resolveZernioApiKey prefers ZERNIO_API_KEY env var without invoking op", () => {
  let opCalled = false;
  const key = resolveZernioApiKey({
    env: { ZERNIO_API_KEY: "  sk_test_env_key  " },
    loadFromOp: true,
    execOp: () => {
      opCalled = true;
      return "should-not-run";
    },
  });
  assert.equal(key, "sk_test_env_key");
  assert.equal(opCalled, false);
});

test("resolveZernioApiKey falls back to 1Password Engineering vault when env is empty", () => {
  let receivedArgs = null;
  const key = resolveZernioApiKey({
    env: {},
    loadFromOp: true,
    execOp: (args) => {
      receivedArgs = args;
      return "sk_test_from_op\n";
    },
  });
  assert.equal(key, "sk_test_from_op");
  assert.deepEqual(receivedArgs, [
    "item",
    "get",
    "Zernio API Keys",
    "--vault",
    "Engineering",
    "--fields",
    "label=credential",
    "--reveal",
  ]);
});

test("resolveZernioApiKey throws cleanly when key missing and op disabled", () => {
  assert.throws(
    () => resolveZernioApiKey({ env: {}, loadFromOp: false }),
    /Missing ZERNIO_API_KEY/,
  );
});

test("buildSafeDraftPostPayload enforces Stage A OpenAPI contract (isDraft only, twitter normalization, Watch Hub media)", () => {
  assert.throws(
    () =>
      buildSafeDraftPostPayload({
        content: "Hello",
        platforms: [{ platform: "linkedin", accountId: "acc_1" }],
        publishNow: true,
      }),
    /PUBLISH_NOW_REFUSED/,
  );

  // Per Zernio OpenAPI v1.20261205, requiresApproval cannot be combined with isDraft.
  assert.throws(
    () =>
      buildSafeDraftPostPayload({
        content: "Invalid combo",
        platforms: [{ platform: "linkedin", accountId: "acc_1" }],
        requiresApproval: true,
      }),
    /INVALID_COMBINATION/,
  );

  // Stage A never accepts scheduledFor directly.
  assert.throws(
    () =>
      buildSafeDraftPostPayload({
        content: "No direct schedule",
        platforms: [{ platform: "linkedin", accountId: "acc_1" }],
        scheduledFor: "2026-12-09T11:00:00-06:00",
      }),
    /SCHEDULE_NEEDS_ALEC_YES/,
  );

  // Instagram requires Watch Hub media, and Drive URLs are refused.
  assert.throws(
    () =>
      buildSafeDraftPostPayload({
        content: "IG without video",
        platforms: [{ platform: "instagram", accountId: "acc_ig" }],
      }),
    /INSTAGRAM_NEEDS_MEDIA/,
  );
  assert.throws(
    () =>
      buildSafeDraftPostPayload({
        content: "IG with Drive link",
        platforms: [{ platform: "instagram", accountId: "acc_ig" }],
        mediaItems: [{ type: "video", url: "https://drive.google.com/file/d/abc/view" }],
      }),
    /MEDIA_NOT_WATCH_HUB/,
  );

  const draft = buildSafeDraftPostPayload({
    content: "Meet the Crew",
    platforms: [
      { platform: "instagram", accountId: "6b133fc24a3de1de7a6b9e67" },
      { platform: "x", accountId: "6b13416f6be189b7a1a106bd" },
    ],
    mediaItems: [
      {
        type: "video",
        url: "https://videos.adapttolife.org/v/giving-tuesday-2026.mp4",
        thumbnail: "https://videos.adapttolife.org/poster/giving-tuesday-2026.jpg",
      },
    ],
    externalId: "ATL-2026-12-001",
    tags: ["atl"],
  });
  assert.equal(draft.isDraft, true);
  assert.equal(draft.requiresApproval, undefined);
  assert.equal(draft.publishNow, undefined);
  assert.equal(draft.scheduledFor, undefined);
  assert.equal(draft.externalId, "ATL-2026-12-001");
  assert.equal(draft.platforms[1].platform, "twitter");
  assert.equal(draft.mediaItems[0].url, "https://videos.adapttolife.org/v/giving-tuesday-2026.mp4");

  // Deterministic RFC 4122 UUIDv5 Idempotency-Key
  const keyA = buildIdempotencyKey("ATL-2026-12-001", draft);
  const keyB = buildIdempotencyKey("ATL-2026-12-001", { ...draft });
  assert.equal(keyA, keyB);
  assert.match(keyA, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test("buildHoldForApprovalUpdate (Stage B) and buildReviewDecisionPayload (Stage C) require Alec's yes and lead time", () => {
  const now = new Date("2026-12-05T19:00:00.000Z");

  assert.throws(
    () => buildHoldForApprovalUpdate({ scheduledFor: "2026-12-09T11:00:00-06:00" }, { now }),
    /SCHEDULE_NEEDS_ALEC_YES/,
  );
  assert.throws(
    () =>
      buildHoldForApprovalUpdate(
        { alecYes: "thread-2026-12-05", scheduledFor: "2026-12-05T19:05:00Z" },
        { now },
      ),
    /SCHEDULE_TOO_SOON/,
  );

  const stageB = buildHoldForApprovalUpdate(
    { alecYes: "thread-2026-12-05", scheduledFor: "2026-12-09T11:00:00-06:00" },
    { now },
  );
  assert.deepEqual(stageB, {
    scheduledFor: "2026-12-09T11:00:00-06:00",
    timezone: "America/Chicago",
    requiresApproval: true,
  });

  assert.throws(() => buildReviewDecisionPayload({ decision: "approve" }), /SCHEDULE_NEEDS_ALEC_YES/);
  assert.deepEqual(buildReviewDecisionPayload({ decision: "approve", alecYes: "thread-2026-12-05" }), {
    decision: "approve",
  });
});

test("summarizeAnalytics aggregates per platform and respects --days cutoff", () => {
  const now = new Date("2026-12-04T23:00:00.000Z");
  const sample = [
    {
      _id: "p1",
      platform: "instagram",
      publishedAt: "2026-12-01T12:00:00.000Z",
      content: "Recent IG reel",
      analytics: { views: 1000, reach: 800, likes: 50, comments: 4, shares: 12, saves: 5, igReelsAvgWatchTime: 11200 },
    },
    {
      _id: "p2",
      platform: "facebook",
      publishedAt: "2026-10-08T12:00:00.000Z",
      content: "Older FB reel",
      analytics: { views: 5000, reach: 4000, likes: 100, comments: 2, shares: 20, clicks: 40, websiteClicks: 10 },
    },
  ];

  const all = summarizeAnalytics(sample, { now });
  assert.equal(all.totals.posts, 2);
  assert.equal(all.totals.views, 6000);
  assert.equal(all.totals.clicks, 50);
  assert.equal(all.topPosts[0].id, "p2");
  assert.equal(all.topPosts[1].avgWatchSec, 11.2);

  const last30 = summarizeAnalytics(sample, { days: 30, now });
  assert.equal(last30.totals.posts, 1);
  assert.equal(last30.totals.views, 1000);
  assert.equal(last30.byPlatform.facebook, undefined);
});
