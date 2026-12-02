#![deny(unsafe_code)]
#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]

pub mod arena_pipeline;
pub mod delta_scheduler;
pub mod destine_feed;
pub mod earth2_feed;
pub mod feeds;
pub mod mmap_ring;
pub mod ocean_sar_space;
pub mod osm_3d;
pub mod pipeline_hygiene;
pub mod satweave_weathernext;
pub mod spatial_index;
pub mod vdes_iridium_sync;
pub mod wasi_parsers;

pub use delta_scheduler::{
    compute_telemetry_health, ensure_offline_ring_bootstrapped, poll_delta_sources,
    spawn_background_delta_scheduler, spawn_background_delta_scheduler_with_channel,
    DeltaPollConfig, DeltaPollOutcome, DeltaPollState, DeltaSchedulerHandle, DeltaStreamEvent,
    TelemetryHealth, DEFAULT_DELTA_ENDPOINTS,
};

pub use feeds::{
    cache_filename_for_feed, collect_ingest_snapshot, collect_ingest_snapshot_in_dir,
    default_cache_dir, default_ring_path, drain_udp_nmea_pins, fetch_local_nmea_pins,
    fetch_local_nmea_pins_at, format_utc_hm, format_utc_timestamp, load_cached_marine_wave_m,
    load_cached_ndbc_buoys_pins, load_cached_swpc_kp, load_cached_vessel_meta_map,
    load_celestrak_elements, load_or_init_offline_ring, now_unix_s, parse_iso8601_utc_unix,
    parse_ndbc_latest_obs_pins, propagate_elements_at_unix, sample_satellite_orbit_track_latlonalt,
    write_bytes_atomic, FeedDescriptor, FeedKind, PropagatedSatellite3D, VesselStaticMeta,
};
pub use mmap_ring::{
    read_ring_zero_copy, write_ring_snapshot, ArchivedIngestSnapshot, HistoricalTrackPoint,
    IngestPin, MmapRingView,
};
pub use osm_3d::{
    load_or_request_osm_3d_tile, parse_overpass_3d_json, parse_overture_buildings_geojson,
    quantize_osm_tile_key, take_osm_3d_tile_completed_flag, Osm3dBuilding, Osm3dFacility,
    Osm3dFacilityKind, Osm3dTile, OsmBuildingKind, SeamarkLightColor,
};
pub use pipeline_hygiene::{
    deduplicate_ais_deterministic, parse_frame_zerocopy_validated,
    read_versioned_snapshot_verified, verify_coastal_facility_referential_integrity,
    write_versioned_snapshot_atomic, BoundedIngestPipeline, CircuitState, ColumnarAisHistoryBatch,
    FacilityAuthorityBinding, FeedCircuitBreaker, ReferentialIntegrityError, ValidatedAisSample,
    VersionedSnapshotEnvelope, CACHE_ENVELOPE_SCHEMA_VERSION,
};
pub use sgp4::Elements as CelestrakElements;
