// End-to-end & concurrency tests for Adapt To Life's Corporate Governance E-Signature Engine
// (src/governance.js + schema/governance.sql + src/staging.js isolation).
// Offline: in-memory SQLite D1, real pdf-lib PDFs, real Ed25519 Web Crypto keys,
// mocked Resend + Google Drive fetch. Zero network calls.

import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import worker from "../src/index.js";
import stagingWorker from "../src/staging.js";
import {
  verifyEventChain,
  verifySignedManifest,
  sweepGovernance,
  sha256Hex,
} from "../src/governance.js";
import { sqliteD1 } from "./helpers/form-db.js";

const SCHEMA_SQL = readFileSync(new URL("../schema/governance.sql", import.meta.url), "utf8");
const PNG_1X1 =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
// Valid PNG header + IHDR (10x10) followed by corrupt IDAT payload so pdf-lib.embedPng fails cleanly
const CORRUPT_PNG_WITH_IHDR =
  "data:image/png;base64," +
  Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x0a, 0x00, 0x00, 0x00, 0x0a,
    0x08, 0x02, 0x00, 0x00, 0x00, 0x02, 0x50, 0x58, 0xea,
    0x00, 0x00, 0x00, 0x04, 0x49, 0x44, 0x41, 0x54, 0xde, 0xad, 0xbe, 0xef,
  ]).toString("base64");
const LEGAL_FOLDER = "legal-folder-test";

const { privateKey: rsaPriv } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const FAKE_SA = JSON.stringify({
  client_email: "sa@example.iam.gserviceaccount.com",
  token_uri: "https://oauth2.example/token",
  private_key: rsaPriv.export({ type: "pkcs8", format: "pem" }),
});

async function makeEd25519Pair() {
  const kp = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const privJwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
  const pubJwk = await crypto.subtle.exportKey("jwk", kp.publicKey);
  return { privJwk, pubJwk };
}

async function makeDummyPdf(pageCount = 3) {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < pageCount; i++) {
    const p = pdf.addPage([612, 792]);
    p.drawText(`Adapt To Life NFP — Test Governance Page ${i + 1}`, { x: 60, y: 720, size: 12 });
  }
  return await pdf.save();
}

function makeEnv(db, privJwk) {
  return {
    ENV_NAME: "production",
    MAIL_TRANSPORT: "resend",
    MAIL_FROM_DOMAINS: "mail.adapttolife.org",
    RESEND_API_KEY: "re_test_key",
    GOV_DB: db,
    GOV_ADMIN_TOKEN: "super-secret-gov-admin-token-1234567890",
    GOV_PEPPER: "super-secret-gov-pepper-abcdef123456",
    GOV_ED25519_PRIVATE: privJwk ? JSON.stringify(privJwk) : "",
    GOV_DRIVE_ID: LEGAL_FOLDER,
    GOOGLE_SA_JSON: FAKE_SA,
    TURNSTILE_MODE: "off",
    CODE_VERSION: "test-commit-abc123",
    FORM_LIMITER: { limit: async () => ({ success: true }) },
    ASSETS: {
      fetch: async (request) => {
        const u = new URL(request.url);
        if (u.pathname === "/gov/index.html") {
          // Simulate Cloudflare Assets' real 307 canonical redirect on /gov/index.html -> /gov/
          return new Response(null, { status: 307, headers: { Location: "/gov/" } });
        }
        return new Response("<html><body>Signer UI</body></html>", { status: 200 });
      },
    },
  };
}

let origFetch;
let sentEmails;
let driveFiles;
let driveUploads;

beforeEach(() => {
  origFetch = globalThis.fetch;
  sentEmails = [];
  driveFiles = new Map();
  driveUploads = 0;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url === "https://api.resend.com/emails") {
      const body = JSON.parse(init.body);
      sentEmails.push({ headers: init.headers, body });
      return Response.json({ id: `resend-${sentEmails.length}` });
    }
    if (url === "https://oauth2.example/token") {
      return Response.json({ access_token: "drive-tok" });
    }
    if (url.startsWith("https://www.googleapis.com/drive/v3/files?")) {
      if (init.method === "POST") {
        const meta = JSON.parse(init.body || "{}");
        const id = `drive-folder-${driveFiles.size + 1}`;
        const parent = meta.parents?.[0] || "";
        const rec = { id, name: meta.name, parent, mimeType: meta.mimeType, isFolder: true };
        driveFiles.set(id, rec);
        return Response.json({ id, webViewLink: `https://drive.google.com/drive/folders/${id}` });
      }
      const q = new URL(url).searchParams.get("q") || "";
      const m = q.match(/name = '([^']+)'/);
      const pm = q.match(/'([^']+)' in parents/);
      const name = m ? m[1] : "";
      const parent = pm ? pm[1] : "";
      const hits = [...driveFiles.values()].filter((f) => f.name === name && (!parent || f.parent === parent));
      return Response.json({
        files: hits.map((f) => ({
          id: f.id,
          webViewLink: f.isFolder ? `https://drive.google.com/drive/folders/${f.id}` : `https://drive.example/${f.id}`,
        })),
      });
    }
    if (url.startsWith("https://www.googleapis.com/upload/drive/v3/files")) {
      driveUploads++;
      const id = `drive-file-${driveFiles.size + 1}`;
      const buf = init.body instanceof Blob ? new Uint8Array(await init.body.arrayBuffer()) : new Uint8Array(init.body);
      const txt = new TextDecoder("latin1").decode(buf);
      const nameMatch = txt.match(/"name":"([^"]+)"/);
      const parentMatch = txt.match(/"parents":\["([^"]+)"\]/);
      // Extract multipart payload bytes cleanly for offline verification testing
      let payloadBytes = buf;
      const bMatch = String(init.headers?.["Content-Type"] || "").match(/boundary=([^\s;]+)/);
      if (bMatch) {
        const marker = new TextEncoder().encode(`\r\n--${bMatch[1]}--`);
        const sep = new TextEncoder().encode("\r\n\r\n");
        const bBuf = Buffer.from(buf);
        const firstSep = bBuf.indexOf(sep);
        const secondSep = firstSep >= 0 ? bBuf.indexOf(sep, firstSep + 4) : -1;
        const endIdx = bBuf.lastIndexOf(marker);
        if (secondSep >= 0 && endIdx > secondSep + 4) {
          payloadBytes = new Uint8Array(bBuf.subarray(secondSep + 4, endIdx));
        }
      }
      driveFiles.set(id, {
        id,
        name: nameMatch ? nameMatch[1] : id,
        parent: parentMatch ? parentMatch[1] : "",
        size: payloadBytes.byteLength,
        bytes: payloadBytes,
      });
      return Response.json({ id, webViewLink: `https://drive.example/${id}` });
    }
    throw new Error(`Unexpected fetch in governance test: ${url}`);
  };
});

afterEach(() => {
  globalThis.fetch = origFetch;
});

async function req(env, path, { method = "GET", body, headers = {} } = {}) {
  const init = { method, headers: { ...headers } };
  if (body !== undefined) {
    init.body = typeof body === "string" ? body : JSON.stringify(body);
    if (!init.headers["Content-Type"]) init.headers["Content-Type"] = "application/json";
  }
  const request = new Request(`https://sign.adapttolife.org${path}`, init);
  return worker.fetch(request, env, { waitUntil: () => {} });
}

function extractLastOtp(email) {
  const hits = sentEmails.filter((m) => m.body.to.includes(email) && /verification code:/i.test(m.body.subject));
  assert.ok(hits.length > 0, `Expected OTP email to ${email}`);
  const match = hits[hits.length - 1].body.subject.match(/(\d{6})/);
  assert.ok(match, "Expected 6-digit code in subject");
  return match[1];
}

function extractLastInviteToken(email) {
  const hits = sentEmails.filter((m) => m.body.to.includes(email) && /(Signature requested|Link to sign):/i.test(m.body.subject));
  assert.ok(hits.length > 0, `Expected invite email to ${email}`);
  const match = hits[hits.length - 1].body.text.match(/\/gov\/i\/([0-9a-f]{64})/);
  assert.ok(match, "Expected 64-hex invite token in invite email");
  return match[1];
}

async function verifySession(env, token, email) {
  // Scanner-safe GET fetches /gov/ cleanly (200, never 307, never sends email)
  const beforeCount = sentEmails.length;
  const g1 = await req(env, `/gov/i/${token}`);
  assert.equal(g1.status, 200);
  assert.match(g1.headers.get("X-Robots-Tag") || "", /noindex/);
  assert.equal(sentEmails.length, beforeCount, "GET /gov/i/:token must never send emails or mutate state");

  const codeRes = await req(env, `/gov/i/${token}/code`, { method: "POST", body: {} });
  assert.equal(codeRes.status, 200, `code send failed for ${email}`);
  const otp = extractLastOtp(email);

  const verRes = await req(env, `/gov/i/${token}/verify`, { method: "POST", body: { code: otp } });
  assert.equal(verRes.status, 200, `OTP verify failed for ${email}`);
  const setCookie = verRes.headers.get("Set-Cookie") || "";
  assert.match(setCookie, /__Host-gov=/);
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Strict/);
  return setCookie.split(";")[0];
}

async function verifyAndSign(env, token, email, sourceSha, totalPages, fields = {}) {
  const cookieHeader = await verifySession(env, token, email);

  // Fetch frozen PDF bytes & confirm exact SHA-256
  const pdfRes = await req(env, "/gov/s/source.pdf", { headers: { Cookie: cookieHeader } });
  assert.equal(pdfRes.status, 200);
  const gotSha = await sha256Hex(new Uint8Array(await pdfRes.arrayBuffer()));
  assert.equal(gotSha, sourceSha);

  // Mark viewed through last page + e-sign consent
  const vRes = await req(env, "/gov/s/viewed", {
    method: "POST",
    headers: { Cookie: cookieHeader },
    body: { pages_viewed: totalPages },
  });
  assert.equal(vRes.status, 200);
  const cRes = await req(env, "/gov/s/consent", {
    method: "POST",
    headers: { Cookie: cookieHeader },
    body: { accepted: true },
  });
  assert.equal(cRes.status, 200);

  // Sign!
  const sRes = await req(env, "/gov/s/sign", {
    method: "POST",
    headers: { Cookie: cookieHeader },
    body: {
      source_sha256: sourceSha,
      fields,
      signature_png: PNG_1X1,
      signature_type: "drawn",
    },
  });
  const sData = await sRes.json();
  return { status: sRes.status, data: sData, cookieHeader };
}

test("full board transition flow: Mike & Tom -> Alec Director -> Alec Founder Member -> Karen & Doug Transition Time", async () => {
  const db = sqliteD1(SCHEMA_SQL);
  const { privJwk, pubJwk } = await makeEd25519Pair();
  const env = makeEnv(db, privJwk);
  const adminHdr = { Authorization: `Bearer ${env.GOV_ADMIN_TOKEN}` };

  // Unauthenticated admin request fails closed
  const unauth = await req(env, "/gov/admin/envelopes", { method: "POST", body: {} });
  assert.equal(unauth.status, 401);

  // Public Ed25519 key endpoint serves public JWK + fingerprint
  const pubKeyRes = await req(env, "/gov/pubkey.json");
  assert.equal(pubKeyRes.status, 200);
  const pubKeyData = await pubKeyRes.json();
  assert.equal(pubKeyData.algorithm, "Ed25519");
  assert.equal(pubKeyData.jwk.x, pubJwk.x);
  assert.equal(pubKeyData.jwk.d, undefined, "Public key endpoint must never expose private component");

  // Build Envelope A (Joint Consent + Resignations)
  const pdfA = await makeDummyPdf(3);
  const fieldMapA = [
    { role: "mike_director", page: 1, kind: "signature", key: "mike_sig", rect: { x: 60, y: 500, w: 160, h: 30 } },
    { role: "mike_director", page: 1, kind: "date", key: "mike_date", rect: { x: 350, y: 505, w: 120, h: 20 } },
    { role: "mike_director", page: 2, kind: "text", key: "mike_property", label: "Property held", rect: { x: 60, y: 400, w: 300, h: 20 } },
    { role: "mike_director", page: 2, kind: "text", key: "mike_concerns", label: "Known concerns", rect: { x: 60, y: 340, w: 300, h: 20 } },
    { role: "tom_director", page: 1, kind: "signature", key: "tom_sig", rect: { x: 60, y: 440, w: 160, h: 30 } },
    { role: "tom_director", page: 1, kind: "date", key: "tom_date", rect: { x: 350, y: 445, w: 120, h: 20 } },
    { role: "tom_director", page: 3, kind: "text", key: "tom_property", label: "Property held", rect: { x: 60, y: 400, w: 300, h: 20 } },
    { role: "tom_director", page: 3, kind: "text", key: "tom_concerns", label: "Known concerns", rect: { x: 60, y: 340, w: 300, h: 20 } },
    { role: "alec_director", page: 1, kind: "signature", key: "alec_dir_sig", rect: { x: 60, y: 380, w: 160, h: 30 } },
    { role: "alec_director", page: 1, kind: "date", key: "alec_dir_date", rect: { x: 350, y: 385, w: 120, h: 20 } },
    { role: "alec_founder", page: 1, kind: "signature", key: "alec_fm_sig", rect: { x: 60, y: 310, w: 160, h: 30 } },
    { role: "alec_founder", page: 1, kind: "date", key: "alec_fm_date", rect: { x: 350, y: 315, w: 120, h: 20 } },
  ];

  const createA = await req(env, "/gov/admin/envelopes", {
    method: "POST",
    headers: adminHdr,
    body: {
      title: "Adapt To Life NFP — Joint Organizational Consent",
      records_email: "cindy@adapttolife.org",
      president_email: "alec@example.com",
      secretary_email: "cindy@adapttolife.org",
      legal_authority_line: "805 ILCS 105/108.45 (Board consent) & 805 ILCS 105/107.10 (Founder Member consent)",
      source_pdf_base64: Buffer.from(pdfA).toString("base64"),
      field_map: fieldMapA,
      signers: [
        { role_key: "mike_director", person_name: "Mike Carrico", email: "mike@example.com", capacity_label: "Director", signing_summary: "Joint Consent (Page 1) & Resignation Letter (Page 2)", step: 1 },
        { role_key: "tom_director", person_name: "Tom Daily", email: "tom@example.com", capacity_label: "Director", signing_summary: "Joint Consent (Page 1) & Resignation Letter (Page 3)", step: 1 },
        { role_key: "alec_director", person_name: "Alec Tranel", email: "alec@example.com", capacity_label: "Director", signing_summary: "Joint Consent Part A (Page 1)", step: 2 },
        { role_key: "alec_founder", person_name: "Alec Tranel", email: "alec@example.com", capacity_label: "Founder Member", signing_summary: "Joint Consent Part B (Page 1)", step: 3 },
      ],
    },
  });
  assert.equal(createA.status, 201);
  const envA = await createA.json();

  // Build Envelope B (Karen & Doug Acceptances), gated on Envelope A completing
  const pdfB = await makeDummyPdf(2);
  const createB = await req(env, "/gov/admin/envelopes", {
    method: "POST",
    headers: adminHdr,
    body: {
      title: "Adapt To Life NFP — Incoming Director Acceptances",
      records_email: "cindy@adapttolife.org",
      president_email: "alec@example.com",
      secretary_email: "cindy@adapttolife.org",
      notify_on_transition: ["mike@example.com", "tom@example.com"],
      depends_on_envelope_id: envA.envelope_id,
      gate: "after_part_b",
      source_pdf_base64: Buffer.from(pdfB).toString("base64"),
      field_map: [
        { role: "karen_director", page: 1, kind: "signature", key: "k_sig", rect: { x: 60, y: 400, w: 160, h: 30 } },
        { role: "karen_director", page: 1, kind: "text", key: "k_roles", label: "Other roles", rect: { x: 60, y: 460, w: 300, h: 20 } },
        { role: "doug_director", page: 2, kind: "signature", key: "d_sig", rect: { x: 60, y: 400, w: 160, h: 30 } },
        { role: "doug_director", page: 2, kind: "text", key: "d_roles", label: "Other roles", rect: { x: 60, y: 460, w: 300, h: 20 } },
      ],
      signers: [
        { role_key: "karen_director", person_name: "Karen Atkinson", email: "karen@example.com", capacity_label: "Incoming Director", step: 1 },
        { role_key: "doug_director", person_name: "Doug Salcedo", email: "doug@example.com", capacity_label: "Incoming Director", step: 1 },
      ],
    },
  });
  assert.equal(createB.status, 201);
  const envB = await createB.json();

  // Sending Envelope B BEFORE Envelope A finishes MUST fail with 409
  const earlySendB = await req(env, `/gov/admin/envelopes/${envB.envelope_id}/send`, {
    method: "POST",
    headers: adminHdr,
  });
  assert.equal(earlySendB.status, 409);

  // Record outside phone identity attestation for Mike & Tom
  const attRes = await req(env, `/gov/admin/envelopes/${envA.envelope_id}/attest`, {
    method: "POST",
    headers: adminHdr,
    body: { note: "Confirmed Mike Carrico and Tom Daily by phone Dec 3, 2026", attested_by: "Alec Tranel" },
  });
  assert.equal(attRes.status, 200);

  // Send Envelope A -> ONLY Step 1 (Mike & Tom) invited, NOT Alec yet!
  const sendA = await req(env, `/gov/admin/envelopes/${envA.envelope_id}/send`, {
    method: "POST",
    headers: adminHdr,
  });
  assert.equal(sendA.status, 200);
  const sendAData = await sendA.json();
  assert.equal(sendAData.invited.length, 2);
  assert.equal(sentEmails.filter((m) => m.body.to.includes("alec@example.com") && /Signature requested/.test(m.body.subject)).length, 0);

  // Mike signs Step 1 -> triggers real records_delivery to President & Secretary!
  const mikeTok = extractLastInviteToken("mike@example.com");
  const mikeOut = await verifyAndSign(env, mikeTok, "mike@example.com", envA.source_sha256, 3, {
    mike_property: "None",
    mike_concerns: "None",
  });
  assert.equal(mikeOut.status, 200);
  assert.equal(mikeOut.data.envelope_completed, false);
  assert.ok(mikeOut.data.confirm_sentence.includes("Mike Carrico"), "Returns past-tense confirmation sentence");
  assert.ok(
    sentEmails.some((m) => m.body.to.includes("cindy@adapttolife.org") && /Corporate Record Delivery: Mike Carrico/.test(m.body.subject)),
    "Secretary must receive real records_delivery email at signing time",
  );
  assert.ok(
    sentEmails.some((m) => m.body.to.includes("alec@example.com") && /Corporate Record Delivery: Mike Carrico/.test(m.body.subject)),
    "President must receive real records_delivery email at signing time",
  );
  // Alec STILL not invited as Step 2 signer because Tom hasn't signed!
  assert.equal(sentEmails.filter((m) => m.body.to.includes("alec@example.com") && /Signature requested/.test(m.body.subject)).length, 0);

  // Tom signs Step 1 -> automatically invites Step 2 (Alec as Director)
  const tomTok = extractLastInviteToken("tom@example.com");
  const tomOut = await verifyAndSign(env, tomTok, "tom@example.com", envA.source_sha256, 3, {
    tom_property: "None",
    tom_concerns: "None",
  });
  assert.equal(tomOut.status, 200);
  const alecDirTok = extractLastInviteToken("alec@example.com");

  // Alec signs Step 2 (Director) -> unlocks Step 3 (Founder Member) & returns next_step_url
  const alecDirOut = await verifyAndSign(env, alecDirTok, "alec@example.com", envA.source_sha256, 3, {});
  assert.equal(alecDirOut.status, 200);
  assert.equal(alecDirOut.data.envelope_completed, false);
  assert.ok(alecDirOut.data.next_step_url, "Expected next_step_url for Alec Founder Member");
  const alecFmTok = alecDirOut.data.next_step_url.split("/gov/i/")[1];

  // CRITICAL (Opus M5 / Fable #9): Alec's Step 2 cookie hitting Step 3 /info MUST say session_matches: false!
  const step3InfoRes = await req(env, `/gov/i/${alecFmTok}/info`, {
    headers: { Cookie: alecDirOut.cookieHeader },
  });
  const step3Info = await step3InfoRes.json();
  assert.equal(step3Info.ok, true);
  assert.equal(step3Info.session_matches, false, "Stale Step 2 cookie must not match Step 3 invite");

  // Alec signs Step 3 (Founder Member) -> Envelope A COMPLETES!
  const alecFmOut = await verifyAndSign(env, alecFmTok, "alec@example.com", envA.source_sha256, 3, {});
  assert.equal(alecFmOut.status, 200);
  assert.equal(alecFmOut.data.envelope_completed, true);
  assert.match(alecFmOut.data.executed_sha256, /^[0-9a-f]{64}$/);
  assert.equal(driveUploads, 10, "Full 10-file Audit Defense Package (6 core + 4 counterparts) should be archived to Legal Drive folder");

  // Completion email to Secretary must attach executed PDF + manifest.json + manifest.sig + ed25519-public-key.jwk.json!
  const compToCindy = sentEmails.find(
    (m) => m.body.to.includes("cindy@adapttolife.org") && /Fully Executed: Adapt To Life NFP — Joint Organizational Consent/.test(m.body.subject),
  );
  assert.ok(compToCindy, "Secretary must receive completion email");
  const attNames = (compToCindy.body.attachments || []).map((a) => a.filename);
  assert.ok(attNames.some((n) => /^manifest-.*\.json$/.test(n)), "Completion email must attach manifest.json");
  assert.ok(attNames.some((n) => /^manifest-.*\.sig$/.test(n)), "Completion email must attach manifest.sig");
  assert.ok(attNames.includes("ed25519-public-key.jwk.json"), "Completion email must attach ed25519-public-key.jwk.json");

  // Verify Part A & Part B timestamps recorded on envelope
  const envARow = await db
    .prepare("SELECT manifest_json, manifest_sig, part_a_effective_at, part_b_effective_at FROM gov_envelopes WHERE id=?")
    .bind(envA.envelope_id)
    .first();
  assert.ok(envARow.part_a_effective_at, "part_a_effective_at must be stamped");
  assert.ok(envARow.part_b_effective_at, "part_b_effective_at must be stamped");
  assert.equal(await verifySignedManifest(envARow.manifest_json, envARow.manifest_sig, pubJwk), true);
  assert.equal(await verifySignedManifest(envARow.manifest_json + " ", envARow.manifest_sig, pubJwk), false);

  // Verify outbox scrubbed raw invite tokens & OTP codes after status='sent' (Fable #8)
  const sensitiveOutbox = (
    await db
      .prepare("SELECT kind, subject, text_body, html_body FROM gov_email_outbox WHERE status='sent' AND kind IN ('invite','code')")
      .all()
  ).results;
  assert.ok(sensitiveOutbox.length >= 8);
  for (const row of sensitiveOutbox) {
    assert.ok(!/\/gov\/i\/[0-9a-f]{64}/.test(row.text_body), "Sent invite outbox must scrub raw invite token");
    assert.ok(!/\b\d{6}\b/.test(row.text_body), "Sent OTP outbox must scrub 6-digit code");
    assert.ok(!/\b\d{6}\b/.test(row.subject), "Sent OTP outbox must scrub 6-digit code from subject");
  }

  // Verify executed PDF is valid, matches SHA-256, and includes audit certificate pages
  const execRes = await req(env, `/gov/admin/envelopes/${envA.envelope_id}/executed.pdf`, { headers: adminHdr });
  assert.equal(execRes.status, 200);
  const execBytes = new Uint8Array(await execRes.arrayBuffer());
  assert.equal(await sha256Hex(execBytes), alecFmOut.data.executed_sha256);
  const loadedExec = await PDFDocument.load(execBytes);
  assert.ok(loadedExec.getPageCount() > 3, "Executed PDF must append audit certificate pages");

  // Verify hash chain & privacy-free public POST /gov/verify returns ZERO PII
  const chainA = await verifyEventChain(db, envA.envelope_id);
  assert.equal(chainA.ok, true);
  const pubVer = await req(env, "/gov/verify", { method: "POST", body: { sha256: alecFmOut.data.executed_sha256 } });
  assert.equal(pubVer.status, 200);
  const pubData = await pubVer.json();
  assert.equal(pubData.matched, true);
  assert.equal(pubData.kind, "executed_packet");
  assert.equal(pubData.event_chain_intact, true);
  const pubStr = JSON.stringify(pubData);
  assert.ok(!pubStr.includes("mike@example.com") && !pubStr.includes("Carrico") && !pubStr.includes("Tranel"), "Public verify must leak zero PII");

  // Verify NEVER BCC'd hello@adapttolife.org
  for (const m of sentEmails) {
    assert.ok(!JSON.stringify(m.body.bcc || "").includes("hello@adapttolife.org"), "Governance emails must never BCC hello@");
  }

  // NOW Envelope B unlocks! Send Karen & Doug acceptances
  const sendB = await req(env, `/gov/admin/envelopes/${envB.envelope_id}/send`, {
    method: "POST",
    headers: adminHdr,
  });
  assert.equal(sendB.status, 200);
  const karenTok = extractLastInviteToken("karen@example.com");
  const dougTok = extractLastInviteToken("doug@example.com");

  const kOut = await verifyAndSign(env, karenTok, "karen@example.com", envB.source_sha256, 2, {
    k_roles: "Board member, AMP Adaptive Sports",
  });
  assert.equal(kOut.status, 200);
  assert.equal(kOut.data.transition_time, null);

  const dOut = await verifyAndSign(env, dougTok, "doug@example.com", envB.source_sha256, 2, {
    d_roles: "None",
  });
  assert.equal(dOut.status, 200);
  assert.equal(dOut.data.envelope_completed, true);
  assert.ok(dOut.data.transition_time, "Second incoming director delivery must fix Transition Time");

  // Verify outgoing directors Mike & Tom received Transition Time notice!
  assert.ok(
    sentEmails.some((m) => m.body.to.includes("mike@example.com") && /Board Transition Complete/.test(m.body.subject)),
    "Mike must receive Transition Time notice",
  );
  assert.ok(
    sentEmails.some((m) => m.body.to.includes("tom@example.com") && /Board Transition Complete/.test(m.body.subject)),
    "Tom must receive Transition Time notice",
  );

  const chainB = await verifyEventChain(db, envB.envelope_id);
  assert.equal(chainB.ok, true);

  // Cron sweep is idempotent (zero duplicate uploads)
  const swept = await sweepGovernance(env);
  assert.equal(swept.archives, 0);
  assert.equal(driveUploads, 18, "Both Envelope A (10 files) and Envelope B (8 files) Audit Defense Packages should archive to Drive");
});

test("security & legal guards: OTP lock, consent-before-viewed, bad-PNG retry without lockout, fill-in overflow, preflight 409, gate validation, triggers", async () => {
  const db = sqliteD1(SCHEMA_SQL);
  const { privJwk } = await makeEd25519Pair();
  const envNoKey = makeEnv(db, null);
  const env = makeEnv(db, privJwk);
  const adminHdr = { Authorization: `Bearer ${env.GOV_ADMIN_TOKEN}` };

  const pdfBytes = await makeDummyPdf(2);

  // Gate without prerequisite rejected (422)
  const badGate = await req(env, "/gov/admin/envelopes", {
    method: "POST",
    headers: adminHdr,
    body: {
      title: "Bad Gate Envelope",
      records_email: "cindy@adapttolife.org",
      gate: "after_part_b",
      source_pdf_base64: Buffer.from(pdfBytes).toString("base64"),
      field_map: [{ role: "s1", page: 1, kind: "signature", key: "sig1", rect: { x: 60, y: 400, w: 160, h: 30 } }],
      signers: [{ role_key: "s1", person_name: "Test Signer", email: "s1@example.com", capacity_label: "Director", step: 1 }],
    },
  });
  assert.equal(badGate.status, 422);

  const createRes = await req(env, "/gov/admin/envelopes", {
    method: "POST",
    headers: adminHdr,
    body: {
      title: "Guard Test Envelope",
      records_email: "cindy@adapttolife.org",
      source_pdf_base64: Buffer.from(pdfBytes).toString("base64"),
      field_map: [
        { role: "s1", page: 1, kind: "signature", key: "sig1", rect: { x: 60, y: 400, w: 160, h: 30 } },
        { role: "s1", page: 1, kind: "text", key: "req1", label: "Disclosures", rect: { x: 60, y: 350, w: 140, h: 16 } },
      ],
      signers: [{ role_key: "s1", person_name: "Test Signer", email: "s1@example.com", capacity_label: "Director", step: 1 }],
    },
  });
  const envRow = await createRes.json();

  // Preflight blocks /send when GOV_ED25519_PRIVATE is missing (Opus M7) and leaves envelope in draft!
  const missingKeySend = await req(envNoKey, `/gov/admin/envelopes/${envRow.envelope_id}/send`, {
    method: "POST",
    headers: adminHdr,
  });
  assert.equal(missingKeySend.status, 409);

  // Now send cleanly with valid key
  const okSend = await req(env, `/gov/admin/envelopes/${envRow.envelope_id}/send`, { method: "POST", headers: adminHdr });
  assert.equal(okSend.status, 200);
  const tok = extractLastInviteToken("s1@example.com");

  // Send OTP & test 5 wrong tries -> 6th try locked with 429
  await req(env, `/gov/i/${tok}/code`, { method: "POST", body: {} });
  for (let i = 0; i < 5; i++) {
    const bad = await req(env, `/gov/i/${tok}/verify`, { method: "POST", body: { code: "000000" } });
    assert.equal(bad.status, 401);
  }
  const locked = await req(env, `/gov/i/${tok}/verify`, { method: "POST", body: { code: "000000" } });
  assert.equal(locked.status, 429);

  // Request fresh OTP and verify cleanly
  await req(env, `/gov/i/${tok}/code`, { method: "POST", body: {} });
  const otp = extractLastOtp("s1@example.com");
  const okVer = await req(env, `/gov/i/${tok}/verify`, { method: "POST", body: { code: otp } });
  assert.equal(okVer.status, 200);
  const cookie = okVer.headers.get("Set-Cookie").split(";")[0];

  // Consent BEFORE viewing final page is rejected (422) (Fable #4)
  await req(env, "/gov/s/viewed", { method: "POST", headers: { Cookie: cookie }, body: { pages_viewed: 1 } });
  const earlyConsent = await req(env, "/gov/s/consent", { method: "POST", headers: { Cookie: cookie }, body: { accepted: true } });
  assert.equal(earlyConsent.status, 422);

  // View final page (page 2) -> consent succeeds
  await req(env, "/gov/s/viewed", { method: "POST", headers: { Cookie: cookie }, body: { pages_viewed: 2 } });
  const okConsent = await req(env, "/gov/s/consent", { method: "POST", headers: { Cookie: cookie }, body: { accepted: true } });
  assert.equal(okConsent.status, 200);

  // Tampered source_sha256 rejected (409)
  const badSha = await req(env, "/gov/s/sign", {
    method: "POST",
    headers: { Cookie: cookie },
    body: { source_sha256: "f".repeat(64), fields: { req1: "None" }, signature_png: PNG_1X1 },
  });
  assert.equal(badSha.status, 409);

  // Missing required field rejected (422)
  const emptyFld = await req(env, "/gov/s/sign", {
    method: "POST",
    headers: { Cookie: cookie },
    body: { source_sha256: envRow.source_sha256, fields: { req1: "   " }, signature_png: PNG_1X1 },
  });
  assert.equal(emptyFld.status, 422);

  // Corrupt PNG (even with valid PNG IHDR magic!) fails closed (422) AND DOES NOT LOCK OUT RETRY (Opus M1)!
  const badPng = await req(env, "/gov/s/sign", {
    method: "POST",
    headers: { Cookie: cookie },
    body: {
      source_sha256: envRow.source_sha256,
      fields: { req1: "None" },
      signature_png: CORRUPT_PNG_WITH_IHDR,
    },
  });
  assert.equal(badPng.status, 422);

  // Immediate retry with valid PNG + long overflowing disclosure text succeeds cleanly (Opus M1 + Fable #6)!
  const longDisclosure =
    "I serve on the board of AMP Adaptive Sports, coach wheelchair basketball on Tuesdays, and advise two local park districts on accessible court resurfacing.";
  const retryOk = await req(env, "/gov/s/sign", {
    method: "POST",
    headers: { Cookie: cookie },
    body: {
      source_sha256: envRow.source_sha256,
      fields: { req1: longDisclosure },
      signature_png: PNG_1X1,
      signature_type: "typed",
      typed_signature_text: "Test Signer",
    },
  });
  assert.equal(retryOk.status, 200, "Retry after bad PNG must succeed without UNIQUE blob lockout");
  const retryData = await retryOk.json();
  assert.equal(retryData.envelope_completed, true);

  // Append-only & no-delete triggers block tampering on events, blobs, envelopes, signers
  await assert.rejects(async () => db.prepare("UPDATE gov_events SET type='hacked'").run(), /append-only/);
  await assert.rejects(async () => db.prepare("DELETE FROM gov_events").run(), /append-only/);
  await assert.rejects(async () => db.prepare("DELETE FROM gov_blobs").run(), /write-once/);
  await assert.rejects(async () => db.prepare("DELETE FROM gov_envelopes").run(), /cannot be deleted/);
  await assert.rejects(async () => db.prepare("DELETE FROM gov_signers").run(), /cannot be deleted/);
});

test("concurrency, reissue, stuck-finalize recovery, and staging 404 isolation", async () => {
  const db = sqliteD1(SCHEMA_SQL);
  const { privJwk } = await makeEd25519Pair();
  const env = makeEnv(db, privJwk);
  const adminHdr = { Authorization: `Bearer ${env.GOV_ADMIN_TOKEN}` };

  const pdfBytes = await makeDummyPdf(1);
  const createRes = await req(env, "/gov/admin/envelopes", {
    method: "POST",
    headers: adminHdr,
    body: {
      title: "Concurrency Test Envelope",
      records_email: "cindy@adapttolife.org",
      source_pdf_base64: Buffer.from(pdfBytes).toString("base64"),
      field_map: [
        { role: "s1", page: 1, kind: "signature", key: "sig1", rect: { x: 60, y: 500, w: 160, h: 30 } },
        { role: "s2", page: 1, kind: "signature", key: "sig2", rect: { x: 60, y: 440, w: 160, h: 30 } },
        { role: "s3", page: 1, kind: "signature", key: "sig3", rect: { x: 60, y: 380, w: 160, h: 30 } },
      ],
      signers: [
        { role_key: "s1", person_name: "Signer One", email: "s1@example.com", capacity_label: "Director", step: 1 },
        { role_key: "s2", person_name: "Signer Two", email: "s2@example.com", capacity_label: "Director", step: 1 },
        { role_key: "s3", person_name: "Signer Three", email: "s3@example.com", capacity_label: "Director", step: 2 },
      ],
    },
  });
  const envRow = await createRes.json();
  await req(env, `/gov/admin/envelopes/${envRow.envelope_id}/send`, { method: "POST", headers: adminHdr });

  // Test admin reissue on s1 before signing
  const reissueRes = await req(env, `/gov/admin/envelopes/${envRow.envelope_id}/reissue`, {
    method: "POST",
    headers: adminHdr,
    body: { role_key: "s1" },
  });
  assert.equal(reissueRes.status, 200);

  const tok1 = extractLastInviteToken("s1@example.com");
  const tok2 = extractLastInviteToken("s2@example.com");
  const cookie1 = await verifySession(env, tok1, "s1@example.com");
  const cookie2 = await verifySession(env, tok2, "s2@example.com");

  for (const c of [cookie1, cookie2]) {
    await req(env, "/gov/s/viewed", { method: "POST", headers: { Cookie: c }, body: { pages_viewed: 1 } });
    await req(env, "/gov/s/consent", { method: "POST", headers: { Cookie: c }, body: { accepted: true } });
  }

  // Concurrent Step 1 signing (Opus M2 & M3): BOTH must succeed, zero hash-chain fork, SINGLE invite to s3!
  const [r1, r2] = await Promise.all([
    req(env, "/gov/s/sign", {
      method: "POST",
      headers: { Cookie: cookie1 },
      body: { source_sha256: envRow.source_sha256, fields: {}, signature_png: PNG_1X1 },
    }),
    req(env, "/gov/s/sign", {
      method: "POST",
      headers: { Cookie: cookie2 },
      body: { source_sha256: envRow.source_sha256, fields: {}, signature_png: PNG_1X1 },
    }),
  ]);
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);

  const chain = await verifyEventChain(db, envRow.envelope_id);
  assert.equal(chain.ok, true, `Concurrent signing must never fork event chain: ${JSON.stringify(chain)}`);

  const s3Invites = sentEmails.filter((m) => m.body.to.includes("s3@example.com") && /(Signature requested|Link to sign)/.test(m.body.subject));
  assert.equal(s3Invites.length, 1, "Concurrent Step 1 completion must invite Step 2 EXACTLY ONCE");

  // Simulate stuck 'finalizing' recovery via sweepGovernance (Opus M4):
  const tok3 = extractLastInviteToken("s3@example.com");
  const r3 = await verifyAndSign(env, tok3, "s3@example.com", envRow.source_sha256, 1, {});
  assert.equal(r3.status, 200);
  assert.equal(r3.data.envelope_completed, true);

  // Create a second envelope, sign its sole signer, then force it back to stale 'finalizing' and verify sweepGovernance finishes it
  const createStuck = await req(env, "/gov/admin/envelopes", {
    method: "POST",
    headers: adminHdr,
    body: {
      title: "Stuck Finalize Recovery Test",
      records_email: "cindy@adapttolife.org",
      source_pdf_base64: Buffer.from(pdfBytes).toString("base64"),
      field_map: [{ role: "only", page: 1, kind: "signature", key: "sig_only", rect: { x: 60, y: 500, w: 160, h: 30 } }],
      signers: [{ role_key: "only", person_name: "Only Signer", email: "only@example.com", capacity_label: "Director", step: 1 }],
    },
  });
  const stuckRow = await createStuck.json();
  await req(env, `/gov/admin/envelopes/${stuckRow.envelope_id}/send`, { method: "POST", headers: adminHdr });
  const tokOnly = extractLastInviteToken("only@example.com");
  await verifyAndSign(env, tokOnly, "only@example.com", stuckRow.source_sha256, 1, {});
  const oldTs = new Date(Date.now() - 20 * 60 * 1000).toISOString();
  await db
    .prepare("UPDATE gov_envelopes SET status='finalizing', finalizing_started_at=?, executed_key=NULL, executed_sha256=NULL WHERE id=?")
    .bind(oldTs, stuckRow.envelope_id)
    .run();
  const swept = await sweepGovernance(env);
  assert.equal(swept.finalized, 1, "sweepGovernance must reclaim stale finalizing envelopes");
  const recovered = await db.prepare("SELECT status, executed_sha256 FROM gov_envelopes WHERE id=?").bind(stuckRow.envelope_id).first();
  assert.equal(recovered.status, "completed");
  assert.match(recovered.executed_sha256, /^[0-9a-f]{64}$/);

  // Test staging Worker blocks ALL /gov/* paths with 404 before touching app or DB
  for (const path of ["/gov", "/gov/", "/gov/verify", "/gov/pubkey.json", "/gov/admin/envelopes", "/gov/i/" + "a".repeat(64)]) {
    const stRes = await stagingWorker.fetch(
      new Request(`https://adapt-to-life-staging.example${path}`, { method: "GET" }),
      { STAGING: "1", GOV_DB: db, ASSETS: env.ASSETS },
      {},
    );
    assert.equal(stRes.status, 404, `Staging must return 404 for ${path}`);
  }
});

test("v2.1 regression guards: failed records delivery blocks Transition Time until sweep succeeds, stranded waiting-step recovery, and overlapping finalize race", async () => {
  const db = sqliteD1(SCHEMA_SQL);
  const { privJwk } = await makeEd25519Pair();
  const env = makeEnv(db, privJwk);
  const adminHdr = { Authorization: `Bearer ${env.GOV_ADMIN_TOKEN}` };
  const pdfBytes = await makeDummyPdf(1);

  // 1. Prerequisite Envelope A completed cleanly
  const envA = await (
    await req(env, "/gov/admin/envelopes", {
      method: "POST",
      headers: adminHdr,
      body: {
        title: "Prereq Part B",
        records_email: "cindy@adapttolife.org",
        source_pdf_base64: Buffer.from(pdfBytes).toString("base64"),
        field_map: [{ role: "alec_founder", page: 1, kind: "signature", key: "af_sig", rect: { x: 60, y: 500, w: 160, h: 30 } }],
        signers: [{ role_key: "alec_founder", person_name: "Alec Tranel", email: "alec@example.com", capacity_label: "Founder Member", step: 1 }],
      },
    })
  ).json();
  await req(env, `/gov/admin/envelopes/${envA.envelope_id}/send`, { method: "POST", headers: adminHdr });
  await verifyAndSign(env, extractLastInviteToken("alec@example.com"), "alec@example.com", envA.source_sha256, 1, {});

  // 2. Gated Envelope B: fail Resend 500 on records_delivery ONLY!
  const envB = await (
    await req(env, "/gov/admin/envelopes", {
      method: "POST",
      headers: adminHdr,
      body: {
        title: "Gated Acceptances",
        records_email: "cindy@adapttolife.org",
        president_email: "alec@example.com",
        secretary_email: "cindy@adapttolife.org",
        notify_on_transition: ["mike@example.com"],
        depends_on_envelope_id: envA.envelope_id,
        gate: "after_part_b",
        source_pdf_base64: Buffer.from(pdfBytes).toString("base64"),
        field_map: [{ role: "karen", page: 1, kind: "signature", key: "k_sig", rect: { x: 60, y: 500, w: 160, h: 30 } }],
        signers: [{ role_key: "karen", person_name: "Karen Atkinson", email: "karen@example.com", capacity_label: "Incoming Director", step: 1 }],
      },
    })
  ).json();
  await req(env, `/gov/admin/envelopes/${envB.envelope_id}/send`, { method: "POST", headers: adminHdr });
  const kTok = extractLastInviteToken("karen@example.com");
  const kCookie = await verifySession(env, kTok, "karen@example.com");
  await req(env, "/gov/s/viewed", { method: "POST", headers: { Cookie: kCookie }, body: { pages_viewed: 1 } });
  await req(env, "/gov/s/consent", { method: "POST", headers: { Cookie: kCookie }, body: { accepted: true } });

  // Intercept Resend: return 500 on Corporate Record Delivery!
  let failRecordsMail = true;
  const baseFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    if (String(input) === "https://api.resend.com/emails") {
      const b = JSON.parse(init.body);
      if (failRecordsMail && /Corporate Record Delivery/.test(b.subject)) {
        return new Response(JSON.stringify({ message: "simulated resend outage" }), { status: 500 });
      }
    }
    return baseFetch(input, init);
  };

  const kSignRes = await req(env, "/gov/s/sign", {
    method: "POST",
    headers: { Cookie: kCookie },
    body: { source_sha256: envB.source_sha256, fields: {}, signature_png: PNG_1X1 },
  });
  assert.equal(kSignRes.status, 200);
  const kSignData = await kSignRes.json();
  assert.equal(kSignData.delivered_at, null, "Failed records email must NEVER stamp delivered_at");
  assert.equal(kSignData.envelope_completed, false, "Gated envelope must NOT finalize when records delivery failed");
  assert.equal(kSignData.transition_time, null, "Transition Time must remain NULL until records mail is accepted");
  assert.equal(
    sentEmails.filter((m) => m.body.to.includes("mike@example.com") && /Board Transition Complete/.test(m.body.subject)).length,
    0,
    "Outgoing director must NOT be notified before records mail succeeds",
  );

  // Now Resend recovers & backoff window elapses -> sweepGovernance delivers records, backfills delivered_at, and finalizes!
  failRecordsMail = false;
  await db.prepare("UPDATE gov_email_outbox SET next_attempt_at = NULL WHERE envelope_id = ?").bind(envB.envelope_id).run();
  const sw1 = await sweepGovernance(env);
  assert.ok(sw1.emails >= 2, "Sweep must deliver both pending records_delivery emails");
  assert.equal(sw1.finalized, 1, "Sweep must finalize gated envelope once real delivery succeeds");

  const envBFinal = await db.prepare("SELECT status, transition_time FROM gov_envelopes WHERE id = ?").bind(envB.envelope_id).first();
  assert.equal(envBFinal.status, "completed");
  assert.ok(envBFinal.transition_time, "Real Transition Time stamped after mail-provider acceptance");
  assert.equal(
    sentEmails.filter((m) => m.body.to.includes("mike@example.com") && /Board Transition Complete/.test(m.body.subject)).length,
    1,
    "Mike receives Transition Time notice once real delivery succeeds",
  );

  // 3. Stranded 'waiting' next-step signer recovery + reissue revokes old sessions (Opus #2)
  const envStranded = await (
    await req(env, "/gov/admin/envelopes", {
      method: "POST",
      headers: adminHdr,
      body: {
        title: "Stranded Next Step Test",
        records_email: "cindy@adapttolife.org",
        source_pdf_base64: Buffer.from(pdfBytes).toString("base64"),
        field_map: [
          { role: "a", page: 1, kind: "signature", key: "a_sig", rect: { x: 60, y: 500, w: 160, h: 30 } },
          { role: "b", page: 1, kind: "signature", key: "b_sig", rect: { x: 60, y: 440, w: 160, h: 30 } },
        ],
        signers: [
          { role_key: "a", person_name: "First", email: "first@example.com", capacity_label: "Dir", step: 1 },
          { role_key: "b", person_name: "Second", email: "second@example.com", capacity_label: "Dir", step: 2 },
        ],
      },
    })
  ).json();
  await req(env, `/gov/admin/envelopes/${envStranded.envelope_id}/send`, { method: "POST", headers: adminHdr });
  const aTok = extractLastInviteToken("first@example.com");
  const aCookie = await verifySession(env, aTok, "first@example.com");
  // Reissue revokes aCookie immediately!
  const reiss = await req(env, `/gov/admin/envelopes/${envStranded.envelope_id}/reissue`, {
    method: "POST",
    headers: adminHdr,
    body: { role_key: "a" },
  });
  assert.equal(reiss.status, 200);
  const oldSessCheck = await req(env, "/gov/s/meta", { headers: { Cookie: aCookie } });
  assert.equal(oldSessCheck.status, 401, "Reissue must revoke prior signer sessions");

  // Simulate crash right after Step 1 committed 'signed' before Step 2 was invited:
  await db.prepare("UPDATE gov_signers SET status='signed', signed_at=? WHERE envelope_id=? AND role_key='a'")
    .bind(new Date().toISOString(), envStranded.envelope_id)
    .run();
  const sw2 = await sweepGovernance(env);
  assert.equal(sw2.invited, 1, "Sweep must invite stranded 'waiting' Step 2 signer");
  assert.ok(extractLastInviteToken("second@example.com"), "Second signer received invite via sweep");

  // 4. Overlapping retry-finalize race -> SINGLE winner, SINGLE Fully Executed email per recipient (Opus #3)
  const envRace = await (
    await req(env, "/gov/admin/envelopes", {
      method: "POST",
      headers: adminHdr,
      body: {
        title: "Finalize Race Test",
        records_email: "cindy@adapttolife.org",
        source_pdf_base64: Buffer.from(pdfBytes).toString("base64"),
        field_map: [{ role: "r1", page: 1, kind: "signature", key: "r1_sig", rect: { x: 60, y: 500, w: 160, h: 30 } }],
        signers: [{ role_key: "r1", person_name: "Racer", email: "racer@example.com", capacity_label: "Dir", step: 1 }],
      },
    })
  ).json();
  await req(env, `/gov/admin/envelopes/${envRace.envelope_id}/send`, { method: "POST", headers: adminHdr });
  await verifyAndSign(env, extractLastInviteToken("racer@example.com"), "racer@example.com", envRace.source_sha256, 1, {});
  // Reset back to in_progress & clear executed outbox rows so two retry-finalize calls race simultaneously
  await db.prepare("UPDATE gov_envelopes SET status='in_progress', executed_key=NULL, executed_sha256=NULL WHERE id=?").bind(envRace.envelope_id).run();
  await db.prepare("DELETE FROM gov_email_outbox WHERE envelope_id=? AND kind='executed'").bind(envRace.envelope_id).run();
  const beforeExecSent = sentEmails.filter((m) => /Fully Executed: Finalize Race Test/.test(m.body.subject)).length;
  await Promise.all([
    req(env, `/gov/admin/envelopes/${envRace.envelope_id}/retry-finalize`, { method: "POST", headers: adminHdr }),
    req(env, `/gov/admin/envelopes/${envRace.envelope_id}/retry-finalize`, { method: "POST", headers: adminHdr }),
  ]);
  const afterExecSent = sentEmails.filter((m) => /Fully Executed: Finalize Race Test/.test(m.body.subject)).length;
  // Exactly 2 unique recipients (racer@example.com + cindy@adapttolife.org) -> MUST be 2 emails, NEVER 4!
  assert.equal(afterExecSent - beforeExecSent, 2, "Overlapping finalize runs must send each recipient EXACTLY ONE executed packet");
});

test("Audit Defense Package: 7-part Google Drive folder, Document Vault APIs, and offline cryptographic verifier", async () => {
  const db = sqliteD1(SCHEMA_SQL);
  const { privJwk } = await makeEd25519Pair();
  const env = makeEnv(db, privJwk);
  const adminHdr = { Authorization: `Bearer ${env.GOV_ADMIN_TOKEN}` };
  const pdfBytes = await makeDummyPdf(2);

  // 1. Create and execute a 2-signer envelope
  const created = await (
    await req(env, "/gov/admin/envelopes", {
      method: "POST",
      headers: adminHdr,
      body: {
        title: "Board Audit Trail Verification Test",
        records_email: "cindy@adapttolife.org",
        president_email: "alec@adapttolife.org",
        secretary_email: "cindy@adapttolife.org",
        source_pdf_base64: Buffer.from(pdfBytes).toString("base64"),
        field_map: [
          { role: "dir_a", page: 1, kind: "signature", key: "dir_a_sig", rect: { x: 60, y: 500, w: 160, h: 30 } },
          { role: "dir_b", page: 2, kind: "signature", key: "dir_b_sig", rect: { x: 60, y: 500, w: 160, h: 30 } },
        ],
        signers: [
          { role_key: "dir_a", person_name: "Alice Board", email: "alice@example.com", capacity_label: "Director", step: 1 },
          { role_key: "dir_b", person_name: "Bob Board", email: "bob@example.com", capacity_label: "Director", step: 2 },
        ],
      },
    })
  ).json();
  assert.equal(created.ok, true);

  await req(env, `/gov/admin/envelopes/${created.envelope_id}/send`, { method: "POST", headers: adminHdr });
  await verifyAndSign(env, extractLastInviteToken("alice@example.com"), "alice@example.com", created.source_sha256, 2, {});
  await verifyAndSign(env, extractLastInviteToken("bob@example.com"), "bob@example.com", created.source_sha256, 2, {});

  // 2. Verify Google Drive Audit Defense Folder was created with all 8 expected files (6 core + 2 counterparts)
  const folders = [...driveFiles.values()].filter((f) => f.isFolder && f.parent === LEGAL_FOLDER);
  assert.equal(folders.length, 1, "Expected 1 per-envelope Audit Package folder in Shared Drive");
  const pkgFolder = folders[0];
  const pkgFiles = [...driveFiles.values()].filter((f) => !f.isFolder && f.parent === pkgFolder.id);
  const pkgNames = pkgFiles.map((f) => f.name).sort();
  assert.deepEqual(pkgNames, [
    "01_Executed_Document_With_Audit_Certificate.pdf",
    "02_Original_Untouched_Source.pdf",
    "03_Signed_Audit_Manifest.json",
    "04_Ed25519_Public_Key.jwk.json",
    "05_Counterpart_Step1_dir_a.pdf",
    "05_Counterpart_Step2_dir_b.pdf",
    "06_AUDIT_TRAIL_REPORT.txt",
    "07_verify_offline.mjs",
  ]);

  // 3. Re-syncing via POST /gov/admin/envelopes/:id/archive must be 100% idempotent (0 new uploads!)
  const uploadsBefore = driveUploads;
  const resync = await req(env, `/gov/admin/envelopes/${created.envelope_id}/archive`, { method: "POST", headers: adminHdr });
  assert.equal(resync.status, 200);
  assert.equal(driveUploads, uploadsBefore, "Re-syncing Audit Package must not duplicate files in Google Drive");

  // 4. Document Vault list API + artifact downloads
  const listRes = await req(env, "/gov/admin/envelopes", { headers: adminHdr });
  assert.equal(listRes.status, 200);
  const listJson = await listRes.json();
  assert.equal(listJson.envelopes.length, 1);
  assert.equal(listJson.envelopes[0].drive_file_id, pkgFolder.id);
  assert.equal(listJson.envelopes[0].signers.length, 2);

  for (const art of ["executed", "source", "manifest", "pubkey", "report", "verifier", "counterpart/dir_a", "counterpart/dir_b"]) {
    const dl = await req(env, `/gov/admin/envelopes/${created.envelope_id}/download/${art}`, { headers: adminHdr });
    assert.equal(dl.status, 200, `Download ${art} should succeed`);
    const bytes = new Uint8Array(await dl.arrayBuffer());
    assert.ok(bytes.byteLength > 20, `Download ${art} must be non-empty`);
  }

  // 5. Write the archived Google Drive Audit Package folder to disk and run 07_verify_offline.mjs!
  const tmpDir = mkdtempSync(join(tmpdir(), "atl-audit-pkg-"));
  try {
    for (const f of pkgFiles) {
      writeFileSync(join(tmpDir, f.name), f.bytes);
    }
    const reportText = new TextDecoder().decode(pkgFiles.find((f) => f.name === "06_AUDIT_TRAIL_REPORT.txt").bytes);
    assert.ok(!/[\u2014\u2013]| - /.test(reportText), "Audit Trail Report must contain zero em-dashes, en-dashes, or spaced hyphens");

    const bundleJson = JSON.parse(new TextDecoder().decode(pkgFiles.find((f) => f.name === "03_Signed_Audit_Manifest.json").bytes));
    const realFp = bundleJson.manifest_pub_fp;
    const verifyOut = execFileSync(process.execPath, [join(tmpDir, "07_verify_offline.mjs"), "--expect-fp", realFp], { encoding: "utf8" });
    assert.match(verifyOut, /VERIFIED: All 8 cryptographic integrity checks passed/);
    assert.ok(verifyOut.includes(realFp), "Verifier must print full 64-char Ed25519 key fingerprint");

    // 6. Forged key swap attack: passing --expect-fp with a different/forged key MUST fail!
    const rogueFp = "f".repeat(64);
    let keySwapCaught = false;
    try {
      execFileSync(process.execPath, [join(tmpDir, "07_verify_offline.mjs"), "--expect-fp", rogueFp], { encoding: "utf8", stdio: "pipe" });
    } catch (err) {
      keySwapCaught = err.status === 1 && /FAIL\s+Ed25519 public key matches caller-pinned --expect-fp/.test(String(err.stdout) + String(err.stderr));
    }
    assert.equal(keySwapCaught, true, "Offline verifier MUST reject a mismatched --expect-fp key fingerprint");

    // 7. Tamper 1 byte of the Executed PDF -> offline verifier MUST fail with exit code 1!
    const execPath = join(tmpDir, "01_Executed_Document_With_Audit_Certificate.pdf");
    const tampered = readFileSync(execPath);
    tampered[tampered.length - 5] ^= 0xff;
    writeFileSync(execPath, tampered);
    let failedAsExpected = false;
    try {
      execFileSync(process.execPath, [join(tmpDir, "07_verify_offline.mjs"), "--expect-fp", realFp], { encoding: "utf8", stdio: "pipe" });
    } catch (err) {
      failedAsExpected = err.status === 1 && /FAIL\s+Executed PDF SHA-256/.test(String(err.stdout) + String(err.stderr));
    }
    assert.equal(failedAsExpected, true, "Offline verifier MUST reject a 1-byte tampered Executed PDF");
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Waiver Audit Parity: corrupt PNG rejected, unified /gov/verify (zero PII), and unified Document Vault Ed25519 audit trail", async () => {
  const govDb = sqliteD1(SCHEMA_SQL);
  const waiverSchema = readFileSync(new URL("../schema/waivers.sql", import.meta.url), "utf8");
  const waiversDb = sqliteD1(waiverSchema);
  const { privJwk, pubJwk } = await makeEd25519Pair();
  const env = {
    ...makeEnv(govDb, privJwk),
    WAIVERS_DB: waiversDb,
    WAIVERS_DRIVE_ID: LEGAL_FOLDER,
  };
  const adminHdr = { Authorization: `Bearer ${env.GOV_ADMIN_TOKEN}` };

  // 1. Corrupt PNG signature must fail closed with 422 (never silently create a blank-signature waiver PDF)
  const badRes = await req(env, "/api/waiver", {
    method: "POST",
    body: {
      org: "atl",
      name: "Jordan Athlete",
      em: "jordan@example.com",
      agree: true,
      signature: CORRUPT_PNG_WITH_IHDR,
      signature_type: "drawn",
    },
  });
  assert.equal(badRes.status, 422, "Corrupt PNG signature must be rejected cleanly with 422");

  // 2. Valid waiver sign returns pdf_sha256 and archives cleanly
  const okRes = await req(env, "/api/waiver", {
    method: "POST",
    body: {
      org: "atl",
      name: "Jordan Athlete",
      em: "jordan@example.com",
      program: "Chicago Classic",
      agree: true,
      signature: PNG_1X1,
      signature_type: "drawn",
    },
  });
  assert.equal(okRes.status, 200);
  const signed = await okRes.json();
  assert.equal(signed.ok, true);
  assert.match(signed.pdf_sha256, /^[0-9a-f]{64}$/);

  // 3. Unified public verifier (/gov/verify) verifies signed waiver PDF SHA-256 with ZERO PII!
  const verRes = await req(env, "/gov/verify", {
    method: "POST",
    body: { sha256: signed.pdf_sha256 },
  });
  assert.equal(verRes.status, 200);
  const ver = await verRes.json();
  assert.equal(ver.matched, true);
  assert.equal(ver.kind, "photo_media_waiver");
  assert.equal(ver.document_id, signed.id);
  const verStr = JSON.stringify(ver);
  assert.ok(!verStr.includes("jordan@example.com") && !verStr.includes("Jordan Athlete"), "Public /gov/verify must expose zero waiver PII");

  // 4. Unified Document Vault waiver endpoints require GOV_ADMIN_TOKEN
  const unauth = await req(env, "/gov/admin/waivers");
  assert.equal(unauth.status, 401);

  const listRes = await req(env, "/gov/admin/waivers", { headers: adminHdr });
  assert.equal(listRes.status, 200);
  const listJson = await listRes.json();
  assert.equal(listJson.waivers.length, 1);
  assert.equal(listJson.waivers[0].id, signed.id);

  // 5. Vault PDF download matches exact pdf_sha256
  const pdfRes = await req(env, `/gov/admin/waivers/${signed.id}/pdf`, { headers: adminHdr });
  assert.equal(pdfRes.status, 200);
  const pdfBytes = new Uint8Array(await pdfRes.arrayBuffer());
  assert.equal(await sha256Hex(pdfBytes), signed.pdf_sha256);

  // 6. Vault Ed25519-signed JSON audit trail verifies cryptographically + plain-text report has zero dashes
  const auditJsonRes = await req(env, `/gov/admin/waivers/${signed.id}/audit`, { headers: adminHdr });
  assert.equal(auditJsonRes.status, 200);
  const auditBundle = await auditJsonRes.json();
  assert.ok(auditBundle.manifest_sig, "Waiver audit bundle must carry Ed25519 signature");
  assert.equal(
    await verifySignedManifest(auditBundle.manifest_json, auditBundle.manifest_sig, pubJwk),
    true,
    "Waiver audit bundle Ed25519 signature must verify",
  );

  const auditTxtRes = await req(env, `/gov/admin/waivers/${signed.id}/audit?format=txt`, { headers: adminHdr });
  assert.equal(auditTxtRes.status, 200);
  const auditTxt = await auditTxtRes.text();
  assert.ok(auditTxt.includes("Federal ESIGN Act") && auditTxt.includes(signed.pdf_sha256));
  assert.ok(!/[\u2014\u2013]| - /.test(auditTxt), "Waiver Audit Trail Report must contain zero em-dashes or spaced hyphens");
});

test("Direct 1-click signing (/gov/i/:token/start without OTP) and reissue skip_email", async () => {
  const db = sqliteD1(SCHEMA_SQL);
  const { privJwk } = await makeEd25519Pair();
  const env = makeEnv(db, privJwk);
  const adminHdr = { Authorization: `Bearer ${env.GOV_ADMIN_TOKEN}` };
  const pdfBytes = await makeDummyPdf(1);

  const created = await (
    await req(env, "/gov/admin/envelopes", {
      method: "POST",
      headers: adminHdr,
      body: {
        title: "Direct Link Sign Test",
        records_email: "cindy@adapttolife.org",
        source_pdf_base64: Buffer.from(pdfBytes).toString("base64"),
        field_map: [{ role: "r1", page: 1, kind: "signature", key: "r1_sig", rect: { x: 60, y: 500, w: 160, h: 30 } }],
        signers: [{ role_key: "r1", person_name: "Direct Signer", email: "direct@example.com", capacity_label: "Dir", step: 1 }],
      },
    })
  ).json();

  await req(env, `/gov/admin/envelopes/${created.envelope_id}/send`, { method: "POST", headers: adminHdr });
  const beforeReissue = sentEmails.length;
  const reiss = await (
    await req(env, `/gov/admin/envelopes/${created.envelope_id}/reissue`, {
      method: "POST",
      headers: adminHdr,
      body: { role_key: "r1", skip_email: true },
    })
  ).json();
  assert.equal(reiss.ok, true);
  assert.equal(sentEmails.length, beforeReissue, "reissue with skip_email:true must not enqueue a second email");
  const rawToken = reiss.reissued[0].link.match(/\/gov\/i\/([0-9a-f]{64})/)[1];

  // Exchange private link via scanner-safe POST /start with ZERO OTP code
  const startRes = await req(env, `/gov/i/${rawToken}/start`, {
    method: "POST",
    headers: { Origin: "https://sign.adapttolife.org" },
    body: {},
  });
  assert.equal(startRes.status, 200);
  const cookie = startRes.headers.get("set-cookie").split(";")[0];

  // Immediately access /gov/s/meta -> view -> consent -> sign!
  const metaRes = await req(env, "/gov/s/meta", { headers: { Cookie: cookie } });
  assert.equal(metaRes.status, 200);
  await req(env, "/gov/s/viewed", { method: "POST", headers: { Cookie: cookie, Origin: "https://sign.adapttolife.org" }, body: { pages_viewed: 1 } });
  await req(env, "/gov/s/consent", { method: "POST", headers: { Cookie: cookie, Origin: "https://sign.adapttolife.org" }, body: { accepted: true } });
  const signRes = await req(env, "/gov/s/sign", {
    method: "POST",
    headers: { Cookie: cookie, Origin: "https://sign.adapttolife.org" },
    body: { source_sha256: created.source_sha256, signature_png: PNG_1X1, signature_type: "drawn", fields: {} },
  });
  assert.equal(signRes.status, 200);
  const signed = await signRes.json();
  assert.equal(signed.ok, true);
  assert.equal(signed.envelope_completed, true);

  // Verify Audit Trail Report truthfully describes direct private link auth (never claims 6-digit email OTP)
  const reportRes = await req(env, `/gov/admin/envelopes/${created.envelope_id}/download/report`, { headers: adminHdr });
  assert.equal(reportRes.status, 200);
  const directReport = await reportRes.text();
  assert.ok(directReport.includes("direct link into an HttpOnly SameSite=Strict session"), "Direct-link report must record direct-link auth");
  assert.ok(directReport.includes("Session Opened (UTC):"), "Direct-link report must label session open timestamp accurately");
  assert.ok(!/6-digit email OTP|OTP Verified/.test(directReport), "Direct-link report must not falsely claim 6-digit email OTP");

  // Verify Executed PDF Audit Certificate also accurately omits 6-digit email OTP
  const { inflateSync } = await import("node:zlib");
  const execPdfRes = await req(env, `/gov/admin/envelopes/${created.envelope_id}/download/executed`, { headers: adminHdr });
  assert.equal(execPdfRes.status, 200);
  const execBuf = Buffer.from(await execPdfRes.arrayBuffer());
  let rawStreams = execBuf.toString("latin1");
  for (const m of rawStreams.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    try {
      rawStreams += "\n" + inflateSync(Buffer.from(m[1], "latin1")).toString("latin1");
    } catch {}
  }
  const decodedHex = [...rawStreams.matchAll(/<([0-9a-fA-F]{8,})>\s*Tj/g)]
    .map((m) => Buffer.from(m[1], "hex").toString("latin1"))
    .join("\n");
  const certText = `${rawStreams}\n${decodedHex}`;
  assert.ok(certText.includes("direct link"), "Executed PDF certificate must record direct link auth");
  assert.ok(certText.includes("Session Opened At"), "Executed PDF certificate must record Session Opened At");
  assert.ok(!certText.includes("6-digit email OTP"), "Executed PDF certificate must not falsely claim 6-digit email OTP");
});
