-- Givebutter donor journey ledger. Apply with:
--   cfrun npx wrangler d1 execute atl-waivers --remote --file schema/donor_gifts.sql
--
-- Givebutter remains the money system of record. This table owns only ATL's
-- communication state and the consent signal Givebutter supplied.
CREATE TABLE IF NOT EXISTS donor_gifts (
  transaction_id       TEXT PRIMARY KEY,
  contact_id           TEXT,
  first_name           TEXT,
  last_name            TEXT,
  email                TEXT,
  amount               REAL NOT NULL,
  donated              REAL NOT NULL,
  campaign_id           TEXT,
  campaign_title        TEXT,
  communication_opt_in INTEGER NOT NULL DEFAULT 0 CHECK (communication_opt_in IN (0,1)),
  recurring             INTEGER NOT NULL DEFAULT 0 CHECK (recurring IN (0,1)),
  transacted_at         TEXT NOT NULL,
  email_status          TEXT NOT NULL CHECK (email_status IN ('pending','sending','retry','sent','failed','no_email')),
  attempt_count         INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  email_attempted_at    TEXT,
  email_sent_at         TEXT,
  next_attempt_at       TEXT,
  last_error            TEXT,
  lease_token           TEXT,
  -- When the first send began; never reset. No attempt is made or scheduled
  -- 23 hours after it (src/mail-window.js). NULL on a row attempted before the
  -- Resend move: that one is reviewed, never resent automatically.
  -- Live: schema/migrations/2026-11-24-donor-gifts-first-attempt.sql.
  first_attempted_at    TEXT,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL,
  -- Lifecycle & attribution columns added 2026-12-05
  -- (schema/migrations/2026-12-05-donor-lifecycle.sql).
  status                TEXT NOT NULL DEFAULT 'succeeded' CHECK (status IN ('succeeded','refunded','disputed')),
  plan_id               TEXT,
  sponsor_tier          TEXT
);
CREATE INDEX IF NOT EXISTS donor_gifts_email ON donor_gifts (email, transacted_at);
CREATE INDEX IF NOT EXISTS donor_gifts_opt_in ON donor_gifts (communication_opt_in, transacted_at);
CREATE INDEX IF NOT EXISTS donor_gifts_email_queue
  ON donor_gifts (email_status, next_attempt_at, email_attempted_at);

-- Opted-in donor retention steps (Resend contact/Topic sync, Day-14 no-ask
-- impact proof, Day-45 gentle monthly invite for one-time donors). Strictly
-- populated only when communication_opt_in = 1.
-- Live migration: schema/migrations/2026-12-05-donor-followups.sql.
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

-- Givebutter refund ledger: captures refund.created even if it arrives out of
-- order before transaction.succeeded.
-- Live migration: schema/migrations/2026-12-05-donor-lifecycle.sql.
CREATE TABLE IF NOT EXISTS donor_refunds (
  refund_id      TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL,
  amount         REAL NOT NULL DEFAULT 0,
  refunded_at    TEXT NOT NULL,
  created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS donor_refunds_tx ON donor_refunds (transaction_id);

-- Givebutter recurring plan state mirror (plan.created / updated / paused /
-- resumed / canceled / failed). Givebutter remains the billing system of record.
-- Live migration: schema/migrations/2026-12-05-donor-lifecycle.sql.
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

-- Opted-in monthly plan lifecycle touches (Month 1 impact, Month 6 gentle
-- step-up, Month 12 anniversary, and warm canceled goodbye).
-- Live migration: schema/migrations/2026-12-05-donor-lifecycle.sql.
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
