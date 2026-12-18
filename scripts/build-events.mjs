#!/usr/bin/env node
// scripts/build-events.mjs: /events without JavaScript.
//
// Alec, Nov 8 2026: "I want our events to do a better job at SEO." The
// calendar on /events was drawn entirely in the browser from
// public/data/campaigns.json, so a crawler that does not run scripts (and
// most AI answer engines) saw an empty page, and the Event structured data
// only existed after the script ran. This writes both into the HTML:
//
//   <!-- events:ld --> ... <!-- /events:ld -->    in <head>: one Event per
//       published calendar entry (past ones too: a record is still a fact),
//       plus a BreadcrumbList. Date-independent, so --check is stable.
//   <!-- events:list --> ... <!-- /events:list -->  in the Past events list:
//       every published entry as a plain row, newest first. The page script
//       clears it and draws the live cards and rows over it, as before.
//
//   <!-- events:cal --> ... <!-- /events:cal -->  the calendar: month grids
//       with marked days, an agenda, what is coming without a date, and the
//       subscribe buttons (scripts/lib/events-calendar.mjs). It reads without
//       JavaScript; the script after it in events.html marks today, finds
//       what is next and switches months.
//   <!-- events:feeds --> ... <!-- /events:feeds -->  in <head>: the
//       <link rel="alternate"> tags for the two feeds below.
//   public/events.ics  the subscription feed (iCalendar), all dated entries
//   public/events.xml  the same dates as RSS, for feed readers
//
// The dated entries are the published `drives` plus `dates` in
// public/data/campaigns.json; `date_to_come` is listed but never put on a day.
//
//   node scripts/build-events.mjs          write the page and both feeds
//   node scripts/build-events.mjs --check  fail if any of the three is stale
//   CAL_LAYOUT=weeks node scripts/build-events.mjs   the other calendar layout
//       (design round Dec 18 2026: "grid" is a month grid with a pager,
//       "weeks" lists only the weeks that hold a date; delete the loser)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  calendarEntries,
  calendarHtml,
  feedLinks,
  icsFeed,
  rssFeed,
  when as whenOf,
  TYPES,
} from "./lib/events-calendar.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FILE = join(ROOT, "public/events.html");
const SITE = "https://adapttolife.org";
const data = JSON.parse(readFileSync(join(ROOT, "public/data/campaigns.json"), "utf8"));
const drives = data.drives.filter((d) => d.published !== false);
// Dated things someone else runs that the site points to (the US Open lottery
// and the US Open). They join the calendar, the feeds and the record.
const dates = (data.dates || []).filter((d) => d.published !== false);
const LAYOUT = process.env.CAL_LAYOUT === "weeks" ? "weeks" : "grid";

const start = (d) => d.starts_at || d.opens;
const end = (d) => d.ends_at || d.closes || start(d);
const esc = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function event(d) {
  const e = {
    "@type": d.type === "tournament" ? "SportsEvent" : "Event",
    name: d.name,
    startDate: start(d),
    endDate: end(d),
    eventStatus: "https://schema.org/EventScheduled",
    url: d.page ? SITE + d.page.split("#")[0] : d.cta_url || SITE + "/events",
  };
  if (d.summary) e.description = d.summary;
  if (d.image) e.image = SITE + d.image;
  if (d.venue || d.city) {
    e.eventAttendanceMode = "https://schema.org/OfflineEventAttendanceMode";
    const address = {
      "@type": "PostalAddress",
      addressLocality: d.city,
      addressRegion: d.state,
      addressCountry: "US",
    };
    if (d.address) {
      address.streetAddress = d.address.split(", ")[0];
      const zip = d.address.match(/\b(\d{5})\b/);
      if (zip) address.postalCode = zip[1];
    }
    e.location = { "@type": "Place", name: d.venue || d.city, address };
  } else {
    e.eventAttendanceMode = "https://schema.org/OnlineEventAttendanceMode";
    e.location = { "@type": "VirtualLocation", url: SITE + (d.page || "/events") };
  }
  e.organizer = d.host
    ? { "@type": "Organization", name: d.host }
    : { "@id": SITE + "/#org" };
  if (d.host && d.host_url) e.organizer.url = d.host_url;
  // Athletes we fund play these; Adapt To Life does not run them.
  if (d.relationship === "we_compete")
    e.performer = {
      "@type": "SportsTeam",
      name: "Chicago Pickleball: Wheelie Big Dills",
      url: SITE + "/pickleball",
    };
  if (d.type === "tournament") e.sport = "Wheelchair pickleball";
  return e;
}

const ld = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "CollectionPage",
      "@id": SITE + "/events#page",
      url: SITE + "/events",
      name: "Wheelchair Pickleball Tournaments and Events, Chicago",
      isPartOf: { "@id": SITE + "/#website" },
      publisher: { "@id": SITE + "/#org" },
    },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: SITE + "/" },
        { "@type": "ListItem", position: 2, name: "Events", item: SITE + "/events" },
      ],
    },
    // A lottery window is not an Event in schema.org's sense, so of `dates`
    // only tournaments get a node.
    ...[...drives, ...dates.filter((d) => d.type === "tournament")]
      .sort((a, b) => start(a).localeCompare(start(b)))
      .map(event),
  ],
};

const when = (d) => whenOf({ start: start(d), end: end(d) });
const label = (d) => TYPES[d.type] || "Event";
const place = (d) =>
  [d.venue, [d.city, d.state].filter(Boolean).join(", ")]
    .filter(Boolean)
    .join(" &middot; ");
function row(d) {
  const res = [];
  if (d.result) res.push(`<span class="tag tag--win">${esc(d.result)}</span>`);
  if (typeof d.raised === "number" && d.raised > 0)
    res.push(
      `<span class="tag tag--good">$${d.raised.toLocaleString("en-US")} raised</span>`,
    );
  const name = d.page
    ? `<a href="${esc(d.page)}">${esc(d.name)}</a>`
    : d.cta_url
      ? `<a href="${esc(d.cta_url)}" rel="noopener" target="_blank">${esc(d.name)}</a>`
      : esc(d.name);
  return `        <li class="ev-row" data-start="${start(d)}" data-end="${end(d)}"><p class="ev-when">${when(d)}</p><div><p class="ev-name">${name}</p>${
    res.length ? `<p class="ev-res">${res.join("")}</p>` : ""
  }<p class="ev-meta">${[label(d), place(d)].filter(Boolean).join(" &middot; ")}${
    d.host && d.host_url
      ? ` &middot; ${d.type === "lottery" ? "Run by" : "Hosted by"} ${d.host_article ? d.host_article + " " : ""}<a class="ev-host" href="${esc(d.host_url)}" rel="noopener" target="_blank">${esc(d.host)}</a>`
      : ""
  }</p></div>${d.page ? `<a class="ev-go" href="${esc(d.page)}">${d.link_label || (d.type === "fundraiser" ? "See the drive" : "Read the story")}<span class="cal-sr">: ${esc(d.name)}</span></a>` : "<span></span>"}</li>`;
}
const rows = [...drives, ...dates]
  .sort((a, b) => start(b).localeCompare(start(a)))
  .map(row)
  .join("\n");

// The community board ("In the works"): things that are coming but have no
// date yet, pinned to a cork board. Each object fits what it announces: the
// Chicago Classic is a printed flyer, the US Open lottery an entry ticket, the
// ACE night a post-it, plus one real crew photo print. Copy lives here; the
// look lives in src/css/site.css (.pb). Assets: public/images/paper/board/,
// sources in the T3 scratch folder atl-paper-universe.keep/board-v2.
const IMG = "/images/paper/board";
const tack = (color, x = 0) =>
  `<i class="pb-tack pb-tack--${color}" style="--x:${x}px" aria-hidden="true"></i>`;
const tape = (where) => `<i class="pb-tape pb-tape--${where}" aria-hidden="true"></i>`;
const board = `      <div class="ev-works pb">
        <div class="pb-cork">
          <h3 class="pb-label"><span>In the works</span></h3>
          <ul class="pb-items">
            <li class="pb-item pb-ticket" style="--tilt:-0.8deg">
              <div class="pb-paper">
                <p class="pb-stub" aria-hidden="true"><span>Lottery</span><b>2027</b></p>
                <div class="pb-copy">
                  <h4 class="pb-title"><a href="/us-open-2027">2027 US Open Player Lottery</a></h4>
                  <p class="pb-text">Free to enter from January 13 until midnight ET on January 19. Run by the US Open; the tournament is April 16 to 24 in Naples.</p>
                </div>
              </div>
              ${tape("tl")}${tape("tr")}
            </li>
            <li class="pb-item pb-flyer" style="--tilt:1deg">
              <div class="pb-paper">
                <p class="pb-kicker" aria-hidden="true">Tournament</p>
                <div class="pb-photo">
                  <img src="${IMG}/classic-flyer.ddd676a3.webp" width="960" height="720" alt="Juan Ortiz in his sport wheelchair, ball in hand, on a dark indoor court" loading="lazy" decoding="async">
                  <img class="pb-badge" src="/images/pickleball/wheelie-big-dills-badge.webp" width="320" height="319" alt="Chicago Pickleball: Wheelie Big Dills badge" loading="lazy" decoding="async">
                </div>
                <div class="pb-copy">
                  <h4 class="pb-title"><a href="/chicago-classic">The Chicago Classic, Wheelchair Pickleball Tournament</a></h4>
                  <p class="pb-text">Presented by Adapt To Life. Date and court to come.</p>
                </div>
                <p class="pb-tabs" aria-hidden="true">${"<span>/chicago-classic</span>".repeat(16)}</p>
              </div>
              ${tack("red", -4)}
            </li>
            <li class="pb-item pb-postit" style="--tilt:-2deg">
              <div class="pb-paper">
                <div class="pb-copy">
                  <h4 class="pb-title"><a href="/ace#together">Try Adaptive Night at ACE</a></h4>
                  <p class="pb-text">Club members play from sport chairs alongside the crew. Date to come.</p>
                </div>
              </div>
              ${tack("night", 5)}
            </li>
            <li class="pb-item pb-print" style="--tilt:1.4deg">
              <figure class="pb-paper">
                <img src="${IMG}/crew-print.d398855a.webp" width="560" height="560" alt="Athletes in sport wheelchairs and Adapt To Life shirts bump fists between matches at Monster Smash" loading="lazy" decoding="async">
                <figcaption>Monster Smash 2026</figcaption>
              </figure>
              ${tape("top")}
            </li>
          </ul>
        </div>
      </div>`;

let html = readFileSync(FILE, "utf8");
// Sofia Sans Condensed (the home page's display face) for the flyer headline.
if (!html.includes("Sofia+Sans+Condensed"))
  html = html.replace(
    /family=Sofia\+Sans:ital,wght@0,400\.\.900;1,400\.\.900&display=swap/,
    "family=Sofia+Sans+Condensed:ital,wght@0,700..900;1,700..900&family=Sofia+Sans:ital,wght@0,400..900;1,400..900&display=swap",
  );
// First run: wrap the hand-written block in markers; after that, put() owns it.
if (!html.includes("<!-- events:board -->"))
  html = html.replace(
    /      <div class="ev-works[^"]*">[\s\S]*?<\/ul>\n      <\/div>\n/,
    "<!-- events:board -->\n<!-- /events:board -->\n",
  );
const put = (name, body) => {
  const re = new RegExp(
    `(<!-- events:${name} -->)[\\s\\S]*?(<!-- /events:${name} -->)`,
  );
  if (!re.test(html)) throw new Error(`events.html has no events:${name} markers`);
  html = html.replace(re, `$1\n${body}\n$2`);
};
put(
  "ld",
  `<script type="application/ld+json">\n${JSON.stringify(ld, null, 2)}\n</script>`,
);
put("list", rows);
put("board", board);
put("cal", calendarHtml(data, LAYOUT));
put("feeds", feedLinks());

const entries = calendarEntries(data);
const out = [
  [FILE, html],
  [join(ROOT, "public/events.ics"), icsFeed(entries)],
  [join(ROOT, "public/events.xml"), rssFeed(entries)],
];
if (process.argv.includes("--check")) {
  const stale = out.filter(([f, body]) => !existsSync(f) || readFileSync(f, "utf8") !== body);
  if (stale.length) {
    for (const [f] of stale)
      console.error(`${f.replace(ROOT + "/", "")} is stale: run node scripts/build-events.mjs`);
    process.exit(1);
  }
  console.log("events.html, events.ics and events.xml are up to date");
} else {
  for (const [f, body] of out) writeFileSync(f, body);
  console.log(`events.html, events.ics, events.xml: ${entries.length} dated entries (${LAYOUT} layout)`);
}
