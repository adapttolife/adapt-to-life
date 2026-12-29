import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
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

test("/selkirk opens on the Center Court hero; /selkirk-proposal keeps its 3D closing", () => {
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
    !proposal.includes('class="sk-stage"'),
    "/selkirk-proposal opens on Juan's lesson, not the title sequence (its closing court keeps the 3D script)",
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

test("/selkirk-proposal puts Juan's H01 voiceover lesson front and center", () => {
  const page = read("public/selkirk-proposal.html");
  const hero = page.slice(page.indexOf('id="skStart"'), page.indexOf('id="record"'));
  assert.ok(hero.includes('class="sk-feature sk-hero-video"'), "the lesson sits in the hero");
  assert.ok(hero.includes(FEATURED_SAMPLE.video) && hero.includes(FEATURED_SAMPLE.poster), "it is Juan's cut");
  assert.match(hero, /<video controls playsinline preload="metadata"/, "native controls, sound on tap, poster at once");
  assert.ok(page.includes(`<link rel="preload" as="image" href="${FEATURED_SAMPLE.poster}"`), "poster preloaded for LCP");
  const together = page.slice(page.indexOf('id="together"'), page.indexOf('id="coach"'));
  assert.ok(!together.includes(FEATURED_SAMPLE.video), "no second copy of the lesson further down");
});
