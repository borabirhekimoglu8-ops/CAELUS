-- Prompt 27 (Part B.2 / 24.2): drafts the app prepares for a company to review.
-- Nothing leaves the review list until a member with the fleet_manager role or above approves it.
CREATE TABLE IF NOT EXISTS fleet_drafts (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('cert_renewal', 'agency_request')),
  dedupe_key TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'dismissed')),
  prepared_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  decided_by TEXT,
  decided_at TEXT,
  task_id TEXT
);
CREATE INDEX IF NOT EXISTS fleet_drafts_company ON fleet_drafts(company_id, status, created_at);
CREATE INDEX IF NOT EXISTS fleet_drafts_dedupe ON fleet_drafts(company_id, dedupe_key);
