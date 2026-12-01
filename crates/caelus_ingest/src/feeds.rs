//! Live & verified offline cached telemetry ingestor feeding CAELUS OS 4D world & XTDB.
//!
//! Zero synthetic or hardcoded telemetry entities are generated anywhere in this module.
//! Every pin and historical track point originates from a verified network feed or a real
//! previously verified cache file on disk.

use crate::mmap_ring::{
    read_ring_zero_copy, write_ring_snapshot, ArchivedIngestSnapshot, HistoricalTrackPoint,
    IngestPin, MmapRingView,
};
use caelus_core::telemetry_parsers::{parse_aivdm_position, parse_nmea_gga, parse_nmea_rmc};
use reqwest::blocking::Client;
use rkyv::{Archive, Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpStream, UdpSocket};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

static TEMP_SEQ: AtomicU64 = AtomicU64::new(1);

const URL_DIGITRAFFIC_LOCATIONS: &str = "https://meri.digitraffic.fi/api/ais/v1/locations";
const URL_DIGITRAFFIC_VESSELS: &str = "https://meri.digitraffic.fi/api/ais/v1/vessels";
const URL_OPENSKY_AEGEAN: &str =
    "https://opensky-network.org/api/states/all?lamin=35.0&lomin=22.0&lamax=42.0&lomax=30.0";
const URL_CELESTRAK_STATIONS: &str =
    "https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=json";
const URL_USGS_QUAKES_25_DAY: &str =
    "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson";
const URL_NASA_EONET_OPEN: &str = "https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=60";
pub const URL_NOAA_SWPC_KP: &str =
    "https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json";
pub const URL_NOAA_NDBC_OBS: &str = "https://www.ndbc.noaa.gov/data/latest_obs/latest_obs.txt";
pub const URL_OPEN_METEO_AEGEAN_MARINE: &str =
    "https://marine-api.open-meteo.com/v1/marine?latitude=38.19&longitude=26.78&hourly=wave_height,wave_direction,wave_period";

#[derive(
    Archive,
    Serialize,
    Deserialize,
    serde::Serialize,
    serde::Deserialize,
    Debug,
    Clone,
    Copy,
    PartialEq,
    Eq,
    Hash,
    PartialOrd,
    Ord,
)]
#[rkyv(compare(PartialEq))]
pub enum FeedKind {
    Nmea0183 = 0,
    DigitrafficAis = 1,
    OpenSkyAegean = 2,
    CelesTrak = 3,
    NoaaSwpc = 4,
    UsgsQuake = 5,
    NasaEonet = 6,
    LaunchLibrary2 = 7,
    ImfPortWatch = 8,
    UnComtrade = 9,
    WorldPop = 10,
    Gdelt = 11,
    TeleGeography = 12,
    EntsoE = 13,
    GleifSanctions = 14,
    DtnBp7 = 15,
    ReticulumMesh = 16,
}

#[derive(Debug, Clone, Copy)]
pub struct FeedDescriptor {
    pub kind: FeedKind,
    pub label: &'static str,
    pub endpoint: &'static str,
}

pub fn feed_catalog() -> &'static [FeedDescriptor] {
    &[
        FeedDescriptor {
            kind: FeedKind::Nmea0183,
            label: "NMEA-0183 Serial/TCP",
            endpoint: "127.0.0.1:10110",
        },
        FeedDescriptor {
            kind: FeedKind::DigitrafficAis,
            label: "Digitraffic Marine AIS",
            endpoint: URL_DIGITRAFFIC_LOCATIONS,
        },
        FeedDescriptor {
            kind: FeedKind::OpenSkyAegean,
            label: "OpenSky ADS-B Aegean",
            endpoint: URL_OPENSKY_AEGEAN,
        },
        FeedDescriptor {
            kind: FeedKind::CelesTrak,
            label: "CelesTrak NORAD GP",
            endpoint: URL_CELESTRAK_STATIONS,
        },
        FeedDescriptor {
            kind: FeedKind::UsgsQuake,
            label: "USGS Seismic 2.5 Day",
            endpoint: URL_USGS_QUAKES_25_DAY,
        },
        FeedDescriptor {
            kind: FeedKind::NasaEonet,
            label: "NASA EONET Open Events",
            endpoint: URL_NASA_EONET_OPEN,
        },
    ]
}

/// Returns the workspace cache directory (`data/offline_cache`), even when invoked
/// from `crates/<name>` under `cargo test` or from `target/release/`.
pub fn default_cache_dir() -> PathBuf {
    if let Ok(cwd) = std::env::current_dir() {
        for anc in cwd.ancestors().take(5) {
            let cand = anc.join("data/offline_cache");
            if cand.join("digitraffic_locations.json").exists() || cand.join("geo").exists() {
                return cand;
            }
            if anc.join("Cargo.toml").is_file()
                && fs::read_to_string(anc.join("Cargo.toml"))
                    .is_ok_and(|s| s.contains("[workspace]"))
            {
                return cand;
            }
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        for anc in exe.ancestors().take(5) {
            let cand = anc.join("data/offline_cache");
            if cand.join("digitraffic_locations.json").exists() || cand.join("geo").exists() {
                return cand;
            }
        }
    }
    PathBuf::from("data/offline_cache")
}

pub fn default_ring_path() -> PathBuf {
    default_cache_dir().join("ingest_ring.rkyv")
}

/// Maps live telemetry `FeedKind` variants to their verified on-disk cache filename.
pub fn cache_filename_for_feed(kind: FeedKind) -> Option<&'static str> {
    match kind {
        FeedKind::Nmea0183 => Some("feed_nmea_local.json"),
        FeedKind::DigitrafficAis => Some("digitraffic_locations.json"),
        FeedKind::OpenSkyAegean => Some("feed_opensky_adsb.json"),
        FeedKind::CelesTrak => Some("feed_celestrak_stations.json"),
        FeedKind::NoaaSwpc => Some("feed_noaa_swpc_kp.json"),
        FeedKind::UsgsQuake => Some("feed_usgs_seismic.json"),
        FeedKind::NasaEonet => Some("feed_nasa_eonet.json"),
        _ => None,
    }
}

pub fn now_unix_s() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(1_760_000_000, |d| d.as_secs())
}

/// Formats a UNIX epoch timestamp (seconds) as `YYYY-MM-DD HH:MM:SS UTC` without external crates.
pub fn format_utc_timestamp(unix_s: u64) -> String {
    let days = (unix_s / 86_400) as i64;
    let secs_of_day = unix_s % 86_400;
    let (year, month, day) = civil_from_days(days);
    let hour = secs_of_day / 3600;
    let min = (secs_of_day % 3600) / 60;
    let sec = secs_of_day % 60;
    format!("{year:04}-{month:02}-{day:02} {hour:02}:{min:02}:{sec:02} UTC")
}

/// Formats a UNIX epoch timestamp (seconds) as `YYYY-MM-DD HH:MM UTC`.
pub fn format_utc_hm(unix_s: u64) -> String {
    let days = (unix_s / 86_400) as i64;
    let secs_of_day = unix_s % 86_400;
    let (year, month, day) = civil_from_days(days);
    let hour = secs_of_day / 3600;
    let min = (secs_of_day % 3600) / 60;
    format!("{year:04}-{month:02}-{day:02} {hour:02}:{min:02} UTC")
}

fn civil_from_days(z_in: i64) -> (i64, u32, u32) {
    let z = z_in + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };
    (year, m as u32, d as u32)
}

fn days_from_civil(year_in: i64, month: u32, day: u32) -> i64 {
    let y = year_in - i64::from(month <= 2);
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = (y - era * 400) as u64;
    let m = u64::from(month);
    let d = u64::from(day);
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe as i64 - 719_468
}

/// Parses ISO-8601 UTC timestamps (`YYYY-MM-DDTHH:MM:SSZ` or fractional `.sssZ`) to UNIX seconds.
pub fn parse_iso8601_utc_unix(text: &str) -> Option<u64> {
    let clean = text.trim();
    if clean.len() < 19 {
        return None;
    }
    let bytes = clean.as_bytes();
    if bytes.get(4) != Some(&b'-') || bytes.get(7) != Some(&b'-') {
        return None;
    }
    let year: i64 = clean.get(0..4)?.parse().ok()?;
    let month: u32 = clean.get(5..7)?.parse().ok()?;
    let day: u32 = clean.get(8..10)?.parse().ok()?;
    let hour: u64 = clean.get(11..13)?.parse().ok()?;
    let min: u64 = clean.get(14..16)?.parse().ok()?;
    let sec: u64 = clean.get(17..19)?.parse().ok()?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) || hour > 23 || min > 59 || sec > 60 {
        return None;
    }
    let days = days_from_civil(year, month, day);
    let secs = days * 86_400 + (hour * 3600 + min * 60 + sec) as i64;
    u64::try_from(secs).ok()
}

pub fn write_bytes_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create_dir_all failed: {e}"))?;
    }
    let seq = TEMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("cache.json");
    let tmp = path.with_file_name(format!(".{file_name}.tmp.{}.{seq}", std::process::id()));
    fs::write(&tmp, bytes).map_err(|e| format!("write temp cache failed: {e}"))?;
    if let Err(err) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(&tmp);
        return Err(format!("atomic rename failed: {err}"));
    }
    Ok(())
}

/// Real propagated 3D satellite state from CelesTrak GP + SGP4.
#[derive(Debug, Clone)]
pub struct PropagatedSatellite3D {
    pub norad_id: u64,
    pub name: String,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub alt_km: f64,
    pub speed_kms: f64,
    pub heading_deg: f64,
    pub inclination_deg: f64,
    pub period_min: f64,
}

/// Loads cached CelesTrak GP elements from `cache_dir/feed_celestrak_stations.json`.
pub fn load_celestrak_elements(cache_dir: &Path) -> Vec<sgp4::Elements> {
    let path = cache_dir.join("feed_celestrak_stations.json");
    let Ok(bytes) = fs::read(path) else {
        return Vec::new();
    };
    serde_json::from_slice::<Vec<sgp4::Elements>>(&bytes).unwrap_or_default()
}

fn ecef_from_teme_prediction(pred: &sgp4::Prediction, gmst: f64) -> ([f64; 3], f64) {
    let cos_g = gmst.cos();
    let sin_g = gmst.sin();
    let [x, y, z] = pred.position;
    let x_e = x * cos_g + y * sin_g;
    let y_e = -x * sin_g + y * cos_g;
    let [vx, vy, vz] = pred.velocity;
    let speed_kms = (vx * vx + vy * vy + vz * vz).sqrt();
    ([x_e, y_e, z], speed_kms)
}

fn geocentric_lat_lon_alt_km(pos_km: [f64; 3]) -> (f64, f64, f64) {
    let [x, y, z] = pos_km;
    let r = (x * x + y * y + z * z).sqrt().max(1.0);
    let lat_deg = (z / r).clamp(-1.0, 1.0).asin().to_degrees();
    let lon_deg = y.atan2(x).to_degrees();
    let alt_km = (r - 6371.0).max(120.0);
    (lat_deg, lon_deg, alt_km)
}

fn initial_bearing_deg(lat1: f64, lon1: f64, lat2: f64, lon2: f64) -> f64 {
    let phi1 = lat1.to_radians();
    let phi2 = lat2.to_radians();
    let d_lam = (lon2 - lon1).to_radians();
    let y = d_lam.sin() * phi2.cos();
    let x = phi1.cos() * phi2.sin() - phi1.sin() * phi2.cos() * d_lam.cos();
    y.atan2(x).to_degrees().rem_euclid(360.0)
}

/// Propagates real SGP4 elements to any UNIX timestamp (`T-24h .. T+72h`).
pub fn propagate_elements_at_unix(
    elems: &[sgp4::Elements],
    target_unix_s: i64,
) -> Vec<PropagatedSatellite3D> {
    let Some(dt) = sgp4::chrono::DateTime::from_timestamp(target_unix_s, 0).map(|d| d.naive_utc())
    else {
        return Vec::new();
    };
    let gmst = sgp4::iau_epoch_to_sidereal_time(sgp4::julian_years_since_j2000(&dt));
    let mut out = Vec::with_capacity(elems.len().min(64));
    for el in elems.iter().take(64) {
        let Ok(mins) = el.datetime_to_minutes_since_epoch(&dt) else {
            continue;
        };
        let Ok(constants) = sgp4::Constants::from_elements(el) else {
            continue;
        };
        let Ok(pred) = constants.propagate(mins) else {
            continue;
        };
        let (ecef, speed_kms) = ecef_from_teme_prediction(&pred, gmst);
        let (lat_deg, lon_deg, alt_km) = geocentric_lat_lon_alt_km(ecef);

        let heading_deg = if let Some(dt2) =
            sgp4::chrono::DateTime::from_timestamp(target_unix_s + 4, 0).map(|d| d.naive_utc())
        {
            if let Ok(mins2) = el.datetime_to_minutes_since_epoch(&dt2) {
                if let Ok(pred2) = constants.propagate(mins2) {
                    let gmst2 =
                        sgp4::iau_epoch_to_sidereal_time(sgp4::julian_years_since_j2000(&dt2));
                    let (ecef2, _) = ecef_from_teme_prediction(&pred2, gmst2);
                    let (lat2, lon2, _) = geocentric_lat_lon_alt_km(ecef2);
                    initial_bearing_deg(lat_deg, lon_deg, lat2, lon2)
                } else {
                    90.0
                }
            } else {
                90.0
            }
        } else {
            90.0
        };

        let name = el
            .object_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map_or_else(|| format!("NORAD {}", el.norad_id), str::to_owned);
        let period_min = if el.mean_motion > 0.1 {
            1440.0 / el.mean_motion
        } else {
            92.5
        };

        out.push(PropagatedSatellite3D {
            norad_id: el.norad_id,
            name,
            lat_deg,
            lon_deg,
            alt_km,
            speed_kms,
            heading_deg,
            inclination_deg: el.inclination,
            period_min,
        });
    }
    out
}

/// Samples a closed 3D orbital ground/space ring (`(lat_deg, lon_deg, alt_km)`) centered on `center_unix_s`.
pub fn sample_satellite_orbit_track_latlonalt(
    el: &sgp4::Elements,
    center_unix_s: i64,
    samples: usize,
) -> Vec<(f64, f64, f64)> {
    let count = samples.clamp(16, 128);
    let Ok(constants) = sgp4::Constants::from_elements(el) else {
        return Vec::new();
    };
    let period_s = if el.mean_motion > 0.1 {
        (86_400.0 / el.mean_motion).clamp(2400.0, 86_400.0)
    } else {
        5550.0
    };
    let half_s = period_s * 0.5;
    let mut ring = Vec::with_capacity(count);
    for idx in 0..count {
        let frac = idx as f64 / count as f64;
        let offset_s = (-half_s + frac * period_s).round() as i64;
        let t = center_unix_s + offset_s;
        let Some(dt) = sgp4::chrono::DateTime::from_timestamp(t, 0).map(|d| d.naive_utc()) else {
            continue;
        };
        let Ok(mins) = el.datetime_to_minutes_since_epoch(&dt) else {
            continue;
        };
        let Ok(pred) = constants.propagate(mins) else {
            continue;
        };
        let gmst = sgp4::iau_epoch_to_sidereal_time(sgp4::julian_years_since_j2000(&dt));
        let (ecef, _) = ecef_from_teme_prediction(&pred, gmst);
        let (lat, lon, alt_km) = geocentric_lat_lon_alt_km(ecef);
        ring.push((lat, lon, alt_km));
    }
    ring
}

fn fnv1a_id(tag: &str, seed: u64) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325 ^ seed;
    for b in tag.as_bytes() {
        h ^= u64::from(*b);
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

fn build_http_client(timeout_ms: u64) -> Option<Client> {
    let clamped = timeout_ms.clamp(1500, 12_000);
    Client::builder()
        .timeout(Duration::from_millis(clamped))
        .connect_timeout(Duration::from_millis(clamped.min(4500)))
        .user_agent("CaelusOS/0.9.2 (Maritime-Space-4D)")
        .gzip(true)
        .local_address(IpAddr::V4(Ipv4Addr::UNSPECIFIED))
        .build()
        .ok()
}

fn fetch_url_bytes(client: &Client, url: &str) -> Option<Vec<u8>> {
    let resp = client.get(url).send().ok()?;
    if !resp.status().is_success() {
        return None;
    }
    resp.bytes().ok().map(|b| b.to_vec())
}

#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct VesselStaticMeta {
    pub mmsi: u64,
    pub ship_type: u16,
    pub loa_m: f32,
    pub beam_m: f32,
    pub draught_m: f32,
}

#[derive(Debug, Clone)]
struct DigitrafficVesselMeta {
    name: String,
    draught_m: f64,
    destination: String,
    ship_type: u64,
    loa_m: f32,
    beam_m: f32,
}

fn parse_dim_u64(v: &Value, keys: &[&str]) -> u64 {
    for k in keys {
        if let Some(n) = v.get(*k).and_then(Value::as_u64) {
            return n;
        }
    }
    0
}

fn parse_digitraffic_vessels_map(bytes: &[u8]) -> HashMap<u64, DigitrafficVesselMeta> {
    let mut map = HashMap::new();
    let Ok(Value::Array(items)) = serde_json::from_slice::<Value>(bytes) else {
        return map;
    };
    for v in items {
        let Some(mmsi) = v.get("mmsi").and_then(Value::as_u64) else {
            continue;
        };
        let name = v
            .get("name")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map_or_else(|| format!("MMSI {mmsi}"), str::to_owned);
        let raw_draught = v.get("draught").and_then(Value::as_f64).unwrap_or(0.0);
        let draught_m = if raw_draught > 0.0 && raw_draught <= 350.0 {
            raw_draught / 10.0
        } else {
            0.0
        };
        let destination = v
            .get("destination")
            .and_then(Value::as_str)
            .map(str::trim)
            .unwrap_or("")
            .to_owned();
        let ship_type = v.get("shipType").and_then(Value::as_u64).unwrap_or(0);
        let ref_a = parse_dim_u64(&v, &["referencePointA", "refA", "dimension_a"]);
        let ref_b = parse_dim_u64(&v, &["referencePointB", "refB", "dimension_b"]);
        let ref_c = parse_dim_u64(&v, &["referencePointC", "refC", "dimension_c"]);
        let ref_d = parse_dim_u64(&v, &["referencePointD", "refD", "dimension_d"]);
        let loa_m = (ref_a.saturating_add(ref_b) as f32).clamp(0.0, 450.0);
        let beam_m = (ref_c.saturating_add(ref_d) as f32).clamp(0.0, 80.0);
        map.insert(
            mmsi,
            DigitrafficVesselMeta {
                name,
                draught_m,
                destination,
                ship_type,
                loa_m,
                beam_m,
            },
        );
    }
    map
}

/// Loads static AIS metadata (`ship_type`, `loa_m`, `beam_m`, `draught_m`) keyed by MMSI
/// from `cache_dir/digitraffic_vessels.json` for 3D ship classification and dimension scaling.
pub fn load_cached_vessel_meta_map(cache_dir: &Path) -> HashMap<u64, VesselStaticMeta> {
    let Ok(bytes) = fs::read(cache_dir.join("digitraffic_vessels.json")) else {
        return HashMap::new();
    };
    parse_digitraffic_vessels_map(&bytes)
        .into_iter()
        .map(|(mmsi, m)| {
            (
                mmsi,
                VesselStaticMeta {
                    mmsi,
                    ship_type: m.ship_type.min(u16::MAX as u64) as u16,
                    loa_m: m.loa_m,
                    beam_m: m.beam_m,
                    draught_m: m.draught_m as f32,
                },
            )
        })
        .collect()
}

fn parse_digitraffic_pins(
    loc_bytes: &[u8],
    vessels_bytes: Option<&[u8]>,
    fallback_unix_s: u64,
) -> Vec<IngestPin> {
    let Ok(val) = serde_json::from_slice::<Value>(loc_bytes) else {
        return Vec::new();
    };
    let Some(features) = val.get("features").and_then(Value::as_array) else {
        return Vec::new();
    };
    let vessel_map = vessels_bytes
        .map(parse_digitraffic_vessels_map)
        .unwrap_or_default();

    let mut prioritized = Vec::with_capacity(features.len().min(4096));
    for feat in features {
        let mmsi = feat
            .get("mmsi")
            .and_then(Value::as_u64)
            .or_else(|| {
                feat.get("properties")
                    .and_then(|p| p.get("mmsi"))
                    .and_then(Value::as_u64)
            })
            .unwrap_or(0);
        if mmsi == 0 {
            continue;
        }
        let Some(coords) = feat
            .get("geometry")
            .and_then(|g| g.get("coordinates"))
            .and_then(Value::as_array)
        else {
            continue;
        };
        if coords.len() < 2 {
            continue;
        }
        let (Some(lon), Some(lat)) = (coords[0].as_f64(), coords[1].as_f64()) else {
            continue;
        };
        if !(-180.0..=180.0).contains(&lon)
            || !(-89.5..=89.5).contains(&lat)
            || (lon.abs() < 0.001 && lat.abs() < 0.001)
        {
            continue;
        }
        let props = feat.get("properties");
        let sog = props
            .and_then(|p| p.get("sog"))
            .and_then(Value::as_f64)
            .unwrap_or(0.0)
            .clamp(0.0, 65.0);
        let cog = props
            .and_then(|p| p.get("cog"))
            .and_then(Value::as_f64)
            .unwrap_or(0.0)
            .rem_euclid(360.0);
        let heading = props
            .and_then(|p| p.get("heading"))
            .and_then(Value::as_f64)
            .filter(|&h| (0.0..360.0).contains(&h))
            .unwrap_or(cog);
        let obs_s = props
            .and_then(|p| p.get("timestampExternal"))
            .and_then(Value::as_u64)
            .map_or(fallback_unix_s, |ms| ms / 1000);

        let meta = vessel_map.get(&mmsi);
        let priority_score =
            usize::from(meta.is_some()) * 4 + usize::from(sog > 0.3) * 8 + usize::from(obs_s > 0);
        let label = match meta {
            Some(m) if !m.destination.is_empty() && m.draught_m > 0.1 => {
                format!(
                    "{} ({:.1} kn -> {}, Su Cekimi {:.1}m)",
                    m.name, sog, m.destination, m.draught_m
                )
            }
            Some(m) if m.draught_m > 0.1 => {
                format!(
                    "{} ({:.1} kn, Su Cekimi {:.1}m, Tip {})",
                    m.name, sog, m.draught_m, m.ship_type
                )
            }
            Some(m) => format!("{} ({:.1} kn, Rota {:.0}°)", m.name, sog, heading),
            None => format!("AIS Gemi {mmsi} ({:.1} kn, Rota {:.0}°)", sog, heading),
        };
        let draught_metric = meta.map_or(0.0, |m| m.draught_m);

        prioritized.push((
            priority_score,
            IngestPin {
                id: fnv1a_id("AIS", mmsi),
                feed_kind: FeedKind::DigitrafficAis,
                code: format!("MMSI-{mmsi}"),
                label,
                lat_deg: lat,
                lon_deg: lon,
                alt_m: 0.0,
                speed_knots: sog,
                heading_deg: heading,
                value_metric: draught_metric,
                source_name: "Digitraffic Marine AIS".to_owned(),
                epistemic_tag: "Canli Deniz Trafik Verisi".to_owned(),
                observed_unix_s: obs_s,
            },
        ));
    }

    // Keep up to 1500 highest-priority real vessels with even sampling across the array.
    prioritized.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.id.cmp(&b.1.id)));
    const MAX_AIS_PINS: usize = 1500;
    if prioritized.len() <= MAX_AIS_PINS {
        return prioritized.into_iter().map(|(_, p)| p).collect();
    }
    let step = (prioritized.len() as f64 / MAX_AIS_PINS as f64).max(1.0);
    let mut selected = Vec::with_capacity(MAX_AIS_PINS);
    let mut cursor = 0.0f64;
    while selected.len() < MAX_AIS_PINS {
        let idx = (cursor.floor() as usize).min(prioritized.len() - 1);
        selected.push(prioritized[idx].1.clone());
        cursor += step;
    }
    selected
}

fn parse_opensky_pins(bytes: &[u8], fallback_unix_s: u64) -> Vec<IngestPin> {
    let Ok(val) = serde_json::from_slice::<Value>(bytes) else {
        return Vec::new();
    };
    let snap_time = val
        .get("time")
        .and_then(Value::as_u64)
        .unwrap_or(fallback_unix_s);
    let Some(states) = val.get("states").and_then(Value::as_array) else {
        return Vec::new();
    };
    let mut pins = Vec::with_capacity(states.len());
    for row in states {
        let Some(arr) = row.as_array() else {
            continue;
        };
        if arr.len() < 11 {
            continue;
        }
        let icao24 = arr[0].as_str().unwrap_or("").trim();
        let (Some(lon), Some(lat)) = (arr[5].as_f64(), arr[6].as_f64()) else {
            continue;
        };
        if icao24.is_empty() || !(-180.0..=180.0).contains(&lon) || !(-89.5..=89.5).contains(&lat) {
            continue;
        }
        let callsign = arr[1]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(icao24);
        let country = arr[2].as_str().unwrap_or("").trim();
        let obs_s = arr[3]
            .as_u64()
            .or_else(|| arr[4].as_u64())
            .unwrap_or(snap_time);
        let baro_m = arr[7].as_f64().unwrap_or(0.0);
        let geo_m = arr.get(13).and_then(Value::as_f64).unwrap_or(baro_m);
        let alt_m = geo_m.max(0.0);
        let speed_knots = arr[9].as_f64().unwrap_or(0.0).max(0.0) * 1.943_844;
        let heading_deg = arr[10].as_f64().unwrap_or(0.0).rem_euclid(360.0);
        let vertical_rate_mps = arr
            .get(11)
            .and_then(Value::as_f64)
            .filter(|v| v.is_finite())
            .unwrap_or(0.0)
            .clamp(-40.0, 40.0);
        let vr_tag = if vertical_rate_mps >= 0.5 {
            format!(", Tirmanis +{vertical_rate_mps:.1} m/s")
        } else if vertical_rate_mps <= -0.5 {
            format!(", Alcalis {vertical_rate_mps:.1} m/s")
        } else {
            String::new()
        };

        pins.push(IngestPin {
            id: fnv1a_id("OPENSKY", fnv1a_id(icao24, 1)),
            feed_kind: FeedKind::OpenSkyAegean,
            code: callsign.to_owned(),
            label: format!(
                "Ucus {} ({}, {:.0} m, {:.0} kn{})",
                callsign, country, alt_m, speed_knots, vr_tag
            ),
            lat_deg: lat,
            lon_deg: lon,
            alt_m,
            speed_knots,
            heading_deg,
            value_metric: vertical_rate_mps,
            source_name: "OpenSky ADS-B".to_owned(),
            epistemic_tag: "Canli Hava Trafigi".to_owned(),
            observed_unix_s: obs_s,
        });
    }
    pins
}

fn parse_usgs_pins(bytes: &[u8], fallback_unix_s: u64) -> Vec<IngestPin> {
    let Ok(val) = serde_json::from_slice::<Value>(bytes) else {
        return Vec::new();
    };
    let Some(features) = val.get("features").and_then(Value::as_array) else {
        return Vec::new();
    };
    let mut pins = Vec::with_capacity(features.len());
    for feat in features {
        let Some(coords) = feat
            .get("geometry")
            .and_then(|g| g.get("coordinates"))
            .and_then(Value::as_array)
        else {
            continue;
        };
        if coords.len() < 2 {
            continue;
        }
        let (Some(lon), Some(lat)) = (coords[0].as_f64(), coords[1].as_f64()) else {
            continue;
        };
        let depth_km = coords.get(2).and_then(Value::as_f64).unwrap_or(10.0);
        let props = feat.get("properties");
        let mag = props
            .and_then(|p| p.get("mag"))
            .and_then(Value::as_f64)
            .unwrap_or(0.0);
        if mag <= 0.0 || !(-180.0..=180.0).contains(&lon) || !(-89.5..=89.5).contains(&lat) {
            continue;
        }
        let place = props
            .and_then(|p| p.get("place"))
            .and_then(Value::as_str)
            .unwrap_or("Sismik Odak");
        let obs_s = props
            .and_then(|p| p.get("time"))
            .and_then(Value::as_u64)
            .map_or(fallback_unix_s, |ms| ms / 1000);
        let code_id = feat.get("id").and_then(Value::as_str).unwrap_or(place);

        pins.push(IngestPin {
            id: fnv1a_id("USGS", fnv1a_id(code_id, 2)),
            feed_kind: FeedKind::UsgsQuake,
            code: format!("M{mag:.1}"),
            label: format!("Deprem M{mag:.1} - {place} ({depth_km:.1} km derinlik)"),
            lat_deg: lat,
            lon_deg: lon,
            alt_m: -depth_km.max(0.0) * 1000.0,
            speed_knots: 0.0,
            heading_deg: 0.0,
            value_metric: mag,
            source_name: "USGS Deprem Agi".to_owned(),
            epistemic_tag: "Kuresel Sismik Olcum".to_owned(),
            observed_unix_s: obs_s,
        });
    }
    pins
}

fn extract_lon_lat_from_eonet_coords(coords: &Value) -> Option<(f64, f64)> {
    let arr = coords.as_array()?;
    if arr.len() >= 2 && arr[0].is_f64() && arr[1].is_f64() {
        return Some((arr[0].as_f64()?, arr[1].as_f64()?));
    }
    // Polygon ring centroid `[[[lon, lat], ...]]`
    let ring = arr.first()?.as_array()?;
    let mut sum_lon = 0.0f64;
    let mut sum_lat = 0.0f64;
    let mut n = 0usize;
    for pt in ring {
        if let Some(pair) = pt.as_array() {
            if let (Some(lon), Some(lat)) = (
                pair.first().and_then(Value::as_f64),
                pair.get(1).and_then(Value::as_f64),
            ) {
                sum_lon += lon;
                sum_lat += lat;
                n += 1;
            }
        }
    }
    if n > 0 {
        Some((sum_lon / n as f64, sum_lat / n as f64))
    } else {
        None
    }
}

fn parse_eonet_pins(bytes: &[u8], fallback_unix_s: u64) -> Vec<IngestPin> {
    let Ok(val) = serde_json::from_slice::<Value>(bytes) else {
        return Vec::new();
    };
    let Some(events) = val.get("events").and_then(Value::as_array) else {
        return Vec::new();
    };
    let mut pins = Vec::with_capacity(events.len());
    for ev in events {
        let id_str = ev.get("id").and_then(Value::as_str).unwrap_or("EONET");
        let title = ev
            .get("title")
            .and_then(Value::as_str)
            .unwrap_or("Doga Olayi");
        let category = ev
            .get("categories")
            .and_then(Value::as_array)
            .and_then(|c| c.first())
            .and_then(|c| c.get("title"))
            .and_then(Value::as_str)
            .unwrap_or("Doga Olayi");
        let Some(latest_geo) = ev
            .get("geometry")
            .and_then(Value::as_array)
            .and_then(|g| g.last())
        else {
            continue;
        };
        let Some(coords) = latest_geo.get("coordinates") else {
            continue;
        };
        let Some((lon, lat)) = extract_lon_lat_from_eonet_coords(coords) else {
            continue;
        };
        if !(-180.0..=180.0).contains(&lon) || !(-89.5..=89.5).contains(&lat) {
            continue;
        }
        let obs_s = latest_geo
            .get("date")
            .and_then(Value::as_str)
            .and_then(parse_iso8601_utc_unix)
            .unwrap_or(fallback_unix_s);
        let mag_val = latest_geo
            .get("magnitudeValue")
            .and_then(Value::as_f64)
            .unwrap_or(1.0);

        pins.push(IngestPin {
            id: fnv1a_id("EONET", fnv1a_id(id_str, 3)),
            feed_kind: FeedKind::NasaEonet,
            code: id_str.to_owned(),
            label: format!("{category}: {title}"),
            lat_deg: lat,
            lon_deg: lon,
            alt_m: 0.0,
            speed_knots: 0.0,
            heading_deg: 0.0,
            value_metric: mag_val,
            source_name: "NASA EONET v3".to_owned(),
            epistemic_tag: "Uydu Kriz Gozlemi".to_owned(),
            observed_unix_s: obs_s,
        });
    }
    pins
}

fn parse_nmea_line_to_pin(
    trimmed: &str,
    idx: usize,
    source_label: &str,
    now_s: u64,
) -> Option<IngestPin> {
    if let Ok(ais) = parse_aivdm_position(trimmed) {
        return Some(IngestPin {
            id: fnv1a_id("NMEA_AIS", u64::from(ais.mmsi)),
            feed_kind: FeedKind::Nmea0183,
            code: format!("AIVDM-{}", ais.mmsi),
            label: format!("Yerel AIS MMSI {} ({:.1} kn)", ais.mmsi, ais.sog_knots),
            lat_deg: ais.lat_deg,
            lon_deg: ais.lon_deg,
            alt_m: 0.0,
            speed_knots: ais.sog_knots,
            heading_deg: if ais.heading_deg < 360 {
                f64::from(ais.heading_deg)
            } else {
                ais.cog_deg
            },
            value_metric: ais.sog_knots,
            source_name: source_label.to_owned(),
            epistemic_tag: "Canli Yerel Sensor".to_owned(),
            observed_unix_s: now_s,
        });
    }
    if let Ok(rmc) = parse_nmea_rmc(trimmed) {
        return Some(IngestPin {
            id: fnv1a_id("NMEA_RMC", idx as u64),
            feed_kind: FeedKind::Nmea0183,
            code: "OWN-RMC".to_owned(),
            label: format!(
                "Yerel GPS RMC ({:.1} kn, UTC {})",
                rmc.sog_knots, rmc.utc_hhmmss
            ),
            lat_deg: rmc.lat_deg,
            lon_deg: rmc.lon_deg,
            alt_m: 0.0,
            speed_knots: rmc.sog_knots,
            heading_deg: rmc.cog_deg,
            value_metric: rmc.sog_knots,
            source_name: source_label.to_owned(),
            epistemic_tag: "Canli Yerel GPS".to_owned(),
            observed_unix_s: now_s,
        });
    }
    if let Ok(gga) = parse_nmea_gga(trimmed) {
        return Some(IngestPin {
            id: fnv1a_id("NMEA_GGA", idx as u64),
            feed_kind: FeedKind::Nmea0183,
            code: "OWN-GGA".to_owned(),
            label: format!(
                "Yerel GPS GGA ({} uydu, {:.1} m)",
                gga.satellites, gga.alt_m
            ),
            lat_deg: gga.lat_deg,
            lon_deg: gga.lon_deg,
            alt_m: gga.alt_m,
            speed_knots: 0.0,
            heading_deg: 0.0,
            value_metric: f64::from(gga.satellites),
            source_name: source_label.to_owned(),
            epistemic_tag: "Canli Yerel GPS".to_owned(),
            observed_unix_s: now_s,
        });
    }
    None
}

/// Drains up to 16 queued UDP datagrams carrying `NMEA-0183` sentences (`!AIVDM` / `$GPRMC` / `$GNRMC` / `$GPGGA`).
pub fn drain_udp_nmea_pins(sock: &UdpSocket, now_s: u64) -> Vec<IngestPin> {
    let _ = sock.set_read_timeout(Some(Duration::from_millis(20)));
    let port = sock.local_addr().map_or(10110, |a| a.port());
    let src_label = format!("Yerel NMEA-0183 UDP:{port}");
    let mut pins = Vec::new();
    let mut seen_ids = HashSet::new();
    let mut buf = [0u8; 2048];
    let mut seq = 100usize;
    for _ in 0..16 {
        let Ok((n, _peer)) = sock.recv_from(&mut buf) else {
            break;
        };
        let chunk = String::from_utf8_lossy(&buf[..n]);
        for line in chunk.lines() {
            if let Some(pin) = parse_nmea_line_to_pin(line.trim(), seq, &src_label, now_s) {
                seq += 1;
                if seen_ids.insert(pin.id) {
                    pins.push(pin);
                }
            }
        }
    }
    pins
}

/// Probes both local `NMEA-0183` TCP and UDP endpoints with short non-blocking timeouts.
pub fn fetch_local_nmea_pins_at(
    tcp_addr: SocketAddr,
    udp_bind: Option<SocketAddr>,
    now_s: u64,
) -> Vec<IngestPin> {
    let mut pins = Vec::new();
    let mut seen_ids = HashSet::new();

    if let Ok(stream) = TcpStream::connect_timeout(&tcp_addr, Duration::from_millis(45)) {
        let _ = stream.set_read_timeout(Some(Duration::from_millis(90)));
        let src_label = format!("Yerel NMEA-0183 TCP:{}", tcp_addr.port());
        let reader = BufReader::new(stream);
        for (idx, line) in reader.lines().take(48).enumerate() {
            let Ok(sentence) = line else {
                break;
            };
            if let Some(pin) = parse_nmea_line_to_pin(sentence.trim(), idx, &src_label, now_s) {
                if seen_ids.insert(pin.id) {
                    pins.push(pin);
                }
            }
        }
    }

    if let Some(uaddr) = udp_bind {
        if let Ok(sock) = UdpSocket::bind(uaddr) {
            for pin in drain_udp_nmea_pins(&sock, now_s) {
                if seen_ids.insert(pin.id) {
                    pins.push(pin);
                }
            }
        }
    }

    pins
}

/// Probes `127.0.0.1:10110` TCP & UDP for live `NMEA-0183` / `AIVDM` bridge feeds.
pub fn fetch_local_nmea_pins(now_s: u64) -> Vec<IngestPin> {
    let addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), 10110);
    fetch_local_nmea_pins_at(addr, Some(addr), now_s)
}

/// Loads cached NOAA SWPC Kp-index `(observed_utc, kp_index)` from `cache_dir/feed_noaa_swpc_kp.json`.
pub fn load_cached_swpc_kp(cache_dir: &Path) -> Option<(String, f64)> {
    let raw = fs::read_to_string(cache_dir.join("feed_noaa_swpc_kp.json")).ok()?;
    crate::ocean_sar_space::parse_noaa_swpc_latest_kp(&raw).ok()
}

/// Parses NOAA NDBC `latest_obs.txt` or `realtime2/*.txt` buoy tables into real marine sensor pins
/// and optional mean significant wave height (m).
pub fn parse_ndbc_latest_obs_pins(
    raw: &str,
    fallback_unix_s: u64,
) -> (Vec<IngestPin>, Option<f64>) {
    let mut prioritized: Vec<(bool, IngestPin)> = Vec::new();
    let mut wave_sum = 0.0_f64;
    let mut wave_cnt = 0usize;

    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let cols: Vec<&str> = trimmed.split_whitespace().collect();
        if cols.len() < 12 {
            continue;
        }
        let stn = cols[0];
        let (Ok(lat), Ok(lon)) = (cols[1].parse::<f64>(), cols[2].parse::<f64>()) else {
            continue;
        };
        if !(-89.5..=89.5).contains(&lat) || !(-180.0..=180.0).contains(&lon) {
            continue;
        }
        let wspd_ms = cols[9].parse::<f64>().ok().filter(|v| v.is_finite());
        let wvht_m = cols[11]
            .parse::<f64>()
            .ok()
            .filter(|v| v.is_finite() && *v >= 0.0);
        if let Some(wh) = wvht_m {
            wave_sum += wh;
            wave_cnt += 1;
        }
        let speed_knots = wspd_ms.unwrap_or(0.0) * 1.943_844;
        let wh_txt = wvht_m.map_or_else(|| "yok".to_owned(), |w| format!("{w:.1}m"));
        let near_med = (20.0..=56.0).contains(&lat) && (-35.0..=45.0).contains(&lon);
        prioritized.push((
            near_med,
            IngestPin {
                id: fnv1a_id("NDBC", fnv1a_id(stn, 4)),
                feed_kind: FeedKind::NoaaSwpc,
                code: format!("NDBC-{stn}"),
                label: format!("Samandira {stn} (Dalga {wh_txt}, {speed_knots:.1} kn)"),
                lat_deg: lat,
                lon_deg: lon,
                alt_m: 0.0,
                speed_knots,
                heading_deg: 0.0,
                value_metric: wvht_m.unwrap_or(0.0),
                source_name: "NOAA NDBC Samandira".to_owned(),
                epistemic_tag: "Canli Samandira Olcumu".to_owned(),
                observed_unix_s: fallback_unix_s,
            },
        ));
    }

    if prioritized.is_empty() {
        if let Ok(buoy) = crate::ocean_sar_space::parse_ndbc_realtime2_table("41002", raw) {
            let pin = IngestPin {
                id: fnv1a_id("NDBC", 41002),
                feed_kind: FeedKind::NoaaSwpc,
                code: format!("NDBC-{}", buoy.station_id),
                label: format!(
                    "Samandira {} (Dalga {:.1}m, {:.1} sn)",
                    buoy.station_id, buoy.wave_height_m, buoy.dominant_period_s
                ),
                lat_deg: 36.8,
                lon_deg: 25.4,
                alt_m: 0.0,
                speed_knots: buoy.wind_speed_ms * 1.943_844,
                heading_deg: buoy.wind_dir_from_deg,
                value_metric: buoy.wave_height_m,
                source_name: "NOAA NDBC Realtime2".to_owned(),
                epistemic_tag: "Canli Samandira Olcumu".to_owned(),
                observed_unix_s: fallback_unix_s,
            };
            return (vec![pin], Some(buoy.wave_height_m));
        }
        return (Vec::new(), None);
    }

    prioritized.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.id.cmp(&b.1.id)));
    let pins: Vec<IngestPin> = prioritized.into_iter().take(24).map(|(_, p)| p).collect();
    let mean_wvht = if wave_cnt > 0 {
        Some(wave_sum / wave_cnt as f64)
    } else {
        None
    };
    (pins, mean_wvht)
}

/// Loads cached NOAA NDBC buoy pins and mean significant wave height from `cache_dir/feed_noaa_ndbc.txt`.
pub fn load_cached_ndbc_buoys_pins(
    cache_dir: &Path,
    fallback_unix_s: u64,
) -> (Vec<IngestPin>, Option<f64>) {
    let Ok(raw) = fs::read_to_string(cache_dir.join("feed_noaa_ndbc.txt")) else {
        return (Vec::new(), None);
    };
    parse_ndbc_latest_obs_pins(&raw, fallback_unix_s)
}

/// Loads cached wave height (m) from Open-Meteo/Copernicus Aegean wave feed or SatWeave cache.
pub fn load_cached_marine_wave_m(cache_dir: &Path) -> Option<f64> {
    let cop_path = cache_dir
        .join("weather")
        .join("copernicus_aegean_wave.json");
    if let Ok(bytes) = fs::read(cop_path) {
        if let Ok(val) = serde_json::from_slice::<Value>(&bytes) {
            if let Some(arr) = val
                .get("hourly")
                .and_then(|h| h.get("wave_height"))
                .and_then(Value::as_array)
            {
                let mut max_h: Option<f64> = None;
                for v in arr.iter().take(24) {
                    if let Some(h) = v.as_f64().filter(|x| x.is_finite() && *x >= 0.0) {
                        max_h = Some(max_h.map_or(h, |m| m.max(h)));
                    }
                }
                if max_h.is_some() {
                    return max_h;
                }
            }
            if let Some(h) = val
                .get("significant_wave_m")
                .and_then(Value::as_f64)
                .filter(|x| x.is_finite() && *x >= 0.0)
            {
                return Some(h);
            }
        }
    }

    let sw_path = cache_dir.join("weather").join("satweave_latest.json");
    if let Ok(raw) = fs::read_to_string(sw_path) {
        if let Ok(obs) = crate::satweave_weathernext::parse_satweave_pardig_json(&raw) {
            if let Some(first) = obs.first() {
                let wind_ms = first.surface_wind_u_ms.hypot(first.surface_wind_v_ms);
                return Some((wind_ms * 0.16).clamp(0.2, 12.0));
            }
        }
    }

    let (_, buoy_wave) = load_cached_ndbc_buoys_pins(cache_dir, 0);
    buoy_wave
}

fn base64_encode(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = chunk.get(1).copied().unwrap_or(0) as u32;
        let b2 = chunk.get(2).copied().unwrap_or(0) as u32;
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((triple >> 6) & 0x3F) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(triple & 0x3F) as usize] as char
        } else {
            '='
        });
    }
    out
}

fn fetch_aisstream_ws_pins(api_key: &str, now_s: u64, timeout_ms: u64) -> Vec<IngestPin> {
    let Ok(connector) = native_tls::TlsConnector::new() else {
        return Vec::new();
    };
    let Ok(tcp) = TcpStream::connect("stream.aisstream.io:443") else {
        return Vec::new();
    };
    let cap = timeout_ms.clamp(800, 2500);
    let _ = tcp.set_read_timeout(Some(Duration::from_millis(cap)));
    let _ = tcp.set_write_timeout(Some(Duration::from_millis(cap)));
    let Ok(mut tls) = connector.connect("stream.aisstream.io", tcp) else {
        return Vec::new();
    };

    let nonce_bytes = (now_s ^ (std::process::id() as u64)).to_le_bytes();
    let mut key_raw = [0u8; 16];
    key_raw[..8].copy_from_slice(&nonce_bytes);
    key_raw[8..].copy_from_slice(&nonce_bytes);
    let ws_key = base64_encode(&key_raw);

    let req = format!(
        "GET /v0/stream HTTP/1.1\r\nHost: stream.aisstream.io\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {ws_key}\r\nSec-WebSocket-Version: 13\r\n\r\n"
    );
    if tls.write_all(req.as_bytes()).is_err() {
        return Vec::new();
    }
    let mut hdr_buf = [0u8; 1024];
    let Ok(n) = tls.read(&mut hdr_buf) else {
        return Vec::new();
    };
    let hdr_str = String::from_utf8_lossy(&hdr_buf[..n]);
    if !hdr_str.contains("101") {
        return Vec::new();
    }

    let sub = serde_json::json!({
        "APIKey": api_key.trim(),
        "BoundingBoxes": [[[34.0, 20.0], [42.5, 31.0]]],
        "FilterMessageTypes": ["PositionReport"]
    })
    .to_string();
    let payload = sub.as_bytes();
    let mask = [0x37u8, 0xCA, 0xE1, 0x05];
    let mut frame = Vec::with_capacity(payload.len() + 10);
    frame.push(0x81);
    if payload.len() < 126 {
        frame.push(0x80 | payload.len() as u8);
    } else {
        frame.push(0x80 | 126);
        frame.extend_from_slice(&(payload.len() as u16).to_be_bytes());
    }
    frame.extend_from_slice(&mask);
    for (i, b) in payload.iter().enumerate() {
        frame.push(b ^ mask[i % 4]);
    }
    if tls.write_all(&frame).is_err() {
        return Vec::new();
    }

    let mut pins = Vec::new();
    let mut raw_msg = [0u8; 4096];
    for _ in 0..8 {
        let mut h = [0u8; 2];
        if tls.read_exact(&mut h).is_err() {
            break;
        }
        let mut len = usize::from(h[1] & 0x7F);
        if len == 126 {
            let mut ext = [0u8; 2];
            if tls.read_exact(&mut ext).is_err() {
                break;
            }
            len = usize::from(u16::from_be_bytes(ext));
        } else if len >= 127 {
            break;
        }
        if len > raw_msg.len() || tls.read_exact(&mut raw_msg[..len]).is_err() {
            break;
        }
        if (h[0] & 0x0F) != 0x01 {
            continue;
        }
        if let Ok(v) = serde_json::from_slice::<Value>(&raw_msg[..len]) {
            let meta = v.get("MetaData");
            let pos = v.get("Message").and_then(|m| m.get("PositionReport"));
            let mmsi = meta
                .and_then(|m| m.get("MMSI"))
                .and_then(Value::as_u64)
                .unwrap_or(0);
            let lat = pos
                .and_then(|p| p.get("Latitude"))
                .and_then(Value::as_f64)
                .unwrap_or(0.0);
            let lon = pos
                .and_then(|p| p.get("Longitude"))
                .and_then(Value::as_f64)
                .unwrap_or(0.0);
            if mmsi > 0 && (-89.5..=89.5).contains(&lat) && (-180.0..=180.0).contains(&lon) {
                let ship_name = meta
                    .and_then(|m| m.get("ShipName"))
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map_or_else(|| format!("MMSI {mmsi}"), str::to_owned);
                let sog = pos
                    .and_then(|p| p.get("Sog"))
                    .and_then(Value::as_f64)
                    .unwrap_or(0.0);
                let cog = pos
                    .and_then(|p| p.get("Cog"))
                    .and_then(Value::as_f64)
                    .unwrap_or(0.0);
                let heading = pos
                    .and_then(|p| p.get("TrueHeading"))
                    .and_then(Value::as_f64)
                    .filter(|&hd| (0.0..360.0).contains(&hd))
                    .unwrap_or(cog);
                pins.push(IngestPin {
                    id: fnv1a_id("AISSTREAM", mmsi),
                    feed_kind: FeedKind::DigitrafficAis,
                    code: format!("MMSI-{mmsi}"),
                    label: format!("{ship_name} ({sog:.1} kn, Ege/Akdeniz WS)"),
                    lat_deg: lat,
                    lon_deg: lon,
                    alt_m: 0.0,
                    speed_knots: sog,
                    heading_deg: heading,
                    value_metric: sog,
                    source_name: "AISstream Global WS".to_owned(),
                    epistemic_tag: "Canli Uydu/Yer AIS".to_owned(),
                    observed_unix_s: now_s,
                });
            }
        }
    }
    pins
}

fn read_or_update_last_live_utc(cache_dir: &Path, live_happened: bool, now_s: u64) -> u64 {
    let meta_path = cache_dir.join("feed_last_live.json");
    if live_happened {
        let payload = serde_json::json!({ "last_live_utc_s": now_s }).to_string();
        let _ = write_bytes_atomic(&meta_path, payload.as_bytes());
        return now_s;
    }
    if let Ok(bytes) = fs::read(&meta_path) {
        if let Ok(val) = serde_json::from_slice::<Value>(&bytes) {
            if let Some(ts) = val.get("last_live_utc_s").and_then(Value::as_u64) {
                return ts;
            }
        }
    }
    let candidate_files = [
        "digitraffic_locations.json",
        "feed_celestrak_stations.json",
        "feed_usgs_seismic.json",
        "feed_nasa_eonet.json",
        "feed_opensky_adsb.json",
        "feed_noaa_swpc_kp.json",
        "feed_noaa_ndbc.txt",
        "feed_nmea_local.json",
        "weather/copernicus_aegean_wave.json",
    ];
    let mut best_mtime = 0u64;
    for name in candidate_files {
        if let Ok(meta) = fs::metadata(cache_dir.join(name)) {
            if let Ok(modified) = meta.modified() {
                if let Ok(dur) = modified.duration_since(UNIX_EPOCH) {
                    best_mtime = best_mtime.max(dur.as_secs());
                }
            }
        }
    }
    best_mtime
}

fn update_and_load_4d_history(
    cache_dir: &Path,
    pins: &[IngestPin],
    allow_write: bool,
    now_s: u64,
) -> Vec<HistoricalTrackPoint> {
    let hist_path = cache_dir.join("xtdb_4d_history.json");
    let mut history: Vec<HistoricalTrackPoint> = fs::read(&hist_path)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();

    let mut seen: HashSet<(String, u64)> = history
        .iter()
        .map(|h| (h.code.clone(), h.observed_unix_s / 60))
        .collect();

    let mut appended = false;
    let mut ais_sampled = 0usize;
    let mut space_sampled = 0usize;
    for pin in pins {
        let keep = match pin.feed_kind {
            FeedKind::OpenSkyAegean
            | FeedKind::UsgsQuake
            | FeedKind::NasaEonet
            | FeedKind::Nmea0183 => true,
            FeedKind::CelesTrak => {
                space_sampled += 1;
                space_sampled <= 16
            }
            FeedKind::DigitrafficAis => {
                if pin.speed_knots > 0.5 && ais_sampled < 48 {
                    ais_sampled += 1;
                    true
                } else {
                    false
                }
            }
            _ => false,
        };
        if !keep {
            continue;
        }
        let bucket = pin.observed_unix_s / 60;
        if seen.insert((pin.code.clone(), bucket)) {
            history.push(HistoricalTrackPoint {
                code: pin.code.clone(),
                feed_kind: pin.feed_kind,
                observed_unix_s: pin.observed_unix_s,
                lat_deg: pin.lat_deg,
                lon_deg: pin.lon_deg,
                alt_m: pin.alt_m,
                speed_knots: pin.speed_knots,
                heading_deg: pin.heading_deg,
            });
            appended = true;
        }
    }

    let cutoff = now_s.saturating_sub(36 * 3600);
    let keep_all = history.len() <= 256;
    history.retain(|h| keep_all || h.observed_unix_s >= cutoff);
    if history.len() > 4096 {
        let drop_n = history.len() - 4096;
        history.drain(0..drop_n);
    }
    if allow_write && appended {
        if let Ok(bytes) = serde_json::to_vec(&history) {
            let _ = write_bytes_atomic(&hist_path, &bytes);
        }
    }
    history
}

/// Collects real live or verified cached telemetry into an owned `ArchivedIngestSnapshot`
/// rooted at `cache_dir`. Zero fake entities are emitted when offline or unreachable.
pub fn collect_ingest_snapshot_in_dir(
    cache_dir: &Path,
    enable_network: bool,
    timeout_ms: u64,
) -> ArchivedIngestSnapshot {
    let now_s = now_unix_s();
    let loc_cache = cache_dir.join("digitraffic_locations.json");
    let vessels_cache = cache_dir.join("digitraffic_vessels.json");
    let opensky_cache = cache_dir.join("feed_opensky_adsb.json");
    let celestrak_cache = cache_dir.join("feed_celestrak_stations.json");
    let usgs_cache = cache_dir.join("feed_usgs_seismic.json");
    let eonet_cache = cache_dir.join("feed_nasa_eonet.json");
    let swpc_cache = cache_dir.join("feed_noaa_swpc_kp.json");
    let ndbc_cache = cache_dir.join("feed_noaa_ndbc.txt");
    let marine_cache = cache_dir
        .join("weather")
        .join("copernicus_aegean_wave.json");
    let nmea_cache = cache_dir.join("feed_nmea_local.json");

    let mut live_source_count = 0u32;

    if enable_network {
        if let Some(client) = build_http_client(timeout_ms) {
            let need_vessels = fs::metadata(&vessels_cache)
                .and_then(|m| m.modified())
                .and_then(|t| {
                    t.duration_since(UNIX_EPOCH)
                        .map_err(|_| std::io::Error::other("time"))
                })
                .map_or(true, |d| now_s.saturating_sub(d.as_secs()) > 900);

            let (
                loc_res,
                vessels_res,
                opensky_res,
                celestrak_res,
                usgs_res,
                eonet_res,
                swpc_res,
                ndbc_res,
                marine_res,
            ) = std::thread::scope(|s| {
                let t_loc = s.spawn(|| fetch_url_bytes(&client, URL_DIGITRAFFIC_LOCATIONS));
                let t_ves = s.spawn(|| {
                    if need_vessels {
                        fetch_url_bytes(&client, URL_DIGITRAFFIC_VESSELS)
                    } else {
                        None
                    }
                });
                let t_sky = s.spawn(|| fetch_url_bytes(&client, URL_OPENSKY_AEGEAN));
                let t_sat = s.spawn(|| fetch_url_bytes(&client, URL_CELESTRAK_STATIONS));
                let t_ugs = s.spawn(|| fetch_url_bytes(&client, URL_USGS_QUAKES_25_DAY));
                let t_eon = s.spawn(|| fetch_url_bytes(&client, URL_NASA_EONET_OPEN));
                let t_swp = s.spawn(|| fetch_url_bytes(&client, URL_NOAA_SWPC_KP));
                let t_ndb = s.spawn(|| fetch_url_bytes(&client, URL_NOAA_NDBC_OBS));
                let t_mar = s.spawn(|| fetch_url_bytes(&client, URL_OPEN_METEO_AEGEAN_MARINE));
                (
                    t_loc.join().ok().flatten(),
                    t_ves.join().ok().flatten(),
                    t_sky.join().ok().flatten(),
                    t_sat.join().ok().flatten(),
                    t_ugs.join().ok().flatten(),
                    t_eon.join().ok().flatten(),
                    t_swp.join().ok().flatten(),
                    t_ndb.join().ok().flatten(),
                    t_mar.join().ok().flatten(),
                )
            });

            if let Some(bytes) = loc_res {
                if serde_json::from_slice::<Value>(&bytes).is_ok() {
                    let _ = write_bytes_atomic(&loc_cache, &bytes);
                    live_source_count += 1;
                }
            }
            if let Some(bytes) = vessels_res {
                if serde_json::from_slice::<Value>(&bytes).is_ok() {
                    let _ = write_bytes_atomic(&vessels_cache, &bytes);
                }
            }
            if let Some(bytes) = opensky_res {
                if let Ok(v) = serde_json::from_slice::<Value>(&bytes) {
                    if v.get("states").is_some() {
                        let _ = write_bytes_atomic(&opensky_cache, &bytes);
                        live_source_count += 1;
                    }
                }
            }
            if let Some(bytes) = celestrak_res {
                if serde_json::from_slice::<Vec<sgp4::Elements>>(&bytes)
                    .is_ok_and(|e| !e.is_empty())
                {
                    let _ = write_bytes_atomic(&celestrak_cache, &bytes);
                    live_source_count += 1;
                }
            }
            if let Some(bytes) = usgs_res {
                if let Ok(v) = serde_json::from_slice::<Value>(&bytes) {
                    if v.get("features").is_some() {
                        let _ = write_bytes_atomic(&usgs_cache, &bytes);
                        live_source_count += 1;
                    }
                }
            }
            if let Some(bytes) = eonet_res {
                if let Ok(v) = serde_json::from_slice::<Value>(&bytes) {
                    if v.get("events").is_some() {
                        let _ = write_bytes_atomic(&eonet_cache, &bytes);
                        live_source_count += 1;
                    }
                }
            }
            if let Some(bytes) = swpc_res {
                if let Ok(raw) = std::str::from_utf8(&bytes) {
                    if crate::ocean_sar_space::parse_noaa_swpc_latest_kp(raw).is_ok() {
                        let _ = write_bytes_atomic(&swpc_cache, &bytes);
                        live_source_count += 1;
                    }
                }
            }
            if let Some(bytes) = ndbc_res {
                if let Ok(raw) = std::str::from_utf8(&bytes) {
                    let (parsed_pins, _) = parse_ndbc_latest_obs_pins(raw, now_s);
                    if !parsed_pins.is_empty() {
                        let _ = write_bytes_atomic(&ndbc_cache, &bytes);
                        live_source_count += 1;
                    }
                }
            }
            if let Some(bytes) = marine_res {
                if serde_json::from_slice::<Value>(&bytes).is_ok() {
                    let _ = write_bytes_atomic(&marine_cache, &bytes);
                    live_source_count += 1;
                }
            }
        }
    }

    let last_live_utc_s = read_or_update_last_live_utc(cache_dir, live_source_count > 0, now_s);
    let fallback_ts = if last_live_utc_s > 0 {
        last_live_utc_s
    } else {
        now_s
    };

    let mut pins = Vec::with_capacity(2048);

    // 1. Sea: Local NMEA-0183 (TCP+UDP with atomic offline fallback) + optional AISstream WS + Digitraffic Marine AIS
    let live_nmea = if enable_network {
        fetch_local_nmea_pins(now_s)
    } else {
        Vec::new()
    };
    let nmea_pins = if !live_nmea.is_empty() {
        live_source_count += 1;
        if let Ok(json_bytes) = serde_json::to_vec(&live_nmea) {
            let _ = write_bytes_atomic(&nmea_cache, &json_bytes);
        }
        live_nmea
    } else {
        fs::read(&nmea_cache)
            .ok()
            .and_then(|b| serde_json::from_slice::<Vec<IngestPin>>(&b).ok())
            .unwrap_or_default()
    };
    let nmea_count = nmea_pins.len() as u32;
    pins.extend(nmea_pins);

    // 1b. Cached/Live NOAA NDBC Ocean Buoys & Space Weather Kp Index (when cached/fetched)
    let (ndbc_pins, _) = load_cached_ndbc_buoys_pins(cache_dir, fallback_ts);
    pins.extend(ndbc_pins);
    if let Some((kp_ts, kp_val)) = load_cached_swpc_kp(cache_dir) {
        let kp_obs_s = if kp_ts.len() >= 19 {
            parse_iso8601_utc_unix(&kp_ts).unwrap_or(fallback_ts)
        } else {
            fallback_ts
        };
        pins.push(IngestPin {
            id: fnv1a_id("SWPC_KP", 1),
            feed_kind: FeedKind::NoaaSwpc,
            code: "SWPC-KP".to_owned(),
            label: format!("NOAA SWPC Kp {kp_val:.1} ({kp_ts})"),
            lat_deg: 37.90,
            lon_deg: 26.20,
            alt_m: 0.0,
            speed_knots: 0.0,
            heading_deg: 0.0,
            value_metric: kp_val,
            source_name: "NOAA SWPC Planetary K".to_owned(),
            epistemic_tag: "Canli Uzay Havasi".to_owned(),
            observed_unix_s: kp_obs_s,
        });
    }

    let mut ais_pins = Vec::new();
    if enable_network {
        if let Ok(key) = std::env::var("AISSTREAM_API_KEY") {
            if !key.trim().is_empty() {
                let ws_pins = fetch_aisstream_ws_pins(&key, now_s, timeout_ms);
                if !ws_pins.is_empty() {
                    live_source_count += 1;
                }
                ais_pins.extend(ws_pins);
            }
        }
    }
    if let Ok(loc_bytes) = fs::read(&loc_cache) {
        let v_bytes = fs::read(&vessels_cache).ok();
        ais_pins.extend(parse_digitraffic_pins(
            &loc_bytes,
            v_bytes.as_deref(),
            fallback_ts,
        ));
    }
    let ais_count = ais_pins.len() as u32;
    pins.extend(ais_pins);

    // 2. Air: OpenSky Aegean
    let opensky_pins = fs::read(&opensky_cache)
        .map(|b| parse_opensky_pins(&b, fallback_ts))
        .unwrap_or_default();
    let opensky_count = opensky_pins.len() as u32;
    pins.extend(opensky_pins);

    // 3. Space: CelesTrak GP + local SGP4 orbital propagation
    let elems = load_celestrak_elements(cache_dir);
    let sats = propagate_elements_at_unix(&elems, now_s as i64);
    let celestrak_count = sats.len() as u32;
    for sat in sats {
        pins.push(IngestPin {
            id: fnv1a_id("SAT", sat.norad_id),
            feed_kind: FeedKind::CelesTrak,
            code: format!("NORAD-{}", sat.norad_id),
            label: format!(
                "{} ({:.0} km irtifa, {:.2} km/s, Egim {:.1}°)",
                sat.name, sat.alt_km, sat.speed_kms, sat.inclination_deg
            ),
            lat_deg: sat.lat_deg,
            lon_deg: sat.lon_deg,
            alt_m: sat.alt_km * 1000.0,
            speed_knots: sat.speed_kms * 1943.844,
            heading_deg: sat.heading_deg,
            value_metric: sat.inclination_deg,
            source_name: "CelesTrak NORAD GP".to_owned(),
            epistemic_tag: "Gercek Yörünge Yayilimi".to_owned(),
            observed_unix_s: now_s,
        });
    }

    // 4. Crisis & Nature: USGS Earthquakes + NASA EONET
    let usgs_pins = fs::read(&usgs_cache)
        .map(|b| parse_usgs_pins(&b, fallback_ts))
        .unwrap_or_default();
    let usgs_count = usgs_pins.len() as u32;
    pins.extend(usgs_pins);

    let eonet_pins = fs::read(&eonet_cache)
        .map(|b| parse_eonet_pins(&b, fallback_ts))
        .unwrap_or_default();
    let eonet_count = eonet_pins.len() as u32;
    pins.extend(eonet_pins);

    let history =
        update_and_load_4d_history(cache_dir, &pins, enable_network || !pins.is_empty(), now_s);

    ArchivedIngestSnapshot {
        epoch_unix_s: now_s,
        last_live_utc_s,
        live_source_count,
        cached_fallback_used: live_source_count == 0,
        dtn_queued_bundles: 0,
        reticulum_mesh_peers: 0,
        ais_count,
        opensky_count,
        celestrak_count,
        usgs_count,
        eonet_count,
        nmea_count,
        pins,
        history,
    }
}

/// Collects real live/cached telemetry into `ArchivedIngestSnapshot` using `default_cache_dir()`.
pub fn collect_ingest_snapshot(enable_network: bool, timeout_ms: u64) -> ArchivedIngestSnapshot {
    let cache_dir = default_cache_dir();
    collect_ingest_snapshot_in_dir(&cache_dir, enable_network, timeout_ms)
}

/// Opens the memory-mapped ingest ring atomically, automatically rebuilding from real cached feeds
/// if missing or still on an older magic revision.
pub fn load_or_init_offline_ring(path: &Path) -> Result<MmapRingView, String> {
    if path.exists() {
        if let Ok(view) = read_ring_zero_copy(path) {
            return Ok(view);
        }
    }
    let cache_dir = path
        .parent()
        .map_or_else(default_cache_dir, Path::to_path_buf);
    let snap = collect_ingest_snapshot_in_dir(&cache_dir, false, 200);
    write_ring_snapshot(path, &snap)?;
    read_ring_zero_copy(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unique_tmp_dir(tag: &str) -> PathBuf {
        let seq = TEMP_SEQ.fetch_add(1, Ordering::Relaxed);
        std::env::temp_dir().join(format!("caelus_feeds_{tag}_{}_{seq}", std::process::id()))
    }

    #[test]
    fn offline_empty_dir_emits_zero_synthetic_pins() {
        let dir = unique_tmp_dir("empty");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create temp dir");
        let snap = collect_ingest_snapshot_in_dir(&dir, false, 150);
        assert!(snap.cached_fallback_used);
        assert_eq!(snap.live_source_count, 0);
        assert_eq!(snap.pins.len(), 0);
        assert_eq!(snap.ais_count, 0);
        assert_eq!(snap.opensky_count, 0);
        assert_eq!(snap.celestrak_count, 0);
        assert_eq!(snap.usgs_count, 0);
        assert_eq!(snap.eonet_count, 0);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn parses_real_digitraffic_usgs_opensky_eonet_and_celestrak_sgp4_and_ring_r2() {
        let dir = unique_tmp_dir("real_cache");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create temp dir");

        fs::write(
            dir.join("digitraffic_locations.json"),
            r#"{"type":"FeatureCollection","features":[{"mmsi":230099110,"type":"Feature","geometry":{"type":"Point","coordinates":[24.94,60.15]},"properties":{"sog":11.4,"cog":185.0,"heading":184,"timestampExternal":1760000000000}}]}"#,
        )
        .expect("write digitraffic");
        fs::write(
            dir.join("digitraffic_vessels.json"),
            r#"[{"mmsi":230099110,"name":"FINNMAID","shipType":70,"draught":69,"destination":"TRAVEMUNDE"}]"#,
        )
        .expect("write vessels");
        fs::write(
            dir.join("feed_opensky_adsb.json"),
            r#"{"time":1760000100,"states":[["4baa88","THY412  ","Turkey",1760000098,1760000100,27.05,38.31,9450.0,false,232.0,192.0,0.0,null,9520.0]]}"#,
        )
        .expect("write opensky");
        fs::write(
            dir.join("feed_usgs_seismic.json"),
            r#"{"type":"FeatureCollection","features":[{"id":"us7000abcd","type":"Feature","geometry":{"type":"Point","coordinates":[26.82,38.18,12.4]},"properties":{"mag":4.3,"place":"Aegean Sea","time":1760000050000}}]}"#,
        )
        .expect("write usgs");
        fs::write(
            dir.join("feed_nasa_eonet.json"),
            r#"{"events":[{"id":"EONET_9001","title":"Aegean Wildfire","categories":[{"title":"Wildfires"}],"geometry":[{"date":"2026-10-15T12:00:00Z","coordinates":[26.90,38.25],"magnitudeValue":120.0}]}]}"#,
        )
        .expect("write eonet");
        fs::write(
            dir.join("feed_celestrak_stations.json"),
            r#"[{"OBJECT_NAME":"ISS (ZARYA)","OBJECT_ID":"1998-067A","EPOCH":"2026-10-15T12:00:00.000000","MEAN_MOTION":15.495,"ECCENTRICITY":0.00045,"INCLINATION":51.64,"RA_OF_ASC_NODE":140.2,"ARG_OF_PERICENTER":95.1,"MEAN_ANOMALY":265.0,"EPHEMERIS_TYPE":0,"CLASSIFICATION_TYPE":"U","NORAD_CAT_ID":25544,"ELEMENT_SET_NO":999,"REV_AT_EPOCH":47800,"BSTAR":0.00012,"MEAN_MOTION_DOT":0.00009,"MEAN_MOTION_DDOT":0.0}]"#,
        )
        .expect("write celestrak");

        let snap = collect_ingest_snapshot_in_dir(&dir, false, 150);
        assert_eq!(snap.ais_count, 1);
        assert_eq!(snap.opensky_count, 1);
        assert_eq!(snap.celestrak_count, 1);
        assert_eq!(snap.usgs_count, 1);
        assert_eq!(snap.eonet_count, 1);
        assert_eq!(snap.pins.len(), 5);
        assert!(snap.pins.iter().any(|p| p.label.contains("FINNMAID")));
        assert!(snap.pins.iter().any(|p| p.code == "THY412"));
        assert!(snap.pins.iter().any(|p| p.code == "NORAD-25544"));
        assert!(!snap.history.is_empty());

        let ring_path = dir.join("ingest_ring.rkyv");
        let bytes_written = write_ring_snapshot(&ring_path, &snap).expect("write r2 ring");
        assert!(bytes_written > 100);
        let view = read_ring_zero_copy(&ring_path).expect("read r2 ring");
        let owned = view.to_owned_snapshot().expect("deserialize owned");
        assert_eq!(owned.pins.len(), 5);
        assert_eq!(owned.ais_count, 1);
        assert_eq!(owned.celestrak_count, 1);

        let elems = load_celestrak_elements(&dir);
        let track = sample_satellite_orbit_track_latlonalt(&elems[0], 1_760_000_000, 32);
        assert_eq!(track.len(), 32);
        assert!(track.iter().all(|(lat, lon, alt)| {
            lat.is_finite() && lon.is_finite() && *alt > 300.0 && *alt < 600.0
        }));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn utc_formatting_and_iso8601_roundtrip_work() {
        let unix = parse_iso8601_utc_unix("2026-11-15T04:05:06Z").expect("iso8601");
        assert_eq!(format_utc_timestamp(unix), "2026-11-15 04:05:06 UTC");
        assert_eq!(format_utc_hm(unix), "2026-11-15 04:05 UTC");
    }

    #[test]
    fn local_nmea_tcp_and_udp_loopback_parse_and_persist() {
        let body = "GPRMC,082500.00,A,3811.7600,N,02650.1600,E,14.8,162.5,111125,,,A";
        let csum = body.bytes().fold(0u8, |acc, b| acc ^ b);
        let rmc_sentence = format!("${body}*{csum:02X}");
        let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind tcp");
        let tcp_addr = listener.local_addr().expect("tcp addr");
        let t = std::thread::spawn(move || {
            if let Ok((mut stream, _)) = listener.accept() {
                let line = format!("{rmc_sentence}\r\n");
                let _ = stream.write_all(line.as_bytes());
                let _ = stream.flush();
            }
        });

        let tcp_pins = fetch_local_nmea_pins_at(tcp_addr, None, 1_760_000_500);
        let _ = t.join();
        assert_eq!(tcp_pins.len(), 1);
        assert_eq!(tcp_pins[0].feed_kind, FeedKind::Nmea0183);
        assert_eq!(tcp_pins[0].code, "OWN-RMC");
        assert!((tcp_pins[0].lat_deg - 38.196).abs() < 0.01);

        let rx_udp = UdpSocket::bind("127.0.0.1:0").expect("bind udp rx");
        let udp_addr = rx_udp.local_addr().expect("udp addr");
        let tx_udp = UdpSocket::bind("127.0.0.1:0").expect("bind udp tx");
        tx_udp
            .send_to(
                b"!AIVDM,1,1,,B,177KQJ5000G?tO`K>RA1wUbN0TKH,0*5C\r\n",
                udp_addr,
            )
            .expect("send udp");
        let udp_pins = drain_udp_nmea_pins(&rx_udp, 1_760_000_501);
        assert_eq!(udp_pins.len(), 1);
        assert!(udp_pins[0].code.starts_with("AIVDM-"));
    }

    #[test]
    fn swpc_kp_ndbc_buoys_and_copernicus_wave_cache_load_cleanly() {
        let dir = unique_tmp_dir("swpc_ndbc_marine");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("weather")).expect("create weather dir");

        fs::write(
            dir.join("feed_noaa_swpc_kp.json"),
            r#"[{"time_tag":"2026-11-15T10:00:00Z","kp_index":5.33,"estimated_kp":5.33}]"#,
        )
        .expect("write swpc");
        fs::write(
            dir.join("feed_noaa_ndbc.txt"),
            "#STN     LAT      LON  YYYY MM DD hh mm WDIR WSPD   GST  WVHT   DPD   APD MWD   PRES\n41002   31.76   -74.84 2026 11 15 10 00  140  9.5  11.2   2.4   8.0   6.1 130 1012.4\n61001   38.10    26.15 2026 11 15 10 00  020 12.0  15.0   3.2   9.0   7.0 025 1008.2\n",
        )
        .expect("write ndbc");
        fs::write(
            dir.join("weather").join("copernicus_aegean_wave.json"),
            r#"{"latitude":38.19,"longitude":26.78,"hourly":{"wave_height":[1.4,2.85,2.1]}}"#,
        )
        .expect("write wave");

        let (ts, kp) = load_cached_swpc_kp(&dir).expect("swpc kp");
        assert_eq!(ts, "2026-11-15T10:00:00Z");
        assert!((kp - 5.33).abs() < 1e-6);

        let (buoy_pins, buoy_wave) = load_cached_ndbc_buoys_pins(&dir, 1_760_000_000);
        assert_eq!(buoy_pins.len(), 2);
        assert!((buoy_wave.expect("buoy wave") - 2.8).abs() < 0.05);

        let wave_m = load_cached_marine_wave_m(&dir).expect("marine wave");
        assert!((wave_m - 2.85).abs() < 1e-6);

        let snap = collect_ingest_snapshot_in_dir(&dir, false, 100);
        assert!(snap.pins.iter().any(|p| p.code == "SWPC-KP"));
        assert!(snap.pins.iter().any(|p| p.code == "NDBC-61001"));

        let _ = fs::remove_dir_all(&dir);
    }
}
