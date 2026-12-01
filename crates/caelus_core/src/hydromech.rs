//! Hydromechanics, ocean-current/wave kinematics, fuel consumption, and ETA solver.
//!
//! Consumes Copernicus Marine Service (`CMEMS GLOBAL_ANALYSISFORECAST_PHY_001_024` 0.083 deg
//! surface currents & `WAV_001_027` spectral waves) and validates wave forcing against
//! live NOAA NDBC `realtime2` moored buoy observations.
//!
//! Strictly `#![forbid(unsafe_code)]`, zero `.unwrap()` / `.expect()` / `panic!()`.

const MS_TO_KNOTS: f64 = 1.943_844_492_440_6;
const IMO_MGO_CO2_FACTOR: f64 = 3.206;

/// Single 0.083 deg (~9 km) grid sample from `CMEMS GLOBAL_ANALYSISFORECAST_PHY_001_024`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CmemsPhy001024Cell {
    pub lat_deg: f64,
    pub lon_deg: f64,
    /// Eastward sea water velocity `uo` in m/s (`+` East).
    pub uo_east_ms: f64,
    /// Northward sea water velocity `vo` in m/s (`+` North).
    pub vo_north_ms: f64,
    /// Sea water potential temperature `thetao` at surface in Celsius.
    pub sst_celsius: f64,
}

/// Single wave spectrum sample from `CMEMS GLOBAL_ANALYSISFORECAST_WAV_001_027`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CmemsWav001027Cell {
    /// Spectral significant wave height `VHM0` in meters.
    pub hs_m: f64,
    /// Wave spectral period at spectral peak `VTPK` in seconds.
    pub tp_s: f64,
    /// Mean wave direction `VMDR` in degrees (meteorological: direction waves come *from*).
    pub mean_dir_from_deg: f64,
}

/// Ground-truth moored buoy observation from NOAA NDBC `realtime2/<station>.txt`.
#[derive(Debug, Clone, PartialEq)]
pub struct NdbcBuoyObservation {
    pub station_id: String,
    pub observed_unix_s: u64,
    pub wind_dir_from_deg: f64,
    pub wind_speed_ms: f64,
    pub wave_height_m: f64,
    pub dominant_period_s: f64,
    pub sea_temp_c: f64,
}

/// Ground-truth bias check comparing CMEMS wave forecast against a NOAA NDBC buoy.
#[derive(Debug, Clone, PartialEq)]
pub struct NdbcGroundTruthValidation {
    pub station_id: String,
    pub forecast_hs_m: f64,
    pub observed_hs_m: f64,
    pub bias_m: f64,
    pub abs_error_m: f64,
    pub calibrated_hs_m: f64,
    pub assimilated_confidence: f64,
}

/// Vessel propulsion & hull baseline parameters for ETA/fuel optimization.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct VesselHydroParams {
    pub length_bp_m: f64,
    pub beam_m: f64,
    pub design_speed_kn: f64,
    pub design_fuel_mt_per_hr: f64,
}

impl Default for VesselHydroParams {
    fn default() -> Self {
        Self {
            length_bp_m: 96.0,
            beam_m: 16.5,
            design_speed_kn: 14.0,
            design_fuel_mt_per_hr: 0.42,
        }
    }
}

/// Hydrodynamic voyage performance output under CMEMS currents & waves.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct HydromechVoyageResult {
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

/// Validates CMEMS `WAV_001_027` significant wave height against an NDBC `realtime2` buoy
/// and computes a blended (assimilated) wave height for routing.
#[must_use]
pub fn validate_cmems_against_ndbc_buoy(
    wav: CmemsWav001027Cell,
    buoy: &NdbcBuoyObservation,
) -> NdbcGroundTruthValidation {
    let forecast = wav.hs_m.max(0.0);
    let observed = buoy.wave_height_m.max(0.0);
    let bias = forecast - observed;
    let abs_err = bias.abs();
    // Buoy observation takes 0.72 assimilation weight when healthy; decays gracefully on large mismatch.
    let weight_buoy = (0.72 / (1.0 + 0.15 * abs_err)).clamp(0.40, 0.80);
    let calibrated = observed * weight_buoy + forecast * (1.0 - weight_buoy);
    let confidence = (1.0 - (abs_err / (observed + 1.5)).min(0.65)).clamp(0.35, 0.99);

    NdbcGroundTruthValidation {
        station_id: buoy.station_id.clone(),
        forecast_hs_m: forecast,
        observed_hs_m: observed,
        bias_m: bias,
        abs_error_m: abs_err,
        calibrated_hs_m: calibrated,
        assimilated_confidence: confidence,
    }
}

/// Computes vessel SOG, ETA, and bunker/CO2 burn given distance, heading, ordered STW,
/// `CMEMS PHY_001_024` current vector, `CMEMS WAV_001_027` waves, and optional NDBC validation.
#[must_use]
pub fn compute_cmems_hydromech_voyage(
    distance_nm: f64,
    heading_deg: f64,
    ordered_stw_knots: f64,
    vessel: VesselHydroParams,
    phy: CmemsPhy001024Cell,
    wav: CmemsWav001027Cell,
    ndbc_buoy: Option<&NdbcBuoyObservation>,
) -> HydromechVoyageResult {
    let dist = distance_nm.max(0.0);
    let stw = ordered_stw_knots.clamp(1.0, 35.0);
    let hdg_rad = heading_deg.to_radians();

    // Unit vector along vessel true heading (x = East, y = North)
    let ship_east = hdg_rad.sin();
    let ship_north = hdg_rad.cos();

    // Project CMEMS current velocity (uo, vo) onto vessel heading
    let current_ms = phy.uo_east_ms * ship_east + phy.vo_north_ms * ship_north;
    let current_assist_knots = current_ms * MS_TO_KNOTS;

    // Optional NDBC ground-truth wave calibration
    let effective_hs_m = match ndbc_buoy {
        Some(obs) => validate_cmems_against_ndbc_buoy(wav, obs).calibrated_hs_m,
        None => wav.hs_m.max(0.0),
    };

    // Wave encounter factor: head waves (dir_from aligned with heading) impose full directional penalty,
    // beam/following waves impose gentler roll/yaw resistance.
    let rel_wave_rad = (wav.mean_dir_from_deg - heading_deg).to_radians();
    let directional_factor = 0.55 + 0.45 * rel_wave_rad.cos().max(-0.2);

    // Non-dimensional Kwon/Townsin wave speed loss scaling with Beaufort/Hs^1.5 and ship length
    let ship_len = vessel.length_bp_m.max(20.0);
    let period_factor = if wav.tp_s > 0.5 {
        (8.0 / wav.tp_s).clamp(0.65, 1.35)
    } else {
        1.0
    };
    let raw_wave_loss = 0.16
        * effective_hs_m.powf(1.45)
        * directional_factor
        * period_factor
        * (100.0 / ship_len).sqrt();
    let wave_speed_loss_knots = raw_wave_loss.clamp(0.0, stw * 0.65);

    let effective_stw = (stw - wave_speed_loss_knots).max(0.5);
    let sog_knots = (effective_stw + current_assist_knots).max(0.5);
    let eta_hours = dist / sog_knots;

    // Admiralty cubic propulsion power relation compensated for wave resistance overhead
    let speed_ratio = (stw / vessel.design_speed_kn.max(4.0)).clamp(0.25, 2.2);
    let sea_margin = 1.0 + 0.08 * effective_hs_m.powf(1.3) * directional_factor;
    let fuel_rate_mt_per_hr =
        vessel.design_fuel_mt_per_hr.max(0.02) * speed_ratio.powi(3) * sea_margin;
    let total_fuel_mt = fuel_rate_mt_per_hr * eta_hours;
    let co2_mt = total_fuel_mt * IMO_MGO_CO2_FACTOR;

    HydromechVoyageResult {
        distance_nm: dist,
        heading_deg,
        stw_knots: stw,
        current_assist_knots,
        wave_speed_loss_knots,
        sog_knots,
        eta_hours,
        fuel_rate_mt_per_hr,
        total_fuel_mt,
        co2_mt,
        calibrated_hs_m: effective_hs_m,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn following_current_accelerates_sog_and_cuts_fuel() {
        let vessel = VesselHydroParams::default();
        let wav = CmemsWav001027Cell {
            hs_m: 1.2,
            tp_s: 6.5,
            mean_dir_from_deg: 270.0,
        };
        let tail_cur = CmemsPhy001024Cell {
            lat_deg: 37.9,
            lon_deg: 26.8,
            uo_east_ms: 1.0,
            vo_north_ms: 0.0,
            sst_celsius: 21.5,
        };
        let head_cur = CmemsPhy001024Cell {
            uo_east_ms: -1.0,
            ..tail_cur
        };

        let with_tail =
            compute_cmems_hydromech_voyage(42.0, 90.0, 14.0, vessel, tail_cur, wav, None);
        let with_head =
            compute_cmems_hydromech_voyage(42.0, 90.0, 14.0, vessel, head_cur, wav, None);

        assert!(with_tail.sog_knots > with_head.sog_knots + 3.5);
        assert!(with_tail.eta_hours < with_head.eta_hours);
        assert!(with_tail.total_fuel_mt < with_head.total_fuel_mt);
    }

    #[test]
    fn ndbc_buoy_validation_blends_significant_wave_height() {
        let wav = CmemsWav001027Cell {
            hs_m: 3.1,
            tp_s: 9.0,
            mean_dir_from_deg: 0.0,
        };
        let buoy = NdbcBuoyObservation {
            station_id: "41002".to_string(),
            observed_unix_s: 1_760_000_000,
            wind_dir_from_deg: 10.0,
            wind_speed_ms: 14.2,
            wave_height_m: 2.5,
            dominant_period_s: 8.5,
            sea_temp_c: 22.0,
        };
        let val = validate_cmems_against_ndbc_buoy(wav, &buoy);
        assert!((val.bias_m - 0.6).abs() < 1e-6);
        assert!(val.calibrated_hs_m > buoy.wave_height_m && val.calibrated_hs_m < wav.hs_m);
        assert!(val.assimilated_confidence > 0.70);
    }
}
