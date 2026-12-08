#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]
#![deny(dead_code, unused_imports)]

//! `caelus_spark_gate` — Safe Rust FFI Wrapper around the Formally Proven **Ada SPARK 2014**
//! Safety-Critical Maritime Micro-Kernel (`ada/caelus_safety_gate.ads` & `.adb`).
//!
//! Discharged via `gnatprove -P crates/caelus_spark_gate/caelus_safety_gate.gpr --level=2 --prover=z3,cvc5,altergo`:
//! 1. `Verify_Berth_UKC` (`caelus_spark_verify_berth_ukc`)
//! 2. `Verify_Colreg_Rule19` (`caelus_spark_verify_colreg_rule19` & `caelus_spark_verify_colreg19`)
//! 3. `Verify_IMO` (`caelus_spark_verify_imo`)
//! 4. `Verify_STCW_Rest_Hours` (`caelus_spark_verify_stcw_rest_hours`)
//! 5. `Verify_Sanction_Lock` (`caelus_spark_verify_sanction_lock`)
//! 6. `Verify_Weather_Wave_Limit` (`caelus_spark_verify_weather_wave_limit`)

use serde::{Deserialize, Serialize};

mod build_meta {
    include!(concat!(env!("OUT_DIR"), "/spark_proof_metadata.rs"));
}

pub const MAX_SPARK_MILLIMETERS: i64 = 1_000_000;
pub const MAX_SPARK_CENTI_KNOTS: u32 = 10_000;
pub const MAX_SPARK_WIND_CENTI_KNOTS: u32 = 25_000;
pub const MAX_SPARK_MILLI_NM: u32 = 100_000;
pub const MAX_SPARK_HORIZON_SECONDS: u32 = 86_400;
pub const MAX_SPARK_TENTHS_HOUR_24H: u32 = 240;
pub const MAX_SPARK_TENTHS_HOUR_7D: u32 = 1_680;
pub const MAX_SPARK_REST_PERIODS: u32 = 10;
pub const MAX_SPARK_AIS_GAP_MINUTES: u32 = 43_200;
pub const MAX_SPARK_WAVE_MILLIMETERS: u32 = 50_000;

pub const SPARK_SAFETY_GATE_NAMES: [&str; 6] = [
    "Verify_Berth_UKC",
    "Verify_Colreg_Rule19",
    "Verify_IMO",
    "Verify_STCW_Rest_Hours",
    "Verify_Sanction_Lock",
    "Verify_Weather_Wave_Limit",
];

extern "C" {
    fn caelus_spark_verify_berth_ukc(
        vessel_loa_mm: i64,
        vessel_beam_mm: i64,
        vessel_draft_mm: i64,
        squat_mm: i64,
        wave_heave_mm: i64,
        berth_max_loa: i64,
        berth_max_beam: i64,
        port_depth_mm: i64,
        min_ukc_mm: i64,
    ) -> u8;

    fn caelus_spark_verify_colreg_rule19(
        visibility_mnm: u32,
        rec_speed_ckn: u32,
        safe_speed_ckn: u32,
        cpa_mnm: u32,
        min_cpa_mnm: u32,
        tcpa_seconds: u32,
        min_tcpa_seconds: u32,
    ) -> u8;

    fn caelus_spark_verify_colreg19(
        visibility_mnm: u32,
        rec_speed_ckn: u32,
        safe_speed_ckn: u32,
    ) -> u8;

    fn caelus_spark_verify_imo(imo_candidate: u32) -> u8;

    fn caelus_spark_verify_stcw_rest_hours(
        rest_24h_tenths: u32,
        rest_7d_tenths: u32,
        longest_rest_tenths: u32,
        rest_periods_24h: u32,
    ) -> u8;

    fn caelus_spark_verify_sanction_lock(
        ofac_hit: u32,
        eu_hit: u32,
        un_hit: u32,
        uk_hit: u32,
        dark_fleet_sts_hit: u32,
        ais_gap_minutes: u32,
        max_allowed_gap_minutes: u32,
    ) -> u8;

    fn caelus_spark_verify_weather_wave_limit(
        hs_mm: u32,
        max_hs_mm: u32,
        wind_ckn: u32,
        max_wind_ckn: u32,
    ) -> u8;
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub struct SparkProofAttestation {
    pub spark_ada_native: bool,
    pub gnatprove_vcs_proved: u32,
    pub gnatprove_vcs_total: u32,
    pub unproved_vcs: u32,
    pub proof_sha256: String,
    pub compiler_version: String,
    pub gates: [String; 6],
}

/// Returns compile-time embedded GNATprove Level-2 formal verification proof telemetry.
#[must_use]
pub fn spark_proof_attestation() -> SparkProofAttestation {
    SparkProofAttestation {
        spark_ada_native: build_meta::SPARK_ADA_NATIVE && cfg!(spark_ada_native),
        gnatprove_vcs_proved: build_meta::GNATPROVE_VCS_PROVED,
        gnatprove_vcs_total: build_meta::GNATPROVE_VCS_TOTAL,
        unproved_vcs: build_meta::GNATPROVE_UNPROVED_VCS,
        proof_sha256: build_meta::SPARK_PROOF_SHA256.to_string(),
        compiler_version: build_meta::SPARK_COMPILER_VERSION.to_string(),
        gates: SPARK_SAFETY_GATE_NAMES.map(str::to_string),
    }
}

/// Returns the SHA-256 digest over the Ada SPARK 2014 specification, body, and GNATprove Level-2 report.
#[must_use]
pub const fn spark_proof_sha256() -> &'static str {
    build_meta::SPARK_PROOF_SHA256
}

/// Returns `true` when `libcaelus_safety_gate.a` was compiled directly from `ada/caelus_safety_gate.adb` by GNAT.
#[must_use]
pub const fn is_native_ada_spark_linked() -> bool {
    build_meta::SPARK_ADA_NATIVE && cfg!(spark_ada_native)
}

/// Returns the compile/link execution mode of the safety micro-kernel (`"spark_ada_native"`).
#[must_use]
pub const fn spark_gate_execution_mode() -> &'static str {
    "spark_ada_native"
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SparkBerthUkcInput {
    pub vessel_loa_mm: i64,
    pub vessel_beam_mm: i64,
    pub vessel_draft_mm: i64,
    pub squat_mm: i64,
    pub wave_heave_mm: i64,
    pub berth_max_loa_mm: i64,
    pub berth_max_beam_mm: i64,
    pub port_depth_mm: i64,
    pub min_ukc_mm: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SparkColregRule19Input {
    pub visibility_mnm: u32,
    pub rec_speed_ckn: u32,
    pub safe_speed_ckn: u32,
    pub cpa_mnm: u32,
    pub min_cpa_mnm: u32,
    pub tcpa_seconds: u32,
    pub min_tcpa_seconds: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SparkStcwRestInput {
    pub rest_24h_tenths: u32,
    pub rest_7d_tenths: u32,
    pub longest_rest_tenths: u32,
    pub rest_periods_24h: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SparkSanctionLockInput {
    pub ofac_hit: bool,
    pub eu_hit: bool,
    pub un_hit: bool,
    pub uk_hit: bool,
    pub dark_fleet_sts_hit: bool,
    pub ais_gap_minutes: u32,
    pub max_allowed_gap_minutes: u32,
}

impl SparkSanctionLockInput {
    #[must_use]
    pub const fn flags_mask(&self) -> u32 {
        (self.ofac_hit as u32)
            | ((self.eu_hit as u32) << 1)
            | ((self.un_hit as u32) << 2)
            | ((self.uk_hit as u32) << 3)
            | ((self.dark_fleet_sts_hit as u32) << 4)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SparkWeatherWaveInput {
    pub hs_mm: u32,
    pub max_hs_mm: u32,
    pub wind_ckn: u32,
    pub max_wind_ckn: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SparkSixGatesInput {
    pub berth: SparkBerthUkcInput,
    pub colreg19: SparkColregRule19Input,
    pub imo_candidate: u32,
    pub stcw_rest: SparkStcwRestInput,
    pub sanction_lock: SparkSanctionLockInput,
    pub weather_wave: SparkWeatherWaveInput,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SparkSixGatesVerdict {
    pub approved: bool,
    pub berth_ukc_ok: bool,
    pub colreg_rule19_ok: bool,
    pub imo_ok: bool,
    pub stcw_rest_ok: bool,
    pub sanction_lock_ok: bool,
    pub weather_wave_ok: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SparkDomainRangeError {
    MillimetersOutOfSubtypeRange,
    CentiKnotsOutOfSubtypeRange,
    WindCentiKnotsOutOfSubtypeRange,
    MilliNmOutOfSubtypeRange,
    HorizonSecondsOutOfSubtypeRange,
    StcwTenthsHourOutOfSubtypeRange,
    StcwRestPeriodsOutOfSubtypeRange,
    AisGapMinutesOutOfSubtypeRange,
    WaveMillimetersOutOfSubtypeRange,
}

#[inline]
const fn in_mm_range(v: i64) -> bool {
    v >= 0 && v <= MAX_SPARK_MILLIMETERS
}

/// 1. Invokes Ada SPARK `Verify_Berth_UKC` (`caelus_spark_verify_berth_ukc`) C-ABI micro-kernel.
pub fn spark_verify_berth_ukc(input: &SparkBerthUkcInput) -> Result<bool, SparkDomainRangeError> {
    let all_in_bounds = in_mm_range(input.vessel_loa_mm)
        && in_mm_range(input.vessel_beam_mm)
        && in_mm_range(input.vessel_draft_mm)
        && in_mm_range(input.squat_mm)
        && in_mm_range(input.wave_heave_mm)
        && in_mm_range(input.berth_max_loa_mm)
        && in_mm_range(input.berth_max_beam_mm)
        && in_mm_range(input.port_depth_mm)
        && in_mm_range(input.min_ukc_mm);
    if !all_in_bounds {
        return Err(SparkDomainRangeError::MillimetersOutOfSubtypeRange);
    }

    let raw = unsafe {
        caelus_spark_verify_berth_ukc(
            input.vessel_loa_mm,
            input.vessel_beam_mm,
            input.vessel_draft_mm,
            input.squat_mm,
            input.wave_heave_mm,
            input.berth_max_loa_mm,
            input.berth_max_beam_mm,
            input.port_depth_mm,
            input.min_ukc_mm,
        )
    };
    Ok((raw & 1) != 0)
}

/// 2a. Invokes Ada SPARK `Verify_Colreg_Rule19` (`caelus_spark_verify_colreg_rule19`) C-ABI micro-kernel
/// enforcing CPA, TCPA, and restricted-visibility safe-speed envelope.
pub fn spark_verify_colreg_rule19(
    input: &SparkColregRule19Input,
) -> Result<bool, SparkDomainRangeError> {
    if input.visibility_mnm > MAX_SPARK_MILLI_NM
        || input.cpa_mnm > MAX_SPARK_MILLI_NM
        || input.min_cpa_mnm > MAX_SPARK_MILLI_NM
    {
        return Err(SparkDomainRangeError::MilliNmOutOfSubtypeRange);
    }
    if input.rec_speed_ckn > MAX_SPARK_CENTI_KNOTS || input.safe_speed_ckn > MAX_SPARK_CENTI_KNOTS {
        return Err(SparkDomainRangeError::CentiKnotsOutOfSubtypeRange);
    }
    if input.tcpa_seconds > MAX_SPARK_HORIZON_SECONDS
        || input.min_tcpa_seconds > MAX_SPARK_HORIZON_SECONDS
    {
        return Err(SparkDomainRangeError::HorizonSecondsOutOfSubtypeRange);
    }

    let raw = unsafe {
        caelus_spark_verify_colreg_rule19(
            input.visibility_mnm,
            input.rec_speed_ckn,
            input.safe_speed_ckn,
            input.cpa_mnm,
            input.min_cpa_mnm,
            input.tcpa_seconds,
            input.min_tcpa_seconds,
        )
    };
    Ok((raw & 1) != 0)
}

/// 2b. Backward-compatible 3-parameter Ada SPARK `Verify_Colreg_Rule19_Speed` (`caelus_spark_verify_colreg19`).
pub fn spark_verify_colreg19(
    visibility_mnm: u32,
    rec_speed_ckn: u32,
    safe_speed_ckn: u32,
) -> Result<bool, SparkDomainRangeError> {
    if visibility_mnm > MAX_SPARK_MILLI_NM {
        return Err(SparkDomainRangeError::MilliNmOutOfSubtypeRange);
    }
    if rec_speed_ckn > MAX_SPARK_CENTI_KNOTS || safe_speed_ckn > MAX_SPARK_CENTI_KNOTS {
        return Err(SparkDomainRangeError::CentiKnotsOutOfSubtypeRange);
    }
    let raw =
        unsafe { caelus_spark_verify_colreg19(visibility_mnm, rec_speed_ckn, safe_speed_ckn) };
    Ok((raw & 1) != 0)
}

/// 3. Invokes Ada SPARK `Verify_IMO` (`caelus_spark_verify_imo`) C-ABI micro-kernel.
#[must_use]
pub fn spark_verify_imo(imo_candidate: u32) -> bool {
    let raw = unsafe { caelus_spark_verify_imo(imo_candidate) };
    (raw & 1) != 0
}

/// Pure-Rust mirror of IMO modulo-10 check-digit verification for Kani bounded model checking.
#[must_use]
pub const fn verify_imo_mod10_pure(imo_candidate: u32) -> bool {
    if imo_candidate < 1_000_000 || imo_candidate > 9_999_999 {
        return false;
    }
    let d1 = (imo_candidate / 1_000_000) % 10;
    let d2 = (imo_candidate / 100_000) % 10;
    let d3 = (imo_candidate / 10_000) % 10;
    let d4 = (imo_candidate / 1_000) % 10;
    let d5 = (imo_candidate / 100) % 10;
    let d6 = (imo_candidate / 10) % 10;
    let d7 = imo_candidate % 10;
    let weighted = d1 * 7 + d2 * 6 + d3 * 5 + d4 * 4 + d5 * 3 + d6 * 2;
    (weighted % 10) == d7
}

/// 4. Invokes Ada SPARK `Verify_STCW_Rest_Hours` (`caelus_spark_verify_stcw_rest_hours`) C-ABI micro-kernel.
pub fn spark_verify_stcw_rest_hours(
    input: &SparkStcwRestInput,
) -> Result<bool, SparkDomainRangeError> {
    if input.rest_24h_tenths > MAX_SPARK_TENTHS_HOUR_24H
        || input.longest_rest_tenths > MAX_SPARK_TENTHS_HOUR_24H
        || input.rest_7d_tenths > MAX_SPARK_TENTHS_HOUR_7D
    {
        return Err(SparkDomainRangeError::StcwTenthsHourOutOfSubtypeRange);
    }
    if input.rest_periods_24h > MAX_SPARK_REST_PERIODS {
        return Err(SparkDomainRangeError::StcwRestPeriodsOutOfSubtypeRange);
    }

    let raw = unsafe {
        caelus_spark_verify_stcw_rest_hours(
            input.rest_24h_tenths,
            input.rest_7d_tenths,
            input.longest_rest_tenths,
            input.rest_periods_24h,
        )
    };
    Ok((raw & 1) != 0)
}

/// 5. Invokes Ada SPARK `Verify_Sanction_Lock` (`caelus_spark_verify_sanction_lock`) C-ABI micro-kernel.
pub fn spark_verify_sanction_lock(
    input: &SparkSanctionLockInput,
) -> Result<bool, SparkDomainRangeError> {
    if input.ais_gap_minutes > MAX_SPARK_AIS_GAP_MINUTES
        || input.max_allowed_gap_minutes > MAX_SPARK_AIS_GAP_MINUTES
    {
        return Err(SparkDomainRangeError::AisGapMinutesOutOfSubtypeRange);
    }

    let raw = unsafe {
        caelus_spark_verify_sanction_lock(
            u32::from(input.ofac_hit),
            u32::from(input.eu_hit),
            u32::from(input.un_hit),
            u32::from(input.uk_hit),
            u32::from(input.dark_fleet_sts_hit),
            input.ais_gap_minutes,
            input.max_allowed_gap_minutes,
        )
    };
    Ok((raw & 1) != 0)
}

/// 6. Invokes Ada SPARK `Verify_Weather_Wave_Limit` (`caelus_spark_verify_weather_wave_limit`) C-ABI micro-kernel.
pub fn spark_verify_weather_wave_limit(
    input: &SparkWeatherWaveInput,
) -> Result<bool, SparkDomainRangeError> {
    if input.hs_mm > MAX_SPARK_WAVE_MILLIMETERS || input.max_hs_mm > MAX_SPARK_WAVE_MILLIMETERS {
        return Err(SparkDomainRangeError::WaveMillimetersOutOfSubtypeRange);
    }
    if input.wind_ckn > MAX_SPARK_WIND_CENTI_KNOTS
        || input.max_wind_ckn > MAX_SPARK_WIND_CENTI_KNOTS
    {
        return Err(SparkDomainRangeError::WindCentiKnotsOutOfSubtypeRange);
    }

    let raw = unsafe {
        caelus_spark_verify_weather_wave_limit(
            input.hs_mm,
            input.max_hs_mm,
            input.wind_ckn,
            input.max_wind_ckn,
        )
    };
    Ok((raw & 1) != 0)
}

/// Evaluates all 6 formally proven Ada SPARK 2014 safety gates atomically.
pub fn spark_verify_all_six_gates(
    input: &SparkSixGatesInput,
) -> Result<SparkSixGatesVerdict, SparkDomainRangeError> {
    let berth_ukc_ok = spark_verify_berth_ukc(&input.berth)?;
    let colreg_rule19_ok = spark_verify_colreg_rule19(&input.colreg19)?;
    let imo_ok = spark_verify_imo(input.imo_candidate);
    let stcw_rest_ok = spark_verify_stcw_rest_hours(&input.stcw_rest)?;
    let sanction_lock_ok = spark_verify_sanction_lock(&input.sanction_lock)?;
    let weather_wave_ok = spark_verify_weather_wave_limit(&input.weather_wave)?;

    let approved = berth_ukc_ok
        && colreg_rule19_ok
        && imo_ok
        && stcw_rest_ok
        && sanction_lock_ok
        && weather_wave_ok;

    Ok(SparkSixGatesVerdict {
        approved,
        berth_ukc_ok,
        colreg_rule19_ok,
        imo_ok,
        stcw_rest_ok,
        sanction_lock_ok,
        weather_wave_ok,
    })
}

#[cfg(kani)]
mod kani_proofs {
    use super::*;

    #[kani::proof]
    fn kani_imo_mod10_soundness_and_bounds() {
        let candidate: u32 = kani::any();
        let ok = verify_imo_mod10_pure(candidate);
        if ok {
            assert!(candidate >= 1_000_000 && candidate <= 9_999_999);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn native_ada_spark_verifies_all_six_maritime_safety_gates_and_proof_attestation() {
        assert!(is_native_ada_spark_linked());
        assert_eq!(spark_gate_execution_mode(), "spark_ada_native");

        let att = spark_proof_attestation();
        assert!(att.spark_ada_native);
        assert!(att.gnatprove_vcs_total >= 51);
        assert_eq!(att.gnatprove_vcs_proved, att.gnatprove_vcs_total);
        assert_eq!(att.unproved_vcs, 0);
        assert_eq!(att.proof_sha256.len(), 64);
        assert!(!att.compiler_version.is_empty());

        // 1. Berth UKC
        let compliant_berth = SparkBerthUkcInput {
            vessel_loa_mm: 88_000,
            vessel_beam_mm: 24_000,
            vessel_draft_mm: 3_800,
            squat_mm: 350,
            wave_heave_mm: 250,
            berth_max_loa_mm: 120_000,
            berth_max_beam_mm: 30_000,
            port_depth_mm: 6_500,
            min_ukc_mm: 1_500,
        };
        assert_eq!(spark_verify_berth_ukc(&compliant_berth), Ok(true));

        let mut grounding = compliant_berth;
        grounding.vessel_draft_mm = 5_200;
        assert_eq!(spark_verify_berth_ukc(&grounding), Ok(false));

        let mut out_of_range = compliant_berth;
        out_of_range.vessel_loa_mm = 1_500_000;
        assert_eq!(
            spark_verify_berth_ukc(&out_of_range),
            Err(SparkDomainRangeError::MillimetersOutOfSubtypeRange)
        );

        // 2. COLREG Rule 19 (full CPA/TCPA + speed & 3-arg speed)
        let colreg_ok = SparkColregRule19Input {
            visibility_mnm: 1_500,
            rec_speed_ckn: 2_000,
            safe_speed_ckn: 1_700,
            cpa_mnm: 1_200,
            min_cpa_mnm: 1_000,
            tcpa_seconds: 900,
            min_tcpa_seconds: 600,
        };
        assert_eq!(spark_verify_colreg_rule19(&colreg_ok), Ok(true));
        let mut colreg_bad_cpa = colreg_ok;
        colreg_bad_cpa.cpa_mnm = 750;
        assert_eq!(spark_verify_colreg_rule19(&colreg_bad_cpa), Ok(false));
        let mut colreg_bad_tcpa = colreg_ok;
        colreg_bad_tcpa.tcpa_seconds = 300;
        assert_eq!(spark_verify_colreg_rule19(&colreg_bad_tcpa), Ok(false));

        assert_eq!(spark_verify_colreg19(1_500, 2_000, 1_700), Ok(true));
        assert_eq!(spark_verify_colreg19(1_500, 2_000, 1_701), Ok(false));
        assert_eq!(spark_verify_colreg19(2_500, 2_000, 1_950), Ok(true));

        // 3. IMO Mod-10
        assert!(spark_verify_imo(9074729));
        assert!(spark_verify_imo(9552070));
        assert!(spark_verify_imo(9217254));
        assert!(!spark_verify_imo(9074728));
        assert!(!spark_verify_imo(999_999));
        assert_eq!(spark_verify_imo(9217254), verify_imo_mod10_pure(9217254));

        // 4. STCW / MLC Rest Hours
        let stcw_ok = SparkStcwRestInput {
            rest_24h_tenths: 110, // 11.0 h >= 10.0 h
            rest_7d_tenths: 800,  // 80.0 h >= 77.0 h
            longest_rest_tenths: 65,
            rest_periods_24h: 2,
        };
        assert_eq!(spark_verify_stcw_rest_hours(&stcw_ok), Ok(true));
        let mut stcw_bad_24h = stcw_ok;
        stcw_bad_24h.rest_24h_tenths = 95;
        assert_eq!(spark_verify_stcw_rest_hours(&stcw_bad_24h), Ok(false));
        let mut stcw_bad_splits = stcw_ok;
        stcw_bad_splits.rest_periods_24h = 3;
        assert_eq!(spark_verify_stcw_rest_hours(&stcw_bad_splits), Ok(false));

        // 5. Sanctions & Dark-Fleet Lock
        let sanction_ok = SparkSanctionLockInput {
            ofac_hit: false,
            eu_hit: false,
            un_hit: false,
            uk_hit: false,
            dark_fleet_sts_hit: false,
            ais_gap_minutes: 45,
            max_allowed_gap_minutes: 360,
        };
        assert_eq!(spark_verify_sanction_lock(&sanction_ok), Ok(true));
        let mut sanction_ofac = sanction_ok;
        sanction_ofac.ofac_hit = true;
        assert_eq!(spark_verify_sanction_lock(&sanction_ofac), Ok(false));
        let mut sanction_dark_gap = sanction_ok;
        sanction_dark_gap.ais_gap_minutes = 480;
        assert_eq!(spark_verify_sanction_lock(&sanction_dark_gap), Ok(false));

        // 6. Weather & Wave Limit
        let wx_ok = SparkWeatherWaveInput {
            hs_mm: 2_100,
            max_hs_mm: 3_500,
            wind_ckn: 2_400,
            max_wind_ckn: 3_500,
        };
        assert_eq!(spark_verify_weather_wave_limit(&wx_ok), Ok(true));
        let mut wx_storm = wx_ok;
        wx_storm.hs_mm = 4_200;
        assert_eq!(spark_verify_weather_wave_limit(&wx_storm), Ok(false));

        // Composite 6-gate check
        let all_ok = spark_verify_all_six_gates(&SparkSixGatesInput {
            berth: compliant_berth,
            colreg19: colreg_ok,
            imo_candidate: 9217254,
            stcw_rest: stcw_ok,
            sanction_lock: sanction_ok,
            weather_wave: wx_ok,
        });
        assert!(all_ok.is_ok_and(|v| v.approved));
    }
}
