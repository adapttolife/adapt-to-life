// Byte-range responses for site video (/videos/*).
//
// Workers Static Assets answer every request with a full 200, and iPhone
// Safari (the Instagram in-app browser too) will not play a <video> whose
// server ignores Range: it asks for bytes=0-1, expects a 206, and otherwise
// shows only the poster. Most of /links' visitors arrive from Instagram on an
// iPhone, so site video comes through the Worker and is sliced here. One range
// per request; anything fancier gets the whole file.
//
// History: the same fix shipped for one ACE clip on Oct 31 2026 (300b2963) and
// was reverted with that clip. Measured again Nov 8 2026 on production:
// `curl -r 0-1 /videos/links/rally-brickhouse.44e69db0.mp4` answered 200 with
// all 1,294,575 bytes, so the /links hero only played on Android and desktop.
import { VIDEO_SIZES } from "./video_sizes.js";

export const VIDEO_PATH = /^\/videos\/.+\.(mp4|m4v|webm|mov)$/i;

// Fingerprinted names (name.<8 hex>.mp4) never change content, so browsers can
// keep them for a year. Anything else revalidates daily.
const FINGERPRINTED = /\.[0-9a-f]{8}\.(mp4|m4v|webm|mov)$/i;
const TYPES = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
};

export function isVideoRequest(request, url) {
  return (
    (request.method === "GET" || request.method === "HEAD") &&
    VIDEO_PATH.test(url.pathname)
  );
}

export function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec((header || "").trim());
  if (!m || (m[1] === "" && m[2] === "")) return null;
  let start, end;
  if (m[1] === "") {
    // suffix: the last N bytes
    const n = Number(m[2]);
    if (n === 0) return "unsatisfiable";
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start >= size || start > end) return "unsatisfiable";
  return { start, end };
}

const MAX_ASSET_ATTEMPTS = 3;

function isNetworkLost(err) {
  return Boolean(
    err &&
    typeof err.message === "string" &&
    err.message.includes("Network connection lost"),
  );
}

function knownByteLength(res) {
  if (res.headers.get("Content-Encoding")) return null;
  const raw = res.headers.get("Content-Length");
  if (!raw || !/^\d+$/.test(raw.trim())) return null;
  const n = Number(raw.trim());
  return Number.isSafeInteger(n) ? n : null;
}

// Cloudflare Workers Static Assets (asset-worker) omits Content-Length from
// env.ASSETS.fetch() response headers in JS (workerd derives the wire header
// from the native stream during Response::send), while always attaching ETag.
// Fall back to the build-time byte-size manifest (deployed atomically with
// public/videos/) when ETag is present so full-file Range: bytes=0- requests
// never buffer into V8 memory. Synthetic test mocks without Content-Length or
// ETag keep falling back to arrayBuffer().
function resolveKnownSize(res, pathname) {
  if (res.headers.get("Content-Encoding")) return null;
  const fromHeader = knownByteLength(res);
  if (fromHeader !== null) return fromHeader;
  if (res.headers.has("ETag") && Object.hasOwn(VIDEO_SIZES, pathname)) {
    return VIDEO_SIZES[pathname];
  }
  return null;
}

function makeAssetRequest(assetUrl) {
  return new Request(assetUrl, {
    method: "GET",
    headers: { "Accept-Encoding": "identity" },
  });
}

function scheduleBackground(ctx, promise) {
  if (ctx && typeof ctx.waitUntil === "function") {
    ctx.waitUntil(promise);
  }
}

// Stream a partial byte sub-range [start, end] from an ASSETS response through
// a FixedLengthStream (in Workers, preserving Content-Length through staging's
// Response wrapper) or TransformStream (in Node tests).
//
// Full-file responses (200 with no Range, or 206 for Range: bytes=0- /
// bytes=0-<size-1>) must NOT go through this pump or through arrayBuffer():
// in workerd, both MemoryInputStream (ArrayBuffer/Uint8Array) and
// FixedLengthStream/IdentityTransformStream disable DeferredProxy, forcing the
// entire video transfer to run inside Stage 2 of WorkerEntrypoint::request()
// where any downstream browser disconnect logs an uncaught
// "Network connection lost." exception. Passing the untouched native ASSETS
// res.body directly lets workerd's EncodedAsyncOutputStream::tryPumpFrom() use
// DeferredProxy so mid-transfer client aborts settle cleanly as
// responseStreamDisconnected without an uncaught exception.
function streamAssetRange({
  res,
  env,
  assetUrl,
  pathname,
  size,
  start,
  end,
  signal,
  ctx,
  initialAttempts = 1,
}) {
  const expectedLength = end - start + 1;
  if (!res.body || expectedLength <= 0) {
    res.body?.cancel().catch(() => {});
    return null;
  }
  const expectedEtag = res.headers.get("ETag");
  const stream =
    typeof FixedLengthStream === "function"
      ? new FixedLengthStream(expectedLength)
      : new TransformStream();
  const writer = stream.writable.getWriter();

  let activeReader = res.body.getReader();
  let clientGone = Boolean(signal?.aborted);
  const cancelUpstream = () => {
    const reader = activeReader;
    activeReader = null;
    if (reader) reader.cancel().catch(() => {});
  };
  const onAbort = () => {
    clientGone = true;
    cancelUpstream();
  };
  if (signal && typeof signal.addEventListener === "function") {
    signal.addEventListener("abort", onAbort, { once: true });
  }
  writer.closed.catch(() => {
    clientGone = true;
    cancelUpstream();
  });

  const pump = (async () => {
    let attempts = initialAttempts;
    let streamPos = 0;
    let nextByte = start;

    const reopenUpstream = async () => {
      cancelUpstream();
      let lastErr = null;
      while (attempts < MAX_ASSET_ATTEMPTS && !clientGone && !signal?.aborted) {
        attempts += 1;
        let retryRes;
        try {
          retryRes = await env.ASSETS.fetch(makeAssetRequest(assetUrl));
        } catch (err) {
          if (!isNetworkLost(err)) throw err;
          lastErr = err;
          continue;
        }
        if (clientGone || signal?.aborted) {
          await retryRes.body?.cancel().catch(() => {});
          return { ok: false, err: null };
        }
        const retrySize = resolveKnownSize(retryRes, pathname);
        const retryEtag = retryRes.headers.get("ETag");
        const etagMatches = !expectedEtag || retryEtag === expectedEtag;
        if (retryRes.ok && retrySize === size && etagMatches && retryRes.body) {
          activeReader = retryRes.body.getReader();
          streamPos = 0;
          return { ok: true, err: null };
        }
        await retryRes.body?.cancel().catch(() => {});
        lastErr = new Error(
          `video asset retry returned status ${retryRes.status} (size ${retrySize})`,
        );
        break;
      }
      return { ok: false, err: lastErr };
    };

    try {
      while (nextByte <= end) {
        if (clientGone || signal?.aborted) {
          cancelUpstream();
          return;
        }
        try {
          await writer.ready;
        } catch {
          clientGone = true;
          cancelUpstream();
          return;
        }
        if (clientGone || signal?.aborted || !activeReader) {
          cancelUpstream();
          return;
        }

        let readResult;
        try {
          readResult = await activeReader.read();
        } catch (err) {
          if (clientGone || signal?.aborted) {
            cancelUpstream();
            return;
          }
          if (!isNetworkLost(err)) {
            cancelUpstream();
            await writer.abort(err).catch(() => {});
            return;
          }
          const reopened = await reopenUpstream();
          if (reopened.ok) continue;
          if (!clientGone && !signal?.aborted) {
            const finalErr = reopened.err || err;
            console.error(
              "video stream failed after retries:",
              assetUrl,
              finalErr.message,
            );
            await writer.abort(finalErr).catch(() => {});
          }
          return;
        }

        if (clientGone || signal?.aborted) {
          cancelUpstream();
          return;
        }

        const { done, value } = readResult;
        if (done) {
          if (nextByte <= end) {
            const reopened = await reopenUpstream();
            if (reopened.ok) continue;
            if (!clientGone && !signal?.aborted) {
              const shortErr =
                reopened.err || new Error("Unexpected end of video stream");
              console.error("video stream ended early:", assetUrl, shortErr.message);
              await writer.abort(shortErr).catch(() => {});
            }
          }
          return;
        }

        const chunkStart = streamPos;
        const chunkEnd = streamPos + value.byteLength - 1;
        streamPos += value.byteLength;
        if (chunkEnd < nextByte) continue;

        const sliceStart = Math.max(0, nextByte - chunkStart);
        const sliceEnd = Math.min(value.byteLength, end - chunkStart + 1);
        if (sliceStart < sliceEnd) {
          const out =
            sliceStart === 0 && sliceEnd === value.byteLength
              ? value
              : value.subarray(sliceStart, sliceEnd);
          nextByte += sliceEnd - sliceStart;
          if (nextByte > end) cancelUpstream();
          try {
            await writer.write(out);
          } catch {
            // Downstream write error means the client disconnected or canceled.
            clientGone = true;
            cancelUpstream();
            return;
          }
        }
      }
      cancelUpstream();
      await writer.close().catch(() => {});
    } catch (err) {
      cancelUpstream();
      if (!clientGone && !signal?.aborted) {
        await writer.abort(err).catch(() => {});
      }
    } finally {
      if (signal && typeof signal.removeEventListener === "function") {
        signal.removeEventListener("abort", onAbort);
      }
      cancelUpstream();
      try {
        writer.releaseLock();
      } catch {}
    }
  })();

  scheduleBackground(ctx, pump);
  return stream.readable;
}

async function loadAsset(env, assetUrl, pathname, signal, { needSize = true } = {}) {
  for (let attempt = 1; attempt <= MAX_ASSET_ATTEMPTS; attempt++) {
    if (signal?.aborted) return { aborted: true };
    try {
      const res = await env.ASSETS.fetch(makeAssetRequest(assetUrl));
      if (!res.ok) return { res, size: null, buffer: null, attempts: attempt };
      const size = resolveKnownSize(res, pathname);
      if (size !== null) return { res, size, buffer: null, attempts: attempt };
      if (!needSize && !res.headers.get("Content-Encoding")) {
        return { res, size: null, buffer: null, attempts: attempt };
      }
      const buffer = await res.arrayBuffer();
      return { res, size: buffer.byteLength, buffer, attempts: attempt };
    } catch (err) {
      if (signal?.aborted) return { aborted: true };
      if (!isNetworkLost(err)) throw err;
      if (attempt === MAX_ASSET_ATTEMPTS) {
        console.error("video asset fetch failed after retries:", assetUrl, err.message);
        return null;
      }
    }
  }
  return null;
}

export async function serveVideo(request, env, ctx) {
  const url = new URL(request.url);
  const pathname = url.pathname;
  const assetUrl = url.origin + pathname;
  const rawRange = request.headers.get("Range");
  const head = request.method === "HEAD";
  const loaded = await loadAsset(env, assetUrl, pathname, request.signal, {
    needSize: Boolean(rawRange || head),
  });
  if (!loaded) {
    return new Response("Temporary video fetch error", {
      status: 503,
      headers: {
        "Content-Type": "text/plain",
        "Cache-Control": "no-store",
        "Retry-After": "1",
      },
    });
  }
  if (loaded.aborted) {
    return new Response(null, {
      status: 499,
      headers: { "Cache-Control": "no-store" },
    });
  }
  const { res, size, buffer, attempts } = loaded;
  if (!res.ok) return res;
  const headers = new Headers(res.headers);
  headers.set("Accept-Ranges", "bytes");
  headers.delete("Content-Encoding");
  const ext = pathname.split(".").pop().toLowerCase();
  if (!headers.get("Content-Type"))
    headers.set("Content-Type", TYPES[ext] || "application/octet-stream");
  headers.set(
    "Cache-Control",
    FINGERPRINTED.test(pathname)
      ? "public, max-age=31536000, immutable"
      : "public, max-age=86400",
  );
  const range = size !== null ? parseRange(rawRange, size) : null;
  if (range === "unsatisfiable") {
    if (!buffer) await res.body?.cancel().catch(() => {});
    headers.set("Content-Range", `bytes */${size}`);
    headers.set("Content-Length", "0");
    return new Response(null, { status: 416, headers });
  }
  if (!range) {
    if (size !== null) headers.set("Content-Length", String(size));
    if (head || size === 0) {
      if (!buffer) await res.body?.cancel().catch(() => {});
      return new Response(null, { status: 200, headers });
    }
    // Pass the untouched native ASSETS body straight through so workerd uses
    // DeferredProxy instead of pumping inside Stage 2 of the fetch handler.
    return new Response(buffer ?? res.body, { status: 200, headers });
  }
  const { start, end } = range;
  headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  headers.set("Content-Length", String(end - start + 1));
  if (head) {
    if (!buffer) await res.body?.cancel().catch(() => {});
    return new Response(null, { status: 206, headers });
  }
  if (buffer) {
    return new Response(new Uint8Array(buffer, start, end - start + 1), {
      status: 206,
      headers,
    });
  }
  if (start === 0 && end === size - 1) {
    // Open full-file ranges (e.g. Chromium's Range: bytes=0-) match the entire
    // asset: hand the native ASSETS stream straight to Response so workerd
    // takes the DeferredProxy path and client disconnects do not surface as
    // uncaught "Network connection lost." exceptions.
    return new Response(res.body, { status: 206, headers });
  }
  const body = streamAssetRange({
    res,
    env,
    assetUrl,
    pathname,
    size,
    start,
    end,
    signal: request.signal,
    ctx,
    initialAttempts: attempts,
  });
  return new Response(body, { status: 206, headers });
}
