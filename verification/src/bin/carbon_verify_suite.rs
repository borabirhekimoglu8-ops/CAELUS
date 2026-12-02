#![forbid(unsafe_code)]
#![deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use caelus_verification::dst_harness::run_full_10k_dst_and_replay_proof;
use caelus_verification::kani_proofs::run_exhaustive_kani_predicates;
use caelus_verification::lean4_gate::run_lean4_neuro_symbolic_gate;
use caelus_verification::tla_trace_bridge::run_tla_trace_validation_gate;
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
    let tla = run_tla_trace_validation_gate()?;
    let lean4 = run_lean4_neuro_symbolic_gate()?;

    let overall = z3.all_passed
        && kani.all_passed
        && dst.all_passed
        && tla.tlc_trace_accepted
        && tla.negative_tamper_rejected
        && lean4.all_passed;

    let report = json!({
        "suite": "CAELUS_CARBON_FORMAL_RD_V2",
        "branch": "feat/carbon-formal-rd",
        "overallPassed": overall,
        "z3TheoremSuite": z3,
        "kaniBoundedExhaustiveSuite": kani,
        "dst10kSimulationSuite": dst,
        "tlaTraceValidationSuite": tla,
        "lean4NeuroSymbolicGate": lean4,
    });
    let pretty = serde_json::to_string_pretty(&report).map_err(|e| e.to_string())?;
    println!("{pretty}");

    if !overall {
        return Err("one or more formal R&D verification gates failed".to_string());
    }
    Ok(())
}
