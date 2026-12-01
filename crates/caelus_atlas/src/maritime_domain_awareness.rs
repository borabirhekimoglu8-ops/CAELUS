//! Maritime Domain Awareness (MDA) Layers:
//! - Sept 2026 `JWC JWLA-035` Listed War Risk Areas (Full Black Sea, Red Sea, Gulf of Aden)
//! - `NATO Shipping Centre` Eastern Med / Black Sea / Baltic GNSS jamming & spoofing zones
//! - `Global Fishing Watch` & `AI2 Skylight` SAR/Optical vs. AIS dark vessel detection
//! - `EU Shadow Fleet` behavioral risk rules (dark STS rendezvous + flag-hopping + non-IG P&I)
//! - `Helsing Lura / SG-1 Fathom` inspired subsea fiber-optic cable & gas pipeline anomaly alerts

use caelus_core::domain::haversine_distance_nm_km;
use serde::{Deserialize, Serialize};
use std::path::Path;

// ---------------------------------------------------------------------------
// 1) JWC JWLA-035 War Risk Areas & NATO GNSS Jamming Polygons
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum MaritimeThreatZoneKind {
    JwcJwla035WarRisk,
    NatoGnssJammingSpoofing,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MaritimeThreatZone {
    pub zone_id: String,
    pub label: String,
    pub kind: MaritimeThreatZoneKind,
    /// Bounding polygon `(lat_deg, lon_deg)` vertices in order.
    pub polygon: Vec<(f64, f64)>,
    pub effective_date: String,
}

#[must_use]
pub fn built_in_2026_threat_zones() -> Vec<MaritimeThreatZone> {
    vec![
        MaritimeThreatZone {
            zone_id: "JWLA-035-BLACK-SEA".to_string(),
            label: "JWC JWLA-035 Full Black Sea & Sea of Azov War Risk Area".to_string(),
            kind: MaritimeThreatZoneKind::JwcJwla035WarRisk,
            polygon: vec![
                (41.10, 27.60),
                (41.10, 41.80),
                (47.20, 41.80),
                (47.20, 27.60),
            ],
            effective_date: "2026-09-01".to_string(),
        },
        MaritimeThreatZone {
            zone_id: "JWLA-035-RED-SEA-BAB".to_string(),
            label: "JWC JWLA-035 Southern Red Sea & Bab-el-Mandeb".to_string(),
            kind: MaritimeThreatZoneKind::JwcJwla035WarRisk,
            polygon: vec![
                (11.80, 42.30),
                (11.80, 45.20),
                (18.50, 45.20),
                (18.50, 39.20),
            ],
            effective_date: "2026-09-01".to_string(),
        },
        MaritimeThreatZone {
            zone_id: "NATO-NSC-EMED-GNSS".to_string(),
            label: "NATO Shipping Centre Levantine/E.Med GNSS Interference".to_string(),
            kind: MaritimeThreatZoneKind::NatoGnssJammingSpoofing,
            polygon: vec![
                (33.20, 32.00),
                (33.20, 36.20),
                (36.80, 36.20),
                (36.80, 32.00),
            ],
            effective_date: "2026-09-15".to_string(),
        },
        MaritimeThreatZone {
            zone_id: "NATO-NSC-BLACKSEA-GNSS".to_string(),
            label: "NATO Shipping Centre Western Black Sea GNSS Spoofing".to_string(),
            kind: MaritimeThreatZoneKind::NatoGnssJammingSpoofing,
            polygon: vec![
                (42.00, 27.80),
                (42.00, 34.50),
                (46.20, 34.50),
                (46.20, 27.80),
            ],
            effective_date: "2026-09-15".to_string(),
        },
    ]
}

/// Ray-casting point-in-polygon check.
#[must_use]
pub fn point_in_threat_polygon(lat_deg: f64, lon_deg: f64, poly: &[(f64, f64)]) -> bool {
    if poly.len() < 3 {
        return false;
    }
    let mut inside = false;
    let mut j = poly.len() - 1;
    for i in 0..poly.len() {
        let (yi, xi) = poly[i];
        let (yj, xj) = poly[j];
        let crosses = (yi > lat_deg) != (yj > lat_deg);
        if crosses {
            let x_inter = (xj - xi) * (lat_deg - yi) / ((yj - yi) + 1e-12) + xi;
            if lon_deg < x_inter {
                inside = !inside;
            }
        }
        j = i;
    }
    inside
}

/// Returns all matching `JWLA-035` or `NATO GNSS` threat zones containing `(lat, lon)`.
#[must_use]
pub fn matching_threat_zones(
    lat_deg: f64,
    lon_deg: f64,
    zones: &[MaritimeThreatZone],
) -> Vec<&MaritimeThreatZone> {
    zones
        .iter()
        .filter(|z| point_in_threat_polygon(lat_deg, lon_deg, &z.polygon))
        .collect()
}

// ---------------------------------------------------------------------------
// 2) Global Fishing Watch & AI2 Skylight SAR/Optical vs. AIS Dark Vessels
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SarSatelliteDetection {
    pub detection_id: String,
    pub provider: String, // e.g. "GFW-Sentinel1-SAR" or "AI2-Skylight-EO"
    pub observed_unix_s: u64,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub estimated_length_m: f64,
    pub confidence: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AisBroadcastPoint {
    pub mmsi: u32,
    pub observed_unix_s: u64,
    pub lat_deg: f64,
    pub lon_deg: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DarkVesselAlert {
    pub detection_id: String,
    pub provider: String,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub estimated_length_m: f64,
    pub nearest_ais_distance_nm: f64,
    pub confidence: f64,
}

/// Identifies unmatched SAR/optical vessels with no AIS broadcast within `max_match_radius_nm` and time window.
#[must_use]
pub fn detect_dark_vessel_sar_ais_mismatch(
    detections: &[SarSatelliteDetection],
    ais_points: &[AisBroadcastPoint],
    max_match_radius_nm: f64,
    max_time_skew_s: u64,
) -> Vec<DarkVesselAlert> {
    let mut alerts = Vec::new();
    for det in detections {
        if det.confidence < 0.55 || det.estimated_length_m < 18.0 {
            continue;
        }
        let mut best_nm = f64::MAX;
        for ais in ais_points {
            let dt = det.observed_unix_s.abs_diff(ais.observed_unix_s);
            if dt <= max_time_skew_s {
                let (d_nm, _) =
                    haversine_distance_nm_km(det.lat_deg, det.lon_deg, ais.lat_deg, ais.lon_deg);
                if d_nm < best_nm {
                    best_nm = d_nm;
                }
            }
        }
        if best_nm > max_match_radius_nm {
            alerts.push(DarkVesselAlert {
                detection_id: det.detection_id.clone(),
                provider: det.provider.clone(),
                lat_deg: det.lat_deg,
                lon_deg: det.lon_deg,
                estimated_length_m: det.estimated_length_m,
                nearest_ais_distance_nm: if best_nm == f64::MAX { 999.9 } else { best_nm },
                confidence: det.confidence,
            });
        }
    }
    alerts
}

// ---------------------------------------------------------------------------
// 3) EU Shadow Fleet Behavioral Rule (Dark STS + Flag-Hopping + P&I Gap)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ShadowFleetObservation {
    pub imo: u32,
    pub vessel_name: String,
    pub vessel_age_years: u16,
    pub flag_changes_24m: u8,
    pub dark_sts_rendezvous_count: u8,
    pub ig_pi_verified: bool,
    pub ais_spoofing_jumps: u8,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ShadowFleetVerdict {
    pub imo: u32,
    pub risk_score_0_100: u8,
    pub eu_shadow_fleet_flagged: bool,
    pub reasons: Vec<String>,
}

/// Applies EU Shadow Fleet behavioral criteria (dark STS + flag-hopping + insurer opacity + age).
#[must_use]
pub fn evaluate_shadow_fleet_behavior(obs: &ShadowFleetObservation) -> ShadowFleetVerdict {
    let mut score = 0u16;
    let mut reasons = Vec::new();
    if obs.dark_sts_rendezvous_count > 0 {
        score += 35 + u16::from(obs.dark_sts_rendezvous_count.min(3)) * 5;
        reasons.push(format!(
            "Dark STS transfer x{}",
            obs.dark_sts_rendezvous_count
        ));
    }
    if obs.flag_changes_24m >= 3 {
        score += 25;
        reasons.push(format!("Flag-hopping ({} flags/24m)", obs.flag_changes_24m));
    } else if obs.flag_changes_24m == 2 {
        score += 12;
    }
    if !obs.ig_pi_verified {
        score += 20;
        reasons.push("Missing IG P&I Blue Card".to_string());
    }
    if obs.ais_spoofing_jumps > 0 {
        score += 15;
        reasons.push(format!(
            "AIS GNSS spoofing jumps x{}",
            obs.ais_spoofing_jumps
        ));
    }
    if obs.vessel_age_years >= 18 {
        score += 10;
    }
    let risk = score.min(100) as u8;
    let flagged = risk >= 60
        || (obs.dark_sts_rendezvous_count >= 1 && obs.flag_changes_24m >= 2 && !obs.ig_pi_verified);
    ShadowFleetVerdict {
        imo: obs.imo,
        risk_score_0_100: risk,
        eu_shadow_fleet_flagged: flagged,
        reasons,
    }
}

/// Persists Shadow Fleet watch records into `data/offline_cache/sanctions/shadow_fleet.json`.
pub fn persist_shadow_fleet_cache(
    cache_root: &Path,
    verdicts: &[ShadowFleetVerdict],
) -> Result<(), String> {
    let dir = cache_root.join("sanctions");
    std::fs::create_dir_all(&dir).map_err(|e| format!("mkdir sanctions: {e}"))?;
    let path = dir.join("shadow_fleet.json");
    let data = serde_json::to_vec_pretty(verdicts).map_err(|e| e.to_string())?;
    std::fs::write(&path, data).map_err(|e| format!("write sanctions cache: {e}"))
}

// ---------------------------------------------------------------------------
// 4) Helsing Lura / SG-1 Fathom Inspired Subsea Cable / Pipeline Anomaly Alerts
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SubseaCorridorSegment {
    pub asset_id: String,
    pub asset_kind: String, // "FiberCable" or "GasPipeline"
    pub a_lat_deg: f64,
    pub a_lon_deg: f64,
    pub b_lat_deg: f64,
    pub b_lon_deg: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SubseaProtectionAlert {
    pub asset_id: String,
    pub mmsi: u32,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub distance_to_cable_nm: f64,
    pub drift_heading_diff_deg: f64,
    pub sog_knots: f64,
    pub anomaly_kind: String,
    pub severity_0_100: u8,
}

fn point_to_segment_distance_nm(
    p_lat: f64,
    p_lon: f64,
    a_lat: f64,
    a_lon: f64,
    b_lat: f64,
    b_lon: f64,
) -> f64 {
    let cos_lat = ((a_lat + b_lat) * 0.5).to_radians().cos().abs().max(0.2);
    let ax = a_lon * cos_lat;
    let ay = a_lat;
    let bx = b_lon * cos_lat;
    let by = b_lat;
    let px = p_lon * cos_lat;
    let py = p_lat;

    let abx = bx - ax;
    let aby = by - ay;
    let ab2 = abx * abx + aby * aby;
    let t = if ab2 > 1e-12 {
        (((px - ax) * abx + (py - ay) * aby) / ab2).clamp(0.0, 1.0)
    } else {
        0.0
    };
    let proj_lat = a_lat + (b_lat - a_lat) * t;
    let proj_lon = a_lon + (b_lon - a_lon) * t;
    haversine_distance_nm_km(p_lat, p_lon, proj_lat, proj_lon).0
}

/// Detects Helsing Lura / SG-1 Fathom subsea infrastructure anomaly patterns above critical
/// cables/pipelines: suspicious deceleration/anchoring (`< 2.5 kn`) or anchor-dragging lateral drift.
#[must_use]
pub fn detect_subsea_cable_anomaly(
    cables: &[SubseaCorridorSegment],
    mmsi: u32,
    lat_deg: f64,
    lon_deg: f64,
    sog_knots: f64,
    cog_deg: f64,
    true_heading_deg: f64,
) -> Option<SubseaProtectionAlert> {
    let mut best: Option<(&SubseaCorridorSegment, f64)> = None;
    for seg in cables {
        let d_nm = point_to_segment_distance_nm(
            lat_deg,
            lon_deg,
            seg.a_lat_deg,
            seg.a_lon_deg,
            seg.b_lat_deg,
            seg.b_lon_deg,
        );
        if best.is_none_or(|(_, bd)| d_nm < bd) {
            best = Some((seg, d_nm));
        }
    }
    let (seg, dist_nm) = best?;
    if dist_nm > 1.5 {
        return None;
    }

    let raw_diff = (cog_deg - true_heading_deg).abs() % 360.0;
    let drift_diff = raw_diff.min(360.0 - raw_diff);
    let dragging_or_slow = sog_knots < 2.6 || drift_diff >= 35.0;
    if !dragging_or_slow {
        return None;
    }

    let anomaly_kind = if sog_knots < 0.8 {
        "Subsea Anchor/Drop Loitering".to_string()
    } else if drift_diff >= 35.0 {
        "Anomalous Anchor-Drag Crabbing".to_string()
    } else {
        "Suspicious Slowdown Over Subsea Cable".to_string()
    };
    let severity = if dist_nm < 0.5 && sog_knots < 2.0 {
        92
    } else {
        76
    };

    Some(SubseaProtectionAlert {
        asset_id: seg.asset_id.clone(),
        mmsi,
        lat_deg,
        lon_deg,
        distance_to_cable_nm: dist_nm,
        drift_heading_diff_deg: drift_diff,
        sog_knots,
        anomaly_kind,
        severity_0_100: severity,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn jwla035_black_sea_and_nato_gnss_zones_match_correctly() {
        let zones = built_in_2026_threat_zones();
        let black_sea_hits = matching_threat_zones(43.5, 31.0, &zones);
        assert!(black_sea_hits
            .iter()
            .any(|z| z.kind == MaritimeThreatZoneKind::JwcJwla035WarRisk));
        assert!(black_sea_hits
            .iter()
            .any(|z| z.kind == MaritimeThreatZoneKind::NatoGnssJammingSpoofing));
    }

    #[test]
    fn gfw_skylight_dark_vessel_and_shadow_fleet_rules_fire() {
        let sar = vec![SarSatelliteDetection {
            detection_id: "GFW-S1-889".to_string(),
            provider: "GFW-Sentinel1-SAR".to_string(),
            observed_unix_s: 1_794_701_000,
            lat_deg: 36.20,
            lon_deg: 22.80,
            estimated_length_m: 245.0,
            confidence: 0.94,
        }];
        let ais = vec![AisBroadcastPoint {
            mmsi: 240000111,
            observed_unix_s: 1_794_701_000,
            lat_deg: 37.50,
            lon_deg: 24.50,
        }];
        let dark = detect_dark_vessel_sar_ais_mismatch(&sar, &ais, 3.0, 1800);
        assert_eq!(dark.len(), 1);
        assert_eq!(dark[0].detection_id, "GFW-S1-889");

        let verdict = evaluate_shadow_fleet_behavior(&ShadowFleetObservation {
            imo: 9299999,
            vessel_name: "M/T SHADOW GHOST".to_string(),
            vessel_age_years: 22,
            flag_changes_24m: 4,
            dark_sts_rendezvous_count: 2,
            ig_pi_verified: false,
            ais_spoofing_jumps: 1,
        });
        assert!(verdict.eu_shadow_fleet_flagged);
        assert!(verdict.risk_score_0_100 >= 80);
    }

    #[test]
    fn helsing_lura_subsea_cable_drag_alert_detects_anchor_drag() {
        let cables = vec![SubseaCorridorSegment {
            asset_id: "EAST-MED-FIBER-01".to_string(),
            asset_kind: "FiberCable".to_string(),
            a_lat_deg: 37.80,
            a_lon_deg: 25.00,
            b_lat_deg: 37.80,
            b_lon_deg: 26.50,
        }];
        let alert =
            detect_subsea_cable_anomaly(&cables, 271009999, 37.802, 25.75, 1.4, 145.0, 90.0)
                .expect("cable drag alert");
        assert_eq!(alert.asset_id, "EAST-MED-FIBER-01");
        assert!(alert.severity_0_100 >= 85);
        assert!(alert.distance_to_cable_nm < 0.3);
    }
}
