import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PUBLIC = join(ROOT, "public");

function listHtml(dir, out = []) {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === "vendor") continue;
    const p = join(dir, ent.name);
    if (ent.isDirectory()) listHtml(p, out);
    else if (ent.isFile() && ent.name.endsWith(".html")) out.push(p);
  }
  return out;
}

function visibleText(html) {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
}

// Alec, Dec 18 2026: "Do not say made with AI. Delete all of that across the
// website. The whole point of everything we do is to be so good at what we do
// that it doesn't look like AI."
const BANNED = [
  /\bmade\b[^.]{0,24}\bwith AI\b/i,
  /\bgenerated\b[^.]{0,20}\bwith AI\b/i,
  /\bAI[- ]generated\b/i,
  /\bAI art\b/i,
  /\bfrom a written brief\b/i,
];

test("no public page labels artwork as made with AI", () => {
  for (const file of listHtml(PUBLIC)) {
    const text = visibleText(readFileSync(file, "utf8"));
    for (const re of BANNED) {
      const m = text.match(re);
      assert.equal(
        m,
        null,
        `${relative(ROOT, file)} contains banned AI art label: ${m && m[0]}`,
      );
    }
  }
});
