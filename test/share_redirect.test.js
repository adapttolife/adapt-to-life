// Community footage upload door: adapttolife.org/share forwards cleanly to
// https://videos.adapttolife.org/share with query parameters intact (?event=,
// ?from=, etc.) so people on court only need one easy URL.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

const worker = (await import("../src/index.js")).default;

function fetchPath(path, init = {}) {
  return worker.fetch(new Request(`https://adapttolife.org${path}`, init), {
    ASSETS: { fetch: async () => new Response("asset", { status: 200 }) },
  }, { waitUntil() {} });
}

test("/share redirects cleanly to videos.adapttolife.org/share in every form", async () => {
  for (const path of ["/share", "/share/", "/share.html"]) {
    const res = await fetchPath(path);
    assert.equal(res.status, 302, path);
    assert.equal(
      res.headers.get("Location"),
      "https://videos.adapttolife.org/share",
      path,
    );
  }
});

test("/share preserves pre-fill and tracking query parameters", async () => {
  const res = await fetchPath("/share?event=ace-open-court&from=Alex");
  assert.equal(res.status, 302);
  assert.equal(
    res.headers.get("Location"),
    "https://videos.adapttolife.org/share?event=ace-open-court&from=Alex",
  );
});

test("no static public/share.html shadows the Worker redirect", () => {
  assert.ok(!existsSync(new URL("../public/share.html", import.meta.url)));
});
