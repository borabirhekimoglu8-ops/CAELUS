//! Implementation-to-Spec TLA+ Trace Validation Bridge (`00_MASTER_PROMPT_CARBON_FORMAL_RD.md` §1.3).
//!
//! Emits deterministic NDJSON execution traces (`target/dst_trace.ndjson`) from
//! [`caelus_core::state_machine::CaelusProtocolState`] and replays them directly through the
//! TLA+ `TLC` model checker (`verification/tla/CaelusFailClosedSyncTrace.tla`) using
//! `CommunityModules` (`Json` + `IOUtils!ndJsonDeserialize`).

use caelus_core::state_machine::{CaelusProtocolState, TlaProtocolAction};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TlaTraceValidationReport {
    pub trace_path: String,
    pub trace_states_emitted: usize,
    pub trace_sha256: String,
    pub tlc_invoked_live: bool,
    pub tlc_trace_accepted: bool,
    pub negative_tamper_rejected: bool,
    pub tlc_summary_line: String,
}

#[must_use]
pub fn workspace_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."))
}

fn discover_java_and_tla_jars() -> Option<(PathBuf, PathBuf, PathBuf)> {
    let home = std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .ok()?;
    let tc_root = PathBuf::from(home).join(".caelus-toolchains");
    let tla_jar = tc_root.join("tla").join("tla2tools.jar");
    let community_jar = tc_root.join("tla").join("CommunityModules-deps.jar");
    if !tla_jar.is_file() || !community_jar.is_file() {
        return None;
    }

    // Search portable JDK first, then system PATH
    let jdk_dir = tc_root.join("jdk");
    if let Ok(entries) = fs::read_dir(&jdk_dir) {
        for entry in entries.flatten() {
            let win_java = entry.path().join("bin").join("java.exe");
            if win_java.is_file() {
                return Some((win_java, tla_jar, community_jar));
            }
            let unix_java = entry.path().join("bin").join("java");
            if unix_java.is_file() {
                return Some((unix_java, tla_jar, community_jar));
            }
        }
    }
    Some((PathBuf::from("java"), tla_jar, community_jar))
}

/// Generates the canonical 16-state DST execution trace covering all protocol behaviors:
/// multi-pier local writes, air-gapped island link drop & recovery, partial & full CRDT convergence,
/// corrupted inbox file rejection (`M45`), verified atomic inbox commit (`M38`/`M45`), and
/// abrupt daemon crash/restart Fail-Closed (`VERI_YOK`) transitions.
pub fn generate_canonical_dst_ndjson_trace(output_path: &Path) -> Result<(usize, String), String> {
    let piers = ["Pier_Cesme", "Pier_Seferihisar", "Pier_Chios"];
    let mut state = CaelusProtocolState::init(&piers, 3, 2, 6);
    state
        .verify_tla_invariants(None)
        .map_err(|d| format!("INIT_INVARIANT_ERR:{}", d.i18n_key()))?;

    let script = [
        TlaProtocolAction::DaemonEmitVerified,
        TlaProtocolAction::LocalPierWrite {
            pier: "Pier_Cesme".to_string(),
            record: 1,
        },
        TlaProtocolAction::LocalPierWrite {
            pier: "Pier_Seferihisar".to_string(),
            record: 2,
        },
        TlaProtocolAction::LinkDrop {
            pier: "Pier_Chios".to_string(),
        },
        TlaProtocolAction::SyncPiers {
            p1: "Pier_Cesme".to_string(),
            p2: "Pier_Seferihisar".to_string(),
        },
        TlaProtocolAction::InboxStartWrite { file_id: 1 },
        TlaProtocolAction::InboxCorrupt { file_id: 1 },
        TlaProtocolAction::DaemonCrash,
        TlaProtocolAction::DaemonRestart,
        TlaProtocolAction::DaemonEmitVerified,
        TlaProtocolAction::InboxStartWrite { file_id: 2 },
        TlaProtocolAction::InboxVerifyAndCommit { file_id: 2 },
        TlaProtocolAction::LocalPierWrite {
            pier: "Pier_Chios".to_string(),
            record: 3,
        },
        TlaProtocolAction::LinkRecover {
            pier: "Pier_Chios".to_string(),
        },
        TlaProtocolAction::SyncPiers {
            p1: "Pier_Cesme".to_string(),
            p2: "Pier_Chios".to_string(),
        },
        TlaProtocolAction::SyncPiers {
            p1: "Pier_Seferihisar".to_string(),
            p2: "Pier_Chios".to_string(),
        },
    ];

    let mut lines = Vec::with_capacity(script.len() + 1);
    lines.push(state.to_ndjson_line()?);

    for act in &script {
        let applied = state
            .apply_action(act)
            .map_err(|d| format!("STEP_INVARIANT_ERR:{}", d.i18n_key()))?;
        if !applied {
            return Err(format!("EXPECTED_ENABLED_ACTION_DISABLED:{act:?}"));
        }
        lines.push(state.to_ndjson_line()?);
    }

    if let Some(parent) = output_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("TRACE_DIR_CREATE_ERR:{e}"))?;
    }
    let payload = format!("{}\n", lines.join("\n"));
    let sha = hex::encode(Sha256::digest(payload.as_bytes()));
    fs::write(output_path, payload).map_err(|e| format!("TRACE_WRITE_ERR:{e}"))?;
    Ok((lines.len(), sha))
}

fn run_tlc_on_trace_file(
    java_bin: &Path,
    tla_jar: &Path,
    community_jar: &Path,
    tla_dir: &Path,
    trace_file: &Path,
    meta_subdir: &str,
) -> Result<(bool, String), String> {
    let sep = if cfg!(windows) { ";" } else { ":" };
    let cp = format!("{}{sep}{}", tla_jar.display(), community_jar.display());
    let meta_dir = tla_dir
        .join("..")
        .join("..")
        .join("target")
        .join("tlc_trace_meta")
        .join(meta_subdir);
    let _ = fs::remove_dir_all(&meta_dir);
    fs::create_dir_all(&meta_dir).map_err(|e| format!("TLC_META_DIR_ERR:{e}"))?;

    let out = Command::new(java_bin)
        .arg("-XX:+UseParallelGC")
        .arg("-Xmx1g")
        .arg("-cp")
        .arg(&cp)
        .arg("tlc2.TLC")
        .arg("-workers")
        .arg("1")
        .arg("-cleanup")
        .arg("-metadir")
        .arg(&meta_dir)
        .arg("-config")
        .arg("CaelusFailClosedSyncTrace.cfg")
        .arg("CaelusFailClosedSyncTrace.tla")
        .current_dir(tla_dir)
        .env("TRACE_PATH", trace_file)
        .output()
        .map_err(|e| format!("TLC_SPAWN_ERR:{e}"))?;

    let _ = fs::remove_dir_all(&meta_dir);
    let stdout = String::from_utf8_lossy(&out.stdout).to_string();
    let ok = out.status.success()
        && stdout.contains("Model checking completed. No error has been found.");
    let summary = stdout
        .lines()
        .find(|l| l.contains("states generated") || l.contains("Error:"))
        .unwrap_or("TLC completed")
        .trim()
        .to_string();
    Ok((ok, summary))
}

/// Emits `target/dst_trace.ndjson`, validates it through `tlc2.TLC` (`CaelusFailClosedSyncTrace.tla`),
/// AND proves soundness by verifying that a corrupted Fail-Closed trace is rejected by TLC.
pub fn run_tla_trace_validation_gate() -> Result<TlaTraceValidationReport, String> {
    let root = workspace_root();
    let trace_path = root.join("target").join("dst_trace.ndjson");
    let (states_count, trace_sha256) = generate_canonical_dst_ndjson_trace(&trace_path)?;

    let Some((java_bin, tla_jar, community_jar)) = discover_java_and_tla_jars() else {
        return Err(
            "TLA_TOOLCHAIN_MISSING: expected java + tla2tools.jar + CommunityModules-deps.jar"
                .to_string(),
        );
    };

    let tla_dir = root.join("verification").join("tla");
    let (accepted, summary) = run_tlc_on_trace_file(
        &java_bin,
        &tla_jar,
        &community_jar,
        &tla_dir,
        &trace_path,
        "valid_run",
    )?;
    if !accepted {
        return Err(format!("TLC_TRACE_VALIDATION_FAILED:{summary}"));
    }

    // Soundness / Negative Test: inject illegal state (`daemonUp: false` while `uiTelemetry: "VERIFIED_LIVE"`)
    let raw = fs::read_to_string(&trace_path).map_err(|e| e.to_string())?;
    let tampered_raw = raw.replacen(
        r#""daemonUp":false,"uiTelemetry":"VERI_YOK""#,
        r#""daemonUp":false,"uiTelemetry":"VERIFIED_LIVE""#,
        1,
    );
    let neg_path = root.join("target").join("dst_trace_negative_check.ndjson");
    fs::write(&neg_path, tampered_raw).map_err(|e| e.to_string())?;
    let (neg_accepted, _) = run_tlc_on_trace_file(
        &java_bin,
        &tla_jar,
        &community_jar,
        &tla_dir,
        &neg_path,
        "neg_run",
    )?;
    let _ = fs::remove_file(&neg_path);
    if neg_accepted {
        return Err(
            "TLC_TRACE_NEGATIVE_SOUNDNESS_FAILURE: tampered trace was not rejected!".to_string(),
        );
    }

    Ok(TlaTraceValidationReport {
        trace_path: trace_path.display().to_string(),
        trace_states_emitted: states_count,
        trace_sha256,
        tlc_invoked_live: true,
        tlc_trace_accepted: true,
        negative_tamper_rejected: true,
        tlc_summary_line: summary,
    })
}
