import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveZernioApiKey,
  buildSafeDraftPostPayload,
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

test("buildSafeDraftPostPayload blocks publishNow and forces requiresApproval", () => {
  assert.throws(
    () =>
      buildSafeDraftPostPayload({
        content: "Hello",
        platforms: [{ platform: "instagram", accountId: "acc_1" }],
        publishNow: true,
      }),
    /publishNow is disabled/,
  );

  const draft = buildSafeDraftPostPayload({
    content: "Meet the Crew",
    platforms: [{ platform: "instagram", accountId: "acc_1" }],
    externalId: "cm_atl_261204_k7q2",
  });
  assert.equal(draft.requiresApproval, true);
  assert.equal(draft.isDraft, true);
  assert.equal(draft.externalId, "cm_atl_261204_k7q2");
  assert.equal(draft.publishNow, undefined);
});

test("buildSafeDraftPostPayload refuses past or near-immediate scheduledFor", () => {
  const now = new Date("2026-12-04T23:00:00.000Z");
  assert.throws(
    () =>
      buildSafeDraftPostPayload(
        {
          content: "Too soon",
          platforms: [{ platform: "instagram", accountId: "acc_1" }],
          scheduledFor: "2026-12-04T23:05:00.000Z",
        },
        { now },
      ),
    /at least 10 minutes/,
  );

  const scheduled = buildSafeDraftPostPayload(
    {
      content: "Scheduled safely",
      platforms: [{ platform: "instagram", accountId: "acc_1" }],
      scheduledFor: "2026-12-05T18:00:00.000Z",
      timezone: "America/Chicago",
    },
    { now },
  );
  assert.equal(scheduled.requiresApproval, true);
  assert.equal(scheduled.isDraft, undefined);
  assert.equal(scheduled.scheduledFor, "2026-12-05T18:00:00.000Z");
  assert.equal(scheduled.timezone, "America/Chicago");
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
