//! Shared Daemon Application State, HTTP Query/Body DTOs, and M45 Scenario Hydration Helpers.

use crate::core_engines::CoreEnginesService;
use crate::db::WorldDb;
use crate::ingest_service::IngestOrchestrator;
use crate::wasm_host::WasmCollectorRuntime;
use caelus_assistant::v7_autonomous_mind::CaelusAutonomousBrainV7;
use caelus_assistant::{ActorRole, CaelusCoreOrchestrator};
use caelus_core::z3_formal::MaritimeActionProposal;
use caelus_daemon_core::m45_voyages::{
    scan_m45_voyages_dir, M45ActualVoyageRow, PlannedCorridorScenario,
};
use caelus_hybrid_db::arrow_bridge::SpatialIntentActionType;
use caelus_hybrid_db::crypto_vault_dag::HardenedCryptoVaultDag;
use caelus_hybrid_db::pier_crdt::PierCrdtNode;
use caelus_hybrid_db::HybridMaritimeKernel;
use caelus_vault::device_keystore::DeviceKeystoreMaterial;
use caelus_vault::fleet_vault::EmptyStartFleetVault;
use caelus_vault::pq_hybrid::{
    seal_hybrid_envelope, PqHybridArchiveKeyPair, SignedPqHybridEnvelope,
};
use caelus_vault::VaultAeadAlgorithm;
use secrecy::{ExposeSecret, SecretBox};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::Instant;
use tokio::sync::{broadcast, watch};

/// Lock-free published snapshot of a read-only v7 mind endpoint (`/api/v1/core/v7/status` or
/// `/api/v1/core/v7/workspace`). Published via `tokio::sync::watch` so HTTP status/workspace readers
/// never block on `v7_mind` or `core_orchestrator` mutexes even while local SLM inference runs.
pub(crate) type V7WatchSnapshot = (Arc<serde_json::Value>, Instant);
pub(crate) struct AppState {
    pub(crate) db: WorldDb,
    pub(crate) hybrid: Mutex<HybridMaritimeKernel>,
    pub(crate) crypto_vault: Mutex<HardenedCryptoVaultDag>,
    pub(crate) fleet_vault: Mutex<EmptyStartFleetVault>,
    pub(crate) pier_crdt: Mutex<PierCrdtNode>,
    pub(crate) scenarios: Mutex<BTreeMap<String, PlannedCorridorScenario>>,
    pub(crate) ingest_orchestrator: Mutex<IngestOrchestrator>,
    pub(crate) core_engines: Mutex<CoreEnginesService>,
    pub(crate) core_orchestrator: Mutex<CaelusCoreOrchestrator>,
    pub(crate) v7_mind: Mutex<CaelusAutonomousBrainV7>,
    pub(crate) v7_status_watch_tx: watch::Sender<V7WatchSnapshot>,
    pub(crate) v7_status_watch_rx: watch::Receiver<V7WatchSnapshot>,
    pub(crate) v7_workspace_watch_tx: watch::Sender<V7WatchSnapshot>,
    pub(crate) v7_workspace_watch_rx: watch::Receiver<V7WatchSnapshot>,
    pub(crate) v7_heartbeat_inflight: AtomicBool,
    pub(crate) wasm: WasmCollectorRuntime,
    pub(crate) events_tx: broadcast::Sender<String>,
    pub(crate) imo_progress_tx: broadcast::Sender<String>,
    pub(crate) v7_mind_tx: broadcast::Sender<String>,
    pub(crate) workspace_root: PathBuf,
    pub(crate) data_dir: PathBuf,
    pub(crate) inbox_dir: PathBuf,
    pub(crate) dlq_dir: PathBuf,
    pub(crate) vault_secret: SecretBox<Vec<u8>>,
    pub(crate) ed25519_seed_32: SecretBox<[u8; 32]>,
    pub(crate) mlkem768_seed_64: SecretBox<[u8; 64]>,
    pub(crate) x25519_seed_32: SecretBox<[u8; 32]>,
    pub(crate) session_token: SecretBox<String>,
}

impl AppState {
    pub(crate) fn clone_keystore_material(&self) -> DeviceKeystoreMaterial {
        DeviceKeystoreMaterial {
            master_secret: SecretBox::new(Box::new(self.vault_secret.expose_secret().clone())),
            argon2id_salt_16: [0xCA; 16],
            ed25519_seed_32: SecretBox::new(Box::new(*self.ed25519_seed_32.expose_secret())),
            mlkem768_seed_64: SecretBox::new(Box::new(*self.mlkem768_seed_64.expose_secret())),
            x25519_seed_32: SecretBox::new(Box::new(*self.x25519_seed_32.expose_secret())),
            session_bearer_token: SecretBox::new(Box::new(
                self.session_token.expose_secret().clone(),
            )),
            session_token_path: self.data_dir.join("daemon_session.token"),
        }
    }

    pub(crate) fn seal_pq_hybrid_payload(
        &self,
        aad: &[u8],
        plaintext: &[u8],
    ) -> Option<SignedPqHybridEnvelope> {
        let pq_kp = PqHybridArchiveKeyPair::generate_deterministic(
            *self.mlkem768_seed_64.expose_secret(),
            *self.x25519_seed_32.expose_secret(),
        )
        .ok()?;
        seal_hybrid_envelope(
            &pq_kp.public_key_bundle(),
            self.ed25519_seed_32.expose_secret(),
            VaultAeadAlgorithm::LibcruxChaCha20Poly1305,
            aad,
            plaintext,
        )
        .ok()
    }
}

#[derive(Deserialize)]
pub(crate) struct SearchParams {
    #[serde(default)]
    pub(crate) q: Option<String>,
    #[serde(default)]
    pub(crate) module: Option<String>,
    pub(crate) limit: Option<usize>,
}

#[derive(Deserialize)]
pub(crate) struct AirgapToggleRequest {
    pub(crate) airgap_strict: bool,
    #[serde(default)]
    pub(crate) target_https_url: Option<String>,
}

#[derive(Deserialize)]
pub(crate) struct ScorecardQuery {
    pub(crate) unlocode: Option<String>,
}

#[derive(Deserialize)]
pub(crate) struct SofListQuery {
    pub(crate) vessel_imo: Option<String>,
    pub(crate) unlocode: Option<String>,
}

#[derive(Deserialize)]
pub(crate) struct SofExportQuery {
    pub(crate) format: Option<String>,
}

#[derive(Deserialize)]
pub(crate) struct PortMatrixQuery {
    pub(crate) country_iso2: Option<String>,
    pub(crate) un_locode: Option<String>,
    pub(crate) min_draft_m: Option<f32>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct SpatialIntentSubmission {
    pub(crate) actor_role: ActorRole,
    pub(crate) action_type: SpatialIntentActionType,
    pub(crate) proposal: MaritimeActionProposal,
    pub(crate) target_time_start_ms: Option<i64>,
    pub(crate) target_time_end_ms: Option<i64>,
    pub(crate) payload_json: String,
}

#[derive(Deserialize)]
pub(crate) struct OcrManifestSubmission {
    #[serde(default)]
    pub(crate) ocr_raw_text: Option<String>,
    #[serde(default)]
    pub(crate) document_hex: Option<String>,
    #[serde(default)]
    pub(crate) document_base64: Option<String>,
    #[serde(default)]
    pub(crate) format: Option<String>,
}

#[derive(Deserialize)]
pub(crate) struct M38Query {
    pub(crate) export_mode: Option<String>,
}

#[derive(Serialize)]
pub(crate) struct HealthResponse {
    pub(crate) status: &'static str,
    pub(crate) version: &'static str,
    pub(crate) branch: &'static str,
    pub(crate) airgap_strict: bool,
    pub(crate) verified_records: i64,
    pub(crate) working_set_mib: f64,
    pub(crate) private_bytes_mib: f64,
    pub(crate) vault_head_blake3: String,
    pub(crate) crdt_root_blake3: String,
    pub(crate) m38_contracts_available: bool,
    pub(crate) m45_voyages_available: bool,
    pub(crate) inbox_dir: String,
    pub(crate) spark_gate_mode: &'static str,
    pub(crate) spark_ada_native: bool,
    pub(crate) z3_verifier_backend: &'static str,
    pub(crate) ontology_backend: &'static str,
    pub(crate) wasm_execution_mode: &'static str,
    pub(crate) openusd_primary_format: &'static str,
    pub(crate) openusd_package_format: &'static str,
    pub(crate) lean4_olean_sha256: Option<String>,
    pub(crate) lean4_olean_verified: bool,
    pub(crate) timestamp_utc: String,
}

pub(crate) fn ingest_scenarios_json_bytes(
    raw: &[u8],
    map: &mut BTreeMap<String, PlannedCorridorScenario>,
) {
    if let Ok(single) = serde_json::from_slice::<PlannedCorridorScenario>(raw) {
        if !single.scenario_id.trim().is_empty() {
            map.insert(single.scenario_id.clone(), single);
            return;
        }
    }
    if let Ok(list) = serde_json::from_slice::<Vec<PlannedCorridorScenario>>(raw) {
        for scn in list {
            if !scn.scenario_id.trim().is_empty() {
                map.insert(scn.scenario_id.clone(), scn);
            }
        }
        return;
    }
    if let Ok(obj_map) = serde_json::from_slice::<BTreeMap<String, PlannedCorridorScenario>>(raw) {
        for (k, mut v) in obj_map {
            if v.scenario_id.trim().is_empty() {
                v.scenario_id = k;
            }
            map.insert(v.scenario_id.clone(), v);
        }
    }
}

pub(crate) fn register_empirical_corridor_scenarios_if_absent(
    rows: &[M45ActualVoyageRow],
    map: &mut BTreeMap<String, PlannedCorridorScenario>,
) {
    let mut by_scn: BTreeMap<String, Vec<&M45ActualVoyageRow>> = BTreeMap::new();
    for r in rows {
        by_scn.entry(r.scenario_id.clone()).or_default().push(r);
    }
    for (scn_id, group) in by_scn {
        if map.contains_key(&scn_id) || group.is_empty() {
            continue;
        }
        // Use the initial observed voyage in the scenario cohort as the factual empirical baseline
        let anchor = group[0];
        let dur_min =
            ((anchor.arrival_epoch_ms - anchor.departure_epoch_ms) as f64 / 60_000.0).max(1.0);
        let implied_bunker_eur = 780.0;
        let net_margin = anchor.actual_gross_revenue_eur
            - anchor.actual_port_dues_eur
            - (anchor.actual_fuel_mt * implied_bunker_eur);
        map.insert(
            scn_id.clone(),
            PlannedCorridorScenario {
                scenario_id: scn_id,
                planned_pax: anchor.actual_pax,
                planned_duration_min: dur_min,
                planned_fuel_mt: anchor.actual_fuel_mt,
                bunker_price_eur_per_mt: implied_bunker_eur,
                planned_net_margin_eur: net_margin,
            },
        );
    }
}

pub(crate) fn persist_scenarios_disk(
    data_dir: &Path,
    map: &BTreeMap<String, PlannedCorridorScenario>,
) -> Result<(), String> {
    let list: Vec<&PlannedCorridorScenario> = map.values().collect();
    let bytes = serde_json::to_vec_pretty(&list).map_err(|e| e.to_string())?;
    std::fs::write(data_dir.join("scenarios.json"), bytes).map_err(|e| e.to_string())
}

pub(crate) fn load_initial_m45_scenarios(
    data_dir: &Path,
    inbox_dir: &Path,
    db: &WorldDb,
) -> BTreeMap<String, PlannedCorridorScenario> {
    let mut map = BTreeMap::new();
    for scn in db.load_m45_scenarios() {
        if !scn.scenario_id.trim().is_empty() {
            map.insert(scn.scenario_id.clone(), scn);
        }
    }
    let disk_file = data_dir.join("scenarios.json");
    if let Ok(raw) = std::fs::read(&disk_file) {
        ingest_scenarios_json_bytes(&raw, &mut map);
    }
    let inbox_scn_dir = inbox_dir.join("scenarios");
    if let Ok(entries) = std::fs::read_dir(&inbox_scn_dir) {
        let mut paths: Vec<PathBuf> = entries.flatten().map(|e| e.path()).collect();
        paths.sort();
        for p in paths {
            if p.extension().and_then(|s| s.to_str()) == Some("json") {
                if let Ok(raw) = std::fs::read(&p) {
                    ingest_scenarios_json_bytes(&raw, &mut map);
                }
            }
        }
    }
    // Also populate empirical baselines from any existing valid M45 CSVs in inbox/voyages
    let now_iso = chrono::Utc::now().to_rfc3339();
    let initial_m45 = scan_m45_voyages_dir(&inbox_dir.join("voyages"), &map, &now_iso);
    if let Some(ref rows) = initial_m45.rows {
        register_empirical_corridor_scenarios_if_absent(rows, &mut map);
    }
    map
}
