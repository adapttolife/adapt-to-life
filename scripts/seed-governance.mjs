#!/usr/bin/env node
// Seed & dry-run harness for Adapt To Life NFP's Corporate Governance E-Signature Engine.
//
// Usage:
//   # 1. Offline visual dry run (runs full Mike & Tom -> Alec Director -> Alec Founder -> Karen & Doug
//   #    flow on the REAL 15-page Envelope A and 10-page Envelope B PDFs, writes /tmp/dryrun_executed_envA.pdf
//   #    and /tmp/dryrun_executed_envB.pdf for visual inspection):
//   node scripts/seed-governance.mjs --dry-run
//
//   # 2. Create draft envelopes on production (does NOT send any invite emails):
//   GOV_BASE_URL=https://adapttolife.org GOV_ADMIN_TOKEN=... node scripts/seed-governance.mjs --create \
//     --mike-email ... --tom-email ... --alec-email ... --karen-email ... --doug-email ... \
//     --cindy-email ...

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { homedir } from "node:os";
import { PDFDocument, StandardFonts } from "pdf-lib";

const DEFAULT_PDF_DIR = resolve(homedir(), ".t3/scratch/adapt-to-life/atl-bylaws.keep/pdfs");
const ENV_A_PDF_NAME = "2026-12-01_AdaptToLife_EnvelopeA_Consent_and_Resignations.pdf";
const ENV_B_PDF_NAME = "2026-12-01_AdaptToLife_EnvelopeB_Incoming_Acceptances.pdf";

// Exact sub-point coordinates measured via `pdftotext -bbox-layout` on Letter (612x792) PDFs.
export const FIELD_MAP_A = [
  // Page 4 — Joint Unanimous Written Consent: Directors (Part A) & Founder Member (Part B)
  { role: "mike_director", page: 4, kind: "signature", key: "mike_consent_sig", label: "Joint Unanimous Written Consent (Part A — Board)", rect: { x: 64, y: 559, w: 168, h: 25 } },
  { role: "mike_director", page: 4, kind: "date", key: "mike_consent_date", size: 9, rect: { x: 393, y: 544.5, w: 140, h: 14 } },
  { role: "tom_director", page: 4, kind: "signature", key: "tom_consent_sig", label: "Joint Unanimous Written Consent (Part A — Board)", rect: { x: 64, y: 511, w: 168, h: 25 } },
  { role: "tom_director", page: 4, kind: "date", key: "tom_consent_date", size: 9, rect: { x: 393, y: 496.5, w: 140, h: 14 } },
  { role: "alec_director", page: 4, kind: "signature", key: "alec_dir_consent_sig", label: "Joint Unanimous Written Consent (Part A — Board)", rect: { x: 64, y: 463.5, w: 168, h: 25 } },
  { role: "alec_director", page: 4, kind: "date", key: "alec_dir_consent_date", size: 9, rect: { x: 393, y: 449.2, w: 140, h: 14 } },
  { role: "alec_founder", page: 4, kind: "signature", key: "alec_fm_consent_sig", label: "Joint Unanimous Written Consent (Part B — Founder Member)", rect: { x: 64, y: 370, w: 168, h: 25 } },
  { role: "alec_founder", page: 4, kind: "date", key: "alec_fm_consent_date", size: 9, rect: { x: 393, y: 355.5, w: 140, h: 14 } },

  // Page 14 — Mike Carrico Director Resignation Letter
  {
    role: "mike_director",
    page: 14,
    kind: "text",
    key: "mike_property",
    label: 'Page 14 — Corporate records, funds, accounts, access, or property held (write "None" if none)',
    placeholder: 'Write "None" if none',
    size: 9.5,
    rect: { x: 93, y: 523.5, w: 155, h: 14 },
  },
  {
    role: "mike_director",
    page: 14,
    kind: "text",
    key: "mike_concerns",
    label: 'Page 14 — Unresolved matters, disputes, or compliance concerns for the Board (write "None" if none)',
    placeholder: 'Write "None" if none',
    size: 9.5,
    rect: { x: 64, y: 456, w: 155, h: 14 },
  },
  { role: "mike_director", page: 14, kind: "signature", key: "mike_resign_sig", label: "Director Resignation Letter", rect: { x: 64, y: 416.5, w: 168, h: 25 } },
  { role: "mike_director", page: 14, kind: "date", key: "mike_resign_date", size: 9, rect: { x: 393, y: 402, w: 140, h: 14 } },

  // Page 15 — Tom Daily Director Resignation Letter
  {
    role: "tom_director",
    page: 15,
    kind: "text",
    key: "tom_property",
    label: 'Page 15 — Corporate records, funds, accounts, access, or property held (write "None" if none)',
    placeholder: 'Write "None" if none',
    size: 9.5,
    rect: { x: 93, y: 508.5, w: 155, h: 14 },
  },
  {
    role: "tom_director",
    page: 15,
    kind: "text",
    key: "tom_concerns",
    label: 'Page 15 — Unresolved matters, disputes, or compliance concerns for the Board (write "None" if none)',
    placeholder: 'Write "None" if none',
    size: 9.5,
    rect: { x: 64, y: 441, w: 155, h: 14 },
  },
  { role: "tom_director", page: 15, kind: "signature", key: "tom_resign_sig", label: "Director Resignation Letter", rect: { x: 64, y: 401.5, w: 168, h: 25 } },
  { role: "tom_director", page: 15, kind: "date", key: "tom_resign_date", size: 9, rect: { x: 393, y: 387, w: 140, h: 14 } },
];

export const FIELD_MAP_B = [
  // Page 1 — Karen Atkinson Incoming Director Acceptance (2028 Even-Year Class)
  {
    role: "karen_director",
    page: 1,
    kind: "text",
    key: "karen_roles",
    label: 'Page 1 — Other board, officer, employment, or paid roles (write "None" if none)',
    placeholder: 'e.g., Board Member, AMP Adaptive Sports (or "None")',
    size: 9.5,
    rect: { x: 365, y: 441.5, w: 155, h: 14 },
  },
  { role: "karen_director", page: 1, kind: "signature", key: "karen_accept_sig", label: "Incoming Director Acceptance & Disclosure", rect: { x: 64, y: 402, w: 168, h: 25 } },
  { role: "karen_director", page: 1, kind: "date", key: "karen_accept_date", size: 9, rect: { x: 393, y: 388.5, w: 140, h: 14 } },

  // Page 2 — Doug Salcedo Incoming Director Acceptance (2027 Odd-Year Class)
  {
    role: "doug_director",
    page: 2,
    kind: "text",
    key: "doug_roles",
    label: 'Page 2 — Other board, officer, employment, or paid roles (write "None" if none)',
    placeholder: 'Write "None" if none',
    size: 9.5,
    rect: { x: 365, y: 441.5, w: 155, h: 14 },
  },
  { role: "doug_director", page: 2, kind: "signature", key: "doug_accept_sig", label: "Incoming Director Acceptance & Disclosure", rect: { x: 64, y: 402, w: 168, h: 25 } },
  { role: "doug_director", page: 2, kind: "date", key: "doug_accept_date", size: 9, rect: { x: 393, y: 388.5, w: 140, h: 14 } },
];

export function buildEnvelopeAPayload(pdfBytes, emails) {
  return {
    title: "Adapt To Life NFP — Joint Unanimous Written Consent & Accompanying Director Resignations",
    records_email: emails.cindy,
    president_email: emails.alec,
    secretary_email: emails.cindy,
    legal_authority_line:
      "805 ILCS 105/108.45 (Board unanimous written consent) & 805 ILCS 105/107.10 (Founder Member written consent); 805 ILCS 105/108.10(g) (resignations)",
    prepared_by: "Alec Tranel, President & Founder Director",
    source_pdf_base64: Buffer.from(pdfBytes).toString("base64"),
    field_map: FIELD_MAP_A,
    signers: [
      {
        role_key: "mike_director",
        person_name: "Mike Carrico",
        email: emails.mike,
        capacity_label: "Director",
        signing_summary:
          "Your signature will be placed on the Joint Unanimous Written Consent (Page 4, Part A — Board Resolutions 1–7) and on your accompanying Director Resignation Letter (Page 14, effective at the Transition Time).",
        step: 1,
      },
      {
        role_key: "tom_director",
        person_name: "Tom Daily",
        email: emails.tom,
        capacity_label: "Director",
        signing_summary:
          "Your signature will be placed on the Joint Unanimous Written Consent (Page 4, Part A — Board Resolutions 1–7) and on your accompanying Director Resignation Letter (Page 15, effective at the Transition Time).",
        step: 1,
      },
      {
        role_key: "alec_director",
        person_name: "Alec Tranel",
        email: emails.alec,
        capacity_label: "Director",
        signing_summary:
          "Your signature will be placed on the Joint Unanimous Written Consent (Page 4, Part A — Board Resolutions 1–7) as the third initial Director, completing Part A.",
        step: 2,
      },
      {
        role_key: "alec_founder",
        person_name: "Alec Tranel",
        email: emails.alec,
        capacity_label: "Founder Member",
        signing_summary:
          "Your signature will be placed on the Joint Unanimous Written Consent (Page 4, Part B — Founder Member Resolutions 8–10), electing Karen Atkinson (2028 class) and Doug Salcedo (2027 class) and establishing the Transition Time.",
        step: 3,
      },
    ],
  };
}

export function buildEnvelopeBPayload(pdfBytes, envelopeAId, emails) {
  return {
    title: "Adapt To Life NFP — Incoming Director Acceptances & Adopted Bylaws",
    records_email: emails.cindy,
    president_email: emails.alec,
    secretary_email: emails.cindy,
    notify_on_transition: [emails.mike, emails.tom],
    depends_on_envelope_id: envelopeAId,
    gate: "after_part_b",
    legal_authority_line:
      "805 ILCS 105/108.10(c), (e) & (g); Resolution 9 of the Joint Unanimous Written Consent (Transition Time)",
    prepared_by: "Alec Tranel, President & Founder Director",
    source_pdf_base64: Buffer.from(pdfBytes).toString("base64"),
    field_map: FIELD_MAP_B,
    signers: [
      {
        role_key: "karen_director",
        person_name: "Karen Atkinson",
        email: emails.karen,
        capacity_label: "Incoming Director (2028 Class)",
        signing_summary:
          "Your signature will be placed on your Director Acceptance & Initial Disclosure (Page 1). Pages 3–10 attach the adopted Bylaws referenced in your acceptance.",
        step: 1,
      },
      {
        role_key: "doug_director",
        person_name: "Doug Salcedo",
        email: emails.doug,
        capacity_label: "Incoming Director (2027 Class)",
        signing_summary:
          "Your signature will be placed on your Director Acceptance & Initial Disclosure (Page 2). Pages 3–10 attach the adopted Bylaws referenced in your acceptance.",
        step: 1,
      },
    ],
  };
}

// Render a crisp dark-ink cursive signature PNG using sharp SVG -> PNG for realistic dry-run inspection
async function makeCursiveSigPng(name) {
  const { default: sharp } = await import("sharp");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="110">
    <text x="16" y="74" font-family="Georgia, serif" font-style="italic" font-size="48" fill="#171513">${name}</text>
  </svg>`;
  const buf = await sharp(Buffer.from(svg)).png().toBuffer();
  return "data:image/png;base64," + buf.toString("base64");
}

async function runDryRun(pdfDir) {
  const { sqliteD1 } = await import("../test/helpers/form-db.js");
  const { default: worker } = await import("../src/index.js");
  const { verifyEventChain, verifySignedManifest, sha256Hex } = await import("../src/governance.js");
  const schemaSql = readFileSync(new URL("../schema/governance.sql", import.meta.url), "utf8");
  const db = sqliteD1(schemaSql);

  const kp = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const privJwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
  const pubJwk = await crypto.subtle.exportKey("jwk", kp.publicKey);

  const sentEmails = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url === "https://api.resend.com/emails") {
      const body = JSON.parse(init.body);
      sentEmails.push(body);
      return Response.json({ id: `dryrun-resend-${sentEmails.length}` });
    }
    throw new Error(`Unexpected fetch in dry-run: ${url}`);
  };

  const env = {
    ENV_NAME: "production",
    MAIL_TRANSPORT: "resend",
    MAIL_FROM_DOMAINS: "mail.adapttolife.org",
    RESEND_API_KEY: "re_dryrun",
    GOV_DB: db,
    GOV_ADMIN_TOKEN: "dryrun-admin-token-1234567890",
    GOV_PEPPER: "dryrun-pepper-1234567890",
    GOV_ED25519_PRIVATE: JSON.stringify(privJwk),
    TURNSTILE_MODE: "off",
    CODE_VERSION: "dry-run-local",
    FORM_LIMITER: { limit: async () => ({ success: true }) },
    ASSETS: { fetch: async () => new Response("<html>Signer UI</html>", { status: 200 }) },
  };
  const adminHdr = { Authorization: `Bearer ${env.GOV_ADMIN_TOKEN}` };
  const req = async (path, { method = "GET", body, headers = {} } = {}) => {
    const init = { method, headers: { ...headers } };
    if (body !== undefined) {
      init.body = typeof body === "string" ? body : JSON.stringify(body);
      init.headers["Content-Type"] = "application/json";
    }
    return worker.fetch(new Request(`https://adapttolife.org${path}`, init), env, { waitUntil() {} });
  };
  const lastTok = (email) => {
    const h = sentEmails.filter((m) => m.to.includes(email) && /Signature requested:/.test(m.subject));
    return h[h.length - 1].text.match(/\/gov\/i\/([0-9a-f]{64})/)[1];
  };
  const lastOtp = (email) => {
    const h = sentEmails.filter((m) => m.to.includes(email) && /verification code:/i.test(m.subject));
    return h[h.length - 1].subject.match(/(\d{6})/)[1];
  };
  const signAs = async (email, name, sourceSha, totalPages, fields = {}) => {
    const tok = lastTok(email);
    await req(`/gov/i/${tok}/code`, { method: "POST", body: {} });
    const otp = lastOtp(email);
    const vr = await req(`/gov/i/${tok}/verify`, { method: "POST", body: { code: otp } });
    const cookie = vr.headers.get("Set-Cookie").split(";")[0];
    await req("/gov/s/viewed", { method: "POST", headers: { Cookie: cookie }, body: { pages_viewed: totalPages } });
    await req("/gov/s/consent", { method: "POST", headers: { Cookie: cookie }, body: { accepted: true } });
    const sigPng = await makeCursiveSigPng(name);
    const sr = await req("/gov/s/sign", {
      method: "POST",
      headers: { Cookie: cookie },
      body: { source_sha256: sourceSha, fields, signature_png: sigPng, signature_type: "drawn" },
    });
    const out = await sr.json();
    if (!sr.ok) throw new Error(`Sign failed for ${name}: ${JSON.stringify(out)}`);
    return out;
  };

  const emails = {
    mike: "mike.dryrun@example.com",
    tom: "tom.dryrun@example.com",
    alec: "alec.dryrun@example.com",
    karen: "karen.dryrun@example.com",
    doug: "doug.dryrun@example.com",
    cindy: "cindy.dryrun@example.com",
  };

  const pdfA = readFileSync(resolve(pdfDir, ENV_A_PDF_NAME));
  const pdfB = readFileSync(resolve(pdfDir, ENV_B_PDF_NAME));

  const envA = await (await req("/gov/admin/envelopes", { method: "POST", headers: adminHdr, body: buildEnvelopeAPayload(pdfA, emails) })).json();
  const envB = await (await req("/gov/admin/envelopes", { method: "POST", headers: adminHdr, body: buildEnvelopeBPayload(pdfB, envA.envelope_id, emails) })).json();

  await req(`/gov/admin/envelopes/${envA.envelope_id}/attest`, {
    method: "POST",
    headers: adminHdr,
    body: { note: "Dry-run phone attestation confirmed with Mike Carrico and Tom Daily.", attested_by: "Alec Tranel" },
  });
  await req(`/gov/admin/envelopes/${envA.envelope_id}/send`, { method: "POST", headers: adminHdr });

  await signAs(emails.mike, "Mike Carrico", envA.source_sha256, 15, { mike_property: "None", mike_concerns: "None" });
  await signAs(emails.tom, "Tom Daily", envA.source_sha256, 15, { tom_property: "None", tom_concerns: "None" });
  await signAs(emails.alec, "Alec Tranel", envA.source_sha256, 15, {});
  const doneA = await signAs(emails.alec, "Alec Tranel", envA.source_sha256, 15, {});

  await req(`/gov/admin/envelopes/${envB.envelope_id}/send`, { method: "POST", headers: adminHdr });
  await signAs(emails.karen, "Karen Atkinson", envB.source_sha256, 10, {
    karen_roles: "Board Member, AMP Adaptive Sports (long disclosure test for Audit Certificate overflow)",
  });
  const doneB = await signAs(emails.doug, "Doug Salcedo", envB.source_sha256, 10, { doug_roles: "None" });

  const execA = new Uint8Array(await (await req(`/gov/admin/envelopes/${envA.envelope_id}/executed.pdf`, { headers: adminHdr })).arrayBuffer());
  const execB = new Uint8Array(await (await req(`/gov/admin/envelopes/${envB.envelope_id}/executed.pdf`, { headers: adminHdr })).arrayBuffer());
  writeFileSync("/tmp/dryrun_executed_envA.pdf", execA);
  writeFileSync("/tmp/dryrun_executed_envB.pdf", execB);

  const rowA = await db.prepare("SELECT manifest_json, manifest_sig FROM gov_envelopes WHERE id=?").bind(envA.envelope_id).first();
  const rowB = await db.prepare("SELECT manifest_json, manifest_sig FROM gov_envelopes WHERE id=?").bind(envB.envelope_id).first();

  console.log("=== DRY RUN COMPLETE ===");
  console.log("Envelope A:", envA.envelope_id, "| pages:", (await PDFDocument.load(execA)).getPageCount(), "| sha:", await sha256Hex(execA));
  console.log("  chain ok:", (await verifyEventChain(db, envA.envelope_id)).ok, "| Ed25519 ok:", await verifySignedManifest(rowA.manifest_json, rowA.manifest_sig, pubJwk));
  console.log("Envelope B:", envB.envelope_id, "| pages:", (await PDFDocument.load(execB)).getPageCount(), "| sha:", await sha256Hex(execB));
  console.log("  chain ok:", (await verifyEventChain(db, envB.envelope_id)).ok, "| Ed25519 ok:", await verifySignedManifest(rowB.manifest_json, rowB.manifest_sig, pubJwk));
  console.log("  Transition Time:", doneB.transition_time);
  console.log("Total emails dispatched:", sentEmails.length);
  console.log("Written: /tmp/dryrun_executed_envA.pdf & /tmp/dryrun_executed_envB.pdf");
}

function argVal(args, flag, fallback = "") {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}

async function runCreate(args, pdfDir) {
  const baseUrl = (process.env.GOV_BASE_URL || "").replace(/\/+$/, "");
  const adminToken = process.env.GOV_ADMIN_TOKEN || "";
  if (!baseUrl || !adminToken) {
    console.error("Set GOV_BASE_URL and GOV_ADMIN_TOKEN environment variables first.");
    process.exit(1);
  }
  const emails = {
    mike: argVal(args, "--mike-email"),
    tom: argVal(args, "--tom-email"),
    alec: argVal(args, "--alec-email"),
    karen: argVal(args, "--karen-email"),
    doug: argVal(args, "--doug-email"),
    cindy: argVal(args, "--cindy-email"),
  };
  for (const [k, v] of Object.entries(emails)) {
    if (!v) {
      console.error(`Missing required --${k}-email`);
      process.exit(1);
    }
  }
  const pdfA = readFileSync(resolve(pdfDir, ENV_A_PDF_NAME));
  const pdfB = readFileSync(resolve(pdfDir, ENV_B_PDF_NAME));
  const post = async (path, body) => {
    const res = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(`${path} failed (${res.status}): ${JSON.stringify(data)}`);
    return data;
  };
  const envA = await post("/gov/admin/envelopes", buildEnvelopeAPayload(pdfA, emails));
  const envB = await post("/gov/admin/envelopes", buildEnvelopeBPayload(pdfB, envA.envelope_id, emails));
  console.log("Created DRAFT Envelope A:", envA);
  console.log("Created DRAFT Envelope B:", envB);
  console.log("No emails sent yet. To start signing Step 1 (Mike & Tom), POST /gov/admin/envelopes/" + envA.envelope_id + "/send");
}

const args = process.argv.slice(2);
const pdfDir = argVal(args, "--pdf-dir", DEFAULT_PDF_DIR);
if (args.includes("--dry-run")) {
  runDryRun(pdfDir).catch((err) => {
    console.error(err);
    process.exit(1);
  });
} else if (args.includes("--create")) {
  runCreate(args, pdfDir).catch((err) => {
    console.error(err);
    process.exit(1);
  });
} else {
  console.log("Usage: node scripts/seed-governance.mjs --dry-run | --create --mike-email ...");
}
