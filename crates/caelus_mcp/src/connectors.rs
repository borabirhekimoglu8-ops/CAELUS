//! Universal 7-Connector `rmcp` Registry + `dev-mcp` End-User Runtime Isolation
//! + Axiom A-2 Stringified Integer Envelopes.

use crate::audit_log::Blake3AuditLog;
use crate::z3_gate::Z3GateVerdict;
use caelus_graph::xtdb_bitemporal::i64_str;
use rmcp::model::{object, Tool, ToolAnnotations};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::JoinHandle;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum TransportKind {
    Stdio,
    Tcp,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct McpConnectorSpec {
    pub id: String,
    pub transport: TransportKind,
    pub command: String,
    pub endpoint: String,
    pub scopes: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GuardedMcpEnvelope {
    #[serde(with = "i64_str")]
    pub request_seq: i64,
    pub connector_id: String,
    pub scope: String,
    pub mutation_requested: bool,
    pub gate_verdict: Z3GateVerdict,
    pub transport: TransportKind,
}

const DEFAULT_DEV_IDS: [&str; 3] = ["chrome-devtools-mcp", "playwright-mcp", "mcp-nixos"];

#[must_use]
pub fn default_mcp_connectors_path() -> PathBuf {
    PathBuf::from("mcp-connectors")
        .join("config")
        .join("mcp_connectors.toml")
}

#[must_use]
pub fn default_dev_mcp_path() -> PathBuf {
    PathBuf::from("mcp-connectors")
        .join("config")
        .join("dev_mcp.toml")
}

#[must_use]
pub fn embedded_production_connectors() -> Vec<McpConnectorSpec> {
    vec![
        McpConnectorSpec {
            id: "anytype-local-e2ee".to_string(),
            transport: TransportKind::Stdio,
            command: "caelus-mcp-anytype".to_string(),
            endpoint: String::new(),
            scopes: vec![
                "objects:read".to_string(),
                "dossiers:write_approved".to_string(),
            ],
        },
        McpConnectorSpec {
            id: "documenso-signing".to_string(),
            transport: TransportKind::Tcp,
            command: String::new(),
            endpoint: "127.0.0.1:9420".to_string(),
            scopes: vec![
                "contracts:prepare_envelope".to_string(),
                "signatures:glass_wall_approved".to_string(),
            ],
        },
        McpConnectorSpec {
            id: "github".to_string(),
            transport: TransportKind::Stdio,
            command: "caelus-mcp-github".to_string(),
            endpoint: String::new(),
            scopes: vec![
                "repo:read".to_string(),
                "pr:draft_only_until_approved".to_string(),
            ],
        },
        McpConnectorSpec {
            id: "google-workspace".to_string(),
            transport: TransportKind::Stdio,
            command: "caelus-mcp-workspace".to_string(),
            endpoint: String::new(),
            scopes: vec![
                "drive:read".to_string(),
                "keep:read_write_approved".to_string(),
                "gmail:draft_only".to_string(),
                "calendar:read".to_string(),
            ],
        },
        McpConnectorSpec {
            id: "vortex-oxigraph-xtdb".to_string(),
            transport: TransportKind::Stdio,
            command: "caelus-mcp-local-graph".to_string(),
            endpoint: String::new(),
            scopes: vec!["sparql:read".to_string(), "xtdb:branch_compare".to_string()],
        },
        McpConnectorSpec {
            id: "port-erp-tos".to_string(),
            transport: TransportKind::Tcp,
            command: String::new(),
            endpoint: "127.0.0.1:9410".to_string(),
            scopes: vec![
                "berth_slots:read".to_string(),
                "tariff_envelope:simulate".to_string(),
            ],
        },
        McpConnectorSpec {
            id: "nmea2000-ais-vhf".to_string(),
            transport: TransportKind::Stdio,
            command: "caelus-mcp-nmea".to_string(),
            endpoint: "127.0.0.1:10110".to_string(),
            scopes: vec!["nmea:read".to_string()],
        },
    ]
}

fn parse_toml_string(val: &str) -> String {
    val.trim().trim_matches('"').to_string()
}

fn parse_toml_array(val: &str) -> Vec<String> {
    let inner = val.trim().trim_start_matches('[').trim_end_matches(']');
    inner
        .split(',')
        .map(parse_toml_string)
        .filter(|s| !s.is_empty())
        .collect()
}

/// Parses `mcp_connectors.toml` without adding heavy TOML parser dependencies.
#[must_use]
pub fn load_production_connectors(path: Option<&Path>) -> Vec<McpConnectorSpec> {
    let target = path
        .map(Path::to_path_buf)
        .unwrap_or_else(default_mcp_connectors_path);
    let Ok(text) = fs::read_to_string(target) else {
        return embedded_production_connectors();
    };

    let mut out = Vec::new();
    let mut cur: Option<McpConnectorSpec> = None;

    for raw_line in text.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if line == "[[connector]]" {
            if let Some(prev) = cur.take() {
                if !prev.id.is_empty() {
                    out.push(prev);
                }
            }
            cur = Some(McpConnectorSpec {
                id: String::new(),
                transport: TransportKind::Stdio,
                command: String::new(),
                endpoint: String::new(),
                scopes: Vec::new(),
            });
            continue;
        }
        if line.starts_with('[') {
            if let Some(prev) = cur.take() {
                if !prev.id.is_empty() {
                    out.push(prev);
                }
            }
            continue;
        }
        if let (Some(ref mut item), Some((k, v))) = (&mut cur, line.split_once('=')) {
            let key = k.trim();
            match key {
                "id" => item.id = parse_toml_string(v),
                "transport" => {
                    item.transport = if parse_toml_string(v).eq_ignore_ascii_case("tcp") {
                        TransportKind::Tcp
                    } else {
                        TransportKind::Stdio
                    };
                }
                "command" => item.command = parse_toml_string(v),
                "endpoint" => item.endpoint = parse_toml_string(v),
                "scopes" => item.scopes = parse_toml_array(v),
                _ => {}
            }
        }
    }
    if let Some(last) = cur.take() {
        if !last.id.is_empty() {
            out.push(last);
        }
    }

    if out.is_empty() {
        embedded_production_connectors()
    } else {
        out
    }
}

/// Parses `dev_mcp.toml` connector IDs so runtime always isolates and blocks them.
#[must_use]
pub fn load_dev_connector_ids(path: Option<&Path>) -> Vec<String> {
    let target = path
        .map(Path::to_path_buf)
        .unwrap_or_else(default_dev_mcp_path);
    let Ok(text) = fs::read_to_string(target) else {
        return DEFAULT_DEV_IDS.iter().map(|s| (*s).to_string()).collect();
    };
    let mut ids = Vec::new();
    let mut in_dev = false;
    for raw_line in text.lines() {
        let line = raw_line.trim();
        if line == "[[dev_connector]]" {
            in_dev = true;
            continue;
        }
        if in_dev {
            if let Some((k, v)) = line.split_once('=') {
                if k.trim() == "id" {
                    ids.push(parse_toml_string(v));
                }
            }
        }
    }
    if ids.is_empty() {
        DEFAULT_DEV_IDS.iter().map(|s| (*s).to_string()).collect()
    } else {
        ids
    }
}

/// Constructs `rmcp::model::Tool` definitions for all production connectors.
#[must_use]
pub fn build_rmcp_tool_catalog(specs: &[McpConnectorSpec]) -> Vec<Tool> {
    specs
        .iter()
        .map(|spec| {
            let schema = Arc::new(object(serde_json::json!({
                "type": "object",
                "properties": {
                    "scope": { "type": "string" },
                    "requestSeq": { "type": "string" }
                },
                "required": ["scope", "requestSeq"]
            })));
            let read_only = !spec
                .scopes
                .iter()
                .any(|s| s.contains("write") || s.contains("sign"));
            let desc = format!(
                "CAELUS MCP bridge '{}' ({:?}), scopes: [{}]",
                spec.id,
                spec.transport,
                spec.scopes.join(", ")
            );
            Tool::new(spec.id.clone(), desc, schema).with_annotations(
                ToolAnnotations::new()
                    .read_only(read_only)
                    .destructive(!read_only),
            )
        })
        .collect()
}

/// Returns `true` when an MCP scope performs a state mutation requiring Z3 + Shisa Kanko.
#[must_use]
pub fn scope_requires_mutation(scope: &str) -> bool {
    let s = scope.to_ascii_lowercase();
    s.contains("write")
        || s.contains("sign")
        || s.contains("draft")
        || s.contains("commit")
        || s.contains("mutate")
}

/// Dispatches an end-user MCP request while blocking `dev-mcp` connectors and unapproved mutations.
pub fn dispatch_guarded_mcp_call(
    connector_id: &str,
    scope: &str,
    request_seq: i64,
    gate: Z3GateVerdict,
) -> Result<GuardedMcpEnvelope, String> {
    let dev_ids = load_dev_connector_ids(None);
    if dev_ids.iter().any(|id| id == connector_id) || DEFAULT_DEV_IDS.contains(&connector_id) {
        return Err(format!("DEV_MCP_RUNTIME_FORBIDDEN: {connector_id}"));
    }

    let specs = load_production_connectors(None);
    let Some(spec) = specs.into_iter().find(|c| c.id == connector_id) else {
        return Err(format!("UNKNOWN_CONNECTOR: {connector_id}"));
    };

    let mutation = scope_requires_mutation(scope);
    if mutation && (!gate.mutation_requested || !gate.allowed) {
        return Err(format!("Z3_GATE_DENIED: {}", gate.reason_code));
    }
    if !gate.allowed {
        return Err(format!("Z3_GATE_DENIED: {}", gate.reason_code));
    }

    Ok(GuardedMcpEnvelope {
        request_seq,
        connector_id: spec.id,
        scope: scope.to_string(),
        mutation_requested: mutation,
        gate_verdict: gate,
        transport: spec.transport,
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct SlideConfirmApproval {
    /// Interactive slide-to-confirm progress (`0..=1000` permille; `1000` = confirmed).
    pub slide_permille: u16,
    /// `true` once operator verified the 3 WHO questions + Pre-Mortem note.
    pub who_three_checked: bool,
    /// When `true`, external writes are suppressed cleanly inside Silent Rehearsal mode.
    pub rehearsal_mode: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct JsonRpcRequest {
    pub jsonrpc: String,
    pub id: String,
    pub method: String,
    pub params: serde_json::Value,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct JsonRpcResponse {
    pub jsonrpc: String,
    pub id: String,
    pub result: Option<serde_json::Value>,
    pub error: Option<serde_json::Value>,
}

enum GateDecision {
    Execute(McpConnectorSpec, bool),
    RehearsalSimulated,
}

fn current_unix_s() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(1_794_700_000, |d| d.as_secs())
}

fn validate_and_gate_mcp_call(
    connector_id: &str,
    scope: &str,
    gate: &Z3GateVerdict,
    approval: SlideConfirmApproval,
    audit: &mut Blake3AuditLog,
) -> Result<GateDecision, String> {
    let now = current_unix_s();
    let mutation = scope_requires_mutation(scope);
    let dev_ids = load_dev_connector_ids(None);
    if dev_ids.iter().any(|id| id == connector_id) || DEFAULT_DEV_IDS.contains(&connector_id) {
        let reason = format!("DEV_MCP_RUNTIME_FORBIDDEN: {connector_id}");
        audit.append(
            now,
            connector_id,
            scope,
            mutation,
            approval.rehearsal_mode,
            false,
            &reason,
        );
        return Err(reason);
    }

    let specs = load_production_connectors(None);
    let Some(spec) = specs.into_iter().find(|c| c.id == connector_id) else {
        let reason = format!("UNKNOWN_CONNECTOR: {connector_id}");
        audit.append(
            now,
            connector_id,
            scope,
            mutation,
            approval.rehearsal_mode,
            false,
            &reason,
        );
        return Err(reason);
    };

    if mutation && approval.rehearsal_mode {
        audit.append(
            now,
            connector_id,
            scope,
            true,
            true,
            true,
            "REHEARSAL_SIMULATED",
        );
        return Ok(GateDecision::RehearsalSimulated);
    }

    if mutation
        && (!gate.allowed
            || !gate.mutation_requested
            || approval.slide_permille < 1000
            || !approval.who_three_checked)
    {
        let reason = format!(
            "GATE_AND_SLIDE_CONFIRM_REQUIRED: slide={}/1000 who={} z3={}",
            approval.slide_permille, approval.who_three_checked, gate.reason_code
        );
        audit.append(now, connector_id, scope, true, false, false, &reason);
        return Err(reason);
    }

    if !gate.allowed {
        let reason = format!("Z3_GATE_DENIED: {}", gate.reason_code);
        audit.append(now, connector_id, scope, mutation, false, false, &reason);
        return Err(reason);
    }

    Ok(GateDecision::Execute(spec, mutation))
}

pub struct LocalMcpTcpServer {
    stop_flag: Arc<AtomicBool>,
    join_handle: Option<JoinHandle<()>>,
}

impl LocalMcpTcpServer {
    pub fn stop(mut self) {
        self.stop_internal();
    }

    fn stop_internal(&mut self) {
        self.stop_flag.store(true, Ordering::SeqCst);
        if let Some(handle) = self.join_handle.take() {
            let _ = handle.join();
        }
    }
}

impl Drop for LocalMcpTcpServer {
    fn drop(&mut self) {
        self.stop_internal();
    }
}

/// Spawns a local loopback TCP JSON-RPC 2.0 MCP endpoint for `port-erp-tos`, `documenso-signing`,
/// and `nmea2000-ais-vhf` requests.
pub fn spawn_local_mcp_tcp_server() -> Result<(SocketAddr, LocalMcpTcpServer), String> {
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| format!("bind tcp mcp: {e}"))?;
    let addr = listener
        .local_addr()
        .map_err(|e| format!("local_addr: {e}"))?;
    listener
        .set_nonblocking(true)
        .map_err(|e| format!("set_nonblocking: {e}"))?;

    let stop_flag = Arc::new(AtomicBool::new(false));
    let thread_stop = Arc::clone(&stop_flag);

    let join_handle = std::thread::Builder::new()
        .name("caelus-mcp-tcp".to_string())
        .spawn(move || {
            while !thread_stop.load(Ordering::SeqCst) {
                match listener.accept() {
                    Ok((mut stream, _)) => {
                        let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
                        let _ = stream.set_nonblocking(false);
                        let Ok(cloned) = stream.try_clone() else {
                            continue;
                        };
                        let mut reader = BufReader::new(cloned);
                        let mut line = String::new();
                        if reader.read_line(&mut line).is_ok() && !line.trim().is_empty() {
                            let resp = match serde_json::from_str::<JsonRpcRequest>(line.trim()) {
                                Ok(req) => JsonRpcResponse {
                                    jsonrpc: "2.0".to_string(),
                                    id: req.id,
                                    result: Some(serde_json::json!({
                                        "status": "executed",
                                        "method": req.method,
                                        "params": req.params,
                                        "transport": "tcp_jsonrpc_2_0"
                                    })),
                                    error: None,
                                },
                                Err(err) => JsonRpcResponse {
                                    jsonrpc: "2.0".to_string(),
                                    id: "0".to_string(),
                                    result: None,
                                    error: Some(serde_json::json!({ "code": -32700, "message": err.to_string() })),
                                },
                            };
                            if let Ok(mut json) = serde_json::to_string(&resp) {
                                json.push('\n');
                                let _ = stream.write_all(json.as_bytes());
                                let _ = stream.flush();
                            }
                        }
                    }
                    Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        std::thread::sleep(Duration::from_millis(8));
                    }
                    Err(_) => break,
                }
            }
        })
        .map_err(|e| format!("spawn tcp mcp thread: {e}"))?;

    Ok((
        addr,
        LocalMcpTcpServer {
            stop_flag,
            join_handle: Some(join_handle),
        },
    ))
}

/// Executes a real TCP newline-delimited JSON-RPC 2.0 MCP tool call strictly gated by Z3,
/// Slide-to-Confirm (`1000/1000`), WHO 3-check, and BLAKE3 hash-chained audit logging.
#[allow(clippy::too_many_arguments)]
pub fn execute_mcp_tcp_jsonrpc(
    addr: SocketAddr,
    connector_id: &str,
    scope: &str,
    params: serde_json::Value,
    request_seq: i64,
    gate: Z3GateVerdict,
    approval: SlideConfirmApproval,
    audit: &mut Blake3AuditLog,
) -> Result<JsonRpcResponse, String> {
    let decision = validate_and_gate_mcp_call(connector_id, scope, &gate, approval, audit)?;
    let (spec, mutation) = match decision {
        GateDecision::RehearsalSimulated => {
            return Ok(JsonRpcResponse {
                jsonrpc: "2.0".to_string(),
                id: request_seq.to_string(),
                result: Some(serde_json::json!({
                    "status": "rehearsal_simulated",
                    "connector": connector_id,
                    "scope": scope,
                    "external_dispatch": false
                })),
                error: None,
            });
        }
        GateDecision::Execute(spec, mutation) => (spec, mutation),
    };

    let req = JsonRpcRequest {
        jsonrpc: "2.0".to_string(),
        id: request_seq.to_string(),
        method: "tools/call".to_string(),
        params: serde_json::json!({
            "connector": spec.id,
            "scope": scope,
            "requestSeq": request_seq.to_string(),
            "payload": params
        }),
    };
    let mut wire = serde_json::to_string(&req).map_err(|e| format!("encode rpc: {e}"))?;
    wire.push('\n');

    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_millis(800))
        .map_err(|e| format!("tcp mcp connect {addr}: {e}"))?;
    let _ = stream.set_read_timeout(Some(Duration::from_millis(1200)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(1200)));
    stream
        .write_all(wire.as_bytes())
        .map_err(|e| format!("tcp mcp write: {e}"))?;
    stream.flush().map_err(|e| format!("tcp mcp flush: {e}"))?;

    let mut reader = BufReader::new(stream);
    let mut resp_line = String::new();
    reader
        .read_line(&mut resp_line)
        .map_err(|e| format!("tcp mcp read: {e}"))?;
    let resp: JsonRpcResponse = serde_json::from_str(resp_line.trim())
        .map_err(|e| format!("decode tcp rpc response: {e}"))?;

    audit.append(
        current_unix_s(),
        &spec.id,
        scope,
        mutation,
        false,
        resp.error.is_none(),
        if resp.error.is_none() {
            "TCP_JSONRPC_EXECUTED"
        } else {
            "TCP_JSONRPC_ERROR"
        },
    );
    Ok(resp)
}

/// Spawns a real child process over `Stdio::piped()` and exchanges newline-delimited JSON-RPC 2.0.
#[allow(clippy::too_many_arguments)]
pub fn execute_mcp_stdio_jsonrpc(
    program: &str,
    args: &[&str],
    connector_id: &str,
    scope: &str,
    params: serde_json::Value,
    request_seq: i64,
    gate: Z3GateVerdict,
    approval: SlideConfirmApproval,
    audit: &mut Blake3AuditLog,
) -> Result<JsonRpcResponse, String> {
    let decision = validate_and_gate_mcp_call(connector_id, scope, &gate, approval, audit)?;
    let (spec, mutation) = match decision {
        GateDecision::RehearsalSimulated => {
            return Ok(JsonRpcResponse {
                jsonrpc: "2.0".to_string(),
                id: request_seq.to_string(),
                result: Some(serde_json::json!({
                    "status": "rehearsal_simulated",
                    "connector": connector_id,
                    "scope": scope,
                    "external_dispatch": false
                })),
                error: None,
            });
        }
        GateDecision::Execute(spec, mutation) => (spec, mutation),
    };

    let req = JsonRpcRequest {
        jsonrpc: "2.0".to_string(),
        id: request_seq.to_string(),
        method: "tools/call".to_string(),
        params: serde_json::json!({
            "connector": spec.id,
            "scope": scope,
            "requestSeq": request_seq.to_string(),
            "payload": params
        }),
    };
    let mut wire = serde_json::to_string(&req).map_err(|e| format!("encode rpc: {e}"))?;
    wire.push('\n');

    let mut child = Command::new(program)
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("spawn stdio mcp '{}': {e}", program))?;

    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(wire.as_bytes());
        let _ = stdin.flush();
    }

    let output = child
        .wait_with_output()
        .map_err(|e| format!("wait stdio mcp: {e}"))?;
    let stdout_str = String::from_utf8_lossy(&output.stdout);
    let first_line = stdout_str
        .lines()
        .find(|l| !l.trim().is_empty())
        .ok_or_else(|| format!("empty stdio mcp response (exit={})", output.status))?;

    let resp: JsonRpcResponse = serde_json::from_str(first_line.trim())
        .map_err(|e| format!("decode stdio rpc response '{}': {e}", first_line.trim()))?;

    audit.append(
        current_unix_s(),
        &spec.id,
        scope,
        mutation,
        false,
        resp.error.is_none(),
        if resp.error.is_none() {
            "STDIO_JSONRPC_EXECUTED"
        } else {
            "STDIO_JSONRPC_ERROR"
        },
    );
    Ok(resp)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::z3_gate::evaluate_mutation_gate;
    use caelus_core::i18n_seven::GlassWallStage;

    #[test]
    fn loads_all_7_production_connectors_and_isolates_dev_mcp() {
        let root_cfg = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("mcp-connectors")
            .join("config")
            .join("mcp_connectors.toml");
        let root_dev = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("mcp-connectors")
            .join("config")
            .join("dev_mcp.toml");

        let specs = load_production_connectors(Some(&root_cfg));
        assert_eq!(specs.len(), 7, "Expected all 7 production MCP connectors");

        let tools = build_rmcp_tool_catalog(&specs);
        assert_eq!(tools.len(), 7);

        let dev_ids = load_dev_connector_ids(Some(&root_dev));
        assert_eq!(dev_ids.len(), 3);

        let ro_gate = evaluate_mutation_gate(
            false,
            GlassWallStage::PersonalWorkspace,
            false,
            false,
            false,
        );
        for dev_id in &dev_ids {
            let err = dispatch_guarded_mcp_call(dev_id, "read", 1, ro_gate.clone())
                .expect_err("dev-mcp must be rejected in runtime");
            assert!(err.starts_with("DEV_MCP_RUNTIME_FORBIDDEN"));
        }

        let read_env =
            dispatch_guarded_mcp_call("port-erp-tos", "berth_slots:read", 42, ro_gate.clone())
                .expect("read-only TOS allowed");
        let json = serde_json::to_string(&read_env).expect("json");
        assert!(
            json.contains("\"request_seq\":\"42\""),
            "Axiom A-2 stringified i64"
        );

        // Mutation blocked under PersonalWorkspace, allowed under signed FieldMission
        assert!(dispatch_guarded_mcp_call(
            "documenso-signing",
            "signatures:glass_wall_approved",
            9,
            ro_gate
        )
        .is_err());

        let approved_gate =
            evaluate_mutation_gate(true, GlassWallStage::FieldMission, true, false, false);
        let ok_env = dispatch_guarded_mcp_call(
            "documenso-signing",
            "signatures:glass_wall_approved",
            10,
            approved_gate,
        )
        .expect("signed FieldMission mutation allowed");
        assert!(ok_env.mutation_requested);
    }

    #[test]
    fn tcp_jsonrpc_enforces_slide_confirm_who_rehearsal_and_blake3_audit() {
        let (addr, server) = spawn_local_mcp_tcp_server().expect("spawn local tcp mcp");
        let mut audit = crate::Blake3AuditLog::new();
        let ro_gate = evaluate_mutation_gate(
            false,
            GlassWallStage::PersonalWorkspace,
            false,
            false,
            false,
        );
        let approved_gate =
            evaluate_mutation_gate(true, GlassWallStage::FieldMission, true, false, false);

        // 1. Read-only lookup works without slide confirm or WHO checklist.
        let ro = execute_mcp_tcp_jsonrpc(
            addr,
            "port-erp-tos",
            "berth:read",
            serde_json::json!({"port": "TRAMB", "terminal": "Pier B"}),
            1,
            ro_gate.clone(),
            SlideConfirmApproval {
                slide_permille: 0,
                who_three_checked: false,
                rehearsal_mode: false,
            },
            &mut audit,
        )
        .expect("read-only tcp jsonrpc succeeds");
        assert!(ro.error.is_none());
        assert!(ro.result.is_some());

        // 2. Partial slide or unchecked WHO blocks external signing mutation.
        let blocked_slide = execute_mcp_tcp_jsonrpc(
            addr,
            "documenso-signing",
            "signatures:glass_wall_approved",
            serde_json::json!({"doc_id": "BL-2026-01"}),
            2,
            approved_gate.clone(),
            SlideConfirmApproval {
                slide_permille: 500,
                who_three_checked: true,
                rehearsal_mode: false,
            },
            &mut audit,
        );
        assert!(blocked_slide.is_err());

        let blocked_who = execute_mcp_tcp_jsonrpc(
            addr,
            "documenso-signing",
            "signatures:glass_wall_approved",
            serde_json::json!({"doc_id": "BL-2026-01"}),
            3,
            approved_gate.clone(),
            SlideConfirmApproval {
                slide_permille: 1000,
                who_three_checked: false,
                rehearsal_mode: false,
            },
            &mut audit,
        );
        assert!(blocked_who.is_err());

        // 3. Rehearsal mode simulates without firing external mutation.
        let rehearsal = execute_mcp_tcp_jsonrpc(
            addr,
            "documenso-signing",
            "signatures:glass_wall_approved",
            serde_json::json!({"doc_id": "BL-2026-01"}),
            4,
            approved_gate.clone(),
            SlideConfirmApproval {
                slide_permille: 0,
                who_three_checked: false,
                rehearsal_mode: true,
            },
            &mut audit,
        )
        .expect("rehearsal mode succeeds locally");
        assert_eq!(
            rehearsal
                .result
                .as_ref()
                .and_then(|v| v.get("status"))
                .and_then(|v| v.as_str()),
            Some("rehearsal_simulated")
        );

        // 4. Full slide=1000 + WHO=true + FieldMission + Z3 passes & hits real TCP JSON-RPC 2.0.
        let executed = execute_mcp_tcp_jsonrpc(
            addr,
            "documenso-signing",
            "signatures:glass_wall_approved",
            serde_json::json!({"doc_id": "BL-2026-01"}),
            5,
            approved_gate,
            SlideConfirmApproval {
                slide_permille: 1000,
                who_three_checked: true,
                rehearsal_mode: false,
            },
            &mut audit,
        )
        .expect("full approved mutation executes real TCP JSON-RPC");
        assert!(executed.error.is_none());
        assert_eq!(
            executed
                .result
                .as_ref()
                .and_then(|v| v.get("transport"))
                .and_then(|v| v.as_str()),
            Some("tcp_jsonrpc_2_0")
        );
        assert!(audit.verify_chain());

        let audit_path =
            std::env::temp_dir().join(format!("caelus_mcp_tcp_audit_{}.jsonl", std::process::id()));
        audit.save_jsonl(&audit_path).expect("save audit");
        let loaded = crate::Blake3AuditLog::load_jsonl(&audit_path).expect("load audit");
        assert!(loaded.verify_chain());
        let _ = std::fs::remove_file(&audit_path);

        server.stop();
    }

    #[test]
    fn stdio_jsonrpc_pipes_real_child_process_and_logs_to_blake3_audit() {
        let mut audit = crate::Blake3AuditLog::new();
        let approved_gate =
            evaluate_mutation_gate(true, GlassWallStage::FieldMission, true, false, false);

        let payload =
            r#"{"jsonrpc":"2.0","id":"77","result":{"ok":true,"connector":"anytype-local-e2ee"}}"#;
        let mock_file =
            std::env::temp_dir().join(format!("caelus_mcp_stdio_mock_{}.json", std::process::id()));
        std::fs::write(&mock_file, format!("{payload}\n")).expect("write mock json");
        let mock_arg = mock_file.to_string_lossy().to_string();
        #[cfg(windows)]
        let (program, args): (&str, Vec<&str>) = ("cmd", vec!["/C", "type", mock_arg.as_str()]);
        #[cfg(not(windows))]
        let (program, args): (&str, Vec<&str>) = ("cat", vec![mock_arg.as_str()]);

        let resp = execute_mcp_stdio_jsonrpc(
            program,
            &args,
            "anytype-local-e2ee",
            "dossiers:write_approved",
            serde_json::json!({"vessel": "MV CAELUS"}),
            12,
            approved_gate,
            SlideConfirmApproval {
                slide_permille: 1000,
                who_three_checked: true,
                rehearsal_mode: false,
            },
            &mut audit,
        )
        .expect("stdio jsonrpc child process executes cleanly");

        let _ = std::fs::remove_file(&mock_file);

        assert!(resp.error.is_none());
        assert_eq!(
            resp.result
                .as_ref()
                .and_then(|v| v.get("connector"))
                .and_then(|v| v.as_str()),
            Some("anytype-local-e2ee")
        );
        assert!(audit.verify_chain());
    }
}
