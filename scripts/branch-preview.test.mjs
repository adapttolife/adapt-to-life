import assert from "node:assert/strict";
import test from "node:test";
import {
  STAGING_URL,
  STAGING_WORKER,
  assertSeparateStagingWorker,
  assertStagingData,
  readWranglerConfig,
  wranglerArgs,
} from "./branch-preview.mjs";
import { readFileSync, readdirSync } from "node:fs";
import { STAGING_D1S } from "./lib/d1-schema.mjs";
import { writeIds } from "./setup-staging-d1.mjs";

const pkg = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
);

test("env.staging names its own Worker, never the production one", () => {
  const config = readWranglerConfig();
  assert.ok(config.env.staging.name, "env.staging needs a name");
  assert.notEqual(
    config.env.staging.name,
    config.name,
    "env.staging must not share the production Worker name (2026-11-23 incident)",
  );
  assert.equal(config.env.staging.name, STAGING_WORKER);
  assert.equal(assertSeparateStagingWorker(config), STAGING_WORKER);
});

test("the guard refuses a staging name that matches production or is missing", () => {
  assert.throws(() =>
    assertSeparateStagingWorker({
      name: "adapt-to-life",
      env: { staging: { name: "adapt-to-life" } },
    }),
  );
  assert.throws(() =>
    assertSeparateStagingWorker({ name: "adapt-to-life", env: { staging: {} } }),
  );
  assert.throws(() => assertSeparateStagingWorker({ name: "adapt-to-life" }));
});

test("staging has no routes or custom domains, so no production domain", () => {
  const config = readWranglerConfig();
  assert.deepEqual(config.env.staging.routes, []);
  assert.equal(config.env.staging.workers_dev, true);
  assert.equal(STAGING_URL, "https://adapt-to-life-staging.adapt-to-life.workers.dev");
});

test("neither Worker serves preview URLs, so no old version runs on production bindings", () => {
  assert.equal(readWranglerConfig().preview_urls, false);
  assert.equal(readWranglerConfig().env.staging.preview_urls, false);
});

// F-002: staging and every branch build must never reach production data.
test("the staging config contains no production D1 id, from any Worker's config", () => {
  const root = new URL("../", import.meta.url);
  const production = new Set();
  for (const f of readdirSync(root).filter((n) => /^wrangler.*\.jsonc$/.test(n)))
    for (const d of readWranglerConfig(readFileSync(new URL(f, root), "utf8"))
      .d1_databases || [])
      production.add(d.database_id);
  // The three the finding names. If one is missing here the scan is broken.
  for (const id of ["5f9c4771", "a1050703", "a280a0e4"])
    assert.ok(
      [...production].some((p) => p.startsWith(id)),
      id,
    );
  const staging = JSON.stringify(readWranglerConfig().env.staging).toLowerCase();
  for (const id of production) assert.ok(!staging.includes(id), id);
});

test("staging binds only -staging databases, each built from schema files here", () => {
  const names = readWranglerConfig().env.staging.d1_databases.map(
    (d) => d.database_name,
  );
  assert.deepEqual(names, [
    "atl-waivers-staging",
    "agent-mail-staging",
    "atl-intake-staging",
    "atl-crew-staging",
    "asnm-db-staging",
  ]);
  assert.deepEqual(names.slice(0, -1).sort(), [...STAGING_D1S].sort());
});

// Runs in the Wrangler build hook too, so a bare `wrangler deploy --env staging`
// is refused as well as the npm scripts.
test("the real config passes the data guard", () => {
  assert.doesNotThrow(() => assertStagingData());
});

test("the data guard refuses a production id anywhere, a production name and a bad id", () => {
  const prod = "a1050703-c625-4028-962b-49cc3fa317fd";
  const own = "00000000-0000-4000-8000-000000000001";
  const config = (dbs) => ({
    d1_databases: [{ database_name: "x", database_id: prod }],
    env: { staging: { d1_databases: dbs } },
  });
  const check = (d) => () => assertStagingData(config([{ binding: "DB", ...d }]));
  const name = "x-staging";
  assert.throws(
    check({ database_name: name, database_id: prod }),
    /production database/,
  );
  assert.throws(
    check({ database_name: name, database_id: prod.toUpperCase() }),
    /production database/,
  );
  assert.throws(
    check({ database_name: name, database_id: own, preview_database_id: prod }),
    /production database/,
  );
  assert.throws(
    check({ database_name: "x", database_id: own }),
    /not a -staging database/,
  );
  for (const database_id of [undefined, "", "   ", "todo"])
    assert.throws(
      check({ database_name: name, database_id }),
      /no valid database_id for x-staging/,
    );
  assert.throws(() => assertStagingData(config([])), /binds no databases/);
  assert.doesNotThrow(check({ database_name: name, database_id: own }));
});

test("setup writes each id beside its name and the guard then passes", () => {
  const text = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  const ids = Object.fromEntries(
    STAGING_D1S.map((n, i) => [n, `00000000-0000-4000-8000-00000000000${i}`]),
  );
  const once = writeIds(text, ids);
  const config = readWranglerConfig(once);
  assert.doesNotThrow(() => assertStagingData(config));
  for (const d of config.env.staging.d1_databases.slice(0, 3))
    assert.equal(d.database_id, ids[d.database_name]);
  assert.deepEqual(config.d1_databases, readWranglerConfig(text).d1_databases);
  assert.equal(writeIds(once, ids), once);
});

test("only staging deploys; every other branch builds and tests without uploading", () => {
  assert.deepEqual(wranglerArgs("staging", { deploy: true }), [
    "deploy",
    "--env",
    "staging",
  ]);
  assert.equal(wranglerArgs("staging").at(-1), "--dry-run");
  assert.equal(
    wranglerArgs("staging", { deploy: true, dryRun: true }).at(-1),
    "--dry-run",
  );
  for (const branch of [
    "picklr-mount-prospect-logo",
    "feature/x",
    "review",
    "main",
    "",
  ]) {
    assert.throws(
      () => wranglerArgs(branch, { deploy: true }),
      /only the staging branch/,
      branch,
    );
    assert.equal(wranglerArgs(branch).at(-1), "--dry-run", branch);
  }
  for (const args of [
    wranglerArgs("staging", { deploy: true }),
    wranglerArgs("main"),
  ]) {
    assert.ok(!args.includes("versions"), "no versions upload onto any Worker");
    assert.deepEqual(args.slice(1, 3), ["--env", "staging"]);
  }
});

test("npm scripts: preview only validates, deploy:staging is the one deploying entry", () => {
  assert.equal(pkg.scripts.preview, "node scripts/branch-preview.mjs");
  assert.equal(
    pkg.scripts["deploy:staging"],
    "node scripts/branch-preview.mjs --deploy",
  );
});
