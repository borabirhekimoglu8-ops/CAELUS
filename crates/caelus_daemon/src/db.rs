//! SQLite WAL + FTS5 Single-Spine Repository for CAELUS OS.

use crate::agencies_sof::{AUX_INGESTION_META_SQL, STRICT_AGENCIES_SOF_MIGRATION};
use chrono::Utc;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::Path;
use std::sync::{Mutex, MutexGuard};

const INIT_SQL: &str = include_str!("../../../db/migrations/0001_caelus_world_init.sql");

const V7_AUTONOMOUS_MIND_SQL: &str = "
CREATE TABLE IF NOT EXISTS caelus_v7_continual_memory (
    vessel_id TEXT PRIMARY KEY,
    corridor_id TEXT NOT NULL,
    observation_count INTEGER NOT NULL,
    payload_json TEXT NOT NULL,
    sha256_hex TEXT NOT NULL,
    updated_at_utc TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS caelus_v7_promoted_skills (
    strategy_id TEXT PRIMARY KEY,
    wasm_sha256 TEXT NOT NULL,
    utility_usd REAL NOT NULL,
    payload_json TEXT NOT NULL,
    promoted_at_utc TEXT NOT NULL
);
";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultIngestRequest {
    pub entity_id: String,
    pub entity_type: String,
    pub domain_channel: String,
    pub source_uri: String,
    pub source_tier: String,
    pub ttl_seconds: i64,
    pub payload_json: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchHit {
    pub record_id: String,
    pub entity_id: String,
    pub entity_type: String,
    pub domain_channel: String,
    pub source_tier: String,
    pub observed_at_iso: String,
    pub ttl_seconds: i64,
    pub sha256_hex: String,
    pub payload_json: serde_json::Value,
}

pub struct WorldDb {
    conn: Mutex<Connection>,
}

impl WorldDb {
    pub fn open(path: &Path) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)
                    .map_err(|e| format!("Failed creating DB parent dir: {e}"))?;
            }
        }
        let conn = Connection::open(path).map_err(|e| format!("SQLite open failed: {e}"))?;
        conn.execute_batch(INIT_SQL)
            .map_err(|e| format!("SQLite world migration failed: {e}"))?;
        conn.execute_batch(STRICT_AGENCIES_SOF_MIGRATION)
            .map_err(|e| format!("SQLite strict agencies/SOF migration failed: {e}"))?;
        conn.execute_batch(AUX_INGESTION_META_SQL)
            .map_err(|e| format!("SQLite aux ingestion migration failed: {e}"))?;
        conn.execute_batch(V7_AUTONOMOUS_MIND_SQL)
            .map_err(|e| format!("SQLite v7 autonomous mind migration failed: {e}"))?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    pub(crate) fn lock_conn(&self) -> Result<MutexGuard<'_, Connection>, String> {
        let guard = self
            .conn
            .lock()
            .map_err(|_| "DB mutex poisoned".to_string())?;
        let _ = guard.execute_batch("PRAGMA foreign_keys = ON;");
        Ok(guard)
    }

    pub fn priority_for_tier(tier: &str) -> i64 {
        match tier {
            "USER_VAULT" => 1,
            "OFFICIAL_REGISTRY" => 2,
            "LIVE_TELEMETRY" => 3,
            "SPATIAL_GRID" => 4,
            "HEADLESS_HARVEST" => 5,
            _ => 5,
        }
    }

    pub fn ingest_record(&self, req: &VaultIngestRequest) -> Result<(String, String), String> {
        if req.entity_id.trim().is_empty() {
            return Err("Zero-Fake violation: entity_id cannot be empty".to_string());
        }
        if req.ttl_seconds <= 0 {
            return Err("Zero-Fake violation: ttl_seconds must be strictly positive".to_string());
        }
        let canonical_payload = serde_json::to_string(&req.payload_json)
            .map_err(|e| format!("JSON serialization error: {e}"))?;

        let mut hasher = Sha256::new();
        hasher.update(canonical_payload.as_bytes());
        let sha256_hex = hex::encode(hasher.finalize());

        let observed_at_iso = Utc::now().to_rfc3339();
        let record_id = format!("{}:{}", req.entity_id.trim(), &sha256_hex[..16]);
        let priority = Self::priority_for_tier(&req.source_tier);

        let conn = self
            .conn
            .lock()
            .map_err(|_| "DB mutex poisoned".to_string())?;
        conn.execute(
            "INSERT OR REPLACE INTO provenance_records (
                record_id, entity_id, entity_type, domain_channel,
                source_uri, source_tier, priority_rank, observed_at_iso,
                ttl_seconds, sha256_hex, schema_version, payload_json
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
            params![
                record_id,
                req.entity_id.trim(),
                req.entity_type,
                req.domain_channel,
                req.source_uri,
                req.source_tier,
                priority,
                observed_at_iso,
                req.ttl_seconds,
                sha256_hex,
                "caelus.record.v4",
                canonical_payload
            ],
        )
        .map_err(|e| format!("SQLite insert failed: {e}"))?;

        Ok((record_id, sha256_hex))
    }

    pub fn record_inbox_artifact(
        &self,
        sha256_hex: &str,
        file_name: &str,
        extension: &str,
        size_bytes: u64,
        detected_at_iso: &str,
    ) -> Result<(), String> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| "DB mutex poisoned".to_string())?;
        conn.execute(
            "INSERT OR IGNORE INTO inbox_artifacts (
                sha256_hex, file_name, extension, size_bytes, status, detected_at_iso
            ) VALUES (?1, ?2, ?3, ?4, 'QUEUED', ?5)",
            params![
                sha256_hex,
                file_name,
                extension,
                size_bytes as i64,
                detected_at_iso
            ],
        )
        .map_err(|e| format!("Inbox artifact DB error: {e}"))?;
        Ok(())
    }

    /// Safely escapes raw user input into a quoted FTS5 prefix expression so special operators
    /// (`-`, `"`, `:`, `*`, `^`, `(`, `)`, `+`, `NEAR`, `AND`, `OR`, `NOT`) never trigger SQLite syntax errors.
    #[must_use]
    pub fn escape_fts5_match_query(raw: &str) -> String {
        let mut quoted_tokens = Vec::new();
        let mut current = String::new();
        for ch in raw.chars() {
            if ch.is_alphanumeric() || ch == '_' {
                current.push(ch);
            } else if !current.is_empty() {
                quoted_tokens.push(format!("\"{current}\"*"));
                current.clear();
            }
        }
        if !current.is_empty() {
            quoted_tokens.push(format!("\"{current}\"*"));
        }
        quoted_tokens.join(" AND ")
    }

    /// Searches FTS5 with escaped match tokens, or lists records filtered by `module` when `query` is empty.
    pub fn fts_search_scoped(
        &self,
        query: Option<&str>,
        module: Option<&str>,
        limit: usize,
    ) -> Result<Vec<SearchHit>, String> {
        let bounded_limit = limit.clamp(1, 100) as i64;
        let escaped_q = query.map(Self::escape_fts5_match_query).unwrap_or_default();
        let mod_filter = module
            .map(str::trim)
            .filter(|m| !m.is_empty())
            .map(str::to_ascii_uppercase);
        let mod_prefix = mod_filter.as_ref().map(|m| format!("{m}:%"));

        let conn = self
            .conn
            .lock()
            .map_err(|_| "DB mutex poisoned".to_string())?;

        let map_hit = |row: &rusqlite::Row<'_>| -> rusqlite::Result<SearchHit> {
            let payload_str: String = row.get(8)?;
            let payload_json = serde_json::from_str(&payload_str)
                .unwrap_or(serde_json::Value::String(payload_str));
            Ok(SearchHit {
                record_id: row.get(0)?,
                entity_id: row.get(1)?,
                entity_type: row.get(2)?,
                domain_channel: row.get(3)?,
                source_tier: row.get(4)?,
                observed_at_iso: row.get(5)?,
                ttl_seconds: row.get(6)?,
                sha256_hex: row.get(7)?,
                payload_json,
            })
        };

        if escaped_q.is_empty() {
            let mut stmt = conn
                .prepare(
                    "SELECT p.record_id, p.entity_id, p.entity_type, p.domain_channel,
                            p.source_tier, p.observed_at_iso, p.ttl_seconds, p.sha256_hex, p.payload_json
                     FROM provenance_records p
                     WHERE (?1 IS NULL OR UPPER(p.domain_channel) = ?1 OR UPPER(p.entity_id) LIKE ?2)
                     ORDER BY p.priority_rank ASC, p.observed_at_iso DESC
                     LIMIT ?3",
                )
                .map_err(|e| format!("Module listing prepare failed: {e}"))?;
            let rows = stmt
                .query_map(params![mod_filter, mod_prefix, bounded_limit], map_hit)
                .map_err(|e| format!("Module listing execution failed: {e}"))?;
            return Ok(rows.flatten().collect());
        }

        let mut stmt = conn
            .prepare(
                "SELECT p.record_id, p.entity_id, p.entity_type, p.domain_channel,
                        p.source_tier, p.observed_at_iso, p.ttl_seconds, p.sha256_hex, p.payload_json
                 FROM global_fts f
                 JOIN provenance_records p ON p.rowid = f.rowid
                 WHERE global_fts MATCH ?1
                   AND (?2 IS NULL OR UPPER(p.domain_channel) = ?2 OR UPPER(p.entity_id) LIKE ?3)
                 ORDER BY p.priority_rank ASC, rank
                 LIMIT ?4",
            )
            .map_err(|e| format!("FTS query prepare failed: {e}"))?;

        let rows = stmt
            .query_map(
                params![escaped_q, mod_filter, mod_prefix, bounded_limit],
                map_hit,
            )
            .map_err(|e| format!("FTS query execution failed: {e}"))?;

        let hits: Vec<SearchHit> = rows.flatten().collect();
        Ok(hits)
    }

    /// Loads any persisted M45 `PlannedCorridorScenario` payloads stored in `provenance_records`.
    pub fn load_m45_scenarios(
        &self,
    ) -> Vec<caelus_daemon_core::m45_voyages::PlannedCorridorScenario> {
        let Ok(conn) = self.conn.lock() else {
            return Vec::new();
        };
        let Ok(mut stmt) = conn.prepare(
            "SELECT payload_json FROM provenance_records
             WHERE UPPER(domain_channel) IN ('M45_SCENARIO', 'M45_SCENARIOS')
                OR UPPER(entity_type) = 'SCENARIO'
             ORDER BY observed_at_iso ASC",
        ) else {
            return Vec::new();
        };
        let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) else {
            return Vec::new();
        };
        let mut out = Vec::new();
        for raw in rows.flatten() {
            if let Ok(scn) = serde_json::from_str::<
                caelus_daemon_core::m45_voyages::PlannedCorridorScenario,
            >(&raw)
            {
                out.push(scn);
            }
        }
        out
    }

    pub fn record_count(&self) -> i64 {
        let Ok(conn) = self.conn.lock() else { return 0 };
        conn.query_row("SELECT COUNT(*) FROM provenance_records", [], |r| r.get(0))
            .unwrap_or(0)
    }

    /// Atomically persists a vessel's continual online calibration posterior into SQLite WAL.
    pub fn upsert_v7_continual_learning(
        &self,
        rec: &caelus_assistant::v7_autonomous_mind::VesselContinualLearningRecord,
    ) -> Result<(), String> {
        let payload =
            serde_json::to_string(rec).map_err(|e| format!("V7_CONTINUAL_JSON_ERR: {e}"))?;
        let mut hasher = Sha256::new();
        hasher.update(payload.as_bytes());
        let sha_hex = hex::encode(hasher.finalize());
        let conn = self
            .conn
            .lock()
            .map_err(|_| "DB mutex poisoned".to_string())?;
        conn.execute(
            "INSERT OR REPLACE INTO caelus_v7_continual_memory (
                vessel_id, corridor_id, observation_count, payload_json, sha256_hex, updated_at_utc
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                rec.vessel_id,
                rec.corridor_id,
                rec.observation_count as i64,
                payload,
                sha_hex,
                rec.updated_at_utc
            ],
        )
        .map_err(|e| format!("V7_CONTINUAL_SQLITE_ERR: {e}"))?;
        Ok(())
    }

    /// Loads all persisted vessel continual-learning posteriors across daemon restarts.
    pub fn load_all_v7_continual_learning(
        &self,
    ) -> Vec<caelus_assistant::v7_autonomous_mind::VesselContinualLearningRecord> {
        let Ok(conn) = self.conn.lock() else {
            return Vec::new();
        };
        let Ok(mut stmt) = conn
            .prepare("SELECT payload_json FROM caelus_v7_continual_memory ORDER BY vessel_id ASC")
        else {
            return Vec::new();
        };
        let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) else {
            return Vec::new();
        };
        let mut out = Vec::new();
        for raw in rows.flatten() {
            if let Ok(rec) = serde_json::from_str::<
                caelus_assistant::v7_autonomous_mind::VesselContinualLearningRecord,
            >(&raw)
            {
                out.push(rec);
            }
        }
        out
    }

    /// Persists a formally verified, PQC-signed promoted strategy skill into SQLite WAL.
    pub fn upsert_v7_promoted_skill(
        &self,
        rec: &caelus_assistant::v7_autonomous_mind::PromotedVerifiedSkillRecord,
    ) -> Result<(), String> {
        let payload = serde_json::to_string(rec).map_err(|e| format!("V7_SKILL_JSON_ERR: {e}"))?;
        let conn = self
            .conn
            .lock()
            .map_err(|_| "DB mutex poisoned".to_string())?;
        conn.execute(
            "INSERT OR REPLACE INTO caelus_v7_promoted_skills (
                strategy_id, wasm_sha256, utility_usd, payload_json, promoted_at_utc
             ) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                rec.strategy_id,
                rec.wasm_sha256,
                rec.blind_mean_net_utility_usd,
                payload,
                rec.promoted_at_utc
            ],
        )
        .map_err(|e| format!("V7_SKILL_SQLITE_ERR: {e}"))?;
        Ok(())
    }

    /// Loads all formally verified promoted strategy skills across daemon restarts.
    pub fn load_all_v7_promoted_skills(
        &self,
    ) -> Vec<caelus_assistant::v7_autonomous_mind::PromotedVerifiedSkillRecord> {
        let Ok(conn) = self.conn.lock() else {
            return Vec::new();
        };
        let Ok(mut stmt) = conn.prepare(
            "SELECT payload_json FROM caelus_v7_promoted_skills ORDER BY promoted_at_utc ASC",
        ) else {
            return Vec::new();
        };
        let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) else {
            return Vec::new();
        };
        let mut out = Vec::new();
        for raw in rows.flatten() {
            if let Ok(rec) = serde_json::from_str::<
                caelus_assistant::v7_autonomous_mind::PromotedVerifiedSkillRecord,
            >(&raw)
            {
                out.push(rec);
            }
        }
        out
    }
}
