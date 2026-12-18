// The /events calendar and its two feeds all come from campaigns.json through
// scripts/lib/events-calendar.mjs. These checks keep the feed a calendar app
// can subscribe to (RFC 5545), keep the page readable without JavaScript, and
// keep the owner's rules: facts only, nothing undated on a day, no practice
// schedule, and the US Open lottery never promised.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  calendarEntries,
  calendarHtml,
  icsFeed,
  rssFeed,
  TYPES,
} from "../scripts/lib/events-calendar.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (f) => readFileSync(new URL("../public/" + f, import.meta.url), "utf8");
const data = JSON.parse(read("data/campaigns.json"));
const entries = calendarEntries(data);
const ics = read("events.ics");
const page = read("events.html");
const cal = page.slice(
  page.indexOf("<!-- events:cal -->"),
  page.indexOf("<!-- /events:cal -->"),
);

// Unfold (RFC 5545 3.1) and split into VEVENT property maps.
function parse(text) {
  const lines = text
    .replace(/\r\n[ \t]/g, "")
    .split("\r\n")
    .filter(Boolean);
  const events = [];
  const head = {};
  let cur = null;
  for (const l of lines) {
    const i = l.indexOf(":");
    const [name, value] = [l.slice(0, i), l.slice(i + 1)];
    if (l === "BEGIN:VEVENT") cur = {};
    else if (l === "END:VEVENT") (events.push(cur), (cur = null));
    else if (cur) cur[name] = value;
    else head[name] = value;
  }
  return { head, events, lines };
}

test("the page and both feeds are what the build writes", () => {
  execFileSync(process.execPath, ["scripts/build-events.mjs", "--check"], {
    cwd: root,
    stdio: "pipe",
  });
  assert.equal(ics, icsFeed(entries));
  assert.equal(read("events.xml"), rssFeed(entries));
});

test("/events.ics is a calendar an app can subscribe to", () => {
  assert.ok(!/[^\r]\n/.test(ics) && ics.endsWith("\r\n"), "CRLF on every line");
  for (const l of ics.split("\r\n"))
    assert.ok(Buffer.byteLength(l, "utf8") <= 75, `folded at 75 octets: ${l}`);
  const { head, events, lines } = parse(ics);
  assert.equal(lines[0], "BEGIN:VCALENDAR");
  assert.equal(lines.at(-1), "END:VCALENDAR");
  assert.equal(head.VERSION, "2.0");
  assert.ok(head.PRODID, "PRODID");
  assert.equal(head["X-WR-CALNAME"], "Adapt To Life events");
  assert.match(head["REFRESH-INTERVAL;VALUE=DURATION"], /^PT\d+H$/);
  assert.match(head["X-PUBLISHED-TTL"], /^PT\d+H$/);
  assert.equal(events.length, entries.length, "one VEVENT per dated entry");
  const uids = new Set();
  for (const [i, v] of events.entries()) {
    const e = entries[i];
    assert.equal(v.UID, `${e.slug}@adapttolife.org`, "a stable UID from the slug");
    uids.add(v.UID);
    assert.match(v.DTSTAMP, /^\d{8}T\d{6}Z$/);
    assert.equal(v["DTSTART;VALUE=DATE"], e.start.replace(/-/g, ""));
    // All day, and the end is the day AFTER the last day.
    const end = new Date(e.end + "T00:00:00Z");
    end.setUTCDate(end.getUTCDate() + 1);
    assert.equal(
      v["DTEND;VALUE=DATE"],
      end.toISOString().slice(0, 10).replace(/-/g, ""),
      `${e.slug}: exclusive DTEND`,
    );
    for (const p of ["SUMMARY", "DESCRIPTION", "URL", "LOCATION"])
      assert.ok(v[p], `${e.slug}: ${p}`);
    assert.match(v.URL, /^https:\/\/(adapttolife\.org|[a-z.]+)\//);
  }
  assert.equal(uids.size, events.length, "UIDs are unique");
});

test("the feed does not depend on the clock", () => {
  assert.equal(icsFeed(calendarEntries(data)), icsFeed(calendarEntries(data)));
  assert.ok(
    !/DTSTAMP:(?!\d{8}T120000Z)/.test(ics),
    "DTSTAMP comes from the entry, not from now",
  );
});

test("the lottery dates are the ones on /us-open-2027, and promise nothing", () => {
  const src = read("us-open-2027.html");
  const lot = entries.find((e) => e.slug === "us-open-2027-lottery");
  assert.deepEqual([lot.start, lot.end], ["2027-01-13", "2027-01-19"]);
  assert.ok(src.includes("midnight ET on January 19") && src.includes("10 a.m. ET"));
  assert.ok(src.includes("notifications are sent January 27"));
  assert.equal(
    entries.find((e) => e.slug === "us-open-2027-lottery-notifications").start,
    "2027-01-27",
  );
  const open = entries.find((e) => e.slug === "us-open-2027");
  assert.deepEqual([open.start, open.end], ["2027-04-16", "2027-04-24"]);
  assert.ok(
    src.includes('"startDate": "2027-04-16"') &&
      src.includes('"endDate": "2027-04-24"'),
  );
  for (const d of data.dates)
    assert.ok(!d.relationship, `${d.slug}: nothing says the crew plays it`);
  assert.match(lot.summary, /never guaranteed/);
});

test("every dated entry is on the calendar; nothing undated is on a day", () => {
  for (const e of entries) {
    assert.ok(TYPES[e.type], `${e.slug}: type`);
    assert.ok(cal.includes(`id="ev-${e.slug}"`), `${e.slug} has an agenda row`);
    assert.ok(cal.includes(`href="#ev-${e.slug}"`), `${e.slug} is marked on a day`);
    assert.ok(
      cal.includes(`data-date="${e.start}"`),
      `${e.slug}: its first day is in a grid`,
    );
  }
  for (const d of data.date_to_come) {
    assert.ok(!d.starts_at && !d.opens, `${d.slug} has no date`);
    assert.ok(cal.includes(d.name), `${d.slug} is listed as coming`);
    assert.ok(
      !cal.includes(`id="ev-${d.slug}"`) && !ics.includes(d.slug + "@"),
      `${d.slug} is on no day and in no feed`,
    );
  }
  assert.ok(cal.includes("Coming, date to come"));
});

test("the calendar reads without JavaScript and is real structure", () => {
  {
    const layout = "grid";
    const html = calendarHtml(data);
    assert.ok(!/<script/.test(html), "the generated block carries no script");
    const tables =
      html.match(/<table class="cal-grid" aria-labelledby="cal-h-\d{4}-\d{2}">/g) || [];
    assert.ok(tables.length >= 1, `${layout}: month tables`);
    assert.equal(
      (html.match(/<th scope="col">/g) || []).length,
      tables.length * 7,
      "seven labelled columns each",
    );
    for (const day of ["Sunday", "Saturday"])
      assert.ok(html.includes(`<span class="cal-sr">${day}</span>`));
    // A marked day says what is on it, in words.
    assert.match(
      html,
      /<span class="cal-sr">: 2027 US Open Player Lottery, first day<\/span>/,
    );
    assert.ok(!/style="[^"]*(?:#[0-9a-f]{3,6}|rgb)/i.test(html), "no inline colors");
  }
  // Two entries on the same days keep separate lanes (Aug 6 to 9, 2026).
  const aug6 = calendarHtml(data, "grid").match(
    /data-date="2026-08-06">[\s\S]*?<\/td>/,
  )[0];
  assert.deepEqual([...aug6.matchAll(/--lane:(\d)/g)].map((m) => m[1]).sort(), [
    "0",
    "1",
  ]);
});

test("subscribe buttons point at the feed, and the head announces both feeds", () => {
  assert.ok(
    cal.includes('href="webcal://adapttolife.org/events.ics"'),
    "Apple: webcal",
  );
  assert.ok(
    cal.includes(
      'href="https://calendar.google.com/calendar/render?cid=webcal%3A%2F%2Fadapttolife.org%2Fevents.ics"',
    ),
    "Google: subscribe by URL",
  );
  assert.ok(
    cal.includes('value="https://adapttolife.org/events.ics"'),
    "a link to copy",
  );
  const head = page.slice(0, page.indexOf("</head>"));
  assert.ok(
    head.includes('<link rel="alternate" type="text/calendar"') &&
      head.includes('href="https://adapttolife.org/events.ics"'),
  );
  assert.ok(
    head.includes('<link rel="alternate" type="application/rss+xml"') &&
      head.includes('href="https://adapttolife.org/events.xml"'),
  );
  // Generated pages copy this head up to attribution.js; the feed links must stay below it.
  assert.ok(head.indexOf("events:feeds") > head.indexOf("/js/attribution.js"));
});

test("the feeds are served as a calendar and as RSS", () => {
  const h = read("_headers");
  assert.match(h, /\n\/events\.ics\n  Content-Type: text\/calendar; charset=utf-8\n/);
  assert.match(
    h,
    /\n\/events\.xml\n  Content-Type: application\/rss\+xml; charset=utf-8\n/,
  );
});

test("/events.xml is well formed RSS with one item per entry", () => {
  const x = read("events.xml");
  assert.ok(x.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"'));
  assert.equal((x.match(/<item>/g) || []).length, entries.length);
  assert.equal((x.match(/<item>/g) || []).length, (x.match(/<\/item>/g) || []).length);
  assert.ok(!/&(?!amp;|lt;|gt;)/.test(x), "every ampersand is escaped");
  for (const d of x.matchAll(/<pubDate>([^<]+)<\/pubDate>/g))
    assert.ok(!Number.isNaN(Date.parse(d[1])), `pubDate parses: ${d[1]}`);
});

test("the calendar keeps the copy rules", () => {
  const text = (cal + ics + read("events.xml")).replace(/<[^>]+>/g, " ");
  assert.ok(
    !/[\u2013\u2014]/.test(cal + ics + read("events.xml")),
    "no en or em dashes",
  );
  assert.ok(!/glasa|great lakes/i.test(text), "GLASA never appears");
  assert.ok(!/home court/i.test(text), "Open Court clubs, never a home court");
  assert.ok(
    !/\b(our|ATL's) (tournament|sessions|crew|program)\b/i.test(text),
    "funds and supports, never runs",
  );
  // No practice schedule: athletes looking for a place to play are sent to the directory.
  assert.ok(
    !/\b(every|each) (mon|tues|wednes|thurs|fri|satur|sun)day\b|\b(mon|tues|wednes|thurs|fri|satur|sun)days\b/i.test(
      text,
    ),
    "no weekly session days",
  );
  assert.ok(
    cal.includes('href="https://adaptivesportsnearme.com"'),
    "athletes are pointed to Adaptive Sports Near Me",
  );
  assert.ok(
    cal.indexOf("Chicago Pickleball: Wheelie Big Dills") > -1,
    "the crew's full name at first mention",
  );
});
