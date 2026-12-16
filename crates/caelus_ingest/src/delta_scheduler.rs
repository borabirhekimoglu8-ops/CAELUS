//! Real `O(Delta)` Periodic Scheduler & Conditional HTTP Poller (`ETag` / `If-Modified-Since`).
//!
//! Spawns a genuine background OS thread (`std::thread`) that polls open maritime feeds, skips
//! unchanged `304 Not Modified` / digest-identical sources without rewriting `ingest_ring.rkyv` or
//! waking the UI, and transparently falls back to verified `data/offline_cache/` when offline.

use crate::feeds::{
    cache_filename_for_feed, collect_ingest_snapshot_in_dir, default_ring_path,
    fetch_local_nmea_pins, load_cached_marine_wave_m, load_cached_swpc_kp,
    load_or_init_offline_ring, parse_ndbc_latest_obs_pins, write_bytes_atomic, FeedKind,
    URL_NOAA_NDBC_OBS, URL_NOAA_SWPC_KP, URL_OPEN_METEO_AEGEAN_MARINE,
};
use crate::mmap_ring::{write_ring_snapshot, ArchivedIngestSnapshot};
use crate::satweave_weathernext::{
    build_wis2_mqtt_options, collect_wis2_notifications_sync, persist_weather_cache_atomic,
};
use reqwest::blocking::Client;
use reqwest::header::{ETAG, IF_MODIFIED_SINCE, IF_NONE_MATCH, LAST_MODIFIED};
use reqwest::StatusCode;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::net::{IpAddr, Ipv4Addr};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::Sender;
use std::sync::{Arc, Condvar, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DeltaSourceEndpoint {
    pub id: &'static str,
    pub label: &'static str,
    pub url: &'static str,
    pub feed_kind: FeedKind,
}

/// Canonical 6 JSON real-time open feeds polled conditionally via ETag / If-Modified-Since.
pub const DEFAULT_DELTA_ENDPOINTS: [DeltaSourceEndpoint; 6] = [
    DeltaSourceEndpoint {
        id: "digitraffic_ais",
        label: "Digitraffic Marine AIS",
        url: "https://meri.digitraffic.fi/api/ais/v1/locations",
        feed_kind: FeedKind::DigitrafficAis,
    },
    DeltaSourceEndpoint {
        id: "opensky_adsb",
        label: "OpenSky ADS-B Aegean",
        url:
            "https://opensky-network.org/api/states/all?lamin=35.0&lomin=22.0&lamax=42.0&lomax=30.0",
        feed_kind: FeedKind::OpenSkyAegean,
    },
    DeltaSourceEndpoint {
        id: "celestrak_stations",
        label: "CelesTrak NORAD GP",
        url: "https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=json",
        feed_kind: FeedKind::CelesTrak,
    },
    DeltaSourceEndpoint {
        id: "usgs_seismic",
        label: "USGS Seismic",
        url: "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson",
        feed_kind: FeedKind::UsgsQuake,
    },
    DeltaSourceEndpoint {
        id: "nasa_eonet",
        label: "NASA EONET",
        url: "https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=60",
        feed_kind: FeedKind::NasaEonet,
    },
    DeltaSourceEndpoint {
        id: "noaa_swpc_kp",
        label: "NOAA SWPC Kp-Index",
        url: URL_NOAA_SWPC_KP,
        feed_kind: FeedKind::NoaaSwpc,
    },
];

/// Explicit 3-state telemetry stream health indicator for operator UI badges.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum TelemetryHealth {
    Live,
    Cached,
    Offline,
}

/// Real-time background telemetry update streamed over `std::sync::mpsc::Sender` to `caelus_daemon`.
#[derive(Debug, Clone)]
pub struct DeltaStreamEvent {
    pub snapshot: ArchivedIngestSnapshot,
    pub health: TelemetryHealth,
    pub swpc_kp: f64,
    pub marine_wave_m: Option<f64>,
    pub updated_unix_s: u64,
    pub outcome: DeltaPollOutcome,
}

/// Derives accurate `Live` / `Cached` / `Offline` health without synthetic optimism.
#[must_use]
pub fn compute_telemetry_health(
    network_enabled: bool,
    offline_fallback: bool,
    snapshot: &ArchivedIngestSnapshot,
) -> TelemetryHealth {
    if network_enabled
        && !offline_fallback
        && !snapshot.cached_fallback_used
        && snapshot.live_source_count > 0
    {
        TelemetryHealth::Live
    } else if !snapshot.pins.is_empty() {
        TelemetryHealth::Cached
    } else {
        TelemetryHealth::Offline
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct SourceWatermark {
    pub etag: Option<String>,
    pub last_modified: Option<String>,
    pub body_fnv64: u64,
    pub last_sync_unix_s: u64,
    pub bytes: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct DeltaPollState {
    pub sources: BTreeMap<String, SourceWatermark>,
}

#[derive(Debug, Clone)]
pub struct DeltaPollConfig {
    pub cache_dir: PathBuf,
    pub ring_path: PathBuf,
    pub endpoints: Vec<(String, String, FeedKind)>,
    pub poll_interval: Duration,
    pub initial_delay: Duration,
    pub timeout_ms: u64,
    pub enable_network: bool,
}

impl Default for DeltaPollConfig {
    fn default() -> Self {
        let ring_path = default_ring_path();
        let cache_dir = ring_path
            .parent()
            .unwrap_or_else(|| Path::new("data/offline_cache"))
            .to_path_buf();
        let endpoints = DEFAULT_DELTA_ENDPOINTS
            .iter()
            .map(|e| (e.id.to_string(), e.url.to_string(), e.feed_kind))
            .collect();
        Self {
            cache_dir,
            ring_path,
            endpoints,
            poll_interval: Duration::from_secs(30),
            initial_delay: Duration::ZERO,
            timeout_ms: 4500,
            enable_network: false,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DeltaPollOutcome {
    pub changed_records: usize,
    pub http_304_hits: usize,
    pub offline_fallback: bool,
    pub snapshot_written: bool,
    pub elapsed_ms: u64,
    pub total_pins: usize,
}

fn fnv1a_64(bytes: &[u8]) -> u64 {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for &b in bytes {
        h ^= b as u64;
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    h
}

fn now_unix_s() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(1_760_000_000, |d| d.as_secs())
}

/// Ensures cached `data/offline_cache/ingest_ring.rkyv` exists cleanly if missing or old format.
pub fn ensure_offline_ring_bootstrapped(ring_path: &Path) -> Result<usize, String> {
    if !ring_path.exists() {
        let cache_dir = ring_path
            .parent()
            .unwrap_or_else(|| Path::new("data/offline_cache"));
        let seed = collect_ingest_snapshot_in_dir(cache_dir, false, 200);
        let pins = seed.pins.len();
        let _ = write_ring_snapshot(ring_path, &seed)?;
        return Ok(pins);
    }
    let view = load_or_init_offline_ring(ring_path)?;
    let arch = view.archived()?;
    Ok(arch.pins.len())
}

/// Executes one `O(Delta)` conditional HTTP cycle across configured endpoints.
/// Writes a fresh `rkyv` snapshot strictly when `changed_records > 0` or the ring file does not exist.
pub fn poll_delta_sources(cfg: &DeltaPollConfig, state: &mut DeltaPollState) -> DeltaPollOutcome {
    let started = Instant::now();
    let ring_existed = cfg.ring_path.exists();
    let _ = fs::create_dir_all(&cfg.cache_dir);
    let watermarks_file = cfg.cache_dir.join("ingest_delta_watermarks.json");
    if state.sources.is_empty() && watermarks_file.exists() {
        if let Ok(raw) = fs::read_to_string(&watermarks_file) {
            if let Ok(loaded) = serde_json::from_str::<DeltaPollState>(&raw) {
                *state = loaded;
            }
        }
    }

    let mut changed_records = 0usize;
    let mut http_304_hits = 0usize;
    let mut any_network_ok = false;
    let now = now_unix_s();

    if cfg.enable_network {
        if let Ok(client) = Client::builder()
            .no_proxy()
            .timeout(Duration::from_millis(cfg.timeout_ms.max(150)))
            .connect_timeout(Duration::from_millis(cfg.timeout_ms.clamp(250, 4500)))
            .user_agent("CaelusOS/0.9.2 (Maritime-Space-4D)")
            .gzip(true)
            .local_address(IpAddr::V4(Ipv4Addr::UNSPECIFIED))
            .build()
        {
            for (id, url, kind) in &cfg.endpoints {
                let prev = state.sources.get(id).cloned().unwrap_or_default();
                let mut req = client.get(url);
                if let Some(ref etag) = prev.etag {
                    req = req.header(IF_NONE_MATCH, etag);
                }
                if let Some(ref lm) = prev.last_modified {
                    req = req.header(IF_MODIFIED_SINCE, lm);
                }

                match req.send() {
                    Ok(resp) if resp.status() == StatusCode::NOT_MODIFIED => {
                        http_304_hits += 1;
                        any_network_ok = true;
                        let mut next = prev;
                        next.last_sync_unix_s = now;
                        state.sources.insert(id.clone(), next);
                    }
                    Ok(resp) if resp.status().is_success() => {
                        any_network_ok = true;
                        let etag = resp
                            .headers()
                            .get(ETAG)
                            .and_then(|v| v.to_str().ok())
                            .map(ToString::to_string);
                        let last_mod = resp
                            .headers()
                            .get(LAST_MODIFIED)
                            .and_then(|v| v.to_str().ok())
                            .map(ToString::to_string);
                        if let Ok(bytes) = resp.bytes() {
                            let digest = fnv1a_64(&bytes);
                            let delta = digest != prev.body_fnv64 || etag != prev.etag;
                            if delta {
                                changed_records += 1;
                                if serde_json::from_slice::<serde_json::Value>(&bytes).is_ok() {
                                    let file_name =
                                        cache_filename_for_feed(*kind).unwrap_or("feed_misc.json");
                                    let _ =
                                        write_bytes_atomic(&cfg.cache_dir.join(file_name), &bytes);
                                }
                                if *kind == FeedKind::DigitrafficAis
                                    && url.starts_with("https://meri.digitraffic.fi")
                                    && !cfg.cache_dir.join("digitraffic_vessels.json").exists()
                                {
                                    if let Ok(v_resp) = client
                                        .get("https://meri.digitraffic.fi/api/ais/v1/vessels")
                                        .send()
                                    {
                                        if v_resp.status().is_success() {
                                            if let Ok(vb) = v_resp.bytes() {
                                                if serde_json::from_slice::<serde_json::Value>(&vb)
                                                    .is_ok()
                                                {
                                                    let _ = write_bytes_atomic(
                                                        &cfg.cache_dir
                                                            .join("digitraffic_vessels.json"),
                                                        &vb,
                                                    );
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                            state.sources.insert(
                                id.clone(),
                                SourceWatermark {
                                    etag,
                                    last_modified: last_mod,
                                    body_fnv64: digest,
                                    last_sync_unix_s: now,
                                    bytes: bytes.len() as u64,
                                },
                            );
                        }
                    }
                    _ => {}
                }
            }

            if cfg.endpoints.len() >= DEFAULT_DELTA_ENDPOINTS.len() {
                poll_auxiliary_feeds(
                    &client,
                    cfg,
                    state,
                    now,
                    &mut changed_records,
                    &mut http_304_hits,
                    &mut any_network_ok,
                );
            }
        }

        // Non-blocking local NMEA-0183 probe (127.0.0.1:10110 TCP + UDP)
        if cfg.endpoints.len() >= DEFAULT_DELTA_ENDPOINTS.len() {
            let nmea_pins = fetch_local_nmea_pins(now);
            if !nmea_pins.is_empty() {
                if let Ok(json_bytes) = serde_json::to_vec(&nmea_pins) {
                    let digest = fnv1a_64(&json_bytes);
                    let prev = state.sources.get("nmea_local").cloned().unwrap_or_default();
                    if digest != prev.body_fnv64 {
                        changed_records += 1;
                        let _ = write_bytes_atomic(
                            &cfg.cache_dir.join("feed_nmea_local.json"),
                            &json_bytes,
                        );
                    }
                    state.sources.insert(
                        "nmea_local".to_string(),
                        SourceWatermark {
                            etag: None,
                            last_modified: None,
                            body_fnv64: digest,
                            last_sync_unix_s: now,
                            bytes: json_bytes.len() as u64,
                        },
                    );
                }
                any_network_ok = true;
            }

            // Optional WMO WIS 2.0 MQTT live broker subscription (configured via env or weather/wis2_broker.json)
            if poll_wis2_mqtt_if_configured(&cfg.cache_dir) {
                changed_records += 1;
                any_network_ok = true;
            }
        }
    }

    if any_network_ok
        && (changed_records > 0 || !cfg.cache_dir.join("feed_last_live.json").exists())
    {
        let meta = serde_json::json!({ "last_live_utc_s": now }).to_string();
        let _ = write_bytes_atomic(&cfg.cache_dir.join("feed_last_live.json"), meta.as_bytes());
    }

    let (snapshot_written, total_pins) = if !ring_existed || changed_records > 0 {
        let mut base = collect_ingest_snapshot_in_dir(&cfg.cache_dir, false, cfg.timeout_ms);
        base.epoch_unix_s = now;
        if any_network_ok {
            base.cached_fallback_used = false;
            base.live_source_count = (changed_records + http_304_hits).max(1) as u32;
            base.last_live_utc_s = now;
        }
        let pins_len = base.pins.len();
        let _ = write_ring_snapshot(&cfg.ring_path, &base);
        if let Ok(json) = serde_json::to_vec_pretty(state) {
            let _ = write_bytes_atomic(&watermarks_file, &json);
        }
        (true, pins_len)
    } else {
        let pins_len = ensure_offline_ring_bootstrapped(&cfg.ring_path).unwrap_or(0);
        (false, pins_len)
    };

    DeltaPollOutcome {
        changed_records,
        http_304_hits,
        offline_fallback: !any_network_ok,
        snapshot_written,
        elapsed_ms: started.elapsed().as_millis() as u64,
        total_pins,
    }
}

struct PollTargetSpec<'a> {
    id: &'a str,
    url: &'a str,
    target_path: &'a Path,
}

struct PollBatchCtx<'a> {
    state: &'a mut DeltaPollState,
    now: u64,
    changed_records: &'a mut usize,
    http_304_hits: &'a mut usize,
    any_network_ok: &'a mut bool,
}

fn poll_conditional_bytes_target(
    client: &Client,
    target: PollTargetSpec<'_>,
    ctx: &mut PollBatchCtx<'_>,
    validator: impl Fn(&[u8]) -> bool,
) {
    let prev = ctx
        .state
        .sources
        .get(target.id)
        .cloned()
        .unwrap_or_default();
    let mut req = client.get(target.url);
    if let Some(ref etag) = prev.etag {
        req = req.header(IF_NONE_MATCH, etag);
    }
    if let Some(ref lm) = prev.last_modified {
        req = req.header(IF_MODIFIED_SINCE, lm);
    }
    match req.send() {
        Ok(resp) if resp.status() == StatusCode::NOT_MODIFIED => {
            *ctx.http_304_hits += 1;
            *ctx.any_network_ok = true;
            let mut next = prev;
            next.last_sync_unix_s = ctx.now;
            ctx.state.sources.insert(target.id.to_string(), next);
        }
        Ok(resp) if resp.status().is_success() => {
            *ctx.any_network_ok = true;
            let etag = resp
                .headers()
                .get(ETAG)
                .and_then(|v| v.to_str().ok())
                .map(ToString::to_string);
            let last_mod = resp
                .headers()
                .get(LAST_MODIFIED)
                .and_then(|v| v.to_str().ok())
                .map(ToString::to_string);
            if let Ok(bytes) = resp.bytes() {
                if validator(&bytes) {
                    let digest = fnv1a_64(&bytes);
                    let delta = digest != prev.body_fnv64 || etag != prev.etag;
                    if delta {
                        *ctx.changed_records += 1;
                        let _ = write_bytes_atomic(target.target_path, &bytes);
                    }
                    ctx.state.sources.insert(
                        target.id.to_string(),
                        SourceWatermark {
                            etag,
                            last_modified: last_mod,
                            body_fnv64: digest,
                            last_sync_unix_s: ctx.now,
                            bytes: bytes.len() as u64,
                        },
                    );
                }
            }
        }
        _ => {}
    }
}

#[allow(clippy::too_many_arguments)]
fn poll_auxiliary_feeds(
    client: &Client,
    cfg: &DeltaPollConfig,
    state: &mut DeltaPollState,
    now: u64,
    changed_records: &mut usize,
    http_304_hits: &mut usize,
    any_network_ok: &mut bool,
) {
    let mut ctx = PollBatchCtx {
        state,
        now,
        changed_records,
        http_304_hits,
        any_network_ok,
    };
    let ndbc_path = cfg.cache_dir.join("feed_noaa_ndbc.txt");
    poll_conditional_bytes_target(
        client,
        PollTargetSpec {
            id: "noaa_ndbc",
            url: URL_NOAA_NDBC_OBS,
            target_path: &ndbc_path,
        },
        &mut ctx,
        |b| std::str::from_utf8(b).is_ok_and(|s| !parse_ndbc_latest_obs_pins(s, now).0.is_empty()),
    );

    // Copernicus / Open-Meteo Aegean marine wave & swell JSON
    let wave_path = cfg
        .cache_dir
        .join("weather")
        .join("copernicus_aegean_wave.json");
    poll_conditional_bytes_target(
        client,
        PollTargetSpec {
            id: "openmeteo_marine",
            url: URL_OPEN_METEO_AEGEAN_MARINE,
            target_path: &wave_path,
        },
        &mut ctx,
        |b| serde_json::from_slice::<serde_json::Value>(b).is_ok(),
    );
}

fn poll_wis2_mqtt_if_configured(cache_dir: &Path) -> bool {
    let broker_cfg_path = cache_dir.join("weather").join("wis2_broker.json");
    let (host, port, topic, use_tls) = if let Ok(raw) = fs::read_to_string(&broker_cfg_path) {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
            let h = v
                .get("host")
                .and_then(|x| x.as_str())
                .unwrap_or("")
                .to_string();
            let p = v.get("port").and_then(|x| x.as_u64()).unwrap_or(1883) as u16;
            let t = v
                .get("topic")
                .and_then(|x| x.as_str())
                .unwrap_or("origin/a/wis2/#")
                .to_string();
            let tls = v.get("tls").and_then(|x| x.as_bool()).unwrap_or(false);
            (h, p, t, tls)
        } else {
            return false;
        }
    } else if let Ok(env_host) = std::env::var("CAELUS_WIS2_BROKER") {
        let parts: Vec<&str> = env_host.trim().split(':').collect();
        let h = parts.first().copied().unwrap_or("").to_string();
        let p = parts
            .get(1)
            .and_then(|s| s.parse::<u16>().ok())
            .unwrap_or(1883);
        (h, p, "origin/a/wis2/#".to_string(), p == 8883)
    } else {
        return false;
    };

    if host.is_empty() {
        return false;
    }
    let opts = build_wis2_mqtt_options("caelus-os-wis2", &host, port, use_tls);
    if let Ok(msgs) = collect_wis2_notifications_sync(opts, &topic, 8, 12) {
        if !msgs.is_empty() {
            if let Ok(bytes) = serde_json::to_vec_pretty(&msgs) {
                return persist_weather_cache_atomic(Some(cache_dir), "wis2_latest.json", &bytes)
                    .is_ok();
            }
        }
    }
    false
}

pub struct DeltaSchedulerHandle {
    stop_flag: Arc<AtomicBool>,
    signal: Arc<(Mutex<bool>, Condvar)>,
    join_handle: Option<JoinHandle<()>>,
}

impl DeltaSchedulerHandle {
    /// Signals the scheduler thread to exit promptly and joins it.
    pub fn stop(mut self) {
        self.stop_internal();
    }

    fn stop_internal(&mut self) {
        self.stop_flag.store(true, Ordering::SeqCst);
        let (lock, cv) = &*self.signal;
        if let Ok(mut woken) = lock.lock() {
            *woken = true;
            cv.notify_all();
        }
        if let Some(handle) = self.join_handle.take() {
            let _ = handle.join();
        }
    }
}

impl Drop for DeltaSchedulerHandle {
    fn drop(&mut self) {
        self.stop_internal();
    }
}

/// Starts a real background periodic scheduler thread (`std::thread`).
/// Calls `on_delta(outcome)` strictly when real record changes occur (`changed_records > 0`),
/// keeping the UI idle at `0.0%` GPU on unchanged `304 Not Modified` ticks.
pub fn spawn_background_delta_scheduler<F>(
    cfg: DeltaPollConfig,
    mut on_delta: F,
) -> std::io::Result<DeltaSchedulerHandle>
where
    F: FnMut(DeltaPollOutcome) + Send + 'static,
{
    let stop_flag = Arc::new(AtomicBool::new(false));
    let signal = Arc::new((Mutex::new(false), Condvar::new()));
    let thread_stop = Arc::clone(&stop_flag);
    let thread_signal = Arc::clone(&signal);

    let join_handle = thread::Builder::new()
        .name("caelus-delta-scheduler".to_string())
        .spawn(move || {
            let mut state = DeltaPollState::default();
            if !cfg.initial_delay.is_zero() && !thread_stop.load(Ordering::SeqCst) {
                let (lock, cv) = &*thread_signal;
                if let Ok(guard) = lock.lock() {
                    if let Ok((mut next_guard, _)) = cv.wait_timeout(guard, cfg.initial_delay) {
                        *next_guard = false;
                    }
                } else {
                    thread::sleep(cfg.initial_delay);
                }
            }
            loop {
                if thread_stop.load(Ordering::SeqCst) {
                    break;
                }
                let outcome = poll_delta_sources(&cfg, &mut state);
                if outcome.changed_records > 0
                    || !state.sources.is_empty() && outcome.snapshot_written
                {
                    on_delta(outcome);
                }

                if thread_stop.load(Ordering::SeqCst) {
                    break;
                }
                let (lock, cv) = &*thread_signal;
                if let Ok(guard) = lock.lock() {
                    if let Ok((mut next_guard, _)) = cv.wait_timeout(guard, cfg.poll_interval) {
                        *next_guard = false;
                    }
                } else {
                    thread::sleep(cfg.poll_interval);
                }
            }
        })?;

    Ok(DeltaSchedulerHandle {
        stop_flag,
        signal,
        join_handle: Some(join_handle),
    })
}

fn build_stream_event(cfg: &DeltaPollConfig, outcome: DeltaPollOutcome) -> DeltaStreamEvent {
    let mut snapshot = load_or_init_offline_ring(&cfg.ring_path)
        .ok()
        .and_then(|v| v.to_owned_snapshot().ok())
        .unwrap_or_else(|| collect_ingest_snapshot_in_dir(&cfg.cache_dir, false, cfg.timeout_ms));
    if cfg.enable_network && !outcome.offline_fallback {
        snapshot.cached_fallback_used = false;
        snapshot.live_source_count = snapshot
            .live_source_count
            .max((outcome.changed_records + outcome.http_304_hits).max(1) as u32);
    } else if outcome.offline_fallback || !cfg.enable_network {
        snapshot.cached_fallback_used = true;
    }
    let health = compute_telemetry_health(cfg.enable_network, outcome.offline_fallback, &snapshot);
    let swpc_kp = load_cached_swpc_kp(&cfg.cache_dir).map_or(2.7, |(_, kp)| kp);
    let marine_wave_m = load_cached_marine_wave_m(&cfg.cache_dir);
    DeltaStreamEvent {
        updated_unix_s: snapshot.epoch_unix_s,
        snapshot,
        health,
        swpc_kp,
        marine_wave_m,
        outcome,
    }
}

/// Starts a background poller thread that streams `DeltaStreamEvent` snapshots over an `mpsc::Sender`
/// whenever records change or stream health transitions (`Live` <-> `Cached` <-> `Offline`),
/// invoking `on_wake` to wake the GUI event loop without polling.
pub fn spawn_background_delta_scheduler_with_channel<F>(
    cfg: DeltaPollConfig,
    tx: Sender<DeltaStreamEvent>,
    mut on_wake: F,
) -> std::io::Result<DeltaSchedulerHandle>
where
    F: FnMut() + Send + 'static,
{
    let stop_flag = Arc::new(AtomicBool::new(false));
    let signal = Arc::new((Mutex::new(false), Condvar::new()));
    let thread_stop = Arc::clone(&stop_flag);
    let thread_signal = Arc::clone(&signal);

    let join_handle = thread::Builder::new()
        .name("caelus-delta-mpsc-stream".to_string())
        .spawn(move || {
            let mut state = DeltaPollState::default();
            let mut last_health: Option<TelemetryHealth> = None;

            if !cfg.initial_delay.is_zero() && !thread_stop.load(Ordering::SeqCst) {
                let initial_out = DeltaPollOutcome {
                    changed_records: 0,
                    http_304_hits: 0,
                    offline_fallback: !cfg.enable_network,
                    snapshot_written: false,
                    elapsed_ms: 0,
                    total_pins: 0,
                };
                let initial_ev = build_stream_event(&cfg, initial_out);
                last_health = Some(initial_ev.health);
                if tx.send(initial_ev).is_ok() {
                    on_wake();
                }

                let (lock, cv) = &*thread_signal;
                if let Ok(guard) = lock.lock() {
                    if let Ok((mut next_guard, _)) = cv.wait_timeout(guard, cfg.initial_delay) {
                        *next_guard = false;
                    }
                } else {
                    thread::sleep(cfg.initial_delay);
                }
            }

            let mut first_poll = true;
            loop {
                if thread_stop.load(Ordering::SeqCst) {
                    break;
                }
                let outcome = poll_delta_sources(&cfg, &mut state);
                let ev = build_stream_event(&cfg, outcome);
                let health_changed = last_health != Some(ev.health);
                let should_emit = first_poll
                    || ev.outcome.changed_records > 0
                    || ev.outcome.snapshot_written
                    || health_changed;
                last_health = Some(ev.health);
                first_poll = false;

                if should_emit && tx.send(ev).is_ok() {
                    on_wake();
                }

                if thread_stop.load(Ordering::SeqCst) {
                    break;
                }
                let (lock, cv) = &*thread_signal;
                if let Ok(guard) = lock.lock() {
                    if let Ok((mut next_guard, _)) = cv.wait_timeout(guard, cfg.poll_interval) {
                        *next_guard = false;
                    }
                } else {
                    thread::sleep(cfg.poll_interval);
                }
            }
        })?;

    Ok(DeltaSchedulerHandle {
        stop_flag,
        signal,
        join_handle: Some(join_handle),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::atomic::AtomicUsize;

    #[test]
    fn conditional_etag_returns_304_with_zero_spurious_writes_and_real_timer_wakes_only_on_delta() {
        let tmp_dir =
            std::env::temp_dir().join(format!("caelus_delta_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp_dir);
        let ring_path = tmp_dir.join("ingest_ring.rkyv");

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let server_version = Arc::new(AtomicUsize::new(1));
        let stop_server = Arc::new(AtomicBool::new(false));

        let srv_ver = Arc::clone(&server_version);
        let srv_stop = Arc::clone(&stop_server);
        let server_thread = thread::spawn(move || {
            listener.set_nonblocking(true).unwrap();
            while !srv_stop.load(Ordering::SeqCst) {
                match listener.accept() {
                    Ok((mut stream, _)) => {
                        let _ = stream.set_nonblocking(false);
                        let _ = stream.set_read_timeout(Some(Duration::from_millis(250)));
                        let mut req_bytes = Vec::with_capacity(512);
                        let mut chunk = [0u8; 512];
                        loop {
                            match stream.read(&mut chunk) {
                                Ok(0) => break,
                                Ok(n) => {
                                    req_bytes.extend_from_slice(&chunk[..n]);
                                    if req_bytes.windows(4).any(|w| w == b"\r\n\r\n")
                                        || req_bytes.len() >= 4096
                                    {
                                        break;
                                    }
                                }
                                Err(_) => break,
                            }
                        }
                        let req = String::from_utf8_lossy(&req_bytes);
                        let ver = srv_ver.load(Ordering::SeqCst);
                        let expected_etag = format!("\"v{ver}\"");
                        let if_none_match = req.lines().any(|line| {
                            line.to_ascii_lowercase().starts_with("if-none-match:")
                                && line.contains(&expected_etag)
                        });
                        if if_none_match {
                            let _ = stream.write_all(
                                format!(
                                    "HTTP/1.1 304 Not Modified\r\nETag: {expected_etag}\r\nConnection: close\r\n\r\n"
                                )
                                .as_bytes(),
                            );
                        } else {
                            let body = format!("{{\"ais_vessels\":{}}}", 40 + ver);
                            let _ = stream.write_all(
                                format!(
                                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nETag: {expected_etag}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                                    body.len()
                                )
                                .as_bytes(),
                            );
                        }
                        let _ = stream.flush();
                        let _ = stream.shutdown(std::net::Shutdown::Write);
                    }
                    Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        thread::sleep(Duration::from_millis(5));
                    }
                    Err(_) => break,
                }
            }
        });

        let cfg = DeltaPollConfig {
            cache_dir: tmp_dir.clone(),
            ring_path: ring_path.clone(),
            endpoints: vec![(
                "digitraffic_ais".to_string(),
                format!("http://{addr}/ais"),
                FeedKind::DigitrafficAis,
            )],
            poll_interval: Duration::from_millis(45),
            initial_delay: Duration::ZERO,
            timeout_ms: 400,
            enable_network: true,
        };

        let mut state = DeltaPollState::default();
        // Tick 1: Initial 200 OK with v1 -> delta written
        let o1 = poll_delta_sources(&cfg, &mut state);
        assert_eq!(o1.changed_records, 1);
        assert!(o1.snapshot_written);
        assert!(!o1.offline_fallback);

        // Tick 2: Unchanged server v1 -> If-None-Match -> 304 Not Modified -> 0 changed, 0 snapshot write
        let o2 = poll_delta_sources(&cfg, &mut state);
        assert_eq!(o2.changed_records, 0);
        assert_eq!(o2.http_304_hits, 1);
        assert!(!o2.snapshot_written);

        // Verify background timer thread wakes strictly on v2 mutation
        let wake_count = Arc::new(AtomicUsize::new(0));
        let wake_ref = Arc::clone(&wake_count);
        let scheduler = spawn_background_delta_scheduler(cfg.clone(), move |out| {
            if out.changed_records > 0 {
                wake_ref.fetch_add(1, Ordering::SeqCst);
            }
        })
        .unwrap();

        thread::sleep(Duration::from_millis(100));
        assert_eq!(wake_count.load(Ordering::SeqCst), 0);

        server_version.store(2, Ordering::SeqCst);
        for _ in 0..75 {
            if wake_count.load(Ordering::SeqCst) >= 1 {
                break;
            }
            thread::sleep(Duration::from_millis(20));
        }
        assert!(wake_count.load(Ordering::SeqCst) >= 1);

        scheduler.stop();
        stop_server.store(true, Ordering::SeqCst);
        let _ = server_thread.join();
        let _ = fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn mpsc_delta_stream_transitions_from_live_to_cached_on_outage() {
        let tmp_dir = std::env::temp_dir().join(format!("caelus_mpsc_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp_dir);
        fs::create_dir_all(&tmp_dir).expect("mkdir");

        // Pre-populate Digitraffic cache so offline snapshot retains real cached pins.
        fs::write(
            tmp_dir.join("digitraffic_locations.json"),
            r#"{"type":"FeatureCollection","features":[{"mmsi":271044001,"type":"Feature","geometry":{"type":"Point","coordinates":[26.82,38.19]},"properties":{"sog":12.0,"cog":90.0,"heading":90,"timestampExternal":1760000000000}}]}"#,
        )
        .expect("write ais");

        let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
        let addr = listener.local_addr().expect("addr");
        let stop_server = Arc::new(AtomicBool::new(false));
        let stop_srv = Arc::clone(&stop_server);
        let _ = listener.set_nonblocking(true);

        let srv = thread::spawn(move || {
            while !stop_srv.load(Ordering::SeqCst) {
                match listener.accept() {
                    Ok((mut stream, _)) => {
                        let _ = stream.set_nonblocking(false);
                        let _ = stream.set_read_timeout(Some(Duration::from_millis(250)));
                        let mut buf = [0u8; 512];
                        let _ = stream.read(&mut buf);
                        let body = r#"[{"time_tag":"2026-11-15T10:00:00Z","kp_index":4.67,"estimated_kp":4.67}]"#;
                        let resp = format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                            body.len()
                        );
                        let _ = stream.write_all(resp.as_bytes());
                        let _ = stream.flush();
                        let _ = stream.shutdown(std::net::Shutdown::Write);
                    }
                    Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        thread::sleep(Duration::from_millis(5));
                    }
                    Err(_) => break,
                }
            }
        });

        let ring_path = tmp_dir.join("ingest_ring.rkyv");
        let cfg = DeltaPollConfig {
            cache_dir: tmp_dir.clone(),
            ring_path,
            endpoints: vec![(
                "noaa_swpc_kp".to_string(),
                format!("http://{addr}/kp"),
                FeedKind::NoaaSwpc,
            )],
            poll_interval: Duration::from_millis(40),
            initial_delay: Duration::ZERO,
            timeout_ms: 250,
            enable_network: true,
        };

        let (tx, rx) = std::sync::mpsc::channel();
        let wakes = Arc::new(AtomicUsize::new(0));
        let w_ref = Arc::clone(&wakes);
        let sched = spawn_background_delta_scheduler_with_channel(cfg, tx, move || {
            w_ref.fetch_add(1, Ordering::SeqCst);
        })
        .expect("spawn mpsc");

        let ev_live = rx.recv_timeout(Duration::from_secs(2)).expect("live event");
        assert_eq!(ev_live.health, TelemetryHealth::Live);
        assert!((ev_live.swpc_kp - 4.67).abs() < 0.01);
        assert!(!ev_live.snapshot.pins.is_empty());

        // Cut server and wait for Cached fallback event on next poll cycle
        stop_server.store(true, Ordering::SeqCst);
        let _ = srv.join();

        let mut saw_cached = false;
        for _ in 0..8 {
            if let Ok(ev) = rx.recv_timeout(Duration::from_millis(350)) {
                if ev.health == TelemetryHealth::Cached {
                    saw_cached = true;
                    assert!(!ev.snapshot.pins.is_empty());
                    break;
                }
            }
        }
        assert!(
            saw_cached,
            "expected Live -> Cached mpsc transition on outage"
        );
        // The scheduler sends the event first and calls `on_wake` right after, on its own thread, so
        // the receiver can see the Cached event a moment before the second wake is counted. Wait for
        // the counter (bounded) instead of reading it once.
        let deadline = std::time::Instant::now() + Duration::from_secs(3);
        while wakes.load(Ordering::SeqCst) < 2 && std::time::Instant::now() < deadline {
            thread::sleep(Duration::from_millis(5));
        }
        assert!(wakes.load(Ordering::SeqCst) >= 2);

        sched.stop();
        let _ = fs::remove_dir_all(&tmp_dir);
    }
}
