//! Z3 evidence published by the edge `/api/v1/invariants` endpoint.
//!
//! Cloudflare Workers cannot run Z3, so the edge shows the results Z3 produced on fixed reference
//! cases. This test re-runs every case with the linked Z3 on every `cargo test` and fails if the
//! committed file no longer matches (verdict, required unsat-core rules, SMT-LIB2 script hash).
//!
//! Regenerate after changing a rule or a case:
//! `CAELUS_WRITE_Z3_EVIDENCE=1 cargo test -p caelus_core --test z3_evidence`

use caelus_core::situation_engine::{
    decide_port_entry_z3, EnteredCertificateFact, PortEntryDecisionVerdict, PortEntryForecastInput,
    PortEntryPortInput, PortEntrySituationInput, PortEntryVesselInput,
};
use caelus_core::z3_formal::{
    z3_solver_version, FacilityGovernanceFact, MaritimeActionProposal, Z3FormalVerdict,
    Z3IncrementalSolver, RULE_INV_BERTH_DRAFT, RULE_INV_PAX_CAP,
};
use caelus_core::z3_maritime_gates::{
    verify_operational_plan_z3, CarbonOperationalPlanInput, CommercialSecretFieldState, ExportMode,
    RULE_M13_M17_COLREG_R19, RULE_M19_BERTH_LOA, RULE_M31_REDACTION, RULE_M40_UKC_SAFETY,
};
use caelus_core::z3_route_feasibility::{check_route_feasibility, reference_route_cases};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use uuid::Uuid;

const EVIDENCE_REL_PATH: &str = "../../functions/api/v1/_z3_evidence.json";

fn sha(s: &str) -> String {
    hex::encode(Sha256::digest(s.as_bytes()))
}

fn proposal() -> MaritimeActionProposal {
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

fn plan() -> CarbonOperationalPlanInput {
    CarbonOperationalPlanInput {
        vessel_imo: 9_000_001,
        port_unlocode: "XXAAA".to_string(),
        origin_iso3166: "TR".to_string(),
        dest_iso3166: "GR".to_string(),
        vessel_loa_m: 145.0,
        berth_max_loa_m: 200.0,
        vessel_beam_m: 24.0,
        berth_max_beam_m: 32.0,
        min_port_depth_m: 10.5,
        vessel_draft_m: 6.2,
        squat_m: 0.45,
        wave_heave_m: 0.35,
        required_min_ukc_m: 1.5,
        visibility_nm: 4.5,
        recommended_speed_kn: 18.0,
        effective_speed_kn: 17.5,
        daily_navigation_hours: 9.5,
        assigned_bridge_watches: 1,
        manifest_pax_count: 340,
        vessel_pax_capacity: 500,
        manifest_vehicle_count: 85,
        vessel_car_capacity: 120,
        export_mode: ExportMode::AuthorityTechnical,
        commercial_secret_fields: vec![CommercialSecretFieldState {
            field_key: "agency_commission_pct".to_string(),
            is_redacted: true,
        }],
        fal_forms_complete: true,
        manifest_submitted_epoch_ms: 1_796_000_000_000,
        etd_epoch_ms: 1_796_007_200_000,
        manifest_cutoff_lead_ms: 3_600_000,
    }
}

fn verdict_str(v: Z3FormalVerdict) -> &'static str {
    v.as_str()
}

fn round2(x: f64) -> f64 {
    (x * 100.0).round() / 100.0
}

/// Builds the evidence document by running every reference case through Z3.
fn build_evidence() -> Value {
    let mut cases = Vec::new();

    // 1. Proposal invariants (6 rule families).
    let mut solver = Z3IncrementalSolver::default();
    let ok = solver.check_proposal_transaction(&proposal());
    cases.push(json!({
        "id": "invariants_valid_proposal",
        "kind": "proposal_invariants",
        "description": "Berth draft, passenger cap, port authority graph, sanctions, wave limit and certificate validity all hold.",
        "expected": "SAT",
        "required_core": [],
        "verdict": verdict_str(ok.verdict),
        "unsat_core": ok.unsat_core_ids,
        "smt2_sha256": sha(&ok.smt2_proof_script),
    }));
    let mut bad = proposal();
    bad.vessel_draft_m = 8.4;
    bad.manifest_pax_count = 500;
    let res = solver.check_proposal_transaction(&bad);
    cases.push(json!({
        "id": "invariants_overdraft_and_overbooked",
        "kind": "proposal_invariants",
        "description": "8.4 m draft + 1.5 m clearance exceeds a 9.0 m berth, and 500 passengers exceed a 450 certificate.",
        "expected": "UNSAT",
        "required_core": [RULE_INV_BERTH_DRAFT, RULE_INV_PAX_CAP],
        "verdict": verdict_str(res.verdict),
        "unsat_core": res.unsat_core_ids,
        "smt2_sha256": sha(&res.smt2_proof_script),
    }));

    // 2. Operational plan gates (integer millimetre / centi-knot units).
    let iso = "2026-12-12T00:00:00Z";
    let ok = verify_operational_plan_z3(&mut solver, &plan(), iso);
    cases.push(json!({
        "id": "operational_plan_baseline",
        "kind": "operational_plan_gates",
        "description": "Berth length and beam, under-keel clearance, COLREGs Rule 19, STCW watches, capacities, redaction and customs cut-off all hold.",
        "expected": "SAT",
        "required_core": [],
        "verdict": verdict_str(ok.verdict),
        "unsat_core": ok.unsat_core_ids,
        "smt2_sha256": sha(&ok.smt2_proof_script),
    }));
    let mut bad = plan();
    bad.vessel_loa_m = 215.0;
    bad.vessel_draft_m = 9.0;
    bad.visibility_nm = 1.2;
    bad.commercial_secret_fields[0].is_redacted = false;
    let res = verify_operational_plan_z3(&mut solver, &bad, iso);
    cases.push(json!({
        "id": "operational_plan_four_violations",
        "kind": "operational_plan_gates",
        "description": "Too long for the berth, too deep for the port, too fast in fog and an unredacted commercial field.",
        "expected": "UNSAT",
        "required_core": [RULE_M19_BERTH_LOA, RULE_M40_UKC_SAFETY, RULE_M13_M17_COLREG_R19, RULE_M31_REDACTION],
        "verdict": verdict_str(res.verdict),
        "unsat_core": res.unsat_core_ids,
        "smt2_sha256": sha(&res.smt2_proof_script),
    }));

    // 3. Route feasibility (unknown departure time and leg speeds, nonlinear squat and fuel).
    for (id, description, input, expected, required) in reference_route_cases() {
        let res = check_route_feasibility(&input);
        let plan = res.plan.as_ref().map(|p| {
            json!({
                "departure_after_earliest_min": ((p.departure_ms - input.earliest_departure_ms) as f64 / 60_000.0).round(),
                "arrival_after_earliest_min": ((p.arrival_ms - input.earliest_departure_ms) as f64 / 60_000.0).round(),
                "total_fuel_t": round2(p.total_fuel_t),
                "rechecked_in_rust": p.rechecked_in_rust,
                "legs": p.legs.iter().map(|l| json!({
                    "leg_id": l.leg_id,
                    "speed_kn": round2(l.speed_kn),
                    "ukc_m": round2(l.ukc_m),
                })).collect::<Vec<_>>(),
            })
        });
        cases.push(json!({
            "id": id,
            "kind": "route_feasibility",
            "description": description,
            "expected": verdict_str(expected),
            "required_core": required,
            "verdict": verdict_str(res.verdict),
            "unsat_core": res.unsat_core_ids,
            "smt2_sha256": res.smt2_sha256,
            "elapsed_micros": res.elapsed_micros,
            "plan": plan,
        }));
    }

    // 4. Port-entry situation engine (M19, M40 UKC, weather, ECA, statutory certificates).
    let certs = |iopp_exp: &str| {
        [
            "load-line",
            "csscc",
            "csse",
            "cssr",
            "smc",
            "issc",
            "iapp",
            "bwm",
            "mlc",
            "bunkers",
            "wreck",
            "eu-ihm",
        ]
        .into_iter()
        .map(|k| EnteredCertificateFact {
            kind: k.to_string(),
            present: true,
            expires_on: Some("2027-06-01".to_string()),
        })
        .chain(std::iter::once(EnteredCertificateFact {
            kind: "iopp".to_string(),
            present: true,
            expires_on: Some(iopp_exp.to_string()),
        }))
        .collect::<Vec<_>>()
    };
    let pe_ok_in = PortEntrySituationInput {
        vessel: PortEntryVesselInput {
            imo: Some("9357597".to_string()),
            name: Some("MV REF".to_string()),
            loa_m: Some(180.0),
            beam_m: Some(28.0),
            draft_m: Some(8.5),
            ship_type: Some("container".to_string()),
            gross_tonnage: Some(18_000.0),
            flag_iso2: Some("TR".to_string()),
            block_coeff: Some(0.75),
            approach_speed_kn: Some(6.0),
            fuel_sulphur_pct: Some(0.08),
            certificates: Some(certs("2027-06-01")),
        },
        port: PortEntryPortInput {
            unlocode: Some("GRPIR".to_string()),
            name: Some("Piraeus".to_string()),
            country_iso2: Some("GR".to_string()),
            in_eca: Some(true),
            berth_max_loa_m: Some(220.0),
            berth_max_beam_m: Some(32.5),
            depth_m: Some(12.5),
            tide_m: Some(0.2),
            required_min_ukc_m: Some(1.0),
        },
        eta_date: Some("2026-12-20".to_string()),
        eta_epoch_ms: None,
        days_in_port: Some(2),
        forecast_at_eta: PortEntryForecastInput {
            hs_m: Some(1.0),
            wind_kn: Some(18.0),
        },
    };
    let pe_ok = decide_port_entry_z3(&pe_ok_in);
    cases.push(json!({
        "id": "port_entry_piraeus_compliant",
        "kind": "port_entry_situation",
        "description": "Container ship at Piraeus passes M19 berth, M40 UKC, weather, ECA sulphur and all applicable statutory certificates.",
        "expected": "SAT",
        "required_core": [],
        "verdict": if pe_ok.verdict == PortEntryDecisionVerdict::Allowed { "SAT" } else { "UNSAT" },
        "unsat_core": pe_ok.unsat_core_ids,
        "smt2_sha256": pe_ok.proof_sha256,
        "elapsed_micros": pe_ok.elapsed_micros,
    }));

    let mut pe_bad_in = pe_ok_in;
    pe_bad_in.vessel.draft_m = Some(11.2);
    pe_bad_in.port.depth_m = Some(12.57);
    pe_bad_in.port.tide_m = Some(0.0);
    pe_bad_in.vessel.certificates = Some(certs("2026-12-17"));
    let pe_bad = decide_port_entry_z3(&pe_bad_in);
    cases.push(json!({
        "id": "port_entry_piraeus_ukc_and_iopp_violation",
        "kind": "port_entry_situation",
        "description": "Draft 11.2 m exceeds available 10.8 m (M40_UKC) and IOPP expires 3 days before arrival (CERT_IOPP).",
        "expected": "UNSAT",
        "required_core": ["CERT_IOPP", "M40_UKC"],
        "verdict": if pe_bad.verdict == PortEntryDecisionVerdict::Allowed { "SAT" } else { "UNSAT" },
        "unsat_core": pe_bad.unsat_core_ids,
        "smt2_sha256": pe_bad.proof_sha256,
        "elapsed_micros": pe_bad.elapsed_micros,
    }));

    let all_as_expected = cases.iter().all(case_as_expected);
    json!({
        "generator": "crates/caelus_core/tests/z3_evidence.rs",
        "solver": "Z3",
        "z3_version": z3_solver_version(),
        "all_as_expected": all_as_expected,
        "cases": cases,
    })
}

fn case_as_expected(case: &Value) -> bool {
    let verdict_ok = case["verdict"] == case["expected"];
    let core: Vec<&str> = case["unsat_core"]
        .as_array()
        .map(|a| a.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default();
    let required_ok = case["required_core"].as_array().is_some_and(|req| {
        req.iter()
            .filter_map(Value::as_str)
            .all(|r| core.contains(&r))
    });
    let plan_ok = case["plan"].is_null() || case["plan"]["rechecked_in_rust"] == json!(true);
    verdict_ok && required_ok && plan_ok
}

#[test]
fn committed_z3_evidence_matches_a_fresh_z3_run() {
    let fresh = build_evidence();
    assert_eq!(
        fresh["all_as_expected"],
        json!(true),
        "a reference case did not give the expected Z3 result:\n{}",
        serde_json::to_string_pretty(&fresh).unwrap_or_default()
    );

    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(EVIDENCE_REL_PATH);
    if std::env::var("CAELUS_WRITE_Z3_EVIDENCE").as_deref() == Ok("1") {
        let text = serde_json::to_string_pretty(&fresh).expect("serialize evidence") + "\n";
        std::fs::write(&path, text).expect("write evidence");
        return;
    }

    let committed: Value =
        serde_json::from_str(&std::fs::read_to_string(&path).expect("read committed Z3 evidence"))
            .expect("parse committed Z3 evidence");
    let fresh_cases = fresh["cases"].as_array().expect("fresh cases");
    let committed_cases = committed["cases"].as_array().expect("committed cases");
    assert_eq!(
        fresh_cases.len(),
        committed_cases.len(),
        "case count changed; regenerate"
    );
    for (f, c) in fresh_cases.iter().zip(committed_cases) {
        for key in [
            "id",
            "kind",
            "expected",
            "verdict",
            "required_core",
            "smt2_sha256",
        ] {
            assert_eq!(
                f[key], c[key],
                "{} differs for case {}; regenerate with CAELUS_WRITE_Z3_EVIDENCE=1",
                key, f["id"]
            );
        }
        assert!(
            case_as_expected(c),
            "committed case {} is not as expected",
            c["id"]
        );
    }
    assert_eq!(committed["all_as_expected"], json!(true));
}
