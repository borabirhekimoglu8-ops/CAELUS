#![recursion_limit = "256"]
#![deny(unsafe_code)]
#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]

//! CAELUS OS — Local Source-of-Truth & Neuro-Symbolic Kernel Daemon (`127.0.0.1:8787`)
//! Bridges Hybrid DuckDB (`schemas/duckdb_core_ddl.sql`) + Pure-Rust Cypher-DDL Property Graph (`schemas/kuzu_ontology.cypher`)
//! + Pure-Rust SMT-LIB2 Linear Invariant Verifier (`schemas/z3_invariants.md`) + Zero-Copy Apache Arrow IPC (`contracts/ipc_arrow_contract.json`)
//! + SQLite WAL/FTS5 + Wasmtime WASI 0.2 Component Runtime + Live Inbox Watcher.

mod agencies_sof;
mod auth;
mod carbon_gates;
mod core_engines;
mod cors;
mod db;
mod fleet_api;
mod inbox_watcher;
mod ingest_service;
mod jcs;
mod mcp;
mod routes;
mod state;
mod v65_live_maritime;
mod v6_api;
mod v7_mind_api;
mod wasm_host;

pub(crate) use state::AppState;

use caelus_daemon_core::m38_contracts::validate_m38_contract_bytes;
use caelus_daemon_core::m45_voyages::parse_and_validate_m45_csv_atomic;
use caelus_hybrid_db::arrow_bridge::verify_arrow_contract_conformance;
use caelus_hybrid_db::crypto_vault_dag::HardenedCryptoVaultDag;
use caelus_hybrid_db::duckdb_engine::QueryGuardrails;
use caelus_hybrid_db::pier_crdt::PierCrdtNode;
use caelus_hybrid_db::{HybridDbPaths, HybridMaritimeKernel};
use caelus_vault::device_keystore::{expose_master_secret_utf8, load_or_init_device_keystore};
use caelus_vault::fleet_vault::EmptyStartFleetVault;
use carbon_gates::{
    evaluate_memory_gate, run_all_four_fail_closed_gates, verify_zero_mock_and_panic_free_workspace,
};
use core_engines::{resolve_workspace_root, verify_lean4_kernel_gate_olean, CoreEnginesService};
use db::WorldDb;
use ingest_service::IngestOrchestrator;
use routes::build_daemon_router;
use secrecy::ExposeSecret;
use serde_json::{json, Value};
use state::{
    ingest_scenarios_json_bytes, load_initial_m45_scenarios, persist_scenarios_disk,
    register_empirical_corridor_scenarios_if_absent,
};
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tokio::sync::broadcast;
use tracing::info;
use wasm_host::{SandboxPolicy, WasmCollectorRuntime};

pub(crate) const DEFAULT_DAEMON_PORT: u16 = 8787;

/// Resolves the loopback daemon port from `CAELUS_DAEMON_PORT`, falling back to legacy `CAELUS_PORT`,
/// and defaulting to `8787` when neither variable provides a valid non-zero `u16`.
pub(crate) fn resolve_daemon_port_from_vars(
    daemon_port: Option<&str>,
    legacy_port: Option<&str>,
) -> u16 {
    daemon_port
        .and_then(|s| s.trim().parse::<u16>().ok())
        .filter(|&p| p > 0)
        .or_else(|| {
            legacy_port
                .and_then(|s| s.trim().parse::<u16>().ok())
                .filter(|&p| p > 0)
        })
        .unwrap_or(DEFAULT_DAEMON_PORT)
}

pub(crate) fn resolve_daemon_port() -> u16 {
    let primary = std::env::var("CAELUS_DAEMON_PORT").ok();
    let fallback = std::env::var("CAELUS_PORT").ok();
    resolve_daemon_port_from_vars(primary.as_deref(), fallback.as_deref())
}

const DAEMON_MAIN_STACK_BYTES: usize = 8 * 1024 * 1024;
const DAEMON_WORKER_STACK_BYTES: usize = 4 * 1024 * 1024;

fn main() -> std::process::ExitCode {
    let builder = std::thread::Builder::new()
        .name("caelus-daemon-main".to_string())
        .stack_size(DAEMON_MAIN_STACK_BYTES);
    let handle = match builder.spawn(run_daemon_runtime) {
        Ok(h) => h,
        Err(err) => {
            eprintln!("CAELUS_DAEMON_FATAL: failed to spawn main thread: {err}");
            return std::process::ExitCode::from(1);
        }
    };
    match handle.join() {
        Ok(Ok(())) => std::process::ExitCode::SUCCESS,
        Ok(Err(err)) => {
            eprintln!("CAELUS_DAEMON_FATAL: {err}");
            std::process::ExitCode::from(1)
        }
        Err(_) => {
            eprintln!("CAELUS_DAEMON_FATAL: main runtime thread terminated abnormally");
            std::process::ExitCode::from(1)
        }
    }
}

fn run_daemon_runtime() -> Result<(), String> {
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(4)
        .thread_stack_size(DAEMON_WORKER_STACK_BYTES)
        .enable_all()
        .build()
        .map_err(|e| format!("Failed to initialize Tokio multi-thread runtime: {e}"))?;
    runtime.block_on(Box::pin(run_daemon_cli()))
}

async fn run_daemon_cli() -> Result<(), String> {
    let args: Vec<String> = std::env::args().collect();
    let data_dir =
        PathBuf::from(std::env::var("CAELUS_DATA_DIR").unwrap_or_else(|_| "data".into()));
    let db_path = PathBuf::from(std::env::var("CAELUS_DB_PATH").unwrap_or_else(|_| {
        data_dir
            .join("caelus_world.db")
            .to_string_lossy()
            .into_owned()
    }));
    let keystore = load_or_init_device_keystore(&data_dir)?;
    let vault_secret = expose_master_secret_utf8(&keystore);

    // 1. CLI Zero-Mock & Panic-Free Verification Gate (`--verify-zero-mock`)
    if args.iter().any(|a| a == "--verify-zero-mock") {
        let root = std::env::current_dir().map_err(|e| e.to_string())?;
        let audit = verify_zero_mock_and_panic_free_workspace(&root);
        let text = serde_json::to_string_pretty(&audit).unwrap_or_default();
        println!("{text}");
        if !audit.passed {
            return Err("Zero-Mock / Panic-Free workspace gate failed".to_string());
        }
        return Ok(());
    }

    // 2. CLI Full Invariants Gate (`--verify-invariants`)
    if args.iter().any(|a| a == "--verify-invariants") {
        verify_arrow_contract_conformance()?;
        let db = WorldDb::open(&db_path)?;
        let sqlite_rep = db.verify_carbon_invariants()?;
        let hybrid_paths = HybridDbPaths::under_data_dir(&data_dir);
        let kernel = HybridMaritimeKernel::open_and_verify(
            &hybrid_paths,
            &vault_secret,
            QueryGuardrails::default(),
        )?;
        let ledger_count = kernel.duckdb.verify_audit_ledger_chain()?;
        let dag_facts = kernel.kuzu.verify_port_dag_facts()?;
        let mem = evaluate_memory_gate()?;
        let root = resolve_workspace_root();
        let lean4 = verify_lean4_kernel_gate_olean(&root);
        let combined = json!({
            "ok": sqlite_rep.ok && mem.passed,
            "sqlite_world": sqlite_rep,
            "duckdb_audit_ledger_verified_rows": ledger_count,
            "kuzu_port_dag_facilities_verified": dag_facts.len(),
            "spark_gate_mode": caelus_spark_gate::spark_gate_execution_mode(),
            "spark_ada_native": caelus_spark_gate::is_native_ada_spark_linked(),
            "z3_verifier_backend": caelus_core::z3_formal::Z3_VERIFIER_BACKEND_ID,
            "ontology_backend": caelus_hybrid_db::kuzu_ontology::ONTOLOGY_BACKEND_ID,
            "lean4_olean_sha256": lean4.kernel_gate_olean_sha256,
            "lean4_kernel_gate": lean4,
            "boot_integrity": kernel.boot_report,
            "memory_gate": mem
        });
        println!(
            "{}",
            serde_json::to_string_pretty(&combined).unwrap_or_default()
        );
        if !sqlite_rep.ok || !mem.passed {
            return Err("CARBON invariant or memory gate failed".to_string());
        }
        return Ok(());
    }

    // 3. CLI Memory Budget Gate (`--verify-memory-gate`)
    if args.iter().any(|a| a == "--verify-memory-gate") {
        let db = WorldDb::open(&db_path)?;
        let _ = db.record_count();
        let hybrid_paths = HybridDbPaths::under_data_dir(&data_dir);
        let mut kernel = HybridMaritimeKernel::open_and_verify(
            &hybrid_paths,
            &vault_secret,
            QueryGuardrails::default(),
        )?;
        let now_ms = chrono::Utc::now().timestamp_millis();
        let _ = kernel.bootstrap_verified_seeds(&data_dir.join("seeds"), 250, now_ms)?;
        let mem = evaluate_memory_gate()?;
        println!("{}", serde_json::to_string_pretty(&mem).unwrap_or_default());
        if !mem.passed {
            return Err(format!(
                "Memory budget exceeded: WorkingSet={} MiB (limit 140 MiB), PrivateBytes={} MiB (limit 100 MiB)",
                mem.working_set_mib, mem.private_bytes_mib
            ));
        }
        return Ok(());
    }

    // 4. CLI Unified Section D 4-Gate Fail-Closed Self-Auditor (`--run-self-audit-gates`)
    if args.iter().any(|a| a == "--run-self-audit-gates") {
        let root = std::env::current_dir().map_err(|e| e.to_string())?;
        let matrix = run_all_four_fail_closed_gates(&root, &data_dir, &db_path, &vault_secret)?;
        println!(
            "{}",
            serde_json::to_string_pretty(&matrix).unwrap_or_default()
        );
        if !matrix.overall_passed {
            return Err(format!(
                "Section D Fail-Closed Self-Audit Gates failed ({} violations)",
                matrix.total_violations
            ));
        }
        return Ok(());
    }

    #[cfg(feature = "debug-tools")]
    {
        tracing_subscriber::fmt()
            .with_env_filter(
                std::env::var("RUST_LOG")
                    .unwrap_or_else(|_| "caelus_daemon=info,tower_http=info".into()),
            )
            .init();
    }

    let inbox_dir =
        PathBuf::from(std::env::var("CAELUS_INBOX_DIR").unwrap_or_else(|_| "data/inbox".into()));
    let dlq_dir = PathBuf::from(
        std::env::var("CAELUS_DLQ_DIR").unwrap_or_else(|_| "data/dead_letter".into()),
    );
    let strict_default = if args.iter().any(|a| a == "--airgap") {
        true
    } else {
        std::env::var("CAELUS_AIRGAP_STRICT")
            .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
            .unwrap_or(false)
    };

    let db = WorldDb::open(&db_path)?;
    let hybrid_paths = HybridDbPaths::under_data_dir(&data_dir);
    let mut hybrid_kernel = HybridMaritimeKernel::open_and_verify(
        &hybrid_paths,
        &vault_secret,
        QueryGuardrails::default(),
    )?;
    let now_ms = chrono::Utc::now().timestamp_millis();
    let seeds_dir = Path::new("data").join("seeds");
    if seeds_dir.is_dir() && hybrid_kernel.kuzu.port_authorities.is_empty() {
        let _ = hybrid_kernel.bootstrap_verified_seeds(&seeds_dir, 500, now_ms);
        let _ = hybrid_kernel.checkpoint_all();
    }

    let policy = SandboxPolicy::default();
    let wasm = WasmCollectorRuntime::new(policy)?;
    wasm.set_airgap_strict(strict_default);

    // Live WASI 0.2 Component Model sandboxed instantiation & execution preflight across staged plugins
    let verified_wasi_plugins = wasm.run_boot_live_verification()?;
    info!(
        "Verified {} WASI 0.2 plugin component(s) in fuel/memory-bounded sandbox",
        verified_wasi_plugins
    );

    let ingest_orchestrator = IngestOrchestrator::bootstrap(&data_dir, &hybrid_kernel);
    let core_engines = CoreEnginesService::new();
    let workspace_root = resolve_workspace_root();
    let core_orchestrator = caelus_assistant::CaelusCoreOrchestrator::new(workspace_root.clone());
    let mut v7_mind =
        caelus_assistant::v7_autonomous_mind::CaelusAutonomousBrainV7::new(workspace_root.clone())?;
    v7_mind
        .continual_learner
        .hydrate_records(db.load_all_v7_continual_learning());
    v7_mind
        .skill_registry
        .hydrate_promoted_skills(db.load_all_v7_promoted_skills());

    // Fail-closed boot cross-verification of Native Ada SPARK 2014 + Lean 4 KernelGate
    let boot_now_iso = chrono::Utc::now().to_rfc3339();
    let boot_dual = caelus_core::spark_gate_bridge::evaluate_dual_spark_and_lean4_six_gates(
        &workspace_root,
        &caelus_core::spark_gate_bridge::DualKernelSixGateRequest::canonical_self_test(),
        &boot_now_iso,
    );
    if !boot_dual.spark_ada_native
        || !boot_dual.lean4_verified
        || !boot_dual.cross_check_match
        || !boot_dual.approved
    {
        return Err(format!(
            "FAIL_CLOSED_DUAL_KERNEL_BOOT_GATE: spark_native={} lean4_verified={} match={} approved={} err={:?}",
            boot_dual.spark_ada_native,
            boot_dual.lean4_verified,
            boot_dual.cross_check_match,
            boot_dual.approved,
            boot_dual.lean4_error
        ));
    }
    info!(
        "Dual Ada SPARK 2014 ({}) + Lean 4 KernelGate ({}) boot cross-check PASSED",
        &boot_dual.spark_proof_sha256[..12.min(boot_dual.spark_proof_sha256.len())],
        &boot_dual.lean4_proof_sha256[..12.min(boot_dual.lean4_proof_sha256.len())]
    );

    let crypto_vault = HardenedCryptoVaultDag::new_argon2id(
        keystore.master_secret.expose_secret(),
        &keystore.argon2id_salt_16,
        keystore.ed25519_seed_32.expose_secret(),
    )
    .map_err(|e| format!("Argon2id vault initialization failed: {e}"))?;
    let user_vault_dir = PathBuf::from(
        std::env::var("CAELUS_USER_VAULT_DIR")
            .unwrap_or_else(|_| data_dir.join("user_vault").to_string_lossy().into_owned()),
    );
    let fleet_vault =
        EmptyStartFleetVault::open(&user_vault_dir, keystore.master_secret.expose_secret())
            .map_err(|e| format!("EmptyStartFleetVault initialization failed: {e}"))?;
    let pier_crdt = PierCrdtNode::new("PIER-LOCAL-PRIMARY", 0xCAE1_0500_0000_0001);

    let initial_scenarios = load_initial_m45_scenarios(&data_dir, &inbox_dir, &db);
    let (events_tx, _) = broadcast::channel::<String>(256);
    let (imo_progress_tx, _) = broadcast::channel::<String>(256);
    let (v7_mind_tx, _) = broadcast::channel::<String>(256);
    let (v7_status_watch_tx, v7_status_watch_rx) =
        tokio::sync::watch::channel((Arc::new(json!({ "ok": true })), std::time::Instant::now()));
    let (v7_workspace_watch_tx, v7_workspace_watch_rx) = tokio::sync::watch::channel((
        Arc::new(json!({ "ok": true, "episodes": [] })),
        std::time::Instant::now(),
    ));

    let state = Arc::new(AppState {
        db,
        hybrid: Mutex::new(hybrid_kernel),
        crypto_vault: Mutex::new(crypto_vault),
        fleet_vault: Mutex::new(fleet_vault),
        pier_crdt: Mutex::new(pier_crdt),
        scenarios: Mutex::new(initial_scenarios),
        ingest_orchestrator: Mutex::new(ingest_orchestrator),
        core_engines: Mutex::new(core_engines),
        core_orchestrator: Mutex::new(core_orchestrator),
        v7_mind: Mutex::new(v7_mind),
        v7_status_watch_tx,
        v7_status_watch_rx,
        v7_workspace_watch_tx,
        v7_workspace_watch_rx,
        v7_heartbeat_inflight: std::sync::atomic::AtomicBool::new(false),
        wasm,
        events_tx,
        imo_progress_tx,
        v7_mind_tx,
        workspace_root,
        data_dir,
        inbox_dir: inbox_dir.clone(),
        dlq_dir,
        vault_secret: keystore.master_secret,
        ed25519_seed_32: keystore.ed25519_seed_32,
        mlkem768_seed_64: keystore.mlkem768_seed_64,
        x25519_seed_32: keystore.x25519_seed_32,
        session_token: keystore.session_bearer_token,
    });

    spawn_inbox_channel_worker(&state, inbox_dir);
    v7_mind_api::prime_v7_read_cache(&state);
    v7_mind_api::spawn_v7_autonomous_mind_heartbeat(&state);

    let app = build_daemon_router(state);

    let port = resolve_daemon_port();
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .map_err(|e| format!("Failed to bind 127.0.0.1:{port} loopback socket: {e}"))?;
    info!("CAELUS Daemon listening strictly on http://{}", addr);
    eprintln!(
        "CAELUS Daemon listening strictly on http://{addr} (Ada SPARK 2014 + Lean 4 KernelGate + ML-KEM-768 verified)"
    );
    axum::serve(listener, app)
        .await
        .map_err(|e| format!("Axum server error: {e}"))
}

fn spawn_inbox_channel_worker(state: &Arc<AppState>, inbox_dir: PathBuf) {
    if let Ok(mut rx) = inbox_watcher::spawn_inbox_watcher(inbox_dir) {
        let state_bg = Arc::clone(state);
        tokio::spawn(async move {
            while let Some(art) = rx.recv().await {
                let _ = state_bg.db.record_inbox_artifact(
                    &art.sha256_hex,
                    &art.file_name,
                    &art.extension,
                    art.size_bytes,
                    &art.detected_at_iso,
                );
                let mut channel_diagnostic: Option<Value> = None;
                if art.sub_channel == "M38_CONTRACTS" && art.extension == "json" {
                    if let Ok(raw) = std::fs::read(&art.path) {
                        let uri = format!("USER_VAULT://inbox/contracts/{}", art.file_name);
                        match validate_m38_contract_bytes(&raw, &uri, &art.detected_at_iso) {
                            Ok(verified) => {
                                if let Ok(mut vguard) = state_bg.crypto_vault.lock() {
                                    let _ = vguard.append_signed_record(
                                        format!("M38:{}", verified.record.contract_id),
                                        &uri,
                                        &art.detected_at_iso,
                                        &raw,
                                    );
                                }
                            }
                            Err(diag) => {
                                channel_diagnostic = serde_json::to_value(diag).ok();
                            }
                        }
                    }
                } else if art.sub_channel == "M45_SCENARIOS" && art.extension == "json" {
                    if let Ok(raw) = std::fs::read(&art.path) {
                        if let Ok(mut sguard) = state_bg.scenarios.lock() {
                            ingest_scenarios_json_bytes(&raw, &mut sguard);
                            let _ = persist_scenarios_disk(&state_bg.data_dir, &sguard);
                        }
                    }
                } else if art.sub_channel == "M45_VOYAGES" && art.extension == "csv" {
                    if let Ok(raw) = std::fs::read(&art.path) {
                        let uri = format!("USER_VAULT://inbox/voyages/{}", art.file_name);
                        match parse_and_validate_m45_csv_atomic(&raw, &uri, &art.detected_at_iso) {
                            Ok((rows, _)) => {
                                if let Ok(mut sguard) = state_bg.scenarios.lock() {
                                    register_empirical_corridor_scenarios_if_absent(
                                        &rows,
                                        &mut sguard,
                                    );
                                }
                                if let Ok(mut vguard) = state_bg.crypto_vault.lock() {
                                    let _ = vguard.append_signed_record(
                                        format!("M45:{}:rows={}", art.file_name, rows.len()),
                                        &uri,
                                        &art.detected_at_iso,
                                        &raw,
                                    );
                                }
                            }
                            Err(diag) => {
                                channel_diagnostic = serde_json::to_value(diag).ok();
                            }
                        }
                    }
                }
                let evt = json!({
                    "type": "INBOX_ARTIFACT_DETECTED",
                    "sub_channel": art.sub_channel,
                    "file": art.file_name,
                    "extension": art.extension,
                    "size_bytes": art.size_bytes,
                    "sha256_hex": art.sha256_hex,
                    "detected_at_iso": art.detected_at_iso,
                    "diagnostic": channel_diagnostic,
                })
                .to_string();
                let _ = state_bg.events_tx.send(evt);
            }
        });
    }
}

#[cfg(test)]
mod pna_cors_tests {
    use super::*;
    use crate::agencies_sof::validate_outbound_https_url_ssrf_safe;
    use crate::cors::attach_pna_and_cors;
    use crate::db::VaultIngestRequest;
    use axum::{
        http::{HeaderMap, HeaderValue, StatusCode},
        routing::{get, post},
        Router,
    };

    #[test]
    fn daemon_port_resolution_prefers_caelus_daemon_port_with_legacy_caelus_port_fallback() {
        assert_eq!(
            resolve_daemon_port_from_vars(Some("9191"), Some("8888")),
            9191
        );
        assert_eq!(resolve_daemon_port_from_vars(None, Some("8899")), 8899);
        assert_eq!(resolve_daemon_port_from_vars(Some(""), Some("8901")), 8901);
        assert_eq!(
            resolve_daemon_port_from_vars(Some("invalid"), Some("8902")),
            8902
        );
        assert_eq!(resolve_daemon_port_from_vars(Some("0"), Some("8903")), 8903);
        assert_eq!(resolve_daemon_port_from_vars(None, None), 8787);
    }

    async fn spawn_pna_cors_test_server() -> Result<String, String> {
        let router = attach_pna_and_cors(
            Router::new()
                .route("/api/health", get(|| async { StatusCode::OK }))
                .route(
                    "/api/fleet/forge-glb",
                    post(|| async {
                        let mut headers = HeaderMap::new();
                        headers.insert("x-caelus-triangles", HeaderValue::from_static("1024"));
                        headers.insert(
                            "x-caelus-sha256",
                            HeaderValue::from_static("0123456789abcdef"),
                        );
                        headers.insert("x-caelus-forge-ms", HeaderValue::from_static("14"));
                        (StatusCode::OK, headers, "ok")
                    }),
                ),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| e.to_string())?;
        let addr = listener.local_addr().map_err(|e| e.to_string())?;
        tokio::spawn(async move {
            let _ = axum::serve(listener, router).await;
        });
        Ok(format!("http://{addr}"))
    }

    #[tokio::test]
    async fn pna_and_cors_allow_production_and_local_origins_with_private_network_header(
    ) -> Result<(), String> {
        let base_url = spawn_pna_cors_test_server().await?;
        let client = reqwest::Client::builder()
            .no_proxy()
            .build()
            .map_err(|e| e.to_string())?;

        for origin in [
            "https://app.caelusmaritime.dev",
            "https://caelusmaritime.dev",
            "http://127.0.0.1:5173",
            "http://localhost:5173",
            "http://127.0.0.1:4173",
        ] {
            let preflight = client
                .request(
                    reqwest::Method::OPTIONS,
                    format!("{base_url}/api/fleet/forge-glb"),
                )
                .header("Origin", origin)
                .header("Access-Control-Request-Method", "POST")
                .header(
                    "Access-Control-Request-Headers",
                    "content-type, authorization",
                )
                .header("Access-Control-Request-Private-Network", "true")
                .send()
                .await
                .map_err(|e| e.to_string())?;

            assert_eq!(preflight.status(), reqwest::StatusCode::OK);
            assert_eq!(
                preflight
                    .headers()
                    .get("access-control-allow-origin")
                    .and_then(|v| v.to_str().ok()),
                Some(origin)
            );
            assert_eq!(
                preflight
                    .headers()
                    .get("access-control-allow-private-network")
                    .and_then(|v| v.to_str().ok()),
                Some("true")
            );

            let allow_methods = preflight
                .headers()
                .get("access-control-allow-methods")
                .and_then(|v| v.to_str().ok())
                .unwrap_or_default()
                .to_ascii_uppercase();
            assert!(allow_methods.contains("GET"));
            assert!(allow_methods.contains("POST"));
            assert!(allow_methods.contains("OPTIONS"));

            let allow_headers = preflight
                .headers()
                .get("access-control-allow-headers")
                .and_then(|v| v.to_str().ok())
                .unwrap_or_default()
                .to_ascii_lowercase();
            assert!(allow_headers.contains("content-type"));
            assert!(allow_headers.contains("authorization"));
        }

        // Without access-control-request-private-network, the PNA response header is omitted
        let standard_preflight = client
            .request(reqwest::Method::OPTIONS, format!("{base_url}/api/health"))
            .header("Origin", "https://app.caelusmaritime.dev")
            .header("Access-Control-Request-Method", "GET")
            .send()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(standard_preflight.status(), reqwest::StatusCode::OK);
        assert!(standard_preflight
            .headers()
            .get("access-control-allow-private-network")
            .is_none());

        // Actual POST exposes forge telemetry headers
        let post_resp = client
            .post(format!("{base_url}/api/fleet/forge-glb"))
            .header("Origin", "https://app.caelusmaritime.dev")
            .send()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(post_resp.status(), reqwest::StatusCode::OK);
        let expose_headers = post_resp
            .headers()
            .get("access-control-expose-headers")
            .and_then(|v| v.to_str().ok())
            .unwrap_or_default()
            .to_ascii_lowercase();
        assert!(expose_headers.contains("x-caelus-triangles"));
        assert!(expose_headers.contains("x-caelus-sha256"));
        assert!(expose_headers.contains("x-caelus-forge-ms"));
        assert!(expose_headers.contains("x-caelus-execution-tier"));
        assert!(expose_headers.contains("x-caelus-glb-source-mode"));
        assert!(expose_headers.contains("x-caelus-openusd-url"));
        assert!(expose_headers.contains("x-caelus-openusd-sha256"));
        assert!(expose_headers.contains("x-caelus-ada-spark-verified"));
        assert!(expose_headers.contains("x-caelus-ada-spark-native"));
        assert_eq!(
            post_resp
                .headers()
                .get("cross-origin-resource-policy")
                .and_then(|v| v.to_str().ok()),
            Some("cross-origin")
        );

        // Untrusted origin is rejected by CORS allow_origin AND denied PNA header
        let untrusted = client
            .request(reqwest::Method::OPTIONS, format!("{base_url}/api/health"))
            .header("Origin", "https://untrusted.example.com")
            .header("Access-Control-Request-Method", "GET")
            .header("Access-Control-Request-Private-Network", "true")
            .send()
            .await
            .map_err(|e| e.to_string())?;
        assert!(untrusted
            .headers()
            .get("access-control-allow-origin")
            .is_none());
        assert!(untrusted
            .headers()
            .get("access-control-allow-private-network")
            .is_none());

        // SSRF IP & URL validator checks
        for bad_url in [
            "http://127.0.0.1:8787/api/health",
            "http://10.0.0.1/internal",
            "http://169.254.169.254/latest/meta-data/",
            "https://169.254.169.254/latest/meta-data/",
            "https://[::1]/secret",
            "https://localhost/admin",
            "https://evil.example.com/feed.json",
        ] {
            assert!(
                validate_outbound_https_url_ssrf_safe(bad_url)
                    .await
                    .is_err(),
                "SSRF guard must block {bad_url}"
            );
        }

        // FTS5 special-operator escaping & module listing without 400
        let tmp_db_path =
            std::env::temp_dir().join(format!("caelus_fts_test_{}.db", std::process::id()));
        let _ = std::fs::remove_file(&tmp_db_path);
        let wdb = WorldDb::open(&tmp_db_path)?;
        let _ = wdb.ingest_record(&VaultIngestRequest {
            entity_id: "M11:TEST-01".to_string(),
            entity_type: "vault_artifact".to_string(),
            domain_channel: "M11".to_string(),
            source_uri: "caelus://test/m11".to_string(),
            source_tier: "USER_VAULT".to_string(),
            ttl_seconds: 600,
            payload_json: json!({"note": "alpha-beta \"quoted\" : * ^"}),
        })?;
        assert_eq!(wdb.fts_search_scoped(None, Some("M11"), 10)?.len(), 1);
        assert!(wdb
            .fts_search_scoped(Some("alpha-beta \"quoted\" : * ^"), Some("M11"), 10)
            .is_ok());
        assert!(wdb
            .fts_search_scoped(Some("--- ::: \"\" *** ^^^"), None, 10)
            .is_ok());
        let _ = std::fs::remove_file(&tmp_db_path);

        Ok(())
    }
}
