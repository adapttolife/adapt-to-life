import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("ASNM page sport emblems use optical scaling and uniform framed cells", () => {
  const css = read("src/css/asnm-paint.css");
  assert.match(
    css,
    /\.asnm-fig\s*\{[^}]*scale:\s*calc\(var\(--fig-s,\s*1\)\s*\*\s*var\(--fig-hover,\s*1\)\);/s,
  );
  assert.match(css, /\.asnm-fig\[data-fig="swimming"\]\s*\{[^}]*--fig-s:\s*1\.09;/);
  assert.match(css, /\.asnm-fig\[data-fig="basketball"\]\s*\{[^}]*--fig-s:\s*0\.84;/);
  assert.match(
    css,
    /\.asnm-hero__emblems\s*\{[^}]*grid-template-columns:\s*repeat\(8,\s*34px\);/s,
  );
  assert.match(
    css,
    /\.asnm-st__plate\s*\{[^}]*width:\s*100%;[^}]*aspect-ratio:\s*1;[^}]*container-type:\s*size;[^}]*overflow:\s*hidden;/s,
  );
  assert.match(css, /\.asnm-st__name\s*\{[^}]*overflow-wrap:\s*break-word;/s);
});
