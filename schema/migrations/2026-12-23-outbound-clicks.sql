-- Additive migration: the partner click counter behind /per4max
-- (schema/outbound.sql, src/outbound.js). A new table, so it works with the
-- live main and staging at once. Apply it to staging first, then production
-- before the release:
--   cfrun npx wrangler d1 execute atl-waivers-staging --env staging --remote --file schema/migrations/2026-12-23-outbound-clicks.sql
--   cfrun npx wrangler d1 execute atl-waivers --remote --file schema/migrations/2026-12-23-outbound-clicks.sql
CREATE TABLE IF NOT EXISTS outbound_clicks (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  link       TEXT NOT NULL,
  page       TEXT NOT NULL,
  clicked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS outbound_clicks_at ON outbound_clicks (clicked_at);
