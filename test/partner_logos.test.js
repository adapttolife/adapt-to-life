import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

// Partner logos on the site are each partner's current mark, taken from its
// own site. Brick House's current logo is the blue brick paddle from
// brickhousepb.com (Alec, Nov 13 2026; again Dec 17 2026 when the brand band
// shipped with the retired orange one): brick-house-logo-2026.png. The older
// orange and blue reverse SVGs stay on disk only for history.
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PUBLIC = join(ROOT, "public");
const RETIRED = [
  "brick-house-logo-orange-black.svg",
  "brick-house-logo-orange-black-reverse.svg",
  "brick-house-logo-blue-reverse.svg",
];

async function htmlPages(dir = PUBLIC) {
  const pages = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) pages.push(...(await htmlPages(path)));
    if (entry.isFile() && entry.name.endsWith(".html")) {
      pages.push({
        name: path.slice(PUBLIC.length + 1),
        html: await readFile(path, "utf8"),
      });
    }
  }
  return pages;
}

test("no page shows a retired Brick House logo", async () => {
  for (const { name, html } of await htmlPages()) {
    for (const file of RETIRED) {
      assert.ok(
        !html.includes(file),
        `${name} uses the retired ${file}; use brick-house-logo-2026.png`,
      );
    }
  }
});

test("the brand band shows Brick House's current logo, linked to its own site", async () => {
  const html = await readFile(join(PUBLIC, "events.html"), "utf8");
  const band = html.match(/<aside class="brand-band"[\s\S]*?<\/aside>/);
  assert.ok(band, "events.html carries the canonical brand band");
  assert.match(
    band[0],
    /<a href="https:\/\/brickhousepb\.com\/"[^>]*><img src="\/images\/brickhouse\/brick-house-logo-2026\.png"/,
  );
});
