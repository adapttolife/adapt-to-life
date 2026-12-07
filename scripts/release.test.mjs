import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("an unknown option starts nothing: a typo must never run a release", () => {
  for (const bad of ["--wiat", "--dry-rn", "release"]) {
    const r = spawnSync(
      process.execPath,
      [fileURLToPath(new URL("./release.mjs", import.meta.url)), bad],
      { encoding: "utf8" },
    );
    assert.equal(r.status, 2, bad);
    assert.match(r.stderr, /Unknown option/);
  }
});
