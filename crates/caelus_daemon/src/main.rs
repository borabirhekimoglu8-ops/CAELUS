//! CAELUS OS — Local Source-of-Truth Daemon (127.0.0.1:8787)
//! Bridges SQLite WAL+STRICT+FTS5, RFC 8785 JCS, OpenAPI v1 Global Agencies & BIMCO SOF,
//! MCP JSON-RPC 2.0, Wasmtime Sandbox, Live Inbox Watcher, and WebSocket stream.

mod agencies_sof;
mod db;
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
        Path as AxumPath, Query, State,
    },
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use db::{VaultIngestRequest, WorldDb};
use jcs::jcs_sha256_seal;
use mcp::{handle_mcp_rpc, McpRequest};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;
use tokio::sync::broadcast;
use tower_http::cors::{Any, CorsLayer};
use tracing::info;
use wasm_host::{SandboxPolicy, WasmCollectorRuntime};

struct AppState {
    db: WorldDb,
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

#[derive(Serialize)]
struct HealthResponse {
    status: &'static str,
    version: &'static str,
    airgap_strict: bool,
    verified_records: i64,
    inbox_dir: String,
    timestamp_utc: String,
}

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().collect();
    let db_path = PathBuf::from(
        std::env::var("CAELUS_DB_PATH").unwrap_or_else(|_| "data/caelus_world.db".into()),
    );

    // Direct CLI verification gate (`caelus_daemon --verify-invariants`)
    if args.iter().any(|a| a == "--verify-invariants") {
        let db = WorldDb::open(&db_path).expect("Failed to open caelus_world.db");
        match db.verify_carbon_invariants() {
            Ok(report) => {
                println!(
                    "{}",
                    serde_json::to_string_pretty(&report).unwrap_or_default()
                );
                if !report.ok {
                    std::process::exit(1);
                }
                return;
            }
            Err(err) => {
                eprintln!("CARBON INVARIANT CHECK ERROR: {err}");
                std::process::exit(1);
            }
        }
    }

    tracing_subscriber::fmt()
        .with_env_filter(
            std::env::var("RUST_LOG")
                .unwrap_or_else(|_| "caelus_daemon=info,tower_http=info".into()),
        )
        .init();

    let inbox_dir =
        PathBuf::from(std::env::var("CAELUS_INBOX_DIR").unwrap_or_else(|_| "data/inbox".into()));
    let dlq_dir = PathBuf::from(
        std::env::var("CAELUS_DLQ_DIR").unwrap_or_else(|_| "data/dead_letter".into()),
    );
    let strict_default = std::env::var("CAELUS_AIRGAP_STRICT")
        .map(|v| v != "0" && v.to_lowercase() != "false")
        .unwrap_or(true);

    let db = WorldDb::open(&db_path).expect("Failed to initialize caelus_world.db");
    let policy = SandboxPolicy::default();
    let wasm = WasmCollectorRuntime::new(policy).expect("Failed to initialize Wasmtime host");
    wasm.set_airgap_strict(strict_default);

    let (events_tx, _) = broadcast::channel::<String>(256);

    let state = Arc::new(AppState {
        db,
        wasm,
        events_tx: events_tx.clone(),
        inbox_dir: inbox_dir.clone(),
        dlq_dir,
    });

    // Arm live inbox watcher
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
                let evt = json!({
                    "type": "INBOX_ARTIFACT_DETECTED",
                    "file": art.file_name,
                    "extension": art.extension,
                    "size_bytes": art.size_bytes,
                    "sha256_hex": art.sha256_hex,
                    "detected_at_iso": art.detected_at_iso
                })
                .to_string();
                let _ = state_bg.events_tx.send(evt);
            }
        });
    }

    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any)
        .expose_headers([header::ETAG, header::CONTENT_DISPOSITION]);

    let app = Router::new()
        // Core V4.0 endpoints
        .route("/api/health", get(health_handler))
        .route("/api/airgap", post(airgap_handler))
        .route("/api/vault/ingest", post(ingest_handler))
        .route("/api/search", get(search_handler))
        .route("/api/stream", get(ws_handler))
        .route("/mcp", post(mcp_handler))
        // OpenAPI 3.1.0 Global Agencies & BIMCO SOF endpoints (`schemas/openapi-v1-agencies-sof.yaml`)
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
        .layer(cors)
        .with_state(state);

    let port: u16 = std::env::var("CAELUS_DAEMON_PORT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(8787);
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    info!("CAELUS Daemon listening strictly on http://{}", addr);

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("Failed to bind 127.0.0.1 loopback socket");
    axum::serve(listener, app).await.expect("Server crashed");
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
    Json(HealthResponse {
        status: "OK",
        version: "0.4.0",
        airgap_strict: state.wasm.is_airgap_strict(),
        verified_records: state.db.record_count(),
        inbox_dir: state.inbox_dir.display().to_string(),
        timestamp_utc: chrono::Utc::now().to_rfc3339(),
    })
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
    Json(handle_mcp_rpc(
        req,
        &state.db,
        state.wasm.is_airgap_strict(),
    ))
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
