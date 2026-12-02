#![forbid(unsafe_code)]
#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]
#![deny(dead_code, unused_imports)]

//! `verification/` — CAELUS OS CARBON Formal Verification (`Z3` + `Kani`) & 10,000-Seed DST Suite.

pub mod dst_harness;
pub mod kani_proofs;
pub mod z3_theorems;

#[cfg(test)]
mod tests {
    use crate::dst_harness::run_full_10k_dst_and_replay_proof;
    use crate::kani_proofs::run_exhaustive_kani_predicates;
    use crate::z3_theorems::run_z3_theorem_suite;

    #[test]
    fn z3_kani_and_10000_seed_dst_matrix_pass_bit_for_bit() -> Result<(), String> {
        let z3 = run_z3_theorem_suite()?;
        assert!(z3.all_passed);
        assert_eq!(z3.total_theorems_verified, 9);

        let kani = run_exhaustive_kani_predicates()?;
        assert!(kani.all_passed);
        assert!(kani.imo_candidates_exhausted > 9_000_000);

        let dst = run_full_10k_dst_and_replay_proof(0xCAE1_05CA_2B0E_2026)?;
        assert!(dst.all_passed);
        assert!(dst.bit_for_bit_replay_verified);
        assert_eq!(dst.total_iterations, 10_000);
        assert_eq!(dst.f1_daemon_disconnects_verified, 2_500);
        assert_eq!(dst.f2_corrupted_m45_csv_rejected, 2_500);
        assert_eq!(dst.f3_vault_bitflips_halted, 2_500);
        assert_eq!(dst.f4_three_pier_crdt_convergences, 2_500);
        Ok(())
    }
}
