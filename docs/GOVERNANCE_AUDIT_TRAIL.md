# Corporate Governance E-Signature Audit Trail & Compliance Standard

This document explains how Adapt To Life NFP (an Illinois 501(c)(3) not-for-profit corporation, EIN 41-3213344) creates, stores, archives, and proves the authenticity of electronically signed corporate governance records when audited by the IRS, the Illinois Attorney General, a CPA, a bank, or legal counsel.

## 1. Statutory Legal Framework

Adapt To Life NFP's governance signing infrastructure is designed around three governing statutes:

1. **Federal ESIGN Act (15 U.S.C. 7001 et seq.):** Electronic signatures and records carry full legal effect when signers affirmatively consent to electronic transactions, demonstrate clear intent to sign, and have their signatures logically associated with an accurately retained record.
2. **Illinois Uniform Electronic Transactions Act (815 ILCS 333):**
   - **815 ILCS 333/5 & 333/7 (Consent & Enforceability):** Every signer must review all pages of the frozen PDF before the consent checkboxes unlock, then explicitly check both the electronic record consent and the intent to sign statement.
   - **815 ILCS 333/9 (Attribution):** Every signer accesses a unique 64-character random invite link, passes single-use 6-digit email OTP verification, and signs inside a short-lived `HttpOnly; SameSite=Strict` session while their IP address, user agent, pages viewed, and timestamps are recorded.
   - **815 ILCS 333/12 (Retention & Accuracy):** Executed records remain permanently accessible and tamper-evident with the original untouched PDF embedded inside the final PDF and archived alongside it.
3. **Illinois General Not For Profit Corporation Act (805 ILCS 105):**
   - **805 ILCS 105/108.45 (Board Unanimous Written Consent) & 107.10 (Member Action):** Supports sequential counterpart execution, exact delivery timestamps to corporate officers (President and Secretary), and filing with corporate minutes.
   - **805 ILCS 105/108.10(g) (Director Resignations):** Computes and anchors conditional effective times (such as the Transition Time) only after verified mail-provider acceptance of every prerequisite delivery.

## 2. Three Independent Storage & Corroboration Layers

Self-hosted signing records are strongest under audit when they do not rely solely on a single internal database. Every completed governance envelope is preserved across three independent layers:

1. **Write-Once Cryptographic Ledger (Cloudflare D1 `atl-governance`):**
   - Append-only `gov_events` audit log where every event's SHA-256 hash chains directly to the previous event's hash (`prev_hash`). SQLite triggers prevent updates or deletions on write-once blobs and audit events.
   - Canonical JSON execution manifest signed with Adapt To Life NFP's dedicated **Ed25519** signing key (`GOV_ED25519_PRIVATE`).
2. **Google Shared Drive Audit Defense Folder (`Adapt To Life Corporate Governance`):**
   - Upon completion, the system automatically creates a dedicated folder named `YYYY-MM-DD <Document Title> (Audit Package <shortId>)` inside the team's Shared Drive (`Adapt To Life Corporate Governance`, accessible to both `alec@alecability.com` and `hello@adapttolife.org`) and uploads all seven audit artifacts listed in Section 3.
3. **Independent Third-Party Email Inboxes (via Resend):**
   - Every invite, 6-digit OTP, individual signed Counterpart PDF, corporate records delivery, and final Executed Packet is transmitted through Resend (an external email service provider), with every external provider message ID logged in the audit trail.
   - Signers receive their Counterpart PDF, SHA-256 fingerprint, and a plain-English reply confirmation line in their own external email accounts (such as Gmail), creating independent DKIM-signed third-party corroboration outside Adapt To Life's servers.

## 3. Contents of Every Google Drive Audit Defense Folder

When an auditor, bank, or attorney requests proof of execution, share the envelope's folder from Google Shared Drive (`Adapt To Life Corporate Governance`) or download the files from the Document Vault at `https://adapttolife.org/gov/vault`:

| File | Purpose |
| :--- | :--- |
| `01_Executed_Document_With_Audit_Certificate.pdf` | The fully executed PDF bearing every signature, disclosure answer, Central Time date stamp, embedded `original-frozen-source.pdf` attachment, and appended multi-page Forensic Audit Certificate. |
| `02_Original_Untouched_Source.pdf` | Standalone byte-exact frozen source PDF as it existed before any signer touched it. |
| `03_Signed_Audit_Manifest.json` | Complete machine-readable audit bundle containing the canonical signed manifest, Ed25519 signature, every signer's authentication and delivery record, Resend email receipts, and the full SHA-256 hash-chained `gov_events` log. |
| `04_Ed25519_Public_Key.jwk.json` | Adapt To Life NFP's pinned Ed25519 public verification key (matches `/gov/pubkey.json`). |
| `05_Counterpart_Step<N>_<role_key>.pdf` | Individual timestamped Counterpart PDF generated for each signer at the moment they signed. |
| `06_AUDIT_TRAIL_REPORT.txt` | Human-readable legal and technical audit summary with all SHA-256 hashes, timestamps (Central Time and UTC), attribution logs, and verification instructions. |
| `07_verify_offline.mjs` | Zero-dependency standalone Node.js script that mathematically verifies every file hash, the append-only event hash chain, and the Ed25519 signature completely offline. |

## 4. Document Vault & Public Verification

- **Internal Document Vault (PandaDoc-style view):** `https://adapttolife.org/gov/vault` (protected by `GOV_ADMIN_TOKEN`). Lists all draft, in-progress, and completed governance envelopes, live signer progress, direct links into each envelope's Google Drive Audit Defense Folder, one-click downloads of every audit artifact, and on-demand Google Drive sync.
- **Public Integrity Verifier (Zero PII):** `https://adapttolife.org/gov/verify`. Any auditor, bank, or third party can drag and drop a PDF (hashed locally in their browser without uploading the document) or paste a SHA-256 digest to confirm authenticity, completion time, Transition Time, and intact audit chain without exposing any private signer data.

## 5. Offline Verification Procedure (Works Permanently Without Our Servers)

To verify any archived Audit Defense Folder completely offline (requires Node.js 18 or newer, zero npm installs), first obtain Adapt To Life NFP's official 64-character Ed25519 public key fingerprint from `https://adapttolife.org/gov/pubkey.json` or from any signer's independent completion email, then pass it via `--expect-fp`:

```sh
cd "<downloaded Audit Package folder>"
node 07_verify_offline.mjs --expect-fp <64-character-ed25519-pubkey-fingerprint>
```

You can also run the repo copy against any downloaded folder:

```sh
node scripts/verify-audit-package.mjs "/path/to/Audit Package folder" --expect-fp <64-character-ed25519-pubkey-fingerprint>
```

Without `--expect-fp`, the script verifies internal consistency of the folder and prints the full 64-character Ed25519 public key fingerprint so the auditor can compare it manually against `/gov/pubkey.json` or an independent completion email. Supplying `--expect-fp` enforces that match automatically so a forged folder signed with a rogue key is rejected.

The script exits `0` only if all of the following hold simultaneously:
1. The pinned Ed25519 public key matches both `manifest_pub_fp` and `--expect-fp` (when supplied).
2. The Ed25519 signature over the exact canonical `manifest_json` is cryptographically valid.
3. `01_Executed_Document_With_Audit_Certificate.pdf` matches `executed_sha256` inside the signed `manifest_json`.
4. `02_Original_Untouched_Source.pdf` matches `source_sha256` inside the signed `manifest_json`.
5. Every `05_Counterpart_*.pdf` matches its signer's `counterpart_sha256` inside the signed `manifest_json`.
6. Every event in the append-only `gov_events` chain verifies sequentially from genesis (`0000...`) with zero gaps or tampering and anchors cleanly to `manifest.event_chain_head`.

Note on `03_Signed_Audit_Manifest.json` scope: the cryptographic Ed25519 signature directly covers the canonical `manifest_json` string (which binds all PDF SHA-256 digests, signer records, delivery timestamps, Transition Time, and `event_chain_head`). Top-level convenience arrays in the JSON wrapper (`signers`, `email_delivery_receipts`, and any post-finalization events such as `envelope.archived_drive`) are included for auditor inspection and cross-reference against external Resend logs.
