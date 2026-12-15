//! Real Z3 SMT-LIB2 Invariant Gate for Core Navigation & Compliance Mutations.
//!
//! Evaluates linear real arithmetic (`UKC >= min_ukc`) and Boolean safety implications
//! `(assert (=> mutation_requested (and glass_wall_human_signed cbf_safe ukc_safe compliance_ok)))`
//! through `Z3IncrementalSolver` (statically linked `libz3`). Any solver timeout, `unknown`
//! verdict, non-finite float, or Rust cross-check disagreement fails closed (`sat = false`).

use crate::i18n_seven::GlassWallStage;
use crate::z3_formal::{
    smt_real, NamedSmtConstraint, Z3FormalVerdict, Z3IncrementalSolver, DEFAULT_Z3_HARD_TIMEOUT_MS,
    FLOAT_COMPARISON_TOLERANCE_SMT,
};
use std::time::Duration;

#[derive(Debug, Clone, PartialEq)]
pub struct SmtMutationClaim {
    pub mutation_requested: bool,
    pub stage: GlassWallStage,
    pub glass_wall_human_signed: bool,
    pub cbf_barrier_safe: bool,
    pub ukc_m: f64,
    pub min_ukc_m: f64,
    pub compliance_blue_cards_ok: bool,
    pub cyber_e26_ok: bool,
}

impl Default for SmtMutationClaim {
    fn default() -> Self {
        Self {
            mutation_requested: false,
            stage: GlassWallStage::PersonalWorkspace,
            glass_wall_human_signed: false,
            cbf_barrier_safe: true,
            ukc_m: 3.2,
            min_ukc_m: 1.8,
            compliance_blue_cards_ok: true,
            cyber_e26_ok: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SmtProofVerdict {
    pub sat: bool,
    pub proof_valid: bool,
    pub failed_clauses: Vec<String>,
    pub smt2_trace: String,
}

/// Evaluates fail-closed Z3 SMT invariants before committing a core state or vessel mutation.
#[must_use]
pub fn verify_core_smt_invariant(claim: &SmtMutationClaim) -> SmtProofVerdict {
    let solver = Z3IncrementalSolver::new(Duration::from_millis(DEFAULT_Z3_HARD_TIMEOUT_MS));
    verify_core_smt_invariant_with_solver(claim, solver)
}

/// Evaluates `claim` using a caller-configured `Z3IncrementalSolver` (e.g., to test hard timeout
/// fail-closed rejection deterministically).
#[must_use]
pub fn verify_core_smt_invariant_with_solver(
    claim: &SmtMutationClaim,
    mut solver: Z3IncrementalSolver,
) -> SmtProofVerdict {
    solver.push();

    solver.assert_named(NamedSmtConstraint {
        rule_id: "cbf_barrier_safe".to_string(),
        smt2_expr: if claim.cbf_barrier_safe {
            "true".to_string()
        } else {
            "false".to_string()
        },
        satisfied: claim.cbf_barrier_safe,
        parameter_name: "cbf_barrier_safe".to_string(),
        observed_value: if claim.cbf_barrier_safe { 1.0 } else { 0.0 },
        limit_value: 1.0,
    });

    let ukc_finite = claim.ukc_m.is_finite() && claim.min_ukc_m.is_finite();
    let ukc_smt = match (smt_real(claim.ukc_m), smt_real(claim.min_ukc_m)) {
        (Some(u), Some(m)) => format!("(>= (+ {u} {FLOAT_COMPARISON_TOLERANCE_SMT}) {m})"),
        _ => "false".to_string(),
    };
    solver.assert_named(NamedSmtConstraint {
        rule_id: "ukc_margin_lt_min".to_string(),
        smt2_expr: ukc_smt,
        satisfied: ukc_finite && claim.ukc_m + 1e-6 >= claim.min_ukc_m,
        parameter_name: "ukc_m".to_string(),
        observed_value: if claim.ukc_m.is_finite() {
            claim.ukc_m
        } else {
            0.0
        },
        limit_value: if claim.min_ukc_m.is_finite() {
            claim.min_ukc_m
        } else {
            0.0
        },
    });

    solver.assert_named(NamedSmtConstraint {
        rule_id: "compliance_blue_cards_missing".to_string(),
        smt2_expr: if claim.compliance_blue_cards_ok {
            "true".to_string()
        } else {
            "false".to_string()
        },
        satisfied: claim.compliance_blue_cards_ok,
        parameter_name: "compliance_blue_cards_ok".to_string(),
        observed_value: if claim.compliance_blue_cards_ok {
            1.0
        } else {
            0.0
        },
        limit_value: 1.0,
    });

    solver.assert_named(NamedSmtConstraint {
        rule_id: "iacs_ur_e26_cyber_gate_failed".to_string(),
        smt2_expr: if claim.cyber_e26_ok {
            "true".to_string()
        } else {
            "false".to_string()
        },
        satisfied: claim.cyber_e26_ok,
        parameter_name: "cyber_e26_ok".to_string(),
        observed_value: if claim.cyber_e26_ok { 1.0 } else { 0.0 },
        limit_value: 1.0,
    });

    let stage_ready = claim.stage == GlassWallStage::FieldMission;
    let stage_ok = !claim.mutation_requested || stage_ready;
    solver.assert_named(NamedSmtConstraint {
        rule_id: "glass_wall_stage_not_field_mission".to_string(),
        smt2_expr: format!("(=> {} {})", claim.mutation_requested, stage_ready),
        satisfied: stage_ok,
        parameter_name: "glass_wall_stage".to_string(),
        observed_value: if stage_ok { 1.0 } else { 0.0 },
        limit_value: 1.0,
    });

    let sig_ok = !claim.mutation_requested || claim.glass_wall_human_signed;
    solver.assert_named(NamedSmtConstraint {
        rule_id: "shisa_kanko_signature_missing".to_string(),
        smt2_expr: format!(
            "(=> {} {})",
            claim.mutation_requested, claim.glass_wall_human_signed
        ),
        satisfied: sig_ok,
        parameter_name: "glass_wall_human_signed".to_string(),
        observed_value: if sig_ok { 1.0 } else { 0.0 },
        limit_value: 1.0,
    });

    let check = solver.check();
    let _ = solver.pop();

    let sat = check.verdict == Z3FormalVerdict::Sat;
    let failed_clauses = check.unsat_core_ids;
    let proof_valid = if check.verdict == Z3FormalVerdict::UnknownRejected {
        false
    } else {
        !failed_clauses.iter().any(|c| {
            matches!(
                c.as_str(),
                "cbf_barrier_safe"
                    | "ukc_margin_lt_min"
                    | "compliance_blue_cards_missing"
                    | "iacs_ur_e26_cyber_gate_failed"
            )
        })
    };

    let verdict_tag = match check.verdict {
        Z3FormalVerdict::Sat => "sat",
        Z3FormalVerdict::Unsat => "unsat",
        Z3FormalVerdict::UnknownRejected => "unknown_rejected",
    };
    let smt2_trace = format!("{}\n; verdict={verdict_tag}", check.smt2_proof_script);

    SmtProofVerdict {
        sat,
        proof_valid,
        failed_clauses,
        smt2_trace,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn z3_gate_allows_signed_verified_commit_and_blocks_unsigned() {
        let mut claim = SmtMutationClaim {
            mutation_requested: true,
            stage: GlassWallStage::FieldMission,
            glass_wall_human_signed: false,
            ..SmtMutationClaim::default()
        };
        let blocked = verify_core_smt_invariant(&claim);
        assert!(!blocked.sat);
        assert!(blocked
            .failed_clauses
            .iter()
            .any(|c| c == "shisa_kanko_signature_missing"));

        claim.glass_wall_human_signed = true;
        let allowed = verify_core_smt_invariant(&claim);
        assert!(allowed.sat);
        assert!(allowed.proof_valid);
        assert!(allowed.failed_clauses.is_empty());
        assert!(allowed.smt2_trace.contains("verdict=sat"));
        assert!(allowed.smt2_trace.contains("(check-sat-assuming"));
    }

    #[test]
    fn z3_gate_rejects_ukc_and_e26_violations_even_when_signed() {
        let claim = SmtMutationClaim {
            mutation_requested: true,
            stage: GlassWallStage::FieldMission,
            glass_wall_human_signed: true,
            ukc_m: 1.2,
            min_ukc_m: 1.8,
            cyber_e26_ok: false,
            ..SmtMutationClaim::default()
        };
        let verdict = verify_core_smt_invariant(&claim);
        assert!(!verdict.sat);
        assert!(!verdict.proof_valid);
        assert!(verdict
            .failed_clauses
            .iter()
            .any(|c| c == "ukc_margin_lt_min"));
        assert!(verdict
            .failed_clauses
            .iter()
            .any(|c| c == "iacs_ur_e26_cyber_gate_failed"));
    }

    #[test]
    fn z3_gate_fails_closed_on_timeout_and_nan() {
        let safe_claim = SmtMutationClaim {
            mutation_requested: true,
            stage: GlassWallStage::FieldMission,
            glass_wall_human_signed: true,
            ..SmtMutationClaim::default()
        };
        let mut timed_out_solver = Z3IncrementalSolver::new(Duration::from_millis(25));
        timed_out_solver.set_simulated_delay(Duration::from_millis(50));
        let timed_out = verify_core_smt_invariant_with_solver(&safe_claim, timed_out_solver);
        assert!(!timed_out.sat);
        assert!(!timed_out.proof_valid);
        assert!(timed_out.smt2_trace.contains("verdict=unknown_rejected"));

        let nan_claim = SmtMutationClaim {
            ukc_m: f64::NAN,
            ..safe_claim
        };
        let nan_verdict = verify_core_smt_invariant(&nan_claim);
        assert!(!nan_verdict.sat);
        assert!(!nan_verdict.proof_valid);
    }
}
