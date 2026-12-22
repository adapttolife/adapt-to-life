#!/usr/bin/env node
// Create staging's own D1 databases (F-002), once.
//
//   cfrun node scripts/setup-staging-d1.mjs            # report only, changes nothing
//   cfrun node scripts/setup-staging-d1.mjs --create   # create, build tables, write ids
//
// --create makes each missing database in the "Adapt To Life" account, runs the
// schema files (scripts/lib/d1-schema.mjs) on any that has no tables yet, and
// writes the ids into env.staging in wrangler.jsonc for you to commit. It never
// copies production rows: staging starts empty. It is safe to run again; a
// database that already has tables is left alone (apply migrations to it like
// any other, then run scripts/check-d1-schema.mjs).
//
// atl-intake-staging gets only the table this repo defines. The `intake` table
// belongs to the intake worker, and nothing on staging reads it while the form
// routes are closed there (src/staging.js).
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { atlAccountId } from "./check-d1-schema.mjs";
import { STAGING_D1S, schemaSql } from "./lib/d1-schema.mjs";

const CONFIG = fileURLToPath(new URL("../wrangler.jsonc", import.meta.url));

// wrangler.jsonc with each staging database's id set beside its name.
export function writeIds(text, ids) {
  for (const [name, id] of Object.entries(ids)) {
    const at = new RegExp(`("database_name": "${name}")(?:, "database_id": "[^"]*")?`);
    if (!at.test(text)) throw new Error(`${name} is not in wrangler.jsonc`);
    text = text.replace(at, `$1, "database_id": "${id}"`);
  }
  return text;
}

async function main(create) {
  const account = await atlAccountId();
  const api = async (route, init = {}) => {
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${account}/d1/database${route}`,
      {
        ...init,
        headers: {
          Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`,
          "Content-Type": "application/json",
        },
      },
    );
    const body = await res.json();
    if (!body.success)
      throw new Error(`D1 API ${res.status}: ${JSON.stringify(body.errors)}`);
    return body.result;
  };
  const post = (body) => ({ method: "POST", body: JSON.stringify(body) });

  const existing = await api("?per_page=100");
  const ids = {};
  for (const name of STAGING_D1S) {
    let db = existing.find((d) => d.name === name);
    if (!db && !create) {
      console.log(`${name}: does not exist`);
      continue;
    }
    if (!db) {
      db = await api("", post({ name }));
      console.log(`${name}: created ${db.uuid}`);
    }
    ids[name] = db.uuid;
    const [{ results }] = await api(
      `/${db.uuid}/query`,
      post({
        sql: "SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'",
      }),
    );
    if (results[0].n) {
      console.log(`${name}: ${db.uuid}, ${results[0].n} tables`);
      continue;
    }
    if (!create) {
      console.log(`${name}: ${db.uuid}, no tables yet`);
      continue;
    }
    const dir = mkdtempSync(path.join(tmpdir(), "atl-staging-d1-"));
    try {
      const file = path.join(dir, `${name}.sql`);
      writeFileSync(file, schemaSql(name));
      execFileSync(
        "npx",
        ["wrangler", "d1", "execute", name, "--remote", "--yes", "--file", file],
        {
          stdio: "inherit",
          cwd: fileURLToPath(new URL("../", import.meta.url)),
          env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: account },
        },
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    console.log(`${name}: tables built from the schema files`);
  }
  if (!create) {
    console.log("Nothing was changed. Run with --create to set these up.");
    return;
  }
  writeFileSync(CONFIG, writeIds(readFileSync(CONFIG, "utf8"), ids));
  console.log(
    "Ids written to env.staging in wrangler.jsonc. Next: cfrun node scripts/check-d1-schema.mjs, npm run preview, then commit.",
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.some((a) => a !== "--create")) {
    console.error("Only --create is supported.");
    process.exit(2);
  }
  main(args.includes("--create")).catch((e) => {
    console.error(`setup-staging-d1: ${e.message}`);
    process.exit(1);
  });
}
