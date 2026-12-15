//! Independent Z3 SMT negation cross-check backend (`real-z3` feature, enabled by default).
//!
//! Uses the workspace's statically linked `z3 = "=0.25.0"` solver (`gh-release`, SHA-256 verified
//! Z3 5.4.1) with an independent integer-millimeter negation encoding to cross-check `z3_formal`'s
//! rational tracking-literal solver.
//!
//! Method: for every invariant the concrete proposal values are pinned in the solver and the
//! NEGATION of the invariant is asserted. `UNSAT` proves the invariant holds; `SAT` or
//! `UNKNOWN` means it is violated (fail-closed).

use crate::z3_formal::{
    MaritimeActionProposal, CRITICAL_SANCTION_THRESHOLD, RULE_INV_BERTH_DRAFT,
    RULE_INV_CERT_VALIDITY, RULE_INV_PAX_CAP, RULE_INV_PORT_DAG, RULE_INV_SANCTION_BLOCK,
    RULE_INV_WEATHER_LIMIT,
};
use z3::{ast::Int, SatResult, Solver};

pub const REAL_Z3_BACKEND_ID: &str = "Z3_VENDORED_STATIC_LINK";

/// Proves with the real solver that `0 <= x <= 10` is satisfiable and that adding `x > 10`
/// makes it unsatisfiable. Returns `(first, second)` verdicts.
#[must_use]
pub fn real_z3_range_smoke() -> (SatResult, SatResult) {
    let x = Int::new_const("x");
    let solver = Solver::new();
    solver.assert(x.ge(0));
    solver.assert(x.le(10));
    let first = solver.check();
    solver.assert(x.gt(10));
    let second = solver.check();
    (first, second)
}

/// Pins the integer constant `x` to exactly `v` inside `solver`.
fn pin(solver: &Solver, x: &Int, v: i64) {
    solver.assert(x.ge(v));
    solver.assert(x.le(v));
}

/// Metres -> millimetres (exact for the 0.1 m / 0.01 m precision used by proposals).
fn mm(v: f32) -> i64 {
    (f64::from(v) * 1000.0).round() as i64
}

/// `true` when the real solver PROVES the invariant (negation is UNSAT).
fn proven(solver: &Solver) -> bool {
    solver.check() == SatResult::Unsat
}

/// Returns the sorted list of invariant rule ids that the real Z3 solver could NOT prove for
/// this proposal. An empty list means every invariant was proven (verdict SAT / mutation allowed).
#[must_use]
pub fn real_z3_violated_rules(p: &MaritimeActionProposal) -> Vec<String> {
    let mut violated: Vec<String> = Vec::new();

    // INV_BERTH_DRAFT: draft + ukc <= berth max draft (non-finite / negative inputs fail closed)
    let draft_inputs_ok = p.vessel_draft_m.is_finite()
        && p.under_keel_clearance_m.is_finite()
        && p.berth_max_draft_m.is_finite()
        && p.vessel_draft_m >= 0.0
        && p.under_keel_clearance_m >= 0.0;
    let berth_ok = draft_inputs_ok && {
        let s = Solver::new();
        let d = Int::new_const("draft_mm");
        let u = Int::new_const("ukc_mm");
        let m = Int::new_const("max_draft_mm");
        pin(&s, &d, mm(p.vessel_draft_m));
        pin(&s, &u, mm(p.under_keel_clearance_m));
        pin(&s, &m, mm(p.berth_max_draft_m));
        s.assert((d.clone() + u.clone()).gt(m.clone()));
        proven(&s)
    };
    if !berth_ok {
        violated.push(RULE_INV_BERTH_DRAFT.to_string());
    }

    // INV_CERT_VALIDITY: cert expiry > voyage ETA
    let cert_ok = {
        let s = Solver::new();
        let e = Int::new_const("cert_expiry_ms");
        let t = Int::new_const("voyage_eta_ms");
        pin(&s, &e, p.cert_expiry_ms);
        pin(&s, &t, p.voyage_eta_ms);
        s.assert(e.le(t.clone()));
        proven(&s)
    };
    if !cert_ok {
        violated.push(RULE_INV_CERT_VALIDITY.to_string());
    }

    // INV_PAX_CAP: manifest pax <= certified capacity
    let pax_ok = {
        let s = Solver::new();
        let n = Int::new_const("pax_count");
        let c = Int::new_const("pax_cert_cap");
        pin(&s, &n, i64::from(p.manifest_pax_count));
        pin(&s, &c, i64::from(p.vessel_pax_cert_cap));
        s.assert(n.gt(c.clone()));
        proven(&s)
    };
    if !pax_ok {
        violated.push(RULE_INV_PAX_CAP.to_string());
    }

    // INV_PORT_DAG: every facility has exactly one governing authority and is acyclic
    let dag_ok = p.port_dag_facts.iter().all(|f| {
        let count = i64::try_from(f.governing_authority_count).unwrap_or(i64::MAX);
        let too_few = {
            let s = Solver::new();
            let c = Int::new_const("authority_count");
            pin(&s, &c, count);
            s.assert(c.lt(1));
            proven(&s)
        };
        let too_many = {
            let s = Solver::new();
            let c = Int::new_const("authority_count");
            pin(&s, &c, count);
            s.assert(c.gt(1));
            proven(&s)
        };
        let acyclic = {
            let s = Solver::new();
            let a = Int::new_const("acyclic_flag");
            pin(&s, &a, i64::from(f.acyclic_verified));
            s.assert(a.lt(1));
            proven(&s)
        };
        too_few && too_many && acyclic
    });
    if !dag_ok {
        violated.push(RULE_INV_PORT_DAG.to_string());
    }

    // INV_SANCTION_BLOCK: tier < CRITICAL OR explicit authority override
    let sanction_ok = {
        let s = Solver::new();
        let tier = Int::new_const("sanction_tier");
        let ovr = Int::new_const("authority_override");
        pin(&s, &tier, i64::from(p.sanction_risk_tier));
        pin(&s, &ovr, i64::from(p.explicit_authority_override));
        // Negation of the invariant: tier >= CRITICAL AND override == false
        s.assert(tier.ge(i64::from(CRITICAL_SANCTION_THRESHOLD)));
        s.assert(ovr.lt(1));
        proven(&s)
    };
    if !sanction_ok {
        violated.push(RULE_INV_SANCTION_BLOCK.to_string());
    }

    // INV_WEATHER_LIMIT: forecast significant wave height <= vessel class limit
    let wave_inputs_ok = p.forecast_wave_height_m.is_finite()
        && p.vessel_class_max_sig_wave_m.is_finite()
        && p.forecast_wave_height_m >= 0.0;
    let weather_ok = wave_inputs_ok && {
        let s = Solver::new();
        let w = Int::new_const("wave_mm");
        let lim = Int::new_const("wave_limit_mm");
        pin(&s, &w, mm(p.forecast_wave_height_m));
        pin(&s, &lim, mm(p.vessel_class_max_sig_wave_m));
        s.assert(w.gt(lim.clone()));
        proven(&s)
    };
    if !weather_ok {
        violated.push(RULE_INV_WEATHER_LIMIT.to_string());
    }

    violated.sort();
    violated
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::z3_formal::{FacilityGovernanceFact, Z3FormalVerdict, Z3IncrementalSolver};
    use uuid::Uuid;

    fn valid_proposal() -> MaritimeActionProposal {
        MaritimeActionProposal {
            proposal_id: Uuid::from_u128(1),
            vessel_uid: Uuid::from_u128(2),
            berth_uid: Some(Uuid::from_u128(3)),
            cited_uids: vec![Uuid::from_u128(2), Uuid::from_u128(3)],
            vessel_draft_m: 6.2,
            under_keel_clearance_m: 1.5,
            berth_max_draft_m: 9.0,
            manifest_pax_count: 320,
            vessel_pax_cert_cap: 450,
            sanction_risk_tier: 0,
            explicit_authority_override: false,
            forecast_wave_height_m: 1.8,
            vessel_class_max_sig_wave_m: 3.5,
            cert_expiry_ms: 1_900_000_000_000,
            voyage_eta_ms: 1_800_000_000_000,
            port_dag_facts: vec![FacilityGovernanceFact {
                facility_uid: Uuid::from_u128(10),
                governing_authority_count: 1,
                acyclic_verified: true,
            }],
        }
    }

    #[test]
    fn real_z3_decides_sat_then_unsat_for_contradictory_range() {
        let (first, second) = real_z3_range_smoke();
        assert_eq!(first, SatResult::Sat);
        assert_eq!(second, SatResult::Unsat);
    }

    /// The real solver must reach exactly the same per-rule verdicts as the in-repo verifier.
    #[test]
    fn real_z3_agrees_with_pure_rust_verifier_on_every_invariant_family() {
        let mut cases: Vec<(&str, MaritimeActionProposal)> = Vec::new();
        cases.push(("valid", valid_proposal()));

        let mut p = valid_proposal();
        p.vessel_draft_m = 8.4;
        p.manifest_pax_count = 500;
        cases.push(("draft_and_pax", p));

        let mut p = valid_proposal();
        p.sanction_risk_tier = 4;
        cases.push(("sanction_blocked", p));

        let mut p = valid_proposal();
        p.sanction_risk_tier = 4;
        p.explicit_authority_override = true;
        cases.push(("sanction_overridden", p));

        let mut p = valid_proposal();
        p.forecast_wave_height_m = 4.2;
        cases.push(("weather", p));

        let mut p = valid_proposal();
        p.cert_expiry_ms = p.voyage_eta_ms;
        cases.push(("cert_expiry_equals_eta", p));

        let mut p = valid_proposal();
        p.port_dag_facts[0].governing_authority_count = 2;
        cases.push(("dag_multi_parent", p));

        let mut p = valid_proposal();
        p.port_dag_facts[0].governing_authority_count = 0;
        cases.push(("dag_orphan", p));

        let mut p = valid_proposal();
        p.port_dag_facts[0].acyclic_verified = false;
        cases.push(("dag_cycle", p));

        let mut p = valid_proposal();
        p.vessel_draft_m = 7.5;
        p.under_keel_clearance_m = 1.5; // exactly 9.0 == max -> allowed
        cases.push(("draft_exactly_at_limit", p));

        let mut p = valid_proposal();
        p.vessel_draft_m = f32::NAN;
        cases.push(("draft_nan_fail_closed", p));

        let mut old = Z3IncrementalSolver::default();
        for (name, prop) in &cases {
            let reference = old.check_proposal_transaction(prop);
            let real = real_z3_violated_rules(prop);
            assert_eq!(
                real, reference.unsat_core_ids,
                "case `{name}`: real Z3 and pure-Rust verifier disagree"
            );
            assert_eq!(
                real.is_empty(),
                reference.verdict == Z3FormalVerdict::Sat,
                "case `{name}`: verdict mismatch"
            );
        }
    }

    /// The real solver is a live gate: if the reference verifier were ever wrong, the transaction
    /// helper must fail closed instead of allowing the mutation.
    #[test]
    fn transaction_helper_fails_closed_when_reference_verdict_is_wrong() {
        use crate::z3_formal::Z3CheckResult;
        let mut bad = valid_proposal();
        bad.manifest_pax_count = 500; // really violates INV_PAX_CAP
        let lying_reference = Z3CheckResult {
            verdict: Z3FormalVerdict::Sat,
            mutation_allowed: true,
            unsat_core_ids: Vec::new(),
            witnesses: Vec::new(),
            witness_model: std::collections::BTreeMap::new(),
            elapsed_micros: 0,
            smt2_proof_script: String::new(),
            proof_sha256: String::new(),
        };
        let out = Z3IncrementalSolver::cross_check_with_real_z3(&bad, lying_reference);
        assert_eq!(out.verdict, Z3FormalVerdict::UnknownRejected);
        assert!(!out.mutation_allowed);
        assert_eq!(
            out.unsat_core_ids,
            vec!["Z3_REAL_SOLVER_DISAGREEMENT".to_string()]
        );
    }

    /// Non-weakening guarantee: outer-frame custom constraints pushed before a transaction MUST
    /// still reject a proposal even when the 6 core invariants checked by real Z3 are SAT.
    #[test]
    fn real_z3_cross_check_never_weakens_outer_frame_constraints() {
        use crate::z3_formal::NamedSmtConstraint;

        let mut solver = Z3IncrementalSolver::default();
        solver.assert_named(NamedSmtConstraint {
            rule_id: "INV_CUSTOM_STRAIT_CLOSURE".to_string(),
            smt2_expr: "(= 0 1)".to_string(),
            satisfied: false,
            parameter_name: "strait.open".to_string(),
            observed_value: 0.0,
            limit_value: 1.0,
        });

        let valid = valid_proposal();
        // Core rules alone are SAT under real Z3...
        assert!(real_z3_violated_rules(&valid).is_empty());
        // ...but the full transaction MUST remain UNSAT with the outer-frame rule intact.
        let res = solver.check_proposal_transaction(&valid);
        assert_eq!(res.verdict, Z3FormalVerdict::Unsat);
        assert!(!res.mutation_allowed);
        assert_eq!(
            res.unsat_core_ids,
            vec!["INV_CUSTOM_STRAIT_CLOSURE".to_string()]
        );
    }

    /// Static non-exposure guard for `RUSTSEC-2026-0295` (`z3 0.20.2` `ApplyResult::clone` bug):
    /// proves production code in `z3_real.rs` never imports, constructs, or clones `ApplyResult`
    /// or `Tactic` (only `z3::{ast::Int, SatResult, Solver}` is permitted).
    #[test]
    fn z3_real_never_uses_apply_result_or_tactic_rustsec_2026_0295() {
        let src = include_str!("z3_real.rs");
        let prod = src.split("#[cfg(test)]").next().unwrap_or(src);
        assert!(
            !prod.contains("ApplyResult"),
            "z3_real.rs production code must never reference z3::ApplyResult (RUSTSEC-2026-0295)"
        );
        assert!(
            !prod.contains("Tactic"),
            "z3_real.rs production code must never reference z3::Tactic (RUSTSEC-2026-0295)"
        );
    }

    proptest::proptest! {
        #![proptest_config(proptest::prelude::ProptestConfig::with_cases(256))]

        /// Proves across 256 randomized combinations of all 6 maritime invariant families that the
        /// real vendored Z3 solver reaches identical SAT/UNSAT verdicts and identical sorted
        /// `unsat_core_ids` as the pure-Rust linear verifier (zero weakening of prior proofs).
        #[test]
        fn prop_real_z3_matches_pure_rust_verifier_across_all_six_invariants(
            draft_dm in 10u16..180u16,
            ukc_dm in 0u16..40u16,
            berth_max_dm in 20u16..220u16,
            pax in 0u32..1200u32,
            cap in 100u32..1200u32,
            auth_count in 0usize..=3usize,
            acyclic in proptest::prelude::any::<bool>(),
            sanction_tier in 0u8..=5u8,
            auth_override in proptest::prelude::any::<bool>(),
            wave_dm in 0u16..80u16,
            wave_limit_dm in 10u16..60u16,
            cert_delta_ms in -50_000i64..50_000i64,
        ) {
            // Quantize to 0.1 m (100 mm) steps so f32 -> mm conversion is exact on both sides.
            let mut prop = valid_proposal();
            prop.vessel_draft_m = f32::from(draft_dm) / 10.0;
            prop.under_keel_clearance_m = f32::from(ukc_dm) / 10.0;
            prop.berth_max_draft_m = f32::from(berth_max_dm) / 10.0;
            prop.manifest_pax_count = pax;
            prop.vessel_pax_cert_cap = cap;
            prop.port_dag_facts[0].governing_authority_count = auth_count;
            prop.port_dag_facts[0].acyclic_verified = acyclic;
            prop.sanction_risk_tier = sanction_tier;
            prop.explicit_authority_override = auth_override;
            prop.forecast_wave_height_m = f32::from(wave_dm) / 10.0;
            prop.vessel_class_max_sig_wave_m = f32::from(wave_limit_dm) / 10.0;
            prop.cert_expiry_ms = prop.voyage_eta_ms.saturating_add(cert_delta_ms);

            // Compute pure-Rust reference verdict (without real-Z3 cross-check override)
            let mut pure_solver = Z3IncrementalSolver::default();
            pure_solver.push();
            pure_solver.assert_proposal_invariants(&prop);
            let pure_res = pure_solver.check();
            let _ = pure_solver.pop();

            // Compute independent real Z3 verdict
            let real_violated = real_z3_violated_rules(&prop);
            proptest::prop_assert_eq!(
                &real_violated,
                &pure_res.unsat_core_ids,
                "real Z3 violated rules diverged from pure-Rust verifier"
            );

            // Execute full live gated transaction (must never return Z3_REAL_SOLVER_DISAGREEMENT
            // and must preserve exact SAT/UNSAT verdict + mutation_allowed flag)
            let mut gated_solver = Z3IncrementalSolver::default();
            let gated_res = gated_solver.check_proposal_transaction(&prop);
            proptest::prop_assert_eq!(gated_res.verdict, pure_res.verdict);
            proptest::prop_assert_eq!(gated_res.mutation_allowed, pure_res.mutation_allowed);
            proptest::prop_assert_eq!(gated_res.unsat_core_ids, pure_res.unsat_core_ids);
        }
    }
}
