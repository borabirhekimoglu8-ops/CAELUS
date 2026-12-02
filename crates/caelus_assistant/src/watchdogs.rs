//! Maritime Intelligence Watchdogs & Detectors (Items 61, 62, 63, 64, 65, 69, 70, 74):
//! - Port & Facility Hierarchy Matrix Query (61)
//! - Dark-Ship & AIS Spoofing Detector (62)
//! - Sanctions & Flag-Hopping Chain Tracker (63)
//! - Regulatory & Certificate Watchdog (64)
//! - Weather-Sea & Cancellation Threshold Engine (65)
//! - Network-Aware Local-First Router (69)
//! - Predictive Offline Prefetch (70)
//! - Zero-Noise Executive Digest Backend (74)

use caelus_core::domain::{great_circle_arc, haversine_distance_nm_km};
use caelus_core::interner::VesselClassDictId;
use caelus_core::units::{lat_lon_to_h3_u64, to_hour_bucket_ms, MAX_PLAUSIBLE_SOG_KNOTS};
use caelus_hybrid_db::duckdb_engine::AnomalyEventInput;
use caelus_hybrid_db::kuzu_ontology::{PortHierarchyMatrixRow, SanctionsUboChainFinding};
use caelus_hybrid_db::trajectory_delta::TrajectoryPoint4D;
use caelus_hybrid_db::HybridMaritimeKernel;
use caelus_ingest::FeedCircuitBreaker;
use h3o::Resolution;
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

/// Item 61: Port & Facility Hierarchy Matrix Query wrapper with optional vessel draft clearance filter.
#[must_use]
pub fn query_port_facility_matrix(
    kernel: &HybridMaritimeKernel,
    country_iso2: Option<&str>,
    un_locode: Option<&str>,
    required_berth_draft_m: Option<f32>,
) -> Vec<PortHierarchyMatrixRow> {
    kernel
        .kuzu
        .query_port_hierarchy_matrix(country_iso2, un_locode, required_berth_draft_m)
}

/// Item 62: Dark-Ship & AIS Spoofing Detection Finding.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AnomalyDetectionFinding {
    pub event_uid: Uuid,
    pub caelus_uid: Uuid,
    pub anomaly_type: String,
    pub start_ms: i64,
    pub end_ms: i64,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub confidence: f32,
    pub implied_speed_kn: f64,
    pub gap_minutes: f64,
}

/// Analyzes chronological 4D trajectory points for transmission blackouts (`DARK_SHIP`) and
/// kinematic impossible-velocity jumps (`SPOOFING`), committing findings into DuckDB `fact_anomaly_events`!
pub fn detect_and_record_dark_ship_and_spoofing(
    kernel: &HybridMaritimeKernel,
    caelus_uid: Uuid,
    points: &[TrajectoryPoint4D],
    dark_gap_threshold_min: f64,
    now_ms: i64,
) -> Result<Vec<AnomalyDetectionFinding>, String> {
    if points.len() < 2 {
        return Ok(Vec::new());
    }
    let mut sorted = points.to_vec();
    sorted.sort_by(|a, b| a.timestamp_ms.cmp(&b.timestamp_ms));

    let mut findings = Vec::new();
    for pair in sorted.windows(2) {
        let p0 = pair[0];
        let p1 = pair[1];
        let dt_ms = p1.timestamp_ms.saturating_sub(p0.timestamp_ms);
        if dt_ms <= 0 {
            continue;
        }
        let gap_min = dt_ms as f64 / 60_000.0;
        let (dist_nm, _) = haversine_distance_nm_km(p0.lat_deg, p0.lon_deg, p1.lat_deg, p1.lon_deg);
        let dt_hours = dt_ms as f64 / 3_600_000.0;
        let implied_kn = if dt_hours > 1e-6 {
            dist_nm / dt_hours
        } else {
            0.0
        };

        // 1. AIS Kinematic Spoofing / GNSS Jump (`implied_kn > 65 kn` over >= 0.5 NM)
        if dist_nm >= 0.5 && implied_kn > f64::from(MAX_PLAUSIBLE_SOG_KNOTS) {
            let ev_uid = Uuid::new_v5(
                &caelus_uid,
                format!("SPOOF:{}:{}", p0.timestamp_ms, p1.timestamp_ms).as_bytes(),
            );
            let conf = ((implied_kn / 100.0).clamp(0.82, 0.99)) as f32;
            let _ = kernel.duckdb.record_anomaly_event(&AnomalyEventInput {
                event_uid: ev_uid,
                caelus_uid,
                anomaly_type: "SPOOFING".to_string(),
                valid_start_ms: p0.timestamp_ms,
                valid_end_ms: Some(p1.timestamp_ms),
                lat_deg: p1.lat_deg,
                lon_deg: p1.lon_deg,
                confidence: conf,
                evidence_json: json!({
                    "implied_speed_kn": implied_kn,
                    "distance_nm": dist_nm,
                    "gap_minutes": gap_min
                }),
                system_time_ms: now_ms,
            })?;
            findings.push(AnomalyDetectionFinding {
                event_uid: ev_uid,
                caelus_uid,
                anomaly_type: "SPOOFING".to_string(),
                start_ms: p0.timestamp_ms,
                end_ms: p1.timestamp_ms,
                lat_deg: p1.lat_deg,
                lon_deg: p1.lon_deg,
                confidence: conf,
                implied_speed_kn: implied_kn,
                gap_minutes: gap_min,
            });
        } else if gap_min >= dark_gap_threshold_min.max(15.0)
            && (p0.sog_kn >= 3.0 || dist_nm >= 2.0)
        {
            // 2. Dark-Ship Unexplained AIS Transmission Blackout while underway
            let ev_uid = Uuid::new_v5(
                &caelus_uid,
                format!("DARK:{}:{}", p0.timestamp_ms, p1.timestamp_ms).as_bytes(),
            );
            let conf = ((gap_min / (dark_gap_threshold_min * 3.0)).clamp(0.75, 0.98)) as f32;
            let _ = kernel.duckdb.record_anomaly_event(&AnomalyEventInput {
                event_uid: ev_uid,
                caelus_uid,
                anomaly_type: "DARK_SHIP".to_string(),
                valid_start_ms: p0.timestamp_ms,
                valid_end_ms: Some(p1.timestamp_ms),
                lat_deg: p1.lat_deg,
                lon_deg: p1.lon_deg,
                confidence: conf,
                evidence_json: json!({
                    "gap_minutes": gap_min,
                    "distance_covered_nm": dist_nm,
                    "last_sog_kn": p0.sog_kn
                }),
                system_time_ms: now_ms,
            })?;
            findings.push(AnomalyDetectionFinding {
                event_uid: ev_uid,
                caelus_uid,
                anomaly_type: "DARK_SHIP".to_string(),
                start_ms: p0.timestamp_ms,
                end_ms: p1.timestamp_ms,
                lat_deg: p1.lat_deg,
                lon_deg: p1.lon_deg,
                confidence: conf,
                implied_speed_kn: implied_kn,
                gap_minutes: gap_min,
            });
        }
    }
    Ok(findings)
}

/// Item 63: Sanctions & Flag-Hopping Chain Assessment.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SanctionsFlagHoppingReport {
    pub vessel_uid: Uuid,
    pub ubo_chains: Vec<SanctionsUboChainFinding>,
    pub distinct_flags_24m: usize,
    pub flag_hopping_detected: bool,
    pub composite_sanction_risk_tier: u8,
}

#[must_use]
pub fn evaluate_sanctions_and_flag_hopping(
    kernel: &HybridMaritimeKernel,
    vessel_uid: Uuid,
    recent_flag_iso2_history: &[String],
    query_time_ms: i64,
) -> SanctionsFlagHoppingReport {
    let ubo_chains = kernel
        .kuzu
        .trace_vessel_sanctions_ubo_chains(vessel_uid, query_time_ms, 6);
    let max_ubo_tier = ubo_chains
        .iter()
        .map(|c| c.max_sanction_tier)
        .max()
        .unwrap_or(0);

    let mut uniq_flags: Vec<String> = recent_flag_iso2_history
        .iter()
        .map(|f| f.trim().to_ascii_uppercase())
        .filter(|f| f.len() == 2)
        .collect();
    uniq_flags.sort();
    uniq_flags.dedup();
    let distinct_flags_24m = uniq_flags.len();
    let flag_hopping_detected = distinct_flags_24m >= 3;

    let hop_bump = if distinct_flags_24m >= 4 {
        2u8
    } else if flag_hopping_detected {
        1u8
    } else {
        0u8
    };
    let composite_sanction_risk_tier = max_ubo_tier.saturating_add(hop_bump).min(5);

    SanctionsFlagHoppingReport {
        vessel_uid,
        ubo_chains,
        distinct_flags_24m,
        flag_hopping_detected,
        composite_sanction_risk_tier,
    }
}

/// Item 64: Statutory Certificate (Class, P&I Insurance, LÇB), Safe Manning Crew Limits & Effective Regulation Watchdog.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct StatutoryCertificateRecord {
    /// e.g. `"CLASS_HULL_MACH"`, `"PI_INSURANCE"`, `"LCB_PORT_CLEARANCE"`, `"SMC"`, `"ISPS"`
    pub cert_code: String,
    pub issuer: String,
    pub expiry_ms: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CrewSafeManningSpec {
    pub active_crew_count: u32,
    pub min_safe_manning_count: u32,
    pub require_lcb_clearance: bool,
}

impl Default for CrewSafeManningSpec {
    fn default() -> Self {
        Self {
            active_crew_count: 14,
            min_safe_manning_count: 14,
            require_lcb_clearance: false,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CertificateWatchdogAlert {
    pub cert_code: String,
    /// `EXPIRED_BEFORE_ETA | EXPIRING_WITHIN_30D | MISSING_LCB_CLEARANCE | MISSING_CLASS_OR_PI | CREW_BELOW_SAFE_MANNING`
    pub status: String,
    pub expiry_ms: i64,
    pub margin_hours: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RegulatoryWatchdogReport {
    pub vessel_uid: Uuid,
    pub active_regulation_ids: Vec<String>,
    pub certificate_alerts: Vec<CertificateWatchdogAlert>,
    pub class_valid: bool,
    pub pi_insurance_valid: bool,
    pub lcb_clearance_valid: bool,
    pub crew_limits_compliant: bool,
    pub voyage_compliant: bool,
}

#[must_use]
pub fn evaluate_regulatory_and_certificate_watchdog(
    kernel: &HybridMaritimeKernel,
    vessel_uid: Uuid,
    certificates: &[StatutoryCertificateRecord],
    now_ms: i64,
    voyage_eta_ms: i64,
) -> RegulatoryWatchdogReport {
    evaluate_statutory_lcb_and_crew_watchdog(
        kernel,
        vessel_uid,
        certificates,
        CrewSafeManningSpec::default(),
        now_ms,
        voyage_eta_ms,
    )
}

/// Full Statutory Watchdog checking Class, P&I Insurance, Turkish `LÇB` (*Liman Çıkış Belgesi* / Port Clearance),
/// and Minimum Safe Manning Crew Limits before departure/ETA (Item 64).
#[must_use]
pub fn evaluate_statutory_lcb_and_crew_watchdog(
    kernel: &HybridMaritimeKernel,
    vessel_uid: Uuid,
    certificates: &[StatutoryCertificateRecord],
    manning: CrewSafeManningSpec,
    now_ms: i64,
    voyage_eta_ms: i64,
) -> RegulatoryWatchdogReport {
    let active_regulation_ids: Vec<String> = kernel
        .kuzu
        .active_regulations_at(voyage_eta_ms)
        .into_iter()
        .map(|r| r.rule_id.clone())
        .collect();

    let mut alerts = Vec::new();
    let mut voyage_compliant = true;
    let warn_horizon_ms: i64 = 30 * 24 * 3_600_000;

    let mut has_valid_class = false;
    let mut has_valid_pi = false;
    let mut has_valid_lcb = false;
    let mut saw_class = false;
    let mut saw_pi = false;

    for cert in certificates {
        let upper = cert.cert_code.to_uppercase();
        let is_class = upper.contains("CLASS") || upper.contains("KLAS");
        let is_pi = upper.contains("P&I")
            || upper.contains("PI_")
            || upper.contains("INSURANCE")
            || upper.contains("SIGORTA");
        let is_lcb =
            upper.contains("LCB") || upper.contains("LÇB") || upper.contains("PORT_CLEARANCE");

        if is_class {
            saw_class = true;
        }
        if is_pi {
            saw_pi = true;
        }

        let margin_ms = cert.expiry_ms - voyage_eta_ms;
        let margin_hours = margin_ms / 3_600_000;
        if cert.expiry_ms <= voyage_eta_ms {
            voyage_compliant = false;
            alerts.push(CertificateWatchdogAlert {
                cert_code: cert.cert_code.clone(),
                status: "EXPIRED_BEFORE_ETA".to_string(),
                expiry_ms: cert.expiry_ms,
                margin_hours,
            });
        } else {
            if is_class {
                has_valid_class = true;
            }
            if is_pi {
                has_valid_pi = true;
            }
            if is_lcb {
                has_valid_lcb = true;
            }
            if cert.expiry_ms - now_ms <= warn_horizon_ms {
                alerts.push(CertificateWatchdogAlert {
                    cert_code: cert.cert_code.clone(),
                    status: "EXPIRING_WITHIN_30D".to_string(),
                    expiry_ms: cert.expiry_ms,
                    margin_hours,
                });
            }
        }
    }

    let class_valid = if saw_class { has_valid_class } else { true };
    let pi_insurance_valid = if saw_pi { has_valid_pi } else { true };
    let lcb_clearance_valid = if manning.require_lcb_clearance {
        has_valid_lcb
    } else {
        true
    };

    if manning.require_lcb_clearance && !has_valid_lcb {
        voyage_compliant = false;
        alerts.push(CertificateWatchdogAlert {
            cert_code: "LCB_PORT_CLEARANCE".to_string(),
            status: "MISSING_LCB_CLEARANCE".to_string(),
            expiry_ms: now_ms,
            margin_hours: 0,
        });
    }

    let crew_limits_compliant = manning.active_crew_count >= manning.min_safe_manning_count;
    if !crew_limits_compliant {
        voyage_compliant = false;
        let deficit = manning
            .min_safe_manning_count
            .saturating_sub(manning.active_crew_count);
        alerts.push(CertificateWatchdogAlert {
            cert_code: format!("SAFE_MANNING_DEFICIT_{deficit}"),
            status: "CREW_BELOW_SAFE_MANNING".to_string(),
            expiry_ms: now_ms,
            margin_hours: -(i64::from(deficit)),
        });
    }

    RegulatoryWatchdogReport {
        vessel_uid,
        active_regulation_ids,
        certificate_alerts: alerts,
        class_valid,
        pi_insurance_valid,
        lcb_clearance_valid,
        crew_limits_compliant,
        voyage_compliant,
    }
}

/// Item 65: Weather-Sea & Voyage Cancellation Threshold Engine.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum WeatherOperationalDecision {
    OperateNormal,
    SlowSteamAdvisory,
    CancelVoyageHoldPort,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct WeatherThresholdVerdict {
    pub decision: WeatherOperationalDecision,
    pub max_observed_wave_m: f32,
    pub max_observed_wind_kn: f32,
    pub class_wave_limit_m: f32,
    pub inspected_h3_cells: Vec<u64>,
}

pub fn evaluate_weather_cancellation_threshold(
    kernel: &HybridMaritimeKernel,
    vessel_class_id: u16,
    route_waypoints: &[(f64, f64)],
    departure_ms: i64,
) -> Result<WeatherThresholdVerdict, String> {
    let class_limit_m = VesselClassDictId::from_u16(vessel_class_id).max_sig_wave_m();
    let mut max_wave = 0.0f32;
    let mut max_wind = 0.0f32;
    let mut cells = Vec::with_capacity(route_waypoints.len());

    for &(lat, lon) in route_waypoints {
        let h3_res6 = lat_lon_to_h3_u64(lat, lon, Resolution::Six).map_err(|e| e.to_string())?;
        if !cells.contains(&h3_res6) {
            cells.push(h3_res6);
        }
        if let Some(cell) = kernel.duckdb.query_weather_h3_hour(h3_res6, departure_ms)? {
            max_wave = max_wave.max(cell.wave_height_m);
            max_wind = max_wind.max(cell.wind_speed_kn);
        }
    }

    let decision = if max_wave > class_limit_m || max_wind >= 48.0 {
        WeatherOperationalDecision::CancelVoyageHoldPort
    } else if max_wave >= class_limit_m * 0.80 || max_wind >= 34.0 {
        WeatherOperationalDecision::SlowSteamAdvisory
    } else {
        WeatherOperationalDecision::OperateNormal
    };

    Ok(WeatherThresholdVerdict {
        decision,
        max_observed_wave_m: max_wave,
        max_observed_wind_kn: max_wind,
        class_wave_limit_m: class_limit_m,
        inspected_h3_cells: cells,
    })
}

/// Item 69: Network-Aware Local-First Router.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum DataRouteSelected {
    LocalHotCacheFresh,
    LocalSnapshotAirgapOrCircuitOpen,
    LocalFirstWithBackgroundDeltaRefresh,
}

#[must_use]
pub fn select_network_aware_route(
    breaker: &mut FeedCircuitBreaker,
    airgap_strict: bool,
    local_snapshot_age_ms: i64,
    ttl_ms: i64,
    now_ms: i64,
) -> DataRouteSelected {
    if local_snapshot_age_ms <= ttl_ms {
        return DataRouteSelected::LocalHotCacheFresh;
    }
    if breaker.allow_network_attempt(now_ms, airgap_strict) {
        DataRouteSelected::LocalFirstWithBackgroundDeltaRefresh
    } else {
        DataRouteSelected::LocalSnapshotAirgapOrCircuitOpen
    }
}

/// Item 70: Predictive Offline Prefetch Manifest Generator (Tiles, `.GLB` Hulls, Weather H3, Sanctions).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PredictivePrefetchManifest {
    pub vessel_uid: Uuid,
    pub tile_zxy_keys: Vec<String>,
    pub glb_hull_hashes: Vec<String>,
    pub h3_res6_weather_cells: Vec<u64>,
    pub hour_buckets_ms: Vec<i64>,
    pub sanctions_watch_uids: Vec<Uuid>,
    pub target_port_unlocode: String,
}

fn lat_lon_to_slippy_tile(lat_deg: f64, lon_deg: f64, zoom: u8) -> (u32, u32) {
    let n = f64::from(1u32 << u32::from(zoom));
    let x = (((lon_deg + 180.0) / 360.0) * n)
        .floor()
        .clamp(0.0, n - 1.0) as u32;
    let lat_rad = lat_deg.clamp(-85.0511, 85.0511).to_radians();
    let merc_y = (1.0 - (lat_rad.tan() + 1.0 / lat_rad.cos()).ln() / core::f64::consts::PI) / 2.0;
    let y = (merc_y * n).floor().clamp(0.0, n - 1.0) as u32;
    (x, y)
}

#[allow(clippy::too_many_arguments)]
pub fn compute_predictive_offline_prefetch(
    vessel_uid: Uuid,
    glb_hull_hash_hex: &str,
    sanctions_counterparty_uids: &[Uuid],
    origin_lat: f64,
    origin_lon: f64,
    dest_lat: f64,
    dest_lon: f64,
    target_port_unlocode: &str,
    departure_ms: i64,
    horizon_hours: u32,
) -> Result<PredictivePrefetchManifest, String> {
    let samples = great_circle_arc(origin_lat, origin_lon, dest_lat, dest_lon, 16);
    let mut h3_cells = Vec::with_capacity(samples.len());
    let mut tile_zxy_keys = Vec::with_capacity(samples.len() * 2);
    for (lat, lon) in samples {
        let cell = lat_lon_to_h3_u64(lat, lon, Resolution::Six).map_err(|e| e.to_string())?;
        if !h3_cells.contains(&cell) {
            h3_cells.push(cell);
        }
        for z in [8u8, 11u8] {
            let (tx, ty) = lat_lon_to_slippy_tile(lat, lon, z);
            tile_zxy_keys.push(format!("{z}/{tx}/{ty}"));
        }
    }
    h3_cells.sort_unstable();
    tile_zxy_keys.sort();
    tile_zxy_keys.dedup();

    let capped_h = horizon_hours.clamp(1, 72);
    let start_bucket = to_hour_bucket_ms(departure_ms);
    let mut hour_buckets_ms = Vec::with_capacity(capped_h as usize);
    for h in 0..capped_h {
        hour_buckets_ms.push(start_bucket + i64::from(h) * 3_600_000);
    }

    let mut glb_hull_hashes = Vec::new();
    let trimmed_glb = glb_hull_hash_hex.trim().to_ascii_lowercase();
    if !trimmed_glb.is_empty() {
        glb_hull_hashes.push(trimmed_glb);
    }

    let mut sanctions_watch_uids = Vec::with_capacity(1 + sanctions_counterparty_uids.len());
    sanctions_watch_uids.push(vessel_uid);
    for &uid in sanctions_counterparty_uids {
        if !sanctions_watch_uids.contains(&uid) {
            sanctions_watch_uids.push(uid);
        }
    }
    sanctions_watch_uids.sort();

    Ok(PredictivePrefetchManifest {
        vessel_uid,
        tile_zxy_keys,
        glb_hull_hashes,
        h3_res6_weather_cells: h3_cells,
        hour_buckets_ms,
        sanctions_watch_uids,
        target_port_unlocode: target_port_unlocode.trim().to_ascii_uppercase(),
    })
}

/// Item 74: Zero-Noise Executive Digest Backend.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ExecutiveDigestItem {
    pub priority_rank: u8,
    pub category: String,
    pub headline: String,
    pub cited_uids: Vec<Uuid>,
    pub actionable_fix: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ZeroNoiseExecutiveDigest {
    pub generated_at_ms: i64,
    pub suppressed_nominal_events: usize,
    pub items: Vec<ExecutiveDigestItem>,
}

/// Filters out nominal noise and surfaces strictly Z3 `UNSAT` blockers, high-confidence anomalies (`>= 0.80`),
/// and urgent statutory expiries, sorted canonically and capped at `max_items`.
#[must_use]
pub fn build_zero_noise_executive_digest(
    now_ms: i64,
    unsat_blockers: &[(Uuid, String, String)],
    anomalies: &[AnomalyDetectionFinding],
    cert_reports: &[RegulatoryWatchdogReport],
    nominal_event_count: usize,
    max_items: usize,
) -> ZeroNoiseExecutiveDigest {
    let mut items = Vec::new();
    let mut suppressed = nominal_event_count;

    for (uid, rule_id, fix) in unsat_blockers {
        items.push(ExecutiveDigestItem {
            priority_rank: 1,
            category: "Z3_FORMAL_BLOCK".to_string(),
            headline: format!("Action blocked by formal invariant {rule_id}"),
            cited_uids: vec![*uid],
            actionable_fix: Some(fix.clone()),
        });
    }

    for anom in anomalies {
        if anom.confidence >= 0.80 {
            items.push(ExecutiveDigestItem {
                priority_rank: 2,
                category: anom.anomaly_type.clone(),
                headline: format!(
                    "{} detected (confidence {:.0}%, gap {:.0} min)",
                    anom.anomaly_type,
                    anom.confidence * 100.0,
                    anom.gap_minutes
                ),
                cited_uids: vec![anom.caelus_uid, anom.event_uid],
                actionable_fix: Some("Verify AIS transponder & coastal radar track.".to_string()),
            });
        } else {
            suppressed += 1;
        }
    }

    for rep in cert_reports {
        for alert in &rep.certificate_alerts {
            if matches!(
                alert.status.as_str(),
                "EXPIRED_BEFORE_ETA" | "MISSING_LCB_CLEARANCE" | "CREW_BELOW_SAFE_MANNING"
            ) {
                items.push(ExecutiveDigestItem {
                    priority_rank: 1,
                    category: alert.status.clone(),
                    headline: format!(
                        "Statutory gate {} triggered on {} ({} margin)",
                        alert.status, alert.cert_code, alert.margin_hours
                    ),
                    cited_uids: vec![rep.vessel_uid],
                    actionable_fix: Some(format!(
                        "Resolve statutory requirement {} in USER_VAULT before departure.",
                        alert.cert_code
                    )),
                });
            } else {
                suppressed += 1;
            }
        }
    }

    items.sort_by(|a, b| {
        a.priority_rank
            .cmp(&b.priority_rank)
            .then_with(|| a.category.cmp(&b.category))
            .then_with(|| a.headline.cmp(&b.headline))
    });
    if items.len() > max_items.max(1) {
        suppressed += items.len() - max_items.max(1);
        items.truncate(max_items.max(1));
    }

    ZeroNoiseExecutiveDigest {
        generated_at_ms: now_ms,
        suppressed_nominal_events: suppressed,
        items,
    }
}
