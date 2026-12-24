#!/usr/bin/env node
// Writes the parts of /per4max-catalog that come from data: the picture rail, the
// words beside the stage, the comparison, the index of all seventeen, and the
// JSON the stage reads.
//
//   node scripts/build-per4max-catalog.mjs          write
//   node scripts/build-per4max-catalog.mjs --check  fail if the page is out of date
//
// Edit data/per4max-catalog.mjs, not the page, between the p4x markers.
import { readFileSync, writeFileSync } from "node:fs";
import {
  CHECKED,
  GROUPS,
  MODELS,
  PAINTS,
  model,
  money,
  url,
} from "../data/per4max-catalog.mjs";
import { smarten } from "./smart-quotes.mjs";

const PAGE = new URL("../public/per4max-catalog.html", import.meta.url);
const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;")
    .replaceAll("’", "&rsquo;");
const by = (h) => MODELS.find((m) => m.handle === h);
const still = (m, small) =>
  `/images/per4max/catalog/${m.handle}${small ? "-sm" : ""}.webp`;
const paintsOf = (m) =>
  m.group === "batec"
    ? []
    : [m.metal ? "raw-titanium" : "brushed", ...PAINTS.map(([k]) => k)];
const batec = (m) => m.group === "batec";
const groupName = (m) => GROUPS.find(([k]) => k === m.group)[1];
const price = (m) => (m.price ? money(m.price) : "Custom quote from PER4MAX");
const spec = (m) => ({
  category: `${batec(m) ? "Batec handbike" : groupName(m)}: ${m.use[0].toLowerCase()}${m.use.slice(1)}`,
  frame: m.frame,
  material: m.material,
  camber: m.camber,
  rear: m.rear,
  price: price(m),
});
const labels = (m) => ({
  category: "Category",
  frame: batec(m) ? "Build" : "Frame",
  material: "Material",
  camber: batec(m) ? "Rear wheels" : "Camber",
  rear: batec(m) ? "Front drive" : "Behind the axle",
  price: m.price
    ? batec(m)
      ? "Starting price, chair not included"
      : "Starting price, base frame"
    : "Price",
});
const out = (m) => `per4max-cat-${m.short}`;

const FIRST = by("thunder-basketball");

const rail = () => `
      <div class="cat-filters" role="group" aria-label="Show">
        <button type="button" data-filter="all" aria-pressed="true">All<span>${MODELS.length}</span></button>
${GROUPS.map(([k, n]) => `        <button type="button" data-filter="${k}" aria-pressed="false">${n}<span>${MODELS.filter((m) => m.group === k).length}</span></button>`).join("\n")}
      </div>
      <ul class="cat-rail" data-rail aria-label="Models">
${MODELS.map((m) => `        <li data-group="${m.group}"><button type="button" data-pick="${m.handle}" aria-pressed="${m === FIRST}"><img src="${still(m, 1)}" alt="" width="320" height="240" decoding="async">${esc(m.name)}</button></li>`).join("\n")}
      </ul>
      `;

const bench = (m) => {
  const s = spec(m),
    l = labels(m);
  return `
      <div class="cat-bench">
        <div class="cat-head">
          <h2 data-name>${esc(m.name)}</h2>
          <p data-blurb>${esc(m.blurb)}</p>
        </div>
        <div class="cat-view">
          <div class="cat-stage">
            <img class="cat-still" data-still src="${still(m)}" alt="Our 3D illustration of the ${esc(m.name)}" width="1200" height="900">
            <canvas role="application" tabindex="0" aria-label="3D model. Drag or use the arrow keys to turn it. Plus and minus zoom."></canvas>
            <div class="cat-pins" data-pins></div>
            <div class="cat-zoom" role="group" aria-label="View"><button type="button" data-zoom-in aria-label="Zoom in">+</button><button type="button" data-zoom-out aria-label="Zoom out">&minus;</button><button type="button" data-reset aria-label="Reset the view">Reset</button></div>
            <p class="cat-cap" data-caption aria-hidden="true"><b></b><span></span></p>
            <div class="cat-load" aria-hidden="true"><span data-load-text>Rolling in the ${esc(m.name)}</span><i><b data-load-bar></b></i></div>
          </div>
          <div class="cat-tools">
            <button class="btn" type="button" data-toggle>Take it apart</button>
            <div class="cat-ends"><span aria-hidden="true">Built</span><input class="cat-range" type="range" min="0" max="100" value="0" data-range aria-label="How far apart the chair is"><span aria-hidden="true">Apart</span></div>
          </div>
          <div class="cat-finish" data-finish role="group" aria-label="Frame finish">
            <p>Frame finish: <b data-paint-name></b></p>
            <div class="cat-swatches" data-swatches></div>
          </div>
        </div>
        <div class="cat-list">
          <ol class="cat-parts" data-parts>
${m.parts.map(([k, t, p], i) => `            <li data-part="${k}" style="--n:'${i + 1}'"><button type="button" aria-expanded="false">${esc(t)}</button><p>${esc(p)}</p></li>`).join("\n")}
          </ol>
          <p class="cat-drawn" data-drawn${m.drawn ? "" : " hidden"}>${m.drawn ? `Drawn with ${esc(m.drawn)}.` : ""}</p>
        </div>
      </div>
      <dl class="cat-spec">
${Object.keys(s)
  .map(
    (k) =>
      `        <div${k === "price" ? ' class="is-price"' : ""}><dt data-spec-label="${k}">${esc(l[k])}</dt><dd${k === "price" && !m.price ? ' class="is-quote"' : ""} data-spec="${k}">${esc(s[k])}</dd></div>`,
  )
  .join("\n")}
      </dl>
      <div class="cat-buy">
        <a class="btn" data-buy href="${esc(url(m))}" target="_blank" rel="noopener" data-out="${out(m)}">See it at PER4MAX</a>
        <p>These are our own interactive 3D illustrations, modeled from PER4MAX&rsquo;s published catalog and order forms. They are not PER4MAX or Batec CAD files, and the paint on screen is only close. Prices were on per4max.com on ${CHECKED}. Options, wheels and fit change them.</p>
      </div>
      <p class="cat-say" data-say aria-live="polite"></p>
      <script type="application/json" id="p4xPaints">${JSON.stringify({ brushed: "Brushed aluminum", "raw-titanium": "Raw titanium", ...Object.fromEntries(PAINTS) })}</script>
      <script type="application/json" id="p4xModels">${JSON.stringify(
        MODELS.map((x) => ({
          handle: x.handle,
          name: x.name,
          group: x.group,
          blurb: x.blurb,
          drawn: x.drawn,
          parts: x.parts,
          paint: x.paint,
          paints: paintsOf(x),
          spec: spec(x),
          labels: labels(x),
          model: model(x),
          still: still(x),
          url: url(x),
          out: out(x),
        })),
      ).replaceAll("<", "\\u003c")}</script>
      `;
};

const pic = (file, alt, w, h, handle, label, text, deg = "") =>
  `<li><img src="/images/per4max/catalog/compare/${file}.webp" alt="${esc(alt)}" width="${w}" height="${h}" loading="lazy" decoding="async"><div>${deg}<button type="button" data-pick="${handle}">${esc(label)}</button><p>${esc(text)}</p></div></li>`;
const row = (title, text, body) => `
      <div class="cat-row">
        <div><h3>${esc(title)}</h3><p>${esc(text)}</p></div>
        ${body}
      </div>`;
const compare = () =>
  row(
    "Open, boxed or sprung",
    "Take away the wheels and the seat, and three everyday frames look nothing alike. More tube means more strength and more to lift.",
    `<ul class="cat-pics is-three">${[
      pic(
        "frame-skye",
        "The Skye’s bare frame: one bent tube a side, open below the seat",
        800,
        640,
        "skye",
        "Skye, open L",
        "One tube a side does everything. Light, and easy to lift across a lap.",
      ),
      pic(
        "frame-lightning",
        "The Lightning’s bare frame: a lower tube closes each side into a box",
        800,
        640,
        "lightning",
        "Lightning, boxed",
        "A second tube closes the shape. It bends less under a heavier rider.",
      ),
      pic(
        "frame-shockwave",
        "The Shockwave’s bare frame, with a swingarm and an air shock behind",
        800,
        640,
        "shockwave",
        "Shockwave, sprung",
        "The axle swings on its own arm, with an air shock to slow it down.",
      ),
    ].join("")}</ul>`,
  ) +
  row(
    "How far the wheels lean",
    "The lean is called camber. Everyday order forms offer 0 to 3 degrees, so the chair fits a doorway. Court and softball chairs run from 12 to 20. The wider they stand, the faster they turn and the harder they are to tip.",
    `<ul class="cat-pics" style="--cols:2">${[
      pic(
        "lean-skye",
        "The Skye from the front, wheels nearly upright",
        900,
        720,
        "skye",
        "Skye",
        "Narrow, for doors and desks.",
        '<span class="cat-deg">2°</span>',
      ),
      pic(
        "lean-tennis",
        "The Thunder Tennis from the front, wheels leaning in hard at the top",
        900,
        720,
        "thunder-tennis",
        "Thunder Tennis",
        "Wide, for the baseline.",
        '<span class="cat-deg">20°</span>',
      ),
    ].join("")}</ul>`,
  ) +
  row(
    "What it is made of",
    "All of these are welded by hand. The metal decides how much of it a frame needs.",
    `<table class="cat-metal"><tbody>
          <tr><th scope="row">6061-T6 aluminum</th><td>The Lightning’s standard frame. A tough, common alloy that is easy to weld.</td></tr>
          <tr><th scope="row">7000 series aluminum</th><td>Stronger for its weight. Standard on the Thunder Tennis and an option on most of the others.</td></tr>
          <tr><th scope="row">Grade 9 titanium</th><td>Stronger again, slower to tire, and it does not rust. The frame of the Titanium Thunder Basketball. The Titanium Skye is titanium too, and PER4MAX lists a titanium upgrade on many models.</td></tr>
        </tbody></table>`.replaceAll("’", "&rsquo;"),
  ) +
  row(
    "One wheel behind, or two",
    "Lean back hard in a sport chair and something has to catch you. One small wheel is lighter. A second one makes a wider base when players are pushing from every side.",
    `<ul class="cat-pics" style="--cols:2">${[
      pic(
        "rear-tennis",
        "The Thunder Tennis from behind, one small wheel in the center",
        900,
        720,
        "thunder-tennis",
        "One, on the tennis chair",
        "A fifth wheel in the center.",
      ),
      pic(
        "rear-basketball",
        "The Thunder Basketball from behind, a small wheel on each side",
        900,
        720,
        "thunder-basketball",
        "Two, on the basketball chair",
        "A fifth and a sixth, set apart. The sixth is an option.",
      ),
    ].join("")}</ul>`,
  ) +
  row(
    "Built for a smaller athlete",
    "A youth chair isn’t an adult chair with the seat cut down. The wheels, the rails and the reach to the handrim all shrink together. Both of these are drawn at the same scale.",
    `<ul class="cat-pics" style="--cols:2">${[
      pic(
        "size-thunder",
        "The adult Thunder Basketball from the side",
        900,
        720,
        "thunder-basketball",
        "Thunder Basketball",
        "Drawn with 26 inch wheels.",
      ),
      pic(
        "size-mini",
        "The Thunder Mini from the side, visibly smaller at the same scale",
        900,
        720,
        "thunder-mini",
        "Thunder Mini",
        "Drawn with 22 inch wheels.",
      ),
    ].join("")}</ul>`,
  ) +
  row(
    "Arms, or arms and a motor",
    "A Batec isn’t a chair. It clamps to the front of a manual one, lifts the casters off the ground and pulls. Unlock it at the door and push the rest of the way.",
    `<ul class="cat-pics" style="--cols:2">${[
      pic(
        "push-skye",
        "The Skye on its own, from the side",
        900,
        640,
        "skye",
        "Skye, on its own",
        "Four wheels on the floor.",
      ),
      pic(
        "push-batec",
        "The Batec Electric 2 docked to a Skye, casters off the ground",
        900,
        640,
        "batec-electric-2-electric-handbike",
        "With the Batec Electric 2",
        "Three wheels on the floor, and the front one drives.",
      ),
    ].join("")}</ul>`,
  ) +
  "\n      ";

const index = () => `
      <p class="prose">Prices are PER4MAX&rsquo;s starting prices for a base frame, checked on per4max.com on ${CHECKED}. Two models say &ldquo;Custom quote&rdquo; because PER4MAX hasn&rsquo;t published final numbers for them.</p>
      <table class="cat-table">
        <thead><tr><th scope="col">Model</th><th scope="col">Frame</th><th scope="col">Camber</th><th scope="col">Starts at</th><th scope="col"><span class="cat-say">Links</span></th></tr></thead>
${GROUPS.map(
  ([k, n]) => `        <tbody>
          <tr><th colspan="5" scope="rowgroup">${n}</th></tr>
${MODELS.filter((m) => m.group === k)
  .map(
    (m) =>
      `          <tr class="c-row${batec(m) ? " c-batec" : ""}"><th scope="row"><span class="c-name"><img src="${still(m, 1)}" alt="" width="320" height="240" loading="lazy" decoding="async"><span><b>${esc(m.name)}</b>${esc(m.use)}</span></span></th><td class="c-frame">${esc(batec(m) ? m.rear : m.frame)}</td><td class="c-camber">${esc(m.camber)}</td><td class="c-price">${m.price ? money(m.price) : "Custom quote"}</td><td class="c-go"><button type="button" data-pick="${m.handle}" aria-label="Inspect the ${esc(m.name)} in 3D">Inspect in 3D</button><a href="${esc(url(m))}" target="_blank" rel="noopener" data-out="${out(m)}" aria-label="The ${esc(m.name)} at PER4MAX">PER4MAX</a></td></tr>`,
  )
  .join("\n")}
        </tbody>`,
).join("\n")}
      </table>
      <p class="cat-fine">Handbike prices are for the Batec alone. PER4MAX is the U.S. distributor for Batec. Each chair is made to order, so ask PER4MAX what yours would cost.</p>
      `;

export function build(html) {
  const put = (name, body) => {
    const re = new RegExp(
      `(<!-- p4x:${name}:start -->)[\\s\\S]*?(<!-- p4x:${name}:end -->)`,
    );
    if (!re.test(html)) throw new Error(`no p4x:${name} markers in the page`);
    html = html.replace(re, (_, a, b) => a + smarten(body) + b);
  };
  put("rail", rail());
  put("bench", bench(FIRST));
  put("compare", compare());
  put("index", index());
  return html;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const now = readFileSync(PAGE, "utf8"),
    next = build(now);
  if (process.argv.includes("--check")) {
    if (now !== next) {
      console.error("per4max-catalog.html is out of date: npm run catalog");
      process.exit(1);
    }
  } else if (now !== next) writeFileSync(PAGE, next);
  console.log(`per4max-catalog: ${MODELS.length} models`);
}
