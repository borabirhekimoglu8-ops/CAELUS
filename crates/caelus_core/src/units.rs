//! Canonical Maritime Unit Normalization & Effective-Date Windows (Item 10, 12, 31, 40).
//!
//! Enforces `contracts/ipc_arrow_contract.json` canonical units across CAELUS OS:
//! - Speed: `knots_f32`
//! - Distance: `nautical_miles_f64`
//! - Depth / Draft / Elevation: `meters_f32`
//! - Timestamp: `utc_epoch_ms_i64`
//! - Spatial Index: `h3_uint64`
//! - Entity Identity: deterministic `caelus_uid` (`UUID` v5 over canonical namespace)

use chrono::DateTime;
use h3o::{CellIndex, LatLng, Resolution};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

pub const METERS_PER_NAUTICAL_MILE: f64 = 1_852.0;
pub const MPS_TO_KNOTS: f64 = 1.943_844_492_440_604_8;
pub const KMH_TO_KNOTS: f64 = 0.539_956_803_455_723_5;
pub const FEET_TO_METERS: f64 = 0.304_8;
pub const FATHOMS_TO_METERS: f64 = 1.828_8;
pub const MAX_PLAUSIBLE_SOG_KNOTS: f32 = 65.0;

/// Fixed UUIDv5 namespace for deterministic `caelus_uid` binding across DuckDB & Kuzu (Item 31).
pub const CAELUS_ENTITY_NAMESPACE: Uuid = Uuid::from_bytes([
    0xca, 0xe1, 0x05, 0x4d, 0xa2, 0x17, 0x4e, 0x8b, 0x9c, 0x11, 0x20, 0x26, 0xc0, 0xde, 0x00, 0x01,
]);

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum UnitError {
    NonFinite(&'static str),
    OutOfBounds(&'static str),
    InvalidTimestamp,
    InvalidCoordinate,
    InvalidImo(u32),
}

impl std::fmt::Display for UnitError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NonFinite(field) => write!(f, "non-finite numeric value in {field}"),
            Self::OutOfBounds(field) => write!(f, "out-of-bounds value in {field}"),
            Self::InvalidTimestamp => write!(f, "invalid UTC timestamp"),
            Self::InvalidCoordinate => write!(f, "invalid WGS84 coordinate"),
            Self::InvalidImo(imo) => write!(f, "invalid 7-digit IMO check digit: {imo}"),
        }
    }
}

impl std::error::Error for UnitError {}

/// Derives a deterministic `caelus_uid` UUIDv5 shared identically between DuckDB and Kuzu (Item 31).
#[must_use]
pub fn canonical_caelus_uid(domain: &str, natural_key: &str) -> Uuid {
    let composite = format!(
        "caelus:{}:{}",
        domain.trim().to_ascii_lowercase(),
        natural_key.trim().to_ascii_uppercase()
    );
    Uuid::new_v5(&CAELUS_ENTITY_NAMESPACE, composite.as_bytes())
}

/// Validates official 7-digit IMO check digit (`sum(d_i * (8 - i)) mod 10 == d_7`).
pub const fn validate_imo_number(imo: u32) -> Result<u32, UnitError> {
    if imo < 1_000_000 || imo > 9_999_999 {
        return Err(UnitError::InvalidImo(imo));
    }
    let d1 = (imo / 1_000_000) % 10;
    let d2 = (imo / 100_000) % 10;
    let d3 = (imo / 10_000) % 10;
    let d4 = (imo / 1_000) % 10;
    let d5 = (imo / 100) % 10;
    let d6 = (imo / 10) % 10;
    let d7 = imo % 10;
    let weighted = d1 * 7 + d2 * 6 + d3 * 5 + d4 * 4 + d5 * 3 + d6 * 2;
    if weighted % 10 == d7 {
        Ok(imo)
    } else {
        Err(UnitError::InvalidImo(imo))
    }
}

pub fn mps_to_knots_f32(mps: f64) -> Result<f32, UnitError> {
    if !mps.is_finite() {
        return Err(UnitError::NonFinite("mps"));
    }
    if mps < 0.0 {
        return Err(UnitError::OutOfBounds("mps_negative"));
    }
    let kn = (mps * MPS_TO_KNOTS) as f32;
    validate_sog_knots(kn)
}

pub fn kmh_to_knots_f32(kmh: f64) -> Result<f32, UnitError> {
    if !kmh.is_finite() {
        return Err(UnitError::NonFinite("kmh"));
    }
    if kmh < 0.0 {
        return Err(UnitError::OutOfBounds("kmh_negative"));
    }
    let kn = (kmh * KMH_TO_KNOTS) as f32;
    validate_sog_knots(kn)
}

pub fn validate_sog_knots(sog_kn: f32) -> Result<f32, UnitError> {
    if !sog_kn.is_finite() {
        return Err(UnitError::NonFinite("sog_kn"));
    }
    if !(0.0..=MAX_PLAUSIBLE_SOG_KNOTS).contains(&sog_kn) {
        return Err(UnitError::OutOfBounds("impossible_sog_kn"));
    }
    Ok(sog_kn)
}

pub fn meters_to_nm_f64(meters: f64) -> Result<f64, UnitError> {
    if !meters.is_finite() {
        return Err(UnitError::NonFinite("meters"));
    }
    if meters < 0.0 {
        return Err(UnitError::OutOfBounds("distance_negative"));
    }
    Ok(meters / METERS_PER_NAUTICAL_MILE)
}

pub fn km_to_nm_f64(km: f64) -> Result<f64, UnitError> {
    meters_to_nm_f64(km * 1_000.0)
}

pub fn feet_to_meters_f32(feet: f64) -> Result<f32, UnitError> {
    if !feet.is_finite() {
        return Err(UnitError::NonFinite("feet"));
    }
    Ok((feet * FEET_TO_METERS) as f32)
}

pub fn fathoms_to_meters_f32(fathoms: f64) -> Result<f32, UnitError> {
    if !fathoms.is_finite() {
        return Err(UnitError::NonFinite("fathoms"));
    }
    Ok((fathoms * FATHOMS_TO_METERS) as f32)
}

pub fn millimeters_to_meters_f32(mm: u32) -> f32 {
    (mm as f64 / 1_000.0) as f32
}

pub fn unix_seconds_to_epoch_ms(secs: i64) -> Result<i64, UnitError> {
    secs.checked_mul(1_000).ok_or(UnitError::InvalidTimestamp)
}

pub fn rfc3339_to_epoch_ms(raw: &str) -> Result<i64, UnitError> {
    let parsed =
        DateTime::parse_from_rfc3339(raw.trim()).map_err(|_| UnitError::InvalidTimestamp)?;
    Ok(parsed.timestamp_millis())
}

/// Computes canonical H3 `uint64` spatial index at requested resolution (`Res6`, `Res7`, `Res9`).
pub fn lat_lon_to_h3_u64(
    lat_deg: f64,
    lon_deg: f64,
    resolution: Resolution,
) -> Result<u64, UnitError> {
    if !lat_deg.is_finite()
        || !lon_deg.is_finite()
        || !(-90.0..=90.0).contains(&lat_deg)
        || !(-180.0..=180.0).contains(&lon_deg)
    {
        return Err(UnitError::InvalidCoordinate);
    }
    let ll = LatLng::new(lat_deg, lon_deg).map_err(|_| UnitError::InvalidCoordinate)?;
    let cell: CellIndex = ll.to_cell(resolution);
    Ok(u64::from(cell))
}

/// Truncates UTC epoch milliseconds to canonical hourly weather bucket (`hour_bucket_ms`).
#[must_use]
pub const fn to_hour_bucket_ms(epoch_ms: i64) -> i64 {
    const HOUR_MS: i64 = 3_600_000;
    epoch_ms.div_euclid(HOUR_MS) * HOUR_MS
}

/// Bi-temporal / SCD Type 2 effective-date interval `[effective_from_ms, effective_to_ms)` (Item 12 & 49).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EffectiveWindow {
    pub effective_from_ms: i64,
    pub effective_to_ms: Option<i64>,
}

impl EffectiveWindow {
    #[must_use]
    pub const fn is_active_at(self, query_epoch_ms: i64) -> bool {
        if query_epoch_ms < self.effective_from_ms {
            return false;
        }
        match self.effective_to_ms {
            Some(end_ms) => query_epoch_ms < end_ms,
            None => true,
        }
    }
}

/// Deterministic tie-breaking sort key for canonical query ordering (Item 10).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct CanonicalTieBreaker {
    pub priority_rank: u8,
    pub valid_time_desc: std::cmp::Reverse<i64>,
    pub system_time_desc: std::cmp::Reverse<i64>,
    pub entity_uid_bytes: [u8; 16],
}

impl CanonicalTieBreaker {
    #[must_use]
    pub const fn new(
        source_priority: u8,
        valid_time_ms: i64,
        system_time_ms: i64,
        caelus_uid: Uuid,
    ) -> Self {
        Self {
            priority_rank: source_priority,
            valid_time_desc: std::cmp::Reverse(valid_time_ms),
            system_time_desc: std::cmp::Reverse(system_time_ms),
            entity_uid_bytes: *caelus_uid.as_bytes(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn canonical_units_h3_and_effective_window_behave_deterministically() -> Result<(), UnitError> {
        let uid1 = canonical_caelus_uid("vessel", "IMO:9552070");
        let uid2 = canonical_caelus_uid("VESSEL", "imo:9552070");
        assert_eq!(uid1, uid2);

        assert_eq!(validate_imo_number(9552070)?, 9552070);
        assert!(validate_imo_number(9552071).is_err());

        let kn = mps_to_knots_f32(10.0)?;
        assert!((kn - 19.438444).abs() < 1e-3);
        assert!(validate_sog_knots(82.0).is_err());

        let h3_r9 = lat_lon_to_h3_u64(38.423, 27.142, Resolution::Nine)?;
        assert_ne!(h3_r9, 0);

        let win = EffectiveWindow {
            effective_from_ms: 1_700_000_000_000,
            effective_to_ms: Some(1_800_000_000_000),
        };
        assert!(win.is_active_at(1_750_000_000_000));
        assert!(!win.is_active_at(1_699_999_999_999));
        assert!(!win.is_active_at(1_800_000_000_000));
        Ok(())
    }
}
