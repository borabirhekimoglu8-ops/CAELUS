-- CAELUS OS — Hybrid Columnar Core Schema (DuckDB)
-- Enforces Bi-Temporal tracking, H3 Spatial Indexing, Canonical Units, and Z3 Invariant Bindings

PRAGMA memory_limit='180MB';
PRAGMA threads=4;

-- 1. Immutable Vessel Identity (IMO-Anchored)
CREATE TABLE IF NOT EXISTS dim_vessel_identity (
    caelus_uid      UUID PRIMARY KEY,
    imo             UINTEGER UNIQUE NOT NULL,
    vessel_class_id USMALLINT NOT NULL,
    built_year      USMALLINT,
    loa_m           FLOAT NOT NULL,
    beam_m          FLOAT NOT NULL,
    max_draft_m     FLOAT NOT NULL,
    pax_cert_cap    UINTEGER NOT NULL,
    glb_asset_hash  VARCHAR(32) NOT NULL,
    system_time_ms  BIGINT NOT NULL
);

-- 2. SCD Type 2 Mutable Vessel Attributes (MMSI, Name, Flag, Callsign)
CREATE TABLE IF NOT EXISTS dim_vessel_attributes_scd2 (
    caelus_uid      UUID NOT NULL REFERENCES dim_vessel_identity(caelus_uid),
    mmsi            UINTEGER NOT NULL,
    vessel_name     VARCHAR NOT NULL,
    callsign        VARCHAR,
    flag_iso2_id    USMALLINT NOT NULL,
    valid_from_ms   BIGINT NOT NULL,
    valid_to_ms     BIGINT, -- NULL = currently active
    system_time_ms  BIGINT NOT NULL,
    source_priority UTINYINT NOT NULL,
    PRIMARY KEY (caelus_uid, valid_from_ms)
);

-- 3. Bi-Temporal Delta-Encoded 4D Trajectory Blocks
CREATE TABLE IF NOT EXISTS fact_ais_trajectory_4d (
    caelus_uid      UUID NOT NULL,
    window_start_ms BIGINT NOT NULL,
    window_end_ms   BIGINT NOT NULL,
    h3_res6_bbox    UBIGINT NOT NULL,
    point_count     UINTEGER NOT NULL,
    delta_blob      BLOB NOT NULL, -- Zstd + Delta encoded (dt, dlat, dlon, dsog, dcog)
    source_priority UTINYINT NOT NULL,
    ingestion_hash  VARCHAR(64) NOT NULL,
    system_time_ms  BIGINT NOT NULL,
    PRIMARY KEY (caelus_uid, window_start_ms, ingestion_hash)
);

-- 4. Spatio-Temporal Weather & Sea State Grid (H3 + Hour Bucket)
CREATE TABLE IF NOT EXISTS fact_weather_h3_grid (
    h3_res6         UBIGINT NOT NULL,
    hour_bucket_ms  BIGINT NOT NULL,
    wind_speed_kn   FLOAT NOT NULL,
    wind_dir_deg    FLOAT NOT NULL,
    wave_height_m   FLOAT NOT NULL,
    current_kn      FLOAT,
    system_time_ms  BIGINT NOT NULL,
    PRIMARY KEY (h3_res6, hour_bucket_ms)
);

-- 5. Behavioral Anomaly Events (Dark Ship, Spoofing, STS)
CREATE TABLE IF NOT EXISTS fact_anomaly_events (
    event_uid       UUID PRIMARY KEY,
    caelus_uid      UUID NOT NULL,
    anomaly_type    VARCHAR NOT NULL, -- DARK_SHIP, SPOOFING, STS_TRANSFER
    valid_start_ms  BIGINT NOT NULL,
    valid_end_ms    BIGINT,
    h3_res9         UBIGINT NOT NULL,
    confidence      FLOAT NOT NULL,
    evidence_json   JSON NOT NULL,
    system_time_ms  BIGINT NOT NULL
);

-- 6. Hash-Chained Immutable Decision Flight Recorder
CREATE TABLE IF NOT EXISTS audit_decision_ledger (
    seq_id          BIGINT PRIMARY KEY,
    timestamp_ms    BIGINT NOT NULL,
    actor_role      VARCHAR NOT NULL,
    snapshot_hash   VARCHAR(64) NOT NULL,
    proposal_json   JSON NOT NULL,
    z3_verdict      VARCHAR NOT NULL, -- SAT | UNSAT | UNKNOWN_REJECTED
    unsat_core_ids  VARCHAR[],
    cited_uids      UUID[],
    prev_sha256     VARCHAR(64) NOT NULL,
    record_sha256   VARCHAR(64) NOT NULL
);
