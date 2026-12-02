#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]

//! CAELUS OS — Local Source-of-Truth & Neuro-Symbolic Kernel Daemon (`127.0.0.1:8787`)
//! Bridges Hybrid DuckDB (`schemas/duckdb_core_ddl.sql`) + Kuzu Ontology (`schemas/kuzu_ontology.cypher`)
//! + Z3 Formal Invariants (`schemas/z3_invariants.md`) + Zero-Copy Apache Arrow IPC (`contracts/ipc_arrow_contract.json`)
//! + SQLite WAL/FTS5 + Wasmtime Sandbox + Live Inbox Watcher.

mod agencies_sof;
mod carbon_gates;
mod db;
mod fleet_api;
mod inbox_watcher;
mod jcs;
mod mcp;
mod wasm_host;

use agencies_sof::{
    AgencyListQuery, BatchIngestRequest, CreateSofInput, RemoteDirectoryHarvestRequest,
};
use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        Path as AxumPath, Query, Request, State,
    },
    http::{header, HeaderMap, HeaderValue, Method, StatusCode},
    middleware::{self, Next},
    response::{
        sse::{Event as SseEvent, KeepAlive, Sse},
        IntoResponse, Response,
    },
    routing::{get, post},
    Json, Router,
};
use caelus_assistant::{
    evaluate_governed_action, generate_official_correspondence, inject_ocr_manifest_on_device,
    process_local_voice_command, query_port_facility_matrix, ActorRole, CorrespondenceParams,
    LocalVoiceCommandInput,
};
use caelus_core::z3_formal::MaritimeActionProposal;
use caelus_core::z3_maritime_gates::ExportMode;
use caelus_daemon_core::coalesced_snapshot::build_coalesced_snapshot;
use caelus_daemon_core::m38_contracts::{
    apply_m31_redaction, scan_m38_contracts_dir, validate_m38_contract_bytes, M38ModuleSnapshot,
};
use caelus_daemon_core::m45_voyages::{
    parse_and_validate_m45_csv_atomic, scan_m45_voyages_dir, PlannedCorridorScenario,
};
use caelus_hybrid_db::arrow_bridge::{verify_arrow_contract_conformance, SpatialIntentActionType};
use caelus_hybrid_db::crypto_vault_dag::HardenedCryptoVaultDag;
use caelus_hybrid_db::duckdb_engine::QueryGuardrails;
use caelus_hybrid_db::pier_crdt::{PierCrdtNode, PierSyncPacket};
use caelus_hybrid_db::{HybridDbPaths, HybridMaritimeKernel};
use caelus_vault::fleet_vault::EmptyStartFleetVault;
use carbon_gates::{
    evaluate_memory_gate, run_all_four_fail_closed_gates, verify_zero_mock_and_panic_free_workspace,
};
use db::{VaultIngestRequest, WorldDb};
use fleet_api::{
    create_company_handler, forge_glb_handler, get_vessel_model_asset_handler,
    list_companies_handler, list_vessels_handler, rapids_status_handler, register_vessel_handler,
};
use futures_util::stream;
use jcs::jcs_sha256_seal;
use mcp::{handle_mcp_rpc, McpRequest};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::convert::Infallible;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tokio::sync::broadcast;
use tower_http::cors::CorsLayer;
use tracing::info;
use wasm_host::{SandboxPolicy, WasmCollectorRuntime};

const ARROW_IPC_MIME: &str = "application/vnd.apache.arrow.stream";

pub(crate) struct AppState {
    db: WorldDb,
    hybrid: Mutex<HybridMaritimeKernel>,
    crypto_vault: Mutex<HardenedCryptoVaultDag>,
    fleet_vault: Mutex<EmptyStartFleetVault>,
    pier_crdt: Mutex<PierCrdtNode>,
    scenarios: Mutex<BTreeMap<String, PlannedCorridorScenario>>,
    wasm: WasmCollectorRuntime,
    events_tx: broadcast::Sender<String>,
    inbox_dir: PathBuf,
    dlq_dir: PathBuf,
}

#[derive(Deserialize)]
struct SearchParams {
    q: String,
    limit: Option<usize>,
}

#[derive(Deserialize)]
struct AirgapToggleRequest {
    airgap_strict: bool,
}

#[derive(Deserialize)]
struct ScorecardQuery {
    unlocode: Option<String>,
}

#[derive(Deserialize)]
struct SofListQuery {
    vessel_imo: Option<String>,
    unlocode: Option<String>,
}

#[derive(Deserialize)]
struct SofExportQuery {
    format: Option<String>,
}

#[derive(Deserialize)]
struct PortMatrixQuery {
    country_iso2: Option<String>,
    un_locode: Option<String>,
    min_draft_m: Option<f32>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SpatialIntentSubmission {
    actor_role: ActorRole,
    action_type: SpatialIntentActionType,
    proposal: MaritimeActionProposal,
    target_time_start_ms: Option<i64>,
    target_time_end_ms: Option<i64>,
    payload_json: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct OcrManifestSubmission {
    ocr_raw_text: String,
}

#[derive(Deserialize)]
struct M38Query {
    export_mode: Option<String>,
}

#[derive(Serialize)]
struct HealthResponse {
    status: &'static str,
    version: &'static str,
    branch: &'static str,
    airgap_strict: bool,
    verified_records: i64,
    working_set_mib: f64,
    private_bytes_mib: f64,
    vault_head_blake3: String,
    crdt_root_blake3: String,
    m38_contracts_available: bool,
    m45_voyages_available: bool,
    inbox_dir: String,
    timestamp_utc: String,
}

#[tokio::main]
async fn main() {
    if let Err(err) = run_daemon_cli().await {
        eprintln!("CAELUS_DAEMON_FATAL: {err}");
        std::process::exit(1);
    }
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
    let vault_secret = std::env::var("CAELUS_VAULT_KEY")
        .unwrap_or_else(|_| "CAELUS-OFFLINE-LOCAL-DEVICE-KEY-V4".into());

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
        let combined = json!({
            "ok": sqlite_rep.ok && mem.passed,
            "sqlite_world": sqlite_rep,
            "duckdb_audit_ledger_verified_rows": ledger_count,
            "kuzu_port_dag_facilities_verified": dag_facts.len(),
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
    let strict_default = std::env::var("CAELUS_AIRGAP_STRICT")
        .map(|v| v != "0" && v.to_lowercase() != "false")
        .unwrap_or(true);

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

    // Optional WASI 0.2 ingest plugin preflight check if compiled artifact is staged locally
    let staged_ingest_wasm = Path::new("target/wasm32-wasip2/release/caelus_plugin_ingest.wasm");
    if staged_ingest_wasm.is_file() {
        let _ = wasm.verify_component_binary(staged_ingest_wasm)?;
        if std::env::var("CAELUS_PRECOMPILE_WASI").as_deref() == Ok("1") {
            let _ = wasm.compile_verified_wasi_component(staged_ingest_wasm)?;
        }
    }

    let crypto_vault = HardenedCryptoVaultDag::new_argon2id(
        vault_secret.as_bytes(),
        b"CAELUS_CARBON_V4",
        &[0xCAu8; 32],
    )
    .map_err(|e| format!("Argon2id vault initialization failed: {e}"))?;
    let user_vault_dir = PathBuf::from(
        std::env::var("CAELUS_USER_VAULT_DIR")
            .unwrap_or_else(|_| data_dir.join("user_vault").to_string_lossy().into_owned()),
    );
    let fleet_vault = EmptyStartFleetVault::open(&user_vault_dir, vault_secret.as_bytes())
        .map_err(|e| format!("EmptyStartFleetVault initialization failed: {e}"))?;
    let pier_crdt = PierCrdtNode::new("PIER-LOCAL-PRIMARY", 0xCAE1_0500_0000_0001);

    let (events_tx, _) = broadcast::channel::<String>(256);

    let state = Arc::new(AppState {
        db,
        hybrid: Mutex::new(hybrid_kernel),
        crypto_vault: Mutex::new(crypto_vault),
        fleet_vault: Mutex::new(fleet_vault),
        pier_crdt: Mutex::new(pier_crdt),
        scenarios: Mutex::new(BTreeMap::new()),
        wasm,
        events_tx: events_tx.clone(),
        inbox_dir: inbox_dir.clone(),
        dlq_dir,
    });

    if let Ok(mut rx) = inbox_watcher::spawn_inbox_watcher(inbox_dir) {
        let state_bg = Arc::clone(&state);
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
                } else if art.sub_channel == "M45_VOYAGES" && art.extension == "csv" {
                    if let Ok(raw) = std::fs::read(&art.path) {
                        let uri = format!("USER_VAULT://inbox/voyages/{}", art.file_name);
                        match parse_and_validate_m45_csv_atomic(&raw, &uri, &art.detected_at_iso) {
                            Ok((rows, _)) => {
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

    let app = attach_pna_and_cors(
        Router::new()
            // Core V4.0 + CARBON Coalesced Spine endpoints
            .route("/api/health", get(health_handler))
            .route("/api/v1/snapshot", get(coalesced_snapshot_handler))
            .route("/api/sse", get(sse_handler))
            .route("/api/v1/inbox/m38", get(m38_contracts_handler))
            .route("/api/v1/inbox/m45", get(m45_voyages_handler))
            .route("/api/v1/crdt/sync", post(crdt_sync_handler))
            .route("/api/airgap", post(airgap_handler))
            .route("/api/vault/ingest", post(ingest_handler))
            .route("/api/search", get(search_handler))
            .route("/api/stream", get(ws_handler))
            .route("/mcp", post(mcp_handler))
            // Empty-Start Fleet Vault & Adaptive Photo-to-GLB / OpenUSD Forge endpoints
            .route(
                "/api/fleet/companies",
                get(list_companies_handler).post(create_company_handler),
            )
            .route("/api/fleet/forge-glb", post(forge_glb_handler))
            .route(
                "/api/fleet/vessels",
                get(list_vessels_handler).post(register_vessel_handler),
            )
            .route(
                "/api/fleet/models/{asset}",
                get(get_vessel_model_asset_handler),
            )
            .route("/api/lakehouse/rapids-status", get(rapids_status_handler))
            // OpenAPI 3.1.0 Global Agencies & BIMCO SOF endpoints
            .route("/api/v1/agencies", get(v1_list_agencies_handler))
            .route("/api/v1/agencies/ingest", post(v1_ingest_agencies_handler))
            .route(
                "/api/v1/agencies/harvest",
                post(v1_harvest_agencies_handler),
            )
            .route(
                "/api/v1/agencies/{agency_id}/scorecard",
                get(v1_agency_scorecard_handler),
            )
            .route(
                "/api/v1/sof",
                get(v1_list_sof_handler).post(v1_create_sof_handler),
            )
            .route("/api/v1/sof/{sof_id}/export", get(v1_export_sof_handler))
            .route("/api/v1/invariants", get(v1_invariants_handler))
            .route("/api/v1/memory-gate", get(v1_memory_gate_handler))
            // Apache Arrow Zero-Copy IPC Contract Streams (`contracts/ipc_arrow_contract.json`)
            .route(
                "/api/v1/ipc/vessel_state_4d",
                get(ipc_vessel_state_4d_handler),
            )
            .route(
                "/api/v1/ipc/port_hierarchy_node",
                get(ipc_port_hierarchy_handler),
            )
            .route(
                "/api/v1/ipc/assistant_spatial_intent",
                post(ipc_assistant_spatial_intent_handler),
            )
            // Assistant Reasoning & Governance endpoints
            .route(
                "/api/v1/assistant/port-matrix",
                get(assistant_port_matrix_handler),
            )
            .route(
                "/api/v1/assistant/ocr-manifest",
                post(assistant_ocr_handler),
            )
            .route("/api/v1/assistant/voice", post(assistant_voice_handler))
            .route(
                "/api/v1/assistant/correspondence",
                post(assistant_correspondence_handler),
            )
            .with_state(state),
    );

    let port: u16 = std::env::var("CAELUS_DAEMON_PORT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(8787);
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    info!("CAELUS Daemon listening strictly on http://{}", addr);

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .map_err(|e| format!("Failed to bind 127.0.0.1:{port} loopback socket: {e}"))?;
    axum::serve(listener, app)
        .await
        .map_err(|e| format!("Axum server error: {e}"))
}

fn build_cors_layer() -> CorsLayer {
    CorsLayer::new()
        .allow_origin([
            HeaderValue::from_static("https://app.caelusmaritime.dev"),
            HeaderValue::from_static("http://127.0.0.1:5173"),
            HeaderValue::from_static("http://localhost:5173"),
        ])
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers([
            header::CONTENT_TYPE,
            header::AUTHORIZATION,
            header::IF_NONE_MATCH,
            header::ACCEPT,
        ])
        .expose_headers([
            header::HeaderName::from_static("x-caelus-triangles"),
            header::HeaderName::from_static("x-caelus-sha256"),
            header::HeaderName::from_static("x-caelus-forge-ms"),
            header::ETAG,
            header::CONTENT_DISPOSITION,
            header::HeaderName::from_static("x-caelus-glb-sha256"),
            header::HeaderName::from_static("x-caelus-provenance"),
        ])
}

async fn pna_header_middleware(req: Request, next: Next) -> Response {
    let wants_private_network = req
        .headers()
        .contains_key("access-control-request-private-network");
    let mut resp = next.run(req).await;
    if wants_private_network {
        resp.headers_mut().insert(
            header::HeaderName::from_static("access-control-allow-private-network"),
            HeaderValue::from_static("true"),
        );
    }
    resp
}

fn attach_pna_and_cors(router: Router) -> Router {
    router
        .layer(build_cors_layer())
        .layer(middleware::from_fn(pna_header_middleware))
}

fn arrow_ipc_response(ipc_bytes: Vec<u8>) -> Response {
    let mut resp = (StatusCode::OK, ipc_bytes).into_response();
    resp.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static(ARROW_IPC_MIME),
    );
    resp
}

fn json_with_etag_response(req_headers: &HeaderMap, value: &Value) -> Response {
    let Ok((jcs_body, sha)) = jcs_sha256_seal(value) else {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "JCS serialization failed" })),
        )
            .into_response();
    };
    let etag_val = format!("\"sha256-{}\"", sha);

    if let Some(if_none_match) = req_headers.get(header::IF_NONE_MATCH) {
        if let Ok(raw_hdr) = if_none_match.to_str() {
            if raw_hdr
                .split(',')
                .any(|cand| cand.trim() == etag_val || cand.trim() == "*")
            {
                let mut resp = StatusCode::NOT_MODIFIED.into_response();
                if let Ok(hv) = HeaderValue::from_str(&etag_val) {
                    resp.headers_mut().insert(header::ETAG, hv);
                }
                return resp;
            }
        }
    }

    let mut resp = (StatusCode::OK, jcs_body).into_response();
    resp.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/json; charset=utf-8"),
    );
    if let Ok(hv) = HeaderValue::from_str(&etag_val) {
        resp.headers_mut().insert(header::ETAG, hv);
    }
    resp
}

fn error_response(code: u16, msg: String) -> Response {
    let status = StatusCode::from_u16(code).unwrap_or(StatusCode::BAD_REQUEST);
    (status, Json(json!({ "error": msg }))).into_response()
}

// ─────────────────────── Arrow IPC & Assistant Handlers ───────────────────────

async fn ipc_vessel_state_4d_handler(State(state): State<Arc<AppState>>) -> Response {
    let Ok(guard) = state.hybrid.lock() else {
        return error_response(500, "hybrid kernel mutex poisoned".to_string());
    };
    match guard.duckdb.export_hot_vessel_state_4d_ipc() {
        Ok(bytes) => arrow_ipc_response(bytes),
        Err(e) => error_response(500, e),
    }
}

async fn ipc_port_hierarchy_handler(State(state): State<Arc<AppState>>) -> Response {
    let Ok(guard) = state.hybrid.lock() else {
        return error_response(500, "hybrid kernel mutex poisoned".to_string());
    };
    match guard.export_port_hierarchy_ipc() {
        Ok(bytes) => arrow_ipc_response(bytes),
        Err(e) => error_response(500, e),
    }
}

async fn ipc_assistant_spatial_intent_handler(
    State(state): State<Arc<AppState>>,
    Json(sub): Json<SpatialIntentSubmission>,
) -> Response {
    let Ok(mut guard) = state.hybrid.lock() else {
        return error_response(500, "hybrid kernel mutex poisoned".to_string());
    };
    let now_ms = chrono::Utc::now().timestamp_millis();
    match evaluate_governed_action(
        &mut guard,
        sub.actor_role,
        sub.action_type,
        sub.proposal,
        now_ms,
    ) {
        Ok(env) => match env.to_arrow_ipc_bytes(
            sub.target_time_start_ms,
            sub.target_time_end_ms,
            sub.payload_json,
        ) {
            Ok(ipc) => arrow_ipc_response(ipc),
            Err(e) => error_response(500, e.to_string()),
        },
        Err(e) => error_response(403, e.to_string()),
    }
}

async fn assistant_port_matrix_handler(
    State(state): State<Arc<AppState>>,
    Query(q): Query<PortMatrixQuery>,
) -> Response {
    let Ok(guard) = state.hybrid.lock() else {
        return error_response(500, "hybrid kernel mutex poisoned".to_string());
    };
    let rows = query_port_facility_matrix(
        &guard,
        q.country_iso2.as_deref(),
        q.un_locode.as_deref(),
        q.min_draft_m,
    );
    (
        StatusCode::OK,
        Json(json!({ "rows": rows, "count": rows.len() })),
    )
        .into_response()
}

async fn assistant_ocr_handler(
    State(state): State<Arc<AppState>>,
    Json(sub): Json<OcrManifestSubmission>,
) -> Response {
    let Ok(mut guard) = state.hybrid.lock() else {
        return error_response(500, "hybrid kernel mutex poisoned".to_string());
    };
    let now_ms = chrono::Utc::now().timestamp_millis();
    match inject_ocr_manifest_on_device(&mut guard, &sub.ocr_raw_text, now_ms) {
        Ok(manifest) => (StatusCode::CREATED, Json(manifest)).into_response(),
        Err(e) => error_response(422, e),
    }
}

async fn assistant_voice_handler(Json(input): Json<LocalVoiceCommandInput>) -> Response {
    let out = process_local_voice_command(&input);
    (StatusCode::OK, Json(out)).into_response()
}

async fn assistant_correspondence_handler(
    State(state): State<Arc<AppState>>,
    Json(params): Json<CorrespondenceParams>,
) -> Response {
    let Ok(guard) = state.hybrid.lock() else {
        return error_response(500, "hybrid kernel mutex poisoned".to_string());
    };
    match generate_official_correspondence(&guard, &params) {
        Ok(doc) => (StatusCode::OK, Json(doc)).into_response(),
        Err(e) => error_response(422, e),
    }
}

async fn v1_memory_gate_handler() -> Response {
    match evaluate_memory_gate() {
        Ok(rep) => {
            let status = if rep.passed {
                StatusCode::OK
            } else {
                StatusCode::CONFLICT
            };
            (status, Json(rep)).into_response()
        }
        Err(e) => error_response(500, e),
    }
}

// ─────────────────────────── OpenAPI v1 Handlers ───────────────────────────

async fn v1_list_agencies_handler(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(query): Query<AgencyListQuery>,
) -> Response {
    match state.db.query_agencies(query) {
        Ok(res) => {
            let val = serde_json::to_value(&res).unwrap_or_else(|_| json!({ "items": [] }));
            json_with_etag_response(&headers, &val)
        }
        Err((code, msg)) => error_response(code, msg),
    }
}

async fn v1_ingest_agencies_handler(
    State(state): State<Arc<AppState>>,
    Json(body): Json<Value>,
) -> Response {
    let items: Vec<Value> =
        if let Ok(batch) = serde_json::from_value::<BatchIngestRequest>(body.clone()) {
            batch.records
        } else if let Some(arr) = body.as_array() {
            arr.clone()
        } else {
            vec![body]
        };

    let total = items.len();
    let report = state.db.ingest_agencies_batch(items, &state.dlq_dir);

    if total == 1 && report.accepted_count == 0 {
        return (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(serde_json::to_value(&report).unwrap_or_default()),
        )
            .into_response();
    }

    let status = if report.accepted_count > 0 {
        StatusCode::CREATED
    } else {
        StatusCode::OK
    };
    (
        status,
        Json(serde_json::to_value(&report).unwrap_or_default()),
    )
        .into_response()
}

async fn v1_harvest_agencies_handler(
    State(state): State<Arc<AppState>>,
    Json(req): Json<RemoteDirectoryHarvestRequest>,
) -> Response {
    let airgap = state.wasm.is_airgap_strict();
    match state
        .db
        .harvest_remote_directory(req, airgap, &state.dlq_dir)
        .await
    {
        Ok(val) => (StatusCode::OK, Json(val)).into_response(),
        Err((code, msg)) => error_response(code, msg),
    }
}

async fn v1_agency_scorecard_handler(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    AxumPath(agency_id): AxumPath<String>,
    Query(q): Query<ScorecardQuery>,
) -> Response {
    match state
        .db
        .get_agency_scorecard(&agency_id, q.unlocode.as_deref())
    {
        Ok(Some(card)) => {
            let val = serde_json::to_value(&card).unwrap_or_default();
            json_with_etag_response(&headers, &val)
        }
        Ok(None) => error_response(404, format!("AGENCY_NOT_FOUND: {agency_id}")),
        Err((code, msg)) => error_response(code, msg),
    }
}

async fn v1_list_sof_handler(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(q): Query<SofListQuery>,
) -> Response {
    match state
        .db
        .list_sof_records(q.vessel_imo.as_deref(), q.unlocode.as_deref())
    {
        Ok(items) => {
            let val = json!({ "items": items, "count": items.len() });
            json_with_etag_response(&headers, &val)
        }
        Err((code, msg)) => error_response(code, msg),
    }
}

async fn v1_create_sof_handler(
    State(state): State<Arc<AppState>>,
    Json(input): Json<CreateSofInput>,
) -> Response {
    match state.db.create_and_seal_sof(input) {
        Ok(created) => {
            let val = serde_json::to_value(&created).unwrap_or_default();
            let (jcs_body, sha) = jcs_sha256_seal(&val)
                .unwrap_or_else(|_| (val.to_string(), created.sha256_seal.clone()));
            let mut resp = (StatusCode::CREATED, jcs_body).into_response();
            resp.headers_mut().insert(
                header::CONTENT_TYPE,
                HeaderValue::from_static("application/json; charset=utf-8"),
            );
            if let Ok(hv) = HeaderValue::from_str(&format!("\"sha256-{}\"", sha)) {
                resp.headers_mut().insert(header::ETAG, hv);
            }
            resp
        }
        Err((code, msg)) => error_response(code, msg),
    }
}

async fn v1_export_sof_handler(
    State(state): State<Arc<AppState>>,
    AxumPath(sof_id): AxumPath<String>,
    Query(q): Query<SofExportQuery>,
) -> Response {
    let Some(ref fmt) = q.format else {
        return error_response(
            400,
            "MISSING_FORMAT: query parameter 'format' (csv|json) is required".to_string(),
        );
    };
    match state.db.export_sof_record(&sof_id, fmt) {
        Ok(Some((content_type, payload))) => {
            let ext = if fmt.eq_ignore_ascii_case("csv") {
                "csv"
            } else {
                "jcs.json"
            };
            let mut resp = (StatusCode::OK, payload).into_response();
            if let Ok(ct) = HeaderValue::from_str(&content_type) {
                resp.headers_mut().insert(header::CONTENT_TYPE, ct);
            }
            if let Ok(cd) =
                HeaderValue::from_str(&format!("attachment; filename=\"sof_{sof_id}.{ext}\""))
            {
                resp.headers_mut().insert(header::CONTENT_DISPOSITION, cd);
            }
            resp
        }
        Ok(None) => error_response(404, format!("SOF_NOT_FOUND: {sof_id}")),
        Err((code, msg)) => error_response(code, msg),
    }
}

async fn v1_invariants_handler(State(state): State<Arc<AppState>>) -> Response {
    match state.db.verify_carbon_invariants() {
        Ok(report) => {
            let status = if report.ok {
                StatusCode::OK
            } else {
                StatusCode::CONFLICT
            };
            (status, Json(report)).into_response()
        }
        Err(e) => error_response(500, e),
    }
}

// ─────────────────────────── Core V4.0 Handlers ───────────────────────────

async fn health_handler(State(state): State<Arc<AppState>>) -> Json<HealthResponse> {
    let now_iso = chrono::Utc::now().to_rfc3339();
    let (ws_mib, priv_mib) = evaluate_memory_gate()
        .map(|m| (m.working_set_mib, m.private_bytes_mib))
        .unwrap_or((0.0, 0.0));
    let vault_head = state
        .crypto_vault
        .lock()
        .map(|v| v.head_blake3())
        .unwrap_or_default();
    let crdt_root = state
        .pier_crdt
        .lock()
        .map(|c| c.blake3_root_hex())
        .unwrap_or_default();
    let m38 = scan_m38_contracts_dir(&state.inbox_dir.join("contracts"), &now_iso);
    let m45_scenarios = state
        .scenarios
        .lock()
        .map(|s| s.clone())
        .unwrap_or_default();
    let m45 = scan_m45_voyages_dir(&state.inbox_dir.join("voyages"), &m45_scenarios, &now_iso);

    Json(HealthResponse {
        status: "OK",
        version: "0.4.0",
        branch: "feat/carbon-deterministic-core",
        airgap_strict: state.wasm.is_airgap_strict(),
        verified_records: state.db.record_count(),
        working_set_mib: ws_mib,
        private_bytes_mib: priv_mib,
        vault_head_blake3: vault_head,
        crdt_root_blake3: crdt_root,
        m38_contracts_available: m38.contracts.is_some(),
        m45_voyages_available: m45.rows.is_some(),
        inbox_dir: state.inbox_dir.display().to_string(),
        timestamp_utc: now_iso,
    })
}

async fn coalesced_snapshot_handler(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Response {
    let now_iso = chrono::Utc::now().to_rfc3339();
    let vault_head = state
        .crypto_vault
        .lock()
        .map(|v| v.head_blake3())
        .unwrap_or_default();
    let scenarios = state
        .scenarios
        .lock()
        .map(|s| s.clone())
        .unwrap_or_default();
    let Ok(crdt_guard) = state.pier_crdt.lock() else {
        return error_response(500, "CRDT_MUTEX_POISONED".to_string());
    };
    let snap = build_coalesced_snapshot(
        &state.inbox_dir,
        &crdt_guard,
        &scenarios,
        &vault_head,
        state.wasm.is_airgap_strict(),
        &now_iso,
    );
    drop(crdt_guard);
    let val = serde_json::to_value(&snap).unwrap_or_default();
    json_with_etag_response(&headers, &val)
}

async fn m38_contracts_handler(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(q): Query<M38Query>,
) -> Response {
    let now_iso = chrono::Utc::now().to_rfc3339();
    let mut snap: M38ModuleSnapshot =
        scan_m38_contracts_dir(&state.inbox_dir.join("contracts"), &now_iso);
    if q.export_mode
        .as_deref()
        .is_some_and(|m| m.eq_ignore_ascii_case("AUTHORITY_TECHNICAL"))
    {
        if let Some(ref mut items) = snap.contracts {
            for item in items.iter_mut() {
                let (redacted, _) = apply_m31_redaction(item, ExportMode::AuthorityTechnical);
                *item = redacted;
            }
        }
    }
    let val = serde_json::to_value(&snap).unwrap_or_default();
    json_with_etag_response(&headers, &val)
}

async fn m45_voyages_handler(State(state): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    let now_iso = chrono::Utc::now().to_rfc3339();
    let scenarios = state
        .scenarios
        .lock()
        .map(|s| s.clone())
        .unwrap_or_default();
    let snap = scan_m45_voyages_dir(&state.inbox_dir.join("voyages"), &scenarios, &now_iso);
    let val = serde_json::to_value(&snap).unwrap_or_default();
    json_with_etag_response(&headers, &val)
}

async fn crdt_sync_handler(
    State(state): State<Arc<AppState>>,
    Json(inbound): Json<PierSyncPacket>,
) -> Response {
    let Ok(mut crdt_guard) = state.pier_crdt.lock() else {
        return error_response(500, "CRDT_MUTEX_POISONED".to_string());
    };
    match crdt_guard.merge_sync_packet(&inbound) {
        Ok(updated_count) => {
            let outbound = crdt_guard.export_sync_packet();
            let root = crdt_guard.blake3_root_hex();
            drop(crdt_guard);
            let _ = state.events_tx.send(
                json!({
                    "type": "CRDT_PIER_MERGED",
                    "origin_pier_id": inbound.origin_pier_id,
                    "updated_entries": updated_count,
                    "crdt_root_blake3": root,
                })
                .to_string(),
            );
            (
                StatusCode::OK,
                Json(json!({
                    "updatedEntries": updated_count,
                    "crdtRootBlake3": root,
                    "syncPacket": outbound,
                })),
            )
                .into_response()
        }
        Err(e) => error_response(422, e),
    }
}

async fn sse_handler(
    State(state): State<Arc<AppState>>,
) -> Sse<impl futures_util::Stream<Item = Result<SseEvent, Infallible>>> {
    let now_iso = chrono::Utc::now().to_rfc3339();
    let initial_json = {
        let vault_head = state
            .crypto_vault
            .lock()
            .map(|v| v.head_blake3())
            .unwrap_or_default();
        let scenarios = state
            .scenarios
            .lock()
            .map(|s| s.clone())
            .unwrap_or_default();
        if let Ok(crdt_guard) = state.pier_crdt.lock() {
            let snap = build_coalesced_snapshot(
                &state.inbox_dir,
                &crdt_guard,
                &scenarios,
                &vault_head,
                state.wasm.is_airgap_strict(),
                &now_iso,
            );
            serde_json::to_string(&snap).unwrap_or_else(|_| "{}".to_string())
        } else {
            "{}".to_string()
        }
    };

    let rx = state.events_tx.subscribe();
    let stream_state = (Some(initial_json), rx);
    let event_stream = stream::unfold(stream_state, |(mut first, mut sub)| async move {
        if let Some(init_payload) = first.take() {
            let evt = SseEvent::default()
                .event("coalesced_snapshot")
                .data(init_payload);
            return Some((Ok(evt), (None, sub)));
        }
        loop {
            match sub.recv().await {
                Ok(msg) => {
                    let evt = SseEvent::default().event("delta").data(msg);
                    return Some((Ok(evt), (None, sub)));
                }
                Err(broadcast::error::RecvError::Lagged(_)) => continue,
                Err(broadcast::error::RecvError::Closed) => return None,
            }
        }
    });
    Sse::new(event_stream).keep_alive(KeepAlive::default())
}

async fn airgap_handler(
    State(state): State<Arc<AppState>>,
    Json(body): Json<AirgapToggleRequest>,
) -> Json<serde_json::Value> {
    state.wasm.set_airgap_strict(body.airgap_strict);
    let _ = state.events_tx.send(
        json!({ "type": "AIRGAP_STATE_CHANGED", "airgap_strict": body.airgap_strict }).to_string(),
    );
    Json(json!({ "airgap_strict": body.airgap_strict }))
}

async fn ingest_handler(
    State(state): State<Arc<AppState>>,
    Json(body): Json<VaultIngestRequest>,
) -> impl IntoResponse {
    match state.db.ingest_record(&body) {
        Ok((record_id, sha256_hex)) => {
            let _ = state.events_tx.send(
                json!({
                    "type": "VAULT_RECORD_INGESTED",
                    "record_id": record_id,
                    "entity_id": body.entity_id,
                    "sha256_hex": sha256_hex
                })
                .to_string(),
            );
            (
                StatusCode::CREATED,
                Json(json!({ "record_id": record_id, "sha256_hex": sha256_hex })),
            )
        }
        Err(e) => (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))),
    }
}

async fn search_handler(
    State(state): State<Arc<AppState>>,
    Query(params): Query<SearchParams>,
) -> impl IntoResponse {
    let limit = params.limit.unwrap_or(25).min(100);
    match state.db.fts_search(&params.q, limit) {
        Ok(hits) => (
            StatusCode::OK,
            Json(json!({ "hits": hits, "count": hits.len() })),
        ),
        Err(e) => (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))),
    }
}

async fn mcp_handler(
    State(state): State<Arc<AppState>>,
    Json(req): Json<McpRequest>,
) -> Json<mcp::McpResponse> {
    Json(handle_mcp_rpc(req, &state.db, &state.hybrid, &state.wasm))
}

async fn ws_handler(ws: WebSocketUpgrade, State(state): State<Arc<AppState>>) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_ws(socket, state))
}

async fn handle_ws(mut socket: WebSocket, state: Arc<AppState>) {
    let mut rx = state.events_tx.subscribe();
    while let Ok(msg) = rx.recv().await {
        if socket.send(Message::Text(msg.into())).await.is_err() {
            break;
        }
    }
}

#[cfg(test)]
mod pna_cors_tests {
    use super::*;
    use axum::routing::{get, post};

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
        let client = reqwest::Client::new();

        for origin in [
            "https://app.caelusmaritime.dev",
            "http://127.0.0.1:5173",
            "http://localhost:5173",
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

        // Untrusted origin is rejected by CORS allow_origin
        let untrusted = client
            .request(reqwest::Method::OPTIONS, format!("{base_url}/api/health"))
            .header("Origin", "https://untrusted.example.com")
            .header("Access-Control-Request-Method", "GET")
            .send()
            .await
            .map_err(|e| e.to_string())?;
        assert!(untrusted
            .headers()
            .get("access-control-allow-origin")
            .is_none());

        Ok(())
    }
}
