//! `openai/codex`-Inspired Rust Sandbox & Event-Loop Execution Policy Guard.
//!
//! Hardens `caelus_daemon` and `caelus_tui` event loops against arbitrary shell execution,
//! path traversal (`..`), and unapproved external network/filesystem mutations.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SandboxMode {
    ReadOnly,
    WorkspaceWrite,
    ApprovedMutation,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum LoopActionRequest {
    ReadTelemetry {
        path_hint: String,
    },
    WriteCacheRing {
        target_rel_path: String,
    },
    SyncMeshPeer {
        peer_id: String,
        human_approved: bool,
    },
    ExecuteShell {
        command_line: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SandboxDecision {
    pub allowed: bool,
    pub mode: SandboxMode,
    pub reason: String,
}

/// Evaluates an event-loop or daemon operation fail-closed under Codex-style sandbox policy.
#[must_use]
pub fn evaluate_event_loop_action(mode: SandboxMode, req: &LoopActionRequest) -> SandboxDecision {
    match req {
        LoopActionRequest::ReadTelemetry { path_hint } => {
            if has_path_traversal(path_hint) {
                return SandboxDecision {
                    allowed: false,
                    mode,
                    reason: "blocked path traversal in read request".to_string(),
                };
            }
            SandboxDecision {
                allowed: true,
                mode,
                reason: "telemetry read permitted".to_string(),
            }
        }
        LoopActionRequest::WriteCacheRing { target_rel_path } => {
            if has_path_traversal(target_rel_path) {
                return SandboxDecision {
                    allowed: false,
                    mode,
                    reason: "blocked path traversal in cache write".to_string(),
                };
            }
            if mode == SandboxMode::ReadOnly {
                return SandboxDecision {
                    allowed: false,
                    mode,
                    reason: "write denied in ReadOnly sandbox mode".to_string(),
                };
            }
            SandboxDecision {
                allowed: true,
                mode,
                reason: "workspace cache ring write permitted".to_string(),
            }
        }
        LoopActionRequest::SyncMeshPeer { human_approved, .. } => {
            if !*human_approved && mode != SandboxMode::ApprovedMutation {
                return SandboxDecision {
                    allowed: false,
                    mode,
                    reason: "mesh broadcast blocked without approval".to_string(),
                };
            }
            SandboxDecision {
                allowed: true,
                mode,
                reason: "approved peer mesh sync permitted".to_string(),
            }
        }
        LoopActionRequest::ExecuteShell { .. } => SandboxDecision {
            allowed: false,
            mode,
            reason: "arbitrary shell execution forbidden in hardened loop".to_string(),
        },
    }
}

fn has_path_traversal(path: &str) -> bool {
    path.contains("..") || path.contains('\0')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sandbox_blocks_shell_escapes_and_path_traversal() {
        let traversal = evaluate_event_loop_action(
            SandboxMode::WorkspaceWrite,
            &LoopActionRequest::WriteCacheRing {
                target_rel_path: "../../etc/passwd".to_string(),
            },
        );
        assert!(!traversal.allowed);

        let shell = evaluate_event_loop_action(
            SandboxMode::ApprovedMutation,
            &LoopActionRequest::ExecuteShell {
                command_line: "cmd /c dir".to_string(),
            },
        );
        assert!(!shell.allowed);

        let valid = evaluate_event_loop_action(
            SandboxMode::WorkspaceWrite,
            &LoopActionRequest::WriteCacheRing {
                target_rel_path: "data/offline_cache/ring.rkyv".to_string(),
            },
        );
        assert!(valid.allowed);
    }
}
