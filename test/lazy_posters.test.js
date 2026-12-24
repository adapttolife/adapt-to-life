// Lesson posters wait until the shelf is near (public/js/lazy-posters.js). A
// plain poster= on these videos loads with the page: 18 to 33 photos, about
// 1 MB, that most phone visits never scroll to.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

for (const [page, min] of [
  ["ace", 18],
  ["picklr", 18],
  ["selkirk", 33],
]) {
  test(`/${page} lesson posters load when the shelf is near`, () => {
    const html = read(`public/${page}.html`);
    const lessons =
      html.match(/<video controls playsinline preload="none"[^>]*>/g) || [];
    assert.ok(lessons.length >= min, `${lessons.length} lesson videos`);
    for (const v of lessons) {
      assert.ok(!/\sposter=/.test(v), `loads with the page: ${v}`);
      const poster = v.match(/data-lazy-poster="(\/[^"]+)"/)?.[1];
      assert.ok(poster, `no poster: ${v}`);
      assert.ok(existsSync(new URL(`../public${poster}`, import.meta.url)), poster);
    }
    assert.match(html, /src="\/js\/lazy-posters\.js\?v=[0-9a-f]{8}" defer/);
  });
}
