#!/usr/bin/env node
// Run the athlete portal (docs/CREW-PORTAL.md). Nothing is written without --yes.
//
//   cfrun node scripts/crew.mjs list                         who and what is on it (no emails)
//   cfrun node scripts/crew.mjs post pack.json --yes         add or change a video pack or an update
//   cfrun node scripts/crew.mjs members crew.json --yes      add or change people
//   cfrun node scripts/crew.mjs remove <person-slug> --yes   turn a person off and sign them out
//   cfrun node scripts/crew.mjs hide <post-id> --yes         take a post off the page
//
// Add --staging to work on atl-crew-staging, which only ever gets made-up
// people. The members file holds real email addresses: keep it out of this repo.
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { atlAccountId } from "./check-d1-schema.mjs";
import { membersSql, postRow, postSql, removeSql, sqlValue } from "./lib/crew-pack.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const VIDEOS = "https://videos.adapttolife.org";
const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const [command, target] = args.filter((a) => !a.startsWith("--"));
const staging = flags.has("--staging");
const DB = staging ? "atl-crew-staging" : "atl-crew";

const fail = (message) => {
  console.error(message);
  process.exit(1);
};
for (const f of flags)
  if (!["--yes", "--staging"].includes(f)) fail(`Unknown option ${f}`);

async function wrangler(extra) {
  const env = { ...process.env, CLOUDFLARE_ACCOUNT_ID: await atlAccountId() };
  // The queried rows can hold names; stderr is wrangler's own chatter.
  return execFileSync("npx", ["wrangler", "d1", "execute", DB, "--remote", ...extra], {
    cwd: ROOT,
    env: staging ? { ...env, ATL_TARGET: "staging" } : env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
}
async function query(sql) {
  const out = await wrangler(["--json", "--command", sql]);
  return JSON.parse(out.slice(out.indexOf("[")))[0].results;
}
async function write(sql) {
  if (!flags.has("--yes")) {
    console.log(`\nNothing written. Add --yes to write this to ${DB}.`);
    return;
  }
  const dir = mkdtempSync(path.join(tmpdir(), "crew-"));
  try {
    const file = path.join(dir, "write.sql");
    writeFileSync(file, sql, { mode: 0o600 });
    await wrangler(["--yes", "--file", file]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  console.log(`Written to ${DB}.`);
}
const refuse = (problems) => {
  if (problems.length) fail(`Not written:\n- ${problems.join("\n- ")}`);
};

if (command === "list") {
  const people = await query(
    "SELECT m.name, m.slug, m.active, m.ig_account, (SELECT COUNT(*) FROM crew_emails e WHERE e.member_id = m.id) AS emails, (SELECT MAX(created_at) FROM crew_events v WHERE v.member_id = m.id) AS last_seen FROM crew_members m ORDER BY m.name",
  );
  const posts = await query(
    "SELECT id, kind, title, active, live_at, ends_at FROM crew_posts ORDER BY live_at DESC",
  );
  console.table(people);
  console.table(posts);
} else if (command === "post" && target) {
  const { row, problems } = postRow(JSON.parse(readFileSync(target, "utf8")));
  refuse(problems);
  if (row.kind === "pack") {
    for (const file of [
      `v/${row.video_slug}.mp4`,
      `poster/${row.video_slug}.jpg`,
      `watch/${row.video_slug}`,
    ]) {
      const res = await fetch(`${VIDEOS}/${file}`, { method: "HEAD" });
      if (!res.ok) problems.push(`${VIDEOS}/${file} answers ${res.status}`);
      if (file.startsWith("v/"))
        row.video_bytes = Number(res.headers.get("content-length")) || null;
    }
    refuse(problems);
  }
  console.log(row);
  await write(postSql(row));
} else if (command === "members" && target) {
  const from = path.relative(ROOT, realpathSync(target));
  if (!staging && from !== ".." && !from.startsWith(`..${path.sep}`))
    fail("Keep the members file outside this repo: it holds real email addresses.");
  const list = JSON.parse(readFileSync(target, "utf8"));
  const { sql, problems } = membersSql(list);
  refuse(problems);
  for (const m of list)
    console.log(
      `${m.name}: ${m.emails.length} email(s), Instagram ${m.ig_account || "not known"}`,
    );
  await write(sql);
} else if (command === "remove" && target) {
  console.log(`Turn off ${target} and sign them out everywhere.`);
  await write(removeSql(target));
} else if (command === "hide" && target) {
  console.log(`Take ${target} off the page.`);
  await write(`UPDATE crew_posts SET active = 0 WHERE id = ${sqlValue(target)};`);
} else {
  const help = readFileSync(fileURLToPath(import.meta.url), "utf8").split(
    "\nimport ",
  )[0];
  console.log(
    help
      .split("\n")
      .slice(1)
      .map((l) => l.replace(/^\/\/ ?/, ""))
      .join("\n"),
  );
  process.exit(command ? 2 : 0);
}
