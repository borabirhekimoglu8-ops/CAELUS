-- Prompt 27 (Part B.2 / 24.2): route proposals join the fleet drafts. SQLite cannot change a CHECK,
-- so the table is built again with the new kind and the rows are copied over.
DROP TABLE IF EXISTS fleet_drafts_next;
CREATE TABLE fleet_drafts_next (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('cert_renewal', 'agency_request', 'route_proposal')),
  dedupe_key TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'dismissed')),
  prepared_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  decided_by TEXT,
  decided_at TEXT,
  task_id TEXT
);
INSERT INTO fleet_drafts_next (id, company_id, ship_id, kind, dedupe_key, payload, status, prepared_by, created_at, decided_by, decided_at, task_id)
  SELECT id, company_id, ship_id, kind, dedupe_key, payload, status, prepared_by, created_at, decided_by, decided_at, task_id FROM fleet_drafts;
DROP TABLE fleet_drafts;
ALTER TABLE fleet_drafts_next RENAME TO fleet_drafts;
CREATE INDEX IF NOT EXISTS fleet_drafts_company ON fleet_drafts(company_id, status, created_at);
CREATE INDEX IF NOT EXISTS fleet_drafts_dedupe ON fleet_drafts(company_id, dedupe_key);
