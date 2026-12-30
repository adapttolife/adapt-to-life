import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { stamp } from "../scripts/build-module.mjs";
import { PRICES, renderMoneyWall } from "../scripts/lib/money-wall.mjs";

const url = (f) => new URL("../" + f, import.meta.url);
const read = (f) => readFileSync(url(f), "utf8");
const wall = renderMoneyWall({ id: "where", title: "Where your money goes." });

test("the money wall: equipment, training, travel, gear, then the Classic", () => {
  const at = [
    "</svg>Equipment<",
    "</svg>Training<",
    "</svg>Travel<",
    ">Give gear, too.<",
    ">The Chicago Classic<",
  ].map((w) => wall.indexOf(w));
  assert.ok(
    at.every((i, k) => i > 0 && (k === 0 || i > at[k - 1])),
    String(at),
  );
});

test("its amounts are the ones on /donate, /numbers and /sport-wheelchair-cost", () => {
  const donate = read("public/donate.html");
  const list = donate.slice(donate.indexOf('id="impact"'));
  for (const k of ["dropIn", "membership", "trip", "usOpen"])
    assert.ok(list.includes(`<b>${PRICES[k]}<small>`), PRICES[k]);
  for (const f of ["numbers", "sport-wheelchair-cost"])
    assert.ok(read(`public/${f}.html`).includes(PRICES.chair), f);
  for (const p of Object.values(PRICES))
    assert.equal(wall.split(p).length, 2, `${p} once`);
});

test("short lines, no plain lists, and every clip and photo exists", () => {
  for (const [, line] of wall.matchAll(/<p class="mw-(?:what|line)">(.*?)<\/p>/g))
    assert.ok(line.replace(/<[^>]+>/g, "").length <= 90, line);
  for (const [, f] of wall.matchAll(/(?:src|poster)="(\/[^"]+)"/g))
    assert.ok(existsSync(url("public" + f)), f);
  assert.ok(!/controls/.test(wall), "no play or pause buttons");
});

test("the pages that carry it are stamped", () => {
  for (const f of ["donate", "selkirk-proposal", "sponsorship"]) {
    const page = read(`public/${f}.html`);
    assert.ok(page.includes("<!-- money-wall "), f);
    assert.ok(page.includes("/js/clips.js"), `${f} loads the clips`);
    assert.equal(stamp(page).html, page, `${f}: run \`npm run module\``);
  }
});

test("who it reaches: the same section on each page, never tied to a gift", () => {
  const sections = ["donate", "selkirk-proposal", "sponsorship"].map((f) => {
    const [, html] =
      read(`public/${f}.html`).match(/(<section[^>]*id="along"[\s\S]*?<\/section>)/) ||
      [];
    assert.ok(html, f);
    return html.replace(/ data-part="\d+"/, "").replace(/\n\s+/g, "\n");
  });
  const [reach] = sections;
  assert.equal(new Set(sections).size, 1, "every page says the same");
  for (const n of [
    "Chicago Park District",
    "Wisconsin Adaptive Sports Association",
    "Lincolnway Special Recreation Association",
    "Cincinnati",
    "Minnesota and Michigan",
  ])
    assert.ok(reach.includes(n), n);
  const words = reach.replace(/<[^>]+>/g, " ");
  assert.ok(
    !/\$|gift|donat|biggest|partner/i.test(words),
    "no money, partner or biggest claim",
  );
  for (const [, line] of reach.matchAll(/<p class="mw-(?:what|lead)">(.*?)<\/p>/g))
    assert.ok(line.length <= 90, line);
  for (const [, f] of reach.matchAll(/src="(\/[^"]+)"/g))
    assert.ok(existsSync(url("public" + f)), f);
  for (const [, f] of reach.matchAll(/href="(\/[^"]+)"/g))
    assert.ok(existsSync(url(`public${f}.html`)), f);
  assert.throws(() => renderMoneyWall({ id: "along", parts: ["reach"] }), /title/);
  assert.throws(
    () => renderMoneyWall({ id: "a", title: "A", parts: ["reach", "kind"] }),
    /its own/,
  );
});

test("the home page draws the same places, a few words each", () => {
  const home = read("public/index.html");
  const [, html] =
    home.match(/(<section class="rh" id="along"[\s\S]*?<\/section>)/) || [];
  assert.ok(html);
  assert.equal(stamp(home).html, home, "index: run `npm run module`");
  for (const n of [
    "Chicago Park District",
    "Wisconsin Adaptive Sports Association",
    "Lincolnway Special Recreation Association",
    "Monster Smash, Cincinnati",
    "APP Tour, Highland Park",
    "Minnesota and Michigan",
  ])
    assert.ok(html.includes(n), n);
  for (const [, line] of html.matchAll(/<\/h3><p>(.*?)<\/p>/g))
    assert.ok(line.length <= 40, line);
  assert.ok(!/\$|gift|donat|biggest|best/i.test(html.replace(/<[^>]+>/g, " ")));
});

test("the way to the US Open is a DUPR rating and the Player Lottery", () => {
  assert.ok(wall.indexOf("A DUPR rating") < wall.indexOf("The Player Lottery"));
  for (const f of ["donate", "selkirk-proposal", "numbers", "pickleball"])
    assert.ok(!/\branking\b/i.test(read(`public/${f}.html`)), f);
});

test("the Classic's goal reads the same everywhere", () => {
  for (const f of [
    "donate",
    "selkirk-proposal",
    "sponsorship",
    "chicago-classic",
    "numbers",
    "pickleball",
  ])
    assert.match(
      read(`public/${f}.html`),
      /free registration, transportation and hotels/i,
      f,
    );
});

test("the Selkirk proposal leads with Founding Partner and pitches no other paddle", () => {
  const page = read("public/selkirk-proposal.html");
  const at = (w) => page.indexOf(w);
  // Alec, Dec 29 2026 story pass: the intro names the invitation, the
  // tiers state it once, and the ask closes on it.
  const invite = at("join us as a Founding Partner for the year ahead");
  assert.ok(invite > 0 && invite < at('id="library"'), "the intro invites Selkirk first");
  assert.ok(at('id="tiers"') < at("Join us as a Founding Partner."), "the ask closes on it");
  assert.ok(!/bread (&amp;|&|and) butter|bread-and-butter/i.test(page));
});
