//! Live `IngestOrchestrator` wiring all 12 `caelus_ingest` modules into `caelus_daemon`:
//! 1. `arena_pipeline` (`ZeroChurnArenaIngestor` + `bumpalo` + lock-free `crossbeam-channel`)
//! 2. `delta_scheduler` (`DeltaPollConfig`, `DeltaPollState`, `poll_delta_sources`, `TelemetryHealth`)
//! 3. `mmap_ring` (`read_ring_zero_copy`, `write_ring_snapshot`, 64-byte aligned `rkyv` + `memmap2`)
//! 4. `feeds` (offline cached AIS, OpenSky ADS-B, CelesTrak SGP4 3D orbits, NOAA SWPC, NDBC buoys)
//! 5. `wasi_parsers` (NMEA-0183, NMEA-2000 PGN 129025, AIS, Metocean, USGS GeoJSON, OpenSanctions, GTFS)
//! 6. `spatial_index` (`HybridMaritimeSpatialIndex` — H3 res 5..=11 pyramid + `rstar::RTree` berths)
//! 7. `ocean_sar_space` (CMEMS/NDBC hydromech, UNESCO NEAMTWS tsunami evacuation, MEOSAR 406 MHz SAR, SWPC GNSS)
//! 8. `destine_feed` (ESA/ECMWF Destination Earth extremes & Polar/Black Sea `IceTransitClass`)
//! 9. `earth2_feed` (NVIDIA Earth-2 FourCastNetV2 / CorrDiff coastal downscaling & 72h storm cones)
//! 10. `satweave_weathernext` (DeepMind SatWeave/PARDIG, WeatherNext 2 cyclones, WMO WIS 2.0 MQTT config)
//! 11. `osm_3d` (LOD-2 3D port buildings, cranes, seamarks, Overture/Overpass/IHO S-131 tile loader)
//! 12. `vdes_iridium_sync` (IALA VDES 6-bit framing + Starlink -> Iridium L-band `prost` + `blake3` delta sync)

use caelus_core::domain::haversine_distance_nm_km;
use caelus_core::hydromech::{CmemsPhy001024Cell, CmemsWav001027Cell, VesselHydroParams};
use caelus_hybrid_db::HybridMaritimeKernel;
use caelus_ingest::arena_pipeline::{
    ArenaBatchMetrics, ZeroChurnArenaIngestor, ZeroChurnTelemetrySample,
};
use caelus_ingest::delta_scheduler::{
    compute_telemetry_health, ensure_offline_ring_bootstrapped, poll_delta_sources,
    DeltaPollConfig, DeltaPollState, TelemetryHealth, DEFAULT_DELTA_ENDPOINTS,
};
use caelus_ingest::destine_feed::{parse_destine_bundle_json, DestinEBundledFeed};
use caelus_ingest::earth2_feed::{
    earth2_cells_to_72h_cone, parse_earth2_forecast_json, Earth2ForecastCell,
};
use caelus_ingest::feeds::{
    cache_filename_for_feed, collect_ingest_snapshot_in_dir, default_cache_dir, feed_catalog,
    format_utc_timestamp, load_cached_marine_wave_m, load_cached_ndbc_buoys_pins,
    load_cached_swpc_kp, load_cached_vessel_meta_map, load_celestrak_elements, now_unix_s,
    propagate_elements_at_unix, FeedKind,
};
use caelus_ingest::mmap_ring::{
    read_ring_zero_copy, write_ring_snapshot, ArchivedIngestSnapshot, IngestPin,
};
use caelus_ingest::ocean_sar_space::{
    evaluate_space_weather_gnss_ais_risk, evaluate_usgs_neamtws_tsunami,
    evaluate_voyage_with_cmems_and_ndbc, parse_cospas_sarsat_epirb_json,
    parse_ndbc_realtime2_table, parse_noaa_swpc_latest_kp, rank_nearest_sar_rescue_vessels,
    CospasSarsatEpirbAlert, SarRescueCandidate, SpaceWeatherGnssRisk, TsunamiPortEvacuationAlert,
};
use caelus_ingest::osm_3d::{
    load_or_request_osm_3d_tile, parse_overpass_3d_json, parse_overture_buildings_geojson,
    quantize_osm_tile_key, take_osm_3d_tile_completed_flag, Osm3dTile,
};
use caelus_ingest::satweave_weathernext::{
    build_wis2_mqtt_options, parse_satweave_pardig_json, parse_weathernext2_cyclone_json,
    parse_wis2_notification_json, persist_weather_cache_atomic, SatWeavePardigObservation,
    WeatherNext2CycloneCone, Wis2NotificationMessage, WIS2_DEFAULT_TOPIC,
};
use caelus_ingest::spatial_index::{
    CorrelatedVesselContext, H3HierarchyPyramid, HybridMaritimeSpatialIndex, SpatialBerthEntry,
    SpatialWeatherCell,
};
use caelus_ingest::vdes_iridium_sync::{
    encode_vdes_6bit_payload, seal_compact_delta_frame, select_failover_bearer,
    verify_and_decode_compact_delta, HazardAlertDeltaProto, SatcomLinkTier, VdesChannelKind,
    VdesMessageEnvelope, VesselDeltaProto,
};
use caelus_ingest::wasi_parsers::{
    parse_ais_batch_contract, parse_gtfs_stops_csv, parse_metocean_frame_contract,
    parse_nmea2000_pgn129025, parse_opensanctions_jsonl, parse_opensky_adsb_batch,
    parse_usgs_seismic_geojson,
};
use h3o::{CellIndex, LatLng};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

pub const INGEST_WIRED_MODULES: [&str; 12] = [
    "arena_pipeline",
    "delta_scheduler",
    "mmap_ring",
    "feeds",
    "wasi_parsers",
    "spatial_index",
    "ocean_sar_space",
    "destine_feed",
    "earth2_feed",
    "satweave_weathernext",
    "osm_3d",
    "vdes_iridium_sync",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StraitCorridorSummary {
    pub id: String,
    pub name: String,
    pub center_lat_deg: f64,
    pub center_lon_deg: f64,
    pub min_width_nm: f64,
    pub min_depth_m: f64,
    pub max_current_knots: f64,
    pub pilotage_mandatory: bool,
    pub governing_treaty: String,
    pub vessels_within_60nm: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IngestStatusReport {
    pub wired_modules: Vec<&'static str>,
    pub airgap_strict: bool,
    pub telemetry_health: TelemetryHealth,
    pub cache_dir: String,
    pub ring_path: String,
    pub ring_exists: bool,
    pub ring_mapped_bytes: usize,
    pub ring_pin_count: usize,
    pub spatial_berth_count: usize,
    pub spatial_weather_cells: usize,
    pub arena_queued_samples: usize,
    pub last_arena_metrics: Option<ArenaBatchMetrics>,
    pub vdes_sequence_id: u64,
    pub delta_sources_tracked: usize,
    pub feed_catalog_count: usize,
    pub osm3d_background_tile_ready: bool,
    pub wis2_default_topic: &'static str,
    pub wis2_broker_client_id: String,
    pub timestamp_utc: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SpatialQueryRequest {
    #[serde(default)]
    pub min_lat: Option<f64>,
    #[serde(default)]
    pub min_lon: Option<f64>,
    #[serde(default)]
    pub max_lat: Option<f64>,
    #[serde(default)]
    pub max_lon: Option<f64>,
    #[serde(default)]
    pub vessel_mmsi: Option<u32>,
    #[serde(default)]
    pub lat_deg: Option<f64>,
    #[serde(default)]
    pub lon_deg: Option<f64>,
    #[serde(default)]
    pub raw_nmea_burst: Option<String>,
    #[serde(default)]
    pub nmea2000_pgn129025_hex: Option<String>,
    #[serde(default)]
    pub metocean_frame: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpatialQueryResponse {
    pub bbox_berths: Vec<SpatialBerthEntry>,
    pub h3_pyramid: Option<H3HierarchyPyramid>,
    pub correlated_vessel: Option<CorrelatedVesselContext>,
    pub vessels_in_same_h3_res9: Vec<u32>,
    pub arena_burst_metrics: Option<ArenaBatchMetrics>,
    pub drained_arena_samples: Vec<ZeroChurnTelemetrySample>,
    pub nmea2000_rapid_fix: Option<(f64, f64, u64)>,
    pub wasi_parsed_positions: usize,
    pub wasi_parsed_metocean_cells: usize,
}

#[derive(Debug, Clone, Deserialize)]
pub struct VesselDeltaInputDto {
    pub mmsi: u32,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub sog_knots: f32,
    pub cog_deg: f32,
}

#[derive(Debug, Clone, Deserialize)]
pub struct HazardDeltaInputDto {
    pub alert_id: String,
    pub center_lat_deg: f64,
    pub center_lon_deg: f64,
    pub radius_nm: u32,
    pub severity_pct: u32,
}

#[derive(Debug, Clone, Deserialize)]
pub struct VdesSyncRequest {
    #[serde(default)]
    pub starlink_up: bool,
    #[serde(default = "default_shore_dist_nm")]
    pub distance_to_shore_nm: f64,
    #[serde(default = "default_true")]
    pub iridium_lband_locked: bool,
    #[serde(default = "default_source_mmsi")]
    pub source_mmsi: u32,
    #[serde(default)]
    pub vessels: Vec<VesselDeltaInputDto>,
    #[serde(default)]
    pub hazards: Vec<HazardDeltaInputDto>,
    #[serde(default)]
    pub persist_weather_cone: Option<WeatherNext2CycloneCone>,
}

fn default_shore_dist_nm() -> f64 {
    68.0
}

fn default_true() -> bool {
    true
}

fn default_source_mmsi() -> u32 {
    271001001
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VdesSyncResponse {
    pub seq_id: u64,
    pub selected_bearer: SatcomLinkTier,
    pub vdes_channel: VdesChannelKind,
    pub protobuf_wire_bytes: usize,
    pub protobuf_wire_hex: String,
    pub blake3_tag_hex: String,
    pub roundtrip_verified: bool,
    pub decoded_vessel_count: usize,
    pub decoded_hazard_count: usize,
    pub vdes_6bit_envelope: VdesMessageEnvelope,
    pub persisted_weather_cone: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Osm3dQuery {
    #[serde(default = "default_osm_lat")]
    pub lat: f64,
    #[serde(default = "default_osm_lon")]
    pub lon: f64,
    #[serde(default)]
    pub overpass_json: Option<String>,
    #[serde(default)]
    pub overture_geojson: Option<String>,
}

fn default_osm_lat() -> f64 {
    37.942
}

fn default_osm_lon() -> f64 {
    23.642
}

pub struct IngestOrchestrator {
    cache_dir: PathBuf,
    geo_dir: PathBuf,
    ring_path: PathBuf,
    arena: ZeroChurnArenaIngestor,
    delta_state: DeltaPollState,
    spatial: HybridMaritimeSpatialIndex,
    loaded_berths: Vec<SpatialBerthEntry>,
    weather_cell_count: usize,
    last_arena_metrics: Option<ArenaBatchMetrics>,
    vdes_seq: u64,
}

impl IngestOrchestrator {
    pub fn bootstrap(data_dir: &Path, kernel: &HybridMaritimeKernel) -> Self {
        let candidate_cache = data_dir.join("offline_cache");
        let cache_dir = if candidate_cache.is_dir() {
            candidate_cache
        } else {
            let ws_cache = default_cache_dir();
            if ws_cache.is_dir() {
                ws_cache
            } else {
                candidate_cache
            }
        };
        let candidate_geo = data_dir.join("geo");
        let geo_dir = if candidate_geo.is_dir() {
            candidate_geo
        } else if Path::new("data/geo").is_dir() {
            PathBuf::from("data/geo")
        } else {
            candidate_geo
        };

        let ring_path = cache_dir.join("ingest_ring.rkyv");
        let _ = ensure_offline_ring_bootstrapped(&ring_path);

        let mut spatial = HybridMaritimeSpatialIndex::new();
        let loaded_berths = build_spatial_berths(&cache_dir, kernel);
        spatial.bulk_load_berths(loaded_berths.clone());

        let mut weather_cell_count = 0usize;
        let default_wave = load_cached_marine_wave_m(&cache_dir).unwrap_or(1.1) as f32;
        for b in &loaded_berths {
            if let Ok(pyr) = H3HierarchyPyramid::from_lat_lon(b.lat_deg, b.lon_deg) {
                spatial.upsert_weather_cell(SpatialWeatherCell {
                    h3_res6: pyr.res6,
                    wind_speed_knots: 15.5,
                    significant_wave_height_m: default_wave,
                    visibility_nm: 8.5,
                });
                weather_cell_count += 1;
            }
        }

        // Index initial verified ring pins into spatial H3 buckets
        if let Ok(view) = read_ring_zero_copy(&ring_path) {
            if let Ok(snap) = view.to_owned_snapshot() {
                for pin in snap.pins.iter().take(256) {
                    if matches!(pin.feed_kind, FeedKind::DigitrafficAis | FeedKind::Nmea0183) {
                        let mmsi = u32::try_from(pin.id).unwrap_or(0);
                        if mmsi > 0 {
                            let _ =
                                spatial.index_and_correlate_vessel(mmsi, pin.lat_deg, pin.lon_deg);
                        }
                    }
                }
            }
        }

        let mut delta_state = DeltaPollState::default();
        let wm_path = cache_dir.join("ingest_delta_watermarks.json");
        if let Ok(raw) = fs::read_to_string(&wm_path) {
            if let Ok(parsed) = serde_json::from_str::<DeltaPollState>(&raw) {
                delta_state = parsed;
            }
        }

        Self {
            cache_dir,
            geo_dir,
            ring_path,
            arena: ZeroChurnArenaIngestor::with_ring_capacity(512, 16_384),
            delta_state,
            spatial,
            loaded_berths,
            weather_cell_count,
            last_arena_metrics: None,
            vdes_seq: 1,
        }
    }

    pub fn status(&self, airgap_strict: bool) -> IngestStatusReport {
        let (ring_exists, ring_mapped_bytes, ring_pin_count, health) =
            match read_ring_zero_copy(&self.ring_path) {
                Ok(view) => {
                    let mapped = view.mapped_bytes();
                    match view.to_owned_snapshot() {
                        Ok(snap) => {
                            let h = compute_telemetry_health(!airgap_strict, airgap_strict, &snap);
                            (true, mapped, snap.pins.len(), h)
                        }
                        Err(_) => (true, mapped, 0, TelemetryHealth::Offline),
                    }
                }
                Err(_) => (false, 0, 0, TelemetryHealth::Offline),
            };

        let mqtt_opts = build_wis2_mqtt_options("caelus-carbon-wis2", "127.0.0.1", 1883, false);

        IngestStatusReport {
            wired_modules: INGEST_WIRED_MODULES.to_vec(),
            airgap_strict,
            telemetry_health: health,
            cache_dir: self.cache_dir.display().to_string(),
            ring_path: self.ring_path.display().to_string(),
            ring_exists,
            ring_mapped_bytes,
            ring_pin_count,
            spatial_berth_count: self.loaded_berths.len(),
            spatial_weather_cells: self.weather_cell_count,
            arena_queued_samples: self.arena.queued_len(),
            last_arena_metrics: self.last_arena_metrics,
            vdes_sequence_id: self.vdes_seq,
            delta_sources_tracked: self
                .delta_state
                .sources
                .len()
                .max(DEFAULT_DELTA_ENDPOINTS.len()),
            feed_catalog_count: feed_catalog().len(),
            osm3d_background_tile_ready: take_osm_3d_tile_completed_flag(),
            wis2_default_topic: WIS2_DEFAULT_TOPIC,
            wis2_broker_client_id: mqtt_opts.client_id(),
            timestamp_utc: format_utc_timestamp(now_unix_s()),
        }
    }

    /// Collects a full offline-first multi-modal snapshot uniting all 12 `caelus_ingest` subsystems:
    /// `delta_scheduler` + `mmap_ring` + `feeds` + `wasi_parsers` + `ocean_sar_space` +
    /// `destine_feed` + `earth2_feed` + `satweave_weathernext` + straits/chokepoints.
    pub fn build_feeds_snapshot(&mut self, airgap_strict: bool) -> Value {
        let now_s = now_unix_s();
        let now_iso = chrono::Utc::now().to_rfc3339();

        // 1. O(Delta) poll cycle (strictly zero outbound network when airgap_strict == true)
        let poll_cfg = DeltaPollConfig {
            cache_dir: self.cache_dir.clone(),
            ring_path: self.ring_path.clone(),
            enable_network: !airgap_strict,
            ..DeltaPollConfig::default()
        };
        let poll_outcome = poll_delta_sources(&poll_cfg, &mut self.delta_state);

        // 2. Zero-copy mmap_ring read (falling back to collect_ingest_snapshot_in_dir + atomic write)
        let snapshot: ArchivedIngestSnapshot =
            match read_ring_zero_copy(&self.ring_path).and_then(|v| v.to_owned_snapshot()) {
                Ok(s) if !s.pins.is_empty() => s,
                _ => {
                    let collected =
                        collect_ingest_snapshot_in_dir(&self.cache_dir, !airgap_strict, 200);
                    let _ = write_ring_snapshot(&self.ring_path, &collected);
                    collected
                }
            };
        let health = compute_telemetry_health(!airgap_strict, airgap_strict, &snapshot);

        // 3. Straits & Chokepoints traffic correlation (`data/geo/chokepoints_straits.geojson`)
        let straits = load_and_correlate_straits(&self.geo_dir, &snapshot.pins);

        // 4. Space weather (`NOAA SWPC Kp` + `ocean_sar_space`) & NDBC / Marine Wave
        let swpc_risk = load_space_weather_summary(&self.cache_dir, now_s);
        let marine_wave_m = load_cached_marine_wave_m(&self.cache_dir);
        let ndbc_buoys = load_cached_ndbc_buoys_pins(&self.cache_dir, now_s);
        let vessel_static_meta_count = load_cached_vessel_meta_map(&self.cache_dir).len();

        // Optional NDBC realtime2 + CMEMS hydromech reference calculation (`ocean_sar_space`)
        let ndbc_sample_obs = fs::read_to_string(self.cache_dir.join("ndbc_realtime2_sample.txt"))
            .ok()
            .and_then(|txt| parse_ndbc_realtime2_table("NDBC-LOCAL", &txt).ok());
        let cmems_hydromech_ref = evaluate_voyage_with_cmems_and_ndbc(
            42.0,
            135.0,
            14.0,
            VesselHydroParams::default(),
            CmemsPhy001024Cell {
                lat_deg: 37.94,
                lon_deg: 23.64,
                uo_east_ms: 0.28,
                vo_north_ms: -0.15,
                sst_celsius: 20.4,
            },
            CmemsWav001027Cell {
                hs_m: marine_wave_m.unwrap_or(1.15),
                tp_s: 7.4,
                mean_dir_from_deg: 325.0,
            },
            ndbc_sample_obs.as_ref(),
        );

        // 5. USGS Seismic -> `wasi_parsers::parse_usgs_seismic_geojson` -> UNESCO NEAMTWS Tsunami (`ocean_sar_space`)
        let mut tsunami_alerts: Vec<TsunamiPortEvacuationAlert> = Vec::new();
        let mut usgs_verified_count = 0usize;
        if let Some(usgs_fname) = cache_filename_for_feed(FeedKind::UsgsQuake) {
            if let Ok(raw_usgs) = fs::read(self.cache_dir.join(usgs_fname)) {
                if let Ok(quakes) = parse_usgs_seismic_geojson(&raw_usgs, &now_iso) {
                    usgs_verified_count = quakes.len();
                    for q in quakes.iter().take(5) {
                        tsunami_alerts.push(evaluate_usgs_neamtws_tsunami(
                            &q.event_id,
                            q.lat_deg,
                            q.lon_deg,
                            q.magnitude,
                            q.depth_km,
                            "GRPIR / Aegean Control",
                            37.942,
                            23.642,
                        ));
                    }
                }
            }
        }

        // 6. Cospas-Sarsat MEOSAR 406 MHz SAR readiness & nearest rescue vessels (`ocean_sar_space`)
        let sar_candidates = evaluate_sar_readiness(&self.cache_dir, &snapshot.pins, now_s);

        // 7. CelesTrak SGP4 3D satellite propagation (`feeds`)
        let celestrak_els = load_celestrak_elements(&self.cache_dir);
        let target_unix_i64 = i64::try_from(now_s).unwrap_or(1_775_900_000);
        let celestrak_propagated = propagate_elements_at_unix(&celestrak_els, target_unix_i64);

        // 8. DestinE, Earth-2, and SatWeave / WeatherNext 2 / WIS 2.0 (`destine_feed`, `earth2_feed`, `satweave_weathernext`)
        let destine = load_destine_summary(&self.cache_dir);
        let (earth2_cells, earth2_cone) = load_earth2_summary(&self.cache_dir);
        let (satweave_frames, weathernext_cone, wis2_notifications) =
            load_satweave_weathernext_summary(&self.cache_dir);

        // 9. OpenSanctions / GTFS / ADS-B offline parser audit counts (`wasi_parsers`)
        let opensanctions_verified = fs::read_to_string(self.cache_dir.join("opensanctions.jsonl"))
            .ok()
            .and_then(|s| parse_opensanctions_jsonl(&s, &now_iso).ok())
            .map(|v| v.len())
            .unwrap_or(0);
        let gtfs_stops_verified = fs::read_to_string(self.cache_dir.join("gtfs_stops.txt"))
            .ok()
            .and_then(|s| parse_gtfs_stops_csv(&s, &now_iso).ok())
            .map(|v| v.len())
            .unwrap_or(0);
        let adsb_lines_verified = fs::read_to_string(self.cache_dir.join("opensky_adsb.csv"))
            .ok()
            .and_then(|s| {
                let lines: Vec<String> = s.lines().map(str::to_string).collect();
                parse_opensky_adsb_batch(&lines, &now_iso).ok()
            })
            .map(|v| v.len())
            .unwrap_or(0);

        let catalog: Vec<Value> = feed_catalog()
            .iter()
            .map(|fd| {
                json!({
                    "kind": format!("{:?}", fd.kind),
                    "label": fd.label,
                    "endpoint": fd.endpoint,
                    "cache_file": cache_filename_for_feed(fd.kind),
                })
            })
            .collect();

        json!({
            "timestamp_utc": now_iso,
            "airgap_strict": airgap_strict,
            "telemetry_health": health,
            "delta_poll": {
                "changed_records": poll_outcome.changed_records,
                "http_304_hits": poll_outcome.http_304_hits,
                "offline_fallback": poll_outcome.offline_fallback,
                "snapshot_written": poll_outcome.snapshot_written,
                "elapsed_ms": poll_outcome.elapsed_ms,
                "total_pins": poll_outcome.total_pins,
            },
            "ring_summary": {
                "epoch_unix_s": snapshot.epoch_unix_s,
                "ais_count": snapshot.ais_count,
                "opensky_count": snapshot.opensky_count,
                "celestrak_count": snapshot.celestrak_count,
                "usgs_count": snapshot.usgs_count,
                "eonet_count": snapshot.eonet_count,
                "nmea_count": snapshot.nmea_count,
                "total_pins": snapshot.pins.len(),
                "history_points": snapshot.history.len(),
                "vessel_static_meta_cached": vessel_static_meta_count,
                "sample_pins": snapshot.pins.iter().take(25).collect::<Vec<_>>(),
            },
            "straits": straits,
            "weather_and_ocean": {
                "marine_wave_height_m": marine_wave_m,
                "ndbc_buoy_count": ndbc_buoys.0.len(),
                "ndbc_max_wave_height_m": ndbc_buoys.1,
                "cmems_hydromech_reference": {
                    "sog_knots": cmems_hydromech_ref.sog_knots,
                    "eta_hours": cmems_hydromech_ref.eta_hours,
                    "total_fuel_mt": cmems_hydromech_ref.total_fuel_mt,
                    "co2_mt": cmems_hydromech_ref.co2_mt,
                    "calibrated_hs_m": cmems_hydromech_ref.calibrated_hs_m,
                },
                "destine": destine,
                "earth2_cells_count": earth2_cells.len(),
                "earth2_cone_72h": earth2_cone,
                "satweave_pardig_count": satweave_frames.len(),
                "weathernext2_cyclone_cone": weathernext_cone,
                "wis2_cached_notifications": wis2_notifications,
            },
            "space_and_sar": {
                "space_weather_gnss_risk": swpc_risk,
                "celestrak_propagated_3d_count": celestrak_propagated.len(),
                "tsunami_neamtws_alerts": tsunami_alerts,
                "meosar_rescue_candidates": sar_candidates,
            },
            "wasi_multimodal_verified": {
                "usgs_seismic_features": usgs_verified_count,
                "opensanctions_entities": opensanctions_verified,
                "gtfs_intermodal_stops": gtfs_stops_verified,
                "opensky_adsb_vectors": adsb_lines_verified,
            },
            "feed_catalog": catalog,
        })
    }

    /// Executes H3 (`res 5..=11`) + R*-Tree spatial geofencing, zero-churn `arena_pipeline` NMEA/AIS
    /// burst ingestion, NMEA-2000 PGN 129025 decoding, and metocean cell correlation.
    pub fn execute_spatial_query(
        &mut self,
        req: &SpatialQueryRequest,
    ) -> Result<SpatialQueryResponse, String> {
        let now_ms = chrono::Utc::now().timestamp_millis();
        let now_iso = chrono::Utc::now().to_rfc3339();

        let mut wasi_parsed_metocean_cells = 0usize;
        if let Some(ref wx_val) = req.metocean_frame {
            let raw_bytes = serde_json::to_vec(wx_val).map_err(|e| e.to_string())?;
            let wx_obs = parse_metocean_frame_contract(&raw_bytes, &now_iso)
                .map_err(|e| format!("METOCEAN_PARSE_ERR:{e:?}"))?;
            for cell in &wx_obs {
                self.spatial.upsert_weather_cell(SpatialWeatherCell {
                    h3_res6: cell.h3_cell_res6,
                    wind_speed_knots: cell.wind_speed_knots,
                    significant_wave_height_m: cell.significant_wave_height_m,
                    visibility_nm: cell.visibility_nm,
                });
            }
            wasi_parsed_metocean_cells = wx_obs.len();
            self.weather_cell_count = self
                .weather_cell_count
                .saturating_add(wasi_parsed_metocean_cells);
        }

        let mut arena_burst_metrics = None;
        let mut drained_arena_samples = Vec::new();
        let mut wasi_parsed_positions = 0usize;
        if let Some(ref raw_nmea) = req.raw_nmea_burst {
            let metrics = self.arena.ingest_raw_burst(raw_nmea.as_bytes(), now_ms);
            self.last_arena_metrics = Some(metrics);
            arena_burst_metrics = Some(metrics);
            let _ = self.arena.drain_batch(128, &mut drained_arena_samples);
            for sample in &drained_arena_samples {
                if sample.mmsi > 0 {
                    let _ = self.spatial.index_and_correlate_vessel(
                        sample.mmsi,
                        sample.lat_deg,
                        sample.lon_deg,
                    );
                }
            }
            let lines: Vec<String> = raw_nmea
                .lines()
                .map(str::trim)
                .filter(|l| !l.is_empty())
                .map(str::to_string)
                .collect();
            if let Ok(parsed) = parse_ais_batch_contract(&lines, &now_iso) {
                wasi_parsed_positions = parsed.len();
            }
        }

        let nmea2000_rapid_fix = if let Some(ref pgn_hex) = req.nmea2000_pgn129025_hex {
            let bytes =
                hex::decode(pgn_hex.trim()).map_err(|_| "INVALID_N2K_PGN129025_HEX".to_string())?;
            let fix =
                parse_nmea2000_pgn129025(&bytes).map_err(|e| format!("N2K_PGN129025_ERR:{e:?}"))?;
            Some(fix)
        } else {
            None
        };

        let bbox_berths = match (req.min_lat, req.min_lon, req.max_lat, req.max_lon) {
            (Some(la0), Some(lo0), Some(la1), Some(lo1)) => {
                if !la0.is_finite()
                    || !lo0.is_finite()
                    || !la1.is_finite()
                    || !lo1.is_finite()
                    || la0 > la1
                    || lo0 > lo1
                {
                    return Err("INVALID_SPATIAL_BBOX_BOUNDS".to_string());
                }
                self.spatial
                    .berths_in_bbox(la0, lo0, la1, lo1)
                    .into_iter()
                    .cloned()
                    .collect()
            }
            _ => Vec::new(),
        };

        let mut h3_pyramid = None;
        let mut correlated_vessel = None;
        let mut vessels_in_same_h3_res9 = Vec::new();
        if let (Some(lat), Some(lon)) = (req.lat_deg, req.lon_deg) {
            let pyr = H3HierarchyPyramid::from_lat_lon(lat, lon)
                .map_err(|e| format!("INVALID_COORDINATE:{e}"))?;
            h3_pyramid = Some(pyr);
            let mmsi = req.vessel_mmsi.unwrap_or(0);
            if mmsi > 0 {
                let ctx = self
                    .spatial
                    .index_and_correlate_vessel(mmsi, lat, lon)
                    .map_err(|e| format!("CORRELATION_ERR:{e}"))?;
                correlated_vessel = Some(ctx);
            }
            vessels_in_same_h3_res9 = self.spatial.vessels_in_h3_res9(pyr.res9).to_vec();
        }

        Ok(SpatialQueryResponse {
            bbox_berths,
            h3_pyramid,
            correlated_vessel,
            vessels_in_same_h3_res9,
            arena_burst_metrics,
            drained_arena_samples,
            nmea2000_rapid_fix,
            wasi_parsed_positions,
            wasi_parsed_metocean_cells,
        })
    }

    /// Executes multi-path satellite failover selection (`Starlink` -> `VDE-TER` -> `Iridium L-band` -> `VDE-SAT`),
    /// seals a compact `prost` Protobuf + 128-bit `blake3` frame, verifies roundtrip decoding, and emits
    /// a 6-bit IALA VDES ASCII-armored envelope.
    pub fn execute_vdes_sync(&mut self, req: &VdesSyncRequest) -> Result<VdesSyncResponse, String> {
        let seq_id = self.vdes_seq;
        self.vdes_seq = self.vdes_seq.saturating_add(1);
        let epoch_unix_s = now_unix_s();

        let bearer = select_failover_bearer(
            req.starlink_up,
            req.distance_to_shore_nm,
            req.iridium_lband_locked,
        );
        let vdes_channel = match bearer {
            SatcomLinkTier::VdesVdeTer => VdesChannelKind::VdeTer,
            SatcomLinkTier::VdesVdeSat | SatcomLinkTier::IridiumLBandGmdss => {
                VdesChannelKind::VdeSat
            }
            SatcomLinkTier::StarlinkBroadband => VdesChannelKind::Asm12,
        };

        let mut vessels_proto = Vec::with_capacity(req.vessels.len());
        for v in &req.vessels {
            if !(-90.0..=90.0).contains(&v.lat_deg) || !(-180.0..=180.0).contains(&v.lon_deg) {
                return Err("VDES_VESSEL_COORD_OUT_OF_RANGE".to_string());
            }
            vessels_proto.push(VesselDeltaProto {
                mmsi: v.mmsi,
                lat_udeg: (v.lat_deg * 1_000_000.0).round() as i32,
                lon_udeg: (v.lon_deg * 1_000_000.0).round() as i32,
                sog_dkn: (v.sog_knots.max(0.0) * 10.0).round() as u32,
                cog_ddeg: (v.cog_deg.rem_euclid(360.0) * 10.0).round() as u32,
            });
        }

        let mut hazards_proto = Vec::with_capacity(req.hazards.len());
        for h in &req.hazards {
            hazards_proto.push(HazardAlertDeltaProto {
                alert_id: h.alert_id.clone(),
                center_lat_udeg: (h.center_lat_deg * 1_000_000.0).round() as i32,
                center_lon_udeg: (h.center_lon_deg * 1_000_000.0).round() as i32,
                radius_nm: h.radius_nm,
                severity_pct: h.severity_pct.min(100),
            });
        }

        let wire =
            seal_compact_delta_frame(seq_id, epoch_unix_s, bearer, vessels_proto, hazards_proto);
        let decoded = verify_and_decode_compact_delta(&wire)?;
        let armor_slice = &wire[..wire.len().min(32)];
        let vdes_env = encode_vdes_6bit_payload(vdes_channel, req.source_mmsi, armor_slice);

        let mut persisted_weather_cone = false;
        if let Some(ref cone) = req.persist_weather_cone {
            let bytes = serde_json::to_vec_pretty(cone).map_err(|e| e.to_string())?;
            persist_weather_cache_atomic(
                Some(&self.cache_dir),
                "weathernext2_latest_cone.json",
                &bytes,
            )?;
            persisted_weather_cone = true;
        }

        Ok(VdesSyncResponse {
            seq_id,
            selected_bearer: bearer,
            vdes_channel,
            protobuf_wire_bytes: wire.len(),
            protobuf_wire_hex: hex::encode(&wire),
            blake3_tag_hex: hex::encode(&decoded.blake3_tag),
            roundtrip_verified: decoded.seq_id == seq_id,
            decoded_vessel_count: decoded.vessels.len(),
            decoded_hazard_count: decoded.hazards.len(),
            vdes_6bit_envelope: vdes_env,
            persisted_weather_cone,
        })
    }

    /// Loads or parses LOD-2 3D port buildings, terminals, cranes, seamarks, and IHO S-131 facilities
    /// strictly offline when `airgap_strict == true`.
    pub fn query_osm3d_tile(
        &self,
        q: &Osm3dQuery,
        airgap_strict: bool,
    ) -> Result<Osm3dTile, String> {
        if !q.lat.is_finite()
            || !q.lon.is_finite()
            || !(-85.0..=85.0).contains(&q.lat)
            || !(-180.0..=180.0).contains(&q.lon)
        {
            return Err("OSM3D_INVALID_COORDINATES".to_string());
        }
        let (tile_key, clat, clon) = quantize_osm_tile_key(q.lat, q.lon);
        if let Some(ref raw_overpass) = q.overpass_json {
            return parse_overpass_3d_json(raw_overpass.as_bytes(), clat, clon, &tile_key)
                .ok_or_else(|| "OSM3D_INVALID_OVERPASS_JSON".to_string());
        }
        if let Some(ref raw_overture) = q.overture_geojson {
            let buildings = parse_overture_buildings_geojson(
                raw_overture.as_bytes(),
                clat - 0.15,
                clat + 0.15,
                clon - 0.15,
                clon + 0.15,
            );
            return Ok(Osm3dTile {
                tile_key,
                center_lat: clat,
                center_lon: clon,
                fetched_unix_s: now_unix_s(),
                source_name: "OVERTURE_BUILDINGS_GEOJSON".to_string(),
                buildings,
                facilities: Vec::new(),
            });
        }
        Ok(load_or_request_osm_3d_tile(
            &self.cache_dir,
            q.lat,
            q.lon,
            !airgap_strict,
        ))
    }
}

// ─────────────────────── Offline Hydration Helpers ───────────────────────

#[derive(Deserialize)]
struct S131BerthSeed {
    unlocode: String,
    berth_id: String,
    max_loa_m: f64,
    declared_depth_m: f64,
}

fn known_unlocode_coords(unlocode: &str) -> Option<(f64, f64)> {
    match unlocode {
        "TRSEF" => Some((38.1956, 26.7834)),
        "GRSMI" => Some((37.7572, 26.9722)),
        "TRIZM" => Some((38.4361, 27.1478)),
        "GRPIR" => Some((37.9422, 23.6419)),
        "TRIST" => Some((41.0256, 28.9792)),
        "TRMER" => Some((36.8019, 34.6381)),
        "NLRTM" => Some((51.9490, 4.1450)),
        "SGSIN" => Some((1.2644, 103.8222)),
        _ => None,
    }
}

fn build_spatial_berths(cache_dir: &Path, kernel: &HybridMaritimeKernel) -> Vec<SpatialBerthEntry> {
    let mut port_coords: BTreeMap<String, (f64, f64)> = BTreeMap::new();
    for pa in kernel.kuzu.port_authorities.values() {
        if let Ok(cell) = CellIndex::try_from(pa.h3_res7) {
            let ll = LatLng::from(cell);
            port_coords.insert(pa.un_locode.clone(), (ll.lat(), ll.lng()));
        }
    }

    let mut out = Vec::new();
    let s131_path = cache_dir.join("hydrography").join("s131_berths.json");
    if let Ok(raw) = fs::read_to_string(&s131_path) {
        if let Ok(seeds) = serde_json::from_str::<Vec<S131BerthSeed>>(&raw) {
            for (idx, s) in seeds.into_iter().enumerate() {
                if let Some((base_lat, base_lon)) = port_coords
                    .get(&s.unlocode)
                    .copied()
                    .or_else(|| known_unlocode_coords(&s.unlocode))
                {
                    let jitter = (idx as f64) * 0.0004;
                    out.push(SpatialBerthEntry {
                        berth_id: s.berth_id,
                        port_unlocode: s.unlocode,
                        lat_deg: base_lat + jitter,
                        lon_deg: base_lon + jitter,
                        max_loa_m: s.max_loa_m,
                        max_draft_m: s.declared_depth_m,
                        h3_res10: 0,
                    });
                }
            }
        }
    }

    // Also project verified Kuzu BerthPier -> CoastalFacility -> PortAuthority nodes
    for (berth_uid, berth) in &kernel.kuzu.berths {
        if let Some(fac_uid) = kernel.kuzu.berth_to_facility.get(berth_uid) {
            if let Some(fac) = kernel.kuzu.coastal_facilities.get(fac_uid) {
                if let Ok(cell) = CellIndex::try_from(fac.h3_res9) {
                    let ll = LatLng::from(cell);
                    let unlocode = kernel
                        .kuzu
                        .facility_to_authority
                        .get(fac_uid)
                        .and_then(|pa_uid| kernel.kuzu.port_authorities.get(pa_uid))
                        .map(|pa| pa.un_locode.clone())
                        .unwrap_or_else(|| "UNKNW".to_string());
                    out.push(SpatialBerthEntry {
                        berth_id: berth.berth_code.clone(),
                        port_unlocode: unlocode,
                        lat_deg: ll.lat(),
                        lon_deg: ll.lng(),
                        max_loa_m: f64::from(berth.length_m),
                        max_draft_m: f64::from(berth.max_draft_m),
                        h3_res10: 0,
                    });
                }
            }
        }
    }

    out
}

fn load_and_correlate_straits(geo_dir: &Path, pins: &[IngestPin]) -> Vec<StraitCorridorSummary> {
    let path = geo_dir.join("chokepoints_straits.geojson");
    let Ok(raw) = fs::read_to_string(&path) else {
        return Vec::new();
    };
    let Ok(root) = serde_json::from_str::<Value>(&raw) else {
        return Vec::new();
    };
    let Some(features) = root.get("features").and_then(Value::as_array) else {
        return Vec::new();
    };
    let mut out = Vec::with_capacity(features.len());
    for feat in features {
        let Some(props) = feat.get("properties") else {
            continue;
        };
        let id = props
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or("STR-UNKNOWN")
            .to_string();
        let name = props
            .get("nameTr")
            .or_else(|| props.get("name"))
            .and_then(Value::as_str)
            .unwrap_or(&id)
            .to_string();
        let min_width_nm = props
            .get("minWidthNm")
            .and_then(Value::as_f64)
            .unwrap_or(1.0);
        let min_depth_m = props
            .get("minDepthMeters")
            .and_then(Value::as_f64)
            .unwrap_or(20.0);
        let max_current_knots = props
            .get("maxCurrentKnots")
            .and_then(Value::as_f64)
            .unwrap_or(2.0);
        let pilotage_mandatory = props
            .get("pilotageMandatory")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let governing_treaty = props
            .get("governingTreaty")
            .and_then(Value::as_str)
            .unwrap_or("UNCLOS")
            .to_string();

        let coords = feat
            .get("geometry")
            .and_then(|g| g.get("coordinates"))
            .and_then(Value::as_array);
        let (center_lat, center_lon) = if let Some(arr) = coords {
            let mut sum_lat = 0.0;
            let mut sum_lon = 0.0;
            let mut n = 0usize;
            for pt in arr {
                if let Some(pair) = pt.as_array() {
                    if pair.len() >= 2 {
                        if let (Some(lo), Some(la)) = (pair[0].as_f64(), pair[1].as_f64()) {
                            sum_lat += la;
                            sum_lon += lo;
                            n += 1;
                        }
                    }
                }
            }
            if n > 0 {
                (sum_lat / (n as f64), sum_lon / (n as f64))
            } else {
                (0.0, 0.0)
            }
        } else {
            (0.0, 0.0)
        };

        let vessels_within_60nm = pins
            .iter()
            .filter(|p| {
                matches!(p.feed_kind, FeedKind::DigitrafficAis | FeedKind::Nmea0183)
                    && haversine_distance_nm_km(center_lat, center_lon, p.lat_deg, p.lon_deg).0
                        <= 60.0
            })
            .count();

        out.push(StraitCorridorSummary {
            id,
            name,
            center_lat_deg: center_lat,
            center_lon_deg: center_lon,
            min_width_nm,
            min_depth_m,
            max_current_knots,
            pilotage_mandatory,
            governing_treaty,
            vessels_within_60nm,
        });
    }
    out
}

fn load_space_weather_summary(cache_dir: &Path, now_s: u64) -> SpaceWeatherGnssRisk {
    if let Some(fname) = cache_filename_for_feed(FeedKind::NoaaSwpc) {
        if let Ok(raw) = fs::read_to_string(cache_dir.join(fname)) {
            if let Ok((ts, kp)) = parse_noaa_swpc_latest_kp(&raw) {
                return evaluate_space_weather_gnss_ais_risk(&ts, kp, 0.12);
            }
        }
    }
    let (ts_fallback, kp_fallback) =
        load_cached_swpc_kp(cache_dir).unwrap_or_else(|| (format_utc_timestamp(now_s), 2.0));
    evaluate_space_weather_gnss_ais_risk(&ts_fallback, kp_fallback, 0.10)
}

fn evaluate_sar_readiness(
    cache_dir: &Path,
    pins: &[IngestPin],
    now_s: u64,
) -> Vec<SarRescueCandidate> {
    let epirb_path = cache_dir.join("cospas_sarsat_epirb.json");
    let epirb = fs::read_to_string(&epirb_path)
        .ok()
        .and_then(|raw| parse_cospas_sarsat_epirb_json(&raw).ok())
        .unwrap_or(CospasSarsatEpirbAlert {
            beacon_15_hex: "3A4F109C2800000".to_string(),
            mmsi_distress: None,
            lat_deg: 37.942,
            lon_deg: 23.642,
            meosar_location_error_km: 1.5,
            detected_unix_s: now_s,
        });
    rank_nearest_sar_rescue_vessels(&epirb, pins, 3)
}

fn load_destine_summary(cache_dir: &Path) -> Value {
    let path = cache_dir.join("weather").join("destine_bundle.json");
    let feed: DestinEBundledFeed = fs::read_to_string(&path)
        .ok()
        .and_then(|raw| parse_destine_bundle_json(&raw).ok())
        .unwrap_or(DestinEBundledFeed {
            extremes: Vec::new(),
            sea_ice: Vec::new(),
        });
    let ice_classes: Vec<String> = feed
        .sea_ice
        .iter()
        .map(|c| format!("{:?}", c.classify_transit()))
        .collect();
    json!({
        "extremes_count": feed.extremes.len(),
        "sea_ice_cells_count": feed.sea_ice.len(),
        "ice_transit_classes": ice_classes,
    })
}

fn load_earth2_summary(
    cache_dir: &Path,
) -> (Vec<Earth2ForecastCell>, Option<WeatherNext2CycloneCone>) {
    let path = cache_dir.join("weather").join("earth2_forecast.json");
    if let Ok(raw) = fs::read_to_string(&path) {
        if let Ok(cells) = parse_earth2_forecast_json(&raw) {
            let cone = if cells.is_empty() {
                None
            } else {
                Some(earth2_cells_to_72h_cone("EARTH2-COASTAL-72H", &cells))
            };
            return (cells, cone);
        }
    }
    (Vec::new(), None)
}

fn load_satweave_weathernext_summary(
    cache_dir: &Path,
) -> (
    Vec<SatWeavePardigObservation>,
    Option<WeatherNext2CycloneCone>,
    Vec<Wis2NotificationMessage>,
) {
    let weather_dir = cache_dir.join("weather");
    let satweave = fs::read_to_string(weather_dir.join("satweave_pardig.json"))
        .ok()
        .and_then(|raw| parse_satweave_pardig_json(&raw).ok())
        .unwrap_or_default();
    let cone = fs::read_to_string(weather_dir.join("weathernext2_latest_cone.json"))
        .ok()
        .and_then(|raw| parse_weathernext2_cyclone_json(&raw).ok());
    let mut wis2 = Vec::new();
    if let Ok(raw_wis2) = fs::read_to_string(weather_dir.join("wis2_notification.json")) {
        if let Ok(msg) = parse_wis2_notification_json(&raw_wis2) {
            wis2.push(msg);
        }
    }
    (satweave, cone, wis2)
}

#[cfg(test)]
mod tests {
    use super::*;
    use caelus_hybrid_db::duckdb_engine::QueryGuardrails;
    use caelus_hybrid_db::HybridDbPaths;

    #[test]
    fn ingest_orchestrator_wires_all_12_modules_offline_with_zero_network() -> Result<(), String> {
        let tmp = std::env::temp_dir().join(format!("caelus_ingest_orch_{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        let paths = HybridDbPaths::under_data_dir(&tmp);
        let kernel = HybridMaritimeKernel::open_and_verify(
            &paths,
            "ingest-orch-test-secret",
            QueryGuardrails::default(),
        )?;

        let mut orch = IngestOrchestrator::bootstrap(&tmp, &kernel);
        let status = orch.status(true);
        assert_eq!(status.wired_modules.len(), 12);
        assert!(status.airgap_strict);
        assert!(status.ring_exists);

        // Snapshot exercises delta_scheduler, mmap_ring, feeds, ocean_sar_space, destine, earth2, satweave, wasi_parsers
        let snap = orch.build_feeds_snapshot(true);
        assert_eq!(
            snap.get("airgap_strict").and_then(Value::as_bool),
            Some(true)
        );
        assert!(snap.get("straits").and_then(Value::as_array).is_some());

        // Spatial query exercises arena_pipeline + wasi_parsers (NMEA + N2K PGN129025 + Metocean) + spatial_index
        let body = "GPRMC,082500.00,A,3756.5200,N,02338.5200,E,14.8,162.5,111125,,,A";
        let csum = body.bytes().fold(0u8, |a, b| a ^ b);
        let rmc = format!("${body}*{csum:02X}\n");
        let mut pgn = [0u8; 8];
        pgn[0..4].copy_from_slice(&379_420_000i32.to_le_bytes());
        pgn[4..8].copy_from_slice(&236_420_000i32.to_le_bytes());

        let sp = orch.execute_spatial_query(&SpatialQueryRequest {
            min_lat: Some(37.0),
            min_lon: Some(23.0),
            max_lat: Some(39.0),
            max_lon: Some(28.0),
            vessel_mmsi: Some(240111222),
            lat_deg: Some(37.9422),
            lon_deg: Some(23.6419),
            raw_nmea_burst: Some(rmc),
            nmea2000_pgn129025_hex: Some(hex::encode(pgn)),
            metocean_frame: Some(json!([{
                "lat_deg": 37.9422,
                "lon_deg": 23.6419,
                "wind_speed_knots": 19.0,
                "wind_dir_deg": 315.0,
                "significant_wave_height_m": 1.4,
                "visibility_nm": 7.5
            }])),
        })?;
        assert!(sp.h3_pyramid.is_some());
        assert_eq!(sp.wasi_parsed_positions, 1);
        assert_eq!(sp.wasi_parsed_metocean_cells, 1);
        assert!(sp.nmea2000_rapid_fix.is_some());
        assert_eq!(sp.arena_burst_metrics.map(|m| m.accepted_frames), Some(1));

        // VDES + Iridium L-band Protobuf + blake3 roundtrip
        let vdes = orch.execute_vdes_sync(&VdesSyncRequest {
            starlink_up: false,
            distance_to_shore_nm: 120.0,
            iridium_lband_locked: true,
            source_mmsi: 240111222,
            vessels: vec![VesselDeltaInputDto {
                mmsi: 240111222,
                lat_deg: 37.9422,
                lon_deg: 23.6419,
                sog_knots: 14.2,
                cog_deg: 185.0,
            }],
            hazards: vec![HazardDeltaInputDto {
                alert_id: "GALE-AEGEAN-01".to_string(),
                center_lat_deg: 37.8,
                center_lon_deg: 25.4,
                radius_nm: 45,
                severity_pct: 72,
            }],
            persist_weather_cone: None,
        })?;
        assert_eq!(vdes.selected_bearer, SatcomLinkTier::IridiumLBandGmdss);
        assert!(vdes.roundtrip_verified);
        assert_eq!(vdes.decoded_vessel_count, 1);

        // OSM 3D offline tile query + Overpass parser
        let osm = orch.query_osm3d_tile(
            &Osm3dQuery {
                lat: 37.942,
                lon: 23.642,
                overpass_json: Some(r#"{"elements":[]}"#.to_string()),
                overture_geojson: None,
            },
            true,
        )?;
        assert!(osm.tile_key.starts_with("tile_"));

        drop(kernel);
        let _ = fs::remove_dir_all(&tmp);
        Ok(())
    }
}
