//! CAELUS Model Context Protocol (MCP) JSON-RPC 2.0 Router (`mcp/mcp_config.json`).

use crate::carbon_gates::evaluate_memory_gate;
use crate::db::WorldDb;
use crate::wasm_host::WasmCollectorRuntime;
use caelus_hybrid_db::HybridMaritimeKernel;
use caelus_vault::fleet_vault::EmptyStartFleetVault;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::Path;
use std::sync::Mutex;

pub const MCP_CONFIG_JSON: &str = include_str!("../../../mcp/mcp_config.json");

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

pub fn handle_mcp_rpc(
    req: McpRequest,
    db: &WorldDb,
    hybrid: &Mutex<HybridMaritimeKernel>,
    fleet_vault: &Mutex<EmptyStartFleetVault>,
    wasm: &WasmCollectorRuntime,
    vault_secret: &[u8],
) -> McpResponse {
    let airgap_strict = wasm.is_airgap_strict();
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
                "capabilities": { "tools": {} },
                "offlinePolicy": serde_json::from_str::<Value>(MCP_CONFIG_JSON)
                    .ok()
                    .and_then(|v| v.get("offline_policy").cloned())
                    .unwrap_or_else(|| json!({"allow_external_network_mcp": false}))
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
                        "description": "Inspect fail-closed air-gap state, Merkle root, memory budget, and verified record count."
                    },
                    {
                        "name": "zero_fake_auditor",
                        "description": "Verify whether a record payload carries valid SHA-256 provenance and non-zero TTL."
                    },
                    {
                        "name": "kuzu_port_hierarchy_matrix",
                        "description": "Query strict acyclic Kuzu Port Hierarchy DAG (Country -> PortAuthority -> CoastalFacility -> BerthPier)."
                    },
                    {
                        "name": "wasm_sandbox_check",
                        "description": "Verify collector WASM sandbox fuel/memory limits or inspect a staged component binary."
                    },
                    {
                        "name": "forge_vessel_glb_and_usd",
                        "description": "Adaptive CPU/TensorRT Photo-to-GLB + NVIDIA OpenUSD (.usda/.usdc) vessel forge (<1s CPU, <150ms TensorRT)."
                    },
                    {
                        "name": "verify_ada_spark_safety_gate",
                        "description": "Invokes formally proven Ada SPARK C-ABI micro-kernel (GNATprove Silver/Gold) for Berth UKC, COLREGs Rule 19 & IMO."
                    },
                    {
                        "name": "run_spark_rapids_ais_batch",
                        "description": "Triggers offline Apache Spark (+ optional NVIDIA RAPIDS GPU) Parquet aggregation for multi-season AIS/manifest data."
                    },
                    {
                        "name": "audit_and_purge_legacy_mocks",
                        "description": "Scans workspace for hardcoded demo fleets, static ship coordinates, primitive box meshes, and >50MB junk artifacts."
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
                    let q = args.get("query").and_then(|v| v.as_str());
                    let module = args.get("module").and_then(|v| v.as_str());
                    let limit = args.get("limit").and_then(|v| v.as_u64()).unwrap_or(20) as usize;
                    match db.fts_search_scoped(q, module, limit.min(100)) {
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
                "daemon_airgap_status" => {
                    let merkle_root = hybrid
                        .lock()
                        .ok()
                        .map(|k| k.merkle.summary().root_sha256)
                        .unwrap_or_default();
                    let mem = evaluate_memory_gate().ok();
                    McpResponse {
                        jsonrpc: "2.0",
                        id: req.id,
                        result: Some(json!({
                            "airgap_strict": airgap_strict,
                            "verified_records": db.record_count(),
                            "merkle_root_sha256": merkle_root,
                            "memory_gate": mem
                        })),
                        error: None,
                    }
                }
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
                "kuzu_port_hierarchy_matrix" => {
                    let country = args.get("country_iso2").and_then(|v| v.as_str());
                    let locode = args.get("un_locode").and_then(|v| v.as_str());
                    let min_draft = args
                        .get("min_draft_m")
                        .and_then(|v| v.as_f64())
                        .map(|d| d as f32);
                    match hybrid.lock() {
                        Ok(guard) => {
                            let rows = caelus_assistant::query_port_facility_matrix(
                                &guard, country, locode, min_draft,
                            );
                            McpResponse {
                                jsonrpc: "2.0",
                                id: req.id,
                                result: Some(json!({ "rows": rows, "count": rows.len() })),
                                error: None,
                            }
                        }
                        Err(_) => McpResponse {
                            jsonrpc: "2.0",
                            id: req.id,
                            result: None,
                            error: Some(
                                json!({ "code": -32000, "message": "hybrid mutex poisoned" }),
                            ),
                        },
                    }
                }
                "wasm_sandbox_check" => {
                    if let Some(wasm_path) = args.get("wasm_path").and_then(|v| v.as_str()) {
                        match wasm.verify_component_binary(Path::new(wasm_path)) {
                            Ok(sz) => McpResponse {
                                jsonrpc: "2.0",
                                id: req.id,
                                result: Some(json!({ "verified": true, "size_bytes": sz })),
                                error: None,
                            },
                            Err(e) => McpResponse {
                                jsonrpc: "2.0",
                                id: req.id,
                                result: None,
                                error: Some(json!({ "code": -32000, "message": e })),
                            },
                        }
                    } else {
                        let store_ok = wasm.create_bounded_store().is_ok();
                        McpResponse {
                            jsonrpc: "2.0",
                            id: req.id,
                            result: Some(json!({ "sandbox_store_ready": store_ok })),
                            error: None,
                        }
                    }
                }
                other @ ("forge_vessel_glb_and_usd"
                | "forge_vessel_glb"
                | "verify_ada_spark_safety_gate"
                | "validate_imo_and_berth_envelope"
                | "validate_imo_and_ukc"
                | "upsert_company_profile"
                | "run_spark_rapids_ais_batch"
                | "audit_and_purge_legacy_mocks"
                | "audit_legacy_mocks") => {
                    let root =
                        std::env::current_dir().unwrap_or_else(|_| Path::new(".").to_path_buf());
                    let Ok(fv_guard) = fleet_vault.lock() else {
                        return McpResponse {
                            jsonrpc: "2.0",
                            id: req.id,
                            result: None,
                            error: Some(
                                json!({ "code": -32000, "message": "fleet_vault mutex poisoned" }),
                            ),
                        };
                    };
                    let vault_dir = fv_guard.root_dir().to_path_buf();
                    match caelus_mcp_fleet::execute_fleet_mcp_tool_with_vault(
                        other,
                        &args,
                        &root,
                        &vault_dir,
                        vault_secret,
                        Some(&*fv_guard),
                    ) {
                        Ok(val) => McpResponse {
                            jsonrpc: "2.0",
                            id: req.id,
                            result: Some(val),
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
