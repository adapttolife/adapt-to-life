// scripts/lib/money-wall.mjs: where the money goes, shown instead of told.
//
// Alec, Dec 23 2026: "Do not write long paragraphs or bullet lists. Show
// donors where money goes using existing videos and content. Equipment,
// training, travel is the order." and "Do not hide costs. Show each level
// visually." So this is real footage, one amount per card and one short line.
// scripts/build-module.mjs stamps it into a page between
//   <!-- money-wall {"id":"where","title":"..."} -->  <!-- /money-wall -->
//
// Options:
//   id     the section id. Required.
//   title  the section heading. Required with "pillars" and "reach".
//   line   one short line under it.
//   parts  which rows to show, always in this order: "pillars" (equipment,
//          training, travel), "kind" (gifts besides money), "classic" (the
//          Chicago Classic, last). Default: all three. "reach" (the programs
//          and players past the weekly crew) is always a section of its own.
//   order  true tags each pillar with how gifts reach it, the order
//          every page and Givebutter state. A sponsor picks a part, so
//          /selkirk leaves it off.
//   ask    false leaves the button off the Classic, where the page makes its
//          own ask (/selkirk).
//   home   true draws "reach" the way the home page does (public/index.html
//          .rh-*): the same map and places, a few words each.
//   part   the data-part a page's own contents list follows (/selkirk).
//
// The amounts are the gift lines on /donate and the chair range on
// /numbers; test/money_wall.test.js holds them together. Nothing here adds,
// multiplies or converts.
import { icon } from "./icons.mjs";

export const PRICES = {
  chair: "$4,000 to $6,000", // Alec, Nov 5 2026
  dropIn: "$15", // the club's public drop-in rate
  membership: "$129",
  trip: "$1,000",
  usOpen: "$3,500",
};

// The poster is painted on the figure (public/js/clips.js), so the crop goes on both.
const clip = (poster, src, w, h, pos = "50% 50%") =>
  `<figure class="clip mw-media" data-clip data-clip-nolink aria-hidden="true" style="background-position:${pos}"><video muted loop playsinline preload="none" poster="/videos/${poster}.webp" data-src="/videos/${src}.mp4" width="${w}" height="${h}" style="object-position:${pos}"></video></figure>`;
const photo = (src, alt, w, h, pos = "") =>
  `<figure class="mw-media mw-photo"><img src="/images/${src}" alt="${alt}" width="${w}" height="${h}" loading="lazy" decoding="async"${pos ? ` style="object-position:${pos}"` : ""}></figure>`;
const head = (key, name, line, tag) =>
  `<header class="mw-head"><h3 class="mw-pillar">${icon(key, "duotone")}${name}</h3><p class="mw-line">${line}</p>${tag || ""}</header>`;
// Alec's three levels, drawn as a three bar meter: drop-in, membership, travel.
const level = (n) =>
  `<span class="mw-level"><span class="mw-bars" aria-hidden="true">${[1, 2, 3].map((k) => `<i${k > n ? ' class="is-off"' : ""}></i>`).join("")}</span>Level ${n}</span>`;
const card = ({ media, step, lvl, name, sum, per, line }) =>
  [
    `<li class="mw-card">`,
    `  ${media}`,
    `  <div class="mw-body">`,
    ...(lvl ? [`    ${level(lvl)}`] : []),
    `    <h4 class="mw-name">${step ? `<span class="mw-step">${step}</span>` : ""}${name}</h4>`,
    ...(sum
      ? [`    <p class="mw-sum">${sum}${per ? `<small>${per}</small>` : ""}</p>`]
      : []),
    `    <p class="mw-what">${line}</p>`,
    `  </div>`,
    `</li>`,
  ].join("\n");

// 10 to 15 athletes and about five standing players (Alec, Dec 23 2026), drawn
// one figure each. The last five athletes are lighter: the "to 15".
function people() {
  const draw = (key, n, cls = "ix-svg") => icon(key, "fill", cls).repeat(n);
  return [
    `<div class="mw-week">`,
    `  <div class="mw-crowd"><p class="mw-figs mw-figs--a" aria-hidden="true">${draw("participation", 10)}${draw("participation", 5, "ix-svg is-maybe")}</p><p class="mw-count"><b>10 to 15</b> wheelchair athletes</p></div>`,
    `  <div class="mw-crowd"><p class="mw-figs mw-figs--s" aria-hidden="true">${draw("standing", 5)}</p><p class="mw-count"><b>About 5</b> standing players</p></div>`,
    `  <div class="mw-crowd mw-crowd--year"><p class="mw-months" aria-hidden="true">${[..."JFMAMJJASOND"].map((m) => `<i>${m}</i>`).join("")}</p><p class="mw-count"><b>Weekly,</b> all year</p></div>`,
    `</div>`,
  ].join("\n");
}

const EQUIPMENT = (o) =>
  [
    `<article class="mw-row mw-row--equipment reveal">`,
    head(
      "equipment",
      "Equipment",
      "A chair built for the game.",
      o.order ? `<span class="tag tag--neutral">One athlete at a time</span>` : "",
    ),
    `<div class="mw-hero">`,
    `  ${photo("athletes/juan-chair.webp", "Juan&rsquo;s sport wheelchair mid serve: green spokes, white frame, red rims, and orange casters", 1600, 1345, "50% 60%")}`,
    `  <div class="mw-body">`,
    `    <h4 class="mw-name">One sport chair</h4>`,
    `    <p class="mw-sum">${PRICES.chair}</p>`,
    `    <p class="mw-what">Insurance doesn&rsquo;t cover it. We raise one chair at a time, outside our $50,000 goal.</p>`,
    `    <p class="mw-go"><a class="textlink" href="/sport-wheelchair-cost">What a sport chair costs</a><a class="textlink" href="/per4max#chair">See how one works</a></p>`,
    `  </div>`,
    `</div>`,
    `</article>`,
  ].join("\n");

const TRAINING = (o) =>
  [
    `<article class="mw-row reveal">`,
    head(
      "training",
      "Training",
      "Time on court.",
      o.order ? `<span class="tag tag--good">Gifts start here</span>` : "",
    ),
    people(),
    `<ul class="mw-cards mw-cards--2">`,
    card({
      media: clip(
        "crew/full-house.298ca1a8",
        "crew/full-house.3c1fb1b0",
        720,
        1280,
        "50% 60%",
      ),
      lvl: 1,
      name: "Drop-in",
      sum: PRICES.dropIn,
      per: "a night, for one athlete",
      line: "A weekly session, 3 to 4 hours on court.",
    }),
    card({
      media: clip("ace/portrait-bob.40e7d9e3", "ace/portrait-bob.2779a160", 1080, 1350),
      lvl: 2,
      name: "Membership",
      sum: PRICES.membership,
      per: "a month, for one athlete",
      line: "Unlimited play at the club.",
    }),
    `</ul>`,
    `<p class="mw-with"><span>Growing with</span><a href="/picklr"><img src="/images/partners/picklr-mount-prospect.png" alt="The Picklr Mount Prospect" width="723" height="236" loading="lazy" decoding="async"></a><a href="/ace"><img src="/images/ace/ace-logo.png" alt="ACE Pickleball Club" width="280" height="132" loading="lazy" decoding="async"></a></p>`,
    `</article>`,
  ].join("\n");

// The path to Naples. The US Open's Player Lottery Guide (read Dec 23 2026)
// places players by DUPR rating and picks them by lottery, so the path says
// both and never promises a place.
const TRAVEL = (o) =>
  [
    `<article class="mw-row reveal">`,
    head(
      "travel",
      "Travel",
      `${level(3)} The road to the US Open.`,
      o.order ? `<span class="tag tag--neutral">Then here</span>` : "",
    ),
    `<ol class="mw-cards mw-cards--path">`,
    card({
      media: clip("road/arrival.57a7e4af", "road/arrival.8d4d5d39", 720, 1280),
      step: 1,
      name: "Tournaments",
      sum: PRICES.trip,
      per: "about one trip",
      line: "Registration, travel and hotel.",
    }),
    card({
      media: clip(
        "road/amanda-bronze.8ecd35d6",
        "road/amanda-bronze.c7643370",
        540,
        960,
        "50% 58%",
      ),
      step: 2,
      name: "A DUPR rating",
      line: "Built match by match.",
    }),
    card({
      media: clip(
        "road/naples-tent.1fdbd597",
        "road/naples-tent.0911e3d2",
        540,
        960,
        "50% 70%",
      ),
      step: 3,
      name: "The Player Lottery",
      line: "Free to enter. Names are drawn, so no place is promised.",
    }),
    card({
      media: photo(
        "selkirk/pete-us-open.webp",
        "Pete Petersen and a wheelchair athlete smiling at the US Open in Naples, holding up medals",
        582,
        660,
        "center 22%",
      ),
      step: 4,
      name: "The US Open",
      sum: PRICES.usOpen,
      per: "about one athlete",
      line: "Naples, April 2027, if their name is drawn.",
    }),
    `</ol>`,
    `</article>`,
  ].join("\n");

const KIND = (h) =>
  [
    `<article class="mw-row mw-row--kind reveal">`,
    `<header class="mw-head"><${h} class="mw-pillar">Give gear, too.</${h}><p class="mw-line">Brands and shops can stock the crew.</p></header>`,
    `<ul class="mw-kind">`,
    ...[
      ["pickleball", "Paddles"],
      ["clothing", "Clothing"],
      ["equipment", "Gear"],
      ["nutrition", "Protein shakes"],
    ].map(([k, n]) => `<li>${icon(k, "fill")}<span>${n}</span></li>`),
    `</ul>`,
    `<p class="mw-go"><a class="btn ghost" href="/contact?rsn=sponsor">Offer gear</a></p>`,
    `</article>`,
  ].join("\n");

const CLASSIC = (h, o) =>
  [
    `<article class="mw-classic dark reveal">`,
    // A photo with no other club's sign in it: The Picklr hosts the Classic.
    photo(
      "crew/dave.webp",
      "A wheelchair athlete reaching a paddle low as the ball comes in",
      720,
      900,
      "50% 35%",
    ),
    `<div class="mw-classic-text">`,
    `  <${h} class="mw-pillar">The Chicago Classic</${h}>`,
    `  <p class="mw-goal">Our goal: free registration, transportation and hotels.</p>`,
    `  <p class="mw-line">For every athlete, on accessible courts. Now looking for sponsors.</p>`,
    `  <p class="mw-at"><img src="/images/partners/picklr-mount-prospect-white.png" alt="The Picklr Mount Prospect" width="723" height="236" loading="lazy" decoding="async"><span>Date to come</span></p>`,
    ...(o.ask
      ? [
          `  <p class="mw-go"><a class="btn" href="/chicago-classic#sponsor">Sponsor the Classic</a></p>`,
        ]
      : []),
    `</div>`,
    `</article>`,
  ].join("\n");

// Who the work reaches past the weekly crew (Alec, Dec 23 2026: "show that ...
// we're bringing people along with us"). It is coaching, clinics and players,
// so nothing here says a gift pays for it. Each line is a fact another page
// already states, except the last, which is Alec's word on Dec 23. The map is
// public/images/reach/midwest.svg (state outlines: US Census Bureau).
const REACH_PLACES = [
  ["Minnesota", 17.5, 28, "mid"],
  ["Michigan", 70.7, 47.5, "mid"],
  ["Wisconsin", 43.5, 46.8, "mid"],
  ["Chicago", 49.5, 69.5, "end"],
  ["Cincinnati", 71.5, 87.5, "end"],
];
// Thumbnails show at 56 to 80px: images/small/ holds copies cut to size (240px on
// the short side covers 80px on a 3x phone). The originals are up to 185 KB.
const REACH_ROWS = [
  {
    img: ["small/juan-portrait-240.webp", "photo", "50% 12%"],
    name: "Chicago Park District",
    line: "Juan Ortiz helped it start a free adaptive pickleball program.",
    short: "Juan helped start its free program.",
    href: "/juan",
  },
  {
    img: ["partners/wasa.webp", "logo"],
    name: "Wisconsin Adaptive Sports Association",
    line: "Coaching helped it start pickleball.",
    short: "Coaching helped it start pickleball.",
    href: "https://www.wasa.org/",
  },
  {
    img: ["small/lwsra-240.webp", "logo"],
    name: "Lincolnway Special Recreation Association",
    line: "Clinics are scheduled in the south suburbs.",
    short: "Clinics are scheduled.",
    href: "https://lwsra.org/",
  },
  {
    img: ["small/lunken-gold-podium-240.webp", "photo", "20% 40%"],
    name: "Monster Smash, Cincinnati",
    line: "Six athletes played, and our posts about it drew 34,000+ views.",
    short: "Six athletes, six medals.",
    href: "/events/monster-smash-2026",
  },
  {
    img: ["small/app-court-29-240.webp", "photo", "50% 66%"],
    name: "APP Tour, Highland Park",
    line: "Juan asked. Five full teams played its first wheelchair division.",
    short: "Its first wheelchair division.",
    href: "/events/app-vlasic-classic-2026",
  },
  {
    icon: "participation",
    name: "Minnesota and Michigan",
    line: "Players come from both states.",
    short: "Players come from both states.",
  },
];
const REACH = (home) => {
  const thumb = (x) =>
    x.icon
      ? `<span class="mw-thumb mw-thumb--icon">${icon(x.icon, "fill")}</span>`
      : `<span class="mw-thumb mw-thumb--${x.img[1]}"><img src="/images/${x.img[0]}" alt="" width="96" height="96" loading="lazy" decoding="async"${x.img[2] ? ` style="object-position:${x.img[2]}"` : ""}></span>`;
  const name = (x) =>
    x.href
      ? `<a href="${x.href}"${x.href.startsWith("http") ? ' target="_blank" rel="noopener"' : ""}>${x.name}</a>`
      : x.name;
  const map = `<div class="mw-map"><div class="mw-ground"><img src="/images/reach/midwest.svg" alt="Map of the Midwest: lines run from Chicago to Wisconsin and Cincinnati, and from Minnesota and Michigan to Chicago" width="900" height="860" loading="lazy" decoding="async">${REACH_PLACES.map(([n, x, y, a]) => `<span class="mw-place mw-place--${a}${n === "Chicago" ? " is-home" : ""}" style="left:${x}%;top:${y}%" aria-hidden="true">${n}</span>`).join("")}</div><p class="mw-key"><span>Where we help</span><span class="is-in">Where players come from</span></p></div>`;
  if (home)
    return [
      map.replace('"mw-map"', '"mw-map rh-map"'),
      `<ul class="rh-orgs">`,
      ...REACH_ROWS.map(
        (x) => `<li>${thumb(x)}<div><h3>${name(x)}</h3><p>${x.short}</p></div></li>`,
      ),
      `</ul>`,
    ].join("\n");
  return [
    `<div class="mw-reach reveal">`,
    map,
    `<ul class="mw-orgs">`,
    ...REACH_ROWS.map(
      (x) =>
        `<li>${thumb(x)}<div><h3 class="mw-name">${name(x)}</h3><p class="mw-what">${x.line}</p></div></li>`,
    ),
    `</ul>`,
    `</div>`,
  ].join("\n");
};

const PARTS = ["pillars", "reach", "kind", "classic"];

export function renderMoneyWall(opts, where = "page") {
  const o = { parts: ["pillars", "kind", "classic"], order: false, ask: true, ...opts };
  if (!/^[a-z][a-z0-9-]*$/.test(o.id || ""))
    throw new Error(`${where}: money-wall needs an id`);
  for (const p of o.parts)
    if (!PARTS.includes(p)) throw new Error(`${where}: money-wall has no part "${p}"`);
  const has = (p) => o.parts.includes(p);
  if (has("pillars") && !o.title) throw new Error(`${where}: money-wall needs a title`);
  if (has("reach") && o.parts.length > 1)
    throw new Error(`${where}: money-wall "reach" is a section of its own`);
  if (has("reach") && !o.title) throw new Error(`${where}: money-wall needs a title`);
  const h = o.title ? "h3" : "h2";
  const label = o.title
    ? `aria-labelledby="${o.id}-title"`
    : `aria-label="${has("kind") ? "Other ways to help" : "The Chicago Classic"}"`;
  if (o.home)
    return [
      `<section class="rh" id="${o.id}" aria-labelledby="${o.id}-title">`,
      `<div class="wrap rh-grid">`,
      `<div class="rh-head"><h2 id="${o.id}-title">${o.title}</h2><p class="rh-sub">${o.line}</p><p class="rh-go"><a href="/sponsorship#along" class="textlink">See who we work with <span class="arrow">${icon("arrow", "bold")}</span></a></p></div>`,
      REACH(true),
      `</div>`,
      `</section>`,
    ].join("\n");
  return [
    `<section${o.part ? ` data-part="${o.part}"` : ""} class="band mw" id="${o.id}" ${label}>`,
    `<div class="wrap">`,
    ...(o.title
      ? [
          `<div class="mw-top reveal"><h2 class="serif statement" id="${o.id}-title">${o.title}</h2>${o.line ? `<p class="mw-lead">${o.line}</p>` : ""}</div>`,
        ]
      : []),
    ...(has("pillars") ? [EQUIPMENT(o), TRAINING(o), TRAVEL(o)] : []),
    ...(has("reach") ? [REACH()] : []),
    ...(has("kind") ? [KIND(h)] : []),
    ...(has("classic") ? [CLASSIC(h, o)] : []),
    `</div>`,
    `</section>`,
  ].join("\n");
}
