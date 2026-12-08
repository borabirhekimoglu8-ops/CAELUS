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
    list_companies_handler, list_vessels_handler, rapids_status_handler, register_vessel_handler,
};
use crate::ingest_service::{Osm3dQuery, SpatialQueryRequest, VdesSyncRequest};
use crate::jcs::jcs_sha256_seal;
use crate::mcp::{self, handle_mcp_rpc, McpRequest};
use crate::state::{
    persist_scenarios_disk, register_empirical_corridor_scenarios_if_absent, AirgapToggleRequest,
    AppState, HealthResponse, M38Query, OcrManifestSubmission, PortMatrixQuery, ScorecardQuery,
    SearchParams, SofExportQuery, SofListQuery, SpatialIntentSubmission,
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

pub(crate) fn build_daemon_router(state: Arc<AppState>) -> Router {
    attach_pna_and_cors(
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

    async fn spawn_full_carbon_test_daemon() -> Result<(String, String, std::path::PathBuf), String>
    {
        let tmp = std::env::temp_dir().join(format!(
            "caelus_routes_full_test_{}_{}",
            std::process::id(),
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;

        let db = WorldDb::open(&tmp.join("world.db"))?;
        let hybrid_paths = HybridDbPaths::under_data_dir(&tmp);
        let hybrid = HybridMaritimeKernel::open_and_verify(
            &hybrid_paths,
            "routes-integration-master-secret",
            QueryGuardrails::default(),
        )?;
        let wasm = WasmCollectorRuntime::new(SandboxPolicy::default())?;
        wasm.set_airgap_strict(true);
        let _ = wasm.run_boot_live_verification()?;

        let ingest_orchestrator = IngestOrchestrator::bootstrap(&tmp, &hybrid);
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
        let token = "carbon-test-bearer-token-2026".to_string();

        let state = Arc::new(AppState {
            db,
            hybrid: Mutex::new(hybrid),
            crypto_vault: Mutex::new(crypto_vault),
            fleet_vault: Mutex::new(fleet_vault),
            pier_crdt: Mutex::new(pier_crdt),
            scenarios: Mutex::new(BTreeMap::new()),
            ingest_orchestrator: Mutex::new(ingest_orchestrator),
            core_engines: Mutex::new(core_engines),
            wasm,
            events_tx,
            workspace_root,
            data_dir: tmp.clone(),
            inbox_dir: tmp.join("inbox"),
            dlq_dir: tmp.join("dlq"),
            vault_secret: SecretBox::new(Box::new(b"routes-integration-master-secret".to_vec())),
            session_token: SecretBox::new(Box::new(token.clone())),
        });

        let app = build_daemon_router(state);
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| e.to_string())?;
        let addr = listener.local_addr().map_err(|e| e.to_string())?;
        tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });

        Ok((format!("http://{addr}"), token, tmp))
    }

    #[tokio::test]
    async fn full_carbon_http_endpoints_plugins_ingest_core_invariants_and_assistant_pass(
    ) -> Result<(), String> {
        let (base, token, tmp) = spawn_full_carbon_test_daemon().await?;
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
        assert_eq!(
            health["z3_verifier_backend"],
            "PURE_RUST_SMTLIB2_LINEAR_VERIFIER"
        );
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
        assert_eq!(inv["ok"], true);
        assert!(matches!(
            inv["spark_gate_mode"].as_str(),
            Some("spark_ada_native" | "c_fallback")
        ));
        assert_eq!(inv["lean4_olean_verified"], true);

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

        let _ = std::fs::remove_dir_all(&tmp);
        Ok(())
    }
}
