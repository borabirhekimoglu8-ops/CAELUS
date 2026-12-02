//! Lean 4 Neuro-Symbolic Kernel Verification Gate (`00_MASTER_PROMPT_CARBON_FORMAL_RD.md` Workstream 3).
//!
//! Invokes the real `lean --stdin` kernel (`<= 500 ms` timeout, zero network, `0 sorryAx`) across:
//! 1. Compliant `BerthSafetyProposal` (`BerthSafetyEnvelope` proven in kernel)
//! 2. Unsafe UKC `BerthSafetyProposal` (rejected with `diag-lean4-proof-rejected`)
//! 3. End-to-End GBNF -> Fixed-Point -> Z3 (`< 8 ms`) -> Lean 4 (`< 500 ms`) Neuro-Symbolic Loop
//! 4. Wall-clock timeout enforcement (`0 ms` -> `diag-lean4-kernel-timeout`)

use crate::tla_trace_bridge::workspace_root;
use crate::z3_theorems::canonical_compliant_plan;
use caelus_core::lean4_bridge::{
    BerthSafetyProposal, FormalRdDiagnostic, Lean4ProofBridge, SandboxedLean4KernelBridge,
    LEAN4_DEFAULT_TIMEOUT_MS,
};
use caelus_core::neuro_symbolic_gbnf::evaluate_neuro_symbolic_with_lean4_gate;
use caelus_core::z3_formal::Z3IncrementalSolver;
use serde::{Deserialize, Serialize};
use std::time::Instant;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Lean4KernelGateReport {
    pub berth_proof_sha256: String,
    pub operational_proof_sha256: String,
    pub kernel_check_latency_ms: u64,
    pub unsafe_berth_rejected: bool,
    pub unsafe_colreg_rejected: bool,
    pub unsafe_redaction_rejected: bool,
    pub timeout_guard_verified: bool,
    pub all_passed: bool,
}

pub fn run_lean4_neuro_symbolic_gate() -> Result<Lean4KernelGateReport, String> {
    let root = workspace_root();
    let bridge = SandboxedLean4KernelBridge::discover_from_workspace(&root).ok_or_else(|| {
        "LEAN4_BINARY_NOT_FOUND: install elan/lean4 and build verification/lean4".to_string()
    })?;

    // 1. Compliant BerthSafetyProposal (< 500 ms)
    let safe_berth = BerthSafetyProposal {
        vessel_imo: 9552070,
        port_unlocode: "GRPIR".to_string(),
        vessel_loa_mm: 152_000,
        vessel_beam_mm: 24_500,
        vessel_draft_mm: 6_400,
        squat_mm: 450,
        wave_heave_mm: 350,
        berth_max_loa_mm: 210_000,
        berth_max_beam_mm: 32_000,
        port_depth_mm: 11_000,
        min_ukc_mm: 1_500,
    };
    // Allow initial standby `lean --stdin` worker to finish Win32 DLL initialization before steady-state benchmark
    std::thread::sleep(std::time::Duration::from_millis(900));

    let t0 = Instant::now();
    let berth_proof_sha256 = bridge
        .verify_berth_proposal(&safe_berth, LEAN4_DEFAULT_TIMEOUT_MS)
        .map_err(|e| format!("LEAN4_SAFE_BERTH_UNEXPECTED_ERR:{e:?}"))?;
    let kernel_check_latency_ms = t0.elapsed().as_millis() as u64;

    // 2. Violated BerthSafetyProposal (draft 9,400 mm -> UKC = 11,000 - 9,400 - 450 - 350 = 800 mm < 1,500 mm)
    let mut bad_berth = safe_berth.clone();
    bad_berth.vessel_draft_mm = 9_400;
    let unsafe_berth_rejected = matches!(
        bridge.verify_berth_proposal(&bad_berth, LEAN4_DEFAULT_TIMEOUT_MS),
        Err(FormalRdDiagnostic::Lean4ProofRejected { .. })
    );
    if !unsafe_berth_rejected {
        return Err("LEAN4_FAILED_TO_REJECT_UNSAFE_BERTH".to_string());
    }

    // 3. Full Dual-Gate Neuro-Symbolic Loop (GBNF -> Fixed-Point -> Z3 -> Lean 4)
    let mut solver = Z3IncrementalSolver::default();
    let compliant_plan = canonical_compliant_plan();
    let compliant_json = serde_json::to_string(&compliant_plan).map_err(|e| e.to_string())?;
    let ok_dec = evaluate_neuro_symbolic_with_lean4_gate(
        &[&compliant_json],
        "2026-12-02T12:00:00Z",
        &mut solver,
        &bridge,
        LEAN4_DEFAULT_TIMEOUT_MS,
    );
    if !ok_dec.state_mutation_committed || ok_dec.lean4_proof_sha256.is_none() {
        return Err(format!("LEAN4_COMPLIANT_OPS_REJECTED:{ok_dec:?}"));
    }
    let operational_proof_sha256 = ok_dec.lean4_proof_sha256.unwrap_or_default();

    // 3b. COLREG Rule 19 violation (visibility 1.2 NM < 2.0 NM, speed 17.2 kn > 18.0 * 0.85 = 15.3 kn)
    let mut bad_colreg = compliant_plan.clone();
    bad_colreg.visibility_nm = 1.2;
    let bad_colreg_json = serde_json::to_string(&bad_colreg).map_err(|e| e.to_string())?;
    let colreg_dec = evaluate_neuro_symbolic_with_lean4_gate(
        &[&bad_colreg_json],
        "2026-12-02T12:01:00Z",
        &mut solver,
        &bridge,
        LEAN4_DEFAULT_TIMEOUT_MS,
    );
    let unsafe_colreg_rejected = !colreg_dec.state_mutation_committed
        && colreg_dec
            .lean4_diagnostic
            .as_ref()
            .map(|d| d.diagnostic.i18n_key())
            == Some("diag-lean4-proof-rejected");

    // 3c. Authority Technical commercial secret unredacted violation
    let mut bad_redaction = compliant_plan;
    bad_redaction.commercial_secret_fields[0].is_redacted = false;
    let bad_redaction_json = serde_json::to_string(&bad_redaction).map_err(|e| e.to_string())?;
    let red_dec = evaluate_neuro_symbolic_with_lean4_gate(
        &[&bad_redaction_json],
        "2026-12-02T12:02:00Z",
        &mut solver,
        &bridge,
        LEAN4_DEFAULT_TIMEOUT_MS,
    );
    let unsafe_redaction_rejected = !red_dec.state_mutation_committed
        && red_dec
            .lean4_diagnostic
            .as_ref()
            .map(|d| d.diagnostic.i18n_key())
            == Some("diag-lean4-proof-rejected");

    // 4. Strict timeout guard -> diag-lean4-kernel-timeout
    let timeout_guard_verified = matches!(
        bridge.verify_berth_proposal(&safe_berth, 0),
        Err(FormalRdDiagnostic::Lean4KernelTimeout { .. })
    );

    let all_passed = unsafe_berth_rejected
        && unsafe_colreg_rejected
        && unsafe_redaction_rejected
        && timeout_guard_verified
        && kernel_check_latency_ms <= LEAN4_DEFAULT_TIMEOUT_MS;

    Ok(Lean4KernelGateReport {
        berth_proof_sha256,
        operational_proof_sha256,
        kernel_check_latency_ms,
        unsafe_berth_rejected,
        unsafe_colreg_rejected,
        unsafe_redaction_rejected,
        timeout_guard_verified,
        all_passed,
    })
}
