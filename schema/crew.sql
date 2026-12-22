-- Adapt To Life athlete portal (adapttolife.org/crew): its own database,
-- atl-crew, so the crew's email addresses sit apart from every other table.
-- The full schema for a fresh database; a live one is upgraded by the files in
-- migrations/. scripts/check-d1-schema.mjs compares the two. How it works:
-- docs/CREW-PORTAL.md.

-- One row per person. Set active = 0 to remove someone: every request checks it.
CREATE TABLE IF NOT EXISTS crew_members (
  id          TEXT PRIMARY KEY,
  slug        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  lane        TEXT NOT NULL DEFAULT 'crew',   -- which page they see; only 'crew' exists
  ig_account  TEXT CHECK (ig_account IN ('public', 'private')), -- NULL: not known
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL
);

-- A person can sign in with any address we hold for them. Stored lowercase.
CREATE TABLE IF NOT EXISTS crew_emails (
  email      TEXT PRIMARY KEY,
  member_id  TEXT NOT NULL REFERENCES crew_members(id)
);
CREATE INDEX IF NOT EXISTS crew_emails_member ON crew_emails(member_id);

-- A signed-in phone. Only the hash of the cookie is kept.
CREATE TABLE IF NOT EXISTS crew_sessions (
  token_hash  TEXT PRIMARY KEY,
  member_id   TEXT NOT NULL REFERENCES crew_members(id),
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS crew_sessions_expiry ON crew_sessions(expires_at);

-- What the page shows. kind 'pack' is a video to post; 'update' is one line
-- under Coming up. Shown from live_at until ends_at.
CREATE TABLE IF NOT EXISTS crew_posts (
  id            TEXT PRIMARY KEY,
  lane          TEXT NOT NULL DEFAULT 'crew',
  kind          TEXT NOT NULL CHECK (kind IN ('pack', 'update')),
  title         TEXT NOT NULL,
  body          TEXT,               -- update: the sentence
  link          TEXT,               -- update: where "how you can help" goes
  link_label    TEXT,
  video_slug    TEXT,               -- pack: the file on videos.adapttolife.org
  video_bytes   INTEGER,
  caption       TEXT,               -- pack: the caption everyone gets
  captions_json TEXT,               -- pack: {"<member slug>": "their own caption"}
  location_tip  TEXT,               -- pack: the place to add
  live_at       TEXT NOT NULL,
  ends_at       TEXT,
  active        INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS crew_posts_live ON crew_posts(lane, active, live_at);

-- Sign-ins, misses and taps, for the hourly limits and "who has posted".
-- network is a salted hash, never an IP address. Rows go after 30 days.
CREATE TABLE IF NOT EXISTS crew_events (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL,        -- miss | signin | video | cover | caption | upload
  member_id   TEXT,
  post_id     TEXT,
  network     TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS crew_events_recent ON crew_events(kind, created_at);

-- One alert email per reason per hour: the key is claimed before sending.
CREATE TABLE IF NOT EXISTS crew_alerts (
  key         TEXT PRIMARY KEY,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS crew_settings (
  key    TEXT PRIMARY KEY,
  value  TEXT NOT NULL
);
INSERT OR IGNORE INTO crew_settings (key, value) VALUES ('network_salt', lower(hex(randomblob(32))));
