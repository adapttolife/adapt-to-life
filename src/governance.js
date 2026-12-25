// Corporate Governance E-Signature Engine for Adapt To Life NFP.
// Completely isolated from public photo waivers (src/waiver.js):
//   - Own D1 database binding (GOV_DB) and optional R2 bucket (GOV_R2)
//   - Permanent write-once, content-addressed storage (never purged)
//   - Concurrency-safe, hash-chained append-only audit log (gov_events)
//   - Per-signer invite tokens (direct link or optional 6-digit email OTP) + HttpOnly SameSite=Strict session
//   - Scanner-safe GET landing pages (GET never mutates or sends codes)
//   - Exact frozen PDF bytes + pdf-lib coordinate stamping (overflow-safe) + embedded original source
//   - Server-enforced sequential signing order (e.g., Mike & Tom -> Alec Director -> Alec Founder Member)
//   - Real delivery to President & Secretary before Transition Time is computed
//   - Ed25519 signed manifest + public key endpoint + attached manifest files + independent inbox anchor
//   - Privacy-free public SHA-256 verification (zero PII exposed)

import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { cfSend, houseShell } from "./email.js";
import { mailConfigured } from "./mail-transport.js";
import { overFormLimit } from "./turnstile.js";
import { getGoogleAccessToken } from "./google.js";
import { fetchWaiverPdfBytes } from "./waiver.js";
import { withD1Retry } from "./d1_retry.js";

const COOKIE_HTTPS = "__Host-gov";
const COOKIE_LOCAL = "gov_sess";
const INVITE_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const CODE_TTL_MS = 10 * 60 * 1000;
const SESSION_TTL_MS = 60 * 60 * 1000; // 60 minutes (comfortable for reading 15-page packets)
const MAX_CODE_ATTEMPTS = 5;
const CHUNK_SIZE = 512 * 1024;
const MAX_SOURCE_PDF_BYTES = 4 * 1024 * 1024; // 4 MB cap keeps pdf-lib + attach safely inside 128 MB Worker RAM
const MAX_SIGN_BODY_BYTES = 1 * 1024 * 1024;
const MAX_SIG_BYTES = 500 * 1024;
const MAX_PNG_W = 4000;
const MAX_PNG_H = 2000;
const MAX_EMAIL_ATTEMPTS = 8;
const MAX_DRIVE_ATTEMPTS = 20;
const STALE_LOCK_MS = 15 * 60 * 1000;
const STALE_FINALIZE_MS = 10 * 60 * 1000;
const EMAIL_RETRY_WINDOW_MS = 20 * 60 * 60 * 1000; // stay safely inside Resend's 24h idempotency window
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_KINDS = new Set(["signature", "date", "name", "title", "text"]);

export const CONSENT_STATEMENTS = [
  "I have read every page of this document.",
  "I agree to sign electronically and receive copies by email. My electronic signature has the same legal effect as a handwritten one (805 ILCS 105/101.80(p); 815 ILCS 333/7). I may ask to sign on paper instead.",
];
const CONSENT_VERBATIM = CONSENT_STATEMENTS.join(" ");

const enc = new TextEncoder();

// ---------------------------------------------------------------------------
// Security headers (applied to every /gov/* response)
// ---------------------------------------------------------------------------
function secHeaders(extra = {}, { allowSameOriginFrame = false, isHtml = false } = {}) {
  const csp = isHtml
    ? "default-src 'self'; script-src 'self' 'unsafe-inline'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
    : allowSameOriginFrame
      ? "frame-ancestors 'self'"
      : "frame-ancestors 'none'";
  return {
    "X-Robots-Tag": "noindex, nofollow, noarchive",
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": csp,
    ...extra,
  };
}

function json(obj, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: secHeaders({ "Content-Type": "application/json", ...extraHeaders }),
  });
}

function checkSameOrigin(request, url) {
  const origin = request.headers.get("Origin");
  if (!origin) return true; // non-browser / direct client
  return origin === url.origin;
}

// ---------------------------------------------------------------------------
// Crypto helpers
// ---------------------------------------------------------------------------
function randomHex(byteLength = 32) {
  const b = new Uint8Array(byteLength);
  crypto.getRandomValues(b);
  return Array.from(b, (v) => v.toString(16).padStart(2, "0")).join("");
}

function randomSixDigitCode() {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(arr[0] % 1_000_000).padStart(6, "0");
}

export async function sha256Hex(data) {
  const bytes = typeof data === "string" ? enc.encode(data) : toUint8Array(data);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(String(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(String(message)));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(a, b) {
  const sa = String(a || "");
  const sb = String(b || "");
  if (sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  return diff === 0;
}

function safeB64ToBytes(b64) {
  try {
    const clean = String(b64 || "").replace(/\s+/g, "");
    if (!clean) return null;
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function bytesToB64Url(bytes) {
  let s = "";
  const u8 = toUint8Array(bytes);
  for (let i = 0; i < u8.length; i += 8192)
    s += String.fromCharCode(...u8.subarray(i, i + 8192));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64UrlToBytes(str) {
  let s = String(str || "").replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  return safeB64ToBytes(s) || new Uint8Array(0);
}

function toUint8Array(v) {
  if (v instanceof Uint8Array) return v;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  if (Array.isArray(v)) return new Uint8Array(v);
  return new Uint8Array(0);
}

function toArrayBuffer(u8) {
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
}

// Validate PNG signature + IHDR dimensions BEFORE calling pdf-lib (prevents decompression bomb).
function parsePngDimensions(bytes) {
  if (bytes.byteLength < 24) return null;
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < 8; i++) if (bytes[i] !== sig[i]) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  if (!width || !height || width > MAX_PNG_W || height > MAX_PNG_H) return null;
  return { width, height };
}

export function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  const keys = Object.keys(value).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(value[k])).join(",") + "}";
}

async function loadEd25519Key(env) {
  if (!env.GOV_ED25519_PRIVATE) return null;
  const jwk =
    typeof env.GOV_ED25519_PRIVATE === "string"
      ? JSON.parse(env.GOV_ED25519_PRIVATE)
      : env.GOV_ED25519_PRIVATE;
  const privKey = await crypto.subtle.importKey("jwk", jwk, { name: "Ed25519" }, false, ["sign"]);
  const pubJwk = { kty: jwk.kty, crv: jwk.crv, x: jwk.x };
  const pubJwkJson = canonicalJson(pubJwk);
  const pubFingerprint = await sha256Hex(pubJwkJson);
  return { privKey, pubJwk, pubJwkJson, pubFingerprint };
}

async function signManifest(env, manifestObj) {
  const manifestJson = canonicalJson(manifestObj);
  const loaded = await loadEd25519Key(env);
  if (!loaded) {
    throw new Error("GOV_ED25519_PRIVATE is required to sign the execution manifest");
  }
  const sigBuf = await crypto.subtle.sign("Ed25519", loaded.privKey, enc.encode(manifestJson));
  return {
    manifestJson,
    manifestSig: bytesToB64Url(new Uint8Array(sigBuf)),
    pubFingerprint: loaded.pubFingerprint,
    pubJwkJson: loaded.pubJwkJson,
  };
}

export async function verifySignedManifest(manifestJson, manifestSig, pubJwk) {
  if (!manifestJson || !manifestSig || !pubJwk) return false;
  const jwk = typeof pubJwk === "string" ? JSON.parse(pubJwk) : pubJwk;
  const pubKey = await crypto.subtle.importKey(
    "jwk",
    { kty: jwk.kty, crv: jwk.crv, x: jwk.x },
    { name: "Ed25519" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify("Ed25519", pubKey, b64UrlToBytes(manifestSig), enc.encode(manifestJson));
}

// ---------------------------------------------------------------------------
// Date formatting (America/Chicago + UTC ISO; fail closed rather than silently stamping UTC)
// ---------------------------------------------------------------------------
function formatCentral(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) throw new Error(`Invalid timestamp: ${iso}`);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(d);
}

function formatCentralDateOnly(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) throw new Error(`Invalid timestamp: ${iso}`);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(d);
}

function pdfSafe(s) {
  return String(s ?? "")
    .replace(/[\u2018\u2019\u2032]/g, "'")
    .replace(/[\u201C\u201D\u2033]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u00A0/g, " ")
    .replace(/\u00B7/g, "|")
    .replace(/[^\x20-\x7E\r\n]/g, "?");
}

function maskEmail(email) {
  const [user, domain] = String(email || "").split("@");
  if (!domain) return "***";
  const head = user.length <= 2 ? user[0] || "*" : user.slice(0, 2);
  return `${head}***@${domain}`;
}

function esc(s) {
  return String(s ?? "").replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
}

// ---------------------------------------------------------------------------
// Write-once, content-addressed blob storage (idempotent on retry)
// ---------------------------------------------------------------------------
async function putBlob(env, key, bytes) {
  const u8 = toUint8Array(bytes);
  const sha = await sha256Hex(u8);
  if (env.GOV_R2) {
    const existing = await env.GOV_R2.head(key);
    if (existing) {
      if (existing.customMetadata?.sha256 === sha) return { sha256: sha, byteLength: u8.byteLength };
      throw new Error(`Immutable blob collision on R2 key ${key}`);
    }
    await env.GOV_R2.put(key, u8, {
      onlyIf: { etagDoesNotMatch: "*" },
      customMetadata: { sha256: sha, byte_length: String(u8.byteLength) },
    });
    return { sha256: sha, byteLength: u8.byteLength };
  }
  const db = env.GOV_DB;
  const totalChunks = Math.max(1, Math.ceil(u8.byteLength / CHUNK_SIZE));
  const at = new Date().toISOString();
  const stmts = [];
  for (let i = 0; i < totalChunks; i++) {
    const slice = u8.subarray(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
    stmts.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO gov_blobs (blob_key, chunk_index, total_chunks, byte_length, sha256, data, created_at)
           VALUES (?,?,?,?,?,?,?)`,
        )
        .bind(key, i, totalChunks, u8.byteLength, sha, toArrayBuffer(slice), at),
    );
  }
  await db.batch(stmts);
  // Confirm stored SHA matches (handles idempotent retries cleanly, rejects conflicting content).
  const check = await db
    .prepare("SELECT sha256, COUNT(*) AS cnt FROM gov_blobs WHERE blob_key = ?")
    .bind(key)
    .first();
  if (!check || check.sha256 !== sha || Number(check.cnt) !== totalChunks) {
    throw new Error(`Immutable blob integrity conflict on ${key}`);
  }
  return { sha256: sha, byteLength: u8.byteLength };
}

async function getBlob(env, key) {
  if (!key) return null;
  if (env.GOV_R2) {
    const obj = await env.GOV_R2.get(key);
    if (!obj) return null;
    return new Uint8Array(await obj.arrayBuffer());
  }
  const rows =
    (
      await env.GOV_DB.prepare(
        "SELECT chunk_index, total_chunks, byte_length, sha256, data FROM gov_blobs WHERE blob_key = ? ORDER BY chunk_index ASC",
      )
        .bind(key)
        .all()
    ).results || [];
  if (!rows.length) return null;
  const expectedTotal = Number(rows[0].total_chunks);
  if (rows.length !== expectedTotal) throw new Error(`Incomplete blob: ${key}`);
  const out = new Uint8Array(Number(rows[0].byte_length));
  let offset = 0;
  for (const r of rows) {
    const chunk = toUint8Array(r.data);
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const actualSha = await sha256Hex(out);
  if (actualSha !== rows[0].sha256) throw new Error(`Corrupt blob checksum: ${key}`);
  return out;
}

// ---------------------------------------------------------------------------
// Concurrency-safe, append-only hash-chained audit events (retries on UNIQUE)
// ---------------------------------------------------------------------------
async function appendEvent(db, { envelopeId, signerId = null, type, at, ip = "", ua = "", data = {} }) {
  const dataJson = canonicalJson(data);
  const cleanUa = (ua || "").slice(0, 300);
  for (let attempt = 0; attempt < 12; attempt++) {
    const prev = await db
      .prepare("SELECT hash FROM gov_events WHERE envelope_id = ? ORDER BY seq DESC LIMIT 1")
      .bind(envelopeId)
      .first();
    const prevHash = prev?.hash || "0".repeat(64);
    const payload = canonicalJson({
      envelope_id: envelopeId,
      signer_id: signerId,
      type,
      at,
      ip: ip || "",
      user_agent: cleanUa,
      data_json: dataJson,
      prev_hash: prevHash,
    });
    const hash = await sha256Hex(prevHash + "|" + payload);
    try {
      await db
        .prepare(
          `INSERT INTO gov_events (envelope_id, signer_id, type, at, ip, user_agent, data_json, prev_hash, hash)
           VALUES (?,?,?,?,?,?,?,?,?)`,
        )
        .bind(envelopeId, signerId, type, at, ip || "", cleanUa, dataJson, prevHash, hash)
        .run();
      return hash;
    } catch (err) {
      const msg = String(err?.message || err);
      if (/UNIQUE constraint failed/i.test(msg) && attempt < 11) continue;
      throw err;
    }
  }
  throw new Error("Could not append hash-chained event after concurrent retries");
}

export async function verifyEventChain(db, envelopeId) {
  const rows =
    (
      await db
        .prepare("SELECT * FROM gov_events WHERE envelope_id = ? ORDER BY seq ASC")
        .bind(envelopeId)
        .all()
    ).results || [];
  let expectedPrev = "0".repeat(64);
  for (const r of rows) {
    if (r.prev_hash !== expectedPrev) return { ok: false, brokenAtSeq: r.seq };
    const payload = canonicalJson({
      envelope_id: r.envelope_id,
      signer_id: r.signer_id ?? null,
      type: r.type,
      at: r.at,
      ip: r.ip || "",
      user_agent: r.user_agent || "",
      data_json: r.data_json,
      prev_hash: r.prev_hash,
    });
    const computed = await sha256Hex(r.prev_hash + "|" + payload);
    if (computed !== r.hash) return { ok: false, brokenAtSeq: r.seq };
    expectedPrev = r.hash;
  }
  return { ok: true, count: rows.length, headHash: expectedPrev };
}

// ---------------------------------------------------------------------------
// Session & Admin auth helpers
// ---------------------------------------------------------------------------
async function requireAdmin(request, env) {
  if (!env.GOV_ADMIN_TOKEN) return false;
  const auth = request.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return false;
  const supplied = auth.slice(7).trim();
  const [a, b] = await Promise.all([sha256Hex(supplied), sha256Hex(env.GOV_ADMIN_TOKEN)]);
  return constantTimeEqual(a, b);
}

function cookieName(url) {
  return url.protocol === "https:" ? COOKIE_HTTPS : COOKIE_LOCAL;
}

function parseCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(name + "=")) return trimmed.slice(name.length + 1);
  }
  return "";
}

async function createSession(env, url, signerId, ip, ua) {
  const raw = randomHex(32);
  const idHash = await sha256Hex(raw);
  const at = new Date().toISOString();
  const exp = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  await env.GOV_DB.prepare(
    "INSERT INTO gov_sessions (id_hash, signer_id, expires_at, ip, user_agent, created_at) VALUES (?,?,?,?,?,?)",
  )
    .bind(idHash, signerId, exp, ip || "", (ua || "").slice(0, 300), at)
    .run();
  const name = cookieName(url);
  const secure = url.protocol === "https:" ? "; Secure" : "";
  const cookie = `${name}=${raw}; HttpOnly${secure}; SameSite=Strict; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`;
  return { cookie, expiresAt: exp };
}

async function requireSignerSession(request, env, url) {
  const raw = parseCookie(request, cookieName(url));
  if (!raw || raw.length > 128) return null;
  const idHash = await sha256Hex(raw);
  const at = new Date().toISOString();
  const row = await env.GOV_DB.prepare(
    `SELECT s.signer_id, gs.*, ge.title AS envelope_title, ge.status AS envelope_status,
            ge.source_key, ge.source_sha256, ge.source_pages, ge.field_map_json,
            ge.field_map_sha256, ge.executed_key, ge.executed_sha256, ge.records_email,
            ge.president_email, ge.secretary_email, ge.notify_on_transition_json,
            ge.legal_authority_line, ge.prepared_by, ge.operator_label, ge.code_version,
            ge.gate, ge.transition_time, ge.depends_on_envelope_id
     FROM gov_sessions s
     JOIN gov_signers gs ON gs.id = s.signer_id
     JOIN gov_envelopes ge ON ge.id = gs.envelope_id
     WHERE s.id_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ?`,
  )
    .bind(idHash, at)
    .first();
  return row || null;
}

async function isStepUnlocked(db, envelopeId, step) {
  const blocker = await db
    .prepare("SELECT COUNT(*) AS cnt FROM gov_signers WHERE envelope_id = ? AND step < ? AND status <> 'signed'")
    .bind(envelopeId, step)
    .first();
  return Number(blocker?.cnt || 0) === 0;
}

// ---------------------------------------------------------------------------
// Email outbox (tracked, retryable, secret-scrubbing on invite/code, never BCC hello@)
// ---------------------------------------------------------------------------
function govFrom(env) {
  return env.GOV_FROM || "Adapt To Life Corporate Records <records@mail.adapttolife.org>";
}

async function enqueueEmail(
  env,
  {
    envelopeId,
    signerId = null,
    kind,
    toEmail,
    replyToEmail = "",
    subject,
    textBody,
    htmlBody,
    attachmentKey = null,
    attachmentName = null,
    extraFiles = null,
  },
) {
  const id = crypto.randomUUID();
  const at = new Date().toISOString();
  await env.GOV_DB.prepare(
    `INSERT INTO gov_email_outbox
      (id, envelope_id, signer_id, kind, to_email, reply_to_email, subject, text_body, html_body,
       attachment_key, attachment_name, extra_files_json, status, attempts, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'pending',0,?)`,
  )
    .bind(
      id,
      envelopeId,
      signerId,
      kind,
      toEmail,
      replyToEmail || "",
      subject,
      textBody,
      htmlBody,
      attachmentKey,
      attachmentName,
      extraFiles ? JSON.stringify(extraFiles) : null,
      at,
    )
    .run();
  return processGovEmail(env, id);
}

async function processGovEmail(env, id) {
  const db = env.GOV_DB;
  const at = new Date().toISOString();
  const row = await db
    .prepare(
      `UPDATE gov_email_outbox
       SET status = 'running', attempts = attempts + 1, claimed_at = ?
       WHERE id = ? AND status = 'pending' AND (next_attempt_at IS NULL OR next_attempt_at <= ?)
       RETURNING *`,
    )
    .bind(at, id, at)
    .first();
  if (!row) return { status: "skipped" };

  try {
    if (!mailConfigured(env)) throw new Error("Mail transport not configured");
    const msg = {
      from: govFrom(env),
      to: row.to_email,
      subject: row.subject,
      text: row.text_body,
      html: row.html_body,
      idempotencyKey: `gov-email-${row.id}`,
      tags: { brand: "adapttolife", kind: `gov_${row.kind}` },
    };
    if (row.reply_to_email) msg.replyTo = row.reply_to_email;
    const attachments = [];
    if (row.attachment_key) {
      const bytes = await getBlob(env, row.attachment_key);
      if (!bytes?.byteLength) throw new Error("Attachment blob missing");
      attachments.push({
        filename: row.attachment_name || "document.pdf",
        content: toArrayBuffer(bytes),
        type: "application/pdf",
        disposition: "attachment",
      });
    }
    if (row.extra_files_json) {
      for (const ef of JSON.parse(row.extra_files_json)) {
        const bytes = enc.encode(String(ef.content || ""));
        attachments.push({
          filename: ef.filename,
          content: toArrayBuffer(bytes),
          type: ef.type || "application/json",
          disposition: "attachment",
        });
      }
    }
    if (attachments.length) msg.attachments = attachments;

    const res = await cfSend(env, msg);
    const sentAt = new Date().toISOString();
    const providerId = String(res?.messageId || res?.id || (res?.dropped ? "dropped-nonprod" : "accepted"));

    // Scrub raw invite tokens & OTP codes from D1 immediately once sent so secrets never rest in DB.
    if (row.kind === "invite" || row.kind === "code") {
      const safeSubj = row.kind === "code" ? "Verification code sent (redacted)" : row.subject;
      await db
        .prepare(
          `UPDATE gov_email_outbox
           SET status='sent', provider_id=?, sent_at=?, last_error=NULL,
               subject=?, text_body='[redacted after send]', html_body='[redacted after send]'
           WHERE id=?`,
        )
        .bind(providerId, sentAt, safeSubj, id)
        .run();
    } else {
      await db
        .prepare("UPDATE gov_email_outbox SET status='sent', provider_id=?, sent_at=?, last_error=NULL WHERE id=?")
        .bind(providerId, sentAt, id)
        .run();
    }
    // If this was a corporate records delivery, check whether ALL required records recipients are now accepted.
    if (row.kind === "records_delivery" && row.signer_id) {
      await reconcileSignerDelivery(env, row.envelope_id, row.signer_id);
    }
    return { status: "sent", providerId, sentAt };
  } catch (err) {
    const errText = String(err?.message || err).slice(0, 400);
    const createdAgeMs = Date.now() - new Date(row.created_at).getTime();
    const failedOut = Number(row.attempts) >= MAX_EMAIL_ATTEMPTS || createdAgeMs >= EMAIL_RETRY_WINDOW_MS;
    const delayMs = Math.min(60 * 60 * 1000, 60_000 * Math.pow(2, Number(row.attempts) - 1));
    const nextAt = failedOut ? null : new Date(Date.now() + delayMs).toISOString();
    if (failedOut && (row.kind === "invite" || row.kind === "code")) {
      const safeSubj = row.kind === "code" ? "Verification code failed (redacted)" : row.subject;
      await db
        .prepare(
          `UPDATE gov_email_outbox
           SET status='failed', last_error=?, next_attempt_at=NULL,
               subject=?, text_body='[redacted after failure]', html_body='[redacted after failure]'
           WHERE id=?`,
        )
        .bind(errText, safeSubj, id)
        .run();
    } else {
      await db
        .prepare("UPDATE gov_email_outbox SET status=?, last_error=?, next_attempt_at=? WHERE id=?")
        .bind(failedOut ? "failed" : "pending", errText, nextAt, id)
        .run();
    }
    return { status: failedOut ? "failed" : "pending", error: errText };
  }
}

// Marks a signer's delivered_at ONLY once every required records_delivery email has been accepted by the mail provider.
async function reconcileSignerDelivery(env, envelopeId, signerId, ip = "", ua = "") {
  const db = env.GOV_DB;
  const rows =
    (
      await db
        .prepare(
          `SELECT to_email, status, sent_at, provider_id
           FROM gov_email_outbox
           WHERE envelope_id = ? AND signer_id = ? AND kind = 'records_delivery'`,
        )
        .bind(envelopeId, signerId)
        .all()
    ).results || [];
  if (!rows.length) return null;
  if (rows.some((r) => r.status !== "sent" || !r.sent_at)) return null;

  const sentTimes = rows.map((r) => r.sent_at).sort();
  const deliveredAt = sentTimes[sentTimes.length - 1];
  const providerIds = rows.map((r) => r.provider_id).filter(Boolean);
  const provSummary = providerIds.join(",");

  const upd = await db
    .prepare("UPDATE gov_signers SET delivered_at = ?, delivery_provider_id = ? WHERE id = ? AND delivered_at IS NULL")
    .bind(deliveredAt, provSummary, signerId)
    .run();
  if (Number(upd?.meta?.changes || 0) === 1) {
    const sRow = await db.prepare("SELECT role_key FROM gov_signers WHERE id = ?").bind(signerId).first();
    await appendEvent(db, {
      envelopeId,
      signerId,
      type: "signer.delivered",
      at: deliveredAt,
      ip,
      ua,
      data: {
        role_key: sRow?.role_key || "",
        delivered_to: rows.map((r) => r.to_email),
        provider_ids: providerIds,
      },
    });
  }
  return deliveredAt;
}

// ---------------------------------------------------------------------------
// PDF Stamping (overflow-safe) & Deterministic Multi-Signer Certificate Builder
// ---------------------------------------------------------------------------
function wrapText(text, font, size, maxWidth) {
  const safe = pdfSafe(text);
  const out = [];
  for (const para of safe.split(/\r?\n/)) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) {
      out.push("");
      continue;
    }
    let line = words[0];
    for (let i = 1; i < words.length; i++) {
      const test = line + " " + words[i];
      if (font.widthOfTextAtSize(test, size) <= maxWidth) {
        line = test;
      } else {
        out.push(line);
        line = words[i];
      }
    }
    out.push(line);
  }
  return out;
}

async function applySignerStamps(pdf, font, bold, signer, fieldMap, sigPngBytes) {
  const fields = fieldMap.filter((f) => f.role === signer.role_key);
  const values = signer.fields_json ? JSON.parse(signer.fields_json) : {};
  const pages = pdf.getPages();
  const ink = rgb(0.08, 0.08, 0.12);
  const stampedPages = new Set();

  const embeddedPng = await pdf.embedPng(sigPngBytes);

  for (const f of fields) {
    const pageIdx = Number(f.page) - 1;
    if (pageIdx < 0 || pageIdx >= pages.length) {
      throw new Error(`Field ${f.key} references out-of-range page ${f.page}`);
    }
    const page = pages[pageIdx];
    stampedPages.add(pageIdx);
    const { x, y, w = 180, h = 24 } = f.rect;

    if (f.kind === "signature") {
      const aspect = embeddedPng.width / Math.max(1, embeddedPng.height);
      let drawW = w;
      let drawH = drawW / aspect;
      if (drawH > h) {
        drawH = h;
        drawW = drawH * aspect;
      }
      page.drawImage(embeddedPng, { x, y, width: drawW, height: drawH });
    } else if (f.kind === "date") {
      const dateStr = `${formatCentralDateOnly(signer.signed_at)} (CT)`;
      page.drawText(pdfSafe(dateStr), { x, y, size: f.size || 9.5, font, color: ink });
    } else if (f.kind === "name") {
      page.drawText(pdfSafe(signer.person_name), { x, y, size: f.size || 10, font, color: ink });
    } else if (f.kind === "title") {
      page.drawText(pdfSafe(signer.capacity_label), { x, y, size: f.size || 9.5, font, color: ink });
    } else if (f.kind === "text") {
      const val = String(values[f.key] ?? "").trim();
      const fontSize = f.size || 9.5;
      const lineStep = fontSize + 3;
      const maxLines = Math.max(1, Math.floor(h / lineStep));
      const lines = wrapText(val, bold, fontSize, w);
      // Overflow guard: NEVER overprint onto adjacent paragraphs or signature lines.
      if (lines.length > maxLines) {
        page.drawText("See Audit Certificate", { x, y, size: fontSize, font: bold, color: ink });
      } else {
        let cy = y;
        for (const l of lines) {
          page.drawText(l, { x, y: cy, size: fontSize, font: bold, color: ink });
          cy -= lineStep;
        }
      }
    }
  }
  return stampedPages;
}

function stampAuditFooters(pdf, font, envelopeId, label, sourceSha, pageIndices) {
  const pages = pdf.getPages();
  const grey = rgb(0.45, 0.45, 0.48);
  const stamp = pdfSafe(
    `E-Signed | Envelope ${envelopeId.slice(0, 8)} | ${label} | Source SHA-256 ${sourceSha.slice(0, 16)}...`,
  );
  for (const idx of pageIndices) {
    const p = pages[idx];
    if (p) p.drawText(stamp, { x: 56, y: 18, size: 7, font, color: grey });
  }
}

function signerUsedEmailOtp(signer, events) {
  return (events || []).some((e) => e.signer_id === signer.id && e.type === "signer.verified");
}

function appendCertificatePages(
  pdf,
  font,
  bold,
  { envelope, signers, fieldMap, events, mode, headHash, pubFp, pubJwkJson, completedAt, transitionBasis },
) {
  const M = 50;
  const W = 612 - M * 2;
  const ink = rgb(0.08, 0.08, 0.1);
  const orange = rgb(0.909, 0.341, 0.164);
  const grey = rgb(0.42, 0.42, 0.45);
  const rule = rgb(0.84, 0.82, 0.78);

  const cur = { page: pdf.addPage([612, 792]), y: 792 - M };
  const np = () => {
    cur.page = pdf.addPage([612, 792]);
    cur.y = 792 - M;
  };
  const need = (h) => {
    if (cur.y - h < M + 22) np();
  };
  const para = (text, { size = 9, f = font, color = ink, gap = 4.5, x = M } = {}) => {
    for (const l of wrapText(text, f, size, W - (x - M))) {
      need(size + 4);
      cur.page.drawText(l, { x, y: cur.y, size, font: f, color });
      cur.y -= size + 3.2;
    }
    cur.y -= gap;
  };
  const kv = (k, v) => {
    const kLines = wrapText(String(k ?? ""), bold, 8.2, 145);
    const vLines = wrapText(String(v ?? "n/a"), font, 8.8, W - 155);
    const rowCount = Math.max(kLines.length, vLines.length);
    need(rowCount * 12 + 4);
    for (let i = 0; i < rowCount; i++) {
      if (i > 0) need(12.5);
      if (kLines[i]) cur.page.drawText(kLines[i], { x: M, y: cur.y, size: 8.2, font: bold, color: grey });
      if (vLines[i]) cur.page.drawText(vLines[i], { x: M + 155, y: cur.y, size: 8.8, font, color: ink });
      cur.y -= 12;
    }
    cur.y -= 1.8;
  };

  para(
    mode === "executed"
      ? "ADAPT TO LIFE NFP | COMPLETE EXECUTION & AUDIT CERTIFICATE"
      : "ADAPT TO LIFE NFP | COUNTERPART SIGNATURE CERTIFICATE",
    { size: 12, f: bold, color: orange, gap: 4 },
  );
  para(envelope.title, { size: 10.5, f: bold, gap: 6 });
  cur.page.drawLine({ start: { x: M, y: cur.y }, end: { x: 612 - M, y: cur.y }, thickness: 1.2, color: orange });
  cur.y -= 11;

  kv("Envelope ID", envelope.id);
  kv("Status", mode === "executed" ? "Completed (Fully Executed)" : "Signed Counterpart");
  if (envelope.prepared_by) kv("Prepared & Sent By", envelope.prepared_by);
  kv("Source PDF Pages", String(envelope.source_pages));
  kv("Source PDF SHA-256", envelope.source_sha256);
  kv("Field Map SHA-256", envelope.field_map_sha256);
  kv("Operator / System", `${envelope.operator_label || "Adapt To Life NFP"} (build: ${envelope.code_version || "untagged"})`);
  kv("Corporate Records Email", envelope.records_email);
  if (envelope.part_a_effective_at) {
    kv("Part A Effective At", `${formatCentral(envelope.part_a_effective_at)} (${envelope.part_a_effective_at})`);
  }
  if (envelope.part_b_effective_at) {
    kv("Part B Effective At", `${formatCentral(envelope.part_b_effective_at)} (${envelope.part_b_effective_at})`);
  }
  if (completedAt) {
    kv("Completed At", `${formatCentral(completedAt)} (${completedAt})`);
  }
  if (envelope.transition_time) {
    kv("Transition Time", `${formatCentral(envelope.transition_time)} (${envelope.transition_time})`);
  }
  if (transitionBasis) {
    kv("Transition Time Basis", transitionBasis);
  }
  if (headHash) kv("Event Chain Head SHA-256", headHash);
  if (pubFp) kv("Ed25519 Public Key FP", pubFp);
  if (pubJwkJson) kv("Ed25519 Public JWK", pubJwkJson);
  cur.y -= 5;

  const fieldLabelMap = new Map((fieldMap || []).map((f) => [f.key, f.label || f.key]));

  for (const s of signers) {
    need(140);
    cur.page.drawLine({ start: { x: M, y: cur.y }, end: { x: 612 - M, y: cur.y }, thickness: 0.5, color: rule });
    cur.y -= 11;
    para(`SIGNER: ${s.person_name} (${s.capacity_label}), Step ${s.step}`, { size: 9.8, f: bold, gap: 4 });
    const usedOtp = signerUsedEmailOtp(s, events);
    kv("Role Key", s.role_key);
    kv(usedOtp ? "Verified Email" : "Signer Email", s.email);
    if (s.signing_summary) kv("Signing Notice Shown", s.signing_summary);
    const placements = (fieldMap || [])
      .filter((f) => f.role === s.role_key && f.kind === "signature")
      .map((f) => `${f.label || f.key} (p. ${f.page})`);
    if (placements.length) kv("Signature Placements", placements.join("; "));
    kv(
      "Auth Method",
      usedOtp
        ? "Unique 256-bit invite token + 6-digit email OTP + HttpOnly SameSite=Strict session"
        : "Unique 256-bit private invite token (direct link) + HttpOnly SameSite=Strict session",
    );
    kv("Invited At", s.invited_at ? `${formatCentral(s.invited_at)} (${s.invited_at})` : "n/a");
    kv(
      usedOtp ? "Email Verified At" : "Session Opened At",
      s.verified_at ? `${formatCentral(s.verified_at)} (${s.verified_at})` : "n/a",
    );
    kv("Reported Viewed", `${s.pages_viewed}/${envelope.source_pages} pages at ${s.viewed_at ? formatCentral(s.viewed_at) : "n/a"}`);
    kv("E-Sign Consent At", s.consent_at ? `${formatCentral(s.consent_at)} (${s.consent_at})` : "n/a");
    kv("Consent Text Shown", s.consent_text || CONSENT_VERBATIM);
    kv("Signed At", s.signed_at ? `${formatCentral(s.signed_at)} (${s.signed_at})` : "n/a");
    kv(
      "Delivered to Records",
      s.delivered_at
        ? `Accepted by mail provider at ${formatCentral(s.delivered_at)} (${s.delivered_at})${s.delivery_provider_id ? ` [mail id: ${s.delivery_provider_id}]` : ""}`
        : "Pending mail-provider acceptance for corporate records",
    );
    kv(
      "Signature Method",
      `${s.signature_type || "drawn"}${s.typed_signature_text ? ` ("${s.typed_signature_text}")` : ""} (image SHA-256: ${(s.sig_sha256 || "").slice(0, 24)}...)`,
    );
    if (s.fields_json) {
      const fvals = JSON.parse(s.fields_json);
      for (const [k, v] of Object.entries(fvals)) {
        kv("Disclosure", `${fieldLabelMap.get(k) || k}: "${v}"`);
      }
    }
    if (s.counterpart_sha256) kv("Counterpart PDF SHA-256", s.counterpart_sha256);
    kv("IP & Location", `${s.ip || "n/a"} (${[s.city, s.region, s.country].filter(Boolean).join(", ") || "n/a"})`);
    kv("Device / User-Agent", s.user_agent || "n/a");
    cur.y -= 3;
  }

  const attestations = (events || []).filter((e) => e.type === "admin.identity_attested");
  if (attestations.length) {
    need(36);
    cur.page.drawLine({ start: { x: M, y: cur.y }, end: { x: 612 - M, y: cur.y }, thickness: 0.5, color: rule });
    cur.y -= 11;
    para("OUTSIDE IDENTITY & CONFIRMATION ATTESTATIONS", { size: 9.2, f: bold, gap: 4 });
    for (const a of attestations) {
      const d = JSON.parse(a.data_json || "{}");
      para(`- ${formatCentral(a.at)}: ${d.note || "(no note)"} [recorded by ${d.attested_by || "admin"}]`, { size: 8.4, gap: 2.5 });
    }
  }

  need(95);
  cur.y -= 6;
  cur.page.drawLine({ start: { x: M, y: cur.y }, end: { x: 612 - M, y: cur.y }, thickness: 0.5, color: rule });
  cur.y -= 10;
  const rawAuth = String(envelope.legal_authority_line || "").trim();
  const authLine = rawAuth ? ` ${rawAuth.endsWith(".") ? rawAuth : rawAuth + "."}` : "";
  para(
    `LEGAL & VERIFICATION NOTICE: Each signer agreed to sign electronically. Electronic writings and signatures are used as permitted by 805 ILCS 105/101.80(p) and the Illinois Uniform Electronic Transactions Act (815 ILCS 333/1 et seq.). The authority for each action is stated in the signed document.${authLine} Adapt To Life NFP operates this system and its President, a signer, administers it. Each signer is emailed their signed copy and its SHA-256 at signing, and the executed file, signed manifest and public key at completion. To verify this file, compute its SHA-256 and compare it with the completion email and the signed manifest.`,
    { size: 7.8, color: grey, gap: 8 },
  );

  if (mode === "executed") {
    need(45);
    para(
      "SECRETARY CUSTODIAN RECORD: Filed in the permanent corporate minute book of Adapt To Life NFP by: _______________________________ (Secretary)   Date: _______________",
      { size: 8.2, color: ink, gap: 2 },
    );
  }
}

async function buildCounterpartPdf({ sourceBytes, envelope, signer, fieldMap, sigPngBytes, events, headHash }) {
  const pdf = await PDFDocument.load(sourceBytes);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const stampedPages = await applySignerStamps(pdf, font, bold, signer, fieldMap, sigPngBytes);
  stampAuditFooters(pdf, font, envelope.id, signer.role_key, envelope.source_sha256, stampedPages);
  appendCertificatePages(pdf, font, bold, {
    envelope,
    signers: [signer],
    fieldMap,
    events,
    mode: "counterpart",
    headHash,
    pubFp: null,
    pubJwkJson: null,
    completedAt: null,
    transitionBasis: null,
  });
  const dt = new Date(signer.signed_at);
  pdf.setTitle(pdfSafe(`${envelope.title}: Counterpart (${signer.person_name})`));
  pdf.setProducer("Adapt To Life Governance E-Sign");
  pdf.setCreationDate(dt);
  pdf.setModificationDate(dt);
  return pdf.save();
}

async function buildExecutedPdf({
  env,
  sourceBytes,
  envelope,
  signers,
  fieldMap,
  events,
  headHash,
  pubFp,
  pubJwkJson,
  completedAt,
  transitionBasis,
}) {
  const pdf = await PDFDocument.load(sourceBytes);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const allStampedPages = new Set();

  for (const s of signers) {
    const sigBytes = await getBlob(env, s.sig_key);
    if (!sigBytes?.byteLength) throw new Error(`Missing stored signature PNG for ${s.role_key}`);
    const stamped = await applySignerStamps(pdf, font, bold, s, fieldMap, sigBytes);
    for (const p of stamped) allStampedPages.add(p);
  }
  stampAuditFooters(pdf, font, envelope.id, "EXECUTED", envelope.source_sha256, allStampedPages);
  appendCertificatePages(pdf, font, bold, {
    envelope,
    signers,
    fieldMap,
    events,
    mode: "executed",
    headHash,
    pubFp,
    pubJwkJson,
    completedAt,
    transitionBasis,
  });
  await pdf.attach(sourceBytes, "original-frozen-source.pdf", {
    mimeType: "application/pdf",
    description: `Original untouched source PDF (SHA-256: ${envelope.source_sha256})`,
    creationDate: new Date(envelope.created_at),
    modificationDate: new Date(envelope.created_at),
  });
  const dt = new Date(completedAt);
  pdf.setTitle(pdfSafe(`${envelope.title}: Fully Executed`));
  pdf.setProducer("Adapt To Life Governance E-Sign");
  pdf.setCreationDate(dt);
  pdf.setModificationDate(dt);
  return pdf.save();
}

// ---------------------------------------------------------------------------
// Complete Audit Defense Package (7 artifacts: Executed PDF, Original Source,
// Signed Audit Manifest, Public Key, Counterparts, Audit Report, Offline Verifier)
// ---------------------------------------------------------------------------
function safeRoleFilePart(roleKey) {
  return String(roleKey || "signer").replace(/[^A-Za-z0-9_-]+/g, "_");
}

function counterpartArchiveFileName(signer) {
  return `05_Counterpart_Step${signer.step}_${safeRoleFilePart(signer.role_key)}.pdf`;
}

export const OFFLINE_VERIFIER_SOURCE = `#!/usr/bin/env node
// Standalone Offline Audit Package Verifier for Adapt To Life NFP.
// Zero external dependencies (requires Node.js 18+ built-in fs, path, and Web Crypto).
//
// Usage:
//   node 07_verify_offline.mjs [path-to-audit-package-folder] [--expect-fp <64-hex-pubkey-sha256>]

import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, webcrypto } from "node:crypto";

const subtle = globalThis.crypto?.subtle || webcrypto.subtle;
const enc = new TextEncoder();

function sha256Hex(data) {
  return createHash("sha256").update(data).digest("hex");
}

function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  const keys = Object.keys(value).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(value[k])).join(",") + "}";
}

function b64UrlToBytes(str) {
  const pad = "=".repeat((4 - (str.length % 4)) % 4);
  return new Uint8Array(Buffer.from(str.replace(/-/g, "+").replace(/_/g, "/") + pad, "base64"));
}

function safeRoleFilePart(roleKey) {
  return String(roleKey || "signer").replace(/[^A-Za-z0-9_-]+/g, "_");
}

function parseArgs(argv) {
  let dirArg = "";
  let expectFp = "";
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--expect-fp" && argv[i + 1]) {
      expectFp = String(argv[++i]).trim().toLowerCase();
    } else if (a.startsWith("--expect-fp=")) {
      expectFp = a.slice("--expect-fp=".length).trim().toLowerCase();
    } else if (!a.startsWith("--") && !dirArg) {
      dirArg = a;
    }
  }
  return { dirArg, expectFp };
}

async function main() {
  const defaultDir = dirname(fileURLToPath(import.meta.url));
  const { dirArg, expectFp } = parseArgs(process.argv.slice(2));
  const dir = resolve(dirArg || defaultDir);

  if (expectFp && !/^[0-9a-f]{64}$/.test(expectFp)) {
    console.error("FAIL  --expect-fp must be a 64-character lowercase hexadecimal SHA-256 fingerprint");
    process.exit(1);
  }

  const checks = [];
  const record = (ok, label, detail = "") => {
    checks.push({ ok, label, detail });
    console.log(\`\${ok ? "PASS" : "FAIL"}  \${label}\${detail ? " (" + detail + ")" : ""}\`);
  };

  const manifestPath = resolve(dir, "03_Signed_Audit_Manifest.json");
  const pubKeyPath = resolve(dir, "04_Ed25519_Public_Key.jwk.json");
  const execPdfPath = resolve(dir, "01_Executed_Document_With_Audit_Certificate.pdf");
  const srcPdfPath = resolve(dir, "02_Original_Untouched_Source.pdf");

  if (!existsSync(manifestPath)) {
    console.error(\`FAIL  Missing 03_Signed_Audit_Manifest.json in \${dir}\`);
    process.exit(1);
  }
  if (!existsSync(pubKeyPath)) {
    console.error(\`FAIL  Missing 04_Ed25519_Public_Key.jwk.json in \${dir}\`);
    process.exit(1);
  }

  const bundle = JSON.parse(readFileSync(manifestPath, "utf8"));
  const pubJwk = JSON.parse(readFileSync(pubKeyPath, "utf8"));
  const canonicalPub = canonicalJson({ kty: pubJwk.kty, crv: pubJwk.crv, x: pubJwk.x });
  const computedPubFp = sha256Hex(canonicalPub);

  record(
    computedPubFp === bundle.manifest_pub_fp,
    "Ed25519 public key file matches bundle fingerprint",
    computedPubFp,
  );

  if (expectFp) {
    record(
      computedPubFp === expectFp,
      "Ed25519 public key matches caller-pinned --expect-fp",
      computedPubFp === expectFp ? "pinned key match" : \`expected \${expectFp}, got \${computedPubFp}\`,
    );
  }

  let sigOk = false;
  try {
    const pubKey = await subtle.importKey(
      "jwk",
      { kty: pubJwk.kty, crv: pubJwk.crv, x: pubJwk.x },
      { name: "Ed25519" },
      false,
      ["verify"],
    );
    sigOk = await subtle.verify("Ed25519", pubKey, b64UrlToBytes(bundle.manifest_sig), enc.encode(bundle.manifest_json));
  } catch {
    sigOk = false;
  }
  record(sigOk, "Ed25519 cryptographic signature over canonical manifest");

  const manifest = JSON.parse(bundle.manifest_json);

  if (existsSync(execPdfPath)) {
    const execSha = sha256Hex(readFileSync(execPdfPath));
    record(execSha === manifest.executed_sha256, "Executed PDF SHA-256 matches signed manifest", execSha);
  } else {
    record(false, "01_Executed_Document_With_Audit_Certificate.pdf exists");
  }

  if (existsSync(srcPdfPath)) {
    const srcSha = sha256Hex(readFileSync(srcPdfPath));
    record(srcSha === manifest.source_sha256, "Original untouched source PDF SHA-256 matches signed manifest", srcSha);
  } else {
    record(false, "02_Original_Untouched_Source.pdf exists");
  }

  for (const s of manifest.signers || []) {
    const cpName = \`05_Counterpart_Step\${s.step}_\${safeRoleFilePart(s.role_key)}.pdf\`;
    const cpPath = resolve(dir, cpName);
    if (!existsSync(cpPath)) {
      record(false, \`Counterpart PDF exists for \${s.person_name} (\${cpName})\`);
      continue;
    }
    const cpSha = sha256Hex(readFileSync(cpPath));
    record(
      cpSha === s.counterpart_sha256,
      \`Counterpart PDF SHA-256 for \${s.person_name} (\${s.capacity_label})\`,
      cpSha,
    );
  }

  const events = Array.isArray(bundle.events) ? bundle.events : [];
  let expectedPrev = "0".repeat(64);
  let chainOk = events.length > 0;
  let sawManifestHead = false;
  let brokenSeq = null;
  for (const ev of events) {
    if (ev.prev_hash !== expectedPrev) {
      chainOk = false;
      brokenSeq = ev.seq;
      break;
    }
    const payload = canonicalJson({
      envelope_id: ev.envelope_id,
      signer_id: ev.signer_id ?? null,
      type: ev.type,
      at: ev.at,
      ip: ev.ip || "",
      user_agent: ev.user_agent || "",
      data_json: ev.data_json,
      prev_hash: ev.prev_hash,
    });
    const computed = sha256Hex(ev.prev_hash + "|" + payload);
    if (computed !== ev.hash) {
      chainOk = false;
      brokenSeq = ev.seq;
      break;
    }
    if (computed === manifest.event_chain_head) sawManifestHead = true;
    expectedPrev = computed;
  }
  record(
    chainOk && sawManifestHead,
    "Append-only SHA-256 audit event chain intact and anchored to signed manifest",
    chainOk ? \`\${events.length} verified events\` : \`broken at seq \${brokenSeq}\`,
  );

  const failed = checks.filter((c) => !c.ok);
  console.log("");
  if (failed.length === 0) {
    console.log(\`VERIFIED: All \${checks.length} cryptographic integrity checks passed for "\${manifest.title}".\`);
    console.log(\`Envelope ID:             \${manifest.envelope_id}\`);
    console.log(\`Completed:               \${manifest.completed_at}\`);
    if (manifest.transition_time) console.log(\`Transition Time:         \${manifest.transition_time}\`);
    console.log(\`Ed25519 Key Fingerprint: \${computedPubFp}\`);
    if (!expectFp) {
      console.log("");
      console.log("IMPORTANT AUDITOR CHECK: Confirm the 64-character Ed25519 Key Fingerprint above matches");
      console.log("https://adapttolife.org/gov/pubkey.json or a signer's independent completion email");
      console.log("(or re-run with --expect-fp <fingerprint> to enforce that match automatically).");
    }
    process.exit(0);
  } else {
    console.error(\`FAILED: \${failed.length} of \${checks.length} checks failed. Do not rely on this copy without investigation.\`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Verification error:", err?.message || err);
  process.exit(1);
});
`;

async function buildAuditPackageBundle(db, env, envelope) {
  const signers =
    (
      await db
        .prepare(
          `SELECT id, role_key, person_name, email, capacity_label, signing_summary, step, status,
                  invited_at, verified_at, viewed_at, pages_viewed, consent_at,
                  signed_at, delivered_at, delivery_provider_id, counterpart_key, counterpart_sha256,
                  fields_json, fields_sha256, signature_type, typed_signature_text, ip, user_agent
           FROM gov_signers WHERE envelope_id = ? ORDER BY step ASC, role_key ASC`,
        )
        .bind(envelope.id)
        .all()
    ).results || [];
  const events =
    (
      await db
        .prepare("SELECT seq, envelope_id, signer_id, type, at, ip, user_agent, data_json, prev_hash, hash FROM gov_events WHERE envelope_id = ? ORDER BY seq ASC")
        .bind(envelope.id)
        .all()
    ).results || [];
  const emails =
    (
      await db
        .prepare("SELECT id, signer_id, kind, to_email, status, attempts, provider_id, sent_at, created_at FROM gov_email_outbox WHERE envelope_id = ? ORDER BY created_at ASC")
        .bind(envelope.id)
        .all()
    ).results || [];

  const pubJwkObj = envelope.manifest_pub_jwk ? JSON.parse(envelope.manifest_pub_jwk) : null;
  const manifestParsed = envelope.manifest_json ? JSON.parse(envelope.manifest_json) : null;

  const auditPackageObj = {
    schema: "atl-gov-audit-package-v1",
    exported_at: new Date().toISOString(),
    envelope_id: envelope.id,
    title: envelope.title,
    status: envelope.status,
    prepared_by: envelope.prepared_by,
    operator_label: envelope.operator_label,
    legal_authority_line: envelope.legal_authority_line,
    created_at: envelope.created_at,
    completed_at: envelope.completed_at,
    part_a_effective_at: envelope.part_a_effective_at,
    part_b_effective_at: envelope.part_b_effective_at,
    transition_time: envelope.transition_time,
    source_sha256: envelope.source_sha256,
    source_pages: envelope.source_pages,
    field_map_sha256: envelope.field_map_sha256,
    executed_sha256: envelope.executed_sha256,
    manifest_json: envelope.manifest_json || null,
    manifest_sig: envelope.manifest_sig || null,
    manifest_pub_fp: envelope.manifest_pub_fp || null,
    manifest_pub_jwk: pubJwkObj,
    signers: signers.map((s) => ({
      role_key: s.role_key,
      person_name: s.person_name,
      email: s.email,
      capacity_label: s.capacity_label,
      step: s.step,
      status: s.status,
      invited_at: s.invited_at,
      verified_at: s.verified_at,
      viewed_at: s.viewed_at,
      pages_viewed: s.pages_viewed,
      consent_at: s.consent_at,
      signed_at: s.signed_at,
      delivered_at: s.delivered_at,
      delivery_provider_id: s.delivery_provider_id,
      signature_type: s.signature_type,
      signed_ip: s.ip,
      signed_ua: s.user_agent,
      counterpart_file: counterpartArchiveFileName(s),
      counterpart_sha256: s.counterpart_sha256,
      fields_sha256: s.fields_sha256,
    })),
    email_delivery_receipts: emails.map((m) => ({
      kind: m.kind,
      to_email: m.to_email,
      status: m.status,
      provider_id: m.provider_id,
      sent_at: m.sent_at,
    })),
    events,
  };

  const lines = [];
  lines.push("ADAPT TO LIFE NFP (ILLINOIS 501(C)(3) NONPROFIT, EIN 41-3213344)");
  lines.push("CORPORATE GOVERNANCE ELECTRONIC SIGNATURE AUDIT TRAIL REPORT");
  lines.push("========================================================================");
  lines.push("");
  lines.push("1. DOCUMENT & EXECUTION SUMMARY");
  lines.push(`   Document Title:      ${envelope.title}`);
  lines.push(`   Envelope ID:         ${envelope.id}`);
  lines.push(`   Status:              ${envelope.status}`);
  lines.push(`   Prepared By:         ${envelope.prepared_by || "Adapt To Life NFP"}`);
  lines.push(`   Legal Authority:     ${envelope.legal_authority_line || "Federal ESIGN Act (15 U.S.C. 7001) and Illinois UETA (815 ILCS 333)"}`);
  lines.push(`   Created (UTC):       ${envelope.created_at}`);
  if (envelope.completed_at) {
    lines.push(`   Completed (CT):      ${formatCentral(envelope.completed_at)}`);
    lines.push(`   Completed (UTC):     ${envelope.completed_at}`);
  }
  if (envelope.part_a_effective_at) {
    lines.push(`   Part A Effective:    ${formatCentral(envelope.part_a_effective_at)} (${envelope.part_a_effective_at})`);
  }
  if (envelope.part_b_effective_at) {
    lines.push(`   Part B Effective:    ${formatCentral(envelope.part_b_effective_at)} (${envelope.part_b_effective_at})`);
  }
  if (envelope.transition_time) {
    lines.push(`   Transition Time:     ${formatCentral(envelope.transition_time)} (${envelope.transition_time})`);
    if (manifestParsed?.transition_basis) {
      lines.push(`   Transition Basis:    ${manifestParsed.transition_basis}`);
    }
  }
  lines.push("");
  lines.push("2. LEGAL COMPLIANCE BASIS (ESIGN ACT & ILLINOIS UETA)");
  lines.push("   This electronic signing record satisfies the Federal ESIGN Act (15 U.S.C. 7001),");
  lines.push("   the Illinois Uniform Electronic Transactions Act (815 ILCS 333), and the");
  lines.push("   Illinois General Not For Profit Corporation Act (805 ILCS 105):");
  const allUsedOtp = signers.length > 0 && signers.every((s) => signerUsedEmailOtp(s, events));
  const anyUsedOtp = signers.some((s) => signerUsedEmailOtp(s, events));
  lines.push("   a) Attribution (815 ILCS 333/9): Every signer accessed a unique 64-character");
  if (allUsedOtp) {
    lines.push("      private invite token, passed single-use 6-digit email OTP verification,");
  } else if (anyUsedOtp) {
    lines.push("      private invite token (via 6-digit email OTP or direct private link),");
  } else {
    lines.push("      private invite token via direct link into an HttpOnly SameSite=Strict session,");
  }
  lines.push("      and had their IP address, user agent, and timestamps logged.");
  lines.push("   b) Affirmative Consent & Intent (815 ILCS 333/5 & 333/7): Signers could not");
  lines.push("      unlock consent boxes until reviewing all pages, then explicitly checked");
  lines.push("      electronic record consent and legal intent to sign.");
  lines.push("   c) Association & Integrity (815 ILCS 333/12): The untouched original source");
  lines.push("      PDF is embedded inside the executed PDF and archived beside it. All hashes,");
  lines.push("      signers, delivery receipts, and the append-only SHA-256 event log are");
  lines.push("      cryptographically signed with Ed25519.");
  lines.push("   d) Independent Third-Party Corroboration: Each signer and corporate officer");
  lines.push("      received timestamped copies via Resend (with recorded external message IDs)");
  lines.push("      into independent mail servers outside the organization's signing Worker.");
  lines.push("");
  lines.push("3. AUDIT PACKAGE FILE INVENTORY & CRYPTOGRAPHIC FINGERPRINTS");
  lines.push(`   01_Executed_Document_With_Audit_Certificate.pdf`);
  lines.push(`      SHA-256: ${envelope.executed_sha256 || "pending"}`);
  lines.push(`   02_Original_Untouched_Source.pdf`);
  lines.push(`      SHA-256: ${envelope.source_sha256}`);
  lines.push(`   03_Signed_Audit_Manifest.json`);
  lines.push(`      Ed25519 Signature (base64url): ${envelope.manifest_sig || "pending"}`);
  lines.push(`   04_Ed25519_Public_Key.jwk.json`);
  lines.push(`      Public Key SHA-256 Fingerprint: ${envelope.manifest_pub_fp || "pending"}`);
  for (const s of signers) {
    lines.push(`   ${counterpartArchiveFileName(s)}`);
    lines.push(`      Signer:  ${s.person_name} (${s.capacity_label}, Step ${s.step})`);
    lines.push(`      SHA-256: ${s.counterpart_sha256 || "pending"}`);
  }
  lines.push("   06_AUDIT_TRAIL_REPORT.txt (this report)");
  lines.push("   07_verify_offline.mjs (zero-dependency offline cryptographic verifier)");
  lines.push("");
  lines.push("4. SIGNER ATTRIBUTION, CONSENT & DELIVERY RECORD");
  for (const s of signers) {
    const usedOtp = signerUsedEmailOtp(s, events);
    lines.push(`   [${s.step}] ${s.person_name} <${s.email}> (${s.capacity_label}, role: ${s.role_key})`);
    lines.push(`       Status:              ${s.status}`);
    lines.push(`       Invited (UTC):       ${s.invited_at || "n/a"}`);
    lines.push(
      usedOtp
        ? `       OTP Verified (UTC):  ${s.verified_at || "n/a"}`
        : `       Session Opened (UTC): ${s.verified_at || "n/a"}`,
    );
    lines.push(`       Pages Viewed:        ${s.pages_viewed || 0} of ${envelope.source_pages}`);
    lines.push(`       ESIGN Consent (UTC): ${s.consent_at || "n/a"}`);
    lines.push(`       Signed (CT / UTC):   ${s.signed_at ? `${formatCentral(s.signed_at)} (${s.signed_at})` : "n/a"}`);
    lines.push(`       Delivered (CT/UTC):  ${s.delivered_at ? `${formatCentral(s.delivered_at)} (${s.delivered_at})` : "n/a"}`);
    lines.push(`       Mail Provider ID:    ${s.delivery_provider_id || "n/a"}`);
    lines.push(`       Signature Method:    ${s.signature_type || "n/a"}`);
    lines.push(`       Signer IP:           ${s.ip || "n/a"}`);
    lines.push(`       Signer User-Agent:   ${s.user_agent || "n/a"}`);
    lines.push(`       Counterpart SHA-256: ${s.counterpart_sha256 || "n/a"}`);
    lines.push("");
  }
  lines.push("5. THIRD-PARTY EMAIL DELIVERY RECEIPTS (RESEND)");
  for (const m of emails) {
    lines.push(`   ${m.sent_at || m.created_at} | ${m.kind} | ${m.to_email} | ${m.status} | provider_id=${m.provider_id || "n/a"}`);
  }
  lines.push("");
  lines.push(`6. APPEND-ONLY SHA-256 EVENT CHAIN (${events.length} EVENTS)`);
  for (const ev of events) {
    lines.push(`   #${String(ev.seq).padStart(3, "0")} | ${ev.at} | ${ev.type} | ip=${ev.ip || "n/a"} | hash=${ev.hash.slice(0, 16)}...`);
  }
  lines.push("");
  lines.push("7. HOW TO INDEPENDENTLY VERIFY THIS RECORD (ONLINE OR 100% OFFLINE)");
  lines.push("   Option A (Offline, zero internet required, works permanently):");
  lines.push("     1. Download this entire folder from Google Drive.");
  lines.push("     2. Obtain Adapt To Life NFP's official Ed25519 key fingerprint from");
  lines.push("        https://adapttolife.org/gov/pubkey.json or a signer's independent completion email.");
  lines.push("     3. Open a terminal in the folder and run:");
  lines.push(`        node 07_verify_offline.mjs --expect-fp ${envelope.manifest_pub_fp || "<64-char-pubkey-fingerprint>"}`);
  lines.push("     4. Confirm every SHA-256 hash, event chain link, pinned key check, and Ed25519 signature prints PASS.");
  lines.push("");
  lines.push("   Option B (Online public lookup, zero PII exposed):");
  lines.push("     1. Visit https://adapttolife.org/gov/verify");
  lines.push("     2. Paste the SHA-256 digest of the Executed PDF, Source PDF, or any Counterpart PDF.");
  lines.push("     3. Confirm the matching envelope ID, status, completion timestamp, and intact chain.");
  lines.push("");

  return {
    signers,
    events,
    emails,
    manifestBundleJson: JSON.stringify(auditPackageObj, null, 2) + "\n",
    pubKeyJson: (envelope.manifest_pub_jwk || "{}") + "\n",
    auditReportText: lines.join("\n"),
  };
}

// ---------------------------------------------------------------------------
// Google Drive Audit Defense Folder Archive (7-part folder, stale-lock safe, idempotent)
// ---------------------------------------------------------------------------
async function driveFindByName(token, parentId, name, extraClause = "") {
  const safeName = name.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  const q = `name = '${safeName}' and '${parentId}' in parents and trashed = false${extraClause}`;
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=files(id,webViewLink)`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!res.ok) throw new Error(`Drive lookup failed for ${name} (${res.status})`);
  const found = await res.json();
  return found?.files?.[0] || null;
}

async function driveEnsureFolder(token, parentId, folderName) {
  const existing = await driveFindByName(
    token,
    parentId,
    folderName,
    " and mimeType = 'application/vnd.google-apps.folder'",
  );
  if (existing?.id) return existing;
  const res = await fetch(
    "https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id,webViewLink",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json; charset=UTF-8",
      },
      body: JSON.stringify({
        name: folderName,
        mimeType: "application/vnd.google-apps.folder",
        parents: [parentId],
      }),
    },
  );
  if (!res.ok) throw new Error(`Drive folder create failed (${res.status})`);
  return res.json();
}

async function driveUploadFileIdempotent(token, parentId, fileName, mimeType, bytes) {
  const existing = await driveFindByName(token, parentId, fileName);
  if (existing?.id) return existing;
  const payloadBytes = bytes instanceof Uint8Array ? bytes : enc.encode(String(bytes));
  if (payloadBytes.byteLength <= 4 * 1024 * 1024) {
    const boundary = "govbnd_" + randomHex(8);
    const meta = JSON.stringify({ name: fileName, parents: [parentId], mimeType });
    const head = enc.encode(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n` +
        `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
    );
    const tail = enc.encode(`\r\n--${boundary}--`);
    const body = new Blob([head, payloadBytes, tail]);
    const upRes = await fetch(
      "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": `multipart/related; boundary=${boundary}`,
        },
        body,
      },
    );
    if (!upRes.ok) throw new Error(`Drive multipart upload failed for ${fileName} (${upRes.status})`);
    return upRes.json();
  }
  const initRes = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,webViewLink",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": mimeType,
        "X-Upload-Content-Length": String(payloadBytes.byteLength),
      },
      body: JSON.stringify({ name: fileName, parents: [parentId], mimeType }),
    },
  );
  if (!initRes.ok) throw new Error(`Drive resumable init failed for ${fileName} (${initRes.status})`);
  const uploadUrl = initRes.headers.get("Location");
  if (!uploadUrl) throw new Error(`Drive resumable init returned no Location for ${fileName}`);
  const putRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": mimeType },
    body: payloadBytes,
  });
  if (!putRes.ok) throw new Error(`Drive resumable PUT failed for ${fileName} (${putRes.status})`);
  return putRes.json();
}

// Uploads all missing files into the envelope's Google Drive Audit Defense Folder.
// Existing files with the same name in the folder are preserved without duplication.
async function archiveExecutedToDrive(env, envelopeId, { ensureMissingFiles = false } = {}) {
  const db = env.GOV_DB;
  const rootFolderId = env.GOV_DRIVE_ID || "";
  const at = new Date().toISOString();
  const staleCut = new Date(Date.now() - STALE_LOCK_MS).toISOString();
  if (!env.GOOGLE_SA_JSON || !rootFolderId) {
    await db
      .prepare("UPDATE gov_envelopes SET drive_status='pending', drive_error='Drive archive not configured' WHERE id=?")
      .bind(envelopeId)
      .run();
    return { status: "unconfigured" };
  }
  const claim = ensureMissingFiles
    ? await db
        .prepare(
          `UPDATE gov_envelopes
           SET drive_status = 'uploading', drive_attempts = drive_attempts + 1, drive_last_attempt_at = ?
           WHERE id = ? AND status = 'completed' AND executed_key IS NOT NULL
             AND (drive_status <> 'uploading' OR drive_last_attempt_at IS NULL OR drive_last_attempt_at < ?)
           RETURNING *`,
        )
        .bind(at, envelopeId, staleCut)
        .first()
    : await db
        .prepare(
          `UPDATE gov_envelopes
           SET drive_status = 'uploading', drive_attempts = drive_attempts + 1, drive_last_attempt_at = ?
           WHERE id = ? AND status = 'completed' AND executed_key IS NOT NULL
             AND (drive_status = 'pending' OR (drive_status = 'uploading' AND (drive_last_attempt_at IS NULL OR drive_last_attempt_at < ?)))
           RETURNING *`,
        )
        .bind(at, envelopeId, staleCut)
        .first();
  if (!claim) return { status: "skipped" };

  try {
    const executedBytes = await getBlob(env, claim.executed_key);
    if (!executedBytes?.byteLength) throw new Error("Executed PDF blob missing");
    const sourceBytes = await getBlob(env, claim.source_key);
    if (!sourceBytes?.byteLength) throw new Error("Source PDF blob missing");

    const bundle = await buildAuditPackageBundle(db, env, claim);
    const token = await getGoogleAccessToken(env);
    const datePrefix = (claim.completed_at || at).slice(0, 10);
    const safeTitle = claim.title.replace(/[^A-Za-z0-9 ._]+/g, "").replace(/\s+/g, " ").slice(0, 56).trim() || "Governance";
    const folderName = `${datePrefix} ${safeTitle} (Audit Package ${claim.id.slice(0, 8)})`;

    const pkgFolder = await driveEnsureFolder(token, rootFolderId, folderName);
    const uploadedNames = [];

    await driveUploadFileIdempotent(token, pkgFolder.id, "01_Executed_Document_With_Audit_Certificate.pdf", "application/pdf", executedBytes);
    uploadedNames.push("01_Executed_Document_With_Audit_Certificate.pdf");

    await driveUploadFileIdempotent(token, pkgFolder.id, "02_Original_Untouched_Source.pdf", "application/pdf", sourceBytes);
    uploadedNames.push("02_Original_Untouched_Source.pdf");

    await driveUploadFileIdempotent(token, pkgFolder.id, "03_Signed_Audit_Manifest.json", "application/json", bundle.manifestBundleJson);
    uploadedNames.push("03_Signed_Audit_Manifest.json");

    await driveUploadFileIdempotent(token, pkgFolder.id, "04_Ed25519_Public_Key.jwk.json", "application/json", bundle.pubKeyJson);
    uploadedNames.push("04_Ed25519_Public_Key.jwk.json");

    for (const s of bundle.signers) {
      if (!s.counterpart_key) continue;
      const cpBytes = await getBlob(env, s.counterpart_key);
      if (cpBytes?.byteLength) {
        const cpName = counterpartArchiveFileName(s);
        await driveUploadFileIdempotent(token, pkgFolder.id, cpName, "application/pdf", cpBytes);
        uploadedNames.push(cpName);
      }
    }

    await driveUploadFileIdempotent(token, pkgFolder.id, "06_AUDIT_TRAIL_REPORT.txt", "text/plain; charset=UTF-8", bundle.auditReportText);
    uploadedNames.push("06_AUDIT_TRAIL_REPORT.txt");

    await driveUploadFileIdempotent(token, pkgFolder.id, "07_verify_offline.mjs", "text/javascript; charset=UTF-8", OFFLINE_VERIFIER_SOURCE);
    uploadedNames.push("07_verify_offline.mjs");

    const folderLink = pkgFolder.webViewLink || `https://drive.google.com/drive/folders/${pkgFolder.id}`;
    await db
      .prepare(
        "UPDATE gov_envelopes SET drive_status='done', drive_file_id=?, drive_link=?, drive_done_at=?, drive_error=NULL WHERE id=?",
      )
      .bind(pkgFolder.id, folderLink, new Date().toISOString(), envelopeId)
      .run();
    await appendEvent(db, {
      envelopeId,
      type: "envelope.archived_drive",
      at: new Date().toISOString(),
      data: { drive_folder_id: pkgFolder.id, folder_name: folderName, file_count: uploadedNames.length },
    });
    return { status: "done", fileId: pkgFolder.id, folderLink, files: uploadedNames };
  } catch (err) {
    const status = Number(claim.drive_attempts) >= MAX_DRIVE_ATTEMPTS ? "failed" : "pending";
    await db
      .prepare("UPDATE gov_envelopes SET drive_status=?, drive_error=? WHERE id=?")
      .bind(status, String(err?.message || err).slice(0, 400), envelopeId)
      .run();
    return { status, error: String(err?.message || err) };
  }
}

// ---------------------------------------------------------------------------
// Atomic Invite Helper (WHERE status = 'waiting', never double-invites)
// ---------------------------------------------------------------------------
async function sendInvitesForStep(env, origin, envelope, step, ip = "", ua = "", { skipEmail = false } = {}) {
  const db = env.GOV_DB;
  const signers =
    (
      await db
        .prepare("SELECT * FROM gov_signers WHERE envelope_id = ? AND step = ? AND status = 'waiting'")
        .bind(envelope.id, step)
        .all()
    ).results || [];
  const issued = [];
  const at = new Date().toISOString();
  const expiresAt = new Date(Date.now() + INVITE_TTL_MS).toISOString();

  for (const s of signers) {
    const rawToken = randomHex(32);
    const tokenHash = await sha256Hex(rawToken);
    const claim = await db
      .prepare(
        "UPDATE gov_signers SET status='invited', token_hash=?, token_expires_at=?, invited_at=? WHERE id=? AND status='waiting'",
      )
      .bind(tokenHash, expiresAt, at, s.id)
      .run();
    if (Number(claim?.meta?.changes || 0) !== 1) continue; // another concurrent request already invited them

    const link = `${origin}/gov/i/${rawToken}`;
    await appendEvent(db, {
      envelopeId: envelope.id,
      signerId: s.id,
      type: "signer.invited",
      at,
      ip,
      ua,
      data: { role_key: s.role_key, step: s.step, email: s.email, expires_at: expiresAt, skip_email: skipEmail },
    });
    if (!skipEmail) {
      const subject = `Link to sign: ${envelope.title}`;
      const textBody =
        `Hi ${s.person_name},\n\n` +
        `Here is your link to review and sign "${envelope.title}":\n${link}\n\n` +
        `Adapt To Life NFP`;
      const htmlBody = houseShell(
        `<p>Hi ${esc(s.person_name)},</p>` +
          `<p>Here is your link to review and sign <strong>${esc(envelope.title)}</strong>:</p>` +
          `<p style="margin:20px 0"><a href="${esc(link)}" style="display:inline-block;background:#FF5C39;color:#F9F7F2;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:8px">Review &amp; Sign Document</a></p>`,
      );
      await enqueueEmail(env, {
        envelopeId: envelope.id,
        signerId: s.id,
        kind: "invite",
        toEmail: s.email,
        replyToEmail: envelope.records_email,
        subject,
        textBody,
        htmlBody,
      });
    }
    issued.push({ signer_id: s.id, role_key: s.role_key, email: s.email, step: s.step, link });
  }
  return issued;
}

// ---------------------------------------------------------------------------
// Main router: /gov/*
// ---------------------------------------------------------------------------
export async function handleGovernance(request, env, url, ctx) {
  if (!env.GOV_DB) {
    return json({ ok: false, error: "Governance signing is not enabled in this environment." }, 503);
  }
  const path = url.pathname;
  const method = request.method;
  const ip = request.headers.get("CF-Connecting-IP") || "";
  const ua = (request.headers.get("User-Agent") || "").slice(0, 300);

  // 0a. Self-hosted pinned PDF.js & signature_pad vendor modules (zero third-party CDN execution).
  if (
    method === "GET" &&
    (path === "/gov/vendor/pdf.min.mjs" ||
      path === "/gov/vendor/pdf.worker.min.mjs" ||
      path === "/gov/vendor/signature_pad.min.mjs") &&
    env.ASSETS
  ) {
    const res = await env.ASSETS.fetch(request);
    if (res.status !== 200) return new Response("Not found", { status: 404, headers: secHeaders() });
    return new Response(res.body, {
      status: 200,
      headers: {
        "Content-Type": "application/javascript; charset=utf-8",
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        "X-Robots-Tag": "noindex, nofollow, noarchive",
      },
    });
  }

  // 0. Public Ed25519 key endpoint (allows independent offline manifest verification).
  if (path === "/gov/pubkey.json" && method === "GET") {
    try {
      const loaded = await loadEd25519Key(env);
      if (!loaded) return json({ ok: false, error: "Signing key not configured." }, 404);
      return json({
        ok: true,
        algorithm: "Ed25519",
        fingerprint_sha256: loaded.pubFingerprint,
        jwk: loaded.pubJwk,
      });
    } catch {
      return json({ ok: false, error: "Signing key unavailable." }, 500);
    }
  }

  // 0b. PandaDoc-style Document Vault UI (/gov/vault, client calls authenticated /gov/admin/* endpoints).
  if ((path === "/gov/vault" || path === "/gov/vault/") && method === "GET") {
    if (env.ASSETS) {
      let res = await env.ASSETS.fetch(new Request(`${url.origin}/gov/vault`));
      if (res.status !== 200) res = await env.ASSETS.fetch(new Request(`${url.origin}/gov/vault.html`));
      if (res.status !== 200) return new Response("Document vault unavailable", { status: 500, headers: secHeaders() });
      return new Response(res.body, {
        status: 200,
        headers: secHeaders({ "Content-Type": "text/html; charset=utf-8" }, { isHtml: true }),
      });
    }
    return new Response("Document vault unavailable", { status: 500, headers: secHeaders() });
  }

  // 1. Privacy-free public fingerprint verification (GET renders verifier UI; POST verifies SHA-256 with zero PII).
  if (path === "/gov/verify" || path === "/gov/verify/") {
    if (method === "GET") {
      if (env.ASSETS) {
        let res = await env.ASSETS.fetch(new Request(`${url.origin}/gov/verify`));
        if (res.status !== 200) res = await env.ASSETS.fetch(new Request(`${url.origin}/gov/verify.html`));
        if (res.status === 200) {
          return new Response(res.body, {
            status: 200,
            headers: secHeaders({ "Content-Type": "text/html; charset=utf-8" }, { isHtml: true }),
          });
        }
      }
      return json({ ok: false, error: "Method not allowed" }, 405);
    }
    if (method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);
    if (await overFormLimit(env, request)) return json({ ok: false, error: "Too many requests." }, 429);
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ ok: false, error: "Invalid JSON" }, 400);
    }
    const sha = String(body?.sha256 || "").trim().toLowerCase();
    if (!SHA256_RE.test(sha)) return json({ ok: false, error: "Provide a 64-character lowercase SHA-256 hex digest." }, 422);

    const envHit = await env.GOV_DB.prepare(
      `SELECT id, status, source_sha256, executed_sha256, transition_time, completed_at, manifest_pub_fp
       FROM gov_envelopes WHERE executed_sha256 = ? OR source_sha256 = ? LIMIT 1`,
    )
      .bind(sha, sha)
      .first();
    if (envHit) {
      const chain = await verifyEventChain(env.GOV_DB, envHit.id);
      return json({
        ok: true,
        matched: true,
        kind: envHit.executed_sha256 === sha ? "executed_packet" : "frozen_source",
        envelope_id: envHit.id,
        status: envHit.status,
        completed_at: envHit.completed_at || null,
        transition_time: envHit.transition_time || null,
        event_chain_intact: chain.ok,
        manifest_pub_fp: envHit.manifest_pub_fp || null,
      });
    }
    const cpHit = await env.GOV_DB.prepare(
      `SELECT gs.envelope_id, ge.status, ge.completed_at, gs.signed_at
       FROM gov_signers gs JOIN gov_envelopes ge ON ge.id = gs.envelope_id
       WHERE gs.counterpart_sha256 = ? LIMIT 1`,
    )
      .bind(sha)
      .first();
    if (cpHit) {
      return json({
        ok: true,
        matched: true,
        kind: "signed_counterpart",
        envelope_id: cpHit.envelope_id,
        status: cpHit.status,
        signed_at: cpHit.signed_at,
        completed_at: cpHit.completed_at || null,
      });
    }
    // Also verify signed Photo & Media Waivers by SHA-256 (zero PII exposed).
    if (env.WAIVERS_DB) {
      const wHit = await env.WAIVERS_DB.prepare(
        `SELECT id, org, waiver_version, signed_at, pdf_sha256, doc_sha256
         FROM waivers WHERE pdf_sha256 = ? LIMIT 1`,
      )
        .bind(sha)
        .first()
        .catch(() => null);
      if (wHit) {
        return json({
          ok: true,
          matched: true,
          kind: "photo_media_waiver",
          document_id: wHit.id,
          org: wHit.org,
          waiver_version: wHit.waiver_version,
          signed_at: wHit.signed_at,
          document_text_sha256: wHit.doc_sha256 || null,
        });
      }
    }
    return json({ ok: true, matched: false });
  }

  // 2. Admin routes (/gov/admin/*): dedicated bearer secret (never ASNM auth).
  if (path.startsWith("/gov/admin/")) {
    if (!(await requireAdmin(request, env))) return json({ ok: false, error: "Unauthorized" }, 401);
    return handleAdminRoutes(request, env, url, path, method, ip, ua);
  }

  // 3. Signer invite routes (/gov/i/:token[/info|/start|/code|/verify])
  const invMatch = path.match(/^\/gov\/i\/([0-9a-f]{64})(?:\/(info|start|code|verify))?$/);
  if (invMatch) {
    const [, rawToken, sub] = invMatch;
    if (!sub && method === "GET") {
      // Scanner-safe! Fetch clean /gov/ directory path (avoids Cloudflare Assets 307 on /gov/index.html).
      if (env.ASSETS) {
        let res = await env.ASSETS.fetch(new Request(`${url.origin}/gov/`));
        if (res.status !== 200) {
          res = await env.ASSETS.fetch(new Request(`${url.origin}/gov/index.html`));
        }
        if (res.status !== 200) return new Response("Signing interface unavailable", { status: 500, headers: secHeaders() });
        return new Response(res.body, {
          status: 200,
          headers: secHeaders({ "Content-Type": "text/html; charset=utf-8" }, { isHtml: true }),
        });
      }
      return new Response("Governance signer UI", {
        status: 200,
        headers: secHeaders({ "Content-Type": "text/html; charset=utf-8" }, { isHtml: true }),
      });
    }

    const tokenHash = await sha256Hex(rawToken);
    const signer = await env.GOV_DB.prepare(
      `SELECT gs.*, ge.title AS envelope_title, ge.status AS envelope_status
       FROM gov_signers gs JOIN gov_envelopes ge ON ge.id = gs.envelope_id
       WHERE gs.token_hash = ?`,
    )
      .bind(tokenHash)
      .first();
    if (!signer) return json({ ok: false, error: "Invalid or expired signing link." }, 404);
    if (signer.envelope_status === "voided") {
      return json({ ok: false, error: "This signing request has been voided." }, 410);
    }
    if (signer.token_expires_at && signer.token_expires_at < new Date().toISOString()) {
      return json({ ok: false, error: "This signing link has expired. Please request a fresh link." }, 410);
    }

    if (sub === "info" && method === "GET") {
      const unlocked = await isStepUnlocked(env.GOV_DB, signer.envelope_id, signer.step);
      const currentSess = await requireSignerSession(request, env, url);
      const sessionMatches = Boolean(currentSess && currentSess.id === signer.id);
      return json({
        ok: true,
        envelope_title: signer.envelope_title,
        person_name: signer.person_name,
        capacity_label: signer.capacity_label,
        signing_summary: signer.signing_summary || "",
        masked_email: maskEmail(signer.email),
        status: signer.status,
        envelope_status: signer.envelope_status,
        step_ready: unlocked,
        session_matches: sessionMatches,
      });
    }

    if (sub === "start" && method === "POST") {
      if (!checkSameOrigin(request, url)) return json({ ok: false, error: "Invalid origin." }, 403);
      if (await overFormLimit(env, request)) return json({ ok: false, error: "Too many requests. Wait a minute and try again." }, 429);
      if (!(await isStepUnlocked(env.GOV_DB, signer.envelope_id, signer.step))) {
        return json({ ok: false, error: "Earlier signers must complete their step first." }, 409);
      }
      const at = new Date().toISOString();
      await env.GOV_DB.prepare(
        `UPDATE gov_signers
         SET verified_at = COALESCE(verified_at, ?),
             status = CASE WHEN status = 'invited' THEN 'verified' ELSE status END
         WHERE id = ?`,
      )
        .bind(at, signer.id)
        .run();
      await env.GOV_DB.prepare(
        "UPDATE gov_envelopes SET status = 'in_progress' WHERE id = ? AND status = 'sent'",
      )
        .bind(signer.envelope_id)
        .run();
      await appendEvent(env.GOV_DB, {
        envelopeId: signer.envelope_id,
        signerId: signer.id,
        type: "signer.link_opened",
        at,
        ip,
        ua,
        data: { role_key: signer.role_key, method: "direct_private_link" },
      });
      const sess = await createSession(env, url, signer.id, ip, ua);
      return json(
        { ok: true, signer_id: signer.id, status: signer.status === "signed" ? "signed" : "verified" },
        200,
        { "Set-Cookie": sess.cookie },
      );
    }

    if (sub === "code" && method === "POST") {
      if (!checkSameOrigin(request, url)) return json({ ok: false, error: "Invalid origin." }, 403);
      if (await overFormLimit(env, request)) return json({ ok: false, error: "Too many requests. Wait a minute and try again." }, 429);
      if (!(await isStepUnlocked(env.GOV_DB, signer.envelope_id, signer.step))) {
        return json({ ok: false, error: "Earlier signers must complete their step first." }, 409);
      }
      if (!env.GOV_PEPPER) return json({ ok: false, error: "Server signing pepper not configured." }, 503);

      const code = randomSixDigitCode();
      const codeHmac = await hmacHex(env.GOV_PEPPER, `${signer.id}:${code}`);
      const at = new Date().toISOString();
      const exp = new Date(Date.now() + CODE_TTL_MS).toISOString();
      await env.GOV_DB.prepare(
        "INSERT INTO gov_codes (id, signer_id, code_hmac, expires_at, attempts, created_at) VALUES (?,?,?,?,0,?)",
      )
        .bind(crypto.randomUUID(), signer.id, codeHmac, exp, at)
        .run();
      await appendEvent(env.GOV_DB, {
        envelopeId: signer.envelope_id,
        signerId: signer.id,
        type: "signer.code_sent",
        at,
        ip,
        ua,
        data: { role_key: signer.role_key, expires_at: exp },
      });
      await enqueueEmail(env, {
        envelopeId: signer.envelope_id,
        signerId: signer.id,
        kind: "code",
        toEmail: signer.email,
        subject: `Your verification code: ${code} (Adapt To Life NFP)`,
        textBody: `Your 6-digit verification code to sign "${signer.envelope_title}" is:\n\n${code}\n\nThis code expires in 10 minutes. Never share it.`,
        htmlBody: houseShell(
          `<p>Your 6-digit verification code to sign <strong>${esc(signer.envelope_title)}</strong> is:</p>` +
            `<p style="font-size:28px;font-weight:700;letter-spacing:6px;margin:16px 0;font-family:monospace">${esc(code)}</p>` +
            `<p style="font-size:13px;color:#555">This code expires in 10 minutes. If you did not request it, ignore this email.</p>`,
        ),
      });
      return json({ ok: true, masked_email: maskEmail(signer.email), expires_in_seconds: 600 });
    }

    if (sub === "verify" && method === "POST") {
      if (!checkSameOrigin(request, url)) return json({ ok: false, error: "Invalid origin." }, 403);
      if (await overFormLimit(env, request)) return json({ ok: false, error: "Too many attempts." }, 429);
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ ok: false, error: "Invalid JSON" }, 400);
      }
      const code = String(body?.code || "").replace(/\s+/g, "");
      if (!/^\d{6}$/.test(code)) return json({ ok: false, error: "Enter the 6-digit code from your email." }, 422);
      if (!env.GOV_PEPPER) return json({ ok: false, error: "Server signing pepper not configured." }, 503);

      const at = new Date().toISOString();
      const latest = await env.GOV_DB.prepare(
        "SELECT id, code_hmac, attempts FROM gov_codes WHERE signer_id = ? AND consumed_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 1",
      )
        .bind(signer.id, at)
        .first();
      if (!latest) return json({ ok: false, error: "Code expired or not found. Request a new code." }, 401);

      // Atomic attempt increment BEFORE comparison prevents parallel brute-force overshoot.
      const bumped = await env.GOV_DB.prepare(
        "UPDATE gov_codes SET attempts = attempts + 1 WHERE id = ? AND attempts < ? AND consumed_at IS NULL RETURNING attempts",
      )
        .bind(latest.id, MAX_CODE_ATTEMPTS)
        .first();
      if (!bumped) {
        return json({ ok: false, error: "Too many wrong attempts. Request a new code." }, 429);
      }

      const expectedHmac = await hmacHex(env.GOV_PEPPER, `${signer.id}:${code}`);
      if (!constantTimeEqual(expectedHmac, latest.code_hmac)) {
        return json({ ok: false, error: "Incorrect code. Please check your email and try again." }, 401);
      }

      await env.GOV_DB.batch([
        env.GOV_DB.prepare("UPDATE gov_codes SET consumed_at = ? WHERE id = ?").bind(at, latest.id),
        env.GOV_DB.prepare(
          "UPDATE gov_signers SET status = CASE WHEN status = 'signed' THEN 'signed' ELSE 'verified' END, verified_at = COALESCE(verified_at, ?) WHERE id = ?",
        ).bind(at, signer.id),
      ]);
      const { cookie } = await createSession(env, url, signer.id, ip, ua);
      await appendEvent(env.GOV_DB, {
        envelopeId: signer.envelope_id,
        signerId: signer.id,
        type: "signer.verified",
        at,
        ip,
        ua,
        data: { role_key: signer.role_key, method: "email_otp" },
      });
      return json({ ok: true, status: signer.status === "signed" ? "signed" : "verified" }, 200, {
        "Set-Cookie": cookie,
      });
    }
    return json({ ok: false, error: "Method not allowed" }, 405);
  }

  // 4. Authenticated signer session routes (/gov/s/*)
  if (path.startsWith("/gov/s/")) {
    if (method === "POST" && !checkSameOrigin(request, url)) {
      return json({ ok: false, error: "Invalid origin." }, 403);
    }
    const sess = await requireSignerSession(request, env, url);
    if (!sess) return json({ ok: false, error: "Session expired. Please verify your email code again." }, 401);
    return handleSignerSessionRoutes(request, env, url, path, method, sess, ip, ua, ctx);
  }

  return json({ ok: false, error: "Not found" }, 404);
}

// ---------------------------------------------------------------------------
// Admin routes
// ---------------------------------------------------------------------------
async function handleAdminRoutes(request, env, url, path, method, ip, ua) {
  const db = env.GOV_DB;

  // GET /gov/admin/waivers: list signed photo & media waivers for the unified Document Vault
  if (path === "/gov/admin/waivers" && method === "GET") {
    if (!env.WAIVERS_DB) return json({ ok: true, waivers: [] });
    const rows =
      (
        await env.WAIVERS_DB.prepare(
          `SELECT w.id, w.org, w.waiver_version, w.signer_name, w.signer_email, w.signed_at,
                  w.signature_type, w.signer_kind, w.minor_name, w.relationship, w.program,
                  w.ip, w.country, w.region, w.city, w.doc_sha256, w.pdf_sha256,
                  w.drive_file_id, w.drive_link, w.drive_status, w.drive_done_at,
                  e.state AS email_state, e.completed_at AS email_sent_at, e.receipt AS email_receipt
           FROM waivers w
           LEFT JOIN waiver_emails e ON e.waiver_id = w.id
           ORDER BY w.signed_at DESC LIMIT 200`,
        ).all()
      ).results || [];
    return json({ ok: true, waivers: rows });
  }

  // GET /gov/admin/waivers/:id/(pdf|audit): download signed waiver PDF or Ed25519-signed audit trail
  const waiverMatch = path.match(/^\/gov\/admin\/waivers\/([^/]+)\/(pdf|audit)$/);
  if (waiverMatch && method === "GET") {
    if (!env.WAIVERS_DB) return json({ ok: false, error: "Waiver database not configured." }, 503);
    const [, waiverId, wAction] = waiverMatch;
    if (!UUID_RE.test(waiverId)) return json({ ok: false, error: "Invalid waiver id" }, 400);
    const w = await env.WAIVERS_DB.prepare(
      `SELECT w.*, e.state AS email_state, e.completed_at AS email_sent_at, e.receipt AS email_receipt
       FROM waivers w
       LEFT JOIN waiver_emails e ON e.waiver_id = w.id
       WHERE w.id = ?`,
    )
      .bind(waiverId)
      .first();
    if (!w) return json({ ok: false, error: "Waiver not found" }, 404);

    if (wAction === "pdf") {
      const fetched = await fetchWaiverPdfBytes(env, waiverId);
      if (!fetched.bytes) return json({ ok: false, error: "Waiver PDF unavailable" }, fetched.status);
      return new Response(fetched.bytes, {
        headers: secHeaders({
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="waiver-${waiverId.slice(0, 8)}.pdf"`,
        }),
      });
    }

    const recordObj = {
      schema: "atl-waiver-audit-v1",
      document_id: w.id,
      org: w.org,
      waiver_version: w.waiver_version,
      legal_framework: "Federal ESIGN Act (15 U.S.C. 7001) and Illinois UETA (815 ILCS 333)",
      signer_kind: w.signer_kind || "adult",
      signer_name: w.signer_name,
      signer_email: w.signer_email,
      minor_name: w.minor_name || "",
      relationship: w.relationship || "",
      program: w.program || "",
      signature_type: w.signature_type || "drawn",
      consent: Boolean(w.consent),
      signed_at_utc: w.signed_at,
      signed_at_central: formatCentral(w.signed_at),
      ip: w.ip || "",
      user_agent: w.user_agent || "",
      location: [w.city, w.region, w.country].filter(Boolean).join(", "),
      doc_sha256: w.doc_sha256 || "",
      pdf_sha256: w.pdf_sha256 || "",
      drive_status: w.drive_status || "",
      drive_file_id: w.drive_file_id || "",
      drive_link: w.drive_link || "",
      drive_done_at: w.drive_done_at || "",
      email_state: w.email_state || "",
      email_sent_at: w.email_sent_at || "",
      email_receipt: w.email_receipt || "",
    };

    let signedBlock = { manifest_json: canonicalJson(recordObj), manifest_sig: null, manifest_pub_fp: null, manifest_pub_jwk: null };
    if (env.GOV_ED25519_PRIVATE) {
      try {
        const s = await signManifest(env, recordObj);
        signedBlock = {
          manifest_json: s.manifestJson,
          manifest_sig: s.manifestSig,
          manifest_pub_fp: s.pubFingerprint,
          manifest_pub_jwk: JSON.parse(s.pubJwkJson),
        };
      } catch {}
    }

    if (url.searchParams.get("format") === "txt") {
      const lines = [
        "ADAPT TO LIFE NFP (ILLINOIS 501(C)(3) NONPROFIT, EIN 41-3213344)",
        "PHOTO & MEDIA RELEASE ELECTRONIC SIGNATURE AUDIT TRAIL REPORT",
        "========================================================================",
        "",
        `Document ID:            ${w.id}`,
        `Site / Organization:    ${w.org} (Adapt To Life NFP)`,
        `Release Version:        ${w.waiver_version}`,
        "Legal Authority:        Federal ESIGN Act (15 U.S.C. 7001) and Illinois UETA (815 ILCS 333)",
        `Signer Kind:            ${w.signer_kind || "adult"}`,
        `Signer Name:            ${w.signer_name}`,
        `Signer Email:           ${w.signer_email}`,
        ...(w.minor_name ? [`Minor Participant:      ${w.minor_name}`, `Guardian Relationship:  ${w.relationship || "n/a"}`] : []),
        ...(w.program ? [`Event / Program:        ${w.program}`] : []),
        `Signature Method:       ${w.signature_type || "drawn"}`,
        `Signed (Central Time):  ${formatCentral(w.signed_at)}`,
        `Signed (UTC):           ${w.signed_at}`,
        "Consent:                Affirmatively agreed to release and electronic signing",
        `IP Address:             ${w.ip || "n/a"}`,
        `Location:               ${recordObj.location || "n/a"}`,
        `User-Agent:             ${w.user_agent || "n/a"}`,
        `Release Text SHA-256:   ${w.doc_sha256 || "n/a"}`,
        `Signed PDF SHA-256:     ${w.pdf_sha256 || "n/a"}`,
        `Google Drive Status:    ${w.drive_status || "n/a"} (${w.drive_file_id || "pending"})`,
        `Google Drive Link:      ${w.drive_link || "pending"}`,
        `Email Receipt Status:   ${w.email_state || "n/a"} (${w.email_receipt || "n/a"})`,
        ...(signedBlock.manifest_pub_fp
          ? [
              `Ed25519 Key FP:         ${signedBlock.manifest_pub_fp}`,
              `Ed25519 Signature:      ${signedBlock.manifest_sig}`,
            ]
          : []),
        "",
        "Public Verification:    Drop the signed PDF at https://adapttolife.org/gov/verify",
        "                        to verify its SHA-256 hash with zero personal data exposed.",
        "",
      ];
      return new Response(lines.join("\n"), {
        headers: secHeaders({
          "Content-Type": "text/plain; charset=utf-8",
          "Content-Disposition": `attachment; filename="waiver-audit-${waiverId.slice(0, 8)}.txt"`,
        }),
      });
    }

    return new Response(
      JSON.stringify({ schema: "atl-waiver-audit-bundle-v1", exported_at: new Date().toISOString(), record: recordObj, ...signedBlock }, null, 2) + "\n",
      {
        headers: secHeaders({
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="waiver-audit-${waiverId.slice(0, 8)}.json"`,
        }),
      },
    );
  }

  // GET /gov/admin/envelopes: list all envelopes newest-first with signer status for the Document Vault
  if (path === "/gov/admin/envelopes" && method === "GET") {
    const envs =
      (
        await db
          .prepare(
            `SELECT id, title, status, prepared_by, legal_authority_line, source_sha256, source_pages,
                    executed_sha256, manifest_pub_fp, part_a_effective_at, part_b_effective_at,
                    transition_time, drive_status, drive_file_id, drive_link, drive_done_at, drive_error,
                    created_at, completed_at
             FROM gov_envelopes ORDER BY created_at DESC LIMIT 200`,
          )
          .all()
      ).results || [];
    const allSigners =
      (
        await db
          .prepare(
            `SELECT envelope_id, role_key, person_name, email, capacity_label, step, status,
                    invited_at, verified_at, viewed_at, pages_viewed, consent_at,
                    signed_at, delivered_at, delivery_provider_id, counterpart_sha256
             FROM gov_signers ORDER BY step ASC, role_key ASC`,
          )
          .all()
      ).results || [];
    const byEnv = new Map();
    for (const s of allSigners) {
      if (!byEnv.has(s.envelope_id)) byEnv.set(s.envelope_id, []);
      byEnv.get(s.envelope_id).push(s);
    }
    return json({
      ok: true,
      envelopes: envs.map((e) => ({
        ...e,
        signers: byEnv.get(e.id) || [],
      })),
    });
  }

  // POST /gov/admin/envelopes: freeze source PDF + validated field map + signers
  if (path === "/gov/admin/envelopes" && method === "POST") {
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ ok: false, error: "Invalid JSON" }, 400);
    }
    const title = String(body?.title || "").trim();
    const recordsEmail = String(body?.records_email || "").trim().toLowerCase();
    const presidentEmail = String(body?.president_email || "").trim().toLowerCase();
    const secretaryEmail = String(body?.secretary_email || recordsEmail).trim().toLowerCase();
    const notifyOnTransition = Array.isArray(body?.notify_on_transition)
      ? body.notify_on_transition.map((e) => String(e).trim().toLowerCase()).filter((e) => EMAIL_RE.test(e))
      : [];
    const legalAuthorityLine = String(body?.legal_authority_line || "").trim();
    const preparedBy = String(body?.prepared_by || "Alec Tranel, President").trim();
    const sourceB64 = String(body?.source_pdf_base64 || "");
    const fieldMap = Array.isArray(body?.field_map) ? body.field_map : null;
    const signers = Array.isArray(body?.signers) ? body.signers : null;
    const dependsOn = body?.depends_on_envelope_id ? String(body.depends_on_envelope_id).trim() : null;
    const gate = body?.gate ? String(body.gate).trim() : null;
    const operatorLabel = String(body?.operator_label || "Adapt To Life NFP").trim();
    const codeVersion = String(body?.code_version || env.CODE_VERSION || "").trim();

    if (!title) return json({ ok: false, error: "title is required" }, 422);
    if (!EMAIL_RE.test(recordsEmail)) return json({ ok: false, error: "valid records_email is required" }, 422);
    if (presidentEmail && !EMAIL_RE.test(presidentEmail)) return json({ ok: false, error: "invalid president_email" }, 422);
    if (!EMAIL_RE.test(secretaryEmail)) return json({ ok: false, error: "invalid secretary_email" }, 422);
    if (!sourceB64) return json({ ok: false, error: "source_pdf_base64 is required" }, 422);
    if (!fieldMap) return json({ ok: false, error: "field_map array is required" }, 422);
    if (!signers?.length) return json({ ok: false, error: "signers array is required" }, 422);
    if (gate && !["after_part_b", "after_transition"].includes(gate)) {
      return json({ ok: false, error: "gate must be after_part_b or after_transition" }, 422);
    }
    if (gate && !dependsOn) {
      return json({ ok: false, error: `gate '${gate}' requires depends_on_envelope_id` }, 422);
    }

    const sourceBytes = safeB64ToBytes(sourceB64);
    if (!sourceBytes || !sourceBytes.byteLength || sourceBytes.byteLength > MAX_SOURCE_PDF_BYTES) {
      return json({ ok: false, error: `Source PDF must be valid base64 between 1 byte and ${MAX_SOURCE_PDF_BYTES} bytes.` }, 413);
    }
    let pdf;
    try {
      pdf = await PDFDocument.load(sourceBytes);
    } catch {
      return json({ ok: false, error: "Source bytes are not a valid PDF." }, 422);
    }
    const sourcePages = pdf.getPageCount();

    const seenRoles = new Set();
    for (const s of signers) {
      const stepNum = Number(s.step ?? 1);
      if (
        !s.role_key ||
        !s.person_name ||
        !EMAIL_RE.test(String(s.email || "").trim()) ||
        !s.capacity_label ||
        !Number.isInteger(stepNum) ||
        stepNum < 1
      ) {
        return json(
          { ok: false, error: "Each signer requires role_key, person_name, valid email, capacity_label, and integer step >= 1." },
          422,
        );
      }
      if (seenRoles.has(s.role_key)) return json({ ok: false, error: `Duplicate role_key: ${s.role_key}` }, 422);
      seenRoles.add(s.role_key);
    }
    const seenKeys = new Set();
    for (const f of fieldMap) {
      if (!seenRoles.has(f.role)) return json({ ok: false, error: `field_map references unknown role: ${f.role}` }, 422);
      if (!VALID_KINDS.has(f.kind)) return json({ ok: false, error: `field_map field ${f.key} has unknown kind ${f.kind}` }, 422);
      if (!f.key || seenKeys.has(f.key)) return json({ ok: false, error: `Duplicate or missing field key: ${f.key}` }, 422);
      seenKeys.add(f.key);
      if (!Number.isInteger(f.page) || f.page < 1 || f.page > sourcePages) {
        return json({ ok: false, error: `field_map field ${f.key} has invalid page ${f.page} (1..${sourcePages})` }, 422);
      }
      if (!f.rect || typeof f.rect.x !== "number" || typeof f.rect.y !== "number") {
        return json({ ok: false, error: `field_map field ${f.key} requires numeric rect.x and rect.y` }, 422);
      }
    }

    const envelopeId = crypto.randomUUID();
    const at = new Date().toISOString();
    const sourceSha = await sha256Hex(sourceBytes);
    const sourceKey = `envelopes/${envelopeId}/source-${sourceSha.slice(0, 16)}.pdf`;
    await putBlob(env, sourceKey, sourceBytes);
    const fieldMapJson = canonicalJson(fieldMap);
    const fieldMapSha = await sha256Hex(fieldMapJson);

    const stmts = [
      db
        .prepare(
          `INSERT INTO gov_envelopes
            (id, title, status, source_key, source_sha256, source_pages, field_map_json, field_map_sha256,
             depends_on_envelope_id, gate, records_email, president_email, secretary_email,
             notify_on_transition_json, legal_authority_line, prepared_by, operator_label, code_version, created_at)
           VALUES (?,?,'draft',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .bind(
          envelopeId,
          title,
          sourceKey,
          sourceSha,
          sourcePages,
          fieldMapJson,
          fieldMapSha,
          dependsOn,
          gate,
          recordsEmail,
          presidentEmail,
          secretaryEmail,
          JSON.stringify(notifyOnTransition),
          legalAuthorityLine,
          preparedBy,
          operatorLabel,
          codeVersion,
          at,
        ),
    ];
    for (const s of signers) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO gov_signers (id, envelope_id, role_key, person_name, email, capacity_label, signing_summary, step, status)
             VALUES (?,?,?,?,?,?,?,?,'waiting')`,
          )
          .bind(
            crypto.randomUUID(),
            envelopeId,
            s.role_key,
            String(s.person_name).trim(),
            String(s.email).trim().toLowerCase(),
            String(s.capacity_label).trim(),
            String(s.signing_summary || "").trim(),
            Number(s.step ?? 1),
          ),
      );
    }
    await db.batch(stmts);
    await appendEvent(db, {
      envelopeId,
      type: "envelope.created",
      at,
      ip,
      ua,
      data: {
        title,
        prepared_by: preparedBy,
        source_sha256: sourceSha,
        source_pages: sourcePages,
        field_map_sha256: fieldMapSha,
        signer_count: signers.length,
        depends_on_envelope_id: dependsOn,
        gate,
      },
    });
    return json({
      ok: true,
      envelope_id: envelopeId,
      source_sha256: sourceSha,
      source_pages: sourcePages,
      field_map_sha256: fieldMapSha,
    }, 201);
  }

  const envMatch = path.match(
    /^\/gov\/admin\/envelopes\/([^/]+)(?:\/(send|attest|void|reissue|retry-finalize|archive|executed\.pdf|download\/.+))?$/,
  );
  if (!envMatch) return json({ ok: false, error: "Not found" }, 404);
  const [, envelopeId, action] = envMatch;
  if (!UUID_RE.test(envelopeId)) return json({ ok: false, error: "Invalid envelope id" }, 400);

  const envelope = await db.prepare("SELECT * FROM gov_envelopes WHERE id = ?").bind(envelopeId).first();
  if (!envelope) return json({ ok: false, error: "Envelope not found" }, 404);

  if (action && action.startsWith("download/") && method === "GET") {
    const artifact = action.slice("download/".length);
    if (artifact === "executed") {
      if (!envelope.executed_key) return json({ ok: false, error: "Envelope is not completed yet." }, 404);
      const bytes = await getBlob(env, envelope.executed_key);
      if (!bytes) return json({ ok: false, error: "Executed PDF missing" }, 404);
      return new Response(bytes, {
        headers: secHeaders({
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="01_Executed_Document_With_Audit_Certificate.pdf"`,
        }),
      });
    }
    if (artifact === "source") {
      const bytes = await getBlob(env, envelope.source_key);
      if (!bytes) return json({ ok: false, error: "Source PDF missing" }, 404);
      return new Response(bytes, {
        headers: secHeaders({
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="02_Original_Untouched_Source.pdf"`,
        }),
      });
    }
    if (artifact === "manifest") {
      const bundle = await buildAuditPackageBundle(db, env, envelope);
      return new Response(bundle.manifestBundleJson, {
        headers: secHeaders({
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="03_Signed_Audit_Manifest.json"`,
        }),
      });
    }
    if (artifact === "pubkey") {
      if (!envelope.manifest_pub_jwk) return json({ ok: false, error: "Public key not finalized yet." }, 404);
      return new Response(envelope.manifest_pub_jwk + "\n", {
        headers: secHeaders({
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="04_Ed25519_Public_Key.jwk.json"`,
        }),
      });
    }
    if (artifact === "report") {
      const bundle = await buildAuditPackageBundle(db, env, envelope);
      return new Response(bundle.auditReportText, {
        headers: secHeaders({
          "Content-Type": "text/plain; charset=utf-8",
          "Content-Disposition": `attachment; filename="06_AUDIT_TRAIL_REPORT.txt"`,
        }),
      });
    }
    if (artifact === "verifier") {
      return new Response(OFFLINE_VERIFIER_SOURCE, {
        headers: secHeaders({
          "Content-Type": "text/javascript; charset=utf-8",
          "Content-Disposition": `attachment; filename="07_verify_offline.mjs"`,
        }),
      });
    }
    if (artifact.startsWith("counterpart/")) {
      const roleKey = decodeURIComponent(artifact.slice("counterpart/".length));
      const signer = await db
        .prepare("SELECT * FROM gov_signers WHERE envelope_id = ? AND role_key = ?")
        .bind(envelopeId, roleKey)
        .first();
      if (!signer || !signer.counterpart_key) return json({ ok: false, error: "Signed counterpart not available yet." }, 404);
      const bytes = await getBlob(env, signer.counterpart_key);
      if (!bytes) return json({ ok: false, error: "Counterpart PDF missing" }, 404);
      return new Response(bytes, {
        headers: secHeaders({
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${counterpartArchiveFileName(signer)}"`,
        }),
      });
    }
    return json({ ok: false, error: "Unknown audit artifact" }, 404);
  }

  if (action === "archive" && method === "POST") {
    if (envelope.status !== "completed" || !envelope.executed_key) {
      return json({ ok: false, error: "Only completed envelopes can be archived to Google Drive." }, 409);
    }
    const res = await archiveExecutedToDrive(env, envelopeId, { ensureMissingFiles: true });
    return json({ ok: res.status === "done", ...res }, res.status === "done" ? 200 : 502);
  }

  if (!action && method === "GET") {
    const signers =
      (
        await db
          .prepare(
            `SELECT id, role_key, person_name, email, capacity_label, signing_summary, step, status,
                    invited_at, verified_at, viewed_at, pages_viewed, consent_at,
                    signed_at, delivered_at, delivery_provider_id, counterpart_sha256, fields_json
             FROM gov_signers WHERE envelope_id = ? ORDER BY step ASC, role_key ASC`,
          )
          .bind(envelopeId)
          .all()
      ).results || [];
    const emails =
      (
        await db
          .prepare("SELECT id, signer_id, kind, to_email, status, attempts, provider_id, last_error, sent_at FROM gov_email_outbox WHERE envelope_id = ? ORDER BY created_at ASC")
          .bind(envelopeId)
          .all()
      ).results || [];
    const chain = await verifyEventChain(db, envelopeId);
    return json({
      ok: true,
      envelope: {
        id: envelope.id,
        title: envelope.title,
        status: envelope.status,
        source_sha256: envelope.source_sha256,
        source_pages: envelope.source_pages,
        field_map_sha256: envelope.field_map_sha256,
        depends_on_envelope_id: envelope.depends_on_envelope_id,
        gate: envelope.gate,
        part_a_effective_at: envelope.part_a_effective_at,
        part_b_effective_at: envelope.part_b_effective_at,
        transition_time: envelope.transition_time,
        executed_sha256: envelope.executed_sha256,
        manifest_sig: envelope.manifest_sig,
        manifest_pub_fp: envelope.manifest_pub_fp,
        drive_status: envelope.drive_status,
        drive_file_id: envelope.drive_file_id,
        drive_link: envelope.drive_link,
        created_at: envelope.created_at,
        completed_at: envelope.completed_at,
      },
      signers,
      emails,
      event_chain: chain,
    });
  }

  if (action === "executed.pdf" && method === "GET") {
    if (!envelope.executed_key) return json({ ok: false, error: "Envelope is not completed yet." }, 404);
    const bytes = await getBlob(env, envelope.executed_key);
    if (!bytes) return json({ ok: false, error: "Executed PDF missing" }, 404);
    return new Response(bytes, {
      headers: secHeaders({
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="executed-${envelope.id.slice(0, 8)}.pdf"`,
      }),
    });
  }

  if (action === "send" && method === "POST") {
    // Preflight all required cryptographic & mail secrets BEFORE committing or sending anything.
    if (!env.GOV_PEPPER) return json({ ok: false, error: "Preflight failed: GOV_PEPPER not configured." }, 409);
    if (!mailConfigured(env)) return json({ ok: false, error: "Preflight failed: mail transport not configured." }, 409);
    try {
      const k = await loadEd25519Key(env);
      if (!k) return json({ ok: false, error: "Preflight failed: GOV_ED25519_PRIVATE not configured." }, 409);
    } catch (err) {
      return json({ ok: false, error: `Preflight failed: invalid GOV_ED25519_PRIVATE (${err?.message || err}).` }, 409);
    }

    if (envelope.depends_on_envelope_id) {
      const dep = await db
        .prepare("SELECT status, completed_at, transition_time FROM gov_envelopes WHERE id = ?")
        .bind(envelope.depends_on_envelope_id)
        .first();
      if (!dep || dep.status !== "completed") {
        return json(
          { ok: false, error: `Blocked by dependency: prerequisite envelope ${envelope.depends_on_envelope_id} is not completed yet.` },
          409,
        );
      }
      if (envelope.gate === "after_transition" && !dep.transition_time) {
        return json({ ok: false, error: "Blocked by dependency: prerequisite Transition Time not yet fixed." }, 409);
      }
    }

    // Atomic conditional claim prevents double-send race.
    const claim = await db
      .prepare("UPDATE gov_envelopes SET status='sent' WHERE id=? AND status='draft'")
      .bind(envelopeId)
      .run();
    if (Number(claim?.meta?.changes || 0) !== 1) {
      return json({ ok: false, error: `Envelope cannot be sent from status '${envelope.status}'.` }, 409);
    }
    const minRow = await db
      .prepare("SELECT MIN(step) AS first_step FROM gov_signers WHERE envelope_id = ?")
      .bind(envelopeId)
      .first();
    const firstStep = Number(minRow?.first_step || 1);
    const at = new Date().toISOString();
    await appendEvent(db, { envelopeId, type: "envelope.sent", at, ip, ua, data: { first_step: firstStep } });
    const issued = await sendInvitesForStep(env, url.origin, envelope, firstStep, ip, ua);
    return json({ ok: true, envelope_id: envelopeId, status: "sent", invited: issued });
  }

  if (action === "reissue" && method === "POST") {
    if (!["sent", "in_progress"].includes(envelope.status)) {
      return json({ ok: false, error: `Cannot reissue invites in status '${envelope.status}'.` }, 409);
    }
    let body = {};
    try {
      body = await request.json();
    } catch {}
    const roleKey = String(body?.role_key || "").trim();
    if (!roleKey) return json({ ok: false, error: "role_key is required" }, 422);
    const signer = await db
      .prepare("SELECT * FROM gov_signers WHERE envelope_id = ? AND role_key = ?")
      .bind(envelopeId, roleKey)
      .first();
    if (!signer) return json({ ok: false, error: "Signer not found" }, 404);
    if (signer.status === "signed") return json({ ok: false, error: "Signer has already signed." }, 409);
    if (!(await isStepUnlocked(db, envelopeId, signer.step))) {
      return json({ ok: false, error: "Signer's step is not unlocked yet." }, 409);
    }
    // Revoke existing sessions for this signer, reset to 'waiting' (or rescue stranded 'waiting'), and issue fresh link
    await db.prepare("DELETE FROM gov_sessions WHERE signer_id = ?").bind(signer.id).run();
    const reset = await db
      .prepare("UPDATE gov_signers SET status='waiting' WHERE id=? AND status IN ('waiting','invited','verified')")
      .bind(signer.id)
      .run();
    if (Number(reset?.meta?.changes || 0) !== 1) return json({ ok: false, error: "Could not reissue invite." }, 409);
    const skipEmail = Boolean(body?.skip_email);
    const issued = await sendInvitesForStep(env, url.origin, envelope, signer.step, ip, ua, { skipEmail });
    return json({ ok: true, reissued: issued.filter((x) => x.role_key === roleKey) });
  }

  if (action === "retry-finalize" && method === "POST") {
    if (envelope.status === "completed") return json({ ok: true, status: "completed", executed_sha256: envelope.executed_sha256 });
    const remaining = await db
      .prepare("SELECT COUNT(*) AS cnt FROM gov_signers WHERE envelope_id = ? AND status <> 'signed'")
      .bind(envelopeId)
      .first();
    if (Number(remaining?.cnt || 0) > 0) {
      return json({ ok: false, error: "Cannot finalize: not all signers have signed." }, 409);
    }
    const fin = await finalizeEnvelope(env, envelopeId, ip, ua, { forceReclaim: true });
    return json({ ok: true, ...fin });
  }

  if (action === "attest" && method === "POST") {
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ ok: false, error: "Invalid JSON" }, 400);
    }
    const note = String(body?.note || "").trim();
    const attestedBy = String(body?.attested_by || "Alec Tranel").trim();
    const signerId = body?.signer_id ? String(body.signer_id) : null;
    if (!note) return json({ ok: false, error: "note is required" }, 422);
    const hash = await appendEvent(db, {
      envelopeId,
      signerId,
      type: "admin.identity_attested",
      at: new Date().toISOString(),
      ip,
      ua,
      data: { note, attested_by: attestedBy },
    });
    return json({ ok: true, event_hash: hash });
  }

  if (action === "void" && method === "POST") {
    let body = {};
    try {
      body = await request.json();
    } catch {}
    const upd = await db
      .prepare("UPDATE gov_envelopes SET status='voided' WHERE id=? AND status IN ('draft','sent','in_progress')")
      .bind(envelopeId)
      .run();
    if (Number(upd?.meta?.changes || 0) !== 1) {
      return json({ ok: false, error: `Envelope cannot be voided from status '${envelope.status}'.` }, 409);
    }
    await appendEvent(db, {
      envelopeId,
      type: "envelope.voided",
      at: new Date().toISOString(),
      ip,
      ua,
      data: { reason: String(body?.reason || "").trim() },
    });
    return json({ ok: true, status: "voided" });
  }

  return json({ ok: false, error: "Method not allowed" }, 405);
}

// ---------------------------------------------------------------------------
// Authenticated Signer Session Routes (/gov/s/*)
// ---------------------------------------------------------------------------
async function handleSignerSessionRoutes(request, env, url, path, method, sess, ip, ua, ctx) {
  const db = env.GOV_DB;
  const fieldMap = JSON.parse(sess.field_map_json || "[]");
  const myFields = fieldMap.filter((f) => f.role === sess.role_key);

  if (path === "/gov/s/meta" && method === "GET") {
    const unlocked = await isStepUnlocked(db, sess.envelope_id, sess.step);
    return json({
      ok: true,
      envelope_id: sess.envelope_id,
      envelope_title: sess.envelope_title,
      envelope_status: sess.envelope_status,
      source_sha256: sess.source_sha256,
      source_pages: sess.source_pages,
      person_name: sess.person_name,
      email: sess.email,
      capacity_label: sess.capacity_label,
      signing_summary: sess.signing_summary || "",
      role_key: sess.role_key,
      step: sess.step,
      step_ready: unlocked,
      status: sess.status,
      viewed_at: sess.viewed_at,
      pages_viewed: sess.pages_viewed,
      consent_at: sess.consent_at,
      consent_statements: CONSENT_STATEMENTS,
      current_central_date: formatCentralDateOnly(new Date().toISOString()),
      signed_at: sess.signed_at,
      counterpart_sha256: sess.counterpart_sha256,
      executed_sha256: sess.executed_sha256,
      transition_time: sess.transition_time,
      text_fields: myFields
        .filter((f) => f.kind === "text")
        .map((f) => ({
          key: f.key,
          label: f.label || f.key,
          placeholder: f.placeholder || 'Write "None" if none',
          required: f.required !== false,
        })),
      // Full interactive field placements for THIS signer only (sorted page-by-page, top-to-bottom)
      // so the PandaDoc/DocuSign-style viewer renders exact clickable boxes right on the PDF pages.
      my_fields: [...myFields]
        .sort((a, b) => Number(a.page) - Number(b.page) || Number(b.rect?.y || 0) - Number(a.rect?.y || 0))
        .map((f) => ({
          key: f.key,
          kind: f.kind,
          page: Number(f.page),
          label: f.label || f.key,
          placeholder: f.placeholder || 'Write "None" if none',
          required: f.required !== false,
          size: f.size || 9.5,
          rect: f.rect,
        })),
    });
  }

  if (path === "/gov/s/source.pdf" && method === "GET") {
    const bytes = await getBlob(env, sess.source_key);
    if (!bytes) return json({ ok: false, error: "Source PDF missing" }, 404);
    return new Response(bytes, {
      headers: secHeaders(
        {
          "Content-Type": "application/pdf",
          "Content-Disposition": 'inline; filename="document-to-sign.pdf"',
        },
        { allowSameOriginFrame: true },
      ),
    });
  }

  if (path === "/gov/s/viewed" && method === "POST") {
    let body = {};
    try {
      body = await request.json();
    } catch {}
    const pagesViewed = Math.min(Number(sess.source_pages), Math.max(0, Number(body?.pages_viewed || 0)));
    const at = new Date().toISOString();
    await db
      .prepare("UPDATE gov_signers SET pages_viewed = MAX(pages_viewed, ?) WHERE id = ?")
      .bind(pagesViewed, sess.id)
      .run();
    if (pagesViewed >= Number(sess.source_pages)) {
      const marked = await db
        .prepare("UPDATE gov_signers SET viewed_at = ? WHERE id = ? AND viewed_at IS NULL")
        .bind(at, sess.id)
        .run();
      if (Number(marked?.meta?.changes || 0) === 1) {
        await appendEvent(db, {
          envelopeId: sess.envelope_id,
          signerId: sess.id,
          type: "signer.viewed",
          at,
          ip,
          ua,
          data: { pages_viewed: pagesViewed, source_pages: sess.source_pages },
        });
      }
    }
    return json({ ok: true, pages_viewed: pagesViewed, complete: pagesViewed >= Number(sess.source_pages) });
  }

  if (path === "/gov/s/consent" && method === "POST") {
    let body = {};
    try {
      body = await request.json();
    } catch {}
    if (body?.accepted !== true) return json({ ok: false, error: "Explicit consent is required." }, 422);
    // Reject consent before viewing through the last page so the timeline can never be inverted.
    const fresh = await db.prepare("SELECT viewed_at, pages_viewed, consent_at FROM gov_signers WHERE id = ?").bind(sess.id).first();
    if (!fresh?.viewed_at || Number(fresh.pages_viewed) < Number(sess.source_pages)) {
      return json({ ok: false, error: "Please view through the final page of the document before consenting." }, 422);
    }
    const at = new Date().toISOString();
    const marked = await db
      .prepare("UPDATE gov_signers SET consent_at = ?, consent_text = ? WHERE id = ? AND consent_at IS NULL")
      .bind(at, CONSENT_VERBATIM, sess.id)
      .run();
    if (Number(marked?.meta?.changes || 0) === 1) {
      await appendEvent(db, {
        envelopeId: sess.envelope_id,
        signerId: sess.id,
        type: "signer.consented",
        at,
        ip,
        ua,
        data: { consent_text: CONSENT_VERBATIM },
      });
    }
    return json({ ok: true, consent_at: fresh.consent_at || at, consent_text: CONSENT_VERBATIM });
  }

  if (path === "/gov/s/counterpart.pdf" && method === "GET") {
    if (!sess.counterpart_key) return json({ ok: false, error: "Not signed yet." }, 404);
    const bytes = await getBlob(env, sess.counterpart_key);
    if (!bytes) return json({ ok: false, error: "Counterpart PDF missing" }, 404);
    return new Response(bytes, {
      headers: secHeaders({
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="signed-counterpart-${sess.role_key}.pdf"`,
      }),
    });
  }

  if (path === "/gov/s/executed.pdf" && method === "GET") {
    if (!sess.executed_key) return json({ ok: false, error: "Envelope is not yet fully executed." }, 404);
    const bytes = await getBlob(env, sess.executed_key);
    if (!bytes) return json({ ok: false, error: "Executed PDF missing" }, 404);
    return new Response(bytes, {
      headers: secHeaders({
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="executed-${sess.envelope_id.slice(0, 8)}.pdf"`,
      }),
    });
  }

  if (path === "/gov/s/sign" && method === "POST") {
    if (sess.envelope_status === "voided") return json({ ok: false, error: "Envelope has been voided." }, 410);
    if (sess.status === "signed") return json({ ok: false, error: "You have already signed this document." }, 409);

    const contentLen = Number(request.headers.get("Content-Length") || 0);
    if (contentLen > MAX_SIGN_BODY_BYTES) {
      return json({ ok: false, error: "Submission too large." }, 413);
    }
    const rawText = await request.text();
    if (rawText.length > MAX_SIGN_BODY_BYTES) {
      return json({ ok: false, error: "Submission too large." }, 413);
    }
    let body;
    try {
      body = JSON.parse(rawText);
    } catch {
      return json({ ok: false, error: "Invalid JSON" }, 400);
    }

    // 1. Pin frozen source SHA-256
    if (String(body?.source_sha256 || "").trim().toLowerCase() !== sess.source_sha256) {
      return json({ ok: false, error: "Document fingerprint mismatch. Reload and review the exact document before signing." }, 409);
    }
    // 2. Require full document review + verbatim e-sign consent
    const fresh = await db.prepare("SELECT * FROM gov_signers WHERE id = ?").bind(sess.id).first();
    if (!fresh?.viewed_at || Number(fresh.pages_viewed) < Number(sess.source_pages)) {
      return json({ ok: false, error: "Please view through the final page of the document before signing." }, 422);
    }
    if (!fresh?.consent_at) {
      return json({ ok: false, error: "Please confirm your consent to sign electronically first." }, 422);
    }
    // 3. Validate all required fill-in fields (never prefilled)
    const suppliedFields = body?.fields && typeof body.fields === "object" ? body.fields : {};
    const cleanFields = {};
    for (const f of myFields.filter((x) => x.kind === "text")) {
      const val = String(suppliedFields[f.key] ?? "").trim();
      if (f.required !== false && !val) {
        return json({ ok: false, error: `Please complete "${f.label || f.key}" (enter "None" if none).` }, 422);
      }
      cleanFields[f.key] = val.slice(0, 1000);
    }
    // 4. Validate PNG base64, IHDR bounds, and pdf-lib embed BEFORE storing any blob (fixes M1!)
    const sigDataUrl = String(body?.signature_png || "");
    if (!sigDataUrl.startsWith("data:image/png;base64,")) {
      return json({ ok: false, error: "Please draw or type your signature." }, 422);
    }
    const sigBytes = safeB64ToBytes(sigDataUrl.slice("data:image/png;base64,".length));
    if (!sigBytes || !sigBytes.byteLength || sigBytes.byteLength > MAX_SIG_BYTES || !parsePngDimensions(sigBytes)) {
      return json({ ok: false, error: "Invalid or oversized signature image." }, 422);
    }
    try {
      const testPdf = await PDFDocument.create();
      await testPdf.embedPng(sigBytes);
    } catch {
      return json({ ok: false, error: "Signature PNG could not be parsed. Please clear and sign again." }, 422);
    }
    const signatureType = body?.signature_type === "typed" ? "typed" : "drawn";
    const typedSignatureText = signatureType === "typed" ? String(body?.typed_signature_text || "").trim().slice(0, 120) : "";

    // 5. Server-side signing order check
    if (!(await isStepUnlocked(db, sess.envelope_id, sess.step))) {
      return json({ ok: false, error: "Earlier signers must complete their step before you can sign." }, 409);
    }

    const signedAt = new Date().toISOString();
    const cf = request.cf || {};
    const geo = { country: cf.country || "", region: cf.region || "", city: cf.city || "" };
    const fieldsJson = canonicalJson(cleanFields);
    const fieldsSha = await sha256Hex(fieldsJson);

    // 6. Store signature PNG with content-addressed key (retry-safe, idempotent)
    const sigSha = await sha256Hex(sigBytes);
    const sigKey = `envelopes/${sess.envelope_id}/sig-${sess.role_key}-${sigSha.slice(0, 16)}.png`;
    await putBlob(env, sigKey, sigBytes);

    const sourceBytes = await getBlob(env, sess.source_key);
    if (!sourceBytes?.byteLength) return json({ ok: false, error: "Frozen source PDF missing." }, 500);

    const envelopeRow = await db.prepare("SELECT * FROM gov_envelopes WHERE id = ?").bind(sess.envelope_id).first();
    const existingEvents =
      (await db.prepare("SELECT * FROM gov_events WHERE envelope_id = ? ORDER BY seq ASC").bind(sess.envelope_id).all())
        .results || [];
    const currentHead = existingEvents.length ? existingEvents[existingEvents.length - 1].hash : "0".repeat(64);

    const signerSnapshot = {
      ...fresh,
      fields_json: fieldsJson,
      fields_sha256: fieldsSha,
      sig_key: sigKey,
      sig_sha256: sigSha,
      signature_type: signatureType,
      typed_signature_text: typedSignatureText,
      signed_at: signedAt,
      delivered_at: null, // printed honestly on counterpart before records email is sent
      delivery_provider_id: null,
      ip,
      user_agent: ua,
      country: geo.country,
      region: geo.region,
      city: geo.city,
    };

    let counterpartBytes;
    try {
      counterpartBytes = await buildCounterpartPdf({
        sourceBytes,
        envelope: envelopeRow,
        signer: signerSnapshot,
        fieldMap,
        sigPngBytes: sigBytes,
        events: existingEvents,
        headHash: currentHead,
      });
    } catch (err) {
      return json({ ok: false, error: `Could not build signed PDF: ${err?.message || err}` }, 422);
    }

    const counterpartSha = await sha256Hex(counterpartBytes);
    const counterpartKey = `envelopes/${sess.envelope_id}/counterpart-${sess.role_key}-${counterpartSha.slice(0, 16)}.pdf`;
    await putBlob(env, counterpartKey, counterpartBytes);

    // 7. Atomic conditional UPDATE enforcing signing order + envelope not voided + preventing double-sign
    const upd = await db
      .prepare(
        `UPDATE gov_signers
         SET status = 'signed', fields_json = ?, fields_sha256 = ?, sig_key = ?, sig_sha256 = ?,
             signature_type = ?, typed_signature_text = ?, counterpart_key = ?, counterpart_sha256 = ?,
             signed_at = ?, ip = ?, user_agent = ?, country = ?, region = ?, city = ?
         WHERE id = ? AND status = 'verified'
           AND EXISTS (
             SELECT 1 FROM gov_envelopes WHERE id = ? AND status IN ('sent','in_progress')
           )
           AND NOT EXISTS (
             SELECT 1 FROM gov_signers WHERE envelope_id = ? AND step < ? AND status <> 'signed'
           )`,
      )
      .bind(
        fieldsJson,
        fieldsSha,
        sigKey,
        sigSha,
        signatureType,
        typedSignatureText,
        counterpartKey,
        counterpartSha,
        signedAt,
        ip,
        ua,
        geo.country,
        geo.region,
        geo.city,
        sess.id,
        sess.envelope_id,
        sess.envelope_id,
        sess.step,
      )
      .run();
    if (Number(upd?.meta?.changes || 0) !== 1) {
      return json({ ok: false, error: "Signing step could not be committed (already signed, voided, or out of order)." }, 409);
    }

    await db
      .prepare("UPDATE gov_envelopes SET status = 'in_progress' WHERE id = ? AND status = 'sent'")
      .bind(sess.envelope_id)
      .run();

    await appendEvent(db, {
      envelopeId: sess.envelope_id,
      signerId: sess.id,
      type: "signer.signed",
      at: signedAt,
      ip,
      ua,
      data: {
        role_key: sess.role_key,
        capacity_label: sess.capacity_label,
        source_sha256: sess.source_sha256,
        fields_sha256: fieldsSha,
        sig_sha256: sigSha,
        counterpart_sha256: counterpartSha,
        signature_type: signatureType,
      },
    });

    // Record Part A / Part B effective timestamps on the envelope when the corresponding steps finish
    if (sess.role_key === "alec_director") {
      await db
        .prepare("UPDATE gov_envelopes SET part_a_effective_at = COALESCE(part_a_effective_at, ?) WHERE id = ?")
        .bind(signedAt, sess.envelope_id)
        .run();
    } else if (sess.role_key === "alec_founder") {
      await db
        .prepare("UPDATE gov_envelopes SET part_b_effective_at = COALESCE(part_b_effective_at, ?) WHERE id = ?")
        .bind(signedAt, sess.envelope_id)
        .run();
    }

    // 8. REAL DELIVERY to President & Secretary / Corporate Records.
    // Insert ALL records_delivery outbox rows in one atomic batch FIRST so reconcileSignerDelivery
    // only stamps delivered_at once EVERY required records recipient has been accepted by the mail provider.
    const recordsRecipients = [
      ...new Set(
        [envelopeRow.records_email, envelopeRow.president_email, envelopeRow.secretary_email].filter((e) =>
          EMAIL_RE.test(String(e || "")),
        ),
      ),
    ];
    const recRowIds = [];
    const recBatch = [];
    const recEnqAt = new Date().toISOString();
    const recSubject = `Corporate Record Delivery: ${sess.person_name} signed ${envelopeRow.title}`;
    const recText =
      `Corporate governance delivery notice for Adapt To Life NFP:\n\n` +
      `Signer: ${sess.person_name} (${sess.capacity_label})\n` +
      `Document: ${envelopeRow.title}\n` +
      `Signed At: ${formatCentral(signedAt)} (${signedAt})\n` +
      `Counterpart SHA-256: ${counterpartSha}\n\n` +
      `The signed counterpart PDF is attached for the corporate minute book.`;
    const recHtml = houseShell(
      `<p><strong>Corporate Record Delivery</strong></p>` +
        `<p><strong>Signer:</strong> ${esc(sess.person_name)} (${esc(sess.capacity_label)})<br>` +
        `<strong>Document:</strong> ${esc(envelopeRow.title)}<br>` +
        `<strong>Signed At:</strong> ${esc(formatCentral(signedAt))}</p>` +
        `<p style="font-size:12px;color:#555;font-family:monospace">Counterpart SHA-256: ${esc(counterpartSha)}</p>`,
    );
    for (const recEmail of recordsRecipients) {
      const rowId = crypto.randomUUID();
      recRowIds.push(rowId);
      recBatch.push(
        db
          .prepare(
            `INSERT INTO gov_email_outbox
              (id, envelope_id, signer_id, kind, to_email, reply_to_email, subject, text_body, html_body,
               attachment_key, attachment_name, extra_files_json, status, attempts, created_at)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,NULL,'pending',0,?)`,
          )
          .bind(
            rowId,
            sess.envelope_id,
            sess.id,
            "records_delivery",
            recEmail,
            envelopeRow.records_email || null,
            recSubject,
            recText,
            recHtml,
            counterpartKey,
            `signed-counterpart-${sess.role_key}.pdf`,
            recEnqAt,
          ),
      );
    }
    if (recBatch.length) await db.batch(recBatch);
    for (const rowId of recRowIds) {
      await processGovEmail(env, rowId);
    }
    // Read back delivered_at: it is non-null ONLY if every records_delivery email was accepted by mail provider!
    const delivCheck = await db.prepare("SELECT delivered_at FROM gov_signers WHERE id = ?").bind(sess.id).first();
    const finalDeliveredAt = delivCheck?.delivered_at || null;

    // 9. Email signer their counterpart copy + fingerprints + airtight past-tense confirmation anchor
    const ctDateStr = formatCentralDateOnly(signedAt);
    const confirmSentence = `I, ${sess.person_name}, confirm that on ${ctDateStr} I signed ${envelopeRow.title} as ${sess.capacity_label} using the Corporation's electronic signing system. Signed copy SHA-256: ${counterpartSha}.`;
    await enqueueEmail(env, {
      envelopeId: sess.envelope_id,
      signerId: sess.id,
      kind: "counterpart",
      toEmail: sess.email,
      replyToEmail: envelopeRow.records_email,
      subject: `Signed copy: ${envelopeRow.title} (${sess.capacity_label})`,
      textBody:
        `Hi ${sess.person_name},\n\n` +
        `Your signature is complete. Nothing more is needed from you (signed ${formatCentral(signedAt)}).\n\n` +
        `Your signed counterpart PDF (with Signature Certificate) is attached for your records.\n` +
        `Source PDF SHA-256: ${envelopeRow.source_sha256}\n` +
        `Counterpart PDF SHA-256: ${counterpartSha}\n\n` +
        `For the Corporation's permanent records, please reply to this email with this line:\n"${confirmSentence}"\n\n` +
        `Once all signers finish, we will email you the final fully executed packet.\n\n` +
        `Adapt To Life NFP · EIN 41-3213344`,
      htmlBody: houseShell(
        `<p>Hi ${esc(sess.person_name)},</p>` +
          `<p>Your signature on <strong>${esc(envelopeRow.title)}</strong> (${esc(sess.capacity_label)}) is complete. Nothing more is needed from you (signed ${esc(formatCentral(signedAt))}).</p>` +
          `<p>Your signed counterpart PDF (including the Signature Certificate) is attached for your records.</p>` +
          `<p style="font-size:12px;color:#555;font-family:monospace">Source SHA-256: ${esc(envelopeRow.source_sha256)}<br>Counterpart SHA-256: ${esc(counterpartSha)}</p>` +
          `<p>For the Corporation's permanent records, please reply to this email with this line:</p>` +
          `<p style="padding:10px 12px;background:#EFE8DC;border-radius:8px;font-size:14px"><em>"${esc(confirmSentence)}"</em></p>`,
      ),
      attachmentKey: counterpartKey,
      attachmentName: `signed-counterpart-${sess.role_key}.pdf`,
    });

    // 10. Advance signing order OR finalize completed envelope (concurrency-safe!)
    const remainingInStep = await db
      .prepare("SELECT COUNT(*) AS cnt FROM gov_signers WHERE envelope_id = ? AND step = ? AND status <> 'signed'")
      .bind(sess.envelope_id, sess.step)
      .first();

    let nextStepInvited = [];
    let envelopeCompleted = false;
    let executedSha = null;
    let transitionTime = null;

    if (Number(remainingInStep?.cnt || 0) === 0) {
      const nextStepRow = await db
        .prepare("SELECT MIN(step) AS next_step FROM gov_signers WHERE envelope_id = ? AND step > ? AND status = 'waiting'")
        .bind(sess.envelope_id, sess.step)
        .first();
      if (nextStepRow?.next_step != null) {
        nextStepInvited = await sendInvitesForStep(env, url.origin, envelopeRow, Number(nextStepRow.next_step), ip, ua);
      } else {
        const remainingAll = await db
          .prepare("SELECT COUNT(*) AS cnt FROM gov_signers WHERE envelope_id = ? AND status <> 'signed'")
          .bind(sess.envelope_id)
          .first();
        if (Number(remainingAll?.cnt || 0) === 0) {
          const fin = await finalizeEnvelope(env, sess.envelope_id, ip, ua);
          if (fin.status === "completed") {
            envelopeCompleted = true;
            executedSha = fin.executedSha;
            transitionTime = fin.transitionTime;
          }
        }
      }
    }

    const samePersonNext = nextStepInvited.find((x) => x.email === sess.email);

    return json({
      ok: true,
      signed_at: signedAt,
      delivered_at: finalDeliveredAt,
      counterpart_sha256: counterpartSha,
      counterpart_download: "/gov/s/counterpart.pdf",
      envelope_completed: envelopeCompleted,
      executed_sha256: executedSha,
      executed_download: envelopeCompleted ? "/gov/s/executed.pdf" : null,
      transition_time: transitionTime,
      next_step_url: samePersonNext ? samePersonNext.link : null,
      confirm_sentence: confirmSentence,
    });
  }

  return json({ ok: false, error: "Not found" }, 404);
}

// ---------------------------------------------------------------------------
// Idempotent, Concurrency-Safe Finalization (atomic claim + winner guard + cron recoverable)
// ---------------------------------------------------------------------------
async function finalizeEnvelope(env, envelopeId, ip = "", ua = "", { forceReclaim = false } = {}) {
  const db = env.GOV_DB;
  const preEnv = await db.prepare("SELECT * FROM gov_envelopes WHERE id = ?").bind(envelopeId).first();
  if (!preEnv) return { status: "missing", executedSha: null, transitionTime: null };
  if (preEnv.status === "completed") {
    return { status: "completed", executedSha: preEnv.executed_sha256, transitionTime: preEnv.transition_time };
  }

  const preSigners =
    (
      await db
        .prepare("SELECT * FROM gov_signers WHERE envelope_id = ? ORDER BY step ASC, role_key ASC")
        .bind(envelopeId)
        .all()
    ).results || [];
  if (!preSigners.length || preSigners.some((s) => s.status !== "signed")) {
    return { status: "incomplete", executedSha: null, transitionTime: null };
  }
  // CRITICAL: A gated envelope (e.g. after_part_b Transition Time) MUST NOT finalize or fix a Transition Time
  // until EVERY signer's records_delivery email has been accepted by the mail provider (real delivered_at).
  if (preEnv.gate === "after_part_b" && preSigners.some((s) => !s.delivered_at)) {
    return { status: "awaiting_delivery", executedSha: null, transitionTime: null };
  }

  // Unique lexicographically-sortable claim token prevents two overlapping finalize runs from both committing!
  const claimToken = new Date().toISOString().replace("Z", "") + "-" + randomHex(4) + "Z";
  const staleCut = new Date(Date.now() - STALE_FINALIZE_MS).toISOString();

  const claim = forceReclaim
    ? await db
        .prepare(
          `UPDATE gov_envelopes
           SET status = 'finalizing', finalizing_started_at = ?
           WHERE id = ? AND status IN ('sent','in_progress','finalizing')`,
        )
        .bind(claimToken, envelopeId)
        .run()
    : await db
        .prepare(
          `UPDATE gov_envelopes
           SET status = 'finalizing', finalizing_started_at = ?
           WHERE id = ? AND (status IN ('sent','in_progress') OR (status = 'finalizing' AND finalizing_started_at < ?))`,
        )
        .bind(claimToken, envelopeId, staleCut)
        .run();

  if (Number(claim?.meta?.changes || 0) !== 1) {
    const cur = await db
      .prepare("SELECT status, executed_sha256, transition_time FROM gov_envelopes WHERE id = ?")
      .bind(envelopeId)
      .first();
    return {
      status: cur?.status || "skipped",
      executedSha: cur?.executed_sha256 || null,
      transitionTime: cur?.transition_time || null,
    };
  }

  const completedAt = new Date().toISOString();
  const envelope = await db.prepare("SELECT * FROM gov_envelopes WHERE id = ?").bind(envelopeId).first();
  const fieldMap = JSON.parse(envelope.field_map_json || "[]");
  const sourceBytes = await getBlob(env, envelope.source_key);
  if (!sourceBytes?.byteLength) throw new Error("Source PDF missing during finalization");

  const signers =
    (
      await db
        .prepare("SELECT * FROM gov_signers WHERE envelope_id = ? ORDER BY step ASC, role_key ASC")
        .bind(envelopeId)
        .all()
    ).results || [];

  // Compute Transition Time ONLY from verified mail-provider delivery timestamps + Part B effective time.
  let transitionTime = null;
  let transitionBasis = null;
  if (envelope.gate === "after_part_b") {
    if (signers.some((s) => !s.delivered_at)) {
      return { status: "awaiting_delivery", executedSha: null, transitionTime: null };
    }
    const dep = await db
      .prepare("SELECT id, part_b_effective_at, completed_at FROM gov_envelopes WHERE id = ?")
      .bind(envelope.depends_on_envelope_id)
      .first();
    const partBTime = dep?.part_b_effective_at || dep?.completed_at || completedAt;
    const deliveredTimes = signers.map((s) => s.delivered_at).sort();
    const latestDelivery = deliveredTimes[deliveredTimes.length - 1];
    transitionTime = latestDelivery > partBTime ? latestDelivery : partBTime;
    const perSigner = signers
      .map(
        (s) =>
          `${s.person_name}'s signed acceptance was accepted by the mail provider for delivery to the President and Secretary at ${formatCentral(s.delivered_at)} (${s.delivered_at})`,
      )
      .join("; ");
    transitionBasis = `Consent Resolution 9 (delivery to President or Secretary after Part B). Part B took effect at ${formatCentral(partBTime)} (${partBTime}, Envelope ${dep?.id || "unknown"}). ${perSigner}. The Transition Time is the later of those deliveries after Part B took effect.`;
  }

  const events =
    (await db.prepare("SELECT * FROM gov_events WHERE envelope_id = ? ORDER BY seq ASC").bind(envelopeId).all())
      .results || [];
  const headHash = events.length ? events[events.length - 1].hash : "0".repeat(64);

  const keyLoaded = await loadEd25519Key(env);
  if (!keyLoaded) throw new Error("GOV_ED25519_PRIVATE missing during finalization");

  const envelopeWithTransition = { ...envelope, transition_time: transitionTime };
  const executedBytes = await buildExecutedPdf({
    env,
    sourceBytes,
    envelope: envelopeWithTransition,
    signers,
    fieldMap,
    events,
    headHash,
    pubFp: keyLoaded.pubFingerprint,
    pubJwkJson: keyLoaded.pubJwkJson,
    completedAt,
    transitionBasis,
  });

  const executedSha = await sha256Hex(executedBytes);
  const executedKey = `envelopes/${envelopeId}/executed-${executedSha.slice(0, 16)}.pdf`;
  await putBlob(env, executedKey, executedBytes);

  const manifestObj = {
    schema: "atl-gov-manifest-v1",
    envelope_id: envelopeId,
    title: envelope.title,
    prepared_by: envelope.prepared_by,
    completed_at: completedAt,
    part_a_effective_at: envelope.part_a_effective_at,
    part_b_effective_at: envelope.part_b_effective_at,
    transition_time: transitionTime,
    transition_basis: transitionBasis,
    source_sha256: envelope.source_sha256,
    field_map_sha256: envelope.field_map_sha256,
    executed_sha256: executedSha,
    event_chain_head: headHash,
    signers: signers.map((s) => ({
      role_key: s.role_key,
      person_name: s.person_name,
      email: s.email,
      capacity_label: s.capacity_label,
      step: s.step,
      signed_at: s.signed_at,
      delivered_at: s.delivered_at,
      delivery_provider_id: s.delivery_provider_id,
      counterpart_sha256: s.counterpart_sha256,
      fields_sha256: s.fields_sha256,
    })),
  };
  const { manifestJson, manifestSig, pubFingerprint, pubJwkJson } = await signManifest(env, manifestObj);

  // CRITICAL (Opus M3/item 3): Guard final commit with THIS run's exact claimToken so two concurrent
  // finalize runs can NEVER both win, overwrite each other, or email two different Executed PDFs!
  const finCommit = await db
    .prepare(
      `UPDATE gov_envelopes
       SET status = 'completed', transition_time = ?, executed_key = ?, executed_sha256 = ?,
           manifest_json = ?, manifest_sig = ?, manifest_pub_fp = ?, manifest_pub_jwk = ?, completed_at = ?
       WHERE id = ? AND status = 'finalizing' AND finalizing_started_at = ?`,
    )
    .bind(
      transitionTime,
      executedKey,
      executedSha,
      manifestJson,
      manifestSig,
      pubFingerprint,
      pubJwkJson,
      completedAt,
      envelopeId,
      claimToken,
    )
    .run();

  if (Number(finCommit?.meta?.changes || 0) !== 1) {
    const cur = await db
      .prepare("SELECT status, executed_sha256, transition_time FROM gov_envelopes WHERE id = ?")
      .bind(envelopeId)
      .first();
    return {
      status: cur?.status === "completed" ? "lost_race" : cur?.status || "lost_race",
      executedSha: cur?.executed_sha256 || null,
      transitionTime: cur?.transition_time || null,
    };
  }

  // Only the single winner appends completion/transition events, dispatches completion emails, and archives to Drive!
  if (transitionTime && transitionBasis) {
    await appendEvent(db, {
      envelopeId,
      type: "transition_time.fixed",
      at: completedAt,
      ip,
      ua,
      data: { transition_time: transitionTime, basis: transitionBasis },
    });
  }
  await appendEvent(db, {
    envelopeId,
    type: "envelope.completed",
    at: completedAt,
    ip,
    ua,
    data: { executed_sha256: executedSha, transition_time: transitionTime, manifest_pub_fp: pubFingerprint },
  });

  await dispatchCompletionEmails(env, envelopeId);
  await archiveExecutedToDrive(env, envelopeId);
  return { status: "completed", executedSha, transitionTime, completedAt };
}

// Idempotently queues & sends completion packets + transition notices for a completed envelope.
// Also called by sweepGovernance if a Worker died right after status='completed' before queueing emails.
async function dispatchCompletionEmails(env, envelopeId) {
  const db = env.GOV_DB;
  const existing = await db
    .prepare("SELECT COUNT(*) AS cnt FROM gov_email_outbox WHERE envelope_id = ? AND kind = 'executed'")
    .bind(envelopeId)
    .first();
  if (Number(existing?.cnt || 0) > 0) return 0;

  const envelope = await db.prepare("SELECT * FROM gov_envelopes WHERE id = ?").bind(envelopeId).first();
  if (!envelope || envelope.status !== "completed" || !envelope.executed_key) return 0;
  const signers =
    (
      await db
        .prepare("SELECT * FROM gov_signers WHERE envelope_id = ? ORDER BY step ASC, role_key ASC")
        .bind(envelopeId)
        .all()
    ).results || [];

  const manifestObj = JSON.parse(envelope.manifest_json || "{}");
  const headHash = manifestObj.event_chain_head || "";
  const transitionTime = envelope.transition_time || null;
  const completedAt = envelope.completed_at || new Date().toISOString();
  const executedSha = envelope.executed_sha256;
  const executedKey = envelope.executed_key;
  const pubFingerprint = envelope.manifest_pub_fp || "";

  const recipients = new Set(
    [...signers.map((s) => s.email), envelope.records_email, envelope.president_email, envelope.secretary_email].filter(
      (e) => EMAIL_RE.test(String(e || "")),
    ),
  );
  const extraFiles = [
    { filename: `manifest-${envelopeId.slice(0, 8)}.json`, content: envelope.manifest_json || "{}", type: "application/json" },
    { filename: `manifest-${envelopeId.slice(0, 8)}.sig`, content: envelope.manifest_sig || "", type: "text/plain" },
    { filename: "ed25519-public-key.jwk.json", content: envelope.manifest_pub_jwk || "{}", type: "application/json" },
  ];
  const extraJson = JSON.stringify(extraFiles);
  const at = new Date().toISOString();

  const rowIds = [];
  const stmts = [];
  for (const recipient of recipients) {
    const id = crypto.randomUUID();
    rowIds.push(id);
    const tLine = transitionTime ? `\nTransition Time: ${formatCentral(transitionTime)} (${transitionTime})\n` : "\n";
    stmts.push(
      db
        .prepare(
          `INSERT INTO gov_email_outbox
            (id, envelope_id, signer_id, kind, to_email, reply_to_email, subject, text_body, html_body,
             attachment_key, attachment_name, extra_files_json, status, attempts, created_at)
           VALUES (?, ?, NULL, 'executed', ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?)`,
        )
        .bind(
          id,
          envelopeId,
          recipient,
          envelope.records_email || null,
          `Fully Executed: ${envelope.title} (Adapt To Life NFP)`,
          `All required signatures have been completed for "${envelope.title}".\n\n` +
            `Completed: ${formatCentral(completedAt)} (${completedAt})${tLine}` +
            `Executed PDF SHA-256: ${executedSha}\n` +
            `Source PDF SHA-256: ${envelope.source_sha256}\n` +
            `Event Chain Head: ${headHash}\n` +
            `Ed25519 Public Key Fingerprint: ${pubFingerprint}\n\n` +
            `Attached: the complete executed PDF (with all signatures, audit certificate, and embedded original source), plus the signed manifest, signature file, and Ed25519 public key for offline verification.\n\n` +
            `Adapt To Life NFP · EIN 41-3213344`,
          houseShell(
            `<p>All required signatures have been completed for <strong>${esc(envelope.title)}</strong>.</p>` +
              `<p><strong>Completed:</strong> ${esc(formatCentral(completedAt))}` +
              (transitionTime ? `<br><strong>Transition Time:</strong> ${esc(formatCentral(transitionTime))}` : "") +
              `</p>` +
              `<p style="font-size:12px;color:#555;font-family:monospace">Executed SHA-256: ${esc(executedSha)}<br>Source SHA-256: ${esc(envelope.source_sha256)}<br>Ed25519 Key FP: ${esc(pubFingerprint)}</p>` +
              `<p>Attached: the complete executed PDF, signed manifest, Ed25519 signature, and public key for permanent records and independent verification.</p>`,
          ),
          executedKey,
          `executed-${envelopeId.slice(0, 8)}.pdf`,
          extraJson,
          at,
        ),
    );
  }

  if (transitionTime) {
    const notifyList = JSON.parse(envelope.notify_on_transition_json || "[]");
    const signerNames = signers.map((s) => s.person_name).join(" and ");
    for (const outgoingEmail of notifyList) {
      if (!EMAIL_RE.test(outgoingEmail) || recipients.has(outgoingEmail)) continue;
      const id = crypto.randomUUID();
      rowIds.push(id);
      stmts.push(
        db
          .prepare(
            `INSERT INTO gov_email_outbox
              (id, envelope_id, signer_id, kind, to_email, reply_to_email, subject, text_body, html_body,
               attachment_key, attachment_name, extra_files_json, status, attempts, created_at)
             VALUES (?, ?, NULL, 'transition_notice', ?, ?, ?, ?, ?, ?, ?, NULL, 'pending', 0, ?)`,
          )
          .bind(
            id,
            envelopeId,
            outgoingEmail,
            envelope.records_email || null,
            `Board Transition Complete (Effective ${formatCentral(transitionTime)}, Adapt To Life NFP)`,
            `Thank you again for your founding service on the Board of Directors of Adapt To Life NFP.\n\n` +
              `${signerNames} have now signed and delivered their Director Acceptances. Under Resolution 9 of the Joint Unanimous Written Consent, the Transition Time occurred at:\n\n` +
              `${formatCentral(transitionTime)} (${transitionTime})\n\n` +
              `Your resignation as a director took effect at that exact moment, and the incoming board is now seated. The executed acceptance packet is attached for your records.\n\n` +
              `Adapt To Life NFP · EIN 41-3213344`,
            houseShell(
              `<p>Thank you again for your founding service on the Board of Directors of Adapt To Life NFP.</p>` +
                `<p>${esc(signerNames)} have now signed and delivered their Director Acceptances. Under Resolution 9 of the Joint Consent, the <strong>Transition Time</strong> occurred at:</p>` +
                `<p><strong>${esc(formatCentral(transitionTime))}</strong> (${esc(transitionTime)})</p>` +
                `<p>Your resignation as a director took effect at that exact moment. The executed acceptance packet is attached for your records.</p>`,
            ),
            executedKey,
            `transition-complete-${envelopeId.slice(0, 8)}.pdf`,
            at,
          ),
      );
    }
  }

  if (stmts.length) await db.batch(stmts);
  for (const id of rowIds) await processGovEmail(env, id);
  return rowIds.length;
}

// ---------------------------------------------------------------------------
// Cron sweep: recover stuck emails, stranded next-step invites, stuck finalizations,
// unqueued completion notices, and pending Drive uploads
// ---------------------------------------------------------------------------
export async function sweepGovernance(env, { retryOpts } = {}) {
  if (!env.GOV_DB) return { emails: 0, invited: 0, finalized: 0, archives: 0 };
  const db = env.GOV_DB;
  const at = new Date().toISOString();
  const staleEmailCut = new Date(Date.now() - STALE_LOCK_MS).toISOString();
  const windowCut = new Date(Date.now() - EMAIL_RETRY_WINDOW_MS).toISOString();
  const staleFinalizeCut = new Date(Date.now() - STALE_FINALIZE_MS).toISOString();
  const origin = String(env.GOV_BASE_URL || "https://adapttolife.org").replace(/\/+$/, "");

  // 1. Reclaim stuck 'running' emails (>15m) inside 20h window; fail & redact anything past cap/window.
  // Steady-state ticks have no stuck 'running' or unredacted 'failed' rows; check with
  // retryable reads first so idle 10-minute sweeps never open D1 write transactions.
  const hasStuckEmail = await withD1Retry(
    () =>
      db
        .prepare(
          "SELECT 1 FROM gov_email_outbox WHERE status = 'running' AND claimed_at < ? LIMIT 1",
        )
        .bind(staleEmailCut)
        .first(),
    retryOpts,
  );
  if (hasStuckEmail) {
    await withD1Retry(
      () =>
        db
          .prepare(
            `UPDATE gov_email_outbox
             SET status = CASE WHEN created_at > ? AND attempts < ? THEN 'pending' ELSE 'failed' END,
                 last_error = COALESCE(last_error, 'Reclaimed after interrupted send'),
                 next_attempt_at = CASE WHEN created_at > ? AND attempts < ? THEN ? ELSE NULL END
             WHERE status = 'running' AND claimed_at < ?`,
          )
          .bind(
            windowCut,
            MAX_EMAIL_ATTEMPTS,
            windowCut,
            MAX_EMAIL_ATTEMPTS,
            at,
            staleEmailCut,
          )
          .run(),
      retryOpts,
    );
  }
  const hasUnredactedFailure = await withD1Retry(
    () =>
      db
        .prepare(
          "SELECT 1 FROM gov_email_outbox WHERE status = 'failed' AND kind IN ('invite','code') AND text_body <> '[redacted after failure]' LIMIT 1",
        )
        .first(),
    retryOpts,
  );
  if (hasUnredactedFailure) {
    await withD1Retry(
      () =>
        db
          .prepare(
            `UPDATE gov_email_outbox
             SET subject = CASE WHEN kind = 'code' THEN 'Verification code failed (redacted)' ELSE subject END,
                 text_body = '[redacted after failure]',
                 html_body = '[redacted after failure]'
             WHERE status = 'failed' AND kind IN ('invite','code') AND text_body <> '[redacted after failure]'`,
          )
          .run(),
      retryOpts,
    );
  }

  const dueEmails =
    (
      await withD1Retry(
        () =>
          db
            .prepare(
              "SELECT id FROM gov_email_outbox WHERE status = 'pending' AND (next_attempt_at IS NULL OR next_attempt_at <= ?) ORDER BY created_at ASC LIMIT 20",
            )
            .bind(at)
            .all(),
        retryOpts,
      )
    ).results || [];
  let emails = 0;
  for (const r of dueEmails) {
    try {
      const res = await processGovEmail(env, r.id);
      if (res.status === "sent") emails++;
    } catch (err) {
      console.error("sweepGovernance email failed:", r.id, err?.message || err);
    }
  }

  // 2. Rescue any stranded 'waiting' signers whose step is unlocked (e.g. request died right after commit).
  const strandedSteps =
    (
      await withD1Retry(
        () =>
          db
            .prepare(
              `SELECT DISTINCT ge.id AS envelope_id, gs.step
               FROM gov_envelopes ge
               JOIN gov_signers gs ON gs.envelope_id = ge.id
               WHERE ge.status IN ('sent','in_progress')
                 AND gs.status = 'waiting'
                 AND NOT EXISTS (
                   SELECT 1 FROM gov_signers prev
                   WHERE prev.envelope_id = ge.id AND prev.step < gs.step AND prev.status <> 'signed'
                 )
               ORDER BY gs.step ASC LIMIT 5`,
            )
            .all(),
        retryOpts,
      )
    ).results || [];
  let invited = 0;
  for (const row of strandedSteps) {
    try {
      const envRow = await withD1Retry(
        () =>
          db.prepare("SELECT * FROM gov_envelopes WHERE id = ?").bind(row.envelope_id).first(),
        retryOpts,
      );
      if (!envRow) continue;
      const issued = await sendInvitesForStep(env, origin, envRow, Number(row.step));
      invited += issued.length;
    } catch (err) {
      console.error(
        "sweepGovernance invite rescue failed:",
        row.envelope_id,
        err?.message || err,
      );
    }
  }

  // 3. Recover any envelope where ALL signers signed (and for gated envelopes, all deliveries accepted)
  //    but finalization stalled, crashed, or waited for mail-provider retry.
  const stuckEnvs =
    (
      await withD1Retry(
        () =>
          db
            .prepare(
              `SELECT ge.id FROM gov_envelopes ge
               WHERE (ge.status IN ('sent','in_progress') OR (ge.status = 'finalizing' AND ge.finalizing_started_at < ?))
                 AND NOT EXISTS (SELECT 1 FROM gov_signers gs WHERE gs.envelope_id = ge.id AND gs.status <> 'signed')
                 AND EXISTS (SELECT 1 FROM gov_signers gs WHERE gs.envelope_id = ge.id)
                 AND (ge.gate <> 'after_part_b' OR NOT EXISTS (
                   SELECT 1 FROM gov_signers gs WHERE gs.envelope_id = ge.id AND gs.delivered_at IS NULL
                 ))
               LIMIT 5`,
            )
            .bind(staleFinalizeCut)
            .all(),
        retryOpts,
      )
    ).results || [];
  let finalized = 0;
  for (const r of stuckEnvs) {
    try {
      const fin = await finalizeEnvelope(env, r.id);
      if (fin.status === "completed") finalized++;
    } catch (err) {
      console.error("sweepGovernance finalize failed:", r.id, err?.message || err);
    }
  }

  // 4. Rescue any completed envelope whose completion emails were not yet queued before a crash.
  const unemailed =
    (
      await withD1Retry(
        () =>
          db
            .prepare(
              `SELECT ge.id FROM gov_envelopes ge
               WHERE ge.status = 'completed'
                 AND NOT EXISTS (SELECT 1 FROM gov_email_outbox eo WHERE eo.envelope_id = ge.id AND eo.kind = 'executed')
               LIMIT 5`,
            )
            .all(),
        retryOpts,
      )
    ).results || [];
  for (const r of unemailed) {
    try {
      emails += await dispatchCompletionEmails(env, r.id);
    } catch (err) {
      console.error("sweepGovernance completion email rescue failed:", r.id, err?.message || err);
    }
  }

  // 5. Retry pending or stale 'uploading' Drive archives.
  const dueArchives =
    (
      await withD1Retry(
        () =>
          db
            .prepare(
              `SELECT id FROM gov_envelopes
               WHERE status = 'completed' AND drive_attempts < ?
                 AND (drive_status = 'pending' OR (drive_status = 'uploading' AND (drive_last_attempt_at IS NULL OR drive_last_attempt_at < ?)))
               ORDER BY completed_at ASC LIMIT 5`,
            )
            .bind(MAX_DRIVE_ATTEMPTS, staleEmailCut)
            .all(),
        retryOpts,
      )
    ).results || [];
  let archives = 0;
  for (const r of dueArchives) {
    try {
      const res = await archiveExecutedToDrive(env, r.id);
      if (res.status === "done") archives++;
    } catch (err) {
      console.error("sweepGovernance archive failed:", r.id, err?.message || err);
    }
  }

  return { emails, invited, finalized, archives };
}
