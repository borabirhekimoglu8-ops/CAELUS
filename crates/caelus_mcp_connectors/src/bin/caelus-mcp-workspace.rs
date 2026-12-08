#![deny(unsafe_code)]
#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]

use caelus_mcp_connectors::{
    resolve_workspace_and_data_dirs, run_mcp_connector_process, WorkspaceLocalMcpConnector,
};
use std::process::ExitCode;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let (_ws_root, data_dir) = resolve_workspace_and_data_dirs();
    let connector = WorkspaceLocalMcpConnector::new(&data_dir);
    match run_mcp_connector_process(&connector, &args) {
        Ok(()) => ExitCode::SUCCESS,
        Err(err) => {
            eprintln!("caelus-mcp-workspace fatal error: {err}");
            ExitCode::FAILURE
        }
    }
}
