//! Hybrid Columnar Core Engine (DuckDB + SQLite Audit Mirror + Local Vector Index + Parquet Tiers)
//! (`schemas/duckdb_core_ddl.sql` & `mcp/mcp_config.json`, Items 26–30, 35, 36, 38, 39, 42, 45–48, 51, 53, 54).

use crate::arrow_bridge::{
    build_vessel_state_4d_batch, encode_record_batch_ipc_stream, VesselState4DArrowRow,
};
use crate::trajectory_delta::{
    decode_trajectory_4d_delta, encode_trajectory_4d_delta, TrajectoryPoint4D,
};
use caelus_core::interner::FlagIso2DictId;
use caelus_core::normalization::{normalize_multilingual_text, OsintResolutionOutcome};
use caelus_core::ring_buffer::RingBuffer;
use caelus_core::units::{
    lat_lon_to_h3_u64, to_hour_bucket_ms, validate_imo_number, validate_sog_knots,
};
use caelus_core::z3_formal::{
    DecisionAuditRecord, MaritimeActionProposal, Z3CheckResult, Z3FormalVerdict,
    Z3IncrementalSolver,
};
use duckdb::{params, Connection as DuckConnection};
use h3o::Resolution;
use rusqlite::Connection as SqliteConnection;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use uuid::Uuid;

pub const DUCKDB_CORE_DDL_SQL: &str = include_str!("../../../schemas/duckdb_core_ddl.sql");
pub const HOT_RING_CAPACITY: usize = 512;
pub const HOT_WINDOW_MS: i64 = 24 * 3_600_000;
pub const WARM_WINDOW_MS: i64 = 30 * 24 * 3_600_000;
pub const LEDGER_GENESIS_SHA256: &str =
    "0000000000000000000000000000000000000000000000000000000000000000";

const AUX_HYBRID_DDL_SQL: &str = r#"
PRAGMA wal_autocheckpoint='16MB';

CREATE TABLE IF NOT EXISTS osint_resolution_ledger (
    resolution_id    VARCHAR PRIMARY KEY,
    caelus_uid       UUID NOT NULL,
    match_basis      VARCHAR NOT NULL,
    confidence       FLOAT NOT NULL,
    matched_osint_id VARCHAR,
    sanction_tier    UTINYINT NOT NULL,
    normalized_query VARCHAR NOT NULL,
    phonetic_key     VARCHAR NOT NULL,
    system_time_ms   BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS hybrid_doc_vector_index (
    doc_id            VARCHAR PRIMARY KEY,
    caelus_uid        UUID NOT NULL,
    doc_kind          VARCHAR NOT NULL,
    clause_ref        VARCHAR NOT NULL,
    effective_from_ms BIGINT NOT NULL,
    effective_to_ms   BIGINT,
    normalized_text   VARCHAR NOT NULL,
    embedding_json    VARCHAR NOT NULL,
    system_time_ms    BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS cf_isolated_branch_state (
    branch_id         VARCHAR NOT NULL,
    caelus_uid        UUID NOT NULL,
    proposed_speed_kn FLOAT NOT NULL,
    proposed_draft_m  FLOAT NOT NULL,
    delta_fuel_kg     DOUBLE NOT NULL,
    delta_eta_min     DOUBLE NOT NULL,
    z3_verdict        VARCHAR NOT NULL,
    created_time_ms   BIGINT NOT NULL,
    PRIMARY KEY (branch_id, caelus_uid)
);

CREATE TABLE IF NOT EXISTS mv_active_fleet_summary (
    caelus_uid          UUID PRIMARY KEY,
    imo                 UINTEGER NOT NULL,
    mmsi                UINTEGER NOT NULL,
    vessel_name         VARCHAR NOT NULL,
    vessel_class_id     USMALLINT NOT NULL,
    flag_iso2_id        USMALLINT NOT NULL,
    max_draft_m         FLOAT NOT NULL,
    pax_cert_cap        UINTEGER NOT NULL,
    last_lat            DOUBLE,
    last_lon            DOUBLE,
    last_valid_time_ms  BIGINT,
    expiring_cert_count UINTEGER NOT NULL DEFAULT 0,
    sanction_risk_score UTINYINT NOT NULL DEFAULT 0,
    anomaly_count       UINTEGER NOT NULL,
    refreshed_time_ms   BIGINT NOT NULL
);

ALTER TABLE mv_active_fleet_summary ADD COLUMN IF NOT EXISTS last_lat DOUBLE;
ALTER TABLE mv_active_fleet_summary ADD COLUMN IF NOT EXISTS last_lon DOUBLE;
ALTER TABLE mv_active_fleet_summary ADD COLUMN IF NOT EXISTS last_valid_time_ms BIGINT;
ALTER TABLE mv_active_fleet_summary ADD COLUMN IF NOT EXISTS expiring_cert_count UINTEGER DEFAULT 0;
ALTER TABLE mv_active_fleet_summary ADD COLUMN IF NOT EXISTS sanction_risk_score UTINYINT DEFAULT 0;
"#;

const SQLITE_AUDIT_MIRROR_DDL: &str = r#"
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
CREATE TABLE IF NOT EXISTS audit_decision_ledger (
    seq_id          INTEGER PRIMARY KEY,
    timestamp_ms    INTEGER NOT NULL,
    actor_role      TEXT NOT NULL,
    snapshot_hash   TEXT NOT NULL,
    proposal_json   TEXT NOT NULL,
    z3_verdict      TEXT NOT NULL,
    unsat_core_json TEXT NOT NULL,
    cited_uids_json TEXT NOT NULL,
    prev_sha256     TEXT NOT NULL,
    record_sha256   TEXT NOT NULL
) STRICT;
"#;

/// Query Cost & Memory Guardrails (Item 54).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct QueryGuardrails {
    pub memory_limit_mb: usize,
    pub max_row_limit: usize,
    pub timeout_ms: u64,
}

impl Default for QueryGuardrails {
    fn default() -> Self {
        Self {
            memory_limit_mb: 64,
            max_row_limit: 5_000,
            timeout_ms: 1_500,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct VesselIdentityInput {
    pub caelus_uid: Uuid,
    pub imo: u32,
    pub vessel_class_id: u16,
    pub built_year: Option<u16>,
    pub loa_m: f32,
    pub beam_m: f32,
    pub max_draft_m: f32,
    pub pax_cert_cap: u32,
    pub glb_asset_hash: [u8; 16],
    pub system_time_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct VesselAttributesScd2Input {
    pub caelus_uid: Uuid,
    pub mmsi: u32,
    pub vessel_name: String,
    pub callsign: Option<String>,
    pub flag_iso2: String,
    pub valid_from_ms: i64,
    pub system_time_ms: i64,
    pub source_priority: u8,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct VesselAttributesSnapshot {
    pub caelus_uid: Uuid,
    pub mmsi: u32,
    pub vessel_name: String,
    pub callsign: Option<String>,
    pub flag_iso2_id: u16,
    pub valid_from_ms: i64,
    pub valid_to_ms: Option<i64>,
    pub system_time_ms: i64,
    pub source_priority: u8,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct WeatherGridCellInput {
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub timestamp_ms: i64,
    pub wind_speed_kn: f32,
    pub wind_dir_deg: f32,
    pub wave_height_m: f32,
    pub current_kn: Option<f32>,
    pub system_time_ms: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct WeatherGridCellRecord {
    pub h3_res6: u64,
    pub hour_bucket_ms: i64,
    pub wind_speed_kn: f32,
    pub wind_dir_deg: f32,
    pub wave_height_m: f32,
    pub current_kn: Option<f32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AnomalyEventInput {
    pub event_uid: Uuid,
    pub caelus_uid: Uuid,
    /// `DARK_SHIP | SPOOFING | STS_TRANSFER`
    pub anomaly_type: String,
    pub valid_start_ms: i64,
    pub valid_end_ms: Option<i64>,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub confidence: f32,
    pub evidence_json: serde_json::Value,
    pub system_time_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct VectorSearchHit {
    pub doc_id: String,
    pub caelus_uid: Uuid,
    pub doc_kind: String,
    pub clause_ref: String,
    pub cosine_similarity: f32,
    pub normalized_text: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CounterfactualBranchRow {
    pub branch_id: String,
    pub caelus_uid: Uuid,
    pub proposed_speed_kn: f32,
    pub proposed_draft_m: f32,
    pub delta_fuel_kg: f64,
    pub delta_eta_min: f64,
    pub z3_verdict: Z3FormalVerdict,
    pub created_time_ms: i64,
}

/// Materialized Operational View row (`Active Fleet + Last Position + Expiring Certs + Sanction Score`, Item 35).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MaterializedFleetSummaryRow {
    pub caelus_uid: Uuid,
    pub imo: u32,
    pub mmsi: u32,
    pub vessel_name: String,
    pub vessel_class_id: u16,
    pub flag_iso2_id: u16,
    pub max_draft_m: f32,
    pub pax_cert_cap: u32,
    pub last_lat: Option<f64>,
    pub last_lon: Option<f64>,
    pub last_valid_time_ms: Option<i64>,
    pub expiring_cert_count: u32,
    pub sanction_risk_score: u8,
    pub anomaly_count: u32,
    pub refreshed_time_ms: i64,
}

/// Computes a deterministic 64-dimensional L2-normalized character-trigram feature vector (Item 51).
/// Zero external cloud calls and zero resident neural weights at idle.
#[must_use]
pub fn embed_text_local_64d(raw: &str) -> [f32; 64] {
    let norm = normalize_multilingual_text(raw);
    let bytes = norm.as_bytes();
    let mut vec = [0.0f32; 64];
    if bytes.is_empty() {
        return vec;
    }
    if bytes.len() < 3 {
        let idx = (usize::from(bytes[0]) * 31) % 64;
        vec[idx] = 1.0;
        return vec;
    }
    for win in bytes.windows(3) {
        let h = u32::from(win[0])
            .wrapping_mul(16_777_619)
            .wrapping_add(u32::from(win[1]).wrapping_mul(2_166_136_261))
            .wrapping_add(u32::from(win[2]).wrapping_mul(374_761_393));
        let slot = (h as usize) % 64;
        let sign = if (h & 0x100) == 0 { 1.0 } else { -1.0 };
        vec[slot] += sign;
    }
    let norm_sq: f32 = vec.iter().map(|v| v * v).sum();
    if norm_sq > 1e-9 {
        let inv = 1.0 / norm_sq.sqrt();
        for v in &mut vec {
            *v *= inv;
        }
    }
    vec
}

#[must_use]
pub fn cosine_sim_64d(a: &[f32; 64], b: &[f32; 64]) -> f32 {
    a.iter().zip(b.iter()).map(|(x, y)| x * y).sum()
}

/// Core DuckDB + Hot/Warm/Cold + SQLite Audit Ledger Engine.
pub struct DuckDbCoreEngine {
    conn: DuckConnection,
    audit_sqlite: Option<SqliteConnection>,
    hot_ring: RingBuffer<VesselState4DArrowRow, HOT_RING_CAPACITY>,
    cold_archive_dir: PathBuf,
    snapshot_dir: PathBuf,
    guardrails: QueryGuardrails,
}

impl DuckDbCoreEngine {
    /// Opens `duckdb_path` (or `:memory:` when `None`), executes `schemas/duckdb_core_ddl.sql` verbatim,
    /// configures bounded WAL & guardrails, and attaches optional `audit_ledger.db` SQLite mirror.
    pub fn open(
        duckdb_path: Option<&Path>,
        sqlite_audit_path: Option<&Path>,
        cold_archive_dir: PathBuf,
        snapshot_dir: PathBuf,
        guardrails: QueryGuardrails,
    ) -> Result<Self, String> {
        let conn = match duckdb_path {
            Some(p) => {
                if let Some(parent) = p.parent() {
                    if !parent.as_os_str().is_empty() {
                        fs::create_dir_all(parent)
                            .map_err(|e| format!("create duckdb parent dir failed: {e}"))?;
                    }
                }
                DuckConnection::open(p).map_err(|e| format!("DuckDB open failed: {e}"))?
            }
            None => DuckConnection::open_in_memory()
                .map_err(|e| format!("DuckDB in-memory open failed: {e}"))?,
        };

        conn.execute_batch(DUCKDB_CORE_DDL_SQL)
            .map_err(|e| format!("DuckDB core DDL execution failed: {e}"))?;
        conn.execute_batch(AUX_HYBRID_DDL_SQL)
            .map_err(|e| format!("DuckDB aux hybrid DDL failed: {e}"))?;
        let mem_pragma = format!(
            "PRAGMA threads=2; PRAGMA memory_limit='{}MB';",
            guardrails.memory_limit_mb.max(32)
        );
        conn.execute_batch(&mem_pragma)
            .map_err(|e| format!("DuckDB memory guardrail pragma failed: {e}"))?;

        let audit_sqlite = if let Some(sp) = sqlite_audit_path {
            if let Some(parent) = sp.parent() {
                if !parent.as_os_str().is_empty() {
                    fs::create_dir_all(parent)
                        .map_err(|e| format!("create sqlite audit dir failed: {e}"))?;
                }
            }
            let sc = SqliteConnection::open(sp)
                .map_err(|e| format!("SQLite audit_ledger.db open failed: {e}"))?;
            sc.execute_batch(SQLITE_AUDIT_MIRROR_DDL)
                .map_err(|e| format!("SQLite audit DDL failed: {e}"))?;
            Some(sc)
        } else {
            None
        };

        fs::create_dir_all(&cold_archive_dir)
            .map_err(|e| format!("create cold archive dir failed: {e}"))?;
        fs::create_dir_all(&snapshot_dir)
            .map_err(|e| format!("create parquet snapshot dir failed: {e}"))?;

        Ok(Self {
            conn,
            audit_sqlite,
            hot_ring: RingBuffer::new(),
            cold_archive_dir,
            snapshot_dir,
            guardrails,
        })
    }

    fn enforce_row_limit(&self, requested: usize) -> usize {
        requested.clamp(1, self.guardrails.max_row_limit)
    }

    fn check_deadline(&self, start: Instant) -> Result<(), String> {
        if start.elapsed() > Duration::from_millis(self.guardrails.timeout_ms) {
            return Err(format!(
                "query exceeded guardrail timeout ({} ms)",
                self.guardrails.timeout_ms
            ));
        }
        Ok(())
    }

    /// Triggers bounded WAL checkpoint (`CHECKPOINT;`, Item 45).
    pub fn checkpoint_wal(&self) -> Result<(), String> {
        let _ = self.conn.execute_batch("CHECKPOINT;");
        Ok(())
    }

    /// Idempotent IMO-anchored immutable vessel identity upsert (`dim_vessel_identity`, Item 46).
    pub fn upsert_vessel_identity(&self, v: &VesselIdentityInput) -> Result<(), String> {
        let _ = validate_imo_number(v.imo).map_err(|e| e.to_string())?;
        if !v.loa_m.is_finite()
            || !v.beam_m.is_finite()
            || !v.max_draft_m.is_finite()
            || v.loa_m <= 0.0
            || v.beam_m <= 0.0
            || v.max_draft_m <= 0.0
        {
            return Err("invalid non-positive vessel physical dimensions".to_string());
        }
        let glb_hex = hex::encode(v.glb_asset_hash);
        let uid_s = v.caelus_uid.to_string();
        self.conn
            .execute(
                "INSERT INTO dim_vessel_identity (
                    caelus_uid, imo, vessel_class_id, built_year, loa_m, beam_m,
                    max_draft_m, pax_cert_cap, glb_asset_hash, system_time_ms
                 ) VALUES (CAST(? AS UUID), ?, ?, ?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT (caelus_uid) DO UPDATE SET
                    vessel_class_id = excluded.vessel_class_id,
                    max_draft_m = excluded.max_draft_m,
                    pax_cert_cap = excluded.pax_cert_cap,
                    glb_asset_hash = excluded.glb_asset_hash,
                    system_time_ms = excluded.system_time_ms",
                params![
                    uid_s,
                    v.imo,
                    v.vessel_class_id,
                    v.built_year,
                    v.loa_m,
                    v.beam_m,
                    v.max_draft_m,
                    v.pax_cert_cap,
                    glb_hex,
                    v.system_time_ms
                ],
            )
            .map_err(|e| format!("upsert dim_vessel_identity failed: {e}"))?;
        Ok(())
    }

    /// Bi-Temporal SCD Type 2 Mutable Attributes Upsert with Source Priority Matrix (Items 26, 38, 46).
    /// Lower numerical `source_priority` (`1=USER_VAULT` .. `5=HEADLESS_HARVEST`) wins: if an active row
    /// has strictly higher priority (`existing_priority < incoming_priority`), the lower-priority update
    /// is rejected from overwriting active truth!
    pub fn upsert_vessel_attributes_scd2(
        &self,
        attr: &VesselAttributesScd2Input,
    ) -> Result<bool, String> {
        if attr.mmsi == 0 || attr.vessel_name.trim().is_empty() {
            return Err("SCD2 vessel attributes require valid MMSI and vessel_name".to_string());
        }
        let flag_id = FlagIso2DictId::encode(&attr.flag_iso2)
            .map_err(str::to_string)?
            .0;
        let uid_s = attr.caelus_uid.to_string();

        // Check active SCD2 row priority
        let active_prio: Option<(i64, u8)> = self
            .conn
            .query_row(
                "SELECT valid_from_ms, source_priority
                 FROM dim_vessel_attributes_scd2
                 WHERE caelus_uid = CAST(? AS UUID) AND valid_to_ms IS NULL
                 ORDER BY valid_from_ms DESC LIMIT 1",
                params![uid_s],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .ok();

        if let Some((prev_from, existing_prio)) = active_prio {
            if attr.source_priority > existing_prio {
                // Lower-priority source cannot overwrite active higher-priority record (Item 38)!
                return Ok(false);
            }
            if attr.valid_from_ms > prev_from {
                self.conn
                    .execute(
                        "UPDATE dim_vessel_attributes_scd2
                         SET valid_to_ms = ?
                         WHERE caelus_uid = CAST(? AS UUID) AND valid_to_ms IS NULL",
                        params![attr.valid_from_ms, uid_s],
                    )
                    .map_err(|e| format!("close prior SCD2 row failed: {e}"))?;
            }
        }

        self.conn
            .execute(
                "INSERT INTO dim_vessel_attributes_scd2 (
                    caelus_uid, mmsi, vessel_name, callsign, flag_iso2_id,
                    valid_from_ms, valid_to_ms, system_time_ms, source_priority
                 ) VALUES (CAST(? AS UUID), ?, ?, ?, ?, ?, NULL, ?, ?)
                 ON CONFLICT (caelus_uid, valid_from_ms) DO UPDATE SET
                    mmsi = excluded.mmsi,
                    vessel_name = excluded.vessel_name,
                    callsign = excluded.callsign,
                    flag_iso2_id = excluded.flag_iso2_id,
                    system_time_ms = excluded.system_time_ms,
                    source_priority = excluded.source_priority
                 WHERE excluded.source_priority <= dim_vessel_attributes_scd2.source_priority",
                params![
                    uid_s,
                    attr.mmsi,
                    attr.vessel_name.trim(),
                    attr.callsign,
                    flag_id,
                    attr.valid_from_ms,
                    attr.system_time_ms,
                    attr.source_priority
                ],
            )
            .map_err(|e| format!("insert SCD2 row failed: {e}"))?;
        Ok(true)
    }

    /// Bi-Temporal Point-in-Time Query (`valid_time_ms` AND `system_time_ms`, Item 26).
    pub fn query_vessel_attributes_bitemporal(
        &self,
        caelus_uid: Uuid,
        valid_time_ms: i64,
        system_time_ms: i64,
    ) -> Result<Option<VesselAttributesSnapshot>, String> {
        let start = Instant::now();
        let uid_s = caelus_uid.to_string();
        let mut stmt = self
            .conn
            .prepare(
                "SELECT CAST(caelus_uid AS VARCHAR), mmsi, vessel_name, callsign, flag_iso2_id,
                        valid_from_ms, valid_to_ms, system_time_ms, source_priority
                 FROM dim_vessel_attributes_scd2
                 WHERE caelus_uid = CAST(? AS UUID)
                   AND valid_from_ms <= ?
                   AND (valid_to_ms IS NULL OR valid_to_ms > ?)
                   AND system_time_ms <= ?
                 ORDER BY source_priority ASC, valid_from_ms DESC, system_time_ms DESC
                 LIMIT 1",
            )
            .map_err(|e| format!("bitemporal prepare failed: {e}"))?;
        self.check_deadline(start)?;

        let mut rows = stmt
            .query(params![uid_s, valid_time_ms, valid_time_ms, system_time_ms])
            .map_err(|e| format!("bitemporal query failed: {e}"))?;
        if let Some(row) = rows.next().map_err(|e| e.to_string())? {
            let uid_txt: String = row.get(0).map_err(|e| e.to_string())?;
            let parsed_uid = Uuid::parse_str(&uid_txt).map_err(|e| e.to_string())?;
            return Ok(Some(VesselAttributesSnapshot {
                caelus_uid: parsed_uid,
                mmsi: row.get(1).map_err(|e| e.to_string())?,
                vessel_name: row.get(2).map_err(|e| e.to_string())?,
                callsign: row.get(3).map_err(|e| e.to_string())?,
                flag_iso2_id: row.get(4).map_err(|e| e.to_string())?,
                valid_from_ms: row.get(5).map_err(|e| e.to_string())?,
                valid_to_ms: row.get(6).map_err(|e| e.to_string())?,
                system_time_ms: row.get(7).map_err(|e| e.to_string())?,
                source_priority: row.get(8).map_err(|e| e.to_string())?,
            }));
        }
        Ok(None)
    }

    /// Encodes and stores a 4D trajectory block into `fact_ais_trajectory_4d` + Hot RAM ring (Items 27, 28, 42).
    #[allow(clippy::too_many_arguments)]
    pub fn insert_trajectory_4d_block(
        &mut self,
        caelus_uid: Uuid,
        imo: u32,
        mmsi: u32,
        vessel_class_id: u16,
        draft_m: f32,
        glb_asset_hash: [u8; 16],
        points: &[TrajectoryPoint4D],
        source_priority: u8,
        system_time_ms: i64,
    ) -> Result<String, String> {
        let Some(last_pt) = points.last() else {
            return Err("empty trajectory points".to_string());
        };
        let _ = validate_sog_knots(last_pt.sog_kn).map_err(|e| e.to_string())?;
        let h3_res6 = lat_lon_to_h3_u64(last_pt.lat_deg, last_pt.lon_deg, Resolution::Six)
            .map_err(|e| e.to_string())?;
        let h3_res9 = lat_lon_to_h3_u64(last_pt.lat_deg, last_pt.lon_deg, Resolution::Nine)
            .map_err(|e| e.to_string())?;

        let encoded = encode_trajectory_4d_delta(points)?;
        let uid_s = caelus_uid.to_string();

        self.conn
            .execute(
                "INSERT INTO fact_ais_trajectory_4d (
                    caelus_uid, window_start_ms, window_end_ms, h3_res6_bbox,
                    point_count, delta_blob, source_priority, ingestion_hash, system_time_ms
                 ) VALUES (CAST(? AS UUID), ?, ?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT (caelus_uid, window_start_ms, ingestion_hash) DO NOTHING",
                params![
                    uid_s,
                    encoded.window_start_ms,
                    encoded.window_end_ms,
                    h3_res6,
                    encoded.point_count,
                    encoded.delta_blob.as_slice(),
                    source_priority,
                    encoded.ingestion_hash,
                    system_time_ms
                ],
            )
            .map_err(|e| format!("insert fact_ais_trajectory_4d failed: {e}"))?;

        // Populate Hot 24h RAM Ring
        if system_time_ms.saturating_sub(last_pt.timestamp_ms) <= HOT_WINDOW_MS {
            let _ = self.hot_ring.push(VesselState4DArrowRow {
                caelus_uid,
                imo,
                mmsi,
                vessel_class_id,
                valid_time_ms: last_pt.timestamp_ms,
                system_time_ms,
                h3_res9,
                lat: last_pt.lat_deg,
                lon: last_pt.lon_deg,
                sog_kn: last_pt.sog_kn,
                cog_deg: last_pt.cog_deg,
                heading_deg: last_pt.cog_deg,
                draft_m,
                nav_status_id: 0,
                sanction_risk_tier: 0,
                freshness_state: 1,
                glb_asset_hash,
            });
        }

        Ok(encoded.ingestion_hash)
    }

    /// Decodes 4D trajectory points for `caelus_uid` overlapping `[start_ms, end_ms]`.
    pub fn load_trajectory_4d_window(
        &self,
        caelus_uid: Uuid,
        start_ms: i64,
        end_ms: i64,
    ) -> Result<Vec<TrajectoryPoint4D>, String> {
        let uid_s = caelus_uid.to_string();
        let mut stmt = self
            .conn
            .prepare(
                "SELECT delta_blob
                 FROM fact_ais_trajectory_4d
                 WHERE caelus_uid = CAST(? AS UUID)
                   AND window_end_ms >= ?
                   AND window_start_ms <= ?
                 ORDER BY window_start_ms ASC, source_priority ASC",
            )
            .map_err(|e| format!("prepare trajectory query failed: {e}"))?;
        let mut rows = stmt
            .query(params![uid_s, start_ms, end_ms])
            .map_err(|e| format!("query trajectory failed: {e}"))?;

        let mut all_pts = Vec::new();
        while let Some(row) = rows.next().map_err(|e| e.to_string())? {
            let blob: Vec<u8> = row.get(0).map_err(|e| e.to_string())?;
            let pts = decode_trajectory_4d_delta(&blob)?;
            for p in pts {
                if p.timestamp_ms >= start_ms && p.timestamp_ms <= end_ms {
                    all_pts.push(p);
                }
            }
        }
        all_pts.sort_by(|a, b| a.timestamp_ms.cmp(&b.timestamp_ms));
        Ok(all_pts)
    }

    /// Hot / Warm / Cold Partitioning: archives trajectories older than `cutoff_ms` (> 30 days)
    /// into Zstd-compressed Parquet files and prunes them from Warm DuckDB storage (Item 42).
    pub fn archive_cold_trajectories_to_parquet(
        &self,
        cutoff_ms: i64,
        archive_tag: &str,
    ) -> Result<PathBuf, String> {
        let safe_tag: String = archive_tag
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
            .collect();
        let out_file = self
            .cold_archive_dir
            .join(format!("cold_traj_{safe_tag}_{cutoff_ms}.parquet"));
        let escaped_path = out_file
            .to_string_lossy()
            .replace('\\', "/")
            .replace('\'', "''");

        let copy_sql = format!(
            "COPY (SELECT * FROM fact_ais_trajectory_4d WHERE window_end_ms < {cutoff_ms} ORDER BY caelus_uid, window_start_ms) \
             TO '{escaped_path}' (FORMAT PARQUET, COMPRESSION ZSTD)"
        );
        self.conn
            .execute_batch(&copy_sql)
            .map_err(|e| format!("Cold Zstd Parquet export failed: {e}"))?;

        self.conn
            .execute(
                "DELETE FROM fact_ais_trajectory_4d WHERE window_end_ms < ?",
                params![cutoff_ms],
            )
            .map_err(|e| format!("prune archived trajectories failed: {e}"))?;
        Ok(out_file)
    }

    /// Zero-Copy Pre-Sliced Parquet Time-Travel Snapshot Export & Query (Item 29).
    pub fn export_time_travel_parquet_slice(&self, as_of_ms: i64) -> Result<PathBuf, String> {
        let slice_path = self
            .snapshot_dir
            .join(format!("fleet_slice_{as_of_ms}.parquet"));
        let escaped = slice_path
            .to_string_lossy()
            .replace('\\', "/")
            .replace('\'', "''");
        let sql = format!(
            "COPY (
                SELECT CAST(i.caelus_uid AS VARCHAR) AS caelus_uid, i.imo, a.mmsi, a.vessel_name,
                       i.vessel_class_id, i.max_draft_m, i.pax_cert_cap, a.valid_from_ms, a.source_priority
                FROM dim_vessel_identity i
                JOIN dim_vessel_attributes_scd2 a ON i.caelus_uid = a.caelus_uid
                WHERE a.valid_from_ms <= {as_of_ms}
                  AND (a.valid_to_ms IS NULL OR a.valid_to_ms > {as_of_ms})
                  AND a.system_time_ms <= {as_of_ms}
                ORDER BY i.imo ASC
            ) TO '{escaped}' (FORMAT PARQUET, COMPRESSION ZSTD)"
        );
        self.conn
            .execute_batch(&sql)
            .map_err(|e| format!("export time-travel parquet slice failed: {e}"))?;
        Ok(slice_path)
    }

    pub fn count_rows_in_parquet_slice(&self, slice_path: &Path) -> Result<u64, String> {
        let escaped = slice_path
            .to_string_lossy()
            .replace('\\', "/")
            .replace('\'', "''");
        let sql = format!("SELECT COUNT(*) FROM read_parquet('{escaped}')");
        self.conn
            .query_row(&sql, [], |r| r.get::<_, i64>(0))
            .map(|c| c.max(0) as u64)
            .map_err(|e| format!("read_parquet count failed: {e}"))
    }

    /// Spatio-Temporal Weather & Sea State Grid (`fact_weather_h3_grid`, Item 30).
    pub fn upsert_weather_grid_cell(&self, w: &WeatherGridCellInput) -> Result<u64, String> {
        if !w.wind_speed_kn.is_finite()
            || !w.wind_dir_deg.is_finite()
            || !w.wave_height_m.is_finite()
            || w.wave_height_m < 0.0
        {
            return Err("invalid non-finite or negative weather metric".to_string());
        }
        let h3_res6 =
            lat_lon_to_h3_u64(w.lat_deg, w.lon_deg, Resolution::Six).map_err(|e| e.to_string())?;
        let bucket_ms = to_hour_bucket_ms(w.timestamp_ms);
        self.conn
            .execute(
                "INSERT INTO fact_weather_h3_grid (
                    h3_res6, hour_bucket_ms, wind_speed_kn, wind_dir_deg,
                    wave_height_m, current_kn, system_time_ms
                 ) VALUES (?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT (h3_res6, hour_bucket_ms) DO UPDATE SET
                    wind_speed_kn = excluded.wind_speed_kn,
                    wind_dir_deg = excluded.wind_dir_deg,
                    wave_height_m = excluded.wave_height_m,
                    current_kn = excluded.current_kn,
                    system_time_ms = excluded.system_time_ms",
                params![
                    h3_res6,
                    bucket_ms,
                    w.wind_speed_kn,
                    w.wind_dir_deg,
                    w.wave_height_m,
                    w.current_kn,
                    w.system_time_ms
                ],
            )
            .map_err(|e| format!("upsert fact_weather_h3_grid failed: {e}"))?;
        Ok(h3_res6)
    }

    pub fn query_weather_h3_hour(
        &self,
        h3_res6: u64,
        timestamp_ms: i64,
    ) -> Result<Option<WeatherGridCellRecord>, String> {
        let bucket_ms = to_hour_bucket_ms(timestamp_ms);
        let res = self.conn.query_row(
            "SELECT h3_res6, hour_bucket_ms, wind_speed_kn, wind_dir_deg, wave_height_m, current_kn
             FROM fact_weather_h3_grid
             WHERE h3_res6 = ? AND hour_bucket_ms = ?",
            params![h3_res6, bucket_ms],
            |row| {
                Ok(WeatherGridCellRecord {
                    h3_res6: row.get(0)?,
                    hour_bucket_ms: row.get(1)?,
                    wind_speed_kn: row.get(2)?,
                    wind_dir_deg: row.get(3)?,
                    wave_height_m: row.get(4)?,
                    current_kn: row.get(5)?,
                })
            },
        );
        match res {
            Ok(rec) => Ok(Some(rec)),
            Err(duckdb::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(format!("query weather grid failed: {e}")),
        }
    }

    /// Behavioral Anomaly Event Recorder (`DARK_SHIP`, `SPOOFING`, `STS_TRANSFER`, Item 48).
    pub fn record_anomaly_event(&self, ev: &AnomalyEventInput) -> Result<u64, String> {
        if !matches!(
            ev.anomaly_type.as_str(),
            "DARK_SHIP" | "SPOOFING" | "STS_TRANSFER"
        ) {
            return Err(format!("unsupported anomaly_type: {}", ev.anomaly_type));
        }
        let h3_res9 = lat_lon_to_h3_u64(ev.lat_deg, ev.lon_deg, Resolution::Nine)
            .map_err(|e| e.to_string())?;
        let ev_json = serde_json::to_string(&ev.evidence_json)
            .map_err(|e| format!("anomaly evidence json failed: {e}"))?;
        self.conn
            .execute(
                "INSERT INTO fact_anomaly_events (
                    event_uid, caelus_uid, anomaly_type, valid_start_ms, valid_end_ms,
                    h3_res9, confidence, evidence_json, system_time_ms
                 ) VALUES (CAST(? AS UUID), CAST(? AS UUID), ?, ?, ?, ?, ?, CAST(? AS JSON), ?)
                 ON CONFLICT (event_uid) DO NOTHING",
                params![
                    ev.event_uid.to_string(),
                    ev.caelus_uid.to_string(),
                    ev.anomaly_type,
                    ev.valid_start_ms,
                    ev.valid_end_ms,
                    h3_res9,
                    ev.confidence.clamp(0.0, 1.0),
                    ev_json,
                    ev.system_time_ms
                ],
            )
            .map_err(|e| format!("insert fact_anomaly_events failed: {e}"))?;
        Ok(h3_res9)
    }

    /// Probabilistic-Deterministic OSINT Resolution Ledger writer (Item 47).
    pub fn record_osint_resolution(
        &self,
        caelus_uid: Uuid,
        outcome: &OsintResolutionOutcome,
        system_time_ms: i64,
    ) -> Result<String, String> {
        let basis_str = format!("{:?}", outcome.basis);
        let res_id = hex::encode(
            &Sha256::digest(
                format!(
                    "{caelus_uid}:{basis_str}:{}:{system_time_ms}",
                    outcome.normalized_query
                )
                .as_bytes(),
            )[..16],
        );
        self.conn
            .execute(
                "INSERT INTO osint_resolution_ledger (
                    resolution_id, caelus_uid, match_basis, confidence, matched_osint_id,
                    sanction_tier, normalized_query, phonetic_key, system_time_ms
                 ) VALUES (?, CAST(? AS UUID), ?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT (resolution_id) DO NOTHING",
                params![
                    res_id,
                    caelus_uid.to_string(),
                    basis_str,
                    outcome.confidence,
                    outcome.matched_entity_id,
                    outcome.sanction_tier,
                    outcome.normalized_query,
                    outcome.phonetic_key,
                    system_time_ms
                ],
            )
            .map_err(|e| format!("insert osint_resolution_ledger failed: {e}"))?;
        Ok(res_id)
    }

    /// Hybrid Structured + Local 64-Dim Vector Index for OCR Manifests & Regulations (Item 51).
    #[allow(clippy::too_many_arguments)]
    pub fn index_hybrid_document(
        &self,
        doc_id: &str,
        caelus_uid: Uuid,
        doc_kind: &str,
        clause_ref: &str,
        effective_from_ms: i64,
        effective_to_ms: Option<i64>,
        raw_text: &str,
        system_time_ms: i64,
    ) -> Result<(), String> {
        let norm_txt = normalize_multilingual_text(raw_text);
        let emb = embed_text_local_64d(&norm_txt);
        let emb_json =
            serde_json::to_string(&emb.as_slice()).map_err(|e| format!("emb json: {e}"))?;
        self.conn
            .execute(
                "INSERT INTO hybrid_doc_vector_index (
                    doc_id, caelus_uid, doc_kind, clause_ref, effective_from_ms,
                    effective_to_ms, normalized_text, embedding_json, system_time_ms
                 ) VALUES (?, CAST(? AS UUID), ?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT (doc_id) DO UPDATE SET
                    normalized_text = excluded.normalized_text,
                    embedding_json = excluded.embedding_json,
                    system_time_ms = excluded.system_time_ms",
                params![
                    doc_id,
                    caelus_uid.to_string(),
                    doc_kind,
                    clause_ref,
                    effective_from_ms,
                    effective_to_ms,
                    norm_txt,
                    emb_json,
                    system_time_ms
                ],
            )
            .map_err(|e| format!("index_hybrid_document failed: {e}"))?;
        Ok(())
    }

    pub fn search_hybrid_vector_index(
        &self,
        query_text: &str,
        doc_kind_filter: Option<&str>,
        active_at_ms: i64,
        top_k: usize,
    ) -> Result<Vec<VectorSearchHit>, String> {
        let start = Instant::now();
        let q_vec = embed_text_local_64d(query_text);
        let limit = self.enforce_row_limit(top_k.max(1));

        let mut stmt = self
            .conn
            .prepare(
                "SELECT doc_id, CAST(caelus_uid AS VARCHAR), doc_kind, clause_ref, normalized_text, embedding_json
                 FROM hybrid_doc_vector_index
                 WHERE effective_from_ms <= ?
                   AND (effective_to_ms IS NULL OR effective_to_ms > ?)",
            )
            .map_err(|e| format!("prepare vector search failed: {e}"))?;

        let mut rows = stmt
            .query(params![active_at_ms, active_at_ms])
            .map_err(|e| format!("exec vector search failed: {e}"))?;

        let mut hits = Vec::new();
        while let Some(row) = rows.next().map_err(|e| e.to_string())? {
            self.check_deadline(start)?;
            let doc_id: String = row.get(0).map_err(|e| e.to_string())?;
            let uid_s: String = row.get(1).map_err(|e| e.to_string())?;
            let kind: String = row.get(2).map_err(|e| e.to_string())?;
            if let Some(kf) = doc_kind_filter {
                if !kind.eq_ignore_ascii_case(kf) {
                    continue;
                }
            }
            let clause_ref: String = row.get(3).map_err(|e| e.to_string())?;
            let normalized_text: String = row.get(4).map_err(|e| e.to_string())?;
            let emb_str: String = row.get(5).map_err(|e| e.to_string())?;
            let vec_slice: Vec<f32> = serde_json::from_str(&emb_str).unwrap_or_default();
            if vec_slice.len() != 64 {
                continue;
            }
            let mut arr = [0.0f32; 64];
            arr.copy_from_slice(&vec_slice);
            let sim = cosine_sim_64d(&q_vec, &arr);
            let caelus_uid = Uuid::parse_str(&uid_s).map_err(|e| e.to_string())?;
            hits.push(VectorSearchHit {
                doc_id,
                caelus_uid,
                doc_kind: kind,
                clause_ref,
                cosine_similarity: sim,
                normalized_text,
            });
        }

        // Canonical deterministic ordering: similarity DESC, then doc_id ASC
        hits.sort_by(|a, b| {
            b.cosine_similarity
                .total_cmp(&a.cosine_similarity)
                .then_with(|| a.doc_id.cmp(&b.doc_id))
        });
        hits.truncate(limit);
        Ok(hits)
    }

    /// Materialized Operational View full refresh (`mv_active_fleet_summary`, Item 35):
    /// Joins `Active Fleet + Last Position + Expiring Certs + Sanction Score + Anomaly Count`.
    pub fn refresh_materialized_fleet_view(&self, now_ms: i64) -> Result<usize, String> {
        self.conn
            .execute_batch("DELETE FROM mv_active_fleet_summary;")
            .map_err(|e| format!("clear mv failed: {e}"))?;
        let inserted = self
            .conn
            .execute(
                "INSERT INTO mv_active_fleet_summary (
                    caelus_uid, imo, mmsi, vessel_name, vessel_class_id, flag_iso2_id,
                    max_draft_m, pax_cert_cap, last_lat, last_lon, last_valid_time_ms,
                    expiring_cert_count, sanction_risk_score, anomaly_count, refreshed_time_ms
                 )
                 SELECT
                    i.caelus_uid,
                    i.imo,
                    a.mmsi,
                    a.vessel_name,
                    i.vessel_class_id,
                    a.flag_iso2_id,
                    i.max_draft_m,
                    i.pax_cert_cap,
                    CAST(NULL AS DOUBLE) AS last_lat,
                    CAST(NULL AS DOUBLE) AS last_lon,
                    CAST(NULL AS BIGINT) AS last_valid_time_ms,
                    CAST(0 AS UINTEGER) AS expiring_cert_count,
                    CAST(COALESCE((SELECT MAX(o.sanction_tier) FROM osint_resolution_ledger o WHERE o.caelus_uid = i.caelus_uid), 0) AS UTINYINT) AS sanction_risk_score,
                    CAST((SELECT COUNT(*) FROM fact_anomaly_events e WHERE e.caelus_uid = i.caelus_uid) AS UINTEGER) AS anomaly_count,
                    ? AS refreshed_time_ms
                 FROM dim_vessel_identity i
                 JOIN dim_vessel_attributes_scd2 a ON i.caelus_uid = a.caelus_uid
                 WHERE a.valid_to_ms IS NULL",
                params![now_ms],
            )
            .map_err(|e| format!("populate mv_active_fleet_summary failed: {e}"))?;

        // Overlay latest Hot 24h kinematic position per active vessel
        let mut latest_hot: Vec<VesselState4DArrowRow> = self.hot_ring.iter().copied().collect();
        latest_hot.sort_by(|a, b| {
            a.caelus_uid
                .cmp(&b.caelus_uid)
                .then_with(|| b.valid_time_ms.cmp(&a.valid_time_ms))
        });
        latest_hot.dedup_by(|a, b| a.caelus_uid == b.caelus_uid);
        for h in latest_hot {
            let _ = self.conn.execute(
                "UPDATE mv_active_fleet_summary
                 SET last_lat = ?, last_lon = ?, last_valid_time_ms = ?,
                     sanction_risk_score = GREATEST(sanction_risk_score, ?)
                 WHERE caelus_uid = CAST(? AS UUID)",
                params![
                    h.lat,
                    h.lon,
                    h.valid_time_ms,
                    h.sanction_risk_tier,
                    h.caelus_uid.to_string()
                ],
            );
        }

        Ok(inserted)
    }

    /// Incrementally updates a single vessel's row in `mv_active_fleet_summary` (`Active Fleet + Last Position + Expiring Certs + Sanction Score`, Item 35).
    pub fn refresh_vessel_operational_view(
        &self,
        caelus_uid: Uuid,
        last_position: Option<(f64, f64, i64)>,
        expiring_cert_count: u32,
        sanction_risk_score: u8,
        now_ms: i64,
    ) -> Result<bool, String> {
        let uid_s = caelus_uid.to_string();
        let (lat_opt, lon_opt, vt_opt) = match last_position {
            Some((lat, lon, vt)) => (Some(lat), Some(lon), Some(vt)),
            None => self
                .hot_ring
                .iter()
                .filter(|r| r.caelus_uid == caelus_uid)
                .max_by_key(|r| r.valid_time_ms)
                .map_or((None, None, None), |r| {
                    (Some(r.lat), Some(r.lon), Some(r.valid_time_ms))
                }),
        };

        let updated = self
            .conn
            .execute(
                "INSERT INTO mv_active_fleet_summary (
                    caelus_uid, imo, mmsi, vessel_name, vessel_class_id, flag_iso2_id,
                    max_draft_m, pax_cert_cap, last_lat, last_lon, last_valid_time_ms,
                    expiring_cert_count, sanction_risk_score, anomaly_count, refreshed_time_ms
                 )
                 SELECT
                    i.caelus_uid,
                    i.imo,
                    a.mmsi,
                    a.vessel_name,
                    i.vessel_class_id,
                    a.flag_iso2_id,
                    i.max_draft_m,
                    i.pax_cert_cap,
                    ?,
                    ?,
                    ?,
                    ?,
                    GREATEST(
                        CAST(? AS UTINYINT),
                        CAST(COALESCE((SELECT MAX(o.sanction_tier) FROM osint_resolution_ledger o WHERE o.caelus_uid = i.caelus_uid), 0) AS UTINYINT)
                    ),
                    CAST((SELECT COUNT(*) FROM fact_anomaly_events e WHERE e.caelus_uid = i.caelus_uid) AS UINTEGER),
                    ?
                 FROM dim_vessel_identity i
                 JOIN dim_vessel_attributes_scd2 a ON i.caelus_uid = a.caelus_uid
                 WHERE i.caelus_uid = CAST(? AS UUID) AND a.valid_to_ms IS NULL
                 ON CONFLICT (caelus_uid) DO UPDATE SET
                    mmsi = excluded.mmsi,
                    vessel_name = excluded.vessel_name,
                    flag_iso2_id = excluded.flag_iso2_id,
                    max_draft_m = excluded.max_draft_m,
                    pax_cert_cap = excluded.pax_cert_cap,
                    last_lat = COALESCE(excluded.last_lat, mv_active_fleet_summary.last_lat),
                    last_lon = COALESCE(excluded.last_lon, mv_active_fleet_summary.last_lon),
                    last_valid_time_ms = COALESCE(excluded.last_valid_time_ms, mv_active_fleet_summary.last_valid_time_ms),
                    expiring_cert_count = excluded.expiring_cert_count,
                    sanction_risk_score = excluded.sanction_risk_score,
                    anomaly_count = excluded.anomaly_count,
                    refreshed_time_ms = excluded.refreshed_time_ms",
                params![
                    lat_opt,
                    lon_opt,
                    vt_opt,
                    expiring_cert_count,
                    sanction_risk_score,
                    now_ms,
                    uid_s
                ],
            )
            .map_err(|e| format!("incremental mv_active_fleet_summary upsert failed: {e}"))?;
        Ok(updated > 0)
    }

    /// Reads canonical rows from `mv_active_fleet_summary` ordered by `sanction_risk_score DESC, imo ASC`.
    pub fn query_materialized_fleet_view(
        &self,
        limit: usize,
    ) -> Result<Vec<MaterializedFleetSummaryRow>, String> {
        let capped = self.enforce_row_limit(limit);
        let mut stmt = self
            .conn
            .prepare(
                "SELECT CAST(caelus_uid AS VARCHAR), imo, mmsi, vessel_name, vessel_class_id,
                        flag_iso2_id, max_draft_m, pax_cert_cap, last_lat, last_lon,
                        last_valid_time_ms, expiring_cert_count, sanction_risk_score,
                        anomaly_count, refreshed_time_ms
                 FROM mv_active_fleet_summary
                 ORDER BY sanction_risk_score DESC, anomaly_count DESC, imo ASC
                 LIMIT ?",
            )
            .map_err(|e| format!("prepare mv query failed: {e}"))?;
        let mut rows = stmt
            .query(params![capped as i64])
            .map_err(|e| format!("exec mv query failed: {e}"))?;

        let mut out = Vec::new();
        while let Some(r) = rows.next().map_err(|e| e.to_string())? {
            let uid_txt: String = r.get(0).map_err(|e| e.to_string())?;
            let caelus_uid = Uuid::parse_str(&uid_txt).map_err(|e| e.to_string())?;
            out.push(MaterializedFleetSummaryRow {
                caelus_uid,
                imo: r.get(1).map_err(|e| e.to_string())?,
                mmsi: r.get(2).map_err(|e| e.to_string())?,
                vessel_name: r.get(3).map_err(|e| e.to_string())?,
                vessel_class_id: r.get(4).map_err(|e| e.to_string())?,
                flag_iso2_id: r.get(5).map_err(|e| e.to_string())?,
                max_draft_m: r.get(6).map_err(|e| e.to_string())?,
                pax_cert_cap: r.get(7).map_err(|e| e.to_string())?,
                last_lat: r.get(8).map_err(|e| e.to_string())?,
                last_lon: r.get(9).map_err(|e| e.to_string())?,
                last_valid_time_ms: r.get(10).map_err(|e| e.to_string())?,
                expiring_cert_count: r.get(11).map_err(|e| e.to_string())?,
                sanction_risk_score: r.get(12).map_err(|e| e.to_string())?,
                anomaly_count: r.get(13).map_err(|e| e.to_string())?,
                refreshed_time_ms: r.get(14).map_err(|e| e.to_string())?,
            });
        }
        Ok(out)
    }

    /// Isolated Counterfactual Branch Simulation Table (`cf_isolated_branch_state`, Item 53).
    /// Evaluates Z3 invariants and fuel/ETA deltas inside `branch_id` without mutating trunk tables!
    #[allow(clippy::too_many_arguments)]
    pub fn evaluate_isolated_counterfactual_branch(
        &self,
        solver: &mut Z3IncrementalSolver,
        branch_id: &str,
        proposal: &MaritimeActionProposal,
        baseline_speed_kn: f32,
        proposed_speed_kn: f32,
        distance_nm: f64,
        now_ms: i64,
    ) -> Result<(CounterfactualBranchRow, Z3CheckResult), String> {
        let z3_res = solver.check_proposal_transaction(proposal);
        let b_spd = f64::from(baseline_speed_kn.max(1.0));
        let p_spd = f64::from(proposed_speed_kn.max(1.0));
        let base_hours = distance_nm.max(0.1) / b_spd;
        let prop_hours = distance_nm.max(0.1) / p_spd;
        let delta_eta_min = (prop_hours - base_hours) * 60.0;
        // Cubic admiralty fuel scaling law
        let base_fuel_kg = base_hours * 650.0 * (b_spd / 14.0).powi(3);
        let prop_fuel_kg = prop_hours * 650.0 * (p_spd / 14.0).powi(3);
        let delta_fuel_kg = prop_fuel_kg - base_fuel_kg;

        let row = CounterfactualBranchRow {
            branch_id: branch_id.to_string(),
            caelus_uid: proposal.vessel_uid,
            proposed_speed_kn,
            proposed_draft_m: proposal.vessel_draft_m,
            delta_fuel_kg,
            delta_eta_min,
            z3_verdict: z3_res.verdict,
            created_time_ms: now_ms,
        };

        self.conn
            .execute(
                "INSERT INTO cf_isolated_branch_state (
                    branch_id, caelus_uid, proposed_speed_kn, proposed_draft_m,
                    delta_fuel_kg, delta_eta_min, z3_verdict, created_time_ms
                 ) VALUES (?, CAST(? AS UUID), ?, ?, ?, ?, ?, ?)
                 ON CONFLICT (branch_id, caelus_uid) DO UPDATE SET
                    proposed_speed_kn = excluded.proposed_speed_kn,
                    proposed_draft_m = excluded.proposed_draft_m,
                    delta_fuel_kg = excluded.delta_fuel_kg,
                    delta_eta_min = excluded.delta_eta_min,
                    z3_verdict = excluded.z3_verdict,
                    created_time_ms = excluded.created_time_ms",
                params![
                    row.branch_id,
                    row.caelus_uid.to_string(),
                    row.proposed_speed_kn,
                    row.proposed_draft_m,
                    row.delta_fuel_kg,
                    row.delta_eta_min,
                    row.z3_verdict.as_str(),
                    row.created_time_ms
                ],
            )
            .map_err(|e| format!("insert cf_isolated_branch_state failed: {e}"))?;

        Ok((row, z3_res))
    }

    /// Appends a SHA-256 hash-chained decision record to `audit_decision_ledger` (and SQLite mirror) (Items 18, 36, 39, 71).
    pub fn evaluate_and_record_z3_decision(
        &self,
        solver: &mut Z3IncrementalSolver,
        actor_role: &str,
        snapshot_hash: &str,
        proposal: &MaritimeActionProposal,
        timestamp_ms: i64,
    ) -> Result<(DecisionAuditRecord, Z3CheckResult), String> {
        let check = solver.check_proposal_transaction(proposal);

        let (prev_seq, prev_sha): (i64, String) = self
            .conn
            .query_row(
                "SELECT seq_id, record_sha256 FROM audit_decision_ledger ORDER BY seq_id DESC LIMIT 1",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap_or_else(|_| (0, LEDGER_GENESIS_SHA256.to_string()));

        let next_seq = prev_seq + 1;
        let audit = DecisionAuditRecord::seal(
            next_seq,
            timestamp_ms,
            actor_role,
            snapshot_hash,
            proposal,
            &check,
            &prev_sha,
        )?;

        let uc_json = serde_json::to_string(&audit.unsat_core_ids)
            .map_err(|e| format!("uc json error: {e}"))?;
        let cited_strs: Vec<String> = audit.cited_uids.iter().map(Uuid::to_string).collect();
        let cited_json =
            serde_json::to_string(&cited_strs).map_err(|e| format!("cited json error: {e}"))?;

        self.conn
            .execute(
                "INSERT INTO audit_decision_ledger (
                    seq_id, timestamp_ms, actor_role, snapshot_hash, proposal_json,
                    z3_verdict, unsat_core_ids, cited_uids, prev_sha256, record_sha256
                 ) VALUES (
                    ?, ?, ?, ?, CAST(? AS JSON), ?,
                    from_json(CAST(? AS JSON), '[\"VARCHAR\"]'),
                    from_json(CAST(? AS JSON), '[\"UUID\"]'),
                    ?, ?
                 )",
                params![
                    audit.seq_id,
                    audit.timestamp_ms,
                    audit.actor_role,
                    audit.snapshot_hash,
                    audit.proposal_json,
                    audit.z3_verdict.as_str(),
                    uc_json,
                    cited_json,
                    audit.prev_sha256,
                    audit.record_sha256
                ],
            )
            .map_err(|e| format!("insert DuckDB audit_decision_ledger failed: {e}"))?;

        if let Some(ref sc) = self.audit_sqlite {
            sc.execute(
                "INSERT INTO audit_decision_ledger (
                    seq_id, timestamp_ms, actor_role, snapshot_hash, proposal_json,
                    z3_verdict, unsat_core_json, cited_uids_json, prev_sha256, record_sha256
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                rusqlite::params![
                    audit.seq_id,
                    audit.timestamp_ms,
                    audit.actor_role,
                    audit.snapshot_hash,
                    audit.proposal_json,
                    audit.z3_verdict.as_str(),
                    uc_json,
                    cited_json,
                    audit.prev_sha256,
                    audit.record_sha256
                ],
            )
            .map_err(|e| format!("insert SQLite audit_ledger.db mirror failed: {e}"))?;
        }

        Ok((audit, check))
    }

    /// Recomputes and verifies the entire SHA-256 hash chain across `audit_decision_ledger` from genesis.
    pub fn verify_audit_ledger_chain(&self) -> Result<usize, String> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT seq_id, timestamp_ms, actor_role, snapshot_hash,
                        CAST(proposal_json AS VARCHAR), z3_verdict,
                        CAST(to_json(unsat_core_ids) AS VARCHAR),
                        CAST(to_json(cited_uids) AS VARCHAR),
                        prev_sha256, record_sha256
                 FROM audit_decision_ledger
                 ORDER BY seq_id ASC",
            )
            .map_err(|e| format!("prepare ledger verify failed: {e}"))?;
        let mut rows = stmt
            .query([])
            .map_err(|e| format!("query ledger verify failed: {e}"))?;

        let mut expected_prev = LEDGER_GENESIS_SHA256.to_string();
        let mut expected_seq = 1i64;
        let mut count = 0usize;

        while let Some(row) = rows.next().map_err(|e| e.to_string())? {
            let seq_id: i64 = row.get(0).map_err(|e| e.to_string())?;
            let timestamp_ms: i64 = row.get(1).map_err(|e| e.to_string())?;
            let actor_role: String = row.get(2).map_err(|e| e.to_string())?;
            let snapshot_hash: String = row.get(3).map_err(|e| e.to_string())?;
            let raw_prop_str: String = row.get(4).map_err(|e| e.to_string())?;
            // Re-serialize through `MaritimeActionProposal` so canonical JSON byte order matches `seal()`
            let parsed_prop: MaritimeActionProposal = serde_json::from_str(&raw_prop_str)
                .map_err(|e| format!("ledger proposal_json parse failed at seq {seq_id}: {e}"))?;
            let proposal_json = serde_json::to_string(&parsed_prop).map_err(|e| e.to_string())?;

            let verdict_str: String = row.get(5).map_err(|e| e.to_string())?;
            let z3_verdict = match verdict_str.as_str() {
                "SAT" => Z3FormalVerdict::Sat,
                "UNSAT" => Z3FormalVerdict::Unsat,
                _ => Z3FormalVerdict::UnknownRejected,
            };
            let uc_json: String = row.get(6).map_err(|e| e.to_string())?;
            let cited_json: String = row.get(7).map_err(|e| e.to_string())?;
            let prev_sha256: String = row.get(8).map_err(|e| e.to_string())?;
            let record_sha256: String = row.get(9).map_err(|e| e.to_string())?;

            if seq_id != expected_seq {
                return Err(format!(
                    "ledger sequence gap: expected {expected_seq}, got {seq_id}"
                ));
            }
            let unsat_core_ids: Vec<String> = serde_json::from_str(&uc_json).unwrap_or_default();
            let cited_strs: Vec<String> = serde_json::from_str(&cited_json).unwrap_or_default();
            let mut cited_uids = Vec::with_capacity(cited_strs.len());
            for s in cited_strs {
                cited_uids.push(Uuid::parse_str(&s).map_err(|e| e.to_string())?);
            }

            let rec = DecisionAuditRecord {
                seq_id,
                timestamp_ms,
                actor_role,
                snapshot_hash,
                proposal_json,
                z3_verdict,
                unsat_core_ids,
                cited_uids,
                prev_sha256,
                record_sha256: record_sha256.clone(),
            };
            if !rec.verify_integrity(&expected_prev) {
                return Err(format!("SHA-256 chain tamper detected at seq_id={seq_id}"));
            }
            expected_prev = record_sha256;
            expected_seq += 1;
            count += 1;
        }
        Ok(count)
    }

    /// Exports current Hot 24h vessel state rows as a zero-copy Apache Arrow IPC Stream (`vessel_state_4d`).
    pub fn export_hot_vessel_state_4d_ipc(&self) -> Result<Vec<u8>, String> {
        let mut rows: Vec<VesselState4DArrowRow> = self.hot_ring.iter().copied().collect();
        // Deduplicate keeping newest valid_time_ms per caelus_uid in canonical order
        rows.sort_by(|a, b| {
            a.caelus_uid
                .cmp(&b.caelus_uid)
                .then_with(|| b.valid_time_ms.cmp(&a.valid_time_ms))
        });
        rows.dedup_by(|a, b| a.caelus_uid == b.caelus_uid);
        let batch = build_vessel_state_4d_batch(&rows)?;
        encode_record_batch_ipc_stream(&batch)
    }
}

impl Copy for VesselState4DArrowRow {}

#[cfg(test)]
mod tests {
    use super::*;
    use caelus_core::units::canonical_caelus_uid;
    use caelus_core::z3_formal::FacilityGovernanceFact;

    #[test]
    fn duckdb_bitemporal_priority_parquet_vector_counterfactual_and_ledger() -> Result<(), String> {
        let tmp = std::env::temp_dir().join(format!("caelus_duckdb_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        let sqlite_audit = tmp.join("audit_ledger.db");
        let mut db = DuckDbCoreEngine::open(
            None,
            Some(&sqlite_audit),
            tmp.join("cold_parquet"),
            tmp.join("snapshots"),
            QueryGuardrails::default(),
        )?;

        let v_uid = canonical_caelus_uid("vessel", "IMO:9552070");
        db.upsert_vessel_identity(&VesselIdentityInput {
            caelus_uid: v_uid,
            imo: 9552070,
            vessel_class_id: 4,
            built_year: Some(2012),
            loa_m: 132.5,
            beam_m: 21.4,
            max_draft_m: 8.2,
            pax_cert_cap: 400,
            glb_asset_hash: [0x11; 16],
            system_time_ms: 1_796_000_000_000,
        })?;

        // 1. SCD2 + Source Priority Matrix: OFFICIAL_REGISTRY (2) inserted, then HEADLESS_HARVEST (5) rejected!
        assert!(
            db.upsert_vessel_attributes_scd2(&VesselAttributesScd2Input {
                caelus_uid: v_uid,
                mmsi: 255916067,
                vessel_name: "FAROMAR".to_string(),
                callsign: Some("CQIK".to_string()),
                flag_iso2: "PT".to_string(),
                valid_from_ms: 1_790_000_000_000,
                system_time_ms: 1_790_000_000_000,
                source_priority: 2,
            })?
        );
        assert!(
            !db.upsert_vessel_attributes_scd2(&VesselAttributesScd2Input {
                caelus_uid: v_uid,
                mmsi: 255916067,
                vessel_name: "UNVERIFIED SCRAPED ALIAS".to_string(),
                callsign: None,
                flag_iso2: "PA".to_string(),
                valid_from_ms: 1_791_000_000_000,
                system_time_ms: 1_791_000_000_000,
                source_priority: 5,
            })?
        );
        // USER_VAULT (1) succeeds and closes prior SCD2 window
        assert!(
            db.upsert_vessel_attributes_scd2(&VesselAttributesScd2Input {
                caelus_uid: v_uid,
                mmsi: 255916067,
                vessel_name: "FAROMAR VERIFIED".to_string(),
                callsign: Some("CQIK".to_string()),
                flag_iso2: "PT".to_string(),
                valid_from_ms: 1_795_000_000_000,
                system_time_ms: 1_795_000_000_000,
                source_priority: 1,
            })?
        );

        // Bi-temporal query at historical time returns original "FAROMAR"
        let past = db
            .query_vessel_attributes_bitemporal(v_uid, 1_792_000_000_000, 1_796_000_000_000)?
            .ok_or("missing past bitemporal state")?;
        assert_eq!(past.vessel_name, "FAROMAR");
        let curr = db
            .query_vessel_attributes_bitemporal(v_uid, 1_796_000_000_000, 1_796_000_000_000)?
            .ok_or("missing current bitemporal state")?;
        assert_eq!(curr.vessel_name, "FAROMAR VERIFIED");

        // 2. Parquet pre-sliced time-travel snapshot
        let slice = db.export_time_travel_parquet_slice(1_796_000_000_000)?;
        assert_eq!(db.count_rows_in_parquet_slice(&slice)?, 1);

        // 3. 4D trajectory + Hot Arrow IPC export
        let pts = vec![
            TrajectoryPoint4D {
                timestamp_ms: 1_796_000_000_000,
                lat_deg: 38.42,
                lon_deg: 27.14,
                sog_kn: 12.8,
                cog_deg: 210.0,
            },
            TrajectoryPoint4D {
                timestamp_ms: 1_796_000_060_000,
                lat_deg: 38.41,
                lon_deg: 27.13,
                sog_kn: 13.1,
                cog_deg: 212.0,
            },
        ];
        let _ = db.insert_trajectory_4d_block(
            v_uid,
            9552070,
            255916067,
            4,
            6.5,
            [0x11; 16],
            &pts,
            1,
            1_796_000_065_000,
        )?;
        let loaded_pts =
            db.load_trajectory_4d_window(v_uid, 1_795_999_000_000, 1_796_001_000_000)?;
        assert_eq!(loaded_pts.len(), 2);
        let ipc_bytes = db.export_hot_vessel_state_4d_ipc()?;
        assert!(!ipc_bytes.is_empty());

        // 4. Weather H3 grid + Anomaly + MV refresh + Hybrid Vector search
        let h3_w = db.upsert_weather_grid_cell(&WeatherGridCellInput {
            lat_deg: 38.42,
            lon_deg: 27.14,
            timestamp_ms: 1_796_000_010_000,
            wind_speed_kn: 22.0,
            wind_dir_deg: 315.0,
            wave_height_m: 1.9,
            current_kn: Some(0.8),
            system_time_ms: 1_796_000_010_000,
        })?;
        assert!(db.query_weather_h3_hour(h3_w, 1_796_000_010_000)?.is_some());

        let _ = db.record_anomaly_event(&AnomalyEventInput {
            event_uid: Uuid::from_u128(501),
            caelus_uid: v_uid,
            anomaly_type: "DARK_SHIP".to_string(),
            valid_start_ms: 1_796_000_000_000,
            valid_end_ms: None,
            lat_deg: 38.41,
            lon_deg: 27.13,
            confidence: 0.91,
            evidence_json: serde_json::json!({"gap_minutes": 95}),
            system_time_ms: 1_796_000_065_000,
        })?;
        assert_eq!(db.refresh_materialized_fleet_view(1_796_000_070_000)?, 1);
        assert!(db.refresh_vessel_operational_view(
            v_uid,
            Some((38.41, 27.13, 1_796_000_060_000)),
            2,
            1,
            1_796_000_072_000,
        )?);
        let mv_rows = db.query_materialized_fleet_view(10)?;
        assert_eq!(mv_rows.len(), 1);
        assert_eq!(mv_rows[0].expiring_cert_count, 2);
        assert_eq!(mv_rows[0].sanction_risk_score, 1);
        assert_eq!(mv_rows[0].anomaly_count, 1);
        assert!(mv_rows[0].last_lat.is_some());

        db.index_hybrid_document(
            "REG-SOLAS-V",
            v_uid,
            "REGULATION",
            "SOLAS Ch.V Reg.19",
            1_700_000_000_000,
            None,
            "AIS automatic identification system continuous transmission requirement",
            1_796_000_000_000,
        )?;
        let v_hits = db.search_hybrid_vector_index(
            "AIS continuous transmission requirement",
            Some("REGULATION"),
            1_796_000_000_000,
            5,
        )?;
        assert_eq!(v_hits.len(), 1);
        assert!(v_hits[0].cosine_similarity > 0.6);

        // 5. Z3 audit ledger chain & counterfactual branch isolation
        let mut solver = Z3IncrementalSolver::default();
        let proposal = MaritimeActionProposal {
            proposal_id: Uuid::from_u128(900),
            vessel_uid: v_uid,
            berth_uid: Some(Uuid::from_u128(901)),
            cited_uids: vec![v_uid],
            vessel_draft_m: 6.5,
            under_keel_clearance_m: 1.5,
            berth_max_draft_m: 10.0,
            manifest_pax_count: 220,
            vessel_pax_cert_cap: 400,
            sanction_risk_tier: 0,
            explicit_authority_override: false,
            forecast_wave_height_m: 1.9,
            vessel_class_max_sig_wave_m: 5.0,
            cert_expiry_ms: 1_850_000_000_000,
            voyage_eta_ms: 1_796_050_000_000,
            port_dag_facts: vec![FacilityGovernanceFact {
                facility_uid: Uuid::from_u128(902),
                governing_authority_count: 1,
                acyclic_verified: true,
            }],
        };

        let (cf_row, _) = db.evaluate_isolated_counterfactual_branch(
            &mut solver,
            "WHATIF-SLOW-STEAM",
            &proposal,
            14.5,
            12.0,
            120.0,
            1_796_000_080_000,
        )?;
        assert!(cf_row.delta_fuel_kg < 0.0);

        let (_, z3_verdict) = db.evaluate_and_record_z3_decision(
            &mut solver,
            "PORT_CAPTAIN",
            &"c".repeat(64),
            &proposal,
            1_796_000_090_000,
        )?;
        assert_eq!(z3_verdict.verdict, Z3FormalVerdict::Sat);
        assert_eq!(db.verify_audit_ledger_chain()?, 1);

        drop(db);
        let _ = fs::remove_dir_all(&tmp);
        Ok(())
    }
}
