// Exact runtime mirror of db/d1/0006_caelus_ais_network.sql (verified by unit test).
// Runs lazily once per Worker isolate so fresh or live D1 databases apply cleanly.
import type { D1DatabaseLike } from '../../_shared';

export const CAELUS_NETWORK_SCHEMA_SQL = `-- CAELUS Ağı (Global Volunteer & Ship AIS Receiver Network) schema (Cloudflare D1: "caelus-db", binding DB).
-- Compatible with 0001_company_ecosystem.sql through 0005_sea_memory_agents.sql.

CREATE TABLE IF NOT EXISTS network_stations (
  id TEXT PRIMARY KEY,
  pubkey_hex TEXT NOT NULL UNIQUE,
  company_id TEXT,
  label TEXT,
  station_kind TEXT NOT NULL CHECK (station_kind IN ('shore', 'ship', 'desktop')) DEFAULT 'shore',
  lat_rounded REAL,
  lon_rounded REAL,
  exact_lat REAL,
  exact_lon REAL,
  location_opt_in INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('active', 'quarantined')) DEFAULT 'active',
  quarantine_reason TEXT,
  implausible_streak INTEGER NOT NULL DEFAULT 0,
  total_messages INTEGER NOT NULL DEFAULT 0,
  total_dropped INTEGER NOT NULL DEFAULT 0,
  max_range_nm REAL NOT NULL DEFAULT 0,
  pro_unlocked INTEGER NOT NULL DEFAULT 0,
  pro_evaluated_utc TEXT,
  last_batch_seq INTEGER NOT NULL DEFAULT 0,
  created_utc TEXT NOT NULL,
  last_seen_utc TEXT
);
CREATE INDEX IF NOT EXISTS idx_network_stations_company
  ON network_stations (company_id);
CREATE INDEX IF NOT EXISTS idx_network_stations_status_seen
  ON network_stations (status, last_seen_utc DESC);

CREATE TABLE IF NOT EXISTS network_replay_nonces (
  station_id TEXT NOT NULL,
  nonce_hash TEXT NOT NULL,
  received_utc TEXT NOT NULL,
  PRIMARY KEY (station_id, nonce_hash)
);
CREATE INDEX IF NOT EXISTS idx_network_replay_received
  ON network_replay_nonces (received_utc DESC);

CREATE TABLE IF NOT EXISTS network_vessel_positions (
  mmsi TEXT PRIMARY KEY,
  imo TEXT,
  name TEXT,
  call_sign TEXT,
  ship_type INTEGER,
  nav_status INTEGER,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  sog_kn REAL,
  cog_deg REAL,
  heading_deg REAL,
  draught_m REAL,
  destination TEXT,
  eta TEXT,
  length_m REAL,
  beam_m REAL,
  station_id TEXT NOT NULL,
  minute_bucket INTEGER NOT NULL,
  reported_utc TEXT NOT NULL,
  received_utc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_network_vessels_lat_lon
  ON network_vessel_positions (lat, lon);
CREATE INDEX IF NOT EXISTS idx_network_vessels_reported
  ON network_vessel_positions (reported_utc DESC);

CREATE TABLE IF NOT EXISTS network_station_hourly (
  station_id TEXT NOT NULL,
  hour_bucket TEXT NOT NULL,
  messages_ok INTEGER NOT NULL DEFAULT 0,
  messages_dropped INTEGER NOT NULL DEFAULT 0,
  unique_mmsis_json TEXT NOT NULL DEFAULT '[]',
  max_range_nm REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (station_id, hour_bucket)
);
CREATE INDEX IF NOT EXISTS idx_network_hourly_station_bucket
  ON network_station_hourly (station_id, hour_bucket DESC);
`;

export function caelusNetworkSchemaStatements(sql: string = CAELUS_NETWORK_SCHEMA_SQL): string[] {
  return sql
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
}

const initializedNetworkDbs = new WeakSet<D1DatabaseLike>();

export async function ensureCaelusNetworkSchema(db: D1DatabaseLike | undefined): Promise<void> {
  if (!db || initializedNetworkDbs.has(db)) return;
  const stmts = caelusNetworkSchemaStatements().map((s) => db.prepare(s));
  await db.batch(stmts);
  initializedNetworkDbs.add(db);
}
