CREATE TABLE IF NOT EXISTS strait_trend_samples (
  strait_id TEXT NOT NULL,
  ts_ms INTEGER NOT NULL,
  ts_iso TEXT NOT NULL,
  in_transit INTEGER NOT NULL,
  queue_total INTEGER NOT NULL,
  risk_score INTEGER NOT NULL,
  risk_level TEXT NOT NULL,
  source_url TEXT NOT NULL,
  source_sha256 TEXT NOT NULL,
  observed_at_iso TEXT NOT NULL,
  PRIMARY KEY (strait_id, ts_ms)
);
CREATE INDEX IF NOT EXISTS idx_strait_trend_strait_ts
  ON strait_trend_samples (strait_id, ts_ms ASC);
