// scripts/build-asnm.mjs — put the real directory on /adaptive-sports-near-me.
//
// adaptivesportsnearme.com is IN BETA (2026-10-30): approved beta testers sign
// in with their email; everyone else sees a sign-in card (ASNM #132). This page
// must say the same thing: in beta, never "open to everyone" and never "free to
// search, no account" until the gate comes down.
//
// Counts come from the directory's own /api/stats (production D1) with the
// committed data/asnm-stats.json as fallback when the beta session is missing
// or expired. Both the interactive preview (<!-- asnm:demo -->) and the proof
// numbers block (<!-- asnm:stats -->) are generated from that same stats object.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { applyIcons } from "./lib/apply-icons.mjs";
import { renderAsnmDemo, renderAsnmStats } from "./lib/asnm-demo.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = join(ROOT, "data", "asnm-stats.json");
const SITE = "https://adaptivesportsnearme.com";
const n = (x) => Number(x).toLocaleString("en-US");

const SESSION =
  process.env.ASNM_BETA_SESSION ||
  join(homedir(), ".config/agentos/asnm/prod-beta-session.json");
const cookie = existsSync(SESSION)
  ? (JSON.parse(readFileSync(SESSION, "utf8")).cookies || [])
      .filter((c) => /adaptivesportsnearme\.com$/.test(c.domain))
      .map((c) => `${c.name}=${c.value}`)
      .join("; ")
  : "";

let stats;
let live = false;
try {
  if (!cookie) throw new Error(`no beta session at ${SESSION}`);
  const r = await fetch(`${SITE}/api/stats`, {
    headers: { cookie },
    signal: AbortSignal.timeout(20000),
  });
  if (r.status === 401)
    throw new Error("HTTP 401: the beta session has expired; renew it");
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const d = await r.json();
  if (!d.ok || !d.programs) throw new Error("payload missing programs");
  stats = d;
  live = true;
  const keep = {
    ok: d.ok,
    programs: d.programs,
    sources: d.sources,
    bySport: d.bySport,
    byState: d.byState,
  };
  writeFileSync(CACHE, JSON.stringify(keep, null, 1) + "\n");
} catch (e) {
  console.log(
    `  WARN  live stats unavailable (${e.message}); using the last committed copy`,
  );
  stats = JSON.parse(readFileSync(CACHE, "utf8"));
}

const demoBlock = `<!-- asnm:demo -->\n  ${renderAsnmDemo(stats)}\n  <!-- /asnm:demo -->`;
const statsBlock = `<!-- asnm:stats -->\n  ${renderAsnmStats(stats)}\n  <!-- /asnm:stats -->`;

const page = join(ROOT, "public", "adaptive-sports-near-me.html");
let html = readFileSync(page, "utf8");

const DEMO_RE = /<!-- asnm:demo -->[\s\S]*?<!-- \/asnm:demo -->/;
const STATS_RE = /<!-- asnm:stats -->[\s\S]*?<!-- \/asnm:stats -->/;

if (DEMO_RE.test(html)) html = html.replace(DEMO_RE, demoBlock);
if (STATS_RE.test(html)) html = html.replace(STATS_RE, statsBlock);
else
  html = html.replace(
    /(\n  <!-- LAKE \/ AMP -->)/,
    `\n  ${statsBlock}\n$1`,
  );

writeFileSync(page, applyIcons(html));

console.log(
  `  asnm stats ${live ? "LIVE" : "from cache"}: ${n(stats.programs)} programs, ${stats.byState.length} states, ${stats.sources} sources, ${stats.bySport.length} sports`,
);
