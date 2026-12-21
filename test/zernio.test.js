import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveZernioApiKey,
  buildSafeDraftPostPayload,
  buildHoldForApprovalUpdate,
  buildReviewDecisionPayload,
  buildIdempotencyKey,
  computePayloadSha,
  createSafeDraftPost,
  holdPostForApproval,
  listConnectedAccounts,
  fetchAllAnalyticsPosts,
  reviewHeldPost,
  summarizeAnalytics,
  withV2Retry,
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

test("buildSafeDraftPostPayload enforces Zernio v2 Stage A contract (isDraft only, twitter normalization, strict fields, Watch Hub media)", () => {
  assert.throws(
    () =>
      buildSafeDraftPostPayload({
        content: "Hello",
        platforms: [{ platform: "linkedin", accountId: "acc_1" }],
        publishNow: true,
      }),
    /PUBLISH_NOW_REFUSED/,
  );

  // Per Zernio OpenAPI v2, requiresApproval cannot be combined with isDraft.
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

  // Zernio v2 refuses unknown fields and v1's platformSpecificData.
  assert.throws(
    () =>
      buildSafeDraftPostPayload({
        content: "Unknown top field",
        platforms: [{ platform: "linkedin", accountId: "acc_1" }],
        unexpectedField: true,
      }),
    /UNKNOWN_FIELD/,
  );
  assert.throws(
    () =>
      buildSafeDraftPostPayload({
        content: "Legacy platformSpecificData",
        platforms: [{ platform: "linkedin", accountId: "acc_1", platformSpecificData: { foo: 1 } }],
      }),
    /UNKNOWN_FIELD.*platformOptions/,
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
      { platform: "instagram", accountId: "6b133fc24a3de1de7a6b9e67", platformOptions: { shareToFeed: true } },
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
  assert.deepEqual(draft.platforms[0].platformOptions, {
    shareToFeed: true,
    thumbnailUrl: "https://videos.adapttolife.org/poster/giving-tuesday-2026.jpg",
    isAiGenerated: false,
  });
  assert.equal(draft.platforms[1].platform, "twitter");
  assert.equal(draft.mediaItems[0].url, "https://videos.adapttolife.org/v/giving-tuesday-2026.mp4");
  assert.equal(computePayloadSha(draft).length, 64);

  // Deterministic RFC 4122 UUIDv5 Idempotency-Key
  const keyA = buildIdempotencyKey("ATL-2026-12-001", draft);
  const keyB = buildIdempotencyKey("ATL-2026-12-001", { ...draft });
  assert.equal(keyA, keyB);
  assert.match(keyA, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test("buildHoldForApprovalUpdate (Stage B PATCH) and buildReviewDecisionPayload (Stage C reviews) require Alec's yes and lead time", () => {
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
    isDraft: false,
    scheduledFor: "2026-12-09T11:00:00-06:00",
    timezone: "America/Chicago",
    requiresApproval: true,
  });

  assert.throws(() => buildReviewDecisionPayload({ decision: "approve" }), /SCHEDULE_NEEDS_ALEC_YES/);
  assert.deepEqual(buildReviewDecisionPayload({ decision: "approve", alecYes: "thread-2026-12-05" }), {
    decision: "approve",
  });
});

test("v2 SDK callers page with cursor, read id, pass idempotencyKey, and poll 202 jobs", async () => {
  const accountQueries = [];
  const metricQueries = [];
  const createCalls = [];
  const waitedJobs = [];

  const fakeClient = {
    v2: {
      accounts: {
        listAccounts: async ({ query }) => {
          accountQueries.push(query);
          if (!query.cursor) {
            return {
              data: [{ id: "acc_ig", platform: "instagram", username: "adapt_to_life_org", displayName: "Adapt To Life", status: "connected", profileUrl: "https://instagram.com/adapt_to_life_org" }],
              pagination: { nextCursor: "cur_acc_2", hasMore: true },
            };
          }
          return {
            data: [{ id: "acc_fb", platform: "facebook", username: "Adapt To Life", displayName: "Adapt To Life", status: "disconnected", profileUrl: "" }],
            pagination: { nextCursor: null, hasMore: false },
          };
        },
      },
      metrics: {
        getAccountMetrics: async () => ({
          data: [{ accountId: "acc_ig", metrics: { followers: 291 } }],
          pagination: { nextCursor: null, hasMore: false },
        }),
        getPostMetrics: async ({ query }) => {
          metricQueries.push(query);
          if (!query.cursor) {
            return {
              data: [{ externalPostId: "p1", platform: "instagram", publishedAt: "2026-12-01T12:00:00.000Z", metrics: { views: 1000 }, post: { content: "First" } }],
              pagination: { nextCursor: "cur_m_2", hasMore: true },
            };
          }
          return {
            data: [{ postId: "p2", platform: "facebook", publishedAt: "2026-12-02T12:00:00.000Z", metrics: { views: 500 }, post: { content: "Second" } }],
            pagination: { nextCursor: null, hasMore: false },
          };
        },
      },
      posts: {
        createPost: async (arg) => {
          createCalls.push(arg);
          return { id: "post_v2_123", status: "draft" };
        },
        createPostReview: async () => ({ id: "post_v2_123", status: "publishing" }),
      },
      waitForJob: async (jobId) => {
        waitedJobs.push(jobId);
        return { id: jobId, status: "succeeded", result: { postId: "post_v2_123" } };
      },
    },
  };

  const accounts = await listConnectedAccounts(fakeClient, { includeFollowers: true });
  assert.equal(accounts.length, 2);
  assert.deepEqual(accounts[0], {
    id: "acc_ig",
    platform: "instagram",
    username: "adapt_to_life_org",
    displayName: "Adapt To Life",
    followers: 291,
    active: true,
    status: "connected",
    url: "https://instagram.com/adapt_to_life_org",
  });
  assert.equal(accounts[1].active, false);
  assert.equal(accountQueries[1].cursor, "cur_acc_2");
  assert.equal(accountQueries[0].page, undefined);

  const { posts } = await fetchAllAnalyticsPosts(fakeClient, {
    accountIds: ["acc_ig", "acc_fb"],
    now: new Date("2026-12-10T18:00:00.000Z"),
  });
  assert.equal(posts.length, 2);
  assert.equal(metricQueries[0].accountId, "acc_ig,acc_fb");
  assert.equal(metricQueries[0].include, "post");
  assert.equal(metricQueries[1].cursor, "cur_m_2");
  assert.equal(metricQueries[0].page, undefined);

  const created = await createSafeDraftPost(fakeClient, {
    content: "Hello",
    platforms: [{ platform: "linkedin", accountId: "acc_li" }],
    externalId: "ATL-2026-12-010",
  });
  assert.equal(created.id, "post_v2_123");
  assert.match(createCalls[0].idempotencyKey, /^[0-9a-f-]{36}$/);

  const reviewed = await reviewHeldPost(fakeClient, "post_v2_123", { decision: "approve", alecYes: "alec-yes" });
  assert.deepEqual(waitedJobs, ["job_post_post_v2_123"]);
  assert.equal(reviewed.job.status, "succeeded");
});

test("withV2Retry retries only when error.retryable is true and honors Retry-After on 429", async () => {
  const slept = [];
  let calls = 0;
  const res = await withV2Retry(
    async () => {
      calls += 1;
      if (calls === 1) {
        const err = new Error("rate limited");
        err.status = 429;
        err.code = "rate_limited";
        err.retryable = true;
        err.retryAfter = 6;
        throw err;
      }
      return { ok: true };
    },
    { sleep: async (ms) => slept.push(ms) },
  );
  assert.deepEqual(res, { ok: true });
  assert.equal(calls, 2);
  assert.deepEqual(slept, [6000]);

  let badCalls = 0;
  const sleptBad = [];
  await assert.rejects(
    () =>
      withV2Retry(
        async () => {
          badCalls += 1;
          const err = new Error('Unknown field "page"');
          err.status = 400;
          err.code = "unknown_field";
          err.retryable = false;
          throw err;
        },
        { sleep: async (ms) => sleptBad.push(ms) },
      ),
    /Unknown field/,
  );
  assert.equal(badCalls, 1);
  assert.deepEqual(sleptBad, []);
});

test("summarizeAnalytics aggregates v2 post metrics per platform and respects --days cutoff", () => {
  const now = new Date("2026-12-04T23:00:00.000Z");
  const sample = [
    {
      externalPostId: "p1",
      platform: "instagram",
      publishedAt: "2026-12-01T12:00:00.000Z",
      post: { content: "Recent IG reel" },
      metrics: { views: 1000, reach: 800, likes: 50, comments: 4, shares: 12, saves: 5, averageWatchTime: 11200 },
    },
    {
      postId: "p2",
      platform: "facebook",
      publishedAt: "2026-10-08T12:00:00.000Z",
      post: { content: "Older FB reel" },
      metrics: { views: 5000, reach: 4000, likes: 100, comments: 2, shares: 20, clicks: 40, websiteClicks: 10 },
    },
  ];

  const all = summarizeAnalytics(sample, { now });
  assert.equal(all.totals.posts, 2);
  assert.equal(all.totals.views, 6000);
  assert.equal(all.totals.clicks, 50);
  assert.equal(all.topPosts[0].id, "p2");
  assert.equal(all.topPosts[1].avgWatchSec, 11.2);
  assert.equal(all.topPosts[1].caption, "Recent IG reel");

  const last30 = summarizeAnalytics(sample, { days: 30, now });
  assert.equal(last30.totals.posts, 1);
  assert.equal(last30.totals.views, 1000);
  assert.equal(last30.byPlatform.facebook, undefined);
});

test("buildSafeDraftPostPayload supports JPEG photos, carousels, and Stories while blocking bad media, hashtags, and unsafe Instagram options", () => {
  const photo = buildSafeDraftPostPayload({
    content: "Open court night in Chicago.",
    platforms: [
      {
        platform: "instagram",
        accountId: "6b133fc24a3de1de7a6b9e67",
        platformOptions: { userTags: [{ username: "usemybody4something", x: 0.4, y: 0.6 }] },
      },
    ],
    mediaItems: [{ type: "image", url: "https://videos.adapttolife.org/poster/giving-tuesday-2026.jpg" }],
  });
  assert.equal(photo.platforms[0].platformOptions.isAiGenerated, false);

  const carousel = buildSafeDraftPostPayload({
    content: "Full courts in Mount Prospect.",
    platforms: [
      {
        platform: "instagram",
        accountId: "6b133fc24a3de1de7a6b9e67",
        platformOptions: {
          collaborators: ["thepicklr.mountprospect"],
          userTags: [{ username: "usemybody4something", x: 0.5, y: 0.5, mediaIndex: 1 }],
        },
      },
    ],
    mediaItems: [
      { type: "image", url: "https://videos.adapttolife.org/poster/giving-tuesday-2026.jpg" },
      { type: "image", url: "https://videos.adapttolife.org/i/open-court-2.jpg" },
    ],
  });
  assert.equal(carousel.mediaItems.length, 2);

  // Story allows empty content
  const story = buildSafeDraftPostPayload({
    content: "",
    platforms: [
      {
        platform: "instagram",
        accountId: "6b133fc24a3de1de7a6b9e67",
        platformOptions: { contentType: "story" },
      },
    ],
    mediaItems: [{ type: "image", url: "https://videos.adapttolife.org/poster/giving-tuesday-2026.jpg" }],
  });
  assert.equal(story.content, "");
  assert.equal(story.platforms[0].platformOptions.contentType, "story");

  // Refusals
  assert.throws(
    () =>
      buildSafeDraftPostPayload({
        content: "No hashtags",
        hashtags: ["pickleball"],
        platforms: [{ platform: "linkedin", accountId: "acc_1" }],
      }),
    /UNKNOWN_FIELD/,
  );
  assert.throws(
    () =>
      buildSafeDraftPostPayload({
        content: "PNG refused",
        platforms: [{ platform: "instagram", accountId: "acc_ig" }],
        mediaItems: [{ type: "image", url: "https://adapttolife.org/images/court.png" }],
      }),
    /MEDIA_NOT_WATCH_HUB/,
  );
  assert.throws(
    () =>
      buildSafeDraftPostPayload({
        content: "Video as image refused",
        platforms: [{ platform: "instagram", accountId: "acc_ig" }],
        mediaItems: [{ type: "image", url: "https://videos.adapttolife.org/v/giving-tuesday-2026.mp4" }],
      }),
    /MEDIA_INVALID/,
  );
  assert.throws(
    () =>
      buildSafeDraftPostPayload({
        content: "Drive customMedia refused",
        platforms: [
          {
            platform: "instagram",
            accountId: "acc_ig",
            customMedia: [{ type: "video", url: "https://drive.google.com/file/d/abc/view" }],
          },
        ],
      }),
    /MEDIA_NOT_WATCH_HUB/,
  );
  assert.throws(
    () =>
      buildSafeDraftPostPayload({
        content: "AI label refused",
        platforms: [
          { platform: "instagram", accountId: "acc_ig", platformOptions: { isAiGenerated: true } },
        ],
        mediaItems: [{ type: "video", url: "https://videos.adapttolife.org/v/giving-tuesday-2026.mp4" }],
      }),
    /BRAND_RULE/,
  );
  assert.throws(
    () =>
      buildSafeDraftPostPayload({
        content: "SS_PERFORMANCE refused",
        platforms: [
          {
            platform: "instagram",
            accountId: "acc_ig",
            platformOptions: { trialParams: { graduationStrategy: "SS_PERFORMANCE" } },
          },
        ],
        mediaItems: [{ type: "video", url: "https://videos.adapttolife.org/v/giving-tuesday-2026.mp4" }],
      }),
    /MANUAL/,
  );
  assert.throws(
    () =>
      buildSafeDraftPostPayload({
        content: "Photo tag missing xy",
        platforms: [
          {
            platform: "instagram",
            accountId: "acc_ig",
            platformOptions: { userTags: [{ username: "usemybody4something" }] },
          },
        ],
        mediaItems: [{ type: "image", url: "https://videos.adapttolife.org/poster/giving-tuesday-2026.jpg" }],
      }),
    /x and y/,
  );
  assert.throws(
    () =>
      buildSafeDraftPostPayload({
        content: "",
        platforms: [
          {
            platform: "instagram",
            accountId: "acc_ig",
            platformOptions: { contentType: "story", collaborators: ["thepicklr.mountprospect"] },
          },
        ],
        mediaItems: [{ type: "image", url: "https://videos.adapttolife.org/poster/giving-tuesday-2026.jpg" }],
      }),
    /Story forbids/,
  );
});

test("holdPostForApproval reverts to draft if Zernio returns scheduled and reviewHeldPost blocks imminent approvals", async () => {
  const patches = [];
  const buggyClient = {
    v2: {
      posts: {
        updatePost: async (arg) => {
          patches.push(arg);
          if (patches.length === 1) return { id: "p_1", status: "scheduled" };
          return { id: "p_1", status: "draft" };
        },
        createPostReview: async () => ({ id: "p_1", status: "scheduled" }),
      },
    },
  };

  const now = new Date("2026-12-05T19:00:00.000Z");
  await assert.rejects(
    () =>
      holdPostForApproval(
        buggyClient,
        "p_1",
        { alecYes: "alec-yes", scheduledFor: "2026-12-09T11:00:00-06:00" },
        { now },
      ),
    /STAGE_B_DID_NOT_HOLD/,
  );
  assert.equal(patches.length, 2);
  assert.deepEqual(patches[1].body, { isDraft: true });

  await assert.rejects(
    () =>
      reviewHeldPost(
        buggyClient,
        "p_1",
        { decision: "approve", alecYes: "alec-yes" },
        { scheduledFor: "2026-12-05T19:04:00Z", now },
      ),
    /SCHEDULE_TOO_SOON/,
  );
});
