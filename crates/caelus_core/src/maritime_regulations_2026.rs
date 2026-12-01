//! 2026 Maritime Regulatory Rule Engine for `caelus_core`:
//! - `100%` EU ETS Maritime (2026): `CO₂ + CH₄ (GWP 28) + N₂O (GWP 265)`
//! - `IMO CII (MEPC.400(83))` 2026 reduction factors & `A–E` rating
//! - `IMO MASS Code` Goal/Equivalency-Based Principle (EBP) audit trail
//! - `IMO MSW / EMSWe` FAL pre-arrival output
//! - `EMSA THETIS` / `Paris MoU WGB` (White-Grey-Black) / `Equasis`
//! - `IACS UR E26 & UR E27` shipboard cyber resilience gates

pub const GWP100_CH4: f64 = 28.0;
pub const GWP100_N2O: f64 = 265.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EtsVoyageScope {
    IntraEea100Pct,
    ExtraEeaInboundOutbound50Pct,
    NonEea0Pct,
}

impl EtsVoyageScope {
    #[must_use]
    pub const fn leg_factor(self) -> f64 {
        match self {
            Self::IntraEea100Pct => 1.0,
            Self::ExtraEeaInboundOutbound50Pct => 0.5,
            Self::NonEea0Pct => 0.0,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct EuEts2026Input {
    pub reporting_year: u16,
    pub scope: EtsVoyageScope,
    pub fuel_consumed_mt: f64,
    /// Emission factor tCO2 / t fuel (e.g., MGO ~ 3.206, LNG ~ 2.750).
    pub ef_co2_t_per_t: f64,
    /// Unburned methane + slip in tCH4 / t fuel (nonzero for dual-fuel/LNG).
    pub ef_ch4_t_per_t: f64,
    /// Nitrous oxide in tN2O / t fuel.
    pub ef_n2o_t_per_t: f64,
    pub eua_price_eur_per_mt: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct EuEts2026Breakdown {
    pub co2_mt: f64,
    pub ch4_mt: f64,
    pub n2o_mt: f64,
    pub co2e_total_mt: f64,
    pub phase_in_ratio: f64,
    pub leg_scope_ratio: f64,
    pub chargeable_co2e_mt: f64,
    pub allowance_cost_eur: f64,
}

/// Computes EU ETS Maritime liability (100% phase-in + CH4/N2O included from 2026).
#[must_use]
pub fn compute_eu_ets_2026_liability(input: &EuEts2026Input) -> EuEts2026Breakdown {
    let phase_in_ratio = match input.reporting_year {
        0..=2023 => 0.0,
        2024 => 0.40,
        2025 => 0.70,
        _ => 1.00,
    };
    let fuel = input.fuel_consumed_mt.max(0.0);
    let co2_mt = fuel * input.ef_co2_t_per_t.max(0.0);
    // EU ETS includes CH4 and N2O starting 1 Jan 2026.
    let ghg_mult = if input.reporting_year >= 2026 {
        1.0
    } else {
        0.0
    };
    let ch4_mt = fuel * input.ef_ch4_t_per_t.max(0.0) * ghg_mult;
    let n2o_mt = fuel * input.ef_n2o_t_per_t.max(0.0) * ghg_mult;

    let co2e_total_mt = co2_mt + ch4_mt * GWP100_CH4 + n2o_mt * GWP100_N2O;
    let leg_scope_ratio = input.scope.leg_factor();
    let chargeable_co2e_mt = co2e_total_mt * phase_in_ratio * leg_scope_ratio;
    let allowance_cost_eur = chargeable_co2e_mt * input.eua_price_eur_per_mt.max(0.0);

    EuEts2026Breakdown {
        co2_mt,
        ch4_mt,
        n2o_mt,
        co2e_total_mt,
        phase_in_ratio,
        leg_scope_ratio,
        chargeable_co2e_mt,
        allowance_cost_eur,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CiiGrade {
    A,
    B,
    C,
    D,
    E,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ImoCiiMepc400Assessment {
    pub year: u16,
    pub reduction_z_pct: f64,
    pub attained_cii: f64,
    pub required_cii: f64,
    pub ratio: f64,
    pub grade: CiiGrade,
    pub corrective_action_plan_required: bool,
}

/// Evaluates `IMO CII` under `MEPC.400(83)` 2026–2030 trajectory for Ro-Pax / General Cargo.
#[must_use]
pub fn evaluate_imo_cii_mepc400(
    year: u16,
    attained_co2_g: f64,
    capacity_gt_or_dwt: f64,
    distance_nm: f64,
    reference_cii_2019: f64,
    consecutive_d_years: u8,
) -> ImoCiiMepc400Assessment {
    // MEPC.400(83) Z factors: 11% in 2026 stepping ~2.625%/yr through 2030 (21.5%).
    let reduction_z_pct = match year {
        0..=2023 => 5.0,
        2024 => 7.0,
        2025 => 9.0,
        2026 => 11.0,
        2027 => 13.625,
        2028 => 16.25,
        2029 => 18.875,
        _ => 21.5,
    };
    let required_cii = (reference_cii_2019 * (1.0 - reduction_z_pct / 100.0)).max(0.5);
    let work = (capacity_gt_or_dwt.max(100.0) * distance_nm.max(1.0)).max(100.0);
    let attained_cii = attained_co2_g.max(0.0) / work;
    let ratio = attained_cii / required_cii;

    let grade = if ratio <= 0.83 {
        CiiGrade::A
    } else if ratio <= 0.94 {
        CiiGrade::B
    } else if ratio <= 1.07 {
        CiiGrade::C
    } else if ratio <= 1.19 {
        CiiGrade::D
    } else {
        CiiGrade::E
    };

    let corrective_action_plan_required =
        grade == CiiGrade::E || (grade == CiiGrade::D && consecutive_d_years >= 2);

    ImoCiiMepc400Assessment {
        year,
        reduction_z_pct,
        attained_cii,
        required_cii,
        ratio,
        grade,
        corrective_action_plan_required,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MassAutonomyDegree {
    DegreeOneCrewWithDecisionSupport,
    DegreeTwoRemotelyControlledManned,
    DegreeThreeRemotelyControlledUnmanned,
    DegreeFourFullyAutonomous,
}

/// IMO MASS Code Goal / Experience-Building Phase (EBP) Audit Record.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MassCodeEbpAuditRecord {
    pub vessel_imo: String,
    pub autonomy_degree: MassAutonomyDegree,
    pub ebp_trial_permit_id: String,
    pub roc_operator_certified: bool,
    pub human_override_latency_ms: u32,
    pub colregs_fallback_verified: bool,
    pub ebp_compliant: bool,
    pub audit_digest: String,
}

#[must_use]
pub fn build_mass_ebp_audit_record(
    vessel_imo: &str,
    autonomy_degree: MassAutonomyDegree,
    ebp_trial_permit_id: &str,
    roc_operator_certified: bool,
    human_override_latency_ms: u32,
    colregs_fallback_verified: bool,
) -> MassCodeEbpAuditRecord {
    let latency_ok = match autonomy_degree {
        MassAutonomyDegree::DegreeOneCrewWithDecisionSupport => true,
        _ => human_override_latency_ms <= 1500 && roc_operator_certified,
    };
    let ebp_compliant =
        latency_ok && colregs_fallback_verified && !ebp_trial_permit_id.trim().is_empty();

    let payload = format!(
        "{}|{}|{:?}|{}|{}|{}",
        vessel_imo,
        ebp_trial_permit_id,
        autonomy_degree,
        roc_operator_certified,
        human_override_latency_ms,
        ebp_compliant
    );
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for b in payload.bytes() {
        hash ^= u64::from(b);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }

    MassCodeEbpAuditRecord {
        vessel_imo: vessel_imo.to_string(),
        autonomy_degree,
        ebp_trial_permit_id: ebp_trial_permit_id.to_string(),
        roc_operator_certified,
        human_override_latency_ms,
        colregs_fallback_verified,
        ebp_compliant,
        audit_digest: format!("mass-ebp-{hash:016x}"),
    }
}

/// IMO Maritime Single Window (MSW) / European Maritime Single Window (EMSWe) pre-arrival notice.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EmswePreArrivalOutput {
    pub unlocode: String,
    pub vessel_imo: String,
    pub eta_utc: String,
    pub fal_1_general_decl: bool,
    pub fal_5_crew_list: bool,
    pub fal_6_passenger_list: bool,
    pub security_isps_lead_hours: u16,
    pub waste_notification_submitted: bool,
    pub msw_ready_for_port_clearance: bool,
}

#[must_use]
#[allow(clippy::too_many_arguments)]
pub fn evaluate_emswe_msw_prearrival(
    unlocode: &str,
    vessel_imo: &str,
    eta_utc: &str,
    fal_1: bool,
    fal_5_crew: bool,
    fal_6_pax: bool,
    isps_lead_hours: u16,
    waste_decl: bool,
) -> EmswePreArrivalOutput {
    let msw_ready = fal_1 && fal_5_crew && fal_6_pax && waste_decl && isps_lead_hours >= 24;
    EmswePreArrivalOutput {
        unlocode: unlocode.to_string(),
        vessel_imo: vessel_imo.to_string(),
        eta_utc: eta_utc.to_string(),
        fal_1_general_decl: fal_1,
        fal_5_crew_list: fal_5_crew,
        fal_6_passenger_list: fal_6_pax,
        security_isps_lead_hours: isps_lead_hours,
        waste_notification_submitted: waste_decl,
        msw_ready_for_port_clearance: msw_ready,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ParisMouWgbList {
    White,
    Grey,
    Black,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ThetisInspectionWindow {
    LowRiskNoImmediatePsc,
    StandardWindowPriorityII,
    MandatoryInspectionPriorityI,
}

/// EMSA THETIS / Paris MoU WGB / Equasis vessel risk summary.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ThetisEquasisRiskProfile {
    pub flag_iso2: String,
    pub wgb_list: ParisMouWgbList,
    pub ro_high_performance: bool,
    pub equasis_company_performance_score: u8,
    pub deficiencies_36m: u8,
    pub detentions_36m: u8,
    pub thetis_window: ThetisInspectionWindow,
    pub company_risk_tier: &'static str,
}

#[must_use]
pub fn evaluate_thetis_equasis_profile(
    flag_iso2: &str,
    wgb_list: ParisMouWgbList,
    ro_high_performance: bool,
    deficiencies_36m: u8,
    detentions_36m: u8,
) -> ThetisEquasisRiskProfile {
    let flag_pts: u16 = match wgb_list {
        ParisMouWgbList::White => 0,
        ParisMouWgbList::Grey => 2,
        ParisMouWgbList::Black => 4,
    };
    let ro_pts: u16 = if ro_high_performance { 0 } else { 2 };
    let det_pts: u16 = u16::from(detentions_36m) * 3;
    let total_risk = flag_pts + ro_pts + det_pts + u16::from(deficiencies_36m / 3);

    let thetis_window =
        if detentions_36m >= 1 || wgb_list == ParisMouWgbList::Black || total_risk >= 6 {
            ThetisInspectionWindow::MandatoryInspectionPriorityI
        } else if total_risk >= 3 || wgb_list == ParisMouWgbList::Grey {
            ThetisInspectionWindow::StandardWindowPriorityII
        } else {
            ThetisInspectionWindow::LowRiskNoImmediatePsc
        };

    let company_score = 100u8.saturating_sub((total_risk.min(12) as u8) * 7);
    let company_risk_tier = if company_score >= 85 {
        "High Performance (White/Low Risk)"
    } else if company_score >= 60 {
        "Medium Risk"
    } else {
        "Low / Elevated PSC Scrutiny"
    };

    ThetisEquasisRiskProfile {
        flag_iso2: flag_iso2.to_uppercase(),
        wgb_list,
        ro_high_performance,
        equasis_company_performance_score: company_score,
        deficiencies_36m,
        detentions_36m,
        thetis_window,
        company_risk_tier,
    }
}

/// IACS UR E26 (Shipboard Cyber Resilience) & UR E27 (Equipment Suppliers) checklist.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IacsUrE26E27Input {
    pub identify_asset_inventory: bool,
    pub protect_ot_it_segmentation: bool,
    pub detect_siem_anomaly_alerts: bool,
    pub respond_incident_playbook: bool,
    pub recover_offline_bridge_backup: bool,
    pub ur_e27_type_approved_components: bool,
    pub sbom_verified_signed: bool,
}

impl Default for IacsUrE26E27Input {
    fn default() -> Self {
        Self {
            identify_asset_inventory: true,
            protect_ot_it_segmentation: true,
            detect_siem_anomaly_alerts: true,
            respond_incident_playbook: true,
            recover_offline_bridge_backup: true,
            ur_e27_type_approved_components: true,
            sbom_verified_signed: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IacsUrE26E27Verdict {
    pub ur_e26_compliant: bool,
    pub ur_e27_compliant: bool,
    pub readiness_pct: u8,
    pub missing_controls: Vec<&'static str>,
}

#[must_use]
pub fn evaluate_iacs_ur_e26_e27(input: &IacsUrE26E27Input) -> IacsUrE26E27Verdict {
    let controls = [
        (
            input.identify_asset_inventory,
            "E26-Identify: CBS Asset Inventory",
        ),
        (
            input.protect_ot_it_segmentation,
            "E26-Protect: OT/IT Firewall Segmentation",
        ),
        (
            input.detect_siem_anomaly_alerts,
            "E26-Detect: Bridge/ECDIS Anomaly Logging",
        ),
        (
            input.respond_incident_playbook,
            "E26-Respond: Cyber Contingency Drill",
        ),
        (
            input.recover_offline_bridge_backup,
            "E26-Recover: Offline Navigation Restore",
        ),
        (
            input.ur_e27_type_approved_components,
            "E27: Supplier System Security Approval",
        ),
        (
            input.sbom_verified_signed,
            "E27: Signed SBOM & Hardening Baseline",
        ),
    ];
    let mut missing = Vec::new();
    let mut passed = 0u16;
    for &(ok, label) in &controls {
        if ok {
            passed += 1;
        } else {
            missing.push(label);
        }
    }
    let ur_e26_compliant = input.identify_asset_inventory
        && input.protect_ot_it_segmentation
        && input.detect_siem_anomaly_alerts
        && input.respond_incident_playbook
        && input.recover_offline_bridge_backup;
    let ur_e27_compliant = input.ur_e27_type_approved_components && input.sbom_verified_signed;
    let readiness_pct = ((passed * 100) / 7) as u8;

    IacsUrE26E27Verdict {
        ur_e26_compliant,
        ur_e27_compliant,
        readiness_pct,
        missing_controls: missing,
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct MaritimeRegulations2026Report {
    pub eu_ets: EuEts2026Breakdown,
    pub imo_cii: ImoCiiMepc400Assessment,
    pub mass_ebp: MassCodeEbpAuditRecord,
    pub emswe_msw: EmswePreArrivalOutput,
    pub thetis_equasis: ThetisEquasisRiskProfile,
    pub cyber_e26_e27: IacsUrE26E27Verdict,
    pub full_dispatch_clearance: bool,
}

#[must_use]
pub fn evaluate_maritime_regulations_2026(
    ets_in: &EuEts2026Input,
    cii: ImoCiiMepc400Assessment,
    mass_ebp: MassCodeEbpAuditRecord,
    emswe_msw: EmswePreArrivalOutput,
    thetis_equasis: ThetisEquasisRiskProfile,
    cyber_in: &IacsUrE26E27Input,
) -> MaritimeRegulations2026Report {
    let eu_ets = compute_eu_ets_2026_liability(ets_in);
    let cyber_e26_e27 = evaluate_iacs_ur_e26_e27(cyber_in);
    let full_dispatch_clearance = emswe_msw.msw_ready_for_port_clearance
        && mass_ebp.ebp_compliant
        && cyber_e26_e27.ur_e26_compliant
        && cyber_e26_e27.ur_e27_compliant
        && !cii.corrective_action_plan_required
        && thetis_equasis.wgb_list != ParisMouWgbList::Black;

    MaritimeRegulations2026Report {
        eu_ets,
        imo_cii: cii,
        mass_ebp,
        emswe_msw,
        thetis_equasis,
        cyber_e26_e27,
        full_dispatch_clearance,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn eu_ets_2026_includes_100pct_phase_in_and_ch4_n2o_gwp() {
        let mgo = compute_eu_ets_2026_liability(&EuEts2026Input {
            reporting_year: 2026,
            scope: EtsVoyageScope::IntraEea100Pct,
            fuel_consumed_mt: 100.0,
            ef_co2_t_per_t: 3.206,
            ef_ch4_t_per_t: 0.002,
            ef_n2o_t_per_t: 0.0005,
            eua_price_eur_per_mt: 75.0,
        });
        assert!((mgo.phase_in_ratio - 1.0).abs() < 1e-9);
        // 320.6 CO2 + 0.2*28 (5.6 CH4e) + 0.05*265 (13.25 N2Oe) = 339.45 mt CO2e
        assert!((mgo.co2e_total_mt - 339.45).abs() < 1e-6);
        assert!((mgo.allowance_cost_eur - 339.45 * 75.0).abs() < 1e-4);

        let y2025 = compute_eu_ets_2026_liability(&EuEts2026Input {
            reporting_year: 2025,
            scope: EtsVoyageScope::ExtraEeaInboundOutbound50Pct,
            fuel_consumed_mt: 100.0,
            ef_co2_t_per_t: 3.206,
            ef_ch4_t_per_t: 0.002,
            ef_n2o_t_per_t: 0.0005,
            eua_price_eur_per_mt: 75.0,
        });
        assert!((y2025.phase_in_ratio - 0.70).abs() < 1e-9);
        assert!((y2025.ch4_mt).abs() < 1e-9);
    }

    #[test]
    fn integrated_2026_maritime_compliance_stack_gates_clearance() {
        let cii = evaluate_imo_cii_mepc400(2026, 2_800_000_000.0, 4_200.0, 62_000.0, 12.2, 0);
        assert!((cii.reduction_z_pct - 11.0).abs() < 1e-9);
        assert!(matches!(cii.grade, CiiGrade::A | CiiGrade::B | CiiGrade::C));

        let mass = build_mass_ebp_audit_record(
            "9876543",
            MassAutonomyDegree::DegreeOneCrewWithDecisionSupport,
            "IMO-EBP-AEGEAN-2026",
            true,
            450,
            true,
        );
        let msw = evaluate_emswe_msw_prearrival(
            "GRSMI",
            "9876543",
            "2026-04-02T09:00:00Z",
            true,
            true,
            true,
            30,
            true,
        );
        let thetis = evaluate_thetis_equasis_profile("TR", ParisMouWgbList::White, true, 1, 0);
        let report = evaluate_maritime_regulations_2026(
            &EuEts2026Input {
                reporting_year: 2026,
                scope: EtsVoyageScope::ExtraEeaInboundOutbound50Pct,
                fuel_consumed_mt: 18.0,
                ef_co2_t_per_t: 3.206,
                ef_ch4_t_per_t: 0.0001,
                ef_n2o_t_per_t: 0.00018,
                eua_price_eur_per_mt: 75.0,
            },
            cii,
            mass,
            msw,
            thetis,
            &IacsUrE26E27Input::default(),
        );
        assert!(report.full_dispatch_clearance);
        assert_eq!(report.cyber_e26_e27.readiness_pct, 100);
    }
}
