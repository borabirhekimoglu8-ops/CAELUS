#![forbid(unsafe_code)]
#![deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

//! Standalone Zero-Internet `stdio` Model Context Protocol (MCP `2025-03-26`) Server
//! for `caelus-mcp-nvidia-spark-core` & `caelus-mcp-fleet-forge`.

use caelus_mcp_fleet::{execute_fleet_mcp_tool, mcp_fleet_tools_manifest};
use caelus_vault::device_keystore::{expose_master_secret_utf8, load_or_init_device_keystore};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::io::{self, BufRead, Write};
use std::path::{Path, PathBuf};

#[derive(Deserialize)]
struct RpcRequest {
    jsonrpc: String,
    #[serde(default)]
    id: Value,
    method: String,
    #[serde(default)]
    params: Value,
}

#[derive(Serialize)]
struct RpcResponse {
    jsonrpc: &'static str,
    id: Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<Value>,
}

fn handle_line(
    raw_line: &str,
    workspace_root: &Path,
    vault_dir: &Path,
    secret: &[u8],
) -> Option<RpcResponse> {
    let parsed: RpcRequest = match serde_json::from_str(raw_line) {
        Ok(r) => r,
        Err(e) => {
            return Some(RpcResponse {
                jsonrpc: "2.0",
                id: Value::Null,
                result: None,
                error: Some(json!({ "code": -32700, "message": format!("PARSE_ERR:{e}") })),
            });
        }
    };
    if parsed.jsonrpc != "2.0" {
        return Some(RpcResponse {
            jsonrpc: "2.0",
            id: parsed.id,
            result: None,
            error: Some(json!({ "code": -32600, "message": "INVALID_JSONRPC_VERSION" })),
        });
    }
    match parsed.method.as_str() {
        "notifications/initialized" => None,
        "initialize" => Some(RpcResponse {
            jsonrpc: "2.0",
            id: parsed.id,
            result: Some(json!({
                "protocolVersion": "2025-03-26",
                "serverInfo": {
                    "name": "caelus-mcp-nvidia-spark-core",
                    "version": "0.4.0"
                },
                "zeroInternet": true,
                "capabilities": { "tools": {} }
            })),
            error: None,
        }),
        "tools/list" => Some(RpcResponse {
            jsonrpc: "2.0",
            id: parsed.id,
            result: Some(mcp_fleet_tools_manifest()),
            error: None,
        }),
        "tools/call" => {
            let name = parsed
                .params
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or("");
            let args = parsed
                .params
                .get("arguments")
                .cloned()
                .unwrap_or_else(|| json!({}));
            match execute_fleet_mcp_tool(name, &args, workspace_root, vault_dir, secret) {
                Ok(payload) => Some(RpcResponse {
                    jsonrpc: "2.0",
                    id: parsed.id,
                    result: Some(json!({
                        "content": [{
                            "type": "text",
                            "text": serde_json::to_string(&payload).unwrap_or_default()
                        }],
                        "structuredContent": payload
                    })),
                    error: None,
                }),
                Err(err) => Some(RpcResponse {
                    jsonrpc: "2.0",
                    id: parsed.id,
                    result: None,
                    error: Some(json!({ "code": -32000, "message": err })),
                }),
            }
        }
        other => Some(RpcResponse {
            jsonrpc: "2.0",
            id: parsed.id,
            result: None,
            error: Some(json!({ "code": -32601, "message": format!("METHOD_NOT_FOUND:{other}") })),
        }),
    }
}

fn main() {
    let workspace_root = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let data_dir =
        PathBuf::from(std::env::var("CAELUS_DATA_DIR").unwrap_or_else(|_| "data".to_string()));
    let vault_dir = PathBuf::from(
        std::env::var("CAELUS_USER_VAULT_DIR")
            .unwrap_or_else(|_| data_dir.join("user_vault").to_string_lossy().into_owned()),
    );
    let keystore = match load_or_init_device_keystore(&data_dir) {
        Ok(ks) => ks,
        Err(e) => {
            eprintln!("CAELUS_MCP_KEYSTORE_FATAL: {e}");
            std::process::exit(1);
        }
    };
    let secret = expose_master_secret_utf8(&keystore);

    let stdin = io::stdin();
    let mut stdout = io::stdout();
    for line_res in stdin.lock().lines() {
        let Ok(line) = line_res else {
            break;
        };
        if line.trim().is_empty() {
            continue;
        }
        if let Some(resp) = handle_line(&line, &workspace_root, &vault_dir, secret.as_bytes()) {
            if let Ok(encoded) = serde_json::to_string(&resp) {
                let _ = writeln!(stdout, "{encoded}");
                let _ = stdout.flush();
            }
        }
    }
}
