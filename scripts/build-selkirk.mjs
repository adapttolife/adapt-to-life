#!/usr/bin/env node
// scripts/build-selkirk.mjs: build /selkirk, the one door for Selkirk, from
// data/selkirk-gallery.mjs and the proposal sections in public/selkirk-proposal.html.
//
//   node scripts/build-selkirk.mjs          write public/selkirk.html
//   node scripts/build-selkirk.mjs --check  fail if public/selkirk.html is out of date
//
// Unlisted (Alec, Dec 29 2026): noindex, out of the sitemap, and no page
// outside the Selkirk pages links here. Selkirk is not a partner yet.
//
// Edit data/selkirk-gallery.mjs, not public/selkirk.html. Future voiceover
// swaps and new series drop in from data alone.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PARTNERSHIP,
  FEATURED_SAMPLE,
  SERIES,
  EVENTS_AND_COMMUNITY,
} from "../data/selkirk-gallery.mjs";
import { pageShell, metaBlock } from "./lib/page-shell.mjs";
import { selkirkStageHead } from "./lib/selkirk-stage.mjs";
import { icon } from "./lib/icons.mjs";
import { smarten } from "./smart-quotes.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "public/selkirk.html");
const CHECK = process.argv.includes("--check");

const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

function formatSeconds(sec) {
  return `${sec} seconds`;
}

function renderLessonCard(lesson, series) {
  const isJuan = lesson.voice === "juan";
  const voiceClass = isJuan ? "skg-voice skg-voice--juan" : "skg-voice skg-voice--preview";
  const aria = `Lesson ${lesson.code}: ${lesson.title}. ${series.title}, ${lesson.duration} seconds, ${lesson.voiceLabel}, captions on screen.`;
  return `        <li class="skg-card" data-voice="${esc(lesson.voice)}" data-series="${esc(series.id)}" data-code="${esc(lesson.code)}">
          <figure>
            <video controls playsinline preload="none" poster="${esc(lesson.poster)}" width="720" height="1280" src="${esc(lesson.video)}" aria-label="${esc(aria)}"></video>
            <figcaption>
              <div class="skg-card-top">
                <span class="skg-code">${esc(lesson.code)}</span>
                <span class="${voiceClass}">${esc(lesson.voiceLabel)}</span>
              </div>
              <h3>${esc(lesson.title)}</h3>
              <div class="skg-card-foot">
                <span>${esc(lesson.topic)}</span>
                <span class="skg-dur">${icon("time", "regular")}${esc(formatSeconds(lesson.duration))}</span>
              </div>
            </figcaption>
          </figure>
        </li>`;
}

function renderSeries(series, idx) {
  const altClass = idx % 2 === 1 ? " skg-series--paper" : "";
  const cards = series.lessons.map((l) => renderLessonCard(l, series)).join("\n");
  return `  <section class="skg-series${altClass}" id="${esc(series.id)}" aria-labelledby="${esc(series.id)}-title">
    <div class="wrap">
      <div class="skg-series-head">
        <div>
          <h2 id="${esc(series.id)}-title">${esc(series.title)}</h2>
          <p>${esc(series.audience)}</p>
        </div>
        <span class="skg-series-count" data-series-count="${esc(series.id)}">${series.lessons.length} lessons &middot; ${esc(series.category)}</span>
      </div>
      <ul class="skg-grid" aria-label="${esc(series.title)} lessons">
${cards}
      </ul>
      <p class="skg-empty" data-empty="${esc(series.id)}" hidden>No lessons in ${esc(series.title)} match that voice filter yet. Switch back to All lessons to watch the preview cuts.</p>
    </div>
  </section>`;
}

// The proposal sections /selkirk carries, read from public/selkirk-proposal.html
// (the proposal's source; build-module stamps its money wall). Order is the
// pitch: why, who, the ask, what Selkirk gets, how giving grows, where it goes,
// the terms. Its hero, lesson library and the longer proof sections stay out:
// the video leads here and the shelves below come from data.
const PROPOSAL_SECTIONS = ["together", "record", "founding", "tiers", "grow", "where", "terms"];

// One <section ...id="X">...</section>, nesting counted.
function sectionById(html, id) {
  const open = new RegExp(`<section\\b[^>]*\\bid="${id}"`);
  const m = open.exec(html);
  if (!m) throw new Error(`selkirk-proposal.html has no section #${id}`);
  const tag = /<section\b|<\/section>/g;
  tag.lastIndex = m.index + 1;
  let depth = 1, t;
  while ((t = tag.exec(html))) {
    depth += t[0] === "</section>" ? -1 : 1;
    if (depth === 0) return html.slice(m.index, t.index + "</section>".length);
  }
  throw new Error(`#${id} never closes`);
}

// A proposal section as it sits on the one-door page: no part numbers (the
// order is new), no money-wall stamp markers, and in-page links pointed at
// this page's anchors.
function carry(section) {
  return section
    .replace(/ data-part="\d+"/g, "")
    .replace(/(<span class="eyebrow[^"]*">(?:<svg[\s\S]*?<\/svg>)?)\d\d &middot; /g, "$1")
    .replace(/<!-- \/?money-wall[^>]*-->\n?/g, "")
    .replace(/href="#(together|skStart|lessons|library)"/g, 'href="#watch"');
}

export function renderSelkirkGallery() {
  const shell = pageShell(ROOT);
  const proposal = readFileSync(join(ROOT, "public/selkirk-proposal.html"), "utf8");
  const pick = (re, fallback) => (proposal.match(re) || [])[1] || fallback;

  const headerDark = shell.header.replace(
    /<header class="nav([^"]*)">/,
    (_, rest) =>
      rest.includes("over-dark")
        ? `<header class="nav${rest}">`
        : `<header class="nav over-dark${rest}">`,
  );

  // Versioned asset tags: reuse the stamps already in the pages so re-runs
  // stay idempotent and version-assets keeps them current.
  let galleryCssHref = "/css/selkirk-gallery.css";
  let clipsJsSrc = "/js/clips.js";
  if (existsSync(OUT)) {
    const prev = readFileSync(OUT, "utf8");
    const m = prev.match(/href="(\/css\/selkirk-gallery\.css(?:\?v=[a-f0-9]+)?)"/);
    if (m) galleryCssHref = m[1];
    const cm = prev.match(/src="(\/js\/clips\.js(?:\?v=[a-f0-9]+)?)"/);
    if (cm) clipsJsSrc = cm[1];
  }
  const stageCssHref = pick(/href="(\/css\/selkirk-stage\.css(?:\?v=[a-f0-9]+)?)"/, "/css/selkirk-stage.css");
  const stageJsSrc = pick(/src="(\/js\/selkirk-stage\.js(?:\?v=[a-f0-9]+)?)"/, "/js/selkirk-stage.js");
  const moneyCssHref = pick(/href="(\/css\/money-wall\.css(?:\?v=[a-f0-9]+)?)"/, "/css/money-wall.css");
  if (clipsJsSrc === "/js/clips.js") clipsJsSrc = pick(/src="(\/js\/clips\.js(?:\?v=[a-f0-9]+)?)"/, clipsJsSrc);
  const proposalCss = [...proposal.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");

  const meta = metaBlock({
    title: PARTNERSHIP.title,
    desc: PARTNERSHIP.description,
    url: "https://adapttolife.org/selkirk",
    og: "https://adapttolife.org/images/og/selkirk-v5-x.jpg",
    ogAlt:
      "Adapt To Life and Selkirk. The two logos, one above the other, with a yellow X between them, on a dark background.",
  });

  const totalLessons = SERIES.reduce((n, s) => n + s.lessons.length, 0);
  const juanCount = SERIES.reduce((n, s) => n + s.lessons.filter((l) => l.voice === "juan").length, 0);
  const previewCount = totalLessons - juanCount;

  let together = carry(sectionById(proposal, "together"));
  // The lesson leads the page, so its copy in "The bigger game" goes.
  together = together.replace(/\s*<figure class="sk-feature[\s\S]*?<\/figure>/, "");
  const proposalSections = PROPOSAL_SECTIONS.map((id) =>
    id === "together" ? together : carry(sectionById(proposal, id)),
  ).join("\n\n");
  const coach = carry(sectionById(proposal, "coach"));
  const ask = carry(sectionById(proposal, "ask"));

  const seriesSections = SERIES.map((s, i) => renderSeries(s, i)).join("\n\n");
  const clipCards = EVENTS_AND_COMMUNITY.clips
    .map(
      (c) => `        <li class="skg-clip-card">
          <figure class="clip" data-clip>
            <video muted loop playsinline preload="none" poster="${esc(c.poster)}" data-src="${esc(c.video)}" width="${c.width}" height="${c.height}" aria-hidden="true"></video>
            <figcaption class="clip-cap"><b>${esc(c.title)}</b><span>${esc(c.place)}</span></figcaption>
          </figure>
          <a class="textlink" href="${esc(c.href)}">${esc(c.cta)}</a>
        </li>`,
    )
    .join("\n");
  const reelCards = EVENTS_AND_COMMUNITY.reels
    .map(
      (r) => `        <li>
          <a class="skg-reel" href="${esc(r.href)}" rel="noopener" target="_blank">
            <img src="${esc(r.poster)}" alt="${esc(r.title)}" width="176" height="220" loading="lazy" decoding="async">
            <div>
              <h4>${esc(r.title)}</h4>
              <p>${esc(r.note)}</p>
              <span class="skg-reel-dur">Watch reel &middot; ${esc(r.duration)}</span>
            </div>
          </a>
        </li>`,
    )
    .join("\n");

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="theme-color" content="#0f0e0d">
<meta name="color-scheme" content="light only">
<title>${esc(PARTNERSHIP.title)}</title>
<meta name="description" content="${esc(PARTNERSHIP.description)}">
<meta name="robots" content="noindex, nofollow">
<link rel="canonical" href="https://adapttolife.org/selkirk">
${meta}
${shell.head}
<link rel="preload" as="image" href="${esc(FEATURED_SAMPLE.poster)}" fetchpriority="high">
<link rel="stylesheet" href="${moneyCssHref}">
<link rel="stylesheet" href="${galleryCssHref}">
${selkirkStageHead({ stageCssHref, stageJsSrc })}
<style>
/* The proposal's own styles, carried with its sections. */
${proposalCss}
</style>
<style>
  /* One door (Dec 29 2026): Juan's lesson first, the proposal inline, the
     library below, one way to write back. */
  .s1-watch{ padding-top:clamp(1.6rem,4vh,3rem); padding-bottom:clamp(2.2rem,5vw,3.4rem); }
  .s1-watch-inner{ display:grid; grid-template-columns:minmax(0,1.1fr) minmax(0,0.9fr); gap:clamp(1.5rem,4vw,3.5rem); align-items:center; }
  .s1-lockup{ display:flex; align-items:center; gap:0.7rem; margin:0; }
  .s1-lockup img:first-child{ height:clamp(30px,6vw,40px); width:auto; }
  .s1-lockup img:last-child{ height:clamp(15px,3vw,21px); width:auto; }
  .s1-lockup .sk-x{ width:1.1rem; height:1.1rem; margin:0; }
  .s1-watch h1{ margin-top:1rem; max-width:16ch; }
  .s1-watch .sub{ margin-top:1rem; max-width:48ch; color:var(--cream-mute); }
  .s1-watch .actions{ margin-top:1.5rem; display:flex; flex-wrap:wrap; gap:0.8rem; }
  .s1-video{ margin:0; justify-self:center; width:min(100%, 360px, calc((100svh - 230px) * 9 / 16)); }
  .s1-video video{ display:block; width:100%; height:auto; aspect-ratio:9/16; border-radius:22px; background:var(--canvas); box-shadow:0 34px 60px -26px rgba(0,0,0,0.85), 0 0 0 1px rgba(249,247,242,0.10); }
  .s1-video figcaption{ margin-top:0.8rem; display:grid; gap:0.2rem; text-align:center; }
  .s1-video figcaption b{ font-family:var(--font-display); font-weight:900; font-size:1.1rem; color:var(--cream); }
  .s1-video figcaption span{ font-size:0.9rem; color:var(--cream-mute); }
  .s1-nav{ position:sticky; top:70px; z-index:40; background:rgba(15,14,13,0.94); backdrop-filter:blur(8px); border-bottom:1px solid var(--hairline-dark); }
  .s1-nav ol{ list-style:none; margin:0 auto; padding:0 var(--gutter,1.25rem); max-width:var(--wrap); display:flex; gap:0.3rem; overflow-x:auto; scrollbar-width:none; }
  .s1-nav a{ display:block; padding:0.85rem 0.9rem; font-family:var(--font-label); font-weight:800; font-size:var(--fs-label); letter-spacing:0.12em; text-transform:uppercase; color:var(--cream-mute); text-decoration:none; border-bottom:2px solid transparent; white-space:nowrap; }
  .s1-nav a:hover, .s1-nav a[aria-current="true"]{ color:var(--cream); border-bottom-color:var(--orange); }
  .s1-nav a:focus-visible{ outline:2px solid var(--orange); outline-offset:-2px; }
  .s1-part{ scroll-margin-top:118px; }
  .s1-part section[id]{ scroll-margin-top:118px; }
  .s1-part .sk-tog-inner{ grid-template-columns:minmax(0,1fr); max-width:860px; }
  .s1-lessons-head{ padding-top:clamp(2.4rem,6vw,4rem); }
  .s1-lessons-head .skg-filters{ margin-top:1.2rem; }
  @media (max-width:880px){
    .s1-watch-inner{ grid-template-columns:1fr; gap:0; }
    .s1-watch-copy{ display:contents; }
    .s1-lockup{ order:1; justify-content:center; }
    .s1-watch h1{ order:2; text-align:center; margin:0.9rem auto 0; font-size:clamp(1.7rem,6.6vw,2.3rem); max-width:18ch; }
    .s1-video{ order:3; margin-top:1.1rem; width:min(82vw, 330px, calc((100svh - 330px) * 9 / 16)); }
    .s1-watch .sub{ order:4; margin:1.4rem auto 0; text-align:center; }
    .s1-watch .actions{ order:5; justify-content:center; }
  }
</style>
</head>
<body>

${headerDark}

<main id="main">
  <section class="dark s1-watch s1-part" id="watch" aria-labelledby="s1Title">
    <div class="wrap s1-watch-inner">
      <div class="s1-watch-copy">
        <p class="s1-lockup"><img src="/images/selkirk/stage/atl-primary-light.svg" alt="Adapt To Life" width="638" height="216"><svg class="sk-x" viewBox="0 0 100 100" role="img" aria-label="for" focusable="false"><path pathLength="1" d="M17 15 Q48 46 84 86"/><path pathLength="1" d="M83 14 Q52 47 15 85"/></svg><img src="/images/selkirk/stage/selkirk-lockup.svg" alt="Selkirk Sport" width="946" height="125"></p>
        <h1 class="serif display" id="s1Title">${esc(PARTNERSHIP.headline)}</h1>
        <p class="lead sub">${esc(PARTNERSHIP.framing)}</p>
        <div class="actions">
          <a class="btn" href="#proposal">See the proposal</a>
          <a class="btn ghost" href="#lessons">Browse all ${totalLessons} lessons</a>
        </div>
      </div>
      <figure class="s1-video">
        <video controls playsinline preload="metadata" poster="${esc(FEATURED_SAMPLE.poster)}" width="720" height="1280" src="${esc(FEATURED_SAMPLE.video)}" aria-label="${esc(FEATURED_SAMPLE.ariaLabel)}"></video>
        <figcaption><b>${esc(FEATURED_SAMPLE.title)}</b><span>${esc(FEATURED_SAMPLE.voiceLabel)} &middot; ${esc(formatSeconds(FEATURED_SAMPLE.duration))}</span></figcaption>
      </figure>
    </div>
  </section>

  <nav class="s1-nav" aria-label="On this page">
    <ol>
      <li><a href="#watch">Watch</a></li>
      <li><a href="#proposal">Proposal</a></li>
      <li><a href="#lessons">Lessons</a></li>
      <li><a href="#contact">Contact</a></li>
    </ol>
  </nav>

  <div class="s1-part" id="proposal">
${proposalSections}
  </div>

  <div class="s1-part" id="lessons">
  <section class="skg-series s1-lessons-head" aria-labelledby="s1LessonsTitle">
    <div class="wrap">
      <div class="skg-series-head">
        <div>
          <h2 id="s1LessonsTitle">All ${totalLessons} lessons</h2>
          <p>${esc(PARTNERSHIP.libraryLead)}</p>
        </div>
      </div>
      <div class="skg-filters" role="group" aria-label="Filter lessons by voice">
        <button type="button" class="skg-filter" data-voice-filter="all" aria-pressed="true">All ${totalLessons}</button>
        <button type="button" class="skg-filter" data-voice-filter="juan" aria-pressed="false">Juan Ortiz (${juanCount})</button>
        <button type="button" class="skg-filter" data-voice-filter="preview" aria-pressed="false">Preview (${previewCount})</button>
      </div>
    </div>
  </section>

${seriesSections}

${coach}

  <section class="skg-community" id="${esc(EVENTS_AND_COMMUNITY.id)}" aria-labelledby="skgCommunityTitle">
    <div class="wrap">
      <div class="skg-series-head">
        <div>
          <h2 id="skgCommunityTitle">${esc(EVENTS_AND_COMMUNITY.title)}</h2>
          <p>${esc(EVENTS_AND_COMMUNITY.lead)}</p>
        </div>
      </div>
      <ul class="skg-clips" aria-label="On court highlights">
${clipCards}
      </ul>
      <div class="skg-reels-head">
        <h3>Full finished reels</h3>
        <a href="https://videos.adapttolife.org" rel="noopener" target="_blank">Browse all reels on videos.adapttolife.org</a>
      </div>
      <ul class="skg-reels" aria-label="Finished reels">
${reelCards}
      </ul>
    </div>
  </section>
  </div>

  <div class="s1-part" id="contact">
${ask}
  </div>
</main>

${shell.footer}

${shell.navJs}
<script>
  (function () {
    // One lesson with sound at a time.
    document.addEventListener("play", function (e) {
      var target = e.target;
      if (!target || target.tagName !== "VIDEO" || !target.controls) return;
      document.querySelectorAll("main video[controls]").forEach(function (v) {
        if (v !== target && !v.paused) v.pause();
      });
    }, true);

    // Filter the shelves by narration voice (all / juan / preview).
    var buttons = Array.prototype.slice.call(document.querySelectorAll("[data-voice-filter]"));
    var cards = Array.prototype.slice.call(document.querySelectorAll(".skg-card"));
    var empties = Array.prototype.slice.call(document.querySelectorAll("[data-empty]"));
    function applyFilter(mode) {
      buttons.forEach(function (btn) {
        btn.setAttribute("aria-pressed", btn.getAttribute("data-voice-filter") === mode ? "true" : "false");
      });
      var perSeries = {};
      cards.forEach(function (card) {
        var match = mode === "all" || card.getAttribute("data-voice") === mode;
        card.hidden = !match;
        if (!match) {
          var vid = card.querySelector("video");
          if (vid && !vid.paused) vid.pause();
        } else {
          var sid = card.getAttribute("data-series");
          perSeries[sid] = (perSeries[sid] || 0) + 1;
        }
      });
      empties.forEach(function (el) {
        el.hidden = (perSeries[el.getAttribute("data-empty")] || 0) > 0;
      });
    }
    buttons.forEach(function (btn) {
      btn.addEventListener("click", function () { applyFilter(btn.getAttribute("data-voice-filter")); });
    });

    // The in-page nav marks the part on screen.
    var links = Array.prototype.slice.call(document.querySelectorAll(".s1-nav a"));
    var parts = links.map(function (a) { return document.querySelector(a.getAttribute("href")); });
    function mark() {
      var y = window.scrollY + 140, on = 0;
      parts.forEach(function (p, i) { if (p && p.offsetTop <= y) on = i; });
      links.forEach(function (a, i) { a.setAttribute("aria-current", i === on ? "true" : "false"); });
    }
    window.addEventListener("scroll", function () { requestAnimationFrame(mark); }, { passive: true });
    mark();
  })();
</script>
<script src="${clipsJsSrc}" defer></script>
${shell.tail}
</body>
</html>
`;

  return smarten(html);
}

const isMain = process.argv[1] === fileURLToPath(import.meta.url);
if (isMain) {
  const rendered = renderSelkirkGallery();
  if (CHECK) {
    const current = existsSync(OUT) ? readFileSync(OUT, "utf8") : "";
    if (current !== rendered) {
      console.error("public/selkirk.html is out of date. Run `npm run selkirk`.");
      process.exit(1);
    }
    console.log("public/selkirk.html is up to date.");
  } else {
    writeFileSync(OUT, rendered);
    console.log("wrote public/selkirk.html");
  }
}
