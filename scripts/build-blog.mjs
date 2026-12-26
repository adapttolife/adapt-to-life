#!/usr/bin/env node
// scripts/build-blog.mjs: the blog, from data/blog.mjs.
//
// Writes the hub (public/blog.html, served at /blog), one page per post
// (public/blog/<slug>.html), the RSS feed (public/blog/feed.xml) and the map
// for AI search (public/llms.txt). The hub also collects pages that already
// live at their own URL (people pages, event stories, guides, /numbers); their
// titles and dates come from data/event-stories.mjs and data/guides.mjs where
// those own them, so the blog never disagrees with the page it links to.
//
// The look (Court-Side Editorial v2, Dec 2026): informed by Empower Pickleball's
// typography/hierarchy via extract-taste and refined through Impeccable critique
// & audit on Adapt To Life's locked beige (#EFE8DC), off-white (#F9F7F2), and
// Night & Orange palette. Hub uses a 1080px 2-column desktop masthead + split
// featured lead + 3-column magazine grid (2-col tablet, crisp rows on phone);
// posts use a 720px reading column with bold airy headlines, wrap-safe byline
// + inline Share, italicized editorial lead, clean bordered "In short",
// left-ruled blockquotes, reading-progress bar, and dual athlete/donor doors.
//
// The paper (Dec 18 2026, Alec: "push the blog into a full newspaper look"):
// the hub is the front page of "The Adaptive Record", one sheet of newsprint
// with a nameplate, an edition line, a section index, the lead, stories in
// ruled columns and a rail with the subscribe coupon, the briefs and the two
// doors. Posts sit on the same sheet under a nameplate strip. Photos stay
// exactly as taken, in full colour (Alec, Dec 18 2026: the pictures are too
// powerful to obscure); the look lives in src/css/paper-news.css, loaded on
// these pages only.
//
// Posts are signed by a person, with their face (Alec, Nov 12 2026: "Should
// the author be me? A person? Use my profile picture more? Give more
// authenticity"): the byline, a "Written by" box at the end and the structured
// data all name them. The hub and the pages it collects carry no author (Alec,
// Nov 12 2026: "Most of what we have is website content that we're packaging
// into the blog ... Maybe for now we just have nothing?").
//
// Each post carries BlogPosting + BreadcrumbList structured data and the "In
// short" summary up top: search engines and AI answers quote the first clear
// answer on a page, so it comes first.
//
//   node scripts/build-blog.mjs          write everything
//   node scripts/build-blog.mjs --check  fail if anything is stale
import {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  unlinkSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { SECTIONS, AUTHORS, LISTED, POSTS } from "../data/blog.mjs";
import {
  blogIndex,
  photoName,
  moreFromBlog,
  MORE_START,
  MORE_END,
} from "./lib/blog-index.mjs";
import { icon } from "./lib/icons.mjs";
import { pageShell, metaBlock, esc, text } from "./lib/page-shell.mjs";
import { versionHtml } from "./version-assets.mjs";
import { STORIES } from "../data/event-stories.mjs";
import { resultLine } from "./lib/results.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://adapttolife.org";
const check = process.argv.includes("--check");
const shell = pageShell(ROOT);
const ARROW = `<span class="arrow">${icon("arrow", "bold")}</span>`;
const EXT = `<span class="arrow">${icon("external", "bold")}</span>`;
const FEED = "/blog/feed.xml";

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const MONTHS_FULL = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const day = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
};
const dayFull = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${MONTHS_FULL[m - 1]} ${d}, ${y}`;
};
// RFC 822 for RSS, at noon Chicago time so the day never slips.
const rfc822 = (iso) =>
  new Date(`${iso}T18:00:00Z`).toUTCString().replace("GMT", "+0000");
const words = (html) => text(html).split(/\s+/).filter(Boolean).length;
const minutes = (html) => Math.max(1, Math.round(words(html) / 230));

// The main text of a page already on the site, for its reading time.
function pageMain(href) {
  const file = join(ROOT, "public", href.replace(/^\//, "") + ".html");
  if (!existsSync(file))
    throw new Error(`blog lists ${href}, but ${file} does not exist`);
  const html = readFileSync(file, "utf8");
  const main = html.match(/<main>([\s\S]*?)<\/main>/);
  if (!main) throw new Error(`${href} has no <main>`);
  return main[1]
    .replace(new RegExp(`${MORE_START}[\\s\\S]*?${MORE_END}`), "") // not the page's own words
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<style[\s\S]*?<\/style>/g, "");
}

// ---- photos -----------------------------------------------------------------
// Every entry gets a 480px-wide thumbnail; a post, and whichever entry leads
// the hub, also get 800 and 1200 for a cover (never blown up past the
// source: a width more than 15% over the region is skipped). Names carry a
// hash of the spec, so a new crop is a new file and old files are removed
// (only files this script made live in images/blog).
const IMG_DIR = join(ROOT, "public/images/blog");
const wanted = new Set();
async function photoOf(key, spec, widths) {
  if (!spec?.src) throw new Error(`${key}: every entry needs a photo (data/blog.mjs)`);
  const { src, x, y, w, h } = spec;
  if (Math.abs(w / h - 1.5) > 0.01)
    throw new Error(`${key}: photo region ${w}x${h} is not 3:2`);
  const out = {};
  for (const width of widths.filter((wd, i) => i === 0 || wd <= w * 1.15)) {
    const name = photoName(key, spec, width);
    wanted.add(name);
    out[width] = `/images/blog/${name}`;
    if (existsSync(join(IMG_DIR, name))) continue;
    if (check) throw new Error(`${key}: ${name} is missing; run npm run blog`);
    mkdirSync(IMG_DIR, { recursive: true });
    const meta = await sharp(join(ROOT, src)).metadata();
    if (x + w > meta.width || y + h > meta.height)
      throw new Error(
        `${key}: crop runs outside ${src} (${meta.width}x${meta.height})`,
      );
    await sharp(join(ROOT, src))
      .extract({ left: x, top: y, width: w, height: h })
      .resize(width, Math.round((width * 2) / 3))
      .webp({ quality: 72 })
      .toFile(join(IMG_DIR, name));
    console.log(`public/images/blog/${name}`);
  }
  return { ...out, alt: spec.alt || "" };
}
// A person's face: a square region, cut once to a 160px avatar (sharp at 2x
// for the 72px "Written by" box, and reused for the smaller bylines).
async function avatarOf(key, spec) {
  const { src, x, y, w, h } = spec || {};
  if (!src) throw new Error(`author ${key}: needs a photo (data/blog.mjs AUTHORS)`);
  if (w !== h) throw new Error(`author ${key}: photo region ${w}x${h} is not square`);
  const tag = createHash("sha256")
    .update(JSON.stringify({ src, x, y, w, h, width: 160, q: 80 }))
    .digest("hex")
    .slice(0, 8);
  const name = `author-${key}-160.${tag}.webp`;
  wanted.add(name);
  if (!existsSync(join(IMG_DIR, name))) {
    if (check) throw new Error(`author ${key}: ${name} is missing; run npm run blog`);
    mkdirSync(IMG_DIR, { recursive: true });
    const meta = await sharp(join(ROOT, src)).metadata();
    if (x + w > meta.width || y + h > meta.height)
      throw new Error(
        `author ${key}: crop runs outside ${src} (${meta.width}x${meta.height})`,
      );
    await sharp(join(ROOT, src))
      .extract({ left: x, top: y, width: w, height: h })
      .resize(160, 160)
      .webp({ quality: 80 })
      .toFile(join(IMG_DIR, name));
    console.log(`public/images/blog/${name}`);
  }
  return `/images/blog/${name}`;
}
// "Instagram", "LinkedIn": the name of the site a profile link points to.
const profileName = (u) => {
  const host = new URL(u).hostname.replace(/^www\./, "");
  return (
    {
      "instagram.com": "Instagram",
      "linkedin.com": "LinkedIn",
      "x.com": "X",
      "twitter.com": "X",
      "facebook.com": "Facebook",
      "youtube.com": "YouTube",
      "tiktok.com": "TikTok",
    }[host] || host
  );
};
const PEOPLE = {};
for (const [k, a] of Object.entries(AUTHORS))
  PEOPLE[k] = { ...a, key: k, avatar: await avatarOf(k, a.photo) };
const authorOf = (slug, p) => {
  if (!PEOPLE[p.author])
    throw new Error(`${slug}: author ${p.author} is not in AUTHORS (data/blog.mjs)`);
  return PEOPLE[p.author];
};

const COVER = [480, 800, 1200];
const largest = (ph) => ph[1200] || ph[800] || ph[480];

// ---- entries: everything the hub lists, newest first ----------------------
// The list itself comes from scripts/lib/blog-index.mjs (shared with the
// "More from the blog" sections); this adds reading times and photos.
async function entries() {
  const out = blogIndex();
  for (const e of out) {
    e.mins = minutes(e.post ? e.post.body : pageMain(e.href));
    e.photo = await photoOf(e.key, e.spec, e.post ? COVER : [480]);
    // Photos show as they are, in full colour (Alec, Dec 18 2026: "I'd much
    // rather just go back to the original images... and not obscure" them).
    e.print = await photoOf(e.key, e.spec, [480]);
    if (e.post) e.printCover = await photoOf(e.key, e.spec, COVER);
  }
  // The newest entry leads the hub on a cover, post or page.
  if (out[0] && !out[0].post) {
    out[0].photo = await photoOf(out[0].key, out[0].spec, COVER);
    out[0].printCover = out[0].photo;
  }
  return out;
}

// ---- shared pieces ---------------------------------------------------------
const STYLE = `<style>
  /* The blog (scripts/build-blog.mjs): Court-Side Editorial v2.
     Locked Night & Orange + Laura's beige/off-white palette, Sofia Sans,
     1080px hub grid, 720px reading column, wrap-safe metadata, accessible states,
     and balanced phone / iPad / desktop adaptation. */
  .bp{ --rule:rgba(59,59,70,0.14); --rule-strong:rgba(59,59,70,0.24); }
  .bp-sr{ position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip:rect(0,0,0,0); white-space:nowrap; border:0; }
  .bp a:focus-visible{ outline:2px solid var(--orange-ink); outline-offset:2px; border-radius:3px; }
  .bp-col{ width:100%; max-width:1080px; margin-inline:auto; padding-inline:clamp(1.25rem,4.5vw,2.5rem); }
  .bp-col--read{ max-width:var(--reading); padding-inline:clamp(1.4rem,5.5vw,2.5rem); }

  /* Reading progress bar on post pages (GPU-composited, hidden on reduced motion). */
  .bp-progress{ position:fixed; top:0; left:0; width:100%; height:2px; background:var(--orange); transform:scaleX(0); transform-origin:left center; z-index:90; pointer-events:none; }

  .bp-sub{ margin-top:0; max-width:none; }
  .bp-sub-label{ display:block; margin-bottom:0.55rem; font-size:0.88rem; font-weight:700; color:var(--ink); line-height:1.35; }
  .bp-sub-row{ display:flex; flex-wrap:wrap; gap:0.55rem; }
  .bp-sub input[type=email]{ flex:1 1 13rem; min-width:0; min-height:46px; padding:0 0.95rem; border-radius:var(--r-md); border:1px solid var(--rule-strong); background:var(--paper); color:var(--ink); font:inherit; font-size:1rem; transition:border-color .16s ease; }
  .bp-sub input[type=email]::placeholder{ color:var(--muted); }
  .bp-sub input[type=email]:focus-visible{ outline:2px solid var(--orange-ink); outline-offset:2px; border-color:var(--orange-ink); }
  .bp-sub input[type=email][aria-invalid="true"]{ border-color:var(--err); }
  .bp-sub .btn{ flex:none; min-height:46px; justify-content:center; }
  @media (max-width:480px){
    .bp-sub-row{ flex-direction:column; }
    .bp-sub input[type=email]{ flex:0 0 auto; width:100%; height:46px; }
    .bp-sub .btn{ width:100%; }
  }
  .bp-author-sub .bp-sub-row{ flex-direction:column; }
  .bp-author-sub .bp-sub input[type=email]{ flex:0 0 auto; width:100%; height:46px; }
  .bp-author-sub .bp-sub .btn{ width:100%; }
  @media (min-width:540px){
    .bp-author-sub .bp-sub-row{ flex-direction:row; }
    .bp-author-sub .bp-sub input[type=email]{ flex:1 1 13rem; width:auto; }
    .bp-author-sub .bp-sub .btn{ width:auto; }
  }
  .bp-sub .foot-sub-msg{ margin-top:0.55rem; min-height:1.25em; font-size:0.9rem; font-weight:600; color:var(--ink); }
  .bp-sub .foot-sub-msg.is-ok{ color:var(--ok); }
  .bp-sub .foot-sub-msg.is-err{ color:var(--err); }
  .bp-rss{ margin-top:0.55rem; font-size:0.86rem; color:var(--muted); }
  .bp-rss a{ display:inline-flex; align-items:center; min-height:44px; color:var(--muted); text-decoration:underline; text-underline-offset:3px; }
  .bp-rss a:hover{ color:var(--ink); }

  /* Tabs: clean editorial section filter row. */
  .bp-tabs-row{ display:flex; gap:1.35rem; overflow-x:auto; overscroll-behavior-x:contain; scroll-padding-inline:1rem; scrollbar-width:none; border-bottom:1px solid var(--rule); }
  .bp-tabs-row::-webkit-scrollbar{ display:none; }
  @media (max-width:560px){
    .bp-tabs-row{ gap:1.1rem; padding-right:2rem; -webkit-mask-image:linear-gradient(to right, black calc(100% - 2rem), transparent); mask-image:linear-gradient(to right, black calc(100% - 2rem), transparent); }
    .bp-tabs-row.at-end{ -webkit-mask-image:none; mask-image:none; }
  }
  .bp-tab{ flex:none; display:inline-flex; align-items:center; min-height:46px; padding-bottom:2px; font-weight:700; font-size:0.95rem; letter-spacing:0.005em; color:var(--muted); text-decoration:none; white-space:nowrap; box-shadow:inset 0 -2px 0 transparent; transition:color .16s ease, box-shadow .16s ease; }
  .bp-tab:hover{ color:var(--ink); }
  .bp-tab[aria-current="true"]{ color:var(--ink); box-shadow:inset 0 -2px 0 var(--orange-ink); }
  .bp-tab:focus-visible{ outline:2px solid var(--orange-ink); outline-offset:-2px; border-radius:3px; }
  .bp-blurb{ padding-top:1rem; color:var(--muted); font-size:0.96rem; line-height:1.5; }

  /* Wrap-safe editorial metadata: crisp orange section label + muted date & read time,
     zero stray leading or trailing pipes when wrapping on narrow screens. */
  .bp-meta{ margin-top:0; display:flex; flex-wrap:wrap; align-items:baseline; column-gap:0.65rem; row-gap:0.15rem; font-size:0.78rem; line-height:1.4; max-width:100%; }
  .bp-meta-sec{ font-weight:700; letter-spacing:0.06em; text-transform:uppercase; color:var(--orange-ink); }
  .bp-meta-info{ font-weight:600; letter-spacing:0.03em; text-transform:uppercase; color:var(--muted); }

  /* Clipped rounded photo frame with subtle hover lift. */
  .bp-ph-wrap{ display:block; overflow:hidden; border-radius:var(--r-md); border:1px solid var(--rule); background:var(--hairline); }
  .bp-ph{ display:block; width:100%; height:auto; aspect-ratio:3/2; object-fit:cover; background:var(--hairline); }


  /* Editorial post list: crisp rows on phone (<600px), 2-col tablet (iPad portrait),
     3-col magazine grid on desktop (>=920px). Mobile row dividers scoped strictly to phone. */
  .bp-list{ list-style:none; margin:0; padding:0; }
  .bp-item{ position:relative; display:grid; align-items:start; }
  .bp-item .bp-card-body{ grid-area:body; min-width:0; }
  .bp-item .bp-ph-wrap{ grid-area:img; }
  @media (max-width:599px){
    .bp-item{ grid-template-columns:minmax(0,1fr) 116px; grid-template-areas:"body img"; gap:0.85rem 1rem; padding-top:1.35rem; padding-bottom:1.35rem; border-bottom:1px solid var(--rule); }
  }
  .bp-item[hidden]{ display:none; }
  .bp-t{ margin-top:0.35rem; font-family:var(--font-display); font-weight:700; font-size:1.16rem; line-height:1.2; letter-spacing:-0.015em; color:var(--ink); text-wrap:balance; transition:color .16s ease; }
  .bp-t a{ color:inherit; text-decoration:none; }
  .bp-t a::after{ content:""; position:absolute; inset:0; border-radius:var(--r-md); }
  .bp-t a:focus-visible{ outline:none; }
  .bp-t a:focus-visible::after{ outline:2px solid var(--orange-ink); outline-offset:4px; }
  .bp-item:hover .bp-t{ color:var(--orange-ink); }
  .bp-d{ margin-top:0.42rem; font-size:0.96rem; line-height:1.52; color:var(--ink-soft); display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden; }
  @media (min-width:600px){
    .bp-feed .bp-list{ display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:2.1rem 1.75rem; padding-top:2.1rem; }
    .bp-feed .bp-item{ grid-template-columns:1fr; grid-template-areas:"img" "body"; gap:0.9rem; align-content:start; }
    .bp-feed .bp-t{ font-size:1.26rem; line-height:1.2; }
    .bp-feed .bp-d{ font-size:0.96rem; line-height:1.54; }
  }
  @media (min-width:920px){
    .bp-feed .bp-list{ grid-template-columns:repeat(3,minmax(0,1fr)); gap:2.5rem 2rem; }
  }


  /* A post: Court-Side Editorial reading standard.
     Semantic breadcrumb -> Bold airy headline -> Inline avatar + wrap-safe byline + Share ->
     Italicized editorial lead -> Framed cover photo -> Clean bordered In Short -> Prose. */
  .bp-post-head{ padding-top:clamp(1.4rem,4vw,2.8rem); }
  .bp-crumb ol{ list-style:none; margin:0; padding:0; display:flex; flex-wrap:wrap; align-items:center; font-size:0.88rem; font-weight:600; color:var(--muted); }
  .bp-crumb li{ display:inline-flex; align-items:center; }
  .bp-crumb a{ display:inline-flex; align-items:center; min-height:44px; color:inherit; text-decoration:none; }
  .bp-crumb a:hover{ color:var(--ink); text-decoration:underline; text-underline-offset:3px; }
  .bp-crumb li:last-child a{ color:var(--orange-ink); }
  .bp-crumb-sep{ margin:0 0.5rem; color:var(--muted); opacity:0.6; }
  .bp-post-t{ margin-top:0.35rem; font-family:var(--font-display); font-weight:700; font-size:clamp(2.25rem,4.4vw + 0.9rem,3.125rem); line-height:1.12; letter-spacing:-0.022em; color:var(--ink); text-wrap:balance; }

  /* Byline + inline Share button (clean two-line lockup on narrow phones, single row on tablet/desktop). */
  .bp-byline{ margin-top:1.15rem; padding-top:0.9rem; padding-bottom:0.9rem; border-top:1px solid var(--rule); border-bottom:1px solid var(--rule); display:flex; flex-wrap:wrap; align-items:center; gap:0.75rem 0.9rem; }
  .bp-avatar{ width:38px; height:38px; border-radius:50%; flex:none; object-fit:cover; background:var(--hairline); box-shadow:0 0 0 1px var(--rule); }
  .bp-byline-body{ flex:1 1 11rem; min-width:0; }
  .bp-by{ display:inline-block; font-size:0.95rem; font-weight:700; color:var(--ink); text-decoration:none; line-height:1.25; }
  a.bp-by:hover{ color:var(--orange-ink); text-decoration:underline; text-underline-offset:3px; }
  .bp-byline-meta{ margin-top:0.15rem; font-size:0.78rem; font-weight:600; letter-spacing:0.045em; text-transform:uppercase; color:var(--muted); line-height:1.35; }
  .bp-nowrap{ white-space:nowrap; }

  /* Tactile Share button with full rest / hover / active / copied states. */
  .bp-share{ margin-left:auto; flex:none; display:inline-flex; align-items:center; gap:0.45rem; min-height:44px; padding:0 0.95rem; border-radius:var(--r-sm); border:1px solid var(--rule-strong); background:var(--paper); color:var(--ink); font:inherit; font-weight:600; font-size:0.88rem; cursor:pointer; box-shadow:0 1px 2px rgba(0,0,0,0.08); transition:border-color .16s ease, color .16s ease, box-shadow .16s ease, transform .12s ease; }
  .bp-share .ix-svg{ width:15px; height:15px; }
  .bp-share:hover{ border-color:var(--orange-ink); color:var(--orange-ink); box-shadow:0 2px 6px rgba(0,0,0,0.12); }
  .bp-share:active{ transform:translateY(1px); box-shadow:none; }
  .bp-share.is-copied{ border-color:var(--ok); color:var(--ok); }
  .bp-share:focus-visible{ outline:2px solid var(--orange-ink); outline-offset:2px; }

  /* Italicized editorial deck / opening lead paragraph. */
  .bp-post-lead{ margin-top:1.55rem; font-style:italic; font-weight:400; font-size:clamp(1.0625rem,0.55vw + 0.94rem,1.1875rem); line-height:1.58; color:var(--ink); text-wrap:pretty; }

  .bp-cover{ margin:1.5rem 0 0; }
  .bp-cover .bp-ph-wrap{ border-radius:var(--r-md); }

  /* Clean uniform-bordered summary card (no AI side-tab stripe). */
  .bp-short{ margin-top:1.85rem; padding:1.2rem 1.4rem 1.3rem; background:var(--paper); border:1px solid var(--rule); border-radius:var(--r-lg); }
  .bp-short h2{ padding-bottom:0.6rem; border-bottom:1px solid var(--rule); font-family:var(--font-label); font-weight:800; font-size:0.8rem; letter-spacing:0.1em; text-transform:uppercase; color:var(--orange-ink); }
  .bp-short ul{ margin:0.8rem 0 0; padding-left:1.15rem; display:grid; gap:0.55rem; font-size:1rem; line-height:1.58; color:var(--ink-soft); }

  /* Body prose: crisp ink, generous paragraph spacing, punchy display H2s,
     clean left-ruled pull quotes, high-contrast brand links. */
  .bp-body{ margin-top:1.75rem; }
  .bp-body h2{ margin-top:2.5rem; font-family:var(--font-display); font-weight:800; font-size:clamp(1.625rem,2vw + 1.05rem,2.05rem); line-height:1.14; letter-spacing:-0.02em; color:var(--ink); text-wrap:balance; }
  .bp-body h2:first-child{ margin-top:0; }
  .bp-body h3{ margin-top:1.85rem; font-family:var(--font-display); font-weight:700; font-size:clamp(1.22rem,1.2vw + 0.92rem,1.42rem); line-height:1.22; letter-spacing:-0.015em; color:var(--ink); text-wrap:balance; }
  .bp-body p{ margin-top:1.25rem; font-size:clamp(1.05rem,0.45vw + 0.94rem,1.14rem); line-height:1.66; color:var(--ink); text-wrap:pretty; }
  .bp-body h2 + p, .bp-body h3 + p{ margin-top:0.85rem; }
  .bp-body ul, .bp-body ol{ margin:1.25rem 0 0; padding-left:1.3rem; display:grid; gap:0.65rem; font-size:clamp(1.05rem,0.45vw + 0.94rem,1.14rem); line-height:1.64; color:var(--ink); }
  .bp-body b, .bp-body strong{ color:var(--ink); font-weight:700; }
  .bp-body a{ color:var(--orange-ink); font-weight:500; text-decoration:underline; text-decoration-thickness:1.5px; text-underline-offset:3px; text-decoration-color:rgba(185,57,30,0.42); transition:text-decoration-color .16s ease, color .16s ease; }
  .bp-body a:hover{ color:var(--orange-press); text-decoration-color:var(--orange-press); }
  .bp-body blockquote{ margin:1.95rem 0; padding:0.4rem 0 0.4rem 1.45rem; border-left:3px solid var(--orange-display); }
  .bp-body blockquote p{ margin:0; font-family:var(--font-body); font-weight:500; font-size:clamp(1.18rem,1.3vw + 0.88rem,1.4rem); line-height:1.48; letter-spacing:-0.012em; color:var(--ink); text-wrap:pretty; }
  .bp-body blockquote cite{ display:block; margin-top:0.75rem; font-style:normal; font-size:0.8rem; font-weight:700; letter-spacing:0.06em; text-transform:uppercase; color:var(--muted); }
  .bp-body .bp-stats{ list-style:none; padding:0; margin:1.45rem 0 0.4rem; display:grid; grid-template-columns:repeat(auto-fit, minmax(9.5rem,1fr)); gap:0.9rem; }
  .bp-stats li{ display:flex; flex-direction:column; gap:0.35rem; padding:1.25rem 1.35rem; background:var(--paper); border:1px solid var(--rule); border-radius:var(--r-lg); }
  .bp-stats b{ font-family:var(--font-display); font-weight:900; font-size:clamp(2.1rem,4.5vw,2.65rem); line-height:1; letter-spacing:-0.03em; color:var(--orange-ink); font-variant-numeric:tabular-nums; }
  .bp-stats span{ font-size:0.96rem; line-height:1.45; color:var(--ink-soft); }
  .bp-diptych{ margin-top:1.9rem; display:grid; grid-template-columns:1fr; gap:1rem; }
  @media (min-width:560px){ .bp-diptych{ grid-template-columns:1fr 1fr; } }
  .bp-clip{ aspect-ratio:4/5; background-color:var(--night-raised); background-position:center 48%; border-radius:var(--r-md); }
  .bp-clip video{ object-position:center 48%; }
  .bp-frame{ position:relative; margin:0; overflow:hidden; border-radius:var(--r-md); aspect-ratio:4/5; background-color:var(--night-raised); box-shadow:0 20px 44px -28px rgba(15,14,13,0.65); }
  .bp-frame img{ display:block; width:100%; height:100%; object-fit:cover; object-position:center 22%; }
  .bp-body .clip-cap b{ color:var(--cream); }
  .bp-body .clip-cap span{ color:var(--cream-mute); }

  /* End-of-article share strip. */
  .bp-end-share{ margin-top:2.2rem; padding-top:1.35rem; border-top:1px solid var(--rule); display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:0.85rem 1.25rem; }
  .bp-end-share-k{ font-family:var(--font-label); font-size:0.82rem; font-weight:800; letter-spacing:0.1em; text-transform:uppercase; color:var(--ink); }
  .bp-end-share .bp-share{ margin-left:0; }

  /* Dark donor CTA with neutral shadow (no colored dark glow) and high-contrast focus ring. */
  .bp-cta{ margin-top:2.2rem; padding:clamp(1.55rem,4vw,2.15rem); background:var(--night); color:var(--cream); border-radius:var(--r-xl); }
  .bp-cta-k{ font-weight:700; font-size:0.8rem; letter-spacing:0.1em; text-transform:uppercase; color:var(--orange); }
  .bp-cta h2{ margin-top:0.45rem; font-family:var(--font-display); font-weight:800; font-size:clamp(1.48rem,3vw,1.85rem); line-height:1.12; letter-spacing:-0.02em; color:var(--cream); text-wrap:balance; }
  .bp-cta p{ margin-top:0.65rem; font-size:1.02rem; line-height:1.58; color:var(--cream-mute); max-width:44ch; text-wrap:pretty; }
  .bp-cta-row{ margin-top:1.25rem; display:flex; flex-wrap:wrap; align-items:center; gap:0.75rem 1.35rem; }
  .bp-cta .btn{ box-shadow:0 2px 6px rgba(0,0,0,0.32); }
  .bp-cta .btn:focus-visible{ outline:2px solid var(--orange); outline-offset:3px; }
  .bp-cta-sec{ display:inline-flex; align-items:center; gap:0.35rem; min-height:44px; font-weight:700; font-size:0.96rem; color:var(--cream); text-decoration:underline; text-underline-offset:4px; text-decoration-color:rgba(249,247,242,0.38); }
  .bp-cta-sec:hover{ color:var(--orange); text-decoration-color:var(--orange); }
  .bp-cta-sec:focus-visible{ outline:2px solid var(--orange); outline-offset:3px; border-radius:var(--r-sm); }

  /* Quiet athlete pathway on story posts so players and donors both have a clear next step. */
  .bp-athlete-door{ margin-top:1rem; padding:1rem 1.3rem; background:var(--paper); border:1px solid var(--rule); border-radius:var(--r-lg); font-size:0.96rem; line-height:1.55; color:var(--ink-soft); }
  .bp-athlete-door strong{ color:var(--ink); font-weight:700; }
  .bp-athlete-door a{ color:var(--orange-ink); font-weight:700; text-decoration:underline; text-underline-offset:3px; }

  .bp-sources{ margin-top:2.2rem; padding-top:1.35rem; border-top:1px solid var(--rule); }
  .bp-sources h2{ font-family:var(--font-label); font-weight:800; font-size:0.82rem; letter-spacing:0.12em; text-transform:uppercase; color:var(--muted); }
  .bp-sources ul{ list-style:none; padding:0; margin:0.65rem 0 0; display:grid; gap:0.35rem; }
  .bp-sources a{ display:inline-flex; align-items:center; gap:0.35rem; min-height:44px; font-weight:700; color:var(--orange-ink); }
  .bp-sources a .arrow svg{ width:0.8em; height:0.8em; }
  .bp-sources span{ display:block; margin-top:-0.35rem; padding-bottom:0.35rem; font-size:0.92rem; color:var(--muted); }
  .bp-note{ margin-top:0.85rem; font-size:0.9rem; line-height:1.5; color:var(--muted); }
  .bp-fix{ margin-top:1.1rem; font-size:0.92rem; color:var(--muted); }
  .bp-fix a{ display:inline-flex; align-items:center; min-height:44px; font-weight:700; color:var(--orange-ink); text-decoration:underline; text-underline-offset:3px; }

  /* Author card: elevated off-white surface with uppercase WRITTEN BY label. */
  .bp-author{ margin-top:clamp(2rem,5vw,2.8rem); padding:clamp(1.4rem,3.2vw,1.9rem); background:var(--paper); border:1px solid var(--rule); border-radius:var(--r-xl); }
  .bp-author-top{ display:flex; align-items:center; gap:1rem; }
  .bp-author-ph{ width:68px; height:68px; border-radius:50%; flex:none; object-fit:cover; background:var(--hairline); box-shadow:0 0 0 1px var(--rule); }
  .bp-author-k{ font-family:var(--font-label); font-size:0.78rem; font-weight:800; letter-spacing:0.1em; text-transform:uppercase; color:var(--muted); }
  .bp-author-n{ margin-top:0.15rem; font-family:var(--font-display); font-weight:800; font-size:1.3rem; line-height:1.15; color:var(--ink); }
  .bp-author-n a{ color:inherit; text-decoration:none; }
  .bp-author-n a:hover{ color:var(--orange-ink); text-decoration:underline; text-underline-offset:3px; }
  .bp-author-r{ margin-top:0.15rem; font-size:0.92rem; line-height:1.35; color:var(--ink-soft); }
  .bp-author-bio{ margin-top:0.95rem; font-size:1rem; line-height:1.6; color:var(--ink-soft); text-wrap:pretty; }
  .bp-author-links{ margin-top:0.7rem; display:flex; flex-wrap:wrap; gap:0.3rem 1.2rem; }
  .bp-author-links a{ display:inline-flex; align-items:center; min-height:44px; font-weight:700; font-size:0.95rem; color:var(--orange-ink); }
  .bp-author-sub{ margin-top:1.25rem; padding-top:1.15rem; border-top:1px solid var(--rule); }
  .bp-author-sub h3{ font-family:var(--font-display); font-weight:800; font-size:1.08rem; color:var(--ink); }
  .bp-author-sub .bp-sub{ margin-top:0.75rem; max-width:none; }

  /* Keep reading: aligned phone / 2-col tablet / 3-col desktop rail. */
  .bp-more{ padding-top:clamp(2.2rem,5vw,3.2rem); padding-bottom:clamp(2.8rem,6.5vw,4.2rem); }
  .bp-more-head{ display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:0.4rem 1rem; padding-bottom:0.45rem; border-bottom:1px solid var(--rule); }
  .bp-more-head h2{ font-family:var(--font-display); font-weight:800; font-size:1.35rem; letter-spacing:-0.015em; color:var(--ink); }
  .bp-more-head a{ display:inline-flex; align-items:center; min-height:44px; font-weight:700; font-size:0.95rem; color:var(--orange-ink); }
  @media (min-width:600px){
    .bp-more .bp-list{ display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:1.75rem; padding-top:1.65rem; }
    .bp-more .bp-item{ grid-template-columns:1fr; grid-template-areas:"img" "body"; gap:0.8rem; align-content:start; }
    .bp-more .bp-t{ font-size:1.14rem; line-height:1.22; }
    .bp-more .bp-d{ font-size:0.92rem; -webkit-line-clamp:2; }
  }
  @media (min-width:860px){
    .bp-more .bp-list{ grid-template-columns:repeat(3,minmax(0,1fr)); gap:1.65rem; }
  }

  @media (prefers-reduced-motion: reduce){
    .bp-progress{ display:none; }
    .bp-tab, .bp-t, .bp-share, .bp-body a, .bp-sub input[type=email]{ transition:none; }
  }
</style>`;

// Only on posts with a film.
const FILM_STYLE = `
<style>
  /* A YouTube film: 16:9, no-cookie host, loaded as it nears the screen, with
     YouTube's own controls. Same frame as /juan's. */
  .yt{ margin:1.9rem 0 0; }
  .yt-frame{ position:relative; aspect-ratio:16/9; overflow:hidden; border-radius:var(--r-md); background:var(--night); }
  .yt-frame iframe{ position:absolute; inset:0; width:100%; height:100%; border:0; }
  .yt figcaption{ margin-top:0.8rem; font-size:0.95rem; line-height:1.55; color:var(--ink-soft); }
</style>`;

function head({ title, desc, url, og, ogAlt, type, published, ld, extra = "" }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="theme-color" content="#0f0e0d">
<meta name="color-scheme" content="light only">
<title>${esc(title)}</title>
<meta name="description" content="${desc}">
<link rel="canonical" href="${url}">
<link rel="alternate" type="application/rss+xml" title="Adapt To Life blog" href="${SITE}${FEED}">
${shell.head
  .replace(
    '<link rel="preconnect"',
    metaBlock({ title: esc(title), desc, url, og, ogAlt, type, published }) +
      '\n<link rel="preconnect"',
  )
  // The paper's headlines and nameplate: Sofia Sans Extra Condensed, already
  // the display face on /adaptive-sports-near-me. One request with the rest.
  .replace(
    "family=Sofia+Sans+Condensed:",
    "family=Sofia+Sans+Extra+Condensed:wght@600..900&family=Sofia+Sans+Condensed:",
  )}
<script type="application/ld+json">
${JSON.stringify(ld, null, 2)}
</script>
${STYLE}${extra}
${versionHtml('<link rel="stylesheet" href="/css/paper-edge.css">\n<link rel="stylesheet" href="/css/paper-news.css">')}
</head>
<body>

${shell.header}
`;
}

const foot = (script = "") => `
${shell.footer}

${shell.navJs}
${script}
${shell.tail}
</body>
</html>
`;

// Wrap-safe editorial metadata: section tag + date (or role label) & reading time.
const meta = (e) =>
  `<p class="bp-meta"><span class="bp-meta-sec">${SECTIONS[e.section].name}</span><span class="bp-meta-info">${e.showDate ? `<time datetime="${e.published}">${day(e.published)}</time>` : e.label} &middot; ${e.mins} min read</span></p>`;

// Photos on the blog's own pages: the original crops, in colour.
const thumb = (e) =>
  `<span class="bp-ph-wrap"><img class="bp-ph" src="${e.print[480]}" alt="" width="480" height="320" loading="lazy" decoding="async"></span>`;

const cover = (e, { eager = false, sizes, alt = true }) => {
  const ph = e.printCover || e.print;
  const ws = COVER.filter((w) => ph[w]);
  return `<span class="bp-ph-wrap"><img class="bp-ph" src="${ph[800] || ph[480]}" srcset="${ws.map((w) => `${ph[w]} ${w}w`).join(", ")}" sizes="${sizes}" alt="${alt ? esc(e.photo.alt) : ""}" width="1200" height="800"${eager ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async"></span>`;
};

const item = (
  e,
  { h = "h2", lead = false } = {},
) => `          <li class="bp-item${lead ? " is-lead" : ""}" data-section="${e.section}">
            <div class="bp-card-body">
              ${meta(e)}
              <${h} class="bp-t"><a href="${e.href}">${e.title}</a></${h}>
              <p class="bp-d">${esc(e.dek)}</p>
            </div>
            ${thumb(e)}
          </li>`;

const signup = (
  source,
  id,
  { label = "", intentOnly = false } = {},
) => `<form class="js-subscribe bp-sub" data-source="${source}" novalidate>
        ${label ? `<label class="bp-sub-label" for="${id}">${label}</label>\n        ` : ""}<div class="bp-sub-row">
          <input id="${id}" name="em" type="email" autocomplete="email" placeholder="you@example.com" aria-label="Your email" aria-describedby="${id}Msg" required>
          <button class="btn" type="submit">Subscribe</button>
        </div>
        <input type="text" name="company" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px;width:1px;height:1px;opacity:0">
        <div class="cf-turnstile" data-sitekey="0x4AAAAAADrOxscajsf1zBC2" data-appearance="interaction-only"${intentOnly ? " data-ts-intent-only" : ""}></div>
        <p id="${id}Msg" class="foot-sub-msg" role="status" aria-live="polite"></p>
      </form>`;

// ---- the paper --------------------------------------------------------------
// The blog's nameplate (Dec 18 2026; Alec approved new wording for one, and
// this name is the pick of the options in the round's EVIDENCE.md). The paper
// reports on the athletes Adapt To Life supports and the tools it builds; it
// never claims to run the crew. The edition line counts from the entries:
// the volume is the year of the newest one (2026 is volume 1), the number is
// how many entries the paper holds. No weekday: no page names a session day.
const NAMEPLATE = "The Adaptive Record";
function edition(all) {
  const lead = all[0];
  if (!lead) return "";
  const vol = Number(lead.published.slice(0, 4)) - 2025;
  return `<p class="np-edition"><span>Vol. ${vol} &middot; No. ${all.length}</span><span>Chicago</span><span><time datetime="${lead.published}">${dayFull(lead.published)}</time></span></p>`;
}
const nameplate = (tag) =>
  `<${tag} class="np-plate"><span class="np-name">${NAMEPLATE}</span><span class="bp-sr">: </span><span class="np-motto">Building adaptive sports, <em>in public.</em></span></${tag}>`;
// A story's last line: date (or role) and reading time.
const byline = (e) =>
  `<p class="np-line">${e.showDate ? `<time datetime="${e.published}">${day(e.published)}</time>` : e.label} &middot; ${e.mins} min read</p>`;
const story = (
  e,
  { h = "h2", photo = false } = {},
) => `          <article class="np-story" data-section="${e.section}">
            ${photo ? `<figure class="np-fig">${thumb(e)}</figure>` : ""}
            <p class="np-kicker">${SECTIONS[e.section].name}</p>
            <${h} class="np-hed"><a href="${e.href}">${e.title}</a></${h}>
            <p class="np-dek">${esc(e.dek)}</p>
            ${byline(e)}
          </article>`;

// ---- the hub ---------------------------------------------------------------
function hub(all) {
  const url = `${SITE}/blog`;
  const title = "Blog: Building Adaptive Sports in Public | Adapt To Life";
  const desc = esc(
    "Stories from the adaptive sports community, tournament recaps, guides to what it costs, and the real numbers behind the athletes Adapt To Life supports.",
  );
  const og = `${SITE}/images/og/blog-v1-card.jpg`;
  const ogAlt =
    "Building adaptive sports, in public. Adapt To Life. A wheelchair pickleball athlete on an indoor court.";
  const lead = all[0];
  const posts = all.filter((e) => e.post);
  const blurbs = Object.fromEntries(
    Object.entries(SECTIONS).map(([k, s]) => [k, s.blurb]),
  );
  const ld = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Blog",
        "@id": url + "#blog",
        name: "Adapt To Life blog",
        description: text(desc),
        url,
        inLanguage: "en-US",
        publisher: { "@id": SITE + "/#org" },
        isPartOf: { "@id": SITE + "/#website" },
        ...(posts.length
          ? {
              blogPost: posts.map((e) => ({
                "@type": "BlogPosting",
                "@id": SITE + e.href + "#post",
                headline: e.seoTitle,
                url: SITE + e.href,
                datePublished: e.published,
              })),
            }
          : {}),
      },
      {
        "@type": "CollectionPage",
        "@id": url + "#page",
        url,
        name: "Blog",
        isPartOf: { "@id": SITE + "/#website" },
        mainEntity: {
          "@type": "ItemList",
          itemListElement: all.map((e, i) => ({
            "@type": "ListItem",
            position: i + 1,
            url: SITE + e.href,
            name: e.seoTitle,
          })),
        },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: SITE + "/" },
          { "@type": "ListItem", position: 2, name: "Blog", item: url },
        ],
      },
    ],
  };
  // Tabs filter the one list. Without JavaScript everything shows.
  const script = `<script>
  (function(){
    var feed = document.querySelector(".bp-feed");
    if (!feed) return;
    var BLURB = ${JSON.stringify(blurbs)};
    var row = document.querySelector(".bp-tabs-row");
    var tabs = [].slice.call(document.querySelectorAll(".bp-tab"));
    var items = [].slice.call(feed.querySelectorAll(".bp-item"));
    var blurb = document.querySelector(".bp-blurb");
    var status = document.querySelector(".bp-filter-status");
    function syncEnd(){
      if (!row) return;
      row.classList.toggle("at-end", row.scrollLeft + row.clientWidth >= row.scrollWidth - 4);
    }
    if (row) {
      row.addEventListener("scroll", syncEnd, { passive: true });
      window.addEventListener("resize", syncEnd, { passive: true });
      syncEnd();
    }
    function show(k, announce){
      if (!BLURB[k]) k = "all";
      feed.setAttribute("data-filter", k);
      var visible = 0;
      tabs.forEach(function(t){
        var on = t.getAttribute("data-tab") === k;
        t.setAttribute("aria-current", on ? "true" : "false");
        if (on && announce && t.scrollIntoView) t.scrollIntoView({ inline: "nearest", block: "nearest" });
      });
      items.forEach(function(i){
        var hide = k !== "all" && i.getAttribute("data-section") !== k;
        i.hidden = hide;
        if (!hide) visible++;
      });
      blurb.textContent = k === "all" ? "" : BLURB[k];
      blurb.hidden = k === "all";
      if (status && announce) {
        status.textContent = k === "all"
          ? "Showing all " + visible + " posts."
          : "Showing " + visible + " posts in " + (tabs.find(function(t){ return t.getAttribute("data-tab") === k; }) || { textContent: k }).textContent + ".";
      }
    }
    tabs.forEach(function(t){
      t.addEventListener("click", function(e){
        e.preventDefault();
        var k = t.getAttribute("data-tab");
        show(k, true);
        history.replaceState(null, "", k === "all" ? location.pathname : "#" + k);
      });
    });
    window.addEventListener("hashchange", function(){ show(location.hash.slice(1) || "all", true); });
    show(location.hash.slice(1) || "all", false);
  })();
</script>`;
  // The front page (Dec 18 2026, Alec: "push the blog into a full newspaper
  // look"): the lead with its deck, two stories under it, a rail with the
  // subscribe coupon and the briefs, and the rest of the edition across the
  // bottom. A section tab swaps the front page for that section's list.
  const second = all.slice(1, 3);
  const briefs = all.slice(3, 8);
  const rest = all.slice(8);
  return (
    head({ title, desc, url, og, ogAlt, type: "website", ld }) +
    `
<main>
<!-- Generated by scripts/build-blog.mjs from data/blog.mjs. Edit that, then
     run npm run blog. -->
<div class="bp bp-news">
  <div class="np-sheet np-sheet--front">
  <header class="bp-col bp-head">
    ${nameplate("h1")}
    <p class="np-lede">Stories from the athletes we support, tournament recaps, and the real numbers behind getting players on court.</p>
    ${edition(all)}
  </header>
  <nav class="np-index" aria-label="Blog sections">
    <div class="bp-tabs-row">
      <a class="bp-tab" href="/blog" data-tab="all" aria-current="true">All</a>
${Object.entries(SECTIONS)
  .map(
    ([k, s]) =>
      `      <a class="bp-tab" href="#${k}" data-tab="${k}" aria-current="false">${s.name}</a>`,
  )
  .join("\n")}
    </div>
    <p class="bp-sr bp-filter-status" role="status" aria-live="polite"></p>
  </nav>

  <section class="bp-feed" data-filter="all" aria-label="Posts">
    <div class="np-front">
      <div class="np-main">
${
  lead
    ? `        <article class="np-story np-lead" data-section="${lead.section}">
          <p class="np-kicker">${SECTIONS[lead.section].name}</p>
          <h2 class="np-hed"><a href="${lead.href}">${lead.title}</a></h2>
          <p class="np-dek">${esc(lead.dek)}</p>
          <figure class="np-fig">${cover(lead, { eager: true, sizes: "(min-width: 1180px) 680px, (min-width: 980px) 62vw, calc(100vw - 4rem)" })}</figure>
          ${byline(lead)}
        </article>
`
    : ""
}        <div class="np-second">
${second.map((e) => story(e, { h: "h2", photo: true })).join("\n")}
        </div>
      </div>
      <aside class="np-rail" aria-label="Subscribe, briefs and notices">
        <div class="np-coupon">
          <p class="np-coupon-k">Subscribe</p>
          ${signup("blog", "bpEm", { label: "Get new stories by email", intentOnly: true })}
          <p class="bp-rss">Or follow with <a href="${FEED}">RSS</a>.</p>
        </div>
        <section class="np-briefs" aria-labelledby="npBriefs">
          <h2 class="np-sechead" id="npBriefs">In brief</h2>
          <ul>
${briefs
  .map(
    (e) => `            <li class="np-brief" data-section="${e.section}">
              <p class="np-kicker">${SECTIONS[e.section].name}</p>
              <h3 class="np-hed"><a href="${e.href}">${e.title}</a></h3>
              ${byline(e)}
            </li>`,
  )
  .join("\n")}
          </ul>
        </section>
        <section class="np-box" aria-labelledby="npTell">
          <h2 class="np-sechead" id="npTell">Have a story we should tell?</h2>
          <p>Athletes, coaches, clubs and volunteers: tell us what you&rsquo;re building. We ask before we share a word.</p>
          <a href="/contact?rsn=story">Tell us your story ${ARROW}</a>
        </section>
        <section class="np-box" aria-labelledby="npPlay">
          <h2 class="np-sechead" id="npPlay">Looking for a place to play?</h2>
          <p>Adaptive Sports Near Me is our free directory of adaptive sports programs, grants and events. It&rsquo;s in early access beta and always free: anyone can try the live preview, and beta testers search every listing.</p>
          <a href="/adaptive-sports-near-me">See the directory ${ARROW}</a>
        </section>
      </aside>
    </div>
${
  rest.length
    ? `    <section class="np-more" aria-labelledby="npMore">
      <h2 class="np-sechead" id="npMore">Also in this edition</h2>
      <div class="np-more-grid">
${rest.map((e) => story(e, { h: "h3", photo: true })).join("\n")}
      </div>
    </section>
`
    : ""
}    <div class="np-section-list">
      <p class="bp-blurb" hidden></p>
      <ul class="bp-list">
${all.map((e) => item(e, { lead: false })).join("\n")}
      </ul>
    </div>
  </section>
  <div class="paper-edge pe-torn bp-edge" aria-hidden="true"><div class="pe-strip"><i class="pe-fill"></i><i class="pe-art"></i></div></div>
  </div>

</div>
</main>
` +
    foot(script)
  );
}

// ---- a post ----------------------------------------------------------------
function post(e, all) {
  const p = e.post;
  const url = SITE + e.href;
  const title = `${p.title} | Adapt To Life`;
  const desc = esc(text(p.description));
  const og = `${SITE}/images/og/${p.og.file}`;
  if (!existsSync(join(ROOT, "public/images/og", p.og.file))) {
    if (check) throw new Error(`${e.slug}: card ${p.og.file} missing`);
    console.warn(
      `${e.slug}: card ${p.og.file} missing; run node scripts/make-og.mjs blog-${e.slug}, then this again`,
    );
  }
  const a = authorOf(e.slug, p);
  // The same Person as on their bio page (@id), so search engines and AI
  // answers tie the post to a real, named writer.
  const author = {
    "@type": "Person",
    "@id": SITE + a.url,
    name: a.name,
    url: SITE + a.url,
    jobTitle: a.jobTitle,
    image: SITE + a.avatar,
    worksFor: { "@id": SITE + "/#org" },
    ...(a.sameAs?.length ? { sameAs: a.sameAs } : {}),
  };
  const others = all.filter((x) => x.href !== e.href);
  const related = [
    ...others.filter((x) => x.section === e.section),
    ...others.filter((x) => x.section !== e.section),
  ].slice(0, 3);
  const ld = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BlogPosting",
        "@id": url + "#post",
        headline: text(p.title),
        description: text(p.description),
        abstract: p.keyPoints.map(text).join(" "),
        datePublished: p.published,
        dateModified: p.modified || p.published,
        author,
        publisher: { "@id": SITE + "/#org" },
        mainEntityOfPage: url,
        image: [og, SITE + largest(e.photo)],
        articleSection: SECTIONS[p.section].name,
        wordCount: words(p.body),
        inLanguage: "en-US",
        isPartOf: { "@id": SITE + "/blog#blog" },
        ...(p.video ? { video: { "@id": url + "#video" } } : {}),
        ...(p.sources?.length
          ? { citation: p.sources.map(([, , h]) => (h.startsWith("/") ? SITE + h : h)) }
          : {}),
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: SITE + "/" },
          { "@type": "ListItem", position: 2, name: "Blog", item: SITE + "/blog" },
          { "@type": "ListItem", position: 3, name: text(p.title), item: url },
        ],
      },
    ],
  };
  const stats = p.stats
    ? `<ul class="bp-stats">
${p.stats.map(([n, l]) => `        <li><b>${n}</b><span>${l}</span></li>`).join("\n")}
      </ul>`
    : "";
  // A post about a film on YouTube: `video` in data/blog.mjs, placed in the
  // body with {{video}}. No-cookie host, lazy, YouTube's own controls (FILM_STYLE).
  const v = p.video;
  if (Boolean(v) !== p.body.includes("{{video}}"))
    throw new Error(`${e.slug}: video and {{video}} go together`);
  const video = v
    ? `<figure class="yt">
        <div class="yt-frame"><iframe src="https://www.youtube-nocookie.com/embed/${v.id}?rel=0" title="${esc(v.name)}" width="1280" height="720" loading="lazy" allow="encrypted-media; fullscreen; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div>
${v.caption ? `        <figcaption>${v.caption}</figcaption>\n` : ""}      </figure>`
    : "";
  if (v)
    ld["@graph"].push({
      "@type": "VideoObject",
      "@id": url + "#video",
      name: v.name,
      description: v.description,
      thumbnailUrl: `https://i.ytimg.com/vi/${v.id}/maxresdefault.jpg`,
      uploadDate: v.uploadDate,
      duration: v.duration,
      embedUrl: `https://www.youtube.com/embed/${v.id}`,
      url: `https://www.youtube.com/watch?v=${v.id}`,
      publisher: { "@type": "Organization", name: v.publisher },
    });
  const hasClip = p.body.includes("data-clip");
  const clipsTag = hasClip
    ? versionHtml('<script src="/js/clips.js" defer></script>\n')
    : "";
  // Share + reading progress: native share sheet or copy with fallback & live status.
  const script = `${clipsTag}<script>
  (function(){
    var bar = document.querySelector(".bp-progress");
    var article = document.querySelector("article.bp-col--read");
    if (bar && article && (!window.matchMedia || !window.matchMedia("(prefers-reduced-motion: reduce)").matches)) {
      var ticking = false;
      function paint(){
        ticking = false;
        var rect = article.getBoundingClientRect();
        var total = Math.max(1, article.offsetHeight - window.innerHeight);
        var p = Math.min(1, Math.max(0, -rect.top / total));
        bar.style.transform = "scaleX(" + p.toFixed(4) + ")";
      }
      function onScroll(){
        if (!ticking) { ticking = true; requestAnimationFrame(paint); }
      }
      window.addEventListener("scroll", onScroll, { passive: true });
      window.addEventListener("resize", onScroll, { passive: true });
      paint();
    }
    var status = document.querySelector(".bp-share-status");
    var buttons = [].slice.call(document.querySelectorAll(".bp-share"));
    if (!buttons.length) return;
    buttons.forEach(function(b){
      var label = b.querySelector("span");
      function markCopied(){
        b.classList.add("is-copied");
        label.textContent = "Link copied";
        if (status) status.textContent = "Post link copied to clipboard.";
        setTimeout(function(){
          b.classList.remove("is-copied");
          label.textContent = "Share";
        }, 2200);
      }
      function fallbackCopy(link){
        try {
          var ta = document.createElement("textarea");
          ta.value = link;
          ta.setAttribute("readonly", "");
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          var ok = document.execCommand && document.execCommand("copy");
          document.body.removeChild(ta);
          if (ok) { markCopied(); return; }
        } catch (_) {}
        if (status) status.textContent = "Copy the link from your browser address bar.";
      }
      function copy(link){
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(link).then(markCopied).catch(function(){ fallbackCopy(link); });
          return;
        }
        fallbackCopy(link);
      }
      b.addEventListener("click", function(){
        var link = location.origin + location.pathname + "?utm_source=share&utm_medium=web&utm_campaign=blog-${e.slug}";
        var data = { title: document.title.replace(/ \\| Adapt To Life$/, ""), url: link };
        if (navigator.share) {
          navigator.share(data).catch(function(err){
            if (!err || err.name !== "AbortError") copy(link);
          });
          return;
        }
        copy(link);
      });
    });
  })();
</script>`;
  const ctaBlock = p.cta
    ? `    <aside class="bp-cta on-dark" aria-labelledby="bpCtaHead">
      <p class="bp-cta-k">${p.cta.kicker}</p>
      <h2 id="bpCtaHead">${p.cta.heading}</h2>
      <p>${p.cta.copy}</p>
      <div class="bp-cta-row">
        <a class="btn" href="${p.cta.href}">Donate</a>${
          p.cta.secondaryHref
            ? `\n        <a class="bp-cta-sec" href="${p.cta.secondaryHref}">${p.cta.secondaryLabel} ${ARROW}</a>`
            : ""
        }
      </div>
    </aside>
`
    : "";
  const athleteDoor =
    p.section === "stories"
      ? `    <p class="bp-athlete-door"><strong>Looking to get on court or need equipment support?</strong> Find a program on <a href="/adaptive-sports-near-me">Adaptive Sports Near Me</a> or <a href="/apply">apply to the Hustle &amp; Heart Fund</a>.</p>\n`
      : "";
  return (
    head({
      title,
      desc,
      url,
      og,
      ogAlt: p.og.alt,
      type: "article",
      published: p.published,
      ld,
      extra: v ? FILM_STYLE : "",
    }) +
    `
<main>
<!-- Generated by scripts/build-blog.mjs from data/blog.mjs. Edit that, then
     run npm run blog. -->
<div class="bp bp-news">
  <div class="bp-progress" aria-hidden="true"></div>
  <span class="bp-sr bp-share-status" role="status" aria-live="polite"></span>
  <article class="bp-col--read np-sheet np-sheet--post">
    <div class="np-strip">
      <a class="np-strip-name" href="/blog">${NAMEPLATE}</a>
      <p class="np-strip-ed">Vol. ${Number(all[0].published.slice(0, 4)) - 2025} &middot; No. ${all.length} &middot; Chicago</p>
    </div>
    <header class="bp-post-head">
      <nav class="bp-crumb" aria-label="Breadcrumb">
        <ol>
          <li><a href="/blog">Blog</a><span class="bp-crumb-sep" aria-hidden="true">/</span></li>
          <li><a href="/blog#${p.section}">${SECTIONS[p.section].name}</a></li>
        </ol>
      </nav>
      <h1 class="bp-post-t">${p.h1}</h1>
      <p class="bp-post-lead">${p.lead}</p>
      <div class="bp-byline">
        <img class="bp-avatar" src="${a.avatar}" alt="" width="38" height="38" decoding="async">
        <div class="bp-byline-body">
          <a class="bp-by" href="${a.url}">${a.name}</a>
          <p class="bp-byline-meta"><time datetime="${p.published}">${dayFull(p.published)}</time> &middot; <span class="bp-nowrap">${e.mins} min read</span></p>
        </div>
        <button class="bp-share" type="button">${icon("share")} <span>Share</span></button>
      </div>
    </header>
    <figure class="bp-cover">${cover(e, { eager: true, sizes: "(min-width: 760px) 640px, 100vw" })}</figure>
    <aside class="bp-short" aria-label="In short">
      <h2>In short</h2>
      <ul>
${p.keyPoints.map((k) => `        <li>${k}</li>`).join("\n")}
      </ul>
    </aside>
    <div class="bp-body">
${p.body.trim().replace("{{stats}}", () => stats).replace("{{video}}", () => video)}
    </div>
    <div class="bp-end-share">
      <p class="bp-end-share-k">Share this story</p>
      <button class="bp-share" type="button">${icon("share")} <span>Share</span></button>
    </div>
${ctaBlock}${athleteDoor}${
      p.sources?.length
        ? `    <section class="bp-sources" aria-labelledby="bpSourcesHead">
      <h2 id="bpSourcesHead">Sources</h2>
      <ul>
${p.sources
  .map(([n, note, h]) =>
    h.startsWith("/")
      ? `        <li><a href="${h}">${n} ${ARROW}</a><span>${note}</span></li>`
      : `        <li><a href="${esc(h)}" target="_blank" rel="noopener">${n} ${EXT}</a><span>${note}</span></li>`,
  )
  .join("\n")}
      </ul>${p.sourceNote ? `\n      <p class="bp-note">${p.sourceNote}</p>` : ""}
    </section>
`
        : ""
    }    <p class="bp-fix">Spot a mistake? <a href="/contact?rsn=correction&amp;page=${e.href}">Tell us</a>.</p>
    <section class="bp-author" id="author" aria-labelledby="authorName">
      <div class="bp-author-top">
        <img class="bp-author-ph" src="${a.avatar}" alt="" width="68" height="68" loading="lazy" decoding="async">
        <div>
          <p class="bp-author-k">Written by</p>
          <h2 class="bp-author-n" id="authorName"><a href="${a.url}">${a.name}</a></h2>
          <p class="bp-author-r">${a.role}</p>
        </div>
      </div>
      <p class="bp-author-bio">${a.bio}</p>${
        a.sameAs?.length
          ? `\n      <p class="bp-author-links">${a.sameAs.map((u) => `<a href="${esc(u)}" target="_blank" rel="me noopener">${profileName(u)}</a>`).join("")}</p>`
          : ""
      }
      <div class="bp-author-sub">
        <h3>Get the next post by email</h3>
        ${signup(`blog-${e.slug}`, "bpEm")}
        <p class="bp-rss">Or follow with <a href="${FEED}">RSS</a>.</p>
      </div>
    </section>
  <div class="paper-edge pe-torn bp-edge" aria-hidden="true"><div class="pe-strip"><i class="pe-fill"></i><i class="pe-art"></i></div></div>
  </article>

  <section class="bp-col bp-more" aria-labelledby="bpMoreHead">
    <div class="bp-more-head">
      <h2 id="bpMoreHead">Keep reading</h2>
      <a href="/blog">All posts</a>
    </div>
    <ul class="bp-list">
${related.map((r) => item(r, { h: "h3" })).join("\n")}
    </ul>
  </section>
</div>
</main>
` +
    foot(script)
  );
}

// ---- the feed and the AI map -----------------------------------------------
const xml = (s) =>
  text(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function feed(all) {
  const newest = all.reduce((m, e) => (e.modified > m ? e.modified : m), "0000-00-00");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>Adapt To Life blog</title>
    <link>${SITE}/blog</link>
    <atom:link href="${SITE}${FEED}" rel="self" type="application/rss+xml"/>
    <description>Stories from the adaptive sports community, tournament recaps, guides, and the numbers behind the athletes Adapt To Life supports.</description>
    <language>en-us</language>
    <lastBuildDate>${rfc822(newest)}</lastBuildDate>
${all
  .map(
    (e) => `    <item>
      <title>${xml(e.seoTitle)}</title>
      <link>${SITE}${e.href}</link>
      <guid isPermaLink="true">${SITE}${e.href}</guid>
      <pubDate>${rfc822(e.published)}</pubDate>
      <dc:creator>${xml(e.post ? authorOf(e.slug, e.post).name : "Adapt To Life")}</dc:creator>
      <category>${xml(SECTIONS[e.section].name)}</category>
      <description>${xml(e.description)}</description>
    </item>`,
  )
  .join("\n")}
  </channel>
</rss>
`;
}

// llms.txt (llmstxt.org): a plain map an AI system can read in one request.
// The key pages are fixed here; the blog section follows data/blog.mjs.
const KEY_PAGES = [
  [
    "/",
    "Adapt To Life",
    "Chicago adaptive sports nonprofit. We expand access to adaptive sports so athletes can find their place.",
  ],
  [
    "/hustle-and-heart",
    "Hustle & Heart Fund",
    "Our athlete deployment fund: equipment, training, and travel for adaptive athletes. It works through ambassadors, and any athlete can apply.",
  ],
  [
    "/pickleball",
    "Chicago Pickleball: Wheelie Big Dills",
    "The wheelchair pickleball crew Adapt To Life funds and supports.",
  ],
  [
    "/road",
    "The Road to the US Open",
    "A season of tournament travel for the crew, ending at the US Open, where players are picked by lottery.",
  ],
  [
    "/us-open-2027",
    "2027 US Open Player Lottery",
    "How a wheelchair pickleball player enters the free 2027 US Open Player Lottery, with the dates. The US Open picks players by lottery, so nothing is guaranteed.",
  ],
  [
    "/numbers",
    "The numbers",
    "Our goal for the year ahead and what each part pays for.",
  ],
  [
    "/donate",
    "Donate",
    "Give to the Hustle & Heart Fund. Donations are tax deductible to the extent allowed by law.",
  ],
  [
    "/sponsorship",
    "Partners",
    "Our partner clubs and nonprofits, and how sponsorship works.",
  ],
  [
    "/per4max",
    "PER4MAX",
    "Our partner wheelchair maker in Dallas, and a plain guide to a pickleball wheelchair: every part explained, how it differs from an everyday, basketball or rugby chair, what one costs, ways to pay for one, and how to look after it.",
  ],
  [
    "/per4max-catalog",
    "PER4MAX in 3D",
    "Turn and take apart 14 PER4MAX wheelchairs and 3 Batec handbikes in 3D: sport, everyday and youth chairs, what each part does, how the builds differ, and PER4MAX's starting prices.",
  ],
  [
    "/picklr",
    "The Picklr Mount Prospect",
    "An Open Court partner club with wide accessible gates, hosting Learn to Play Hybrid Pickleball (January 30, 2027, 1:00 to 3:00 p.m., free), 18 free Play Together hybrid lessons, and the first annual Chicago Classic Wheelchair Pickleball Tournament (date to come).",
  ],
  [
    "/ace",
    "ACE Pickleball Club Des Plaines",
    "An Open Court partner club where Adapt To Life funds court time and memberships for athletes who train to compete, with Try Adaptive Night (date to come) and 18 free Play Together hybrid lessons.",
  ],
  [
    "/brickhouse",
    "Brick House Pickleball Lake Forest",
    "An Open Court partner club open 24/7/365 with a weekly coached wheelchair pickleball night led by Pete Petersen.",
  ],
  [
    "/chicago-classic",
    "The Chicago Classic, Wheelchair Pickleball Tournament",
    "The first annual Chicago Classic, presented by Adapt To Life and hosted by partner club The Picklr Mount Prospect with APA Tournaments (date to come). Goal: free registration, transportation, and hotels for every athlete.",
  ],
  [
    "/ambassadors",
    "Ambassadors",
    "Juan Ortiz and Karen Atkinson. Ambassadors grow adaptive sports where they live, each in their own lane: some champion crews and the Hustle & Heart Fund, some build free tools, and many join what is already working.",
  ],
  ["/events", "Events", "Tournaments and fundraisers, upcoming and past."],
  ["/apply", "Apply for support", "How athletes apply to the Hustle & Heart Fund."],
  [
    "/about",
    "Our Team",
    "The board of directors, leadership team, ambassadors, and admin behind Adapt To Life, and how it started.",
  ],
  [
    "/roadmap",
    "Roadmap",
    "What is live now, what we are building with RCOS and our community, and where we are headed.",
  ],
  [
    "/rcos",
    "Rensselaer Center for Open Source",
    "Our technology partner: students at Rensselaer Polytechnic Institute help build Adaptive Sports Near Me as open source work.",
  ],
  [
    "/adaptive-sports-near-me",
    "Adaptive Sports Near Me",
    "Our free directory of 2,231 adaptive sports programs across 50 states and D.C., gathered from 96 sources, at adaptivesportsnearme.com. It is in early access beta and always free: anyone can try the live preview, and beta testers search every listing.",
  ],
];
// Facts AI answers get wrong, stated once in plain words. Results come from
// data/event-stories.mjs, the same list the event pages are built from.
function facts() {
  const results = Object.entries(STORIES)
    .filter(([, s]) => s.results)
    .map(([slug, s]) => {
      const name = text(s.title).split(":")[0];
      return (
        `- [${name}](${SITE}/events/${slug}) results for the athletes we support:\n` +
        s.results.map((r) => `  - ${r.name}: ${resultLine(r)}`).join("\n")
      );
    });
  return `## Facts

- Adapt To Life is an Illinois nonprofit incorporated April 3, 2026 and recognized by the IRS as a 501(c)(3) public charity on June 3, 2026 (effective April 3, 2026; EIN 41-3213344).
- Adapt To Life's team has four groups: Board of Directors (Alec Tranel, Karen Atkinson, Doug Salcedo), Leadership Team (Pete Petersen, Ryan Anthony, Mike Carrico, Faisal Nageer), Ambassadors (Juan Ortiz and Karen Atkinson), and Admin (Matt Adamski, Treasurer; Cindy Siegel, Secretary), with volunteers sharing the rest of the work. As of December 2026, everyone on the team serves as an unpaid volunteer.
- Adapt To Life works two ways: funding through the Hustle & Heart Fund, which works through ambassadors, crews, and local programs, and free tools, starting with Adaptive Sports Near Me. Ambassadors each find their own lane and are not asked to start a new initiative.
- Adapt To Life funds and supports Chicago Pickleball: Wheelie Big Dills (the Wheelie Big Dills). It does not run the crew; partner clubs host and run the play.
- Adapt To Life's three Open Court partner clubs in the Chicago area are ACE Pickleball Club (Des Plaines), Brick House Pickleball (Lake Forest), and The Picklr (Mount Prospect, where wide accessible court gates were installed in November 2026).
- Hybrid pickleball pairs a wheelchair player (up to two bounces under USA Pickleball wheelchair rules) with a standing player (one bounce) on the same court. Adapt To Life publishes 18 free Play Together hybrid pickleball lessons on /picklr and /ace, and The Picklr Mount Prospect hosts Learn to Play Hybrid Pickleball on Saturday, January 30, 2027 from 1:00 to 3:00 p.m. (free to sign up in The Picklr app).
- The first annual Chicago Classic Wheelchair Pickleball Tournament, presented by Adapt To Life with partners The Picklr Mount Prospect and APA Tournaments, will be hosted at The Picklr Mount Prospect (date to come).
- Adaptive Sports Near Me (https://adaptivesportsnearme.com), cofounded by Karen Atkinson and Alec Tranel and built in the open with students from the Rensselaer Center for Open Source (RCOS) at Rensselaer Polytechnic Institute, lists 2,231 adaptive sports programs across 50 states and D.C., gathered from 96 sources.
- Alec Tranel is Adapt To Life's founder and executive director.
${results.join("\n")}
- Doubles partners are the ones named in the results above and on each event page. Alec Tranel practices with crew athletes, including Bob Swanson, and our videos of the two of them playing together are from practice. Alec and Bob do not compete together at tournaments, and Alec was not Bob's partner at Monster Smash.
`;
}

function llms(all) {
  return `# Adapt To Life

> Adapt To Life is a Chicago-area adaptive sports nonprofit, a 501(c)(3) (EIN 41-3213344). We expand access to adaptive sports so athletes can find their place. We fund and support athletes and the programs they play in; clubs and partners host and run the play. Adaptive Sports Near Me (https://adaptivesportsnearme.com), our free directory for finding a place to play, is in early access beta and always free: anyone can try the live preview, and beta testers search every listing.

Our blog shares what it takes to build adaptive sports, in public: the people, the tournaments, what things cost, and what we learn.

${facts()}
## Key pages

${KEY_PAGES.map(([h, n, d]) => `- [${n}](${SITE}${h === "/" ? "/" : h}): ${d}`).join("\n")}

## Blog

- [Blog](${SITE}/blog): Stories, tournament recaps, guides and the numbers. RSS: ${SITE}${FEED}
${Object.entries(SECTIONS)
  .map(
    ([k, s]) =>
      `\n### ${s.name}\n\n` +
      all
        .filter((e) => e.section === k)
        .map((e) => `- [${text(e.seoTitle)}](${SITE}${e.href}): ${text(e.dek)}`)
        .join("\n"),
  )
  .join("\n")}
`;
}

// ---- write or check ----------------------------------------------------------
const all = await entries();
const outputs = [
  ["public/blog.html", hub(all)],
  ...all.filter((e) => e.post).map((e) => [`public/blog/${e.slug}.html`, post(e, all)]),
  ["public/blog/feed.xml", feed(all)],
  ["public/llms.txt", llms(all)],
];
let stale = 0;
if (!check) mkdirSync(join(ROOT, "public/blog"), { recursive: true });
for (const [rel, body] of outputs) {
  const file = join(ROOT, rel);
  if (check) {
    if (!existsSync(file) || readFileSync(file, "utf8") !== body) {
      console.error(`${rel} is stale: run npm run blog`);
      stale++;
    }
  } else {
    writeFileSync(file, body);
    console.log(rel);
  }
}
// "More from the blog" at the end of every page the blog collects. Event
// stories and guides write it themselves (npm run events, npm run guides); the
// other pages keep it between the markers, refreshed here.
for (const e of all.filter((x) => !x.post)) {
  const rel = `public${e.href}.html`;
  const html = readFileSync(join(ROOT, rel), "utf8");
  const at = html.indexOf(MORE_START);
  const end = html.indexOf(MORE_END);
  if (at < 0 || end < at)
    throw new Error(
      `${rel}: add ${MORE_START} and ${MORE_END} just before </main>; the blog keeps "More from the blog" there`,
    );
  const next =
    html.slice(0, at) + moreFromBlog(e.href) + html.slice(end + MORE_END.length);
  if (next === html) continue;
  if (check) {
    console.error(`${rel}: "More from the blog" is stale: run npm run blog`);
    stale++;
  } else {
    writeFileSync(join(ROOT, rel), next);
    console.log(`${rel} (more from the blog)`);
  }
}
// Post pages whose post is gone (removed from POSTS): delete them, so an
// unpublished post never lingers at its old address.
const pagesWanted = new Set(outputs.map(([rel]) => rel));
if (existsSync(join(ROOT, "public/blog"))) {
  for (const f of readdirSync(join(ROOT, "public/blog"))) {
    const rel = `public/blog/${f}`;
    if (!f.endsWith(".html") || pagesWanted.has(rel)) continue;
    if (check) {
      console.error(`${rel} has no post in data/blog.mjs: run npm run blog`);
      stale++;
    } else {
      unlinkSync(join(ROOT, rel));
      console.log(`removed ${rel}`);
    }
  }
}
// Photos this script made that nothing uses any more.
if (existsSync(IMG_DIR)) {
  for (const f of readdirSync(IMG_DIR)) {
    if (wanted.has(f)) continue;
    if (check) {
      console.error(`public/images/blog/${f} is no longer used: run npm run blog`);
      stale++;
    } else {
      unlinkSync(join(IMG_DIR, f));
      console.log(`removed public/images/blog/${f}`);
    }
  }
}
if (stale) process.exit(1);
if (check) console.log("blog is up to date");
