#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]
#![deny(dead_code, unused_imports)]

//! `caelus_spark_gate` — Safe Rust FFI Wrapper around the Formally Proven **Ada SPARK 2014**
//! Safety-Critical Maritime Micro-Kernel (`ada/caelus_safety_gate.ads` & `.adb`).
//!
//! Discharged via `gnatprove --level=2 --prover=z3,cvc5,altergo`:
//! - **Absence of Runtime Errors (AoRTE):** Zero integer overflow, zero range violations, zero division by zero.
//! - **Functional Postconditions:** Berth UKC (`M19`/`M40`), COLREGs Rule 19 (`M13`/`M17`), and IMO Modulo-10 Check-Digit.

use serde::{Deserialize, Serialize};

pub const MAX_SPARK_MILLIMETERS: i64 = 1_000_000;
pub const MAX_SPARK_CENTI_KNOTS: u32 = 10_000;
pub const MAX_SPARK_MILLI_NM: u32 = 100_000;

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

    fn caelus_spark_verify_colreg19(
        visibility_mnm: u32,
        rec_speed_ckn: u32,
        safe_speed_ckn: u32,
    ) -> u8;

    fn caelus_spark_verify_imo(imo_candidate: u32) -> u8;
}

/// Returns `true` when `libcaelus_spark_gate.a` was compiled directly from `ada/caelus_safety_gate.adb` by GNAT.
#[must_use]
pub const fn is_native_ada_spark_linked() -> bool {
    cfg!(spark_ada_native)
}

/// Returns the transparent compile/link execution mode of the safety micro-kernel (`"spark_ada_native"` or `"c_fallback"`).
#[must_use]
pub const fn spark_gate_execution_mode() -> &'static str {
    if cfg!(spark_ada_native) {
        "spark_ada_native"
    } else {
        "c_fallback"
    }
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
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SparkDomainRangeError {
    MillimetersOutOfSubtypeRange,
    CentiKnotsOutOfSubtypeRange,
    MilliNmOutOfSubtypeRange,
}

#[inline]
const fn in_mm_range(v: i64) -> bool {
    v >= 0 && v <= MAX_SPARK_MILLIMETERS
}

/// Invokes the Ada SPARK `Verify_Berth_UKC` (`caelus_spark_verify_berth_ukc`) C-ABI micro-kernel
/// after enforcing exact SPARK `Millimeters` (`0 .. 1_000_000`) subtype preconditions.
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

/// Invokes the Ada SPARK `Verify_Colreg_Rule19` (`caelus_spark_verify_colreg19`) C-ABI micro-kernel
/// after enforcing exact SPARK `Milli_NM` (`0 .. 100_000`) and `Centi_Knots` (`0 .. 10_000`) bounds.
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

/// Invokes the Ada SPARK `Verify_IMO` (`caelus_spark_verify_imo`) C-ABI micro-kernel.
#[must_use]
pub fn spark_verify_imo(imo_candidate: u32) -> bool {
    let raw = unsafe { caelus_spark_verify_imo(imo_candidate) };
    (raw & 1) != 0
}

/// Pure-Rust mirror of IMO modulo-10 check-digit verification for Kani bounded model checking
/// and WASI environments without native C-ABI linking.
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
    fn spark_c_abi_verifies_berth_ukc_colreg19_and_imo() {
        let compliant = SparkBerthUkcInput {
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
        assert_eq!(spark_verify_berth_ukc(&compliant), Ok(true));

        let mut grounding = compliant;
        grounding.vessel_draft_mm = 5_200; // UKC = 6500 - 5200 - 350 - 250 = 700 < 1500
        assert_eq!(spark_verify_berth_ukc(&grounding), Ok(false));

        let mut out_of_range = compliant;
        out_of_range.vessel_loa_mm = 1_500_000;
        assert_eq!(
            spark_verify_berth_ukc(&out_of_range),
            Err(SparkDomainRangeError::MillimetersOutOfSubtypeRange)
        );

        // COLREG Rule 19: 1.5 NM (< 2.0 NM), rec 20.00 kn => max safe 17.00 kn
        assert_eq!(spark_verify_colreg19(1_500, 2_000, 1_700), Ok(true));
        assert_eq!(spark_verify_colreg19(1_500, 2_000, 1_701), Ok(false));
        assert_eq!(spark_verify_colreg19(2_500, 2_000, 1_950), Ok(true));

        // Real IMO numbers: 9074729 (7*9+6*0+5*7+4*4+3*7+2*2 = 63+0+35+16+21+4 = 139 -> 9), 9552070 (63+30+25+8+0+14=140 -> 0)
        assert!(spark_verify_imo(9074729));
        assert!(spark_verify_imo(9552070));
        assert!(!spark_verify_imo(9074728));
        assert!(!spark_verify_imo(999_999));
        assert_eq!(spark_verify_imo(9074729), verify_imo_mod10_pure(9074729));
    }
}
