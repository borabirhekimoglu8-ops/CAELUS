-- Prompt 26.1: CAELUS AIS history store (Cloudflare D1: "caelus-db", binding DB).
-- Keeps observed AIS track points (8-day retention), derived port calls (400-day retention),
-- and per-source daily coverage / write-budget counters (35,000 writes/day cap).

CREATE TABLE IF NOT EXISTS ais_track_points (
  mmsi TEXT NOT NULL,
  bucket_utc TEXT NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  sog_kn REAL,
  cog_deg REAL,
  nav_status INTEGER,
  source TEXT NOT NULL,
  observed_utc TEXT NOT NULL,
  PRIMARY KEY (mmsi, bucket_utc)
);
CREATE INDEX IF NOT EXISTS idx_ais_track_bucket ON ais_track_points (bucket_utc);

CREATE TABLE IF NOT EXISTS ais_port_calls (
  mmsi TEXT NOT NULL,
  imo TEXT,
  ship_type INTEGER,
  unlocode TEXT NOT NULL,
  arrived_utc TEXT NOT NULL,
  departed_utc TEXT,
  source TEXT NOT NULL,
  PRIMARY KEY (mmsi, unlocode, arrived_utc)
);
CREATE INDEX IF NOT EXISTS idx_ais_calls_port ON ais_port_calls (unlocode, arrived_utc);

CREATE TABLE IF NOT EXISTS ais_history_coverage (
  source TEXT NOT NULL,
  day_utc TEXT NOT NULL,
  points INTEGER NOT NULL,
  ships INTEGER NOT NULL,
  PRIMARY KEY (source, day_utc)
);
