-- CAELUS OS — Single Source of Truth Schema (caelus_world.db)
-- Engine: SQLite 3 (WAL Mode + FTS5 + Provenance Envelope + Graph Edges)
-- Policy: Zero-Fake, Global-First, Strict Provenance Required on Every Row.

PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;
PRAGMA temp_store = MEMORY;
PRAGMA cache_size = -64000; -- 64 MiB ceiling

CREATE TABLE IF NOT EXISTS provenance_records (
    record_id       TEXT PRIMARY KEY,
    entity_id       TEXT NOT NULL CHECK (length(trim(entity_id)) > 0),
    entity_type     TEXT NOT NULL CHECK (entity_type IN (
                        'port', 'vessel', 'competitor', 'sales_channel',
                        'agency', 'hinterland', 'customer_pool',
                        'authority', 'regulation', 'sanction', 'vault_artifact'
                    )),
    domain_channel  TEXT NOT NULL,
    source_uri      TEXT NOT NULL CHECK (length(trim(source_uri)) > 0),
    source_tier     TEXT NOT NULL CHECK (source_tier IN (
                        'USER_VAULT', 'OFFICIAL_REGISTRY', 'LIVE_TELEMETRY',
                        'SPATIAL_GRID', 'HEADLESS_HARVEST'
                    )),
    priority_rank   INTEGER NOT NULL CHECK (priority_rank BETWEEN 1 AND 5),
    observed_at_iso TEXT NOT NULL,
    ttl_seconds     INTEGER NOT NULL CHECK (ttl_seconds > 0),
    sha256_hex      TEXT NOT NULL CHECK (length(sha256_hex) = 64),
    schema_version  TEXT NOT NULL,
    payload_json    TEXT NOT NULL CHECK (json_valid(payload_json)),
    ingested_at_iso TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_prov_entity ON provenance_records(entity_id, entity_type);
CREATE INDEX IF NOT EXISTS idx_prov_tier   ON provenance_records(source_tier, priority_rank);
CREATE INDEX IF NOT EXISTS idx_prov_sha    ON provenance_records(sha256_hex);

-- Full-Text Search (FTS5) Index over all verified records
CREATE VIRTUAL TABLE IF NOT EXISTS global_fts USING fts5(
    record_id UNINDEXED,
    entity_id,
    entity_type,
    domain_channel,
    payload_json,
    content='provenance_records',
    content_rowid='rowid',
    tokenize='unicode61 remove_diacritics 2'
);

CREATE TRIGGER IF NOT EXISTS trg_prov_ai AFTER INSERT ON provenance_records BEGIN
    INSERT INTO global_fts(rowid, record_id, entity_id, entity_type, domain_channel, payload_json)
    VALUES (new.rowid, new.record_id, new.entity_id, new.entity_type, new.domain_channel, new.payload_json);
END;

CREATE TRIGGER IF NOT EXISTS trg_prov_ad AFTER DELETE ON provenance_records BEGIN
    INSERT INTO global_fts(global_fts, rowid, record_id, entity_id, entity_type, domain_channel, payload_json)
    VALUES ('delete', old.rowid, old.record_id, old.entity_id, old.entity_type, old.domain_channel, old.payload_json);
END;

CREATE TRIGGER IF NOT EXISTS trg_prov_au AFTER UPDATE ON provenance_records BEGIN
    INSERT INTO global_fts(global_fts, rowid, record_id, entity_id, entity_type, domain_channel, payload_json)
    VALUES ('delete', old.rowid, old.record_id, old.entity_id, old.entity_type, old.domain_channel, old.payload_json);
    INSERT INTO global_fts(rowid, record_id, entity_id, entity_type, domain_channel, payload_json)
    VALUES (new.rowid, new.record_id, new.entity_id, new.entity_type, new.domain_channel, new.payload_json);
END;

-- Relational Knowledge Graph Edges (Replaces Kuzu-WASM with recursive CTEs)
CREATE TABLE IF NOT EXISTS entity_edges (
    edge_id         TEXT PRIMARY KEY,
    src_entity_id   TEXT NOT NULL,
    dst_entity_id   TEXT NOT NULL,
    relation_type   TEXT NOT NULL,
    weight          REAL NOT NULL DEFAULT 1.0,
    provenance_id   TEXT NOT NULL REFERENCES provenance_records(record_id) ON DELETE CASCADE,
    created_at_iso  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_edges_src ON entity_edges(src_entity_id, relation_type);
CREATE INDEX IF NOT EXISTS idx_edges_dst ON entity_edges(dst_entity_id, relation_type);

-- Collector & Air-Gap Forensic Audit Log
CREATE TABLE IF NOT EXISTS collector_audit_log (
    audit_id        INTEGER PRIMARY KEY AUTOINCREMENT,
    plugin_id       TEXT NOT NULL,
    entity_key      TEXT NOT NULL,
    status          TEXT NOT NULL CHECK (status IN ('OK', 'AIRGAP_BLOCKED', 'RATE_LIMITED', 'ZERO_FAKE_REJECTED', 'ERROR')),
    records_written INTEGER NOT NULL DEFAULT 0,
    duration_ms     INTEGER NOT NULL DEFAULT 0,
    detail          TEXT NOT NULL DEFAULT '',
    logged_at_iso   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Inbox Artifact Idempotency Registry (USER_VAULT)
CREATE TABLE IF NOT EXISTS inbox_artifacts (
    sha256_hex      TEXT PRIMARY KEY CHECK (length(sha256_hex) = 64),
    file_name       TEXT NOT NULL,
    extension       TEXT NOT NULL,
    size_bytes      INTEGER NOT NULL CHECK (size_bytes > 0),
    status          TEXT NOT NULL CHECK (status IN ('QUEUED', 'INGESTED', 'REJECTED')),
    detected_at_iso TEXT NOT NULL
);

-- Hybrid Vector Embedding Registry (Paired with sqlite-vec when loaded)
CREATE TABLE IF NOT EXISTS embedding_meta (
    record_id       TEXT PRIMARY KEY REFERENCES provenance_records(record_id) ON DELETE CASCADE,
    model_id        TEXT NOT NULL,
    dimensions      INTEGER NOT NULL CHECK (dimensions > 0),
    embedded_at_iso TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
