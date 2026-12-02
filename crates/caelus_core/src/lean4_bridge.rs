//! CAELUS OS — F*-Verified Cryptography Contract & Sandboxed Lean 4 Proof Bridge
//! (`04_CRYPTO_AND_BRIDGE_CONTRACTS/verified_vault_contract.rs` & Workstream 3).
//!
//! Strictly Zero-Internet, Fail-Closed, Zero-Raw-English-Prose, Exact Fixed-Point (`Nat`/`Int`).

use crate::diagnostics::{CaelusDiagnostic, DiagnosticEvent, ProvenanceEnvelope};
use crate::fixed_point::QuantizedOperationalProposal;
use crate::z3_maritime_gates::ExportMode;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

/// Default wall-clock ceiling for Lean 4 kernel checks (`00_MASTER_PROMPT_CARBON_FORMAL_RD.md` §3.2).
pub const LEAN4_DEFAULT_TIMEOUT_MS: u64 = 500;

/// Exact fixed-point maritime proposal emitted by local GGUF LLM (GBNF-constrained)
/// or operator UI, before being admitted to the Lean 4 kernel gate.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BerthSafetyProposal {
    pub vessel_imo: u32,
    pub port_unlocode: String,
    pub vessel_loa_mm: u64,
    pub vessel_beam_mm: u64,
    pub vessel_draft_mm: u64,
    pub squat_mm: u64,
    pub wave_heave_mm: u64,
    pub berth_max_loa_mm: u64,
    pub berth_max_beam_mm: u64,
    pub port_depth_mm: u64,
    pub min_ukc_mm: u64,
}

/// Typed i18n diagnostic keys for formal R&D gates (maps 1:1 to NEON Fluent `.ftl` bundles).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "i18nKey", content = "params")]
pub enum FormalRdDiagnostic {
    #[serde(rename = "diag-lean4-proof-rejected")]
    Lean4ProofRejected {
        theorem_name: String,
        proposal_sha256: String,
    },
    #[serde(rename = "diag-lean4-kernel-timeout")]
    Lean4KernelTimeout {
        theorem_name: String,
        timeout_ms: u64,
    },
    #[serde(rename = "diag-crypto-signature-invalid")]
    CryptoSignatureInvalid {
        record_id: String,
        merkle_height: u64,
    },
    #[serde(rename = "diag-tla-trace-invariant-breach")]
    TlaTraceInvariantBreach {
        invariant_name: String,
        state_step: u64,
    },
}

impl From<FormalRdDiagnostic> for CaelusDiagnostic {
    fn from(val: FormalRdDiagnostic) -> Self {
        match val {
            FormalRdDiagnostic::Lean4ProofRejected {
                theorem_name,
                proposal_sha256,
            } => Self::Lean4ProofRejected {
                theorem_name,
                proposal_sha256,
            },
            FormalRdDiagnostic::Lean4KernelTimeout {
                theorem_name,
                timeout_ms,
            } => Self::Lean4KernelTimeout {
                theorem_name,
                timeout_ms,
            },
            FormalRdDiagnostic::CryptoSignatureInvalid {
                record_id,
                merkle_height,
            } => Self::CryptoSignatureInvalid {
                record_id,
                merkle_height,
            },
            FormalRdDiagnostic::TlaTraceInvariantBreach {
                invariant_name,
                state_step,
            } => Self::TlaTraceInvariantBreach {
                invariant_name,
                state_step,
            },
        }
    }
}

impl FormalRdDiagnostic {
    #[must_use]
    pub fn into_diagnostic_event(
        self,
        source_uri: &str,
        observed_at_iso: &str,
        canonical_payload: &[u8],
    ) -> DiagnosticEvent {
        let diag: CaelusDiagnostic = self.into();
        let prov = ProvenanceEnvelope::seal(
            source_uri,
            observed_at_iso,
            canonical_payload,
            vec!["caelus_core::lean4_bridge::formal_rd_gate".to_string()],
        );
        DiagnosticEvent::from_diagnostic(diag, prov)
    }
}

/// Trait implemented using F*-extracted `libcrux` / `HACL*` constant-time primitives.
/// All secret key types MUST wrap `zeroize::Zeroizing<[u8; 32]>`.
pub trait VerifiedMaritimeVault {
    type Error;

    /// Authenticated encryption (AES-256-GCM or ChaCha20-Poly1305 via `libcrux`/`HACL*`).
    fn seal_record(&self, aad: &[u8], plaintext: &[u8]) -> Result<Vec<u8>, Self::Error>;

    /// Authenticated decryption — fails closed on any tag mismatch.
    fn open_record(&self, aad: &[u8], ciphertext: &[u8]) -> Result<Vec<u8>, Self::Error>;

    /// Ed25519 signature over canonical SHA-256 / BLAKE2 Merkle-DAG leaf.
    fn sign_merkle_leaf(&self, leaf_digest: &[u8; 32]) -> Result<[u8; 64], Self::Error>;

    /// Verify Ed25519 signature — constant-time F*-verified verification.
    fn verify_merkle_leaf(
        &self,
        public_key: &[u8; 32],
        leaf_digest: &[u8; 32],
        signature: &[u8; 64],
    ) -> Result<(), FormalRdDiagnostic>;
}

/// Fail-Closed Neuro-Symbolic Bridge invoking local `lean --stdin` kernel.
/// Implementations MUST enforce wall-clock timeout (`<= 500 ms`), zero network,
/// and verify `#print axioms` contains zero `sorryAx`.
pub trait Lean4ProofBridge {
    fn verify_berth_proposal(
        &self,
        proposal: &BerthSafetyProposal,
        timeout_ms: u64,
    ) -> Result<String /* verified proof SHA-256 */, FormalRdDiagnostic>;
}

/// Sandboxed local Lean 4 kernel runner backed by precompiled `CaelusMaritime.Invariants` `.olean` artifacts.
#[derive(Debug, Clone)]
pub struct SandboxedLean4KernelBridge {
    lean_binary: PathBuf,
    lean_lib_dir: PathBuf,
    project_dir: PathBuf,
}

impl SandboxedLean4KernelBridge {
    #[must_use]
    pub fn new(lean_binary: PathBuf, lean_lib_dir: PathBuf, project_dir: PathBuf) -> Self {
        Self {
            lean_binary,
            lean_lib_dir,
            project_dir,
        }
    }

    /// Discovers the local air-gapped Lean 4 binary (`CAELUS_LEAN4_BIN`, `~/.elan/bin/lean[.exe]`, or `PATH`)
    /// and prebuilt `verification/lean4/.lake/build/lib` directory relative to workspace root.
    pub fn discover_from_workspace(workspace_root: &Path) -> Option<Self> {
        let project_dir = workspace_root.join("verification").join("lean4");
        let lean_lib_dir = project_dir
            .join(".lake")
            .join("build")
            .join("lib")
            .join("lean");
        let alt_lib_dir = project_dir.join(".lake").join("build").join("lib");
        let resolved_lib = if lean_lib_dir.is_dir() {
            lean_lib_dir
        } else {
            alt_lib_dir
        };

        let candidates: Vec<PathBuf> = {
            let mut v = Vec::new();
            if let Ok(explicit) = std::env::var("CAELUS_LEAN4_BIN") {
                v.push(PathBuf::from(explicit));
            }
            // Prefer the direct toolchain binary (avoids elan shim startup overhead on Windows so checks run in ~90 ms!)
            if let Ok(home) = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")) {
                let home_p = PathBuf::from(home);
                let direct_win = home_p
                    .join(".elan")
                    .join("toolchains")
                    .join("leanprover--lean4---v4.15.0")
                    .join("bin")
                    .join("lean.exe");
                let direct_unix = home_p
                    .join(".elan")
                    .join("toolchains")
                    .join("leanprover--lean4---v4.15.0")
                    .join("bin")
                    .join("lean");
                let shim_win = home_p.join(".elan").join("bin").join("lean.exe");
                let shim_unix = home_p.join(".elan").join("bin").join("lean");
                v.push(direct_win);
                v.push(direct_unix);
                v.push(shim_win);
                v.push(shim_unix);
            }
            v.push(PathBuf::from("lean"));
            v
        };

        let found = candidates.into_iter().find(|p| p.is_file())?;
        Some(Self::new(found, resolved_lib, project_dir))
    }

    #[must_use]
    pub fn render_berth_proof_script(proposal: &BerthSafetyProposal) -> String {
        format!(
            r#"import CaelusMaritime.Invariants
open CaelusMaritime

def candidateBerth : BerthCheckInput := {{
  vesselLoaMm   := {loa},
  vesselBeamMm  := {beam},
  vesselDraftMm := {draft},
  squatMm       := {squat},
  waveHeaveMm   := {heave},
  berthMaxLoaMm := {max_loa},
  berthMaxBeamMm := {max_beam},
  portDepthMm   := {depth},
  minUkcMm      := {min_ukc}
}}

theorem candidate_berth_verified : BerthSafetyEnvelope candidateBerth :=
  checkBerthSafety_sound candidateBerth rfl

#print axioms candidate_berth_verified
"#,
            loa = proposal.vessel_loa_mm,
            beam = proposal.vessel_beam_mm,
            draft = proposal.vessel_draft_mm,
            squat = proposal.squat_mm,
            heave = proposal.wave_heave_mm,
            max_loa = proposal.berth_max_loa_mm,
            max_beam = proposal.berth_max_beam_mm,
            depth = proposal.port_depth_mm,
            min_ukc = proposal.min_ukc_mm,
        )
    }

    /// Renders a composite Lean 4 proof script verifying ALL 4 maritime safety & regulatory gates
    /// (`BerthSafetyEnvelope`, `ColregRule19SpeedGate`, `StcwFatigueGate`, `AuthorityRedactionInvariant`)
    /// over an exact fixed-point [`QuantizedOperationalProposal`].
    #[must_use]
    pub fn render_full_operational_proof_script(proposal: &QuantizedOperationalProposal) -> String {
        let mode_ident = match proposal.export_mode {
            ExportMode::InternalCommercial => "ExportMode.ExecutiveFull",
            ExportMode::AuthorityTechnical => "ExportMode.AuthorityTechnical",
        };
        let mut fields_elems = Vec::with_capacity(proposal.export_fields.len());
        for (idx, f) in proposal.export_fields.iter().enumerate() {
            let safe_id: String = f
                .field_id
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
                .collect();
            let id_lit = if safe_id.is_empty() {
                format!("field_{idx}")
            } else {
                safe_id
            };
            fields_elems.push(format!(
                "{{ fieldId := \"{id_lit}\", isCommercialSecret := {}, isRedacted := {} }}",
                f.is_commercial_secret, f.is_redacted
            ));
        }
        let fields_list = format!("[{}]", fields_elems.join(", "));

        format!(
            r#"import CaelusMaritime.Invariants
open CaelusMaritime

def candidateOps : OperationalProposalInput := {{
  berth := {{
    vesselLoaMm    := {loa},
    vesselBeamMm   := {beam},
    vesselDraftMm  := {draft},
    squatMm        := {squat},
    waveHeaveMm    := {heave},
    berthMaxLoaMm  := {max_loa},
    berthMaxBeamMm := {max_beam},
    portDepthMm    := {depth},
    minUkcMm       := {min_ukc}
  }},
  visibilityMilliNm := {vis},
  recSpeedCkn       := {rec_spd},
  safeSpeedCkn      := {safe_spd},
  dailyNavTenthsHr  := {nav_hr},
  bridgeWatches     := {watches},
  exportMode        := {mode_ident},
  exportFields      := {fields_list}
}}

theorem candidate_ops_verified : OperationalSafetyEnvelope candidateOps :=
  checkOperationalProposal_sound candidateOps rfl

#print axioms candidate_ops_verified
"#,
            loa = proposal.vessel_loa_mm,
            beam = proposal.vessel_beam_mm,
            draft = proposal.vessel_draft_mm,
            squat = proposal.squat_mm,
            heave = proposal.wave_heave_mm,
            max_loa = proposal.berth_max_loa_mm,
            max_beam = proposal.berth_max_beam_mm,
            depth = proposal.port_depth_mm,
            min_ukc = proposal.min_ukc_mm,
            vis = proposal.visibility_milli_nm,
            rec_spd = proposal.rec_speed_ckn,
            safe_spd = proposal.safe_speed_ckn,
            nav_hr = proposal.daily_nav_tenths_hr,
            watches = proposal.bridge_watches,
        )
    }

    /// Validates `#print axioms` output strictly against Hard Constraint 3:
    /// ZERO `sorryAx` and ZERO non-standard custom axioms.
    pub fn verify_axiom_audit_output(stdout: &str) -> bool {
        if stdout.contains("sorryAx") {
            return false;
        }
        let mut saw_axiom_report = false;
        for line in stdout.lines() {
            let trimmed = line.trim();
            if trimmed.contains("does not depend on any axioms") {
                saw_axiom_report = true;
                continue;
            }
            if let Some(idx) = trimmed.find("depends on axioms: [") {
                saw_axiom_report = true;
                let rest = &trimmed[idx + "depends on axioms: [".len()..];
                let Some(end_idx) = rest.find(']') else {
                    return false;
                };
                let inside = &rest[..end_idx];
                for ax in inside.split(',').map(str::trim).filter(|s| !s.is_empty()) {
                    if !matches!(ax, "propext" | "Quot.sound" | "Classical.choice") {
                        return false;
                    }
                }
            }
        }
        saw_axiom_report
    }

    /// Executes `lean --stdin` under strict wall-clock timeout, zero network env, and axiom audit.
    pub fn execute_lean_kernel_check(
        &self,
        theorem_name: &str,
        lean_script: &str,
        proposal_bytes: &[u8],
        timeout_ms: u64,
    ) -> Result<String, FormalRdDiagnostic> {
        let proposal_sha256 = hex::encode(Sha256::digest(proposal_bytes));
        if timeout_ms == 0 {
            return Err(FormalRdDiagnostic::Lean4KernelTimeout {
                theorem_name: theorem_name.to_string(),
                timeout_ms: 0,
            });
        }

        let mut cmd = Command::new(&self.lean_binary);
        cmd.arg("--stdin")
            .arg("-DwarningAsError=true")
            .current_dir(&self.project_dir)
            .env("LEAN_PATH", &self.lean_lib_dir)
            .env("CAELUS_AIRGAP", "1")
            .env_remove("HTTP_PROXY")
            .env_remove("HTTPS_PROXY")
            .env_remove("ALL_PROXY")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        let Ok(mut child) = cmd.spawn() else {
            return Err(FormalRdDiagnostic::Lean4ProofRejected {
                theorem_name: theorem_name.to_string(),
                proposal_sha256,
            });
        };

        if let Some(mut stdin) = child.stdin.take() {
            if stdin.write_all(lean_script.as_bytes()).is_err() {
                let _ = child.kill();
                let _ = child.wait();
                return Err(FormalRdDiagnostic::Lean4ProofRejected {
                    theorem_name: theorem_name.to_string(),
                    proposal_sha256,
                });
            }
        }

        // Drain stdout/stderr on helper threads to prevent pipe deadlocks while polling deadline
        let stdout_handle = child.stdout.take().map(|mut out| {
            thread::spawn(move || {
                let mut buf = String::new();
                let _ = out.read_to_string(&mut buf);
                buf
            })
        });
        let stderr_handle = child.stderr.take().map(|mut err| {
            thread::spawn(move || {
                let mut buf = String::new();
                let _ = err.read_to_string(&mut buf);
                buf
            })
        });

        let start = Instant::now();
        let ceiling = Duration::from_millis(timeout_ms);
        let status = loop {
            match child.try_wait() {
                Ok(Some(st)) => break st,
                Ok(None) => {
                    if start.elapsed() >= ceiling {
                        let _ = child.kill();
                        let _ = child.wait();
                        return Err(FormalRdDiagnostic::Lean4KernelTimeout {
                            theorem_name: theorem_name.to_string(),
                            timeout_ms,
                        });
                    }
                    thread::sleep(Duration::from_millis(2));
                }
                Err(_) => {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(FormalRdDiagnostic::Lean4ProofRejected {
                        theorem_name: theorem_name.to_string(),
                        proposal_sha256,
                    });
                }
            }
        };

        let stdout_str = stdout_handle
            .and_then(|h| h.join().ok())
            .unwrap_or_default();
        let stderr_str = stderr_handle
            .and_then(|h| h.join().ok())
            .unwrap_or_default();

        if !status.success()
            || !stderr_str.trim().is_empty()
            || !Self::verify_axiom_audit_output(&stdout_str)
        {
            return Err(FormalRdDiagnostic::Lean4ProofRejected {
                theorem_name: theorem_name.to_string(),
                proposal_sha256,
            });
        }

        let mut proof_hasher = Sha256::new();
        proof_hasher.update(b"CAELUS_LEAN4_VERIFIED_PROOF_V1|");
        proof_hasher.update(lean_script.as_bytes());
        proof_hasher.update(b"|");
        proof_hasher.update(stdout_str.as_bytes());
        Ok(hex::encode(proof_hasher.finalize()))
    }

    /// Verifies a full operational proposal across all 4 maritime safety & regulatory theorems in Lean 4.
    pub fn verify_operational_proposal(
        &self,
        proposal: &QuantizedOperationalProposal,
        timeout_ms: u64,
    ) -> Result<String, FormalRdDiagnostic> {
        let script = Self::render_full_operational_proof_script(proposal);
        let canonical = serde_json::to_vec(proposal).unwrap_or_default();
        self.execute_lean_kernel_check("OperationalSafetyEnvelope", &script, &canonical, timeout_ms)
    }
}

impl Lean4ProofBridge for SandboxedLean4KernelBridge {
    fn verify_berth_proposal(
        &self,
        proposal: &BerthSafetyProposal,
        timeout_ms: u64,
    ) -> Result<String, FormalRdDiagnostic> {
        let script = Self::render_berth_proof_script(proposal);
        let canonical = serde_json::to_vec(proposal).unwrap_or_default();
        self.execute_lean_kernel_check("BerthSafetyEnvelope", &script, &canonical, timeout_ms)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn axiom_audit_rejects_sorry_and_custom_axioms() {
        assert!(SandboxedLean4KernelBridge::verify_axiom_audit_output(
            "'candidate_berth_verified' does not depend on any axioms\n"
        ));
        assert!(SandboxedLean4KernelBridge::verify_axiom_audit_output(
            "'candidate_ops_verified' depends on axioms: [propext, Quot.sound]\n"
        ));
        assert!(!SandboxedLean4KernelBridge::verify_axiom_audit_output(
            "'bad_thm' depends on axioms: [propext, sorryAx]\n"
        ));
        assert!(!SandboxedLean4KernelBridge::verify_axiom_audit_output(
            "'bad_thm' depends on axioms: [myUnverifiedAxiom]\n"
        ));
        assert!(!SandboxedLean4KernelBridge::verify_axiom_audit_output(""));
    }
}
