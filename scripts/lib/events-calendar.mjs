// scripts/lib/events-calendar.mjs: the /events calendar, from the data.
//
// One list of dated entries (public/data/campaigns.json: the published `drives`
// plus `dates`) becomes four things, all written by scripts/build-events.mjs:
//
//   the calendar on /events    month grids with marked days, and an agenda
//   /events.ics                the subscription feed (RFC 5545), all day events
//   /events.xml                the same dates as RSS 2.0, for feed readers
//   the record                 the past list lower on /events
//
// Nothing here reads the clock. What is past, what is next and which week it is
// are decided in the browser (the script at the end of the calendar block in
// public/events.html), so the same data always writes the same bytes.
import { fold, esc as icsEsc } from "../build-calendar.mjs";
import { icon, logo } from "./icons.mjs";

export const SITE = "https://adapttolife.org";
export const FEED_ICS = "/events.ics";
export const FEED_RSS = "/events.xml";
export const CAL_NAME = "Adapt To Life events";
export const CAL_DESC =
  "Tournaments, fundraisers and key dates for Chicago Pickleball: Wheelie Big Dills, the wheelchair pickleball crew Adapt To Life funds and supports.";
// How often a calendar app should ask again. Apple reads REFRESH-INTERVAL
// (RFC 7986), Outlook reads X-PUBLISHED-TTL; Google picks its own pace.
const REFRESH = "PT12H";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH = [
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
const DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const TYPES = {
  tournament: "Tournament",
  fundraiser: "Fundraiser",
  lottery: "Lottery date",
  event: "Event",
};

const html = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const parts = (iso) => iso.split("-").map(Number);
const utc = (iso) => {
  const [y, m, d] = parts(iso);
  return new Date(Date.UTC(y, m - 1, d));
};
const iso = (date) => date.toISOString().slice(0, 10);
const addDays = (s, n) => {
  const d = utc(s);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
};
const compact = (s) => s.replace(/-/g, "");

// "Jan 13 to 19, 2027", "Aug 29 to Sep 2, 2026", "Jan 27, 2027".
export function when(e) {
  const [ay, am, ad] = parts(e.start);
  const [by, bm, bd] = parts(e.end);
  if (e.start === e.end) return `${MON[am - 1]} ${ad}, ${ay}`;
  if (ay === by && am === bm) return `${MON[am - 1]} ${ad} to ${bd}, ${ay}`;
  if (ay === by) return `${MON[am - 1]} ${ad} to ${MON[bm - 1]} ${bd}, ${by}`;
  return `${MON[am - 1]} ${ad}, ${ay} to ${MON[bm - 1]} ${bd}, ${by}`;
}

export const place = (e) =>
  [e.venue, [e.city, e.state].filter(Boolean).join(", ")].filter(Boolean).join(", ");

// Every published entry that has a date, oldest first.
export function calendarEntries(data) {
  const dated = (d) => d.published !== false && (d.starts_at || d.opens);
  return [...(data.drives || []), ...(data.dates || [])]
    .filter(dated)
    .map((d) => {
      const start = d.starts_at || d.opens;
      const end = d.ends_at || d.closes || start;
      if (!TYPES[d.type]) throw new Error(`${d.slug}: unknown type "${d.type}"`);
      if (end < start) throw new Error(`${d.slug}: ends before it starts`);
      return {
        slug: d.slug,
        name: d.name,
        type: d.type,
        start,
        end,
        venue: d.venue || "",
        address: d.address || "",
        city: d.city || "",
        state: d.state || "",
        host: d.host || "",
        host_the: d.host_article ? d.host_article + " " : "",
        host_url: d.host_url || "",
        page: d.page || "",
        cta_url: d.cta_url || "",
        link_label: d.link_label || "",
        summary: d.summary || "",
        time_note: d.time_note || "",
        result: d.result || "",
        raised: typeof d.raised === "number" && d.raised > 0 ? d.raised : 0,
        stamp: d.updated || d.added || start,
        added: d.added || start,
        sequence: d.calendar_sequence || 0,
      };
    })
    .sort((a, b) => a.start.localeCompare(b.start) || a.slug.localeCompare(b.slug));
}

export const undated = (data) => data.date_to_come || [];
const urlOf = (e) => (e.page ? SITE + e.page : e.cta_url || SITE + "/events");
// The US Open runs its own lottery; a tournament or a drive has a host.
const hostVerb = (e) => (e.type === "lottery" ? "Run by" : "Hosted by");

// ---- /events.ics -----------------------------------------------------------
// One calendar, one all day VEVENT per entry. DTEND is the day after the last
// day (RFC 5545 3.6.1: the end of an all day event is exclusive). UIDs match
// the single event files in /cal/, so someone who added one event and then
// subscribes does not see it twice in apps that match on UID.
export function icsFeed(entries) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Adapt To Life//Events Calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `NAME:${icsEsc(CAL_NAME)}`,
    `X-WR-CALNAME:${icsEsc(CAL_NAME)}`,
    `DESCRIPTION:${icsEsc(CAL_DESC)}`,
    `X-WR-CALDESC:${icsEsc(CAL_DESC)}`,
    `URL:${SITE}/events`,
    `REFRESH-INTERVAL;VALUE=DURATION:${REFRESH}`,
    `X-PUBLISHED-TTL:${REFRESH}`,
  ];
  for (const e of entries) {
    const location = [e.venue, e.address || [e.city, e.state].filter(Boolean).join(", ")]
      .filter(Boolean)
      .join(", ");
    const description = [
      e.time_note,
      e.summary,
      e.host ? `${hostVerb(e)} ${e.host_the}${e.host}.` : "",
      urlOf(e),
    ]
      .filter(Boolean)
      .join(" ");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.slug}@adapttolife.org`,
      `DTSTAMP:${compact(e.stamp)}T120000Z`,
      `DTSTART;VALUE=DATE:${compact(e.start)}`,
      `DTEND;VALUE=DATE:${compact(addDays(e.end, 1))}`,
      `SUMMARY:${icsEsc(e.name)}`,
      `LOCATION:${icsEsc(location || "Online")}`,
      `DESCRIPTION:${icsEsc(description)}`,
      `URL:${urlOf(e)}`,
      `CATEGORIES:${icsEsc(TYPES[e.type])}`,
      "TRANSP:TRANSPARENT",
      "STATUS:CONFIRMED",
      `SEQUENCE:${e.sequence}`,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

// ---- /events.xml -----------------------------------------------------------
const xml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const rfc822 = (s) => utc(s).toUTCString().replace("00:00:00", "12:00:00");
export function rssFeed(entries) {
  const newest = entries.reduce((m, e) => (e.stamp > m ? e.stamp : m), "0000-00-00");
  const items = [...entries].sort(
    (a, b) => b.added.localeCompare(a.added) || b.start.localeCompare(a.start),
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${xml(CAL_NAME)}</title>
    <link>${SITE}/events</link>
    <atom:link href="${SITE}${FEED_RSS}" rel="self" type="application/rss+xml"/>
    <description>${xml(CAL_DESC)}</description>
    <language>en-us</language>
    <lastBuildDate>${rfc822(newest)}</lastBuildDate>
${items
  .map(
    (e) => `    <item>
      <title>${xml(`${e.name}: ${when(e)}`)}</title>
      <link>${xml(urlOf(e))}</link>
      <guid isPermaLink="false">${SITE}/events#ev-${e.slug}</guid>
      <pubDate>${rfc822(e.added)}</pubDate>
      <category>${xml(TYPES[e.type])}</category>
      <description>${xml(
        [
          `${when(e)}.`,
          place(e) ? `${place(e)}.` : "",
          e.time_note,
          e.summary,
          e.host ? `${hostVerb(e)} ${e.host_the}${e.host}.` : "",
        ]
          .filter(Boolean)
          .join(" "),
      )}</description>
    </item>`,
  )
  .join("\n")}
  </channel>
</rss>
`;
}

// ---- the calendar on /events ----------------------------------------------
// Overlapping entries each keep one lane for their whole run, so a bar never
// jumps rows between days (Aug 2026: the APP tournament and the popcorn drive).
function lanes(entries) {
  const busy = [];
  const lane = new Map();
  for (const e of entries) {
    let n = 0;
    while (busy[n] && busy[n] >= e.start) n++;
    busy[n] = e.end;
    lane.set(e.slug, n);
  }
  return lane;
}

const monthKey = (s) => s.slice(0, 7);
function monthsBetween(first, last) {
  const out = [];
  let [y, m] = parts(first + "-01");
  const [ly, lm] = parts(last + "-01");
  while (y < ly || (y === ly && m <= lm)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    if (++m > 12) (m = 1), y++;
  }
  return out;
}
const monthName = (key) => `${MONTH[+key.slice(5) - 1]} ${key.slice(0, 4)}`;
const longDate = (s) => `${MONTH[parts(s)[1] - 1]} ${parts(s)[2]}`;

// One day cell. A day inside an entry is a link to that entry in the agenda;
// its bar sits in the entry's lane. Every other day is a plain number.
function dayCell(day, inMonth, entries, lane) {
  if (!inMonth) return `<td class="cal-x"></td>`;
  const on = entries.filter((e) => e.start <= day && day <= e.end);
  const n = parts(day)[2];
  if (!on.length)
    return `<td class="cal-d" data-date="${day}"><span class="cal-n">${n}</span></td>`;
  const said = on
    .map((e) =>
      e.start === e.end
        ? e.name
        : `${e.name}${day === e.start ? ", first day" : day === e.end ? ", last day" : ""}`,
    )
    .join("; ");
  const bars = on
    .map(
      (e) =>
        `<i class="cal-bar t-${e.type}${day === e.start ? " is-start" : ""}${day === e.end ? " is-end" : ""}" style="--lane:${lane.get(e.slug)}"></i>`,
    )
    .join("");
  // The link goes to the entry that starts here, or the first one under way.
  const to = on.find((e) => e.start === day) || on[0];
  return `<td class="cal-d has-ev" data-date="${day}"><a class="cal-dl" href="#ev-${to.slug}"><span class="cal-n">${n}</span><span class="cal-sr">: ${html(said)}</span></a><span class="cal-bars" aria-hidden="true">${bars}</span></td>`;
}

// A month as a table. `weeksOnly` keeps just the weeks that hold a date.
function monthTable(key, entries, lane, weeksOnly) {
  const first = utc(`${key}-01`);
  const rows = [];
  let cursor = addDays(`${key}-01`, -first.getUTCDay());
  for (let w = 0; w < 6; w++) {
    const week = [];
    for (let d = 0; d < 7; d++) week.push(addDays(cursor, d));
    cursor = addDays(cursor, 7);
    const inMonth = (day) => monthKey(day) === key;
    const any = week.some(inMonth);
    const marked = week.some(
      (day) => inMonth(day) && entries.some((e) => e.start <= day && day <= e.end),
    );
    if (weeksOnly && !marked) continue;
    rows.push(
      `            <tr${any ? "" : ' class="cal-pad" aria-hidden="true"'}>${week.map((day) => dayCell(day, inMonth(day), entries, lane)).join("")}</tr>`,
    );
  }
  const head = DAY.map(
    (d) =>
      `<th scope="col"><span aria-hidden="true">${d[0]}</span><span class="cal-sr">${d}</span></th>`,
  ).join("");
  return `          <table class="cal-grid" aria-labelledby="cal-h-${key}">
            <thead><tr>${head}</tr></thead>
            <tbody>
${rows.join("\n")}
            </tbody>
          </table>`;
}

// The date block of an agenda row: month, first day, then "to 19".
function dateBlock(e) {
  const [, am, ad] = parts(e.start);
  const [, bm, bd] = parts(e.end);
  const to =
    e.start === e.end ? "" : `<span class="cal-to">to ${am === bm ? "" : MON[bm - 1] + " "}${bd}</span>`;
  return `<p class="cal-when"><time datetime="${e.start}"><span class="cal-mo">${MON[am - 1]}</span> <b class="cal-day">${ad}</b></time> ${to}<span class="cal-sr">, ${e.start.slice(0, 4)}</span></p>`;
}

const nameLink = (e) =>
  e.page
    ? `<a href="${html(e.page)}">${html(e.name)}</a>`
    : e.cta_url
      ? `<a href="${html(e.cta_url)}" rel="noopener" target="_blank">${html(e.name)}</a>`
      : html(e.name);
const goLabel = (e) =>
  e.link_label ||
  (e.type === "fundraiser" ? "See the drive" : e.type === "tournament" ? "Read the story" : "");

export function agendaRow(e) {
  const res = [];
  if (e.result) res.push(`<span class="tag tag--win">${html(e.result)}</span>`);
  if (e.raised)
    res.push(`<span class="tag tag--good">$${e.raised.toLocaleString("en-US")} raised</span>`);
  const meta = [
    `<i class="cal-key t-${e.type}" aria-hidden="true"></i>${TYPES[e.type]}`,
    html(place(e)),
    e.host && e.host_url
      ? `${hostVerb(e)} ${e.host_the}<a href="${html(e.host_url)}" rel="noopener" target="_blank">${html(e.host)}</a>`
      : "",
  ]
    .filter(Boolean)
    .join(" &middot; ");
  return `            <li class="cal-ev" id="ev-${e.slug}" data-start="${e.start}" data-end="${e.end}" data-when="${html(when(e))}">
              ${dateBlock(e)}
              <div class="cal-what">
                <h4 class="cal-name">${nameLink(e)}</h4>
                <p class="cal-meta">${meta}</p>${e.time_note ? `\n                <p class="cal-note">${html(e.time_note)}</p>` : ""}
                <p class="cal-res">${res.join("")}</p>${e.page && goLabel(e) ? `\n                <a class="cal-go" href="${html(e.page)}">${html(goLabel(e))}<span class="cal-sr">: ${html(e.name)}</span></a>` : ""}
              </div>
            </li>`;
}

function legend(entries) {
  const seen = Object.keys(TYPES).filter((t) => entries.some((e) => e.type === t));
  return `          <ul class="cal-legend" aria-label="What the bars mean">${seen.map((t) => `<li><i class="cal-key t-${t}" aria-hidden="true"></i>${TYPES[t]}</li>`).join("")}</ul>`;
}

function monthBlock(key, entries, lane, layout, key_) {
  const mine = entries.filter((e) => monthKey(e.start) === key);
  const touching = entries.filter((e) => monthKey(e.start) <= key && key <= monthKey(e.end));
  const list = mine.length
    ? `          <ol class="cal-list">\n${mine.map(agendaRow).join("\n")}\n          </ol>`
    : touching.length
      ? `          <p class="cal-none">${touching.map((e) => `<a href="#ev-${e.slug}">${html(e.name)}</a> runs through ${longDate(e.end)}.`).join(" ")}</p>`
      : `          <p class="cal-none">Nothing on the calendar this month.</p>`;
  return `      <li class="cal-month" id="cal-${key}" data-month="${key}"${touching.length ? "" : " data-empty"}>
        <h3 class="cal-mh" id="cal-h-${key}" tabindex="-1">${monthName(key)}</h3>
        <div class="cal-cols">
          <div class="cal-gridwrap">
${monthTable(key, touching, lane, layout === "weeks")}${key_ ? "\n" + key_ : ""}
          </div>
          <div class="cal-side">
${list}
          </div>
        </div>
      </li>`;
}

function subscribe() {
  const webcal = `webcal://${SITE.replace(/^https:\/\//, "")}${FEED_ICS}`;
  const google = `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`;
  return `      <section class="cal-sub" id="calSub" aria-labelledby="calSubTitle">
        <h3 class="cal-sub-h" id="calSubTitle">Put these dates in your own calendar</h3>
        <p class="cal-sub-p">Subscribe once. New dates and changes show up in your calendar on their own.</p>
        <p class="cal-sub-btns">
          <a class="cal-btn" href="${webcal}">${logo("apple", "cal-ico")}Add to Apple Calendar</a>
          <a class="cal-btn" href="${html(google)}" target="_blank" rel="noopener">${logo("googlecalendar", "cal-ico")}Add to Google Calendar</a>
        </p>
        <div class="cal-copy">
          <label for="calFeed">Calendar link, for Outlook and other apps</label>
          <div class="cal-copy-row">
            <input id="calFeed" type="text" readonly value="${SITE}${FEED_ICS}">
            <button type="button" class="cal-copy-btn" id="calCopy" hidden>Copy</button>
          </div>
          <p class="cal-copy-msg" id="calCopyMsg" role="status" aria-live="polite"></p>
        </div>
        <p class="cal-rss">Or follow in a feed reader with <a href="${FEED_RSS}">RSS</a>.</p>
      </section>`;
}

function toCome(items) {
  if (!items.length) return "";
  return `      <section class="cal-tbd" aria-labelledby="calTbdTitle">
        <h3 class="cal-mh" id="calTbdTitle">Coming, date to come</h3>
        <ul class="cal-list">
${items
  .map(
    (d) => `          <li class="cal-ev cal-ev--tbd">
            <p class="cal-when"><span class="cal-mo">Date</span> <span class="cal-tbc">to come</span></p>
            <div class="cal-what">
              <h4 class="cal-name"><a href="${html(d.page)}">${html(d.name)}</a></h4>
              <p class="cal-meta"><i class="cal-key t-${d.type}" aria-hidden="true"></i>${TYPES[d.type]}</p>
              <p class="cal-note">${html(d.summary)}</p>
            </div>
          </li>`,
  )
  .join("\n")}
        </ul>
      </section>`;
}

// The whole calendar block. layout "grid": every month from the first date to
// the last, one on screen at a time once the script runs (a pager). layout
// "weeks": only the months that hold a date, each showing just its marked
// weeks, all on one scroll.
export function calendarHtml(data, layout = "grid") {
  const entries = calendarEntries(data);
  const lane = lanes(entries);
  const first = monthKey(entries[0].start);
  const last = monthKey(entries.reduce((m, e) => (e.end > m ? e.end : m), entries[0].end));
  const all = monthsBetween(first, last);
  const held = all.filter((k) => entries.some((e) => monthKey(e.start) <= k && k <= monthKey(e.end)));
  const months = layout === "weeks" ? held : all;
  const pager =
    layout === "grid"
      ? `      <p class="cal-pager">
        <button type="button" class="cal-nav" id="calPrev" aria-label="Previous month">${icon("back", "bold", "cal-ico")}</button>
        <button type="button" class="cal-nav" id="calNext" aria-label="Next month">${icon("arrow", "bold", "cal-ico")}</button>
      </p>
      <p class="cal-sr" id="calSay" role="status" aria-live="polite"></p>`
      : `      <nav class="cal-jump" aria-label="Months on the calendar">
        <ul>${held.map((k) => `<li><a href="#cal-${k}" data-month="${k}">${MON[+k.slice(5) - 1]} ${k.slice(0, 4)}</a></li>`).join("")}</ul>
      </nav>`;
  return `    <div class="cal" id="cal" data-layout="${layout}">
      <div class="cal-head">
        <h2 class="serif cal-title" id="calTitle">Calendar</h2>
        <a class="cal-sublink" href="#calSub">${icon("event", "bold", "cal-ico")}Add to your calendar</a>
        <p class="cal-intro">Tournaments, fundraisers and key dates for Chicago Pickleball: Wheelie Big Dills, the crew Adapt To Life funds and supports.</p>
      </div>
      <dl class="cal-now" id="calNow">
        <div><dt>This week</dt><dd id="calWeek"></dd></div>
        <div><dt id="calNextLabel">Next up</dt><dd id="calNextUp"></dd></div>
      </dl>
      <div class="cal-body">
${pager}
      <ol class="cal-months">
${months.map((k) => monthBlock(k, entries, lane, layout, layout === "grid" ? legend(entries) : "")).join("\n")}
      </ol>
      <p class="cal-pastnote" id="calPastNote" hidden>Earlier dates are in <a href="#evPastSection">the record below</a>.</p>
      </div>
      <div class="cal-foot">
${subscribe()}
${toCome(undated(data))}
      </div>
      <p class="cal-play">Looking for a place to play? Find adaptive programs near you on <a href="https://adaptivesportsnearme.com" target="_blank" rel="noopener">Adaptive Sports Near Me</a>.</p>
    </div>`;
}

export const feedLinks = () =>
  `<link rel="alternate" type="text/calendar" title="${CAL_NAME} (calendar feed)" href="${SITE}${FEED_ICS}">
<link rel="alternate" type="application/rss+xml" title="${CAL_NAME}" href="${SITE}${FEED_RSS}">`;
