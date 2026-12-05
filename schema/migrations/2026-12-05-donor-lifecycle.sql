-- Additive migration: full gift lifecycle (refunds, plan state, sponsor tier
-- attribution, and monthly supporter milestone touches). Safe for live main and
-- staging at once; apply with:
--   cfrun npx wrangler d1 execute atl-waivers --remote --file schema/migrations/2026-12-05-donor-lifecycle.sql
ALTER TABLE donor_gifts ADD COLUMN status TEXT NOT NULL DEFAULT 'succeeded' CHECK (status IN ('succeeded','refunded','disputed'));
ALTER TABLE donor_gifts ADD COLUMN plan_id TEXT;
ALTER TABLE donor_gifts ADD COLUMN sponsor_tier TEXT;

CREATE TABLE IF NOT EXISTS donor_refunds (
  refund_id      TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL,
  amount         REAL NOT NULL DEFAULT 0,
  refunded_at    TEXT NOT NULL,
  created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS donor_refunds_tx ON donor_refunds (transaction_id);

CREATE TABLE IF NOT EXISTS donor_plans (
  plan_id        TEXT PRIMARY KEY,
  contact_id     TEXT,
  email          TEXT NOT NULL,
  first_name     TEXT,
  last_name      TEXT,
  amount         REAL NOT NULL DEFAULT 0,
  frequency      TEXT NOT NULL DEFAULT 'monthly',
  status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','canceled','failed')),
  started_at     TEXT,
  canceled_at    TEXT,
  last_failed_at TEXT,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS donor_plans_email_status ON donor_plans (email, status);

CREATE TABLE IF NOT EXISTS donor_plan_touches (
  plan_id            TEXT NOT NULL,
  step               TEXT NOT NULL CHECK (step IN ('month1_impact','month6_stepup','month12_anniversary','plan_canceled_thanks')),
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
  PRIMARY KEY (plan_id, step)
);
CREATE INDEX IF NOT EXISTS donor_plan_touches_due
  ON donor_plan_touches (status, due_at, next_attempt_at);
