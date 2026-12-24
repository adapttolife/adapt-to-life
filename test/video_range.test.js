// iPhone Safari (and the Instagram in-app browser on iPhone) will not play a
// video whose server ignores Range. Workers Static Assets ignore it, so the
// Worker slices site video itself; these pin that contract, the routing that
// sends /videos/* through it in production, and the cache policy.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../src/index.js";
import { parseRange, serveVideo, isVideoRequest } from "../src/video_range.js";
import { VIDEO_SIZES } from "../src/video_sizes.js";
import { collectVideoSizes } from "../scripts/build-video-sizes.mjs";

const bytes = new Uint8Array(1000).map((_, i) => i % 256);
const env = {
  ASSETS: {
    fetch: async () =>
      new Response(bytes, { headers: { "Content-Type": "video/mp4" } }),
  },
};
const CLIP = "https://adapttolife.org/videos/links/rally-brickhouse.44e69db0.mp4";
const req = (range, method = "GET", url = CLIP) =>
  new Request(url, { method, headers: range ? { Range: range } : {} });

test("parseRange reads open, closed, suffix and bad ranges", () => {
  assert.deepEqual(parseRange("bytes=0-1", 1000), { start: 0, end: 1 });
  assert.deepEqual(parseRange("bytes=500-", 1000), { start: 500, end: 999 });
  assert.deepEqual(parseRange("bytes=-100", 1000), { start: 900, end: 999 });
  assert.deepEqual(parseRange("bytes=990-5000", 1000), { start: 990, end: 999 });
  assert.equal(parseRange("bytes=1000-", 1000), "unsatisfiable");
  assert.equal(parseRange("items=0-1", 1000), null);
  assert.equal(parseRange(null, 1000), null);
});

test("Safari's probe gets a 206 with exactly two bytes", async () => {
  const res = await serveVideo(req("bytes=0-1"), env);
  assert.equal(res.status, 206);
  assert.equal(res.headers.get("Content-Range"), "bytes 0-1/1000");
  assert.equal(res.headers.get("Accept-Ranges"), "bytes");
  assert.equal(res.headers.get("Content-Type"), "video/mp4");
  assert.deepEqual([...new Uint8Array(await res.arrayBuffer())], [0, 1]);
});

test("a middle range returns exactly those bytes", async () => {
  const res = await serveVideo(req("bytes=300-309"), env);
  assert.equal(res.status, 206);
  assert.equal(res.headers.get("Content-Length"), "10");
  assert.deepEqual(
    [...new Uint8Array(await res.arrayBuffer())],
    [44, 45, 46, 47, 48, 49, 50, 51, 52, 53],
  );
});

test("no Range gets the whole file and advertises ranges", async () => {
  const res = await serveVideo(req(null), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Accept-Ranges"), "bytes");
  assert.equal((await res.arrayBuffer()).byteLength, 1000);
});

test("a range past the end is 416", async () => {
  const res = await serveVideo(req("bytes=2000-"), env);
  assert.equal(res.status, 416);
  assert.equal(res.headers.get("Content-Range"), "bytes */1000");
});

test("HEAD answers headers with no body", async () => {
  const res = await serveVideo(req("bytes=0-99", "HEAD"), env);
  assert.equal(res.status, 206);
  assert.equal(res.headers.get("Content-Length"), "100");
});

test("fingerprinted video is cached for a year, other video for a day", async () => {
  const fp = await serveVideo(req("bytes=0-1"), env);
  assert.equal(fp.headers.get("Cache-Control"), "public, max-age=31536000, immutable");
  const plain = await serveVideo(
    req("bytes=0-1", "GET", "https://adapttolife.org/videos/links/clip.mp4"),
    env,
  );
  assert.equal(plain.headers.get("Cache-Control"), "public, max-age=86400");
});

test("a missing video stays a 404", async () => {
  const missing = {
    ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) },
  };
  const res = await serveVideo(req("bytes=0-1"), missing);
  assert.equal(res.status, 404);
});

test("only video under /videos/ takes this path", () => {
  const is = (path, method = "GET") =>
    isVideoRequest({ method }, new URL("https://adapttolife.org" + path));
  assert.ok(is("/videos/links/a.44e69db0.mp4"));
  assert.ok(is("/videos/home/b.webm", "HEAD"));
  assert.ok(!is("/videos/links/a.mp4", "POST"));
  assert.ok(!is("/images/links/a.webp"));
  assert.ok(!is("/links"));
});

test("the Worker answers a range request for site video with a 206", async () => {
  const res = await worker.fetch(req("bytes=0-1"), env, { waitUntil() {} });
  assert.equal(res.status, 206);
  assert.equal(res.headers.get("Content-Range"), "bytes 0-1/1000");
});

test("production sends /videos/* through the Worker, or none of this runs", () => {
  const text = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  const block = text.slice(
    text.indexOf('"run_worker_first": ['),
    text.indexOf("]", text.indexOf('"run_worker_first": [')),
  );
  assert.ok(
    block.includes('"/videos/*"'),
    "wrangler.jsonc run_worker_first must list /videos/*",
  );
});

function chunkedAssetEnv(chunkSize = 100) {
  let chunksPulled = 0;
  let canceled = false;
  const assetEnv = {
    ASSETS: {
      fetch: async () => {
        let offset = 0;
        const stream = new ReadableStream(
          {
            pull(controller) {
              if (offset >= bytes.byteLength) {
                controller.close();
                return;
              }
              chunksPulled += 1;
              const next = Math.min(offset + chunkSize, bytes.byteLength);
              controller.enqueue(bytes.slice(offset, next));
              offset = next;
            },
            cancel() {
              canceled = true;
            },
          },
          { highWaterMark: 0 },
        );
        const res = new Response(stream, {
          headers: {
            "Content-Type": "video/mp4",
            "Content-Length": String(bytes.byteLength),
          },
        });
        res.arrayBuffer = () => {
          throw new Error(
            "arrayBuffer should not be called when Content-Length is known",
          );
        };
        return res;
      },
    },
  };
  return {
    env: assetEnv,
    stats: () => ({ chunksPulled, canceled }),
  };
}

test("open full-file range streams straight through without arrayBuffer()", async () => {
  const { env: streamEnv } = chunkedAssetEnv(250);
  const res = await serveVideo(req("bytes=0-"), streamEnv);
  assert.equal(res.status, 206);
  assert.equal(res.headers.get("Content-Range"), "bytes 0-999/1000");
  assert.equal(res.headers.get("Content-Length"), "1000");
  const out = new Uint8Array(await res.arrayBuffer());
  assert.equal(out.byteLength, 1000);
  assert.deepEqual([...out.slice(0, 5)], [0, 1, 2, 3, 4]);
  assert.deepEqual([...out.slice(995)], [227, 228, 229, 230, 231]);
});

test("partial range with Content-Length streams across chunks and stops early", async () => {
  const { env: streamEnv, stats } = chunkedAssetEnv(100);
  const res = await serveVideo(req("bytes=295-309"), streamEnv);
  assert.equal(res.status, 206);
  assert.equal(res.headers.get("Content-Range"), "bytes 295-309/1000");
  assert.equal(res.headers.get("Content-Length"), "15");
  const out = [...new Uint8Array(await res.arrayBuffer())];
  assert.deepEqual(out, [...bytes.slice(295, 310)]);
  assert.equal(stats().chunksPulled, 4);
  assert.equal(stats().canceled, true);
});

test("HEAD and 416 with Content-Length cancel upstream body without reading", async () => {
  const headCase = chunkedAssetEnv(100);
  const headRes = await serveVideo(req("bytes=0-99", "HEAD"), headCase.env);
  assert.equal(headRes.status, 206);
  assert.equal(headRes.headers.get("Content-Length"), "100");
  assert.equal(headCase.stats().canceled, true);
  assert.equal(headCase.stats().chunksPulled, 0);

  const badCase = chunkedAssetEnv(100);
  const badRes = await serveVideo(req("bytes=2000-"), badCase.env);
  assert.equal(badRes.status, 416);
  assert.equal(badCase.stats().canceled, true);
  assert.equal(badCase.stats().chunksPulled, 0);
});

test("retries transient Network connection lost on ASSETS.fetch", async () => {
  let calls = 0;
  const flakyEnv = {
    ASSETS: {
      fetch: async () => {
        calls += 1;
        if (calls === 1) throw new Error("Network connection lost.");
        return new Response(bytes, {
          headers: {
            "Content-Type": "video/mp4",
            "Content-Length": String(bytes.byteLength),
          },
        });
      },
    },
  };
  const res = await serveVideo(req("bytes=0-1"), flakyEnv);
  assert.equal(calls, 2);
  assert.equal(res.status, 206);
  assert.deepEqual([...new Uint8Array(await res.arrayBuffer())], [0, 1]);
});

test("retries transient Network connection lost while reading body without Content-Length", async () => {
  let calls = 0;
  const flakyBodyEnv = {
    ASSETS: {
      fetch: async () => {
        calls += 1;
        if (calls === 1) {
          const res = new Response(bytes, { headers: { "Content-Type": "video/mp4" } });
          res.arrayBuffer = async () => {
            throw new Error("Network connection lost.");
          };
          return res;
        }
        return new Response(bytes, { headers: { "Content-Type": "video/mp4" } });
      },
    },
  };
  const res = await serveVideo(req("bytes=0-1"), flakyBodyEnv);
  assert.equal(calls, 2);
  assert.equal(res.status, 206);
  assert.deepEqual([...new Uint8Array(await res.arrayBuffer())], [0, 1]);
});

test("returns 503 instead of throwing if Network connection lost persists", async () => {
  let calls = 0;
  const brokenEnv = {
    ASSETS: {
      fetch: async () => {
        calls += 1;
        throw new Error("Network connection lost.");
      },
    },
  };
  const origError = console.error;
  console.error = () => {};
  try {
    const res = await serveVideo(req("bytes=0-"), brokenEnv);
    assert.equal(calls, 3);
    assert.equal(res.status, 503);
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    assert.equal(res.headers.get("Retry-After"), "1");
  } finally {
    console.error = origError;
  }
});

test("rethrows non-network errors without retrying", async () => {
  let calls = 0;
  const bugEnv = {
    ASSETS: {
      fetch: async () => {
        calls += 1;
        throw new TypeError("ASSETS binding unavailable");
      },
    },
  };
  await assert.rejects(
    () => serveVideo(req("bytes=0-1"), bugEnv),
    /ASSETS binding unavailable/,
  );
  assert.equal(calls, 1);
});

function midStreamDropEnv({
  chunkSize = 200,
  dropAtChunkByCall = { 1: 2 },
  etagByCall = {},
  errorFactory = () => new Error("Network connection lost."),
} = {}) {
  let calls = 0;
  let canceledCount = 0;
  const assetEnv = {
    ASSETS: {
      fetch: async () => {
        calls += 1;
        const call = calls;
        const dropAt = dropAtChunkByCall[call];
        const etag = etagByCall[call] ?? '"v1"';
        let offset = 0;
        let pulled = 0;
        const stream = new ReadableStream(
          {
            pull(controller) {
              if (dropAt !== undefined && pulled === dropAt) {
                controller.error(errorFactory(call));
                return;
              }
              if (offset >= bytes.byteLength) {
                controller.close();
                return;
              }
              pulled += 1;
              const next = Math.min(offset + chunkSize, bytes.byteLength);
              controller.enqueue(bytes.slice(offset, next));
              offset = next;
            },
            cancel() {
              canceledCount += 1;
            },
          },
          { highWaterMark: 0 },
        );
        return new Response(stream, {
          headers: {
            "Content-Type": "video/mp4",
            "Content-Length": String(bytes.byteLength),
            ETag: etag,
          },
        });
      },
    },
  };
  return {
    env: assetEnv,
    stats: () => ({ calls, canceledCount }),
  };
}

test("VIDEO_SIZES matches every shipped video under public/videos/", () => {
  assert.deepEqual(
    VIDEO_SIZES,
    collectVideoSizes(),
    "src/video_sizes.js is out of date; run node scripts/build-video-sizes.mjs",
  );
});

test("real ASSETS responses (ETag without Content-Length) stream full-file 200 and bytes=0- natively without arrayBuffer()", async () => {
  const realPath = "/videos/road/arrival.8d4d5d39.mp4";
  const realSize = VIDEO_SIZES[realPath];
  assert.ok(Number.isInteger(realSize) && realSize > 0);

  for (const rangeHeader of [null, "bytes=0-", `bytes=0-${realSize - 1}`]) {
    let upstreamStream;
    const realLikeEnv = {
      ASSETS: {
        fetch: async () => {
          upstreamStream = new ReadableStream({
            start(controller) {
              controller.enqueue(new Uint8Array([1, 2, 3, 4]));
              controller.close();
            },
          });
          const res = new Response(upstreamStream, {
            headers: {
              "Content-Type": "video/mp4",
              ETag: '"abdae4f0eaffad3ba4d45a40b1e77e92"',
              "CF-Cache-Status": "HIT",
            },
          });
          res.arrayBuffer = () => {
            throw new Error(
              "arrayBuffer should not be called for manifest-sized ASSETS",
            );
          };
          return res;
        },
      },
    };
    const bg = [];
    const ctx = { waitUntil: (p) => bg.push(p) };
    const res = await serveVideo(
      req(rangeHeader, "GET", `https://adapttolife.org${realPath}`),
      realLikeEnv,
      ctx,
    );
    assert.equal(res.status, rangeHeader ? 206 : 200);
    assert.equal(res.headers.get("Content-Length"), String(realSize));
    if (rangeHeader) {
      assert.equal(
        res.headers.get("Content-Range"),
        `bytes 0-${realSize - 1}/${realSize}`,
      );
    }
    assert.equal(
      res.body,
      upstreamStream,
      "full-file response must pass untouched native ASSETS stream for workerd DeferredProxy",
    );
    assert.equal(bg.length, 0, "full-file passthrough needs no background pump");
    await res.body.cancel();
  }
});

test("real ASSETS responses (ETag without Content-Length) slice partial probes and answer HEAD without arrayBuffer()", async () => {
  const realPath = "/videos/road/arrival.8d4d5d39.mp4";
  const realSize = VIDEO_SIZES[realPath];
  let canceled = 0;
  let pulled = 0;
  const realLikeEnv = {
    ASSETS: {
      fetch: async () => {
        let offset = 0;
        const stream = new ReadableStream(
          {
            pull(controller) {
              pulled += 1;
              const next = Math.min(offset + 100, bytes.byteLength);
              controller.enqueue(bytes.slice(offset, next));
              offset = next;
              if (offset >= bytes.byteLength) controller.close();
            },
            cancel() {
              canceled += 1;
            },
          },
          { highWaterMark: 0 },
        );
        const res = new Response(stream, {
          headers: {
            "Content-Type": "video/mp4",
            ETag: '"abdae4f0eaffad3ba4d45a40b1e77e92"',
          },
        });
        res.arrayBuffer = () => {
          throw new Error("arrayBuffer should not be called");
        };
        return res;
      },
    },
  };

  const bg = [];
  const ctx = { waitUntil: (p) => bg.push(p) };
  const probe = await serveVideo(
    req("bytes=0-1", "GET", `https://adapttolife.org${realPath}`),
    realLikeEnv,
    ctx,
  );
  assert.equal(probe.status, 206);
  assert.equal(probe.headers.get("Content-Range"), `bytes 0-1/${realSize}`);
  assert.equal(probe.headers.get("Content-Length"), "2");
  assert.deepEqual([...new Uint8Array(await probe.arrayBuffer())], [0, 1]);
  await Promise.all(bg);
  assert.equal(pulled, 1);
  assert.ok(canceled >= 1);

  const prevPulled = pulled;
  const headRes = await serveVideo(
    req("bytes=0-", "HEAD", `https://adapttolife.org${realPath}`),
    realLikeEnv,
    ctx,
  );
  assert.equal(headRes.status, 206);
  assert.equal(headRes.headers.get("Content-Length"), String(realSize));
  assert.equal(pulled, prevPulled);
});

test("resumes partial range across chunk boundary when ASSETS drops mid-stream", async () => {
  const { env: dropEnv, stats } = midStreamDropEnv({
    chunkSize: 100,
    dropAtChunkByCall: { 1: 4 },
  });
  const bg = [];
  const ctx = { waitUntil: (p) => bg.push(p) };
  const res = await serveVideo(req("bytes=250-549"), dropEnv, ctx);
  assert.equal(res.status, 206);
  assert.equal(res.headers.get("Content-Range"), "bytes 250-549/1000");
  assert.equal(res.headers.get("Content-Length"), "300");
  const out = new Uint8Array(await res.arrayBuffer());
  await Promise.all(bg);
  assert.equal(stats().calls, 2);
  assert.deepEqual([...out], [...bytes.slice(250, 550)]);
});

test("client disconnect mid-stream on partial range cancels upstream cleanly without retrying or rejecting", async () => {
  const { env: slowEnv, stats } = midStreamDropEnv({
    chunkSize: 100,
    dropAtChunkByCall: {},
  });
  const bg = [];
  const ctx = { waitUntil: (p) => bg.push(p) };
  const res = await serveVideo(req("bytes=0-499"), slowEnv, ctx);
  const reader = res.body.getReader();
  const first = await reader.read();
  assert.equal(first.done, false);
  assert.equal(first.value.byteLength, 100);
  await reader.cancel("client navigated away");
  await Promise.all(bg);
  assert.equal(stats().calls, 1);
  assert.ok(stats().canceledCount >= 1);
});

test("aborts partial-range stream rather than truncating if mid-stream retries all fail", async () => {
  const { env: brokenStreamEnv, stats } = midStreamDropEnv({
    chunkSize: 200,
    dropAtChunkByCall: { 1: 1, 2: 1, 3: 1 },
  });
  const bg = [];
  const ctx = { waitUntil: (p) => bg.push(p) };
  const origError = console.error;
  console.error = () => {};
  try {
    const res = await serveVideo(req("bytes=0-599"), brokenStreamEnv, ctx);
    await assert.rejects(() => res.arrayBuffer(), /Network connection lost/);
    await Promise.all(bg);
    assert.equal(stats().calls, 3);
  } finally {
    console.error = origError;
  }
});

test("refuses to stitch mid-stream retry if ETag changed", async () => {
  const { env: changedEnv, stats } = midStreamDropEnv({
    chunkSize: 200,
    dropAtChunkByCall: { 1: 1 },
    etagByCall: { 1: '"v1"', 2: '"v2"' },
  });
  const bg = [];
  const ctx = { waitUntil: (p) => bg.push(p) };
  const origError = console.error;
  console.error = () => {};
  try {
    const res = await serveVideo(req("bytes=0-599"), changedEnv, ctx);
    await assert.rejects(() => res.arrayBuffer(), /video asset retry/);
    await Promise.all(bg);
    assert.equal(stats().calls, 2);
  } finally {
    console.error = origError;
  }
});
