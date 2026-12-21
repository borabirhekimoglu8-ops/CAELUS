-- CAELUS upstream call counter (Cloudflare D1: "caelus-db", binding DB). Prompt 18.5.
-- One row per outside source and UTC minute: the shared layer in functions/api/_upstream_guard.ts
-- adds one call before each fetch that missed the cache and refuses the fetch once the source's
-- per-minute budget is spent, across every Worker isolate.

CREATE TABLE IF NOT EXISTS upstream_calls (
  source TEXT NOT NULL,
  minute TEXT NOT NULL,
  calls INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (source, minute)
);
