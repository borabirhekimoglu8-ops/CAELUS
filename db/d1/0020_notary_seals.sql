-- Prompt 31 (6.4): sealed port-call records. Confidential to the company that sealed them.
-- file_text is the exact sealed text and is never updated; a correction is a new record that names the old one.
CREATE TABLE IF NOT EXISTS notary_seals (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  record_sha256 TEXT NOT NULL,
  key_id TEXT NOT NULL,
  vessel_name TEXT NOT NULL,
  vessel_imo TEXT,
  port_name TEXT NOT NULL,
  port_unlocode TEXT,
  corrects_sha256 TEXT,
  file_text TEXT NOT NULL,
  sealed_by TEXT NOT NULL,
  sealed_at_utc TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS notary_seals_record ON notary_seals(company_id, record_sha256);
CREATE INDEX IF NOT EXISTS notary_seals_company ON notary_seals(company_id, sealed_at_utc);
