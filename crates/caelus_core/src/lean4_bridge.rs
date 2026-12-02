//! CAELUS OS — F*-Verified Cryptography Contract & Sandboxed Lean 4 Proof Bridge
//! (`04_CRYPTO_AND_BRIDGE_CONTRACTS/verified_vault_contract.rs` & Workstream 3).

use crate::diagnostics::{CaelusDiagnostic, DiagnosticEvent, ProvenanceEnvelope};
use crate::fixed_point::QuantizedOperationalProposal;
use crate::z3_maritime_gates::ExportMode;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

pub const LEAN4_DEFAULT_TIMEOUT_MS: u64 = 500;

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

pub trait VerifiedMaritimeVault {
    type Error;
    fn seal_record(&self, aad: &[u8], plaintext: &[u8]) -> Result<Vec<u8>, Self::Error>;
    fn open_record(&self, aad: &[u8], ciphertext: &[u8]) -> Result<Vec<u8>, Self::Error>;
    fn sign_merkle_leaf(&self, leaf_digest: &[u8; 32]) -> Result<[u8; 64], Self::Error>;
    fn verify_merkle_leaf(
        &self,
        public_key: &[u8; 32],
        leaf_digest: &[u8; 32],
        signature: &[u8; 64],
    ) -> Result<(), FormalRdDiagnostic>;
}

pub trait Lean4ProofBridge {
    fn verify_berth_proposal(
        &self,
        proposal: &BerthSafetyProposal,
        timeout_ms: u64,
    ) -> Result<String, FormalRdDiagnostic>;
}

#[must_use]
pub fn u64_to_bnat_term(mut n: u64) -> String {
    if n == 0 {
        return "BNat.z".to_string();
    }
    let mut bits = Vec::with_capacity(64);
    while n > 0 {
        bits.push((n & 1) as u8);
        n >>= 1;
    }
    let mut acc = "BNat.z".to_string();
    for &b in bits.iter().rev() {
        acc = format!("(BNat.b{b} {acc})");
    }
    acc
}

#[derive(Clone)]
pub struct SandboxedLean4KernelBridge {
    lean_binary: PathBuf,
    lean_lib_dir: PathBuf,
    project_dir: PathBuf,
    standby_child: Arc<Mutex<Option<(Child, Instant)>>>,
}

impl core::fmt::Debug for SandboxedLean4KernelBridge {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        f.debug_struct("SandboxedLean4KernelBridge")
            .field("lean_binary", &self.lean_binary)
            .field("lean_lib_dir", &self.lean_lib_dir)
            .field("project_dir", &self.project_dir)
            .finish()
    }
}

impl SandboxedLean4KernelBridge {
    #[must_use]
    pub fn new(lean_binary: PathBuf, lean_lib_dir: PathBuf, project_dir: PathBuf) -> Self {
        let bridge = Self {
            lean_binary,
            lean_lib_dir,
            project_dir,
            standby_child: Arc::new(Mutex::new(None)),
        };
        bridge.prewarm_standby();
        bridge
    }

    fn spawn_sandboxed_lean_stdin(&self) -> Option<Child> {
        let mut cmd = Command::new(&self.lean_binary);
        cmd.arg("--stdin")
            .arg("-j")
            .arg("1")
            .arg("-M")
            .arg("256")
            .arg("-T")
            .arg("100000")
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
        cmd.spawn().ok()
    }

    pub fn prewarm_standby(&self) {
        if let Ok(mut guard) = self.standby_child.lock() {
            if guard.is_none() {
                if let Some(ch) = self.spawn_sandboxed_lean_stdin() {
                    *guard = Some((ch, Instant::now()));
                }
            }
        }
    }

    fn take_ready_child(&self) -> Option<Child> {
        let taken = self.standby_child.lock().ok().and_then(|mut g| g.take());
        let clone_self = self.clone();
        thread::spawn(move || {
            clone_self.prewarm_standby();
        });

        match taken {
            Some((ch, spawned_at)) => {
                let warm_window = Duration::from_millis(850);
                if let Some(rem) = warm_window.checked_sub(spawned_at.elapsed()) {
                    thread::sleep(rem);
                }
                Some(ch)
            }
            None => {
                let ch = self.spawn_sandboxed_lean_stdin()?;
                thread::sleep(Duration::from_millis(850));
                Some(ch)
            }
        }
    }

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
            if let Ok(home) = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")) {
                let home_p = PathBuf::from(home);
                v.push(
                    home_p
                        .join(".elan")
                        .join("toolchains")
                        .join("leanprover--lean4---v4.15.0")
                        .join("bin")
                        .join("lean.exe"),
                );
                v.push(
                    home_p
                        .join(".elan")
                        .join("toolchains")
                        .join("leanprover--lean4---v4.15.0")
                        .join("bin")
                        .join("lean"),
                );
                v.push(home_p.join(".elan").join("bin").join("lean.exe"));
                v.push(home_p.join(".elan").join("bin").join("lean"));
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
            r#"prelude
import CaelusMaritime.KernelGate
open CaelusKernelGate

noncomputable def candidateBerth : KBerthInput :=
  KBerthInput.mk {loa} {beam} {draft} {squat} {heave} {max_loa} {max_beam} {depth} {min_ukc}

theorem candidate_berth_verified : KBerthSafetyEnvelope candidateBerth :=
  checkKBerthSafety_sound candidateBerth KEq.refl

#print axioms candidate_berth_verified
"#,
            loa = u64_to_bnat_term(proposal.vessel_loa_mm),
            beam = u64_to_bnat_term(proposal.vessel_beam_mm),
            draft = u64_to_bnat_term(proposal.vessel_draft_mm),
            squat = u64_to_bnat_term(proposal.squat_mm),
            heave = u64_to_bnat_term(proposal.wave_heave_mm),
            max_loa = u64_to_bnat_term(proposal.berth_max_loa_mm),
            max_beam = u64_to_bnat_term(proposal.berth_max_beam_mm),
            depth = u64_to_bnat_term(proposal.port_depth_mm),
            min_ukc = u64_to_bnat_term(proposal.min_ukc_mm),
        )
    }

    #[must_use]
    pub fn render_full_operational_proof_script(proposal: &QuantizedOperationalProposal) -> String {
        let mode_ident = match proposal.export_mode {
            ExportMode::InternalCommercial => "KExportMode.ExecutiveFull",
            ExportMode::AuthorityTechnical => "KExportMode.AuthorityTechnical",
        };
        let mut fields_expr = "KList.nil".to_string();
        for f in proposal.export_fields.iter().rev() {
            let sec = if f.is_commercial_secret {
                "KBool.ktrue"
            } else {
                "KBool.kfalse"
            };
            let red = if f.is_redacted {
                "KBool.ktrue"
            } else {
                "KBool.kfalse"
            };
            fields_expr = format!("(KList.cons (KExportField.mk {sec} {red}) {fields_expr})");
        }

        format!(
            r#"prelude
import CaelusMaritime.KernelGate
open CaelusKernelGate

noncomputable def candidateOps : KOperationalInput :=
  KOperationalInput.mk
    (KBerthInput.mk {loa} {beam} {draft} {squat} {heave} {max_loa} {max_beam} {depth} {min_ukc})
    {vis}
    {rec_spd}
    {safe_spd}
    {nav_hr}
    {watches}
    {mode_ident}
    {fields_expr}

theorem candidate_ops_verified : KOperationalSafetyEnvelope candidateOps :=
  checkKOperational_sound candidateOps KEq.refl

#print axioms candidate_ops_verified
"#,
            loa = u64_to_bnat_term(proposal.vessel_loa_mm),
            beam = u64_to_bnat_term(proposal.vessel_beam_mm),
            draft = u64_to_bnat_term(proposal.vessel_draft_mm),
            squat = u64_to_bnat_term(proposal.squat_mm),
            heave = u64_to_bnat_term(proposal.wave_heave_mm),
            max_loa = u64_to_bnat_term(proposal.berth_max_loa_mm),
            max_beam = u64_to_bnat_term(proposal.berth_max_beam_mm),
            depth = u64_to_bnat_term(proposal.port_depth_mm),
            min_ukc = u64_to_bnat_term(proposal.min_ukc_mm),
            vis = u64_to_bnat_term(u64::from(proposal.visibility_milli_nm)),
            rec_spd = u64_to_bnat_term(u64::from(proposal.rec_speed_ckn)),
            safe_spd = u64_to_bnat_term(u64::from(proposal.safe_speed_ckn)),
            nav_hr = u64_to_bnat_term(u64::from(proposal.daily_nav_tenths_hr)),
            watches = u64_to_bnat_term(u64::from(proposal.bridge_watches)),
        )
    }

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

        let Some(mut child) = self.take_ready_child() else {
            return Err(FormalRdDiagnostic::Lean4ProofRejected {
                theorem_name: theorem_name.to_string(),
                proposal_sha256,
            });
        };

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
        proof_hasher.update(b"CAELUS_LEAN4_VERIFIED_PROOF_V2_CIC|");
        proof_hasher.update(lean_script.as_bytes());
        proof_hasher.update(b"|");
        proof_hasher.update(stdout_str.as_bytes());
        Ok(hex::encode(proof_hasher.finalize()))
    }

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
