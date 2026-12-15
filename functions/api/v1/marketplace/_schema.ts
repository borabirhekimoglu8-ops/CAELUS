// Exact runtime mirror of db/d1/0007_marketplace_and_inbox.sql (verified by unit test).
// Runs lazily once per Worker isolate so fresh or live D1 databases apply cleanly.
import type { D1DatabaseLike } from '../../_shared';
import { schemaStatements as companySchemaStatements } from '../company/_schema';
import { ensureEntitiesSchema } from '../entities/_schema';

export const MARKETPLACE_INBOX_SCHEMA_SQL = `-- CAELUS Task 10: Port-Call RFQ Marketplace, Inbox-to-Company-Twin & One-Port Beachhead (Cloudflare D1: "caelus-db", binding DB).
-- Compatible with 0001_company_ecosystem.sql through 0006_caelus_ais_network.sql.

CREATE TABLE IF NOT EXISTS port_call_requests (
  id TEXT PRIMARY KEY,
  owner_company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
  vessel_imo TEXT NOT NULL,
  vessel_name TEXT NOT NULL,
  ship_category TEXT NOT NULL DEFAULT 'unknown',
  gross_tonnage INTEGER,
  unlocode TEXT NOT NULL,
  eta_from_utc TEXT NOT NULL,
  eta_to_utc TEXT NOT NULL,
  days_alongside REAL NOT NULL CHECK (days_alongside > 0),
  cargo_type TEXT,
  cargo_quantity REAL,
  cargo_unit TEXT,
  services_json TEXT NOT NULL DEFAULT '[]',
  held_certificates_json TEXT NOT NULL DEFAULT '[]',
  flagged_missing_certificates_json TEXT NOT NULL DEFAULT '[]',
  notes TEXT,
  status TEXT NOT NULL CHECK (status IN ('open', 'awarded', 'cancelled')) DEFAULT 'open',
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pcr_unlocode_status
  ON port_call_requests (unlocode, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pcr_owner_company
  ON port_call_requests (owner_company_id, created_at DESC);

CREATE TABLE IF NOT EXISTS offers (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES port_call_requests(id) ON DELETE CASCADE,
  agent_company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  agent_entity_id TEXT NOT NULL REFERENCES entities(id),
  currency TEXT NOT NULL,
  total_amount REAL NOT NULL CHECK (total_amount >= 0),
  valid_until_utc TEXT NOT NULL,
  notes TEXT,
  consent_benchmark INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('submitted', 'accepted', 'rejected', 'withdrawn')) DEFAULT 'submitted',
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (request_id, agent_company_id)
);
CREATE INDEX IF NOT EXISTS idx_offers_request_status
  ON offers (request_id, status);
CREATE INDEX IF NOT EXISTS idx_offers_agent_company
  ON offers (agent_company_id, created_at DESC);

CREATE TABLE IF NOT EXISTS offer_lines (
  id TEXT PRIMARY KEY,
  offer_id TEXT NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  line_code TEXT NOT NULL CHECK (line_code IN ('port_dues', 'pilotage', 'towage', 'mooring', 'agency_fee', 'light_dues', 'customs_health', 'launch_boat', 'waste_marpol', 'other')),
  description TEXT NOT NULL,
  amount REAL NOT NULL CHECK (amount >= 0),
  currency TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_offer_lines_offer
  ON offer_lines (offer_id, sort_order);

CREATE TABLE IF NOT EXISTS port_calls (
  id TEXT PRIMARY KEY,
  request_id TEXT UNIQUE REFERENCES port_call_requests(id),
  accepted_offer_id TEXT REFERENCES offers(id),
  owner_company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  agent_company_id TEXT REFERENCES companies(id),
  agent_entity_id TEXT REFERENCES entities(id),
  ship_id TEXT REFERENCES ships(id),
  vessel_imo TEXT NOT NULL,
  vessel_name TEXT NOT NULL,
  ship_category TEXT NOT NULL DEFAULT 'unknown',
  gross_tonnage INTEGER,
  unlocode TEXT NOT NULL,
  terminal_name TEXT,
  eta_utc TEXT,
  nor_tendered_utc TEXT,
  all_fast_utc TEXT,
  ops_commenced_utc TEXT,
  ops_completed_utc TEXT,
  sailed_utc TEXT,
  proforma_currency TEXT,
  proforma_total REAL,
  final_da_currency TEXT,
  final_da_total REAL,
  final_da_lines_json TEXT,
  final_da_variance_json TEXT,
  consent_benchmark INTEGER NOT NULL DEFAULT 0,
  evidence_id TEXT,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('marketplace_award', 'inbox_accepted', 'manual_da')),
  status TEXT NOT NULL CHECK (status IN ('scheduled', 'alongside', 'completed', 'final_da_settled')) DEFAULT 'scheduled',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_port_calls_benchmark
  ON port_calls (unlocode, ship_category, consent_benchmark);
CREATE INDEX IF NOT EXISTS idx_port_calls_owner
  ON port_calls (owner_company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_port_calls_agent
  ON port_calls (agent_company_id, created_at DESC);

CREATE TABLE IF NOT EXISTS marketplace_notifications (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('rfq_opened', 'offer_received', 'offer_accepted', 'final_da_uploaded', 'inbox_suggestion_ready')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  ref_id TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mkt_notif_company
  ON marketplace_notifications (company_id, read_at, created_at DESC);

CREATE TABLE IF NOT EXISTS company_inbox_settings (
  company_id TEXT PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  inbox_slug TEXT NOT NULL UNIQUE,
  allowed_sender_domains_json TEXT NOT NULL DEFAULT '[]',
  retain_encrypted_raw INTEGER NOT NULL DEFAULT 0,
  consent_anonymised_benchmarks INTEGER NOT NULL DEFAULT 0,
  vault_key_id TEXT NOT NULL,
  vault_kem_pubkey_b64 TEXT NOT NULL,
  vault_dsa_pubkey_b64 TEXT NOT NULL,
  vault_wrapped_secret_json TEXT NOT NULL,
  daily_neuron_budget INTEGER NOT NULL DEFAULT 500,
  neurons_used_today INTEGER NOT NULL DEFAULT 0,
  neurons_day_utc TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS inbox_messages (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  message_id_header TEXT,
  envelope_from TEXT NOT NULL,
  envelope_to TEXT NOT NULL,
  sender_domain TEXT NOT NULL,
  spf_result TEXT NOT NULL,
  dkim_result TEXT NOT NULL,
  auth_verified INTEGER NOT NULL,
  subject TEXT NOT NULL,
  received_utc TEXT NOT NULL,
  sealed_raw_json TEXT,
  raw_purged_utc TEXT,
  extraction_method TEXT NOT NULL CHECK (extraction_method IN ('deterministic', 'deterministic+workers_ai', 'rejected_auth')),
  neurons_spent INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_inbox_messages_company
  ON inbox_messages (company_id, received_utc DESC);

CREATE TABLE IF NOT EXISTS inbox_extractions (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL REFERENCES inbox_messages(id) ON DELETE CASCADE,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  doc_kind TEXT NOT NULL CHECK (doc_kind IN ('NOR', 'SOF', 'DA', 'ETA_UPDATE', 'OPS_NOTE')),
  source_snippet TEXT NOT NULL,
  extracted_json TEXT NOT NULL,
  confidence REAL NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'rejected')) DEFAULT 'pending',
  reviewed_by TEXT REFERENCES users(id),
  reviewed_at TEXT,
  applied_port_call_id TEXT REFERENCES port_calls(id),
  applied_evidence_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_inbox_extractions_company_status
  ON inbox_extractions (company_id, status, created_at DESC);
`;

// Exact runtime mirror of db/d1/0008_inbox_domain_proofs.sql (verified by unit test).
export const INBOX_DOMAIN_PROOFS_SCHEMA_SQL = `-- CAELUS inbox: DNS TXT proof that a company owns each sender domain it lists (Cloudflare D1: "caelus-db", binding DB).
-- Compatible with 0001_company_ecosystem.sql through 0007_marketplace_and_inbox.sql.
-- A domain counts for inbound email only after caelus-verify=<token> is found in its DNS TXT records.

CREATE TABLE IF NOT EXISTS inbox_domain_proofs (
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  domain TEXT NOT NULL,
  token TEXT NOT NULL,
  verified_utc TEXT,
  last_checked_utc TEXT,
  last_check_detail TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (company_id, domain)
);
CREATE INDEX IF NOT EXISTS idx_inbox_domain_proofs_domain
  ON inbox_domain_proofs (domain);
`;

export function marketplaceSchemaStatements(sql: string = MARKETPLACE_INBOX_SCHEMA_SQL): string[] {
  return sql
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
}

const initializedMarketplaceDbs = new WeakSet<D1DatabaseLike>();

export async function ensureMarketplaceSchema(db: D1DatabaseLike | undefined): Promise<void> {
  if (!db || initializedMarketplaceDbs.has(db)) return;
  const companyStmts = companySchemaStatements().map((s) => db.prepare(s));
  await db.batch(companyStmts);
  await ensureEntitiesSchema(db);
  const stmts = marketplaceSchemaStatements().map((s) => db.prepare(s));
  await db.batch(stmts);
  const proofStmts = marketplaceSchemaStatements(INBOX_DOMAIN_PROOFS_SCHEMA_SQL).map((s) => db.prepare(s));
  await db.batch(proofStmts);
  initializedMarketplaceDbs.add(db);
}
