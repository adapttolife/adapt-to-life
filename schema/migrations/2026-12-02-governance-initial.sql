-- Adapt To Life NFP — Corporate Governance E-Signature Database (atl-governance).
-- Completely isolated from public photo waivers (atl-waivers).
-- Permanent retention: governance PDFs, signature images, and audit logs are
-- write-once / append-only and NEVER purged.

CREATE TABLE IF NOT EXISTS gov_envelopes (
  id                         TEXT PRIMARY KEY,
  title                      TEXT NOT NULL,
  status                     TEXT NOT NULL DEFAULT 'draft', -- draft | sent | in_progress | finalizing | completed | voided
  source_key                 TEXT NOT NULL,
  source_sha256              TEXT NOT NULL,
  source_pages               INTEGER NOT NULL,
  field_map_json             TEXT NOT NULL,
  field_map_sha256           TEXT NOT NULL,
  depends_on_envelope_id     TEXT,
  gate                       TEXT,                          -- NULL | 'after_part_b' | 'after_transition'
  records_email              TEXT NOT NULL,
  president_email            TEXT NOT NULL DEFAULT '',
  secretary_email            TEXT NOT NULL DEFAULT '',
  notify_on_transition_json  TEXT NOT NULL DEFAULT '[]',
  legal_authority_line       TEXT NOT NULL DEFAULT '',
  prepared_by                TEXT NOT NULL DEFAULT '',
  operator_label             TEXT NOT NULL DEFAULT 'Adapt To Life NFP',
  code_version               TEXT NOT NULL DEFAULT '',
  part_a_effective_at        TEXT,
  part_b_effective_at        TEXT,
  transition_time            TEXT,
  finalizing_started_at      TEXT,
  executed_key               TEXT,
  executed_sha256            TEXT,
  manifest_json              TEXT,
  manifest_sig               TEXT,
  manifest_pub_fp            TEXT,
  manifest_pub_jwk           TEXT,
  drive_file_id              TEXT,
  drive_link                 TEXT,
  drive_status               TEXT NOT NULL DEFAULT 'pending', -- pending | uploading | done | failed
  drive_attempts             INTEGER NOT NULL DEFAULT 0,
  drive_last_attempt_at      TEXT,
  drive_done_at              TEXT,
  drive_error                TEXT,
  created_at                 TEXT NOT NULL,
  completed_at               TEXT
);
CREATE INDEX IF NOT EXISTS idx_gov_envelopes_status ON gov_envelopes(status, created_at);
CREATE INDEX IF NOT EXISTS idx_gov_envelopes_sha ON gov_envelopes(executed_sha256);
CREATE INDEX IF NOT EXISTS idx_gov_envelopes_src_sha ON gov_envelopes(source_sha256);

CREATE TRIGGER IF NOT EXISTS gov_envelopes_no_delete
BEFORE DELETE ON gov_envelopes
BEGIN
  SELECT RAISE(ABORT, 'gov_envelopes cannot be deleted');
END;

CREATE TABLE IF NOT EXISTS gov_signers (
  id                   TEXT PRIMARY KEY,
  envelope_id          TEXT NOT NULL REFERENCES gov_envelopes(id),
  role_key             TEXT NOT NULL,
  person_name          TEXT NOT NULL,
  email                TEXT NOT NULL,
  capacity_label       TEXT NOT NULL,
  signing_summary      TEXT NOT NULL DEFAULT '',
  step                 INTEGER NOT NULL DEFAULT 1,
  status               TEXT NOT NULL DEFAULT 'waiting', -- waiting | invited | verified | signed | declined
  token_hash           TEXT,
  token_expires_at     TEXT,
  invited_at           TEXT,
  verified_at          TEXT,
  viewed_at            TEXT,
  pages_viewed         INTEGER NOT NULL DEFAULT 0,
  consent_at           TEXT,
  consent_text         TEXT,
  fields_json          TEXT,
  fields_sha256        TEXT,
  sig_key              TEXT,
  sig_sha256           TEXT,
  signature_type       TEXT,                            -- drawn | typed
  typed_signature_text TEXT,
  counterpart_key      TEXT,
  counterpart_sha256   TEXT,
  signed_at            TEXT,
  delivered_at         TEXT,
  delivery_provider_id TEXT,
  ip                   TEXT,
  user_agent           TEXT,
  country              TEXT,
  region               TEXT,
  city                 TEXT,
  UNIQUE(envelope_id, role_key)
);
CREATE INDEX IF NOT EXISTS idx_gov_signers_env ON gov_signers(envelope_id, step);
CREATE INDEX IF NOT EXISTS idx_gov_signers_tok ON gov_signers(token_hash);
CREATE INDEX IF NOT EXISTS idx_gov_signers_cp_sha ON gov_signers(counterpart_sha256);

CREATE TRIGGER IF NOT EXISTS gov_signers_no_delete
BEFORE DELETE ON gov_signers
BEGIN
  SELECT RAISE(ABORT, 'gov_signers cannot be deleted');
END;

CREATE TABLE IF NOT EXISTS gov_codes (
  id          TEXT PRIMARY KEY,
  signer_id   TEXT NOT NULL REFERENCES gov_signers(id),
  code_hmac   TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0,
  consumed_at TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gov_codes_signer ON gov_codes(signer_id, created_at);

CREATE TABLE IF NOT EXISTS gov_sessions (
  id_hash    TEXT PRIMARY KEY,
  signer_id  TEXT NOT NULL REFERENCES gov_signers(id),
  expires_at TEXT NOT NULL,
  ip         TEXT,
  user_agent TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gov_sessions_signer ON gov_sessions(signer_id);

-- Append-only, hash-chained tamper-evident audit log.
-- UNIQUE(envelope_id, prev_hash) guarantees concurrent writes can NEVER fork the chain.
CREATE TABLE IF NOT EXISTS gov_events (
  seq         INTEGER PRIMARY KEY AUTOINCREMENT,
  envelope_id TEXT NOT NULL REFERENCES gov_envelopes(id),
  signer_id   TEXT,
  type        TEXT NOT NULL,
  at          TEXT NOT NULL,
  ip          TEXT,
  user_agent  TEXT,
  data_json   TEXT NOT NULL,
  prev_hash   TEXT NOT NULL,
  hash        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gov_events_env ON gov_events(envelope_id, seq);
CREATE UNIQUE INDEX IF NOT EXISTS uq_gov_events_chain ON gov_events(envelope_id, prev_hash);

CREATE TRIGGER IF NOT EXISTS gov_events_no_update
BEFORE UPDATE ON gov_events
BEGIN
  SELECT RAISE(ABORT, 'gov_events is append-only');
END;

CREATE TRIGGER IF NOT EXISTS gov_events_no_delete
BEFORE DELETE ON gov_events
BEGIN
  SELECT RAISE(ABORT, 'gov_events is append-only');
END;

-- Permanent write-once chunked blob store (used when GOV_R2 is not bound; each
-- chunk is <= 512 KB, well beneath D1's 2 MB row cap). Content-addressed keys.
CREATE TABLE IF NOT EXISTS gov_blobs (
  blob_key     TEXT NOT NULL,
  chunk_index  INTEGER NOT NULL,
  total_chunks INTEGER NOT NULL,
  byte_length  INTEGER NOT NULL,
  sha256       TEXT NOT NULL,
  data         BLOB NOT NULL,
  created_at   TEXT NOT NULL,
  PRIMARY KEY (blob_key, chunk_index)
);

CREATE TRIGGER IF NOT EXISTS gov_blobs_no_update
BEFORE UPDATE ON gov_blobs
BEGIN
  SELECT RAISE(ABORT, 'gov_blobs is write-once');
END;

CREATE TRIGGER IF NOT EXISTS gov_blobs_no_delete
BEFORE DELETE ON gov_blobs
BEGIN
  SELECT RAISE(ABORT, 'gov_blobs is write-once');
END;

-- Tracked delivery ledger for every governance email (invites, OTPs, signed
-- counterparts, records deliveries, executed packets, transition notices).
-- Invite & OTP bodies are scrubbed to '[redacted after send]' immediately after delivery.
CREATE TABLE IF NOT EXISTS gov_email_outbox (
  id               TEXT PRIMARY KEY,
  envelope_id      TEXT NOT NULL REFERENCES gov_envelopes(id),
  signer_id        TEXT,
  kind             TEXT NOT NULL, -- invite | code | counterpart | records_delivery | executed | transition_notice
  to_email         TEXT NOT NULL,
  reply_to_email   TEXT NOT NULL DEFAULT '',
  subject          TEXT NOT NULL,
  text_body        TEXT NOT NULL,
  html_body        TEXT NOT NULL,
  attachment_key   TEXT,
  attachment_name  TEXT,
  extra_files_json TEXT,
  status           TEXT NOT NULL DEFAULT 'pending', -- pending | running | sent | failed
  attempts         INTEGER NOT NULL DEFAULT 0,
  claimed_at       TEXT,
  last_error       TEXT,
  provider_id      TEXT,
  next_attempt_at  TEXT,
  created_at       TEXT NOT NULL,
  sent_at          TEXT
);
CREATE INDEX IF NOT EXISTS idx_gov_email_pending ON gov_email_outbox(status, next_attempt_at);
CREATE INDEX IF NOT EXISTS idx_gov_email_env ON gov_email_outbox(envelope_id, kind);
