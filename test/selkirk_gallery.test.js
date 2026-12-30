import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
const require_fs = () => ({ readdirSync, statSync });
import {
  FEATURED_SAMPLE,
  SERIES,
  EVENTS_AND_COMMUNITY,
  UPCOMING_QUEUE,
} from "../data/selkirk-gallery.mjs";
import { renderSelkirkGallery } from "../scripts/build-selkirk.mjs";
import { selkirkStageSection } from "../scripts/lib/selkirk-stage.mjs";

const url = (f) => new URL("../" + f, import.meta.url);
const read = (f) => readFileSync(url(f), "utf8");

test("public/selkirk.html is up to date with data/selkirk-gallery.mjs", () => {
  const page = read("public/selkirk.html");
  assert.equal(page, renderSelkirkGallery(), "Run `npm run selkirk`");
});

test("/selkirk-proposal tells one story: title, who we are, Juan's H01, what we built, giving, the Six, the ask (Alec, Dec 29 2026)", () => {
  const proposal = read("public/selkirk-proposal.html");
  assert.match(proposal, /href="\/css\/selkirk-stage\.css\?v=[0-9a-f]+"/, "loads shared selkirk-stage.css");
  assert.match(proposal, /src="\/js\/selkirk-stage\.js\?v=[0-9a-f]+"/, "loads shared selkirk-stage.js");
  assert.ok(
    proposal.includes('{"imports":{"three":"/js/vendor/three-0.170.0/three.module.min.js"}}'),
    "maps vendored three.js",
  );
  assert.ok(
    proposal.includes(selkirkStageSection({ scrollHref: "#skStart" })),
    "embeds the shared court hero, its cue pointing at the intro",
  );
  assert.ok(!proposal.includes(".sk-stage{"), "uses shared /css/selkirk-stage.css");
  const stage = proposal.indexOf('class="sk-stage"');
  const watch = proposal.indexOf('id="watch"');
  const hero = proposal.indexOf('id="skStart"');
  const record = proposal.indexOf('id="record"');
  assert.ok(stage > 0 && stage < hero && hero < watch && watch < record, "title sequence, the intro, then the lesson as its proof");
  const watchSection = proposal.slice(watch, record);
  assert.ok(watchSection.includes(FEATURED_SAMPLE.video), "H01 plays right after the intro");
  assert.ok(watchSection.includes('preload="metadata"'), "H01 poster and length load at once");
  assert.equal(proposal.split(FEATURED_SAMPLE.video).length - 1, 2, "H01 appears at the top and in the library only");
  const order = ["record", "together", "coach", "library", "stories", "clubs", "next", "reach", "grow", "six", "tiers", "terms", "ask"]
    .map((id) => proposal.indexOf(`id="${id}"`));
  assert.ok(order.every((n, i) => n > watch && (i === 0 || n > order[i - 1])), "one arc, in order");
  // Each claim once, then referenced (Alec, Dec 29 2026, 10:13 PM).
  for (const id of ["founding", "both", "where"]) assert.ok(!proposal.includes(`id="${id}"`), `#${id} repeated other sections`);
  const text = proposal.replace(/<!--[\s\S]*?-->/g, "").replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ");
  assert.ok(!/thirty-five/i.test(text), "35, never thirty-five");
  assert.equal((text.match(/Join us as a Founding Partner\./g) || []).length, 1, "the ask states it once");
  assert.equal((text.match(/five full teams/gi) || []).length, 1, "Juan's APP Tour division, once");
  assert.equal((text.match(/unpaid volunteer/gi) || []).length, 1, "volunteers, once");
  assert.ok(!proposal.includes("Browse the video gallery") && !proposal.includes("Read our proposal"), "one CTA: See the invitation");
});

test("/selkirk opens with one door to the whole proposal, then the lessons", () => {
  const page = read("public/selkirk.html");
  assert.ok(!page.includes('class="sk-stage"'), "the title sequence plays once, on the proposal");
  const door = page.indexOf('href="/selkirk-proposal"');
  assert.ok(door > 0 && door < page.indexOf('id="lessons"'), "Read our proposal is the first thing on the page");
  assert.ok(page.includes("Read our proposal"));
  assert.ok(page.indexOf('id="lessons"') < page.indexOf('id="play-together"'), "the library follows");
  assert.ok(page.includes("Narrated by Juan Ortiz"));
  assert.ok(page.includes(FEATURED_SAMPLE.video), "includes featured H01 video");
});

test("every lesson, court clip, and reel asset in data/selkirk-gallery.mjs exists on disk", () => {
  const total = SERIES.reduce((n, s) => n + s.lessons.length, 0);
  assert.equal(total, 35, "35 real lessons across 3 series");
  assert.ok(existsSync(url("public" + FEATURED_SAMPLE.video)), FEATURED_SAMPLE.video);
  assert.ok(existsSync(url("public" + FEATURED_SAMPLE.poster)), FEATURED_SAMPLE.poster);
  for (const s of SERIES) {
    for (const l of s.lessons) {
      assert.ok(existsSync(url("public" + l.video)), `${l.code} video missing: ${l.video}`);
      assert.ok(existsSync(url("public" + l.poster)), `${l.code} poster missing: ${l.poster}`);
    }
  }
  for (const c of EVENTS_AND_COMMUNITY.clips) {
    assert.ok(existsSync(url("public" + c.video)), c.video);
    assert.ok(existsSync(url("public" + c.poster)), c.poster);
  }
  for (const r of EVENTS_AND_COMMUNITY.reels) {
    assert.ok(existsSync(url("public" + r.poster)), r.poster);
  }
  assert.ok(UPCOMING_QUEUE.items.length >= 3, "upcoming queue lists real upcoming work");
});

test("/selkirk-proposal preserves the Founding Partner proposal and links to /selkirk", () => {
  const page = read("public/selkirk-proposal.html");
  assert.ok(page.includes('content="noindex, nofollow"'), "proposal stays unlisted");
  assert.ok(page.includes('content="https://adapttolife.org/selkirk-proposal"'));
  assert.ok(page.includes('href="#tiers"'), "See the invitation goes to the tiers");
  assert.ok(!/bread (&amp;|and) butter|bread-and-butter/i.test(page));
});

test("/selkirk-proposal says where the money goes, with figures from campaigns.json only", () => {
  const page = read("public/selkirk-proposal.html");
  const at = (w) => page.indexOf(w);
  assert.ok(at('id="reach"') < at('id="grow"') && at('id="grow"') < at('id="six"') && at('id="six"') < at('id="tiers"'), "after what we built, before the Six and the tiers");
  const grow = page.slice(at('id="grow"'), at('id="six"'));
  assert.ok(grow.includes("The more we grow, the more we give."));
  const { campaigns } = JSON.parse(read("public/data/campaigns.json"));
  const wbd = campaigns.find((c) => c.slug === "wheelie-big-dills");
  const money = (n) => "$" + n.toLocaleString("en-US");
  assert.ok(grow.includes(money(wbd.goal)), "the goal");
  for (const part of wbd.parts) assert.ok(grow.includes(money(part.goal)), `${part.label} amount`);
  for (const [k, v] of Object.entries({ "$10,000": "library", "$15,480": "Train to Compete" }))
    assert.ok(page.slice(at('id="tiers"'), at('id="terms"')).includes(k), `${v} matches the tiers`);
  // Alec, Dec 29 2026: no placeholders left, and no "100%" or percentage claim.
  assert.ok(!grow.includes("To confirm") && !grow.includes("sk-tbd"), "no placeholders");
  assert.ok(!/\d\s*%|percent/i.test(grow.replace(/<[^>]+>/g, " ")), "no percentage claims");
  assert.ok(grow.includes("Today, everyone here serves as an unpaid volunteer."), "the site's own volunteer line, in the present (docs/CONTENT.md)");
  assert.ok(!/when (their|his|her) names? (are|is) drawn|when (their|his|her) names? comes? up/i.test(grow), "the US Open is a lottery: if, never when");
  assert.ok(!/sport (wheel)?chairs?, tires/i.test(grow), "a gift never buys a chair (docs/CONTENT.md)");
  assert.ok(grow.includes("Partner support goes to the Hustle &amp; Heart Fund, and we pay clubs and vendors directly or reimburse approved expenses."), "the site's own partner support line");
  assert.ok(grow.includes("The more we raise, the more equipment we can buy"), "past the goal: more of the same");
  // Julia and Alec, Dec 29 2026: How giving grows answers where Selkirk's money goes, first.
  const where = grow.indexOf("Where Selkirk&rsquo;s money goes");
  assert.ok(where > 0 && where < grow.indexOf("Where the year&rsquo;s goal goes"), "where the money goes, before the goal's split");
  assert.ok(!/[\u2013\u2014]/.test(grow.replace(/<!--[\s\S]*?-->/g, "")), "no dashes in the copy");
});

test("the Selkirk pages are unlisted: open by link, never linked, listed or indexed (Alec, Dec 29 2026)", () => {
  const { readdirSync, statSync } = require_fs();
  const pages = [];
  (function walk(d) {
    for (const f of readdirSync(new URL("../" + d, import.meta.url))) {
      const p = d + "/" + f;
      if (statSync(new URL("../" + p, import.meta.url)).isDirectory()) walk(p);
      else if (f.endsWith(".html")) pages.push(p);
    }
  })("public");
  const selkirk = (p) => /^public\/selkirk(-proposal)?\.html$|^public\/selkirk\//.test(p);
  for (const p of pages.filter(selkirk)) {
    assert.match(read(p), /<meta name="robots" content="noindex, nofollow">/, `${p} is noindex`);
  }
  for (const p of pages.filter((p) => !selkirk(p))) {
    assert.ok(!/href="(https:\/\/adapttolife\.org)?\/selkirk/.test(read(p)), `${p} links into the Selkirk pages`);
  }
  for (const f of ["public/sitemap.xml", "public/llms.txt"])
    assert.ok(!/adapttolife\.org\/selkirk/.test(read(f)), `${f} lists a Selkirk page`);
  const band = read("public/events.html").match(/<aside class="brand-band"[\s\S]*?<\/aside>/)[0];
  assert.ok(!/selkirk/i.test(band), "Selkirk is not shown as a partner in the brand band");
});

test("the Selkirk Six sells the road, never a seat or a price per athlete (Alec, Dec 29 2026)", () => {
  const page = read("public/selkirk-proposal.html");
  const at = page.indexOf('id="six"');
  assert.ok(at > page.indexOf('id="grow"') && at < page.indexOf('id="tiers"'), "right after How giving grows, before the tiers");
  const six = page.slice(at, page.indexOf("</section>", at));
  const road = JSON.parse(read("public/data/campaigns.json"))
    .campaigns.find((c) => c.slug === "wheelie-big-dills").parts.find((p) => p.key === "send-6");
  assert.ok(six.includes(`$${road.goal.toLocaleString("en-US")}`), "the road's own goal");
  assert.ok(six.includes(`About ${road.math[0].qty} tournament trips`), "the road's own trips");
  const amounts = six.match(/\$[\d,]+/g) || [];
  assert.deepEqual([...new Set(amounts)], ["$21,000"], "no other figure, so no price per athlete");
  assert.ok(six.includes("whose names come up in the lottery"), "the US Open is a lottery");
  assert.ok(six.includes('href="#tiers"'), "leads into the Founding Partner invitation");
  for (const re of [/seat/i, /\bspots?\b/i, /guarantee/i, /\bwhen their names?\b/i, /flight/i, /chair/i, /%/, /\u2014|\u2013/, /whole crew/i, /every stop/i, /own channels/i, /six of our athletes/i])
    assert.ok(!re.test(six.replace(/<!--[\s\S]*?-->/g, "")), `the Selkirk Six avoids ${re}`);
});
