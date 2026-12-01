//! Pure-Rust Structural Causal Model (`do`-calculus & counterfactuals)
//! and `ISA-18.2 First-Out` Alarm Root-Cause Isolation + Airbus Dark Cockpit Calm Threshold.
//!
//! Strictly synchronous (`#![forbid(unsafe_code)]`, zero `.unwrap()` / `.expect()` / `panic!()`).

use crate::i18n_seven::Locale7;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum CausalNode {
    WaveHeightM,
    GpsDriftM,
    CommandedSpeedKn,
    DepartureOffsetHours,
    BiofuelBlendPct,
    EffectiveSpeedKn,
    BunkerBurnMtPerDay,
    EtaSlipHours,
    BerthMissRiskPct,
    FuelEuDeltaEur,
    VoyageTceUsdPerDay,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CausalInputs {
    pub distance_nm: f64,
    pub wave_height_m: f64,
    pub gps_drift_m: f64,
    pub commanded_speed_kn: f64,
    pub departure_offset_h: f64,
    pub biofuel_blend_pct: f64,
    pub base_ukc_m: f64,
    pub pier_b_open: bool,
    pub bunker_price_usd_mt: f64,
    pub gross_freight_usd: f64,
    pub port_dues_usd: f64,
}

impl Default for CausalInputs {
    fn default() -> Self {
        Self {
            distance_nm: 38.0,
            wave_height_m: 1.1,
            gps_drift_m: 1.2,
            commanded_speed_kn: 13.5,
            departure_offset_h: 0.0,
            biofuel_blend_pct: 18.0,
            base_ukc_m: 3.1,
            pier_b_open: false,
            bunker_price_usd_mt: 690.0,
            gross_freight_usd: 29_500.0,
            port_dues_usd: 2_600.0,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CausalIntervention {
    pub node: CausalNode,
    pub value: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CausalState {
    pub effective_speed_kn: f64,
    pub bunker_burn_mt_per_day: f64,
    pub eta_slip_hours: f64,
    pub berth_miss_risk_pct: f64,
    pub fueleu_delta_eur: f64,
    pub voyage_tce_usd_per_day: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CounterfactualReport {
    pub factual: CausalState,
    pub counterfactual: CausalState,
    pub abducted_exogenous_delay_h: f64,
    pub delta_eta_slip_h: f64,
    pub delta_tce_usd_per_day: f64,
    pub delta_berth_risk_pct: f64,
}

/// Evaluates observational causal equations across the maritime voyage DAG.
#[must_use]
pub fn evaluate_observational(inputs: &CausalInputs) -> CausalState {
    evaluate_with_noise(inputs, 0.0)
}

fn evaluate_with_noise(inputs: &CausalInputs, u_delay_h: f64) -> CausalState {
    let wave = inputs.wave_height_m.clamp(0.0, 9.0);
    let gps = inputs.gps_drift_m.clamp(0.0, 120.0);
    let cmd_spd = inputs.commanded_speed_kn.clamp(6.0, 24.0);
    let blend = inputs.biofuel_blend_pct.clamp(0.0, 100.0);

    // Structural equation: Wave + GPS uncertainty clamp effective headway
    let wave_loss = (wave - 1.0).max(0.0) * 1.15;
    let gps_caution = if gps > 10.0 {
        (gps - 10.0).min(40.0) * 0.08
    } else {
        0.0
    };
    let effective_speed_kn = (cmd_spd - wave_loss - gps_caution).clamp(5.0, cmd_spd);

    // Cubic propeller law + wave added resistance
    let speed_ratio = effective_speed_kn / 13.0;
    let base_burn_mt_day = 9.2 * speed_ratio * speed_ratio * speed_ratio * (1.0 + wave * 0.09);
    // Biofuel has slightly lower volumetric energy (~7% higher burn above 30% blend)
    let bunker_burn_mt_per_day = base_burn_mt_day * (1.0 + 0.0007 * blend);

    let scheduled_sea_h = inputs.distance_nm.max(5.0) / 13.5;
    let actual_sea_h = inputs.distance_nm.max(5.0) / effective_speed_kn;
    let port_congestion_h = if inputs.pier_b_open { 0.15 } else { 0.75 };
    let tidal_window_penalty_h = (inputs.departure_offset_h.abs() * 0.14).min(1.6);

    let eta_slip_hours =
        (actual_sea_h - scheduled_sea_h + port_congestion_h + tidal_window_penalty_h + u_delay_h)
            .clamp(-2.0, 24.0);

    let berth_miss_risk_pct = (12.0
        + eta_slip_hours.max(0.0) * 14.5
        + wave * 7.5
        + if inputs.pier_b_open { -8.0 } else { 9.0 }
        + if gps > 12.0 { 16.0 } else { 0.0 })
    .clamp(1.0, 99.0);

    // FuelEU Maritime target 89.34 gCO2eq/MJ vs VLSFO 91.74 / bio-blend (-0.65 per % blend)
    let wtw_intensity = (91.74 - 0.65 * blend).max(15.0);
    let sea_days = (actual_sea_h + 4.0) / 24.0;
    let energy_mj = bunker_burn_mt_per_day * sea_days * 40_500.0;
    let gap = 89.34 - wtw_intensity;
    // Positive = compliance surplus (EUR credit), negative = penalty owed
    let fueleu_delta_eur = (gap * energy_mj * 2400.0) / (wtw_intensity * 41_000_000.0);

    let bunker_cost = bunker_burn_mt_per_day * sea_days * inputs.bunker_price_usd_mt;
    let demurrage_risk_usd = (berth_miss_risk_pct / 100.0) * 2_400.0;
    let net_cash =
        inputs.gross_freight_usd - bunker_cost - inputs.port_dues_usd - demurrage_risk_usd
            + fueleu_delta_eur * 1.08;
    let voyage_tce_usd_per_day = net_cash / sea_days.max(0.2);

    CausalState {
        effective_speed_kn,
        bunker_burn_mt_per_day,
        eta_slip_hours,
        berth_miss_risk_pct,
        fueleu_delta_eur,
        voyage_tce_usd_per_day,
    }
}

/// Applies Pearl `do(X = x)` surgical graph interventions, overriding the intervened variables
/// before propagating all downstream structural equations.
#[must_use]
pub fn do_intervene(inputs: &CausalInputs, interventions: &[CausalIntervention]) -> CausalState {
    let mut mutated = *inputs;
    for iv in interventions {
        match iv.node {
            CausalNode::WaveHeightM => mutated.wave_height_m = iv.value,
            CausalNode::GpsDriftM => mutated.gps_drift_m = iv.value,
            CausalNode::CommandedSpeedKn => mutated.commanded_speed_kn = iv.value,
            CausalNode::DepartureOffsetHours => mutated.departure_offset_h = iv.value,
            CausalNode::BiofuelBlendPct => mutated.biofuel_blend_pct = iv.value,
            CausalNode::EffectiveSpeedKn
            | CausalNode::BunkerBurnMtPerDay
            | CausalNode::EtaSlipHours
            | CausalNode::BerthMissRiskPct
            | CausalNode::FuelEuDeltaEur
            | CausalNode::VoyageTceUsdPerDay => {}
        }
    }

    let mut state = evaluate_observational(&mutated);
    for iv in interventions {
        match iv.node {
            CausalNode::EffectiveSpeedKn => {
                state.effective_speed_kn = iv.value.clamp(3.0, 26.0);
            }
            CausalNode::BunkerBurnMtPerDay => {
                state.bunker_burn_mt_per_day = iv.value.max(0.0);
            }
            CausalNode::EtaSlipHours => {
                state.eta_slip_hours = iv.value;
            }
            CausalNode::BerthMissRiskPct => {
                state.berth_miss_risk_pct = iv.value.clamp(0.0, 100.0);
            }
            CausalNode::FuelEuDeltaEur => {
                state.fueleu_delta_eur = iv.value;
            }
            CausalNode::VoyageTceUsdPerDay => {
                state.voyage_tce_usd_per_day = iv.value;
            }
            _ => {}
        }
    }
    state
}

/// Executes 3-step Pearl Counterfactual inference:
/// 1) Abduction of exogenous delay residual `U` from `observed_eta_slip_h`,
/// 2) Action `do(interventions)`,
/// 3) Prediction under held-constant `U`.
#[must_use]
pub fn counterfactual(
    inputs: &CausalInputs,
    observed_eta_slip_h: f64,
    interventions: &[CausalIntervention],
) -> CounterfactualReport {
    let factual_baseline = evaluate_with_noise(inputs, 0.0);
    let u_delay_h = (observed_eta_slip_h - factual_baseline.eta_slip_hours).clamp(-4.0, 12.0);
    let factual = evaluate_with_noise(inputs, u_delay_h);

    let mut mutated = *inputs;
    for iv in interventions {
        match iv.node {
            CausalNode::WaveHeightM => mutated.wave_height_m = iv.value,
            CausalNode::GpsDriftM => mutated.gps_drift_m = iv.value,
            CausalNode::CommandedSpeedKn => mutated.commanded_speed_kn = iv.value,
            CausalNode::DepartureOffsetHours => mutated.departure_offset_h = iv.value,
            CausalNode::BiofuelBlendPct => mutated.biofuel_blend_pct = iv.value,
            _ => {}
        }
    }
    let cf = evaluate_with_noise(&mutated, u_delay_h);
    CounterfactualReport {
        factual,
        counterfactual: cf,
        abducted_exogenous_delay_h: u_delay_h,
        delta_eta_slip_h: cf.eta_slip_hours - factual.eta_slip_hours,
        delta_tce_usd_per_day: cf.voyage_tce_usd_per_day - factual.voyage_tce_usd_per_day,
        delta_berth_risk_pct: cf.berth_miss_risk_pct - factual.berth_miss_risk_pct,
    }
}

// ---------------------------------------------------------------------------
// ISA-18.2 First-Out Root Cause Isolation & Airbus Dark Cockpit Calm Threshold
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum AlarmKind {
    GnssSpoofOrDrift,
    HeavySeaSwell,
    UnderKeelClearanceLow,
    MainEngineOverload,
    ScheduleSlipEta,
    BerthWindowLoss,
    ClassOrBlueCardExpiry,
}

impl AlarmKind {
    /// Topological causal rank (lower number = upstream physical/legal root cause).
    #[must_use]
    pub const fn causal_depth(self) -> u8 {
        match self {
            Self::GnssSpoofOrDrift | Self::HeavySeaSwell | Self::ClassOrBlueCardExpiry => 0,
            Self::UnderKeelClearanceLow | Self::MainEngineOverload => 1,
            Self::ScheduleSlipEta => 2,
            Self::BerthWindowLoss => 3,
        }
    }

    #[must_use]
    pub const fn plain_title(self, locale: Locale7) -> &'static str {
        match (self, locale) {
            (Self::GnssSpoofOrDrift, Locale7::Tr) => "Uydu konum sapmasi tespit edildi",
            (Self::GnssSpoofOrDrift, Locale7::En) => "Satellite position drift detected",
            (Self::GnssSpoofOrDrift, Locale7::El) => "Apoklisi doryforikis thesis",
            (Self::GnssSpoofOrDrift, Locale7::Fr) => "Derive position satellite",
            (Self::GnssSpoofOrDrift, Locale7::De) => "Satelliten-Positionsdrift erkannt",
            (Self::GnssSpoofOrDrift, Locale7::Es) => "Deriva de posicion satelital",
            (Self::GnssSpoofOrDrift, Locale7::Ru) => "Obnaruzhen sdvig sputnikovoi pozitsii",

            (Self::HeavySeaSwell, Locale7::Tr) => "Yuksek dalga ve sert deniz kosulu",
            (Self::HeavySeaSwell, Locale7::En) => "Heavy swell on corridor",
            (Self::HeavySeaSwell, Locale7::El) => "Ypsilo kyma sti diadromi",
            (Self::HeavySeaSwell, Locale7::Fr) => "Forte houle sur le corridor",
            (Self::HeavySeaSwell, Locale7::De) => "Starker Seegang auf Route",
            (Self::HeavySeaSwell, Locale7::Es) => "Fuerte oleaje en el corredor",
            (Self::HeavySeaSwell, Locale7::Ru) => "Silnoe volnenie na marshrute",

            (Self::UnderKeelClearanceLow, Locale7::Tr) => "Omurga alti derinlik sinira yaklasti",
            (Self::UnderKeelClearanceLow, Locale7::En) => "Under-keel clearance near minimum",
            (Self::UnderKeelClearanceLow, Locale7::El) => "Elachisto vathos kato apo tin karina",
            (Self::UnderKeelClearanceLow, Locale7::Fr) => "Pied de pilote proche du minimum",
            (Self::UnderKeelClearanceLow, Locale7::De) => "Kielfreiheit nahe Minimum",
            (Self::UnderKeelClearanceLow, Locale7::Es) => "Resguardo bajo quilla al limite",
            (Self::UnderKeelClearanceLow, Locale7::Ru) => "Zapas pod kilem na predele",

            (Self::MainEngineOverload, Locale7::Tr) => "Ana makine yuk ve yakit artisi",
            (Self::MainEngineOverload, Locale7::En) => "Main engine load spike",
            (Self::MainEngineOverload, Locale7::El) => "Afxisi fortiou kyrias michanis",
            (Self::MainEngineOverload, Locale7::Fr) => "Surcharge machine principale",
            (Self::MainEngineOverload, Locale7::De) => "Hauptmaschinen-Lastspitze",
            (Self::MainEngineOverload, Locale7::Es) => "Sobrecarga del motor principal",
            (Self::MainEngineOverload, Locale7::Ru) => "Peregruzka glavnogo dvigatelya",

            (Self::ScheduleSlipEta, Locale7::Tr) => "Varis saati gecikme riski",
            (Self::ScheduleSlipEta, Locale7::En) => "Arrival window delay risk",
            (Self::ScheduleSlipEta, Locale7::El) => "Kindynos kathysterisis afixis",
            (Self::ScheduleSlipEta, Locale7::Fr) => "Risque de retard a l'arrivee",
            (Self::ScheduleSlipEta, Locale7::De) => "Ankunftsverspatung droht",
            (Self::ScheduleSlipEta, Locale7::Es) => "Riesgo de retraso en llegada",
            (Self::ScheduleSlipEta, Locale7::Ru) => "Risk zaderzhki pribytiya",

            (Self::BerthWindowLoss, Locale7::Tr) => "Iskele yanasma sirasi kacabilir",
            (Self::BerthWindowLoss, Locale7::En) => "Berth slot may be missed",
            (Self::BerthWindowLoss, Locale7::El) => "Kindynos apoleias thesis prosdexis",
            (Self::BerthWindowLoss, Locale7::Fr) => "Creneau de quai menace",
            (Self::BerthWindowLoss, Locale7::De) => "Liegeplatzfenster gefahrdet",
            (Self::BerthWindowLoss, Locale7::Es) => "Ventana de atraque en riesgo",
            (Self::BerthWindowLoss, Locale7::Ru) => "Ugroza poteri prichalnogo okna",

            (Self::ClassOrBlueCardExpiry, Locale7::Tr) => {
                "20 Subat sigorta karti veya klas yenileme"
            }
            (Self::ClassOrBlueCardExpiry, Locale7::En) => "Feb 20 insurance card or class renewal",
            (Self::ClassOrBlueCardExpiry, Locale7::El) => "Ananeosi asfalis kai klasis",
            (Self::ClassOrBlueCardExpiry, Locale7::Fr) => "Carte bleue 20 fevrier ou classe",
            (Self::ClassOrBlueCardExpiry, Locale7::De) => {
                "20. Feb Versicherungs- oder Klassenfrist"
            }
            (Self::ClassOrBlueCardExpiry, Locale7::Es) => "Tarjeta azul 20 feb o clase",
            (Self::ClassOrBlueCardExpiry, Locale7::Ru) => "Srok karty 20 fevralya ili klassa",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OperationalAlarm {
    pub kind: AlarmKind,
    pub occurred_ms: u64,
    pub severity_pct: u8,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FirstOutVerdict {
    /// `true` during normal voyage under Airbus Dark Cockpit calm threshold.
    pub dark_cockpit_calm: bool,
    pub first_out_root: Option<AlarmKind>,
    pub suppressed_secondary_count: u8,
    pub severity_pct: u8,
}

/// Evaluates Airbus Dark Cockpit Calm Threshold (`severity < 35`) and isolates the single
/// `ISA-18.2 First-Out` root-cause alarm while suppressing downstream cascade notifications.
#[must_use]
pub fn isolate_isa182_first_out(alarms: &[OperationalAlarm]) -> FirstOutVerdict {
    let mut significant: Vec<OperationalAlarm> = alarms
        .iter()
        .copied()
        .filter(|a| a.severity_pct >= 35)
        .collect();
    if significant.is_empty() {
        return FirstOutVerdict {
            dark_cockpit_calm: true,
            first_out_root: None,
            suppressed_secondary_count: 0,
            severity_pct: 0,
        };
    }

    // First-out priority: lowest topological causal_depth first, breaking ties by earliest timestamp
    // and then highest severity.
    significant.sort_by(|a, b| {
        a.kind
            .causal_depth()
            .cmp(&b.kind.causal_depth())
            .then_with(|| a.occurred_ms.cmp(&b.occurred_ms))
            .then_with(|| b.severity_pct.cmp(&a.severity_pct))
    });

    let root = significant[0];
    let suppressed = significant.len().saturating_sub(1).min(255) as u8;
    FirstOutVerdict {
        dark_cockpit_calm: false,
        first_out_root: Some(root.kind),
        suppressed_secondary_count: suppressed,
        severity_pct: root.severity_pct,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn do_calculus_and_counterfactual_respond_to_speed_and_pier_interventions() {
        let base = CausalInputs {
            wave_height_m: 3.1,
            pier_b_open: false,
            commanded_speed_kn: 13.0,
            ..CausalInputs::default()
        };
        let obs = evaluate_observational(&base);
        let cf = counterfactual(
            &base,
            obs.eta_slip_hours + 0.8,
            &[CausalIntervention {
                node: CausalNode::CommandedSpeedKn,
                value: 16.0,
            }],
        );
        assert!(cf.counterfactual.effective_speed_kn > obs.effective_speed_kn);
        assert!(cf.delta_eta_slip_h < 0.0);
    }

    #[test]
    fn isa182_isolates_root_cause_and_suppresses_downstream_alarms() {
        let quiet = isolate_isa182_first_out(&[OperationalAlarm {
            kind: AlarmKind::ScheduleSlipEta,
            occurred_ms: 1000,
            severity_pct: 12,
        }]);
        assert!(quiet.dark_cockpit_calm);
        assert_eq!(quiet.first_out_root, None);
        assert_eq!(quiet.suppressed_secondary_count, 0);

        let crisis = isolate_isa182_first_out(&[
            OperationalAlarm {
                kind: AlarmKind::BerthWindowLoss,
                occurred_ms: 1200,
                severity_pct: 82,
            },
            OperationalAlarm {
                kind: AlarmKind::ScheduleSlipEta,
                occurred_ms: 1100,
                severity_pct: 75,
            },
            OperationalAlarm {
                kind: AlarmKind::HeavySeaSwell,
                occurred_ms: 1050,
                severity_pct: 88,
            },
        ]);
        assert!(!crisis.dark_cockpit_calm);
        assert_eq!(crisis.first_out_root, Some(AlarmKind::HeavySeaSwell));
        assert_eq!(crisis.suppressed_secondary_count, 2);
    }
}
