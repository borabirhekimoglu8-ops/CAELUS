//! Maritime Compliance (12 IACS, 12 IG P&I + TurkPi, Feb 20 Blue Cards, PSC MoU, FuelEU WtW),
//! 3-Way Decision Desk (*Mevcut / Güvenli / En Karli*), 1-Click Source Receipt, WHO + Pre-Mortem,
//! 3 What-If counterfactual sliders, Zero-Form document parser, and 7-language Captain/Agent brief.
//!
//! Strictly synchronous (`#![forbid(unsafe_code)]`, zero `.unwrap()` / `.expect()` / `panic!()`),
//! zero protocol/engine jargon in all user-facing text.

use crate::causal_scm::{
    counterfactual, evaluate_observational, CausalInputs, CausalIntervention, CausalNode,
    CausalState, FirstOutVerdict,
};
use crate::i18n_seven::Locale7;
use crate::ledger::LedgerSummary;
use crate::spatial_opt::SpeedBunkerQpResult;

// ---------------------------------------------------------------------------
// 12 IACS Classification Societies
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum IacsClass {
    Abs,
    Bv,
    Ccs,
    Crs,
    Dnv,
    Irs,
    Kr,
    Lr,
    ClassNk,
    Prs,
    Rina,
    Rs,
    NonIacsLocal,
}

impl IacsClass {
    /// All 12 International Association of Classification Societies (IACS) members.
    pub const ALL_TWELVE: [Self; 12] = [
        Self::Abs,
        Self::Bv,
        Self::Ccs,
        Self::Crs,
        Self::Dnv,
        Self::Irs,
        Self::Kr,
        Self::Lr,
        Self::ClassNk,
        Self::Prs,
        Self::Rina,
        Self::Rs,
    ];

    #[must_use]
    pub const fn is_iacs_member(self) -> bool {
        !matches!(self, Self::NonIacsLocal)
    }

    #[must_use]
    pub const fn short_code(self) -> &'static str {
        match self {
            Self::Abs => "ABS",
            Self::Bv => "BV",
            Self::Ccs => "CCS",
            Self::Crs => "CRS",
            Self::Dnv => "DNV",
            Self::Irs => "IRS",
            Self::Kr => "KR",
            Self::Lr => "LR",
            Self::ClassNk => "NK",
            Self::Prs => "PRS",
            Self::Rina => "RINA",
            Self::Rs => "RS",
            Self::NonIacsLocal => "LOCAL",
        }
    }

    #[must_use]
    pub const fn full_name(self) -> &'static str {
        match self {
            Self::Abs => "American Bureau of Shipping (ABS)",
            Self::Bv => "Bureau Veritas Marine & Offshore (BV)",
            Self::Ccs => "China Classification Society (CCS)",
            Self::Crs => "Croatian Register of Shipping (CRS)",
            Self::Dnv => "DNV Maritime",
            Self::Irs => "Indian Register of Shipping (IRS)",
            Self::Kr => "Korean Register (KR)",
            Self::Lr => "Lloyd's Register (LR)",
            Self::ClassNk => "Nippon Kaiji Kyokai (ClassNK)",
            Self::Prs => "Polish Register of Shipping (PRS)",
            Self::Rina => "RINA Services",
            Self::Rs => "Russian Maritime Register (RS)",
            Self::NonIacsLocal => "IACS Disi Yerel Klas",
        }
    }

    #[must_use]
    pub const fn psc_risk_reduction_pts(self) -> u8 {
        if self.is_iacs_member() {
            18
        } else {
            0
        }
    }

    #[must_use]
    pub fn parse_hint(text: &str) -> Option<Self> {
        let upper = text.to_ascii_uppercase();
        if upper.contains("DNV") {
            Some(Self::Dnv)
        } else if upper.contains("LLOYD") || upper.contains(" LR ") || upper.ends_with(" LR") {
            Some(Self::Lr)
        } else if upper.contains("BUREAU VERITAS")
            || upper.contains(" BV ")
            || upper.contains(": BV")
        {
            Some(Self::Bv)
        } else if upper.contains("ABS") || upper.contains("AMERICAN BUREAU") {
            Some(Self::Abs)
        } else if upper.contains("CLASSNK") || upper.contains("NIPPON KAIJI") {
            Some(Self::ClassNk)
        } else if upper.contains("RINA") {
            Some(Self::Rina)
        } else if upper.contains("CCS") || upper.contains("CHINA CLASS") {
            Some(Self::Ccs)
        } else if upper.contains("KOREAN REGISTER") || upper.contains(" KR ") {
            Some(Self::Kr)
        } else if upper.contains("CROATIAN") || upper.contains(" CRS ") {
            Some(Self::Crs)
        } else if upper.contains("INDIAN REGISTER") || upper.contains(" IRS ") {
            Some(Self::Irs)
        } else if upper.contains("POLISH REGISTER") || upper.contains(" PRS ") {
            Some(Self::Prs)
        } else if upper.contains("RUSSIAN MARITIME") || upper.contains(" RS ") {
            Some(Self::Rs)
        } else {
            None
        }
    }
}

// ---------------------------------------------------------------------------
// 12 International Group P&I Clubs + TurkPi + 4 Statutory Blue Cards
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum IgPiClub {
    AmericanClub,
    Britannia,
    Gard,
    JapanPi,
    LondonClub,
    NorthStandard,
    Shipowners,
    Skuld,
    SteamshipMutual,
    SwedishClub,
    UkPi,
    WestOfEngland,
    TurkPi,
}

impl IgPiClub {
    /// The 12 International Group of P&I Clubs.
    pub const IG_TWELVE: [Self; 12] = [
        Self::AmericanClub,
        Self::Britannia,
        Self::Gard,
        Self::JapanPi,
        Self::LondonClub,
        Self::NorthStandard,
        Self::Shipowners,
        Self::Skuld,
        Self::SteamshipMutual,
        Self::SwedishClub,
        Self::UkPi,
        Self::WestOfEngland,
    ];

    #[must_use]
    pub const fn is_ig_group(self) -> bool {
        !matches!(self, Self::TurkPi)
    }

    #[must_use]
    pub const fn label(self) -> &'static str {
        match self {
            Self::AmericanClub => "American P&I Club",
            Self::Britannia => "Britannia P&I",
            Self::Gard => "Gard P&I",
            Self::JapanPi => "Japan P&I Club",
            Self::LondonClub => "The London P&I Club",
            Self::NorthStandard => "NorthStandard P&I",
            Self::Shipowners => "The Shipowners' Club",
            Self::Skuld => "Skuld P&I",
            Self::SteamshipMutual => "Steamship Mutual",
            Self::SwedishClub => "The Swedish Club",
            Self::UkPi => "UK P&I Club",
            Self::WestOfEngland => "West of England P&I",
            Self::TurkPi => "Turk P&I Sigorta",
        }
    }

    #[must_use]
    pub fn parse_hint(text: &str) -> Option<Self> {
        let upper = text.to_ascii_uppercase();
        if upper.contains("TURK P&I") || upper.contains("TURKPI") {
            Some(Self::TurkPi)
        } else if upper.contains("GARD") {
            Some(Self::Gard)
        } else if upper.contains("SKULD") {
            Some(Self::Skuld)
        } else if upper.contains("NORTHSTANDARD") || upper.contains("NORTH STANDARD") {
            Some(Self::NorthStandard)
        } else if upper.contains("UK P&I") || upper.contains("UKPI") {
            Some(Self::UkPi)
        } else if upper.contains("BRITANNIA") {
            Some(Self::Britannia)
        } else if upper.contains("STEAMSHIP") {
            Some(Self::SteamshipMutual)
        } else if upper.contains("SWEDISH") {
            Some(Self::SwedishClub)
        } else if upper.contains("WEST OF ENGLAND") {
            Some(Self::WestOfEngland)
        } else if upper.contains("LONDON") {
            Some(Self::LondonClub)
        } else if upper.contains("SHIPOWNERS") {
            Some(Self::Shipowners)
        } else if upper.contains("JAPAN P&I") {
            Some(Self::JapanPi)
        } else if upper.contains("AMERICAN") {
            Some(Self::AmericanClub)
        } else {
            None
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum BlueCardType {
    Bunker2001,
    Clc1992,
    NairobiWrc2007,
    Athens2002,
}

impl BlueCardType {
    pub const ALL_FOUR: [Self; 4] = [
        Self::Bunker2001,
        Self::Clc1992,
        Self::NairobiWrc2007,
        Self::Athens2002,
    ];

    #[must_use]
    pub const fn code(self) -> &'static str {
        match self {
            Self::Bunker2001 => "BUNKER",
            Self::Clc1992 => "CLC92",
            Self::NairobiWrc2007 => "WRC",
            Self::Athens2002 => "ATHENS",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BlueCardStatus {
    pub bunker_valid: bool,
    pub clc92_valid: bool,
    pub wrc_valid: bool,
    pub athens_valid: bool,
    pub athens_required_passenger: bool,
}

impl Default for BlueCardStatus {
    fn default() -> Self {
        Self {
            bunker_valid: true,
            clc92_valid: true,
            wrc_valid: true,
            athens_valid: true,
            athens_required_passenger: false,
        }
    }
}

impl BlueCardStatus {
    #[must_use]
    pub const fn valid_count(self) -> u8 {
        (self.bunker_valid as u8)
            + (self.clc92_valid as u8)
            + (self.wrc_valid as u8)
            + (self.athens_valid as u8)
    }

    #[must_use]
    pub const fn mandatory_satisfied(self) -> bool {
        self.bunker_valid
            && self.clc92_valid
            && self.wrc_valid
            && (!self.athens_required_passenger || self.athens_valid)
    }
}

/// Computes calendar days remaining until the annual P&I Blue Card renewal deadline (`20 February`).
#[must_use]
pub const fn days_until_feb20_renewal(year: i32, month: u8, day: u8) -> u16 {
    let m = if month < 1 {
        1
    } else if month > 12 {
        12
    } else {
        month
    };
    let d = if day < 1 {
        1
    } else if day > 31 {
        31
    } else {
        day
    };

    let target_year = if m < 2 || (m == 2 && d <= 20) {
        year
    } else {
        year + 1
    };

    let current_ord = days_from_civil(year, m, d);
    let target_ord = days_from_civil(target_year, 2, 20);
    let diff = target_ord - current_ord;
    if diff < 0 {
        0
    } else if diff > 366 {
        366
    } else {
        diff as u16
    }
}

const fn days_from_civil(year: i32, month: u8, day: u8) -> i64 {
    let y = (year - if month <= 2 { 1 } else { 0 }) as i64;
    let m = month as i64;
    let d = day as i64;
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

// ---------------------------------------------------------------------------
// PSC Risk, FuelEU WtW, Snapshot & 3 What-If Sliders
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PscPriorityTier {
    LowRisk,
    StandardPriorityII,
    HighPriorityI,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct WhatIfSliders {
    /// Bunker price shock (`-150.0` to `+250.0` USD/mt).
    pub bunker_delta_usd_mt: f64,
    /// Sea state / swell increment (`0.0` to `+4.0` meters).
    pub swell_delta_m: f64,
    /// Speed trim / departure adjustment (`-3.5` to `+3.5` knots).
    pub speed_delta_kn: f64,
}

impl Default for WhatIfSliders {
    fn default() -> Self {
        Self {
            bunker_delta_usd_mt: 0.0,
            swell_delta_m: 0.0,
            speed_delta_kn: 0.0,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct VesselComplianceSnapshot {
    pub iacs: IacsClass,
    pub ig_pi: IgPiClub,
    pub blue_cards: BlueCardStatus,
    pub days_to_feb20: u16,
    pub feb20_urgent: bool,
    pub psc_risk_score: u8,
    pub psc_tier: PscPriorityTier,
    pub wtw_intensity_gco2_mj: f64,
    pub fueleu_balance_eur: f64,
    pub eu_ets_cost_eur: f64,
    pub voyage_tce_usd_day: f64,
    pub straight_clearance_ok: bool,
}

impl Default for VesselComplianceSnapshot {
    fn default() -> Self {
        evaluate_vessel_compliance(&ComplianceEvalParams::default())
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ComplianceEvalParams {
    pub iacs: IacsClass,
    pub ig_pi: IgPiClub,
    pub blue_cards: BlueCardStatus,
    pub utc_year: i32,
    pub utc_month: u8,
    pub utc_day: u8,
    pub vessel_age_years: u8,
    pub deficiencies_36m: u8,
    pub detentions_36m: u8,
    pub causal_inputs: CausalInputs,
}

impl Default for ComplianceEvalParams {
    fn default() -> Self {
        Self {
            iacs: IacsClass::Dnv,
            ig_pi: IgPiClub::Gard,
            blue_cards: BlueCardStatus::default(),
            utc_year: 2026,
            utc_month: 2,
            utc_day: 2,
            vessel_age_years: 9,
            deficiencies_36m: 1,
            detentions_36m: 0,
            causal_inputs: CausalInputs::default(),
        }
    }
}

/// Evaluates synchronous maritime compliance + FuelEU WtW + PSC risk + voyage TCE.
#[must_use]
pub fn evaluate_vessel_compliance(params: &ComplianceEvalParams) -> VesselComplianceSnapshot {
    let days_to_feb20 = days_until_feb20_renewal(params.utc_year, params.utc_month, params.utc_day);
    let feb20_urgent = days_to_feb20 <= 30;

    let mut psc_score: i32 = 28;
    psc_score -= i32::from(params.iacs.psc_risk_reduction_pts());
    if params.ig_pi.is_ig_group() {
        psc_score -= 6;
    } else {
        psc_score += 8;
    }
    if !params.blue_cards.mandatory_satisfied() {
        psc_score += 24;
    }
    if feb20_urgent && !params.blue_cards.mandatory_satisfied() {
        psc_score += 10;
    }
    psc_score += i32::from(params.vessel_age_years.saturating_sub(10)) * 2;
    psc_score += i32::from(params.deficiencies_36m) * 4;
    psc_score += i32::from(params.detentions_36m) * 26;
    let clamped_psc = psc_score.clamp(4, 98) as u8;

    let psc_tier = if clamped_psc >= 55 {
        PscPriorityTier::HighPriorityI
    } else if clamped_psc >= 25 {
        PscPriorityTier::StandardPriorityII
    } else {
        PscPriorityTier::LowRisk
    };

    let obs = evaluate_observational(&params.causal_inputs);
    let blend = params.causal_inputs.biofuel_blend_pct.clamp(0.0, 100.0);
    let wtw_intensity_gco2_mj = (91.74 - 0.65 * blend).max(15.0);

    let sea_days = ((params.causal_inputs.distance_nm.max(5.0) / obs.effective_speed_kn.max(5.0))
        + 4.0)
        / 24.0;
    let fuel_mt = obs.bunker_burn_mt_per_day * sea_days;
    // Standard CO2 factor 3.114 tCO2/t fuel, EEA ETS ~ 72 EUR/tCO2
    let eu_ets_cost_eur = (fuel_mt * 3.114 * (1.0 - 0.0085 * blend)) * 72.0;

    let straight_clearance_ok = params.iacs.is_iacs_member()
        && params.blue_cards.mandatory_satisfied()
        && params.causal_inputs.base_ukc_m >= 1.8;

    VesselComplianceSnapshot {
        iacs: params.iacs,
        ig_pi: params.ig_pi,
        blue_cards: params.blue_cards,
        days_to_feb20,
        feb20_urgent,
        psc_risk_score: clamped_psc,
        psc_tier,
        wtw_intensity_gco2_mj,
        fueleu_balance_eur: obs.fueleu_delta_eur,
        eu_ets_cost_eur,
        voyage_tce_usd_day: obs.voyage_tce_usd_per_day,
        straight_clearance_ok,
    }
}

// ---------------------------------------------------------------------------
// 3-Way Decision Desk + 1-Click Source Receipt + WHO + Pre-Mortem + Ghost Delta
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DecisionCardKind {
    CurrentRoute,
    SafeCorridor,
    MostProfitable,
}

#[derive(Debug, Clone, PartialEq)]
pub struct DecisionOption {
    pub kind: DecisionCardKind,
    pub title: String,
    pub target_speed_kn: f64,
    pub eta_slip_h: f64,
    pub tce_usd_day: f64,
    pub berth_risk_pct: f64,
    pub fueleu_eur: f64,
    pub safe_gate_ready: bool,
    /// Strictly at most 3 short, plain-language bullet lines.
    pub bullets: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SourceReceipt {
    pub record_ref: String,
    pub source_label: String,
    pub voucher_hash_short: String,
    pub blue_card_summary: String,
    pub psc_summary: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WhoChecklist {
    pub q1_who_executes: String,
    pub q2_who_affected: String,
    pub q3_who_signs: String,
    pub pre_mortem_note: String,
    pub readiness_ok: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct GhostDeltaPreview {
    pub delta_tce_usd_day: f64,
    pub delta_eta_h: f64,
    pub delta_berth_risk_pct: f64,
    pub headline: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct DecisionDeskView {
    pub calm_status: bool,
    pub calm_banner: String,
    pub active_headline: String,
    pub options: [DecisionOption; 3],
    pub ghost_delta: GhostDeltaPreview,
    pub receipt: SourceReceipt,
    pub who: WhoChecklist,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DecisionContext<'a> {
    pub compliance: &'a VesselComplianceSnapshot,
    pub first_out: &'a FirstOutVerdict,
    pub ledger: &'a LedgerSummary,
    pub speed_qp: &'a SpeedBunkerQpResult,
    pub h3_cell: u64,
    pub base_inputs: CausalInputs,
    pub cbf_max_speed_knots: f64,
    pub cbf_clamped: bool,
    pub raim_spoofed: bool,
}

/// Evaluates the 3-Way Decision Desk (*Mevcut / Guvenli / En Karli*, <= 3 bullets each),
/// live `Ghost Delta Lens` from the 3 What-If sliders, 1-Click Source Receipt, and WHO + Pre-Mortem.
#[must_use]
pub fn evaluate_decision_desk(
    ctx: &DecisionContext<'_>,
    sliders: WhatIfSliders,
    locale: Locale7,
) -> DecisionDeskView {
    let base_state = evaluate_observational(&ctx.base_inputs);
    let shocked_inputs = apply_sliders(ctx.base_inputs, sliders);
    let current_state = evaluate_observational(&shocked_inputs);

    let safe_speed = (ctx.speed_qp.optimal_leg1_speed_kn - 0.8)
        .min(ctx.cbf_max_speed_knots.max(9.0))
        .clamp(9.0, 16.0);
    let safe_cf = counterfactual(
        &shocked_inputs,
        current_state.eta_slip_hours,
        &[
            CausalIntervention {
                node: CausalNode::CommandedSpeedKn,
                value: safe_speed,
            },
            CausalIntervention {
                node: CausalNode::BiofuelBlendPct,
                value: shocked_inputs.biofuel_blend_pct.max(25.0),
            },
        ],
    );

    let profit_speed = ctx.speed_qp.optimal_leg2_speed_kn.clamp(9.5, 17.5);
    let profit_cf = counterfactual(
        &shocked_inputs,
        current_state.eta_slip_hours,
        &[
            CausalIntervention {
                node: CausalNode::CommandedSpeedKn,
                value: profit_speed,
            },
            CausalIntervention {
                node: CausalNode::DepartureOffsetHours,
                value: 0.0,
            },
        ],
    );

    let calm_status = ctx.first_out.dark_cockpit_calm
        && !ctx.raim_spoofed
        && ctx.compliance.straight_clearance_ok;

    let calm_banner = if calm_status {
        match locale {
            Locale7::Tr => {
                "Sakin Kokpit: Rota, klas ve 20 Subat sigorta kartlari normal".to_string()
            }
            Locale7::En => "Calm Cockpit: Route, class and insurance cards normal".to_string(),
            Locale7::El => "Iremo Pilo: Diadromi kai asfaleia kanonika".to_string(),
            Locale7::Fr => "Poste Calme: Route, classe et cartes bleues conformes".to_string(),
            Locale7::De => "Ruhiges Cockpit: Route, Klasse und Deckung stabil".to_string(),
            Locale7::Es => "Cabina Serena: Ruta, clase y tarjetas en regla".to_string(),
            Locale7::Ru => "Spokoyny Mostik: Marshrut i dokumenty v norme".to_string(),
        }
    } else if let Some(root) = ctx.first_out.first_out_root {
        let suppressed = ctx.first_out.suppressed_secondary_count;
        match locale {
            Locale7::Tr => format!(
                "Oncelikli Neden: {} (+{} ikincil uyari gizlendi)",
                root.plain_title(locale),
                suppressed
            ),
            Locale7::En => format!(
                "Primary Cause: {} (+{} secondary alerts muted)",
                root.plain_title(locale),
                suppressed
            ),
            _ => format!("{} (+{})", root.plain_title(locale), suppressed),
        }
    } else {
        match locale {
            Locale7::Tr => "Klas veya sigorta belgesinde kontrol gerekiyor".to_string(),
            Locale7::En => "Class or blue card check required".to_string(),
            _ => "Kontrol / Check".to_string(),
        }
    };

    let card_current = build_option(
        DecisionCardKind::CurrentRoute,
        shocked_inputs.commanded_speed_kn,
        &current_state,
        ctx.compliance.straight_clearance_ok && !ctx.cbf_clamped,
        locale,
    );
    let card_safe = build_option(
        DecisionCardKind::SafeCorridor,
        safe_speed,
        &safe_cf.counterfactual,
        true,
        locale,
    );
    let card_profit = build_option(
        DecisionCardKind::MostProfitable,
        profit_speed,
        &profit_cf.counterfactual,
        !ctx.raim_spoofed && profit_cf.counterfactual.berth_miss_risk_pct < 60.0,
        locale,
    );

    let delta_tce = current_state.voyage_tce_usd_per_day - base_state.voyage_tce_usd_per_day;
    let delta_eta = current_state.eta_slip_hours - base_state.eta_slip_hours;
    let delta_berth = current_state.berth_miss_risk_pct - base_state.berth_miss_risk_pct;
    let ghost_headline = match locale {
        Locale7::Tr => format!(
            "Senaryo Farki: TCE {:+.0} USD/gun | Varis {:+.1} saat | Risk {:+.0}%",
            delta_tce, delta_eta, delta_berth
        ),
        Locale7::En => format!(
            "Scenario Delta: TCE {:+.0} USD/d | ETA {:+.1} h | Risk {:+.0}%",
            delta_tce, delta_eta, delta_berth
        ),
        _ => format!(
            "Delta: {:+.0} USD/d | {:+.1} h | {:+.0}%",
            delta_tce, delta_eta, delta_berth
        ),
    };

    let receipt = SourceReceipt {
        record_ref: format!(
            "{} / {} / H3-{:x}",
            ctx.compliance.iacs.short_code(),
            ctx.compliance.ig_pi.label(),
            ctx.h3_cell & 0xFFFF_FFFF
        ),
        source_label: match locale {
            Locale7::Tr => "Klas Kaydi, P&I Mavi Kart ve Sefer Defteri".to_string(),
            Locale7::En => "Class Registry, P&I Blue Card & Voyage Ledger".to_string(),
            _ => "Class & P&I Registry + Voyage Ledger".to_string(),
        },
        voucher_hash_short: format!(
            "{:02x}{:02x}{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}",
            ctx.ledger.head_hash_prefix[0],
            ctx.ledger.head_hash_prefix[1],
            ctx.ledger.head_hash_prefix[2],
            ctx.ledger.head_hash_prefix[3],
            ctx.ledger.head_hash_prefix[4],
            ctx.ledger.head_hash_prefix[5],
            ctx.ledger.head_hash_prefix[6],
            ctx.ledger.head_hash_prefix[7],
        ),
        blue_card_summary: format!(
            "{}/4 | 20 Subat: {}g",
            ctx.compliance.blue_cards.valid_count(),
            ctx.compliance.days_to_feb20
        ),
        psc_summary: format!(
            "PSC {}/100 ({:?})",
            ctx.compliance.psc_risk_score, ctx.compliance.psc_tier
        ),
    };

    let who = build_who_checklist(ctx.compliance, ctx.raim_spoofed, locale);

    DecisionDeskView {
        calm_status,
        calm_banner,
        active_headline: card_safe.title.clone(),
        options: [card_current, card_safe, card_profit],
        ghost_delta: GhostDeltaPreview {
            delta_tce_usd_day: delta_tce,
            delta_eta_h: delta_eta,
            delta_berth_risk_pct: delta_berth,
            headline: ghost_headline,
        },
        receipt,
        who,
    }
}

fn apply_sliders(base: CausalInputs, sliders: WhatIfSliders) -> CausalInputs {
    let mut out = base;
    out.bunker_price_usd_mt =
        (base.bunker_price_usd_mt + sliders.bunker_delta_usd_mt.clamp(-150.0, 250.0)).max(200.0);
    out.wave_height_m =
        (base.wave_height_m + sliders.swell_delta_m.clamp(0.0, 4.0)).clamp(0.2, 8.0);
    out.commanded_speed_kn =
        (base.commanded_speed_kn + sliders.speed_delta_kn.clamp(-3.5, 3.5)).clamp(8.0, 20.0);
    out
}

fn build_option(
    kind: DecisionCardKind,
    target_speed_kn: f64,
    st: &CausalState,
    safe_gate_ready: bool,
    locale: Locale7,
) -> DecisionOption {
    let title = match (kind, locale) {
        (DecisionCardKind::CurrentRoute, Locale7::Tr) => "1. Mevcut Rota".to_string(),
        (DecisionCardKind::CurrentRoute, Locale7::En) => "1. Current Plan".to_string(),
        (DecisionCardKind::CurrentRoute, Locale7::El) => "1. Trechousa Diadromi".to_string(),
        (DecisionCardKind::CurrentRoute, Locale7::Fr) => "1. Route Actuelle".to_string(),
        (DecisionCardKind::CurrentRoute, Locale7::De) => "1. Aktueller Kurs".to_string(),
        (DecisionCardKind::CurrentRoute, Locale7::Es) => "1. Ruta Actual".to_string(),
        (DecisionCardKind::CurrentRoute, Locale7::Ru) => "1. Tekushchiy Kurs".to_string(),

        (DecisionCardKind::SafeCorridor, Locale7::Tr) => "2. Guvenli Koridor".to_string(),
        (DecisionCardKind::SafeCorridor, Locale7::En) => "2. Safe Corridor".to_string(),
        (DecisionCardKind::SafeCorridor, Locale7::El) => "2. Asfalis Diadromi".to_string(),
        (DecisionCardKind::SafeCorridor, Locale7::Fr) => "2. Corridor Sur".to_string(),
        (DecisionCardKind::SafeCorridor, Locale7::De) => "2. Sicherer Korridor".to_string(),
        (DecisionCardKind::SafeCorridor, Locale7::Es) => "2. Corredor Seguro".to_string(),
        (DecisionCardKind::SafeCorridor, Locale7::Ru) => "2. Bezopasnyy Koridor".to_string(),

        (DecisionCardKind::MostProfitable, Locale7::Tr) => "3. En Karli Plan".to_string(),
        (DecisionCardKind::MostProfitable, Locale7::En) => "3. Most Profitable".to_string(),
        (DecisionCardKind::MostProfitable, Locale7::El) => "3. Pio Kerdofora".to_string(),
        (DecisionCardKind::MostProfitable, Locale7::Fr) => "3. Plus Rentable".to_string(),
        (DecisionCardKind::MostProfitable, Locale7::De) => "3. Ertragreichster Plan".to_string(),
        (DecisionCardKind::MostProfitable, Locale7::Es) => "3. Mas Rentable".to_string(),
        (DecisionCardKind::MostProfitable, Locale7::Ru) => "3. Samyy Vygodnyy".to_string(),
    };

    // Strictly 3 concise plain-language bullets per card (zero jargon)
    let bullets = match locale {
        Locale7::Tr => vec![
            format!(
                "Hiz {:.1} kn | Yakit {:.1} t/gun",
                target_speed_kn, st.bunker_burn_mt_per_day
            ),
            format!(
                "Gunluk kazanc {:.0} USD | Yakit uyumu {:+.0} EUR",
                st.voyage_tce_usd_per_day, st.fueleu_delta_eur
            ),
            format!(
                "Varis kaymasi {:+.1} saat | Yanasma riski {:.0}%",
                st.eta_slip_hours, st.berth_miss_risk_pct
            ),
        ],
        Locale7::En => vec![
            format!(
                "Speed {:.1} kn | Burn {:.1} t/day",
                target_speed_kn, st.bunker_burn_mt_per_day
            ),
            format!(
                "Daily TCE {:.0} USD | FuelEU {:+.0} EUR",
                st.voyage_tce_usd_per_day, st.fueleu_delta_eur
            ),
            format!(
                "ETA shift {:+.1} h | Berth risk {:.0}%",
                st.eta_slip_hours, st.berth_miss_risk_pct
            ),
        ],
        Locale7::El => vec![
            format!(
                "Tachytita {:.1} kn | Katanalosi {:.1} t",
                target_speed_kn, st.bunker_burn_mt_per_day
            ),
            format!(
                "TCE {:.0} USD/im | FuelEU {:+.0} EUR",
                st.voyage_tce_usd_per_day, st.fueleu_delta_eur
            ),
            format!(
                "Kathysterisi {:+.1} h | Kindynos {:.0}%",
                st.eta_slip_hours, st.berth_miss_risk_pct
            ),
        ],
        Locale7::Fr => vec![
            format!(
                "Vitesse {:.1} kn | Conso {:.1} t/j",
                target_speed_kn, st.bunker_burn_mt_per_day
            ),
            format!(
                "TCE {:.0} USD/j | FuelEU {:+.0} EUR",
                st.voyage_tce_usd_per_day, st.fueleu_delta_eur
            ),
            format!(
                "Ecart ETA {:+.1} h | Risque {:.0}%",
                st.eta_slip_hours, st.berth_miss_risk_pct
            ),
        ],
        Locale7::De => vec![
            format!(
                "Tempo {:.1} kn | Verbrauch {:.1} t/d",
                target_speed_kn, st.bunker_burn_mt_per_day
            ),
            format!(
                "TCE {:.0} USD/T | FuelEU {:+.0} EUR",
                st.voyage_tce_usd_per_day, st.fueleu_delta_eur
            ),
            format!(
                "ETA Versatz {:+.1} h | Risiko {:.0}%",
                st.eta_slip_hours, st.berth_miss_risk_pct
            ),
        ],
        Locale7::Es => vec![
            format!(
                "Velocidad {:.1} kn | Consumo {:.1} t/d",
                target_speed_kn, st.bunker_burn_mt_per_day
            ),
            format!(
                "TCE {:.0} USD/d | FuelEU {:+.0} EUR",
                st.voyage_tce_usd_per_day, st.fueleu_delta_eur
            ),
            format!(
                "Desvio ETA {:+.1} h | Riesgo {:.0}%",
                st.eta_slip_hours, st.berth_miss_risk_pct
            ),
        ],
        Locale7::Ru => vec![
            format!(
                "Skorost {:.1} kn | Raskhod {:.1} t/sut",
                target_speed_kn, st.bunker_burn_mt_per_day
            ),
            format!(
                "TCE {:.0} USD/sut | FuelEU {:+.0} EUR",
                st.voyage_tce_usd_per_day, st.fueleu_delta_eur
            ),
            format!(
                "Sdvig ETA {:+.1} ch | Risk {:.0}%",
                st.eta_slip_hours, st.berth_miss_risk_pct
            ),
        ],
    };

    DecisionOption {
        kind,
        title,
        target_speed_kn,
        eta_slip_h: st.eta_slip_hours,
        tce_usd_day: st.voyage_tce_usd_per_day,
        berth_risk_pct: st.berth_miss_risk_pct,
        fueleu_eur: st.fueleu_delta_eur,
        safe_gate_ready,
        bullets,
    }
}

fn build_who_checklist(
    compliance: &VesselComplianceSnapshot,
    raim_spoofed: bool,
    locale: Locale7,
) -> WhoChecklist {
    let readiness_ok = compliance.straight_clearance_ok && !raim_spoofed;
    match locale {
        Locale7::Tr => WhoChecklist {
            q1_who_executes: "Kim uygular: Kaptan ve kopruustu vardiya zabiti".to_string(),
            q2_who_affected: "Kim etkilenir: Varis acentesi, iskele ve kiraci".to_string(),
            q3_who_signs: "Kim imzalar: Gemi Kaptani ve Operasyon Muduru".to_string(),
            pre_mortem_note: if readiness_ok {
                "On-Otopsi: Yanasma penceresi kayarsa 2 saat bekleme maliyeti dogar".to_string()
            } else {
                "On-Otopsi: Eksik belge veya rota sapmasi liman tutulmasina yol acabilir"
                    .to_string()
            },
            readiness_ok,
        },
        Locale7::En => WhoChecklist {
            q1_who_executes: "Who executes: Master & Bridge Officer of the Watch".to_string(),
            q2_who_affected: "Who is affected: Port Agent, Terminal & Charterer".to_string(),
            q3_who_signs: "Who signs off: Ship Master & Operations Superintendent".to_string(),
            pre_mortem_note: if readiness_ok {
                "Pre-Mortem: Missing berth slot adds ~2h anchorage demurrage".to_string()
            } else {
                "Pre-Mortem: Missing certificate or position drift risks port detention".to_string()
            },
            readiness_ok,
        },
        _ => WhoChecklist {
            q1_who_executes: "Master & Duty Officer".to_string(),
            q2_who_affected: "Port Agent & Terminal".to_string(),
            q3_who_signs: "Ship Master & Fleet Operator".to_string(),
            pre_mortem_note: "Pre-Mortem: Berth slip / detention risk checked".to_string(),
            readiness_ok,
        },
    }
}

// ---------------------------------------------------------------------------
// Zero-Form Document Ingest Parser
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq)]
pub struct DocumentIngestResult {
    pub detected_imo: Option<String>,
    pub detected_iacs: Option<IacsClass>,
    pub detected_pi: Option<IgPiClub>,
    pub detected_blue_cards: BlueCardStatus,
    pub detected_bunker_usd_mt: Option<f64>,
    pub detected_distance_nm: Option<f64>,
    pub is_nmea_sentence: bool,
    pub plain_summary: String,
}

/// Parses arbitrary pasted or dropped maritime text (charterparty email, Blue Card PDF text,
/// or NMEA log snippet) without requiring any manual web form.
#[must_use]
pub fn ingest_raw_maritime_document(raw: &str, locale: Locale7) -> DocumentIngestResult {
    let trimmed = raw.trim();
    let upper = trimmed.to_ascii_uppercase();
    let is_nmea_sentence =
        trimmed.starts_with("$GP") || trimmed.starts_with("$GN") || trimmed.starts_with("!AI");

    let detected_imo = extract_seven_digit_imo(&upper);
    let detected_iacs = IacsClass::parse_hint(trimmed);
    let detected_pi = IgPiClub::parse_hint(trimmed);

    let bunker_explicit = upper.contains("BUNKER")
        || upper.contains("CLC")
        || upper.contains("WRC")
        || upper.contains("ATHENS");
    let detected_blue_cards = if bunker_explicit {
        BlueCardStatus {
            bunker_valid: upper.contains("BUNKER"),
            clc92_valid: upper.contains("CLC"),
            wrc_valid: upper.contains("WRC") || upper.contains("NAIROBI"),
            athens_valid: upper.contains("ATHENS"),
            athens_required_passenger: upper.contains("PASSENGER") || upper.contains("ROPAX"),
        }
    } else {
        BlueCardStatus::default()
    };

    let detected_bunker_usd_mt = extract_number_before_unit(&upper, "USD");
    let detected_distance_nm = extract_number_before_unit(&upper, "NM");

    let class_str = detected_iacs.map_or("UNSPECIFIED_CLASS", IacsClass::short_code);
    let pi_str = detected_pi.map_or("UNSPECIFIED_PI", IgPiClub::label);
    let imo_str = detected_imo.as_deref().unwrap_or("UNSPECIFIED_IMO");

    let plain_summary = match locale {
        Locale7::Tr => format!(
            "Belge islendi: {} | Klas: {} | Sigorta: {} | Mavi Kart: {}/4",
            imo_str,
            class_str,
            pi_str,
            detected_blue_cards.valid_count()
        ),
        Locale7::En => format!(
            "Document parsed: {} | Class: {} | P&I: {} | Blue Cards: {}/4",
            imo_str,
            class_str,
            pi_str,
            detected_blue_cards.valid_count()
        ),
        _ => format!(
            "{} | {} | {} | {}/4",
            imo_str,
            class_str,
            pi_str,
            detected_blue_cards.valid_count()
        ),
    };

    DocumentIngestResult {
        detected_imo,
        detected_iacs,
        detected_pi,
        detected_blue_cards,
        detected_bunker_usd_mt,
        detected_distance_nm,
        is_nmea_sentence,
        plain_summary,
    }
}

fn extract_seven_digit_imo(upper: &str) -> Option<String> {
    let mut digits = String::new();
    for ch in upper.chars() {
        if ch.is_ascii_digit() {
            digits.push(ch);
        } else {
            if digits.len() == 7 {
                return Some(format!("IMO {}", digits));
            }
            digits.clear();
        }
    }
    if digits.len() == 7 {
        return Some(format!("IMO {}", digits));
    }
    None
}

fn extract_number_before_unit(upper: &str, unit: &str) -> Option<f64> {
    let tokens: Vec<&str> = upper.split_whitespace().collect();
    for (idx, tok) in tokens.iter().enumerate() {
        if tok.contains(unit) && idx > 0 {
            let clean: String = tokens[idx - 1]
                .chars()
                .filter(|c| c.is_ascii_digit() || *c == '.')
                .collect();
            if let Ok(val) = clean.parse::<f64>() {
                return Some(val);
            }
        }
    }
    None
}

// ---------------------------------------------------------------------------
// 7-Language Captain / Port Agent Polite Briefing
// ---------------------------------------------------------------------------

#[must_use]
pub fn format_captain_agent_briefing(
    vessel_name: &str,
    port_name: &str,
    desk: &DecisionDeskView,
    compliance: &VesselComplianceSnapshot,
    locale: Locale7,
) -> String {
    let rec = &desk.options[1]; // Safe Corridor recommended option
    match locale {
        Locale7::Tr => format!(
            "Sayin {} Kaptani ve {} Acentesi,\n\
            Onerilen seyir hizi {:.1} knot, varis sapmasi {:+.1} saat.\n\
            Klas: {} | P&I: {} | Mavi Kart: {}/4 (20 Subat yenilemesine {} gun).\n\
            Gunluk net kazanc tahmini: {:.0} USD/gun. Liman yanasmaya hazirdir.",
            vessel_name,
            port_name,
            rec.target_speed_kn,
            rec.eta_slip_h,
            compliance.iacs.short_code(),
            compliance.ig_pi.label(),
            compliance.blue_cards.valid_count(),
            compliance.days_to_feb20,
            rec.tce_usd_day
        ),
        Locale7::En => format!(
            "Dear Master of {} and {} Port Agent,\n\
            Recommended transit speed is {:.1} knots, ETA margin {:+.1} h.\n\
            Class: {} | P&I: {} | Blue Cards: {}/4 ({} days to Feb 20 renewal).\n\
            Projected daily TCE: {:.0} USD/day. Berth compliance is ready.",
            vessel_name,
            port_name,
            rec.target_speed_kn,
            rec.eta_slip_h,
            compliance.iacs.short_code(),
            compliance.ig_pi.label(),
            compliance.blue_cards.valid_count(),
            compliance.days_to_feb20,
            rec.tce_usd_day
        ),
        Locale7::El => format!(
            "Agapite Ploiarche tou {} kai Praktora {},\n\
            Protinomeni tachytita {:.1} kn, apoklisi afixis {:+.1} h.\n\
            Klasi: {} | P&I: {} | Kartes: {}/4 ({} imeres eos 20 Fev). TCE: {:.0} USD/im.",
            vessel_name,
            port_name,
            rec.target_speed_kn,
            rec.eta_slip_h,
            compliance.iacs.short_code(),
            compliance.ig_pi.label(),
            compliance.blue_cards.valid_count(),
            compliance.days_to_feb20,
            rec.tce_usd_day
        ),
        Locale7::Fr => format!(
            "Cher Commandant de {} et Agent {},\n\
            Vitesse conseillee {:.1} kn, ecart ETA {:+.1} h.\n\
            Classe: {} | P&I: {} | Cartes Bleues: {}/4 ({} j avant le 20 fev). TCE: {:.0} USD/j.",
            vessel_name,
            port_name,
            rec.target_speed_kn,
            rec.eta_slip_h,
            compliance.iacs.short_code(),
            compliance.ig_pi.label(),
            compliance.blue_cards.valid_count(),
            compliance.days_to_feb20,
            rec.tce_usd_day
        ),
        Locale7::De => format!(
            "Sehr geehrter Kapitan von {} und Agent {},\n\
            Empfohlene Fahrt {:.1} kn, ETA-Abweichung {:+.1} h.\n\
            Klasse: {} | P&I: {} | Blaue Karten: {}/4 ({} Tage bis 20. Feb). TCE: {:.0} USD/Tag.",
            vessel_name,
            port_name,
            rec.target_speed_kn,
            rec.eta_slip_h,
            compliance.iacs.short_code(),
            compliance.ig_pi.label(),
            compliance.blue_cards.valid_count(),
            compliance.days_to_feb20,
            rec.tce_usd_day
        ),
        Locale7::Es => format!(
            "Estimado Capitan de {} y Agente {},\n\
            Velocidad recomendada {:.1} kn, margen ETA {:+.1} h.\n\
            Clase: {} | P&I: {} | Tarjetas Azules: {}/4 ({} dias al 20 feb). TCE: {:.0} USD/d.",
            vessel_name,
            port_name,
            rec.target_speed_kn,
            rec.eta_slip_h,
            compliance.iacs.short_code(),
            compliance.ig_pi.label(),
            compliance.blue_cards.valid_count(),
            compliance.days_to_feb20,
            rec.tce_usd_day
        ),
        Locale7::Ru => format!(
            "Uvazhaemyy Kapitan {} i Agent {},\n\
            Rekomenduemaya skorost {:.1} uzl, sdvig ETA {:+.1} ch.\n\
            Klass: {} | P&I: {} | Sinie karty: {}/4 ({} dn do 20 fev). TCE: {:.0} USD/sut.",
            vessel_name,
            port_name,
            rec.target_speed_kn,
            rec.eta_slip_h,
            compliance.iacs.short_code(),
            compliance.ig_pi.label(),
            compliance.blue_cards.valid_count(),
            compliance.days_to_feb20,
            rec.tce_usd_day
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::causal_scm::{isolate_isa182_first_out, AlarmKind, OperationalAlarm};
    use crate::ledger::record_voyage_voucher_snapshot;

    #[test]
    fn covers_all_12_iacs_12_ig_pi_and_feb20_blue_cards() {
        assert_eq!(IacsClass::ALL_TWELVE.len(), 12);
        assert!(IacsClass::ALL_TWELVE.iter().all(|c| c.is_iacs_member()));
        assert!(!IacsClass::NonIacsLocal.is_iacs_member());

        assert_eq!(IgPiClub::IG_TWELVE.len(), 12);
        assert!(IgPiClub::IG_TWELVE.iter().all(|p| p.is_ig_group()));
        assert!(!IgPiClub::TurkPi.is_ig_group());

        assert_eq!(BlueCardType::ALL_FOUR.len(), 4);
        assert_eq!(days_until_feb20_renewal(2026, 2, 10), 10);
        assert_eq!(days_until_feb20_renewal(2026, 2, 20), 0);
        assert_eq!(days_until_feb20_renewal(2026, 2, 21), 364);
    }

    #[test]
    fn decision_desk_enforces_three_cards_and_max_three_bullets() {
        let comp = VesselComplianceSnapshot::default();
        let first_out = isolate_isa182_first_out(&[OperationalAlarm {
            kind: AlarmKind::HeavySeaSwell,
            occurred_ms: 100,
            severity_pct: 55,
        }]);
        let ledger = record_voyage_voucher_snapshot(
            "AEGEAN-01",
            1770000000,
            2950000,
            920000,
            260000,
            180000,
        );
        let speed_qp = SpeedBunkerQpResult {
            optimal_leg1_speed_kn: 13.0,
            optimal_leg2_speed_kn: 13.8,
            objective_cost_usd: 120.0,
        };
        let ctx = DecisionContext {
            compliance: &comp,
            first_out: &first_out,
            ledger: &ledger,
            speed_qp: &speed_qp,
            h3_cell: 0x851e341bfffffff,
            base_inputs: CausalInputs::default(),
            cbf_max_speed_knots: 14.5,
            cbf_clamped: false,
            raim_spoofed: false,
        };
        let desk = evaluate_decision_desk(
            &ctx,
            WhatIfSliders {
                bunker_delta_usd_mt: 80.0,
                swell_delta_m: 1.5,
                speed_delta_kn: -0.5,
            },
            Locale7::Tr,
        );
        for opt in &desk.options {
            assert!(opt.bullets.len() <= 3);
        }
        assert!(desk.ghost_delta.delta_tce_usd_day < 0.0);
        assert!(!desk.receipt.voucher_hash_short.is_empty());
    }

    #[test]
    fn zero_form_document_ingest_extracts_vessel_and_blue_cards() {
        let raw = "M/V EGE STAR IMO 9512340 Class: Bureau Veritas P&I: Skuld Cards: BUNKER CLC WRC Bunker 680 USD Dist 145 nm";
        let res = ingest_raw_maritime_document(raw, Locale7::Tr);
        assert_eq!(res.detected_imo.as_deref(), Some("IMO 9512340"));
        assert_eq!(res.detected_iacs, Some(IacsClass::Bv));
        assert_eq!(res.detected_pi, Some(IgPiClub::Skuld));
        assert!(res.detected_blue_cards.bunker_valid);
        assert!(!res.detected_blue_cards.athens_valid);
        assert_eq!(res.detected_bunker_usd_mt, Some(680.0));
        assert_eq!(res.detected_distance_nm, Some(145.0));
    }
}
