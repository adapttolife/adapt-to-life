// /selkirk-proposal moved inline onto /selkirk (Dec 29 2026), so Selkirk gets
// one link. Any old proposal link lands on the proposal part of /selkirk.
// public/selkirk-proposal.html stays as the proposal's source, so the Worker
// must run first on its paths (wrangler.jsonc run_worker_first).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const worker = (await import("../src/index.js")).default;
const fetchPath = (path) =>
  worker.fetch(new Request(`https://adapttolife.org${path}`), {
    ASSETS: { fetch: () => new Response("asset", { status: 200 }) },
  }, { waitUntil() {} });

test("/selkirk-proposal permanently redirects to /selkirk#proposal, in every form", async () => {
  for (const path of ["/selkirk-proposal", "/selkirk-proposal.html", "/selkirk-proposal/"]) {
    const res = await fetchPath(path);
    assert.equal(res.status, 301, path);
    assert.equal(res.headers.get("Location"), "https://adapttolife.org/selkirk#proposal", path);
  }
});

test("the query string rides before the fragment", async () => {
  const res = await fetchPath("/selkirk-proposal?from=email");
  assert.equal(res.headers.get("Location"), "https://adapttolife.org/selkirk?from=email#proposal");
});

test("the Worker runs first on the proposal paths, or the static file would answer", () => {
  const cfg = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  for (const p of ["/selkirk-proposal", "/selkirk-proposal.html", "/selkirk-proposal/"])
    assert.ok(cfg.includes(`"${p}"`), p);
});
