-- Additive migration: opted-in donor follow-up queue (Resend contact sync,
-- Day-14 impact proof, Day-45 monthly invite). Compatible with live main and
-- staging at once; apply with:
--   cfrun npx wrangler d1 execute atl-waivers --remote --file schema/migrations/2026-12-05-donor-followups.sql
CREATE TABLE IF NOT EXISTS donor_followups (
  transaction_id     TEXT NOT NULL,
  step               TEXT NOT NULL CHECK (step IN ('resend_sync','day14_impact','day45_monthly')),
  email              TEXT NOT NULL,
  due_at             TEXT NOT NULL,
  status             TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sending','retry','sent','skipped','failed')),
  attempt_count      INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  first_attempted_at TEXT,
  attempted_at       TEXT,
  sent_at            TEXT,
  next_attempt_at    TEXT,
  last_error         TEXT,
  lease_token        TEXT,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL,
  PRIMARY KEY (transaction_id, step)
);
CREATE INDEX IF NOT EXISTS donor_followups_due
  ON donor_followups (status, due_at, next_attempt_at);
