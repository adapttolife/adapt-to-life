// scripts/lib/links-page.mjs: renders public/links.html, the bio link page.
// Called by scripts/build-guides.mjs (npm run guides). Data: data/links.mjs.
//
// Phone-first editorial landing page for Instagram and Facebook bio visitors;
// on desktop (1024px+) the 9:16 court cover pins sticky on the left beside
// the scrolling story column. Gift lines come straight from the site's picker
// (public/js/campaigns.js GIFTS), so /links never says a gift does something
// the picker does not.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  HERO,
  FEATURED_NOW,
  GIVE_SCENES,
  REELS,
  VIDEO_HUB,
  CREW,
  MEDALS,
  LEAD_STORY,
  STORIES,
  FROM,
  FROM_GIFT,
} from "../../data/links.mjs";

const SITE = "https://adapttolife.org";

function pickerGifts(root) {
  const js = readFileSync(join(root, "public/js/campaigns.js"), "utf8");
  const block = (freq) => {
    const i = js.indexOf(`${freq}: [`);
    const part = js.slice(i, js.indexOf("]", i));
    return [...part.matchAll(/a: (\d+),\s*t: "([^"]+)"/g)].map((m) => ({ a: +m[1], t: m[2] }));
  };
  const def = Number(js.match(/GIFT_DEFAULT = \{ monthly: (\d+)/)[1]);
  const onceDef = Number(js.match(/GIFT_DEFAULT = \{ monthly: \d+, once: (\d+)/)[1]);
  return { monthly: block("monthly"), once: block("once"), def, onceDef };
}

export function linksPage({ root, shell, metaBlock, esc, icon }) {
  const url = `${SITE}/links`;
  const title = "Links | Adapt To Life";
  const desc = "Meet the wheelchair athletes Adapt To Life funds in Chicago: the crew, the medals, the road to the US Open, and how to help.";
  const og = `${SITE}/images/og/home-v5-wall.jpg`;
  // the same alt scripts/wire-og.mjs gives the default card, so it leaves this page alone
  const ogAlt =
    "Adapt To Life. Your place in adaptive sports. A wall of black and white photographs of wheelchair pickleball players, smiling and playing on indoor courts.";
  // Every link carries the bio tags; the page script renames the campaign to
  // bio-<from> when a post linked /links?from=<key>.
  const utm = (path, content) => {
    const [base, hash] = path.split("#");
    const q = `utm_source=link-in-bio&amp;utm_medium=social&amp;utm_campaign=bio&amp;utm_content=${content}`;
    return `${base}${base.includes("?") ? "&amp;" : "?"}${q}${hash ? "#" + hash : ""}`;
  };
  const shareUrl = (path, slug) => {
    const [base, hash] = path.split("#");
    return `${SITE}${base}?utm_source=share&amp;utm_medium=referral&amp;utm_campaign=links-share&amp;utm_content=${slug}${hash ? "#" + hash : ""}`;
  };
  const ARROW = icon("arrow", "bold");
  const g = pickerGifts(root);
  const once = g.once.filter((x) => [15, 60, 225].includes(x.a));
  const money = (n) => "$" + n.toLocaleString("en-US");
  const sceneKeyFor = (a) => (GIVE_SCENES.find((s) => s.amounts.includes(a)) || GIVE_SCENES[0]).key;
  const giftBtn = (x, freq, on) =>
    `<button type="button" role="radio" aria-checked="${on}" data-a="${x.a}" data-freq="${freq}" data-t="${esc(x.t)}" data-scene-key="${sceneKeyFor(x.a)}" aria-label="${money(x.a)}${freq === "monthly" ? " a month" : " one time"}">${money(x.a)}</button>`;
  const defMonthly = g.monthly.find((x) => x.a === g.def) || g.monthly[0];
  const defSceneKey = sceneKeyFor(defMonthly.a);
  const donateHref = (a, freq) => utm(`/donate?amount=${a}${freq === "monthly" ? "&amp;frequency=monthly" : ""}`, "give");

  const featuredHero = FEATURED_NOW.find((x) => x.primary) || FEATURED_NOW[0];
  const nowCards = FEATURED_NOW.map(
    (item) => `      <li><a class="lx-now-card${item.primary ? " is-primary" : ""}" href="${utm(item.href, "now-" + item.key)}"><span class="lx-now-body"><span class="lx-now-tag">${esc(item.tag)}</span><b>${esc(item.title)}</b><span>${esc(item.line)}</span></span>${ARROW}</a></li>`,
  ).join("\n");

  // Stage scenes inside #give: no poster= attribute (hero keeps the first
  // poster= in <main>), no autoplay attribute (script starts only the active
  // scene when visible and keeps stills on reduced-motion / Save-Data).
  const giveScenes = GIVE_SCENES.map((s) => {
    const active = s.key === defSceneKey;
    const vid = s.video
      ? `\n          <video muted loop playsinline preload="none" data-src="${s.video}" style="object-position:${s.pos}" aria-hidden="true"></video>`
      : "";
    return `        <div class="lx-scene${active ? " is-on" : ""}" data-scene="${s.key}">
          <img src="${s.img}" alt="${esc(s.alt)}" width="${s.w}" height="${s.h}" style="object-position:${s.pos}" ${active ? 'fetchpriority="low"' : 'loading="lazy"'} decoding="async">${vid}
          <span class="lx-scene-tag">${esc(s.tag)}</span>
        </div>`;
  }).join("\n");

  const crewCards = CREW.map(
    (c, i) => `        <li class="lx-card">
          <a class="lx-card-media" href="${utm(c.href, "crew-" + c.slug)}" tabindex="-1" aria-hidden="true"><img src="${c.img}" alt="" width="${c.w}" height="${c.h}" ${i < 2 ? 'fetchpriority="low"' : 'loading="lazy"'} decoding="async"></a>
          <div class="lx-card-body">
            <h3 class="lx-card-name">${esc(c.name)}${c.tag ? ` <span class="lx-tag">${esc(c.tag)}</span>` : ""}</h3>
            <p class="lx-card-fact">${esc(c.fact)}</p>
            <div class="lx-card-row">
              <a class="lx-card-go" href="${utm(c.href, "crew-" + c.slug)}">${esc(c.cta)} ${ARROW}</a>
              <button type="button" class="lx-share" data-share-url="${shareUrl(c.share, c.slug)}" data-share-title="${esc(c.name)} | Adapt To Life" data-share-text="Meet ${esc(c.name)}, one of the wheelchair pickleball athletes Adapt To Life funds in Chicago.">${icon("share", "bold")}<span class="lx-share-label">Share</span></button>
            </div>
          </div>
        </li>`,
  ).join("\n");

  const medalCards = MEDALS.map(
    ([file, alt], i) =>
      `        <li><a href="${utm("/events/monster-smash-2026", "medal-" + file)}"><img src="/images/events/monster-smash-2026/${file}.webp" alt="${esc(alt)}" width="720" height="900" ${i < 1 ? "" : 'loading="lazy" '}decoding="async"></a></li>`,
  ).join("\n");

  const storyRows = STORIES.map(
    ([href, t, sub, thumb, w, h, darkTile], i) =>
      `        <li><a class="lx-story" href="${utm(href, "story-" + (i + 2))}"><span class="lx-story-thumb${darkTile ? " is-dark" : ""}"><img src="${thumb}" alt="" width="${w}" height="${h}" loading="lazy" decoding="async"></span><span class="lx-story-text"><b>${esc(t)}</b><span>${esc(sub)}</span></span>${ARROW}</a></li>`,
  ).join("\n");

  // Our own video hub (videos.adapttolife.org): opens in a new tab, tagged like
  // every other tap so the hub's analytics see where the visit came from.
  // Titles sit below the frame so they never collide with burned-in reel art,
  // and there is no centered play-button overlay.
  const hubUrl = (path, content) =>
    `${VIDEO_HUB}${path}?utm_source=link-in-bio&amp;utm_medium=social&amp;utm_campaign=bio&amp;utm_content=${content}`;
  const reelCards = REELS.map(
    ([slug, t, sub, dur, poster]) => `        <li class="lx-reel-item"><a class="lx-reel" href="${hubUrl("/watch/" + slug, "reel-" + slug)}" target="_blank" rel="noopener" aria-label="Watch ${esc(t)}, ${dur}: ${esc(sub)} (opens in a new tab)">
          <span class="lx-reel-frame">
            <img src="${poster}" alt="" width="360" height="640" loading="lazy" decoding="async">
            <span class="lx-reel-dur">${dur}</span>
          </span>
          <span class="lx-reel-cap"><b>${esc(t)}</b><span>${esc(sub)}</span></span>
        </a></li>`,
  ).join("\n");

  // Nonprofit partners on row 1 (2-up), Open Court clubs on row 2 (3-up).
  const partners = [
    ["/chicago-adaptive-sports", "/images/partners/cas-mark.png", 240, 193, "Chicago Adaptive Sports", "is-cas", "is-wide"],
    ["/amp", "/images/partners/amp-logo-white.png", 340, 159, "AMP Adaptive Sports", "is-amp", "is-wide"],
    ["/ace", "/images/ace/ace-logo-white.png", 760, 105, "ACE Pickleball Club", "", "is-club"],
    ["/brickhouse", "/images/brickhouse/brick-house-logo-2026.png", 179, 125, "Brick House Pickleball", "is-bh", "is-club"],
    ["/picklr", "/images/partners/picklr-mount-prospect-white.png", 723, 236, "The Picklr Mount Prospect", "", "is-club"],
  ]
    .map(
      ([href, src, w, h, name, cls, liCls]) =>
        `        <li class="${liCls}"><a class="${cls}" href="${utm(href, "partner")}"><img src="${src}" alt="${esc(name)}" width="${w}" height="${h}" loading="lazy" decoding="async"></a></li>`,
    )
    .join("\n");

  return `<!DOCTYPE html>
<html lang="en" data-gb-warm>
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<meta name="theme-color" content="#0f0e0d">
<meta name="color-scheme" content="light only">
<meta name="robots" content="noindex, follow">
<title>${title}</title>
<meta name="description" content="${desc}">
<link rel="canonical" href="${url}">
${shell.head.replace('<link rel="preconnect"', metaBlock({ title, desc, url, og, ogAlt }) + '\n<link rel="preconnect"')}
<link rel="preload" as="image" href="${HERO.poster}" fetchpriority="high">
<style>
  /* /links (scripts/lib/links-page.mjs, data/links.mjs): phone-native bio page
     with sticky 9:16 editorial cover on desktop (1024px+). */
  body{ background:var(--night); overflow-x:clip; }
  .lx{ position:relative; z-index:1; width:100%; margin:0 auto; background:var(--night); color:var(--cream); overflow:clip; }
  .lx-shell{ display:block; }

  /* 1. HERO: full-bleed court cover; jump chips tucked into bottom padding */
  .lx-hero{ position:relative; height:calc(100svh - 4.45rem); min-height:33rem; max-height:52rem; background:var(--photo-black) url(${HERO.poster}) center/cover no-repeat; overflow:hidden; }
  .lx-vid{ position:absolute; inset:0; width:100%; height:100%; object-fit:cover; opacity:0; transition:opacity 250ms ease; }
  .lx-vid.is-live{ opacity:1; }
  .lx-shade{ position:absolute; inset:0; background:linear-gradient(180deg, rgba(15,14,13,0.34) 0%, rgba(15,14,13,0) 20%, rgba(15,14,13,0) 45%, rgba(15,14,13,0.82) 74%, var(--night) 100%); }
  .lx-hero-copy{ z-index:3; pointer-events:none; position:absolute; left:0; right:0; bottom:0; padding:0 1.25rem 1.2rem; }
  .lx-hero-copy a{ pointer-events:auto; }
  .lx-h1{ font-family:var(--font-display); font-weight:900; font-size:clamp(2.65rem,12.5vw,3.85rem); line-height:0.93; letter-spacing:-0.04em; color:var(--cream); text-wrap:balance; }
  .lx-sub-line{ margin-top:0.65rem; max-width:34ch; font-size:1.02rem; font-weight:600; line-height:1.38; color:var(--cream); text-wrap:pretty; }
  .lx-ctas{ display:flex; margin-top:1rem; }
  .lx-ctas > a{ width:100%; min-height:54px; justify-content:center; font-size:1.06rem; }

  /* quick jumps inside hero bottom */
  .lx-jump{ display:flex; gap:0.45rem; margin-top:0.85rem; overflow-x:auto; scrollbar-width:none; -webkit-overflow-scrolling:touch; }
  .lx-jump::-webkit-scrollbar{ display:none; }
  .lx-jump a{ flex:0 0 auto; display:inline-flex; align-items:center; gap:0.35rem; min-height:38px; padding:0 0.9rem; border-radius:999px; background:rgba(15,14,13,0.52); border:1px solid rgba(249,247,242,0.22); color:var(--cream); font-weight:700; font-size:0.86rem; text-decoration:none; white-space:nowrap; -webkit-backdrop-filter:blur(8px); backdrop-filter:blur(8px); }
  .lx-jump a:hover{ border-color:var(--orange); }
  .lx-jump a.is-featured{ background:rgba(255,92,57,0.22); border-color:var(--orange); color:var(--cream); }
  .lx-jump a.is-featured:hover{ background:rgba(255,92,57,0.34); }
  .lx-jump .ix-svg{ width:0.9em; height:0.9em; flex:0 0 auto; }

  /* 1b. #now: active bio-link destinations above #give */
  .lx-now{ padding-top:1.55rem; padding-bottom:0.5rem; }
  .lx-now-list{ list-style:none; margin:0.95rem 0 0; padding:0; display:grid; gap:0.7rem; }
  .lx-now-card{ display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; gap:0.85rem; min-height:68px; padding:1rem 1.05rem; border-radius:18px; background:var(--photo-black); border:1px solid rgba(249,247,242,0.14); color:var(--cream); text-decoration:none; transition:border-color 180ms ease, background 180ms ease; }
  .lx-now-card:hover{ border-color:var(--orange); }
  .lx-now-card.is-primary{ border-color:rgba(255,92,57,0.62); background:linear-gradient(135deg, rgba(255,92,57,0.14) 0%, rgba(15,14,13,0.96) 62%); }
  .lx-now-card.is-primary:hover{ border-color:var(--orange); background:linear-gradient(135deg, rgba(255,92,57,0.2) 0%, rgba(15,14,13,0.96) 62%); }
  .lx-now-body{ display:block; min-width:0; }
  .lx-now-tag{ display:inline-block; margin-bottom:0.35rem; font-family:var(--font-label); font-size:0.75rem; font-weight:800; letter-spacing:0.1em; text-transform:uppercase; color:var(--orange); }
  .lx-now-body b{ display:block; font-family:var(--font-display); font-weight:900; font-size:1.22rem; line-height:1.12; letter-spacing:-0.02em; color:var(--cream); text-wrap:balance; }
  .lx-now-body > span:last-child{ display:block; margin-top:0.25rem; font-size:0.88rem; line-height:1.38; color:var(--cream-mute); }
  .lx-now-card .ix-svg{ width:1.15em; height:1.15em; flex:0 0 auto; color:var(--orange); }

  /* sections: each owns its own background & symmetric padding for ?from= reorder */
  .lx-flow{ display:flex; flex-direction:column; }
  .lx-sec{ padding:2.5rem 1.25rem; background:var(--night); color:var(--cream); }
  .lx-sec h2{ color:inherit; font-family:var(--font-display); font-weight:900; font-size:clamp(1.7rem,7vw,2.15rem); line-height:1.02; letter-spacing:-0.032em; text-wrap:balance; }
  .lx-sec > p{ margin-top:0.5rem; color:var(--cream-mute); line-height:1.48; max-width:52ch; }
  .lx-from-note{ display:none; margin:0 0 0.55rem; font-size:0.76rem; font-weight:800; letter-spacing:0.14em; text-transform:uppercase; color:var(--orange); }
  .lx-sec.is-from .lx-from-note{ display:block; }
  .lx-more{ display:inline-flex; align-items:center; gap:0.45rem; margin-top:1rem; font-weight:700; color:var(--cream); text-decoration:none; border-bottom:1.5px solid var(--orange); padding-bottom:2px; }
  .lx-more-row{ display:flex; flex-wrap:wrap; align-items:center; gap:1.25rem; margin-top:1.15rem; }
  .lx-more-row .lx-more{ margin-top:0; }
  .lx-more .ix-svg{ width:1em; height:1em; }
  .lx .btn .ix-svg{ width:1.05em; height:1.05em; flex:0 0 auto; }

  /* warm light tonal bands (#crew, #stories, #play) */
  .lx.dark .lx-sec--light{ background:var(--canvas); color:var(--ink); }
  .lx.dark .lx-sec--light h2, .lx.dark .lx-sec--light h3, .lx.dark .lx-sec--light .lx-card-name{ color:var(--ink); }
  .lx.dark .lx-sec--light > p{ color:var(--ink-soft); }
  .lx.dark .lx-sec--light .lx-from-note{ color:var(--orange-ink); }
  .lx.dark .lx-sec--light .lx-more{ color:var(--ink); border-bottom-color:var(--orange-ink); }

  /* 2. #give: Mini Impact Studio */
  .lx-give{ padding-top:1.85rem; }
  .lx-giftcard{ margin-top:1.15rem; border-radius:20px; background:var(--photo-black); border:1px solid rgba(249,247,242,0.1); overflow:hidden; box-shadow:0 24px 50px -28px rgba(0,0,0,0.72); }
  .lx-stage{ position:relative; aspect-ratio:16/10; background:var(--photo-black); overflow:hidden; }
  .lx-scene{ position:absolute; inset:0; opacity:0; transform:scale(1.04); transition:opacity 300ms var(--ease), transform 420ms var(--ease); pointer-events:none; }
  .lx-scene.is-on{ opacity:1; transform:scale(1); pointer-events:auto; z-index:2; }
  .lx-scene img, .lx-scene video{ position:absolute; inset:0; width:100%; height:100%; object-fit:cover; }
  .lx-scene video{ opacity:0; transition:opacity 240ms ease; }
  .lx-scene video.is-live{ opacity:1; }
  .lx-scene::after{ content:""; position:absolute; inset:0; background:linear-gradient(180deg, rgba(15,14,13,0) 56%, rgba(15,14,13,0.72) 100%); pointer-events:none; }
  .lx-scene-tag{ position:absolute; left:0.85rem; bottom:0.75rem; z-index:2; padding:0.24rem 0.65rem; border-radius:999px; background:rgba(15,14,13,0.72); border:1px solid rgba(249,247,242,0.16); color:var(--cream); font-size:0.76rem; font-weight:700; letter-spacing:0.02em; }
  .lx-giftbody{ padding:1.15rem 1.15rem 1.25rem; }

  /* sliding Monthly / One-time switch (matches /donate .gift-tabs) */
  .lx-seg{ position:relative; display:grid; grid-template-columns:1fr 1fr; padding:4px; border-radius:999px; background:var(--night-raised); border:1px solid rgba(249,247,242,0.08); }
  .lx-seg-pill{ position:absolute; top:4px; left:4px; bottom:4px; width:calc(50% - 4px); border-radius:999px; background:var(--cream); transition:transform 220ms var(--ease); pointer-events:none; }
  .lx-seg[data-active="once"] .lx-seg-pill{ transform:translateX(100%); }
  .lx-seg button{ position:relative; z-index:1; min-height:42px; padding:0 1rem; border:0; border-radius:999px; background:transparent; color:var(--cream-mute); font:inherit; font-weight:800; font-size:0.94rem; cursor:pointer; transition:color 180ms ease; }
  .lx-seg button[aria-checked="true"]{ color:var(--night); }

  /* 2x2 Monthly, 3-up One time: zero orphan buttons */
  .lx-amts{ display:grid; grid-template-columns:repeat(2, minmax(0,1fr)); gap:0.55rem; margin-top:0.85rem; }
  .lx-amts.is-3{ grid-template-columns:repeat(3, minmax(0,1fr)); }
  .lx-amts[hidden]{ display:none; }
  .lx-amts button{ min-height:56px; border-radius:14px; border:1px solid rgba(249,247,242,0.16); background:rgba(249,247,242,0.02); color:var(--cream); font:inherit; font-weight:800; font-size:1.14rem; cursor:pointer; font-variant-numeric:tabular-nums; transition:border-color 180ms ease, background 180ms ease; }
  .lx-amts button:hover{ border-color:rgba(255,92,57,0.55); }
  .lx-amts button[aria-checked="true"]{ border-color:var(--orange); background:rgba(255,92,57,0.16); box-shadow:inset 0 0 0 1px var(--orange); }

  .lx-impact{ margin-top:0.9rem; min-height:2.7em; font-family:var(--font-display); font-size:1.18rem; font-weight:800; line-height:1.25; letter-spacing:-0.015em; color:var(--cream); }
  .lx-giftbody .btn{ width:100%; min-height:54px; justify-content:center; margin-top:0.75rem; font-size:1.06rem; }
  .lx-trust{ margin-top:0.8rem; text-align:center; font-size:0.8rem; color:var(--cream-faint); line-height:1.4; }
  .lx-trust a{ color:var(--cream-mute); text-decoration:underline; text-decoration-color:rgba(255,92,57,0.65); text-underline-offset:3px; }

  /* swipe rails */
  .lx-rail{ list-style:none; margin:1.15rem -1.25rem 0; padding:0 1.25rem 0.6rem; display:grid; grid-auto-flow:column; gap:0.8rem; overflow-x:auto; scroll-snap-type:x mandatory; scroll-padding:0 1.25rem; scrollbar-width:none; -webkit-overflow-scrolling:touch; }
  .lx-rail::-webkit-scrollbar{ display:none; }
  .lx-rail > li{ scroll-snap-align:start; min-width:0; }
  .lx-rail > li:last-child{ scroll-snap-align:end; }

  /* 3. #reels: vertical video cards, zero play-button overlay, titles below */
  .lx-reels{ padding-top:1.75rem; }
  .lx-reels .lx-rail{ grid-auto-columns:62%; }
  .lx-reel{ display:flex; flex-direction:column; color:var(--cream); text-decoration:none; }
  .lx-reel-frame{ position:relative; display:block; aspect-ratio:9/16; border-radius:18px; overflow:hidden; background:var(--photo-black); border:1px solid rgba(249,247,242,0.1); }
  .lx-reel-frame img{ width:100%; height:100%; object-fit:cover; transform:scale(1); transition:transform 600ms var(--ease); }
  .lx-reel:hover .lx-reel-frame img{ transform:scale(1.04); }
  .lx-reel-item.is-active .lx-reel-frame img{ animation:lxReelPush 6s ease-out forwards; }
  @keyframes lxReelPush{ from{ transform:scale(1); } to{ transform:scale(1.06); } }
  .lx-reel-dur{ position:absolute; left:0.65rem; bottom:0.65rem; z-index:2; padding:0.2rem 0.55rem; border-radius:999px; background:rgba(15,14,13,0.78); border:1px solid rgba(249,247,242,0.16); color:var(--cream); font-size:0.75rem; font-weight:800; font-variant-numeric:tabular-nums; }
  .lx-reel-cap{ display:block; margin-top:0.65rem; padding:0 0.15rem; }
  .lx-reel-cap b{ display:block; font-family:var(--font-display); font-weight:900; font-size:1.06rem; line-height:1.1; letter-spacing:-0.015em; color:var(--cream); }
  .lx-reel-cap span{ display:block; margin-top:0.22rem; font-size:0.84rem; line-height:1.35; color:var(--cream-mute); }
  .lx-reel-all{ display:flex; flex-direction:column; justify-content:space-between; aspect-ratio:9/16; padding:1.15rem; border-radius:18px; background:var(--night-raised); border:1px solid rgba(249,247,242,0.12); color:var(--cream); text-decoration:none; }
  .lx-reel-all:hover{ border-color:var(--orange); }
  .lx-reel-all b{ font-family:var(--font-display); font-weight:900; font-size:1.35rem; line-height:1.05; letter-spacing:-0.02em; }
  .lx-reel-all span{ display:inline-flex; align-items:center; gap:0.4rem; font-weight:800; font-size:0.9rem; color:var(--orange); }
  .lx-reel-all .ix-svg{ width:1em; height:1em; }

  /* 4. #crew: warm cream surface, full-bleed 4:5 editorial court portraits */
  .lx-crew .lx-rail{ grid-auto-columns:76%; }
  .lx-card{ display:flex; flex-direction:column; border-radius:20px; overflow:hidden; background:var(--paper); border:1px solid var(--hairline); color:var(--ink); box-shadow:0 18px 40px -30px rgba(15,14,13,0.35); }
  .lx-card-media{ display:block; aspect-ratio:4/5; background:var(--hairline); overflow:hidden; }
  .lx-card-media img{ display:block; width:100%; height:100%; object-fit:cover; transition:transform 480ms var(--ease); }
  .lx-card:hover .lx-card-media img{ transform:scale(1.03); }
  .lx-card-body{ padding:1rem 1.05rem 1.05rem; display:flex; flex-direction:column; gap:0.45rem; flex:1; }
  .lx-card-name{ font-family:var(--font-display); font-weight:900; font-size:1.5rem; line-height:1; letter-spacing:-0.02em; color:var(--ink); display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap; }
  .lx-tag{ font-family:var(--font-body); font-size:0.7rem; font-weight:800; letter-spacing:0.1em; text-transform:uppercase; color:var(--orange-ink); border:1px solid rgba(185,57,30,0.4); border-radius:999px; padding:0.15rem 0.5rem; }
  .lx-card-fact{ color:var(--ink-soft); font-size:0.94rem; line-height:1.42; flex:1; }
  .lx-card-row{ display:flex; align-items:center; justify-content:space-between; gap:0.6rem; margin-top:0.4rem; }
  .lx-card-go{ display:inline-flex; align-items:center; gap:0.4rem; font-weight:800; font-size:0.92rem; color:var(--orange-ink); text-decoration:none; }
  .lx-card-go .ix-svg{ width:1em; height:1em; }
  .lx-share{ display:inline-flex; align-items:center; gap:0.4rem; min-height:42px; padding:0 0.85rem; border-radius:999px; border:1px solid var(--hairline); background:var(--canvas); color:var(--ink); font:inherit; font-weight:700; font-size:0.86rem; cursor:pointer; }
  .lx-share .ix-svg{ width:1.05em; height:1.05em; }
  .lx-share:hover, .lx-share.is-done{ border-color:var(--orange-ink); }

  /* 5. #medals: dark results cards */
  .lx-medals .lx-rail{ grid-auto-columns:64%; }
  .lx-medals .lx-rail img{ display:block; width:100%; height:auto; border-radius:16px; border:1px solid rgba(249,247,242,0.08); }

  /* 6. #follow: full-bleed orange moment, night text */
  .lx.dark .lx-follow{ background:var(--orange); color:var(--night); }
  .lx.dark .lx-follow h2{ color:var(--night); }
  .lx.dark .lx-follow > p{ color:var(--night); opacity:0.9; font-weight:600; }
  .lx.dark .lx-follow .lx-from-note{ color:var(--night); }
  .lx-follow form{ margin-top:1.1rem; }
  .lx-follow .lx-sub-row{ display:flex; gap:0.5rem; }
  .lx-follow input[type="email"]{ flex:1; min-width:0; min-height:52px; padding:0 1rem; border-radius:14px; border:1px solid rgba(15,14,13,0.18); background:var(--paper); color:var(--night); font:inherit; font-size:1rem; }
  .lx-follow input[type="email"]::placeholder{ color:var(--muted); }
  .lx-follow .lx-sub-btn{ min-height:52px; padding:0 1.2rem; border-radius:14px; border:0; background:var(--night); color:var(--cream); font:inherit; font-weight:800; cursor:pointer; }
  .lx-follow .foot-sub-msg{ margin-top:0.6rem; color:var(--night); font-weight:700; font-size:0.9rem; }
  .lx-follow-links{ display:flex; flex-wrap:wrap; align-items:center; gap:0.6rem 1.25rem; margin-top:1.05rem; }
  .lx-follow-link{ display:inline-flex; align-items:center; gap:0.4rem; color:var(--night); font-weight:800; font-size:0.94rem; text-decoration:underline; text-decoration-color:rgba(15,14,13,0.45); text-underline-offset:3px; }
  .lx-follow-link .ix-svg{ width:1em; height:1em; }

  /* 7. #stories: featured APP video lead card + crisp hairline rows */
  .lx-stories{ padding-bottom:1.5rem; }
  .lx-lead{ display:block; margin-top:1.1rem; border-radius:20px; overflow:hidden; background:var(--paper); border:1px solid var(--hairline); color:var(--ink); text-decoration:none; box-shadow:0 18px 40px -30px rgba(15,14,13,0.32); }
  .lx-lead-media{ position:relative; display:block; aspect-ratio:16/10; background:var(--hairline); overflow:hidden; }
  .lx-lead-media img, .lx-lead-media video{ position:absolute; inset:0; width:100%; height:100%; object-fit:cover; object-position:50% 56%; }
  .lx-lead-media video{ opacity:0; transition:opacity 240ms ease; }
  .lx-lead-media video.is-live{ opacity:1; }
  .lx-lead-body{ display:flex; align-items:center; justify-content:space-between; gap:0.85rem; padding:1rem 1.05rem 1.05rem; }
  .lx-lead-body b{ display:block; font-family:var(--font-display); font-weight:900; font-size:1.22rem; line-height:1.1; letter-spacing:-0.02em; color:var(--ink); }
  .lx-lead-body span{ display:block; margin-top:0.25rem; font-size:0.9rem; line-height:1.38; color:var(--ink-soft); }
  .lx-lead-body .ix-svg{ width:1.15em; height:1.15em; flex:0 0 auto; color:var(--orange-ink); }
  .lx-lead:hover{ border-color:var(--orange-ink); }

  .lx-list{ list-style:none; margin:1.1rem 0 0; padding:0; border-top:1px solid var(--hairline); }
  .lx-list li{ border-bottom:1px solid var(--hairline); }
  .lx-story{ display:grid; grid-template-columns:4.25rem minmax(0,1fr) auto; align-items:center; gap:0.85rem; padding:0.78rem 0.25rem; color:var(--ink); text-decoration:none; }
  .lx-story-thumb{ display:grid; place-items:center; width:4.25rem; height:4.25rem; border-radius:14px; overflow:hidden; background:var(--paper); }
  .lx-story-thumb img{ width:100%; height:100%; object-fit:cover; }
  .lx-story-thumb.is-dark{ background:var(--night); padding:0.55rem; }
  .lx-story-thumb.is-dark img{ object-fit:contain; }
  .lx-story b{ display:block; font-weight:800; line-height:1.22; color:var(--ink); }
  .lx-story-text > span{ display:block; margin-top:0.2rem; font-size:0.86rem; color:var(--ink-soft); line-height:1.35; }
  .lx-story .ix-svg{ width:1.1em; height:1.1em; color:var(--orange-ink); }
  .lx-story:hover b{ color:var(--orange-ink); }

  /* 8. #play */
  .lx-playsec{ padding-top:1.5rem; }
  .lx-play-btn{ display:inline-flex; align-items:center; gap:0.5rem; margin-top:1rem; padding:0.85rem 1.25rem; border-radius:999px; background:var(--night); color:var(--cream); font-weight:800; font-size:0.96rem; text-decoration:none; }
  .lx-play-btn:hover{ background:var(--orange-ink); }
  .lx-play-btn .ix-svg{ width:1em; height:1em; }
  .lx-rules{ margin-top:1.05rem; border-radius:16px; background:var(--paper); border:1px solid var(--hairline); color:var(--ink); }
  .lx-rules summary{ cursor:pointer; padding:1rem; font-weight:800; list-style:none; display:flex; justify-content:space-between; align-items:center; gap:0.6rem; }
  .lx-rules summary::-webkit-scrollbar{ display:none; }
  .lx-rules summary::-webkit-details-marker{ display:none; }
  .lx-rules summary .ix-svg{ width:1em; height:1em; transform:rotate(90deg); transition:transform .25s var(--ease); color:var(--orange-ink); }
  .lx-rules[open] summary .ix-svg{ transform:rotate(-90deg); }
  .lx-rules ul{ margin:0; padding:0 1rem 0.4rem 2.1rem; display:grid; gap:0.45rem; color:var(--ink-soft); line-height:1.42; }
  .lx-rules p{ padding:0.4rem 1rem 1rem; font-size:0.88rem; }
  .lx-rules a{ color:var(--orange-ink); font-weight:700; text-decoration:underline; text-underline-offset:3px; }

  /* 9. #partners: dark band flowing into footer */
  .lx-partners{ padding-bottom:3rem; }
  .lx-logos{ list-style:none; margin:1.1rem 0 0; padding:0; display:grid; grid-template-columns:repeat(6, minmax(0,1fr)); gap:0.55rem; }
  .lx-logos .is-wide{ grid-column:span 3; }
  .lx-logos .is-club{ grid-column:span 2; }
  .lx-logos a{ display:grid; place-items:center; height:4.8rem; padding:0.7rem 0.75rem; border-radius:16px; background:var(--night-raised); border:1px solid rgba(249,247,242,0.08); }
  .lx-logos a:hover{ border-color:rgba(255,92,57,0.55); }
  .lx-logos img{ max-width:100%; max-height:2.2rem; width:auto; height:auto; object-fit:contain; }
  .lx-logos .is-cas img{ max-height:2.9rem; }
  .lx-logos .is-amp img{ max-height:2.6rem; }
  .lx-logos .is-bh img{ max-height:3.2rem; filter:drop-shadow(0 0 0.6px rgba(249,247,242,0.95)) drop-shadow(0 0 2px rgba(249,247,242,0.9)) drop-shadow(0 0 9px rgba(249,247,242,0.55)); }
  .lx-sponsor{ margin-top:1.15rem; color:var(--cream-mute); }
  .lx-sponsor a{ color:var(--cream); font-weight:700; text-decoration:underline; text-decoration-color:var(--orange); text-underline-offset:3px; }

  :where(.lx) a:focus-visible, :where(.lx) button:focus-visible, :where(.lx) summary:focus-visible{ outline:2px solid var(--orange); outline-offset:3px; border-radius:10px; }
  :where(.lx-follow) a:focus-visible, :where(.lx-follow) button:focus-visible, :where(.lx-follow) input:focus-visible{ outline-color:var(--night); }

  /* Tablet: single comfortable 42rem column, clean 4:5 cover */
  @media (min-width:720px) and (max-width:1023px){
    .lx{ max-width:42rem; margin:1.5rem auto 3rem; border-radius:26px; border:1px solid rgba(249,247,242,0.08); box-shadow:0 30px 80px -30px rgba(0,0,0,0.8); }
    .lx-hero{ height:auto; aspect-ratio:4/5; max-height:46rem; }
    .lx-sec{ padding:2.75rem 2rem; }
    .lx-rail{ margin-inline:-2rem; padding-inline:2rem; scroll-padding:0 2rem; }
    .lx-reels .lx-rail{ grid-auto-columns:36%; }
    .lx-crew .lx-rail{ grid-auto-columns:46%; }
    .lx-medals .lx-rail{ grid-auto-columns:38%; }
  }

  /* Desktop (1024px+): sticky 9:16 editorial cover left, scrolling story right */
  @media (min-width:1024px){
    .lx{ max-width:74rem; padding:1.75rem clamp(1.5rem, 3vw, 2.5rem) 4rem; background:var(--night); }
    .lx-shell{ display:grid; grid-template-columns:minmax(0,25rem) minmax(0,1fr); gap:clamp(1.75rem, 3.5vw, 3.25rem); align-items:start; }
    .lx-hero-col{ position:sticky; top:5.75rem; }
    .lx-hero{ height:min(calc(100svh - 7.25rem), 46rem); min-height:36rem; border-radius:28px; border:1px solid rgba(249,247,242,0.1); box-shadow:0 34px 80px -36px rgba(0,0,0,0.85); }
    .lx-h1{ font-size:clamp(2.5rem, 3.3vw, 3.25rem); }
    .lx-flow{ gap:1.5rem; min-width:0; }
    .lx-sec{ border-radius:26px; padding:2.25rem 2.25rem; }
    .lx-now{ padding-top:2.25rem; padding-bottom:2.25rem; }
    .lx-give{ padding-top:2.25rem; }
    .lx-sec:not(.lx-sec--light):not(.lx-follow){ background:var(--night-raised); border:1px solid rgba(249,247,242,0.07); }
    .lx-now-card{ background:var(--night); }
    .lx-giftcard{ background:var(--night); }
    .lx-rail{ margin-inline:-2.25rem; padding-inline:2.25rem; scroll-padding:0 2.25rem; }
    .lx-reels .lx-rail{ display:grid; grid-auto-flow:row; grid-template-columns:repeat(3, minmax(0,1fr)); margin-inline:0; padding-inline:0; overflow:visible; gap:1rem; }
    .lx-reels .lx-reel-all-item{ grid-column:1 / -1; }
    .lx-reel-all{ aspect-ratio:auto; flex-direction:row; align-items:center; padding:1rem 1.25rem; }
    .lx-crew .lx-rail{ display:grid; grid-auto-flow:row; grid-template-columns:repeat(2, minmax(0,1fr)); margin-inline:0; padding-inline:0; overflow:visible; gap:1rem; }
    .lx-medals .lx-rail{ grid-auto-columns:36%; }
  }
  @media (min-width:1320px){
    .lx-shell{ grid-template-columns:minmax(0,26.5rem) minmax(0,1fr); }
  }

  @media (prefers-reduced-motion: reduce){
    .lx-vid, .lx-now-card, .lx-scene, .lx-scene video, .lx-seg-pill, .lx-amts button, .lx-reel-frame img, .lx-lead-media video, .lx-rules summary .ix-svg{ transition:none; }
    .lx-reel-item.is-active .lx-reel-frame img{ animation:none; }
  }
</style>
</head>
<body>

${shell.header}

<main class="lx dark" id="main">
<!-- Generated by scripts/build-guides.mjs through scripts/lib/links-page.mjs from data/links.mjs. -->
<div class="lx-shell">
  <div class="lx-hero-col">
    <section class="lx-hero" aria-label="${esc(HERO.label)}">
      <video class="lx-vid" muted loop playsinline preload="metadata" poster="${HERO.poster}" data-src="${HERO.video}" aria-hidden="true"></video>
      <div class="lx-shade"></div>
      <div class="lx-hero-copy">
        <h1 class="lx-h1">These are the athletes we fund.</h1>
        <p class="lx-sub-line">${esc(HERO.sub)}</p>
        <div class="lx-ctas">
          <a class="btn" href="${utm(`/donate?amount=${HERO.gift}`, "hero-donate")}" data-hero-give>Donate ${ARROW}</a>
        </div>
        <nav class="lx-jump" aria-label="On this page">
          <a class="is-featured" href="${utm(featuredHero.href, "hero-" + featuredHero.key)}">${esc(featuredHero.pill || featuredHero.title)} ${ARROW}</a>
          <a href="#give">Give</a>
          <a href="#reels">Watch reels</a>
          <a href="#crew">Crew</a>
          <a href="#partners">Clubs</a>
        </nav>
      </div>
    </section>
  </div>

  <div class="lx-flow">
  <section class="lx-sec lx-now" id="now" data-key="now" aria-labelledby="lxNowH">
    <p class="lx-from-note">From the post you just saw</p>
    <h2 id="lxNowH">Right now</h2>
    <ul class="lx-now-list" role="list">
${nowCards}
    </ul>
  </section>

  <section class="lx-sec lx-give" id="give" data-key="give" aria-labelledby="lxGiveH">
    <p class="lx-from-note">From the post you just saw</p>
    <h2 id="lxGiveH">Cover a night on court</h2>
    <div class="lx-giftcard" data-lx-give>
      <div class="lx-stage" data-lx-stage>
${giveScenes}
      </div>
      <div class="lx-giftbody">
        <div class="lx-seg" role="radiogroup" aria-label="How often" data-active="monthly">
          <span class="lx-seg-pill" aria-hidden="true"></span>
          <button type="button" role="radio" aria-checked="true" data-freq-tab="monthly">Monthly</button>
          <button type="button" role="radio" aria-checked="false" data-freq-tab="once">One time</button>
        </div>
        <div class="lx-amts" role="radiogroup" aria-label="Monthly amount" data-amts="monthly">
          ${g.monthly.map((x) => giftBtn(x, "monthly", x.a === defMonthly.a)).join("\n          ")}
        </div>
        <div class="lx-amts is-3" role="radiogroup" aria-label="One time amount" data-amts="once" hidden>
          ${once.map((x) => giftBtn(x, "once", x.a === g.onceDef)).join("\n          ")}
        </div>
        <p class="lx-impact" aria-live="polite" data-impact>${esc(defMonthly.t)}</p>
        <a class="btn" href="${donateHref(defMonthly.a, "monthly")}" data-give-link>Donate ${ARROW}</a>
        <p class="lx-trust">501(c)(3) nonprofit · Secure checkout by Givebutter · <a href="${utm("/numbers", "numbers")}">Where it goes</a></p>
      </div>
    </div>
  </section>

  <section class="lx-sec lx-reels" id="reels" data-key="reels" aria-labelledby="lxReelsH">
    <p class="lx-from-note">From the post you just saw</p>
    <h2 id="lxReelsH">Watch the reels</h2>
    <p>Swipe through the crew on court, then pass one along.</p>
    <ul class="lx-rail" role="list">
${reelCards}
        <li class="lx-reel-all-item"><a class="lx-reel-all" href="${VIDEO_HUB}/?utm_source=link-in-bio&amp;utm_medium=social&amp;utm_campaign=bio&amp;utm_content=reels-all" target="_blank" rel="noopener"><b>Every reel from the court</b><span>All videos ${ARROW}</span></a></li>
    </ul>
    <div class="lx-more-row">
      <a class="lx-more" href="${VIDEO_HUB}/share?utm_source=link-in-bio&amp;utm_medium=social&amp;utm_campaign=bio&amp;utm_content=share-footage" target="_blank" rel="noopener">Send us your clips ${ARROW}</a>
    </div>
  </section>

  <section class="lx-sec lx-sec--light lx-crew" id="crew" data-key="crew" aria-labelledby="lxCrewH">
    <p class="lx-from-note">From the post you just saw</p>
    <h2 id="lxCrewH">Meet the crew</h2>
    <p>A few of the athletes in the Wheelie Big Dills. Swipe, and share someone you’d cheer for.</p>
    <ul class="lx-rail" role="list">
${crewCards}
    </ul>
  </section>

  <section class="lx-sec lx-medals" id="medals" data-key="medals" aria-labelledby="lxMedalsH">
    <p class="lx-from-note">From the post you just saw</p>
    <h2 id="lxMedalsH">Six medals in Cincinnati</h2>
    <p>Monster Smash, October 2026. The host made it free for wheelchair athletes.</p>
    <ul class="lx-rail" role="list">
${medalCards}
    </ul>
    <a class="lx-more" href="${utm("/events/monster-smash-2026", "medals-story")}">Read the Monster Smash story ${ARROW}</a>
  </section>

  <section class="lx-sec lx-follow" id="follow" data-key="follow" aria-labelledby="lxFollowH">
    <p class="lx-from-note">From the post you just saw</p>
    <h2 id="lxFollowH">Follow the road to the US Open</h2>
    <p>Results, photos and what comes next, in your inbox.</p>
    <form class="js-subscribe lx-sub" data-source="links" novalidate>
      <div class="lx-sub-row">
        <input id="lxEm" name="em" type="email" autocomplete="email" placeholder="you@example.com" aria-label="Your email">
        <button class="lx-sub-btn" type="submit">Follow</button>
      </div>
      <input type="text" name="company" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px;width:1px;height:1px;opacity:0">
      <div class="cf-turnstile" data-sitekey="0x4AAAAAADrOxscajsf1zBC2" data-appearance="interaction-only"></div>
      <p class="foot-sub-msg" role="status" aria-live="polite"></p>
    </form>
    <div class="lx-follow-links">
      <a class="lx-follow-link" href="${utm("/road", "road")}">See the road ${ARROW}</a>
      <a class="lx-follow-link" href="https://www.instagram.com/adapt_to_life_org/" target="_blank" rel="me noopener noreferrer">@adapt_to_life_org on Instagram</a>
    </div>
  </section>

  <section class="lx-sec lx-sec--light lx-stories" id="stories" data-key="stories" aria-labelledby="lxStoriesH">
    <p class="lx-from-note">From the post you just saw</p>
    <h2 id="lxStoriesH">More stories</h2>
    <a class="lx-lead" href="${utm(LEAD_STORY.href, "story-1")}">
      <span class="lx-lead-media" data-lx-lead>
        <img src="${LEAD_STORY.img}" alt="${esc(LEAD_STORY.alt)}" width="${LEAD_STORY.w}" height="${LEAD_STORY.h}" loading="lazy" decoding="async">
        <video muted loop playsinline preload="none" data-src="${LEAD_STORY.video}" aria-hidden="true"></video>
      </span>
      <span class="lx-lead-body">
        <span><b>${esc(LEAD_STORY.title)}</b><span>${esc(LEAD_STORY.line)}</span></span>
        ${ARROW}
      </span>
    </a>
    <ul class="lx-list" role="list">
${storyRows}
    </ul>
  </section>

  <section class="lx-sec lx-sec--light lx-playsec" id="play" data-key="play" aria-labelledby="lxPlayH">
    <p class="lx-from-note">From the post you just saw</p>
    <h2 id="lxPlayH">Want to play?</h2>
    <!-- Adaptive Sports Near Me is in beta (approved testers sign in), so the
         button goes to our page about it, not straight to the sign-in screen.
         Alec, Nov 12 2026: "fix /links and the three guides so they say
         Adaptive Sports Near Me is in beta". -->
    <p>Adaptive Sports Near Me is our free directory of adaptive sports programs, grants and events. It&rsquo;s in early access beta and always free: anyone can try the live preview, and beta testers search every listing.</p>
    <a class="lx-play-btn" href="${utm("/adaptive-sports-near-me", "play")}">See the directory ${ARROW}</a>
    <details class="lx-rules">
      <summary>How wheelchair pickleball works ${ARROW}</summary>
      <ul>
        <li>Same court, same net, same paddle as everyone else.</li>
        <li>The ball may bounce twice before a wheelchair player returns it, and the second bounce can land anywhere.</li>
        <li>Players stay seated when they hit, and serve with their rear wheels behind the baseline.</li>
      </ul>
      <p><a href="https://usapickleball.org/adaptive/" target="_blank" rel="noopener">The full rules from USA Pickleball</a></p>
    </details>
  </section>

  <section class="lx-sec lx-partners" id="partners" data-key="partners" aria-labelledby="lxPartnersH">
    <p class="lx-from-note">From the post you just saw</p>
    <h2 id="lxPartnersH">With our partners</h2>
    <ul class="lx-logos" role="list">
${partners}
    </ul>
    <p class="lx-sponsor">Run a business? <a href="${utm("/sponsor-adaptive-athletes", "sponsor")}">Sponsor a night of court time</a>.</p>
  </section>
  </div>
</div>
</main>

${shell.footerOnly}

${shell.navJs}
<script>
/* /links behaviour: hero loop, Mini Impact Studio, lead clip, reels motion, share, and ?from=<post>. */
(function () {
  var FROM = ${JSON.stringify(FROM)};
  var FROM_GIFT = ${JSON.stringify(FROM_GIFT)};
  var q = new URLSearchParams(location.search);
  var from = (q.get("from") || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40);

  // ?from=<key>: open on that post's section, and tag what follows with it.
  if (from) {
    var key = FROM[from];
    var sec = key && document.querySelector('.lx-sec[data-key="' + key + '"]');
    var flow = document.querySelector(".lx-flow");
    if (sec && flow && flow.firstElementChild !== sec) flow.insertBefore(sec, flow.firstElementChild);
    if (sec) sec.classList.add("is-from");
    document.querySelectorAll('a[href*="utm_campaign=bio"]').forEach(function (a) {
      a.href = a.href.replace("utm_campaign=bio", "utm_campaign=bio-" + from);
    });
    var form = document.querySelector("form.lx-sub");
    if (form) form.setAttribute("data-source", "links-" + from);
  }

  var reduced = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var saver = navigator.connection && navigator.connection.saveData;
  var still = reduced || saver;

  function revealVid(v) {
    if (v && v.readyState >= 2 && v.videoWidth > 0) v.classList.add("is-live");
  }

  function playVid(v) {
    if (!v || still) return;
    if (v.getAttribute("src") && !v.paused && !v.ended) {
      revealVid(v);
      return;
    }
    v.muted = true;
    v.defaultMuted = true;
    v.playsInline = true;
    v.setAttribute("muted", "");
    v.setAttribute("playsinline", "");
    v.setAttribute("webkit-playsinline", "");
    if (!v.getAttribute("src") && v.getAttribute("data-src")) {
      v.preload = "auto";
      v.src = v.getAttribute("data-src");
      v.load();
    }
    var p = v.play();
    if (p && p.then) {
      p.then(function () { revealVid(v); }, function () { v.classList.remove("is-live"); });
    } else {
      revealVid(v);
    }
  }

  function wireFade(v) {
    if (!v) return;
    v.addEventListener("loadeddata", function () { if (!v.paused) revealVid(v); });
    v.addEventListener("playing", function () { revealVid(v); });
    v.addEventListener("timeupdate", function () { if (!v.paused && v.currentTime > 0) revealVid(v); });
    v.addEventListener("error", function () { v.classList.remove("is-live"); });
  }

  // Hero court loop: plays right away above the fold, pauses off-tab, resumes on bfcache restore.
  var heroVid = document.querySelector(".lx-vid");
  var heroInView = true;
  if (heroVid) {
    wireFade(heroVid);
    if (!still) playVid(heroVid);
  }

  // Mini Impact Studio & APP lead clip: play only while visible, at most one active Studio video.
  var stage = document.querySelector("[data-lx-stage]");
  var scenes = stage ? [].slice.call(stage.querySelectorAll("[data-scene]")) : [];
  var stageInView = false;
  var activeSceneKey = "${defSceneKey}";
  scenes.forEach(function (s) { wireFade(s.querySelector("video")); });

  function syncStageMedia() {
    scenes.forEach(function (s) {
      var on = s.getAttribute("data-scene") === activeSceneKey;
      s.classList.toggle("is-on", on);
      var v = s.querySelector("video");
      if (!v) return;
      if (on && stageInView && !document.hidden && !still) playVid(v);
      else if (!v.paused) v.pause();
    });
  }

  var leadWrap = document.querySelector("[data-lx-lead]");
  var leadVid = leadWrap && leadWrap.querySelector("video");
  var leadInView = false;
  if (leadVid) wireFade(leadVid);

  function syncAllVideos() {
    if (document.hidden || still) {
      if (heroVid && !heroVid.paused) heroVid.pause();
      scenes.forEach(function (s) { var v = s.querySelector("video"); if (v && !v.paused) v.pause(); });
      if (leadVid && !leadVid.paused) leadVid.pause();
      return;
    }
    if (heroVid && heroInView && heroVid.paused) playVid(heroVid);
    syncStageMedia();
    if (leadVid && leadInView && leadVid.paused) playVid(leadVid);
  }

  if (!still && "IntersectionObserver" in window) {
    var vidIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        var on = e.isIntersecting && e.intersectionRatio >= 0.2;
        if (heroVid && e.target === heroVid.parentNode) {
          heroInView = on;
          if (on && !document.hidden) playVid(heroVid);
          else if (!heroVid.paused) heroVid.pause();
        } else if (stage && e.target === stage) {
          stageInView = on;
          syncStageMedia();
        } else if (leadWrap && e.target === leadWrap) {
          leadInView = on;
          if (leadVid) {
            if (on && !document.hidden) playVid(leadVid);
            else if (!leadVid.paused) leadVid.pause();
          }
        }
      });
    }, { threshold: [0, 0.2] });
    if (heroVid) vidIO.observe(heroVid.parentNode);
    if (stage) vidIO.observe(stage);
    if (leadWrap) vidIO.observe(leadWrap);
  }

  // Rails: iOS Safari lazy-loads late inside horizontal scrollers, so warm each rail as it approaches view.
  if ("IntersectionObserver" in window) {
    var railIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        e.target.querySelectorAll('img[loading="lazy"]').forEach(function (im) { im.loading = "eager"; });
        railIO.unobserve(e.target);
      });
    }, { rootMargin: "900px 0px" });
    document.querySelectorAll(".lx-rail").forEach(function (r) { railIO.observe(r); });
  }

  // Gentle push on the first visible reel card (disabled on reduced motion).
  if (!reduced && "IntersectionObserver" in window) {
    var reelItems = [].slice.call(document.querySelectorAll(".lx-reel-item"));
    var reelIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        e.target.classList.toggle("is-active", e.isIntersecting && e.intersectionRatio >= 0.65);
      });
    }, { threshold: [0, 0.65] });
    reelItems.forEach(function (el) { reelIO.observe(el); });
  }

  document.addEventListener("visibilitychange", syncAllVideos);
  window.addEventListener("pageshow", function (e) { if (e.persisted) syncAllVideos(); });

  // Gift picker + Mini Impact Studio: same amounts and lines as campaigns.js.
  var card = document.querySelector("[data-lx-give]");
  if (card) {
    var seg = card.querySelector(".lx-seg");
    var link = card.querySelector("[data-give-link]");
    var impact = card.querySelector("[data-impact]");
    var base = link.getAttribute("href").split("?")[1].replace(/^amount=\\d+(&amp;|&)?(frequency=monthly(&amp;|&)?)?/, "");
    function choose(b) {
      var freq = b.getAttribute("data-freq");
      b.parentNode.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-checked", x === b ? "true" : "false"); });
      impact.textContent = b.getAttribute("data-t");
      link.setAttribute("href", "/donate?amount=" + b.getAttribute("data-a") + (freq === "monthly" ? "&frequency=monthly" : "") + "&" + base);
      var sk = b.getAttribute("data-scene-key");
      if (sk && sk !== activeSceneKey) {
        activeSceneKey = sk;
        syncStageMedia();
      }
    }
    card.querySelectorAll("[data-freq-tab]").forEach(function (tab) {
      tab.addEventListener("click", function () {
        var freq = tab.getAttribute("data-freq-tab");
        if (seg) seg.setAttribute("data-active", freq);
        card.querySelectorAll("[data-freq-tab]").forEach(function (t) { t.setAttribute("aria-checked", t === tab ? "true" : "false"); });
        card.querySelectorAll("[data-amts]").forEach(function (g) { g.hidden = g.getAttribute("data-amts") !== freq; });
        var cur = card.querySelector('[data-amts="' + freq + '"] button[aria-checked="true"]') || card.querySelector('[data-amts="' + freq + '"] button');
        if (cur) choose(cur);
      });
    });
    card.querySelectorAll("[data-amts] button").forEach(function (b) { b.addEventListener("click", function () { choose(b); }); });
    var preset = FROM_GIFT[from];
    if (preset) {
      var onceTab = card.querySelector('[data-freq-tab="once"]');
      var pick = card.querySelector('[data-amts="once"] button[data-a="' + preset + '"]');
      if (onceTab) onceTab.click();
      if (pick) choose(pick);
    }
  }

  // Share: phone share sheet where it exists, link copy otherwise.
  document.querySelectorAll(".lx-share").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var u = btn.getAttribute("data-share-url");
      var title = btn.getAttribute("data-share-title");
      var text = btn.getAttribute("data-share-text");
      var label = btn.querySelector(".lx-share-label");
      function done(word) {
        label.textContent = word;
        btn.classList.add("is-done");
        setTimeout(function () { label.textContent = "Share"; btn.classList.remove("is-done"); }, 2200);
      }
      function copyFallback() {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(u).then(function () { done("Copied"); }, function () { done("Copy link"); });
        }
      }
      if (navigator.share) {
        navigator.share({ title: title, text: text, url: u }).then(function () { done("Shared"); }, function (err) {
          if (!err || err.name !== "AbortError") copyFallback();
        });
      } else {
        copyFallback();
      }
    });
  });
})();
</script>
${shell.tail}
</body>
</html>
`;
}
