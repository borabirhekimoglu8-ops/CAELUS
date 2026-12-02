//! CARBON Z3 SMT Fail-Closed Maritime Invariants (`03_VERIFICATION_AND_DST_SPEC.md` §1).
//!
//! Pre-compiled incremental Z3 constraint evaluator enforcing `< 8 ms` gate latency and
//! emitting strongly-typed [`DiagnosticEvent`] records with zero raw English prose:
//! 1. Berth Geometric & UKC Safety (`M19`, `M40`)
//! 2. COLREGs Rule 19 Restricted Visibility (`M13`, `M17`)
//! 3. STCW Watchkeeping Fatigue (`M11`)
//! 4. Passenger & Vehicle Capacity Envelope (`M07`, `M09`)
//! 5. Commercial Secret Redaction Gate (`M31`)
//! 6. Customs / Manifest Cutoff & Cross-Border Jurisdiction Gate (`M20`, `M33`, `M34`)

use crate::diagnostics::{CaelusDiagnostic, DiagnosticEvent, ProvenanceEnvelope};
use crate::kani_harnesses::compute_effective_ukc_m;
use crate::z3_formal::{NamedSmtConstraint, Z3FormalVerdict, Z3IncrementalSolver};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

pub const COLREG_RULE19_VISIBILITY_THRESHOLD_NM: f64 = 2.0;
pub const COLREG_SAFE_SPEED_FACTOR: f64 = 0.85;
pub const STCW_DAILY_NAV_LIMIT_HOURS: f64 = 11.0;

pub const RULE_M19_BERTH_LOA: &str = "INV_M19_BERTH_LOA";
pub const RULE_M19_BERTH_BEAM: &str = "INV_M19_BERTH_BEAM";
pub const RULE_M40_UKC_SAFETY: &str = "INV_M40_UKC_SAFETY";
pub const RULE_M13_M17_COLREG_R19: &str = "INV_M13_M17_COLREG_RULE19";
pub const RULE_M11_STCW_WATCH: &str = "INV_M11_STCW_FATIGUE";
pub const RULE_M07_PAX_CAP: &str = "INV_M07_PAX_CAPACITY";
pub const RULE_M09_VEHICLE_CAP: &str = "INV_M09_VEHICLE_CAPACITY";
pub const RULE_M31_REDACTION: &str = "INV_M31_COMMERCIAL_REDACTION";
pub const RULE_M20_M33_M34_CUSTOMS: &str = "INV_M20_M33_M34_CUSTOMS_CUTOFF";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ExportMode {
    InternalCommercial,
    AuthorityTechnical,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CommercialSecretFieldState {
    pub field_key: String,
    pub is_redacted: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CarbonOperationalPlanInput {
    pub vessel_imo: u32,
    pub port_unlocode: String,
    pub origin_iso3166: String,
    pub dest_iso3166: String,
    pub vessel_loa_m: f64,
    pub berth_max_loa_m: f64,
    pub vessel_beam_m: f64,
    pub berth_max_beam_m: f64,
    pub min_port_depth_m: f64,
    pub vessel_draft_m: f64,
    pub squat_m: f64,
    pub wave_heave_m: f64,
    pub required_min_ukc_m: f64,
    pub visibility_nm: f64,
    pub recommended_speed_kn: f64,
    pub effective_speed_kn: f64,
    pub daily_navigation_hours: f64,
    pub assigned_bridge_watches: u8,
    pub manifest_pax_count: u32,
    pub vessel_pax_capacity: u32,
    pub manifest_vehicle_count: u32,
    pub vessel_car_capacity: u32,
    pub export_mode: ExportMode,
    pub commercial_secret_fields: Vec<CommercialSecretFieldState>,
    pub fal_forms_complete: bool,
    pub manifest_submitted_epoch_ms: i64,
    pub etd_epoch_ms: i64,
    pub manifest_cutoff_lead_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaritimeGateVerdict {
    pub verdict: Z3FormalVerdict,
    pub mutation_allowed: bool,
    pub elapsed_micros: u64,
    pub unsat_core_ids: Vec<String>,
    pub smt2_proof_script: String,
    pub proof_sha256: String,
    pub diagnostics: Vec<DiagnosticEvent>,
}

/// Evaluates all CARBON Z3 SMT fail-closed operational invariants inside an isolated `push()`/`pop()` frame.
pub fn verify_operational_plan_z3(
    solver: &mut Z3IncrementalSolver,
    plan: &CarbonOperationalPlanInput,
    observed_at_iso: &str,
) -> MaritimeGateVerdict {
    let canonical_bytes = serde_json::to_vec(plan).unwrap_or_default();
    let payload_sha = hex::encode(Sha256::digest(&canonical_bytes));
    let make_prov = |rule_id: &str| ProvenanceEnvelope {
        source_uri: "Z3_KERNEL://maritime_invariants".to_string(),
        observed_at_iso: observed_at_iso.to_string(),
        sha256: payload_sha.clone(),
        formula_chain: vec![
            "caelus_core::z3_maritime_gates::verify_operational_plan_z3".to_string(),
            rule_id.to_string(),
        ],
    };

    let mut diagnostics = Vec::new();
    solver.push();

    // 1a. M19 Berth LOA: vessel.loa_m <= berth.max_loa_m
    let loa_ok = plan.vessel_loa_m.is_finite()
        && plan.berth_max_loa_m.is_finite()
        && plan.vessel_loa_m > 0.0
        && plan.vessel_loa_m <= plan.berth_max_loa_m + 1e-9;
    solver.assert_named(NamedSmtConstraint {
        rule_id: RULE_M19_BERTH_LOA.to_string(),
        smt2_expr: format!("(<= {:.4} {:.4})", plan.vessel_loa_m, plan.berth_max_loa_m),
        satisfied: loa_ok,
        parameter_name: "vessel.loa_m".to_string(),
        observed_value: plan.vessel_loa_m,
        limit_value: plan.berth_max_loa_m,
    });
    if !loa_ok {
        diagnostics.push(DiagnosticEvent::from_diagnostic(
            CaelusDiagnostic::Z3BerthLoaExceeded {
                vessel_imo: plan.vessel_imo,
                vessel_loa_m: plan.vessel_loa_m,
                berth_max_loa_m: plan.berth_max_loa_m,
                port_unlocode: plan.port_unlocode.clone(),
            },
            make_prov(RULE_M19_BERTH_LOA),
        ));
    }

    // 1b. M19 Berth Beam: vessel.beam_m <= berth.max_beam_m
    let beam_ok = plan.vessel_beam_m.is_finite()
        && plan.berth_max_beam_m.is_finite()
        && plan.vessel_beam_m > 0.0
        && plan.vessel_beam_m <= plan.berth_max_beam_m + 1e-9;
    solver.assert_named(NamedSmtConstraint {
        rule_id: RULE_M19_BERTH_BEAM.to_string(),
        smt2_expr: format!(
            "(<= {:.4} {:.4})",
            plan.vessel_beam_m, plan.berth_max_beam_m
        ),
        satisfied: beam_ok,
        parameter_name: "vessel.beam_m".to_string(),
        observed_value: plan.vessel_beam_m,
        limit_value: plan.berth_max_beam_m,
    });
    if !beam_ok {
        diagnostics.push(DiagnosticEvent::from_diagnostic(
            CaelusDiagnostic::Z3BerthLoaExceeded {
                vessel_imo: plan.vessel_imo,
                vessel_loa_m: plan.vessel_beam_m,
                berth_max_loa_m: plan.berth_max_beam_m,
                port_unlocode: plan.port_unlocode.clone(),
            },
            make_prov(RULE_M19_BERTH_BEAM),
        ));
    }

    // 1c. M40 UKC Safety: (min_port_depth_m - vessel.draft_m - squat_m - wave_heave_m) >= required_min_ukc_m
    let effective_ukc_opt = compute_effective_ukc_m(
        plan.min_port_depth_m,
        plan.vessel_draft_m,
        plan.squat_m,
        plan.wave_heave_m,
    );
    let req_ukc_valid = plan.required_min_ukc_m.is_finite() && plan.required_min_ukc_m >= 0.0;
    let ukc_ok = match effective_ukc_opt {
        Some(eff) if req_ukc_valid => eff + 1e-9 >= plan.required_min_ukc_m,
        _ => false,
    };
    let eff_ukc_val = effective_ukc_opt.unwrap_or(-1.0);
    solver.assert_named(NamedSmtConstraint {
        rule_id: RULE_M40_UKC_SAFETY.to_string(),
        smt2_expr: format!(
            "(>= (- {:.4} {:.4} {:.4} {:.4}) {:.4})",
            plan.min_port_depth_m,
            plan.vessel_draft_m,
            plan.squat_m,
            plan.wave_heave_m,
            plan.required_min_ukc_m
        ),
        satisfied: ukc_ok,
        parameter_name: "effective_ukc_m".to_string(),
        observed_value: eff_ukc_val,
        limit_value: plan.required_min_ukc_m,
    });
    if !ukc_ok {
        diagnostics.push(DiagnosticEvent::from_diagnostic(
            CaelusDiagnostic::Z3UkcBelowMinimum {
                effective_ukc_m: eff_ukc_val,
                required_min_ukc_m: plan.required_min_ukc_m,
                port_unlocode: plan.port_unlocode.clone(),
            },
            make_prov(RULE_M40_UKC_SAFETY),
        ));
    }

    // 2. COLREGs Rule 19 Restricted Visibility (M13, M17):
    // (visibility_nm < 2.0) => (effective_speed_kn <= recommended_speed_kn * 0.85)
    let safe_speed_cap = plan.recommended_speed_kn * COLREG_SAFE_SPEED_FACTOR;
    let vis_inputs_ok = plan.visibility_nm.is_finite()
        && plan.visibility_nm >= 0.0
        && plan.recommended_speed_kn.is_finite()
        && plan.recommended_speed_kn >= 0.0
        && plan.effective_speed_kn.is_finite()
        && plan.effective_speed_kn >= 0.0;
    let colreg_ok = vis_inputs_ok
        && (plan.visibility_nm >= COLREG_RULE19_VISIBILITY_THRESHOLD_NM
            || plan.effective_speed_kn <= safe_speed_cap + 1e-9);
    solver.assert_named(NamedSmtConstraint {
        rule_id: RULE_M13_M17_COLREG_R19.to_string(),
        smt2_expr: format!(
            "(=> (< {:.4} 2.0) (<= {:.4} (* {:.4} 0.85)))",
            plan.visibility_nm, plan.effective_speed_kn, plan.recommended_speed_kn
        ),
        satisfied: colreg_ok,
        parameter_name: "effective_speed_kn".to_string(),
        observed_value: plan.effective_speed_kn,
        limit_value: safe_speed_cap,
    });
    if !colreg_ok {
        diagnostics.push(DiagnosticEvent::from_diagnostic(
            CaelusDiagnostic::ColregRule19Visibility {
                visibility_nm: plan.visibility_nm,
                threshold_nm: COLREG_RULE19_VISIBILITY_THRESHOLD_NM,
                recommended_safe_speed_kn: safe_speed_cap,
            },
            make_prov(RULE_M13_M17_COLREG_R19),
        ));
    }

    // 3. STCW Watchkeeping Fatigue (M11):
    // (daily_navigation_hours > 11.0) => (assigned_bridge_watches >= 2)
    let stcw_ok = plan.daily_navigation_hours.is_finite()
        && (0.0..=24.0).contains(&plan.daily_navigation_hours)
        && (plan.daily_navigation_hours <= STCW_DAILY_NAV_LIMIT_HOURS
            || plan.assigned_bridge_watches >= 2);
    solver.assert_named(NamedSmtConstraint {
        rule_id: RULE_M11_STCW_WATCH.to_string(),
        smt2_expr: format!(
            "(=> (> {:.4} 11.0) (>= {} 2))",
            plan.daily_navigation_hours, plan.assigned_bridge_watches
        ),
        satisfied: stcw_ok,
        parameter_name: "assigned_bridge_watches".to_string(),
        observed_value: f64::from(plan.assigned_bridge_watches),
        limit_value: 2.0,
    });
    if !stcw_ok {
        diagnostics.push(DiagnosticEvent::from_diagnostic(
            CaelusDiagnostic::StcwDoubleWatchRequired {
                daily_nav_hours: plan.daily_navigation_hours,
                stcw_limit_hours: STCW_DAILY_NAV_LIMIT_HOURS,
            },
            make_prov(RULE_M11_STCW_WATCH),
        ));
    }

    // 4a. Passenger Capacity Envelope (M07): manifest.pax_count <= vessel.pax_capacity
    let pax_ok = plan.manifest_pax_count <= plan.vessel_pax_capacity;
    solver.assert_named(NamedSmtConstraint {
        rule_id: RULE_M07_PAX_CAP.to_string(),
        smt2_expr: format!(
            "(<= {} {})",
            plan.manifest_pax_count, plan.vessel_pax_capacity
        ),
        satisfied: pax_ok,
        parameter_name: "manifest.pax_count".to_string(),
        observed_value: f64::from(plan.manifest_pax_count),
        limit_value: f64::from(plan.vessel_pax_capacity),
    });

    // 4b. Vehicle Capacity Envelope (M09): manifest.vehicle_count <= vessel.car_capacity
    let car_ok = plan.manifest_vehicle_count <= plan.vessel_car_capacity;
    solver.assert_named(NamedSmtConstraint {
        rule_id: RULE_M09_VEHICLE_CAP.to_string(),
        smt2_expr: format!(
            "(<= {} {})",
            plan.manifest_vehicle_count, plan.vessel_car_capacity
        ),
        satisfied: car_ok,
        parameter_name: "manifest.vehicle_count".to_string(),
        observed_value: f64::from(plan.manifest_vehicle_count),
        limit_value: f64::from(plan.vessel_car_capacity),
    });

    // 5. Commercial Secret Redaction Gate (M31):
    // (export_mode == AUTHORITY_TECHNICAL) => (forall field in commercial_secret_fields: field.is_redacted == true)
    let unredacted_secrets = if plan.export_mode == ExportMode::AuthorityTechnical {
        plan.commercial_secret_fields
            .iter()
            .filter(|f| !f.is_redacted)
            .count()
    } else {
        0
    };
    let redaction_ok = unredacted_secrets == 0;
    solver.assert_named(NamedSmtConstraint {
        rule_id: RULE_M31_REDACTION.to_string(),
        smt2_expr: format!("(= unredacted_commercial_secret_count {unredacted_secrets} 0)"),
        satisfied: redaction_ok,
        parameter_name: "commercial_secret_fields.unredacted".to_string(),
        observed_value: unredacted_secrets as f64,
        limit_value: 0.0,
    });

    // 6. Customs / Manifest Cutoff & Cross-Border Jurisdiction Checks (M20, M33, M34):
    let cross_border = !plan
        .origin_iso3166
        .trim()
        .eq_ignore_ascii_case(plan.dest_iso3166.trim());
    let cutoff_deadline_ms = plan
        .etd_epoch_ms
        .saturating_sub(plan.manifest_cutoff_lead_ms.max(0));
    let customs_ok = !cross_border
        || (plan.fal_forms_complete && plan.manifest_submitted_epoch_ms <= cutoff_deadline_ms);
    solver.assert_named(NamedSmtConstraint {
        rule_id: RULE_M20_M33_M34_CUSTOMS.to_string(),
        smt2_expr: format!(
            "(=> {cross_border} (and {} (<= {} {cutoff_deadline_ms})))",
            plan.fal_forms_complete, plan.manifest_submitted_epoch_ms
        ),
        satisfied: customs_ok,
        parameter_name: "manifest_submitted_epoch_ms".to_string(),
        observed_value: plan.manifest_submitted_epoch_ms as f64,
        limit_value: cutoff_deadline_ms as f64,
    });
    if !customs_ok {
        diagnostics.push(DiagnosticEvent::from_diagnostic(
            CaelusDiagnostic::FailClosedDataMissing {
                module_id: "M20_M33_M34".to_string(),
                required_source: "IMO_FAL_FORMS_1_5_6_BEFORE_CUTOFF".to_string(),
            },
            make_prov(RULE_M20_M33_M34_CUSTOMS),
        ));
    }

    let z3_res = solver.check();
    let _ = solver.pop();

    MaritimeGateVerdict {
        verdict: z3_res.verdict,
        mutation_allowed: z3_res.mutation_allowed,
        elapsed_micros: z3_res.elapsed_micros,
        unsat_core_ids: z3_res.unsat_core_ids,
        smt2_proof_script: z3_res.smt2_proof_script,
        proof_sha256: z3_res.proof_sha256,
        diagnostics,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn baseline_safe_plan() -> CarbonOperationalPlanInput {
        CarbonOperationalPlanInput {
            vessel_imo: 9552070,
            port_unlocode: "GRPIR".to_string(),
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

    #[test]
    fn z3_maritime_gates_enforce_colreg_stcw_ukc_loa_and_redaction_in_sub_8ms() {
        let mut solver = Z3IncrementalSolver::default();
        let safe = baseline_safe_plan();
        let ok_res = verify_operational_plan_z3(&mut solver, &safe, "2026-12-02T12:00:00Z");
        assert_eq!(ok_res.verdict, Z3FormalVerdict::Sat);
        assert!(ok_res.mutation_allowed);
        assert!(ok_res.diagnostics.is_empty());
        assert!(ok_res.elapsed_micros < 8_000);

        let mut bad = baseline_safe_plan();
        bad.vessel_loa_m = 215.0; // > 200.0 -> M19
        bad.vessel_draft_m = 9.0; // UKC = 10.5 - 9.0 - 0.45 - 0.35 = 0.70 < 1.50 -> M40
        bad.visibility_nm = 1.2; // < 2.0 NM with effective_speed 17.5 > 18*0.85 (15.3) -> M13/M17
        bad.daily_navigation_hours = 13.5; // > 11.0h with 1 watch -> M11
        bad.commercial_secret_fields[0].is_redacted = false; // M31

        let bad_res = verify_operational_plan_z3(&mut solver, &bad, "2026-12-02T12:05:00Z");
        assert_eq!(bad_res.verdict, Z3FormalVerdict::Unsat);
        assert!(!bad_res.mutation_allowed);
        assert!(bad_res.elapsed_micros < 8_000);
        assert_eq!(bad_res.diagnostics.len(), 4);
        assert!(bad_res
            .unsat_core_ids
            .contains(&RULE_M31_REDACTION.to_string()));
    }
}
