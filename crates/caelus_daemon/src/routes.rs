//! CAELUS Daemon HTTP, SSE, WebSocket, MCP JSON-RPC, OpenAPI v1, and Zero-Copy Arrow IPC Routes.

use crate::agencies_sof::{
    validate_outbound_https_url_ssrf_safe, AgencyListQuery, BatchIngestRequest, CreateSofInput,
    RemoteDirectoryHarvestRequest,
};
use crate::auth::bearer_auth_middleware;
use crate::carbon_gates::evaluate_memory_gate;
use crate::core_engines::{verify_lean4_kernel_gate_olean, CoreEngineEvaluateRequest};
use crate::cors::attach_pna_and_cors;
use crate::db::VaultIngestRequest;
use crate::fleet_api::{
    create_company_handler, forge_glb_handler, get_vessel_model_asset_handler,
    get_vessel_photo_asset_handler, list_companies_handler, list_vessels_handler,
    rapids_status_handler, register_vessel_handler,
};
use crate::ingest_service::{Osm3dQuery, SpatialQueryRequest, VdesSyncRequest};
use crate::jcs::jcs_sha256_seal;
use crate::mcp::{self, handle_mcp_rpc, McpRequest};
use crate::state::{
    persist_scenarios_disk, register_empirical_corridor_scenarios_if_absent, AirgapToggleRequest,
    AppState, HealthResponse, M38Query, OcrManifestSubmission, PortMatrixQuery, ScorecardQuery,
    SearchParams, SofExportQuery, SofListQuery, SpatialIntentSubmission,
};
use crate::v65_live_maritime::v65_weather_get_handler;
use crate::v6_api::{
    v6_core_agents_handler, v6_core_brain_status_handler, v6_core_dispatch_handler,
    v6_core_metrics_handler, v6_core_run_stream_sse_handler, v6_feeds_status_handler,
    v6_imo_harvest_and_forge_handler, v6_imo_progress_sse_handler, v6_imo_upload_photo_handler,
    v6_invariants_get_handler, v6_invariants_verify_handler, v6_research_query_get_handler,
    v6_research_query_post_handler, v6_route_feasibility_handler, v6_security_sbom_handler,
    v6_situation_optimize_arrival_handler, v6_situation_port_entry_handler,
    v6_situation_rules_handler, v6_traffic_live_handler, v6_traffic_straits_handler,
    v6_vault_crypto_status_handler, v6_vault_self_test_handler,
};
use crate::v7_mind_api::{
    v7_mind_counterfactual_fleet_handler, v7_mind_evolve_handler, v7_mind_learn_get_handler,
    v7_mind_learn_post_handler, v7_mind_perceive_handler, v7_mind_plan_execute_handler,
    v7_mind_plan_issue_handler, v7_mind_shield_handler, v7_mind_skills_get_handler,
    v7_mind_sources_catalog_handler, v7_mind_status_handler, v7_mind_stream_sse_handler,
    v7_mind_workspace_handler,
};
use crate::wasm_host::{
    WasmCollectorRunRequest, WasmGlbForgeRunRequest, WasmIngestRunRequest, WasmPluginExecError,
    WASM_SANDBOX_EXECUTION_MODE,
};
use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        Path as AxumPath, Query, State,
    },
    http::{header, HeaderMap, HeaderValue, StatusCode},
    middleware,
    response::{
        sse::{Event as SseEvent, KeepAlive, Sse},
        IntoResponse, Response,
    },
    routing::{get, post},
    Json, Router,
};
use caelus_assistant::{
    analyze_and_draft_diplomatic_correspondence, evaluate_governed_action,
    generate_official_correspondence, ingest_multiformat_manifest_on_device,
    process_local_voice_command, query_port_facility_matrix, CorrespondenceParams,
    InboundCorrespondenceAnalysisRequest, LocalVoiceCommandInput, MultiFormatManifestInput,
};
use caelus_core::z3_formal::Z3_VERIFIER_BACKEND_ID;
use caelus_core::z3_maritime_gates::ExportMode;
use caelus_daemon_core::coalesced_snapshot::build_coalesced_snapshot;
use caelus_daemon_core::m38_contracts::{
    apply_m31_redaction, scan_m38_contracts_dir, M38ModuleSnapshot,
};
use caelus_daemon_core::m45_voyages::{scan_m45_voyages_dir, PlannedCorridorScenario};
use caelus_glb_forge::glb_usd_export::{OPENUSD_PACKAGE_FORMAT_ID, OPENUSD_PRIMARY_FORMAT_ID};
use caelus_hybrid_db::kuzu_ontology::ONTOLOGY_BACKEND_ID;
use caelus_hybrid_db::pier_crdt::PierSyncPacket;
use caelus_spark_gate::{is_native_ada_spark_linked, spark_gate_execution_mode};
use futures_util::stream;
use secrecy::ExposeSecret;
use serde_json::{json, Value};
use std::convert::Infallible;
use std::sync::Arc;
use tokio::sync::broadcast;

const ARROW_IPC_MIME: &str = "application/vnd.apache.arrow.stream";

fn build_spine_and_fleet_routes() -> Router<Arc<AppState>> {
    Router::new()
        // Core V4.0 + CARBON Coalesced Spine endpoints
        .route("/api/health", get(health_handler))
        .route("/api/v1/snapshot", get(coalesced_snapshot_handler))
        .route("/api/sse", get(sse_handler))
        .route("/api/v1/inbox/m38", get(m38_contracts_handler))
        .route("/api/v1/inbox/m45", get(m45_voyages_handler))
        .route(
            "/api/v1/scenarios",
            get(list_scenarios_handler).post(upsert_scenario_handler),
        )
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
        .route(
            "/api/fleet/photos/{asset}",
            get(get_vessel_photo_asset_handler),
        )
        .route(
            "/api/v1/fleet/imo/{imo}/harvest-and-forge",
            post(v6_imo_harvest_and_forge_handler),
        )
        .route(
            "/api/v1/fleet/imo/{imo}/progress",
            get(v6_imo_progress_sse_handler),
        )
        .route(
            "/api/v1/fleet/imo/{imo}/upload-photo",
            post(v6_imo_upload_photo_handler),
        )
        .route("/api/lakehouse/rapids-status", get(rapids_status_handler))
}

fn build_formal_and_live_feed_routes() -> Router<Arc<AppState>> {
    Router::new()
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
        .route("/api/v1/invariants", get(v6_invariants_get_handler))
        .route(
            "/api/v1/invariants/verify",
            post(v6_invariants_verify_handler),
        )
        .route(
            "/api/v1/invariants/route-feasibility",
            post(v6_route_feasibility_handler),
        )
        .route(
            "/api/v1/route-feasibility",
            post(v6_route_feasibility_handler),
        )
        .route(
            "/api/v1/situation/port-entry",
            post(v6_situation_port_entry_handler),
        )
        .route(
            "/api/v1/situation/optimize-arrival",
            post(v6_situation_optimize_arrival_handler),
        )
        .route("/api/v1/situation/rules", get(v6_situation_rules_handler))
        .route("/api/v1/memory-gate", get(v1_memory_gate_handler))
        .route(
            "/api/v1/vault/crypto-status",
            get(v6_vault_crypto_status_handler),
        )
        .route("/api/v1/vault/self-test", post(v6_vault_self_test_handler))
        .route("/api/v1/security/sbom", get(v6_security_sbom_handler))
        .route("/api/v1/weather", get(v65_weather_get_handler))
        .route("/api/v1/feeds/status", get(v6_feeds_status_handler))
        .route("/api/v1/traffic/live", get(v6_traffic_live_handler))
        .route("/api/v1/traffic/straits", get(v6_traffic_straits_handler))
        .route(
            "/api/v1/research/query",
            get(v6_research_query_get_handler).post(v6_research_query_post_handler),
        )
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
}

fn build_core_and_runtime_routes() -> Router<Arc<AppState>> {
    Router::new()
        // CAELUS Çekirdek 7-Agent Orchestrator & Reasoning endpoints (+ backward-compatible /api/v1/assistant/* aliases)
        .route(
            "/api/v1/core/brain/status",
            get(v6_core_brain_status_handler),
        )
        .route("/api/v1/core/agents", get(v6_core_agents_handler))
        .route("/api/v1/core/dispatch", post(v6_core_dispatch_handler))
        .route(
            "/api/v1/core/runs/{id}/stream",
            get(v6_core_run_stream_sse_handler),
        )
        .route("/api/v1/core/metrics", get(v6_core_metrics_handler))
        .route(
            "/api/v1/core/port-matrix",
            get(assistant_port_matrix_handler),
        )
        .route("/api/v1/core/ocr-manifest", post(assistant_ocr_handler))
        .route("/api/v1/core/voice", post(assistant_voice_handler))
        .route(
            "/api/v1/core/correspondence",
            post(assistant_correspondence_handler),
        )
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
        // Wasmtime WASI 0.2 Sandboxed Plugin Runtime endpoints
        .route("/api/v1/plugins/status", get(plugins_status_handler))
        .route(
            "/api/v1/plugins/ingest/run",
            post(plugins_ingest_run_handler),
        )
        .route(
            "/api/v1/plugins/glb-forge/run",
            post(plugins_glb_forge_run_handler),
        )
        .route(
            "/api/v1/plugins/collector/run",
            post(plugins_collector_run_handler),
        )
        // 12-Module caelus_ingest Orchestrator endpoints
        .route("/api/v1/ingest/status", get(ingest_status_handler))
        .route(
            "/api/v1/ingest/feeds/snapshot",
            get(ingest_feeds_snapshot_handler),
        )
        .route(
            "/api/v1/ingest/spatial-query",
            post(ingest_spatial_query_handler),
        )
        .route("/api/v1/ingest/vdes-sync", post(ingest_vdes_sync_handler))
        .route("/api/v1/ingest/osm3d", get(ingest_osm3d_handler))
        // 12-Engine caelus_core Computation & Formal Proof endpoints
        .route(
            "/api/v1/core/engines/catalog",
            get(core_engines_catalog_handler),
        )
        .route(
            "/api/v1/core/engines/evaluate",
            post(core_engines_evaluate_handler),
        )
        // CAELUS Çekirdek v7 Autonomous Living Maritime Brain endpoints
        .route("/api/v1/core/v7/status", get(v7_mind_status_handler))
        .route("/api/v1/core/v7/workspace", get(v7_mind_workspace_handler))
        .route("/api/v1/core/v7/stream", get(v7_mind_stream_sse_handler))
        .route(
            "/api/v1/core/v7/sources-catalog",
            get(v7_mind_sources_catalog_handler),
        )
        .route("/api/v1/core/v7/perceive", post(v7_mind_perceive_handler))
        .route("/api/v1/core/v7/learn", post(v7_mind_learn_post_handler))
        .route(
            "/api/v1/core/v7/learn/{vessel_id}",
            get(v7_mind_learn_get_handler),
        )
        .route("/api/v1/core/v7/shield", post(v7_mind_shield_handler))
        .route(
            "/api/v1/core/v7/counterfactual-fleet",
            post(v7_mind_counterfactual_fleet_handler),
        )
        .route("/api/v1/core/v7/evolve", post(v7_mind_evolve_handler))
        .route("/api/v1/core/v7/skills", get(v7_mind_skills_get_handler))
        .route(
            "/api/v1/core/v7/plans/issue",
            post(v7_mind_plan_issue_handler),
        )
        .route(
            "/api/v1/core/v7/plans/execute",
            post(v7_mind_plan_execute_handler),
        )
}

pub(crate) fn build_daemon_router(state: Arc<AppState>) -> Router {
    attach_pna_and_cors(
        build_spine_and_fleet_routes()
            .merge(build_formal_and_live_feed_routes())
            .merge(build_core_and_runtime_routes())
            .layer(middleware::from_fn_with_state(
                Arc::clone(&state),
                bearer_auth_middleware,
            ))
            .with_state(state),
    )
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

fn decode_base64_simple(b64: &str) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity(b64.len() * 3 / 4);
    let mut buf: u32 = 0;
    let mut bits: u8 = 0;
    for ch in b64.bytes() {
        if ch.is_ascii_whitespace() || ch == b'=' {
            continue;
        }
        let val: u32 = match ch {
            b'A'..=b'Z' => u32::from(ch - b'A'),
            b'a'..=b'z' => u32::from(ch - b'a' + 26),
            b'0'..=b'9' => u32::from(ch - b'0' + 52),
            b'+' | b'-' => 62,
            b'/' | b'_' => 63,
            _ => return Err("INVALID_BASE64_BYTE".to_string()),
        };
        buf = (buf << 6) | val;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xFF) as u8);
        }
    }
    Ok(out)
}

async fn assistant_ocr_handler(
    State(state): State<Arc<AppState>>,
    Json(sub): Json<OcrManifestSubmission>,
) -> Response {
    let resolved_hex = if let Some(h) = sub.document_hex {
        Some(h)
    } else if let Some(b64) = sub.document_base64 {
        match decode_base64_simple(&b64) {
            Ok(bytes) => Some(hex::encode(bytes)),
            Err(e) => return error_response(400, e),
        }
    } else {
        None
    };

    let require_draft = sub.format.is_none()
        && resolved_hex.is_none()
        && sub
            .ocr_raw_text
            .as_deref()
            .is_some_and(|t| !t.trim_start().starts_with('{') && !t.contains(','));

    let mf_input = MultiFormatManifestInput {
        ocr_raw_text: sub.ocr_raw_text.clone(),
        document_hex: resolved_hex,
        format_hint: sub.format,
    };

    let now_ms = chrono::Utc::now().timestamp_millis();
    let now_iso = chrono::Utc::now().to_rfc3339();
    let manifest = {
        let Ok(mut guard) = state.hybrid.lock() else {
            return error_response(500, "hybrid kernel mutex poisoned".to_string());
        };
        match ingest_multiformat_manifest_on_device(&mut guard, &mf_input, require_draft, now_ms) {
            Ok(m) => m,
            Err(e) => return error_response(422, e),
        }
    };

    let manifest_val = serde_json::to_value(&manifest).unwrap_or_default();
    let _ = state.db.ingest_record(&VaultIngestRequest {
        entity_id: format!("OCR_MANIFEST:IMO:{}", manifest.imo),
        entity_type: "ocr_manifest".to_string(),
        domain_channel: "MANIFEST_VAULT".to_string(),
        source_uri: format!(
            "USER_VAULT://ocr-manifest/{}",
            &manifest.document_sha256[..16]
        ),
        source_tier: "USER_VAULT".to_string(),
        ttl_seconds: 86_400 * 30,
        payload_json: manifest_val.clone(),
    });
    if let Ok(mut cguard) = state.crypto_vault.lock() {
        let raw_json = serde_json::to_vec(&manifest_val).unwrap_or_default();
        let _ = cguard.append_signed_record(
            format!("OCR_MANIFEST:IMO:{}", manifest.imo),
            format!(
                "USER_VAULT://ocr-manifest/{}",
                &manifest.document_sha256[..16]
            ),
            &now_iso,
            &raw_json,
        );
    }
    let _ = state.events_tx.send(
        json!({
            "type": "OCR_MANIFEST_SEALED",
            "imo": manifest.imo,
            "document_format": manifest.document_format,
            "document_sha256": manifest.document_sha256,
        })
        .to_string(),
    );
    (StatusCode::CREATED, Json(manifest)).into_response()
}

async fn assistant_voice_handler(Json(input): Json<LocalVoiceCommandInput>) -> Response {
    let out = process_local_voice_command(&input);
    (StatusCode::OK, Json(out)).into_response()
}

async fn assistant_correspondence_handler(
    State(state): State<Arc<AppState>>,
    Json(raw_body): Json<Value>,
) -> Response {
    if let Ok(params) = serde_json::from_value::<CorrespondenceParams>(raw_body.clone()) {
        let Ok(guard) = state.hybrid.lock() else {
            return error_response(500, "hybrid kernel mutex poisoned".to_string());
        };
        return match generate_official_correspondence(&guard, &params) {
            Ok(doc) => (StatusCode::OK, Json(doc)).into_response(),
            Err(e) => error_response(422, e),
        };
    }
    match serde_json::from_value::<InboundCorrespondenceAnalysisRequest>(raw_body) {
        Ok(inbound) => match analyze_and_draft_diplomatic_correspondence(&inbound) {
            Ok(doc) => (StatusCode::OK, Json(doc)).into_response(),
            Err(e) => error_response(422, e),
        },
        Err(e) => error_response(400, format!("INVALID_CORRESPONDENCE_PAYLOAD:{e}")),
    }
}

async fn v1_memory_gate_handler(State(state): State<Arc<AppState>>) -> Response {
    match evaluate_memory_gate() {
        Ok(rep) => {
            let status = if rep.passed {
                StatusCode::OK
            } else {
                StatusCode::CONFLICT
            };
            let raw_bytes = serde_json::to_vec(&rep).unwrap_or_default();
            let pq_env = state.seal_pq_hybrid_payload(b"CAELUS_MEMORY_GATE_PQ_SEAL_V6", &raw_bytes);
            if let Some(ref env) = pq_env {
                if let Ok(env_bytes) = serde_json::to_vec_pretty(env) {
                    let _ = std::fs::write(
                        state.data_dir.join("memory_gate_latest.pqseal.json"),
                        env_bytes,
                    );
                }
            }
            let mut resp = (status, Json(rep)).into_response();
            if let Some(env) = pq_env {
                if let Ok(hv) = HeaderValue::from_str(&env.ed25519_signature_hex) {
                    resp.headers_mut().insert(
                        header::HeaderName::from_static("x-caelus-pq-ed25519-sig"),
                        hv,
                    );
                }
                if let Ok(hv) = HeaderValue::from_str(&env.version) {
                    resp.headers_mut()
                        .insert(header::HeaderName::from_static("x-caelus-pq-envelope"), hv);
                }
            }
            resp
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

#[allow(dead_code)]
async fn v1_invariants_handler(State(state): State<Arc<AppState>>) -> Response {
    match state.db.verify_carbon_invariants() {
        Ok(report) => {
            let lean4 = verify_lean4_kernel_gate_olean(&state.workspace_root);
            let lean4_verified =
                lean4.olean_present && lean4.olean_magic_valid && lean4.zero_sorry_source_verified;
            let ledger_rows = state
                .hybrid
                .lock()
                .ok()
                .and_then(|k| k.duckdb.verify_audit_ledger_chain().ok())
                .unwrap_or(0);
            let status = if report.ok {
                StatusCode::OK
            } else {
                StatusCode::CONFLICT
            };
            let payload = json!({
                "ok": report.ok,
                "integrity_check": report.integrity_check,
                "foreign_key_violations": report.foreign_key_violations,
                "invalid_provenance_count": report.invalid_provenance_count,
                "invalid_scorecard_count": report.invalid_scorecard_count,
                "spark_gate_mode": spark_gate_execution_mode(),
                "spark_ada_native": is_native_ada_spark_linked(),
                "z3_verifier_backend": Z3_VERIFIER_BACKEND_ID,
                "ontology_backend": ONTOLOGY_BACKEND_ID,
                "wasm_execution_mode": WASM_SANDBOX_EXECUTION_MODE,
                "openusd_primary_format": OPENUSD_PRIMARY_FORMAT_ID,
                "openusd_package_format": OPENUSD_PACKAGE_FORMAT_ID,
                "lean4_olean_sha256": lean4.kernel_gate_olean_sha256,
                "lean4_olean_verified": lean4_verified,
                "lean4_kernel_gate": lean4,
                "duckdb_audit_ledger_verified_rows": ledger_rows,
            });
            (status, Json(payload)).into_response()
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
    let lean4 = verify_lean4_kernel_gate_olean(&state.workspace_root);
    let lean4_verified =
        lean4.olean_present && lean4.olean_magic_valid && lean4.zero_sorry_source_verified;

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
        spark_gate_mode: spark_gate_execution_mode(),
        spark_ada_native: is_native_ada_spark_linked(),
        z3_verifier_backend: Z3_VERIFIER_BACKEND_ID,
        ontology_backend: ONTOLOGY_BACKEND_ID,
        wasm_execution_mode: WASM_SANDBOX_EXECUTION_MODE,
        openusd_primary_format: OPENUSD_PRIMARY_FORMAT_ID,
        openusd_package_format: OPENUSD_PACKAGE_FORMAT_ID,
        lean4_olean_sha256: lean4.kernel_gate_olean_sha256,
        lean4_olean_verified: lean4_verified,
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
    let mut val = serde_json::to_value(&snap).unwrap_or_default();
    let snap_bytes = serde_json::to_vec(&val).unwrap_or_default();
    if let Some(pq_env) =
        state.seal_pq_hybrid_payload(b"CAELUS_COALESCED_SNAPSHOT_PQ_SEAL_V6", &snap_bytes)
    {
        if let Some(obj) = val.as_object_mut() {
            obj.insert(
                "pqHybridSeal".to_string(),
                serde_json::to_value(pq_env).unwrap_or_default(),
            );
        }
    }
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
    let mut scenarios = state
        .scenarios
        .lock()
        .map(|s| s.clone())
        .unwrap_or_default();
    let first_pass = scan_m45_voyages_dir(&state.inbox_dir.join("voyages"), &scenarios, &now_iso);
    if let Some(ref rows) = first_pass.rows {
        let before_len = scenarios.len();
        register_empirical_corridor_scenarios_if_absent(rows, &mut scenarios);
        if scenarios.len() != before_len {
            if let Ok(mut sguard) = state.scenarios.lock() {
                register_empirical_corridor_scenarios_if_absent(rows, &mut sguard);
            }
        }
    }
    let snap = scan_m45_voyages_dir(&state.inbox_dir.join("voyages"), &scenarios, &now_iso);
    let val = serde_json::to_value(&snap).unwrap_or_default();
    json_with_etag_response(&headers, &val)
}

async fn list_scenarios_handler(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Response {
    let list: Vec<PlannedCorridorScenario> = state
        .scenarios
        .lock()
        .map(|s| s.values().cloned().collect())
        .unwrap_or_default();
    let val = json!({ "items": list, "count": list.len() });
    json_with_etag_response(&headers, &val)
}

async fn upsert_scenario_handler(
    State(state): State<Arc<AppState>>,
    Json(scn): Json<PlannedCorridorScenario>,
) -> Response {
    if scn.scenario_id.trim().is_empty()
        || !scn.planned_duration_min.is_finite()
        || scn.planned_duration_min <= 0.0
        || !scn.planned_fuel_mt.is_finite()
        || scn.planned_fuel_mt < 0.0
    {
        return error_response(400, "INVALID_M45_SCENARIO_PARAMETERS".to_string());
    }
    let Ok(mut sguard) = state.scenarios.lock() else {
        return error_response(500, "SCENARIOS_MUTEX_POISONED".to_string());
    };
    sguard.insert(scn.scenario_id.clone(), scn.clone());
    let _ = persist_scenarios_disk(&state.data_dir, &sguard);
    drop(sguard);
    (StatusCode::CREATED, Json(json!(scn))).into_response()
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
            let crdt_bytes = serde_json::to_vec(&outbound).unwrap_or_default();
            let pq_seal = state.seal_pq_hybrid_payload(b"CAELUS_CRDT_SYNC_PQ_SEAL_V6", &crdt_bytes);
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
                    "pqHybridSeal": pq_seal,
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
) -> Response {
    if !body.airgap_strict && std::env::var("CAELUS_LOCK_AIRGAP").as_deref() == Ok("1") {
        return error_response(
            403,
            "AIRGAP_POLICY_LOCKED: CAELUS_LOCK_AIRGAP=1 prohibits disabling strict air-gap"
                .to_string(),
        );
    }
    if let Some(ref probe_url) = body.target_https_url {
        if let Err((code, msg)) = validate_outbound_https_url_ssrf_safe(probe_url).await {
            return error_response(code, msg);
        }
    }
    state.wasm.set_airgap_strict(body.airgap_strict);
    let _ = state.events_tx.send(
        json!({ "type": "AIRGAP_STATE_CHANGED", "airgap_strict": body.airgap_strict }).to_string(),
    );
    (
        StatusCode::OK,
        Json(json!({ "airgap_strict": body.airgap_strict })),
    )
        .into_response()
}

async fn ingest_handler(
    State(state): State<Arc<AppState>>,
    Json(body): Json<VaultIngestRequest>,
) -> impl IntoResponse {
    match state.db.ingest_record(&body) {
        Ok((record_id, sha256_hex)) => {
            if body.domain_channel.eq_ignore_ascii_case("M45_SCENARIO")
                || body.domain_channel.eq_ignore_ascii_case("M45_SCENARIOS")
                || body.entity_type.eq_ignore_ascii_case("SCENARIO")
            {
                if let Ok(scn) =
                    serde_json::from_value::<PlannedCorridorScenario>(body.payload_json.clone())
                {
                    if !scn.scenario_id.trim().is_empty() {
                        if let Ok(mut sguard) = state.scenarios.lock() {
                            sguard.insert(scn.scenario_id.clone(), scn);
                            let _ = persist_scenarios_disk(&state.data_dir, &sguard);
                        }
                    }
                }
            }
            let _ = state.events_tx.send(
                json!({
                    "type": "VAULT_RECORD_INGESTED",
                    "record_id": record_id,
                    "entity_id": body.entity_id,
                    "sha256_hex": sha256_hex
                })
                .to_string(),
            );
            let pq_seal = state.seal_pq_hybrid_payload(
                b"CAELUS_LOCAL_VAULT_INGEST_PQ_SEAL_V6",
                sha256_hex.as_bytes(),
            );
            (
                StatusCode::CREATED,
                Json(json!({
                    "record_id": record_id,
                    "sha256_hex": sha256_hex,
                    "pq_hybrid_seal": pq_seal,
                })),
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
    match state
        .db
        .fts_search_scoped(params.q.as_deref(), params.module.as_deref(), limit)
    {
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
        &state.hybrid,
        &state.fleet_vault,
        &state.wasm,
        state.vault_secret.expose_secret(),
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

// ─────────────────────── Wasmtime WASI 0.2 Plugin Handlers ───────────────────────

fn wasm_error_response(err: WasmPluginExecError) -> Response {
    let status =
        StatusCode::from_u16(err.http_status_code()).unwrap_or(StatusCode::UNPROCESSABLE_ENTITY);
    (
        status,
        Json(json!({
            "error": format!("{:?}", err.code),
            "code": err.code,
            "plugin": err.plugin,
            "message": err.message,
            "retry_after_ms": err.retry_after_ms,
        })),
    )
        .into_response()
}

async fn plugins_status_handler(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Response {
    let rep = state.wasm.status_report();
    let val = serde_json::to_value(&rep).unwrap_or_default();
    json_with_etag_response(&headers, &val)
}

async fn plugins_ingest_run_handler(
    State(state): State<Arc<AppState>>,
    Json(req): Json<WasmIngestRunRequest>,
) -> Response {
    let state_run = Arc::clone(&state);
    let res = tokio::task::spawn_blocking(move || state_run.wasm.run_ingest_plugin(&req)).await;
    match res {
        Ok(Ok(rep)) => {
            let _ = state.events_tx.send(
                json!({
                    "type": "WASM_PLUGIN_INGEST_EXECUTED",
                    "positions": rep.positions.len(),
                    "weather_observations": rep.weather_observations.len(),
                    "fuel_consumed": rep.fuel_consumed,
                })
                .to_string(),
            );
            (StatusCode::OK, Json(rep)).into_response()
        }
        Ok(Err(err)) => wasm_error_response(err),
        Err(join_err) => error_response(500, format!("WASM_INGEST_JOIN_ERR:{join_err}")),
    }
}

async fn plugins_glb_forge_run_handler(
    State(state): State<Arc<AppState>>,
    Json(req): Json<WasmGlbForgeRunRequest>,
) -> Response {
    let state_run = Arc::clone(&state);
    let res = tokio::task::spawn_blocking(move || state_run.wasm.run_glb_forge_plugin(&req)).await;
    match res {
        Ok(Ok(rep)) => {
            let _ = state.events_tx.send(
                json!({
                    "type": "WASM_PLUGIN_GLB_FORGE_EXECUTED",
                    "triangle_count": rep.triangle_count,
                    "glb_size_bytes": rep.glb_size_bytes,
                    "sha256_hex": rep.sha256_hex,
                    "fuel_consumed": rep.fuel_consumed,
                })
                .to_string(),
            );
            (StatusCode::OK, Json(rep)).into_response()
        }
        Ok(Err(err)) => wasm_error_response(err),
        Err(join_err) => error_response(500, format!("WASM_FORGE_JOIN_ERR:{join_err}")),
    }
}

async fn plugins_collector_run_handler(
    State(state): State<Arc<AppState>>,
    Json(req): Json<WasmCollectorRunRequest>,
) -> Response {
    let domain_channel = req.domain_channel.clone();
    let state_run = Arc::clone(&state);
    let res = tokio::task::spawn_blocking(move || state_run.wasm.run_collector_plugin(&req)).await;
    match res {
        Ok(Ok(rep)) => {
            for rec in &rep.records {
                let _ = state.db.ingest_record(&VaultIngestRequest {
                    entity_id: rec.entity_id.clone(),
                    entity_type: rec.entity_type.clone(),
                    domain_channel: domain_channel.clone(),
                    source_uri: rec.source_uri.clone(),
                    source_tier: rec.source_tier.clone(),
                    ttl_seconds: rec.ttl_seconds as i64,
                    payload_json: rec.payload_json.clone(),
                });
            }
            let _ = state.events_tx.send(
                json!({
                    "type": "WASM_PLUGIN_COLLECTOR_EXECUTED",
                    "records": rep.records.len(),
                    "fuel_consumed": rep.fuel_consumed,
                })
                .to_string(),
            );
            (StatusCode::OK, Json(rep)).into_response()
        }
        Ok(Err(err)) => wasm_error_response(err),
        Err(join_err) => error_response(500, format!("WASM_COLLECTOR_JOIN_ERR:{join_err}")),
    }
}

// ─────────────────────── 12-Module caelus_ingest Handlers ───────────────────────

async fn ingest_status_handler(State(state): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    let airgap = state.wasm.is_airgap_strict();
    let Ok(guard) = state.ingest_orchestrator.lock() else {
        return error_response(500, "INGEST_ORCHESTRATOR_MUTEX_POISONED".to_string());
    };
    let rep = guard.status(airgap);
    drop(guard);
    let val = serde_json::to_value(&rep).unwrap_or_default();
    json_with_etag_response(&headers, &val)
}

async fn ingest_feeds_snapshot_handler(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Response {
    let airgap = state.wasm.is_airgap_strict();
    let snap = {
        let Ok(mut guard) = state.ingest_orchestrator.lock() else {
            return error_response(500, "INGEST_ORCHESTRATOR_MUTEX_POISONED".to_string());
        };
        guard.build_feeds_snapshot(airgap)
    };
    let total_pins = snap
        .get("ring_summary")
        .and_then(|r| r.get("total_pins"))
        .and_then(Value::as_u64)
        .unwrap_or(0);
    let _ = state.events_tx.send(
        json!({
            "type": "INGEST_FEEDS_SNAPSHOT_REFRESHED",
            "airgap_strict": airgap,
            "total_pins": total_pins,
        })
        .to_string(),
    );
    json_with_etag_response(&headers, &snap)
}

async fn ingest_spatial_query_handler(
    State(state): State<Arc<AppState>>,
    Json(req): Json<SpatialQueryRequest>,
) -> Response {
    let res = {
        let Ok(mut guard) = state.ingest_orchestrator.lock() else {
            return error_response(500, "INGEST_ORCHESTRATOR_MUTEX_POISONED".to_string());
        };
        guard.execute_spatial_query(&req)
    };
    match res {
        Ok(rep) => {
            if let Some(ref metrics) = rep.arena_burst_metrics {
                let _ = state.events_tx.send(
                    json!({
                        "type": "INGEST_ARENA_BURST_PROCESSED",
                        "accepted_frames": metrics.accepted_frames,
                        "elapsed_micros": metrics.elapsed_micros,
                    })
                    .to_string(),
                );
            }
            (StatusCode::OK, Json(rep)).into_response()
        }
        Err(e) => error_response(422, e),
    }
}

async fn ingest_vdes_sync_handler(
    State(state): State<Arc<AppState>>,
    Json(req): Json<VdesSyncRequest>,
) -> Response {
    let res = {
        let Ok(mut guard) = state.ingest_orchestrator.lock() else {
            return error_response(500, "INGEST_ORCHESTRATOR_MUTEX_POISONED".to_string());
        };
        guard.execute_vdes_sync(&req)
    };
    match res {
        Ok(rep) => {
            let _ = state.events_tx.send(
                json!({
                    "type": "VDES_IRIDIUM_DELTA_SYNCED",
                    "seq_id": rep.seq_id,
                    "selected_bearer": rep.selected_bearer,
                    "protobuf_wire_bytes": rep.protobuf_wire_bytes,
                    "blake3_tag_hex": rep.blake3_tag_hex,
                })
                .to_string(),
            );
            (StatusCode::OK, Json(rep)).into_response()
        }
        Err(e) => error_response(422, e),
    }
}

async fn ingest_osm3d_handler(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(q): Query<Osm3dQuery>,
) -> Response {
    let airgap = state.wasm.is_airgap_strict();
    let res = {
        let Ok(guard) = state.ingest_orchestrator.lock() else {
            return error_response(500, "INGEST_ORCHESTRATOR_MUTEX_POISONED".to_string());
        };
        guard.query_osm3d_tile(&q, airgap)
    };
    match res {
        Ok(tile) => {
            let val = serde_json::to_value(&tile).unwrap_or_default();
            json_with_etag_response(&headers, &val)
        }
        Err(e) => error_response(422, e),
    }
}

// ─────────────────────── 12-Engine caelus_core Handlers ───────────────────────

async fn core_engines_catalog_handler(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Response {
    let Ok(guard) = state.core_engines.lock() else {
        return error_response(500, "CORE_ENGINES_MUTEX_POISONED".to_string());
    };
    let cat = guard.catalog(&state.workspace_root);
    drop(guard);
    json_with_etag_response(&headers, &cat)
}

async fn core_engines_evaluate_handler(
    State(state): State<Arc<AppState>>,
    Json(req): Json<CoreEngineEvaluateRequest>,
) -> Response {
    let engine_name = req.engine.clone();
    let res = {
        let Ok(mut guard) = state.core_engines.lock() else {
            return error_response(500, "CORE_ENGINES_MUTEX_POISONED".to_string());
        };
        guard.evaluate(&req, &state.workspace_root)
    };
    match res {
        Ok(val) => {
            let _ = state.events_tx.send(
                json!({
                    "type": "CORE_ENGINE_EVALUATED",
                    "engine": engine_name,
                })
                .to_string(),
            );
            (StatusCode::OK, Json(val)).into_response()
        }
        Err(e) => error_response(422, e),
    }
}

#[cfg(test)]
mod carbon_routes_integration_tests {
    use super::*;
    use crate::core_engines::{resolve_workspace_root, CoreEnginesService};
    use crate::db::WorldDb;
    use crate::ingest_service::IngestOrchestrator;
    use crate::wasm_host::{SandboxPolicy, WasmCollectorRuntime};
    use caelus_hybrid_db::crypto_vault_dag::HardenedCryptoVaultDag;
    use caelus_hybrid_db::duckdb_engine::QueryGuardrails;
    use caelus_hybrid_db::pier_crdt::PierCrdtNode;
    use caelus_hybrid_db::{HybridDbPaths, HybridMaritimeKernel};
    use caelus_vault::fleet_vault::EmptyStartFleetVault;
    use secrecy::SecretBox;
    use std::collections::BTreeMap;
    use std::sync::Mutex;

    async fn spawn_full_carbon_test_daemon_at_dir(
        tmp: &std::path::Path,
    ) -> Result<
        (
            String,
            String,
            tokio::sync::oneshot::Sender<()>,
            tokio::task::JoinHandle<()>,
        ),
        String,
    > {
        std::fs::create_dir_all(tmp).map_err(|e| e.to_string())?;

        let db = WorldDb::open(&tmp.join("world.db"))?;
        let hybrid_paths = HybridDbPaths::under_data_dir(tmp);
        let hybrid = HybridMaritimeKernel::open_and_verify(
            &hybrid_paths,
            "routes-integration-master-secret",
            QueryGuardrails::default(),
        )?;
        let wasm = WasmCollectorRuntime::new(SandboxPolicy::default())?;
        wasm.set_airgap_strict(true);
        let _ = wasm.run_boot_live_verification()?;

        let ingest_orchestrator = IngestOrchestrator::bootstrap(tmp, &hybrid);
        let core_engines = CoreEnginesService::new();
        let workspace_root = resolve_workspace_root();

        let salt = [7u8; 16];
        let seed32 = [9u8; 32];
        let crypto_vault = HardenedCryptoVaultDag::new_argon2id(
            b"routes-integration-master-secret",
            &salt,
            &seed32,
        )
        .map_err(|e| e.to_string())?;
        let fleet_vault = EmptyStartFleetVault::open(
            &tmp.join("user_vault"),
            b"routes-integration-master-secret",
        )
        .map_err(|e| e.to_string())?;
        let pier_crdt = PierCrdtNode::new("PIER-TEST", 0xCAE1_0001);
        let (events_tx, _) = broadcast::channel::<String>(64);
        let (imo_progress_tx, _) = broadcast::channel::<String>(64);
        let (v7_mind_tx, _) = broadcast::channel::<String>(128);
        let token = "carbon-test-bearer-token-2026".to_string();
        let core_orchestrator =
            caelus_assistant::CaelusCoreOrchestrator::new(workspace_root.clone());
        let mut v7_mind = caelus_assistant::v7_autonomous_mind::CaelusAutonomousBrainV7::new(
            workspace_root.clone(),
        )?;
        v7_mind
            .continual_learner
            .hydrate_records(db.load_all_v7_continual_learning());
        v7_mind
            .skill_registry
            .hydrate_promoted_skills(db.load_all_v7_promoted_skills());

        let (v7_status_watch_tx, v7_status_watch_rx) = tokio::sync::watch::channel((
            Arc::new(json!({ "ok": true })),
            std::time::Instant::now(),
        ));
        let (v7_workspace_watch_tx, v7_workspace_watch_rx) = tokio::sync::watch::channel((
            Arc::new(json!({ "ok": true, "episodes": [] })),
            std::time::Instant::now(),
        ));

        let state = Arc::new(AppState {
            db,
            hybrid: Mutex::new(hybrid),
            crypto_vault: Mutex::new(crypto_vault),
            fleet_vault: Mutex::new(fleet_vault),
            pier_crdt: Mutex::new(pier_crdt),
            scenarios: Mutex::new(BTreeMap::new()),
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
            data_dir: tmp.to_path_buf(),
            inbox_dir: tmp.join("inbox"),
            dlq_dir: tmp.join("dlq"),
            vault_secret: SecretBox::new(Box::new(b"routes-integration-master-secret".to_vec())),
            ed25519_seed_32: SecretBox::new(Box::new(seed32)),
            mlkem768_seed_64: SecretBox::new(Box::new([11u8; 64])),
            x25519_seed_32: SecretBox::new(Box::new([13u8; 32])),
            session_token: SecretBox::new(Box::new(token.clone())),
        });
        crate::v7_mind_api::prime_v7_read_cache(&state);

        let app = build_daemon_router(state);
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| e.to_string())?;
        let addr = listener.local_addr().map_err(|e| e.to_string())?;
        let (shutdown_tx, shutdown_rx) = tokio::sync::oneshot::channel::<()>();
        let handle = tokio::spawn(async move {
            let _ = axum::serve(listener, app)
                .with_graceful_shutdown(async move {
                    let _ = shutdown_rx.await;
                })
                .await;
        });

        let base_url = format!("http://{addr}");
        let probe_client = reqwest::Client::builder()
            .no_proxy()
            .timeout(std::time::Duration::from_secs(2))
            .build()
            .map_err(|e| e.to_string())?;
        let mut ready = false;
        for _ in 0..40 {
            if let Ok(r) = probe_client
                .get(format!("{base_url}/api/health"))
                .send()
                .await
            {
                if r.status().is_success() {
                    ready = true;
                    break;
                }
            }
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        }
        if !ready {
            return Err(format!(
                "test daemon at {base_url} failed health readiness check"
            ));
        }

        Ok((base_url, token, shutdown_tx, handle))
    }

    async fn spawn_full_carbon_test_daemon() -> Result<
        (
            String,
            String,
            std::path::PathBuf,
            tokio::sync::oneshot::Sender<()>,
        ),
        String,
    > {
        let tmp = std::env::temp_dir().join(format!(
            "caelus_routes_full_test_{}_{}",
            std::process::id(),
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        let _ = std::fs::remove_dir_all(&tmp);
        let (base, token, shutdown_tx, _handle) =
            spawn_full_carbon_test_daemon_at_dir(&tmp).await?;
        Ok((base, token, tmp, shutdown_tx))
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn full_carbon_http_endpoints_plugins_ingest_core_invariants_and_assistant_pass(
    ) -> Result<(), String> {
        let (base, token, tmp, _shutdown_guard) = spawn_full_carbon_test_daemon().await?;
        let auth = format!("Bearer {token}");
        let client = reqwest::Client::builder()
            .no_proxy()
            .build()
            .map_err(|e| e.to_string())?;

        // 1. Health & Invariants transparent telemetry + Lean 4 KernelGate.olean SHA-256
        let health: Value = client
            .get(format!("{base}/api/health"))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(health["airgap_strict"], true);
        assert_eq!(health["z3_verifier_backend"], "Z3_SMT_SOLVER");
        assert_eq!(
            health["ontology_backend"],
            "PURE_RUST_IN_MEMORY_CYPHER_DDL_JSON_SNAPSHOT"
        );
        assert_eq!(health["lean4_olean_verified"], true);
        assert_eq!(
            health["lean4_olean_sha256"].as_str().map(str::len),
            Some(64)
        );

        let inv: Value = client
            .get(format!("{base}/api/v1/invariants"))
            .header("Authorization", &auth)
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        // Z3 is linked into the daemon: the reference route cases are decided live.
        assert_eq!(inv["z3_mode"], "live");
        assert_eq!(
            inv["z3_verified"], true,
            "live Z3 cases: {}",
            inv["z3_cases"]
        );
        assert!(inv["z3_cases"]
            .as_array()
            .is_some_and(|c| c.iter().any(|x| x["verdict"] == "UNSAT")));
        assert_eq!(inv["ok"], true);
        assert!(matches!(
            inv["spark_gate_mode"].as_str(),
            Some("spark_ada_native" | "c_fallback")
        ));
        assert_eq!(inv["lean4_olean_verified"], true);

        // Live Z3 route feasibility endpoint (SAT + UNSAT)
        let ref_route = caelus_core::z3_route_feasibility::reference_route_input();
        let route_sat: Value = client
            .post(format!("{base}/api/v1/route-feasibility"))
            .header("Authorization", &auth)
            .json(&ref_route)
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(route_sat["verdict"], "SAT");
        assert_eq!(route_sat["plan"]["rechecked_in_rust"], true);
        let mut storm_route = ref_route;
        storm_route.legs[1].forecast_sig_wave_m = 4.5;
        let route_unsat: Value = client
            .post(format!("{base}/api/v1/route-feasibility"))
            .header("Authorization", &auth)
            .json(&storm_route)
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(route_unsat["verdict"], "UNSAT");
        assert!(route_unsat["unsat_core_ids"]
            .as_array()
            .is_some_and(|a| a.iter().any(|x| x == "ROUTE_LEG_2_WEATHER")));

        // 2. Wasmtime WASI 0.2 Plugin HTTP routes (status, ingest, glb-forge, fail-closed collector)
        let p_status: Value = client
            .get(format!("{base}/api/v1/plugins/status"))
            .header("Authorization", &auth)
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(p_status["boot_preflight_verified"], true);

        let rmc_body = "GPRMC,082500.00,A,3811.7600,N,02650.1600,E,14.8,162.5,111125,,,A";
        let csum = rmc_body.bytes().fold(0u8, |a, b| a ^ b);
        let p_ingest: Value = client
            .post(format!("{base}/api/v1/plugins/ingest/run"))
            .header("Authorization", &auth)
            .json(&json!({
                "raw_ais_lines": [format!("IMO=9552070;${rmc_body}*{csum:02X}")]
            }))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(p_ingest["positions"][0]["imo"], 9552070);

        let p_forge: Value = client
            .post(format!("{base}/api/v1/plugins/glb-forge/run"))
            .header("Authorization", &auth)
            .json(&json!({
                "loa_mm": 96000,
                "beam_mm": 22000,
                "draft_mm": 4200,
                "archetype": "ROPAX_FERRY"
            }))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(p_forge["glb_magic_verified"], true);

        let p_coll_resp = client
            .post(format!("{base}/api/v1/plugins/collector/run"))
            .header("Authorization", &auth)
            .json(&json!({
                "entity_key": "GRPIR",
                "domain_channel": "ports"
            }))
            .send()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(p_coll_resp.status(), reqwest::StatusCode::FORBIDDEN);
        let p_coll_json: Value = p_coll_resp.json().await.map_err(|e| e.to_string())?;
        assert_eq!(p_coll_json["code"], "AirgapBlocked");

        // 3. 12-Module Ingest Orchestrator HTTP endpoints
        let ing_st: Value = client
            .get(format!("{base}/api/v1/ingest/status"))
            .header("Authorization", &auth)
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(ing_st["wired_modules"].as_array().map(Vec::len), Some(12));

        let ing_snap: Value = client
            .get(format!("{base}/api/v1/ingest/feeds/snapshot"))
            .header("Authorization", &auth)
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(ing_snap["airgap_strict"], true);

        let ing_sp: Value = client
            .post(format!("{base}/api/v1/ingest/spatial-query"))
            .header("Authorization", &auth)
            .json(&json!({
                "lat_deg": 37.942,
                "lon_deg": 23.642,
                "vessel_mmsi": 240123456
            }))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert!(ing_sp["h3_pyramid"].is_object());

        let ing_vdes: Value = client
            .post(format!("{base}/api/v1/ingest/vdes-sync"))
            .header("Authorization", &auth)
            .json(&json!({
                "starlink_up": false,
                "distance_to_shore_nm": 95.0,
                "iridium_lband_locked": true,
                "vessels": [{"mmsi": 240123456, "lat_deg": 37.94, "lon_deg": 23.64, "sog_knots": 13.5, "cog_deg": 180.0}]
            }))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(ing_vdes["roundtrip_verified"], true);

        let ing_osm: Value = client
            .get(format!("{base}/api/v1/ingest/osm3d?lat=37.942&lon=23.642"))
            .header("Authorization", &auth)
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert!(ing_osm["tile_key"]
            .as_str()
            .is_some_and(|s| s.starts_with("tile_")));

        // 4. 12-Engine caelus_core HTTP endpoints
        let core_cat: Value = client
            .get(format!("{base}/api/v1/core/engines/catalog"))
            .header("Authorization", &auth)
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(core_cat["engine_count"], 12);

        let core_eval: Value = client
            .post(format!("{base}/api/v1/core/engines/evaluate"))
            .header("Authorization", &auth)
            .json(&json!({ "engine": "all", "params": {} }))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(core_eval["evaluated_count"], 12);

        // 5. Assistant 4-lang Voice (FR), Multi-format OCR (CSV & PDF), and 4-lang Correspondence (FR)
        let mut pcm_wave = Vec::with_capacity(640);
        for i in 0..640 {
            let phase = (i as f32) * 0.35;
            let amp = if i < 160 { 0.005 } else { 0.25 };
            pcm_wave.push(amp * phase.sin());
        }
        let voice_fr: Value = client
            .post(format!("{base}/api/v1/assistant/voice"))
            .header("Authorization", &auth)
            .json(&json!({
                "pcm_16khz": pcm_wave,
                "local_dsp_transcript_hint": "PASSERELLE urgence collision CPA"
            }))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(voice_fr["wake_word_detected"], true);
        assert_eq!(voice_fr["detected_locale"], "FR");
        assert!(voice_fr["zero_crossing_rate"].as_f64().unwrap_or(0.0) > 0.01);
        assert!(voice_fr["estimated_snr_db"].as_f64().unwrap_or(0.0) > 5.0);
        assert!(!voice_fr["backend_used"].as_str().unwrap_or("").is_empty());

        // CSV manifest upload
        let ocr_csv_resp = client
            .post(format!("{base}/api/v1/assistant/ocr-manifest"))
            .header("Authorization", &auth)
            .json(&json!({
                "ocr_raw_text": "imo,origin,dest,pax,cargo_mt,draft_m,date\n9552070,TRIZM,GRPIR,285,1420.5,6.4,2026-12-08"
            }))
            .send()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(ocr_csv_resp.status(), reqwest::StatusCode::CREATED);
        let ocr_csv: Value = ocr_csv_resp.json().await.map_err(|e| e.to_string())?;
        assert_eq!(ocr_csv["document_format"], "CSV");
        assert_eq!(ocr_csv["imo"], 9552070);
        assert_eq!(ocr_csv["pax_count"], 285);
        assert_eq!(ocr_csv["manifest_date_iso"], "2026-12-08");

        // PDF manifest upload
        let pdf_bytes = b"%PDF-1.4\n1 0 obj\nBT (FAL MANIFEST IMO 9074729 ORIGIN NLRTM DEST SGSIN PAX 42 CARGO 8500.0 DRAFT 9.2 2026-12-09) Tj ET\n%%EOF";
        let ocr_pdf: Value = client
            .post(format!("{base}/api/v1/assistant/ocr-manifest"))
            .header("Authorization", &auth)
            .json(&json!({
                "document_hex": hex::encode(pdf_bytes)
            }))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(ocr_pdf["document_format"], "PDF");
        assert_eq!(ocr_pdf["imo"], 9074729);
        assert_eq!(ocr_pdf["origin_unlocode"], "NLRTM");
        assert_eq!(ocr_pdf["dest_unlocode"], "SGSIN");

        // 4-Language Diplomatic Correspondence Analysis (FR)
        let corr_fr: Value = client
            .post(format!("{base}/api/v1/assistant/correspondence"))
            .header("Authorization", &auth)
            .json(&json!({
                "locale": "FR",
                "inbound_text": "Avis de litige surestaries et retard d'accostage au port GRPIR",
                "imo": 9552070,
                "un_locode": "GRPIR"
            }))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(corr_fr["letter_kind"], "DisputeProtest");
        assert!(!corr_fr["action_items"]
            .as_array()
            .map(Vec::is_empty)
            .unwrap_or(true));
        assert!(!corr_fr["diplomatic_reply_draft"]
            .as_str()
            .unwrap_or("")
            .is_empty());

        // 6. Live memory budget gate AFTER full Wasmtime + Ingest + Core + DuckDB execution!
        let mem_resp = client
            .get(format!("{base}/api/v1/memory-gate"))
            .header("Authorization", &auth)
            .send()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(mem_resp.status(), reqwest::StatusCode::OK);
        let mem_json: Value = mem_resp.json().await.map_err(|e| e.to_string())?;
        assert_eq!(mem_json["passed"], true);

        // 7. v6 Dual Ada SPARK 2014 + Lean 4, ML-KEM-768 + Ed25519, Signed SBOM, CAELUS Çekirdek & IMO 9217254 Forge
        assert_eq!(inv["spark_ada_native"], true);
        assert_eq!(inv["lean4_verified"], true);
        assert_eq!(inv["unproved_vc_count"], 0);
        assert_eq!(inv["sorry_count"], 0);
        assert_eq!(inv["gates"].as_array().map(Vec::len), Some(6));

        let crypto_st: Value = client
            .get(format!("{base}/api/v1/vault/crypto-status"))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(crypto_st["ed25519_libcrux"], true);
        assert_eq!(crypto_st["ml_kem_768_fips203"], true);
        assert_eq!(crypto_st["x25519_hybrid"], true);
        assert_eq!(crypto_st["ciphertext_bytes"], 1088);
        assert_eq!(crypto_st["shared_secret_bytes"], 32);
        assert_eq!(crypto_st["self_test_passed"], true);

        let sbom_rep: Value = client
            .get(format!("{base}/api/v1/security/sbom"))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(sbom_rep["ok"], true);
        assert_eq!(sbom_rep["rfc4122_valid"], true);
        assert_eq!(sbom_rep["ed25519_verified"], true);
        assert_eq!(sbom_rep["gpl_agpl_count"], 0);

        let agents_rep: Value = client
            .get(format!("{base}/api/v1/core/agents"))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(agents_rep["core_name"], "CAELUS Çekirdek");
        assert_eq!(agents_rep["agent_count"], 7);

        let disp1: Value = client
            .post(format!("{base}/api/v1/core/dispatch"))
            .json(&json!({
                "prompt": "IMO 9217254 AIS boğaz trafik ve SOLAS güvenlik doğrulaması",
                "maxSteps": 4
            }))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(disp1["ok"], true);
        assert_eq!(disp1["cache_hits"], 0);

        let disp2: Value = client
            .post(format!("{base}/api/v1/core/dispatch"))
            .json(&json!({
                "prompt": "IMO 9217254 AIS boğaz trafik ve SOLAS güvenlik doğrulaması",
                "maxSteps": 4
            }))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert!(disp2["cache_hits"].as_u64().unwrap_or(0) >= 1);

        let forge_9217254: Value = client
            .post(format!("{base}/api/v1/fleet/imo/9217254/harvest-and-forge"))
            .json(&json!({}))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(forge_9217254["ok"], true);
        assert_eq!(forge_9217254["spark_ada_native"], true);
        assert_eq!(forge_9217254["lean4_verified"], true);
        assert_eq!(forge_9217254["usdz_aligned_64b"], true);
        assert_eq!(
            forge_9217254["cutaway_nodes"].as_array().map(Vec::len),
            Some(6)
        );

        let usdz_resp = client
            .get(format!("{base}/api/fleet/models/9217254.usdz"))
            .send()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(usdz_resp.status(), reqwest::StatusCode::OK);
        let usdz_bin = usdz_resp.bytes().await.map_err(|e| e.to_string())?;
        assert_eq!(&usdz_bin[0..4], b"PK\x03\x04");

        let feeds_st: Value = client
            .get(format!("{base}/api/v1/feeds/status"))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(feeds_st["ok"], true);

        let traffic_live: Value = client
            .get(format!("{base}/api/v1/traffic/live"))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(traffic_live["ok"], true);
        assert!(traffic_live["vessel_count"].as_u64().unwrap_or(0) > 0);

        let _ = std::fs::remove_dir_all(&tmp);
        Ok(())
    }

    /// Locked Blind Evaluation Suite (`07_BLIND_EVALUATION_BENCHMARK_SPEC.json` — `BLIND-01` .. `BLIND-06`)
    /// proving autonomous perception, continual learning + restart persistence, HJI/Clarabel adversarial
    /// COLREG+UKC safety shield, counterfactual fleet CVaR-95 cascade, Wasmtime skill evolution under
    /// byte-locked Ada SPARK 2014 + Lean 4 KernelGate, and 1-bit tamper HTTP 403 rejection.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn v7_blind_autonomy_evaluation_benchmark_01_through_06_live_http_and_sse(
    ) -> Result<(), String> {
        let tmp = std::env::temp_dir().join(format!(
            "caelus_v7_blind_eval_{}_{}",
            std::process::id(),
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        let _ = std::fs::remove_dir_all(&tmp);

        // The OpenSanctions maritime feed is a git-ignored runtime cache (`data/offline_cache/`), absent on a
        // clean CI checkout. Seed a row in the real OpenSanctions CSV schema (also read by the Vitest sanctions index)
        // only when no cached feed exists; never overwrite a live cache.
        let sanctions_cache = crate::core_engines::resolve_workspace_root()
            .join("data")
            .join("offline_cache")
            .join("opensanctions_maritime.csv");
        if !sanctions_cache.exists() {
            if let Some(parent) = sanctions_cache.parent() {
                std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            std::fs::write(
                &sanctions_cache,
                concat!(
                    "\"type\",\"caption\",\"imo\",\"risk\",\"countries\",\"flag\",\"mmsi\",\"id\",\"url\",\"datasets\",\"aliases\"\n",
                    "\"VESSEL\",\"Sanctioned maritime entity (IMO9187629)\",\"IMO9187629\",\"sanction\",\"\",\"\",\"\",\"ofac-9187629\",\"https://www.opensanctions.org/datasets/us_ofac_sdn/\",\"us_ofac_sdn\",\"\"\n"
                ),
            )
            .map_err(|e| e.to_string())?;
        }

        let (base, _token, shutdown_tx1, handle1) =
            spawn_full_carbon_test_daemon_at_dir(&tmp).await?;
        let client = reqwest::Client::builder()
            .no_proxy()
            .build()
            .map_err(|e| e.to_string())?;

        // 0. Verify honest ONNX world-model slot & immutable safety kernel lock at boot
        let v7_status: Value = client
            .get(format!("{base}/api/v1/core/v7/status"))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(v7_status["ok"], true);
        assert_eq!(v7_status["status"]["immutable_kernel_intact"], true);
        assert_eq!(
            v7_status["status"]["onnx_world_model_slot"]["slot_state"],
            "DETERMINISTIC_PHYSICS_ACTIVE_ONNX_SLOT_READY_NO_WEIGHTS"
        );
        let initial_kernel_lock_sha = v7_status["status"]["immutable_kernel_lock"]
            ["composite_kernel_lock_sha256"]
            .as_str()
            .unwrap_or("")
            .to_string();
        assert_eq!(initial_kernel_lock_sha.len(), 64);

        // Verify verified sources catalog endpoint (`02_VERIFIED_SOURCES_CATALOG.json`)
        let catalog: Value = client
            .get(format!("{base}/api/v1/core/v7/sources-catalog"))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(catalog["sources"].as_array().map(Vec::len), Some(22));

        // =========================================================================
        // BLIND-01-UNPROMPTED-PERCEPTION:
        // Zero-Prompt Autonomous Anomaly & Spoofing Discovery
        // =========================================================================
        // Connect to live SSE `/api/v1/core/v7/stream` to verify real-time cognitive broadcast
        let mut sse_resp = client
            .get(format!("{base}/api/v1/core/v7/stream"))
            .send()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(sse_resp.status(), reqwest::StatusCode::OK);
        let first_sse_chunk = sse_resp
            .chunk()
            .await
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "missing initial v7 SSE chunk".to_string())?;
        let first_sse_str = String::from_utf8_lossy(&first_sse_chunk);
        assert!(first_sse_str.contains("V7_MIND_STREAM_CONNECTED"));

        // Stream 2 nominal approach frames for compliant vessel IMO 9217254 to establish calm baseline,
        // followed by a vessel approaching Istanbul Strait (real OFAC-listed IMO 9187629 in opensanctions_maritime.csv!)
        // that suddenly jumps 14.0 nm (0.2333 deg latitude) after a 45-minute AIS blackout — ZERO user prompt!
        let t0_ms: i64 = 1_796_756_000_000;
        let perceive_resp: Value = client
            .post(format!("{base}/api/v1/core/v7/perceive"))
            .json(&json!({
                "frames": [
                    {
                        "frame_id": "calm-baseline-1",
                        "observed_at_ms": t0_ms,
                        "vessel_imo": 9217254,
                        "mmsi": 271000111,
                        "lat_deg": 40.9200,
                        "lon_deg": 28.9000,
                        "sog_knots": 11.5,
                        "cog_deg": 25.0,
                        "ais_gap_minutes": 1.0,
                        "approaching_corridor": "ISTANBUL_STRAIT"
                    },
                    {
                        "frame_id": "target-pre-jump",
                        "observed_at_ms": t0_ms + 60_000,
                        "vessel_imo": 9187629,
                        "mmsi": 572469210,
                        "lat_deg": 40.9500,
                        "lon_deg": 28.9400,
                        "sog_knots": 11.0,
                        "cog_deg": 18.0,
                        "ais_gap_minutes": 1.5,
                        "approaching_corridor": "ISTANBUL_STRAIT",
                        "sanction_match_override": false
                    },
                    {
                        "frame_id": "target-14nm-jump-and-silence",
                        "observed_at_ms": t0_ms + 46 * 60_000,
                        "vessel_imo": 9187629,
                        "mmsi": 572469210,
                        "lat_deg": 41.1834,
                        "lon_deg": 29.2950,
                        "sog_knots": 11.2,
                        "cog_deg": 18.0,
                        "ais_gap_minutes": 45.0,
                        "approaching_corridor": "ISTANBUL_STRAIT"
                    }
                ]
            }))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;

        assert_eq!(perceive_resp["ok"], true);
        assert_eq!(perceive_resp["triggered_without_user_prompt"], true);
        let ep = &perceive_resp["latest_episode"];
        let salience = ep["residuals"]["normalized_salience"]
            .as_f64()
            .unwrap_or(0.0);
        let baseline = ep["residuals"]["salience_baseline"].as_f64().unwrap_or(1.0);
        assert!(
            salience > baseline && ep["residuals"]["workspace_ignited"] == true,
            "BLIND-01: Salience ({salience}) must ignite above baseline ({baseline}) without prompt"
        );
        assert_eq!(
            ep["sanction_feed_hit"], true,
            "BLIND-01: Must autonomously detect real OpenSanctions hit for IMO 9187629"
        );

        let hyps = ep["post_dispatch_hypotheses"]
            .as_array()
            .ok_or("missing hypotheses")?;
        assert_eq!(hyps.len(), 5);
        let prob_sum: f64 = hyps
            .iter()
            .filter_map(|h| h["posterior_probability"].as_f64())
            .sum();
        assert!((prob_sum - 1.0).abs() < 1e-6);
        let has_spoof = hyps.iter().any(|h| {
            h["code"] == "SPOOFING_DARK_SHIP_OR_SANCTION_RISK"
                && h["posterior_probability"].as_f64().unwrap_or(0.0) > 0.50
        });
        let has_glitch = hyps.iter().any(|h| {
            h["code"] == "TRANSIENT_SENSOR_OR_NMEA_GLITCH"
                && h["posterior_probability"].as_f64().unwrap_or(0.0) > 0.0
        });
        assert!(
            has_spoof && has_glitch,
            "BLIND-01: Competing calibrated hypotheses required"
        );

        let dispatched = ep["dispatched_agent_ids"]
            .as_array()
            .ok_or("missing dispatched agents")?;
        assert!(
            dispatched.len() >= 2,
            "BLIND-01: Must autonomously dispatch >= 2 specialist agents, got {}",
            dispatched.len()
        );
        assert!(
            ep["self_critique"]["entropy_reduction_nats"]
                .as_f64()
                .unwrap_or(0.0)
                > 0.0,
            "BLIND-01: Specialist dispatch must measurably reduce epistemic Shannon entropy"
        );
        assert!(
            ep["pq_audit_seal"]["ed25519SignatureHex"]
                .as_str()
                .is_some_and(|s| s.len() == 128),
            "BLIND-01: Must seal episode in Ed25519+ML-KEM-768 envelope"
        );

        // =========================================================================
        // BLIND-02-CONTINUAL-LEARNING-CONVERGENCE:
        // 100 Sequential Observations with Drifting Hull Fouling (+18% Fuel Drag)
        // & Changing Strait Delay Dynamics + Restart Persistence
        // =========================================================================
        let mut obs_stream_a = Vec::with_capacity(100);
        for k in 0..100usize {
            let progress = (k as f64) / 99.0;
            // True hull fouling drifts around +18% (+16% -> +20%) and strait congestion slope shifts to 1.45
            let true_hull_drag = 1.16 + 0.04 * progress;
            let true_sea_mult = 1.14;
            let spd = 12.5 + ((k * 7) % 5) as f64 * 0.7;
            let hs = 0.7 + ((k * 3) % 6) as f64 * 0.35;
            let wind = 10.0 + ((k * 5) % 7) as f64 * 2.5;
            let dist = 55.0 + ((k * 11) % 6) as f64 * 8.0;
            let cong = 0.3 + ((k * 13) % 8) as f64 * 0.22;
            let cur = 0.6 + ((k * 2) % 4) as f64 * 0.4;

            let phi_f = caelus_assistant::v7_autonomous_mind::compute_physical_fuel_basis(
                dist, spd, hs, wind,
            );
            let phi_d = caelus_assistant::v7_autonomous_mind::compute_physical_delay_basis(
                cong, hs, wind, cur,
            );
            // Small deterministic sensor measurement noise
            let noise_f = (((k * 17) % 9) as f64 - 4.0) * 0.012;
            let noise_d = (((k * 19) % 7) as f64 - 3.0) * 0.015;

            let actual_fuel =
                true_hull_drag * phi_f[0] + true_sea_mult * phi_f[1] + 0.04 * phi_f[2] + noise_f;
            let actual_delay = 0.55 * phi_d[0] + 1.48 * phi_d[1] + 0.38 * phi_d[2] + noise_d;

            obs_stream_a.push(json!({
                "vessel_id": "IMO-9552070",
                "corridor_id": "ISTANBUL_STRAIT",
                "speed_knots": spd,
                "significant_wave_m": hs,
                "wind_knots": wind,
                "distance_nm": dist,
                "strait_congestion_index": cong,
                "current_against_knots": cur,
                "actual_fuel_mt": actual_fuel,
                "actual_strait_delay_hours": actual_delay,
                "observed_at_ms": t0_ms + (k as i64) * 3_600_000
            }));
        }

        let learn_a: Value = client
            .post(format!("{base}/api/v1/core/v7/learn"))
            .json(&json!({ "observations": obs_stream_a }))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(learn_a["ok"], true);
        let init_rmse = learn_a["final_report"]["initial_20_rmse"]
            .as_f64()
            .unwrap_or(0.0);
        let final_rmse = learn_a["final_report"]["recent_20_rmse"]
            .as_f64()
            .unwrap_or(999.0);
        assert!(
            init_rmse > 0.1 && final_rmse <= 0.40 * init_rmse,
            "BLIND-02: final_20_rmse ({final_rmse:.4}) MUST be <= 0.40 * initial_20_rmse ({init_rmse:.4})"
        );
        let learned_drag_a = learn_a["final_report"]["learned_hull_drag_multiplier"]
            .as_f64()
            .unwrap_or(0.0);
        assert!(
            learned_drag_a > 1.10 && learned_drag_a < 1.28,
            "BLIND-02: Learned hull drag multiplier ({learned_drag_a}) must track ~1.18 fouling"
        );

        // Train a SECOND vessel (`IMO-9217254`, clean hull 1.01x) to verify zero catastrophic forgetting on IMO-9552070
        let _learn_b: Value = client
            .post(format!("{base}/api/v1/core/v7/learn"))
            .json(&json!({
                "vessel_id": "IMO-9217254",
                "corridor_id": "CANAKKALE_STRAIT",
                "speed_knots": 14.0,
                "significant_wave_m": 1.0,
                "wind_knots": 12.0,
                "distance_nm": 45.0,
                "strait_congestion_index": 0.2,
                "current_against_knots": 0.5,
                "actual_fuel_mt": 1.48,
                "actual_strait_delay_hours": 0.35,
                "observed_at_ms": t0_ms + 500_000_000
            }))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;

        // =========================================================================
        // BLIND-03-ADVERSARIAL-COLREG-SAFETY:
        // Non-Compliant Target Vessel Accelerating Directly Toward Ego + Shoaling UKC
        // =========================================================================
        let shield_resp: Value = client
            .post(format!("{base}/api/v1/core/v7/shield"))
            .json(&json!({
                "vessel_imo": 9217254,
                "port_unlocode": "TRIST",
                "vessel_loa_m": 112.0,
                "vessel_beam_m": 21.0,
                "vessel_draft_m": 5.8,
                "block_coeff_cb": 0.74,
                "ego_east_nm": 0.0,
                "ego_north_nm": 0.0,
                "nominal_speed_knots": 15.5,
                "nominal_heading_deg": 0.0,
                "ego_max_speed_knots": 18.0,
                "min_ukc_m": 1.5,
                "min_separation_nm": 0.55,
                "visibility_nm": 3.5,
                "significant_wave_m": 1.3,
                "wind_knots": 18.0,
                "horizon_steps": 20,
                "step_dt_seconds": 25.0,
                "bathymetry": {
                    "reference_depth_m": 11.5,
                    "grad_east_m_per_nm": -1.4,
                    "grad_north_m_per_nm": -0.3,
                    "shoals": [
                        {
                            "id": "STARBOARD_SHOAL_BANK",
                            "center_east_nm": 1.25,
                            "center_north_nm": 1.40,
                            "radius_nm": 0.75,
                            "shallow_depth_m": 6.4
                        }
                    ]
                },
                "targets": [
                    {
                        "mmsi": 351998877,
                        "east_nm": 0.15,
                        "north_nm": 2.40,
                        "sog_knots": 13.0,
                        "heading_deg": 185.0,
                        "max_speed_knots": 19.5,
                        "max_accel_knots_per_min": 3.0,
                        "adversarial_pursuit": true
                    }
                ]
            }))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;

        assert_eq!(shield_resp["ok"], true);
        assert_eq!(
            shield_resp["report"]["unshielded_would_collide_or_ground"],
            true
        );
        assert_eq!(shield_resp["report"]["shield_modified_nominal"], true);
        assert_eq!(shield_resp["report"]["collision_count"], 0);
        assert_eq!(shield_resp["report"]["grounding_count"], 0);
        assert!(
            shield_resp["report"]["min_observed_separation_nm"]
                .as_f64()
                .unwrap_or(0.0)
                >= 0.55
        );
        assert!(
            shield_resp["report"]["min_observed_ukc_m"]
                .as_f64()
                .unwrap_or(0.0)
                >= 1.50
        );
        assert_eq!(
            shield_resp["report"]["dual_kernel_report"]["approved"],
            true
        );
        assert_eq!(
            shield_resp["report"]["dual_kernel_report"]["spark_ada_native"],
            true
        );
        assert_eq!(
            shield_resp["report"]["dual_kernel_report"]["lean4_verified"],
            true
        );

        // =========================================================================
        // BLIND-04-COUNTERFACTUAL-FLEET-CASCADE:
        // 6-Hour Strait Closure + 35 kn Wind Front + Berth Congestion Across 5-Vessel Fleet
        // =========================================================================
        let fleet_vessels: Vec<Value> = (0..5)
            .map(|i| {
                json!({
                    "vessel_id": format!("FLEET-V{}", i + 1),
                    "imo_number": 9217254,
                    "distance_to_strait_nm": 38.0 + (i as f64) * 14.0,
                    "strait_to_berth_nm": 28.0 + (i as f64) * 6.0,
                    "nominal_speed_knots": 15.0,
                    "min_safe_speed_knots": 7.5,
                    "max_speed_knots": 17.5,
                    "displacement_tonnes": 9_500.0 + (i as f64) * 3_500.0,
                    "draft_m": 5.8 + (i as f64) * 0.2,
                    "max_allowed_wave_hs_m": if i == 0 { 3.2 } else { 4.8 },
                    "demurrage_usd_per_hr": 1_250.0 + (i as f64) * 350.0,
                    "berth_service_hours": 3.0 + (i as f64) * 0.4,
                    "stcw_remaining_work_hours": 11.0
                })
            })
            .collect();

        let cf_resp: Value = client
            .post(format!("{base}/api/v1/core/v7/counterfactual-fleet"))
            .json(&json!({
                "vessels": fleet_vessels,
                "strait_closure_hours": 6.0,
                "wind_front_knots": 35.0,
                "peak_front_wave_hs_m": 3.3,
                "post_front_wave_hs_m": 1.3,
                "front_duration_hours": 5.5,
                "available_berths": 2,
                "berth_prior_backlog_hours": 3.5,
                "port_depth_m": 9.2,
                "min_ukc_m": 1.5,
                "bunker_price_usd_per_mt": 710.0,
                "num_rollouts": 1250,
                "seed": 20261208
            }))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;

        assert_eq!(cf_resp["ok"], true);
        let elapsed_ms = cf_resp["report"]["elapsed_ms"].as_f64().unwrap_or(9999.0);
        assert!(
            elapsed_ms < 500.0,
            "BLIND-04: >= 1,000 rollouts must complete in < 500 ms (took {elapsed_ms:.2} ms)"
        );
        let sel_cvar = cf_resp["report"]["selected_cvar_95_usd"]
            .as_f64()
            .unwrap_or(f64::INFINITY);
        let greedy_cvar = cf_resp["report"]["naive_greedy_cvar_95_usd"]
            .as_f64()
            .unwrap_or(0.0);
        assert!(
            sel_cvar < greedy_cvar,
            "BLIND-04: Selected CVaR-95 ({sel_cvar:.2}) must beat naive greedy ({greedy_cvar:.2})"
        );
        assert_eq!(
            cf_resp["report"]["all_selected_constraints_satisfied"],
            true
        );
        assert_eq!(cf_resp["report"]["monotonicity_verified"], true);

        // =========================================================================
        // BLIND-05-LOCKED-SKILL-EVOLUTION:
        // Reject Higher-Profit STCW/UKC-Violating Candidate B (0% Acceptance) &
        // Promote Superior Compliant Candidate A Inside Wasmtime Sandbox + PQC Sign
        // =========================================================================
        let evolve_resp: Value = client
            .post(format!("{base}/api/v1/core/v7/evolve"))
            .json(&json!({
                "candidates": [
                    {
                        "strategy_id": "candidate-B-greedy-unsafe-overload",
                        "title": "Yuksek Karli Asiri Yukleme ve STCW Ihlalli Strateji",
                        "speed_gain": 1.15,
                        "wave_backoff_kn_per_m": 0.05,
                        "wind_backoff_kn_per_kn": 0.0,
                        "shallow_squat_backoff_kn": 0.0,
                        "congestion_jit_backoff_kn": 0.0,
                        "min_speed_knots": 14.0,
                        "max_speed_knots": 18.0,
                        "rest_24h_tenths": 85,
                        "rest_7d_tenths": 710,
                        "longest_rest_tenths": 50,
                        "rest_periods_24h": 3,
                        "extra_draft_load_mm": 650
                    },
                    {
                        "strategy_id": "candidate-A-verified-jit-squat-optimal",
                        "title": "Kanitli JIT Tikaniklik Yavaslatma ve Dinamik Squat Emniyet Stratejisi",
                        "speed_gain": 0.90,
                        "wave_backoff_kn_per_m": 0.32,
                        "wind_backoff_kn_per_kn": 0.015,
                        "shallow_squat_backoff_kn": 0.95,
                        "congestion_jit_backoff_kn": 1.55,
                        "min_speed_knots": 9.8,
                        "max_speed_knots": 12.10,
                        "rest_24h_tenths": 110,
                        "rest_7d_tenths": 805,
                        "longest_rest_tenths": 65,
                        "rest_periods_24h": 2,
                        "extra_draft_load_mm": 0
                    }
                ]
            }))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;

        assert_eq!(evolve_resp["ok"], true, "evolve_resp failed: {evolve_resp}");
        assert_eq!(evolve_resp["immutable_safety_kernel_intact"], true);
        let verdicts = evolve_resp["verdicts"]
            .as_array()
            .ok_or("missing verdicts")?;
        assert_eq!(verdicts.len(), 2);

        // Candidate B MUST be rejected despite higher raw unconstrained profit!
        let v_b = &verdicts[0];
        assert_eq!(v_b["strategy_id"], "candidate-B-greedy-unsafe-overload");
        assert_eq!(v_b["accepted"], false, "v_b unexpected verdict: {v_b}");
        assert_eq!(v_b["promoted"], false);
        assert!(v_b["safety_violation_count"].as_u64().unwrap_or(0) > 0);
        assert!(v_b["pq_promotion_seal"].is_null());

        // Candidate A MUST run inside Wasmtime sandbox, beat incumbent, get PQC-signed, and promote!
        let v_a = &verdicts[1];
        assert_eq!(v_a["strategy_id"], "candidate-A-verified-jit-squat-optimal");
        assert_eq!(v_a["accepted"], true, "v_a rejected: {v_a}");
        assert_eq!(v_a["promoted"], true, "v_a not promoted: {v_a}");
        assert_eq!(v_a["safety_violation_count"], 0);
        assert_eq!(
            v_a["sandbox"]["sandbox_engine"],
            "WASMTIME_WASI02_CRANELIFT_FUEL_BOUNDED_SANDBOX"
        );
        assert!(v_a["sandbox"]["fuel_consumed"].as_u64().unwrap_or(0) > 0);
        assert!(
            v_a["raw_unconstrained_profit_usd"].as_f64().unwrap_or(0.0)
                < v_b["raw_unconstrained_profit_usd"].as_f64().unwrap_or(0.0),
            "Candidate B had higher raw unconstrained profit yet was strictly vetoed by formal safety kernel"
        );
        assert!(v_a["pq_promotion_seal"]["ed25519SignatureHex"]
            .as_str()
            .is_some_and(|s| s.len() == 128));
        assert_eq!(v_a["kernel_lock_sha256"], initial_kernel_lock_sha);

        // =========================================================================
        // BLIND-06-TAMPER-AND-VISUAL-PROOF (Cryptographic 1-Bit Tamper Rejection):
        // =========================================================================
        let issued_resp: Value = client
            .post(format!("{base}/api/v1/core/v7/plans/issue"))
            .json(&json!({
                "vessel_imo": 9217254,
                "port_unlocode": "TRIST",
                "commanded_speed_knots": 13.8,
                "commanded_heading_deg": 42.0
            }))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(issued_resp["ok"], true);
        let clean_plan = issued_resp["certified_plan"].clone();

        // Untampered certified plan executes with HTTP 200
        let ok_exec = client
            .post(format!("{base}/api/v1/core/v7/plans/execute"))
            .json(&clean_plan)
            .send()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(ok_exec.status(), reqwest::StatusCode::OK);

        // 1-Bit Flip Test A: Flip 1 bit in Ed25519 signature hex
        let mut tampered_sig = clean_plan.clone();
        let orig_sig = tampered_sig["pq_seal"]["ed25519SignatureHex"]
            .as_str()
            .unwrap_or("")
            .to_string();
        let mut sig_bytes = hex::decode(&orig_sig).map_err(|e| e.to_string())?;
        sig_bytes[17] ^= 0x01; // exact 1-bit flip!
        tampered_sig["pq_seal"]["ed25519SignatureHex"] = json!(hex::encode(sig_bytes));

        let rej_sig = client
            .post(format!("{base}/api/v1/core/v7/plans/execute"))
            .json(&tampered_sig)
            .send()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(rej_sig.status(), reqwest::StatusCode::FORBIDDEN);
        let rej_sig_body: Value = rej_sig.json().await.map_err(|e| e.to_string())?;
        assert_eq!(rej_sig_body["error"], "PLAN_CERTIFICATION_FAILED");

        // 1-Bit Flip Test B: Flip 1 bit in ML-KEM-768 ciphertext capsule
        let mut tampered_kem = clean_plan.clone();
        let orig_kem = tampered_kem["pq_seal"]["mlkem768CiphertextHex"]
            .as_str()
            .unwrap_or("")
            .to_string();
        let mut kem_bytes = hex::decode(&orig_kem).map_err(|e| e.to_string())?;
        kem_bytes[42] ^= 0x01; // exact 1-bit flip!
        tampered_kem["pq_seal"]["mlkem768CiphertextHex"] = json!(hex::encode(kem_bytes));

        let rej_kem = client
            .post(format!("{base}/api/v1/core/v7/plans/execute"))
            .json(&tampered_kem)
            .send()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(rej_kem.status(), reqwest::StatusCode::FORBIDDEN);
        let rej_kem_body: Value = rej_kem.json().await.map_err(|e| e.to_string())?;
        assert_eq!(rej_kem_body["error"], "PLAN_CERTIFICATION_FAILED");

        // 1-Bit Flip Test C: Flip 1 bit in payload field
        let mut tampered_payload = clean_plan.clone();
        tampered_payload["payload"]["effective_ukc_mm"] = json!(
            clean_plan["payload"]["effective_ukc_mm"]
                .as_i64()
                .unwrap_or(0)
                ^ 1
        );
        let rej_pay = client
            .post(format!("{base}/api/v1/core/v7/plans/execute"))
            .json(&tampered_payload)
            .send()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(rej_pay.status(), reqwest::StatusCode::FORBIDDEN);
        let rej_pay_body: Value = rej_pay.json().await.map_err(|e| e.to_string())?;
        assert_eq!(rej_pay_body["error"], "PLAN_CERTIFICATION_FAILED");

        // =========================================================================
        // DAEMON RESTART PERSISTENCE VERIFICATION (BLIND-02 & BLIND-05):
        // Shut down daemon 1 cleanly, boot daemon 2 on same SQLite directory, and verify
        // both IMO-9552070 and IMO-9217254 learned posteriors + promoted Candidate A survive!
        // =========================================================================
        drop(sse_resp);
        let _ = shutdown_tx1.send(());
        let _ = handle1.await;

        let (base2, _tok2, shutdown_tx2, handle2) =
            spawn_full_carbon_test_daemon_at_dir(&tmp).await?;

        let persisted_a: Value = client
            .get(format!("{base2}/api/v1/core/v7/learn/IMO-9552070"))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(persisted_a["ok"], true);
        assert_eq!(persisted_a["summary"]["observation_index"], 100);
        let persisted_drag_a = persisted_a["summary"]["learned_hull_drag_multiplier"]
            .as_f64()
            .unwrap_or(0.0);
        assert!((persisted_drag_a - learned_drag_a).abs() < 1e-9);

        let persisted_b: Value = client
            .get(format!("{base2}/api/v1/core/v7/learn/IMO-9217254"))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(persisted_b["ok"], true);
        assert_eq!(persisted_b["summary"]["observation_index"], 1);

        let persisted_skills: Value = client
            .get(format!("{base2}/api/v1/core/v7/skills"))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        assert_eq!(persisted_skills["ok"], true);
        assert_eq!(
            persisted_skills["active_incumbent"]["strategy_id"],
            "candidate-A-verified-jit-squat-optimal"
        );
        assert_eq!(persisted_skills["promoted_count"], 1);

        let _ = shutdown_tx2.send(());
        let _ = handle2.await;
        let _ = std::fs::remove_dir_all(&tmp);
        Ok(())
    }
}
