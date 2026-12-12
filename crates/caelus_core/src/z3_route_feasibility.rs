//! Route feasibility decided by the Z3 SMT solver (nonlinear real arithmetic, `QF_NRA`).
//!
//! Unlike a rule check over fixed numbers, the departure time and the speed on every leg are
//! unknowns here. Z3 either finds a plan that meets every rule at once, or proves that no such
//! plan exists and names the rules that conflict (a minimal unsat core).
//!
//! Model per leg `k` (distance `d_k` nm, charted depth `h_k` m, significant wave `w_k` m,
//! visibility `vis_k` nm), with unknown speed `v_k` kn and transit time `t_k` h:
//!
//! - transit: `v_k * t_k = d_k`, `t_k > 0`
//! - speed envelope: `v_min <= v_k <= v_service`
//! - COLREGs Rule 19 (restricted visibility, `vis_k < 2 nm`): `v_k <= 0.85 * v_service`
//! - under-keel clearance with Barrass open-water squat `Cb * v_k^2 / 100` and a heave
//!   allowance of half the significant wave height:
//!   `h_k - draft - Cb * v_k^2 / 100 - w_k / 2 >= ukc_min`
//! - weather: `w_k <= w_max`
//!
//! Route-wide, with unknown departure `etd` (hours after the earliest allowed departure):
//!
//! - departure window: `0 <= etd <= latest_departure`
//! - berth window: `open <= etd + sum(t_k) <= close`
//! - certificate validity: `etd + sum(t_k) < cert_expiry`
//! - fuel (consumption per nm grows with speed squared, the cubic propeller law per hour):
//!   `sum(f_service * d_k * (v_k / v_service)^2) <= fuel_on_board * (1 - reserve)`
//!
//! The squat formula, the heave allowance and the fuel law are planning approximations,
//! not class-approved calculations; they are stated here so the model can be checked.

use crate::z3_formal::{smt_real, z3_solver_version, Z3FormalVerdict};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::time::Instant;
use z3::ast::{Bool, Real};
use z3::{Params, SatResult, Solver};

pub const ROUTE_Z3_TIMEOUT_MS: u32 = 5_000;
pub const ROUTE_MAX_LEGS: usize = 64;
pub const COLREG_R19_RESTRICTED_VISIBILITY_NM: f64 = 2.0;
pub const COLREG_R19_SPEED_FACTOR_SMT: &str = "(/ 17.0 20.0)";

pub const RULE_ROUTE_INPUT_INVALID: &str = "ROUTE_INPUT_INVALID";
pub const RULE_ROUTE_DEPARTURE_WINDOW: &str = "ROUTE_DEPARTURE_WINDOW";
pub const RULE_ROUTE_BERTH_WINDOW: &str = "ROUTE_BERTH_WINDOW";
pub const RULE_ROUTE_CERT_VALIDITY: &str = "ROUTE_CERT_VALIDITY";
pub const RULE_ROUTE_FUEL: &str = "ROUTE_FUEL_RESERVE";

const MS_PER_HOUR: f64 = 3_600_000.0;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RouteLegInput {
    pub leg_id: String,
    pub distance_nm: f64,
    pub charted_min_depth_m: f64,
    pub forecast_sig_wave_m: f64,
    pub visibility_nm: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RouteFeasibilityInput {
    pub vessel_draft_m: f64,
    pub block_coefficient: f64,
    pub service_speed_kn: f64,
    pub min_speed_kn: f64,
    pub required_min_ukc_m: f64,
    pub max_sig_wave_m: f64,
    pub fuel_on_board_t: f64,
    pub fuel_reserve_fraction: f64,
    pub fuel_t_per_nm_at_service_speed: f64,
    pub earliest_departure_ms: i64,
    pub latest_departure_ms: i64,
    pub berth_window_open_ms: i64,
    pub berth_window_close_ms: i64,
    pub cert_expiry_ms: i64,
    pub legs: Vec<RouteLegInput>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RoutePlanLeg {
    pub leg_id: String,
    pub speed_kn: f64,
    pub transit_h: f64,
    pub squat_m: f64,
    pub ukc_m: f64,
    pub fuel_t: f64,
}

/// Plan read back from the Z3 model, re-checked against every rule in plain Rust `f64`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RoutePlanWitness {
    pub departure_ms: i64,
    pub arrival_ms: i64,
    pub total_fuel_t: f64,
    pub legs: Vec<RoutePlanLeg>,
    pub rechecked_in_rust: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RouteFeasibilityResult {
    pub verdict: Z3FormalVerdict,
    pub solver: String,
    pub unsat_core_ids: Vec<String>,
    pub plan: Option<RoutePlanWitness>,
    pub reason_unknown: Option<String>,
    pub elapsed_micros: u64,
    pub smt2_script: String,
    pub smt2_sha256: String,
}

struct BuiltModel {
    script: String,
    rules: Vec<(String, String)>, // (rule id, tracker symbol)
}

fn hours_from_ms(ms: i64, base_ms: i64) -> Option<String> {
    let diff = i128::from(ms) - i128::from(base_ms);
    let diff_f = diff as f64;
    if diff_f.abs() > 9.0e15 {
        return None;
    }
    Some(format!("(/ {} 3600000.0)", smt_real(diff_f)?))
}

fn finite_all(values: &[f64]) -> bool {
    values.iter().all(|v| v.is_finite())
}

fn validate(input: &RouteFeasibilityInput) -> Result<(), String> {
    if input.legs.is_empty() || input.legs.len() > ROUTE_MAX_LEGS {
        return Err(format!("legs must be 1..={ROUTE_MAX_LEGS}"));
    }
    let scalars = [
        input.vessel_draft_m,
        input.block_coefficient,
        input.service_speed_kn,
        input.min_speed_kn,
        input.required_min_ukc_m,
        input.max_sig_wave_m,
        input.fuel_on_board_t,
        input.fuel_reserve_fraction,
        input.fuel_t_per_nm_at_service_speed,
    ];
    if !finite_all(&scalars) {
        return Err("non-finite vessel parameter".to_string());
    }
    if !(0.3..=1.0).contains(&input.block_coefficient) {
        return Err("block_coefficient must be within 0.3..=1.0".to_string());
    }
    if input.vessel_draft_m <= 0.0
        || input.min_speed_kn <= 0.0
        || input.service_speed_kn < input.min_speed_kn
        || input.required_min_ukc_m < 0.0
        || input.max_sig_wave_m < 0.0
        || input.fuel_on_board_t < 0.0
        || input.fuel_t_per_nm_at_service_speed < 0.0
        || !(0.0..1.0).contains(&input.fuel_reserve_fraction)
    {
        return Err("vessel parameter out of range".to_string());
    }
    if input.latest_departure_ms < input.earliest_departure_ms
        || input.berth_window_close_ms < input.berth_window_open_ms
    {
        return Err("time window ends before it starts".to_string());
    }
    for leg in &input.legs {
        if !finite_all(&[
            leg.distance_nm,
            leg.charted_min_depth_m,
            leg.forecast_sig_wave_m,
            leg.visibility_nm,
        ]) || leg.distance_nm <= 0.0
            || leg.charted_min_depth_m <= 0.0
            || leg.forecast_sig_wave_m < 0.0
            || leg.visibility_nm < 0.0
        {
            return Err(format!("leg {} has invalid values", leg.leg_id));
        }
    }
    Ok(())
}

fn build_model(input: &RouteFeasibilityInput) -> Option<BuiltModel> {
    let base = input.earliest_departure_ms;
    let draft = smt_real(input.vessel_draft_m)?;
    let cb = smt_real(input.block_coefficient)?;
    let v_service = smt_real(input.service_speed_kn)?;
    let v_min = smt_real(input.min_speed_kn)?;
    let ukc_min = smt_real(input.required_min_ukc_m)?;
    let wave_max = smt_real(input.max_sig_wave_m)?;
    let fuel_budget = smt_real(input.fuel_on_board_t * (1.0 - input.fuel_reserve_fraction))?;
    let fuel_service = smt_real(input.fuel_t_per_nm_at_service_speed)?;
    let latest = hours_from_ms(input.latest_departure_ms, base)?;
    let open = hours_from_ms(input.berth_window_open_ms, base)?;
    let close = hours_from_ms(input.berth_window_close_ms, base)?;
    let cert = hours_from_ms(input.cert_expiry_ms, base)?;

    let mut script = String::with_capacity(4096);
    script.push_str("; CAELUS route feasibility, reproducible with `z3 <file>.smt2`\n");
    script.push_str("(set-option :produce-unsat-cores true)\n(set-logic QF_NRA)\n");
    script.push_str("(declare-const etd Real)\n(declare-const eta Real)\n");

    let mut rules: Vec<(String, String)> = Vec::new();
    let mut tracked = |script: &mut String, rule_id: String, body: String| {
        let trk = format!("trk_{}", rule_id.to_ascii_lowercase());
        script.push_str(&format!(
            "(declare-const {trk} Bool)\n(assert (=> {trk} {body}))\n"
        ));
        rules.push((rule_id, trk));
    };

    let mut transit_terms = Vec::with_capacity(input.legs.len());
    let mut fuel_terms = Vec::with_capacity(input.legs.len());
    for (i, leg) in input.legs.iter().enumerate() {
        let k = i + 1;
        let d = smt_real(leg.distance_nm)?;
        let h = smt_real(leg.charted_min_depth_m)?;
        let w = smt_real(leg.forecast_sig_wave_m)?;
        let vis = smt_real(leg.visibility_nm)?;
        let v = format!("v_{k}");
        let t = format!("t_{k}");
        script.push_str(&format!(
            "; leg {k}: {}\n(declare-const {v} Real)\n(declare-const {t} Real)\n(assert (> {t} 0.0))\n(assert (= (* {v} {t}) {d}))\n",
            leg.leg_id.replace('\n', " ")
        ));
        tracked(
            &mut script,
            format!("ROUTE_LEG_{k}_SPEED_ENVELOPE"),
            format!("(and (>= {v} {v_min}) (<= {v} {v_service}))"),
        );
        tracked(
            &mut script,
            format!("ROUTE_LEG_{k}_COLREG_R19"),
            format!("(=> (< {vis} 2.0) (<= {v} (* {COLREG_R19_SPEED_FACTOR_SMT} {v_service})))"),
        );
        tracked(
            &mut script,
            format!("ROUTE_LEG_{k}_UKC_SQUAT"),
            format!("(>= (- {h} {draft} (/ (* {cb} {v} {v}) 100.0) (/ {w} 2.0)) {ukc_min})"),
        );
        tracked(
            &mut script,
            format!("ROUTE_LEG_{k}_WEATHER"),
            format!("(<= {w} {wave_max})"),
        );
        transit_terms.push(t);
        fuel_terms.push(format!(
            "(/ (* {fuel_service} {d} {v} {v}) (* {v_service} {v_service}))"
        ));
    }
    script.push_str(&format!(
        "(assert (= eta (+ etd {})))\n",
        transit_terms.join(" ")
    ));
    tracked(
        &mut script,
        RULE_ROUTE_DEPARTURE_WINDOW.to_string(),
        format!("(and (>= etd 0.0) (<= etd {latest}))"),
    );
    tracked(
        &mut script,
        RULE_ROUTE_BERTH_WINDOW.to_string(),
        format!("(and (>= eta {open}) (<= eta {close}))"),
    );
    tracked(
        &mut script,
        RULE_ROUTE_CERT_VALIDITY.to_string(),
        format!("(< eta {cert})"),
    );
    tracked(
        &mut script,
        RULE_ROUTE_FUEL.to_string(),
        format!("(<= (+ 0.0 {}) {fuel_budget})", fuel_terms.join(" ")),
    );
    let names: Vec<&str> = rules.iter().map(|(_, t)| t.as_str()).collect();
    script.push_str(&format!(
        "(check-sat-assuming ({}))\n(get-model)\n(get-unsat-core)\n",
        names.join(" ")
    ));
    Some(BuiltModel { script, rules })
}

fn rejected(
    reason_id: &str,
    reason: String,
    script: String,
    start: Instant,
) -> RouteFeasibilityResult {
    let smt2_sha256 = hex::encode(Sha256::digest(script.as_bytes()));
    RouteFeasibilityResult {
        verdict: Z3FormalVerdict::UnknownRejected,
        solver: z3_solver_version(),
        unsat_core_ids: vec![reason_id.to_string()],
        plan: None,
        reason_unknown: Some(reason),
        elapsed_micros: u64::try_from(start.elapsed().as_micros()).unwrap_or(u64::MAX),
        smt2_script: script,
        smt2_sha256,
    }
}

fn model_value(model: &z3::Model, name: &str) -> Option<f64> {
    let value = model.eval(&Real::new_const(name), true)?;
    value.approx(12).parse::<f64>().ok()
}

/// Asks Z3 whether a departure time and per-leg speeds exist that satisfy every rule.
#[must_use]
pub fn check_route_feasibility(input: &RouteFeasibilityInput) -> RouteFeasibilityResult {
    let start = Instant::now();
    if let Err(reason) = validate(input) {
        return rejected(RULE_ROUTE_INPUT_INVALID, reason, String::new(), start);
    }
    let Some(built) = build_model(input) else {
        return rejected(
            RULE_ROUTE_INPUT_INVALID,
            "value cannot be written as an exact SMT-LIB2 number".to_string(),
            String::new(),
            start,
        );
    };

    let solver = Solver::new();
    let mut params = Params::new();
    params.set_u32("timeout", ROUTE_Z3_TIMEOUT_MS);
    if solver.set_params(&params).is_err() {
        return rejected(
            "Z3_PARAMS_REJECTED",
            "set_params failed".to_string(),
            built.script,
            start,
        );
    }
    // The script's own check/get commands are for people re-running it; the solver gets the declarations and assertions.
    let body = built
        .script
        .split("(check-sat-assuming")
        .next()
        .unwrap_or_default()
        .to_string();
    if let Err(e) = solver.load_smtlib2(body.as_str()) {
        return rejected("Z3_SCRIPT_REJECTED", format!("{e:?}"), built.script, start);
    }

    let trackers: Vec<Bool> = built
        .rules
        .iter()
        .map(|(_, t)| Bool::new_const(t.as_str()))
        .collect();
    let by_symbol: HashMap<&str, usize> = built
        .rules
        .iter()
        .enumerate()
        .map(|(i, (_, t))| (t.as_str(), i))
        .collect();

    match solver.check_assumptions(&trackers) {
        SatResult::Sat => {
            let Some(model) = solver.get_model() else {
                return rejected(
                    "Z3_NO_MODEL",
                    "sat without model".to_string(),
                    built.script,
                    start,
                );
            };
            let plan = read_plan(input, &model);
            let script = built.script;
            let smt2_sha256 = hex::encode(Sha256::digest(script.as_bytes()));
            match plan {
                Some(plan) if plan.rechecked_in_rust => RouteFeasibilityResult {
                    verdict: Z3FormalVerdict::Sat,
                    solver: z3_solver_version(),
                    unsat_core_ids: Vec::new(),
                    plan: Some(plan),
                    reason_unknown: None,
                    elapsed_micros: u64::try_from(start.elapsed().as_micros()).unwrap_or(u64::MAX),
                    smt2_script: script,
                    smt2_sha256,
                },
                _ => rejected(
                    "Z3_MODEL_RECHECK_FAILED",
                    "the Z3 plan did not pass the independent Rust re-check".to_string(),
                    script,
                    start,
                ),
            }
        }
        SatResult::Unsat => {
            let mut core: Vec<usize> = solver
                .get_unsat_core()
                .iter()
                .filter_map(|b| by_symbol.get(b.to_string().as_str()).copied())
                .collect();
            core.sort_unstable();
            if core.is_empty() {
                return rejected(
                    "Z3_EMPTY_UNSAT_CORE",
                    "unsat without core".to_string(),
                    built.script,
                    start,
                );
            }
            // Deletion-based minimisation: drop a rule if the rest of the core is still unsat.
            let mut i = 0;
            while i < core.len() {
                let candidate: Vec<Bool> = core
                    .iter()
                    .enumerate()
                    .filter(|(j, _)| *j != i)
                    .map(|(_, &r)| trackers[r].clone())
                    .collect();
                match solver.check_assumptions(&candidate) {
                    SatResult::Unsat => {
                        core.remove(i);
                    }
                    SatResult::Sat => i += 1,
                    SatResult::Unknown => {
                        let reason = solver.get_reason_unknown().unwrap_or_default();
                        return rejected("Z3_UNKNOWN_FAIL_CLOSED", reason, built.script, start);
                    }
                }
            }
            let mut unsat_core_ids: Vec<String> =
                core.iter().map(|&r| built.rules[r].0.clone()).collect();
            unsat_core_ids.sort();
            let script = built.script;
            let smt2_sha256 = hex::encode(Sha256::digest(script.as_bytes()));
            RouteFeasibilityResult {
                verdict: Z3FormalVerdict::Unsat,
                solver: z3_solver_version(),
                unsat_core_ids,
                plan: None,
                reason_unknown: None,
                elapsed_micros: u64::try_from(start.elapsed().as_micros()).unwrap_or(u64::MAX),
                smt2_script: script,
                smt2_sha256,
            }
        }
        SatResult::Unknown => {
            let reason = solver.get_reason_unknown().unwrap_or_default();
            let id = if reason.contains("timeout") || reason.contains("canceled") {
                "Z3_TIMEOUT_FAIL_CLOSED"
            } else {
                "Z3_UNKNOWN_FAIL_CLOSED"
            };
            rejected(id, reason, built.script, start)
        }
    }
}

/// Reads the plan out of the Z3 model and re-checks every rule with plain `f64` arithmetic
/// (small tolerance for the decimal approximation of irrational model values).
fn read_plan(input: &RouteFeasibilityInput, model: &z3::Model) -> Option<RoutePlanWitness> {
    const TOL: f64 = 1e-6;
    let etd_h = model_value(model, "etd")?;
    let eta_h = model_value(model, "eta")?;
    let mut legs = Vec::with_capacity(input.legs.len());
    let mut ok = true;
    let mut sum_t = 0.0;
    let mut total_fuel = 0.0;
    let fuel_budget = input.fuel_on_board_t * (1.0 - input.fuel_reserve_fraction);
    for (i, leg) in input.legs.iter().enumerate() {
        let k = i + 1;
        let v = model_value(model, &format!("v_{k}"))?;
        let t = model_value(model, &format!("t_{k}"))?;
        let squat = input.block_coefficient * v * v / 100.0;
        let ukc =
            leg.charted_min_depth_m - input.vessel_draft_m - squat - leg.forecast_sig_wave_m / 2.0;
        let fuel = input.fuel_t_per_nm_at_service_speed
            * leg.distance_nm
            * (v / input.service_speed_kn).powi(2);
        ok &= (v * t - leg.distance_nm).abs() <= TOL * leg.distance_nm.max(1.0);
        ok &= v >= input.min_speed_kn - TOL && v <= input.service_speed_kn + TOL;
        if leg.visibility_nm < COLREG_R19_RESTRICTED_VISIBILITY_NM {
            ok &= v <= 0.85 * input.service_speed_kn + TOL;
        }
        ok &= ukc >= input.required_min_ukc_m - TOL;
        ok &= leg.forecast_sig_wave_m <= input.max_sig_wave_m;
        sum_t += t;
        total_fuel += fuel;
        legs.push(RoutePlanLeg {
            leg_id: leg.leg_id.clone(),
            speed_kn: v,
            transit_h: t,
            squat_m: squat,
            ukc_m: ukc,
            fuel_t: fuel,
        });
    }
    let hours = |ms: i64| (ms - input.earliest_departure_ms) as f64 / MS_PER_HOUR;
    ok &= (eta_h - etd_h - sum_t).abs() <= TOL;
    ok &= etd_h >= -TOL && etd_h <= hours(input.latest_departure_ms) + TOL;
    ok &= eta_h >= hours(input.berth_window_open_ms) - TOL
        && eta_h <= hours(input.berth_window_close_ms) + TOL;
    ok &= eta_h < hours(input.cert_expiry_ms) + TOL;
    ok &= total_fuel <= fuel_budget + TOL;

    let to_ms = |h: f64| input.earliest_departure_ms + (h * MS_PER_HOUR).round() as i64;
    Some(RoutePlanWitness {
        departure_ms: to_ms(etd_h),
        arrival_ms: to_ms(eta_h),
        total_fuel_t: total_fuel,
        legs,
        rechecked_in_rust: ok,
    })
}

/// Reference voyage used in tests, the daemon self-test and the published Z3 evidence.
/// A fictional ro-pax crossing: shallow departure channel, open-sea leg, fog on the approach.
#[must_use]
pub fn reference_route_input() -> RouteFeasibilityInput {
    let t0: i64 = 1_796_000_000_000;
    let h = |hours: f64| t0 + (hours * MS_PER_HOUR) as i64;
    RouteFeasibilityInput {
        vessel_draft_m: 6.2,
        block_coefficient: 0.6,
        service_speed_kn: 18.0,
        min_speed_kn: 8.0,
        required_min_ukc_m: 1.0,
        max_sig_wave_m: 3.5,
        fuel_on_board_t: 40.0,
        fuel_reserve_fraction: 0.25,
        fuel_t_per_nm_at_service_speed: 0.09,
        earliest_departure_ms: t0,
        latest_departure_ms: h(1.0),
        berth_window_open_ms: h(6.0),
        berth_window_close_ms: h(7.5),
        cert_expiry_ms: h(24.0 * 30.0),
        legs: vec![
            RouteLegInput {
                leg_id: "departure_channel".to_string(),
                distance_nm: 3.0,
                charted_min_depth_m: 9.0,
                forecast_sig_wave_m: 0.6,
                visibility_nm: 5.0,
            },
            RouteLegInput {
                leg_id: "open_sea".to_string(),
                distance_nm: 95.0,
                charted_min_depth_m: 80.0,
                forecast_sig_wave_m: 1.8,
                visibility_nm: 6.0,
            },
            RouteLegInput {
                leg_id: "fog_approach".to_string(),
                distance_nm: 4.0,
                charted_min_depth_m: 10.5,
                forecast_sig_wave_m: 0.8,
                visibility_nm: 1.5,
            },
        ],
    }
}

/// Named reference cases: (id, description, input, expected verdict, rules the unsat core must contain).
#[must_use]
pub fn reference_route_cases() -> Vec<(
    &'static str,
    &'static str,
    RouteFeasibilityInput,
    Z3FormalVerdict,
    Vec<&'static str>,
)> {
    let base = reference_route_input();
    let hours = |x: f64| base.earliest_departure_ms + (x * MS_PER_HOUR) as i64;

    let mut tight_berth = base.clone();
    tight_berth.berth_window_open_ms = hours(4.0);
    tight_berth.berth_window_close_ms = hours(5.0);

    let mut low_fuel = base.clone();
    low_fuel.fuel_on_board_t = 6.0;

    let mut storm = base.clone();
    storm.legs[1].forecast_sig_wave_m = 4.2;

    let mut deep_draft = base.clone();
    deep_draft.vessel_draft_m = 7.5;

    vec![
        (
            "route_reference_sat",
            "Reference crossing: Z3 finds a departure time and leg speeds that meet every rule.",
            base,
            Z3FormalVerdict::Sat,
            vec![],
        ),
        (
            "route_berth_window_too_early",
            "Berth window closes 5 h after the earliest departure: unreachable at legal speeds.",
            tight_berth,
            Z3FormalVerdict::Unsat,
            vec![
                RULE_ROUTE_BERTH_WINDOW,
                RULE_ROUTE_DEPARTURE_WINDOW,
                "ROUTE_LEG_2_SPEED_ENVELOPE",
            ],
        ),
        (
            "route_fuel_vs_berth_window",
            "6 t on board, 25% reserve: slow enough to save fuel is too slow for the berth window.",
            low_fuel,
            Z3FormalVerdict::Unsat,
            vec![
                RULE_ROUTE_BERTH_WINDOW,
                RULE_ROUTE_DEPARTURE_WINDOW,
                RULE_ROUTE_FUEL,
            ],
        ),
        (
            "route_open_sea_storm",
            "4.2 m significant wave on the open-sea leg exceeds the 3.5 m vessel limit.",
            storm,
            Z3FormalVerdict::Unsat,
            vec!["ROUTE_LEG_2_WEATHER"],
        ),
        (
            "route_draft_too_deep_for_channel",
            "7.5 m draft: squat at the 8 kn minimum speed already leaves less than 1.0 m under the keel in the channel.",
            deep_draft,
            Z3FormalVerdict::Unsat,
            vec!["ROUTE_LEG_1_SPEED_ENVELOPE", "ROUTE_LEG_1_UKC_SQUAT"],
        ),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn z3_decides_every_reference_route_case() {
        for (id, _, input, expected, core) in reference_route_cases() {
            let res = check_route_feasibility(&input);
            assert_eq!(res.verdict, expected, "{id}: {:?}", res.reason_unknown);
            // A minimal unsat core need not be unique, so only the rules every core must hold are fixed.
            for rule in &core {
                assert!(
                    res.unsat_core_ids.iter().any(|r| r == rule),
                    "{id}: {rule} missing from {:?}",
                    res.unsat_core_ids
                );
            }
            eprintln!("{id}: {:?} {:?}", res.verdict, res.unsat_core_ids);
            assert!(res.solver.starts_with(|c: char| c.is_ascii_digit()), "{id}");
            if expected == Z3FormalVerdict::Sat {
                let plan = res.plan.expect("sat plan");
                assert!(plan.rechecked_in_rust);
                // The shallow channel forces the vessel below service speed (squat).
                assert!(plan.legs[0].speed_kn < 15.9, "{:?}", plan.legs[0]);
                // Fog on the approach: COLREGs Rule 19 cap 0.85 * 18 = 15.3 kn.
                assert!(plan.legs[2].speed_kn <= 15.3 + 1e-6);
            }
        }
    }

    #[test]
    fn invalid_input_is_rejected_before_z3() {
        let mut bad = reference_route_input();
        bad.legs[0].distance_nm = f64::NAN;
        let res = check_route_feasibility(&bad);
        assert_eq!(res.verdict, Z3FormalVerdict::UnknownRejected);
        assert_eq!(
            res.unsat_core_ids,
            vec![RULE_ROUTE_INPUT_INVALID.to_string()]
        );
    }

    #[test]
    fn widening_the_berth_window_turns_unsat_into_sat() {
        let mut input = reference_route_input();
        input.berth_window_open_ms = input.earliest_departure_ms + 4 * 3_600_000;
        input.berth_window_close_ms = input.earliest_departure_ms + 5 * 3_600_000;
        assert_eq!(
            check_route_feasibility(&input).verdict,
            Z3FormalVerdict::Unsat
        );
        input.berth_window_close_ms = input.earliest_departure_ms + 6 * 3_600_000;
        assert_eq!(
            check_route_feasibility(&input).verdict,
            Z3FormalVerdict::Sat
        );
    }
}
