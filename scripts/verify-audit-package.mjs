#!/usr/bin/env node
// Standalone Offline Audit Package Verifier for Adapt To Life NFP.
// Zero external dependencies (requires Node.js 18+ built-in fs, path, and Web Crypto).
//
// Usage:
//   node 07_verify_offline.mjs [path-to-audit-package-folder] [--expect-fp <64-hex-pubkey-sha256>]
//
// Verifies completely offline (no internet connection or server needed):
//   1. Ed25519 public key fingerprint matches --expect-fp (when supplied) AND manifest_pub_fp.
//   2. Ed25519 cryptographic signature over exact canonical manifest_json is valid.
//   3. 01_Executed_Document_With_Audit_Certificate.pdf SHA-256 matches signed manifest.
//   4. 02_Original_Untouched_Source.pdf SHA-256 matches signed manifest.
//   5. Every 05_Counterpart_*.pdf SHA-256 matches the signed manifest signer record.
//   6. Append-only SHA-256 event hash chain is intact from genesis through manifest head.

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
    console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? " (" + detail + ")" : ""}`);
  };

  const manifestPath = resolve(dir, "03_Signed_Audit_Manifest.json");
  const pubKeyPath = resolve(dir, "04_Ed25519_Public_Key.jwk.json");
  const execPdfPath = resolve(dir, "01_Executed_Document_With_Audit_Certificate.pdf");
  const srcPdfPath = resolve(dir, "02_Original_Untouched_Source.pdf");

  if (!existsSync(manifestPath)) {
    console.error(`FAIL  Missing 03_Signed_Audit_Manifest.json in ${dir}`);
    process.exit(1);
  }
  if (!existsSync(pubKeyPath)) {
    console.error(`FAIL  Missing 04_Ed25519_Public_Key.jwk.json in ${dir}`);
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
      computedPubFp === expectFp ? "pinned key match" : `expected ${expectFp}, got ${computedPubFp}`,
    );
  }

  // Verify Ed25519 cryptographic signature over exact canonical manifest_json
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
    const cpName = `05_Counterpart_Step${s.step}_${safeRoleFilePart(s.role_key)}.pdf`;
    const cpPath = resolve(dir, cpName);
    if (!existsSync(cpPath)) {
      record(false, `Counterpart PDF exists for ${s.person_name} (${cpName})`);
      continue;
    }
    const cpSha = sha256Hex(readFileSync(cpPath));
    record(
      cpSha === s.counterpart_sha256,
      `Counterpart PDF SHA-256 for ${s.person_name} (${s.capacity_label})`,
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
    chainOk ? `${events.length} verified events` : `broken at seq ${brokenSeq}`,
  );

  const failed = checks.filter((c) => !c.ok);
  console.log("");
  if (failed.length === 0) {
    console.log(`VERIFIED: All ${checks.length} cryptographic integrity checks passed for "${manifest.title}".`);
    console.log(`Envelope ID:             ${manifest.envelope_id}`);
    console.log(`Completed:               ${manifest.completed_at}`);
    if (manifest.transition_time) console.log(`Transition Time:         ${manifest.transition_time}`);
    console.log(`Ed25519 Key Fingerprint: ${computedPubFp}`);
    if (!expectFp) {
      console.log("");
      console.log("IMPORTANT AUDITOR CHECK: Confirm the 64-character Ed25519 Key Fingerprint above matches");
      console.log("https://adapttolife.org/gov/pubkey.json or a signer's independent completion email");
      console.log("(or re-run with --expect-fp <fingerprint> to enforce that match automatically).");
    }
    process.exit(0);
  } else {
    console.error(`FAILED: ${failed.length} of ${checks.length} checks failed. Do not rely on this copy without investigation.`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Verification error:", err?.message || err);
  process.exit(1);
});
