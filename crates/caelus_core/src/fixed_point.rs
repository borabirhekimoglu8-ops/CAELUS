//! Exact Fixed-Point Quantization Boundary (`01_RD_ARCHITECTURE_AND_TRACE_VALIDATION.md` §2).
//!
//! Hard Constraint 4 (Fixed-Point Soundness Rule):
//! Formal provers (Lean 4, Z3) MUST NEVER reason over raw IEEE-754 floats (`NaN`, `-0.0`, rounding drift).
//! All physical maritime quantities are quantized into exact integer units at the Rust ingestion boundary:
//! - Dimensions / Depth / Draft / Squat / Heave / UKC: `Millimeters` (`i64`, `× 1,000`)
//! - Speed (SOG / Safe Speed): `CentiKnots` (`u32`, `× 100`)
//! - Visibility: `MilliNauticalMiles` (`u32`, `× 1,000`)
//! - Daily Navigation / Watch Hours: `TenthsOfHour` (`u32`, `× 10`)
//! - Currency (Dues / Fare / Margin): `EuroCents` (`i64`, `× 100`)

use crate::z3_maritime_gates::{CarbonOperationalPlanInput, ExportMode};
use serde::{Deserialize, Serialize};

/// Error emitted when a raw IEEE-754 boundary input cannot be soundly quantized.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum FixedPointQuantizationError {
    NonFiniteFloat,
    NegativeUnsignedQuantity,
    IntegerOverflow,
}

/// Canonical vessel / berth / UKC length in exact millimeters (`m × 1,000`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct Millimeters(pub i64);

/// Canonical maritime speed in exact centi-knots (`kn × 100`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct CentiKnots(pub u32);

/// Canonical visibility distance in exact milli-nautical-miles (`NM × 1,000`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct MilliNauticalMiles(pub u32);

/// Canonical watchkeeping / navigation duration in exact tenths of an hour (`h × 10`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct TenthsOfHour(pub u32);

/// Canonical monetary value in exact Euro cents (`€ × 100`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct EuroCents(pub i64);

const MAX_I64_SCALED: f64 = 9_000_000_000_000_000.0; // safely within exact f64->i64 domain
const MAX_U32_SCALED: f64 = 4_000_000_000.0;

impl Millimeters {
    pub fn from_meters(meters: f64) -> Result<Self, FixedPointQuantizationError> {
        if !meters.is_finite() {
            return Err(FixedPointQuantizationError::NonFiniteFloat);
        }
        let scaled = (meters * 1_000.0).round();
        if !(-MAX_I64_SCALED..=MAX_I64_SCALED).contains(&scaled) {
            return Err(FixedPointQuantizationError::IntegerOverflow);
        }
        Ok(Self(scaled as i64))
    }

    pub fn try_non_negative_u64(self) -> Result<u64, FixedPointQuantizationError> {
        u64::try_from(self.0).map_err(|_| FixedPointQuantizationError::NegativeUnsignedQuantity)
    }
}

impl CentiKnots {
    pub fn from_knots(knots: f64) -> Result<Self, FixedPointQuantizationError> {
        if !knots.is_finite() {
            return Err(FixedPointQuantizationError::NonFiniteFloat);
        }
        if knots < 0.0 {
            return Err(FixedPointQuantizationError::NegativeUnsignedQuantity);
        }
        let scaled = (knots * 100.0).round();
        if scaled > MAX_U32_SCALED {
            return Err(FixedPointQuantizationError::IntegerOverflow);
        }
        Ok(Self(scaled as u32))
    }
}

impl MilliNauticalMiles {
    pub fn from_nm(nm: f64) -> Result<Self, FixedPointQuantizationError> {
        if !nm.is_finite() {
            return Err(FixedPointQuantizationError::NonFiniteFloat);
        }
        if nm < 0.0 {
            return Err(FixedPointQuantizationError::NegativeUnsignedQuantity);
        }
        let scaled = (nm * 1_000.0).round();
        if scaled > MAX_U32_SCALED {
            return Err(FixedPointQuantizationError::IntegerOverflow);
        }
        Ok(Self(scaled as u32))
    }
}

impl TenthsOfHour {
    pub fn from_hours(hours: f64) -> Result<Self, FixedPointQuantizationError> {
        if !hours.is_finite() {
            return Err(FixedPointQuantizationError::NonFiniteFloat);
        }
        if hours < 0.0 {
            return Err(FixedPointQuantizationError::NegativeUnsignedQuantity);
        }
        let scaled = (hours * 10.0).round();
        if scaled > MAX_U32_SCALED {
            return Err(FixedPointQuantizationError::IntegerOverflow);
        }
        Ok(Self(scaled as u32))
    }
}

impl EuroCents {
    pub fn from_eur(eur: f64) -> Result<Self, FixedPointQuantizationError> {
        if !eur.is_finite() {
            return Err(FixedPointQuantizationError::NonFiniteFloat);
        }
        let scaled = (eur * 100.0).round();
        if !(-MAX_I64_SCALED..=MAX_I64_SCALED).contains(&scaled) {
            return Err(FixedPointQuantizationError::IntegerOverflow);
        }
        Ok(Self(scaled as i64))
    }
}

/// Exact fixed-point representation of an export field matching Lean 4 `CaelusMaritime.ExportField`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuantizedExportField {
    pub field_id: String,
    pub is_commercial_secret: bool,
    pub is_redacted: bool,
}

/// Exact fixed-point maritime operational proposal with zero IEEE-754 fields.
/// Maps 1:1 to the Lean 4 `CaelusMaritime` kernel types.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuantizedOperationalProposal {
    pub vessel_imo: u32,
    pub port_unlocode: String,
    pub vessel_loa_mm: u64,
    pub vessel_beam_mm: u64,
    pub vessel_draft_mm: u64,
    pub squat_mm: u64,
    pub wave_heave_mm: u64,
    pub berth_max_loa_mm: u64,
    pub berth_max_beam_mm: u64,
    pub port_depth_mm: u64,
    pub min_ukc_mm: u64,
    pub visibility_milli_nm: u32,
    pub rec_speed_ckn: u32,
    pub safe_speed_ckn: u32,
    pub daily_nav_tenths_hr: u32,
    pub bridge_watches: u32,
    pub export_mode: ExportMode,
    pub export_fields: Vec<QuantizedExportField>,
}

impl QuantizedOperationalProposal {
    /// Quantizes a boundary [`CarbonOperationalPlanInput`] into exact integer fixed-point units.
    /// Rejects `NaN`, `±Inf`, negative dimensions, or overflow fail-closed.
    pub fn from_plan_boundary(
        plan: &CarbonOperationalPlanInput,
    ) -> Result<Self, FixedPointQuantizationError> {
        let vessel_loa_mm = Millimeters::from_meters(plan.vessel_loa_m)?.try_non_negative_u64()?;
        let vessel_beam_mm =
            Millimeters::from_meters(plan.vessel_beam_m)?.try_non_negative_u64()?;
        let vessel_draft_mm =
            Millimeters::from_meters(plan.vessel_draft_m)?.try_non_negative_u64()?;
        let squat_mm = Millimeters::from_meters(plan.squat_m)?.try_non_negative_u64()?;
        let wave_heave_mm = Millimeters::from_meters(plan.wave_heave_m)?.try_non_negative_u64()?;
        let berth_max_loa_mm =
            Millimeters::from_meters(plan.berth_max_loa_m)?.try_non_negative_u64()?;
        let berth_max_beam_mm =
            Millimeters::from_meters(plan.berth_max_beam_m)?.try_non_negative_u64()?;
        let port_depth_mm =
            Millimeters::from_meters(plan.min_port_depth_m)?.try_non_negative_u64()?;
        let min_ukc_mm =
            Millimeters::from_meters(plan.required_min_ukc_m)?.try_non_negative_u64()?;

        let visibility_milli_nm = MilliNauticalMiles::from_nm(plan.visibility_nm)?.0;
        let rec_speed_ckn = CentiKnots::from_knots(plan.recommended_speed_kn)?.0;
        let safe_speed_ckn = CentiKnots::from_knots(plan.effective_speed_kn)?.0;
        let daily_nav_tenths_hr = TenthsOfHour::from_hours(plan.daily_navigation_hours)?.0;

        let export_fields = plan
            .commercial_secret_fields
            .iter()
            .map(|f| QuantizedExportField {
                field_id: f.field_key.clone(),
                is_commercial_secret: true,
                is_redacted: f.is_redacted,
            })
            .collect();

        Ok(Self {
            vessel_imo: plan.vessel_imo,
            port_unlocode: plan.port_unlocode.clone(),
            vessel_loa_mm,
            vessel_beam_mm,
            vessel_draft_mm,
            squat_mm,
            wave_heave_mm,
            berth_max_loa_mm,
            berth_max_beam_mm,
            port_depth_mm,
            min_ukc_mm,
            visibility_milli_nm,
            rec_speed_ckn,
            safe_speed_ckn,
            daily_nav_tenths_hr,
            bridge_watches: u32::from(plan.assigned_bridge_watches),
            export_mode: plan.export_mode,
            export_fields,
        })
    }

    /// Exact signed integer effective UKC in millimeters (`i128` intermediate to prevent any overflow).
    #[must_use]
    pub fn effective_ukc_mm(&self) -> i128 {
        i128::from(self.port_depth_mm)
            - i128::from(self.vessel_draft_mm)
            - i128::from(self.squat_mm)
            - i128::from(self.wave_heave_mm)
    }

    /// Exact integer mirror of Lean 4 `checkBerthSafety`.
    #[must_use]
    pub fn check_berth_safety_exact(&self) -> bool {
        self.vessel_loa_mm <= self.berth_max_loa_mm
            && self.vessel_beam_mm <= self.berth_max_beam_mm
            && self.effective_ukc_mm() >= i128::from(self.min_ukc_mm)
    }

    /// Exact integer mirror of Lean 4 `checkColregRule19` (`safe_speed * 100 <= rec_speed * 85`).
    #[must_use]
    pub fn check_colreg_rule19_exact(&self) -> bool {
        if self.visibility_milli_nm < 2_000 {
            u64::from(self.safe_speed_ckn) * 100 <= u64::from(self.rec_speed_ckn) * 85
        } else {
            true
        }
    }

    /// Exact integer mirror of Lean 4 `checkStcwFatigue` (`daily_nav_tenths_hr > 110 -> watches >= 2`).
    #[must_use]
    pub fn check_stcw_fatigue_exact(&self) -> bool {
        if self.daily_nav_tenths_hr > 110 {
            self.bridge_watches >= 2
        } else {
            true
        }
    }

    /// Exact mirror of Lean 4 `AuthorityRedactionInvariant`.
    #[must_use]
    pub fn check_authority_redaction_exact(&self) -> bool {
        if self.export_mode == ExportMode::AuthorityTechnical {
            self.export_fields
                .iter()
                .all(|f| !f.is_commercial_secret || f.is_redacted)
        } else {
            true
        }
    }

    #[must_use]
    pub fn all_invariants_hold(&self) -> bool {
        self.check_berth_safety_exact()
            && self.check_colreg_rule19_exact()
            && self.check_stcw_fatigue_exact()
            && self.check_authority_redaction_exact()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fixed_point_quantizer_rejects_nan_inf_and_preserves_exact_ratios() {
        assert_eq!(Millimeters::from_meters(4.25), Ok(Millimeters(4_250)));
        assert_eq!(CentiKnots::from_knots(28.50), Ok(CentiKnots(2_850)));
        assert_eq!(
            MilliNauticalMiles::from_nm(2.0),
            Ok(MilliNauticalMiles(2_000))
        );
        assert_eq!(TenthsOfHour::from_hours(11.0), Ok(TenthsOfHour(110)));
        assert_eq!(EuroCents::from_eur(1_450.00), Ok(EuroCents(145_000)));

        assert_eq!(
            Millimeters::from_meters(f64::NAN),
            Err(FixedPointQuantizationError::NonFiniteFloat)
        );
        assert_eq!(
            CentiKnots::from_knots(-0.1),
            Err(FixedPointQuantizationError::NegativeUnsignedQuantity)
        );
        assert_eq!(
            MilliNauticalMiles::from_nm(f64::INFINITY),
            Err(FixedPointQuantizationError::NonFiniteFloat)
        );
    }
}
