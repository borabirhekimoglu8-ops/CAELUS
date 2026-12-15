// Exact runtime mirror of db/d1/0002_port_entities_evidence.sql (verified by unit test).
// Runs lazily once per Worker isolate so a fresh D1 database needs no manual migration.
import type { D1DatabaseLike } from '../../_shared';

export const ENTITIES_EVIDENCE_SCHEMA_SQL = `-- CAELUS port entity evidence chain (Cloudflare D1: database "caelus-db", binding DB).
-- Stores verified/unverified port entities, independent source evidence items,
-- DNS/meta profile claims, port-call-gated ratings, and human-approved line-up extractors.
-- Compatible with 0001_company_ecosystem.sql and future migrations.

CREATE TABLE IF NOT EXISTS entities (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('agent', 'authority', 'operator', 'tug', 'pilot', 'terminal', 'chandler')),
  name TEXT NOT NULL,
  country TEXT NOT NULL,
  unlocode TEXT,
  website TEXT,
  lei TEXT,
  registry_ids_json TEXT NOT NULL DEFAULT '{}',
  claimed_by_company_id TEXT,
  claimed_edits_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS entities_country_unlocode ON entities(country, unlocode);
CREATE INDEX IF NOT EXISTS entities_kind ON entities(kind);

CREATE TABLE IF NOT EXISTS evidence (
  id TEXT PRIMARY KEY,
  entity_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('registry', 'map', 'activity', 'document', 'association', 'claimed', 'radio_licence')),
  source_url TEXT NOT NULL,
  observed_utc TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS evidence_entity ON evidence(entity_id);
CREATE INDEX IF NOT EXISTS evidence_kind_obs ON evidence(kind, observed_utc);

CREATE TABLE IF NOT EXISTS entity_claim_challenges (
  id TEXT PRIMARY KEY,
  entity_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  domain TEXT NOT NULL,
  token TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('dns_txt', 'meta_tag')),
  status TEXT NOT NULL CHECK (status IN ('pending', 'verified', 'failed')),
  company_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  verified_at TEXT
);
CREATE INDEX IF NOT EXISTS entity_claim_entity ON entity_claim_challenges(entity_id);

CREATE TABLE IF NOT EXISTS agent_ratings (
  id TEXT PRIMARY KEY,
  entity_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  unlocode TEXT NOT NULL,
  port_call_ref TEXT NOT NULL,
  evidence_kind TEXT NOT NULL CHECK (evidence_kind IN ('document', 'activity')),
  rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
  comment TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS agent_ratings_entity ON agent_ratings(entity_id);

CREATE TABLE IF NOT EXISTS lineup_extractor_proposals (
  id TEXT PRIMARY KEY,
  unlocode TEXT NOT NULL,
  source_url TEXT NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('json', 'html_table')),
  config_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending_approval', 'approved', 'rejected')),
  proposed_by TEXT NOT NULL,
  approved_by TEXT,
  created_at TEXT NOT NULL,
  reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS lineup_proposals_unlocode ON lineup_extractor_proposals(unlocode);
`;

export function entitiesSchemaStatements(sql: string = ENTITIES_EVIDENCE_SCHEMA_SQL): string[] {
  return sql
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
}

const initializedDbs = new WeakSet<D1DatabaseLike>();

export async function ensureEntitiesSchema(db: D1DatabaseLike | undefined): Promise<void> {
  if (!db || initializedDbs.has(db)) return;
  const stmts = entitiesSchemaStatements().map((s) => db.prepare(s));
  await db.batch(stmts);
  initializedDbs.add(db);
}
