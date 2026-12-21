//! CAELUS Pure-Rust → WebAssembly Calculation Engine (Prompt 26.6 / 18.6).
//!
//! Compiles the exact pure-Rust calculation modules from `crates/caelus_core` to
//! `wasm32-unknown-unknown` via `wasm-bindgen`, with zero filesystem access, zero
//! threads, and zero native Z3 dependencies:
//! - `route_feasibility_math.rs`: non-Z3 route feasibility envelope, squat/UKC, COLREG R19, fuel, witness recheck
//! - `vessel_route_matcher.rs`: fixed-point 4-gate vessel-to-route suitability & Net TCE ranking
//! - `hydromech.rs`: CMEMS current/wave kinematics, NDBC buoy assimilation, SOG/ETA/fuel/CO2
//! - `rule_catalog.rs`: embedded `port_entry_rules.toml` catalog parser

#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]

use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;

#[path = "../../caelus_core/src/route_feasibility_math.rs"]
pub mod route_feasibility_math;

#[path = "../../caelus_core/src/vessel_route_matcher.rs"]
pub mod vessel_route_matcher;

#[path = "../../caelus_core/src/hydromech.rs"]
pub mod hydromech;

#[path = "../../caelus_core/src/rule_catalog.rs"]
pub mod rule_catalog;

use hydromech::{
    compute_cmems_hydromech_voyage, CmemsPhy001024Cell, CmemsWav001027Cell, NdbcBuoyObservation,
    VesselHydroParams,
};
use route_feasibility_math::{evaluate_route_envelope, RouteFeasibilityInput};
use vessel_route_matcher::{
    evaluate_four_gate_suitability, FourGateSuitability, FuelKindCode, GateFailureCode,
    RouteMatchSpec, StraitRegime, VesselMatchInput,
};

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct HydromechEtaRequest {
    pub distance_nm: f64,
    pub heading_deg: f64,
    pub ordered_stw_knots: f64,
    pub vessel: VesselHydroParamsDto,
    pub phy: CmemsPhyDto,
    pub wav: CmemsWavDto,
    #[serde(default)]
    pub ndbc_buoy: Option<NdbcBuoyDto>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct VesselHydroParamsDto {
    pub length_bp_m: f64,
    pub beam_m: f64,
    pub design_speed_kn: f64,
    pub design_fuel_mt_per_hr: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CmemsPhyDto {
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub uo_east_ms: f64,
    pub vo_north_ms: f64,
    pub sst_celsius: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CmemsWavDto {
    pub hs_m: f64,
    pub tp_s: f64,
    pub mean_dir_from_deg: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NdbcBuoyDto {
    pub station_id: String,
    pub observed_unix_s: u64,
    pub wind_dir_from_deg: f64,
    pub wind_speed_ms: f64,
    pub wave_height_m: f64,
    pub dominant_period_s: f64,
    pub sea_temp_c: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HydromechEtaResponse {
    pub distance_nm: f64,
    pub heading_deg: f64,
    pub stw_knots: f64,
    pub current_assist_knots: f64,
    pub wave_speed_loss_knots: f64,
    pub sog_knots: f64,
    pub eta_hours: f64,
    pub fuel_rate_mt_per_hr: f64,
    pub total_fuel_mt: f64,
    pub co2_mt: f64,
    pub calibrated_hs_m: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct VesselRouteMatchRequest {
    pub vessel: VesselMatchDto,
    pub route: RouteMatchDto,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct VesselMatchDto {
    pub imo: u32,
    pub mmsi: u32,
    pub flag_iso2: String,
    pub gt: u32,
    pub dwt_tons: u32,
    pub loa_mm: u32,
    pub beam_mm: u32,
    pub air_draft_mm: u32,
    pub active_draft_mm: u32,
    pub service_speed_centikn: u32,
    pub block_coeff_bp: u16,
    pub teu: u32,
    pub lane_meters: u32,
    pub pax_capacity: u32,
    pub main_engine_kw: u32,
    pub aux_gen_kw: u32,
    pub sfoc_dg_kwh: u16,
    pub nox_tier: u8,
    pub fuel_kind: String,
    pub scrubber_fitted: bool,
    pub ops_ready: bool,
    pub is_oil_tanker: bool,
    pub is_passenger_vessel: bool,
    pub is_hazmat_cargo: bool,
    pub iacs_member: bool,
    pub class_in_class: bool,
    pub conditions_of_class: u8,
    pub survey_overdue: bool,
    pub ig_or_turk_pi: bool,
    pub feb20_blue_card_active: bool,
    pub bunker_blue_card: bool,
    pub clc92_blue_card: bool,
    pub wrc_blue_card: bool,
    pub athens_blue_card: bool,
    pub jwc_war_risk_active: bool,
    pub psc_banned: bool,
    pub opensanctions_flagged: bool,
    pub cii_rating: u8,
    pub daily_opex_cents: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RouteMatchDto {
    pub origin_country_iso2: String,
    pub dest_country_iso2: String,
    pub distance_nm_milli: u32,
    pub min_channel_depth_mm: u32,
    pub required_ukc_mm: u32,
    pub wave_heave_mm: u32,
    pub max_berth_loa_mm: u32,
    pub max_berth_beam_mm: u32,
    pub min_air_draft_limit_mm: u32,
    pub min_teu: u32,
    pub min_lane_meters: u32,
    pub min_pax: u32,
    pub min_dwt_tons: u32,
    pub require_iacs: bool,
    pub require_ig_or_turk_pi: bool,
    pub max_conditions_of_class: u8,
    pub in_jwc_war_zone: bool,
    pub enforce_cabotage: bool,
    pub eu_eea_cabotage_open: bool,
    pub in_sox_eca: bool,
    pub in_nox_eca: bool,
    pub strait: String,
    pub reject_cii_e: bool,
    pub port_ops_available: bool,
    pub port_turnaround_hours: u32,
    pub gross_freight_cents: i64,
    pub port_dues_cents: i64,
    pub strait_tolls_cents: i64,
    pub bunker_price_cents_per_ton: i64,
    pub ets_price_cents_per_ton: i64,
    pub ets_scope_bp: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FourGateSuitabilityResponse {
    pub imo: u32,
    pub mmsi: u32,
    pub gate1_legal_class_pi: bool,
    pub gate2_physical_ukc_air: bool,
    pub gate3_strait_eca_cabotage: bool,
    pub gate4_net_tce_profitable: bool,
    pub all_gates_passed: bool,
    pub primary_failure: String,
    pub squat_mm: u32,
    pub ukc_margin_mm: i32,
    pub air_draft_margin_mm: i32,
    pub voyage_hours_milli: u64,
    pub fuel_burn_kg: u64,
    pub co2_kg: u64,
    pub ets_cost_cents: i64,
    pub net_voyage_cashflow_cents: i64,
    pub net_tce_per_day_cents: i64,
    pub composite_score_bp: u16,
}

fn parse_iso2(raw: &str) -> Result<[u8; 2], String> {
    let bytes = raw.trim().as_bytes();
    if bytes.len() != 2 || !bytes[0].is_ascii_alphabetic() || !bytes[1].is_ascii_alphabetic() {
        return Err(format!("invalid ISO2 code: {raw}"));
    }
    Ok([bytes[0].to_ascii_uppercase(), bytes[1].to_ascii_uppercase()])
}

fn parse_fuel_kind(raw: &str) -> Result<FuelKindCode, String> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "mgo" => Ok(FuelKindCode::Mgo),
        "vlsfo" => Ok(FuelKindCode::Vlsfo),
        "lng" => Ok(FuelKindCode::Lng),
        "methanol" => Ok(FuelKindCode::Methanol),
        "ammonia" => Ok(FuelKindCode::Ammonia),
        "battery" => Ok(FuelKindCode::Battery),
        other => Err(format!("unknown fuel_kind: {other}")),
    }
}

fn parse_strait_regime(raw: &str) -> Result<StraitRegime, String> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "none" => Ok(StraitRegime::None),
        "turkish_straits_montreux" | "turkishstraitsmontreux" => {
            Ok(StraitRegime::TurkishStraitsMontreux)
        }
        "suez_canal" | "suezcanal" => Ok(StraitRegime::SuezCanal),
        "panama_canal" | "panamacanal" => Ok(StraitRegime::PanamaCanal),
        "malacca_strait" | "malaccastrait" => Ok(StraitRegime::MalaccaStrait),
        "danish_straits" | "danishstraits" => Ok(StraitRegime::DanishStraits),
        "gibraltar_strait" | "gibraltarstrait" => Ok(StraitRegime::GibraltarStrait),
        other => Err(format!("unknown strait regime: {other}")),
    }
}

fn gate_failure_name(code: GateFailureCode) -> &'static str {
    match code {
        GateFailureCode::None => "None",
        GateFailureCode::SanctionsMatch => "SanctionsMatch",
        GateFailureCode::PscBanned => "PscBanned",
        GateFailureCode::ClassSuspendedOrWithdrawn => "ClassSuspendedOrWithdrawn",
        GateFailureCode::NonIacsClassRejected => "NonIacsClassRejected",
        GateFailureCode::ExcessiveConditionsOfClass => "ExcessiveConditionsOfClass",
        GateFailureCode::SurveyOverdue => "SurveyOverdue",
        GateFailureCode::Feb20BlueCardExpired => "Feb20BlueCardExpired",
        GateFailureCode::MissingBunkerBlueCard => "MissingBunkerBlueCard",
        GateFailureCode::MissingClc92BlueCard => "MissingClc92BlueCard",
        GateFailureCode::MissingNairobiWrcCard => "MissingNairobiWrcCard",
        GateFailureCode::MissingAthensPaxCard => "MissingAthensPaxCard",
        GateFailureCode::MissingJwcWarRisk => "MissingJwcWarRisk",
        GateFailureCode::InsufficientUkc => "InsufficientUkc",
        GateFailureCode::ExceedsBerthLoa => "ExceedsBerthLoa",
        GateFailureCode::ExceedsBerthBeam => "ExceedsBerthBeam",
        GateFailureCode::ExceedsAirDraft => "ExceedsAirDraft",
        GateFailureCode::InsufficientCapacity => "InsufficientCapacity",
        GateFailureCode::CabotageFlagMismatch => "CabotageFlagMismatch",
        GateFailureCode::EcaFuelNonCompliant => "EcaFuelNonCompliant",
        GateFailureCode::NoxTierIiiRequired => "NoxTierIiiRequired",
        GateFailureCode::StraitTransitProhibited => "StraitTransitProhibited",
        GateFailureCode::CiiRatingERejected => "CiiRatingERejected",
        GateFailureCode::NegativeNetTceMargin => "NegativeNetTceMargin",
    }
}

fn to_suitability_response(s: FourGateSuitability) -> FourGateSuitabilityResponse {
    FourGateSuitabilityResponse {
        imo: s.imo,
        mmsi: s.mmsi,
        gate1_legal_class_pi: s.gate1_legal_class_pi,
        gate2_physical_ukc_air: s.gate2_physical_ukc_air,
        gate3_strait_eca_cabotage: s.gate3_strait_eca_cabotage,
        gate4_net_tce_profitable: s.gate4_net_tce_profitable,
        all_gates_passed: s.all_gates_passed,
        primary_failure: gate_failure_name(s.primary_failure).to_string(),
        squat_mm: s.squat_mm,
        ukc_margin_mm: s.ukc_margin_mm,
        air_draft_margin_mm: s.air_draft_margin_mm,
        voyage_hours_milli: s.voyage_hours_milli,
        fuel_burn_kg: s.fuel_burn_kg,
        co2_kg: s.co2_kg,
        ets_cost_cents: s.ets_cost_cents,
        net_voyage_cashflow_cents: s.net_voyage_cashflow_cents,
        net_tce_per_day_cents: s.net_tce_per_day_cents,
        composite_score_bp: s.composite_score_bp,
    }
}

pub fn eval_route_feasibility_native(request_json: &str) -> Result<String, String> {
    let input: RouteFeasibilityInput =
        serde_json::from_str(request_json).map_err(|e| format!("INVALID_ROUTE_JSON: {e}"))?;
    let out = evaluate_route_envelope(&input);
    serde_json::to_string(&out).map_err(|e| format!("SERIALIZE_ERROR: {e}"))
}

pub fn eval_hydromech_eta_native(request_json: &str) -> Result<String, String> {
    let req: HydromechEtaRequest =
        serde_json::from_str(request_json).map_err(|e| format!("INVALID_HYDROMECH_JSON: {e}"))?;
    let buoy = req.ndbc_buoy.map(|b| NdbcBuoyObservation {
        station_id: b.station_id,
        observed_unix_s: b.observed_unix_s,
        wind_dir_from_deg: b.wind_dir_from_deg,
        wind_speed_ms: b.wind_speed_ms,
        wave_height_m: b.wave_height_m,
        dominant_period_s: b.dominant_period_s,
        sea_temp_c: b.sea_temp_c,
    });
    let res = compute_cmems_hydromech_voyage(
        req.distance_nm,
        req.heading_deg,
        req.ordered_stw_knots,
        VesselHydroParams {
            length_bp_m: req.vessel.length_bp_m,
            beam_m: req.vessel.beam_m,
            design_speed_kn: req.vessel.design_speed_kn,
            design_fuel_mt_per_hr: req.vessel.design_fuel_mt_per_hr,
        },
        CmemsPhy001024Cell {
            lat_deg: req.phy.lat_deg,
            lon_deg: req.phy.lon_deg,
            uo_east_ms: req.phy.uo_east_ms,
            vo_north_ms: req.phy.vo_north_ms,
            sst_celsius: req.phy.sst_celsius,
        },
        CmemsWav001027Cell {
            hs_m: req.wav.hs_m,
            tp_s: req.wav.tp_s,
            mean_dir_from_deg: req.wav.mean_dir_from_deg,
        },
        buoy.as_ref(),
    );
    let dto = HydromechEtaResponse {
        distance_nm: res.distance_nm,
        heading_deg: res.heading_deg,
        stw_knots: res.stw_knots,
        current_assist_knots: res.current_assist_knots,
        wave_speed_loss_knots: res.wave_speed_loss_knots,
        sog_knots: res.sog_knots,
        eta_hours: res.eta_hours,
        fuel_rate_mt_per_hr: res.fuel_rate_mt_per_hr,
        total_fuel_mt: res.total_fuel_mt,
        co2_mt: res.co2_mt,
        calibrated_hs_m: res.calibrated_hs_m,
    };
    serde_json::to_string(&dto).map_err(|e| format!("SERIALIZE_ERROR: {e}"))
}

pub fn eval_vessel_route_match_native(request_json: &str) -> Result<String, String> {
    let req: VesselRouteMatchRequest =
        serde_json::from_str(request_json).map_err(|e| format!("INVALID_MATCH_JSON: {e}"))?;
    let v = VesselMatchInput {
        imo: req.vessel.imo,
        mmsi: req.vessel.mmsi,
        flag_iso2: parse_iso2(&req.vessel.flag_iso2)?,
        gt: req.vessel.gt,
        dwt_tons: req.vessel.dwt_tons,
        loa_mm: req.vessel.loa_mm,
        beam_mm: req.vessel.beam_mm,
        air_draft_mm: req.vessel.air_draft_mm,
        active_draft_mm: req.vessel.active_draft_mm,
        service_speed_centikn: req.vessel.service_speed_centikn,
        block_coeff_bp: req.vessel.block_coeff_bp,
        teu: req.vessel.teu,
        lane_meters: req.vessel.lane_meters,
        pax_capacity: req.vessel.pax_capacity,
        main_engine_kw: req.vessel.main_engine_kw,
        aux_gen_kw: req.vessel.aux_gen_kw,
        sfoc_dg_kwh: req.vessel.sfoc_dg_kwh,
        nox_tier: req.vessel.nox_tier,
        fuel_kind: parse_fuel_kind(&req.vessel.fuel_kind)?,
        scrubber_fitted: req.vessel.scrubber_fitted,
        ops_ready: req.vessel.ops_ready,
        is_oil_tanker: req.vessel.is_oil_tanker,
        is_passenger_vessel: req.vessel.is_passenger_vessel,
        is_hazmat_cargo: req.vessel.is_hazmat_cargo,
        iacs_member: req.vessel.iacs_member,
        class_in_class: req.vessel.class_in_class,
        conditions_of_class: req.vessel.conditions_of_class,
        survey_overdue: req.vessel.survey_overdue,
        ig_or_turk_pi: req.vessel.ig_or_turk_pi,
        feb20_blue_card_active: req.vessel.feb20_blue_card_active,
        bunker_blue_card: req.vessel.bunker_blue_card,
        clc92_blue_card: req.vessel.clc92_blue_card,
        wrc_blue_card: req.vessel.wrc_blue_card,
        athens_blue_card: req.vessel.athens_blue_card,
        jwc_war_risk_active: req.vessel.jwc_war_risk_active,
        psc_banned: req.vessel.psc_banned,
        opensanctions_flagged: req.vessel.opensanctions_flagged,
        cii_rating: req.vessel.cii_rating,
        daily_opex_cents: req.vessel.daily_opex_cents,
    };
    let r = RouteMatchSpec {
        origin_country_iso2: parse_iso2(&req.route.origin_country_iso2)?,
        dest_country_iso2: parse_iso2(&req.route.dest_country_iso2)?,
        distance_nm_milli: req.route.distance_nm_milli,
        min_channel_depth_mm: req.route.min_channel_depth_mm,
        required_ukc_mm: req.route.required_ukc_mm,
        wave_heave_mm: req.route.wave_heave_mm,
        max_berth_loa_mm: req.route.max_berth_loa_mm,
        max_berth_beam_mm: req.route.max_berth_beam_mm,
        min_air_draft_limit_mm: req.route.min_air_draft_limit_mm,
        min_teu: req.route.min_teu,
        min_lane_meters: req.route.min_lane_meters,
        min_pax: req.route.min_pax,
        min_dwt_tons: req.route.min_dwt_tons,
        require_iacs: req.route.require_iacs,
        require_ig_or_turk_pi: req.route.require_ig_or_turk_pi,
        max_conditions_of_class: req.route.max_conditions_of_class,
        in_jwc_war_zone: req.route.in_jwc_war_zone,
        enforce_cabotage: req.route.enforce_cabotage,
        eu_eea_cabotage_open: req.route.eu_eea_cabotage_open,
        in_sox_eca: req.route.in_sox_eca,
        in_nox_eca: req.route.in_nox_eca,
        strait: parse_strait_regime(&req.route.strait)?,
        reject_cii_e: req.route.reject_cii_e,
        port_ops_available: req.route.port_ops_available,
        port_turnaround_hours: req.route.port_turnaround_hours,
        gross_freight_cents: req.route.gross_freight_cents,
        port_dues_cents: req.route.port_dues_cents,
        strait_tolls_cents: req.route.strait_tolls_cents,
        bunker_price_cents_per_ton: req.route.bunker_price_cents_per_ton,
        ets_price_cents_per_ton: req.route.ets_price_cents_per_ton,
        ets_scope_bp: req.route.ets_scope_bp,
    };
    let out = to_suitability_response(evaluate_four_gate_suitability(&v, &r));
    serde_json::to_string(&out).map_err(|e| format!("SERIALIZE_ERROR: {e}"))
}

pub fn port_entry_rule_catalog_native() -> Result<String, String> {
    let cat = rule_catalog::port_entry_rule_catalog();
    serde_json::to_string(cat).map_err(|e| format!("SERIALIZE_ERROR: {e}"))
}

#[wasm_bindgen]
pub fn caelus_calc_wasm_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[wasm_bindgen]
pub fn eval_route_feasibility_json(request_json: &str) -> Result<String, JsValue> {
    eval_route_feasibility_native(request_json).map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub fn eval_hydromech_eta_json(request_json: &str) -> Result<String, JsValue> {
    eval_hydromech_eta_native(request_json).map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub fn eval_vessel_route_match_json(request_json: &str) -> Result<String, JsValue> {
    eval_vessel_route_match_native(request_json).map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub fn port_entry_rule_catalog_json() -> Result<String, JsValue> {
    port_entry_rule_catalog_native().map_err(|e| JsValue::from_str(&e))
}

#[cfg(test)]
mod tests {
    use super::*;
    use route_feasibility_math::RouteEnvelopeEvaluation;
    use rule_catalog::RuleCatalog;
    use serde_json::Value;

    const PARITY_FIXTURES_JSON: &str =
        include_str!("../../../tests/fixtures/caelus-calc-parity-fixtures.json");

    #[test]
    fn native_outputs_match_shared_parity_fixtures() {
        let fixtures: Value =
            serde_json::from_str(PARITY_FIXTURES_JSON).expect("valid parity fixtures JSON");

        // 1. Route feasibility envelope (SAT + UNSAT cases)
        let route_sat_json = serde_json::to_string(&fixtures["routeFeasibilitySat"]).unwrap();
        let route_sat: RouteEnvelopeEvaluation =
            serde_json::from_str(&eval_route_feasibility_native(&route_sat_json).unwrap()).unwrap();
        assert!(route_sat.feasible);
        assert!(route_sat.violated_rules.is_empty());
        let plan = route_sat.plan.expect("feasible witness plan");
        let exp_route = &fixtures["expected"]["routeFeasibilitySat"];
        assert!(plan.rechecked_in_rust);
        assert_eq!(
            plan.departure_ms,
            exp_route["departure_ms"].as_i64().unwrap()
        );
        assert_eq!(plan.arrival_ms, exp_route["arrival_ms"].as_i64().unwrap());
        assert!((plan.total_fuel_t - exp_route["total_fuel_t"].as_f64().unwrap()).abs() < 1e-9);
        assert!(
            (plan.legs[0].speed_kn - exp_route["first_leg_speed_kn"].as_f64().unwrap()).abs()
                < 1e-9
        );
        assert!(plan.legs[0].speed_kn < 15.9);
        assert!(plan.legs[2].speed_kn <= 15.3 + 1e-6);

        let route_storm_json = serde_json::to_string(&fixtures["routeFeasibilityStorm"]).unwrap();
        let route_storm: RouteEnvelopeEvaluation =
            serde_json::from_str(&eval_route_feasibility_native(&route_storm_json).unwrap())
                .unwrap();
        assert!(!route_storm.feasible);
        assert_eq!(
            route_storm.violated_rules,
            vec!["ROUTE_LEG_2_WEATHER".to_string()]
        );

        // 2. Hydromech ETA & fuel math
        let hydro_json = serde_json::to_string(&fixtures["hydromechEta"]).unwrap();
        let hydro: HydromechEtaResponse =
            serde_json::from_str(&eval_hydromech_eta_native(&hydro_json).unwrap()).unwrap();
        let exp_hydro = &fixtures["expected"]["hydromechEta"];
        assert!((hydro.sog_knots - exp_hydro["sog_knots"].as_f64().unwrap()).abs() < 1e-9);
        assert!((hydro.eta_hours - exp_hydro["eta_hours"].as_f64().unwrap()).abs() < 1e-9);
        assert!((hydro.total_fuel_mt - exp_hydro["total_fuel_mt"].as_f64().unwrap()).abs() < 1e-9);
        assert!((hydro.co2_mt - exp_hydro["co2_mt"].as_f64().unwrap()).abs() < 1e-9);

        // 3. Vessel-route 4-gate suitability & Net TCE
        let match_json = serde_json::to_string(&fixtures["vesselRouteMatchPass"]).unwrap();
        let matched: FourGateSuitabilityResponse =
            serde_json::from_str(&eval_vessel_route_match_native(&match_json).unwrap()).unwrap();
        let exp_match = &fixtures["expected"]["vesselRouteMatchPass"];
        assert!(matched.all_gates_passed);
        assert_eq!(matched.primary_failure, "None");
        assert_eq!(
            matched.squat_mm,
            exp_match["squat_mm"].as_u64().unwrap() as u32
        );
        assert_eq!(
            matched.ukc_margin_mm,
            exp_match["ukc_margin_mm"].as_i64().unwrap() as i32
        );
        assert_eq!(
            matched.voyage_hours_milli,
            exp_match["voyage_hours_milli"].as_u64().unwrap()
        );
        assert_eq!(
            matched.fuel_burn_kg,
            exp_match["fuel_burn_kg"].as_u64().unwrap()
        );
        assert_eq!(matched.co2_kg, exp_match["co2_kg"].as_u64().unwrap());
        assert_eq!(
            matched.ets_cost_cents,
            exp_match["ets_cost_cents"].as_i64().unwrap()
        );
        assert_eq!(
            matched.net_tce_per_day_cents,
            exp_match["net_tce_per_day_cents"].as_i64().unwrap()
        );
        assert_eq!(
            matched.composite_score_bp,
            exp_match["composite_score_bp"].as_u64().unwrap() as u16
        );

        // 4. Embedded port-entry rule catalog
        let cat: RuleCatalog =
            serde_json::from_str(&port_entry_rule_catalog_native().unwrap()).unwrap();
        assert_eq!(
            cat.rules.len(),
            fixtures["expected"]["ruleCatalogCount"].as_u64().unwrap() as usize
        );
        let first_id = fixtures["expected"]["ruleCatalogFirstId"].as_str().unwrap();
        assert!(cat.find(first_id).is_some());
    }
}
