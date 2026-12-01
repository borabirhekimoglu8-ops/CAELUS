//! CAELUS Model Context Protocol (MCP) JSON-RPC 2.0 Router.

use crate::db::WorldDb;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Debug, Deserialize)]
pub struct McpRequest {
    pub jsonrpc: String,
    pub id: Value,
    pub method: String,
    #[serde(default)]
    pub params: Value,
}

#[derive(Debug, Serialize)]
pub struct McpResponse {
    pub jsonrpc: &'static str,
    pub id: Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<Value>,
}

pub fn handle_mcp_rpc(req: McpRequest, db: &WorldDb, airgap_strict: bool) -> McpResponse {
    if req.jsonrpc != "2.0" {
        return McpResponse {
            jsonrpc: "2.0",
            id: req.id,
            result: None,
            error: Some(
                json!({ "code": -32600, "message": "Invalid JSON-RPC version; expected 2.0" }),
            ),
        };
    }

    match req.method.as_str() {
        "initialize" => McpResponse {
            jsonrpc: "2.0",
            id: req.id,
            result: Some(json!({
                "protocolVersion": "2024-11-05",
                "serverInfo": { "name": "caelus_mcp", "version": "0.4.0" },
                "capabilities": { "tools": {} }
            })),
            error: None,
        },
        "tools/list" => McpResponse {
            jsonrpc: "2.0",
            id: req.id,
            result: Some(json!({
                "tools": [
                    {
                        "name": "vault_hybrid_search",
                        "description": "Search CAELUS single-spine SQLite FTS5/provenance vault with strict priority ordering."
                    },
                    {
                        "name": "daemon_airgap_status",
                        "description": "Inspect fail-closed air-gap state and total verified record count."
                    },
                    {
                        "name": "zero_fake_auditor",
                        "description": "Verify whether a record payload carries valid SHA-256 provenance and non-zero TTL."
                    }
                ]
            })),
            error: None,
        },
        "tools/call" => {
            let tool_name = req
                .params
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let args = req
                .params
                .get("arguments")
                .cloned()
                .unwrap_or_else(|| json!({}));

            match tool_name {
                "vault_hybrid_search" => {
                    let q = args.get("query").and_then(|v| v.as_str()).unwrap_or("");
                    let limit = args.get("limit").and_then(|v| v.as_u64()).unwrap_or(20) as usize;
                    match db.fts_search(q, limit.min(100)) {
                        Ok(hits) => McpResponse {
                            jsonrpc: "2.0",
                            id: req.id,
                            result: Some(json!({ "hits": hits, "count": hits.len() })),
                            error: None,
                        },
                        Err(e) => McpResponse {
                            jsonrpc: "2.0",
                            id: req.id,
                            result: None,
                            error: Some(json!({ "code": -32000, "message": e })),
                        },
                    }
                }
                "daemon_airgap_status" => McpResponse {
                    jsonrpc: "2.0",
                    id: req.id,
                    result: Some(json!({
                        "airgap_strict": airgap_strict,
                        "verified_records": db.record_count()
                    })),
                    error: None,
                },
                "zero_fake_auditor" => {
                    let sha = args
                        .get("sha256_hex")
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    let ttl = args
                        .get("ttl_seconds")
                        .and_then(|v| v.as_i64())
                        .unwrap_or(0);
                    let valid =
                        sha.len() == 64 && sha.chars().all(|c| c.is_ascii_hexdigit()) && ttl > 0;
                    McpResponse {
                        jsonrpc: "2.0",
                        id: req.id,
                        result: Some(
                            json!({ "compliant": valid, "sha256_len": sha.len(), "ttl_seconds": ttl }),
                        ),
                        error: None,
                    }
                }
                _ => McpResponse {
                    jsonrpc: "2.0",
                    id: req.id,
                    result: None,
                    error: Some(
                        json!({ "code": -32601, "message": format!("Unknown MCP tool: {}", tool_name) }),
                    ),
                },
            }
        }
        _ => McpResponse {
            jsonrpc: "2.0",
            id: req.id,
            result: None,
            error: Some(
                json!({ "code": -32601, "message": format!("Method not found: {}", req.method) }),
            ),
        },
    }
}
