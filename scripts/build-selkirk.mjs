#!/usr/bin/env node
// scripts/build-selkirk.mjs — build /selkirk from data/selkirk-gallery.mjs.
//
//   node scripts/build-selkirk.mjs          write public/selkirk.html
//   node scripts/build-selkirk.mjs --check  fail if public/selkirk.html is out of date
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
  UPCOMING_QUEUE,
} from "../data/selkirk-gallery.mjs";
import { pageShell, metaBlock } from "./lib/page-shell.mjs";
import { selkirkStageHead, selkirkStageSection } from "./lib/selkirk-stage.mjs";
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
  const voiceClass = isJuan
    ? "skg-voice skg-voice--juan"
    : "skg-voice skg-voice--preview";
  const aria = `Lesson ${lesson.code}: ${lesson.title}. ${series.title}, ${lesson.duration} seconds, ${lesson.voiceLabel}, captions on screen.`;
  return `        <li class="skg-card" data-voice="${esc(lesson.voice)}" data-series="${esc(series.id)}" data-code="${esc(lesson.code)}">
          <figure>
            <video controls playsinline preload="none" data-lazy-poster="${esc(lesson.poster)}" width="720" height="1280" src="${esc(lesson.video)}" aria-label="${esc(aria)}"></video>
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

export function renderSelkirkGallery() {
  const shell = pageShell(ROOT);
  const totalLessons = SERIES.reduce((n, s) => n + s.lessons.length, 0);
  const juanCount = SERIES.reduce(
    (n, s) => n + s.lessons.filter((l) => l.voice === "juan").length,
    0,
  );
  const previewCount = totalLessons - juanCount;

  const headerDark = shell.header.replace(/<header class="nav([^"]*)">/, (_, rest) =>
    rest.includes("over-dark")
      ? `<header class="nav${rest}">`
      : `<header class="nav over-dark${rest}">`,
  );

  // Pull existing versioned asset tags if present so re-runs stay idempotent.
  let galleryCssHref = "/css/selkirk-gallery.css";
  let stageCssHref = "/css/selkirk-stage.css";
  let stageJsSrc = "/js/selkirk-stage.js";
  let clipsJsSrc = "/js/clips.js";
  let postersJsSrc = "/js/lazy-posters.js";
  if (existsSync(OUT)) {
    const prev = readFileSync(OUT, "utf8");
    const m = prev.match(/href="(\/css\/selkirk-gallery\.css(?:\?v=[a-f0-9]+)?)"/);
    if (m) galleryCssHref = m[1];
    const sm = prev.match(/href="(\/css\/selkirk-stage\.css(?:\?v=[a-f0-9]+)?)"/);
    if (sm) stageCssHref = sm[1];
    const jm = prev.match(/src="(\/js\/selkirk-stage\.js(?:\?v=[a-f0-9]+)?)"/);
    if (jm) stageJsSrc = jm[1];
    const cm = prev.match(/src="(\/js\/clips\.js(?:\?v=[a-f0-9]+)?)"/);
    if (cm) clipsJsSrc = cm[1];
    const pm = prev.match(/src="(\/js\/lazy-posters\.js(?:\?v=[a-f0-9]+)?)"/);
    if (pm) postersJsSrc = pm[1];
  }
  if (stageJsSrc === "/js/selkirk-stage.js") {
    const proposalHtml = readFileSync(
      join(ROOT, "public/selkirk-proposal.html"),
      "utf8",
    );
    const stageMatch = proposalHtml.match(
      /src="(\/js\/selkirk-stage\.js(?:\?v=[a-f0-9]+)?)"/,
    );
    if (stageMatch) stageJsSrc = stageMatch[1];
  }
  if (clipsJsSrc === "/js/clips.js") {
    const donateHtml = readFileSync(join(ROOT, "public/donate.html"), "utf8");
    const clipMatch = donateHtml.match(/src="(\/js\/clips\.js(?:\?v=[a-f0-9]+)?)"/);
    if (clipMatch) clipsJsSrc = clipMatch[1];
  }

  const meta = metaBlock({
    title: PARTNERSHIP.title,
    desc: PARTNERSHIP.description,
    url: "https://adapttolife.org/selkirk",
    og: "https://adapttolife.org/images/og/selkirk-v5-x.jpg",
    ogAlt:
      "Adapt To Life and Selkirk. The two logos, one above the other, with a yellow X between them, on a dark background.",
  });

  const seriesJumps = SERIES.map(
    (s) =>
      `        <a href="#${esc(s.id)}">${esc(s.shortTitle)}<span>${s.lessons.length}</span></a>`,
  ).join("\n");

  const featuredPoints = FEATURED_SAMPLE.points
    .map((pt) => `            <li>${icon("check", "bold")}<span>${esc(pt)}</span></li>`)
    .join("\n");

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

  const queueItems = UPCOMING_QUEUE.items
    .map((item) => {
      const active = item.status.toLowerCase().includes("progress");
      const statusCls = active ? "skg-status skg-status--active" : "skg-status";
      return `        <li>
          <div class="skg-queue-meta">
            <span class="${statusCls}">${esc(item.status)}</span>
            <span class="skg-queue-cat">${esc(item.category)}</span>
          </div>
          <div>
            <h3>${esc(item.title)}</h3>
            <p>${esc(item.detail)}</p>
          </div>
        </li>`;
    })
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
<link rel="canonical" href="https://adapttolife.org/selkirk">
${meta}
${shell.head}
<link rel="stylesheet" href="${galleryCssHref}">
${selkirkStageHead({ stageCssHref, stageJsSrc })}
</head>
<body>

${headerDark}

${selkirkStageSection({ scrollHref: "#skgStart" })}

<main id="main">
  <section class="dark skg-hero" id="skgStart" aria-labelledby="skgHeroTitle">
    <div class="wrap skg-hero-inner">
      <h1 class="serif" id="skgHeroTitle">${esc(PARTNERSHIP.headlinePrefix)}<em>${esc(PARTNERSHIP.headlineAccent)}</em></h1>
      <p class="skg-hero-sub">${esc(PARTNERSHIP.subhead)}</p>
      <div class="skg-proposal-bar">
        <p>${esc(PARTNERSHIP.proposalPrompt)}</p>
        <a class="skg-proposal-link" href="${esc(PARTNERSHIP.proposalHref)}">${esc(PARTNERSHIP.proposalCta)} ${icon("arrow", "bold")}</a>
      </div>
      <ul class="skg-stats" aria-label="Gallery overview">
        <li><b>${totalLessons}</b><span>Adaptive lessons ready to watch</span></li>
        <li><b>${SERIES.length}</b><span>Series across hybrid, wheelchair, and coaching</span></li>
        <li><b>${juanCount} live</b><span>Lesson narrated by Juan Ortiz, ${previewCount} queued</span></li>
        <li><b>9:16</b><span>Phone first video with captions on screen</span></li>
      </ul>
    </div>
  </section>

  <nav class="skg-bar" aria-label="Jump to gallery sections">
    <div class="wrap skg-bar-inner">
      <div class="skg-jumps">
        <a href="#featured">Sample<span>${esc(FEATURED_SAMPLE.code)}</span></a>
${seriesJumps}
        <a href="#${esc(EVENTS_AND_COMMUNITY.id)}">Community</a>
        <a href="#${esc(UPCOMING_QUEUE.id)}">Upcoming</a>
      </div>
      <div class="skg-filters" role="group" aria-label="Filter lessons by voice">
        <button type="button" class="skg-filter" data-voice-filter="all" aria-pressed="true">All ${totalLessons}</button>
        <button type="button" class="skg-filter" data-voice-filter="juan" aria-pressed="false">Juan Ortiz (${juanCount})</button>
        <button type="button" class="skg-filter" data-voice-filter="preview" aria-pressed="false">Preview (${previewCount})</button>
      </div>
    </div>
  </nav>

  <section class="skg-featured" id="featured" aria-labelledby="skgFeaturedTitle">
    <div class="wrap">
      <article class="skg-feat-card">
        <figure class="skg-feat-media">
          <video controls playsinline preload="metadata" poster="${esc(FEATURED_SAMPLE.poster)}" width="720" height="1280" src="${esc(FEATURED_SAMPLE.video)}" aria-label="${esc(FEATURED_SAMPLE.ariaLabel)}"></video>
        </figure>
        <div class="skg-feat-body">
          <div class="skg-feat-meta">
            <span class="skg-pill skg-pill--accent">${esc(FEATURED_SAMPLE.badge)}</span>
            <span class="skg-pill skg-pill--gold">${esc(FEATURED_SAMPLE.voiceLabel)}</span>
            <span class="skg-pill skg-pill--muted">${esc(FEATURED_SAMPLE.code)} &middot; ${esc(FEATURED_SAMPLE.seriesTitle)} &middot; ${esc(formatSeconds(FEATURED_SAMPLE.duration))}</span>
          </div>
          <h2 id="skgFeaturedTitle">${esc(FEATURED_SAMPLE.title)}</h2>
          <p>${esc(FEATURED_SAMPLE.summary)}</p>
          <ul class="skg-points">
${featuredPoints}
          </ul>
          <div class="skg-feat-actions">
            <a class="btn" href="${esc(PARTNERSHIP.proposalHref)}">Open the partnership proposal</a>
            <a class="textlink" href="/juan">Meet narrator Juan Ortiz</a>
          </div>
        </div>
      </article>
    </div>
  </section>

${seriesSections}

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

  <section class="skg-upcoming" id="${esc(UPCOMING_QUEUE.id)}" aria-labelledby="skgUpcomingTitle">
    <div class="wrap">
      <div class="skg-series-head">
        <div>
          <h2 id="skgUpcomingTitle">${esc(UPCOMING_QUEUE.title)}</h2>
          <p>${esc(UPCOMING_QUEUE.lead)}</p>
        </div>
      </div>
      <ol class="skg-queue">
${queueItems}
      </ol>
    </div>
  </section>

  <section class="skg-footer-cta" aria-labelledby="skgFooterCtaTitle">
    <div class="wrap skg-footer-box">
      <div>
        <h2 id="skgFooterCtaTitle">Ready to review the full partnership plan?</h2>
        <p>The proposal holds the founding partner roadmap, library licensing details, reach numbers, and next season milestones.</p>
      </div>
      <div class="skg-footer-actions">
        <a class="btn" href="${esc(PARTNERSHIP.proposalHref)}">Open the partnership proposal</a>
        <a class="btn ghost" href="mailto:hello@adapttolife.org?subject=Selkirk%20and%20Adapt%20To%20Life">Write to our team</a>
      </div>
    </div>
  </section>
</main>

${shell.footer}

${shell.navJs}
<script>
  (function () {
    // Pause other lessons when one starts playing so audio never overlaps.
    document.addEventListener("play", function (e) {
      var target = e.target;
      if (!target || target.tagName !== "VIDEO" || !target.controls) return;
      document.querySelectorAll("main video[controls]").forEach(function (v) {
        if (v !== target && !v.paused) v.pause();
      });
    }, true);

    // Filter shelves by narration voice (all / juan / preview).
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
        var sid = el.getAttribute("data-empty");
        el.hidden = (perSeries[sid] || 0) > 0;
      });
    }

    buttons.forEach(function (btn) {
      btn.addEventListener("click", function () {
        applyFilter(btn.getAttribute("data-voice-filter"));
      });
    });
  })();
</script>
<script src="${clipsJsSrc}" defer></script>
<script src="${postersJsSrc}" defer></script>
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
