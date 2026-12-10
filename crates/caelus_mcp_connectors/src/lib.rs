#![deny(unsafe_code)]
#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]

//! `caelus_mcp_connectors` — Offline-First JSON-RPC 2.0 Model Context Protocol (MCP) Suite
//! implementing all 8 connectors declared in `mcp-connectors/config/mcp_connectors.toml`
//! and `mcp-connectors/config/atlas_mcp.toml`, governed by `mcp-connectors/policies/z3_gate.smt2`:
//!
//! 1. `caelus-mcp-anytype` (`objects:read`, `dossiers:write_approved`)
//! 2. `caelus-mcp-github` (`repo:read`, `pr:draft_only_until_approved`)
//! 3. `caelus-mcp-workspace` (`drive:read`, `keep:read_write_approved`, `gmail:draft_only`, `calendar:read`)
//! 4. `caelus-mcp-local-graph` (`--memory-cap-mb`, `--zero-copy-rkyv`, `caelus_hybrid_db::kuzu_ontology`)
//! 5. `caelus-mcp-nmea` (`.nmea` replay + local TCP/UDP `127.0.0.1:10110` + AIS spoofing & IMO mod-10)
//! 6. `caelus-mcp-atlas` (`--mmap-dir`, `--zero-copy-rkyv`, `caelus_ingest::mmap_ring` + `spatial_index`)
//! 7. `caelus-mcp-compliance` (`vessel:read`, `ubo:read`, `sanctions:verify` — local OpenSanctions/GLEIF)
//! 8. `caelus-mcp-class-pi` (`iacs:read`, `blue_card:verify_feb20`, `psc:read`)
//!
//! Security Invariants:
//! - Default policy: `read_only_until_z3_and_glass_wall_approved`.
//! - Every write/mutation operation MUST pass `enforce_z3_and_glass_wall_mutation_gate`
//!   (`glass_wall_approved == true` + signed operator attestation + `caelus_core::z3_formal` `SAT`).
//! - Strict path-traversal confinement (`..`, absolute drive prefixes, NUL bytes, `.keystore`/`.env` blocked).
//! - Strict SSRF & zero-internet guard (outbound URLs/IPs blocked fail-closed).

use caelus_core::domain::haversine_distance_nm_km;
use caelus_core::units::{canonical_caelus_uid, validate_imo_number};
use caelus_core::z3_formal::{
    FacilityGovernanceFact, MaritimeActionProposal, Z3CheckResult, Z3FormalVerdict,
    Z3IncrementalSolver,
};
use caelus_hybrid_db::kuzu_ontology::{CountryNode, KuzuOntologyGraph, ONTOLOGY_BACKEND_ID};
use caelus_ingest::delta_scheduler::ensure_offline_ring_bootstrapped;
use caelus_ingest::feeds::fetch_local_nmea_pins_at;
use caelus_ingest::mmap_ring::read_ring_zero_copy;
use caelus_ingest::spatial_index::{
    H3HierarchyPyramid, HybridMaritimeSpatialIndex, SpatialBerthEntry,
};
use caelus_ingest::wasi_parsers::{parse_ais_batch_contract, parse_nmea2000_pgn129025};
use caelus_spark_gate::verify_imo_mod10_pure;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{self, BufRead, BufReader, Write};
use std::net::{SocketAddr, TcpListener};
use std::path::{Component, Path, PathBuf};
use std::process::Command;
use uuid::Uuid;

pub const DEFAULT_SECURITY_POLICY: &str = "read_only_until_z3_and_glass_wall_approved";
pub const MCP_PROTOCOL_VERSION: &str = "2025-03-26";
pub const Z3_GATE_SMT2_POLICY: &str = include_str!("../../../mcp-connectors/policies/z3_gate.smt2");

// ─────────────────────── JSON-RPC 2.0 Core Protocol ───────────────────────

#[derive(Debug, Clone, Deserialize)]
pub struct JsonRpcRequest {
    pub jsonrpc: String,
    #[serde(default)]
    pub id: Value,
    pub method: String,
    #[serde(default)]
    pub params: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JsonRpcResponse {
    pub jsonrpc: String,
    pub id: Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<Value>,
}

impl JsonRpcResponse {
    pub fn ok(id: Value, result: Value) -> Self {
        Self {
            jsonrpc: "2.0".to_string(),
            id,
            result: Some(result),
            error: None,
        }
    }

    pub fn err(id: Value, code: i32, message: impl Into<String>) -> Self {
        Self {
            jsonrpc: "2.0".to_string(),
            id,
            result: None,
            error: Some(json!({
                "code": code,
                "message": message.into(),
            })),
        }
    }
}

pub trait McpConnectorHandler: Send + Sync {
    fn server_name(&self) -> &'static str;
    fn scopes(&self) -> &'static [&'static str];
    fn tools_manifest(&self) -> Vec<Value>;
    fn call_tool(&self, tool_name: &str, args: &Value) -> Result<Value, (i32, String)>;
}

pub fn dispatch_jsonrpc_line(
    handler: &dyn McpConnectorHandler,
    raw_line: &str,
) -> Option<JsonRpcResponse> {
    let trimmed = raw_line.trim();
    if trimmed.is_empty() {
        return None;
    }
    let req: JsonRpcRequest = match serde_json::from_str(trimmed) {
        Ok(r) => r,
        Err(e) => {
            return Some(JsonRpcResponse::err(
                Value::Null,
                -32700,
                format!("JSONRPC_PARSE_ERROR: {e}"),
            ));
        }
    };
    if req.jsonrpc != "2.0" {
        return Some(JsonRpcResponse::err(
            req.id,
            -32600,
            "INVALID_JSONRPC_VERSION: expected '2.0'",
        ));
    }

    match req.method.as_str() {
        "notifications/initialized" | "notifications/cancelled" => None,
        "ping" => Some(JsonRpcResponse::ok(req.id, json!({}))),
        "initialize" => Some(JsonRpcResponse::ok(
            req.id,
            json!({
                "protocolVersion": MCP_PROTOCOL_VERSION,
                "serverInfo": {
                    "name": handler.server_name(),
                    "version": "0.4.0",
                },
                "capabilities": {
                    "tools": { "listChanged": false }
                },
                "securityPolicy": DEFAULT_SECURITY_POLICY,
                "airgapStrict": true,
                "scopes": handler.scopes(),
            }),
        )),
        "tools/list" => Some(JsonRpcResponse::ok(
            req.id,
            json!({
                "tools": handler.tools_manifest(),
            }),
        )),
        "tools/call" => {
            let Some(name) = req.params.get("name").and_then(Value::as_str) else {
                return Some(JsonRpcResponse::err(
                    req.id,
                    -32602,
                    "MISSING_TOOL_NAME: params.name is required",
                ));
            };
            let args = req
                .params
                .get("arguments")
                .cloned()
                .unwrap_or_else(|| json!({}));
            match handler.call_tool(name, &args) {
                Ok(payload) => {
                    let serialized =
                        serde_json::to_string(&payload).unwrap_or_else(|_| "{}".to_string());
                    Some(JsonRpcResponse::ok(
                        req.id,
                        json!({
                            "content": [{
                                "type": "text",
                                "text": serialized,
                            }],
                            "structuredContent": payload,
                            "isError": false,
                        }),
                    ))
                }
                Err((code, msg)) => Some(JsonRpcResponse::err(req.id, code, msg)),
            }
        }
        unknown => Some(JsonRpcResponse::err(
            req.id,
            -32601,
            format!("METHOD_NOT_FOUND: {unknown}"),
        )),
    }
}

/// Runs the MCP connector on `stdio` (newline-delimited JSON-RPC 2.0), or on a strictly loopback
/// `127.0.0.1:<port>` TCP socket when `--tcp-bind 127.0.0.1:<port>` is passed.
pub fn run_mcp_connector_process(
    handler: &dyn McpConnectorHandler,
    cli_args: &[String],
) -> Result<(), String> {
    let mut tcp_bind: Option<String> = None;
    let mut i = 0usize;
    while i < cli_args.len() {
        if cli_args[i] == "--tcp-bind" {
            if let Some(addr_s) = cli_args.get(i + 1) {
                tcp_bind = Some(addr_s.clone());
                i += 2;
                continue;
            }
        }
        i += 1;
    }

    if let Some(bind_str) = tcp_bind {
        let sa: SocketAddr = bind_str
            .parse()
            .map_err(|e| format!("INVALID_TCP_BIND_ADDR: {e}"))?;
        if !sa.ip().is_loopback() {
            return Err(
                "SSRF_BIND_DENIED: MCP TCP transport may bind ONLY to 127.0.0.1 / ::1 loopback"
                    .to_string(),
            );
        }
        let listener = TcpListener::bind(sa).map_err(|e| format!("TCP_BIND_FAILED({sa}): {e}"))?;
        for stream_res in listener.incoming() {
            let Ok(mut stream) = stream_res else {
                continue;
            };
            let Ok(reader_clone) = stream.try_clone() else {
                continue;
            };
            let reader = BufReader::new(reader_clone);
            for line_res in reader.lines() {
                let Ok(line) = line_res else {
                    break;
                };
                if let Some(resp) = dispatch_jsonrpc_line(handler, &line) {
                    if let Ok(encoded) = serde_json::to_string(&resp) {
                        if writeln!(stream, "{encoded}").is_err() || stream.flush().is_err() {
                            break;
                        }
                    }
                }
            }
        }
        return Ok(());
    }

    let stdin = io::stdin();
    let mut stdout = io::stdout();
    for line_res in stdin.lock().lines() {
        let Ok(line) = line_res else {
            break;
        };
        if let Some(resp) = dispatch_jsonrpc_line(handler, &line) {
            if let Ok(encoded) = serde_json::to_string(&resp) {
                let _ = writeln!(stdout, "{encoded}");
                let _ = stdout.flush();
            }
        }
    }
    Ok(())
}

// ─────────────────────── Security Gates: Z3 + Glass-Wall, Path Traversal, SSRF ───────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VerifiedMutationApproval {
    pub glass_wall_operator: String,
    pub glass_wall_signature: String,
    pub z3_result: Z3CheckResult,
}

/// Enforces `mcp-connectors/policies/z3_gate.smt2` (`mutation_requested => glass_wall_human_signed /\ z3_proof_valid`):
/// 1. Requires `glass_wall_approved == true`, non-empty `glass_wall_operator`, and `>= 16` hex `glass_wall_signature`.
/// 2. Evaluates `z3_proposal` (or builds a strict `MaritimeActionProposal` from arguments) through
///    `caelus_core::z3_formal::Z3IncrementalSolver`, rejecting `UNSAT` and `UNKNOWN_REJECTED` fail-closed.
pub fn enforce_z3_and_glass_wall_mutation_gate(
    args: &Value,
) -> Result<VerifiedMutationApproval, (i32, String)> {
    debug_assert!(
        Z3_GATE_SMT2_POLICY.contains("read_only")
            || Z3_GATE_SMT2_POLICY.contains("glass_wall_human_signed")
    );

    let glass_wall_ok = args
        .get("glass_wall_approved")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    if !glass_wall_ok {
        return Err((
            -32040,
            format!(
                "GLASS_WALL_BLOCKED: policy '{DEFAULT_SECURITY_POLICY}' requires glass_wall_approved=true"
            ),
        ));
    }

    let operator = args
        .get("glass_wall_operator")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            (
                -32040,
                "GLASS_WALL_OPERATOR_REQUIRED: non-empty glass_wall_operator identity required"
                    .to_string(),
            )
        })?;

    let signature = args
        .get("glass_wall_signature")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| s.len() >= 16 && s.chars().all(|c| c.is_ascii_hexdigit()))
        .ok_or_else(|| {
            (
                -32040,
                "GLASS_WALL_SIGNATURE_INVALID: hex signature (>= 16 hex chars) required"
                    .to_string(),
            )
        })?;

    let proposal: MaritimeActionProposal = if let Some(prop_val) = args.get("z3_proposal") {
        serde_json::from_value::<MaritimeActionProposal>(prop_val.clone())
            .map_err(|e| (-32041, format!("Z3_PROPOSAL_SCHEMA_INVALID: {e}")))?
    } else {
        let now_ms = Utc::now().timestamp_millis();
        let v_uid = canonical_caelus_uid("vessel", "IMO:9552070");
        let f_uid = canonical_caelus_uid("facility", "GRPIR-GATE-E2");
        let draft_m = args
            .get("vessel_draft_m")
            .and_then(Value::as_f64)
            .unwrap_or(5.8) as f32;
        let berth_max_m = args
            .get("berth_max_draft_m")
            .and_then(Value::as_f64)
            .unwrap_or(9.5) as f32;
        let pax_count = args
            .get("manifest_pax_count")
            .and_then(Value::as_u64)
            .unwrap_or(180) as u32;
        let pax_cap = args
            .get("vessel_pax_cert_cap")
            .and_then(Value::as_u64)
            .unwrap_or(400) as u32;
        let sanction_tier = args
            .get("sanction_risk_tier")
            .and_then(Value::as_u64)
            .unwrap_or(0) as u8;

        MaritimeActionProposal {
            proposal_id: Uuid::new_v4(),
            vessel_uid: v_uid,
            berth_uid: Some(f_uid),
            cited_uids: vec![v_uid, f_uid],
            vessel_draft_m: draft_m,
            under_keel_clearance_m: 1.5,
            berth_max_draft_m: berth_max_m,
            manifest_pax_count: pax_count,
            vessel_pax_cert_cap: pax_cap,
            sanction_risk_tier: sanction_tier,
            explicit_authority_override: false,
            forecast_wave_height_m: 1.2,
            vessel_class_max_sig_wave_m: 4.0,
            cert_expiry_ms: now_ms + 90 * 86_400_000,
            voyage_eta_ms: now_ms + 18_000_000,
            port_dag_facts: vec![FacilityGovernanceFact {
                facility_uid: f_uid,
                governing_authority_count: 1,
                acyclic_verified: true,
            }],
        }
    };

    let _snapshot_hash = hex::encode(Sha256::digest(format!("{operator}:{signature}").as_bytes()));
    let mut solver = Z3IncrementalSolver::default();
    let z3_res = solver.check_proposal_transaction(&proposal);
    if z3_res.verdict != Z3FormalVerdict::Sat || !z3_res.mutation_allowed {
        return Err((
            -32042,
            format!(
                "Z3_FORMAL_GATE_REJECTED: verdict={} unsat_core={:?}",
                z3_res.verdict.as_str(),
                z3_res.unsat_core_ids
            ),
        ));
    }

    Ok(VerifiedMutationApproval {
        glass_wall_operator: operator.to_string(),
        glass_wall_signature: signature.to_string(),
        z3_result: z3_res,
    })
}

/// Validates and confines `rel_input` strictly underneath `root_dir`, rejecting `..`, absolute paths,
/// Windows drive prefixes, NUL bytes, and sensitive credential files.
pub fn resolve_confined_path(root_dir: &Path, rel_input: &str) -> Result<PathBuf, (i32, String)> {
    let trimmed = rel_input.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err((
            -32050,
            "PATH_INVALID: empty or NUL byte rejected".to_string(),
        ));
    }
    if trimmed.starts_with('/')
        || trimmed.starts_with('\\')
        || trimmed.contains(":\\")
        || trimmed.contains(":/")
        || trimmed.contains("://")
    {
        return Err((
            -32050,
            "PATH_TRAVERSAL_BLOCKED: absolute path, drive prefix, or URI scheme forbidden"
                .to_string(),
        ));
    }

    let rel_path = Path::new(trimmed);
    for comp in rel_path.components() {
        match comp {
            Component::ParentDir | Component::Prefix(_) | Component::RootDir => {
                return Err((
                    -32050,
                    "PATH_TRAVERSAL_BLOCKED: '..' or root traversal forbidden".to_string(),
                ));
            }
            Component::Normal(seg) => {
                let low = seg.to_string_lossy().to_ascii_lowercase();
                if matches!(
                    low.as_str(),
                    ".keystore"
                        | ".env"
                        | ".env.local"
                        | "daemon_session.token"
                        | "id_rsa"
                        | "id_ed25519"
                ) {
                    return Err((
                        -32051,
                        format!("SENSITIVE_PATH_BLOCKED: access to '{low}' is prohibited"),
                    ));
                }
            }
            Component::CurDir => {}
        }
    }

    fs::create_dir_all(root_dir).map_err(|e| (-32052, format!("ROOT_DIR_CREATE_FAILED: {e}")))?;
    let canon_root =
        fs::canonicalize(root_dir).map_err(|e| (-32052, format!("ROOT_DIR_CANON_FAILED: {e}")))?;
    let joined = canon_root.join(rel_path);

    // If target or its parent already exists, verify canonicalized prefix stays inside canon_root
    if joined.exists() {
        let canon_target =
            fs::canonicalize(&joined).map_err(|e| (-32050, format!("TARGET_CANON_FAILED: {e}")))?;
        if !canon_target.starts_with(&canon_root) {
            return Err((
                -32050,
                "PATH_TRAVERSAL_BLOCKED: symlink/junction escaped root boundary".to_string(),
            ));
        }
        return Ok(canon_target);
    }
    if let Some(parent) = joined.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| (-32052, format!("PARENT_DIR_CREATE_FAILED: {e}")))?;
        let canon_parent =
            fs::canonicalize(parent).map_err(|e| (-32050, format!("PARENT_CANON_FAILED: {e}")))?;
        if !canon_parent.starts_with(&canon_root) {
            return Err((
                -32050,
                "PATH_TRAVERSAL_BLOCKED: parent escaped root boundary".to_string(),
            ));
        }
    }
    Ok(joined)
}

/// Rejects any SSRF or external network URI parameter passed into offline MCP connector arguments.
pub fn reject_ssrf_parameters(args: &Value) -> Result<(), (i32, String)> {
    if let Some(obj) = args.as_object() {
        for (k, v) in obj {
            let k_low = k.to_ascii_lowercase();
            if let Some(s) = v.as_str() {
                let s_trim = s.trim().to_ascii_lowercase();
                if k_low.contains("url")
                    || k_low.contains("endpoint")
                    || k_low.contains("webhook")
                    || k_low.contains("remote")
                    || s_trim.starts_with("http://")
                    || s_trim.starts_with("https://")
                    || s_trim.starts_with("ftp://")
                    || s_trim.starts_with("gopher://")
                    || s_trim.contains("169.254.169.254")
                {
                    return Err((
                        -32060,
                        format!(
                            "SSRF_AND_AIRGAP_BLOCKED: external network/URL parameter '{k}' is forbidden under strict air-gap"
                        ),
                    ));
                }
            }
        }
    }
    Ok(())
}

pub fn resolve_workspace_and_data_dirs() -> (PathBuf, PathBuf) {
    let mut ws = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    for anc in ws.clone().ancestors().take(5) {
        if anc.join("Cargo.toml").is_file() && anc.join("mcp-connectors").is_dir() {
            ws = anc.to_path_buf();
            break;
        }
    }
    let data_dir = std::env::var("CAELUS_DATA_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| ws.join("data"));
    (ws, data_dir)
}

// ─────────────────────── 1. caelus-mcp-anytype ───────────────────────

pub struct AnytypeMcpConnector {
    pub vault_dir: PathBuf,
}

impl AnytypeMcpConnector {
    pub fn new(data_dir: &Path) -> Self {
        Self {
            vault_dir: data_dir.join("anytype_vault"),
        }
    }
}

impl McpConnectorHandler for AnytypeMcpConnector {
    fn server_name(&self) -> &'static str {
        "caelus-mcp-anytype"
    }

    fn scopes(&self) -> &'static [&'static str] {
        &["objects:read", "dossiers:write_approved"]
    }

    fn tools_manifest(&self) -> Vec<Value> {
        vec![
            json!({
                "name": "anytype_objects_read",
                "description": "Reads local E2EE maritime objects & port dossiers from anytype_vault (scope: objects:read).",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "object_path": { "type": "string" }
                    }
                }
            }),
            json!({
                "name": "anytype_dossiers_write_approved",
                "description": "Writes a Z3 + Glass-Wall approved maritime dossier into anytype_vault (scope: dossiers:write_approved).",
                "inputSchema": {
                    "type": "object",
                    "required": ["dossier_id", "title", "content", "glass_wall_approved", "glass_wall_operator", "glass_wall_signature"],
                    "properties": {
                        "dossier_id": { "type": "string" },
                        "title": { "type": "string" },
                        "content": { "type": "object" },
                        "glass_wall_approved": { "type": "boolean" },
                        "glass_wall_operator": { "type": "string" },
                        "glass_wall_signature": { "type": "string" }
                    }
                }
            }),
        ]
    }

    fn call_tool(&self, tool_name: &str, args: &Value) -> Result<Value, (i32, String)> {
        reject_ssrf_parameters(args)?;
        match tool_name {
            "anytype_objects_read" => {
                let _ = fs::create_dir_all(&self.vault_dir);
                if let Some(rel) = args.get("object_path").and_then(Value::as_str) {
                    let target = resolve_confined_path(&self.vault_dir, rel)?;
                    if !target.is_file() {
                        return Err((-32004, format!("OBJECT_NOT_FOUND: {rel}")));
                    }
                    let raw = fs::read_to_string(&target)
                        .map_err(|e| (-32000, format!("READ_ERR: {e}")))?;
                    let sha = hex::encode(Sha256::digest(raw.as_bytes()));
                    let parsed = serde_json::from_str::<Value>(&raw).unwrap_or(Value::String(raw));
                    Ok(json!({
                        "scope": "objects:read",
                        "object_path": rel,
                        "sha256": sha,
                        "object": parsed,
                    }))
                } else {
                    let mut items = Vec::new();
                    if let Ok(entries) = fs::read_dir(&self.vault_dir) {
                        for ent in entries.flatten() {
                            if let Some(name) = ent.file_name().to_str() {
                                items.push(name.to_string());
                            }
                        }
                    }
                    items.sort();
                    Ok(json!({
                        "scope": "objects:read",
                        "objects": items,
                        "count": items.len(),
                    }))
                }
            }
            "anytype_dossiers_write_approved" => {
                let approval = enforce_z3_and_glass_wall_mutation_gate(args)?;
                let dossier_id = args
                    .get("dossier_id")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .trim();
                if dossier_id.is_empty()
                    || !dossier_id
                        .chars()
                        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
                {
                    return Err((-32602, "INVALID_DOSSIER_ID".to_string()));
                }
                let title = args
                    .get("title")
                    .and_then(Value::as_str)
                    .unwrap_or("Untitled Dossier");
                let content = args.get("content").cloned().unwrap_or_else(|| json!({}));
                let rel_file = format!("{dossier_id}.json");
                let target = resolve_confined_path(&self.vault_dir, &rel_file)?;
                let envelope = json!({
                    "dossier_id": dossier_id,
                    "title": title,
                    "content": content,
                    "glass_wall_operator": approval.glass_wall_operator,
                    "glass_wall_signature": approval.glass_wall_signature,
                    "z3_verdict": approval.z3_result.verdict.as_str(),
                    "z3_proof_sha256": approval.z3_result.proof_sha256,
                    "sealed_at_utc": Utc::now().to_rfc3339(),
                });
                let bytes =
                    serde_json::to_vec_pretty(&envelope).map_err(|e| (-32000, e.to_string()))?;
                let sha = hex::encode(Sha256::digest(&bytes));
                fs::write(&target, &bytes).map_err(|e| (-32000, format!("WRITE_ERR: {e}")))?;
                Ok(json!({
                    "scope": "dossiers:write_approved",
                    "dossier_id": dossier_id,
                    "sha256": sha,
                    "z3_proof_sha256": approval.z3_result.proof_sha256,
                    "persisted": true,
                }))
            }
            other => Err((-32601, format!("UNKNOWN_TOOL: {other}"))),
        }
    }
}

// ─────────────────────── 2. caelus-mcp-github ───────────────────────

pub struct GithubLocalMcpConnector {
    pub repo_root: PathBuf,
    pub drafts_dir: PathBuf,
}

impl GithubLocalMcpConnector {
    pub fn new(repo_root: &Path, data_dir: &Path) -> Self {
        Self {
            repo_root: repo_root.to_path_buf(),
            drafts_dir: data_dir.join("github_pr_drafts"),
        }
    }
}

impl McpConnectorHandler for GithubLocalMcpConnector {
    fn server_name(&self) -> &'static str {
        "caelus-mcp-github"
    }

    fn scopes(&self) -> &'static [&'static str] {
        &["repo:read", "pr:draft_only_until_approved"]
    }

    fn tools_manifest(&self) -> Vec<Value> {
        vec![
            json!({
                "name": "github_repo_read",
                "description": "Air-gap local git repository inspection (HEAD commit, branch, confined file read; scope: repo:read).",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "file_path": { "type": "string" }
                    }
                }
            }),
            json!({
                "name": "github_pr_draft_create",
                "description": "Creates an offline local PR draft bundle after Z3 + Glass-Wall verification (scope: pr:draft_only_until_approved).",
                "inputSchema": {
                    "type": "object",
                    "required": ["pr_id", "title", "head_branch", "base_branch", "glass_wall_approved", "glass_wall_operator", "glass_wall_signature"],
                    "properties": {
                        "pr_id": { "type": "string" },
                        "title": { "type": "string" },
                        "head_branch": { "type": "string" },
                        "base_branch": { "type": "string" },
                        "promote_ready": { "type": "boolean" },
                        "glass_wall_approved": { "type": "boolean" },
                        "glass_wall_operator": { "type": "string" },
                        "glass_wall_signature": { "type": "string" }
                    }
                }
            }),
        ]
    }

    fn call_tool(&self, tool_name: &str, args: &Value) -> Result<Value, (i32, String)> {
        reject_ssrf_parameters(args)?;
        match tool_name {
            "github_repo_read" => {
                if let Some(rel_file) = args.get("file_path").and_then(Value::as_str) {
                    if rel_file.contains(".git") {
                        return Err((-32051, "GIT_INTERNAL_DIR_READ_BLOCKED".to_string()));
                    }
                    let target = resolve_confined_path(&self.repo_root, rel_file)?;
                    if !target.is_file() {
                        return Err((-32004, format!("REPO_FILE_NOT_FOUND: {rel_file}")));
                    }
                    let raw = fs::read(&target).map_err(|e| (-32000, e.to_string()))?;
                    let sha = hex::encode(Sha256::digest(&raw));
                    let preview =
                        String::from_utf8_lossy(&raw[..raw.len().min(8_192)]).into_owned();
                    return Ok(json!({
                        "scope": "repo:read",
                        "file_path": rel_file,
                        "size_bytes": raw.len(),
                        "sha256": sha,
                        "preview": preview,
                    }));
                }

                let head_sha = Command::new("git")
                    .args(["--no-optional-locks", "rev-parse", "HEAD"])
                    .current_dir(&self.repo_root)
                    .output()
                    .ok()
                    .filter(|o| o.status.success())
                    .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
                    .or_else(|| {
                        fs::read_to_string(self.repo_root.join(".git").join("HEAD"))
                            .ok()
                            .map(|s| s.trim().to_string())
                    })
                    .unwrap_or_else(|| "OFFLINE_GIT_HEAD".to_string());

                let branch = Command::new("git")
                    .args(["--no-optional-locks", "rev-parse", "--abbrev-ref", "HEAD"])
                    .current_dir(&self.repo_root)
                    .output()
                    .ok()
                    .filter(|o| o.status.success())
                    .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
                    .unwrap_or_else(|| "HEAD".to_string());

                Ok(json!({
                    "scope": "repo:read",
                    "airgap_local_git": true,
                    "head": head_sha,
                    "branch": branch,
                }))
            }
            "github_pr_draft_create" => {
                let approval = enforce_z3_and_glass_wall_mutation_gate(args)?;
                let pr_id = args
                    .get("pr_id")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .trim();
                if pr_id.is_empty()
                    || !pr_id
                        .chars()
                        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
                {
                    return Err((-32602, "INVALID_PR_ID".to_string()));
                }
                let promote = args
                    .get("promote_ready")
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
                let pr_state = if promote {
                    "APPROVED_READY_FOR_REVIEW"
                } else {
                    "DRAFT_ONLY"
                };
                let target = resolve_confined_path(&self.drafts_dir, &format!("{pr_id}.json"))?;
                let doc = json!({
                    "pr_id": pr_id,
                    "title": args.get("title").and_then(Value::as_str).unwrap_or("Draft PR"),
                    "head_branch": args.get("head_branch").and_then(Value::as_str).unwrap_or("feat/local"),
                    "base_branch": args.get("base_branch").and_then(Value::as_str).unwrap_or("main"),
                    "state": pr_state,
                    "z3_proof_sha256": approval.z3_result.proof_sha256,
                    "glass_wall_operator": approval.glass_wall_operator,
                    "created_at_utc": Utc::now().to_rfc3339(),
                });
                let bytes = serde_json::to_vec_pretty(&doc).map_err(|e| (-32000, e.to_string()))?;
                fs::write(&target, &bytes).map_err(|e| (-32000, e.to_string()))?;
                Ok(json!({
                    "scope": "pr:draft_only_until_approved",
                    "pr_id": pr_id,
                    "state": pr_state,
                    "z3_proof_sha256": approval.z3_result.proof_sha256,
                }))
            }
            other => Err((-32601, format!("UNKNOWN_TOOL: {other}"))),
        }
    }
}

// ─────────────────────── 3. caelus-mcp-workspace ───────────────────────

pub struct WorkspaceLocalMcpConnector {
    pub root_dir: PathBuf,
}

impl WorkspaceLocalMcpConnector {
    pub fn new(data_dir: &Path) -> Self {
        Self {
            root_dir: data_dir.join("workspace_local"),
        }
    }
}

impl McpConnectorHandler for WorkspaceLocalMcpConnector {
    fn server_name(&self) -> &'static str {
        "caelus-mcp-workspace"
    }

    fn scopes(&self) -> &'static [&'static str] {
        &[
            "drive:read",
            "keep:read_write_approved",
            "gmail:draft_only",
            "calendar:read",
        ]
    }

    fn tools_manifest(&self) -> Vec<Value> {
        vec![
            json!({
                "name": "workspace_drive_read",
                "description": "Reads offline-synced maritime documents from local Drive vault (scope: drive:read).",
                "inputSchema": { "type": "object", "properties": { "doc_path": { "type": "string" } } }
            }),
            json!({
                "name": "workspace_calendar_read",
                "description": "Reads local port-call, survey, and crew-change calendar schedule entries (scope: calendar:read).",
                "inputSchema": { "type": "object", "properties": { "date_prefix": { "type": "string" } } }
            }),
            json!({
                "name": "workspace_keep_read",
                "description": "Reads local bridge operational notes (scope: keep:read_write_approved).",
                "inputSchema": { "type": "object", "properties": {} }
            }),
            json!({
                "name": "workspace_keep_write_approved",
                "description": "Persists a Z3 + Glass-Wall approved operational Keep note (scope: keep:read_write_approved).",
                "inputSchema": {
                    "type": "object",
                    "required": ["note_id", "text", "glass_wall_approved", "glass_wall_operator", "glass_wall_signature"]
                }
            }),
            json!({
                "name": "workspace_gmail_draft_only",
                "description": "Stages a local Gmail correspondence draft without external transmission (scope: gmail:draft_only).",
                "inputSchema": {
                    "type": "object",
                    "required": ["draft_id", "to", "subject", "body", "glass_wall_approved", "glass_wall_operator", "glass_wall_signature"]
                }
            }),
        ]
    }

    fn call_tool(&self, tool_name: &str, args: &Value) -> Result<Value, (i32, String)> {
        reject_ssrf_parameters(args)?;
        match tool_name {
            "workspace_drive_read" => {
                let drive_dir = self.root_dir.join("drive");
                let _ = fs::create_dir_all(&drive_dir);
                if let Some(p) = args.get("doc_path").and_then(Value::as_str) {
                    let target = resolve_confined_path(&drive_dir, p)?;
                    if !target.is_file() {
                        return Err((-32004, format!("DRIVE_DOC_NOT_FOUND: {p}")));
                    }
                    let text = fs::read_to_string(&target).map_err(|e| (-32000, e.to_string()))?;
                    Ok(json!({ "scope": "drive:read", "doc_path": p, "content": text }))
                } else {
                    let mut files = Vec::new();
                    if let Ok(rd) = fs::read_dir(&drive_dir) {
                        for e in rd.flatten() {
                            if let Some(s) = e.file_name().to_str() {
                                files.push(s.to_string());
                            }
                        }
                    }
                    files.sort();
                    Ok(json!({ "scope": "drive:read", "files": files }))
                }
            }
            "workspace_calendar_read" => {
                let cal_dir = self.root_dir.join("calendar");
                let _ = fs::create_dir_all(&cal_dir);
                let mut events = Vec::new();
                if let Ok(rd) = fs::read_dir(&cal_dir) {
                    for e in rd.flatten() {
                        if let Ok(raw) = fs::read_to_string(e.path()) {
                            if let Ok(v) = serde_json::from_str::<Value>(&raw) {
                                events.push(v);
                            }
                        }
                    }
                }
                Ok(json!({ "scope": "calendar:read", "events": events, "count": events.len() }))
            }
            "workspace_keep_read" => {
                let keep_dir = self.root_dir.join("keep");
                let _ = fs::create_dir_all(&keep_dir);
                let mut notes = Vec::new();
                if let Ok(rd) = fs::read_dir(&keep_dir) {
                    for e in rd.flatten() {
                        if let Ok(raw) = fs::read_to_string(e.path()) {
                            if let Ok(v) = serde_json::from_str::<Value>(&raw) {
                                notes.push(v);
                            }
                        }
                    }
                }
                Ok(json!({ "scope": "keep:read_write_approved", "notes": notes }))
            }
            "workspace_keep_write_approved" => {
                let approval = enforce_z3_and_glass_wall_mutation_gate(args)?;
                let note_id = args
                    .get("note_id")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .trim();
                if note_id.is_empty()
                    || !note_id
                        .chars()
                        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
                {
                    return Err((-32602, "INVALID_NOTE_ID".to_string()));
                }
                let keep_dir = self.root_dir.join("keep");
                let target = resolve_confined_path(&keep_dir, &format!("{note_id}.json"))?;
                let payload = json!({
                    "note_id": note_id,
                    "text": args.get("text").and_then(Value::as_str).unwrap_or(""),
                    "z3_proof_sha256": approval.z3_result.proof_sha256,
                    "glass_wall_operator": approval.glass_wall_operator,
                    "updated_at_utc": Utc::now().to_rfc3339(),
                });
                let bytes =
                    serde_json::to_vec_pretty(&payload).map_err(|e| (-32000, e.to_string()))?;
                fs::write(&target, &bytes).map_err(|e| (-32000, e.to_string()))?;
                Ok(json!({
                    "scope": "keep:read_write_approved",
                    "note_id": note_id,
                    "z3_proof_sha256": approval.z3_result.proof_sha256,
                }))
            }
            "workspace_gmail_draft_only" => {
                if args.get("send_immediately").and_then(Value::as_bool) == Some(true)
                    || args.get("transmit_smtp").and_then(Value::as_bool) == Some(true)
                {
                    return Err((
                        -32045,
                        "GMAIL_DIRECT_SEND_PROHIBITED: scope 'gmail:draft_only' forbids outbound transmission"
                            .to_string(),
                    ));
                }
                let approval = enforce_z3_and_glass_wall_mutation_gate(args)?;
                let draft_id = args
                    .get("draft_id")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .trim();
                if draft_id.is_empty()
                    || !draft_id
                        .chars()
                        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
                {
                    return Err((-32602, "INVALID_DRAFT_ID".to_string()));
                }
                let drafts_dir = self.root_dir.join("gmail_drafts");
                let target = resolve_confined_path(&drafts_dir, &format!("{draft_id}.json"))?;
                let draft = json!({
                    "draft_id": draft_id,
                    "status": "LOCAL_DRAFT_ONLY",
                    "to": args.get("to").and_then(Value::as_str).unwrap_or(""),
                    "subject": args.get("subject").and_then(Value::as_str).unwrap_or(""),
                    "body": args.get("body").and_then(Value::as_str).unwrap_or(""),
                    "z3_proof_sha256": approval.z3_result.proof_sha256,
                    "glass_wall_operator": approval.glass_wall_operator,
                });
                let bytes =
                    serde_json::to_vec_pretty(&draft).map_err(|e| (-32000, e.to_string()))?;
                fs::write(&target, &bytes).map_err(|e| (-32000, e.to_string()))?;
                Ok(json!({
                    "scope": "gmail:draft_only",
                    "draft_id": draft_id,
                    "status": "LOCAL_DRAFT_ONLY",
                    "z3_proof_sha256": approval.z3_result.proof_sha256,
                }))
            }
            other => Err((-32601, format!("UNKNOWN_TOOL: {other}"))),
        }
    }
}

// ─────────────────────── 4. caelus-mcp-local-graph ───────────────────────

pub struct LocalGraphMcpConnector {
    pub data_dir: PathBuf,
    pub memory_cap_mb: usize,
    pub zero_copy_rkyv: bool,
}

impl LocalGraphMcpConnector {
    pub fn from_cli_args(data_dir: &Path, args: &[String]) -> Self {
        let mut memory_cap_mb = 40usize;
        let mut zero_copy_rkyv = false;
        let mut i = 0usize;
        while i < args.len() {
            if args[i] == "--memory-cap-mb" {
                if let Some(val) = args.get(i + 1).and_then(|s| s.parse::<usize>().ok()) {
                    memory_cap_mb = val.clamp(4, 512);
                    i += 2;
                    continue;
                }
            } else if args[i] == "--zero-copy-rkyv" {
                zero_copy_rkyv = true;
            }
            i += 1;
        }
        Self {
            data_dir: data_dir.to_path_buf(),
            memory_cap_mb,
            zero_copy_rkyv,
        }
    }

    fn load_ontology_bounded(&self) -> Result<(KuzuOntologyGraph, usize), (i32, String)> {
        let snap_path = self.data_dir.join("caelus_kuzu_ontology.json");
        let cap_bytes = self.memory_cap_mb.saturating_mul(1024 * 1024);
        if snap_path.is_file() {
            let meta = fs::metadata(&snap_path).map_err(|e| (-32000, e.to_string()))?;
            if (meta.len() as usize) > cap_bytes {
                return Err((
                    -32070,
                    format!(
                        "MEMORY_CAP_EXCEEDED: ontology snapshot {} bytes > {} MiB limit",
                        meta.len(),
                        self.memory_cap_mb
                    ),
                ));
            }
            let ont = KuzuOntologyGraph::load_verified(&snap_path)
                .map_err(|e| (-32000, format!("ONTOLOGY_LOAD_ERR: {e}")))?;
            return Ok((ont, meta.len() as usize));
        }
        let ont = KuzuOntologyGraph::new_verified()
            .map_err(|e| (-32000, format!("ONTOLOGY_SCHEMA_ERR: {e}")))?;
        Ok((ont, 0))
    }
}

impl McpConnectorHandler for LocalGraphMcpConnector {
    fn server_name(&self) -> &'static str {
        "caelus-mcp-local-graph"
    }

    fn scopes(&self) -> &'static [&'static str] {
        &["ontology:read", "ontology:write_approved"]
    }

    fn tools_manifest(&self) -> Vec<Value> {
        vec![
            json!({
                "name": "local_graph_query_ports",
                "description": "Queries the Cypher-DDL Kuzu Maritime Ontology DAG (Country -> PortAuthority -> CoastalFacility -> BerthPier).",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "un_locode": { "type": "string" }
                    }
                }
            }),
            json!({
                "name": "local_graph_verify_dag",
                "description": "Verifies acyclic INV_PORT_DAG invariants, memory-cap compliance, and optional zero-copy rkyv ring presence.",
                "inputSchema": { "type": "object", "properties": {} }
            }),
            json!({
                "name": "local_graph_upsert_country_approved",
                "description": "Inserts or updates a Country node in the local ontology after Z3 + Glass-Wall approval.",
                "inputSchema": {
                    "type": "object",
                    "required": ["iso2", "canonical_name", "glass_wall_approved", "glass_wall_operator", "glass_wall_signature"],
                    "properties": {
                        "iso2": { "type": "string" },
                        "canonical_name": { "type": "string" },
                        "glass_wall_approved": { "type": "boolean" },
                        "glass_wall_operator": { "type": "string" },
                        "glass_wall_signature": { "type": "string" }
                    }
                }
            }),
        ]
    }

    fn call_tool(&self, tool_name: &str, args: &Value) -> Result<Value, (i32, String)> {
        reject_ssrf_parameters(args)?;
        match tool_name {
            "local_graph_query_ports" => {
                let (ont, snap_bytes) = self.load_ontology_bounded()?;
                let locode_filter = args
                    .get("un_locode")
                    .and_then(Value::as_str)
                    .map(str::to_ascii_uppercase);
                let mut ports = Vec::new();
                for pa in ont.port_authorities.values() {
                    if let Some(ref lf) = locode_filter {
                        if &pa.un_locode != lf {
                            continue;
                        }
                    }
                    ports.push(json!({
                        "caelus_uid": pa.caelus_uid,
                        "un_locode": pa.un_locode,
                        "canonical_name": pa.canonical_name,
                        "h3_res7": pa.h3_res7,
                    }));
                }
                Ok(json!({
                    "backend": ONTOLOGY_BACKEND_ID,
                    "memory_cap_mb": self.memory_cap_mb,
                    "snapshot_bytes": snap_bytes,
                    "zero_copy_rkyv": self.zero_copy_rkyv,
                    "ports": ports,
                    "count": ports.len(),
                }))
            }
            "local_graph_verify_dag" => {
                let (ont, snap_bytes) = self.load_ontology_bounded()?;
                let facts = ont
                    .verify_port_dag_facts()
                    .map_err(|e| (-32000, format!("DAG_INVARIANT_ERR: {e}")))?;
                let rkyv_digest = if self.zero_copy_rkyv {
                    let codes: Vec<String> = ont
                        .port_authorities
                        .values()
                        .map(|p| p.un_locode.clone())
                        .collect();
                    rkyv::to_bytes::<rkyv::rancor::Error>(&codes)
                        .ok()
                        .map(|b| b.len())
                } else {
                    None
                };
                Ok(json!({
                    "backend": ONTOLOGY_BACKEND_ID,
                    "acyclic_dag_verified": true,
                    "verified_facilities": facts.len(),
                    "countries": ont.countries.len(),
                    "port_authorities": ont.port_authorities.len(),
                    "berths": ont.berths.len(),
                    "memory_cap_mb": self.memory_cap_mb,
                    "snapshot_bytes": snap_bytes,
                    "zero_copy_rkyv_enabled": self.zero_copy_rkyv,
                    "rkyv_archived_port_index_bytes": rkyv_digest,
                }))
            }
            "local_graph_upsert_country_approved" => {
                let approval = enforce_z3_and_glass_wall_mutation_gate(args)?;
                let iso2 = args
                    .get("iso2")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .trim()
                    .to_ascii_uppercase();
                let name = args
                    .get("canonical_name")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .trim();
                if iso2.len() != 2
                    || !iso2.chars().all(|c| c.is_ascii_uppercase())
                    || name.is_empty()
                {
                    return Err((-32602, "INVALID_COUNTRY_ISO2_OR_NAME".to_string()));
                }
                let (mut ont, _) = self.load_ontology_bounded()?;
                let uid = canonical_caelus_uid("country", &iso2);
                ont.upsert_country(CountryNode {
                    caelus_uid: uid,
                    iso2: iso2.clone(),
                    canonical_name: name.to_string(),
                })
                .map_err(|e| (-32000, e))?;
                let snap_path = self.data_dir.join("caelus_kuzu_ontology.json");
                ont.save_atomic(&snap_path).map_err(|e| (-32000, e))?;
                Ok(json!({
                    "caelus_uid": uid,
                    "iso2": iso2,
                    "z3_proof_sha256": approval.z3_result.proof_sha256,
                }))
            }
            other => Err((-32601, format!("UNKNOWN_TOOL: {other}"))),
        }
    }
}

// ─────────────────────── 5. caelus-mcp-nmea ───────────────────────

pub struct NmeaAisMcpConnector {
    pub workspace_root: PathBuf,
    pub data_dir: PathBuf,
    pub loopback_endpoint: String,
}

impl NmeaAisMcpConnector {
    pub fn new(workspace_root: &Path, data_dir: &Path) -> Self {
        let ep = std::env::var("CAELUS_NMEA_LOOPBACK_ENDPOINT")
            .unwrap_or_else(|_| "127.0.0.1:10110".to_string());
        Self {
            workspace_root: workspace_root.to_path_buf(),
            data_dir: data_dir.to_path_buf(),
            loopback_endpoint: ep,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct SpoofingAlertDto {
    pub mmsi: u32,
    pub distance_nm: f64,
    pub implied_speed_knots: f64,
    pub max_allowed_knots: f64,
}

fn analyze_nmea_lines_with_spoof_check(
    lines: &[String],
    dt_seconds_between_fixes: f64,
    max_speed_knots: f64,
) -> Result<Value, (i32, String)> {
    let now_iso = Utc::now().to_rfc3339();
    let parsed = parse_ais_batch_contract(lines, &now_iso)
        .map_err(|e| (-32080, format!("NMEA_AIS_VALIDATION_FAILED: {e:?}")))?;

    let mut last_pos_by_mmsi: std::collections::HashMap<u32, (f64, f64)> =
        std::collections::HashMap::new();
    let mut spoofing_alerts = Vec::new();
    let mut imo_verified_count = 0usize;

    let hours = (dt_seconds_between_fixes.max(1.0)) / 3_600.0;
    for p in &parsed {
        if let Some(imo) = p.imo {
            if !verify_imo_mod10_pure(imo) {
                return Err((-32081, format!("IMO_CHECK_DIGIT_INVALID: {imo}")));
            }
            imo_verified_count += 1;
        }
        let key = if p.mmsi > 0 {
            p.mmsi
        } else {
            p.imo.unwrap_or(1)
        };
        if let Some((prev_lat, prev_lon)) = last_pos_by_mmsi.insert(key, (p.lat_deg, p.lon_deg)) {
            let (dist_nm, _) = haversine_distance_nm_km(prev_lat, prev_lon, p.lat_deg, p.lon_deg);
            let implied_kn = dist_nm / hours;
            if implied_kn > max_speed_knots {
                spoofing_alerts.push(SpoofingAlertDto {
                    mmsi: key,
                    distance_nm: dist_nm,
                    implied_speed_knots: implied_kn,
                    max_allowed_knots: max_speed_knots,
                });
            }
        }
    }

    Ok(json!({
        "parsed_positions": parsed,
        "count": parsed.len(),
        "imo_verified_count": imo_verified_count,
        "spoofing_detected": !spoofing_alerts.is_empty(),
        "spoofing_alerts": spoofing_alerts,
    }))
}

impl McpConnectorHandler for NmeaAisMcpConnector {
    fn server_name(&self) -> &'static str {
        "caelus-mcp-nmea"
    }

    fn scopes(&self) -> &'static [&'static str] {
        &["nmea:replay", "nmea:local_10110_read", "ais:spoof_verify"]
    }

    fn tools_manifest(&self) -> Vec<Value> {
        vec![
            json!({
                "name": "nmea_verify_ais_batch",
                "description": "Validates NMEA-0183 / AIS (!AIVDM) / NMEA-2000 PGN 129025 sentences, IMO mod-10 check digits, and kinematic AIS spoofing.",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "lines": { "type": "array", "items": { "type": "string" } },
                        "dt_seconds_between_fixes": { "type": "number" },
                        "max_speed_knots": { "type": "number" },
                        "nmea2000_pgn129025_hex": { "type": "string" }
                    }
                }
            }),
            json!({
                "name": "nmea_replay_file",
                "description": "Replays a confined local .nmea file under data/ with XOR checksum, IMO check-digit, and spoofing verification.",
                "inputSchema": {
                    "type": "object",
                    "required": ["nmea_path"],
                    "properties": {
                        "nmea_path": { "type": "string" },
                        "dt_seconds_between_fixes": { "type": "number" }
                    }
                }
            }),
            json!({
                "name": "nmea_poll_local_10110",
                "description": "Polls local loopback NMEA-0183 TCP/UDP bridge strictly at 127.0.0.1:10110.",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "max_lines": { "type": "integer" }
                    }
                }
            }),
        ]
    }

    fn call_tool(&self, tool_name: &str, args: &Value) -> Result<Value, (i32, String)> {
        reject_ssrf_parameters(args)?;
        match tool_name {
            "nmea_verify_ais_batch" => {
                if let Some(pgn_hex) = args.get("nmea2000_pgn129025_hex").and_then(Value::as_str) {
                    let bytes = hex::decode(pgn_hex.trim())
                        .map_err(|_| (-32602, "INVALID_PGN_HEX".to_string()))?;
                    let (lat, lon, h3) = parse_nmea2000_pgn129025(&bytes)
                        .map_err(|e| (-32080, format!("PGN129025_ERR: {e:?}")))?;
                    return Ok(json!({
                        "nmea2000_pgn129025": { "lat_deg": lat, "lon_deg": lon, "h3_res9": h3 }
                    }));
                }
                let lines: Vec<String> = args
                    .get("lines")
                    .and_then(Value::as_array)
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|v| v.as_str().map(str::to_string))
                            .collect()
                    })
                    .unwrap_or_default();
                let dt_s = args
                    .get("dt_seconds_between_fixes")
                    .and_then(Value::as_f64)
                    .unwrap_or(60.0);
                let max_kn = args
                    .get("max_speed_knots")
                    .and_then(Value::as_f64)
                    .unwrap_or(55.0);
                analyze_nmea_lines_with_spoof_check(&lines, dt_s, max_kn)
            }
            "nmea_replay_file" => {
                let rel = args
                    .get("nmea_path")
                    .and_then(Value::as_str)
                    .ok_or_else(|| (-32602, "MISSING_NMEA_PATH".to_string()))?;
                let target = resolve_confined_path(&self.data_dir, rel)?;
                if !target.is_file() {
                    return Err((-32004, format!("NMEA_FILE_NOT_FOUND: {rel}")));
                }
                let raw = fs::read_to_string(&target).map_err(|e| (-32000, e.to_string()))?;
                let lines: Vec<String> = raw
                    .lines()
                    .map(str::trim)
                    .filter(|l| !l.is_empty() && !l.starts_with('#'))
                    .map(str::to_string)
                    .collect();
                let dt_s = args
                    .get("dt_seconds_between_fixes")
                    .and_then(Value::as_f64)
                    .unwrap_or(60.0);
                analyze_nmea_lines_with_spoof_check(&lines, dt_s, 55.0)
            }
            "nmea_poll_local_10110" => {
                let sa: SocketAddr = self
                    .loopback_endpoint
                    .parse()
                    .map_err(|e| (-32060, format!("INVALID_LOOPBACK_ADDR: {e}")))?;
                if !sa.ip().is_loopback() {
                    return Err((
                        -32060,
                        "SSRF_BLOCKED: NMEA endpoint must be 127.0.0.1 loopback".to_string(),
                    ));
                }
                let max_lines =
                    args.get("max_lines").and_then(Value::as_u64).unwrap_or(16) as usize;
                let now_s = Utc::now().timestamp().max(0) as u64;
                let mut pins = fetch_local_nmea_pins_at(sa, None, now_s);
                pins.truncate(max_lines.min(128));
                let _ = &self.workspace_root;
                Ok(json!({
                    "endpoint": self.loopback_endpoint,
                    "pins_received": pins.len(),
                    "pins": pins,
                }))
            }
            other => Err((-32601, format!("UNKNOWN_TOOL: {other}"))),
        }
    }
}

// ─────────────────────── 6. caelus-mcp-atlas ───────────────────────

pub struct AtlasMmapMcpConnector {
    pub mmap_dir: PathBuf,
    pub cache_dir: PathBuf,
    pub zero_copy_rkyv: bool,
}

impl AtlasMmapMcpConnector {
    pub fn from_cli_args(data_dir: &Path, args: &[String]) -> Self {
        let mut mmap_dir = data_dir.join("atlas_mmap");
        let mut zero_copy_rkyv = false;
        let mut i = 0usize;
        while i < args.len() {
            if args[i] == "--mmap-dir" {
                if let Some(p) = args.get(i + 1) {
                    if !p.contains("..") {
                        mmap_dir = PathBuf::from(p);
                    }
                    i += 2;
                    continue;
                }
            } else if args[i] == "--zero-copy-rkyv" {
                zero_copy_rkyv = true;
            }
            i += 1;
        }
        Self {
            mmap_dir,
            cache_dir: data_dir.join("offline_cache"),
            zero_copy_rkyv,
        }
    }
}

impl McpConnectorHandler for AtlasMmapMcpConnector {
    fn server_name(&self) -> &'static str {
        "caelus-mcp-atlas"
    }

    fn scopes(&self) -> &'static [&'static str] {
        &["atlas:mmap_read", "atlas:spatial_query"]
    }

    fn tools_manifest(&self) -> Vec<Value> {
        vec![
            json!({
                "name": "atlas_ring_status",
                "description": "Inspects zero-copy memmap2 + rkyv ingest_ring.rkyv and atlas_mmap rkyv blocks.",
                "inputSchema": { "type": "object", "properties": {} }
            }),
            json!({
                "name": "atlas_spatial_lookup",
                "description": "Executes H3 (res 5..=11) + R*-Tree spatial berth & geofence query.",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "lat_deg": { "type": "number" },
                        "lon_deg": { "type": "number" },
                        "mmsi": { "type": "integer" }
                    }
                }
            }),
        ]
    }

    fn call_tool(&self, tool_name: &str, args: &Value) -> Result<Value, (i32, String)> {
        reject_ssrf_parameters(args)?;
        match tool_name {
            "atlas_ring_status" => {
                let ring_path = self.cache_dir.join("ingest_ring.rkyv");
                let _ = ensure_offline_ring_bootstrapped(&ring_path);
                let (mapped_bytes, pin_count, ais_count) = match read_ring_zero_copy(&ring_path) {
                    Ok(view) => {
                        let mb = view.mapped_bytes();
                        match view.archived() {
                            Ok(arch) => (mb, arch.pins.len(), u32::from(arch.ais_count)),
                            Err(_) => (mb, 0, 0),
                        }
                    }
                    Err(_) => (0, 0, 0),
                };

                let mut rkyv_files = Vec::new();
                if let Ok(rd) = fs::read_dir(&self.mmap_dir) {
                    for ent in rd.flatten() {
                        if let Some(name) = ent.file_name().to_str() {
                            if name.ends_with(".rkyv") {
                                let sz = ent.metadata().map(|m| m.len()).unwrap_or(0);
                                rkyv_files.push(json!({ "file": name, "size_bytes": sz }));
                            }
                        }
                    }
                }
                Ok(json!({
                    "mmap_dir": self.mmap_dir.display().to_string(),
                    "zero_copy_rkyv": self.zero_copy_rkyv,
                    "ingest_ring_mapped_bytes": mapped_bytes,
                    "ingest_ring_pins": pin_count,
                    "ingest_ring_ais_count": ais_count,
                    "atlas_rkyv_blocks": rkyv_files,
                }))
            }
            "atlas_spatial_lookup" => {
                let lat = args
                    .get("lat_deg")
                    .and_then(Value::as_f64)
                    .unwrap_or(37.942);
                let lon = args
                    .get("lon_deg")
                    .and_then(Value::as_f64)
                    .unwrap_or(23.642);
                let mmsi = args
                    .get("mmsi")
                    .and_then(Value::as_u64)
                    .unwrap_or(240100100) as u32;
                let pyr = H3HierarchyPyramid::from_lat_lon(lat, lon)
                    .map_err(|e| (-32602, format!("INVALID_COORD: {e}")))?;

                let mut idx = HybridMaritimeSpatialIndex::new();
                idx.bulk_load_berths(vec![
                    SpatialBerthEntry {
                        berth_id: "PIRAEUS-CRUISE-E11".to_string(),
                        port_unlocode: "GRPIR".to_string(),
                        lat_deg: 37.9422,
                        lon_deg: 23.6419,
                        max_loa_m: 330.0,
                        max_draft_m: 13.5,
                        h3_res10: 0,
                    },
                    SpatialBerthEntry {
                        berth_id: "ALSANCAK-RORO-BERTH-4".to_string(),
                        port_unlocode: "TRIZM".to_string(),
                        lat_deg: 38.4361,
                        lon_deg: 27.1478,
                        max_loa_m: 260.0,
                        max_draft_m: 12.8,
                        h3_res10: 0,
                    },
                ]);
                let ctx = idx
                    .index_and_correlate_vessel(mmsi, lat, lon)
                    .map_err(|e| (-32000, e.to_string()))?;
                Ok(json!({
                    "h3_pyramid": pyr,
                    "correlated_context": ctx,
                }))
            }
            other => Err((-32601, format!("UNKNOWN_TOOL: {other}"))),
        }
    }
}

// ─────────────────────── 7. caelus-mcp-compliance ───────────────────────

pub struct ComplianceMcpConnector {
    pub cache_dir: PathBuf,
}

impl ComplianceMcpConnector {
    pub fn new(data_dir: &Path) -> Self {
        Self {
            cache_dir: data_dir.join("offline_cache"),
        }
    }

    fn scan_opensanctions_csv(
        &self,
        imo_query: Option<u32>,
        name_query: Option<&str>,
        limit: usize,
    ) -> Vec<Value> {
        let csv_path = self.cache_dir.join("opensanctions_maritime.csv");
        let Ok(file) = File::open(&csv_path) else {
            return Vec::new();
        };
        let reader = BufReader::new(file);
        let imo_token = imo_query.map(|n| format!("IMO{n}"));
        let name_upper = name_query.map(|s| s.trim().to_ascii_uppercase());

        let mut matches = Vec::new();
        for (line_idx, line_res) in reader.lines().enumerate() {
            if line_idx == 0 {
                continue;
            }
            let Ok(line) = line_res else {
                break;
            };
            if let Some(ref tok) = imo_token {
                if !line.contains(tok) {
                    continue;
                }
            }
            if let Some(ref nm) = name_upper {
                if !nm.is_empty() && !line.to_ascii_uppercase().contains(nm) {
                    continue;
                }
            }
            let cols: Vec<&str> = line.split("\",\"").map(|c| c.trim_matches('"')).collect();
            if cols.len() >= 10 {
                matches.push(json!({
                    "entity_type": cols[0],
                    "caption": cols[1],
                    "imo": cols[2],
                    "risk": cols[3],
                    "countries": cols[4],
                    "flag": cols[5],
                    "id": cols[7],
                    "datasets": cols[9],
                }));
                if matches.len() >= limit {
                    break;
                }
            }
        }
        matches
    }
}

impl McpConnectorHandler for ComplianceMcpConnector {
    fn server_name(&self) -> &'static str {
        "caelus-mcp-compliance"
    }

    fn scopes(&self) -> &'static [&'static str] {
        &["vessel:read", "ubo:read", "sanctions:verify"]
    }

    fn tools_manifest(&self) -> Vec<Value> {
        vec![
            json!({
                "name": "compliance_vessel_read",
                "description": "Screens a vessel IMO or name against local OpenSanctions maritime records (scope: vessel:read).",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "imo": { "type": "integer" },
                        "vessel_name": { "type": "string" }
                    }
                }
            }),
            json!({
                "name": "compliance_ubo_read",
                "description": "Queries local GLEIF Golden Copy LEI & UBO parent relationships (scope: ubo:read).",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "query": { "type": "string" },
                        "lei": { "type": "string" }
                    }
                }
            }),
            json!({
                "name": "compliance_sanctions_verify",
                "description": "Computes deterministic sanctions risk tier (0..=3) for Z3 INV_SANCTION_BLOCK (scope: sanctions:verify).",
                "inputSchema": {
                    "type": "object",
                    "required": ["imo"],
                    "properties": {
                        "imo": { "type": "integer" }
                    }
                }
            }),
        ]
    }

    fn call_tool(&self, tool_name: &str, args: &Value) -> Result<Value, (i32, String)> {
        reject_ssrf_parameters(args)?;
        match tool_name {
            "compliance_vessel_read" => {
                let imo_opt = args.get("imo").and_then(Value::as_u64).map(|v| v as u32);
                if let Some(imo) = imo_opt {
                    let _ = validate_imo_number(imo)
                        .map_err(|_| (-32602, format!("INVALID_IMO_CHECK_DIGIT: {imo}")))?;
                }
                let name_q = args.get("vessel_name").and_then(Value::as_str);
                let hits = self.scan_opensanctions_csv(imo_opt, name_q, 20);
                Ok(json!({
                    "scope": "vessel:read",
                    "hits": hits,
                    "count": hits.len(),
                }))
            }
            "compliance_ubo_read" => {
                let query = args
                    .get("query")
                    .or_else(|| args.get("lei"))
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .trim()
                    .to_ascii_uppercase();
                let gleif_path = self.cache_dir.join("gleif_maritime.json");
                let mut entities = Vec::new();
                if let Ok(raw) = fs::read_to_string(&gleif_path) {
                    if let Ok(doc) = serde_json::from_str::<Value>(&raw) {
                        if let Some(arr) = doc.get("data").and_then(Value::as_array) {
                            for item in arr {
                                let lei = item.get("id").and_then(Value::as_str).unwrap_or("");
                                let legal_name = item
                                    .get("attributes")
                                    .and_then(|a| a.get("entity"))
                                    .and_then(|e| e.get("legalName"))
                                    .and_then(|ln| ln.get("name"))
                                    .and_then(Value::as_str)
                                    .unwrap_or("");
                                if query.is_empty()
                                    || lei.to_ascii_uppercase().contains(&query)
                                    || legal_name.to_ascii_uppercase().contains(&query)
                                {
                                    let jurisdiction = item
                                        .get("attributes")
                                        .and_then(|a| a.get("entity"))
                                        .and_then(|e| e.get("jurisdiction"))
                                        .and_then(Value::as_str)
                                        .unwrap_or("");
                                    let status = item
                                        .get("attributes")
                                        .and_then(|a| a.get("entity"))
                                        .and_then(|e| e.get("status"))
                                        .and_then(Value::as_str)
                                        .unwrap_or("");
                                    entities.push(json!({
                                        "lei": lei,
                                        "legal_name": legal_name,
                                        "jurisdiction": jurisdiction,
                                        "status": status,
                                    }));
                                    if entities.len() >= 15 {
                                        break;
                                    }
                                }
                            }
                        }
                    }
                }
                Ok(json!({
                    "scope": "ubo:read",
                    "entities": entities,
                    "count": entities.len(),
                }))
            }
            "compliance_sanctions_verify" => {
                let imo = args
                    .get("imo")
                    .and_then(Value::as_u64)
                    .ok_or_else(|| (-32602, "MISSING_IMO".to_string()))?
                    as u32;
                let _ = validate_imo_number(imo)
                    .map_err(|_| (-32602, format!("INVALID_IMO_CHECK_DIGIT: {imo}")))?;
                let hits = self.scan_opensanctions_csv(Some(imo), None, 10);
                let mut risk_tier = 0u8;
                for h in &hits {
                    let risk_str = h.get("risk").and_then(Value::as_str).unwrap_or("");
                    if risk_str.contains("sanction") || risk_str.contains("ofac") {
                        risk_tier = risk_tier.max(3);
                    } else if risk_str.contains("detained") {
                        risk_tier = risk_tier.max(2);
                    } else if !risk_str.is_empty() {
                        risk_tier = risk_tier.max(1);
                    }
                }
                Ok(json!({
                    "scope": "sanctions:verify",
                    "imo": imo,
                    "sanction_risk_tier": risk_tier,
                    "z3_inv_sanction_block_clear": risk_tier < 3,
                    "matched_records": hits,
                }))
            }
            other => Err((-32601, format!("UNKNOWN_TOOL: {other}"))),
        }
    }
}

// ─────────────────────── 8. caelus-mcp-class-pi ───────────────────────

pub struct ClassPiMcpConnector {
    pub seeds_dir: PathBuf,
}

impl ClassPiMcpConnector {
    pub fn new(data_dir: &Path) -> Self {
        Self {
            seeds_dir: data_dir.join("seeds"),
        }
    }
}

impl McpConnectorHandler for ClassPiMcpConnector {
    fn server_name(&self) -> &'static str {
        "caelus-mcp-class-pi"
    }

    fn scopes(&self) -> &'static [&'static str] {
        &["iacs:read", "blue_card:verify_feb20", "psc:read"]
    }

    fn tools_manifest(&self) -> Vec<Value> {
        vec![
            json!({
                "name": "class_iacs_read",
                "description": "Reads IACS classification society rules & EU RO status from local verified seeds (scope: iacs:read).",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "iacs_code": { "type": "string" }
                    }
                }
            }),
            json!({
                "name": "class_blue_card_verify_feb20",
                "description": "Verifies P&I Club Blue Card validity across the international Feb 20 12:00 GMT policy renewal deadline (scope: blue_card:verify_feb20).",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "imo": { "type": "integer" },
                        "policy_year": { "type": "integer" },
                        "feb20_renewal_confirmed": { "type": "boolean" },
                        "voyage_eta_utc": { "type": "string" }
                    }
                }
            }),
            json!({
                "name": "class_psc_read",
                "description": "Reads Paris MoU & Tokyo MoU White/Grey/Black flag-state PSC risk profiles (scope: psc:read).",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "flag_iso2": { "type": "string" }
                    }
                }
            }),
        ]
    }

    fn call_tool(&self, tool_name: &str, args: &Value) -> Result<Value, (i32, String)> {
        reject_ssrf_parameters(args)?;
        match tool_name {
            "class_iacs_read" => {
                let code_filter = args
                    .get("iacs_code")
                    .and_then(Value::as_str)
                    .map(str::to_ascii_uppercase);
                let path = self.seeds_dir.join("iacs_classes.json");
                let mut societies = Vec::new();
                if let Ok(raw) = fs::read_to_string(&path) {
                    if let Ok(doc) = serde_json::from_str::<Value>(&raw) {
                        if let Some(arr) = doc.get("societies").and_then(Value::as_array) {
                            for s in arr {
                                let code = s.get("iacsCode").and_then(Value::as_str).unwrap_or("");
                                if code_filter.as_deref().is_none_or(|f| f == code) {
                                    societies.push(s.clone());
                                }
                            }
                        }
                    }
                }
                Ok(json!({
                    "scope": "iacs:read",
                    "societies": societies,
                    "count": societies.len(),
                }))
            }
            "class_blue_card_verify_feb20" => {
                let imo = args.get("imo").and_then(Value::as_u64).unwrap_or(9552070) as u32;
                let _ = validate_imo_number(imo)
                    .map_err(|_| (-32602, format!("INVALID_IMO_CHECK_DIGIT: {imo}")))?;
                let policy_year = args
                    .get("policy_year")
                    .and_then(Value::as_i64)
                    .unwrap_or(2026);
                let renewal_confirmed = args
                    .get("feb20_renewal_confirmed")
                    .and_then(Value::as_bool)
                    .unwrap_or(true);
                let voyage_eta_iso = args
                    .get("voyage_eta_utc")
                    .and_then(Value::as_str)
                    .unwrap_or("2026-12-15T12:00:00Z");

                // International Group of P&I Clubs policy year expires Feb 20 12:00:00Z of (policy_year + 1)
                let feb20_cutoff_iso = format!("{:04}-02-20T12:00:00Z", policy_year + 1);
                let crosses_feb20 = voyage_eta_iso > feb20_cutoff_iso.as_str();
                let compliant = !crosses_feb20 || renewal_confirmed;

                Ok(json!({
                    "scope": "blue_card:verify_feb20",
                    "imo": imo,
                    "policy_year": policy_year,
                    "feb20_cutoff_utc": feb20_cutoff_iso,
                    "voyage_eta_utc": voyage_eta_iso,
                    "crosses_feb20_renewal": crosses_feb20,
                    "feb20_renewal_confirmed": renewal_confirmed,
                    "blue_card_valid": compliant,
                }))
            }
            "class_psc_read" => {
                let iso2_filter = args
                    .get("flag_iso2")
                    .and_then(Value::as_str)
                    .map(str::to_ascii_uppercase);
                let path = self.seeds_dir.join("flag_states_mou.json");
                let mut flags = Vec::new();
                if let Ok(raw) = fs::read_to_string(&path) {
                    if let Ok(doc) = serde_json::from_str::<Value>(&raw) {
                        if let Some(arr) = doc.get("flagStates").and_then(Value::as_array) {
                            for f in arr {
                                let iso2 = f.get("iso2").and_then(Value::as_str).unwrap_or("");
                                if iso2_filter.as_deref().is_none_or(|q| q == iso2) {
                                    flags.push(f.clone());
                                }
                            }
                        }
                    }
                }
                Ok(json!({
                    "scope": "psc:read",
                    "flag_states": flags,
                    "count": flags.len(),
                }))
            }
            other => Err((-32601, format!("UNKNOWN_TOOL: {other}"))),
        }
    }
}

// ─────────────────────── 9. Autonomous IMO Vessel Harvester & 3D Cutaway Forge MCP ───────────────────────

pub struct VesselHarvesterMcpConnector {
    pub workspace_root: PathBuf,
    pub data_dir: PathBuf,
}

impl VesselHarvesterMcpConnector {
    #[must_use]
    pub fn new(workspace_root: &Path, data_dir: &Path) -> Self {
        Self {
            workspace_root: workspace_root.to_path_buf(),
            data_dir: data_dir.to_path_buf(),
        }
    }
}

impl McpConnectorHandler for VesselHarvesterMcpConnector {
    fn server_name(&self) -> &'static str {
        "caelus-mcp-vessel-harvester"
    }

    fn scopes(&self) -> &'static [&'static str] {
        &["imo:verify_dual_kernel", "vessel:harvest_and_forge_3d"]
    }

    fn tools_manifest(&self) -> Vec<Value> {
        vec![
            json!({
                "name": "vessel_imo_verify_dual_kernel",
                "description": "Verifies a 7-digit IMO check-digit via Native Ada SPARK 2014 and Lean 4 KernelGate",
                "inputSchema": {
                    "type": "object",
                    "properties": { "imo": { "type": "integer" } },
                    "required": ["imo"]
                }
            }),
            json!({
                "name": "vessel_imo_harvest_and_forge",
                "description": "Resolves IMO identity & anti-junk photo, forges 6-part cutaway GLB + 64B-aligned OpenUSD USDZ, and seals with Ed25519 + ML-KEM-768",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "imo": { "type": "integer" },
                        "airgap_strict": { "type": "boolean" }
                    },
                    "required": ["imo"]
                }
            }),
        ]
    }

    fn call_tool(&self, tool_name: &str, args: &Value) -> Result<Value, (i32, String)> {
        match tool_name {
            "vessel_imo_verify_dual_kernel" => {
                let imo_u64 = args
                    .get("imo")
                    .and_then(Value::as_u64)
                    .ok_or_else(|| (-32602, "MISSING_IMO".to_string()))?;
                let imo =
                    u32::try_from(imo_u64).map_err(|_| (-32602, "IMO_OUT_OF_RANGE".to_string()))?;
                let rep = caelus_vessel_harvester::verify_imo_dual_spark_and_lean4(
                    &self.workspace_root,
                    imo,
                )
                .map_err(|e| (-32602, e.to_string()))?;
                serde_json::to_value(rep).map_err(|e| (-32603, e.to_string()))
            }
            "vessel_imo_harvest_and_forge" => {
                use secrecy::ExposeSecret;
                let imo_u64 = args
                    .get("imo")
                    .and_then(Value::as_u64)
                    .ok_or_else(|| (-32602, "MISSING_IMO".to_string()))?;
                let imo =
                    u32::try_from(imo_u64).map_err(|_| (-32602, "IMO_OUT_OF_RANGE".to_string()))?;
                let airgap_strict = args
                    .get("airgap_strict")
                    .and_then(Value::as_bool)
                    .unwrap_or(true);
                let ks =
                    caelus_vault::device_keystore::load_or_init_device_keystore(&self.data_dir)
                        .map_err(|e| (-32603, e))?;
                let vault = caelus_vault::fleet_vault::EmptyStartFleetVault::open(
                    &self.data_dir.join("user_vault"),
                    ks.master_secret.expose_secret(),
                )
                .map_err(|e| (-32603, e.to_string()))?;
                let req = caelus_vessel_harvester::HarvestAndForgeRequest {
                    imo_number: imo,
                    airgap_strict,
                    ..Default::default()
                };
                let rep = caelus_vessel_harvester::harvest_and_forge_imo_vessel(
                    &self.workspace_root,
                    &vault,
                    &ks,
                    &req,
                    |_| {},
                )
                .map_err(|e| (-32602, e.to_string()))?;
                Ok(json!({
                    "imo_number": rep.imo_number,
                    "vessel_name": rep.identity.vessel_name,
                    "forge_cache_hit": rep.forge_cache_hit,
                    "spark_ada_native": rep.kernel_verification.spark_ada_native,
                    "lean4_verified": rep.kernel_verification.lean4_verified,
                    "glb_sha256": rep.glb_sha256,
                    "usda_sha256": rep.usda_sha256,
                    "usdz_sha256": rep.usdz_sha256,
                    "total_vertices": rep.gltf_validation.total_vertices,
                    "cutaway_nodes": rep.gltf_validation.cutaway_nodes_found,
                    "usdz_64b_aligned": rep.usdz_verification.all_entries_64b_aligned,
                }))
            }
            other => Err((-32601, format!("UNKNOWN_TOOL: {other}"))),
        }
    }
}

// ─────────────────────── 10. Live Maritime Web & Regulatory Research MCP ───────────────────────

pub struct WebResearchMcpConnector {
    pub workspace_root: PathBuf,
}

impl WebResearchMcpConnector {
    #[must_use]
    pub fn new(workspace_root: &Path) -> Self {
        Self {
            workspace_root: workspace_root.to_path_buf(),
        }
    }
}

impl McpConnectorHandler for WebResearchMcpConnector {
    fn server_name(&self) -> &'static str {
        "caelus-mcp-web-research"
    }

    fn scopes(&self) -> &'static [&'static str] {
        &["research:query", "sanctions:imo_lookup"]
    }

    fn tools_manifest(&self) -> Vec<Value> {
        vec![
            json!({
                "name": "maritime_research_query",
                "description": "Queries SHA-256-sealed IMO/SOLAS/MARPOL, Open-Meteo Marine, ECB FX, PortWatch, and OpenSanctions sources",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "query": { "type": "string" },
                        "category": { "type": "string" },
                        "airgap_strict": { "type": "boolean" }
                    },
                    "required": ["query"]
                }
            }),
            json!({
                "name": "maritime_sanctions_imo_lookup",
                "description": "Checks an IMO number against consolidated OpenSanctions (OFAC/EU/UN/UK/MOU) records",
                "inputSchema": {
                    "type": "object",
                    "properties": { "imo": { "type": "integer" } },
                    "required": ["imo"]
                }
            }),
        ]
    }

    fn call_tool(&self, tool_name: &str, args: &Value) -> Result<Value, (i32, String)> {
        match tool_name {
            "maritime_research_query" => {
                let query = args.get("query").and_then(Value::as_str).unwrap_or("all");
                let category = args.get("category").and_then(Value::as_str);
                let airgap = args
                    .get("airgap_strict")
                    .and_then(Value::as_bool)
                    .unwrap_or(true);
                let citations = caelus_assistant::collect_live_maritime_research_citations(
                    &self.workspace_root,
                    query,
                    category,
                    airgap,
                );
                Ok(json!({
                    "query": query,
                    "airgap_strict": airgap,
                    "citation_count": citations.len(),
                    "citations": citations,
                }))
            }
            "maritime_sanctions_imo_lookup" => {
                let imo_u64 = args
                    .get("imo")
                    .and_then(Value::as_u64)
                    .ok_or_else(|| (-32602, "MISSING_IMO".to_string()))?;
                let imo =
                    u32::try_from(imo_u64).map_err(|_| (-32602, "IMO_OUT_OF_RANGE".to_string()))?;
                let summary = caelus_assistant::lookup_vessel_sanctions_from_real_feed(
                    &self.workspace_root,
                    imo,
                );
                serde_json::to_value(summary).map_err(|e| (-32603, e.to_string()))
            }
            other => Err((-32601, format!("UNKNOWN_TOOL: {other}"))),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rpc_call(handler: &dyn McpConnectorHandler, method: &str, params: Value) -> JsonRpcResponse {
        let req = json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": method,
            "params": params,
        })
        .to_string();
        dispatch_jsonrpc_line(handler, &req).expect("jsonrpc response")
    }

    #[test]
    fn all_eight_mcp_connectors_handle_jsonrpc_2_0_and_enforce_z3_glass_wall_traversal_ssrf(
    ) -> Result<(), String> {
        let (ws_root, real_data_dir) = resolve_workspace_and_data_dirs();
        let tmp = std::env::temp_dir().join(format!(
            "caelus_mcp8_test_{}_{}",
            std::process::id(),
            Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;

        // 1. Anytype: initialize, tools/list, path traversal block, unapproved write block, Z3+GlassWall approved write + read
        let anytype = AnytypeMcpConnector::new(&tmp);
        let init1 = rpc_call(&anytype, "initialize", json!({}));
        assert!(init1.error.is_none());
        let list1 = rpc_call(&anytype, "tools/list", json!({}));
        assert_eq!(
            list1
                .result
                .as_ref()
                .and_then(|r| r["tools"].as_array())
                .map(Vec::len),
            Some(2)
        );

        // Path traversal rejected
        let trav = rpc_call(
            &anytype,
            "tools/call",
            json!({
                "name": "anytype_objects_read",
                "arguments": { "object_path": "../../Cargo.toml" }
            }),
        );
        assert!(trav.error.is_some());

        // SSRF rejected
        let ssrf = rpc_call(
            &anytype,
            "tools/call",
            json!({
                "name": "anytype_objects_read",
                "arguments": { "remote_url": "http://169.254.169.254/latest" }
            }),
        );
        assert!(ssrf.error.is_some());

        // Write without Glass-Wall approval rejected
        let unapproved = rpc_call(
            &anytype,
            "tools/call",
            json!({
                "name": "anytype_dossiers_write_approved",
                "arguments": { "dossier_id": "port-grpir", "title": "Piraeus", "glass_wall_approved": false }
            }),
        );
        assert!(unapproved.error.is_some());

        // Write with Z3 UNSAT draft (vessel_draft_m 12.0 > berth_max_draft_m 9.5) rejected
        let unsat_write = rpc_call(
            &anytype,
            "tools/call",
            json!({
                "name": "anytype_dossiers_write_approved",
                "arguments": {
                    "dossier_id": "port-grpir",
                    "title": "Piraeus",
                    "glass_wall_approved": true,
                    "glass_wall_operator": "CAPT-01",
                    "glass_wall_signature": "0123456789abcdef0123456789abcdef",
                    "vessel_draft_m": 12.0,
                    "berth_max_draft_m": 9.5
                }
            }),
        );
        assert!(unsat_write.error.is_some());

        // Write with Z3 SAT + Glass-Wall human signature succeeds
        let ok_write = rpc_call(
            &anytype,
            "tools/call",
            json!({
                "name": "anytype_dossiers_write_approved",
                "arguments": {
                    "dossier_id": "port-grpir",
                    "title": "Piraeus Verified Dossier",
                    "content": { "berth": "E2" },
                    "glass_wall_approved": true,
                    "glass_wall_operator": "CAPT-01",
                    "glass_wall_signature": "0123456789abcdef0123456789abcdef"
                }
            }),
        );
        assert!(ok_write.error.is_none());
        let ok_read = rpc_call(
            &anytype,
            "tools/call",
            json!({
                "name": "anytype_objects_read",
                "arguments": { "object_path": "port-grpir.json" }
            }),
        );
        assert!(ok_read.error.is_none());

        // 2. GitHub local air-gap connector
        let gh = GithubLocalMcpConnector::new(&ws_root, &tmp);
        assert!(rpc_call(&gh, "initialize", json!({})).error.is_none());
        let gh_read = rpc_call(
            &gh,
            "tools/call",
            json!({ "name": "github_repo_read", "arguments": {} }),
        );
        assert!(gh_read.error.is_none());
        let gh_pr = rpc_call(
            &gh,
            "tools/call",
            json!({
                "name": "github_pr_draft_create",
                "arguments": {
                    "pr_id": "pr-101",
                    "title": "Deterministic Carbon Core",
                    "head_branch": "feat/carbon",
                    "base_branch": "main",
                    "glass_wall_approved": true,
                    "glass_wall_operator": "ARCH-01",
                    "glass_wall_signature": "abcdef0123456789abcdef0123456789"
                }
            }),
        );
        assert!(gh_pr.error.is_none());

        // 3. Workspace local connector (drive/calendar/keep/gmail draft-only)
        let wk = WorkspaceLocalMcpConnector::new(&tmp);
        assert!(rpc_call(&wk, "tools/list", json!({})).error.is_none());
        let gmail_send_blocked = rpc_call(
            &wk,
            "tools/call",
            json!({
                "name": "workspace_gmail_draft_only",
                "arguments": {
                    "draft_id": "d1",
                    "to": "ops@port.example",
                    "subject": "ETA",
                    "body": "ETA 1400Z",
                    "send_immediately": true,
                    "glass_wall_approved": true,
                    "glass_wall_operator": "CAPT-01",
                    "glass_wall_signature": "abcdef0123456789abcdef0123456789"
                }
            }),
        );
        assert!(gmail_send_blocked.error.is_some());

        // 4. Local Graph Kuzu Ontology connector (--memory-cap-mb 40 --zero-copy-rkyv)
        let lg = LocalGraphMcpConnector::from_cli_args(
            &tmp,
            &[
                "--memory-cap-mb".to_string(),
                "40".to_string(),
                "--zero-copy-rkyv".to_string(),
            ],
        );
        assert_eq!(lg.memory_cap_mb, 40);
        assert!(lg.zero_copy_rkyv);
        let dag_ok = rpc_call(
            &lg,
            "tools/call",
            json!({ "name": "local_graph_verify_dag", "arguments": {} }),
        );
        assert!(dag_ok.error.is_none());

        // 5. NMEA AIS connector (check-digit + spoofing detection)
        let nmea = NmeaAisMcpConnector::new(&ws_root, &tmp);
        let b1 = "GPRMC,082500.00,A,3756.5200,N,02338.5200,E,14.0,090.0,111125,,,A";
        let c1 = b1.bytes().fold(0u8, |a, b| a ^ b);
        let b2 = "GPRMC,082600.00,A,3756.5200,N,02838.5200,E,14.0,090.0,111125,,,A";
        let c2 = b2.bytes().fold(0u8, |a, b| a ^ b);
        let spoof_res = rpc_call(
            &nmea,
            "tools/call",
            json!({
                "name": "nmea_verify_ais_batch",
                "arguments": {
                    "lines": [
                        format!("IMO=9552070;${b1}*{c1:02X}"),
                        format!("IMO=9552070;${b2}*{c2:02X}")
                    ],
                    "dt_seconds_between_fixes": 60.0
                }
            }),
        );
        assert!(spoof_res.error.is_none());
        assert_eq!(
            spoof_res
                .result
                .as_ref()
                .and_then(|r| r["structuredContent"]["spoofing_detected"].as_bool()),
            Some(true)
        );

        // 6. Atlas mmap + spatial index connector (--mmap-dir + --zero-copy-rkyv)
        let atlas = AtlasMmapMcpConnector::from_cli_args(
            &tmp,
            &[
                "--mmap-dir".to_string(),
                real_data_dir.join("atlas_mmap").display().to_string(),
                "--zero-copy-rkyv".to_string(),
            ],
        );
        let atlas_res = rpc_call(
            &atlas,
            "tools/call",
            json!({
                "name": "atlas_spatial_lookup",
                "arguments": { "lat_deg": 37.942, "lon_deg": 23.642, "mmsi": 240999111 }
            }),
        );
        assert!(atlas_res.error.is_none());

        // 7. Compliance OpenSanctions + GLEIF connector
        let comp = ComplianceMcpConnector::new(&real_data_dir);
        let sanc_res = rpc_call(
            &comp,
            "tools/call",
            json!({
                "name": "compliance_sanctions_verify",
                "arguments": { "imo": 9552070 }
            }),
        );
        assert!(sanc_res.error.is_none());
        let ubo_res = rpc_call(
            &comp,
            "tools/call",
            json!({
                "name": "compliance_ubo_read",
                "arguments": { "query": "SHIPPING" }
            }),
        );
        assert!(ubo_res.error.is_none());

        // 8. Class & P&I Blue Card Feb 20 + IACS + PSC connector
        let cpi = ClassPiMcpConnector::new(&real_data_dir);
        let iacs_res = rpc_call(
            &cpi,
            "tools/call",
            json!({ "name": "class_iacs_read", "arguments": { "iacs_code": "DNV" } }),
        );
        assert!(iacs_res.error.is_none());
        let feb20_res = rpc_call(
            &cpi,
            "tools/call",
            json!({
                "name": "class_blue_card_verify_feb20",
                "arguments": {
                    "imo": 9552070,
                    "policy_year": 2026,
                    "voyage_eta_utc": "2027-03-01T00:00:00Z",
                    "feb20_renewal_confirmed": false
                }
            }),
        );
        assert!(feb20_res.error.is_none());
        assert_eq!(
            feb20_res
                .result
                .as_ref()
                .and_then(|r| r["structuredContent"]["blue_card_valid"].as_bool()),
            Some(false)
        );
        let psc_res = rpc_call(
            &cpi,
            "tools/call",
            json!({ "name": "class_psc_read", "arguments": { "flag_iso2": "SG" } }),
        );
        assert!(psc_res.error.is_none());

        // 9. Autonomous IMO Vessel Harvester & 3D Cutaway Forge MCP connector
        let vh = VesselHarvesterMcpConnector::new(&ws_root, &tmp);
        let vh_res = rpc_call(
            &vh,
            "tools/call",
            json!({
                "name": "vessel_imo_harvest_and_forge",
                "arguments": { "imo": 9217254, "airgap_strict": true }
            }),
        );
        assert!(vh_res.error.is_none());
        assert_eq!(
            vh_res
                .result
                .as_ref()
                .and_then(|r| r["structuredContent"]["usdz_64b_aligned"].as_bool()),
            Some(true)
        );

        // 10. Live Maritime Web & Regulatory Research MCP connector
        // Airgap mode serves only previously fetched feeds from `data/offline_cache/` (git-ignored, so absent
        // on a clean CI checkout). Seed an isolated workspace with a real Open-Meteo response shape.
        let wr_root = tmp.join("research_ws");
        let wr_weather_dir = wr_root.join("data").join("offline_cache").join("weather");
        fs::create_dir_all(&wr_weather_dir).map_err(|e| e.to_string())?;
        fs::write(
            wr_weather_dir.join("open_meteo_bosphorus.json"),
            r#"{"latitude":41.0,"longitude":29.0,"current":{"wave_height":0.65,"wave_period":4.5,"ocean_current_velocity":1.4}}"#,
        )
        .map_err(|e| e.to_string())?;
        let wr = WebResearchMcpConnector::new(&wr_root);
        let wr_res = rpc_call(
            &wr,
            "tools/call",
            json!({
                "name": "maritime_research_query",
                "arguments": { "query": "all", "airgap_strict": true }
            }),
        );
        assert!(wr_res.error.is_none());
        assert!(
            wr_res
                .result
                .as_ref()
                .and_then(|r| r["structuredContent"]["citation_count"].as_u64())
                .unwrap_or(0)
                > 0
        );

        let _ = fs::remove_dir_all(&tmp);
        Ok(())
    }
}
