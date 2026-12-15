//! Deterministic Maritime Situation Engine powered by the real Z3 SMT & Optimize solver.
//!
//! Covers:
//! 1. End-to-end Port-Entry Decision (`decide_port_entry_z3`): evaluates physical berth limits
//!    (M19 LOA/beam), under-keel clearance with Barrass squat & wave heave (M40), weather Hs & wind
//!    limits by vessel type, MARPOL Annex VI ECA fuel sulphur compliance, and statutory certificate
//!    validity through `ETA + days_in_port`. Unknown inputs are NEVER guessed (`UNKNOWN_INPUT` with
//!    exact `missing_facts`). Violations return `NOT_ALLOWED` with exact minimal unsat cores and
//!    plain-language bilingual (TR/EN) reasons citing the shared `port_entry_rules.toml` catalog.
//! 2. Arrival Fuel Optimisation (`optimize_arrival`): uses `z3::Optimize` to minimise voyage fuel
//!    under the labelled cubic propeller speed-power law (`F(v) = f_service * D * (v / v_service)^2`)
//!    subject to speed envelope, berth window, tide/UKC window, weather limits, ECA fuel rules, and
//!    certificate validity at arrival, reporting optimal speed, ETA, fuel burn, and binding
//!    constraints (or exact minimal unsat core if infeasible).

use crate::rule_catalog::{find_rule, port_entry_rule_catalog, RuleDefinition};
use crate::z3_formal::{smt_int, smt_real, z3_solver_version, FLOAT_COMPARISON_TOLERANCE_SMT};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::time::{Duration, Instant};
use z3::ast::{Bool, Int, Real};
use z3::{Optimize, Params, SatResult, Solver};

pub const SITUATION_Z3_TIMEOUT_MS: u32 = 1_500;
pub const CUBIC_FUEL_LAW_ASSUMPTION: &str =
    "Cubic propeller speed-power law (hourly burn ~ v^3; voyage fuel F(v) = f_service * D * (v / v_service)^2)";
const MS_PER_HOUR: f64 = 3_600_000.0;
const MS_PER_DAY: i64 = 86_400_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PortEntryDecisionVerdict {
    #[serde(rename = "ALLOWED")]
    Allowed,
    #[serde(rename = "NOT_ALLOWED")]
    NotAllowed,
    #[serde(rename = "UNKNOWN_INPUT")]
    UnknownInput,
    #[serde(rename = "UNKNOWN_REJECTED")]
    UnknownRejected,
}

impl PortEntryDecisionVerdict {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Allowed => "ALLOWED",
            Self::NotAllowed => "NOT_ALLOWED",
            Self::UnknownInput => "UNKNOWN_INPUT",
            Self::UnknownRejected => "UNKNOWN_REJECTED",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct EnteredCertificateFact {
    pub kind: String,
    #[serde(default = "default_true")]
    pub present: bool,
    pub expires_on: Option<String>,
}

const fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
pub struct PortEntryVesselInput {
    pub imo: Option<String>,
    pub name: Option<String>,
    pub loa_m: Option<f64>,
    pub beam_m: Option<f64>,
    pub draft_m: Option<f64>,
    pub ship_type: Option<String>,
    pub gross_tonnage: Option<f64>,
    pub flag_iso2: Option<String>,
    pub block_coeff: Option<f64>,
    pub approach_speed_kn: Option<f64>,
    pub fuel_sulphur_pct: Option<f64>,
    pub certificates: Option<Vec<EnteredCertificateFact>>,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
pub struct PortEntryPortInput {
    pub unlocode: Option<String>,
    pub name: Option<String>,
    pub country_iso2: Option<String>,
    pub in_eca: Option<bool>,
    pub berth_max_loa_m: Option<f64>,
    pub berth_max_beam_m: Option<f64>,
    pub depth_m: Option<f64>,
    pub tide_m: Option<f64>,
    pub required_min_ukc_m: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
pub struct PortEntryForecastInput {
    pub hs_m: Option<f64>,
    pub wind_kn: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
pub struct PortEntrySituationInput {
    pub vessel: PortEntryVesselInput,
    pub port: PortEntryPortInput,
    pub eta_date: Option<String>,
    pub eta_epoch_ms: Option<i64>,
    pub days_in_port: Option<u32>,
    pub forecast_at_eta: PortEntryForecastInput,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PortEntryReason {
    pub rule_id: String,
    pub detail_en: String,
    pub detail_tr: String,
    pub rule_text_en: String,
    pub rule_text_tr: String,
    pub legal_source: String,
    pub legal_url: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PortEntryDecisionResult {
    pub verdict: PortEntryDecisionVerdict,
    pub allowed: bool,
    pub solver_ran: bool,
    pub solver_version: String,
    pub unsat_core_ids: Vec<String>,
    pub missing_facts: Vec<String>,
    pub reasons: Vec<PortEntryReason>,
    pub summary_en: String,
    pub summary_tr: String,
    pub assumptions: Vec<String>,
    pub witness_model: BTreeMap<String, String>,
    pub elapsed_micros: u64,
    pub smt2_proof_script: String,
    pub proof_sha256: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ArrivalCertExpiryInput {
    pub rule_id: String,
    pub expiry_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ArrivalOptimizationInput {
    pub distance_nm: f64,
    pub departure_earliest_ms: i64,
    pub departure_latest_ms: Option<i64>,
    pub min_speed_kn: f64,
    pub max_speed_kn: f64,
    pub service_speed_kn: f64,
    pub fuel_t_per_nm_at_service_speed: f64,
    pub berth_window_open_ms: i64,
    pub berth_window_close_ms: i64,
    pub tide_window_open_ms: Option<i64>,
    pub tide_window_close_ms: Option<i64>,
    pub port_depth_m: f64,
    pub tide_m: f64,
    pub vessel_draft_m: f64,
    pub block_coeff: f64,
    pub required_min_ukc_m: f64,
    pub forecast_hs_m: f64,
    pub forecast_wind_kn: f64,
    pub ship_type: String,
    pub in_eca: bool,
    pub fuel_sulphur_pct: f64,
    pub compliant_fuel_on_board_t: f64,
    pub days_in_port: u32,
    #[serde(default)]
    pub required_certificates: Vec<ArrivalCertExpiryInput>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ArrivalOptimizationResult {
    pub verdict: PortEntryDecisionVerdict,
    pub solver_version: String,
    pub optimal_speed_kn: Option<f64>,
    pub optimal_departure_ms: Option<i64>,
    pub optimal_eta_ms: Option<i64>,
    pub expected_fuel_t: Option<f64>,
    pub binding_constraints: Vec<String>,
    pub unsat_core_ids: Vec<String>,
    pub fuel_model_assumption: String,
    pub elapsed_micros: u64,
    pub smt2_proof_script: String,
    pub proof_sha256: String,
}

/// Normalizes a ship type label into the canonical category vocabulary used by
/// `crates/caelus_core/rules/port_entry_rules.toml` and `requirementsEngine.ts`.
#[must_use]
pub fn normalize_ship_category(raw: &str) -> Option<&'static str> {
    let s = raw.trim().to_ascii_lowercase();
    if s.is_empty() {
        return None;
    }
    match s.as_str() {
        "hsc" | "catamaran_hsc" | "high_speed_craft" | "high speed craft" => Some("hsc"),
        "passenger" | "ferry" | "ro-pax" | "ropax" | "cruise" => Some("passenger"),
        "oil_tanker" | "oil tanker" | "crude" | "product tanker" => Some("oil_tanker"),
        "chemical_tanker" | "chemical tanker" => Some("chemical_tanker"),
        "gas_carrier" | "gas carrier" | "lng" | "lpg" => Some("gas_carrier"),
        "tanker" => Some("tanker"),
        "bulk_carrier" | "bulk carrier" | "bulk" => Some("bulk_carrier"),
        "container" | "container ship" => Some("container"),
        "ro_ro_cargo" | "ro-ro" | "roro" | "vehicle carrier" => Some("ro_ro_cargo"),
        "offshore" | "supply vessel" => Some("offshore"),
        "general_cargo" | "general cargo" | "cargo" => Some("general_cargo"),
        "other_cargo" | "cargo ship" => Some("other_cargo"),
        _ => {
            if s.contains("hsc") || s.contains("high speed") || s.contains("catamaran") {
                Some("hsc")
            } else if s.contains("passenger") || s.contains("cruise") || s.contains("ferry") {
                Some("passenger")
            } else if s.contains("lng") || s.contains("lpg") || s.contains("gas") {
                Some("gas_carrier")
            } else if s.contains("chemical") {
                Some("chemical_tanker")
            } else if s.contains("oil") || s.contains("crude") {
                Some("oil_tanker")
            } else if s.contains("tanker") {
                Some("tanker")
            } else if s.contains("bulk") {
                Some("bulk_carrier")
            } else if s.contains("container") {
                Some("container")
            } else if s.contains("ro-ro") || s.contains("roro") || s.contains("vehicle") {
                Some("ro_ro_cargo")
            } else if s.contains("offshore") {
                Some("offshore")
            } else if s.contains("cargo") {
                Some("general_cargo")
            } else {
                None
            }
        }
    }
}

/// Converts a valid `YYYY-MM-DD` Gregorian date string to whole days since 1970-01-01 (Howard Hinnant algorithm).
#[must_use]
pub fn parse_iso_date_to_epoch_days(s: &str) -> Option<i64> {
    let trimmed = s.trim();
    let mut parts = trimmed.split('-');
    let y: i64 = parts.next()?.parse().ok()?;
    let m: u32 = parts.next()?.parse().ok()?;
    let d: u32 = parts.next()?.parse().ok()?;
    if parts.next().is_some() || !(1..=12).contains(&m) || !(1..=31).contains(&d) {
        return None;
    }
    if !(1800..=2200).contains(&y) {
        return None;
    }
    let max_d = match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            let leap = (y % 4 == 0 && y % 100 != 0) || (y % 400 == 0);
            if leap {
                29
            } else {
                28
            }
        }
        _ => return None,
    };
    if d > max_d {
        return None;
    }
    let y_adj = if m <= 2 { y - 1 } else { y };
    let era = if y_adj >= 0 { y_adj } else { y_adj - 399 } / 400;
    let yoe = (y_adj - era * 400) as u64;
    let mp = if m > 2 { m - 3 } else { m + 9 } as u64;
    let doy = (153 * mp + 2) / 5 + u64::from(d) - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    Some(era * 146_097 + (doe as i64) - 719_468)
}

#[must_use]
pub fn max_hs_for_category(category: &str) -> f64 {
    let rule = find_rule("WEATHER_WAVE_LIMIT");
    let get = |k: &str, fb: f64| rule.and_then(|r| r.param_f64(k)).unwrap_or(fb);
    match category {
        "hsc" => get("hsc_max_hs_m", 2.5),
        "passenger" => get("passenger_max_hs_m", 3.5),
        "oil_tanker" | "chemical_tanker" | "gas_carrier" | "tanker" => get("tanker_max_hs_m", 4.0),
        _ => get("cargo_max_hs_m", 4.5),
    }
}

#[must_use]
pub fn max_wind_for_category(category: &str) -> f64 {
    let rule = find_rule("WEATHER_WIND_LIMIT");
    let get = |k: &str, fb: f64| rule.and_then(|r| r.param_f64(k)).unwrap_or(fb);
    match category {
        "hsc" => get("hsc_max_wind_kn", 28.0),
        "passenger" => get("passenger_max_wind_kn", 30.0),
        "oil_tanker" | "chemical_tanker" | "gas_carrier" | "tanker" => {
            get("tanker_max_wind_kn", 30.0)
        }
        "ro_ro_cargo" => get("ro_ro_max_wind_kn", 30.0),
        "container" => get("container_max_wind_kn", 32.0),
        _ => get("cargo_max_wind_kn", 35.0),
    }
}

#[must_use]
pub fn required_ukc_for_category(category: &str) -> f64 {
    let rule = find_rule("M40_UKC");
    let get = |k: &str, fb: f64| rule.and_then(|r| r.param_f64(k)).unwrap_or(fb);
    if category == "hsc" {
        get("hsc_required_ukc_m", 1.2)
    } else {
        get("default_required_ukc_m", 1.0)
    }
}

fn is_tanker_category(cat: &str) -> bool {
    matches!(
        cat,
        "oil_tanker" | "chemical_tanker" | "gas_carrier" | "tanker"
    )
}

fn is_passenger_category(cat: &str) -> bool {
    matches!(cat, "passenger" | "hsc")
}

/// Evaluates whether a statutory certificate rule in `port_entry_rules.toml` applies to this vessel + port.
#[must_use]
pub fn certificate_rule_applies(
    rule: &RuleDefinition,
    loa_m: f64,
    gt: f64,
    category: &str,
    port_country: &str,
) -> bool {
    if rule.category != "certificate" {
        return false;
    }
    if let Some(countries) = rule.param_str_array("applies_countries") {
        if !countries
            .iter()
            .any(|c| c.eq_ignore_ascii_case(port_country))
        {
            return false;
        }
    }
    if let Some(cats) = rule.param_str_array("applies_categories") {
        if !cats.iter().any(|c| c == category) {
            return false;
        }
    }
    if let Some(min_loa) = rule.param_f64("min_loa_m") {
        if loa_m < min_loa {
            return false;
        }
    }
    if rule.param_bool("passenger_exempt_gt") && is_passenger_category(category) {
        return true;
    }
    if rule.param_bool("tanker_exempt_gt") && is_tanker_category(category) {
        return true;
    }
    if let Some(oil_gt) = rule.param_f64("oil_tanker_min_gt") {
        if category == "oil_tanker" && gt >= oil_gt {
            return true;
        }
    }
    if let Some(min_gt) = rule.param_f64("min_gt") {
        if gt < min_gt {
            return false;
        }
    }
    if let Some(min_gt_ex) = rule.param_f64("min_gt_exclusive") {
        if gt <= min_gt_ex {
            return false;
        }
    }
    true
}

fn resolve_port_country(port: &PortEntryPortInput) -> Option<String> {
    if let Some(c) = port.country_iso2.as_deref() {
        let t = c.trim().to_ascii_uppercase();
        if t.len() == 2 && t.chars().all(|ch| ch.is_ascii_alphabetic()) {
            return Some(t);
        }
    }
    if let Some(code) = port.unlocode.as_deref() {
        let t = code.trim().to_ascii_uppercase();
        if t.len() >= 2 && t.chars().take(2).all(|ch| ch.is_ascii_alphabetic()) {
            return Some(t[..2].to_string());
        }
    }
    None
}

fn resolve_arrival_day(input: &PortEntrySituationInput) -> Option<i64> {
    if let Some(date_str) = input.eta_date.as_deref() {
        if let Some(days) = parse_iso_date_to_epoch_days(date_str) {
            return Some(days);
        }
    }
    input.eta_epoch_ms.map(|ms| ms.div_euclid(MS_PER_DAY))
}

fn cert_short_name(cert_kind: &str) -> String {
    match cert_kind {
        "iopp" => "IOPP".to_string(),
        "iapp" => "IAPP".to_string(),
        "smc" => "SMC".to_string(),
        "issc" => "ISSC".to_string(),
        "bwm" => "BWM".to_string(),
        "mlc" => "MLC".to_string(),
        "pssc" => "PSSC".to_string(),
        "csscc" => "CSSCC".to_string(),
        "csse" => "CSSE".to_string(),
        "cssr" => "CSSR".to_string(),
        "load-line" => "Load Line".to_string(),
        "bunkers" => "Bunker CLC".to_string(),
        "wreck" => "Nairobi WRC".to_string(),
        "clc" => "CLC 1992".to_string(),
        "ibc-cof" => "IBC CoF".to_string(),
        "igc-cof" => "IGC CoF".to_string(),
        "us-cofr" => "USCG COFR".to_string(),
        "eu-ihm" => "EU IHM".to_string(),
        other => other.to_ascii_uppercase(),
    }
}

fn smt_ident(raw: &str) -> String {
    raw.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect()
}

/// Shrinks a candidate Z3 unsat core to a strictly minimal unsat core (deletion-based).
fn minimize_unsat_core(
    solver: &Solver,
    trackers: &[Bool],
    mut core: Vec<usize>,
    deadline: Instant,
) -> Vec<usize> {
    if core.len() <= 1 {
        return core;
    }
    let mut i = 0;
    while i < core.len() {
        if Instant::now() >= deadline {
            break;
        }
        let candidate: Vec<Bool> = core
            .iter()
            .enumerate()
            .filter(|&(idx, _)| idx != i)
            .map(|(_, &t_idx)| trackers[t_idx].clone())
            .collect();
        if solver.check_assumptions(&candidate) == SatResult::Unsat {
            core.remove(i);
        } else {
            i += 1;
        }
    }
    core
}

fn elapsed_us(start: Instant) -> u64 {
    u64::try_from(start.elapsed().as_micros()).unwrap_or(u64::MAX)
}

/// Decides port entry deterministically using the real Z3 SMT solver over the versioned
/// `crates/caelus_core/rules/port_entry_rules.toml` rule catalog.
#[must_use]
pub fn decide_port_entry_z3(input: &PortEntrySituationInput) -> PortEntryDecisionResult {
    let start = Instant::now();
    let deadline = start + Duration::from_millis(u64::from(SITUATION_Z3_TIMEOUT_MS));
    let solver_ver = z3_solver_version();

    // 1. Validate required facts — unknown inputs are NEVER guessed (`UNKNOWN_INPUT`).
    let mut missing_facts: BTreeSet<String> = BTreeSet::new();
    let loa_m = input.vessel.loa_m.filter(|v| v.is_finite() && *v > 0.0);
    if loa_m.is_none() {
        missing_facts.insert("vessel.loa_m".to_string());
    }
    let beam_m = input.vessel.beam_m.filter(|v| v.is_finite() && *v > 0.0);
    if beam_m.is_none() {
        missing_facts.insert("vessel.beam_m".to_string());
    }
    let draft_m = input.vessel.draft_m.filter(|v| v.is_finite() && *v > 0.0);
    if draft_m.is_none() {
        missing_facts.insert("vessel.draft_m".to_string());
    }
    let category = input
        .vessel
        .ship_type
        .as_deref()
        .and_then(normalize_ship_category);
    if category.is_none() {
        missing_facts.insert("vessel.ship_type".to_string());
    }
    let gt = input
        .vessel
        .gross_tonnage
        .filter(|v| v.is_finite() && *v > 0.0);
    if gt.is_none() {
        missing_facts.insert("vessel.gross_tonnage".to_string());
    }
    let flag_iso2 = input
        .vessel
        .flag_iso2
        .as_deref()
        .map(|s| s.trim().to_ascii_uppercase())
        .filter(|s| s.len() == 2 && s.chars().all(|c| c.is_ascii_alphabetic()));
    if flag_iso2.is_none() {
        missing_facts.insert("vessel.flag_iso2".to_string());
    }
    if input.vessel.certificates.is_none() {
        missing_facts.insert("vessel.certificates".to_string());
    }

    let berth_max_loa_m = input
        .port
        .berth_max_loa_m
        .filter(|v| v.is_finite() && *v > 0.0);
    if berth_max_loa_m.is_none() {
        missing_facts.insert("port.berth_max_loa_m".to_string());
    }
    let berth_max_beam_m = input
        .port
        .berth_max_beam_m
        .filter(|v| v.is_finite() && *v > 0.0);
    if berth_max_beam_m.is_none() {
        missing_facts.insert("port.berth_max_beam_m".to_string());
    }
    let port_depth_m = input.port.depth_m.filter(|v| v.is_finite() && *v > 0.0);
    if port_depth_m.is_none() {
        missing_facts.insert("port.depth_m".to_string());
    }
    let port_country = resolve_port_country(&input.port);
    if port_country.is_none() {
        missing_facts.insert("port.country_iso2".to_string());
    }
    let arrival_day = resolve_arrival_day(input);
    if arrival_day.is_none() {
        missing_facts.insert("eta_date".to_string());
    }
    let hs_m = input
        .forecast_at_eta
        .hs_m
        .filter(|v| v.is_finite() && *v >= 0.0);
    if hs_m.is_none() {
        missing_facts.insert("forecast_at_eta.hs_m".to_string());
    }
    let wind_kn = input
        .forecast_at_eta
        .wind_kn
        .filter(|v| v.is_finite() && *v >= 0.0);
    if wind_kn.is_none() {
        missing_facts.insert("forecast_at_eta.wind_kn".to_string());
    }

    // Check entered applicable certificates for missing expiry dates (never guess expiry).
    let catalog = port_entry_rule_catalog();
    let mut applicable_cert_rules: Vec<&RuleDefinition> = Vec::new();
    if let (Some(loa), Some(gross), Some(cat), Some(country), Some(certs)) = (
        loa_m,
        gt,
        category,
        port_country.as_deref(),
        input.vessel.certificates.as_ref(),
    ) {
        for rule in catalog.certificate_rules() {
            if certificate_rule_applies(rule, loa, gross, cat, country) {
                applicable_cert_rules.push(rule);
                if let Some(kind) = rule.cert_kind.as_deref() {
                    if let Some(entry) = certs
                        .iter()
                        .find(|c| c.kind.eq_ignore_ascii_case(kind) && c.present)
                    {
                        if rule.param_bool("requires_expiry") {
                            let valid_date = entry
                                .expires_on
                                .as_deref()
                                .and_then(parse_iso_date_to_epoch_days)
                                .is_some();
                            if !valid_date {
                                missing_facts.insert(format!("certificate.{kind}.expires_on"));
                            }
                        }
                    }
                }
            }
        }
    }

    if !missing_facts.is_empty() {
        let missing: Vec<String> = missing_facts.into_iter().collect();
        let summary_en = format!("Unknown input — missing facts: {}", missing.join(", "));
        let summary_tr = format!("Eksik veri — karar verilemedi: {}", missing.join(", "));
        return PortEntryDecisionResult {
            verdict: PortEntryDecisionVerdict::UnknownInput,
            allowed: false,
            solver_ran: false,
            solver_version: solver_ver,
            unsat_core_ids: Vec::new(),
            missing_facts: missing,
            reasons: Vec::new(),
            summary_en,
            summary_tr,
            assumptions: Vec::new(),
            witness_model: BTreeMap::new(),
            elapsed_micros: elapsed_us(start),
            smt2_proof_script: String::new(),
            proof_sha256: String::new(),
        };
    }

    // All required inputs are validated above.
    let (
        Some(loa_m),
        Some(beam_m),
        Some(draft_m),
        Some(category),
        Some(gt),
        Some(certs),
        Some(berth_max_loa_m),
        Some(berth_max_beam_m),
        Some(port_depth_m),
        Some(arrival_day),
        Some(hs_m),
        Some(wind_kn),
    ) = (
        loa_m,
        beam_m,
        draft_m,
        category,
        gt,
        input.vessel.certificates.as_ref(),
        berth_max_loa_m,
        berth_max_beam_m,
        port_depth_m,
        arrival_day,
        hs_m,
        wind_kn,
    )
    else {
        return fail_closed_port_entry(
            solver_ver,
            String::new(),
            "INTERNAL_VALIDATION_ERROR",
            elapsed_us(start),
        );
    };

    let mut assumptions: Vec<String> = Vec::new();
    let tide_m = match input.port.tide_m.filter(|v| v.is_finite()) {
        Some(t) => t,
        None => {
            assumptions.push("port.tide_m unknown: chart datum 0.0 m used".to_string());
            0.0
        }
    };
    let ukc_rule = find_rule("M40_UKC");
    let squat_divisor = ukc_rule
        .and_then(|r| r.param_f64("squat_divisor"))
        .unwrap_or(100.0);
    let heave_factor = ukc_rule
        .and_then(|r| r.param_f64("wave_heave_factor"))
        .unwrap_or(0.5);
    let cb = match input
        .vessel
        .block_coeff
        .filter(|v| v.is_finite() && *v > 0.0)
    {
        Some(v) => v,
        None => {
            let def = ukc_rule
                .and_then(|r| r.param_f64("default_block_coeff"))
                .unwrap_or(0.75);
            assumptions.push(format!(
                "vessel.block_coeff default {def:.2} applied for squat"
            ));
            def
        }
    };
    let approach_kn = match input
        .vessel
        .approach_speed_kn
        .filter(|v| v.is_finite() && *v >= 0.0)
    {
        Some(v) => v,
        None => {
            let def = ukc_rule
                .and_then(|r| r.param_f64("default_approach_speed_kn"))
                .unwrap_or(6.0);
            assumptions.push(format!(
                "vessel.approach_speed_kn default {def:.1} kn applied for squat"
            ));
            def
        }
    };
    let required_min_ukc_m = input
        .port
        .required_min_ukc_m
        .filter(|v| v.is_finite() && *v >= 0.0)
        .unwrap_or_else(|| required_ukc_for_category(category));

    let squat_m = cb * approach_kn * approach_kn / squat_divisor;
    let wave_heave_m = heave_factor * hs_m;
    let available_max_draft_m = port_depth_m + tide_m - squat_m - wave_heave_m - required_min_ukc_m;
    let max_hs_m = max_hs_for_category(category);
    let max_wind_kn = max_wind_for_category(category);
    let days_in_port = i64::from(input.days_in_port.unwrap_or(0));
    let departure_day = arrival_day + days_in_port;

    // 2. Build real SMT-LIB2 script with declared variables, observed facts, and tracked rules.
    let mut smt2 = String::with_capacity(2048);
    smt2.push_str("; CAELUS Port-Entry Situation Engine — Real Z3 Proof Script\n");
    smt2.push_str("(set-option :produce-unsat-cores true)\n");

    let solver = Solver::new();
    let mut params = Params::new();
    params.set_u32("timeout", SITUATION_Z3_TIMEOUT_MS);
    if solver.set_params(&params).is_err() {
        return fail_closed_port_entry(solver_ver, smt2, "Z3_PARAMS_REJECTED", elapsed_us(start));
    }

    let real_facts: [(&str, f64); 14] = [
        ("vessel_loa_m", loa_m),
        ("berth_max_loa_m", berth_max_loa_m),
        ("vessel_beam_m", beam_m),
        ("berth_max_beam_m", berth_max_beam_m),
        ("vessel_draft_m", draft_m),
        ("port_depth_m", port_depth_m),
        ("port_tide_m", tide_m),
        ("squat_m", squat_m),
        ("wave_heave_m", wave_heave_m),
        ("required_min_ukc_m", required_min_ukc_m),
        ("forecast_hs_m", hs_m),
        ("max_hs_m", max_hs_m),
        ("forecast_wind_kn", wind_kn),
        ("max_wind_kn", max_wind_kn),
    ];

    let mut declared_real_names: Vec<String> = Vec::new();
    let mut declared_int_names: Vec<String> = Vec::new();
    let mut declared_bool_names: Vec<String> = Vec::new();

    for (name, val) in real_facts {
        let Some(lit) = smt_real(val) else {
            return fail_closed_port_entry(solver_ver, smt2, "NON_FINITE_FACT", elapsed_us(start));
        };
        let decl = format!("(declare-const {name} Real)\n(assert (= {name} {lit}))\n");
        if solver.load_smtlib2(decl.as_str()).is_err() {
            return fail_closed_port_entry(solver_ver, smt2, "Z3_DECL_ERROR", elapsed_us(start));
        }
        smt2.push_str(&decl);
        declared_real_names.push(name.to_string());
    }

    for (name, val) in [
        ("arrival_day", arrival_day),
        ("departure_day", departure_day),
    ] {
        let lit = smt_int(i128::from(val));
        let decl = format!("(declare-const {name} Int)\n(assert (= {name} {lit}))\n");
        if solver.load_smtlib2(decl.as_str()).is_err() {
            return fail_closed_port_entry(solver_ver, smt2, "Z3_DECL_ERROR", elapsed_us(start));
        }
        smt2.push_str(&decl);
        declared_int_names.push(name.to_string());
    }

    let mut rule_specs: Vec<(String, String)> = vec![
        (
            "M19_BERTH_LOA".to_string(),
            format!("(<= vessel_loa_m (+ berth_max_loa_m {FLOAT_COMPARISON_TOLERANCE_SMT}))"),
        ),
        (
            "M19_BERTH_BEAM".to_string(),
            format!("(<= vessel_beam_m (+ berth_max_beam_m {FLOAT_COMPARISON_TOLERANCE_SMT}))"),
        ),
        (
            "M40_UKC".to_string(),
            format!(
                "(>= (- (+ port_depth_m port_tide_m) (+ vessel_draft_m (+ squat_m wave_heave_m))) (- required_min_ukc_m {FLOAT_COMPARISON_TOLERANCE_SMT}))"
            ),
        ),
        (
            "WEATHER_WAVE_LIMIT".to_string(),
            format!("(<= forecast_hs_m (+ max_hs_m {FLOAT_COMPARISON_TOLERANCE_SMT}))"),
        ),
        (
            "WEATHER_WIND_LIMIT".to_string(),
            format!("(<= forecast_wind_kn (+ max_wind_kn {FLOAT_COMPARISON_TOLERANCE_SMT}))"),
        ),
    ];

    // Optional ECA fuel sulphur rule when vessel fuel sulphur is provided.
    let eca_limit_used = if let Some(sulphur) = input
        .vessel
        .fuel_sulphur_pct
        .filter(|v| v.is_finite() && *v >= 0.0)
    {
        let eca_rule = find_rule("ECA_FUEL_SULPHUR");
        let in_eca = input.port.in_eca.unwrap_or(false);
        let limit = if in_eca {
            eca_rule
                .and_then(|r| r.param_f64("eca_max_sulphur_pct"))
                .unwrap_or(0.10)
        } else {
            eca_rule
                .and_then(|r| r.param_f64("global_max_sulphur_pct"))
                .unwrap_or(0.50)
        };
        if let (Some(s_lit), Some(l_lit)) = (smt_real(sulphur), smt_real(limit)) {
            let decl = format!(
                "(declare-const fuel_sulphur_pct Real)\n(assert (= fuel_sulphur_pct {s_lit}))\n(declare-const max_sulphur_pct Real)\n(assert (= max_sulphur_pct {l_lit}))\n"
            );
            if solver.load_smtlib2(decl.as_str()).is_err() {
                return fail_closed_port_entry(
                    solver_ver,
                    smt2,
                    "Z3_DECL_ERROR",
                    elapsed_us(start),
                );
            }
            smt2.push_str(&decl);
            declared_real_names.push("fuel_sulphur_pct".to_string());
            declared_real_names.push("max_sulphur_pct".to_string());
            rule_specs.push((
                "ECA_FUEL_SULPHUR".to_string(),
                format!(
                    "(<= fuel_sulphur_pct (+ max_sulphur_pct {FLOAT_COMPARISON_TOLERANCE_SMT}))"
                ),
            ));
            Some((sulphur, limit, in_eca))
        } else {
            None
        }
    } else {
        None
    };

    // Statutory certificate rules from `port_entry_rules.toml`.
    // Keep per-rule certificate details so violations format exact days before arrival / stay.
    struct CertEvalMeta {
        kind: String,
        present: bool,
        expiry_day: Option<i64>,
    }
    let mut cert_meta: HashMap<String, CertEvalMeta> = HashMap::new();
    for rule in &applicable_cert_rules {
        let Some(kind) = rule.cert_kind.as_deref() else {
            continue;
        };
        // Pick the latest entered certificate of this kind (if renewed, latest expiry wins).
        let best = certs
            .iter()
            .filter(|c| c.kind.eq_ignore_ascii_case(kind) && c.present)
            .max_by_key(|c| {
                c.expires_on
                    .as_deref()
                    .and_then(parse_iso_date_to_epoch_days)
                    .unwrap_or(i64::MIN)
            });
        let present = best.is_some();
        let expiry_day = best
            .and_then(|c| c.expires_on.as_deref())
            .and_then(parse_iso_date_to_epoch_days);

        let sym = smt_ident(kind);
        let p_var = format!("cert_{sym}_present");
        let e_var = format!("cert_{sym}_expiry_day");
        let p_lit = if present { "true" } else { "false" };
        let e_val = expiry_day.unwrap_or(arrival_day - 1);
        let decl = format!(
            "(declare-const {p_var} Bool)\n(assert (= {p_var} {p_lit}))\n(declare-const {e_var} Int)\n(assert (= {e_var} {}))\n",
            smt_int(i128::from(e_val))
        );
        if solver.load_smtlib2(decl.as_str()).is_err() {
            return fail_closed_port_entry(solver_ver, smt2, "Z3_DECL_ERROR", elapsed_us(start));
        }
        smt2.push_str(&decl);
        declared_bool_names.push(p_var.clone());
        declared_int_names.push(e_var.clone());

        let expr = if rule.param_bool("requires_expiry") {
            format!("(and {p_var} (>= {e_var} departure_day))")
        } else {
            p_var
        };
        rule_specs.push((rule.id.clone(), expr));
        cert_meta.insert(
            rule.id.clone(),
            CertEvalMeta {
                kind: kind.to_string(),
                present,
                expiry_day,
            },
        );
    }

    let mut trackers: Vec<Bool> = Vec::with_capacity(rule_specs.len());
    let mut tracker_index: HashMap<String, usize> = HashMap::with_capacity(rule_specs.len());
    let mut tracker_names: Vec<String> = Vec::with_capacity(rule_specs.len());
    for (idx, (rule_id, expr)) in rule_specs.iter().enumerate() {
        let trk = format!("trk_{}", smt_ident(rule_id));
        let stmt = format!("(declare-const {trk} Bool)\n(assert (=> {trk} {expr}))\n");
        if solver.load_smtlib2(stmt.as_str()).is_err() {
            return fail_closed_port_entry(solver_ver, smt2, "Z3_RULE_ERROR", elapsed_us(start));
        }
        smt2.push_str(&stmt);
        tracker_index.insert(trk.clone(), idx);
        tracker_names.push(trk.clone());
        trackers.push(Bool::new_const(trk));
    }

    smt2.push_str(&format!(
        "(check-sat-assuming ({}))\n(get-unsat-core)\n",
        tracker_names.join(" ")
    ));

    // 3. Solve with iterative minimal unsat-core extraction (all violated rules, zero extra rules).
    let mut active: Vec<usize> = (0..trackers.len()).collect();
    let mut violated_indices: BTreeSet<usize> = BTreeSet::new();
    loop {
        if Instant::now() >= deadline {
            smt2.push_str("; timeout=true\n");
            return fail_closed_port_entry(
                solver_ver,
                smt2,
                "Z3_TIMEOUT_FAIL_CLOSED",
                elapsed_us(start),
            );
        }
        let assumptions: Vec<Bool> = active.iter().map(|&i| trackers[i].clone()).collect();
        match solver.check_assumptions(&assumptions) {
            SatResult::Sat => break,
            SatResult::Unsat => {
                let raw_core: Vec<usize> = solver
                    .get_unsat_core()
                    .iter()
                    .filter_map(|b| tracker_index.get(&b.to_string()).copied())
                    .collect();
                if raw_core.is_empty() {
                    return fail_closed_port_entry(
                        solver_ver,
                        smt2,
                        "Z3_EMPTY_UNSAT_CORE",
                        elapsed_us(start),
                    );
                }
                let min_core = minimize_unsat_core(&solver, &trackers, raw_core, deadline);
                violated_indices.extend(min_core.iter().copied());
                active.retain(|i| !min_core.contains(i));
            }
            SatResult::Unknown => {
                let reason = solver
                    .get_reason_unknown()
                    .unwrap_or_else(|| "unknown".to_string());
                smt2.push_str(&format!("; z3_unknown={}\n", reason.replace('\n', " ")));
                return fail_closed_port_entry(
                    solver_ver,
                    smt2,
                    "Z3_UNKNOWN_FAIL_CLOSED",
                    elapsed_us(start),
                );
            }
        }
    }

    let mut unsat_core_ids: Vec<String> = violated_indices
        .iter()
        .map(|&i| rule_specs[i].0.clone())
        .collect();
    unsat_core_ids.sort();
    unsat_core_ids.dedup();

    let mut witness_model: BTreeMap<String, String> = BTreeMap::new();
    if unsat_core_ids.is_empty() {
        if let Some(model) = solver.get_model() {
            for name in &declared_real_names {
                if let Some(v) = model.eval(&Real::new_const(name.as_str()), true) {
                    witness_model.insert(name.clone(), v.to_string());
                }
            }
            for name in &declared_int_names {
                if let Some(v) = model.eval(&Int::new_const(name.as_str()), true) {
                    witness_model.insert(name.clone(), v.to_string());
                }
            }
            for name in &declared_bool_names {
                if let Some(v) = model.eval(&Bool::new_const(name.as_str()), true) {
                    witness_model.insert(name.clone(), v.to_string());
                }
            }
        }
    }

    // 4. Construct human-readable bilingual reasons with legal citations from `port_entry_rules.toml`.
    let mut reasons: Vec<PortEntryReason> = Vec::with_capacity(unsat_core_ids.len());
    for rule_id in &unsat_core_ids {
        let def = find_rule(rule_id);
        let (detail_en, detail_tr) = match rule_id.as_str() {
            "M19_BERTH_LOA" => (
                format!("LOA {loa_m:.1} m exceeds berth max {berth_max_loa_m:.1} m ({rule_id})"),
                format!("gemi boyu {loa_m:.1} m rıhtım azami boyunu ({berth_max_loa_m:.1} m) aşıyor ({rule_id})"),
            ),
            "M19_BERTH_BEAM" => (
                format!("beam {beam_m:.1} m exceeds berth max {berth_max_beam_m:.1} m ({rule_id})"),
                format!("gemi genişliği {beam_m:.1} m rıhtım azami genişliğini ({berth_max_beam_m:.1} m) aşıyor ({rule_id})"),
            ),
            "M40_UKC" => (
                format!("draft {draft_m:.1} m vs available {available_max_draft_m:.1} m ({rule_id})"),
                format!("su çekimi {draft_m:.1} m / kullanılabilir sınır {available_max_draft_m:.1} m ({rule_id})"),
            ),
            "WEATHER_WAVE_LIMIT" => (
                format!("forecast wave Hs {hs_m:.1} m exceeds limit {max_hs_m:.1} m for {category} ({rule_id})"),
                format!("varış dalga yüksekliği {hs_m:.1} m, {category} sınırı {max_hs_m:.1} m üzerinde ({rule_id})"),
            ),
            "WEATHER_WIND_LIMIT" => (
                format!("forecast wind {wind_kn:.1} kn exceeds limit {max_wind_kn:.1} kn for {category} ({rule_id})"),
                format!("varış rüzgarı {wind_kn:.1} kn, {category} sınırı {max_wind_kn:.1} kn üzerinde ({rule_id})"),
            ),
            "ECA_FUEL_SULPHUR" => {
                if let Some((s, l, in_eca)) = eca_limit_used {
                    let area = if in_eca { "ECA" } else { "MARPOL global" };
                    (
                        format!("fuel sulphur {s:.2}% exceeds {area} limit {l:.2}% ({rule_id})"),
                        format!("yakıt kükürt oranı %{s:.2}, {area} sınırı %{l:.2} üzerinde ({rule_id})"),
                    )
                } else {
                    (
                        format!("fuel sulphur exceeds MARPOL limit ({rule_id})"),
                        format!("yakıt kükürt oranı MARPOL sınırını aşıyor ({rule_id})"),
                    )
                }
            }
            _ => {
                if let Some(meta) = cert_meta.get(rule_id) {
                    let label = cert_short_name(&meta.kind);
                    if !meta.present {
                        (
                            format!("{label} certificate is missing ({rule_id})"),
                            format!("{label} sertifikası eksik ({rule_id})"),
                        )
                    } else if let Some(exp_day) = meta.expiry_day {
                        if exp_day < arrival_day {
                            let days_before = arrival_day - exp_day;
                            (
                                format!("{label} expires {days_before} days before arrival ({rule_id})"),
                                format!("{label} varıştan {days_before} gün önce doluyor ({rule_id})"),
                            )
                        } else {
                            let days_short = departure_day - exp_day;
                            (
                                format!("{label} expires {days_short} days before port departure ({rule_id})"),
                                format!("{label} liman kalkışından {days_short} gün önce doluyor ({rule_id})"),
                            )
                        }
                    } else {
                        (
                            format!("{label} certificate is invalid ({rule_id})"),
                            format!("{label} sertifikası geçersiz ({rule_id})"),
                        )
                    }
                } else {
                    (
                        format!("rule {rule_id} violated"),
                        format!("{rule_id} kuralı ihlal edildi"),
                    )
                }
            }
        };

        reasons.push(PortEntryReason {
            rule_id: rule_id.clone(),
            detail_en,
            detail_tr,
            rule_text_en: def.map(|d| d.text_en.clone()).unwrap_or_default(),
            rule_text_tr: def.map(|d| d.text_tr.clone()).unwrap_or_default(),
            legal_source: def
                .map(RuleDefinition::legal_source_label)
                .unwrap_or_default(),
            legal_url: def.map(|d| d.legal_url.clone()).unwrap_or_default(),
        });
    }

    let (verdict, allowed, summary_en, summary_tr) = if unsat_core_ids.is_empty() {
        (
            PortEntryDecisionVerdict::Allowed,
            true,
            format!(
                "Allowed: all {} applicable port-entry rules satisfied (Z3 {solver_ver}, GT {gt:.0})",
                rule_specs.len()
            ),
            format!(
                "Girişe uygun: geçerli {} liman giriş kuralının tamamı sağlandı (Z3 {solver_ver}, GT {gt:.0})",
                rule_specs.len()
            ),
        )
    } else {
        let joined_en = reasons
            .iter()
            .map(|r| r.detail_en.as_str())
            .collect::<Vec<_>>()
            .join(" and ");
        let joined_tr = reasons
            .iter()
            .map(|r| r.detail_tr.as_str())
            .collect::<Vec<_>>()
            .join(" ve ");
        (
            PortEntryDecisionVerdict::NotAllowed,
            false,
            format!("Not allowed: {joined_en}"),
            format!("Girişe uygun değil: {joined_tr}"),
        )
    };

    smt2.push_str(&format!("; verdict={}\n", verdict.as_str()));
    let proof_sha256 = hex::encode(Sha256::digest(smt2.as_bytes()));

    PortEntryDecisionResult {
        verdict,
        allowed,
        solver_ran: true,
        solver_version: solver_ver,
        unsat_core_ids,
        missing_facts: Vec::new(),
        reasons,
        summary_en,
        summary_tr,
        assumptions,
        witness_model,
        elapsed_micros: elapsed_us(start),
        smt2_proof_script: smt2,
        proof_sha256,
    }
}

fn fail_closed_port_entry(
    solver_ver: String,
    mut smt2: String,
    reason_id: &str,
    elapsed_micros: u64,
) -> PortEntryDecisionResult {
    smt2.push_str(&format!("; verdict=UNKNOWN_REJECTED reason={reason_id}\n"));
    let proof_sha256 = hex::encode(Sha256::digest(smt2.as_bytes()));
    PortEntryDecisionResult {
        verdict: PortEntryDecisionVerdict::UnknownRejected,
        allowed: false,
        solver_ran: true,
        solver_version: solver_ver,
        unsat_core_ids: vec![reason_id.to_string()],
        missing_facts: Vec::new(),
        reasons: Vec::new(),
        summary_en: format!("Rejected (fail-closed): {reason_id}"),
        summary_tr: format!("Reddedildi (güvenli kapanış): {reason_id}"),
        assumptions: Vec::new(),
        witness_model: BTreeMap::new(),
        elapsed_micros,
        smt2_proof_script: smt2,
        proof_sha256,
    }
}

/// Parses a Z3 model `Real` term string (e.g. `12.0`, `(/ 15.0 2.0)`, `15/2`, `(- 3/4)`) to `f64`.
fn parse_z3_real(raw: &str) -> Option<f64> {
    let s = raw.trim();
    if let Ok(v) = s.parse::<f64>() {
        return v.is_finite().then_some(v);
    }
    if let Some(inner) = s.strip_prefix("(- ").and_then(|t| t.strip_suffix(')')) {
        return parse_z3_real(inner).map(|v| -v);
    }
    if let Some(inner) = s.strip_prefix("(/ ").and_then(|t| t.strip_suffix(')')) {
        let mut parts = inner.split_whitespace();
        let num = parse_z3_real(parts.next()?)?;
        let den = parse_z3_real(parts.next()?)?;
        if den != 0.0 {
            let q = num / den;
            return q.is_finite().then_some(q);
        }
        return None;
    }
    if let Some((n_str, d_str)) = s.split_once('/') {
        let num = n_str.trim().parse::<f64>().ok()?;
        let den = d_str.trim().parse::<f64>().ok()?;
        if den != 0.0 {
            let q = num / den;
            return q.is_finite().then_some(q);
        }
    }
    None
}

/// Optimises transit speed and arrival ETA to minimise voyage fuel (labelled cubic propeller
/// speed-power law) using real `z3::Optimize`, returning optimal speed, ETA, expected fuel burn,
/// and the exact list of binding constraints (or minimal unsat core when infeasible).
#[must_use]
pub fn optimize_arrival(input: &ArrivalOptimizationInput) -> ArrivalOptimizationResult {
    let start = Instant::now();
    let deadline = start + Duration::from_millis(u64::from(SITUATION_Z3_TIMEOUT_MS));
    let solver_ver = z3_solver_version();

    // Validate finite positive physical parameters (fail-closed on bad numeric input).
    let nums_ok = input.distance_nm.is_finite()
        && input.distance_nm > 0.0
        && input.min_speed_kn.is_finite()
        && input.min_speed_kn > 0.0
        && input.max_speed_kn.is_finite()
        && input.max_speed_kn > 0.0
        && input.service_speed_kn.is_finite()
        && input.service_speed_kn > 0.0
        && input.fuel_t_per_nm_at_service_speed.is_finite()
        && input.fuel_t_per_nm_at_service_speed > 0.0
        && input.port_depth_m.is_finite()
        && input.port_depth_m > 0.0
        && input.tide_m.is_finite()
        && input.vessel_draft_m.is_finite()
        && input.vessel_draft_m > 0.0
        && input.block_coeff.is_finite()
        && input.block_coeff > 0.0
        && input.required_min_ukc_m.is_finite()
        && input.required_min_ukc_m >= 0.0
        && input.forecast_hs_m.is_finite()
        && input.forecast_hs_m >= 0.0
        && input.forecast_wind_kn.is_finite()
        && input.forecast_wind_kn >= 0.0
        && input.fuel_sulphur_pct.is_finite()
        && input.fuel_sulphur_pct >= 0.0
        && input.compliant_fuel_on_board_t.is_finite()
        && input.compliant_fuel_on_board_t >= 0.0;

    if !nums_ok {
        return fail_closed_arrival(
            solver_ver,
            String::new(),
            "ARRIVAL_INPUT_INVALID",
            elapsed_us(start),
        );
    }

    let dep_latest_ms = input
        .departure_latest_ms
        .unwrap_or(input.departure_earliest_ms);
    if dep_latest_ms < input.departure_earliest_ms {
        return fail_closed_arrival(
            solver_ver,
            String::new(),
            "ARRIVAL_DEP_WINDOW_INVALID",
            elapsed_us(start),
        );
    }

    let base_ms = input.departure_earliest_ms;
    let max_dep_h = (dep_latest_ms - base_ms) as f64 / MS_PER_HOUR;
    let berth_open_h = (input.berth_window_open_ms - base_ms) as f64 / MS_PER_HOUR;
    let berth_close_h = (input.berth_window_close_ms - base_ms) as f64 / MS_PER_HOUR;
    let tide_win = match (input.tide_window_open_ms, input.tide_window_close_ms) {
        (Some(o), Some(c)) => Some((
            (o - base_ms) as f64 / MS_PER_HOUR,
            (c - base_ms) as f64 / MS_PER_HOUR,
        )),
        _ => None,
    };

    let category = normalize_ship_category(&input.ship_type).unwrap_or("other_cargo");
    let max_hs_m = max_hs_for_category(category);
    let max_wind_kn = max_wind_for_category(category);

    let eca_rule = find_rule("ECA_FUEL_SULPHUR");
    let max_sulphur_pct = if input.in_eca {
        eca_rule
            .and_then(|r| r.param_f64("eca_max_sulphur_pct"))
            .unwrap_or(0.10)
    } else {
        eca_rule
            .and_then(|r| r.param_f64("global_max_sulphur_pct"))
            .unwrap_or(0.50)
    };

    let ukc_rule = find_rule("M40_UKC");
    let squat_divisor = ukc_rule
        .and_then(|r| r.param_f64("squat_divisor"))
        .unwrap_or(100.0);
    let heave_factor = ukc_rule
        .and_then(|r| r.param_f64("wave_heave_factor"))
        .unwrap_or(0.5);

    // Exact speed bounds mapped to transit_h = D / v (strictly decreasing in v -> maximizing
    // transit_h minimizes speed v and therefore minimizes cubic-law fuel F(v) = f_s * D * (v/v_s)^2).
    let min_transit_from_speed = input.distance_nm / input.max_speed_kn;
    let max_transit_from_speed = input.distance_nm / input.min_speed_kn;

    // UKC squat upper speed ceiling: depth + tide - draft - Cb*v^2/100 - heave >= req_ukc
    let net_static_ukc = input.port_depth_m + input.tide_m
        - input.vessel_draft_m
        - heave_factor * input.forecast_hs_m
        - input.required_min_ukc_m;
    let ukc_min_transit_h: Option<f64> = if net_static_ukc > 0.0 {
        let v_ukc_max = (squat_divisor * net_static_ukc / input.block_coeff).sqrt();
        if v_ukc_max > 0.0 && v_ukc_max.is_finite() {
            Some(input.distance_nm / v_ukc_max)
        } else {
            None
        }
    } else {
        None
    };

    // Fuel budget upper speed ceiling: f_s * D * (v / v_s)^2 <= compliant_fuel_on_board_t
    let base_service_fuel = input.fuel_t_per_nm_at_service_speed * input.distance_nm;
    let fuel_min_transit_h: Option<f64> = if input.compliant_fuel_on_board_t > 0.0 {
        let v_fuel_max =
            input.service_speed_kn * (input.compliant_fuel_on_board_t / base_service_fuel).sqrt();
        if v_fuel_max > 0.0 && v_fuel_max.is_finite() {
            Some(input.distance_nm / v_fuel_max)
        } else {
            None
        }
    } else {
        None
    };

    let port_stay_h = f64::from(input.days_in_port) * 24.0;

    // Build SMT-LIB2 constraint list (shared between `z3::Optimize` and unsat-core `z3::Solver`).
    let mut header = String::with_capacity(2048);
    header.push_str("; CAELUS Arrival Fuel Optimisation — Real Z3 Optimize\n");
    header.push_str(&format!("; assumption: {CUBIC_FUEL_LAW_ASSUMPTION}\n"));
    let Some(max_dep_lit) = smt_real(max_dep_h) else {
        return fail_closed_arrival(solver_ver, header, "NON_FINITE_DEP", elapsed_us(start));
    };
    header.push_str("(declare-const dep_h Real)\n");
    header.push_str("(declare-const transit_h Real)\n");
    header.push_str("(declare-const eta_h Real)\n");
    header.push_str(&format!(
        "(assert (and (>= dep_h 0.0) (<= dep_h {max_dep_lit}) (> transit_h 0.0) (= eta_h (+ dep_h transit_h))))\n"
    ));

    let mut named_constraints: Vec<(String, String)> = Vec::new();

    // 1. SPEED_ENVELOPE
    if let (Some(t_min), Some(t_max)) = (
        smt_real(min_transit_from_speed),
        smt_real(max_transit_from_speed),
    ) {
        named_constraints.push((
            "SPEED_ENVELOPE".to_string(),
            format!("(and (>= transit_h {t_min}) (<= transit_h {t_max}))"),
        ));
    }

    // 2. BERTH_WINDOW
    if let (Some(bo), Some(bc)) = (smt_real(berth_open_h), smt_real(berth_close_h)) {
        named_constraints.push((
            "BERTH_WINDOW".to_string(),
            format!("(and (>= eta_h {bo}) (<= eta_h {bc}))"),
        ));
    }

    // 3. TIDE_WINDOW
    if let Some((to_h, tc_h)) = tide_win {
        if let (Some(to), Some(tc)) = (smt_real(to_h), smt_real(tc_h)) {
            named_constraints.push((
                "TIDE_WINDOW".to_string(),
                format!("(and (>= eta_h {to}) (<= eta_h {tc}))"),
            ));
        }
    }

    // 4. M40_UKC (with squat and wave heave)
    let ukc_expr = match ukc_min_transit_h.and_then(smt_real) {
        Some(t_ukc) => format!("(>= transit_h {t_ukc})"),
        None => "false".to_string(),
    };
    named_constraints.push(("M40_UKC".to_string(), ukc_expr));

    // 5. WEATHER_WAVE_LIMIT & WEATHER_WIND_LIMIT
    if let (Some(hs_l), Some(mhs_l)) = (smt_real(input.forecast_hs_m), smt_real(max_hs_m)) {
        named_constraints.push((
            "WEATHER_WAVE_LIMIT".to_string(),
            format!("(<= {hs_l} (+ {mhs_l} {FLOAT_COMPARISON_TOLERANCE_SMT}))"),
        ));
    }
    if let (Some(w_l), Some(mw_l)) = (smt_real(input.forecast_wind_kn), smt_real(max_wind_kn)) {
        named_constraints.push((
            "WEATHER_WIND_LIMIT".to_string(),
            format!("(<= {w_l} (+ {mw_l} {FLOAT_COMPARISON_TOLERANCE_SMT}))"),
        ));
    }

    // 6. ECA_FUEL_SULPHUR (sulphur content + compliant fuel reserve)
    let eca_expr = match (
        smt_real(input.fuel_sulphur_pct),
        smt_real(max_sulphur_pct),
        fuel_min_transit_h.and_then(smt_real),
    ) {
        (Some(s), Some(ms), Some(t_fuel)) => format!(
            "(and (<= {s} (+ {ms} {FLOAT_COMPARISON_TOLERANCE_SMT})) (>= transit_h {t_fuel}))"
        ),
        _ => "false".to_string(),
    };
    named_constraints.push(("ECA_FUEL_SULPHUR".to_string(), eca_expr));

    // 7. Certificate validity at arrival + port stay
    let mut cert_deadlines_h: Vec<(String, f64)> = Vec::new();
    for cert in &input.required_certificates {
        let cert_exp_h = (cert.expiry_ms - base_ms) as f64 / MS_PER_HOUR;
        let max_eta_h = cert_exp_h - port_stay_h;
        cert_deadlines_h.push((cert.rule_id.clone(), max_eta_h));
        if let Some(lim) = smt_real(max_eta_h) {
            named_constraints.push((cert.rule_id.clone(), format!("(<= eta_h {lim})")));
        }
    }

    // Solve with `z3::Optimize`.
    let opt = Optimize::new();
    let mut params = Params::new();
    params.set_u32("timeout", SITUATION_Z3_TIMEOUT_MS);
    if opt.set_params(&params).is_err() {
        return fail_closed_arrival(
            solver_ver,
            header,
            "Z3_OPTIMIZE_PARAMS_REJECTED",
            elapsed_us(start),
        );
    }

    let mut opt_smt = header.clone();
    for (rule_id, expr) in &named_constraints {
        opt_smt.push_str(&format!("; rule {rule_id}\n(assert {expr})\n"));
    }
    if opt.load_smtlib2(opt_smt.as_str()).is_err() {
        return fail_closed_arrival(
            solver_ver,
            opt_smt,
            "Z3_OPTIMIZE_SCRIPT_REJECTED",
            elapsed_us(start),
        );
    }

    // Maximize transit_h (equivalently minimize speed v = D/transit_h and cubic-law fuel),
    // then break ties by earliest departure.
    let transit_sym = Real::new_const("transit_h");
    let dep_sym = Real::new_const("dep_h");
    opt.maximize(&transit_sym);
    opt.minimize(&dep_sym);
    opt_smt.push_str("(maximize transit_h)\n(minimize dep_h)\n(check-sat)\n(get-model)\n");

    match opt.check(&[]) {
        SatResult::Sat => {
            let Some(model) = opt.get_model() else {
                return fail_closed_arrival(
                    solver_ver,
                    opt_smt,
                    "Z3_MODEL_MISSING",
                    elapsed_us(start),
                );
            };
            let transit_h = model
                .eval(&transit_sym, true)
                .and_then(|v| parse_z3_real(&v.to_string()));
            let dep_h = model
                .eval(&dep_sym, true)
                .and_then(|v| parse_z3_real(&v.to_string()));
            let (Some(transit_h), Some(dep_h)) = (transit_h, dep_h) else {
                return fail_closed_arrival(
                    solver_ver,
                    opt_smt,
                    "Z3_MODEL_PARSE_FAILED",
                    elapsed_us(start),
                );
            };
            if transit_h <= 0.0 {
                return fail_closed_arrival(
                    solver_ver,
                    opt_smt,
                    "Z3_NONPOSITIVE_TRANSIT",
                    elapsed_us(start),
                );
            }

            let speed_kn = input.distance_nm / transit_h;
            let eta_h = dep_h + transit_h;
            let expected_fuel_t = base_service_fuel
                * (speed_kn / input.service_speed_kn)
                * (speed_kn / input.service_speed_kn);
            let optimal_dep_ms = base_ms + (dep_h * MS_PER_HOUR).round() as i64;
            let optimal_eta_ms = base_ms + (eta_h * MS_PER_HOUR).round() as i64;

            // Nonlinear QF_NRA witness re-verification in Z3 Solver.
            if let (
                Some(v_lit),
                Some(t_lit),
                Some(d_lit),
                Some(f_lit),
                Some(fs_lit),
                Some(vs_lit),
            ) = (
                smt_real(speed_kn),
                smt_real(transit_h),
                smt_real(input.distance_nm),
                smt_real(expected_fuel_t),
                smt_real(base_service_fuel),
                smt_real(input.service_speed_kn),
            ) {
                let verify_script = format!(
                    "(declare-const v_opt Real)\n(declare-const t_opt Real)\n(declare-const fuel_opt Real)\n(assert (= v_opt {v_lit}))\n(assert (= t_opt {t_lit}))\n(assert (= fuel_opt {f_lit}))\n(assert (<= (abs (- (* v_opt t_opt) {d_lit})) (/ 1 10000)))\n(assert (<= (abs (- (* fuel_opt (* {vs_lit} {vs_lit})) (* {fs_lit} (* v_opt v_opt)))) (/ 1 100)))\n"
                );
                let verifier = Solver::new();
                if verifier.load_smtlib2(verify_script.as_str()).is_err()
                    || verifier.check() != SatResult::Sat
                {
                    return fail_closed_arrival(
                        solver_ver,
                        opt_smt,
                        "Z3_OPTIMUM_RECHECK_FAILED",
                        elapsed_us(start),
                    );
                }
                opt_smt.push_str("; Nonlinear cubic-fuel witness verified SAT in Z3 QF_NRA\n");
                opt_smt.push_str(&verify_script);
            }

            // Identify exact binding constraints at the optimum (within 1e-4 tolerance).
            let mut binding: Vec<String> = Vec::new();
            let tol = 1e-4;
            if (speed_kn - input.min_speed_kn).abs() <= tol {
                binding.push("SPEED_MIN".to_string());
            }
            if (speed_kn - input.max_speed_kn).abs() <= tol {
                binding.push("SPEED_MAX".to_string());
            }
            if (eta_h - berth_open_h).abs() <= tol {
                binding.push("BERTH_WINDOW_OPEN".to_string());
            }
            if (eta_h - berth_close_h).abs() <= tol {
                binding.push("BERTH_WINDOW_CLOSE".to_string());
            }
            if let Some((to_h, tc_h)) = tide_win {
                if (eta_h - to_h).abs() <= tol {
                    binding.push("TIDE_WINDOW_OPEN".to_string());
                }
                if (eta_h - tc_h).abs() <= tol {
                    binding.push("TIDE_WINDOW_CLOSE".to_string());
                }
            }
            if let Some(t_ukc) = ukc_min_transit_h {
                if (transit_h - t_ukc).abs() <= tol {
                    binding.push("M40_UKC".to_string());
                }
            }
            if let Some(t_fuel) = fuel_min_transit_h {
                if (transit_h - t_fuel).abs() <= tol {
                    binding.push("ECA_FUEL_SULPHUR".to_string());
                }
            }
            for (cid, max_eta_h) in &cert_deadlines_h {
                if (eta_h - max_eta_h).abs() <= tol {
                    binding.push(cid.clone());
                }
            }

            opt_smt.push_str("; verdict=ALLOWED\n");
            let proof_sha256 = hex::encode(Sha256::digest(opt_smt.as_bytes()));
            ArrivalOptimizationResult {
                verdict: PortEntryDecisionVerdict::Allowed,
                solver_version: solver_ver,
                optimal_speed_kn: Some(speed_kn),
                optimal_departure_ms: Some(optimal_dep_ms),
                optimal_eta_ms: Some(optimal_eta_ms),
                expected_fuel_t: Some(expected_fuel_t),
                binding_constraints: binding,
                unsat_core_ids: Vec::new(),
                fuel_model_assumption: CUBIC_FUEL_LAW_ASSUMPTION.to_string(),
                elapsed_micros: elapsed_us(start),
                smt2_proof_script: opt_smt,
                proof_sha256,
            }
        }
        SatResult::Unsat => {
            // Run tracked Solver to extract the exact minimal unsat core.
            let core_solver = Solver::new();
            let mut cparams = Params::new();
            cparams.set_u32("timeout", SITUATION_Z3_TIMEOUT_MS);
            let _ = core_solver.set_params(&cparams);
            let mut core_smt = String::from("(set-option :produce-unsat-cores true)\n");
            core_smt.push_str(&header);
            if core_solver.load_smtlib2(core_smt.as_str()).is_err() {
                return fail_closed_arrival(
                    solver_ver,
                    core_smt,
                    "Z3_CORE_SOLVER_INIT_FAILED",
                    elapsed_us(start),
                );
            }
            let mut trackers: Vec<Bool> = Vec::with_capacity(named_constraints.len());
            let mut tracker_index: HashMap<String, usize> =
                HashMap::with_capacity(named_constraints.len());
            for (idx, (rule_id, expr)) in named_constraints.iter().enumerate() {
                let trk = format!("trk_{idx}_{}", smt_ident(rule_id));
                let stmt = format!("(declare-const {trk} Bool)\n(assert (=> {trk} {expr}))\n");
                if core_solver.load_smtlib2(stmt.as_str()).is_err() {
                    return fail_closed_arrival(
                        solver_ver,
                        core_smt,
                        "Z3_CORE_RULE_LOAD_FAILED",
                        elapsed_us(start),
                    );
                }
                core_smt.push_str(&stmt);
                tracker_index.insert(trk.clone(), idx);
                trackers.push(Bool::new_const(trk));
            }

            let mut unsat_core_ids: Vec<String> = Vec::new();
            if core_solver.check_assumptions(&trackers) == SatResult::Unsat {
                let raw_core: Vec<usize> = core_solver
                    .get_unsat_core()
                    .iter()
                    .filter_map(|b| tracker_index.get(&b.to_string()).copied())
                    .collect();
                let min_core = minimize_unsat_core(&core_solver, &trackers, raw_core, deadline);
                unsat_core_ids = min_core
                    .into_iter()
                    .map(|i| named_constraints[i].0.clone())
                    .collect();
                unsat_core_ids.sort();
                unsat_core_ids.dedup();
            }
            core_smt.push_str("; verdict=NOT_ALLOWED\n");
            let proof_sha256 = hex::encode(Sha256::digest(core_smt.as_bytes()));
            ArrivalOptimizationResult {
                verdict: PortEntryDecisionVerdict::NotAllowed,
                solver_version: solver_ver,
                optimal_speed_kn: None,
                optimal_departure_ms: None,
                optimal_eta_ms: None,
                expected_fuel_t: None,
                binding_constraints: Vec::new(),
                unsat_core_ids,
                fuel_model_assumption: CUBIC_FUEL_LAW_ASSUMPTION.to_string(),
                elapsed_micros: elapsed_us(start),
                smt2_proof_script: core_smt,
                proof_sha256,
            }
        }
        SatResult::Unknown => fail_closed_arrival(
            solver_ver,
            opt_smt,
            "Z3_OPTIMIZE_UNKNOWN_FAIL_CLOSED",
            elapsed_us(start),
        ),
    }
}

fn fail_closed_arrival(
    solver_ver: String,
    mut smt2: String,
    reason_id: &str,
    elapsed_micros: u64,
) -> ArrivalOptimizationResult {
    smt2.push_str(&format!("; verdict=UNKNOWN_REJECTED reason={reason_id}\n"));
    let proof_sha256 = hex::encode(Sha256::digest(smt2.as_bytes()));
    ArrivalOptimizationResult {
        verdict: PortEntryDecisionVerdict::UnknownRejected,
        solver_version: solver_ver,
        optimal_speed_kn: None,
        optimal_departure_ms: None,
        optimal_eta_ms: None,
        expected_fuel_t: None,
        binding_constraints: Vec::new(),
        unsat_core_ids: vec![reason_id.to_string()],
        fuel_model_assumption: CUBIC_FUEL_LAW_ASSUMPTION.to_string(),
        elapsed_micros,
        smt2_proof_script: smt2,
        proof_sha256,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    fn full_valid_certs(expiry: &str) -> Vec<EnteredCertificateFact> {
        let kinds = [
            "load-line",
            "pssc",
            "csscc",
            "csse",
            "cssr",
            "smc",
            "issc",
            "iopp",
            "iapp",
            "bwm",
            "mlc",
            "bunkers",
            "wreck",
            "clc",
            "ibc-cof",
            "igc-cof",
            "us-cofr",
            "eu-ihm",
        ];
        kinds
            .into_iter()
            .map(|k| EnteredCertificateFact {
                kind: k.to_string(),
                present: true,
                expires_on: Some(expiry.to_string()),
            })
            .collect()
    }

    fn baseline_compliant_port_entry() -> PortEntrySituationInput {
        PortEntrySituationInput {
            vessel: PortEntryVesselInput {
                imo: Some("9357597".to_string()),
                name: Some("MV TEST CARGO".to_string()),
                loa_m: Some(180.0),
                beam_m: Some(28.0),
                draft_m: Some(8.5),
                ship_type: Some("container".to_string()),
                gross_tonnage: Some(18_000.0),
                flag_iso2: Some("TR".to_string()),
                block_coeff: Some(0.75),
                approach_speed_kn: Some(6.0),
                fuel_sulphur_pct: Some(0.08),
                certificates: Some(full_valid_certs("2027-06-01")),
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
        }
    }

    fn set_cert_expiry(
        input: &mut PortEntrySituationInput,
        kind: &str,
        expires_on: Option<&str>,
        present: bool,
    ) {
        if let Some(certs) = input.vessel.certificates.as_mut() {
            certs.retain(|c| c.kind != kind);
            if present {
                certs.push(EnteredCertificateFact {
                    kind: kind.to_string(),
                    present: true,
                    expires_on: expires_on.map(ToString::to_string),
                });
            }
        }
    }

    #[test]
    fn baseline_port_entry_is_allowed_with_witness_model() {
        let input = baseline_compliant_port_entry();
        let res = decide_port_entry_z3(&input);
        assert_eq!(res.verdict, PortEntryDecisionVerdict::Allowed);
        assert!(res.allowed);
        assert!(res.solver_ran);
        assert!(res.unsat_core_ids.is_empty());
        assert!(res.missing_facts.is_empty());
        assert!(!res.witness_model.is_empty());
        assert!(res.witness_model.contains_key("vessel_draft_m"));
        assert_eq!(res.proof_sha256.len(), 64);
    }

    #[test]
    fn unknown_inputs_are_never_guessed() {
        let mut input = baseline_compliant_port_entry();
        input.vessel.draft_m = None;
        input.port.depth_m = None;
        input.eta_date = None;
        let res = decide_port_entry_z3(&input);
        assert_eq!(res.verdict, PortEntryDecisionVerdict::UnknownInput);
        assert!(!res.allowed);
        assert!(!res.solver_ran);
        assert_eq!(
            res.missing_facts,
            vec![
                "eta_date".to_string(),
                "port.depth_m".to_string(),
                "vessel.draft_m".to_string(),
            ]
        );

        // Missing expiry date on an entered required certificate -> UNKNOWN_INPUT
        let mut missing_exp = baseline_compliant_port_entry();
        set_cert_expiry(&mut missing_exp, "iopp", None, true);
        let res2 = decide_port_entry_z3(&missing_exp);
        assert_eq!(res2.verdict, PortEntryDecisionVerdict::UnknownInput);
        assert_eq!(
            res2.missing_facts,
            vec!["certificate.iopp.expires_on".to_string()]
        );
    }

    #[test]
    fn twelve_exact_unsat_core_cases_match_expected_rule_sets() {
        // 1. M19_BERTH_LOA
        let mut c1 = baseline_compliant_port_entry();
        c1.vessel.loa_m = Some(225.0);
        let r1 = decide_port_entry_z3(&c1);
        assert_eq!(r1.verdict, PortEntryDecisionVerdict::NotAllowed);
        assert_eq!(r1.unsat_core_ids, vec!["M19_BERTH_LOA"]);

        // 2. M19_BERTH_BEAM
        let mut c2 = baseline_compliant_port_entry();
        c2.vessel.beam_m = Some(36.0);
        let r2 = decide_port_entry_z3(&c2);
        assert_eq!(r2.verdict, PortEntryDecisionVerdict::NotAllowed);
        assert_eq!(r2.unsat_core_ids, vec!["M19_BERTH_BEAM"]);

        // 3. M40_UKC
        let mut c3 = baseline_compliant_port_entry();
        c3.vessel.draft_m = Some(11.2);
        c3.port.depth_m = Some(12.57);
        c3.port.tide_m = Some(0.0);
        let r3 = decide_port_entry_z3(&c3);
        assert_eq!(r3.verdict, PortEntryDecisionVerdict::NotAllowed);
        assert_eq!(r3.unsat_core_ids, vec!["M40_UKC"]);
        assert!(
            r3.summary_en
                .contains("draft 11.2 m vs available 10.8 m (M40_UKC)"),
            "got: {}",
            r3.summary_en
        );

        // 4. WEATHER_WAVE_LIMIT
        let mut c4 = baseline_compliant_port_entry();
        c4.vessel.ship_type = Some("passenger".to_string());
        c4.forecast_at_eta.hs_m = Some(4.2);
        c4.port.depth_m = Some(16.0);
        let r4 = decide_port_entry_z3(&c4);
        assert_eq!(r4.verdict, PortEntryDecisionVerdict::NotAllowed);
        assert_eq!(r4.unsat_core_ids, vec!["WEATHER_WAVE_LIMIT"]);

        // 5. WEATHER_WIND_LIMIT
        let mut c5 = baseline_compliant_port_entry();
        c5.forecast_at_eta.wind_kn = Some(34.0);
        let r5 = decide_port_entry_z3(&c5);
        assert_eq!(r5.verdict, PortEntryDecisionVerdict::NotAllowed);
        assert_eq!(r5.unsat_core_ids, vec!["WEATHER_WIND_LIMIT"]);

        // 6. ECA_FUEL_SULPHUR
        let mut c6 = baseline_compliant_port_entry();
        c6.vessel.fuel_sulphur_pct = Some(0.45);
        let r6 = decide_port_entry_z3(&c6);
        assert_eq!(r6.verdict, PortEntryDecisionVerdict::NotAllowed);
        assert_eq!(r6.unsat_core_ids, vec!["ECA_FUEL_SULPHUR"]);

        // 7. CERT_IOPP (expires 3 days before arrival)
        let mut c7 = baseline_compliant_port_entry();
        set_cert_expiry(&mut c7, "iopp", Some("2026-12-17"), true);
        let r7 = decide_port_entry_z3(&c7);
        assert_eq!(r7.verdict, PortEntryDecisionVerdict::NotAllowed);
        assert_eq!(r7.unsat_core_ids, vec!["CERT_IOPP"]);
        assert!(
            r7.summary_en
                .contains("IOPP expires 3 days before arrival (CERT_IOPP)"),
            "got: {}",
            r7.summary_en
        );

        // 8. CERT_SMC (missing entirely)
        let mut c8 = baseline_compliant_port_entry();
        set_cert_expiry(&mut c8, "smc", None, false);
        let r8 = decide_port_entry_z3(&c8);
        assert_eq!(r8.verdict, PortEntryDecisionVerdict::NotAllowed);
        assert_eq!(r8.unsat_core_ids, vec!["CERT_SMC"]);

        // 9. CERT_ISSC (valid at ETA 2026-12-20, expires during 5-day stay on 2026-12-22)
        let mut c9 = baseline_compliant_port_entry();
        c9.days_in_port = Some(5);
        set_cert_expiry(&mut c9, "issc", Some("2026-12-22"), true);
        let r9 = decide_port_entry_z3(&c9);
        assert_eq!(r9.verdict, PortEntryDecisionVerdict::NotAllowed);
        assert_eq!(r9.unsat_core_ids, vec!["CERT_ISSC"]);

        // 10. CERT_US_COFR (calling at USNYC without COFR)
        let mut c10 = baseline_compliant_port_entry();
        c10.port.unlocode = Some("USNYC".to_string());
        c10.port.country_iso2 = Some("US".to_string());
        set_cert_expiry(&mut c10, "us-cofr", None, false);
        let r10 = decide_port_entry_z3(&c10);
        assert_eq!(r10.verdict, PortEntryDecisionVerdict::NotAllowed);
        assert_eq!(r10.unsat_core_ids, vec!["CERT_US_COFR"]);

        // 11. Exact Requirement 3 dual violation: M40_UKC + CERT_IOPP
        let mut c11 = baseline_compliant_port_entry();
        c11.vessel.draft_m = Some(11.2);
        c11.port.depth_m = Some(12.57);
        c11.port.tide_m = Some(0.0);
        set_cert_expiry(&mut c11, "iopp", Some("2026-12-17"), true);
        let r11 = decide_port_entry_z3(&c11);
        assert_eq!(r11.verdict, PortEntryDecisionVerdict::NotAllowed);
        assert_eq!(r11.unsat_core_ids, vec!["CERT_IOPP", "M40_UKC"]);
        assert!(r11.summary_en.contains("M40_UKC") && r11.summary_en.contains("CERT_IOPP"));

        // 12. Triple violation: LOA + beam + wind (compliant UKC & certs must NOT appear)
        let mut c12 = baseline_compliant_port_entry();
        c12.vessel.loa_m = Some(240.0);
        c12.vessel.beam_m = Some(35.0);
        c12.forecast_at_eta.wind_kn = Some(38.0);
        let r12 = decide_port_entry_z3(&c12);
        assert_eq!(r12.verdict, PortEntryDecisionVerdict::NotAllowed);
        assert_eq!(
            r12.unsat_core_ids,
            vec!["M19_BERTH_BEAM", "M19_BERTH_LOA", "WEATHER_WIND_LIMIT"]
        );
    }

    #[test]
    fn optimize_arrival_matches_three_hand_computed_optima_and_coupled_unsat_core() {
        let base_ms: i64 = 1_800_000_000_000;
        let h = |hours: f64| base_ms + (hours * MS_PER_HOUR) as i64;

        // Hand-computed Case 1: Unconstrained slow steaming -> v* = 10.0 kn, transit = 12.0 h,
        // F(10) = 0.20 * 120 * (10 / 20)^2 = 6.0 t, binding: SPEED_MIN.
        let case1 = ArrivalOptimizationInput {
            distance_nm: 120.0,
            departure_earliest_ms: base_ms,
            departure_latest_ms: Some(base_ms),
            min_speed_kn: 10.0,
            max_speed_kn: 20.0,
            service_speed_kn: 20.0,
            fuel_t_per_nm_at_service_speed: 0.20,
            berth_window_open_ms: h(4.0),
            berth_window_close_ms: h(20.0),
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
            required_certificates: vec![ArrivalCertExpiryInput {
                rule_id: "CERT_IOPP".to_string(),
                expiry_ms: h(240.0),
            }],
        };
        let res1 = optimize_arrival(&case1);
        assert_eq!(res1.verdict, PortEntryDecisionVerdict::Allowed);
        assert!((res1.optimal_speed_kn.unwrap() - 10.0).abs() < 1e-4);
        assert_eq!(res1.optimal_eta_ms.unwrap(), h(12.0));
        assert!((res1.expected_fuel_t.unwrap() - 6.0).abs() < 1e-4);
        assert!(res1.binding_constraints.contains(&"SPEED_MIN".to_string()));

        // Hand-computed Case 2: Berth window closes at +10.0 h over 150 nm ->
        // v* = 150 / 10 = 15.0 kn, F(15) = 0.20 * 150 * (15 / 20)^2 = 16.875 t,
        // binding: BERTH_WINDOW_CLOSE.
        let mut case2 = case1.clone();
        case2.distance_nm = 150.0;
        case2.berth_window_open_ms = h(8.0);
        case2.berth_window_close_ms = h(10.0);
        let res2 = optimize_arrival(&case2);
        assert_eq!(res2.verdict, PortEntryDecisionVerdict::Allowed);
        assert!((res2.optimal_speed_kn.unwrap() - 15.0).abs() < 1e-4);
        assert_eq!(res2.optimal_eta_ms.unwrap(), h(10.0));
        assert!((res2.expected_fuel_t.unwrap() - 16.875).abs() < 1e-4);
        assert!(res2
            .binding_constraints
            .contains(&"BERTH_WINDOW_CLOSE".to_string()));

        // Hand-computed Case 3: High-tide window closes at +9.0 h over 144 nm (v_service=18, f_s=0.25) ->
        // v* = 144 / 9 = 16.0 kn, F(16) = 0.25 * 144 * (16 / 18)^2 = 256/9 = 28.444444 t,
        // binding: TIDE_WINDOW_CLOSE.
        let mut case3 = case1.clone();
        case3.distance_nm = 144.0;
        case3.min_speed_kn = 9.0;
        case3.max_speed_kn = 18.0;
        case3.service_speed_kn = 18.0;
        case3.fuel_t_per_nm_at_service_speed = 0.25;
        case3.berth_window_open_ms = h(6.0);
        case3.berth_window_close_ms = h(15.0);
        case3.tide_window_open_ms = Some(h(7.0));
        case3.tide_window_close_ms = Some(h(9.0));
        let res3 = optimize_arrival(&case3);
        assert_eq!(res3.verdict, PortEntryDecisionVerdict::Allowed);
        assert!((res3.optimal_speed_kn.unwrap() - 16.0).abs() < 1e-4);
        assert_eq!(res3.optimal_eta_ms.unwrap(), h(9.0));
        assert!((res3.expected_fuel_t.unwrap() - (256.0 / 9.0)).abs() < 1e-3);
        assert!(res3
            .binding_constraints
            .contains(&"TIDE_WINDOW_CLOSE".to_string()));

        // Coupled UNSAT case 13: Berth closes at +10 h (requires v >= 15 kn for 150 nm),
        // but shallow UKC squat limits speed to sqrt(100 * 1.2 / 0.8) = 12.247 kn (transit >= 12.247 h).
        // Neither rule alone is UNSAT; together minimal core is exactly ["BERTH_WINDOW", "M40_UKC"].
        let mut coupled = case2.clone();
        coupled.port_depth_m = 11.2;
        coupled.tide_m = 0.0;
        coupled.vessel_draft_m = 8.5;
        coupled.block_coeff = 0.80;
        coupled.required_min_ukc_m = 1.0;
        coupled.forecast_hs_m = 1.0; // net static ukc = 11.2 - 8.5 - 0.5 - 1.0 = 1.2 m -> v_max_ukc = 12.25 kn
        let res_coupled = optimize_arrival(&coupled);
        assert_eq!(res_coupled.verdict, PortEntryDecisionVerdict::NotAllowed);
        assert_eq!(res_coupled.unsat_core_ids, vec!["BERTH_WINDOW", "M40_UKC"]);
    }

    #[test]
    fn every_embedded_toml_rule_test_case_matches_real_z3() {
        let cat = port_entry_rule_catalog();
        let base_ms: i64 = 1_800_000_000_000;
        let h = |hours: f64| base_ms + (hours * MS_PER_HOUR) as i64;

        for rule in &cat.rules {
            for tc in &rule.tests {
                if rule.category == "window" {
                    let mut opt_in = ArrivalOptimizationInput {
                        distance_nm: tc
                            .inputs
                            .get("distance_nm")
                            .and_then(|v| v.as_f64())
                            .unwrap_or(120.0),
                        departure_earliest_ms: base_ms,
                        departure_latest_ms: Some(base_ms),
                        min_speed_kn: tc
                            .inputs
                            .get("min_speed_kn")
                            .and_then(|v| v.as_f64())
                            .unwrap_or(10.0),
                        max_speed_kn: tc
                            .inputs
                            .get("max_speed_kn")
                            .and_then(|v| v.as_f64())
                            .unwrap_or(20.0),
                        service_speed_kn: 20.0,
                        fuel_t_per_nm_at_service_speed: 0.20,
                        berth_window_open_ms: h(tc
                            .inputs
                            .get("berth_open_h")
                            .and_then(|v| v.as_f64())
                            .unwrap_or(4.0)),
                        berth_window_close_ms: h(tc
                            .inputs
                            .get("berth_close_h")
                            .and_then(|v| v.as_f64())
                            .unwrap_or(20.0)),
                        tide_window_open_ms: tc
                            .inputs
                            .get("tide_open_h")
                            .and_then(|v| v.as_f64())
                            .map(h),
                        tide_window_close_ms: tc
                            .inputs
                            .get("tide_close_h")
                            .and_then(|v| v.as_f64())
                            .map(h),
                        port_depth_m: 18.0,
                        tide_m: 0.5,
                        vessel_draft_m: 8.0,
                        block_coeff: 0.75,
                        required_min_ukc_m: 1.0,
                        forecast_hs_m: 1.0,
                        forecast_wind_kn: 15.0,
                        ship_type: "container".to_string(),
                        in_eca: false,
                        fuel_sulphur_pct: 0.40,
                        compliant_fuel_on_board_t: 200.0,
                        days_in_port: 1,
                        required_certificates: Vec::new(),
                    };
                    if opt_in.max_speed_kn > opt_in.service_speed_kn {
                        opt_in.service_speed_kn = opt_in.max_speed_kn;
                    }
                    let res = optimize_arrival(&opt_in);
                    let expected = if tc.expected == "SAT" {
                        PortEntryDecisionVerdict::Allowed
                    } else {
                        PortEntryDecisionVerdict::NotAllowed
                    };
                    assert_eq!(
                        res.verdict, expected,
                        "rule {} test {} failed",
                        rule.id, tc.name
                    );
                } else {
                    let mut input = baseline_compliant_port_entry();
                    if let Some(v) = tc.inputs.get("vessel_loa_m").and_then(|v| v.as_f64()) {
                        input.vessel.loa_m = Some(v);
                    }
                    if let Some(v) = tc.inputs.get("berth_max_loa_m").and_then(|v| v.as_f64()) {
                        input.port.berth_max_loa_m = Some(v);
                    }
                    if let Some(v) = tc.inputs.get("vessel_beam_m").and_then(|v| v.as_f64()) {
                        input.vessel.beam_m = Some(v);
                    }
                    if let Some(v) = tc.inputs.get("berth_max_beam_m").and_then(|v| v.as_f64()) {
                        input.port.berth_max_beam_m = Some(v);
                    }
                    if let Some(v) = tc.inputs.get("vessel_draft_m").and_then(|v| v.as_f64()) {
                        input.vessel.draft_m = Some(v);
                    }
                    if let Some(v) = tc.inputs.get("port_depth_m").and_then(|v| v.as_f64()) {
                        input.port.depth_m = Some(v);
                    }
                    if let Some(v) = tc.inputs.get("port_tide_m").and_then(|v| v.as_f64()) {
                        input.port.tide_m = Some(v);
                    }
                    if let Some(v) = tc.inputs.get("forecast_hs_m").and_then(|v| v.as_f64()) {
                        input.forecast_at_eta.hs_m = Some(v);
                        if rule.id == "WEATHER_WAVE_LIMIT" {
                            input.port.depth_m = Some(18.0);
                        }
                    }
                    if let Some(v) = tc.inputs.get("forecast_wind_kn").and_then(|v| v.as_f64()) {
                        input.forecast_at_eta.wind_kn = Some(v);
                    }
                    if let Some(s) = tc.inputs.get("ship_type").and_then(|v| v.as_str()) {
                        input.vessel.ship_type = Some(s.to_string());
                    }
                    if let Some(v) = tc.inputs.get("gross_tonnage").and_then(|v| v.as_f64()) {
                        input.vessel.gross_tonnage = Some(v);
                    }
                    if let Some(v) = tc.inputs.get("in_eca").and_then(|v| v.as_bool()) {
                        input.port.in_eca = Some(v);
                    }
                    if let Some(v) = tc.inputs.get("fuel_sulphur_pct").and_then(|v| v.as_f64()) {
                        input.vessel.fuel_sulphur_pct = Some(v);
                    }
                    if let Some(s) = tc.inputs.get("port_country").and_then(|v| v.as_str()) {
                        input.port.country_iso2 = Some(s.to_string());
                    }
                    if let Some(d) = tc.inputs.get("days_in_port").and_then(|v| v.as_i64()) {
                        input.days_in_port = Some(d as u32);
                    }
                    if let Some(kind) = rule.cert_kind.as_deref() {
                        let eta_day = parse_iso_date_to_epoch_days("2026-12-20").unwrap();
                        let dep_day = eta_day + i64::from(input.days_in_port.unwrap_or(0));
                        let target_day = if let Some(off) = tc
                            .inputs
                            .get("cert_days_after_eta")
                            .and_then(|v| v.as_i64())
                        {
                            eta_day + off
                        } else if let Some(off) = tc
                            .inputs
                            .get("cert_days_after_departure")
                            .and_then(|v| v.as_i64())
                        {
                            dep_day + off
                        } else {
                            dep_day + 30
                        };
                        let iso = chrono::DateTime::from_timestamp(target_day * 86_400, 0)
                            .unwrap()
                            .format("%Y-%m-%d")
                            .to_string();
                        set_cert_expiry(&mut input, kind, Some(&iso), true);
                    }
                    let res = decide_port_entry_z3(&input);
                    let expected = if tc.expected == "SAT" {
                        PortEntryDecisionVerdict::Allowed
                    } else {
                        PortEntryDecisionVerdict::NotAllowed
                    };
                    assert_eq!(
                        res.verdict, expected,
                        "rule {} test {} failed: {:?}",
                        rule.id, tc.name, res.unsat_core_ids
                    );
                    if expected == PortEntryDecisionVerdict::NotAllowed {
                        assert_eq!(
                            res.unsat_core_ids,
                            vec![rule.id.clone()],
                            "rule {} test {} unsat core mismatch",
                            rule.id,
                            tc.name
                        );
                    }
                }
            }
        }
    }

    proptest! {
        #[test]
        fn prop_port_entry_z3_matches_plain_reference_decision(
            loa in 50.0f64..300.0,
            max_loa in 100.0f64..300.0,
            beam in 10.0f64..50.0,
            max_beam in 15.0f64..55.0,
            draft in 3.0f64..15.0,
            depth in 6.0f64..20.0,
            hs in 0.2f64..5.5,
            wind in 5.0f64..45.0,
            iopp_offset_days in -10i64..20i64,
        ) {
            let mut input = baseline_compliant_port_entry();
            input.vessel.loa_m = Some(loa);
            input.port.berth_max_loa_m = Some(max_loa);
            input.vessel.beam_m = Some(beam);
            input.port.berth_max_beam_m = Some(max_beam);
            input.vessel.draft_m = Some(draft);
            input.port.depth_m = Some(depth);
            input.port.tide_m = Some(0.0);
            input.forecast_at_eta.hs_m = Some(hs);
            input.forecast_at_eta.wind_kn = Some(wind);
            let eta_day = parse_iso_date_to_epoch_days("2026-12-20").unwrap();
            let dep_day = eta_day + 2;
            let iopp_day = dep_day + iopp_offset_days;
            let iso = chrono::DateTime::from_timestamp(iopp_day * 86_400, 0)
                .unwrap()
                .format("%Y-%m-%d")
                .to_string();
            set_cert_expiry(&mut input, "iopp", Some(&iso), true);

            let res = decide_port_entry_z3(&input);
            let squat = 0.75 * 6.0 * 6.0 / 100.0;
            let expected_loa_ok = loa <= max_loa + 1e-6;
            let expected_beam_ok = beam <= max_beam + 1e-6;
            let expected_ukc_ok = depth - (draft + squat + 0.5 * hs) >= 1.0 - 1e-6;
            let expected_hs_ok = hs <= 4.5 + 1e-6;
            let expected_wind_ok = wind <= 32.0 + 1e-6;
            let expected_iopp_ok = iopp_offset_days >= 0;

            let expected_allowed = expected_loa_ok
                && expected_beam_ok
                && expected_ukc_ok
                && expected_hs_ok
                && expected_wind_ok
                && expected_iopp_ok;

            prop_assert_eq!(res.allowed, expected_allowed);
            prop_assert_eq!(res.unsat_core_ids.contains(&"M19_BERTH_LOA".to_string()), !expected_loa_ok);
            prop_assert_eq!(res.unsat_core_ids.contains(&"M19_BERTH_BEAM".to_string()), !expected_beam_ok);
            prop_assert_eq!(res.unsat_core_ids.contains(&"M40_UKC".to_string()), !expected_ukc_ok);
            prop_assert_eq!(res.unsat_core_ids.contains(&"WEATHER_WAVE_LIMIT".to_string()), !expected_hs_ok);
            prop_assert_eq!(res.unsat_core_ids.contains(&"WEATHER_WIND_LIMIT".to_string()), !expected_wind_ok);
            prop_assert_eq!(res.unsat_core_ids.contains(&"CERT_IOPP".to_string()), !expected_iopp_ok);
        }
    }
}
