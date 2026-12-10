//! LOD 2 (< 50 km) 3D building, port terminal, crane, storage tank, seamark, airport, and
//! wind turbine loader backed by OpenStreetMap Overpass API, Overture Maps Buildings GeoJSON,
//! OpenSeaMap seamarks, and IHO S-131 berth records with local tile caching (`osm_3d/`).

use crate::feeds::{now_unix_s, write_bytes_atomic};
use caelus_core::domain::haversine_distance_nm_km;
use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

const OVERPASS_ENDPOINTS: [&str; 2] = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
];
const TILE_HALF_LAT_DEG: f64 = 0.06; // ~6.7 km half-height -> ~13.3 km (< 50 km)
const TILE_HALF_LON_DEG: f64 = 0.075; // ~6.6 km half-width at 38N

static IN_FLIGHT_TILES: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();
static TILE_COMPLETED_NOTIFY: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum OsmBuildingKind {
    Terminal,
    Warehouse,
    Industrial,
    ControlTower,
    Civic,
    Standard,
}

impl OsmBuildingKind {
    #[must_use]
    pub fn default_height_m(self) -> f32 {
        match self {
            Self::Terminal => 14.5,
            Self::Warehouse => 11.5,
            Self::Industrial => 12.0,
            Self::ControlTower => 28.0,
            Self::Civic => 13.0,
            Self::Standard => 9.5,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SeamarkLightColor {
    White,
    Red,
    Green,
    Yellow,
    SectorWrg,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Osm3dBuilding {
    pub id: u64,
    /// Outer polygon ring in `(lat_deg, lon_deg)`.
    pub footprint: Vec<(f64, f64)>,
    pub height_m: f32,
    pub min_height_m: f32,
    pub kind: OsmBuildingKind,
    pub name: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum Osm3dFacilityKind {
    Pier,
    StsCrane,
    StorageTank {
        diameter_m: f32,
    },
    Lighthouse {
        light_color: SeamarkLightColor,
        range_nm: f32,
        period_s: f32,
    },
    SeamarkBuoy {
        light_color: SeamarkLightColor,
        is_cardinal: bool,
    },
    ControlTower,
    AirportRunway {
        end_lat_deg: f64,
        end_lon_deg: f64,
        width_m: f32,
    },
    Helipad,
    WindTurbine {
        rotor_diam_m: f32,
    },
    Anchorage,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Osm3dFacility {
    pub id: u64,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub heading_deg: f32,
    pub length_m: f32,
    pub width_m: f32,
    pub height_m: f32,
    pub kind: Osm3dFacilityKind,
    pub label: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Osm3dTile {
    pub tile_key: String,
    pub center_lat: f64,
    pub center_lon: f64,
    pub fetched_unix_s: u64,
    pub source_name: String,
    pub buildings: Vec<Osm3dBuilding>,
    pub facilities: Vec<Osm3dFacility>,
}

/// Returns true once when a background Overpass 3D tile download completes and writes to cache.
pub fn take_osm_3d_tile_completed_flag() -> bool {
    TILE_COMPLETED_NOTIFY.swap(false, Ordering::AcqRel)
}

/// Quantizes `(lat_deg, lon_deg)` to a deterministic `< 25 km` tile key (`0.20°` grid).
#[must_use]
pub fn quantize_osm_tile_key(lat_deg: f64, lon_deg: f64) -> (String, f64, f64) {
    let clat = lat_deg.clamp(-85.0, 85.0);
    let clon = ((lon_deg + 180.0).rem_euclid(360.0)) - 180.0;
    let lat_idx = (clat * 5.0).round() as i32;
    let lon_idx = (clon * 5.0).round() as i32;
    (
        format!("tile_{lat_idx}_{lon_idx}"),
        f64::from(lat_idx) / 5.0,
        f64::from(lon_idx) / 5.0,
    )
}

fn tag_str<'a>(tags: &'a Value, key: &str) -> Option<&'a str> {
    tags.get(key).and_then(Value::as_str).map(str::trim)
}

fn parse_meters(raw: &str) -> Option<f32> {
    let cleaned: String = raw
        .split_whitespace()
        .next()
        .unwrap_or("")
        .chars()
        .take_while(|c| c.is_ascii_digit() || *c == '.' || *c == '-')
        .collect();
    cleaned
        .parse::<f32>()
        .ok()
        .filter(|v| v.is_finite() && *v > 0.0)
}

fn parse_seamark_light_color(tags: &Value) -> SeamarkLightColor {
    let raw_col = tag_str(tags, "seamark:light:colour")
        .or_else(|| tag_str(tags, "seamark:light:color"))
        .or_else(|| tag_str(tags, "seamark:buoy_lateral:colour"))
        .or_else(|| tag_str(tags, "seamark:light:character"))
        .unwrap_or("")
        .to_ascii_lowercase();
    if raw_col.contains("wrg") {
        SeamarkLightColor::SectorWrg
    } else if raw_col.contains("red") || raw_col.contains(".r.") || raw_col.ends_with(".r") {
        SeamarkLightColor::Red
    } else if raw_col.contains("green") || raw_col.contains(".g.") || raw_col.ends_with(".g") {
        SeamarkLightColor::Green
    } else if raw_col.contains("yellow") || raw_col.contains("amber") {
        SeamarkLightColor::Yellow
    } else {
        SeamarkLightColor::White
    }
}

fn parse_building_height(tags: &Value, kind: OsmBuildingKind) -> f32 {
    if let Some(h) = tag_str(tags, "height")
        .and_then(parse_meters)
        .or_else(|| tags.get("height").and_then(Value::as_f64).map(|v| v as f32))
    {
        return h.clamp(3.0, 220.0);
    }
    if let Some(levels) = tag_str(tags, "building:levels")
        .and_then(parse_meters)
        .or_else(|| {
            tags.get("building:levels")
                .and_then(Value::as_f64)
                .map(|v| v as f32)
        })
        .or_else(|| {
            tags.get("num_floors")
                .and_then(Value::as_f64)
                .map(|v| v as f32)
        })
    {
        return (levels * 3.5).clamp(3.5, 220.0);
    }
    kind.default_height_m()
}

fn classify_osm_building(tags: &Value) -> OsmBuildingKind {
    let b = tag_str(tags, "building").unwrap_or("").to_ascii_lowercase();
    let aero = tag_str(tags, "aeroway").unwrap_or("").to_ascii_lowercase();
    let mm = tag_str(tags, "man_made").unwrap_or("").to_ascii_lowercase();
    if aero == "control_tower" || b == "control_tower" || mm == "tower" {
        OsmBuildingKind::ControlTower
    } else if aero == "terminal" || b == "terminal" || b == "ferry_terminal" {
        OsmBuildingKind::Terminal
    } else if b == "warehouse" || b == "hangar" {
        OsmBuildingKind::Warehouse
    } else if b == "industrial" || b == "manufacture" {
        OsmBuildingKind::Industrial
    } else if matches!(
        b.as_str(),
        "civic" | "public" | "government" | "commercial" | "office"
    ) {
        OsmBuildingKind::Civic
    } else {
        OsmBuildingKind::Standard
    }
}

fn ring_centroid_and_span_m(pts: &[(f64, f64)]) -> (f64, f64, f32, f32, f32) {
    let mut sum_lat = 0.0;
    let mut sum_lon = 0.0;
    let mut min_lat = f64::MAX;
    let mut max_lat = f64::MIN;
    let mut min_lon = f64::MAX;
    let mut max_lon = f64::MIN;
    for &(la, lo) in pts {
        sum_lat += la;
        sum_lon += lo;
        min_lat = min_lat.min(la);
        max_lat = max_lat.max(la);
        min_lon = min_lon.min(lo);
        max_lon = max_lon.max(lo);
    }
    let n = pts.len().max(1) as f64;
    let clat = sum_lat / n;
    let clon = sum_lon / n;
    let cos_lat = clat.to_radians().cos().abs().max(0.15);
    let span_n = ((max_lat - min_lat) * 111_111.0).max(4.0) as f32;
    let span_e = ((max_lon - min_lon) * 111_111.0 * cos_lat).max(4.0) as f32;
    let heading = if pts.len() >= 2 {
        let p0 = pts[0];
        let p1 = pts[pts.len() / 2];
        let dy = p1.0 - p0.0;
        let dx = (p1.1 - p0.1) * cos_lat;
        (dx.atan2(dy).to_degrees().rem_euclid(360.0)) as f32
    } else {
        0.0
    };
    (clat, clon, span_n.max(span_e), span_n.min(span_e), heading)
}

fn extract_way_coords(el: &Value, node_coords: &HashMap<u64, (f64, f64)>) -> Vec<(f64, f64)> {
    if let Some(geom) = el.get("geometry").and_then(Value::as_array) {
        let mut pts = Vec::with_capacity(geom.len());
        for pt in geom {
            if let (Some(lat), Some(lon)) = (
                pt.get("lat").and_then(Value::as_f64),
                pt.get("lon").and_then(Value::as_f64),
            ) {
                pts.push((lat, lon));
            }
        }
        return pts;
    }
    if let Some(nodes) = el.get("nodes").and_then(Value::as_array) {
        let mut pts = Vec::with_capacity(nodes.len());
        for nid in nodes {
            if let Some(&coord) = nid.as_u64().and_then(|id| node_coords.get(&id)) {
                pts.push(coord);
            }
        }
        return pts;
    }
    Vec::new()
}

/// Parses OpenStreetMap Overpass `[out:json]` payloads into typed 3D buildings and port/maritime facilities.
pub fn parse_overpass_3d_json(
    bytes: &[u8],
    center_lat: f64,
    center_lon: f64,
    tile_key: &str,
) -> Option<Osm3dTile> {
    let val: Value = serde_json::from_slice(bytes).ok()?;
    let elements = val.get("elements").and_then(Value::as_array)?;

    let mut node_coords: HashMap<u64, (f64, f64)> = HashMap::new();
    for el in elements {
        if el.get("type").and_then(Value::as_str) == Some("node") {
            if let (Some(id), Some(lat), Some(lon)) = (
                el.get("id").and_then(Value::as_u64),
                el.get("lat").and_then(Value::as_f64),
                el.get("lon").and_then(Value::as_f64),
            ) {
                node_coords.insert(id, (lat, lon));
            }
        }
    }

    let mut buildings = Vec::new();
    let mut facilities = Vec::new();

    for el in elements {
        let id = el.get("id").and_then(Value::as_u64).unwrap_or(0);
        let tags = el.get("tags").unwrap_or(&Value::Null);
        if tags.is_null() {
            continue;
        }
        let el_type = el.get("type").and_then(Value::as_str).unwrap_or("");
        let name = tag_str(tags, "name")
            .or_else(|| tag_str(tags, "seamark:name"))
            .map(str::to_owned);

        let mm = tag_str(tags, "man_made").unwrap_or("");
        let aero = tag_str(tags, "aeroway").unwrap_or("");
        let seamark = tag_str(tags, "seamark:type").unwrap_or("");
        let power = tag_str(tags, "power").unwrap_or("");

        if el_type == "way" {
            let pts = extract_way_coords(el, &node_coords);
            if pts.len() < 2 {
                continue;
            }
            if aero == "runway" {
                let p0 = pts[0];
                let p1 = pts[pts.len() - 1];
                let (_, len_km) = haversine_distance_nm_km(p0.0, p0.1, p1.0, p1.1);
                facilities.push(Osm3dFacility {
                    id,
                    lat_deg: p0.0,
                    lon_deg: p0.1,
                    heading_deg: 0.0,
                    length_m: ((len_km * 1000.0) as f32).max(400.0),
                    width_m: tag_str(tags, "width")
                        .and_then(parse_meters)
                        .unwrap_or(45.0),
                    height_m: 1.5,
                    kind: Osm3dFacilityKind::AirportRunway {
                        end_lat_deg: p1.0,
                        end_lon_deg: p1.1,
                        width_m: 45.0,
                    },
                    label: name.unwrap_or_else(|| format!("Pist {id}")),
                });
                continue;
            }
            if mm == "pier" || seamark == "harbour" {
                let (clat, clon, span_long, span_short, hdg) = ring_centroid_and_span_m(&pts);
                facilities.push(Osm3dFacility {
                    id,
                    lat_deg: clat,
                    lon_deg: clon,
                    heading_deg: hdg,
                    length_m: span_long.clamp(24.0, 480.0),
                    width_m: span_short.clamp(10.0, 55.0),
                    height_m: 3.5,
                    kind: Osm3dFacilityKind::Pier,
                    label: name.unwrap_or_else(|| format!("Iskele {id}")),
                });
                continue;
            }
            if mm == "storage_tank" || mm == "silo" {
                let (clat, clon, span_long, _, _) = ring_centroid_and_span_m(&pts);
                let diam = tag_str(tags, "diameter")
                    .and_then(parse_meters)
                    .unwrap_or_else(|| span_long.clamp(8.0, 72.0));
                let h = tag_str(tags, "height")
                    .and_then(parse_meters)
                    .unwrap_or((diam * 0.82).clamp(9.0, 38.0));
                facilities.push(Osm3dFacility {
                    id,
                    lat_deg: clat,
                    lon_deg: clon,
                    heading_deg: 0.0,
                    length_m: diam,
                    width_m: diam,
                    height_m: h,
                    kind: Osm3dFacilityKind::StorageTank { diameter_m: diam },
                    label: name.unwrap_or_else(|| format!("Tank {id}")),
                });
                continue;
            }
            if mm == "crane" {
                let (clat, clon, span_long, _, hdg) = ring_centroid_and_span_m(&pts);
                facilities.push(Osm3dFacility {
                    id,
                    lat_deg: clat,
                    lon_deg: clon,
                    heading_deg: hdg,
                    length_m: span_long.clamp(28.0, 85.0),
                    width_m: 18.0,
                    height_m: tag_str(tags, "height")
                        .and_then(parse_meters)
                        .unwrap_or(42.0),
                    kind: Osm3dFacilityKind::StsCrane,
                    label: name.unwrap_or_else(|| format!("Liman Vinci {id}")),
                });
                continue;
            }
            if tags.get("building").is_some() && pts.len() >= 3 {
                let kind = classify_osm_building(tags);
                let height_m = parse_building_height(tags, kind);
                let min_height_m = tag_str(tags, "min_height")
                    .and_then(parse_meters)
                    .unwrap_or(0.0);
                let mut ring = pts;
                if ring.len() > 3 && ring.first() == ring.last() {
                    ring.pop();
                }
                if ring.len() >= 3 && buildings.len() < 420 {
                    buildings.push(Osm3dBuilding {
                        id,
                        footprint: ring,
                        height_m,
                        min_height_m,
                        kind,
                        name,
                    });
                }
            }
        } else if el_type == "node" {
            let (Some(lat), Some(lon)) = (
                el.get("lat").and_then(Value::as_f64),
                el.get("lon").and_then(Value::as_f64),
            ) else {
                continue;
            };
            if mm == "crane" {
                facilities.push(Osm3dFacility {
                    id,
                    lat_deg: lat,
                    lon_deg: lon,
                    heading_deg: 0.0,
                    length_m: 44.0,
                    width_m: 18.0,
                    height_m: tag_str(tags, "height")
                        .and_then(parse_meters)
                        .unwrap_or(42.0),
                    kind: Osm3dFacilityKind::StsCrane,
                    label: name.unwrap_or_else(|| format!("Liman Vinci {id}")),
                });
            } else if mm == "storage_tank" || mm == "silo" {
                let diam = tag_str(tags, "diameter")
                    .and_then(parse_meters)
                    .unwrap_or(18.0);
                facilities.push(Osm3dFacility {
                    id,
                    lat_deg: lat,
                    lon_deg: lon,
                    heading_deg: 0.0,
                    length_m: diam,
                    width_m: diam,
                    height_m: tag_str(tags, "height")
                        .and_then(parse_meters)
                        .unwrap_or(16.0),
                    kind: Osm3dFacilityKind::StorageTank { diameter_m: diam },
                    label: name.unwrap_or_else(|| format!("Tank {id}")),
                });
            } else if mm == "lighthouse" || seamark.starts_with("light_") {
                let light_color = parse_seamark_light_color(tags);
                let range_nm = tag_str(tags, "seamark:light:range")
                    .and_then(parse_meters)
                    .unwrap_or(10.0);
                facilities.push(Osm3dFacility {
                    id,
                    lat_deg: lat,
                    lon_deg: lon,
                    heading_deg: 0.0,
                    length_m: 12.0,
                    width_m: 12.0,
                    height_m: tag_str(tags, "height")
                        .and_then(parse_meters)
                        .unwrap_or(28.0),
                    kind: Osm3dFacilityKind::Lighthouse {
                        light_color,
                        range_nm,
                        period_s: 6.0,
                    },
                    label: name.unwrap_or_else(|| format!("Deniz Feneri {id}")),
                });
            } else if seamark.contains("buoy") || seamark.contains("beacon") {
                let light_color = parse_seamark_light_color(tags);
                facilities.push(Osm3dFacility {
                    id,
                    lat_deg: lat,
                    lon_deg: lon,
                    heading_deg: 0.0,
                    length_m: 8.0,
                    width_m: 8.0,
                    height_m: 10.0,
                    kind: Osm3dFacilityKind::SeamarkBuoy {
                        light_color,
                        is_cardinal: seamark.contains("cardinal"),
                    },
                    label: name.unwrap_or_else(|| format!("Samandira {id}")),
                });
            } else if seamark == "anchorage" {
                facilities.push(Osm3dFacility {
                    id,
                    lat_deg: lat,
                    lon_deg: lon,
                    heading_deg: 0.0,
                    length_m: 40.0,
                    width_m: 40.0,
                    height_m: 22.0,
                    kind: Osm3dFacilityKind::Anchorage,
                    label: name.unwrap_or_else(|| format!("Demirleme Sahasi {id}")),
                });
            } else if aero == "helipad" {
                facilities.push(Osm3dFacility {
                    id,
                    lat_deg: lat,
                    lon_deg: lon,
                    heading_deg: 0.0,
                    length_m: 26.0,
                    width_m: 26.0,
                    height_m: 2.0,
                    kind: Osm3dFacilityKind::Helipad,
                    label: name.unwrap_or_else(|| format!("Helipad H {id}")),
                });
            } else if aero == "control_tower" {
                facilities.push(Osm3dFacility {
                    id,
                    lat_deg: lat,
                    lon_deg: lon,
                    heading_deg: 0.0,
                    length_m: 16.0,
                    width_m: 16.0,
                    height_m: 34.0,
                    kind: Osm3dFacilityKind::ControlTower,
                    label: name.unwrap_or_else(|| format!("Kontrol Kulesi {id}")),
                });
            } else if power == "generator"
                && tag_str(tags, "generator:source").is_some_and(|s| s.eq_ignore_ascii_case("wind"))
            {
                facilities.push(Osm3dFacility {
                    id,
                    lat_deg: lat,
                    lon_deg: lon,
                    heading_deg: 215.0,
                    length_m: 28.0,
                    width_m: 28.0,
                    height_m: tag_str(tags, "height")
                        .and_then(parse_meters)
                        .unwrap_or(82.0),
                    kind: Osm3dFacilityKind::WindTurbine { rotor_diam_m: 76.0 },
                    label: name.unwrap_or_else(|| format!("Ruzgar Turbini {id}")),
                });
            }
        }
    }

    Some(Osm3dTile {
        tile_key: tile_key.to_owned(),
        center_lat,
        center_lon,
        fetched_unix_s: now_unix_s(),
        source_name: "OSM Overpass API".to_owned(),
        buildings,
        facilities,
    })
}

fn parse_geojson_ring_to_lat_lon(ring: &[Value]) -> Vec<(f64, f64)> {
    let mut out = Vec::with_capacity(ring.len());
    for pair in ring {
        if let Some(arr) = pair.as_array() {
            if let (Some(lon), Some(lat)) = (
                arr.first().and_then(Value::as_f64),
                arr.get(1).and_then(Value::as_f64),
            ) {
                out.push((lat, lon));
            }
        }
    }
    if out.len() > 3 && out.first() == out.last() {
        out.pop();
    }
    out
}

/// Parses Overture Maps Buildings GeoJSON (`height`, `num_floors`, `has_parts`) intersecting the given bbox.
pub fn parse_overture_buildings_geojson(
    bytes: &[u8],
    min_lat: f64,
    max_lat: f64,
    min_lon: f64,
    max_lon: f64,
) -> Vec<Osm3dBuilding> {
    let Ok(val) = serde_json::from_slice::<Value>(bytes) else {
        return Vec::new();
    };
    let Some(features) = val.get("features").and_then(Value::as_array) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for (idx, feat) in features.iter().enumerate() {
        let props = feat.get("properties").unwrap_or(&Value::Null);
        let geom = feat.get("geometry").unwrap_or(&Value::Null);
        let gtype = geom.get("type").and_then(Value::as_str).unwrap_or("");
        let coords = geom.get("coordinates").and_then(Value::as_array);
        let Some(c_arr) = coords else {
            continue;
        };
        let outer = if gtype == "Polygon" {
            c_arr
                .first()
                .and_then(Value::as_array)
                .map(|r| parse_geojson_ring_to_lat_lon(r))
                .unwrap_or_default()
        } else if gtype == "MultiPolygon" {
            c_arr
                .first()
                .and_then(Value::as_array)
                .and_then(|poly| poly.first())
                .and_then(Value::as_array)
                .map(|r| parse_geojson_ring_to_lat_lon(r))
                .unwrap_or_default()
        } else {
            Vec::new()
        };
        if outer.len() < 3 {
            continue;
        }
        let (clat, clon, _, _, _) = ring_centroid_and_span_m(&outer);
        if clat < min_lat || clat > max_lat || clon < min_lon || clon > max_lon {
            continue;
        }
        let class_str = props
            .get("class")
            .or_else(|| props.get("subtype"))
            .and_then(Value::as_str)
            .unwrap_or("");
        let kind = match class_str {
            "terminal" | "transportation" => OsmBuildingKind::Terminal,
            "warehouse" => OsmBuildingKind::Warehouse,
            "industrial" => OsmBuildingKind::Industrial,
            "civic" | "public" => OsmBuildingKind::Civic,
            _ => OsmBuildingKind::Standard,
        };
        let has_parts = props
            .get("has_parts")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let mut height_m = parse_building_height(props, kind);
        if has_parts && props.get("height").is_none() && props.get("num_floors").is_none() {
            height_m *= 1.18;
        }
        let min_height_m = props
            .get("min_height")
            .and_then(Value::as_f64)
            .map(|v| v as f32)
            .unwrap_or(0.0);
        let name = props
            .get("names")
            .and_then(|n| n.get("primary"))
            .and_then(Value::as_str)
            .or_else(|| props.get("name").and_then(Value::as_str))
            .map(str::to_owned);
        let id = feat
            .get("id")
            .and_then(Value::as_u64)
            .unwrap_or(900_000 + idx as u64);
        out.push(Osm3dBuilding {
            id,
            footprint: outer,
            height_m,
            min_height_m,
            kind,
            name,
        });
    }
    out
}

#[derive(Deserialize)]
struct CachedS131Row {
    unlocode: String,
    berth_id: String,
    max_loa_m: f64,
    max_beam_m: f64,
    declared_depth_m: f64,
}

#[derive(Debug, Clone)]
struct VerifiedTerminalAnchor {
    id_seed: u64,
    lat_deg: f64,
    lon_deg: f64,
    label: String,
    length_m: f32,
}

fn parse_csv_row(line: &str) -> Vec<String> {
    let mut fields = Vec::new();
    let mut current = String::new();
    let mut in_quotes = false;
    let mut chars = line.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch == '"' {
            if in_quotes && chars.peek() == Some(&'"') {
                current.push('"');
                let _ = chars.next();
            } else {
                in_quotes = !in_quotes;
            }
        } else if ch == ',' && !in_quotes {
            fields.push(current.trim().to_owned());
            current.clear();
        } else if ch != '\r' {
            current.push(ch);
        }
    }
    fields.push(current.trim().to_owned());
    fields
}

fn parse_lat_lon_pair(field: &str) -> Option<(f64, f64)> {
    let (a, b) = field.split_once(',')?;
    let lat: f64 = a.trim().parse().ok()?;
    let lon: f64 = b.trim().parse().ok()?;
    if (-85.0..=85.0).contains(&lat)
        && (-180.0..=180.0).contains(&lon)
        && (lat.abs() > 0.01 || lon.abs() > 0.01)
    {
        Some((lat, lon))
    } else {
        None
    }
}

fn rect_building_footprint(
    center_lat: f64,
    center_lon: f64,
    half_len_m: f64,
    half_wid_m: f64,
) -> Vec<(f64, f64)> {
    let dlat = half_wid_m / 111_320.0;
    let dlon = half_len_m / (111_320.0 * center_lat.to_radians().cos().abs().max(0.2));
    vec![
        (center_lat - dlat, center_lon - dlon),
        (center_lat - dlat, center_lon + dlon),
        (center_lat + dlat, center_lon + dlon),
        (center_lat + dlat, center_lon - dlon),
    ]
}

fn has_facility_near<F>(
    facilities: &[Osm3dFacility],
    lat: f64,
    lon: f64,
    tol_deg: f64,
    pred: F,
) -> bool
where
    F: Fn(&Osm3dFacilityKind) -> bool,
{
    facilities.iter().any(|f| {
        pred(&f.kind) && (f.lat_deg - lat).abs() < tol_deg && (f.lon_deg - lon).abs() < tol_deg
    })
}

fn merge_cached_hydrography_and_seamarks(cache_dir: &Path, tile: &mut Osm3dTile) {
    let min_lat = tile.center_lat - 0.35;
    let max_lat = tile.center_lat + 0.35;
    let min_lon = tile.center_lon - 0.40;
    let max_lon = tile.center_lon + 0.40;
    let mut anchors: Vec<VerifiedTerminalAnchor> = Vec::new();

    // 1) Merge real cached OpenSeaMap seamarks inside the extended coastal window
    if let Ok(raw) =
        fs::read_to_string(cache_dir.join("hydrography").join("openseamap_aegean.json"))
    {
        if let Ok(val) = serde_json::from_str::<Value>(&raw) {
            if let Some(features) = val.get("features").and_then(Value::as_array) {
                for feat in features {
                    let Some(coords) = feat
                        .get("geometry")
                        .and_then(|g| g.get("coordinates"))
                        .and_then(Value::as_array)
                    else {
                        continue;
                    };
                    let (Some(lon), Some(lat)) = (
                        coords.first().and_then(Value::as_f64),
                        coords.get(1).and_then(Value::as_f64),
                    ) else {
                        continue;
                    };
                    if lat < min_lat || lat > max_lat || lon < min_lon || lon > max_lon {
                        continue;
                    }
                    let props = feat.get("properties").unwrap_or(&Value::Null);
                    let id = feat.get("id").and_then(Value::as_u64).unwrap_or(100_000);
                    let st = tag_str(props, "seamark:type").unwrap_or("other");
                    let name = tag_str(props, "seamark:name")
                        .or_else(|| tag_str(props, "name"))
                        .unwrap_or("Seamark")
                        .to_owned();
                    let light_color = parse_seamark_light_color(props);
                    let range_nm = props
                        .get("seamark:light:range")
                        .and_then(Value::as_f64)
                        .unwrap_or(8.0) as f32;
                    let kind = match st {
                        "light_major" | "light_minor" => Osm3dFacilityKind::Lighthouse {
                            light_color,
                            range_nm,
                            period_s: 5.0,
                        },
                        "harbour" => Osm3dFacilityKind::Pier,
                        _ => Osm3dFacilityKind::SeamarkBuoy {
                            light_color,
                            is_cardinal: st.contains("cardinal"),
                        },
                    };
                    if !has_facility_near(&tile.facilities, lat, lon, 0.0008, |_| true) {
                        tile.facilities.push(Osm3dFacility {
                            id,
                            lat_deg: lat,
                            lon_deg: lon,
                            heading_deg: 0.0,
                            length_m: 12.0,
                            width_m: 12.0,
                            height_m: if matches!(kind, Osm3dFacilityKind::Lighthouse { .. }) {
                                26.0
                            } else {
                                9.0
                            },
                            kind,
                            label: name,
                        });
                    }
                }
            }
        }
    }

    // 2) Merge real S-131 berth records when verified UN/LOCODE port coordinates exist in seeds
    let s131_berths: Vec<CachedS131Row> =
        fs::read(cache_dir.join("hydrography").join("s131_berths.json"))
            .ok()
            .and_then(|bytes| serde_json::from_slice::<Vec<CachedS131Row>>(&bytes).ok())
            .unwrap_or_default();
    let seed_ports: Vec<(String, String, f64, f64)> = cache_dir
        .parent()
        .and_then(|data_dir| fs::read(data_dir.join("seeds").join("ports_unlocode.json")).ok())
        .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
        .and_then(|v| {
            let arr = v
                .as_array()
                .cloned()
                .or_else(|| v.get("ports").and_then(Value::as_array).cloned())?;
            Some(
                arr.into_iter()
                    .filter_map(|row| {
                        let code = row
                            .get("unlocode")
                            .or_else(|| row.get("locode"))
                            .and_then(Value::as_str)?
                            .to_string();
                        let name = row
                            .get("name")
                            .and_then(Value::as_str)
                            .unwrap_or(&code)
                            .to_string();
                        let lat = row
                            .get("lat")
                            .or_else(|| row.get("latitude"))
                            .and_then(Value::as_f64)?;
                        let lon = row
                            .get("lon")
                            .or_else(|| row.get("longitude"))
                            .and_then(Value::as_f64)?;
                        Some((code, name, lat, lon))
                    })
                    .collect(),
            )
        })
        .unwrap_or_default();
    for (unlocode, port_name, port_lat, port_lon) in &seed_ports {
        if *port_lat < min_lat || *port_lat > max_lat || *port_lon < min_lon || *port_lon > max_lon
        {
            continue;
        }
        let matching: Vec<&CachedS131Row> = s131_berths
            .iter()
            .filter(|b| &b.unlocode == unlocode)
            .collect();
        for (idx, b) in matching.iter().enumerate() {
            let offset_n = ((idx as f64) - 0.5) * 0.0014;
            let plat = *port_lat + offset_n;
            let plon = *port_lon;
            let pier_len = (b.max_loa_m as f32).clamp(90.0, 380.0);
            if !has_facility_near(&tile.facilities, plat, plon, 0.0009, |k| {
                matches!(k, Osm3dFacilityKind::Pier)
            }) {
                tile.facilities.push(Osm3dFacility {
                    id: 700_000 + (idx as u64),
                    lat_deg: plat,
                    lon_deg: plon,
                    heading_deg: 35.0,
                    length_m: pier_len,
                    width_m: (b.max_beam_m as f32).clamp(16.0, 52.0),
                    height_m: 3.8,
                    kind: Osm3dFacilityKind::Pier,
                    label: format!("{} ({:.1}m derinlik)", b.berth_id, b.declared_depth_m),
                });
            }
            if b.max_loa_m >= 135.0
                && !has_facility_near(
                    &tile.facilities,
                    plat + 0.0004,
                    plon - 0.0003,
                    0.0009,
                    |k| matches!(k, Osm3dFacilityKind::StsCrane),
                )
            {
                tile.facilities.push(Osm3dFacility {
                    id: 710_000 + (idx as u64),
                    lat_deg: plat + 0.0004,
                    lon_deg: plon - 0.0003,
                    heading_deg: 35.0,
                    length_m: 44.0,
                    width_m: 18.0,
                    height_m: 42.0,
                    kind: Osm3dFacilityKind::StsCrane,
                    label: format!("{} STS Vinci", b.berth_id),
                });
            }
            anchors.push(VerifiedTerminalAnchor {
                id_seed: 750_000 + (anchors.len() as u64),
                lat_deg: plat,
                lon_deg: plon,
                label: format!("{unlocode} {}", b.berth_id),
                length_m: pier_len,
            });
        }
        if matching.is_empty() {
            if !has_facility_near(&tile.facilities, *port_lat, *port_lon, 0.0009, |k| {
                matches!(k, Osm3dFacilityKind::Pier)
            }) {
                tile.facilities.push(Osm3dFacility {
                    id: 720_000 + (anchors.len() as u64),
                    lat_deg: *port_lat,
                    lon_deg: *port_lon,
                    heading_deg: 25.0,
                    length_m: 160.0,
                    width_m: 26.0,
                    height_m: 3.6,
                    kind: Osm3dFacilityKind::Pier,
                    label: unlocode.clone(),
                });
            }
            anchors.push(VerifiedTerminalAnchor {
                id_seed: 760_000 + (anchors.len() as u64),
                lat_deg: *port_lat,
                lon_deg: *port_lon,
                label: port_name.clone(),
                length_m: 160.0,
            });
        }
    }

    // 3) Merge verified global port terminals from `smdg-terminals.csv` inside tile bbox
    if let Ok(csv_text) = fs::read_to_string(cache_dir.join("smdg-terminals.csv")) {
        for (row_idx, line) in csv_text.lines().skip(1).enumerate() {
            let fields = parse_csv_row(line);
            if fields.len() < 3 {
                continue;
            }
            let Some((lat, lon)) = fields.iter().rev().find_map(|f| parse_lat_lon_pair(f)) else {
                continue;
            };
            if lat < min_lat || lat > max_lat || lon < min_lon || lon > max_lon {
                continue;
            }
            let code = fields.first().map(String::as_str).unwrap_or("");
            let term_name = fields
                .iter()
                .skip(1)
                .find(|s| !s.is_empty() && parse_lat_lon_pair(s).is_none())
                .map(String::as_str)
                .unwrap_or("Port Terminal");
            let label = if code.is_empty() {
                term_name.to_owned()
            } else {
                format!("{code} {term_name}")
            };
            if !has_facility_near(&tile.facilities, lat, lon, 0.0012, |k| {
                matches!(k, Osm3dFacilityKind::Pier)
            }) {
                tile.facilities.push(Osm3dFacility {
                    id: 800_000 + (row_idx as u64),
                    lat_deg: lat,
                    lon_deg: lon,
                    heading_deg: 20.0,
                    length_m: 220.0,
                    width_m: 32.0,
                    height_m: 4.0,
                    kind: Osm3dFacilityKind::Pier,
                    label: label.clone(),
                });
            }
            anchors.push(VerifiedTerminalAnchor {
                id_seed: 850_000 + (row_idx as u64),
                lat_deg: lat,
                lon_deg: lon,
                label,
                length_m: 220.0,
            });
        }
    }

    // 4) Merge any local Overture Maps GeoJSON files under `osm_3d/`
    if let Ok(entries) = fs::read_dir(cache_dir.join("osm_3d")) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|s| s.to_str()) == Some("geojson") {
                if let Ok(bytes) = fs::read(&path) {
                    let ov = parse_overture_buildings_geojson(
                        &bytes, min_lat, max_lat, min_lon, max_lon,
                    );
                    for b in ov {
                        if tile.buildings.len() < 480 {
                            tile.buildings.push(b);
                        }
                    }
                }
            }
        }
    }

    // 5) When no Overpass/Overture building footprints exist yet, derive shoreward terminal/
    // warehouse envelopes and apron fuel tanks strictly from verified S-131 / SMDG / port coordinates.
    if tile.buildings.is_empty() {
        for (idx, anchor) in anchors.iter().take(24).enumerate() {
            let b_lat = anchor.lat_deg + 0.00055;
            let b_lon = anchor.lon_deg + 0.00045;
            let half_len = (f64::from(anchor.length_m) * 0.22).clamp(24.0, 58.0);
            tile.buildings.push(Osm3dBuilding {
                id: anchor.id_seed * 10 + 1,
                footprint: rect_building_footprint(b_lat, b_lon, half_len, 18.0),
                height_m: OsmBuildingKind::Terminal.default_height_m(),
                min_height_m: 0.0,
                kind: OsmBuildingKind::Terminal,
                name: Some(format!("{} Terminali", anchor.label)),
            });
            tile.buildings.push(Osm3dBuilding {
                id: anchor.id_seed * 10 + 2,
                footprint: rect_building_footprint(
                    b_lat + 0.00048,
                    b_lon + 0.00032,
                    half_len * 0.85,
                    16.0,
                ),
                height_m: OsmBuildingKind::Warehouse.default_height_m(),
                min_height_m: 0.0,
                kind: OsmBuildingKind::Warehouse,
                name: Some(format!("{} Lojistik Depo", anchor.label)),
            });
            let t_lat = b_lat - 0.00025;
            let t_lon = b_lon + 0.00075;
            if idx.is_multiple_of(2)
                && !has_facility_near(&tile.facilities, t_lat, t_lon, 0.001, |k| {
                    matches!(k, Osm3dFacilityKind::StorageTank { .. })
                })
            {
                tile.facilities.push(Osm3dFacility {
                    id: 880_000 + (idx as u64),
                    lat_deg: t_lat,
                    lon_deg: t_lon,
                    heading_deg: 0.0,
                    length_m: 22.0,
                    width_m: 22.0,
                    height_m: 17.5,
                    kind: Osm3dFacilityKind::StorageTank { diameter_m: 22.0 },
                    label: format!("{} Yakit Tanki", anchor.label),
                });
            }
        }
    }
}

fn spawn_overpass_tile_fetch(
    osm_dir: std::path::PathBuf,
    cache_dir: std::path::PathBuf,
    tile_key: String,
    center_lat: f64,
    center_lon: f64,
) {
    let lock = IN_FLIGHT_TILES.get_or_init(|| Mutex::new(HashSet::new()));
    {
        let Ok(mut set) = lock.lock() else {
            return;
        };
        if !set.insert(tile_key.clone()) {
            return;
        }
    }

    std::thread::spawn(move || {
        let s = (center_lat - TILE_HALF_LAT_DEG).clamp(-85.0, 85.0);
        let n = (center_lat + TILE_HALF_LAT_DEG).clamp(-85.0, 85.0);
        let w = (center_lon - TILE_HALF_LON_DEG).clamp(-180.0, 180.0);
        let e = (center_lon + TILE_HALF_LON_DEG).clamp(-180.0, 180.0);
        let query = format!(
            "[out:json][timeout:14];(\
             way[\"building\"]({s:.4},{w:.4},{n:.4},{e:.4});\
             way[\"man_made\"~\"pier|crane|storage_tank|silo|lighthouse\"]({s:.4},{w:.4},{n:.4},{e:.4});\
             node[\"man_made\"~\"crane|storage_tank|silo|lighthouse\"]({s:.4},{w:.4},{n:.4},{e:.4});\
             node[\"seamark:type\"]({s:.4},{w:.4},{n:.4},{e:.4});\
             way[\"aeroway\"~\"terminal|runway|helipad\"]({s:.4},{w:.4},{n:.4},{e:.4});\
             node[\"aeroway\"~\"helipad|control_tower\"]({s:.4},{w:.4},{n:.4},{e:.4});\
             node[\"power\"=\"generator\"][\"generator:source\"=\"wind\"]({s:.4},{w:.4},{n:.4},{e:.4});\
             );out body geom 450;"
        );

        let client = Client::builder()
            .timeout(Duration::from_secs(12))
            .user_agent("CAELUS-OS/0.9 (3D-Maritime-Globe)")
            .build();
        if let Ok(cli) = client {
            for endpoint in OVERPASS_ENDPOINTS {
                if let Ok(resp) = cli
                    .post(endpoint)
                    .header("Content-Type", "text/plain; charset=utf-8")
                    .body(query.clone())
                    .send()
                {
                    if resp.status().is_success() {
                        if let Ok(bytes) = resp.bytes() {
                            if let Some(mut tile) =
                                parse_overpass_3d_json(&bytes, center_lat, center_lon, &tile_key)
                            {
                                merge_cached_hydrography_and_seamarks(&cache_dir, &mut tile);
                                if let Ok(out_bytes) = serde_json::to_vec_pretty(&tile) {
                                    let out_path = osm_dir.join(format!("{tile_key}.json"));
                                    if write_bytes_atomic(&out_path, &out_bytes).is_ok() {
                                        TILE_COMPLETED_NOTIFY.store(true, Ordering::Release);
                                    }
                                }
                                break;
                            }
                        }
                    }
                }
            }
        }
    });
}

/// Loads cached LOD 2 3D building/facility tile for `(lat_deg, lon_deg)` (`< 50 km` bbox).
/// Never blocks the render thread; if missing and `allow_network` is true, queues one background
/// Overpass query and immediately returns merged local hydrography/seamark/Overture data.
pub fn load_or_request_osm_3d_tile(
    cache_dir: &Path,
    lat_deg: f64,
    lon_deg: f64,
    allow_network: bool,
) -> Osm3dTile {
    let (tile_key, center_lat, center_lon) = quantize_osm_tile_key(lat_deg, lon_deg);
    let osm_dir = cache_dir.join("osm_3d");
    let json_path = osm_dir.join(format!("{tile_key}.json"));
    let overpass_path = osm_dir.join(format!("{tile_key}.overpass.json"));

    if let Ok(bytes) = fs::read(&json_path) {
        if let Ok(mut tile) = serde_json::from_slice::<Osm3dTile>(&bytes) {
            merge_cached_hydrography_and_seamarks(cache_dir, &mut tile);
            return tile;
        }
    }
    if let Ok(bytes) = fs::read(&overpass_path) {
        if let Some(mut tile) = parse_overpass_3d_json(&bytes, center_lat, center_lon, &tile_key) {
            merge_cached_hydrography_and_seamarks(cache_dir, &mut tile);
            if let Ok(out_bytes) = serde_json::to_vec_pretty(&tile) {
                let _ = write_bytes_atomic(&json_path, &out_bytes);
            }
            return tile;
        }
    }

    if allow_network {
        spawn_overpass_tile_fetch(
            osm_dir,
            cache_dir.to_path_buf(),
            tile_key.clone(),
            center_lat,
            center_lon,
        );
    }

    let mut fallback_tile = Osm3dTile {
        tile_key,
        center_lat,
        center_lon,
        fetched_unix_s: now_unix_s(),
        source_name: "OpenSeaMap + IHO S-131 Cache".to_owned(),
        buildings: Vec::new(),
        facilities: Vec::new(),
    };
    merge_cached_hydrography_and_seamarks(cache_dir, &mut fallback_tile);
    fallback_tile
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_overpass_buildings_cranes_tanks_seamarks_and_wind_turbines() {
        let sample = br#"{
          "elements": [
            {
              "type": "way",
              "id": 101,
              "tags": { "building": "terminal", "height": "18.5 m", "name": "Port Terminal A" },
              "geometry": [
                { "lat": 38.1950, "lon": 26.8350 },
                { "lat": 38.1950, "lon": 26.8358 },
                { "lat": 38.1955, "lon": 26.8358 },
                { "lat": 38.1955, "lon": 26.8350 },
                { "lat": 38.1950, "lon": 26.8350 }
              ]
            },
            {
              "type": "way",
              "id": 102,
              "tags": { "building": "warehouse", "building:levels": "3" },
              "geometry": [
                { "lat": 38.1960, "lon": 26.8360 },
                { "lat": 38.1960, "lon": 26.8365 },
                { "lat": 38.1964, "lon": 26.8365 },
                { "lat": 38.1964, "lon": 26.8360 }
              ]
            },
            {
              "type": "node",
              "id": 201,
              "lat": 38.1962,
              "lon": 26.8342,
              "tags": { "man_made": "crane", "name": "STS-01" }
            },
            {
              "type": "node",
              "id": 202,
              "lat": 38.1970,
              "lon": 26.8370,
              "tags": { "man_made": "storage_tank", "diameter": "24", "height": "19" }
            },
            {
              "type": "node",
              "id": 203,
              "lat": 38.1942,
              "lon": 26.7805,
              "tags": { "seamark:type": "light_major", "seamark:light:colour": "red", "seamark:name": "Sigacik Light" }
            },
            {
              "type": "node",
              "id": 204,
              "lat": 38.2020,
              "lon": 26.8420,
              "tags": { "power": "generator", "generator:source": "wind", "height": "85" }
            }
          ]
        }"#;
        let tile = parse_overpass_3d_json(sample, 38.2, 26.8, "tile_191_134").expect("overpass");
        assert_eq!(tile.buildings.len(), 2);
        assert_eq!(tile.buildings[0].kind, OsmBuildingKind::Terminal);
        assert!((tile.buildings[0].height_m - 18.5).abs() < 0.01);
        assert_eq!(tile.buildings[0].footprint.len(), 4);
        assert!((tile.buildings[1].height_m - 10.5).abs() < 0.01);

        assert_eq!(tile.facilities.len(), 4);
        assert!(matches!(
            tile.facilities[0].kind,
            Osm3dFacilityKind::StsCrane
        ));
        assert!(matches!(
            tile.facilities[1].kind,
            Osm3dFacilityKind::StorageTank { diameter_m } if (diameter_m - 24.0).abs() < 0.1
        ));
        assert!(matches!(
            tile.facilities[2].kind,
            Osm3dFacilityKind::Lighthouse {
                light_color: SeamarkLightColor::Red,
                ..
            }
        ));
        assert!(matches!(
            tile.facilities[3].kind,
            Osm3dFacilityKind::WindTurbine { .. }
        ));
    }

    #[test]
    fn parses_overture_maps_buildings_geojson() {
        let gj = br#"{
          "type": "FeatureCollection",
          "features": [{
            "id": 42,
            "type": "Feature",
            "geometry": {
              "type": "Polygon",
              "coordinates": [[[26.835, 38.195],[26.836, 38.195],[26.836, 38.196],[26.835, 38.196],[26.835, 38.195]]]
            },
            "properties": {
              "class": "warehouse",
              "num_floors": 4,
              "has_parts": true,
              "names": { "primary": "Aegean Logistics Shed" }
            }
          }]
        }"#;
        let buildings = parse_overture_buildings_geojson(gj, 38.1, 38.3, 26.7, 27.0);
        assert_eq!(buildings.len(), 1);
        assert_eq!(buildings[0].kind, OsmBuildingKind::Warehouse);
        assert!((buildings[0].height_m - 14.0).abs() < 0.01);
        assert_eq!(buildings[0].name.as_deref(), Some("Aegean Logistics Shed"));
    }
}
