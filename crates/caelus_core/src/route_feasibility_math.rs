//! Pure-Rust (non-Z3, zero-FS, zero-thread) route feasibility math, validation,
//! leg physics (Barrass squat, wave heave UKC, COLREGs Rule 19 speed cap, cubic
//! propeller fuel law), and witness re-checker.
//!
//! Shared directly between `caelus_core::z3_route_feasibility` (native Z3 solver)
//! and `caelus_calc_wasm` (browser/Node WebAssembly engine).

#![forbid(unsafe_code)]

use serde::{Deserialize, Serialize};

pub const ROUTE_MAX_LEGS: usize = 64;
pub const COLREG_R19_RESTRICTED_VISIBILITY_NM: f64 = 2.0;
pub const COLREG_R19_SPEED_FACTOR: f64 = 0.85;

pub const RULE_ROUTE_INPUT_INVALID: &str = "ROUTE_INPUT_INVALID";
pub const RULE_ROUTE_DEPARTURE_WINDOW: &str = "ROUTE_DEPARTURE_WINDOW";
pub const RULE_ROUTE_BERTH_WINDOW: &str = "ROUTE_BERTH_WINDOW";
pub const RULE_ROUTE_CERT_VALIDITY: &str = "ROUTE_CERT_VALIDITY";
pub const RULE_ROUTE_FUEL: &str = "ROUTE_FUEL_RESERVE";

pub const MS_PER_HOUR: f64 = 3_600_000.0;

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

/// Plan evaluated and checked against every rule in plain Rust `f64`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RoutePlanWitness {
    pub departure_ms: i64,
    pub arrival_ms: i64,
    pub total_fuel_t: f64,
    pub legs: Vec<RoutePlanLeg>,
    pub rechecked_in_rust: bool,
}

/// Pure non-Z3 analytic envelope & witness evaluation output (native and WASM).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RouteEnvelopeEvaluation {
    pub feasible: bool,
    pub violated_rules: Vec<String>,
    pub plan: Option<RoutePlanWitness>,
}

fn finite_all(values: &[f64]) -> bool {
    values.iter().all(|v| v.is_finite())
}

pub fn validate_route_feasibility_input(input: &RouteFeasibilityInput) -> Result<(), String> {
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

/// Re-checks a candidate departure offset `etd_h` and per-leg `(speed_kn, transit_h)` against
/// every route rule in plain Rust `f64` (used both to verify Z3 models and directly in WASM).
#[must_use]
pub fn recheck_route_plan(
    input: &RouteFeasibilityInput,
    etd_h: f64,
    eta_h: f64,
    leg_pairs: &[(f64, f64)],
) -> Option<RoutePlanWitness> {
    const TOL: f64 = 1e-6;
    if leg_pairs.len() != input.legs.len() || !etd_h.is_finite() || !eta_h.is_finite() {
        return None;
    }
    let mut legs = Vec::with_capacity(input.legs.len());
    let mut ok = true;
    let mut sum_t = 0.0;
    let mut total_fuel = 0.0;
    let fuel_budget = input.fuel_on_board_t * (1.0 - input.fuel_reserve_fraction);
    for (leg, &(v, t)) in input.legs.iter().zip(leg_pairs.iter()) {
        if !v.is_finite() || !t.is_finite() || v <= 0.0 || t <= 0.0 {
            return None;
        }
        let squat = input.block_coefficient * v * v / 100.0;
        let ukc =
            leg.charted_min_depth_m - input.vessel_draft_m - squat - leg.forecast_sig_wave_m / 2.0;
        let fuel = input.fuel_t_per_nm_at_service_speed
            * leg.distance_nm
            * (v / input.service_speed_kn).powi(2);
        ok &= (v * t - leg.distance_nm).abs() <= TOL * leg.distance_nm.max(1.0);
        ok &= v >= input.min_speed_kn - TOL && v <= input.service_speed_kn + TOL;
        if leg.visibility_nm < COLREG_R19_RESTRICTED_VISIBILITY_NM {
            ok &= v <= COLREG_R19_SPEED_FACTOR * input.service_speed_kn + TOL;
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

/// Pure-Rust analytic feasibility evaluator (non-Z3): computes per-leg legal speed ceilings
/// from `v_service`, COLREGs Rule 19, and Barrass squat UKC; checks weather, berth window,
/// certificate expiry, and cubic fuel budget; and solves the minimum-fuel speed profile
/// (Lagrange-optimal constant speed capped by each leg's legal ceiling) when feasible.
#[must_use]
pub fn evaluate_route_envelope(input: &RouteFeasibilityInput) -> RouteEnvelopeEvaluation {
    if validate_route_feasibility_input(input).is_err() {
        return RouteEnvelopeEvaluation {
            feasible: false,
            violated_rules: vec![RULE_ROUTE_INPUT_INVALID.to_string()],
            plan: None,
        };
    }

    let mut violated = Vec::new();
    let mut leg_vmax = Vec::with_capacity(input.legs.len());
    for (i, leg) in input.legs.iter().enumerate() {
        let k = i + 1;
        if leg.forecast_sig_wave_m > input.max_sig_wave_m {
            violated.push(format!("ROUTE_LEG_{k}_WEATHER"));
        }
        let mut vmax = input.service_speed_kn;
        if leg.visibility_nm < COLREG_R19_RESTRICTED_VISIBILITY_NM {
            vmax = vmax.min(COLREG_R19_SPEED_FACTOR * input.service_speed_kn);
        }
        let avail_squat = leg.charted_min_depth_m
            - input.vessel_draft_m
            - leg.forecast_sig_wave_m / 2.0
            - input.required_min_ukc_m;
        if avail_squat < 0.0 {
            violated.push(format!("ROUTE_LEG_{k}_UKC_SQUAT"));
            leg_vmax.push(0.0);
        } else {
            let v_ukc = ((avail_squat * 100.0) / input.block_coefficient).sqrt();
            vmax = vmax.min(v_ukc);
            if vmax < input.min_speed_kn {
                violated.push(format!("ROUTE_LEG_{k}_SPEED_ENVELOPE"));
                violated.push(format!("ROUTE_LEG_{k}_UKC_SQUAT"));
            }
            leg_vmax.push(vmax);
        }
    }

    if !violated.is_empty() {
        violated.sort();
        violated.dedup();
        return RouteEnvelopeEvaluation {
            feasible: false,
            violated_rules: violated,
            plan: None,
        };
    }

    let hours = |ms: i64| (ms - input.earliest_departure_ms) as f64 / MS_PER_HOUR;
    let latest_etd = hours(input.latest_departure_ms);
    let open_h = hours(input.berth_window_open_ms);
    let close_h = hours(input.berth_window_close_ms);
    let cert_h = hours(input.cert_expiry_ms);

    let min_transit_h: f64 = input
        .legs
        .iter()
        .zip(leg_vmax.iter())
        .map(|(l, &vm)| l.distance_nm / vm)
        .sum();
    let max_transit_h: f64 = input
        .legs
        .iter()
        .map(|l| l.distance_nm / input.min_speed_kn)
        .sum();

    let eta_upper = close_h.min(cert_h - 1e-4);
    if min_transit_h > close_h {
        violated.push(RULE_ROUTE_BERTH_WINDOW.to_string());
        violated.push(RULE_ROUTE_DEPARTURE_WINDOW.to_string());
    }
    if min_transit_h >= cert_h {
        violated.push(RULE_ROUTE_CERT_VALIDITY.to_string());
    }
    if latest_etd + max_transit_h < open_h {
        violated.push(RULE_ROUTE_BERTH_WINDOW.to_string());
        violated.push(RULE_ROUTE_DEPARTURE_WINDOW.to_string());
    }
    if !violated.is_empty() {
        violated.sort();
        violated.dedup();
        return RouteEnvelopeEvaluation {
            feasible: false,
            violated_rules: violated,
            plan: None,
        };
    }

    // Because fuel per nm grows as v^2, minimum fuel for any target transit time T occurs at a
    // uniform speed `u` clamped to `[min_speed_kn, leg_vmax[k]]` per leg, and departing as early
    // as possible (etd = 0) gives the longest legal transit time T_max = min(eta_upper, max_transit_h).
    let target_transit_h = eta_upper.min(max_transit_h).max(min_transit_h);
    let mut lo = input.min_speed_kn;
    let mut hi = input.service_speed_kn;
    for _ in 0..80 {
        let mid = 0.5 * (lo + hi);
        let t_mid: f64 = input
            .legs
            .iter()
            .zip(leg_vmax.iter())
            .map(|(l, &vm)| l.distance_nm / mid.clamp(input.min_speed_kn, vm))
            .sum();
        if t_mid > target_transit_h {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    let chosen_u = hi;
    let pairs: Vec<(f64, f64)> = input
        .legs
        .iter()
        .zip(leg_vmax.iter())
        .map(|(l, &vm)| {
            let v = chosen_u.clamp(input.min_speed_kn, vm);
            (v, l.distance_nm / v)
        })
        .collect();
    let sum_t: f64 = pairs.iter().map(|&(_, t)| t).sum();
    let etd_h = (open_h - sum_t).clamp(0.0, latest_etd);
    let eta_h = etd_h + sum_t;

    let witness = recheck_route_plan(input, etd_h, eta_h, &pairs);
    match witness {
        Some(plan) if plan.rechecked_in_rust => RouteEnvelopeEvaluation {
            feasible: true,
            violated_rules: Vec::new(),
            plan: Some(plan),
        },
        Some(plan) => {
            let fuel_budget = input.fuel_on_board_t * (1.0 - input.fuel_reserve_fraction);
            if plan.total_fuel_t > fuel_budget + 1e-6 {
                violated.push(RULE_ROUTE_FUEL.to_string());
            }
            if eta_h < open_h - 1e-6 || eta_h > close_h + 1e-6 {
                violated.push(RULE_ROUTE_BERTH_WINDOW.to_string());
            }
            if eta_h >= cert_h {
                violated.push(RULE_ROUTE_CERT_VALIDITY.to_string());
            }
            if violated.is_empty() {
                violated.push(RULE_ROUTE_DEPARTURE_WINDOW.to_string());
            }
            violated.sort();
            violated.dedup();
            RouteEnvelopeEvaluation {
                feasible: false,
                violated_rules: violated,
                plan: None,
            }
        }
        None => RouteEnvelopeEvaluation {
            feasible: false,
            violated_rules: vec![RULE_ROUTE_INPUT_INVALID.to_string()],
            plan: None,
        },
    }
}

/// Reference voyage used in tests, daemon self-test, published Z3 evidence, and WASM parity tests.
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
