#!/usr/bin/env node
// scripts/social.mjs: live social accounts and post analytics via Zernio
// (@zernio/node). Reads ZERNIO_API_KEY from env, or falls back to 1Password
// ("Zernio API Keys" in the Engineering vault). Read-only: never posts.
//
//   npm run social                  connected accounts + all synced posts
//   npm run social -- --days 30     limit analytics to the last 30 days
//   npm run social -- --accounts    connected accounts only
//   npm run social -- --json        machine-readable JSON output
import { createZernioClient, fetchAllAnalyticsPosts, summarizeAnalytics } from "./lib/zernio.mjs";

const args = process.argv.slice(2);
const asJson = args.includes("--json");
const accountsOnly = args.includes("--accounts");
const daysIdx = args.indexOf("--days");
const days = daysIdx >= 0 ? Number(args[daysIdx + 1]) : null;
if (daysIdx >= 0 && (!Number.isFinite(days) || days <= 0)) {
  console.error("Invalid --days value: expected a positive number.");
  process.exit(2);
}

const client = createZernioClient();
const accRes = await client.accounts.listAccounts();
const accData = accRes?.data ?? accRes ?? {};
const accounts = (accData.accounts || []).map((a) => ({
  id: a._id || a.id,
  platform: a.platform,
  username: a.username || "",
  displayName: a.displayName || "",
  followers: a.followersCount ?? null,
  active: Boolean(a.isActive),
  url: a.profileUrl || "",
}));

if (accountsOnly) {
  if (asJson) {
    console.log(JSON.stringify({ accounts }, null, 2));
  } else {
    console.log(`Zernio connected accounts (${accounts.length})\n`);
    for (const a of accounts) {
      const f = a.followers === null ? "-" : String(a.followers);
      console.log(
        `${a.platform.padEnd(10)}  @${a.username.padEnd(20)}  ${f.padStart(6)} followers  ${a.id}  ${a.active ? "active" : "inactive"}`,
      );
    }
  }
  process.exit(0);
}

const { overview, posts } = await fetchAllAnalyticsPosts(client);
const summary = summarizeAnalytics(posts, { days });

if (asJson) {
  console.log(JSON.stringify({ accounts, overview, summary }, null, 2));
  process.exit(0);
}

console.log(`Zernio social overview (${days ? `last ${days} days` : "all synced posts"})\n`);
console.log(`Connected accounts (${accounts.length}):`);
for (const a of accounts) {
  const f = a.followers === null ? "-" : String(a.followers);
  console.log(`  ${a.platform.padEnd(10)}  @${a.username.padEnd(20)}  ${f.padStart(6)} followers  (${a.displayName})`);
}

console.log("\nPlatform totals:");
console.log(
  `  ${"platform".padEnd(10)}  ${"posts".padStart(5)}  ${"views".padStart(8)}  ${"reach".padStart(8)}  ${"likes".padStart(6)}  ${"cmts".padStart(5)}  ${"shares".padStart(6)}  ${"saves".padStart(5)}  ${"clicks".padStart(6)}`,
);
for (const [plat, s] of Object.entries(summary.byPlatform)) {
  console.log(
    `  ${plat.padEnd(10)}  ${String(s.posts).padStart(5)}  ${String(s.views).padStart(8)}  ${String(s.reach).padStart(8)}  ${String(s.likes).padStart(6)}  ${String(s.comments).padStart(5)}  ${String(s.shares).padStart(6)}  ${String(s.saves).padStart(5)}  ${String(s.clicks).padStart(6)}`,
  );
}
const t = summary.totals;
console.log(
  `  ${"TOTAL".padEnd(10)}  ${String(t.posts).padStart(5)}  ${String(t.views).padStart(8)}  ${String(t.reach).padStart(8)}  ${String(t.likes).padStart(6)}  ${String(t.comments).padStart(5)}  ${String(t.shares).padStart(6)}  ${String(t.saves).padStart(5)}  ${String(t.clicks).padStart(6)}`,
);

console.log("\nTop 10 posts by views:");
for (const p of summary.topPosts) {
  const avg = p.avgWatchSec !== null ? `${p.avgWatchSec}s` : "-";
  const cap = p.caption.length > 56 ? `${p.caption.slice(0, 55)}…` : p.caption || "(no caption)";
  console.log(
    `  ${p.publishedAt || "unknown   "}  ${p.platform.padEnd(9)}  ${String(p.views).padStart(7)} views  ${String(p.shares).padStart(4)} shr  ${String(p.comments).padStart(3)} cmt  ${avg.padStart(5)}  ${cap}`,
  );
}
