-- Prompt 27 (Part A.3): per-user saved filters across screens (max 20 per user enforced in Worker).
CREATE TABLE IF NOT EXISTS saved_filters (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  screen TEXT NOT NULL,
  name TEXT NOT NULL,
  query_json TEXT NOT NULL,
  created_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_saved_filters_user_screen
  ON saved_filters (user_id, screen, created_utc DESC);
