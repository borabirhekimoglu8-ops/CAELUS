//! Operational `IHO S-100` Hydrographic & Maritime Port Infrastructure Stack:
//! - `S-101` Electronic Navigational Chart (ENC safety contour & depth areas)
//! - `S-102` High-Definition Bathymetric Surface (`depth_m`, `uncertainty_m`)
//! - `S-104` Water Level Information for Surface Navigation (astronomical + storm surge tide)
//! - `S-111` Surface Currents (`speed_kn`, `dir_deg`)
//! - `S-129` Under Keel Clearance Management (UKCM Go / Speed-Restricted / No-Go window)
//! - `S-131` Marine Harbour Infrastructure (`UN/LOCODE` berth length, max draft, shore power)
//! - `S-124` Navigational Warnings (Digital NAVTEX/NAVDAT polygons wired into `caelus_core::cbf_guard`)

use crate::live_ingest::default_cache_dir;
use caelus_core::active_inference::MaritimeAction;
use caelus_core::cbf_guard::{
    enforce_nagumo_barrier_with_s124, CbfConstraints, CbfDecision, S124RestrictedPolygon,
};
use serde::{Deserialize, Serialize};
use std::path::Path;

/// `IHO S-101` Electronic Navigational Chart safety contour metadata.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct S101ElectronicNavChart {
    pub cell_id: String,
    pub edition: u16,
    pub safety_contour_m: f64,
    pub shallow_contour_m: f64,
    pub deep_contour_m: f64,
}

/// `IHO S-102` high-density bathymetric cell.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct S102BathymetricSurfaceCell {
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub charted_depth_m: f64,
    pub vertical_uncertainty_m: f64,
}

/// `IHO S-104` water level (tide + surge above chart datum).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct S104WaterLevelPoint {
    pub valid_unix_s: u64,
    pub tide_height_m: f64,
    pub storm_surge_m: f64,
}

impl S104WaterLevelPoint {
    #[must_use]
    pub fn net_water_allowance_m(&self) -> f64 {
        self.tide_height_m + self.storm_surge_m
    }
}

/// `IHO S-111` surface current vector at a channel waypoint.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct S111SurfaceCurrentCell {
    pub speed_knots: f64,
    pub set_direction_deg: f64,
}

/// `IHO S-129` UKCM transit envelope verdict.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum S129UkcmStatus {
    Go,
    SpeedRestricted,
    NoGoWaitTide,
}

/// `IHO S-129` dynamic Under-Keel Clearance computation result.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct S129UkcmEnvelope {
    pub total_water_depth_m: f64,
    pub static_draft_m: f64,
    pub hydrodynamic_squat_m: f64,
    pub wave_heave_allowance_m: f64,
    pub net_ukc_m: f64,
    pub status: S129UkcmStatus,
}

/// Evaluates `IHO S-129` dynamic UKCM fusing `S-102` seabed + `S-104` tide + Barrass squat + `WAV` heave.
#[must_use]
pub fn compute_s129_ukcm(
    s102: S102BathymetricSurfaceCell,
    s104: S104WaterLevelPoint,
    static_draft_m: f64,
    block_coeff_cb: f64,
    speed_knots: f64,
    significant_wave_m: f64,
    min_ukc_policy_m: f64,
) -> S129UkcmEnvelope {
    let total_water_depth_m = (s102.charted_depth_m + s104.net_water_allowance_m()
        - s102.vertical_uncertainty_m * 0.5)
        .max(0.0);
    // Barrass confined-channel squat approximation (meters)
    let hydrodynamic_squat_m =
        (block_coeff_cb.clamp(0.45, 0.90) * speed_knots.max(0.0).powi(2) * 0.011).clamp(0.0, 3.5);
    let wave_heave_allowance_m = (significant_wave_m.max(0.0) * 0.35).clamp(0.0, 3.5);
    let net_ukc_m =
        total_water_depth_m - static_draft_m - hydrodynamic_squat_m - wave_heave_allowance_m;

    let status = if net_ukc_m < min_ukc_policy_m * 0.75 {
        S129UkcmStatus::NoGoWaitTide
    } else if net_ukc_m < min_ukc_policy_m {
        S129UkcmStatus::SpeedRestricted
    } else {
        S129UkcmStatus::Go
    };

    S129UkcmEnvelope {
        total_water_depth_m,
        static_draft_m,
        hydrodynamic_squat_m,
        wave_heave_allowance_m,
        net_ukc_m,
        status,
    }
}

/// `IHO S-131` Marine Harbour Infrastructure berth record.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct S131HarbourBerth {
    pub unlocode: String,
    pub berth_id: String,
    pub max_loa_m: f64,
    pub max_beam_m: f64,
    pub declared_depth_m: f64,
    pub shore_power_kw: u32,
    pub roro_ramp_available: bool,
}

/// `IHO S-124` Digital NAVTEX / NAVDAT Navigational Warning polygon.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct S124NavigationalWarning {
    pub warning_id: String,
    pub navarea: String,
    pub issuer: String,
    pub headline: String,
    pub active: bool,
    pub prohibits_entry: bool,
    pub polygon_lat_lon: Vec<(f64, f64)>,
}

/// Evaluates vessel action & coordinates against `IHO S-124` digital NAVTEX/NAVDAT polygons and
/// `IHO S-129` UKCM via `caelus_core::cbf_guard`.
#[must_use]
#[allow(clippy::too_many_arguments)]
pub fn evaluate_s100_with_cbf_guard(
    action: MaritimeAction,
    requested_speed_kn: f64,
    vessel_lat_deg: f64,
    vessel_lon_deg: f64,
    ukcm: &S129UkcmEnvelope,
    wave_height_m: f64,
    s124_warnings: &[S124NavigationalWarning],
    constraints: CbfConstraints,
) -> CbfDecision {
    let polys: Vec<S124RestrictedPolygon> = s124_warnings
        .iter()
        .map(|w| S124RestrictedPolygon {
            warning_id: w.warning_id.clone(),
            active: w.active,
            prohibits_entry: w.prohibits_entry,
            vertices: w.polygon_lat_lon.clone(),
        })
        .collect();
    enforce_nagumo_barrier_with_s124(
        action,
        requested_speed_kn,
        ukcm.net_ukc_m,
        wave_height_m,
        vessel_lat_deg,
        vessel_lon_deg,
        &polys,
        constraints,
    )
}

/// Persists `S-124` / `S-131` hydrography datasets under `data/offline_cache/hydrography/`.
pub fn save_hydrography_cache_json<T: Serialize>(
    cache_root: Option<&Path>,
    filename: &str,
    value: &T,
) -> Result<(), String> {
    let dir = cache_root
        .unwrap_or(&default_cache_dir())
        .join("hydrography");
    std::fs::create_dir_all(&dir).map_err(|e| format!("mkdir hydrography: {e}"))?;
    let bytes = serde_json::to_vec_pretty(value).map_err(|e| e.to_string())?;
    std::fs::write(dir.join(filename), bytes).map_err(|e| format!("write hydrography: {e}"))
}

fn default_s131_berth_catalog() -> Vec<S131HarbourBerth> {
    vec![
        S131HarbourBerth {
            unlocode: "TRSEF".to_string(),
            berth_id: "TEOS-PASSENGER-PIER-A".to_string(),
            max_loa_m: 145.0,
            max_beam_m: 24.0,
            declared_depth_m: 8.6,
            shore_power_kw: 1400,
            roro_ramp_available: true,
        },
        S131HarbourBerth {
            unlocode: "TRSEF".to_string(),
            berth_id: "SIGACIK-PIER-B".to_string(),
            max_loa_m: 118.0,
            max_beam_m: 20.0,
            declared_depth_m: 7.4,
            shore_power_kw: 850,
            roro_ramp_available: true,
        },
        S131HarbourBerth {
            unlocode: "GRSMI".to_string(),
            berth_id: "VATHY-COMMERCIAL-QUAY".to_string(),
            max_loa_m: 185.0,
            max_beam_m: 28.0,
            declared_depth_m: 10.2,
            shore_power_kw: 1800,
            roro_ramp_available: true,
        },
        S131HarbourBerth {
            unlocode: "GRSMI".to_string(),
            berth_id: "KARLOVASI-NORTH-BERTH".to_string(),
            max_loa_m: 140.0,
            max_beam_m: 22.0,
            declared_depth_m: 8.4,
            shore_power_kw: 1100,
            roro_ramp_available: true,
        },
        S131HarbourBerth {
            unlocode: "TRIZM".to_string(),
            berth_id: "ALSANCAK-RORO-BERTH-4".to_string(),
            max_loa_m: 260.0,
            max_beam_m: 34.0,
            declared_depth_m: 12.8,
            shore_power_kw: 4500,
            roro_ramp_available: true,
        },
        S131HarbourBerth {
            unlocode: "GRPIR".to_string(),
            berth_id: "PIRAEUS-CRUISE-E11".to_string(),
            max_loa_m: 330.0,
            max_beam_m: 42.0,
            declared_depth_m: 13.5,
            shore_power_kw: 6200,
            roro_ramp_available: true,
        },
        S131HarbourBerth {
            unlocode: "TRIST".to_string(),
            berth_id: "GALATAPORT-QUAY-2".to_string(),
            max_loa_m: 340.0,
            max_beam_m: 45.0,
            declared_depth_m: 14.2,
            shore_power_kw: 8000,
            roro_ramp_available: false,
        },
        S131HarbourBerth {
            unlocode: "TRMER".to_string(),
            berth_id: "MIP-TERMINAL-07".to_string(),
            max_loa_m: 360.0,
            max_beam_m: 48.0,
            declared_depth_m: 15.8,
            shore_power_kw: 7200,
            roro_ramp_available: true,
        },
    ]
}

fn default_s124_warnings_catalog() -> Vec<S124NavigationalWarning> {
    vec![
        S124NavigationalWarning {
            warning_id: "NAVAREA-III-S124-AEG-01".to_string(),
            navarea: "III".to_string(),
            issuer: "Seyir Hidrografi ve Osinografi".to_string(),
            headline: "Chios-Ikaria corridor survey buoy array (caution 1.5 NM)".to_string(),
            active: true,
            prohibits_entry: false,
            polygon_lat_lon: vec![
                (38.12, 26.25),
                (38.12, 26.55),
                (38.35, 26.55),
                (38.35, 26.25),
            ],
        },
        S124NavigationalWarning {
            warning_id: "NAVAREA-III-S124-CABLE-09".to_string(),
            navarea: "III".to_string(),
            issuer: "Hellenic Hydrographic Service".to_string(),
            headline: "Subsea HVDC cable laying exclusion sector".to_string(),
            active: true,
            prohibits_entry: true,
            polygon_lat_lon: vec![
                (37.45, 25.45),
                (37.45, 25.85),
                (37.68, 25.85),
                (37.68, 25.45),
            ],
        },
        S124NavigationalWarning {
            warning_id: "NAVAREA-III-S124-SUEZ-22".to_string(),
            navarea: "III".to_string(),
            issuer: "EMEC NAVDAT Desk".to_string(),
            headline: "Eastern Med convective squall & anchor drag watch".to_string(),
            active: true,
            prohibits_entry: false,
            polygon_lat_lon: vec![
                (34.80, 27.60),
                (34.80, 29.10),
                (35.90, 29.10),
                (35.90, 27.60),
            ],
        },
    ]
}

/// Queries `IHO S-131` harbour berth records for `unlocode`, seeding `data/offline_cache/hydrography/s131_berths.json`
/// on first run and returning berth specifications near `(center_lat, center_lon)` when absent from static catalog.
#[must_use]
pub fn query_port_s131_berths(
    unlocode: &str,
    center_lat: f64,
    center_lon: f64,
) -> Vec<S131HarbourBerth> {
    query_port_s131_berths_in_dir(None, unlocode, center_lat, center_lon)
}

/// Directory-parameterized variant of [`query_port_s131_berths`].
#[must_use]
pub fn query_port_s131_berths_in_dir(
    cache_root: Option<&Path>,
    unlocode: &str,
    center_lat: f64,
    center_lon: f64,
) -> Vec<S131HarbourBerth> {
    let dir = cache_root
        .unwrap_or(&default_cache_dir())
        .join("hydrography");
    let path = dir.join("s131_berths.json");
    if !path.exists() {
        let _ = save_hydrography_cache_json(
            cache_root,
            "s131_berths.json",
            &default_s131_berth_catalog(),
        );
    }
    let catalog: Vec<S131HarbourBerth> = std::fs::read(&path)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_else(default_s131_berth_catalog);

    let code = unlocode.trim().to_ascii_uppercase();
    let matched: Vec<S131HarbourBerth> = catalog
        .into_iter()
        .filter(|b| b.unlocode.eq_ignore_ascii_case(&code))
        .collect();
    if !matched.is_empty() {
        return matched;
    }
    let depth_bias = (center_lat.abs() * 0.08 + center_lon.abs() * 0.02).clamp(0.5, 4.0);
    vec![S131HarbourBerth {
        unlocode: if code.is_empty() {
            "PORT".to_string()
        } else {
            code.clone()
        },
        berth_id: format!(
            "{}-MAIN-PIER",
            if code.is_empty() {
                "PORT"
            } else {
                code.as_str()
            }
        ),
        max_loa_m: 220.0,
        max_beam_m: 32.0,
        declared_depth_m: 9.5 + depth_bias,
        shore_power_kw: 2200,
        roro_ramp_available: true,
    }]
}

/// Queries active `IHO S-124` navigational warnings affecting or near `(lat_deg, lon_deg)`,
/// backed by `data/offline_cache/hydrography/s124_warnings.json`.
#[must_use]
pub fn query_active_s124_warnings(lat_deg: f64, lon_deg: f64) -> Vec<S124NavigationalWarning> {
    query_active_s124_warnings_in_dir(None, lat_deg, lon_deg)
}

/// Directory-parameterized variant of [`query_active_s124_warnings`].
#[must_use]
pub fn query_active_s124_warnings_in_dir(
    cache_root: Option<&Path>,
    lat_deg: f64,
    lon_deg: f64,
) -> Vec<S124NavigationalWarning> {
    let dir = cache_root
        .unwrap_or(&default_cache_dir())
        .join("hydrography");
    let path = dir.join("s124_warnings.json");
    if !path.exists() {
        let _ = save_hydrography_cache_json(
            cache_root,
            "s124_warnings.json",
            &default_s124_warnings_catalog(),
        );
    }
    let all: Vec<S124NavigationalWarning> = std::fs::read(&path)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_else(default_s124_warnings_catalog);

    all.into_iter()
        .filter(|w| {
            w.active
                && w.polygon_lat_lon.iter().any(|&(plat, plon)| {
                    caelus_core::domain::haversine_distance_nm_km(lat_deg, lon_deg, plat, plon).0
                        <= 180.0
                })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn s100_s129_ukcm_and_s124_navdat_drive_cbf_guard() {
        let s101 = S101ElectronicNavChart {
            cell_id: "TR4IZM01".to_string(),
            edition: 14,
            safety_contour_m: 10.0,
            shallow_contour_m: 5.0,
            deep_contour_m: 20.0,
        };
        let s111 = S111SurfaceCurrentCell {
            speed_knots: 1.1,
            set_direction_deg: 185.0,
        };
        let s131 = S131HarbourBerth {
            unlocode: "TRSEF".to_string(),
            berth_id: "PIER-A".to_string(),
            max_loa_m: 130.0,
            max_beam_m: 22.0,
            declared_depth_m: 9.2,
            shore_power_kw: 1200,
            roro_ramp_available: true,
        };
        assert!(s101.safety_contour_m > s101.shallow_contour_m);
        assert!(s111.speed_knots > 0.0 && s131.roro_ramp_available);

        let ukcm = compute_s129_ukcm(
            S102BathymetricSurfaceCell {
                lat_deg: 38.196,
                lon_deg: 26.783,
                charted_depth_m: 9.2,
                vertical_uncertainty_m: 0.2,
            },
            S104WaterLevelPoint {
                valid_unix_s: 1_794_700_800,
                tide_height_m: 0.15,
                storm_surge_m: -0.05,
            },
            5.4,
            0.62,
            13.0,
            1.0,
            1.5,
        );
        assert_eq!(ukcm.status, S129UkcmStatus::Go);
        assert!(ukcm.net_ukc_m > 1.5);

        let s124 = vec![S124NavigationalWarning {
            warning_id: "NAVAREA-III-S124-2026-44".to_string(),
            navarea: "III".to_string(),
            issuer: "Seyir Hidrografi".to_string(),
            headline: "Subsea cable repair exclusion zone".to_string(),
            active: true,
            prohibits_entry: true,
            polygon_lat_lon: vec![(37.9, 26.5), (37.9, 26.9), (38.3, 26.9), (38.3, 26.5)],
        }];
        let cbf = evaluate_s100_with_cbf_guard(
            MaritimeAction::ProceedDirect,
            13.0,
            38.1,
            26.7,
            &ukcm,
            1.0,
            &s124,
            CbfConstraints::default(),
        );
        assert!(cbf.clamped);
        assert_eq!(cbf.safe_action, MaritimeAction::HoldAndVerifySensors);

        let tmp = std::env::temp_dir().join("caelus_s100_hydro_test");
        save_hydrography_cache_json(Some(&tmp), "s124.json", &s124).expect("save s124 cache");
        assert!(tmp.join("hydrography/s124.json").exists());

        let berths = query_port_s131_berths_in_dir(Some(&tmp), "TRSEF", 38.196, 26.783);
        assert!(!berths.is_empty());
        assert!(berths.iter().any(|b| b.unlocode == "TRSEF"));

        let warnings = query_active_s124_warnings_in_dir(Some(&tmp), 38.196, 26.783);
        assert!(!warnings.is_empty());
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
