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

test("/selkirk and /selkirk-proposal share the animated Center Court hero component", () => {
  const gallery = read("public/selkirk.html");
  const proposal = read("public/selkirk-proposal.html");

  for (const [name, page] of [
    ["/selkirk", gallery],
    ["/selkirk-proposal", proposal],
  ]) {
    assert.match(page, /href="\/css\/selkirk-stage\.css\?v=[0-9a-f]+"/, `${name} loads shared selkirk-stage.css`);
    assert.match(page, /src="\/js\/selkirk-stage\.js\?v=[0-9a-f]+"/, `${name} loads shared selkirk-stage.js`);
    assert.ok(
      page.includes('{"imports":{"three":"/js/vendor/three-0.170.0/three.module.min.js"}}'),
      `${name} maps vendored three.js`,
    );
  }

  assert.ok(
    gallery.includes(selkirkStageSection({ scrollHref: "#skgStart" })),
    "/selkirk embeds the shared court hero targeting #skgStart",
  );
  assert.ok(
    proposal.includes(selkirkStageSection({ scrollHref: "#skStart" })),
    "/selkirk-proposal embeds the exact same shared court hero targeting #skStart",
  );
  assert.ok(
    gallery.indexOf('class="sk-stage"') < gallery.indexOf('id="skgStart"'),
    "court hero opens above the gallery header",
  );
  assert.ok(
    !proposal.includes(".sk-stage{"),
    "/selkirk-proposal uses shared /css/selkirk-stage.css rather than inline .sk-stage rules",
  );
});

test("/selkirk leads with the partnership proposal link and Juan-voiced H01 sample", () => {
  const page = read("public/selkirk.html");
  assert.ok(page.includes('href="/selkirk-proposal"'), "links to /selkirk-proposal");
  assert.ok(page.includes("Looking for the partnership proposal?"));
  assert.ok(page.includes("Narrated by Juan Ortiz"));
  assert.ok(page.includes(FEATURED_SAMPLE.video), "includes featured H01 video");
  assert.ok(page.includes(FEATURED_SAMPLE.poster), "includes featured H01 poster");
  assert.ok(
    page.indexOf('href="/selkirk-proposal"') < page.indexOf('id="play-together"'),
    "proposal link sits above the gallery shelves",
  );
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
  assert.ok(page.includes('href="/selkirk"'), "links back to /selkirk video gallery");
  assert.ok(page.indexOf("Join us as a Founding Partner.") > 0);
  assert.ok(
    page.indexOf("Join us as a Founding Partner.") < page.indexOf('id="library"'),
    "Founding Partner leads before the lesson library",
  );
  assert.ok(!/bread (&amp;|and) butter|bread-and-butter/i.test(page));
});

test("/selkirk-proposal says where the money goes, with figures from campaigns.json only", () => {
  const page = read("public/selkirk-proposal.html");
  const at = (w) => page.indexOf(w);
  assert.ok(at('id="tiers"') < at('id="grow"') && at('id="grow"') < at('id="where"'), "between the tiers and the money wall");
  const grow = page.slice(at('id="grow"'), at('id="where"'));
  assert.ok(grow.includes("The more we grow, the more we give."));
  const { campaigns } = JSON.parse(read("public/data/campaigns.json"));
  const wbd = campaigns.find((c) => c.slug === "wheelie-big-dills");
  const money = (n) => "$" + n.toLocaleString("en-US");
  assert.ok(grow.includes(money(wbd.goal)), "the goal");
  for (const part of wbd.parts) assert.ok(grow.includes(money(part.goal)), `${part.label} amount`);
  for (const [k, v] of Object.entries({ "$10,000": "library", "$15,480": "Train to Compete" }))
    assert.ok(page.slice(at('id="tiers"'), at('id="grow"')).includes(k), `${v} matches the tiers`);
  // Alec, Dec 29 2026: no placeholders left, and no "100%" or percentage claim.
  assert.ok(!grow.includes("To confirm") && !grow.includes("sk-tbd"), "no placeholders");
  assert.ok(!/\d\s*%|percent/i.test(grow.replace(/<[^>]+>/g, " ")), "no percentage claims");
  assert.ok(grow.includes("Today, everyone here serves as an unpaid volunteer."), "the site's own volunteer line, in the present (docs/CONTENT.md)");
  assert.ok(!/when (their|his|her) names? (are|is) drawn|when (their|his|her) names? comes? up/i.test(grow), "the US Open is a lottery: if, never when");
  assert.ok(!/sport (wheel)?chairs?, tires/i.test(grow), "a gift never buys a chair (docs/CONTENT.md)");
  assert.ok(grow.includes("Partner support goes to the Hustle &amp; Heart Fund, and we pay clubs and vendors directly or reimburse approved expenses."), "the site's own partner support line");
  assert.ok(grow.includes("The more we raise, the more equipment we can buy"), "past the goal: more of the same");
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
