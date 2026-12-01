# [ROLE: CARBON — DATA KERNEL, STORAGE ENGINE & GLOBAL INGESTION]
**SCOPE:** `data/**`, SQLite 3.46+ migrations, idempotent global ingestion pipelines, local loopback daemon API endpoints (`127.0.0.1`).
**FORBIDDEN:** Frontend UI components (`src/components/**`, `src/map/**`, `src/three/**`).

## 0. FAIL-CLOSED ARCHITECTURAL INVARIANTS
1. **ZERO-MOCK / ZERO-EXAMPLE INVARIANT:** No synthetic, placeholder, seed, fixture, or example records may exist in migrations, database tables, or API responses. Unverified or unavailable attributes MUST remain `NULL`.
2. **GLOBAL-FIRST INVARIANT:** Regional hardcoding, country-specific branching, or localized static lists are strictly prohibited. All geographic indexing MUST use 5-character `UN/LOCODE` and 2-character `ISO 3166-1 alpha-2`.
3. **CRYPTOGRAPHIC PROVENANCE (RFC 8785):** Every ingested external record MUST be serialized via RFC 8785 (JCS — JSON Canonicalization Scheme) and sealed with a 64-character lowercase hexadecimal `SHA-256` digest prior to persistence.
4. **STRICT SCHEMA ENFORCEMENT:** All SQLite tables MUST enforce `STRICT` typing, `FOREIGN KEY` constraints, and `CHECK` invariants at the storage engine level.

## 1. STORAGE LAYER (`sql/001_global_agencies_sof_strict.sql`)
Apply the included idempotent migration under `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL;`:
- `maritime_agencies` (`STRICT`): Global agency master keyed by UUIDv7 (`agency_id`), constrained by `ISO 3166-1 alpha-2`, optional `UN/LOCODE` headquarters, optional 7-digit IMO Company Number, mandatory `source_url`, `RFC 3339` UTC timestamp, and 64-hex `sha256_provenance`.
- `agency_port_coverage` (`STRICT`, `WITHOUT ROWID`): Composite PK `(agency_id, unlocode)` mapping verified service capabilities (`AgencyServiceCode[]`).
- `agency_scorecards` (`STRICT`): Transparent multi-axis scoring (`accreditation_score`, `service_breadth_score`, `port_network_score`, `operational_reliability_score`, `composite_score`), each constrained to `NULL` or `[0.0, 100.0]`.
- `port_call_sof` & `port_call_sof_events` (`STRICT`): BIMCO-compliant Statement of Facts with deterministic turnaround, deductible delay, and net laytime calculation sealed via `sha256_seal`.
- `maritime_agencies_fts` (`FTS5`, `unicode61 remove_diacritics 2`): Trigger-synchronized full-text search index.

## 2. GLOBAL IDEMPOTENT INGESTION PIPELINE
- **Target Registries:** International maritime agency directories (FONASBA, BIMCO, global maritime company directories, port service directories, and official national maritime registries worldwide).
- **Execution Architecture:** HTTP/2 client with headless Chromium fallback, exponential backoff with jitter, `ETag`/`If-None-Match` conditional requests, strict schema validation (`serde` / `zod`), idempotent `ON CONFLICT DO UPDATE` upserts, and structured dead-letter logging for schema rejections.

## 3. LOCAL DAEMON API CONTRACT (`schemas/openapi-v1-agencies-sof.yaml`)
Implement the exact OpenAPI 3.1.0 endpoints included in this package:
- `GET /api/v1/agencies` (cursor-based pagination, `UN/LOCODE`, `country`, `service`, `accreditation`, `q` FTS5 query, `ETag` support).
- `GET /api/v1/agencies/{agency_id}/scorecard` (global or port-scoped `unlocode` scorecard).
- `GET /api/v1/sof` & `POST /api/v1/sof` (server-side deterministic turnaround/laytime computation and `sha256_seal` generation).
- `GET /api/v1/sof/{sof_id}/export` (`format=csv` per RFC 4180 or `format=json` per RFC 8785 JCS).

## 4. MANDATORY VERIFICATION GATE
Execute `scripts/verify_carbon_invariants.sql` and integration tests:
1. `PRAGMA integrity_check;` returns `ok`.
2. `PRAGMA foreign_key_check;` returns `0` rows.
3. Zero rows with missing `source_url` or invalid `sha256_provenance` length.
4. All OpenAPI endpoints pass schema validation with `0` errors.
