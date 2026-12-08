// scripts/lib/asnm-demo.mjs: build-time HTML for the directory window (Section 2)
// and the proof grid (Section 3) on /adaptive-sports-near-me.
//
// The window is drawn to match adaptivesportsnearme.com as it ships (its
// public/app/app.css "sharp" look, views/home.js and views/home.css): the dark
// top bar, the Signal Block hero, and one row of sport tiles that use the
// directory's own emblems and its own colour for each sport.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { samples } from "../../data/asnm-demo.mjs";
import { icon } from "./icons.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SITE = "https://adaptivesportsnearme.com";
const fmt = new Intl.NumberFormat("en-US");
const shortDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const longDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

// The directory's palette and pairing (app.js TONES, listing-art.js FAMILY):
// racquet = yellow, court = coral, water and snow = teal, calm = ink with a
// light figure, trail = yellow, anything else ("house") = coral.
const CORAL = "#FF5C39";
const TEAL = "#00C7B1";
const YELLOW = "#F6B700";
const INK = "#1A1A1A";
const ON_INK = "#F3F3F3";

// key: [name as the directory spells it, tile colour, figure colour]
const SPORT = {
  pickleball: ["Pickleball", YELLOW, INK],
  waterskiing: ["Water skiing", TEAL, INK],
  basketball: ["Basketball", CORAL, INK],
  tennis: ["Tennis", YELLOW, INK],
  swimming: ["Swimming", TEAL, INK],
  skiing: ["Skiing", TEAL, INK],
  equestrian: ["Horseback riding", INK, ON_INK],
  sledhockey: ["Sled hockey", TEAL, INK],
  // No tile; these only name a row and draw its emblem.
  cycling: ["Cycling", YELLOW, INK],
  rowing: ["Rowing", TEAL, INK],
  sailing: ["Sailing", TEAL, INK],
  multi: ["Multi-sport", CORAL, INK],
};

// The tile row, left to right. Water skiing sits second, so the tile the tour
// presses (AMP on Lauderdale Lakes, the lake painted behind the window) is on
// screen on a phone without scrolling the row.
const TILES = [
  "pickleball",
  "waterskiing",
  "basketball",
  "tennis",
  "swimming",
  "skiing",
  "equestrian",
  "sledhockey",
];

const esc = (v) =>
  String(v).replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c],
  );

const fig = (key) =>
  `<i class="asnm-fig" data-fig="${esc(key)}" aria-hidden="true"></i>`;
const TONE_NAME = new Map([
  [YELLOW, "yellow"],
  [TEAL, "teal"],
  [CORAL, "coral"],
  [INK, "ink"],
]);
const toneName = (key) => TONE_NAME.get(SPORT[key][1]) || "coral";
const count = (n) => `${n} ${n === 1 ? "example" : "examples"}`;

/** "Basketball, tennis, and pickleball" the way the directory writes it. */
function sportsWords(keys) {
  const names = keys.map((k, i) =>
    i === 0 ? SPORT[k][0] : SPORT[k][0].toLowerCase(),
  );
  if (names.length <= 1) return names[0] || "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  if (names.length === 3) return `${names[0]}, ${names[1]}, and ${names[2]}`;
  return `${names[0]}, ${names[1]}, ${names[2]}, and ${names.length - 3} more`;
}

/** The Adapt To Life mark from brand/identity, cream on the dark bar like the directory's own header. */
function atlMark() {
  return `<img class="asnm-win__logo" src="/images/asnm-paint/atl-mark-cream.svg" alt="" width="28" height="26" decoding="async">`;
}

function renderRow(sample, stateNames) {
  const { id, title, place, state, kind, sports, summary, source, near, checked } =
    sample;
  for (const k of sports)
    if (!SPORT[k]) throw new Error(`data/asnm-demo.mjs: ${id} names unknown sport "${k}"`);
  const stateName = stateNames.get(state) || "";
  const location = state && place !== stateName ? `${place}, ${state}` : place;
  const plateKey = sports[0] || "multi";
  const meta = [sportsWords(sports) || kind, location].join(" · ");
  const when = checked ? new Date(`${checked}T00:00:00Z`) : null;
  if (when && Number.isNaN(when.getTime()))
    throw new Error(`data/asnm-demo.mjs: ${id} has a bad checked date "${checked}"`);
  const search = [
    title,
    place,
    near,
    state,
    stateName,
    kind,
    ...sports.map((k) => SPORT[k][0]),
    summary,
  ].join(" ");
  const places = [place, near, state, stateName].join(" ");
  return `<li class="asnm-row" data-demo-sample="${esc(id)}" data-state="${esc(state)}" data-sports="${esc(sports.join(" "))}" data-plate="${esc(plateKey)}" data-city="${esc(place)}" data-places="${esc(places)}" data-search="${esc(search)}">
                    <h5 class="asnm-row__h">
                      <button type="button" class="asnm-row__btn" aria-expanded="true" aria-controls="asnm-row-${esc(id)}" data-row-toggle>
                        <span class="asnm-row__plate" data-row-plate data-tone="${toneName(plateKey)}">${fig(plateKey)}</span>
                        <span class="asnm-row__body">
                          <strong class="asnm-row__name">${esc(title)}</strong>
                          <span class="asnm-row__meta">${esc(meta)}</span>${when ? `
                          <span class="asnm-row__trust">Checked&nbsp;${esc(shortDate.format(when))}</span>` : ""}
                        </span>
                        <span class="asnm-row__chev" aria-hidden="true"></span>
                      </button>
                    </h5>
                    <div class="asnm-row__panel" id="asnm-row-${esc(id)}" data-row-panel>
                      <div class="asnm-row__panel-in">
                        <div class="asnm-row__detail">
                          <p class="asnm-row__kind">${esc(kind)}</p>
                          <p>${esc(summary)}</p>${when ? `
                          <p class="asnm-row__check"><span>Last automated check</span> <time datetime="${esc(checked)}">${esc(longDate.format(when))}</time></p>` : ""}
                          <a href="${esc(source)}" target="_blank" rel="noopener">Visit ${esc(title)}<span class="asnm-sr"> (opens the program&rsquo;s own site)</span></a>
                        </div>
                      </div>
                    </div>
                  </li>`;
}

export function renderAsnmDemo(stats) {
  const stateNames = new Map(stats.byState.map(({ state, name }) => [state, name]));
  const allChecked = samples.every((s) => s.checked);

  // What the browser needs to filter, name and colour things. No network.
  const states = Object.fromEntries(
    stats.byState.map(({ state, name, n }) => [state, [name, fmt.format(n)]]),
  );
  const config = JSON.stringify({ states, sports: SPORT }).replace(/</g, "\\u003c");

  const tiles = TILES.map((key) => {
    const [name, t, d] = SPORT[key];
    const n = samples.filter((s) => s.sports.includes(key)).length;
    return `<label class="asnm-st" data-sport-tile="${key}">
                    <input type="radio" name="sport" value="${key}">
                    <span class="asnm-st__plate" data-tone="${toneName(key)}">${fig(key)}</span>
                    <span class="asnm-st__name">${esc(name)}</span>
                    <span class="asnm-st__n">${count(n)}</span>
                  </label>`;
  }).join("\n                  ");

  const heroFigs = TILES.map(
    (key) =>
      `<i class="asnm-fig${key === "basketball" ? " is-on" : ""}" data-fig="${key}" data-hero-fig></i>`,
  ).join("");

  // The directory's own lede promises a check date on every listing. Say it
  // only when every example here carries one.
  const lede = allChecked
    ? "Programs, grants and events near you. Every listing shows when we last checked it."
    : "Programs near you, by place and by sport. These are real examples from the directory.";

  return `<section class="paint-band paint-noon asnm-demo" id="try" aria-labelledby="tryTitle">
    <div class="wrap asnm-wrap">
      <div class="asnm-sec-head">
        <p class="asnm-eyebrow">Running in this page</p>
        <h2 id="tryTitle" class="asnm-h2">Try it right here.</h2>
        <p class="asnm-sub">Real examples and live state totals. Search a city or pick a sport.</p>
      </div>

      <div class="asnm-plate-wrap">
        <p class="asnm-cue" hidden data-demo-enhanced>
          <span class="asnm-cue__tour">Watch it work. <span><span class="asnm-cue__wide">Click or tap inside to take over</span><span class="asnm-cue__narrow">Tap to take over</span></span></span>
          <span class="asnm-cue__live">Not a screenshot. <span><span class="asnm-cue__wide">Go on, search or pick a sport</span><span class="asnm-cue__narrow">Pick a sport</span></span></span>
        </p>
        <div class="asnm-plate" data-world="town" data-sport="">
          <div class="asnm-plate__bg" aria-hidden="true">
            <div class="asnm-plate__scenery">
              <i class="asnm-sky" data-w="lake"></i>
              <i class="asnm-sky" data-w="meadow"></i>
              <i class="asnm-sky" data-w="alpine"></i>
              <i class="asnm-sky" data-w="town"></i>
              <i class="asnm-plate__wash"></i>
              <i class="asnm-orb"></i>
              <i class="asnm-land" data-w="lake"><i class="asnm-land__far"></i><i class="asnm-land__near"></i></i>
              <i class="asnm-land" data-w="meadow"><i class="asnm-land__far"></i><i class="asnm-land__near"></i></i>
              <i class="asnm-land" data-w="alpine"><i class="asnm-land__far"></i><i class="asnm-land__near"></i></i>
              <i class="asnm-land" data-w="town"><i class="asnm-land__far"></i><i class="asnm-land__near"></i></i>
              <i class="asnm-oil"></i>
              <canvas class="asnm-plate__fx" aria-hidden="true"></canvas>
            </div>
          </div>

          <div class="asnm-win" data-win>
            <p class="asnm-win__strip">This preview runs on real public examples. <a href="/contact?rsn=beta">Request beta access</a> to search every listing.</p>
            <div class="asnm-win__bar">
              <button type="button" class="asnm-win__menu" data-win-menu aria-label="Open directory menu" aria-expanded="false" aria-controls="asnm-demo-drawer"></button>
              <span class="asnm-win__brand">${atlMark()}<span class="asnm-win__word"><span>Adaptive Sports</span> <span>Near Me</span></span></span>
              <span class="asnm-win__grow"></span>
              <button type="button" class="asnm-win__iconbtn" data-win-search aria-label="Search by city, state or ZIP" hidden data-demo-enhanced>${icon("search", "bold", "asnm-win__ic")}</button>
              <a class="asnm-win__add" href="/contact?rsn=program" aria-label="Add a program"><span class="asnm-win__plus" aria-hidden="true"></span><span>Add</span></a>
            </div>

            <div class="asnm-win__view" data-view>
              <div class="asnm-win__page" data-page>
                <form id="asnm-demo-filters" role="search" aria-label="Search directory examples">
                  <div class="asnm-hb" data-hero>
                    <div class="asnm-hb__art" aria-hidden="true">${heroFigs}</div>
                    <div class="asnm-hb__text">
                      <h3 class="asnm-hb__title"><span data-hero-title>Find your place in adaptive sports.</span></h3>
                      <p class="asnm-hb__lede">${lede}</p>
                      <div class="asnm-wf" data-wf hidden data-demo-enhanced>
                        <label class="asnm-wf__label" for="asnm-demo-query">City, state or ZIP</label>
                        <div class="asnm-wf__row" data-wf-row>
                          <input id="asnm-demo-query" name="q" type="text" placeholder=" " maxlength="100" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="search">
                          <button type="submit" class="asnm-wf__btn">${icon("search", "bold", "asnm-win__ic")}<span>Search</span></button>
                        </div>
                        <button type="button" class="asnm-wf__loc" data-demo-locate aria-expanded="false" aria-controls="asnm-demo-locnote">${icon("place", "bold", "asnm-win__ic")}<span>Use my location</span></button>
                        <p class="asnm-wf__note" id="asnm-demo-locnote" hidden>This preview never asks for your location. In the full directory, this finds the programs closest to you.</p>
                      </div>
                    </div>
                  </div>

                  <div class="asnm-hs" role="radiogroup" aria-labelledby="asnm-pick-h" data-sports hidden data-demo-enhanced>
                    <h4 class="asnm-sh" id="asnm-pick-h">Pick a sport</h4>
                    <div class="asnm-st-rail" data-rail>
                  ${tiles}
                  <label class="asnm-st asnm-st--all" data-sport-tile="">
                    <input type="radio" name="sport" value="" checked>
                    <span class="asnm-st__plate asnm-st__allbox">${icon("asnm-grid", "bold", "asnm-st__grid")}<b>All sports</b></span>
                    <span class="asnm-st__name">Every sport</span>
                    <span class="asnm-st__n">${count(samples.length)}</span>
                  </label>
                    </div>
                  </div>
                </form>

                <div class="asnm-res" data-res>
                  <div class="asnm-res__head">
                    <h4 class="asnm-sh asnm-res__title" id="asnm-demo-results" tabindex="-1"><span data-res-title>Examples from the directory</span></h4>
                    <div class="asnm-res__side">
                      <p class="asnm-res__chip" data-res-chip hidden></p>
                      <p class="asnm-res__status" role="status" aria-atomic="true" hidden data-demo-enhanced></p>
                    </div>
                  </div>
                  <p class="asnm-res__note" data-res-note hidden></p>
                  <ul class="asnm-rows" aria-labelledby="asnm-demo-results" role="list" data-rows>
                  ${samples.map((s) => renderRow(s, stateNames)).join("\n                  ")}
                  </ul>
                  <div class="asnm-res__actions">
                    <button type="button" class="asnm-demo__btn" data-demo-more hidden>Show more examples</button>
                    <button type="button" class="asnm-demo__btn asnm-demo__btn--quiet" data-demo-reset hidden>Clear filters</button>
                  </div>
                  <div class="asnm-res__foot">
                    <p>Want to search all <strong>${fmt.format(stats.programs)}</strong> programs by ZIP code, on a map, with grants and events? Request beta access. It&rsquo;s always free.</p>
                    <div class="asnm-res__foot-links">
                      <a href="/contact?rsn=beta" class="asnm-demo__btn">Request beta access</a>
                      <a href="${SITE}" target="_blank" rel="noopener" class="asnm-res__signin">Beta tester sign in</a>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div class="asnm-drawer" id="asnm-demo-drawer" data-win-drawer hidden>
              <div class="asnm-drawer__scrim" data-win-drawer-close></div>
              <nav class="asnm-drawer__panel" aria-label="Directory preview menu">
                <div class="asnm-drawer__head">
                  <span class="asnm-drawer__title">Adaptive Sports Near Me</span>
                  <button type="button" class="asnm-drawer__close" data-win-drawer-close aria-label="Close directory menu">&times;</button>
                </div>
                <div class="asnm-drawer__body">
                  <div class="asnm-drawer__sec">
                    <p class="asnm-drawer__h">Try in this preview</p>
                    <button type="button" class="asnm-drawer__item" data-drawer-act="search">
                      <span class="asnm-drawer__label">Programs near you</span>
                      <span class="asnm-drawer__sub">Search a city, state, or ZIP</span>
                    </button>
                    <button type="button" class="asnm-drawer__item" data-drawer-act="sports">
                      <span class="asnm-drawer__label">Sports</span>
                      <span class="asnm-drawer__sub">Pick a sport in the preview</span>
                    </button>
                    <button type="button" class="asnm-drawer__item" data-drawer-query="Wisconsin">
                      <span class="asnm-drawer__label">Wisconsin examples</span>
                      <span class="asnm-drawer__sub">Water skiing, basketball, and more</span>
                    </button>
                    <button type="button" class="asnm-drawer__item" data-drawer-query="Chicago">
                      <span class="asnm-drawer__label">Chicago examples</span>
                      <span class="asnm-drawer__sub">Pickleball, swimming, and more</span>
                    </button>
                    <button type="button" class="asnm-drawer__item" data-drawer-act="reset">
                      <span class="asnm-drawer__label">Show all examples</span>
                      <span class="asnm-drawer__sub">Reset search and sport filters</span>
                    </button>
                  </div>
                  <div class="asnm-drawer__sec">
                    <p class="asnm-drawer__h">Inside the full beta</p>
                    <a class="asnm-drawer__item" href="/contact?rsn=beta">
                      <span class="asnm-drawer__row"><span class="asnm-drawer__label">Grants</span><span class="asnm-drawer__tag">Beta</span></span>
                      <span class="asnm-drawer__sub">Money for gear, travel, and fees</span>
                    </a>
                    <a class="asnm-drawer__item" href="/contact?rsn=beta">
                      <span class="asnm-drawer__row"><span class="asnm-drawer__label">Events</span><span class="asnm-drawer__tag">Beta</span></span>
                      <span class="asnm-drawer__sub">Clinics, tryouts, games, and meetups</span>
                    </a>
                    <a class="asnm-drawer__item" href="/contact?rsn=beta">
                      <span class="asnm-drawer__row"><span class="asnm-drawer__label">Guides</span><span class="asnm-drawer__tag">Beta</span></span>
                      <span class="asnm-drawer__sub">Getting started, and life beyond sports</span>
                    </a>
                  </div>
                </div>
                <div class="asnm-drawer__foot">
                  <a class="asnm-drawer__cta" href="/contact?rsn=beta">Request beta access</a>
                  <a class="asnm-drawer__link" href="${SITE}" target="_blank" rel="noopener">Beta tester sign in</a>
                </div>
              </nav>
            </div>

            <span class="asnm-cur" data-cursor aria-hidden="true">
              <span class="asnm-cur__ring"></span>
              <img class="asnm-cur__arrow" src="/images/asnm-paint/cursor-arrow.svg" alt="" width="24" height="24" decoding="async">
              <span class="asnm-cur__dot"></span>
            </span>
            <script type="application/json" data-demo-config>${config}</script>
          </div>

          <div class="asnm-plate__fg" aria-hidden="true"><i data-w="lake"></i><i data-w="meadow"></i><i data-w="alpine"></i><i data-w="town"></i></div>
        </div>

        <p class="asnm-demo__controls" hidden data-demo-enhanced>
          <button type="button" class="asnm-tour__btn" data-tour-toggle>Play tour</button>
        </p>
      </div>

      <div class="asnm-cols">
        <div class="asnm-col">
          <h3>Search by place and sport</h3>
          <p>Type a city, state, or ZIP, then pick a sport. Inside the beta, a map sorts programs by distance.</p>
        </div>
        <div class="asnm-col">
          <h3>Every listing shows its check date</h3>
          <p>See when each listing was last checked, then confirm schedules with the program before you go.</p>
        </div>
        <div class="asnm-col">
          <h3>Always free</h3>
          <p>Free for athletes and families to search. Free for every adaptive sports program to be listed. No paywall.</p>
        </div>
      </div>
    </div>
  </section>`;
}

// renderAsnmStats(stats) stays exactly as it is in the repo today.

export function renderAsnmStats(stats) {
  const statesTotal = stats.byState.filter((s) => s.state !== "DC").length;
  const hasDC = stats.byState.some((s) => s.state === "DC");
  const top12 = [...stats.byState].sort((a, b) => b.n - a.n).slice(0, 12);
  const maxN = top12[0]?.n || 1;
  const stateSum = stats.byState.reduce((acc, s) => acc + Number(s.n || 0), 0);
  const unlocated = Math.max(0, Number(stats.programs) - stateSum);

  const bars = top12
    .map((s) => {
      const pct = Math.max(8, Math.round((s.n / maxN) * 100));
      return `<li>
            <span class="asnm-bar__name">${esc(s.name)}</span>
            <span class="asnm-bar__track" aria-hidden="true"><span class="asnm-bar__fill" style="--w:${pct}%"></span></span>
            <span class="asnm-bar__val">${fmt.format(s.n)}</span>
          </li>`;
    })
    .join("\n          ");

  return `<section class="paint-band paint-golden" id="numbers" aria-labelledby="numbersTitle">
    <div class="wrap asnm-wrap">
      <div class="asnm-sec-head">
        <p class="asnm-eyebrow">Counted at every build</p>
        <h2 id="numbersTitle" class="asnm-h2">In the directory now.</h2>
        <p class="asnm-sub">Updated from the directory on every build.</p>
      </div>

      <div class="asnm-bench-grid">
        <article class="asnm-card">
          <p class="asnm-card__k">Programs</p>
          <p class="asnm-card__num">${fmt.format(stats.programs)}</p>
          <p class="asnm-card__l">adaptive sports programs</p>
          <p class="asnm-card__q">In the early access beta today.</p>
        </article>
        <article class="asnm-card">
          <p class="asnm-card__k">Reach</p>
          <p class="asnm-card__num">${fmt.format(statesTotal)}</p>
          <p class="asnm-card__l">states${hasDC ? " and D.C." : ""}</p>
          <p class="asnm-card__q">Growing state by state.</p>
        </article>
        <article class="asnm-card">
          <p class="asnm-card__k">Coverage</p>
          <p class="asnm-card__num">${fmt.format(stats.sources)}</p>
          <p class="asnm-card__l">sources</p>
          <p class="asnm-card__q">Clubs, orgs, and public lists.</p>
        </article>
        <article class="asnm-card">
          <p class="asnm-card__k">Cost</p>
          <p class="asnm-card__num">Free</p>
          <p class="asnm-card__l">to search and to list</p>
          <p class="asnm-card__q">For athletes and programs.</p>
        </article>
      </div>

      <div class="asnm-card asnm-chart-card">
        <div class="asnm-chart-head">
          <h3>Programs by state</h3>
          <span>Top 12 in the database</span>
        </div>
        <ol class="asnm-bars">
          ${bars}
        </ol>
      </div>

      <div class="asnm-cols">
        <div class="asnm-col">
          <h3>Local programs and map</h3>
          <p>Clubs, clinics, and teams near your ZIP code, from water skiing and pickleball to wheelchair basketball and snow skiing.</p>
        </div>
        <div class="asnm-col">
          <h3>Grants for gear and travel</h3>
          <p>Funding programs that help with sports wheelchairs, sit-skis, entry fees, and competition travel.</p>
        </div>
        <div class="asnm-col">
          <h3>Events and sport guides</h3>
          <p>Clinics, tryouts, and adaptive tournaments, plus plain-English guides to getting started.</p>
        </div>
      </div>

      <details class="asnm-smallprint">
        <summary>The small print</summary>
        <p>These counts come from the directory&rsquo;s database each time this page is built, so they move as programs are added or removed.${unlocated > 0 ? ` ${fmt.format(unlocated)} listings have no state on file and are counted only in the total.` : ""} The directory is not complete, and listings are not independently verified. It is a starting point: contact the program to confirm schedules, eligibility, equipment, and accessibility.</p>
      </details>
    </div>
  </section>`;
}
