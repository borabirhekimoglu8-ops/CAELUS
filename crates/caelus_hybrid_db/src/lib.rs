#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]
#![deny(dead_code, unused_imports)]

//! `caelus_hybrid_db` — Unified Hybrid DuckDB + Pure-Rust In-Memory Cypher-DDL Property Graph
//! (`kuzu_ontology.rs`, atomic JSON persistence) + Apache Arrow IPC + AES-256-GCM Page Vault + Merkle Offline Sync Engine.

pub mod aes_page_vault;
pub mod arrow_bridge;
pub mod crypto_vault_dag;
pub mod duckdb_engine;
pub mod kuzu_ontology;
pub mod merkle_sync;
/// Çok iskeleli Automerge CRDT; masaüstü uygulaması da kullansın diye ayrı crate'te (`caelus_pier_crdt`).
pub use caelus_pier_crdt as pier_crdt;
pub mod redb_rkyv_store;
#[cfg(feature = "real-graph")]
pub mod ryu_real;
pub mod spark_rapids_lakehouse;
pub mod trajectory_delta;

use aes_page_vault::{Aes256GcmPageVault, BootIntegrityGuard, BootIntegrityReport};
use arrow_bridge::{
    build_port_hierarchy_batch, encode_record_batch_ipc_stream, verify_arrow_contract_conformance,
    PortHierarchyArrowRow, PortHierarchyNodeType,
};
use caelus_core::units::{canonical_caelus_uid, lat_lon_to_h3_u64};
use caelus_core::z3_formal::Z3IncrementalSolver;
use duckdb_engine::{DuckDbCoreEngine, QueryGuardrails};
use h3o::Resolution;
use kuzu_ontology::{CountryNode, KuzuOntologyGraph, PortAuthorityNode, RegulationRuleNode};
use merkle_sync::{MerkleLeafState, MerkleOfflineSyncTree};
use redb_rkyv_store::RedbRkyvHydrationStore;
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};

pub struct HybridDbPaths {
    pub duckdb_path: PathBuf,
    pub sqlite_audit_path: PathBuf,
    pub kuzu_graph_path: PathBuf,
    pub aes_vault_path: PathBuf,
    pub redb_hydration_path: PathBuf,
    pub cold_parquet_dir: PathBuf,
    pub snapshot_parquet_dir: PathBuf,
}

impl HybridDbPaths {
    #[must_use]
    pub fn under_data_dir(data_dir: &Path) -> Self {
        Self {
            duckdb_path: data_dir.join("caelus_core.duckdb"),
            sqlite_audit_path: data_dir.join("audit_ledger.db"),
            kuzu_graph_path: data_dir.join("caelus_kuzu_ontology.json"),
            aes_vault_path: data_dir.join("caelus_operational.vault"),
            redb_hydration_path: data_dir.join("caelus_hydration.redb"),
            cold_parquet_dir: data_dir.join("parquet_cold"),
            snapshot_parquet_dir: data_dir.join("parquet_snapshots"),
        }
    }
}

/// Unified Hybrid Database Facade coordinating DuckDB, Kuzu Ontology, AES-256-GCM Vault,
/// `redb` + `rkyv` Cold-Start Hydration, Merkle Sync, Z3 Incremental Solver, and Boot Integrity Auto-Rollback.
pub struct HybridMaritimeKernel {
    pub duckdb: DuckDbCoreEngine,
    pub kuzu: KuzuOntologyGraph,
    pub vault: Aes256GcmPageVault,
    pub hydration: RedbRkyvHydrationStore,
    pub merkle: MerkleOfflineSyncTree,
    pub z3: Z3IncrementalSolver,
    pub boot_report: BootIntegrityReport,
    kuzu_path: PathBuf,
}

impl HybridMaritimeKernel {
    pub fn open_and_verify(
        paths: &HybridDbPaths,
        vault_secret: &str,
        guardrails: QueryGuardrails,
    ) -> Result<Self, String> {
        verify_arrow_contract_conformance()?;

        // Boot integrity scan & auto-rollback over Kuzu ontology graph state (Item 55)
        let kuzu_guard = BootIntegrityGuard::new(&paths.kuzu_graph_path);
        let (kuzu, boot_report) = if paths.kuzu_graph_path.exists() {
            let rep = kuzu_guard.scan_and_auto_rollback(|bytes| {
                serde_json::from_slice::<KuzuOntologyGraph>(bytes)
                    .ok()
                    .and_then(|g| g.verify_port_dag_facts().ok())
                    .is_some()
            })?;
            let loaded = KuzuOntologyGraph::load_verified(&paths.kuzu_graph_path)?;
            (loaded, rep)
        } else {
            let fresh = KuzuOntologyGraph::new_verified()?;
            let sha = fresh.save_atomic(&paths.kuzu_graph_path)?;
            let _ = kuzu_guard.commit_verified_checkpoint()?;
            (
                fresh,
                BootIntegrityReport {
                    verified_ok: true,
                    rolled_back: false,
                    active_sha256: sha,
                    detail: "INITIALIZED_VERIFIED_KUZU_ONTOLOGY".to_string(),
                },
            )
        };

        let duckdb = DuckDbCoreEngine::open(
            Some(&paths.duckdb_path),
            Some(&paths.sqlite_audit_path),
            paths.cold_parquet_dir.clone(),
            paths.snapshot_parquet_dir.clone(),
            guardrails,
        )?;
        let _ = duckdb.verify_audit_ledger_chain()?;

        let vault = Aes256GcmPageVault::open(&paths.aes_vault_path, vault_secret)
            .map_err(|e| e.to_string())?;
        let hydration =
            RedbRkyvHydrationStore::open(&paths.redb_hydration_path).map_err(|e| e.to_string())?;

        Ok(Self {
            duckdb,
            kuzu,
            vault,
            hydration,
            merkle: MerkleOfflineSyncTree::new(),
            z3: Z3IncrementalSolver::default(),
            boot_report,
            kuzu_path: paths.kuzu_graph_path.clone(),
        })
    }

    /// Persists the Kuzu ontology graph atomically and updates its verified rollback checkpoint.
    pub fn checkpoint_all(&self) -> Result<String, String> {
        self.duckdb.checkpoint_wal()?;
        let sha = self.kuzu.save_atomic(&self.kuzu_path)?;
        let guard = BootIntegrityGuard::new(&self.kuzu_path);
        let _ = guard.commit_verified_checkpoint()?;
        Ok(sha)
    }

    /// Bootstraps verified UN/LOCODE ports & IMO regulation rules from `data/seeds/` (zero mocks!).
    pub fn bootstrap_verified_seeds(
        &mut self,
        seeds_dir: &Path,
        max_ports: usize,
        now_ms: i64,
    ) -> Result<usize, String> {
        let mut loaded_count = 0usize;
        let ports_path = seeds_dir.join("ports_unlocode.json");
        if let Ok(raw) = fs::read(&ports_path) {
            if let Ok(val) = serde_json::from_slice::<Value>(&raw) {
                let maybe_arr = val
                    .as_array()
                    .or_else(|| val.get("ports").and_then(Value::as_array));
                if let Some(arr) = maybe_arr {
                    for item in arr.iter().take(max_ports) {
                        let Some(unlocode) = item
                            .get("unlocode")
                            .or_else(|| item.get("locode"))
                            .and_then(Value::as_str)
                        else {
                            continue;
                        };
                        if unlocode.len() < 5 {
                            continue;
                        }
                        let iso2 = &unlocode[0..2];
                        let name = item.get("name").and_then(Value::as_str).unwrap_or(unlocode);
                        let lat = item
                            .get("lat")
                            .or_else(|| item.get("latitude"))
                            .and_then(Value::as_f64)
                            .unwrap_or(0.0);
                        let lon = item
                            .get("lon")
                            .or_else(|| item.get("longitude"))
                            .and_then(Value::as_f64)
                            .unwrap_or(0.0);
                        let Ok(h3_res7) = lat_lon_to_h3_u64(lat, lon, Resolution::Seven) else {
                            continue;
                        };

                        let c_uid = canonical_caelus_uid("country", iso2);
                        if !self.kuzu.countries.contains_key(&c_uid) {
                            let _ = self.kuzu.upsert_country(CountryNode {
                                caelus_uid: c_uid,
                                iso2: iso2.to_ascii_uppercase(),
                                canonical_name: iso2.to_ascii_uppercase(),
                            });
                        }
                        let p_uid = canonical_caelus_uid("port_authority", unlocode);
                        if self
                            .kuzu
                            .upsert_port_authority(
                                c_uid,
                                PortAuthorityNode {
                                    caelus_uid: p_uid,
                                    un_locode: unlocode.to_ascii_uppercase(),
                                    canonical_name: name.to_string(),
                                    phonetic_key: String::new(),
                                    h3_res7,
                                },
                            )
                            .is_ok()
                        {
                            self.merkle.upsert_leaf(MerkleLeafState {
                                caelus_uid: p_uid,
                                system_time_ms: now_ms,
                                record_sha256: format!("{h3_res7:064x}"),
                            });
                            loaded_count += 1;
                        }
                    }
                }
            }
        }

        let regs_path = seeds_dir.join("imo_regulations.json");
        if let Ok(raw) = fs::read(&regs_path) {
            if let Ok(val) = serde_json::from_slice::<Value>(&raw) {
                let maybe_arr = val
                    .as_array()
                    .or_else(|| val.get("regulations").and_then(Value::as_array));
                if let Some(arr) = maybe_arr {
                    for (idx, item) in arr.iter().enumerate() {
                        let rule_id = item
                            .get("id")
                            .or_else(|| item.get("rule_id"))
                            .or_else(|| item.get("code"))
                            .and_then(Value::as_str)
                            .map(str::to_string)
                            .unwrap_or_else(|| format!("IMO_SEED_RULE_{idx}"));
                        let clause_ref = item
                            .get("clause")
                            .or_else(|| item.get("title"))
                            .and_then(Value::as_str)
                            .unwrap_or(&rule_id)
                            .to_string();
                        self.kuzu.upsert_regulation_rule(RegulationRuleNode {
                            rule_id,
                            z3_invariant_key: "INV_CERT_VALIDITY".to_string(),
                            effective_from_ms: 0,
                            effective_to_ms: i64::MAX,
                            clause_ref,
                        });
                    }
                }
            }
        }

        Ok(loaded_count)
    }

    /// Exports the Kuzu strict Port Hierarchy DAG as a zero-copy Apache Arrow IPC Stream (`port_hierarchy_node`).
    pub fn export_port_hierarchy_ipc(&self) -> Result<Vec<u8>, String> {
        let mut rows = Vec::new();
        for (&uid, c) in &self.kuzu.countries {
            rows.push(PortHierarchyArrowRow {
                caelus_uid: uid,
                parent_uid: None,
                node_type: PortHierarchyNodeType::Country,
                un_locode: c.iso2.clone(),
                canonical_name: c.canonical_name.clone(),
                h3_res9: 0,
                max_draft_m: 0.0,
                dem_elevation_m: 0.0,
            });
        }
        for (&uid, pa) in &self.kuzu.port_authorities {
            rows.push(PortHierarchyArrowRow {
                caelus_uid: uid,
                parent_uid: self.kuzu.authority_to_country.get(&uid).copied(),
                node_type: PortHierarchyNodeType::PortAuthority,
                un_locode: pa.un_locode.clone(),
                canonical_name: pa.canonical_name.clone(),
                h3_res9: pa.h3_res7,
                max_draft_m: 0.0,
                dem_elevation_m: 0.0,
            });
        }
        for (&uid, fac) in &self.kuzu.coastal_facilities {
            let parent = self.kuzu.facility_to_authority.get(&uid).copied();
            let locode = parent
                .and_then(|p| self.kuzu.port_authorities.get(&p))
                .map(|a| a.un_locode.clone())
                .unwrap_or_default();
            rows.push(PortHierarchyArrowRow {
                caelus_uid: uid,
                parent_uid: parent,
                node_type: PortHierarchyNodeType::CoastalFacility,
                un_locode: locode,
                canonical_name: fac.canonical_name.clone(),
                h3_res9: fac.h3_res9,
                max_draft_m: fac.max_draft_m,
                dem_elevation_m: fac.dem_elevation_m,
            });
        }
        for (&uid, berth) in &self.kuzu.berths {
            let parent = self.kuzu.berth_to_facility.get(&uid).copied();
            rows.push(PortHierarchyArrowRow {
                caelus_uid: uid,
                parent_uid: parent,
                node_type: PortHierarchyNodeType::BerthPier,
                un_locode: berth.berth_code.clone(),
                canonical_name: berth.berth_code.clone(),
                h3_res9: 0,
                max_draft_m: berth.max_draft_m,
                dem_elevation_m: 0.0,
            });
        }
        let batch = build_port_hierarchy_batch(&rows)?;
        encode_record_batch_ipc_stream(&batch)
    }
}
