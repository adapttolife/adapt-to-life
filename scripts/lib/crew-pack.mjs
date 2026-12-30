// What goes into the athlete portal's database, checked before it is written.
// Pure functions: scripts/crew.mjs runs the SQL these return.
import { randomUUID } from "node:crypto";
import { cleanEmail } from "../../src/crew.js";

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const HANDLE = /(?<![\w.])@[\w.]+/g; // @atc.mobility is a name, not an address
const WEB_ADDRESS = /https?:\S*|[\w-]+\.[a-z]{2,}\S*/i;

// The house voice for any words the crew reads or posts: no dashes, emoji or
// hashtags, and nothing that assumes the reader stands or walks. The page's own
// words are held to it too (test/crew.test.js, browser/crew.spec.mjs).
const NOT_OUR_VOICE = [
  ["a dash", /[\p{Dash_Punctuation}\u2212]/u],
  ["an emoji", /(?![©®™])[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u],
  ["a hashtag", /#[\p{N}_]*\p{L}+/u],
  ...[
    /\b(?:stand(?:s|ing|outs?|ups?)?|stood|walk(?:s|ed|ing|through)?)\b/i,
    /\b(?:foot(?:ing|steps?|work)|(?:on|set|right|wrong)\s+foot)\b/i,
    /\bfoot\s+(?:forward|in\s+the\s+door)\b/i,
    /\bstep(?:s|ped|ping)?\s+(?:up|in(?:to)?|on(?:to)?|out|off|back|forward)\b/i,
    /\b(?:on|off)\s+(?:(?:your|their|our|my|his|her|own|two)\s+)+feet\b/i,
  ].map((pattern) => ["a standing or walking word", pattern]),
];
// Hybrid games do have standing players, so saying that much is fine.
const HYBRID =
  /\b(?:wheelchair(?:,|\s+and|\s+or)\s+standing|standing\s+(?:(?:and|or)\s+wheelchair|(?:athlete|friend|opponent|partner|player|teammate)s?))\b/gi;
export function voiceProblems(text) {
  const words = String(text).replace(HYBRID, "");
  return NOT_OUR_VOICE.map(([what, pattern]) => [what, words.match(pattern)])
    .filter(([, hit]) => hit)
    .map(([what, hit]) => `it has ${what} (${hit[0]})`);
}

// Captions are also one or two lines, 15 to 30 words (Alec, Dec 21 2026), with
// no web address, because nobody can tap one there. Returns what is wrong, in
// words. Never saying who is talking in the video is the one rule a person
// still has to check.
export function captionProblems(caption) {
  const text = String(caption || "").trim();
  if (!text) return ["it is empty"];
  const problems = voiceProblems(text);
  const words = text.split(/\s+/).length;
  if (words < 15 || words > 30) problems.push(`it is ${words} words, not 15 to 30`);
  if (text.split("\n").filter((l) => l.trim()).length > 2)
    problems.push("it is more than two lines");
  const [address] = text.replace(HANDLE, "").match(WEB_ADDRESS) || [];
  if (address)
    problems.push(
      `it has a web address (${address}): say link in the @adapt_to_life_org bio, and check adapttolife.org/links shows it`,
    );
  return problems;
}

const time = (value, field, problems, required) => {
  if (!value && !required) return null;
  // A time with no zone would silently mean something else on another machine.
  if (!/T.*(Z|[+-]\d\d:\d\d)$/.test(String(value)) || Number.isNaN(Date.parse(value))) {
    problems.push(
      `${field} must be a time with a zone, like 2026-12-22T12:15:00-06:00`,
    );
    return null;
  }
  return new Date(value).toISOString();
};

// A pack or an update, from its JSON file, as a crew_posts row.
export function postRow(input, now = new Date().toISOString()) {
  const problems = [];
  const p = input || {};
  if (!SLUG.test(p.id || "")) problems.push("id must be lowercase words and hyphens");
  if (!["pack", "update"].includes(p.kind))
    problems.push("kind must be pack or update");
  if (!p.title) problems.push("title is missing");
  // Not location_tip: a place keeps its own name, hyphens and all.
  for (const field of ["title", "body", "link_label"])
    for (const m of voiceProblems(p[field] || "")) problems.push(`${field}: ${m}`);
  const row = {
    id: p.id,
    lane: "crew",
    kind: p.kind,
    title: p.title,
    body: p.body || null,
    link: p.link || null,
    link_label: p.link_label || null,
    video_slug: null,
    video_bytes: null,
    caption: null,
    captions_json: null,
    location_tip: null,
    live_at: time(p.live_at, "live_at", problems, true),
    ends_at: time(p.ends_at, "ends_at", problems, false),
    active: 1,
    created_at: now,
  };
  if (row.live_at && row.ends_at && row.ends_at <= row.live_at)
    problems.push("ends_at is not after live_at");
  if (p.kind === "pack") {
    if (!SLUG.test(p.video_slug || ""))
      problems.push("video_slug is missing or not a slug");
    for (const m of captionProblems(p.caption)) problems.push(`caption: ${m}`);
    for (const [who, own] of Object.entries(p.captions || {}))
      for (const m of captionProblems(own)) problems.push(`caption for ${who}: ${m}`);
    Object.assign(row, {
      video_slug: p.video_slug,
      caption: p.caption,
      captions_json: p.captions ? JSON.stringify(p.captions) : null,
      location_tip: p.location_tip || null,
    });
  }
  if (p.link && !/^https:\/\//.test(p.link))
    problems.push("link must start with https://");
  if (p.link && !p.link_label) problems.push("link_label is missing");
  return { row, problems };
}

export const sqlValue = (v) =>
  v === null || v === undefined
    ? "NULL"
    : typeof v === "number"
      ? String(v)
      : `'${String(v).replace(/'/g, "''")}'`;

export function postSql(row) {
  const cols = Object.keys(row);
  const update = cols.filter((c) => c !== "id" && c !== "created_at");
  return `INSERT INTO crew_posts (${cols.join(", ")}) VALUES (${cols.map((c) => sqlValue(row[c])).join(", ")})
ON CONFLICT(id) DO UPDATE SET ${update.map((c) => `${c} = excluded.${c}`).join(", ")};`;
}

// The crew, from a private JSON file: [{slug, name, ig_account, emails: []}].
// Someone missing from the file is left as they are; removing a person is its
// own command.
export function membersSql(list, now = new Date().toISOString()) {
  const problems = [];
  const seen = new Map();
  const slugs = new Set();
  const sql = [];
  const addresses = []; // written last, so an address can move between people
  for (const m of list || []) {
    const who = m?.slug || "(no slug)";
    if (!SLUG.test(m?.slug || ""))
      problems.push(`${who}: slug is missing or not a slug`);
    if (slugs.has(m?.slug)) problems.push(`${who}: is in the file twice`);
    slugs.add(m?.slug);
    if (!m?.name) problems.push(`${who}: name is missing`);
    if (m?.ig_account && !["public", "private"].includes(m.ig_account))
      problems.push(`${who}: ig_account must be public, private or left out`);
    const emails = [...new Set((m?.emails || []).map(cleanEmail))];
    if (!emails.length) problems.push(`${who}: no email, so they could not sign in`);
    if (emails.includes("")) problems.push(`${who}: one email is not valid`);
    for (const e of emails) {
      if (seen.has(e) && seen.get(e) !== m.slug)
        problems.push(`${who} and ${seen.get(e)} share an email`);
      seen.set(e, m.slug);
    }
    const id = `(SELECT id FROM crew_members WHERE slug = ${sqlValue(m?.slug)})`;
    sql.push(
      `INSERT INTO crew_members (id, slug, name, lane, ig_account, active, created_at) VALUES (${sqlValue(randomUUID())}, ${sqlValue(m?.slug)}, ${sqlValue(m?.name)}, 'crew', ${sqlValue(m?.ig_account || null)}, 1, ${sqlValue(now)}) ON CONFLICT(slug) DO UPDATE SET name = excluded.name, ig_account = excluded.ig_account, active = 1;`,
      // The file is the whole truth about one person's addresses, and dropping
      // one signs that person out.
      `DELETE FROM crew_sessions WHERE member_id = ${id} AND EXISTS (SELECT 1 FROM crew_emails WHERE member_id = ${id} AND email NOT IN (${emails.map(sqlValue).join(", ") || "''"}));`,
      `DELETE FROM crew_emails WHERE member_id = ${id};`,
    );
    addresses.push(
      ...emails.map(
        (e) =>
          `INSERT INTO crew_emails (email, member_id) VALUES (${sqlValue(e)}, ${id});`,
      ),
    );
  }
  if (!sql.length) problems.push("the file lists nobody");
  return { sql: [...sql, ...addresses].join("\n"), problems };
}

export function removeSql(slug) {
  const id = `(SELECT id FROM crew_members WHERE slug = ${sqlValue(slug)})`;
  return `UPDATE crew_members SET active = 0 WHERE slug = ${sqlValue(slug)};
DELETE FROM crew_sessions WHERE member_id = ${id};`;
}
