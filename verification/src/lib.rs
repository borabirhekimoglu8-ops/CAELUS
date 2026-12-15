#![forbid(unsafe_code)]
#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]
#![deny(dead_code, unused_imports)]

//! `verification/` — CAELUS OS CARBON Formal Methods (`TLA+/TLC` + `Lean 4` + `Z3` + `Kani` + `libcrux`)
//! & 10,000-Seed Deterministic Simulation Testing (`DST`) Suite.

pub mod dst_harness;
pub mod kani_proofs;
pub mod lean4_gate;
pub mod nvidia_spark_gates;
pub mod tla_trace_bridge;
pub mod z3_theorems;

#[cfg(test)]
mod tests {
    use crate::dst_harness::run_full_10k_dst_and_replay_proof;
    use crate::kani_proofs::run_exhaustive_kani_predicates;
    use crate::lean4_gate::run_lean4_neuro_symbolic_gate;
    use crate::nvidia_spark_gates::run_all_nvidia_spark_mandatory_gates;
    use crate::tla_trace_bridge::run_tla_trace_validation_gate;
    use crate::z3_theorems::run_z3_theorem_suite;

    #[test]
    fn z3_kani_tla_lean4_spark_glb_and_10000_seed_dst_matrix_pass_bit_for_bit() -> Result<(), String>
    {
        let z3 = run_z3_theorem_suite()?;
        assert!(z3.all_passed);
        assert_eq!(z3.total_theorems_verified, 11);
        assert_eq!(z3.i18n_keys_verified, 17);

        let kani = run_exhaustive_kani_predicates()?;
        assert!(kani.all_passed);
        assert!(kani.imo_candidates_exhausted > 9_000_000);

        let dst = run_full_10k_dst_and_replay_proof(0xCAE1_05CA_2B0E_2026)?;
        assert!(dst.all_passed);
        assert!(dst.bit_for_bit_replay_verified);
        assert_eq!(dst.total_iterations, 10_000);

        let tla = run_tla_trace_validation_gate()?;
        assert!(tla.tlc_trace_accepted);
        assert!(tla.negative_tamper_rejected);
        assert_eq!(tla.trace_states_emitted, 17);

        let lean4 = run_lean4_neuro_symbolic_gate()?;
        assert!(lean4.all_passed);

        let nvidia_spark = run_all_nvidia_spark_mandatory_gates()?;
        assert!(nvidia_spark.overall_passed);
        Ok(())
    }
}
