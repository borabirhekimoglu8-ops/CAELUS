#![forbid(unsafe_code)]

//! CAELUS OS MCP Bridge (`rmcp`), One-Way Glass Wall `Z3` Mutation Gate,
//! `dev-mcp` Runtime Isolation, and `Proof-to-Prose` + `DNV/EMSA` Handover Generator.

pub mod audit_log;
pub mod connectors;
pub mod handover;
pub mod lazy_wasm_skills;
pub mod sandbox_policy;
pub mod tactical_mesh_dtn;
pub mod z3_gate;

pub use audit_log::{AuditEntry, Blake3AuditLog};
pub use connectors::{
    build_rmcp_tool_catalog, default_dev_mcp_path, default_mcp_connectors_path,
    dispatch_guarded_mcp_call, execute_mcp_stdio_jsonrpc, execute_mcp_tcp_jsonrpc,
    load_dev_connector_ids, load_production_connectors, spawn_local_mcp_tcp_server,
    GuardedMcpEnvelope, JsonRpcRequest, JsonRpcResponse, LocalMcpTcpServer, McpConnectorSpec,
    SlideConfirmApproval, TransportKind,
};
pub use handover::{
    build_dnv_emsa_audit_bundle, generate_proof_to_prose_60s, DnvEmsaAuditBundle,
    ShiftHandoverBrief,
};
pub use lazy_wasm_skills::{
    discover_skills_in_dir, filter_telemetry_in_wasmtime, parse_skill_markdown, AgentSkillPackage,
    LazyMcpToolRegistry, LazyMcpToolStub, TelemetryRecordInput, WasmFilterOutcome,
};
pub use sandbox_policy::{
    evaluate_event_loop_action, LoopActionRequest, SandboxDecision, SandboxMode,
};
pub use tactical_mesh_dtn::{
    decode_lattice_track_proto, encode_lattice_track_proto, iroh_p2p_exchange_dtn_bundle_local,
    step_gps_denied_dead_reckoning, DeadReckoningState, DtnBundleV7, DtnStoreAndForwardQueue,
    LatticeEntityTrack,
};
pub use z3_gate::{
    default_z3_policy_path, evaluate_mutation_gate, verify_z3_smt2_policy_text, Z3GateVerdict,
};
