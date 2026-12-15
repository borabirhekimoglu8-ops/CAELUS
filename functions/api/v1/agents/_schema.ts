// Exact runtime mirror of db/d1/0005_sea_memory_agents.sql (verified by unit test).
// Runs lazily once per Worker isolate so a fresh D1 database needs no manual migration step.
import type { D1DatabaseLike } from '../../_shared';

export const SEA_MEMORY_SCHEMA_SQL = `-- CAELUS Sea Memory ("Deniz Hafızası") and Agent Network schema (Cloudflare D1: "caelus-db", binding DB).
-- Compatible with 0001_company_ecosystem.sql through 0004_strait_trend_history.sql.

CREATE TABLE IF NOT EXISTS facts (
  id TEXT PRIMARY KEY,
  subject_kind TEXT NOT NULL CHECK (subject_kind IN ('vessel', 'port', 'strait', 'route', 'country', 'company')),
  subject_id TEXT NOT NULL,
  predicate TEXT NOT NULL,
  value_json TEXT NOT NULL,
  unit TEXT,
  source_id TEXT NOT NULL,
  source_url TEXT NOT NULL,
  observed_utc TEXT NOT NULL,
  fetched_utc TEXT NOT NULL,
  ttl_s INTEGER NOT NULL CHECK (ttl_s > 0),
  confidence REAL NOT NULL CHECK (confidence >= 0.0 AND confidence <= 1.0),
  agent_id TEXT NOT NULL,
  evidence_hash TEXT NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS idx_facts_subject_predicate
  ON facts (subject_kind, subject_id, predicate);
CREATE INDEX IF NOT EXISTS idx_facts_observed_utc
  ON facts (observed_utc DESC);
CREATE INDEX IF NOT EXISTS idx_facts_agent_fetched
  ON facts (agent_id, fetched_utc DESC);

CREATE TABLE IF NOT EXISTS agent_runs (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  started_utc TEXT NOT NULL,
  ended_utc TEXT,
  status TEXT NOT NULL CHECK (status IN ('running', 'ok', 'degraded', 'budget_stopped', 'error')),
  items_written INTEGER NOT NULL DEFAULT 0,
  neurons_used INTEGER NOT NULL DEFAULT 0,
  error TEXT
);
CREATE INDEX IF NOT EXISTS idx_agent_runs_agent_started
  ON agent_runs (agent_id, started_utc DESC);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  subject_kind TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_utc TEXT NOT NULL,
  consumed_by TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS idx_events_kind_created
  ON events (kind, created_utc DESC);
CREATE INDEX IF NOT EXISTS idx_events_subject_created
  ON events (subject_kind, subject_id, created_utc DESC);

CREATE TABLE IF NOT EXISTS agent_source_health (
  agent_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  source_url TEXT NOT NULL,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('up', 'degraded', 'down')) DEFAULT 'up',
  last_ok_utc TEXT,
  last_error_utc TEXT,
  last_error TEXT,
  switched_at_utc TEXT,
  PRIMARY KEY (agent_id, source_id)
);
`;

export function seaMemorySchemaStatements(sql: string = SEA_MEMORY_SCHEMA_SQL): string[] {
  return sql
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
}

const initializedSeaMemoryDbs = new WeakSet<D1DatabaseLike>();

export async function ensureSeaMemorySchema(db: D1DatabaseLike | undefined): Promise<void> {
  if (!db || initializedSeaMemoryDbs.has(db)) return;
  const stmts = seaMemorySchemaStatements().map((s) => db.prepare(s));
  await db.batch(stmts);
  initializedSeaMemoryDbs.add(db);
}
