//! Formal Z3 SMT Maritime Theorem Suite (`03_VERIFICATION_AND_DST_SPEC.md` §1).

use caelus_core::diagnostics::verify_diagnostic_i18n_registry;
use caelus_core::situation_engine::{
    decide_port_entry_z3, optimize_arrival, ArrivalOptimizationInput, EnteredCertificateFact,
    PortEntryDecisionVerdict, PortEntryForecastInput, PortEntryPortInput, PortEntrySituationInput,
    PortEntryVesselInput,
};
use caelus_core::z3_formal::{Z3FormalVerdict, Z3IncrementalSolver};
use caelus_core::z3_maritime_gates::{
    verify_operational_plan_z3, CarbonOperationalPlanInput, CommercialSecretFieldState, ExportMode,
    RULE_M07_PAX_CAP, RULE_M09_VEHICLE_CAP, RULE_M11_STCW_WATCH, RULE_M13_M17_COLREG_R19,
    RULE_M19_BERTH_BEAM, RULE_M19_BERTH_LOA, RULE_M20_M33_M34_CUSTOMS, RULE_M31_REDACTION,
    RULE_M40_UKC_SAFETY,
};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Z3TheoremSuiteReport {
    pub total_theorems_verified: usize,
    pub benchmark_iterations: usize,
    pub max_gate_latency_micros: u64,
    pub p99_gate_latency_micros: u64,
    pub target_ceiling_micros: u64,
    pub i18n_keys_verified: usize,
    pub all_passed: bool,
}

#[must_use]
pub fn canonical_compliant_plan() -> CarbonOperationalPlanInput {
    CarbonOperationalPlanInput {
        vessel_imo: 9552070,
        port_unlocode: "GRPIR".to_string(),
        origin_iso3166: "TR".to_string(),
        dest_iso3166: "GR".to_string(),
        vessel_loa_m: 152.0,
        berth_max_loa_m: 210.0,
        vessel_beam_m: 24.5,
        berth_max_beam_m: 32.0,
        min_port_depth_m: 11.0,
        vessel_draft_m: 6.4,
        squat_m: 0.45,
        wave_heave_m: 0.35,
        required_min_ukc_m: 1.5,
        visibility_nm: 5.0,
        recommended_speed_kn: 18.0,
        effective_speed_kn: 17.2,
        daily_navigation_hours: 10.0,
        assigned_bridge_watches: 1,
        manifest_pax_count: 380,
        vessel_pax_capacity: 550,
        manifest_vehicle_count: 92,
        vessel_car_capacity: 140,
        export_mode: ExportMode::AuthorityTechnical,
        commercial_secret_fields: vec![
            CommercialSecretFieldState {
                field_key: "rebate_tier_eur".to_string(),
                is_redacted: true,
            },
            CommercialSecretFieldState {
                field_key: "ota_net_commission".to_string(),
                is_redacted: true,
            },
        ],
        fal_forms_complete: true,
        manifest_submitted_epoch_ms: 1_796_000_000_000,
        etd_epoch_ms: 1_796_010_800_000,
        manifest_cutoff_lead_ms: 3_600_000,
    }
}

/// Verifies all 9 named Z3 SMT maritime invariants (`M07`, `M09`, `M11`, `M13`/`M17`, `M19` LOA & Beam,
/// `M20`/`M33`/`M34`, `M31`, `M40`) and benchmarks 1,000 incremental checks against the `< 8 ms` budget.
pub fn run_z3_theorem_suite() -> Result<Z3TheoremSuiteReport, String> {
    let i18n_keys_verified = verify_diagnostic_i18n_registry().map_err(str::to_string)?;
    let mut solver = Z3IncrementalSolver::default();
    let iso = "2026-12-02T12:00:00Z";

    // Theorem 0: Compliant baseline plan is SAT
    let base = canonical_compliant_plan();
    let base_verdict = verify_operational_plan_z3(&mut solver, &base, iso);
    if base_verdict.verdict != Z3FormalVerdict::Sat || !base_verdict.mutation_allowed {
        return Err("Z3_THEOREM_BASELINE_EXPECTED_SAT".to_string());
    }

    // Theorem 1a: M19 Berth LOA violation -> UNSAT + diag-z3-berth-loa-exceeded
    let mut p_loa = base.clone();
    p_loa.vessel_loa_m = 225.0;
    let v_loa = verify_operational_plan_z3(&mut solver, &p_loa, iso);
    if v_loa.verdict != Z3FormalVerdict::Unsat
        || !v_loa
            .unsat_core_ids
            .contains(&RULE_M19_BERTH_LOA.to_string())
        || v_loa.diagnostics.first().map(|d| d.diagnostic.i18n_key())
            != Some("diag-z3-berth-loa-exceeded")
    {
        return Err("Z3_THEOREM_M19_LOA_FAILED".to_string());
    }

    // Theorem 1b: M19 Berth Beam violation -> UNSAT
    let mut p_beam = base.clone();
    p_beam.vessel_beam_m = 35.0;
    let v_beam = verify_operational_plan_z3(&mut solver, &p_beam, iso);
    if v_beam.verdict != Z3FormalVerdict::Unsat
        || !v_beam
            .unsat_core_ids
            .contains(&RULE_M19_BERTH_BEAM.to_string())
    {
        return Err("Z3_THEOREM_M19_BEAM_FAILED".to_string());
    }

    // Theorem 1c: M40 UKC Safety violation -> UNSAT + diag-z3-ukc-below-minimum
    let mut p_ukc = base.clone();
    p_ukc.vessel_draft_m = 9.2; // 11.0 - 9.2 - 0.45 - 0.35 = 1.0 < 1.5
    let v_ukc = verify_operational_plan_z3(&mut solver, &p_ukc, iso);
    if v_ukc.verdict != Z3FormalVerdict::Unsat
        || !v_ukc
            .unsat_core_ids
            .contains(&RULE_M40_UKC_SAFETY.to_string())
        || v_ukc.diagnostics.first().map(|d| d.diagnostic.i18n_key())
            != Some("diag-z3-ukc-below-minimum")
    {
        return Err("Z3_THEOREM_M40_UKC_FAILED".to_string());
    }

    // Theorem 2: COLREGs Rule 19 Restricted Visibility (< 2.0 NM) -> speed <= 0.85 * rec_speed
    let mut p_colreg = base.clone();
    p_colreg.visibility_nm = 1.4;
    p_colreg.effective_speed_kn = 16.5; // > 18.0 * 0.85 = 15.3
    let v_colreg = verify_operational_plan_z3(&mut solver, &p_colreg, iso);
    if v_colreg.verdict != Z3FormalVerdict::Unsat
        || !v_colreg
            .unsat_core_ids
            .contains(&RULE_M13_M17_COLREG_R19.to_string())
        || v_colreg
            .diagnostics
            .first()
            .map(|d| d.diagnostic.i18n_key())
            != Some("diag-colreg-rule19-visibility")
    {
        return Err("Z3_THEOREM_COLREG_RULE19_FAILED".to_string());
    }

    // Theorem 3: STCW Watchkeeping Fatigue (> 11.0h requires >= 2 watches)
    let mut p_stcw = base.clone();
    p_stcw.daily_navigation_hours = 12.5;
    p_stcw.assigned_bridge_watches = 1;
    let v_stcw = verify_operational_plan_z3(&mut solver, &p_stcw, iso);
    if v_stcw.verdict != Z3FormalVerdict::Unsat
        || !v_stcw
            .unsat_core_ids
            .contains(&RULE_M11_STCW_WATCH.to_string())
        || v_stcw.diagnostics.first().map(|d| d.diagnostic.i18n_key())
            != Some("diag-stcw-double-watch-required")
    {
        return Err("Z3_THEOREM_STCW_FATIGUE_FAILED".to_string());
    }

    // Theorem 4: Passenger & Vehicle Capacity Envelope (M07, M09)
    let mut p_cap = base.clone();
    p_cap.manifest_pax_count = 600;
    p_cap.manifest_vehicle_count = 160;
    let v_cap = verify_operational_plan_z3(&mut solver, &p_cap, iso);
    if v_cap.verdict != Z3FormalVerdict::Unsat
        || !v_cap.unsat_core_ids.contains(&RULE_M07_PAX_CAP.to_string())
        || !v_cap
            .unsat_core_ids
            .contains(&RULE_M09_VEHICLE_CAP.to_string())
    {
        return Err("Z3_THEOREM_PAX_VEHICLE_CAP_FAILED".to_string());
    }

    // Theorem 5: Commercial Secret Redaction Gate (M31)
    let mut p_sec = base.clone();
    p_sec.commercial_secret_fields[1].is_redacted = false;
    let v_sec = verify_operational_plan_z3(&mut solver, &p_sec, iso);
    if v_sec.verdict != Z3FormalVerdict::Unsat
        || !v_sec
            .unsat_core_ids
            .contains(&RULE_M31_REDACTION.to_string())
    {
        return Err("Z3_THEOREM_M31_REDACTION_FAILED".to_string());
    }

    // Theorem 6: Cross-Border Manifest Cutoff (M20, M33, M34)
    let mut p_cus = base.clone();
    p_cus.fal_forms_complete = false;
    let v_cus = verify_operational_plan_z3(&mut solver, &p_cus, iso);
    if v_cus.verdict != Z3FormalVerdict::Unsat
        || !v_cus
            .unsat_core_ids
            .contains(&RULE_M20_M33_M34_CUSTOMS.to_string())
    {
        return Err("Z3_THEOREM_CUSTOMS_CUTOFF_FAILED".to_string());
    }

    // Theorem 7: Port-Entry Situation Engine dual violation (`M40_UKC` + `CERT_IOPP`)
    let pe_input = PortEntrySituationInput {
        vessel: PortEntryVesselInput {
            imo: Some("9357597".to_string()),
            name: Some("MV VERIFY".to_string()),
            loa_m: Some(180.0),
            beam_m: Some(28.0),
            draft_m: Some(11.2),
            ship_type: Some("container".to_string()),
            gross_tonnage: Some(18_000.0),
            flag_iso2: Some("TR".to_string()),
            block_coeff: Some(0.75),
            approach_speed_kn: Some(6.0),
            fuel_sulphur_pct: Some(0.08),
            certificates: Some(vec![
                EnteredCertificateFact {
                    kind: "load-line".to_string(),
                    present: true,
                    expires_on: Some("2027-06-01".to_string()),
                },
                EnteredCertificateFact {
                    kind: "csscc".to_string(),
                    present: true,
                    expires_on: Some("2027-06-01".to_string()),
                },
                EnteredCertificateFact {
                    kind: "csse".to_string(),
                    present: true,
                    expires_on: Some("2027-06-01".to_string()),
                },
                EnteredCertificateFact {
                    kind: "cssr".to_string(),
                    present: true,
                    expires_on: Some("2027-06-01".to_string()),
                },
                EnteredCertificateFact {
                    kind: "smc".to_string(),
                    present: true,
                    expires_on: Some("2027-06-01".to_string()),
                },
                EnteredCertificateFact {
                    kind: "issc".to_string(),
                    present: true,
                    expires_on: Some("2027-06-01".to_string()),
                },
                EnteredCertificateFact {
                    kind: "iopp".to_string(),
                    present: true,
                    expires_on: Some("2026-12-17".to_string()),
                },
                EnteredCertificateFact {
                    kind: "iapp".to_string(),
                    present: true,
                    expires_on: Some("2027-06-01".to_string()),
                },
                EnteredCertificateFact {
                    kind: "bwm".to_string(),
                    present: true,
                    expires_on: Some("2027-06-01".to_string()),
                },
                EnteredCertificateFact {
                    kind: "mlc".to_string(),
                    present: true,
                    expires_on: Some("2027-06-01".to_string()),
                },
                EnteredCertificateFact {
                    kind: "bunkers".to_string(),
                    present: true,
                    expires_on: Some("2027-06-01".to_string()),
                },
                EnteredCertificateFact {
                    kind: "wreck".to_string(),
                    present: true,
                    expires_on: Some("2027-06-01".to_string()),
                },
                EnteredCertificateFact {
                    kind: "eu-ihm".to_string(),
                    present: true,
                    expires_on: Some("2027-06-01".to_string()),
                },
            ]),
        },
        port: PortEntryPortInput {
            unlocode: Some("GRPIR".to_string()),
            name: Some("Piraeus".to_string()),
            country_iso2: Some("GR".to_string()),
            in_eca: Some(true),
            berth_max_loa_m: Some(220.0),
            berth_max_beam_m: Some(32.5),
            depth_m: Some(12.57),
            tide_m: Some(0.0),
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
    let pe_res = decide_port_entry_z3(&pe_input);
    if pe_res.verdict != PortEntryDecisionVerdict::NotAllowed
        || pe_res.unsat_core_ids != vec!["CERT_IOPP".to_string(), "M40_UKC".to_string()]
    {
        return Err("Z3_THEOREM_SITUATION_PORT_ENTRY_FAILED".to_string());
    }

    // Theorem 8: Arrival Optimization (`z3::Optimize` berth-close binding case)
    let base_ms: i64 = 1_800_000_000_000;
    let opt_res = optimize_arrival(&ArrivalOptimizationInput {
        distance_nm: 150.0,
        departure_earliest_ms: base_ms,
        departure_latest_ms: Some(base_ms),
        min_speed_kn: 10.0,
        max_speed_kn: 20.0,
        service_speed_kn: 20.0,
        fuel_t_per_nm_at_service_speed: 0.20,
        berth_window_open_ms: base_ms + 8 * 3_600_000,
        berth_window_close_ms: base_ms + 10 * 3_600_000,
        tide_window_open_ms: None,
        tide_window_close_ms: None,
        port_depth_m: 16.0,
        tide_m: 0.5,
        vessel_draft_m: 8.5,
        block_coeff: 0.75,
        required_min_ukc_m: 1.0,
        forecast_hs_m: 1.0,
        forecast_wind_kn: 15.0,
        ship_type: "container".to_string(),
        in_eca: true,
        fuel_sulphur_pct: 0.08,
        compliant_fuel_on_board_t: 80.0,
        days_in_port: 1,
        required_certificates: Vec::new(),
    });
    if opt_res.verdict != PortEntryDecisionVerdict::Allowed
        || opt_res
            .optimal_speed_kn
            .is_none_or(|v| (v - 15.0).abs() > 1e-3)
        || !opt_res
            .binding_constraints
            .contains(&"BERTH_WINDOW_CLOSE".to_string())
    {
        return Err("Z3_THEOREM_ARRIVAL_OPTIMIZE_FAILED".to_string());
    }

    // Benchmark 1,000 incremental Z3 evaluations against the < 8,000 us (< 8 ms) target
    let benchmark_iterations = 1_000usize;
    let mut latencies = Vec::with_capacity(benchmark_iterations);
    for idx in 0..benchmark_iterations {
        let mut cand = base.clone();
        if idx % 2 == 1 {
            cand.visibility_nm = 1.1;
            cand.effective_speed_kn = 17.0;
        }
        let res = verify_operational_plan_z3(&mut solver, &cand, iso);
        latencies.push(res.elapsed_micros);
    }
    latencies.sort_unstable();
    let max_gate_latency_micros = latencies.last().copied().unwrap_or(0);
    let p99_idx = (benchmark_iterations * 99) / 100;
    let p99_gate_latency_micros = latencies.get(p99_idx).copied().unwrap_or(0);
    let target_ceiling_micros = 8_000u64;
    let all_passed = p99_gate_latency_micros < target_ceiling_micros;

    Ok(Z3TheoremSuiteReport {
        total_theorems_verified: 11,
        benchmark_iterations,
        max_gate_latency_micros,
        p99_gate_latency_micros,
        target_ceiling_micros,
        i18n_keys_verified,
        all_passed,
    })
}
