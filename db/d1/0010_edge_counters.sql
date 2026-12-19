-- CAELUS edge counters (Cloudflare D1: "caelus-db", binding DB).
-- Site-wide daily budget per paid endpoint group (functions/api/_paid_guard.ts) and the
-- sign-in throttle (functions/api/v1/company/router.ts). Both used to create themselves in the
-- Worker; since Prompt 18.3 the numbered files in db/d1/ are the only source of schema.

CREATE TABLE IF NOT EXISTS paid_api_usage (
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  calls INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, kind)
);

CREATE TABLE IF NOT EXISTS auth_attempts (
  key TEXT PRIMARY KEY,
  window_start TEXT NOT NULL,
  hits INTEGER NOT NULL
);
