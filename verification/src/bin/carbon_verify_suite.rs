#![forbid(unsafe_code)]
#![deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use caelus_verification::dst_harness::run_full_10k_dst_and_replay_proof;
use caelus_verification::kani_proofs::run_exhaustive_kani_predicates;
use caelus_verification::z3_theorems::run_z3_theorem_suite;
use serde_json::json;

fn main() {
    if let Err(err) = run() {
        eprintln!("CARBON_VERIFICATION_SUITE_FAILED: {err}");
        std::process::exit(1);
    }
}

fn run() -> Result<(), String> {
    let z3 = run_z3_theorem_suite()?;
    let kani = run_exhaustive_kani_predicates()?;
    let dst = run_full_10k_dst_and_replay_proof(0xCAE1_05CA_2B0E_2026)?;

    let report = json!({
        "suite": "CAELUS_CARBON_FORMAL_AND_DST_V1",
        "branch": "feat/carbon-deterministic-core",
        "overallPassed": z3.all_passed && kani.all_passed && dst.all_passed,
        "z3TheoremSuite": z3,
        "kaniBoundedExhaustiveSuite": kani,
        "dst10kSimulationSuite": dst,
    });
    let pretty = serde_json::to_string_pretty(&report).map_err(|e| e.to_string())?;
    println!("{pretty}");

    if !(z3.all_passed && kani.all_passed && dst.all_passed) {
        return Err("one or more formal verification suites failed".to_string());
    }
    Ok(())
}
