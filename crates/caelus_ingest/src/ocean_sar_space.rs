//! Ocean Physics (`CMEMS PHY_001_024` + `WAV_001_027` + `NOAA NDBC realtime2` buoy validation),
//! Tsunami & Port Evacuation (`USGS` -> `UNESCO NEAMTWS`), `Cospas-Sarsat MEOSAR 406 MHz` EPIRB
//! nearest rescue ship ranking, and Space Weather (`NOAA SWPC Kp-index` + `IBM/NASA` solar threshold).

use crate::mmap_ring::IngestPin;
use caelus_core::domain::haversine_distance_nm_km;
use caelus_core::hydromech::{
    compute_cmems_hydromech_voyage, CmemsPhy001024Cell, CmemsWav001027Cell, HydromechVoyageResult,
    NdbcBuoyObservation, VesselHydroParams,
};
use serde::{Deserialize, Serialize};

// ---------------------------------------------------------------------------
// 1) NOAA NDBC realtime2 Parser & CMEMS -> caelus_core::hydromech Bridge
// ---------------------------------------------------------------------------

/// Parses the latest valid observation line from a `NOAA NDBC realtime2/<station>.txt` table.
/// Columns: `#YY MM DD hh mm WDIR WSPD GST WVHT DPD APD MWD PRES ATMP WTMP ...`
pub fn parse_ndbc_realtime2_table(
    station_id: &str,
    raw_table: &str,
) -> Result<NdbcBuoyObservation, String> {
    for line in raw_table.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let cols: Vec<&str> = trimmed.split_whitespace().collect();
        if cols.len() < 15 {
            continue;
        }
        let parse_opt = |s: &str| -> Option<f64> {
            if s == "MM" || s == "N/A" {
                None
            } else {
                s.parse::<f64>().ok()
            }
        };
        let year = cols[0].parse::<i64>().unwrap_or(2026).max(1970);
        let month = cols[1].parse::<i64>().unwrap_or(1).clamp(1, 12);
        let day = cols[2].parse::<i64>().unwrap_or(1).clamp(1, 31);
        let hour = cols[3].parse::<i64>().unwrap_or(0).clamp(0, 23);
        let min = cols[4].parse::<i64>().unwrap_or(0).clamp(0, 59);
        // Approximate unix timestamp for deterministic telemetry ordering
        let approx_unix = (((year - 1970) * 365 + (month - 1) * 30 + (day - 1)) * 86_400
            + hour * 3600
            + min * 60)
            .max(0) as u64;

        let wind_dir_from_deg = parse_opt(cols[5]).unwrap_or(0.0);
        let wind_speed_ms = parse_opt(cols[6]).unwrap_or(0.0);
        let wave_height_m = parse_opt(cols[8]).ok_or_else(|| "missing WVHT".to_string())?;
        let dominant_period_s = parse_opt(cols[9]).unwrap_or(7.0);
        let sea_temp_c = parse_opt(cols[14]).unwrap_or(20.0);

        return Ok(NdbcBuoyObservation {
            station_id: station_id.to_string(),
            observed_unix_s: approx_unix,
            wind_dir_from_deg,
            wind_speed_ms,
            wave_height_m,
            dominant_period_s,
            sea_temp_c,
        });
    }
    Err(format!(
        "no valid NDBC realtime2 data row found for station {station_id}"
    ))
}

/// Combines CMEMS surface currents/waves with optional NDBC buoy verification into `caelus_core::hydromech`.
#[must_use]
pub fn evaluate_voyage_with_cmems_and_ndbc(
    distance_nm: f64,
    heading_deg: f64,
    stw_knots: f64,
    vessel: VesselHydroParams,
    phy: CmemsPhy001024Cell,
    wav: CmemsWav001027Cell,
    buoy: Option<&NdbcBuoyObservation>,
) -> HydromechVoyageResult {
    compute_cmems_hydromech_voyage(distance_nm, heading_deg, stw_knots, vessel, phy, wav, buoy)
}

// ---------------------------------------------------------------------------
// 2) USGS Subsea Quake -> UNESCO NEAMTWS Tsunami Alert & Port Evacuation
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum NeamtwsAlertLevel {
    Information,
    Advisory,
    Watch,
    PortEvacuationWarning,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TsunamiPortEvacuationAlert {
    pub quake_id: String,
    pub magnitude_mw: f64,
    pub depth_km: f64,
    pub distance_to_port_km: f64,
    pub estimated_wave_eta_min: f64,
    pub predicted_runup_m: f64,
    pub alert_level: NeamtwsAlertLevel,
    pub evacuate_berths: bool,
    pub message: String,
}

/// Evaluates a USGS submarine earthquake against UNESCO ICG/NEAMTWS Mediterranean/Atlantic criteria
/// for a target port coordinate.
#[must_use]
#[allow(clippy::too_many_arguments)]
pub fn evaluate_usgs_neamtws_tsunami(
    quake_id: &str,
    quake_lat_deg: f64,
    quake_lon_deg: f64,
    magnitude_mw: f64,
    depth_km: f64,
    port_name: &str,
    port_lat_deg: f64,
    port_lon_deg: f64,
) -> TsunamiPortEvacuationAlert {
    let (_, dist_km) =
        haversine_distance_nm_km(quake_lat_deg, quake_lon_deg, port_lat_deg, port_lon_deg);
    let shallow_ok = depth_km <= 100.0;
    // Deep-water + Aegean shelf mean tsunami phase speed ~ 280 km/h (~4.67 km/min)
    let estimated_wave_eta_min = (dist_km / 4.67).max(2.0);
    let attenuation = (220.0 / (dist_km + 60.0)).clamp(0.15, 1.4);
    let raw_runup = if shallow_ok && magnitude_mw >= 5.5 {
        0.18 * (10.0_f64.powf(0.55 * (magnitude_mw - 5.5)))
            * attenuation
            * (40.0 / (depth_km + 15.0)).clamp(0.4, 1.4)
    } else {
        0.0
    };
    let predicted_runup_m = raw_runup.clamp(0.0, 18.0);

    let alert_level = if !shallow_ok || magnitude_mw < 5.5 {
        NeamtwsAlertLevel::Information
    } else if magnitude_mw >= 7.0 && dist_km <= 850.0 {
        NeamtwsAlertLevel::PortEvacuationWarning
    } else if magnitude_mw >= 6.5 && dist_km <= 600.0 {
        NeamtwsAlertLevel::Watch
    } else {
        NeamtwsAlertLevel::Advisory
    };

    let evacuate_berths = alert_level == NeamtwsAlertLevel::PortEvacuationWarning
        || (alert_level == NeamtwsAlertLevel::Watch && predicted_runup_m >= 1.0);
    let message = if evacuate_berths {
        format!(
            "NEAMTWS UYARI: {port_name} rihtim tahliyesi / aciga cikis (M{magnitude_mw:.1}, ETA {estimated_wave_eta_min:.0} dk)"
        )
    } else {
        format!("NEAMTWS izleme: {port_name} M{magnitude_mw:.1} ({dist_km:.0} km)")
    };

    TsunamiPortEvacuationAlert {
        quake_id: quake_id.to_string(),
        magnitude_mw,
        depth_km,
        distance_to_port_km: dist_km,
        estimated_wave_eta_min,
        predicted_runup_m,
        alert_level,
        evacuate_berths,
        message,
    }
}

// ---------------------------------------------------------------------------
// 3) Cospas-Sarsat MEOSAR 406 MHz EPIRB -> Nearest SAR Rescue Vessel
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CospasSarsatEpirbAlert {
    pub beacon_15_hex: String,
    pub mmsi_distress: Option<u32>,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub meosar_location_error_km: f64,
    pub detected_unix_s: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SarRescueCandidate {
    pub vessel_code: String,
    pub vessel_label: String,
    pub distance_nm: f64,
    pub speed_knots: f64,
    pub intercept_eta_hours: f64,
}

/// Parses a Cospas-Sarsat MEOSAR 406 MHz beacon distress JSON notification.
pub fn parse_cospas_sarsat_epirb_json(raw: &str) -> Result<CospasSarsatEpirbAlert, String> {
    serde_json::from_str::<CospasSarsatEpirbAlert>(raw)
        .map_err(|e| format!("cospas-sarsat epirb parse: {e}"))
}

/// Ranks active AIS vessels by shortest intercept time (ETA) to a 406 MHz EPIRB distress fix.
#[must_use]
pub fn rank_nearest_sar_rescue_vessels(
    epirb: &CospasSarsatEpirbAlert,
    vessels: &[IngestPin],
    max_results: usize,
) -> Vec<SarRescueCandidate> {
    let mut ranked: Vec<SarRescueCandidate> = vessels
        .iter()
        .filter(|v| {
            let is_self_distress = epirb
                .mmsi_distress
                .is_some_and(|m| v.id == u64::from(m) || v.code.contains(&m.to_string()));
            !is_self_distress && v.alt_m <= 150.0
        })
        .map(|v| {
            let (dist_nm, _) =
                haversine_distance_nm_km(v.lat_deg, v.lon_deg, epirb.lat_deg, epirb.lon_deg);
            let effective_speed = v.speed_knots.max(8.0);
            SarRescueCandidate {
                vessel_code: v.code.clone(),
                vessel_label: v.label.clone(),
                distance_nm: dist_nm,
                speed_knots: effective_speed,
                intercept_eta_hours: dist_nm / effective_speed,
            }
        })
        .collect();

    ranked.sort_by(|a, b| a.intercept_eta_hours.total_cmp(&b.intercept_eta_hours));
    ranked.truncate(max_results);
    ranked
}

// ---------------------------------------------------------------------------
// 4) NOAA SWPC Kp-index + IBM/NASA Solar Weather -> GNSS/AIS Drift Risk
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum HfRadioBlackoutTier {
    R0Nominal,
    R1Minor,
    R2Moderate,
    R3StrongToExtreme,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SpaceWeatherGnssRisk {
    pub observed_utc: String,
    pub kp_index: f64,
    pub solar_flare_risk_prob: f64,
    pub gnss_drift_m: f64,
    pub ais_slot_loss_pct: f64,
    pub hf_blackout: HfRadioBlackoutTier,
    pub alert_active: bool,
}

/// Parses live NOAA SWPC `planetary_k_index_1m.json` / `noaa-planetary-k-index.json` array
/// and extracts the latest Kp index.
pub fn parse_noaa_swpc_latest_kp(raw_json: &str) -> Result<(String, f64), String> {
    let arr: Vec<serde_json::Value> =
        serde_json::from_str(raw_json).map_err(|e| format!("swpc json parse: {e}"))?;
    // Support either array of objects [{"time_tag": "...", "kp_index": 5}] or 2D table [["time_tag","Kp",...], [...]]
    for entry in arr.iter().rev() {
        if let Some(obj) = entry.as_object() {
            let kp = obj
                .get("kp_index")
                .or_else(|| obj.get("estimated_kp"))
                .and_then(|v| v.as_f64());
            if let Some(val) = kp {
                let ts = obj
                    .get("time_tag")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                return Ok((ts, val.clamp(0.0, 9.0)));
            }
        } else if let Some(row) = entry.as_array() {
            if row.len() >= 2 {
                if let Some(kp_val) = row[1]
                    .as_f64()
                    .or_else(|| row[1].as_str().and_then(|s| s.parse::<f64>().ok()))
                {
                    let ts = row[0].as_str().unwrap_or("").to_string();
                    return Ok((ts, kp_val.clamp(0.0, 9.0)));
                }
            }
        }
    }
    Err("no planetary Kp entry found in NOAA SWPC JSON".to_string())
}

/// Evaluates GNSS/AIS position drift & HF radio blackout risk combining NOAA SWPC Kp-index
/// and the IBM/NASA open-source solar flare/CME forecast probability.
#[must_use]
pub fn evaluate_space_weather_gnss_ais_risk(
    observed_utc: &str,
    kp_index: f64,
    ibm_nasa_flare_prob_0_1: f64,
) -> SpaceWeatherGnssRisk {
    let kp = kp_index.clamp(0.0, 9.0);
    let flare = ibm_nasa_flare_prob_0_1.clamp(0.0, 1.0);
    let storm_severity = ((kp - 3.5).max(0.0) / 5.5).max(flare * 0.9);
    let gnss_drift_m = 1.8 + storm_severity.powf(1.6) * 42.0 + kp * 0.8;
    let ais_slot_loss_pct = (storm_severity * 28.0 + flare * 8.0).clamp(0.0, 65.0);

    let hf_blackout = if kp >= 7.5 || flare >= 0.80 {
        HfRadioBlackoutTier::R3StrongToExtreme
    } else if kp >= 6.0 || flare >= 0.55 {
        HfRadioBlackoutTier::R2Moderate
    } else if kp >= 5.0 || flare >= 0.35 {
        HfRadioBlackoutTier::R1Minor
    } else {
        HfRadioBlackoutTier::R0Nominal
    };

    SpaceWeatherGnssRisk {
        observed_utc: observed_utc.to_string(),
        kp_index: kp,
        solar_flare_risk_prob: flare,
        gnss_drift_m,
        ais_slot_loss_pct,
        hf_blackout,
        alert_active: kp >= 5.0 || flare >= 0.45,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::feeds::FeedKind;

    #[test]
    fn ndbc_table_parses_and_drives_cmems_hydromech() {
        let sample = "\
#YY  MM DD hh mm WDIR WSPD GST  WVHT   DPD   APD MWD   PRES  ATMP  WTMP  DEWP  VIS  TIDE
#yr  mo dy hr mn degT m/s  m/s     m   sec   sec degT   hPa  degC  degC  degC   mi    ft
2026 11 15 04 30 315 12.4 15.8  2.60   8.0  5.9 320 1012.4 18.2  21.4  13.1   MM    MM
";
        let buoy = parse_ndbc_realtime2_table("41002", sample).expect("parse ndbc");
        assert!((buoy.wave_height_m - 2.60).abs() < 1e-6);

        let phy = CmemsPhy001024Cell {
            lat_deg: 37.8,
            lon_deg: 26.8,
            uo_east_ms: 0.65,
            vo_north_ms: 0.25,
            sst_celsius: 21.5,
        };
        let wav = CmemsWav001027Cell {
            hs_m: 2.9,
            tp_s: 8.2,
            mean_dir_from_deg: 315.0,
        };
        let hydro = evaluate_voyage_with_cmems_and_ndbc(
            38.0,
            95.0,
            13.5,
            VesselHydroParams::default(),
            phy,
            wav,
            Some(&buoy),
        );
        assert!(hydro.eta_hours > 2.0 && hydro.total_fuel_mt > 0.5);
        assert!(hydro.calibrated_hs_m < 2.9);
    }

    #[test]
    fn neamtws_tsunami_and_cospas_sarsat_nearest_ship_work() {
        let evac = evaluate_usgs_neamtws_tsunami(
            "us7000aegean",
            37.65,
            26.60,
            7.2,
            14.0,
            "Sigacik Limani",
            38.196,
            26.783,
        );
        assert_eq!(evac.alert_level, NeamtwsAlertLevel::PortEvacuationWarning);
        assert!(evac.evacuate_berths);
        assert!(evac.estimated_wave_eta_min < 25.0);

        let epirb = parse_cospas_sarsat_epirb_json(
            r#"{"beacon_15_hex":"3A4F109C2800001","mmsi_distress":271000999,"lat_deg":37.90,"lon_deg":26.65,"meosar_location_error_km":1.2,"detected_unix_s":1794701000}"#,
        )
        .expect("parse epirb");

        let pins = vec![
            IngestPin {
                id: 271000999,
                feed_kind: FeedKind::DigitrafficAis,
                code: "271000999".to_string(),
                label: "DISTRESS VESSEL".to_string(),
                lat_deg: 37.90,
                lon_deg: 26.65,
                alt_m: 0.0,
                speed_knots: 0.5,
                heading_deg: 0.0,
                value_metric: 0.0,
                source_name: "AIS".to_string(),
                epistemic_tag: "Observed".to_string(),
                observed_unix_s: 1794701000,
            },
            IngestPin {
                id: 271001111,
                feed_kind: FeedKind::DigitrafficAis,
                code: "271001111".to_string(),
                label: "TCSG SAHIL GUVENLIK".to_string(),
                lat_deg: 37.96,
                lon_deg: 26.72,
                alt_m: 0.0,
                speed_knots: 24.0,
                heading_deg: 210.0,
                value_metric: 0.0,
                source_name: "AIS".to_string(),
                epistemic_tag: "Observed".to_string(),
                observed_unix_s: 1794701000,
            },
            IngestPin {
                id: 240002222,
                feed_kind: FeedKind::DigitrafficAis,
                code: "240002222".to_string(),
                label: "M/V SLOW CARGO".to_string(),
                lat_deg: 37.50,
                lon_deg: 26.20,
                alt_m: 0.0,
                speed_knots: 10.0,
                heading_deg: 45.0,
                value_metric: 0.0,
                source_name: "AIS".to_string(),
                epistemic_tag: "Observed".to_string(),
                observed_unix_s: 1794701000,
            },
        ];

        let ranked = rank_nearest_sar_rescue_vessels(&epirb, &pins, 2);
        assert_eq!(ranked.len(), 2);
        assert_eq!(ranked[0].vessel_code, "271001111");
        assert!(ranked[0].intercept_eta_hours < ranked[1].intercept_eta_hours);
    }

    #[test]
    fn noaa_swpc_and_ibm_nasa_solar_risk_triggers_gnss_drift() {
        let swpc = r#"[
            {"time_tag":"2026-11-15T04:00:00Z","kp_index":3.3},
            {"time_tag":"2026-11-15T05:00:00Z","kp_index":6.7}
        ]"#;
        let (ts, kp) = parse_noaa_swpc_latest_kp(swpc).expect("swpc kp");
        assert_eq!(ts, "2026-11-15T05:00:00Z");
        assert!((kp - 6.7).abs() < 1e-6);

        let risk = evaluate_space_weather_gnss_ais_risk(&ts, kp, 0.72);
        assert!(risk.alert_active);
        assert!(risk.gnss_drift_m > 12.0);
        assert_eq!(risk.hf_blackout, HfRadioBlackoutTier::R2Moderate);
    }
}
