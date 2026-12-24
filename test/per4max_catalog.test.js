// /per4max-catalog: the page says what data/per4max-catalog.mjs says, every model
// has its file and its pictures, every PER4MAX link is counted, and the two models
// PER4MAX still marks as drafts show no price.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { GROUPS, MODELS } from "../data/per4max-catalog.mjs";
import { build } from "../scripts/build-per4max-catalog.mjs";

const pub = new URL("../public/", import.meta.url);
const html = readFileSync(new URL("per4max-catalog.html", pub), "utf8");
const unversioned = (s) => s.replace(/\.[0-9a-f]{10}\.(js|css)\b|\?v=[\w-]+/g, "");
const DRAFTS = ["thunder-pickleball", "xplorer"];

test("the page matches its data (npm run catalog)", () => {
  assert.equal(unversioned(build(html)), unversioned(html));
});

test("14 chairs and 3 handbikes, each in a group", () => {
  const count = Object.fromEntries(
    GROUPS.map(([k]) => [k, MODELS.filter((m) => m.group === k).length]),
  );
  assert.deepEqual(count, { sport: 8, everyday: 4, youth: 2, batec: 3 });
  assert.equal(new Set(MODELS.map((m) => m.handle)).size, 17);
  assert.equal(new Set(MODELS.map((m) => m.short)).size, 17);
});

test("only the two drafts have no price, and they ask for a quote", () => {
  assert.deepEqual(
    MODELS.filter((m) => !m.price).map((m) => m.handle),
    DRAFTS,
  );
  for (const h of DRAFTS) {
    const row = html.match(
      new RegExp(
        `<tr class="c-row[^>]*>(?:(?!</tr>)[\\s\\S])*data-pick="${h}"[\\s\\S]*?</tr>`,
      ),
    )[0];
    assert.match(row, /Custom quote/);
    assert.doesNotMatch(row, /\$\d/);
  }
});

test("every model has its 3D file and both pictures", () => {
  for (const { handle } of MODELS) {
    const glb =
      handle === "thunder-pickleball"
        ? "models/pickleball-chair-v2.glb.gz"
        : `models/per4max/${handle}-v1.glb.gz`;
    assert.ok(statSync(new URL(glb, pub)).size < 450_000, `${glb} is too heavy`);
    for (const s of ["", "-sm"])
      assert.ok(
        existsSync(new URL(`images/per4max/catalog/${handle}${s}.webp`, pub)),
        `${handle}${s}.webp is missing`,
      );
  }
});

test("every PER4MAX link is tagged and counted", () => {
  const main = html.match(/<main\b[^>]*>[\s\S]*?<\/main>/)?.[0] ?? "";
  const links = [...main.matchAll(/<a [^>]*href="https:\/\/per4max\.com[^>]*>/g)].map(
    ([a]) => a,
  );
  assert.ok(links.length >= 18, `${links.length} links`);
  for (const a of links) {
    assert.match(a, /utm_source=adapttolife&amp;utm_medium=partner/);
    assert.match(a, /utm_campaign=per4max_catalog&amp;utm_content=[a-z0-9_-]+"/);
    assert.match(
      a.match(/data-out="([^"]*)"/)?.[1] ?? "",
      /^per4max-cat(-[a-z0-9]{1,24}){1,3}$/,
    );
  }
  for (const m of MODELS)
    assert.ok(main.includes(`utm_content=${m.handle}"`), `${m.handle} has no link`);
  assert.match(html, /src="\/js\/outbound[^"]*\.js/);
});
