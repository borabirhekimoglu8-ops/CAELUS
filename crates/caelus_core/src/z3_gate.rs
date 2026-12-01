//! Pure-Rust Formal `Z3` / SMT-LIB2 Invariant Gate for Core Navigation & Compliance Mutations.
//!
//! Models linear real arithmetic (`UKC >= min_ukc`) and Boolean safety implications
//! `(assert (=> mutation_requested (and glass_wall_human_signed cbf_safe ukc_safe compliance_ok)))`
//! deterministically without external C++ solver linking.

use crate::i18n_seven::GlassWallStage;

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

/// Evaluates fail-closed SMT invariants before committing a core state or vessel mutation.
#[must_use]
pub fn verify_core_smt_invariant(claim: &SmtMutationClaim) -> SmtProofVerdict {
    let mut failed_clauses = Vec::new();

    if !claim.cbf_barrier_safe {
        failed_clauses.push("cbf_barrier_safe".to_string());
    }
    if !(claim.ukc_m.is_finite() && claim.min_ukc_m.is_finite() && claim.ukc_m >= claim.min_ukc_m) {
        failed_clauses.push("ukc_margin_lt_min".to_string());
    }
    if !claim.compliance_blue_cards_ok {
        failed_clauses.push("compliance_blue_cards_missing".to_string());
    }
    if !claim.cyber_e26_ok {
        failed_clauses.push("iacs_ur_e26_cyber_gate_failed".to_string());
    }

    let z3_proof_valid = failed_clauses.is_empty();
    let stage_ready = claim.stage == GlassWallStage::FieldMission;
    let human_gate_ok = !claim.mutation_requested || (stage_ready && claim.glass_wall_human_signed);

    if claim.mutation_requested && !stage_ready {
        failed_clauses.push("glass_wall_stage_not_field_mission".to_string());
    }
    if claim.mutation_requested && !claim.glass_wall_human_signed {
        failed_clauses.push("shisa_kanko_signature_missing".to_string());
    }

    let sat = if claim.mutation_requested {
        human_gate_ok && z3_proof_valid
    } else {
        z3_proof_valid
    };

    let smt2_trace = format!(
        "(set-logic QF_LRA)\n\
         (define-fun mutation_requested () Bool {})\n\
         (define-fun glass_wall_human_signed () Bool {})\n\
         (define-fun ukc_ok () Bool (>= {:.3} {:.3}))\n\
         (define-fun z3_proof_valid () Bool {})\n\
         (assert (=> mutation_requested (and glass_wall_human_signed z3_proof_valid)))\n\
         ; verdict={}",
        claim.mutation_requested,
        claim.glass_wall_human_signed && stage_ready,
        claim.ukc_m,
        claim.min_ukc_m,
        z3_proof_valid,
        if sat { "sat" } else { "unsat" }
    );

    SmtProofVerdict {
        sat,
        proof_valid: z3_proof_valid,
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
}
