-- CAELUS inbox: DNS TXT proof that a company owns each sender domain it lists (Cloudflare D1: "caelus-db", binding DB).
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
