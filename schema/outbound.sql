-- atl-waivers: clicks from our pages to a partner's site (src/outbound.js).
-- One row per click. Nothing about the visitor is stored. `link` is the link's
-- data-out name (per4max-chair-hero), `page` is the path it was clicked on.
-- Read it with `cfrun npm run traffic`.
CREATE TABLE IF NOT EXISTS outbound_clicks (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  link       TEXT NOT NULL,
  page       TEXT NOT NULL,
  clicked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS outbound_clicks_at ON outbound_clicks (clicked_at);
