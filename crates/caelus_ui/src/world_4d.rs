//! Hardware Z-buffered OpenGL 3.3 Core + 4D (`XTDB` Time Axis) 3D World Engine.
//!
//! Renders Natural Earth `ne_110m_land.geojson` triangulated continents (`earcutr`) with
//! spherical curvature subdivision and topographic relief, `ne_50m_coastline.geojson` coastlines,
//! spherical graticules, real UTC solar day/night terminator + atmospheric Fresnel rim,
//! multi-altitude 3D live entities (`AIS`, `NMEA`, `OpenSky ADS-B`, `CelesTrak + SGP4`,
//! `USGS`, `NASA EONET`), harbor `IHO S-102` depth cross-sections, `T-24h -> T+72h` 4D replay
//! & forecast cones/Ghost Delta arcs, and a transparent 2D overlay blit.

use crate::coastline::COASTLINE_POLYLINES;
use crate::renderer::SpatialPin;
use crate::theme::{Pos2f, RectF};
use caelus_atlas::bathymetry_seamarks::{
    load_default_bathymetry_store, load_port_seamarks, MmapBathymetryStore, OpenSeaMarkType,
};
use caelus_atlas::maritime_domain_awareness::{
    built_in_2026_threat_zones, MaritimeThreatZone, MaritimeThreatZoneKind, SubseaCorridorSegment,
};
use caelus_atlas::s100_hydrography::query_port_s131_berths;
use caelus_core::domain::{
    compute_dead_reckoning, compute_sar_drift_cone, great_circle_arc, DomainMode, AEGEAN_PORTS,
};
use caelus_core::vessel_compliance::WhatIfSliders;
use caelus_core::worker::CoreSnapshot;
use caelus_ingest::ocean_sar_space::evaluate_space_weather_gnss_ais_risk;
use caelus_ingest::satweave_weathernext::{
    persist_weather_cache_atomic, WeatherNext2CycloneCone, WeatherNext2TrackStep,
};
use caelus_ingest::{
    default_cache_dir, load_cached_vessel_meta_map, load_or_request_osm_3d_tile,
    propagate_elements_at_unix, sample_satellite_orbit_track_latlonalt, ArchivedIngestSnapshot,
    CelestrakElements, FeedKind, HistoricalTrackPoint, IngestPin, Osm3dBuilding, Osm3dFacility,
    Osm3dFacilityKind, Osm3dTile, OsmBuildingKind, SeamarkLightColor, VesselStaticMeta,
};
use glam::{Mat4, Vec3, Vec4};
use serde::Deserialize;
use std::collections::{HashMap, VecDeque};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

pub const EARTH_RADIUS_KM: f32 = 6371.0;

#[derive(Debug, Clone, Copy, Default)]
pub struct MeshStats {
    pub ocean_triangles: usize,
    pub land_triangles: usize,
    pub coastline_segments: usize,
    #[cfg_attr(not(test), allow(dead_code))]
    pub border_segments: usize,
    pub graticule_segments: usize,
    pub blue_marble_width: u32,
    pub blue_marble_height: u32,
    pub gebco_relief_enabled: bool,
}

impl MeshStats {
    #[must_use]
    pub const fn total_world_triangles(&self) -> usize {
        self.ocean_triangles + self.land_triangles
    }
}

#[repr(C)]
#[derive(Debug, Clone, Copy)]
pub struct GlobeVertex {
    pub pos: [f32; 3],
    pub norm: [f32; 3],
    pub color: [f32; 3],
    pub uv: [f32; 2],
    pub kind: f32, // 0.0 = ocean, 1.0 = land
}

#[repr(C)]
#[derive(Debug, Clone, Copy)]
pub struct LineVertex {
    pub pos: [f32; 3],
    pub color: [f32; 4],
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[repr(usize)]
pub enum MeshBucket {
    ShipFerryRoRo = 0,
    ShipContainer = 1,
    ShipTankerLng = 2,
    ShipBulkCargo = 3,
    ShipTugCoastal = 4,
    Aircraft3D = 5,
    Satellite3D = 6,
    PortCraneSts = 7,
    StorageTank3D = 8,
    LighthouseBuoy3D = 9,
    WindTurbine3D = 10,
    SpatialPinObelisk = 11,
    CrisisShockSphere = 12,
}

pub const MESH_BUCKET_COUNT: usize = 13;

#[repr(C)]
#[derive(Debug, Clone, Copy)]
pub struct MeshVertex3D {
    pub pos: [f32; 3],
    pub norm: [f32; 3],
}

#[repr(C)]
#[derive(Debug, Clone, Copy)]
pub struct EntityInstance3DGpu {
    pub center: [f32; 3],
    pub forward: [f32; 3],
    pub normal: [f32; 3],
    pub color: [f32; 4],
    pub scale_xyz: [f32; 3],
}

#[repr(C)]
#[derive(Debug, Clone, Copy)]
pub struct SolidVertex3D {
    pub pos: [f32; 3],
    pub norm: [f32; 3],
    pub color: [f32; 4],
}

/// Converts `(lat_deg, lon_deg, radius)` into right-handed 3D Cartesian globe coordinates:
/// `+Y` North Pole, `+Z` `(0N, 0E)`, `+X` `(0N, 90E)`.
#[inline]
pub fn lat_lon_alt_to_vec3(lat_deg: f64, lon_deg: f64, radius: f32) -> Vec3 {
    let lat = lat_deg.clamp(-89.9, 89.9).to_radians();
    let lon = lon_deg.to_radians();
    let cos_lat = lat.cos();
    Vec3::new(
        (cos_lat * lon.sin()) as f32 * radius,
        lat.sin() as f32 * radius,
        (cos_lat * lon.cos()) as f32 * radius,
    )
}

#[inline]
pub fn entity_world_radius(feed_kind: FeedKind, alt_m: f64) -> f32 {
    let alt_km = (alt_m / 1000.0).max(0.0) as f32;
    match feed_kind {
        FeedKind::DigitrafficAis | FeedKind::Nmea0183 => 1.0038,
        FeedKind::OpenSkyAegean => 1.0065 + (alt_km * 0.0028).clamp(0.003, 0.055),
        FeedKind::CelesTrak => {
            1.0 + ((alt_km.max(250.0) / EARTH_RADIUS_KM) * 1.45).clamp(0.045, 0.48)
        }
        FeedKind::UsgsQuake | FeedKind::NasaEonet => 1.0046,
        _ => 1.0038,
    }
}

/// Computes local surface tangent basis `(east, north, up)` at `(lat_deg, lon_deg)`.
#[inline]
pub fn local_enu_basis(lat_deg: f64, lon_deg: f64) -> (Vec3, Vec3, Vec3) {
    let up = lat_lon_alt_to_vec3(lat_deg, lon_deg, 1.0).normalize();
    let east_raw = Vec3::Y.cross(up);
    let east = if east_raw.length_squared() < 1e-6 {
        Vec3::X
    } else {
        east_raw.normalize()
    };
    let north = up.cross(east).normalize();
    (east, north, up)
}

/// Computes heading tangent vector (`0 deg = North, 90 deg = East`) on local sphere tangent plane.
#[inline]
pub fn tangent_forward_from_heading(lat_deg: f64, lon_deg: f64, heading_deg: f64) -> Vec3 {
    let (east, north, _) = local_enu_basis(lat_deg, lon_deg);
    let h = heading_deg.to_radians() as f32;
    (north * h.cos() + east * h.sin()).normalize()
}

/// Computes real solar subpoint unit vector from UTC epoch seconds (season declination + hour angle).
pub fn solar_subpoint_vec3(target_unix_s: i64) -> Vec3 {
    let secs_of_day = target_unix_s.rem_euclid(86_400) as f64;
    let utc_hours = secs_of_day / 3600.0;
    let doy = (target_unix_s as f64 / 86_400.0).rem_euclid(365.2422);
    let decl_deg = -23.44 * (std::f64::consts::TAU * (doy + 10.5) / 365.2422).cos();
    let lon_sun_deg = (12.0 - utc_hours) * 15.0;
    lat_lon_alt_to_vec3(decl_deg, lon_sun_deg, 1.0).normalize()
}

/// Returns real GEBCO elevation in meters (`+` = land height above sea level, `-` = seabed depth).
#[inline]
fn gebco_elevation_m(lat_deg: f64, lon_deg: f64, bathy: Option<&MmapBathymetryStore>) -> f32 {
    let Some(store) = bathy else {
        return 0.0;
    };
    match store.query_depth_m(lat_deg, lon_deg) {
        Ok((depth_m, _)) => -depth_m,
        Err(_) => 0.0,
    }
}

#[inline]
fn gebco_land_relief_offset(
    lat_deg: f64,
    lon_deg: f64,
    bathy: Option<&MmapBathymetryStore>,
) -> f32 {
    let elev_m = gebco_elevation_m(lat_deg, lon_deg, bathy).clamp(0.0, 6200.0);
    0.0020 + (elev_m / 6200.0) * 0.0068
}

#[inline]
fn gebco_ocean_radius(lat_deg: f64, lon_deg: f64, bathy: Option<&MmapBathymetryStore>) -> f32 {
    let elev_m = gebco_elevation_m(lat_deg, lon_deg, bathy).clamp(-6500.0, 0.0);
    1.0000 + ((elev_m + 6500.0) / 6500.0) * 0.0014
}

fn gebco_surface_normal(
    lat_deg: f64,
    lon_deg: f64,
    bathy: Option<&MmapBathymetryStore>,
    is_land: bool,
) -> Vec3 {
    let (east, north, up) = local_enu_basis(lat_deg, lon_deg);
    let Some(store) = bathy else {
        return up;
    };
    let d_deg = 0.45_f64;
    let sample = |la: f64, lo: f64| -> f32 {
        if is_land {
            gebco_land_relief_offset(la, lo, Some(store))
        } else {
            gebco_ocean_radius(la, lo, Some(store)) - 1.0
        }
    };
    let h_e = sample(lat_deg, lon_deg + d_deg);
    let h_w = sample(lat_deg, lon_deg - d_deg);
    let h_n = sample((lat_deg + d_deg).clamp(-89.4, 89.4), lon_deg);
    let h_s = sample((lat_deg - d_deg).clamp(-89.4, 89.4), lon_deg);
    let step_rad = (2.0 * d_deg).to_radians() as f32;
    let cos_lat = (lat_deg.to_radians().cos().abs().max(0.25)) as f32;
    let dh_de = (h_e - h_w) / (step_rad * cos_lat);
    let dh_dn = (h_n - h_s) / step_rad;
    let relief_gain = 18.0_f32;
    (up - east * (dh_de * relief_gain) - north * (dh_dn * relief_gain)).normalize()
}

fn terrain_color_from_relief(relief: f32) -> [f32; 3] {
    let t = ((relief - 0.0020) / 0.0068).clamp(0.0, 1.0);
    let low = [237.0 / 255.0, 232.0 / 255.0, 221.0 / 255.0];
    let high = [208.0 / 255.0, 198.0 / 255.0, 178.0 / 255.0];
    [
        low[0] + (high[0] - low[0]) * t,
        low[1] + (high[1] - low[1]) * t,
        low[2] + (high[2] - low[2]) * t,
    ]
}

#[inline]
fn equirectangular_uv(lat_deg: f64, lon_deg: f64) -> [f32; 2] {
    [
        ((lon_deg + 180.0) / 360.0) as f32,
        ((90.0 - lat_deg) / 180.0).clamp(0.0, 1.0) as f32,
    ]
}

#[inline]
fn unwrap_lon_near(ref_lon: f64, mut lon: f64) -> f64 {
    while lon - ref_lon > 180.0 {
        lon -= 360.0;
    }
    while lon - ref_lon < -180.0 {
        lon += 360.0;
    }
    lon
}

fn find_geo_file(file_name: &str) -> Option<PathBuf> {
    let candidates = [
        Path::new("data/offline_cache/geo").join(file_name),
        Path::new("../../data/offline_cache/geo").join(file_name),
    ];
    candidates.into_iter().find(|p| p.exists())
}

fn load_blue_marble_rgb() -> (Vec<u8>, u32, u32) {
    if let Some(path) = find_geo_file("world_topo_bathy.jpg") {
        if let Ok(img) = image::open(&path) {
            let rgb = img.into_rgb8();
            let (w, h) = rgb.dimensions();
            if w > 2048 || h > 1024 {
                let resized = image::imageops::resize(
                    &rgb,
                    2048,
                    1024,
                    image::imageops::FilterType::Triangle,
                );
                let (rw, rh) = resized.dimensions();
                return (resized.into_raw(), rw, rh);
            }
            return (rgb.into_raw(), w, h);
        }
    }
    let mut fb = Vec::with_capacity(4 * 2 * 3);
    for _ in 0..8 {
        fb.extend_from_slice(&[22, 54, 86]);
    }
    (fb, 4, 2)
}

#[derive(Debug, Clone)]
pub struct GeoWorldMesh {
    pub globe_vertices: Vec<GlobeVertex>,
    pub static_line_vertices: Vec<LineVertex>,
    pub blue_marble_rgb: Vec<u8>,
    pub blue_marble_width: u32,
    pub blue_marble_height: u32,
    pub stats: MeshStats,
}

impl GeoWorldMesh {
    /// Builds GEBCO-relieved 3D ocean sphere (`90x180`) + Blue Marble equirectangular texture +
    /// Natural Earth `ne_110m_land.geojson` earcut/subdivided continents + `ne_50m_coastline.geojson`
    /// brass coastlines + 15-degree spherical graticules.
    pub fn build_default() -> Self {
        let mut globe_vertices = Vec::with_capacity(140_000);
        let mut static_line_vertices = Vec::with_capacity(115_000);

        let bathy_store = load_default_bathymetry_store();
        let gebco_relief_enabled = bathy_store
            .as_ref()
            .is_some_and(|s| s.query_depth_m(38.0, 26.0).is_ok());
        let (blue_marble_rgb, blue_marble_width, blue_marble_height) = load_blue_marble_rgb();
        let ocean_triangles =
            append_ocean_sphere(&mut globe_vertices, 90, 180, bathy_store.as_ref());
        let land_triangles = match find_geo_file("ne_110m_land.geojson") {
            Some(path) => append_land_geojson(&mut globe_vertices, &path, bathy_store.as_ref()),
            None => append_fallback_land(&mut globe_vertices, bathy_store.as_ref()),
        };
        let coastline_segments = match find_geo_file("ne_50m_coastline.geojson") {
            Some(path) => {
                append_coastline_geojson(&mut static_line_vertices, &path, bathy_store.as_ref())
            }
            None => append_fallback_coastlines(&mut static_line_vertices, bathy_store.as_ref()),
        };
        let border_segments =
            append_country_and_maritime_borders(&mut static_line_vertices, bathy_store.as_ref());
        let graticule_segments = append_graticules(&mut static_line_vertices);

        Self {
            globe_vertices,
            static_line_vertices,
            blue_marble_rgb,
            blue_marble_width,
            blue_marble_height,
            stats: MeshStats {
                ocean_triangles,
                land_triangles,
                coastline_segments,
                border_segments,
                graticule_segments,
                blue_marble_width,
                blue_marble_height,
                gebco_relief_enabled,
            },
        }
    }
}

fn bathymetry_color_at(
    lat_deg: f64,
    lon_deg: f64,
    bathy: Option<&MmapBathymetryStore>,
) -> [f32; 3] {
    let deep = [14.0 / 255.0, 34.0 / 255.0, 58.0 / 255.0];
    let mid = [22.0 / 255.0, 56.0 / 255.0, 88.0 / 255.0];
    let shelf = [34.0 / 255.0, 96.0 / 255.0, 128.0 / 255.0];
    let Some(store) = bathy else {
        return mid;
    };
    let Ok((depth_m, _)) = store.query_depth_m(lat_deg, lon_deg) else {
        return mid;
    };
    if depth_m <= 160.0 {
        let t = (depth_m / 160.0).clamp(0.0, 1.0);
        [
            shelf[0] * (1.0 - t) + mid[0] * t,
            shelf[1] * (1.0 - t) + mid[1] * t,
            shelf[2] * (1.0 - t) + mid[2] * t,
        ]
    } else {
        let t = ((depth_m - 160.0) / 3400.0).clamp(0.0, 1.0);
        [
            mid[0] * (1.0 - t) + deep[0] * t,
            mid[1] * (1.0 - t) + deep[1] * t,
            mid[2] * (1.0 - t) + deep[2] * t,
        ]
    }
}

fn append_ocean_sphere(
    out: &mut Vec<GlobeVertex>,
    stacks: usize,
    slices: usize,
    bathy: Option<&MmapBathymetryStore>,
) -> usize {
    let mut tris = 0usize;
    for i in 0..stacks {
        let lat0 = -90.0 + (i as f64 / stacks as f64) * 180.0;
        let lat1 = -90.0 + ((i + 1) as f64 / stacks as f64) * 180.0;
        for j in 0..slices {
            let lon0 = -180.0 + (j as f64 / slices as f64) * 360.0;
            let lon1 = -180.0 + ((j + 1) as f64 / slices as f64) * 360.0;

            let mk = |la: f64, lo: f64| {
                let r = gebco_ocean_radius(la, lo, bathy);
                (
                    lat_lon_alt_to_vec3(la, lo, r),
                    gebco_surface_normal(la, lo, bathy, false),
                    bathymetry_color_at(la, lo, bathy),
                    equirectangular_uv(la, lo),
                )
            };

            let v00 = mk(lat0, lon0);
            let v10 = mk(lat0, lon1);
            let v01 = mk(lat1, lon0);
            let v11 = mk(lat1, lon1);

            type VertSpec = (Vec3, Vec3, [f32; 3], [f32; 2]);
            let push_tri =
                |dst: &mut Vec<GlobeVertex>, a: VertSpec, b: VertSpec, c: VertSpec| -> bool {
                    let n = (b.0 - a.0).cross(c.0 - a.0);
                    if n.length_squared() < 1e-13 {
                        return false;
                    }
                    let (v1, v2) = if n.dot(a.0 + b.0 + c.0) >= 0.0 {
                        (b, c)
                    } else {
                        (c, b)
                    };
                    for (p, norm, col, uv) in [a, v1, v2] {
                        dst.push(GlobeVertex {
                            pos: p.to_array(),
                            norm: norm.to_array(),
                            color: col,
                            uv,
                            kind: 0.0,
                        });
                    }
                    true
                };

            if push_tri(out, v00, v10, v11) {
                tris += 1;
            }
            if push_tri(out, v00, v11, v01) {
                tris += 1;
            }
        }
    }
    tris
}

fn push_subdivided_land_triangle(
    out: &mut Vec<GlobeVertex>,
    a: (f64, f64),
    b: (f64, f64),
    c: (f64, f64),
    bathy: Option<&MmapBathymetryStore>,
    depth: u8,
) -> usize {
    let b = if depth == 0 {
        (unwrap_lon_near(a.0, b.0), b.1)
    } else {
        b
    };
    let c = if depth == 0 {
        (unwrap_lon_near(a.0, c.0), c.1)
    } else {
        c
    };

    let max_edge = (a.0 - b.0)
        .abs()
        .max((a.1 - b.1).abs())
        .max((b.0 - c.0).abs())
        .max((b.1 - c.1).abs())
        .max((c.0 - a.0).abs())
        .max((c.1 - a.1).abs());

    if max_edge > 4.2 && depth < 3 {
        let ab = ((a.0 + b.0) * 0.5, (a.1 + b.1) * 0.5);
        let bc = ((b.0 + c.0) * 0.5, (b.1 + c.1) * 0.5);
        let ca = ((c.0 + a.0) * 0.5, (c.1 + a.1) * 0.5);
        return push_subdivided_land_triangle(out, a, ab, ca, bathy, depth + 1)
            + push_subdivided_land_triangle(out, ab, b, bc, bathy, depth + 1)
            + push_subdivided_land_triangle(out, bc, c, ca, bathy, depth + 1)
            + push_subdivided_land_triangle(out, ab, bc, ca, bathy, depth + 1);
    }

    let make_pt = |(lon, lat): (f64, f64)| -> (Vec3, Vec3, [f32; 3], [f32; 2]) {
        let clamped_lat = lat.clamp(-89.4, 89.4);
        let norm_lon = ((lon + 180.0).rem_euclid(360.0)) - 180.0;
        let rel = gebco_land_relief_offset(clamped_lat, norm_lon, bathy);
        (
            lat_lon_alt_to_vec3(clamped_lat, norm_lon, 1.0 + rel),
            gebco_surface_normal(clamped_lat, norm_lon, bathy, true),
            terrain_color_from_relief(rel),
            equirectangular_uv(clamped_lat, lon),
        )
    };

    let v0 = make_pt(a);
    let mut v1 = make_pt(b);
    let mut v2 = make_pt(c);

    let tri_cross = (v1.0 - v0.0).cross(v2.0 - v0.0);
    if tri_cross.length_squared() < 1e-13 {
        return 0;
    }
    let centroid = v0.0 + v1.0 + v2.0;
    let face_n = if tri_cross.dot(centroid) >= 0.0 {
        tri_cross.normalize()
    } else {
        std::mem::swap(&mut v1, &mut v2);
        (-tri_cross).normalize()
    };

    for (pos, gnorm, color, uv) in [v0, v1, v2] {
        let blended_n = (gnorm * 0.72 + face_n * 0.28).normalize();
        out.push(GlobeVertex {
            pos: pos.to_array(),
            norm: blended_n.to_array(),
            color,
            uv,
            kind: 1.0,
        });
    }
    1
}

#[derive(Deserialize)]
struct GeoJsonRoot {
    #[serde(default)]
    features: Vec<GeoJsonFeature>,
}

#[derive(Deserialize)]
struct GeoJsonFeature {
    geometry: Option<GeoJsonGeometry>,
}

#[derive(Deserialize)]
#[serde(tag = "type", content = "coordinates")]
enum GeoJsonGeometry {
    LineString(Vec<Vec<f64>>),
    MultiLineString(Vec<Vec<Vec<f64>>>),
    Polygon(Vec<Vec<Vec<f64>>>),
    MultiPolygon(Vec<Vec<Vec<Vec<f64>>>>),
    #[serde(other)]
    Other,
}

fn triangulate_polygon_rings(
    out: &mut Vec<GlobeVertex>,
    rings: &[Vec<Vec<f64>>],
    bathy: Option<&MmapBathymetryStore>,
) -> usize {
    if rings.is_empty() {
        return 0;
    }
    let mut flat_xy: Vec<f64> = Vec::with_capacity(256);
    let mut hole_indices: Vec<usize> = Vec::new();

    for (r_idx, coords) in rings.iter().enumerate() {
        if r_idx > 0 {
            hole_indices.push(flat_xy.len() / 2);
        }
        let mut pts: Vec<(f64, f64)> = coords
            .iter()
            .filter_map(|pair| {
                let lon = *pair.first()?;
                let lat = pair.get(1)?.clamp(-89.4, 89.4);
                Some((lon, lat))
            })
            .collect();
        if pts.len() >= 2 && pts.first() == pts.last() {
            pts.pop();
        }
        if pts.len() < 3 {
            continue;
        }
        for (lon, lat) in pts {
            flat_xy.push(lon);
            flat_xy.push(lat);
        }
    }

    if flat_xy.len() < 6 {
        return 0;
    }
    let Ok(indices) = earcutr::earcut::<f64>(&flat_xy, &hole_indices, 2) else {
        return 0;
    };
    let mut tris = 0usize;
    for chunk in indices.chunks_exact(3) {
        let i0 = chunk[0] * 2;
        let i1 = chunk[1] * 2;
        let i2 = chunk[2] * 2;
        let (Some(&x0), Some(&y0)) = (flat_xy.get(i0), flat_xy.get(i0 + 1)) else {
            continue;
        };
        let (Some(&x1), Some(&y1)) = (flat_xy.get(i1), flat_xy.get(i1 + 1)) else {
            continue;
        };
        let (Some(&x2), Some(&y2)) = (flat_xy.get(i2), flat_xy.get(i2 + 1)) else {
            continue;
        };
        tris += push_subdivided_land_triangle(out, (x0, y0), (x1, y1), (x2, y2), bathy, 0);
    }
    tris
}

fn append_land_geojson(
    out: &mut Vec<GlobeVertex>,
    path: &Path,
    bathy: Option<&MmapBathymetryStore>,
) -> usize {
    let Ok(bytes) = fs::read(path) else {
        return append_fallback_land(out, bathy);
    };
    let Ok(root) = serde_json::from_slice::<GeoJsonRoot>(&bytes) else {
        return append_fallback_land(out, bathy);
    };
    drop(bytes);

    let mut tris = 0usize;
    for feat in root.features {
        match feat.geometry {
            Some(GeoJsonGeometry::Polygon(rings)) => {
                tris += triangulate_polygon_rings(out, &rings, bathy);
            }
            Some(GeoJsonGeometry::MultiPolygon(polys)) => {
                for rings in &polys {
                    tris += triangulate_polygon_rings(out, rings, bathy);
                }
            }
            _ => {}
        }
    }
    tris
}

fn append_fallback_land(out: &mut Vec<GlobeVertex>, bathy: Option<&MmapBathymetryStore>) -> usize {
    let mut tris = 0usize;
    for poly in COASTLINE_POLYLINES {
        if poly.len() < 3 {
            continue;
        }
        let mut flat = Vec::with_capacity(poly.len() * 2);
        for &(lat, lon) in *poly {
            flat.push(lon);
            flat.push(lat);
        }
        if let Ok(indices) = earcutr::earcut::<f64>(&flat, &[], 2) {
            for chunk in indices.chunks_exact(3) {
                let a = (flat[chunk[0] * 2], flat[chunk[0] * 2 + 1]);
                let b = (flat[chunk[1] * 2], flat[chunk[1] * 2 + 1]);
                let c = (flat[chunk[2] * 2], flat[chunk[2] * 2 + 1]);
                tris += push_subdivided_land_triangle(out, a, b, c, bathy, 0);
            }
        }
    }
    tris
}

fn push_coast_polyline(
    out: &mut Vec<LineVertex>,
    pts: &[(f64, f64)],
    color: [f32; 4],
    bathy: Option<&MmapBathymetryStore>,
) -> usize {
    let mut segs = 0usize;
    for win in pts.windows(2) {
        let (lat0, lon0) = win[0];
        let (lat1, lon1) = win[1];
        if (lon1 - lon0).abs() > 170.0 {
            continue;
        }
        let span = (lon1 - lon0).abs().max((lat1 - lat0).abs());
        let steps = ((span / 2.2).ceil() as usize).clamp(1, 16);
        for s in 0..steps {
            let t0 = s as f64 / steps as f64;
            let t1 = (s + 1) as f64 / steps as f64;
            let la0 = lat0 + (lat1 - lat0) * t0;
            let lo0 = lon0 + (lon1 - lon0) * t0;
            let la1 = lat0 + (lat1 - lat0) * t1;
            let lo1 = lon0 + (lon1 - lon0) * t1;
            let p0 =
                lat_lon_alt_to_vec3(la0, lo0, 1.0018 + gebco_land_relief_offset(la0, lo0, bathy));
            let p1 =
                lat_lon_alt_to_vec3(la1, lo1, 1.0018 + gebco_land_relief_offset(la1, lo1, bathy));
            out.push(LineVertex {
                pos: p0.to_array(),
                color,
            });
            out.push(LineVertex {
                pos: p1.to_array(),
                color,
            });
            segs += 1;
        }
    }
    segs
}

fn append_coastline_geojson(
    out: &mut Vec<LineVertex>,
    path: &Path,
    bathy: Option<&MmapBathymetryStore>,
) -> usize {
    let Ok(bytes) = fs::read(path) else {
        return append_fallback_coastlines(out, bathy);
    };
    let Ok(root) = serde_json::from_slice::<GeoJsonRoot>(&bytes) else {
        return append_fallback_coastlines(out, bathy);
    };
    drop(bytes);
    let brass_coast = [161.0 / 255.0, 98.0 / 255.0, 7.0 / 255.0, 0.92];
    let mut segs = 0usize;

    let extract_line = |coords: &[Vec<f64>]| -> Vec<(f64, f64)> {
        coords
            .iter()
            .filter_map(|arr| {
                let lon = *arr.first()?;
                let lat = arr.get(1)?.clamp(-89.4, 89.4);
                Some((lat, lon))
            })
            .collect()
    };

    for feat in root.features {
        match feat.geometry {
            Some(GeoJsonGeometry::LineString(coords)) => {
                let pts = extract_line(&coords);
                segs += push_coast_polyline(out, &pts, brass_coast, bathy);
            }
            Some(GeoJsonGeometry::MultiLineString(lines)) => {
                for line in &lines {
                    let pts = extract_line(line);
                    segs += push_coast_polyline(out, &pts, brass_coast, bathy);
                }
            }
            _ => {}
        }
    }
    segs
}

fn append_fallback_coastlines(
    out: &mut Vec<LineVertex>,
    bathy: Option<&MmapBathymetryStore>,
) -> usize {
    let brass_coast = [161.0 / 255.0, 98.0 / 255.0, 7.0 / 255.0, 0.92];
    let mut segs = 0usize;
    for poly in COASTLINE_POLYLINES {
        segs += push_coast_polyline(out, poly, brass_coast, bathy);
    }
    segs
}

fn append_country_and_maritime_borders(
    out: &mut Vec<LineVertex>,
    bathy: Option<&MmapBathymetryStore>,
) -> usize {
    let land_border = [148.0 / 255.0, 134.0 / 255.0, 114.0 / 255.0, 0.42];
    let maritime_eez = [66.0 / 255.0, 152.0 / 255.0, 184.0 / 255.0, 0.36];
    let mut segs = 0usize;

    for geo_name in [
        "ne_50m_admin_0_boundary_lines_land.geojson",
        "ne_110m_admin_0_boundary_lines_land.geojson",
    ] {
        if let Some(path) = find_geo_file(geo_name) {
            if let Ok(bytes) = fs::read(path) {
                if let Ok(root) = serde_json::from_slice::<GeoJsonRoot>(&bytes) {
                    for feat in root.features {
                        match feat.geometry {
                            Some(GeoJsonGeometry::LineString(coords)) => {
                                let pts: Vec<(f64, f64)> = coords
                                    .iter()
                                    .filter_map(|arr| {
                                        Some((arr.get(1)?.clamp(-89.4, 89.4), *arr.first()?))
                                    })
                                    .collect();
                                segs += push_coast_polyline(out, &pts, land_border, bathy);
                            }
                            Some(GeoJsonGeometry::MultiLineString(lines)) => {
                                for line in lines {
                                    let pts: Vec<(f64, f64)> = line
                                        .iter()
                                        .filter_map(|arr| {
                                            Some((arr.get(1)?.clamp(-89.4, 89.4), *arr.first()?))
                                        })
                                        .collect();
                                    segs += push_coast_polyline(out, &pts, land_border, bathy);
                                }
                            }
                            _ => {}
                        }
                    }
                    break;
                }
            }
        }
    }

    // Calibrated Eurasian / Anatolian land borders & Eastern Med / Black Sea maritime boundary corridors
    type BorderArcSpec<'a> = (&'a [(f64, f64)], [f32; 4]);
    let border_arcs: &[BorderArcSpec<'_>] = &[
        (
            &[(41.97, 28.02), (41.72, 26.36), (40.73, 26.08)],
            land_border,
        ), // TR-BG / Evros land border
        (
            &[
                (41.52, 41.55),
                (41.10, 43.45),
                (39.68, 44.80),
                (37.15, 44.78),
                (37.06, 42.36),
                (36.82, 40.04),
                (36.12, 36.15),
            ],
            land_border,
        ), // Eastern & Southern Anatolia borders
        (
            &[
                (48.10, 17.15),
                (47.02, 16.30),
                (46.88, 13.70),
                (47.55, 10.50),
                (47.60, 7.60),
            ],
            land_border,
        ), // Alpine Central Europe
        (
            &[
                (41.22, 29.11),
                (41.02, 29.00),
                (40.66, 28.88),
                (40.42, 26.70),
                (40.02, 26.18),
            ],
            maritime_eez,
        ), // Turkish Straits TSS
        (
            &[
                (39.85, 25.80),
                (38.90, 25.95),
                (38.22, 26.22),
                (37.76, 26.68),
                (36.65, 27.32),
                (35.90, 28.45),
            ],
            maritime_eez,
        ), // Aegean maritime corridor line
        (
            &[(41.45, 29.35), (42.85, 31.80), (43.65, 35.10)],
            maritime_eez,
        ), // Black Sea offshore lane
        (
            &[
                (35.40, 25.20),
                (34.45, 28.10),
                (34.10, 32.80),
                (32.10, 32.30),
            ],
            maritime_eez,
        ), // East Med Levantine boundary
    ];
    for &(pts, col) in border_arcs {
        for win in pts.windows(2) {
            let p0 = lat_lon_alt_to_vec3(win[0].0, win[0].1, 1.0038);
            let p1 = lat_lon_alt_to_vec3(win[1].0, win[1].1, 1.0038);
            out.push(LineVertex {
                pos: p0.to_array(),
                color: col,
            });
            out.push(LineVertex {
                pos: p1.to_array(),
                color: col,
            });
            segs += 1;
        }
    }
    segs
}

fn append_graticules(out: &mut Vec<LineVertex>) -> usize {
    let grat_col = [92.0 / 255.0, 128.0 / 255.0, 162.0 / 255.0, 0.24];
    let mut segs = 0usize;
    for lat in (-75..=75).step_by(15) {
        let mut pts = Vec::with_capacity(73);
        for lon in (-180..=180).step_by(5) {
            pts.push((f64::from(lat), f64::from(lon)));
        }
        for win in pts.windows(2) {
            let p0 = lat_lon_alt_to_vec3(win[0].0, win[0].1, 1.0012);
            let p1 = lat_lon_alt_to_vec3(win[1].0, win[1].1, 1.0012);
            out.push(LineVertex {
                pos: p0.to_array(),
                color: grat_col,
            });
            out.push(LineVertex {
                pos: p1.to_array(),
                color: grat_col,
            });
            segs += 1;
        }
    }
    for lon in (-180..180).step_by(15) {
        let mut pts = Vec::with_capacity(37);
        for lat in (-85..=85).step_by(5) {
            pts.push((f64::from(lat), f64::from(lon)));
        }
        for win in pts.windows(2) {
            let p0 = lat_lon_alt_to_vec3(win[0].0, win[0].1, 1.0012);
            let p1 = lat_lon_alt_to_vec3(win[1].0, win[1].1, 1.0012);
            out.push(LineVertex {
                pos: p0.to_array(),
                color: grat_col,
            });
            out.push(LineVertex {
                pos: p1.to_array(),
                color: grat_col,
            });
            segs += 1;
        }
    }
    segs
}

fn push_tri_norm(out: &mut Vec<MeshVertex3D>, a: Vec3, b: Vec3, c: Vec3) {
    let n = (b - a).cross(c - a);
    let len_sq = n.length_squared();
    if len_sq < 1e-12 {
        return;
    }
    let norm = (n / len_sq.sqrt()).to_array();
    out.push(MeshVertex3D {
        pos: a.to_array(),
        norm,
    });
    out.push(MeshVertex3D {
        pos: b.to_array(),
        norm,
    });
    out.push(MeshVertex3D {
        pos: c.to_array(),
        norm,
    });
}

fn push_box_3d(out: &mut Vec<MeshVertex3D>, min_c: Vec3, max_c: Vec3) {
    let (x0, y0, z0) = (min_c.x, min_c.y, min_c.z);
    let (x1, y1, z1) = (max_c.x, max_c.y, max_c.z);
    let v000 = Vec3::new(x0, y0, z0);
    let v100 = Vec3::new(x1, y0, z0);
    let v110 = Vec3::new(x1, y1, z0);
    let v010 = Vec3::new(x0, y1, z0);
    let v001 = Vec3::new(x0, y0, z1);
    let v101 = Vec3::new(x1, y0, z1);
    let v111 = Vec3::new(x1, y1, z1);
    let v011 = Vec3::new(x0, y1, z1);
    // +Z front
    push_tri_norm(out, v001, v101, v111);
    push_tri_norm(out, v001, v111, v011);
    // -Z back
    push_tri_norm(out, v100, v000, v010);
    push_tri_norm(out, v100, v010, v110);
    // +X right
    push_tri_norm(out, v101, v100, v110);
    push_tri_norm(out, v101, v110, v111);
    // -X left
    push_tri_norm(out, v000, v001, v011);
    push_tri_norm(out, v000, v011, v010);
    // +Y top
    push_tri_norm(out, v011, v111, v110);
    push_tri_norm(out, v011, v110, v010);
    // -Y bottom
    push_tri_norm(out, v000, v100, v101);
    push_tri_norm(out, v000, v101, v001);
}

#[allow(clippy::too_many_arguments)]
fn push_frustum_y(
    out: &mut Vec<MeshVertex3D>,
    cx: f32,
    cz: f32,
    y0: f32,
    y1: f32,
    r0: f32,
    r1: f32,
    segs: usize,
) {
    let segs = segs.max(5);
    let b_center = Vec3::new(cx, y0, cz);
    let t_center = Vec3::new(cx, y1, cz);
    for i in 0..segs {
        let a0 = (i as f32 / segs as f32) * std::f32::consts::TAU;
        let a1 = ((i + 1) as f32 / segs as f32) * std::f32::consts::TAU;
        let p00 = Vec3::new(cx + r0 * a0.sin(), y0, cz + r0 * a0.cos());
        let p10 = Vec3::new(cx + r0 * a1.sin(), y0, cz + r0 * a1.cos());
        let p01 = Vec3::new(cx + r1 * a0.sin(), y1, cz + r1 * a0.cos());
        let p11 = Vec3::new(cx + r1 * a1.sin(), y1, cz + r1 * a1.cos());
        push_tri_norm(out, p00, p10, p11);
        push_tri_norm(out, p00, p11, p01);
        if r1 > 1e-4 {
            push_tri_norm(out, t_center, p01, p11);
        }
        if r0 > 1e-4 {
            push_tri_norm(out, b_center, p10, p00);
        }
    }
}

fn push_ship_hull_3d(
    out: &mut Vec<MeshVertex3D>,
    hw: f32,
    h: f32,
    stern_z: f32,
    shoulder_z: f32,
    bow_z: f32,
) {
    // Tapered displacement ship hull from stern transom to raked V-bow (+Z)
    push_box_3d(
        out,
        Vec3::new(-hw, 0.0, stern_z),
        Vec3::new(hw, h, shoulder_z),
    );
    let s_bl = Vec3::new(-hw, 0.0, shoulder_z);
    let s_br = Vec3::new(hw, 0.0, shoulder_z);
    let s_tl = Vec3::new(-hw, h, shoulder_z);
    let s_tr = Vec3::new(hw, h, shoulder_z);
    let bow_keel = Vec3::new(0.0, 0.06 * h, bow_z * 0.92);
    let bow_tip = Vec3::new(0.0, h * 1.16, bow_z);
    // Starboard bow flare (+X)
    push_tri_norm(out, bow_keel, s_br, s_tr);
    push_tri_norm(out, bow_keel, s_tr, bow_tip);
    // Port bow flare (-X)
    push_tri_norm(out, s_bl, bow_keel, bow_tip);
    push_tri_norm(out, s_bl, bow_tip, s_tl);
    // Foredeck + bottom keel closeout
    push_tri_norm(out, s_tl, s_tr, bow_tip);
    push_tri_norm(out, s_br, s_bl, bow_keel);
}

fn push_octasphere_3d(out: &mut Vec<MeshVertex3D>, center: Vec3, radius: f32, depth: u8) {
    fn subdivide(
        out: &mut Vec<MeshVertex3D>,
        center: Vec3,
        radius: f32,
        a: Vec3,
        b: Vec3,
        c: Vec3,
        depth: u8,
    ) {
        if depth == 0 {
            let va = center + a.normalize() * radius;
            let vb = center + b.normalize() * radius;
            let vc = center + c.normalize() * radius;
            let centroid = (va + vb + vc) / 3.0 - center;
            let n = (vb - va).cross(vc - va);
            if n.dot(centroid) >= 0.0 {
                push_tri_norm(out, va, vb, vc);
            } else {
                push_tri_norm(out, va, vc, vb);
            }
            return;
        }
        let ab = (a + b).normalize();
        let bc = (b + c).normalize();
        let ca = (c + a).normalize();
        subdivide(out, center, radius, a, ab, ca, depth - 1);
        subdivide(out, center, radius, ab, b, bc, depth - 1);
        subdivide(out, center, radius, bc, c, ca, depth - 1);
        subdivide(out, center, radius, ab, bc, ca, depth - 1);
    }

    let px = Vec3::X;
    let nx = -Vec3::X;
    let py = Vec3::Y;
    let ny = -Vec3::Y;
    let pz = Vec3::Z;
    let nz = -Vec3::Z;
    for (a, b, c) in [
        (py, pz, px),
        (py, px, nz),
        (py, nz, nx),
        (py, nx, pz),
        (ny, px, pz),
        (ny, nz, px),
        (ny, nx, nz),
        (ny, pz, nx),
    ] {
        subdivide(out, center, radius, a, b, c, depth);
    }
}

pub fn build_all_3d_meshes() -> (Vec<MeshVertex3D>, [(i32, i32); MESH_BUCKET_COUNT]) {
    let mut verts = Vec::with_capacity(4096);
    let mut slices = [(0_i32, 0_i32); MESH_BUCKET_COUNT];

    let mut build_bucket = |bucket: MeshBucket, f: fn(&mut Vec<MeshVertex3D>)| {
        let start = verts.len() as i32;
        f(&mut verts);
        let count = verts.len() as i32 - start;
        slices[bucket as usize] = (start, count);
    };

    // 0) Ro-Pax / Ferry: wide hull + long passenger superstructure + twin funnels
    build_bucket(MeshBucket::ShipFerryRoRo, |out| {
        push_ship_hull_3d(out, 0.36, 0.24, -0.92, 0.56, 1.02);
        push_box_3d(
            out,
            Vec3::new(-0.33, 0.24, -0.78),
            Vec3::new(0.33, 0.50, 0.48),
        );
        push_box_3d(
            out,
            Vec3::new(-0.31, 0.50, -0.10),
            Vec3::new(0.31, 0.66, 0.42),
        );
        push_frustum_y(out, -0.14, -0.52, 0.50, 0.78, 0.08, 0.06, 8);
        push_frustum_y(out, 0.14, -0.52, 0.50, 0.78, 0.08, 0.06, 8);
    });

    // 1) Container Ship: sleek long hull + aft bridge tower + 3 stepped TEU bays
    build_bucket(MeshBucket::ShipContainer, |out| {
        push_ship_hull_3d(out, 0.30, 0.22, -0.96, 0.58, 1.08);
        push_box_3d(
            out,
            Vec3::new(-0.27, 0.22, -0.86),
            Vec3::new(0.27, 0.64, -0.62),
        );
        push_box_3d(
            out,
            Vec3::new(-0.26, 0.22, -0.52),
            Vec3::new(0.26, 0.46, -0.18),
        );
        push_box_3d(
            out,
            Vec3::new(-0.26, 0.22, -0.12),
            Vec3::new(0.26, 0.52, 0.22),
        );
        push_box_3d(
            out,
            Vec3::new(-0.24, 0.22, 0.28),
            Vec3::new(0.24, 0.42, 0.56),
        );
    });

    // 2) LNG / Oil Tanker: full beam hull + aft wheelhouse + 4 Moss LNG domes
    build_bucket(MeshBucket::ShipTankerLng, |out| {
        push_ship_hull_3d(out, 0.34, 0.22, -0.95, 0.60, 1.05);
        push_box_3d(
            out,
            Vec3::new(-0.29, 0.22, -0.88),
            Vec3::new(0.29, 0.58, -0.68),
        );
        for z in [-0.42_f32, -0.14, 0.14, 0.42] {
            push_octasphere_3d(out, Vec3::new(0.0, 0.28, z), 0.14, 1);
        }
    });

    // 3) Bulk Carrier: broad hull + aft bridge + 4 cargo hatches + 2 deck cranes
    build_bucket(MeshBucket::ShipBulkCargo, |out| {
        push_ship_hull_3d(out, 0.33, 0.24, -0.92, 0.54, 1.00);
        push_box_3d(
            out,
            Vec3::new(-0.28, 0.24, -0.84),
            Vec3::new(0.28, 0.58, -0.64),
        );
        for z in [-0.45_f32, -0.18, 0.09, 0.36] {
            push_box_3d(
                out,
                Vec3::new(-0.22, 0.24, z - 0.09),
                Vec3::new(0.22, 0.34, z + 0.09),
            );
        }
        push_frustum_y(out, 0.0, -0.32, 0.24, 0.62, 0.04, 0.03, 6);
        push_frustum_y(out, 0.0, 0.22, 0.24, 0.62, 0.04, 0.03, 6);
    });

    // 4) Coastal / Harbor Tug: compact stubby hull + forward tall bridge + towing arch
    build_bucket(MeshBucket::ShipTugCoastal, |out| {
        push_ship_hull_3d(out, 0.40, 0.26, -0.80, 0.35, 0.88);
        push_box_3d(
            out,
            Vec3::new(-0.28, 0.26, -0.10),
            Vec3::new(0.28, 0.66, 0.34),
        );
        push_frustum_y(out, -0.12, -0.26, 0.26, 0.62, 0.06, 0.05, 7);
        push_frustum_y(out, 0.12, -0.26, 0.26, 0.62, 0.06, 0.05, 7);
        push_box_3d(
            out,
            Vec3::new(-0.22, 0.26, -0.66),
            Vec3::new(0.22, 0.40, -0.58),
        );
    });

    // 5) Aircraft: fuselage + swept main wings + tailplane + swept vertical stabilizer
    build_bucket(MeshBucket::Aircraft3D, |out| {
        // Fuselage & tapered nose/tail cone
        push_box_3d(
            out,
            Vec3::new(-0.11, -0.06, -0.78),
            Vec3::new(0.11, 0.14, 0.66),
        );
        push_tri_norm(
            out,
            Vec3::new(-0.11, 0.14, 0.66),
            Vec3::new(0.11, 0.14, 0.66),
            Vec3::new(0.0, 0.02, 1.06),
        );
        push_tri_norm(
            out,
            Vec3::new(0.11, -0.06, 0.66),
            Vec3::new(-0.11, -0.06, 0.66),
            Vec3::new(0.0, 0.02, 1.06),
        );
        push_tri_norm(
            out,
            Vec3::new(0.11, 0.14, 0.66),
            Vec3::new(0.11, -0.06, 0.66),
            Vec3::new(0.0, 0.02, 1.06),
        );
        push_tri_norm(
            out,
            Vec3::new(-0.11, -0.06, 0.66),
            Vec3::new(-0.11, 0.14, 0.66),
            Vec3::new(0.0, 0.02, 1.06),
        );
        // Swept main wings
        push_box_3d(
            out,
            Vec3::new(-1.05, 0.01, -0.22),
            Vec3::new(-0.11, 0.06, 0.14),
        );
        push_box_3d(
            out,
            Vec3::new(0.11, 0.01, -0.22),
            Vec3::new(1.05, 0.06, 0.14),
        );
        // Horizontal tailplane + vertical fin
        push_box_3d(
            out,
            Vec3::new(-0.42, 0.04, -0.82),
            Vec3::new(0.42, 0.08, -0.60),
        );
        push_box_3d(
            out,
            Vec3::new(-0.03, 0.08, -0.84),
            Vec3::new(0.03, 0.44, -0.58),
        );
    });

    // 6) Satellite: bus + nadir optical/radar dish + twin wide solar array wings
    build_bucket(MeshBucket::Satellite3D, |out| {
        push_box_3d(
            out,
            Vec3::new(-0.24, -0.20, -0.24),
            Vec3::new(0.24, 0.24, 0.24),
        );
        push_frustum_y(out, 0.0, 0.0, -0.34, -0.18, 0.18, 0.05, 10);
        push_box_3d(
            out,
            Vec3::new(-1.45, -0.02, -0.26),
            Vec3::new(-0.28, 0.03, 0.26),
        );
        push_box_3d(
            out,
            Vec3::new(0.28, -0.02, -0.26),
            Vec3::new(1.45, 0.03, 0.26),
        );
    });

    // 7) Port STS Gantry Crane: twin sill rails + 4 legs + machinery house + cantilevered boom + trolley
    build_bucket(MeshBucket::PortCraneSts, |out| {
        push_box_3d(
            out,
            Vec3::new(-0.42, 0.0, -0.45),
            Vec3::new(-0.28, 0.10, 0.45),
        );
        push_box_3d(
            out,
            Vec3::new(0.28, 0.0, -0.45),
            Vec3::new(0.42, 0.10, 0.45),
        );
        for (lx, lz) in [
            (-0.35_f32, -0.36_f32),
            (-0.35, 0.36),
            (0.35, -0.36),
            (0.35, 0.36),
        ] {
            push_box_3d(
                out,
                Vec3::new(lx - 0.06, 0.10, lz - 0.06),
                Vec3::new(lx + 0.06, 1.00, lz + 0.06),
            );
        }
        push_box_3d(
            out,
            Vec3::new(-0.38, 0.72, -0.46),
            Vec3::new(0.38, 0.98, 0.46),
        );
        push_box_3d(
            out,
            Vec3::new(-0.20, 0.78, -0.65),
            Vec3::new(0.20, 0.90, 1.38),
        );
        push_box_3d(
            out,
            Vec3::new(-0.14, 0.46, 0.88),
            Vec3::new(0.14, 0.78, 1.06),
        );
    });

    // 8) Storage Tank: 14-sided oil/LNG tank + conical dome cap
    build_bucket(MeshBucket::StorageTank3D, |out| {
        push_frustum_y(out, 0.0, 0.0, 0.0, 0.78, 0.65, 0.65, 14);
        push_frustum_y(out, 0.0, 0.0, 0.78, 0.98, 0.67, 0.04, 14);
    });

    // 9) Lighthouse / Seamark Buoy: flared tower/buoy cone + lantern gallery + dome
    build_bucket(MeshBucket::LighthouseBuoy3D, |out| {
        push_frustum_y(out, 0.0, 0.0, 0.0, 0.72, 0.34, 0.18, 10);
        push_frustum_y(out, 0.0, 0.0, 0.72, 0.92, 0.22, 0.22, 10);
        push_frustum_y(out, 0.0, 0.0, 0.92, 1.12, 0.24, 0.02, 10);
    });

    // 10) Offshore Wind Turbine: tall tapered tower + top nacelle + 3 rotor blades (0/120/240 deg)
    build_bucket(MeshBucket::WindTurbine3D, |out| {
        push_frustum_y(out, 0.0, 0.0, 0.0, 1.25, 0.12, 0.06, 10);
        push_box_3d(
            out,
            Vec3::new(-0.08, 1.20, -0.18),
            Vec3::new(0.08, 1.34, 0.18),
        );
        for deg in [0.0_f32, 120.0, 240.0] {
            let rad = deg.to_radians();
            let dir = Vec3::new(rad.sin(), rad.cos(), 0.0);
            let perp = Vec3::new(rad.cos(), -rad.sin(), 0.0) * 0.045;
            let hub = Vec3::new(0.0, 1.27, 0.21);
            let tip = hub + dir * 0.68;
            let mid = hub + dir * 0.12;
            let fwd = Vec3::new(0.0, 0.0, 0.025);
            push_tri_norm(out, mid - perp, mid + perp, tip);
            push_tri_norm(out, mid + perp + fwd, mid - perp + fwd, tip + fwd);
        }
    });

    // 11) Spatial Pin Obelisk: diamond beacon + collar
    build_bucket(MeshBucket::SpatialPinObelisk, |out| {
        push_frustum_y(out, 0.0, 0.0, 0.0, 0.14, 0.36, 0.28, 8);
        push_frustum_y(out, 0.0, 0.0, 0.14, 0.68, 0.04, 0.26, 6);
        push_frustum_y(out, 0.0, 0.0, 0.68, 1.18, 0.26, 0.01, 6);
    });

    // 12) Crisis Shock Sphere: subdivided geodesic sphere (USGS / EONET)
    build_bucket(MeshBucket::CrisisShockSphere, |out| {
        push_octasphere_3d(out, Vec3::ZERO, 0.72, 2);
    });

    (verts, slices)
}

#[derive(Debug, Clone, Copy)]
pub struct Camera4D {
    pub focus_lat_deg: f64,
    pub focus_lon_deg: f64,
    pub distance: f32,
    pub tilt_deg: f32,
    pub bearing_deg: f32,
    pub fov_y_rad: f32,
}

impl Camera4D {
    pub fn from_app_params(
        focus_lat_deg: f64,
        focus_lon_deg: f64,
        zoom: f32,
        tilt_deg: f32,
        bearing_deg: f32,
    ) -> Self {
        let clamped_zoom = zoom.clamp(0.55, 32.0);
        let distance = (1.0038 + 2.28 / clamped_zoom.powf(1.52)).clamp(1.0055, 5.4);
        Self {
            focus_lat_deg,
            focus_lon_deg,
            distance,
            tilt_deg: tilt_deg.clamp(0.0, 72.0),
            bearing_deg,
            fov_y_rad: 42.0_f32.to_radians(),
        }
    }

    pub fn view_matrices(&self, aspect: f32) -> (Vec3, Mat4, Mat4) {
        let focus = lat_lon_alt_to_vec3(self.focus_lat_deg, self.focus_lon_deg, 1.002);
        let (east, north, up_surf) = local_enu_basis(self.focus_lat_deg, self.focus_lon_deg);
        let b = self.bearing_deg.to_radians();
        let t = self.tilt_deg.clamp(0.0, 72.0).to_radians();
        let forward_horiz = (north * b.cos() + east * b.sin()).normalize();
        let arm_dir = (up_surf * t.cos() - forward_horiz * t.sin()).normalize();
        let cam_up = (up_surf * t.sin() + forward_horiz * t.cos()).normalize();
        let eye_offset = (self.distance - 1.002).max(0.0045);
        let eye = focus + arm_dir * eye_offset;

        let view = glam::camera::rh::view::look_at_mat4(eye, focus, cam_up);
        let near = ((self.distance - 1.0).max(0.001) * 0.18).clamp(0.0005, 0.25);
        let far = (self.distance + 5.2).max(8.0);
        let proj =
            glam::camera::rh::proj::opengl::perspective(self.fov_y_rad, aspect.max(0.2), near, far);
        (eye, view, proj * view)
    }

    /// Unprojects a viewport cursor point onto the unit globe sphere via ray-sphere intersection.
    pub fn unproject_screen_to_lat_lon(&self, pos: Pos2f, viewport: RectF) -> Option<(f64, f64)> {
        if viewport.w <= 4.0 || viewport.h <= 4.0 {
            return None;
        }
        let ndc_x = ((pos.x - viewport.x) / viewport.w) * 2.0 - 1.0;
        let ndc_y = 1.0 - ((pos.y - viewport.y) / viewport.h) * 2.0;
        let aspect = viewport.w / viewport.h;
        let (eye, _view, vp) = self.view_matrices(aspect);
        let inv_vp = vp.inverse();
        let near_w = inv_vp * Vec4::new(ndc_x, ndc_y, -1.0, 1.0);
        let far_w = inv_vp * Vec4::new(ndc_x, ndc_y, 1.0, 1.0);
        if near_w.w.abs() < 1e-6 || far_w.w.abs() < 1e-6 {
            return None;
        }
        let p_near = near_w.truncate() / near_w.w;
        let p_far = far_w.truncate() / far_w.w;
        let dir = (p_far - p_near).normalize_or_zero();
        if dir.length_squared() < 1e-6 {
            return None;
        }
        let b = eye.dot(dir);
        let c = eye.length_squared() - 1.002 * 1.002;
        let disc = b * b - c;
        if disc < 0.0 {
            return None;
        }
        let t = -b - disc.sqrt();
        if t <= 0.0 {
            return None;
        }
        let hit = (eye + dir * t).normalize();
        let lat_deg = f64::from(hit.y.clamp(-1.0, 1.0).asin()).to_degrees();
        let lon_deg = f64::from(hit.x.atan2(hit.z)).to_degrees();
        Some((lat_deg, lon_deg))
    }

    /// Projects a 3D world coordinate into screen viewport coordinates with exact ray-sphere
    /// horizon occlusion checking.
    pub fn project_world_to_screen(&self, world_pos: Vec3, viewport: RectF) -> Option<Pos2f> {
        if viewport.w <= 4.0 || viewport.h <= 4.0 {
            return None;
        }
        let aspect = viewport.w / viewport.h;
        let (eye, _view, view_proj) = self.view_matrices(aspect);

        let ray = world_pos - eye;
        let ray_len = ray.length();
        if ray_len < 1e-4 {
            return None;
        }
        let dir = ray / ray_len;
        let r_occ = 0.996_f32;
        let b = eye.dot(dir);
        let c = eye.length_squared() - r_occ * r_occ;
        let disc = b * b - c;
        if disc > 0.0 {
            let t_hit = -b - disc.sqrt();
            if t_hit > 0.0 && t_hit < ray_len - 0.006 {
                return None;
            }
        }

        let clip = view_proj * world_pos.extend(1.0);
        if clip.w <= 0.0001 {
            return None;
        }
        let ndc = clip.truncate() / clip.w;
        if ndc.z < -1.0
            || ndc.z > 1.0
            || ndc.x < -1.15
            || ndc.x > 1.15
            || ndc.y < -1.15
            || ndc.y > 1.15
        {
            return None;
        }
        Some(Pos2f::new(
            viewport.x + (ndc.x * 0.5 + 0.5) * viewport.w,
            viewport.y + (0.5 - ndc.y * 0.5) * viewport.h,
        ))
    }
}

#[derive(Debug, Clone)]
pub struct WorldPin3D {
    pub pin: IngestPin,
    pub world_pos: Vec3,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub alt_m: f64,
}

#[derive(Debug, Clone)]
pub struct WorldStormCone3D {
    pub storm_id: String,
    pub name: String,
    pub world_pos: Vec3,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub max_wind_kn: f64,
    pub central_pressure_hpa: f64,
    pub radius_34kt_nm: f64,
    pub strike_probability: f64,
    pub lead_hour: f64,
}

#[derive(Debug, Clone, Default)]
pub struct Forecast4DSummary {
    pub active_corridor: &'static str,
    pub target_unix_s: i64,
    pub replay_point_count: usize,
    pub forecast_arc_points: usize,
    pub cone_radius_nm: f64,
    pub ghost_delta_points: usize,
    pub satellite_count: usize,
    pub orbit_ring_count: usize,
    pub ship_ferry_count: usize,
    pub ship_container_count: usize,
    pub ship_tanker_count: usize,
    pub ship_bulk_count: usize,
    pub ship_tug_count: usize,
    pub aircraft_3d_count: usize,
    pub usgs_3d_count: usize,
    pub eonet_3d_count: usize,
    pub ghost_3d_count: usize,
    pub lod_tier: u8,
    pub lod2_building_count: usize,
    pub lod2_crane_count: usize,
    pub lod2_tank_count: usize,
    pub lod2_seamark_count: usize,
    pub lod2_wind_turbine_count: usize,
    pub lod2_ukc_count: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LodTier {
    Lod0Orbital = 0,
    Lod1Regional = 1,
    Lod2Harbor = 2,
}

#[must_use]
pub fn lod_tier_for_distance(distance: f32) -> LodTier {
    if distance < 1.18 {
        LodTier::Lod2Harbor
    } else if distance < 1.60 {
        LodTier::Lod1Regional
    } else {
        LodTier::Lod0Orbital
    }
}

#[inline]
fn in_focus_view_cone(pos: Vec3, focus_dir: Vec3, min_cos: f32) -> bool {
    pos.normalize_or_zero().dot(focus_dir) >= min_cos
}

fn cached_vessel_meta_map() -> &'static HashMap<u64, VesselStaticMeta> {
    static VESSEL_META_CACHE: OnceLock<HashMap<u64, VesselStaticMeta>> = OnceLock::new();
    VESSEL_META_CACHE.get_or_init(|| load_cached_vessel_meta_map(&default_cache_dir()))
}

fn lod2_lru_store() -> &'static Mutex<VecDeque<(String, Osm3dTile)>> {
    static LOD2_TILE_LRU: OnceLock<Mutex<VecDeque<(String, Osm3dTile)>>> = OnceLock::new();
    LOD2_TILE_LRU.get_or_init(|| Mutex::new(VecDeque::with_capacity(4)))
}

/// Invalidates cached LOD 2 tiles when a background Overpass fetch writes new geometry.
pub fn invalidate_osm_3d_lru() {
    if let Ok(mut guard) = lod2_lru_store().lock() {
        guard.clear();
    }
}

fn cached_lod2_tile(lat_deg: f64, lon_deg: f64, allow_network: bool) -> Osm3dTile {
    let (key, _, _) = caelus_ingest::quantize_osm_tile_key(lat_deg, lon_deg);
    if let Ok(mut guard) = lod2_lru_store().lock() {
        if let Some(pos) = guard.iter().position(|(k, _)| *k == key) {
            if let Some(entry) = guard.remove(pos) {
                let tile = entry.1.clone();
                guard.push_front(entry);
                return tile;
            }
        }
    }
    let tile = load_or_request_osm_3d_tile(&default_cache_dir(), lat_deg, lon_deg, allow_network);
    if let Ok(mut guard) = lod2_lru_store().lock() {
        while guard.len() >= 4 {
            let _ = guard.pop_back();
        }
        guard.push_front((key, tile.clone()));
    }
    tile
}

fn cached_xtdb_history() -> &'static [HistoricalTrackPoint] {
    static XTDB_CACHE: OnceLock<Vec<HistoricalTrackPoint>> = OnceLock::new();
    XTDB_CACHE.get_or_init(|| {
        let path = default_cache_dir().join("xtdb_4d_history.json");
        let Ok(bytes) = fs::read(path) else {
            return Vec::new();
        };
        serde_json::from_slice(&bytes).unwrap_or_default()
    })
}

fn cached_bathy_store() -> Option<&'static MmapBathymetryStore> {
    static BATHY_CACHE: OnceLock<Option<MmapBathymetryStore>> = OnceLock::new();
    BATHY_CACHE
        .get_or_init(load_default_bathymetry_store)
        .as_ref()
}

fn classify_ship_bucket_and_dims(
    pin: &IngestPin,
    meta: Option<&VesselStaticMeta>,
    lod: LodTier,
    scale_bias: f32,
) -> (MeshBucket, [f32; 3], [f32; 3]) {
    let st = meta.map_or(0, |m| m.ship_type);
    let bucket = match st {
        60..=69 => MeshBucket::ShipFerryRoRo,
        71..=74 => MeshBucket::ShipContainer,
        80..=89 => MeshBucket::ShipTankerLng,
        70 | 75..=79 => MeshBucket::ShipBulkCargo,
        30..=59 => MeshBucket::ShipTugCoastal,
        _ => {
            let low = pin.label.to_ascii_lowercase();
            if low.contains("ferry") || low.contains("ro-ro") || low.contains("pax") {
                MeshBucket::ShipFerryRoRo
            } else if low.contains("container") || low.contains("teu") || low.contains("express") {
                MeshBucket::ShipContainer
            } else if low.contains("tanker") || low.contains("lng") || low.contains("oil") {
                MeshBucket::ShipTankerLng
            } else if low.contains("bulk") || low.contains("cargo") || low.contains("carrier") {
                MeshBucket::ShipBulkCargo
            } else {
                MeshBucket::ShipTugCoastal
            }
        }
    };

    let rgb = match bucket {
        MeshBucket::ShipFerryRoRo => [0.16, 0.56, 0.78],
        MeshBucket::ShipContainer => [0.20, 0.44, 0.76],
        MeshBucket::ShipTankerLng => [0.80, 0.30, 0.24],
        MeshBucket::ShipBulkCargo => [0.74, 0.48, 0.22],
        _ => [0.14, 0.60, 0.38],
    };

    let default_loa = match bucket {
        MeshBucket::ShipContainer | MeshBucket::ShipTankerLng => 210.0_f32,
        MeshBucket::ShipBulkCargo => 170.0_f32,
        MeshBucket::ShipFerryRoRo => 140.0_f32,
        _ => 38.0_f32,
    };
    let loa_m = meta.map_or(default_loa, |m| m.loa_m).clamp(22.0, 380.0);
    let beam_m = meta
        .map_or(default_loa * 0.16, |m| m.beam_m)
        .clamp(6.0, 58.0);

    let scale_xyz = if lod == LodTier::Lod2Harbor {
        let len_u =
            ((loa_m / 6_371_000.0) * 6.5).max(scale_bias * 0.42 * (loa_m / 110.0).clamp(0.55, 2.0));
        let wid_u = ((beam_m / 6_371_000.0) * 8.0)
            .max(scale_bias * 0.38 * (beam_m / 18.0).clamp(0.55, 1.8));
        [wid_u, (wid_u * 0.95).max(len_u * 0.32), len_u]
    } else {
        let lf = (loa_m / 110.0).clamp(0.55, 2.05);
        let bf = (beam_m / 18.0).clamp(0.55, 1.75);
        let s = scale_bias * 0.72;
        [s * bf, s * (0.75 + 0.25 * lf), s * lf]
    };
    (bucket, rgb, scale_xyz)
}

pub struct Scene4DState {
    pub sun_dir: Vec3,
    pub pins_3d: Vec<WorldPin3D>,
    pub storm_cones_3d: Vec<WorldStormCone3D>,
    pub buckets: [Vec<EntityInstance3DGpu>; MESH_BUCKET_COUNT],
    pub ghost_buckets: [Vec<EntityInstance3DGpu>; MESH_BUCKET_COUNT],
    pub solid_tris: Vec<SolidVertex3D>,
    pub dynamic_lines: Vec<LineVertex>,
    pub dynamic_tris: Vec<LineVertex>,
    pub summary: Forecast4DSummary,
}

impl Scene4DState {
    #[must_use]
    pub fn total_instance_count(&self) -> usize {
        self.buckets.iter().map(Vec::len).sum::<usize>()
            + self.ghost_buckets.iter().map(Vec::len).sum::<usize>()
    }

    #[allow(clippy::too_many_arguments)]
    pub fn build(
        ingest: &ArchivedIngestSnapshot,
        celestrak_elems: &[CelestrakElements],
        time_hour: f64,
        domain: DomainMode,
        core_snap: &CoreSnapshot,
        what_if: WhatIfSliders,
        backup_pier_b: bool,
        storm_drill: bool,
        route_start_idx: usize,
        route_end_idx: usize,
        camera: &Camera4D,
        spatial_pins: &[SpatialPin],
        allow_tile_network: bool,
        selected_code: Option<&str>,
    ) -> Self {
        let base_unix_s = if ingest.epoch_unix_s > 0 {
            ingest.epoch_unix_s as i64
        } else {
            1_760_000_000
        };
        let target_unix_s = base_unix_s + (time_hour * 3600.0).round() as i64;
        let sun_dir = solar_subpoint_vec3(target_unix_s);

        let lod = lod_tier_for_distance(camera.distance);
        let focus_dir =
            lat_lon_alt_to_vec3(camera.focus_lat_deg, camera.focus_lon_deg, 1.0).normalize();
        let min_cull_cos = match lod {
            LodTier::Lod0Orbital => -1.0_f32,
            LodTier::Lod1Regional => 0.15_f32,
            LodTier::Lod2Harbor => 0.985_f32,
        };

        // Index historical points by entity code for T-24h -> T0 real replay interpolation.
        let mut hist_by_code: HashMap<&str, Vec<&caelus_ingest::HistoricalTrackPoint>> =
            HashMap::new();
        for hp in &ingest.history {
            hist_by_code.entry(hp.code.as_str()).or_default().push(hp);
        }
        for hp in cached_xtdb_history() {
            hist_by_code.entry(hp.code.as_str()).or_default().push(hp);
        }
        for vec_pts in hist_by_code.values_mut() {
            vec_pts.sort_by_key(|p| p.observed_unix_s);
        }

        let vessel_meta = cached_vessel_meta_map();
        let bathy_store = cached_bathy_store();

        let mut pins_3d = Vec::with_capacity(ingest.pins.len() + 48);
        let mut buckets: [Vec<EntityInstance3DGpu>; MESH_BUCKET_COUNT] =
            std::array::from_fn(|_| Vec::new());
        let mut ghost_buckets: [Vec<EntityInstance3DGpu>; MESH_BUCKET_COUNT] =
            std::array::from_fn(|_| Vec::new());
        let mut solid_tris = Vec::with_capacity(4096);
        let mut dynamic_lines = Vec::with_capacity(8192);
        let mut dynamic_tris = Vec::with_capacity(1024);
        let mut replay_point_count = 0usize;

        let mut ship_ferry_count = 0usize;
        let mut ship_container_count = 0usize;
        let mut ship_tanker_count = 0usize;
        let mut ship_bulk_count = 0usize;
        let mut ship_tug_count = 0usize;
        let mut aircraft_3d_count = 0usize;
        let mut usgs_3d_count = 0usize;
        let mut eonet_3d_count = 0usize;
        let mut ghost_3d_count = 0usize;

        // 1) Space domain: propagate real SGP4 orbits to exact target_unix_s + footprint cones
        let sats = propagate_elements_at_unix(celestrak_elems, target_unix_s);
        let sat_count = sats.len();
        let space_alpha = if domain == DomainMode::SpaceTle {
            1.0
        } else {
            0.80
        };
        for sat in sats {
            let r = entity_world_radius(FeedKind::CelesTrak, sat.alt_km * 1000.0);
            let pos = lat_lon_alt_to_vec3(sat.lat_deg, sat.lon_deg, r);
            let up = pos.normalize();
            let fwd = tangent_forward_from_heading(sat.lat_deg, sat.lon_deg, sat.heading_deg);
            let code = format!("NORAD-{}", sat.norad_id);
            let is_sel = selected_code == Some(code.as_str());
            let pin = IngestPin {
                id: sat.norad_id,
                feed_kind: FeedKind::CelesTrak,
                code,
                label: format!(
                    "{} ({:.0} km, {:.2} km/s, Egim {:.1}°)",
                    sat.name, sat.alt_km, sat.speed_kms, sat.inclination_deg
                ),
                lat_deg: sat.lat_deg,
                lon_deg: sat.lon_deg,
                alt_m: sat.alt_km * 1000.0,
                speed_knots: sat.speed_kms * 1943.844,
                heading_deg: sat.heading_deg,
                value_metric: sat.inclination_deg,
                source_name: "CelesTrak NORAD GP + SGP4".to_owned(),
                epistemic_tag: "4D Yorunge Yayilimi".to_owned(),
                observed_unix_s: target_unix_s.max(0) as u64,
            };
            let s = if is_sel { 0.022 } else { 0.015 };
            buckets[MeshBucket::Satellite3D as usize].push(EntityInstance3DGpu {
                center: pos.to_array(),
                forward: fwd.to_array(),
                normal: up.to_array(),
                color: if is_sel {
                    [1.0, 0.85, 0.25, 1.0]
                } else {
                    [0.35, 0.88, 0.92, space_alpha]
                },
                scale_xyz: [s, s * 0.85, s],
            });
            let ground = lat_lon_alt_to_vec3(sat.lat_deg, sat.lon_deg, 1.002);
            dynamic_lines.push(LineVertex {
                pos: pos.to_array(),
                color: [0.35, 0.88, 0.92, 0.28],
            });
            dynamic_lines.push(LineVertex {
                pos: ground.to_array(),
                color: [0.35, 0.88, 0.92, 0.06],
            });
            if domain == DomainMode::SpaceTle || is_sel {
                append_satellite_footprint_cone(
                    &mut dynamic_tris,
                    pos,
                    sat.lat_deg,
                    sat.lon_deg,
                    2.8,
                    [0.32, 0.86, 0.94, 0.14],
                );
            }
            pins_3d.push(WorldPin3D {
                pin,
                world_pos: pos,
                lat_deg: sat.lat_deg,
                lon_deg: sat.lon_deg,
                alt_m: sat.alt_km * 1000.0,
            });
        }

        let mut orbit_ring_count = 0usize;
        for el in celestrak_elems.iter().take(6) {
            let track = sample_satellite_orbit_track_latlonalt(el, target_unix_s, 64);
            if track.len() >= 16 {
                orbit_ring_count += 1;
                let ring_col = if domain == DomainMode::SpaceTle {
                    [0.42, 0.86, 0.92, 0.56]
                } else {
                    [0.42, 0.86, 0.92, 0.24]
                };
                for idx in 0..track.len() {
                    let next = (idx + 1) % track.len();
                    let (la0, lo0, alt0) = track[idx];
                    let (la1, lo1, alt1) = track[next];
                    let p0 = lat_lon_alt_to_vec3(
                        la0,
                        lo0,
                        entity_world_radius(FeedKind::CelesTrak, alt0 * 1000.0),
                    );
                    let p1 = lat_lon_alt_to_vec3(
                        la1,
                        lo1,
                        entity_world_radius(FeedKind::CelesTrak, alt1 * 1000.0),
                    );
                    dynamic_lines.push(LineVertex {
                        pos: p0.to_array(),
                        color: ring_col,
                    });
                    dynamic_lines.push(LineVertex {
                        pos: p1.to_array(),
                        color: ring_col,
                    });
                }
            }
        }

        // 2) Real Surface, Air & Crisis Entities with 4D Replay (T-24h..T0), Ghost Delta & Frustum Cull
        let scale_bias = (camera.distance * 0.0055).clamp(0.0028, 0.022);
        let show_ghost_ships =
            time_hour > 0.25 || what_if.speed_delta_kn.abs() > 0.2 || backup_pier_b;

        for raw_pin in &ingest.pins {
            if raw_pin.feed_kind == FeedKind::CelesTrak && !celestrak_elems.is_empty() {
                continue;
            }
            if raw_pin.feed_kind == FeedKind::UsgsQuake && time_hour < -0.5 {
                let target_u = target_unix_s.max(0) as u64;
                if raw_pin.observed_unix_s > target_u + 1800 {
                    continue;
                }
            }

            let (mut lat, mut lon, mut alt_m, mut hdg) = (
                raw_pin.lat_deg,
                raw_pin.lon_deg,
                raw_pin.alt_m,
                raw_pin.heading_deg,
            );

            if time_hour < -0.1 {
                if let Some(hist) = hist_by_code.get(raw_pin.code.as_str()) {
                    replay_point_count += hist.len();
                    if let Some((ilat, ilon, ialt, ihdg)) =
                        interpolate_history_at_unix(hist, target_unix_s.max(0) as u64)
                    {
                        lat = ilat;
                        lon = ilon;
                        alt_m = ialt;
                        hdg = ihdg;
                    }
                    for win in hist.windows(2) {
                        let p0 = lat_lon_alt_to_vec3(
                            win[0].lat_deg,
                            win[0].lon_deg,
                            entity_world_radius(win[0].feed_kind, win[0].alt_m),
                        );
                        let p1 = lat_lon_alt_to_vec3(
                            win[1].lat_deg,
                            win[1].lon_deg,
                            entity_world_radius(win[1].feed_kind, win[1].alt_m),
                        );
                        dynamic_lines.push(LineVertex {
                            pos: p0.to_array(),
                            color: [0.63, 0.38, 0.03, 0.65],
                        });
                        dynamic_lines.push(LineVertex {
                            pos: p1.to_array(),
                            color: [0.63, 0.38, 0.03, 0.65],
                        });
                    }
                } else if raw_pin.speed_knots > 0.5
                    && matches!(
                        raw_pin.feed_kind,
                        FeedKind::DigitrafficAis | FeedKind::OpenSkyAegean | FeedKind::Nmea0183
                    )
                {
                    let back_h = time_hour.abs().min(3.0);
                    let rev_hdg = (raw_pin.heading_deg + 180.0).rem_euclid(360.0);
                    let dr = compute_dead_reckoning(
                        raw_pin.lat_deg,
                        raw_pin.lon_deg,
                        raw_pin.speed_knots,
                        rev_hdg,
                        back_h * 3600.0,
                    );
                    lat = dr.lat_deg;
                    lon = dr.lon_deg;
                }
            } else if time_hour > 0.1
                && raw_pin.speed_knots > 0.5
                && matches!(
                    raw_pin.feed_kind,
                    FeedKind::DigitrafficAis | FeedKind::OpenSkyAegean | FeedKind::Nmea0183
                )
            {
                let fwd_hours = if raw_pin.feed_kind == FeedKind::OpenSkyAegean {
                    time_hour.min(6.0)
                } else {
                    time_hour.min(72.0)
                };
                let dr = compute_dead_reckoning(
                    raw_pin.lat_deg,
                    raw_pin.lon_deg,
                    raw_pin.speed_knots,
                    raw_pin.heading_deg,
                    fwd_hours * 3600.0,
                );
                lat = dr.lat_deg;
                lon = dr.lon_deg;
            }

            let is_sel = selected_code == Some(raw_pin.code.as_str());
            let mut r = entity_world_radius(raw_pin.feed_kind, alt_m);
            if raw_pin.feed_kind == FeedKind::DigitrafficAis
                || raw_pin.feed_kind == FeedKind::Nmea0183
            {
                r = 1.0020;
            }
            let pos = lat_lon_alt_to_vec3(lat, lon, r);
            if !is_sel && !in_focus_view_cone(pos, focus_dir, min_cull_cos) {
                continue;
            }

            let up = pos.normalize();
            let fwd = tangent_forward_from_heading(lat, lon, hdg);

            match raw_pin.feed_kind {
                FeedKind::DigitrafficAis | FeedKind::Nmea0183 => {
                    let emphasis = if domain == DomainMode::MaritimeAis {
                        1.0
                    } else {
                        0.68
                    };
                    let meta = vessel_meta.get(&raw_pin.id);
                    let (bucket, rgb, mut scale_xyz) =
                        classify_ship_bucket_and_dims(raw_pin, meta, lod, scale_bias);
                    match bucket {
                        MeshBucket::ShipFerryRoRo => ship_ferry_count += 1,
                        MeshBucket::ShipContainer => ship_container_count += 1,
                        MeshBucket::ShipTankerLng => ship_tanker_count += 1,
                        MeshBucket::ShipBulkCargo => ship_bulk_count += 1,
                        _ => ship_tug_count += 1,
                    }
                    if is_sel {
                        scale_xyz = [
                            scale_xyz[0] * 1.55,
                            scale_xyz[1] * 1.55,
                            scale_xyz[2] * 1.55,
                        ];
                    }
                    let color = if is_sel {
                        [1.0, 0.88, 0.25, 1.0]
                    } else {
                        [rgb[0], rgb[1], rgb[2], emphasis]
                    };
                    buckets[bucket as usize].push(EntityInstance3DGpu {
                        center: pos.to_array(),
                        forward: fwd.to_array(),
                        normal: up.to_array(),
                        color,
                        scale_xyz,
                    });

                    // Ship Kelvin V-wake trail behind stern at LOD 1 / LOD 2
                    if lod != LodTier::Lod0Orbital && raw_pin.speed_knots > 1.5 {
                        let right = up.cross(fwd).normalize_or_zero();
                        let stern = pos - fwd * (scale_xyz[2] * 0.9);
                        let wake_len =
                            (scale_xyz[2] * (1.8 + (raw_pin.speed_knots as f32 * 0.08))).min(0.018);
                        let w_l = stern - fwd * wake_len - right * (wake_len * 0.34);
                        let w_r = stern - fwd * wake_len + right * (wake_len * 0.34);
                        let wake_col = [0.76, 0.90, 0.96, 0.56];
                        dynamic_lines.push(LineVertex {
                            pos: stern.to_array(),
                            color: wake_col,
                        });
                        dynamic_lines.push(LineVertex {
                            pos: w_l.to_array(),
                            color: [0.76, 0.90, 0.96, 0.08],
                        });
                        dynamic_lines.push(LineVertex {
                            pos: stern.to_array(),
                            color: wake_col,
                        });
                        dynamic_lines.push(LineVertex {
                            pos: w_r.to_array(),
                            color: [0.76, 0.90, 0.96, 0.08],
                        });
                    }

                    // 4D Counterfactual Ghost Delta 3D ship phantom
                    if show_ghost_ships && raw_pin.speed_knots > 1.5 && ghost_3d_count < 120 {
                        let delta_kn = if what_if.speed_delta_kn.abs() > 0.2 {
                            what_if.speed_delta_kn
                        } else {
                            2.5
                        };
                        let alt_spd = (raw_pin.speed_knots + delta_kn).max(1.0);
                        let alt_hdg = (raw_pin.heading_deg + if backup_pier_b { 5.0 } else { 0.0 })
                            .rem_euclid(360.0);
                        let ghost_hours = if time_hour > 0.25 {
                            time_hour.min(72.0)
                        } else {
                            6.0
                        };
                        let gdr = compute_dead_reckoning(
                            raw_pin.lat_deg,
                            raw_pin.lon_deg,
                            alt_spd,
                            alt_hdg,
                            ghost_hours * 3600.0,
                        );
                        let gpos = lat_lon_alt_to_vec3(gdr.lat_deg, gdr.lon_deg, 1.0022);
                        let gup = gpos.normalize();
                        let gfwd = tangent_forward_from_heading(gdr.lat_deg, gdr.lon_deg, alt_hdg);
                        ghost_buckets[bucket as usize].push(EntityInstance3DGpu {
                            center: gpos.to_array(),
                            forward: gfwd.to_array(),
                            normal: gup.to_array(),
                            color: [0.92, 0.68, 0.22, 0.36],
                            scale_xyz,
                        });
                        dynamic_lines.push(LineVertex {
                            pos: pos.to_array(),
                            color: [0.92, 0.68, 0.22, 0.28],
                        });
                        dynamic_lines.push(LineVertex {
                            pos: gpos.to_array(),
                            color: [0.92, 0.68, 0.22, 0.45],
                        });
                        ghost_3d_count += 1;
                    }
                }
                FeedKind::OpenSkyAegean => {
                    aircraft_3d_count += 1;
                    let emphasis = if domain == DomainMode::AirAdsb {
                        1.0
                    } else {
                        0.76
                    };
                    let right = up.cross(fwd).normalize_or_zero();
                    let pitch_rad = (raw_pin.value_metric / 16.0).clamp(-0.45, 0.45) as f32;
                    let pitched_fwd = (fwd * pitch_rad.cos() + up * pitch_rad.sin()).normalize();
                    let pitched_up = pitched_fwd.cross(right).normalize_or_zero();
                    let s = scale_bias * if is_sel { 1.85 } else { 1.18 };
                    buckets[MeshBucket::Aircraft3D as usize].push(EntityInstance3DGpu {
                        center: pos.to_array(),
                        forward: pitched_fwd.to_array(),
                        normal: (if pitched_up.length_squared() > 0.5 {
                            pitched_up
                        } else {
                            up
                        })
                        .to_array(),
                        color: if is_sel {
                            [1.0, 0.88, 0.25, 1.0]
                        } else {
                            [217.0 / 255.0, 148.0 / 255.0, 26.0 / 255.0, emphasis]
                        },
                        scale_xyz: [s, s * 0.9, s],
                    });
                    let ground = lat_lon_alt_to_vec3(lat, lon, 1.0022);
                    dynamic_lines.push(LineVertex {
                        pos: pos.to_array(),
                        color: [217.0 / 255.0, 148.0 / 255.0, 26.0 / 255.0, 0.52],
                    });
                    dynamic_lines.push(LineVertex {
                        pos: ground.to_array(),
                        color: [217.0 / 255.0, 148.0 / 255.0, 26.0 / 255.0, 0.10],
                    });
                    let back = compute_dead_reckoning(
                        lat,
                        lon,
                        raw_pin.speed_knots.max(250.0),
                        (hdg + 180.0).rem_euclid(360.0),
                        0.12 * 3600.0,
                    );
                    let wake_pos = lat_lon_alt_to_vec3(back.lat_deg, back.lon_deg, r);
                    dynamic_lines.push(LineVertex {
                        pos: wake_pos.to_array(),
                        color: [217.0 / 255.0, 148.0 / 255.0, 26.0 / 255.0, 0.14],
                    });
                    dynamic_lines.push(LineVertex {
                        pos: pos.to_array(),
                        color: [217.0 / 255.0, 148.0 / 255.0, 26.0 / 255.0, 0.72],
                    });
                }
                FeedKind::UsgsQuake => {
                    usgs_3d_count += 1;
                    let emphasis = if domain == DomainMode::CrisisBorder {
                        1.0
                    } else {
                        0.85
                    };
                    let mag = (raw_pin.value_metric as f32).clamp(2.5, 9.0);
                    let mag_scale =
                        scale_bias * (0.75 + (mag - 2.5) * 0.28) * if is_sel { 1.5 } else { 1.0 };
                    buckets[MeshBucket::CrisisShockSphere as usize].push(EntityInstance3DGpu {
                        center: pos.to_array(),
                        forward: fwd.to_array(),
                        normal: up.to_array(),
                        color: if is_sel {
                            [1.0, 0.88, 0.25, 1.0]
                        } else {
                            [212.0 / 255.0, 65.0 / 255.0, 42.0 / 255.0, emphasis]
                        },
                        scale_xyz: [mag_scale, mag_scale, mag_scale],
                    });
                    for ring_i in 1..=2 {
                        let ring_deg = ((mag as f64) * 0.28) * (ring_i as f64) * 0.55;
                        append_surface_circle(
                            &mut dynamic_lines,
                            lat,
                            lon,
                            ring_deg,
                            1.0030,
                            [
                                212.0 / 255.0,
                                65.0 / 255.0,
                                42.0 / 255.0,
                                0.72 / (ring_i as f32),
                            ],
                        );
                    }
                }
                FeedKind::NasaEonet => {
                    eonet_3d_count += 1;
                    let emphasis = if domain == DomainMode::CrisisBorder {
                        1.0
                    } else {
                        0.86
                    };
                    let s = scale_bias * if is_sel { 1.6 } else { 1.05 };
                    buckets[MeshBucket::CrisisShockSphere as usize].push(EntityInstance3DGpu {
                        center: pos.to_array(),
                        forward: fwd.to_array(),
                        normal: up.to_array(),
                        color: [224.0 / 255.0, 108.0 / 255.0, 32.0 / 255.0, emphasis],
                        scale_xyz: [s, s, s],
                    });
                    append_vertical_plume_cone(
                        &mut dynamic_tris,
                        lat,
                        lon,
                        0.015,
                        0.0055,
                        [224.0 / 255.0, 108.0 / 255.0, 32.0 / 255.0, 0.34],
                    );
                }
                _ => {
                    let s = scale_bias * 0.85;
                    buckets[MeshBucket::SpatialPinObelisk as usize].push(EntityInstance3DGpu {
                        center: pos.to_array(),
                        forward: fwd.to_array(),
                        normal: up.to_array(),
                        color: [0.45, 0.62, 0.78, 0.82],
                        scale_xyz: [s, s, s],
                    });
                }
            }

            let mut updated_pin = raw_pin.clone();
            updated_pin.lat_deg = lat;
            updated_pin.lon_deg = lon;
            updated_pin.alt_m = alt_m;
            updated_pin.heading_deg = hdg;
            pins_3d.push(WorldPin3D {
                pin: updated_pin,
                world_pos: pos,
                lat_deg: lat,
                lon_deg: lon,
                alt_m,
            });
        }

        // User Spatial Pins -> 3D Obelisks
        for spin in spatial_pins {
            let pos = lat_lon_alt_to_vec3(spin.lat_deg, spin.lon_deg, 1.0028);
            let up = pos.normalize();
            let fwd = tangent_forward_from_heading(spin.lat_deg, spin.lon_deg, 0.0);
            let s = scale_bias * 1.1;
            buckets[MeshBucket::SpatialPinObelisk as usize].push(EntityInstance3DGpu {
                center: pos.to_array(),
                forward: fwd.to_array(),
                normal: up.to_array(),
                color: [161.0 / 255.0, 98.0 / 255.0, 7.0 / 255.0, 0.96],
                scale_xyz: [s, s * 1.35, s],
            });
        }

        // 3) 4D Forecast Corridor Arcs, Ghost Delta Arc & SAR Drift Cones
        let s_idx = route_start_idx % AEGEAN_PORTS.len();
        let mut e_idx = route_end_idx % AEGEAN_PORTS.len();
        if s_idx == e_idx {
            e_idx = (s_idx + 1) % AEGEAN_PORTS.len();
        }
        let origin = &AEGEAN_PORTS[s_idx];
        let dest = &AEGEAN_PORTS[e_idx];
        let arc_pts = great_circle_arc(
            origin.lat_deg,
            origin.lon_deg,
            dest.lat_deg,
            dest.lon_deg,
            24,
        );
        let forecast_arc_points = arc_pts.len();

        let route_col = if core_snap.hub_eval.ukc_margin_cm >= 120 && !storm_drill {
            [30.0 / 255.0, 145.0 / 255.0, 82.0 / 255.0, 0.92]
        } else {
            [212.0 / 255.0, 65.0 / 255.0, 42.0 / 255.0, 0.92]
        };
        let mut arc_vecs = Vec::with_capacity(arc_pts.len());
        for (idx, &(la, lo)) in arc_pts.iter().enumerate() {
            let t = idx as f32 / (arc_pts.len().saturating_sub(1).max(1)) as f32;
            let arch_h = (t * std::f32::consts::PI).sin() * 0.008;
            arc_vecs.push(lat_lon_alt_to_vec3(la, lo, 1.0045 + arch_h));
        }
        append_ribbon_3d(&mut dynamic_tris, &arc_vecs, 0.0022, route_col);

        let alt_port = &AEGEAN_PORTS[(e_idx + 2) % AEGEAN_PORTS.len()];
        let speed_bump = what_if.speed_delta_kn != 0.0 || !backup_pier_b || storm_drill;
        let ghost_pts = if backup_pier_b {
            great_circle_arc(
                origin.lat_deg,
                origin.lon_deg,
                alt_port.lat_deg,
                alt_port.lon_deg,
                24,
            )
        } else {
            great_circle_arc(
                origin.lat_deg,
                origin.lon_deg,
                dest.lat_deg + 0.38,
                dest.lon_deg - 0.42,
                24,
            )
        };
        let ghost_delta_points = ghost_pts.len();
        let ghost_col = if speed_bump {
            [217.0 / 255.0, 148.0 / 255.0, 26.0 / 255.0, 0.85]
        } else {
            [161.0 / 255.0, 98.0 / 255.0, 7.0 / 255.0, 0.65]
        };
        let ghost_vecs: Vec<Vec3> = ghost_pts
            .iter()
            .enumerate()
            .map(|(i, &(la, lo))| {
                let t = i as f32 / (ghost_pts.len().saturating_sub(1).max(1)) as f32;
                let h = (t * std::f32::consts::PI).sin() * 0.012;
                lat_lon_alt_to_vec3(la, lo, 1.0052 + h)
            })
            .collect();
        for win in ghost_vecs.windows(2) {
            dynamic_lines.push(LineVertex {
                pos: win[0].to_array(),
                color: ghost_col,
            });
            dynamic_lines.push(LineVertex {
                pos: win[1].to_array(),
                color: ghost_col,
            });
        }

        let horizon_h = time_hour.clamp(6.0, 72.0);
        let cone = compute_sar_drift_cone(
            (origin.lat_deg + dest.lat_deg) * 0.5,
            (origin.lon_deg + dest.lon_deg) * 0.5,
            if storm_drill { 24.0 } else { 11.5 },
            if storm_drill { 145.0 } else { 115.0 },
            horizon_h,
        );
        let cone_radius_nm = (cone.drift_radius_m as f64) / 1852.0;
        let cone_col = if storm_drill {
            [212.0 / 255.0, 65.0 / 255.0, 42.0 / 255.0, 0.24]
        } else {
            [217.0 / 255.0, 148.0 / 255.0, 26.0 / 255.0, 0.19]
        };
        let cone_apex = lat_lon_alt_to_vec3(origin.lat_deg, origin.lon_deg, 1.0055);
        let fan_r_deg = ((cone.drift_radius_m as f64) / 111_111.0).max(0.18);
        let cos_c = cone.datum_lat_deg.to_radians().cos().abs().max(0.2);
        let mut fan_ring = Vec::with_capacity(17);
        for k in 0..=16 {
            let ang = (k as f64 / 16.0) * std::f64::consts::TAU;
            fan_ring.push((
                cone.datum_lat_deg + fan_r_deg * ang.sin(),
                cone.datum_lon_deg + (fan_r_deg / cos_c) * ang.cos(),
            ));
        }
        for win in fan_ring.windows(2) {
            let p1 = lat_lon_alt_to_vec3(win[0].0, win[0].1, 1.0050);
            let p2 = lat_lon_alt_to_vec3(win[1].0, win[1].1, 1.0050);
            dynamic_tris.push(LineVertex {
                pos: cone_apex.to_array(),
                color: cone_col,
            });
            dynamic_tris.push(LineVertex {
                pos: p1.to_array(),
                color: cone_col,
            });
            dynamic_tris.push(LineVertex {
                pos: p2.to_array(),
                color: cone_col,
            });
        }

        // Harbor S-102 section & LOD 2 OSM/Overture/SMDG/OpenSeaMap 3D Facility Extrusion + UKC
        append_s102_harbor_section(
            &mut dynamic_lines,
            dest.lat_deg,
            dest.lon_deg,
            dest.depth_m,
            (core_snap.hub_eval.ukc_margin_cm as f64) / 100.0,
        );
        if camera.distance < 1.32 {
            append_s131_and_openseamap_harbor_closeup(
                &mut dynamic_lines,
                &mut dynamic_tris,
                dest.unlocode,
                dest.lat_deg,
                dest.lon_deg,
            );
        }

        let mut lod2_counts = Lod2FacilityStats::default();
        if lod == LodTier::Lod2Harbor {
            let tile = cached_lod2_tile(
                camera.focus_lat_deg,
                camera.focus_lon_deg,
                allow_tile_network,
            );
            lod2_counts = append_lod2_osm_tile(
                &tile,
                camera.distance,
                bathy_store,
                (core_snap.hub_eval.ukc_margin_cm as f64) / 100.0,
                &mut solid_tris,
                &mut buckets,
                &mut dynamic_lines,
                &mut dynamic_tris,
                &mut pins_3d,
            );
        }

        // T0 -> T+72h WeatherNext 2 / Earth-2 Storm-Wave Cones & SWPC GNSS Drift
        let live_kp = caelus_ingest::load_cached_swpc_kp(&default_cache_dir())
            .map(|(_, kp)| kp)
            .unwrap_or(3.4);
        let marine_wave_m = caelus_ingest::load_cached_marine_wave_m(&default_cache_dir());
        let mut weather_cones = load_cached_weather_cones(None).unwrap_or_else(|| {
            vec![default_aegean_corridor_cone_72h(
                storm_drill,
                base_unix_s.max(0) as u64,
            )]
        });
        if let Some(wm) = marine_wave_m {
            let min_wave_r = (wm * 6.0).clamp(10.0, 95.0);
            for cone in &mut weather_cones {
                for step in &mut cone.steps {
                    step.radius_34kt_nm = step.radius_34kt_nm.max(min_wave_r);
                }
            }
        }
        let effective_kp = if storm_drill {
            live_kp.max(6.2)
        } else {
            live_kp
        };
        let gnss_risk = evaluate_space_weather_gnss_ais_risk(
            "4D-SCENE",
            effective_kp,
            if storm_drill { 0.58 } else { 0.15 },
        );
        let storm_cones_3d = append_weather_probability_cones_72h(
            &mut dynamic_lines,
            &mut dynamic_tris,
            &weather_cones,
            &gnss_risk,
            time_hour,
        );

        let mda_zones = built_in_2026_threat_zones();
        let subsea_corridors = vec![
            SubseaCorridorSegment {
                asset_id: "AEGEAN-LEVANT-FIBER-01".to_string(),
                asset_kind: "FiberCable".to_string(),
                a_lat_deg: 37.90,
                a_lon_deg: 24.05,
                b_lat_deg: 36.85,
                b_lon_deg: 27.20,
            },
            SubseaCorridorSegment {
                asset_id: "BLACKSEA-GAS-PIPE-01".to_string(),
                asset_kind: "GasPipeline".to_string(),
                a_lat_deg: 41.95,
                a_lon_deg: 29.10,
                b_lat_deg: 44.30,
                b_lon_deg: 37.90,
            },
        ];
        append_mda_zones_and_subsea_cables(&mut dynamic_lines, &mda_zones, &subsea_corridors);

        Self {
            sun_dir,
            pins_3d,
            storm_cones_3d,
            buckets,
            ghost_buckets,
            solid_tris,
            dynamic_lines,
            dynamic_tris,
            summary: Forecast4DSummary {
                active_corridor: core_snap.feasibility.corridor_code,
                target_unix_s,
                replay_point_count,
                forecast_arc_points,
                cone_radius_nm,
                ghost_delta_points,
                satellite_count: sat_count,
                orbit_ring_count,
                ship_ferry_count,
                ship_container_count,
                ship_tanker_count,
                ship_bulk_count,
                ship_tug_count,
                aircraft_3d_count,
                usgs_3d_count,
                eonet_3d_count,
                ghost_3d_count,
                lod_tier: lod as u8,
                lod2_building_count: lod2_counts.buildings,
                lod2_crane_count: lod2_counts.cranes,
                lod2_tank_count: lod2_counts.tanks,
                lod2_seamark_count: lod2_counts.seamarks,
                lod2_wind_turbine_count: lod2_counts.wind_turbines,
                lod2_ukc_count: lod2_counts.ukc_columns,
            },
        }
    }
}

#[derive(Debug, Clone, Copy, Default)]
struct Lod2FacilityStats {
    buildings: usize,
    cranes: usize,
    tanks: usize,
    seamarks: usize,
    wind_turbines: usize,
    ukc_columns: usize,
}

fn push_solid_tri(out: &mut Vec<SolidVertex3D>, a: Vec3, b: Vec3, c: Vec3, color: [f32; 4]) {
    let n = (b - a).cross(c - a);
    let len_sq = n.length_squared();
    if len_sq < 1e-14 {
        return;
    }
    let norm = (n / len_sq.sqrt()).to_array();
    out.push(SolidVertex3D {
        pos: a.to_array(),
        norm,
        color,
    });
    out.push(SolidVertex3D {
        pos: b.to_array(),
        norm,
        color,
    });
    out.push(SolidVertex3D {
        pos: c.to_array(),
        norm,
        color,
    });
}

#[allow(clippy::too_many_arguments)]
fn push_oriented_prism_solid(
    out: &mut Vec<SolidVertex3D>,
    lat_deg: f64,
    lon_deg: f64,
    base_r: f32,
    heading_deg: f32,
    length_u: f32,
    width_u: f32,
    height_u: f32,
    color: [f32; 4],
) {
    let base = lat_lon_alt_to_vec3(lat_deg, lon_deg, base_r);
    let up = base.normalize();
    let fwd = tangent_forward_from_heading(lat_deg, lon_deg, f64::from(heading_deg));
    let right = up.cross(fwd).normalize_or_zero();
    let hl = length_u * 0.5;
    let hw = width_u * 0.5;
    let b = [
        base - right * hw - fwd * hl,
        base + right * hw - fwd * hl,
        base + right * hw + fwd * hl,
        base - right * hw + fwd * hl,
    ];
    let t = [
        b[0] + up * height_u,
        b[1] + up * height_u,
        b[2] + up * height_u,
        b[3] + up * height_u,
    ];
    push_solid_tri(out, t[0], t[1], t[2], color);
    push_solid_tri(out, t[0], t[2], t[3], color);
    for i in 0..4 {
        let j = (i + 1) % 4;
        push_solid_tri(out, b[i], b[j], t[j], color);
        push_solid_tri(out, b[i], t[j], t[i], color);
    }
}

pub fn extrude_osm_building_3d(
    out: &mut Vec<SolidVertex3D>,
    building: &Osm3dBuilding,
    base_radius: f32,
    elev_scale: f32,
) -> bool {
    if building.footprint.len() < 3 {
        return false;
    }
    let min_u = (building.min_height_m.max(0.0) * elev_scale).min(0.01);
    let h_u =
        ((building.height_m - building.min_height_m).max(3.5) * elev_scale).clamp(0.00018, 0.012);
    let color = match building.kind {
        OsmBuildingKind::Terminal => [0.34, 0.46, 0.58, 0.96],
        OsmBuildingKind::Warehouse => [0.76, 0.72, 0.64, 0.96],
        OsmBuildingKind::Industrial => [0.54, 0.56, 0.60, 0.96],
        OsmBuildingKind::ControlTower => [0.92, 0.88, 0.76, 0.98],
        OsmBuildingKind::Civic | OsmBuildingKind::Standard => [0.84, 0.80, 0.72, 0.95],
    };

    let (lat_sum, lon_sum) = building
        .footprint
        .iter()
        .fold((0.0_f64, 0.0_f64), |acc, &(la, lo)| {
            (acc.0 + la, acc.1 + lo)
        });
    let n = building.footprint.len() as f64;
    let c_lat = lat_sum / n;
    let c_lon = lon_sum / n;
    let cos_c = c_lat.to_radians().cos().abs().max(0.2);

    let mut flat_xy = Vec::with_capacity(building.footprint.len() * 2);
    let mut bottom = Vec::with_capacity(building.footprint.len());
    let mut top = Vec::with_capacity(building.footprint.len());
    for &(la, lo) in &building.footprint {
        flat_xy.push((lo - c_lon) * cos_c * 111_320.0);
        flat_xy.push((la - c_lat) * 111_320.0);
        let p_base = lat_lon_alt_to_vec3(la, lo, base_radius + min_u);
        let up = p_base.normalize();
        bottom.push(p_base);
        top.push(p_base + up * h_u);
    }

    if let Ok(indices) = earcutr::earcut::<f64>(&flat_xy, &[], 2) {
        let up_c = lat_lon_alt_to_vec3(c_lat, c_lon, 1.0).normalize();
        for chunk in indices.chunks_exact(3) {
            let a = top[chunk[0]];
            let b = top[chunk[1]];
            let c = top[chunk[2]];
            if (b - a).cross(c - a).dot(up_c) >= 0.0 {
                push_solid_tri(out, a, b, c, color);
            } else {
                push_solid_tri(out, a, c, b, color);
            }
        }
    }

    let wall_col = [color[0] * 0.86, color[1] * 0.86, color[2] * 0.88, color[3]];
    for i in 0..bottom.len() {
        let j = (i + 1) % bottom.len();
        push_solid_tri(out, bottom[i], bottom[j], top[j], wall_col);
        push_solid_tri(out, bottom[i], top[j], top[i], wall_col);
    }
    true
}

#[allow(clippy::too_many_arguments)]
fn append_lod2_osm_tile(
    tile: &Osm3dTile,
    cam_distance: f32,
    bathy: Option<&MmapBathymetryStore>,
    ukc_meters: f64,
    solid_tris: &mut Vec<SolidVertex3D>,
    buckets: &mut [Vec<EntityInstance3DGpu>; MESH_BUCKET_COUNT],
    dynamic_lines: &mut Vec<LineVertex>,
    dynamic_tris: &mut Vec<LineVertex>,
    pins_3d: &mut Vec<WorldPin3D>,
) -> Lod2FacilityStats {
    let mut stats = Lod2FacilityStats::default();
    let elev_scale = (cam_distance - 1.001).max(0.004) * 0.00058;
    let inst_scale_base = (cam_distance * 0.0042).clamp(0.00055, 0.0038);

    for b in tile.buildings.iter().take(360) {
        let base_r = if let Some(&(la, lo)) = b.footprint.first() {
            1.0018 + gebco_land_relief_offset(la, lo, bathy)
        } else {
            1.0022
        };
        if extrude_osm_building_3d(solid_tris, b, base_r, elev_scale) {
            stats.buildings += 1;
        }
    }

    for f in tile.facilities.iter().take(280) {
        let base_r = 1.0021;
        let pos = lat_lon_alt_to_vec3(f.lat_deg, f.lon_deg, base_r);
        let up = pos.normalize();
        let fwd = tangent_forward_from_heading(f.lat_deg, f.lon_deg, f64::from(f.heading_deg));

        match f.kind {
            Osm3dFacilityKind::Pier => {
                let len_u = ((f.length_m / 6_371_000.0) * 5.2).clamp(0.00045, 0.0045);
                let wid_u = ((f.width_m / 6_371_000.0) * 5.2).clamp(0.00018, 0.0016);
                let h_u = (f.height_m * elev_scale * 2.4).clamp(0.00014, 0.0008);
                push_oriented_prism_solid(
                    solid_tris,
                    f.lat_deg,
                    f.lon_deg,
                    1.0019,
                    f.heading_deg,
                    len_u,
                    wid_u,
                    h_u,
                    [0.74, 0.68, 0.56, 0.96],
                );
                let depth_m = bathy
                    .and_then(|b| b.query_depth_m(f.lat_deg, f.lon_deg).ok())
                    .map_or(14.5_f32, |(d, _)| d.max(6.5));
                let ukc_col = if ukc_meters >= 1.5 {
                    [30.0 / 255.0, 145.0 / 255.0, 82.0 / 255.0, 0.92]
                } else if ukc_meters >= 0.4 {
                    [217.0 / 255.0, 148.0 / 255.0, 26.0 / 255.0, 0.92]
                } else {
                    [212.0 / 255.0, 65.0 / 255.0, 42.0 / 255.0, 0.95]
                };
                if stats.ukc_columns < 24 {
                    push_oriented_prism_solid(
                        solid_tris,
                        f.lat_deg - 0.0002,
                        f.lon_deg - 0.0002,
                        1.0004,
                        f.heading_deg,
                        0.00024,
                        0.00024,
                        (depth_m * elev_scale * 2.5).clamp(0.0003, 0.0018),
                        ukc_col,
                    );
                    stats.ukc_columns += 1;
                }
            }
            Osm3dFacilityKind::AirportRunway {
                end_lat_deg,
                end_lon_deg,
                width_m,
            } => {
                let mid_lat = (f.lat_deg + end_lat_deg) * 0.5;
                let mid_lon = (f.lon_deg + end_lon_deg) * 0.5;
                let dlat = (end_lat_deg - f.lat_deg) * 111_320.0;
                let dlon = (end_lon_deg - f.lon_deg) * 111_320.0 * mid_lat.to_radians().cos();
                let hdg = dlon.atan2(dlat).to_degrees() as f32;
                let len_m = dlat.hypot(dlon) as f32;
                push_oriented_prism_solid(
                    solid_tris,
                    mid_lat,
                    mid_lon,
                    1.0021,
                    hdg,
                    (len_m / 6_371_000.0) * 1.4,
                    ((width_m / 6_371_000.0) * 4.5).clamp(0.00022, 0.0012),
                    0.00014,
                    [0.22, 0.24, 0.28, 0.98],
                );
            }
            Osm3dFacilityKind::Helipad => {
                push_oriented_prism_solid(
                    solid_tris,
                    f.lat_deg,
                    f.lon_deg,
                    1.0022,
                    0.0,
                    0.00042,
                    0.00042,
                    0.00018,
                    [0.32, 0.38, 0.44, 0.96],
                );
            }
            Osm3dFacilityKind::StsCrane => {
                stats.cranes += 1;
                let s = inst_scale_base * 0.92;
                buckets[MeshBucket::PortCraneSts as usize].push(EntityInstance3DGpu {
                    center: pos.to_array(),
                    forward: fwd.to_array(),
                    normal: up.to_array(),
                    color: [0.85, 0.30, 0.16, 0.98],
                    scale_xyz: [s, s * 1.15, s],
                });
                push_facility_pin(pins_3d, f, pos);
            }
            Osm3dFacilityKind::StorageTank { diameter_m } => {
                stats.tanks += 1;
                let df = (diameter_m / 24.0).clamp(0.65, 1.8);
                let s = inst_scale_base * 0.85 * df;
                buckets[MeshBucket::StorageTank3D as usize].push(EntityInstance3DGpu {
                    center: pos.to_array(),
                    forward: fwd.to_array(),
                    normal: up.to_array(),
                    color: [0.80, 0.83, 0.86, 0.98],
                    scale_xyz: [s, s * 0.85, s],
                });
                push_facility_pin(pins_3d, f, pos);
            }
            Osm3dFacilityKind::Lighthouse {
                light_color,
                range_nm,
                ..
            } => {
                stats.seamarks += 1;
                let col = seamark_color_rgba(light_color);
                let s = inst_scale_base * 0.82;
                buckets[MeshBucket::LighthouseBuoy3D as usize].push(EntityInstance3DGpu {
                    center: pos.to_array(),
                    forward: fwd.to_array(),
                    normal: up.to_array(),
                    color: col,
                    scale_xyz: [s, s * 1.15, s],
                });
                // Lighthouse optical sector cone on sea
                let cone_r = (f64::from(range_nm) * 0.014).clamp(0.02, 0.18);
                append_surface_sector(
                    dynamic_tris,
                    f.lat_deg,
                    f.lon_deg,
                    cone_r,
                    [col[0], col[1], col[2], 0.18],
                );
                push_facility_pin(pins_3d, f, pos);
            }
            Osm3dFacilityKind::SeamarkBuoy { light_color, .. } => {
                stats.seamarks += 1;
                let col = seamark_color_rgba(light_color);
                let s = inst_scale_base * 0.58;
                buckets[MeshBucket::LighthouseBuoy3D as usize].push(EntityInstance3DGpu {
                    center: pos.to_array(),
                    forward: fwd.to_array(),
                    normal: up.to_array(),
                    color: col,
                    scale_xyz: [s, s * 0.85, s],
                });
            }
            Osm3dFacilityKind::WindTurbine { .. } => {
                stats.wind_turbines += 1;
                let s = inst_scale_base * 1.15;
                buckets[MeshBucket::WindTurbine3D as usize].push(EntityInstance3DGpu {
                    center: pos.to_array(),
                    forward: fwd.to_array(),
                    normal: up.to_array(),
                    color: [0.92, 0.94, 0.96, 0.98],
                    scale_xyz: [s, s * 1.25, s],
                });
                push_facility_pin(pins_3d, f, pos);
            }
            Osm3dFacilityKind::ControlTower => {
                let s = inst_scale_base * 0.95;
                buckets[MeshBucket::SpatialPinObelisk as usize].push(EntityInstance3DGpu {
                    center: pos.to_array(),
                    forward: fwd.to_array(),
                    normal: up.to_array(),
                    color: [0.90, 0.86, 0.72, 0.98],
                    scale_xyz: [s, s * 1.3, s],
                });
                push_facility_pin(pins_3d, f, pos);
            }
            Osm3dFacilityKind::Anchorage => {
                append_surface_circle(
                    dynamic_lines,
                    f.lat_deg,
                    f.lon_deg,
                    0.012,
                    1.0024,
                    [0.24, 0.74, 0.88, 0.65],
                );
            }
        }
    }

    stats
}

fn push_facility_pin(pins_3d: &mut Vec<WorldPin3D>, f: &Osm3dFacility, pos: Vec3) {
    let feed_kind = match f.kind {
        Osm3dFacilityKind::ControlTower => FeedKind::OpenSkyAegean,
        _ => FeedKind::ImfPortWatch,
    };
    pins_3d.push(WorldPin3D {
        pin: IngestPin {
            id: 900_000_000 + f.id,
            feed_kind,
            code: format!("OSM-{}", f.id),
            label: f.label.clone(),
            lat_deg: f.lat_deg,
            lon_deg: f.lon_deg,
            alt_m: f64::from(f.height_m),
            speed_knots: 0.0,
            heading_deg: f64::from(f.heading_deg),
            value_metric: f64::from(f.height_m),
            source_name: "OpenStreetMap / OpenSeaMap / IHO S-131".to_owned(),
            epistemic_tag: "LOD2 3B Yapi".to_owned(),
            observed_unix_s: 0,
        },
        world_pos: pos,
        lat_deg: f.lat_deg,
        lon_deg: f.lon_deg,
        alt_m: f64::from(f.height_m),
    });
}

#[inline]
fn seamark_color_rgba(c: SeamarkLightColor) -> [f32; 4] {
    match c {
        SeamarkLightColor::Red => [0.92, 0.25, 0.22, 0.96],
        SeamarkLightColor::Green => [0.22, 0.84, 0.46, 0.96],
        SeamarkLightColor::Yellow => [0.95, 0.80, 0.22, 0.96],
        SeamarkLightColor::White | SeamarkLightColor::SectorWrg => [1.0, 0.96, 0.74, 0.96],
    }
}

fn append_surface_circle(
    lines: &mut Vec<LineVertex>,
    lat_deg: f64,
    lon_deg: f64,
    radius_deg: f64,
    sphere_r: f32,
    color: [f32; 4],
) {
    let cos_l = lat_deg.to_radians().cos().abs().max(0.2);
    for k in 0..16 {
        let a0 = (k as f64 / 16.0) * std::f64::consts::TAU;
        let a1 = ((k + 1) as f64 / 16.0) * std::f64::consts::TAU;
        let p0 = lat_lon_alt_to_vec3(
            lat_deg + radius_deg * a0.sin(),
            lon_deg + (radius_deg / cos_l) * a0.cos(),
            sphere_r,
        );
        let p1 = lat_lon_alt_to_vec3(
            lat_deg + radius_deg * a1.sin(),
            lon_deg + (radius_deg / cos_l) * a1.cos(),
            sphere_r,
        );
        lines.push(LineVertex {
            pos: p0.to_array(),
            color,
        });
        lines.push(LineVertex {
            pos: p1.to_array(),
            color,
        });
    }
}

fn append_surface_sector(
    tris: &mut Vec<LineVertex>,
    lat_deg: f64,
    lon_deg: f64,
    radius_deg: f64,
    color: [f32; 4],
) {
    let apex = lat_lon_alt_to_vec3(lat_deg, lon_deg, 1.0024);
    let cos_l = lat_deg.to_radians().cos().abs().max(0.2);
    for k in 0..5 {
        let a0 = (k as f64 / 5.0) * 1.1;
        let a1 = ((k + 1) as f64 / 5.0) * 1.1;
        let p0 = lat_lon_alt_to_vec3(
            lat_deg + radius_deg * a0.sin(),
            lon_deg + (radius_deg / cos_l) * a0.cos(),
            1.0024,
        );
        let p1 = lat_lon_alt_to_vec3(
            lat_deg + radius_deg * a1.sin(),
            lon_deg + (radius_deg / cos_l) * a1.cos(),
            1.0024,
        );
        tris.push(LineVertex {
            pos: apex.to_array(),
            color,
        });
        tris.push(LineVertex {
            pos: p0.to_array(),
            color: [color[0], color[1], color[2], color[3] * 0.2],
        });
        tris.push(LineVertex {
            pos: p1.to_array(),
            color: [color[0], color[1], color[2], color[3] * 0.2],
        });
    }
}

fn append_satellite_footprint_cone(
    tris: &mut Vec<LineVertex>,
    sat_pos: Vec3,
    lat_deg: f64,
    lon_deg: f64,
    rad_deg: f64,
    color: [f32; 4],
) {
    let cos_l = lat_deg.to_radians().cos().abs().max(0.2);
    for k in 0..10 {
        let a0 = (k as f64 / 10.0) * std::f64::consts::TAU;
        let a1 = ((k + 1) as f64 / 10.0) * std::f64::consts::TAU;
        let p0 = lat_lon_alt_to_vec3(
            lat_deg + rad_deg * a0.sin(),
            lon_deg + (rad_deg / cos_l) * a0.cos(),
            1.0032,
        );
        let p1 = lat_lon_alt_to_vec3(
            lat_deg + rad_deg * a1.sin(),
            lon_deg + (rad_deg / cos_l) * a1.cos(),
            1.0032,
        );
        tris.push(LineVertex {
            pos: sat_pos.to_array(),
            color: [color[0], color[1], color[2], color[3] * 0.5],
        });
        tris.push(LineVertex {
            pos: p0.to_array(),
            color,
        });
        tris.push(LineVertex {
            pos: p1.to_array(),
            color,
        });
    }
}

fn append_vertical_plume_cone(
    tris: &mut Vec<LineVertex>,
    lat_deg: f64,
    lon_deg: f64,
    height_u: f32,
    top_radius_u: f32,
    color: [f32; 4],
) {
    let base = lat_lon_alt_to_vec3(lat_deg, lon_deg, 1.0028);
    let (east, north, up) = local_enu_basis(lat_deg, lon_deg);
    let top_center = base + up * height_u;
    for k in 0..8 {
        let a0 = (k as f32 / 8.0) * std::f32::consts::TAU;
        let a1 = ((k + 1) as f32 / 8.0) * std::f32::consts::TAU;
        let t0 = top_center + (east * a0.cos() + north * a0.sin()) * top_radius_u;
        let t1 = top_center + (east * a1.cos() + north * a1.sin()) * top_radius_u;
        tris.push(LineVertex {
            pos: base.to_array(),
            color,
        });
        tris.push(LineVertex {
            pos: t0.to_array(),
            color: [color[0], color[1], color[2], color[3] * 0.15],
        });
        tris.push(LineVertex {
            pos: t1.to_array(),
            color: [color[0], color[1], color[2], color[3] * 0.15],
        });
    }
}

fn interpolate_history_at_unix(
    hist: &[&caelus_ingest::HistoricalTrackPoint],
    target_unix_s: u64,
) -> Option<(f64, f64, f64, f64)> {
    if hist.is_empty() {
        return None;
    }
    if target_unix_s <= hist[0].observed_unix_s {
        let p = hist[0];
        return Some((p.lat_deg, p.lon_deg, p.alt_m, p.heading_deg));
    }
    let last = hist[hist.len() - 1];
    if target_unix_s >= last.observed_unix_s {
        return Some((last.lat_deg, last.lon_deg, last.alt_m, last.heading_deg));
    }
    for win in hist.windows(2) {
        let a = win[0];
        let b = win[1];
        if target_unix_s >= a.observed_unix_s && target_unix_s <= b.observed_unix_s {
            let span = (b.observed_unix_s.saturating_sub(a.observed_unix_s)).max(1) as f64;
            let t = (target_unix_s.saturating_sub(a.observed_unix_s)) as f64 / span;
            return Some((
                a.lat_deg + (b.lat_deg - a.lat_deg) * t,
                a.lon_deg + (b.lon_deg - a.lon_deg) * t,
                a.alt_m + (b.alt_m - a.alt_m) * t,
                b.heading_deg,
            ));
        }
    }
    None
}

fn append_ribbon_3d(out: &mut Vec<LineVertex>, pts: &[Vec3], half_width: f32, color: [f32; 4]) {
    if pts.len() < 2 {
        return;
    }
    for win in pts.windows(2) {
        let a = win[0];
        let b = win[1];
        let dir = (b - a).normalize_or_zero();
        let up = a.normalize();
        let side = dir.cross(up).normalize_or_zero() * half_width;
        let a0 = a - side;
        let a1 = a + side;
        let b0 = b - side;
        let b1 = b + side;
        for p in [a0, b0, b1, a0, b1, a1] {
            out.push(LineVertex {
                pos: p.to_array(),
                color,
            });
        }
    }
}

fn append_s102_harbor_section(
    lines: &mut Vec<LineVertex>,
    lat_deg: f64,
    lon_deg: f64,
    max_draft_m: f64,
    ukc_meters: f64,
) {
    let base = lat_lon_alt_to_vec3(lat_deg, lon_deg, 1.0034);
    let (east, north, up) = local_enu_basis(lat_deg, lon_deg);
    let s = 0.0055_f32;
    let draft_col = if ukc_meters >= 1.5 {
        [30.0 / 255.0, 145.0 / 255.0, 82.0 / 255.0, 0.90]
    } else {
        [212.0 / 255.0, 65.0 / 255.0, 42.0 / 255.0, 0.95]
    };
    let ukc_h = (max_draft_m as f32 / 18.0).clamp(0.3, 1.2) * s * 0.45;
    let left = base - east * s;
    let right = base + east * s;
    let top_l = left + up * ukc_h;
    let top_r = right + up * ukc_h;
    let fore = base + north * (s * 0.45);
    let aft = base - north * (s * 0.45);
    for (a, b) in [
        (left, right),
        (top_l, top_r),
        (left, top_l),
        (right, top_r),
        (fore, aft),
    ] {
        lines.push(LineVertex {
            pos: a.to_array(),
            color: draft_col,
        });
        lines.push(LineVertex {
            pos: b.to_array(),
            color: draft_col,
        });
    }
}

fn append_s131_and_openseamap_harbor_closeup(
    lines: &mut Vec<LineVertex>,
    tris: &mut Vec<LineVertex>,
    unlocode: &str,
    lat_deg: f64,
    lon_deg: f64,
) {
    let berths = query_port_s131_berths(unlocode, lat_deg, lon_deg);
    let (east, north, up) = local_enu_basis(lat_deg, lon_deg);
    let base = lat_lon_alt_to_vec3(lat_deg, lon_deg, 1.0038);
    let pier_col = [0.85, 0.64, 0.22, 0.88];
    let roro_col = [0.22, 0.78, 0.56, 0.90];
    let tri_col = [0.78, 0.60, 0.20, 0.42];

    for (idx, berth) in berths.iter().enumerate() {
        let len_u = ((berth.max_loa_m as f32) / 140_000.0).clamp(0.0012, 0.0045);
        let wid_u = ((berth.max_beam_m as f32) / 180_000.0).clamp(0.0004, 0.0018);
        let slip = ((idx as f32) - (berths.len().saturating_sub(1) as f32) * 0.5) * wid_u * 3.4;
        let center = base + north * slip + up * 0.0003;
        let c0 = center - east * len_u - north * wid_u;
        let c1 = center + east * len_u - north * wid_u;
        let c2 = center + east * len_u + north * wid_u;
        let c3 = center - east * len_u + north * wid_u;
        let edge_col = if berth.roro_ramp_available {
            roro_col
        } else {
            pier_col
        };
        for (a, b) in [(c0, c1), (c1, c2), (c2, c3), (c3, c0)] {
            lines.push(LineVertex {
                pos: a.to_array(),
                color: edge_col,
            });
            lines.push(LineVertex {
                pos: b.to_array(),
                color: edge_col,
            });
        }
        for tri in [[c0, c1, c2], [c0, c2, c3]] {
            for p in tri {
                tris.push(LineVertex {
                    pos: p.to_array(),
                    color: tri_col,
                });
            }
        }
    }

    let seamarks = load_port_seamarks(unlocode, lat_deg, lon_deg);
    for mark in seamarks.into_iter().take(18) {
        let m_base = lat_lon_alt_to_vec3(mark.lat_deg, mark.lon_deg, 1.0038);
        let (_, _, m_up) = local_enu_basis(mark.lat_deg, mark.lon_deg);
        let m_top = m_base + m_up * 0.0032;
        let m_col = match mark.seamark_type {
            OpenSeaMarkType::LightMajor | OpenSeaMarkType::LightMinor => [1.0, 0.90, 0.25, 0.95],
            OpenSeaMarkType::BeaconIsolatedDanger => [0.92, 0.25, 0.22, 0.95],
            OpenSeaMarkType::BuoyLateral | OpenSeaMarkType::BuoyCardinal => {
                [0.22, 0.86, 0.48, 0.95]
            }
            _ => [0.32, 0.76, 0.95, 0.92],
        };
        lines.push(LineVertex {
            pos: m_base.to_array(),
            color: m_col,
        });
        lines.push(LineVertex {
            pos: m_top.to_array(),
            color: m_col,
        });
    }
}

#[allow(unsafe_code)]
mod gl_backend {
    use super::{
        build_all_3d_meshes, EntityInstance3DGpu, GeoWorldMesh, GlobeVertex, LineVertex,
        MeshVertex3D, SolidVertex3D, MESH_BUCKET_COUNT,
    };
    use glow::HasContext;
    use glutin::config::{ConfigTemplateBuilder, GlConfig};
    use glutin::context::{
        ContextApi, ContextAttributesBuilder, GlProfile, PossiblyCurrentContext, Version,
    };
    use glutin::display::{Display, DisplayApiPreference, GlDisplay};
    use glutin::prelude::*;
    use glutin::surface::{Surface, SurfaceAttributesBuilder, SwapInterval, WindowSurface};
    use std::num::NonZeroU32;
    use winit::raw_window_handle::{HasDisplayHandle, HasWindowHandle};
    use winit::window::Window;

    const GLOBE_VS: &str = r#"#version 330 core
layout(location = 0) in vec3 a_pos;
layout(location = 1) in vec3 a_norm;
layout(location = 2) in vec3 a_color;
layout(location = 3) in vec2 a_uv;
layout(location = 4) in float a_kind;
uniform mat4 u_view_proj;
out vec3 v_pos;
out vec3 v_norm;
out vec3 v_color;
out vec2 v_uv;
out float v_kind;
void main() {
    v_pos = a_pos;
    v_norm = a_norm;
    v_color = a_color;
    v_uv = a_uv;
    v_kind = a_kind;
    gl_Position = u_view_proj * vec4(a_pos, 1.0);
}
"#;

    const GLOBE_FS: &str = r#"#version 330 core
in vec3 v_pos;
in vec3 v_norm;
in vec3 v_color;
in vec2 v_uv;
in float v_kind;
uniform vec3 u_sun_dir;
uniform vec3 u_eye_pos;
uniform sampler2D u_earth_tex;
out vec4 frag_color;
void main() {
    vec3 N = normalize(v_norm);
    vec3 L = normalize(u_sun_dir);
    vec3 V = normalize(u_eye_pos - v_pos);
    float ndl = dot(N, L);
    float day_band = smoothstep(-0.14, 0.24, ndl);
    float twilight = exp(-pow(ndl * 5.6, 2.0)) * 0.22;
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.4);
    vec3 tex_col = texture(u_earth_tex, v_uv).rgb;
    float hill = 0.42 + 0.58 * max(dot(N, normalize(L + V * 0.22)), 0.0);
    vec3 color;
    if (v_kind < 0.5) {
        vec3 base_sea = mix(tex_col * 0.90, v_color, 0.34) * (0.72 + 0.28 * hill);
        vec3 night_sea = base_sea * vec3(0.24, 0.28, 0.38);
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0), 46.0) * 0.24 * smoothstep(0.0, 0.25, ndl);
        color = mix(night_sea, base_sea, 0.36 + 0.64 * day_band) + vec3(spec);
        color += vec3(0.26, 0.54, 0.86) * fresnel * (0.28 + 0.48 * day_band);
    } else {
        vec3 day_land = mix(tex_col, v_color, 0.24) * hill;
        vec3 night_land = day_land * vec3(0.24, 0.26, 0.32);
        color = mix(night_land, day_land, 0.28 + 0.72 * day_band);
        color += vec3(0.72, 0.48, 0.18) * twilight * 0.42;
        color += vec3(0.30, 0.52, 0.76) * fresnel * 0.16;
    }
    color += vec3(0.66, 0.46, 0.16) * twilight * 0.20;
    frag_color = vec4(color, 1.0);
}
"#;

    const LINE_VS: &str = r#"#version 330 core
layout(location = 0) in vec3 a_pos;
layout(location = 1) in vec4 a_color;
uniform mat4 u_view_proj;
out vec4 v_color;
void main() {
    v_color = a_color;
    gl_Position = u_view_proj * vec4(a_pos, 1.0);
}
"#;

    const LINE_FS: &str = r#"#version 330 core
in vec4 v_color;
out vec4 frag_color;
void main() {
    frag_color = v_color;
}
"#;

    const INST_VS: &str = r#"#version 330 core
layout(location = 0) in vec3 a_local_pos;
layout(location = 1) in vec3 a_local_norm;
layout(location = 2) in vec3 a_inst_center;
layout(location = 3) in vec3 a_inst_fwd;
layout(location = 4) in vec3 a_inst_up;
layout(location = 5) in vec4 a_inst_color;
layout(location = 6) in vec3 a_inst_scale_xyz;
uniform mat4 u_view_proj;
out vec3 v_world_pos;
out vec3 v_world_norm;
out vec4 v_color;
void main() {
    vec3 up = normalize(a_inst_up);
    vec3 fwd = normalize(a_inst_fwd);
    vec3 right_raw = cross(up, fwd);
    vec3 right = length(right_raw) > 1e-5 ? normalize(right_raw) : vec3(1.0, 0.0, 0.0);
    fwd = normalize(cross(right, up));
    vec3 scaled_pos = a_local_pos * a_inst_scale_xyz;
    vec3 world = a_inst_center + right * scaled_pos.x + up * scaled_pos.y + fwd * scaled_pos.z;
    vec3 inv_s = a_local_norm / max(a_inst_scale_xyz, vec3(1e-4));
    vec3 wnorm = normalize(right * inv_s.x + up * inv_s.y + fwd * inv_s.z);
    v_world_pos = world;
    v_world_norm = wnorm;
    v_color = a_inst_color;
    gl_Position = u_view_proj * vec4(world, 1.0);
}
"#;

    const INST_FS: &str = r#"#version 330 core
in vec3 v_world_pos;
in vec3 v_world_norm;
in vec4 v_color;
uniform vec3 u_sun_dir;
uniform vec3 u_eye_pos;
out vec4 frag_color;
void main() {
    vec3 N = normalize(v_world_norm);
    vec3 L = normalize(u_sun_dir);
    vec3 V = normalize(u_eye_pos - v_world_pos);
    float diff = max(dot(N, L), 0.0);
    float hemi = 0.5 + 0.5 * dot(N, normalize(v_world_pos));
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 28.0) * 0.26;
    vec3 lit = v_color.rgb * (0.42 + 0.24 * hemi + 0.54 * diff) + vec3(spec);
    frag_color = vec4(lit, v_color.a);
}
"#;

    const SOLID_VS: &str = r#"#version 330 core
layout(location = 0) in vec3 a_pos;
layout(location = 1) in vec3 a_norm;
layout(location = 2) in vec4 a_color;
uniform mat4 u_view_proj;
out vec3 v_world_pos;
out vec3 v_world_norm;
out vec4 v_color;
void main() {
    v_world_pos = a_pos;
    v_world_norm = a_norm;
    v_color = a_color;
    gl_Position = u_view_proj * vec4(a_pos, 1.0);
}
"#;

    const OVERLAY_VS: &str = r#"#version 330 core
const vec2 POS[4] = vec2[](vec2(-1.0, 1.0), vec2(-1.0, -1.0), vec2(1.0, 1.0), vec2(1.0, -1.0));
const vec2 UV[4]  = vec2[](vec2(0.0, 0.0), vec2(0.0, 1.0), vec2(1.0, 0.0), vec2(1.0, 1.0));
out vec2 v_uv;
void main() {
    v_uv = UV[gl_VertexID];
    gl_Position = vec4(POS[gl_VertexID], 0.0, 1.0);
}
"#;

    const OVERLAY_FS: &str = r#"#version 330 core
in vec2 v_uv;
uniform sampler2D u_tex;
out vec4 frag_color;
void main() {
    frag_color = texture(u_tex, v_uv);
}
"#;

    unsafe fn as_u8_slice<T>(slice: &[T]) -> &[u8] {
        std::slice::from_raw_parts(slice.as_ptr().cast::<u8>(), std::mem::size_of_val(slice))
    }

    unsafe fn compile_program(
        gl: &glow::Context,
        vs_src: &str,
        fs_src: &str,
    ) -> Result<glow::Program, String> {
        let program = gl
            .create_program()
            .map_err(|e| format!("create_program: {e}"))?;
        let compile = |ty: u32, src: &str| -> Result<glow::Shader, String> {
            let shader = gl
                .create_shader(ty)
                .map_err(|e| format!("create_shader: {e}"))?;
            gl.shader_source(shader, src);
            gl.compile_shader(shader);
            if !gl.get_shader_compile_status(shader) {
                let log = gl.get_shader_info_log(shader);
                gl.delete_shader(shader);
                return Err(format!("shader compile failed: {log}"));
            }
            Ok(shader)
        };
        let vs = compile(glow::VERTEX_SHADER, vs_src)?;
        let fs = compile(glow::FRAGMENT_SHADER, fs_src)?;
        gl.attach_shader(program, vs);
        gl.attach_shader(program, fs);
        gl.link_program(program);
        gl.delete_shader(vs);
        gl.delete_shader(fs);
        if !gl.get_program_link_status(program) {
            let log = gl.get_program_info_log(program);
            gl.delete_program(program);
            return Err(format!("program link failed: {log}"));
        }
        Ok(program)
    }

    pub struct GlWorldRenderer {
        gl_surface: Surface<WindowSurface>,
        gl_context: PossiblyCurrentContext,
        gl: glow::Context,
        globe_prog: glow::Program,
        line_prog: glow::Program,
        inst_prog: glow::Program,
        solid_prog: glow::Program,
        overlay_prog: glow::Program,
        globe_vao: glow::VertexArray,
        globe_vbo: glow::Buffer,
        globe_vert_count: i32,
        earth_tex: glow::Texture,
        static_line_vao: glow::VertexArray,
        static_line_vbo: glow::Buffer,
        static_line_count: i32,
        dyn_line_vao: glow::VertexArray,
        dyn_line_vbo: glow::Buffer,
        dyn_tri_vao: glow::VertexArray,
        dyn_tri_vbo: glow::Buffer,
        solid_vao: glow::VertexArray,
        solid_vbo: glow::Buffer,
        inst_vao: glow::VertexArray,
        inst_mesh_vbo: glow::Buffer,
        inst_data_vbo: glow::Buffer,
        bucket_slices: [(i32, i32); MESH_BUCKET_COUNT],
        overlay_vao: glow::VertexArray,
        overlay_tex: glow::Texture,
        tex_w: u32,
        tex_h: u32,
    }

    impl GlWorldRenderer {
        pub fn new(window: &Window, mesh: &GeoWorldMesh) -> Result<Self, String> {
            let raw_display = window
                .display_handle()
                .map_err(|e| format!("display_handle: {e}"))?
                .as_raw();
            let raw_window = window
                .window_handle()
                .map_err(|e| format!("window_handle: {e}"))?
                .as_raw();

            #[cfg(target_os = "windows")]
            let pref = DisplayApiPreference::Wgl(Some(raw_window));
            #[cfg(target_os = "macos")]
            let pref = DisplayApiPreference::Cgl;
            #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
            let pref = DisplayApiPreference::Egl;

            let gl_display = unsafe { Display::new(raw_display, pref) }
                .map_err(|e| format!("glutin Display::new: {e}"))?;

            let pick_best_config = |hw: Option<bool>| -> Option<_> {
                let mut builder = ConfigTemplateBuilder::new()
                    .with_alpha_size(8)
                    .with_depth_size(24)
                    .compatible_with_native_window(raw_window);
                if let Some(hw_flag) = hw {
                    builder = builder.prefer_hardware_accelerated(Some(hw_flag));
                }
                let template = builder.build();
                unsafe { gl_display.find_configs(template) }
                    .ok()?
                    .reduce(|acc, c| {
                        let score = |cfg: &glutin::config::Config| -> i32 {
                            (cfg.hardware_accelerated() as i32) * 1000
                                + ((cfg.depth_size() >= 24) as i32) * 100
                                + ((cfg.alpha_size() >= 8) as i32) * 20
                                - (cfg.num_samples() as i32) * 5
                                - ((cfg.depth_size() as i32) - 24).abs()
                        };
                        if score(&c) > score(&acc) {
                            c
                        } else {
                            acc
                        }
                    })
            };

            let config = pick_best_config(Some(true))
                .or_else(|| pick_best_config(None))
                .ok_or_else(|| "no compatible OpenGL pixel config found".to_string())?;

            let try_create_ctx = |major: u8, minor: u8, profile: GlProfile| {
                let ctx_attrs = ContextAttributesBuilder::new()
                    .with_profile(profile)
                    .with_context_api(ContextApi::OpenGl(Some(Version::new(major, minor))))
                    .build(Some(raw_window));
                unsafe { gl_display.create_context(&config, &ctx_attrs) }
            };

            let not_current = try_create_ctx(3, 3, GlProfile::Core)
                .or_else(|_| try_create_ctx(3, 3, GlProfile::Compatibility))
                .map_err(|e| format!("create_context OpenGL 3.3: {e}"))?;

            let size = window.inner_size();
            let nw = NonZeroU32::new(size.width.max(1)).ok_or("zero width")?;
            let nh = NonZeroU32::new(size.height.max(1)).ok_or("zero height")?;
            let surf_attrs =
                SurfaceAttributesBuilder::<WindowSurface>::new().build(raw_window, nw, nh);
            let gl_surface = unsafe { gl_display.create_window_surface(&config, &surf_attrs) }
                .map_err(|e| format!("create_window_surface: {e}"))?;
            let gl_context = not_current
                .make_current(&gl_surface)
                .map_err(|e| format!("make_current: {e}"))?;
            let _ = gl_surface.set_swap_interval(&gl_context, SwapInterval::Wait(NonZeroU32::MIN));

            let gl = unsafe {
                glow::Context::from_loader_function_cstr(|s| gl_display.get_proc_address(s).cast())
            };

            unsafe {
                let ver = gl.version();
                let renderer_str = gl.get_parameter_string(glow::RENDERER);
                if ver.major < 3 {
                    return Err(format!(
                        "OpenGL {}.{} on '{}' (hw={}) is below required OpenGL 3.3 Core",
                        ver.major,
                        ver.minor,
                        renderer_str,
                        config.hardware_accelerated()
                    ));
                }
                let globe_prog = compile_program(&gl, GLOBE_VS, GLOBE_FS)?;
                let line_prog = compile_program(&gl, LINE_VS, LINE_FS)?;
                let inst_prog = compile_program(&gl, INST_VS, INST_FS)?;
                let solid_prog = compile_program(&gl, SOLID_VS, INST_FS)?;
                let overlay_prog = compile_program(&gl, OVERLAY_VS, OVERLAY_FS)?;

                // Static ocean + land VAO (pos, norm, color, uv, kind)
                let globe_vao = gl.create_vertex_array().map_err(|e| format!("vao: {e}"))?;
                let globe_vbo = gl.create_buffer().map_err(|e| format!("vbo: {e}"))?;
                gl.bind_vertex_array(Some(globe_vao));
                gl.bind_buffer(glow::ARRAY_BUFFER, Some(globe_vbo));
                gl.buffer_data_u8_slice(
                    glow::ARRAY_BUFFER,
                    as_u8_slice(&mesh.globe_vertices),
                    glow::STATIC_DRAW,
                );
                let g_stride = std::mem::size_of::<GlobeVertex>() as i32;
                for (loc, comps, off) in [(0, 3, 0), (1, 3, 12), (2, 3, 24), (3, 2, 36), (4, 1, 44)]
                {
                    gl.enable_vertex_attrib_array(loc);
                    gl.vertex_attrib_pointer_f32(loc, comps, glow::FLOAT, false, g_stride, off);
                }

                // NASA Blue Marble equirectangular texture + mipmaps
                let earth_tex = gl.create_texture().map_err(|e| format!("earth tex: {e}"))?;
                gl.active_texture(glow::TEXTURE1);
                gl.bind_texture(glow::TEXTURE_2D, Some(earth_tex));
                gl.pixel_store_i32(glow::UNPACK_ALIGNMENT, 1);
                gl.tex_image_2d(
                    glow::TEXTURE_2D,
                    0,
                    glow::RGB8 as i32,
                    mesh.blue_marble_width.max(1) as i32,
                    mesh.blue_marble_height.max(1) as i32,
                    0,
                    glow::RGB,
                    glow::UNSIGNED_BYTE,
                    glow::PixelUnpackData::Slice(Some(&mesh.blue_marble_rgb)),
                );
                gl.generate_mipmap(glow::TEXTURE_2D);
                gl.tex_parameter_i32(
                    glow::TEXTURE_2D,
                    glow::TEXTURE_MIN_FILTER,
                    glow::LINEAR_MIPMAP_LINEAR as i32,
                );
                gl.tex_parameter_i32(
                    glow::TEXTURE_2D,
                    glow::TEXTURE_MAG_FILTER,
                    glow::LINEAR as i32,
                );
                gl.tex_parameter_i32(glow::TEXTURE_2D, glow::TEXTURE_WRAP_S, glow::REPEAT as i32);
                gl.tex_parameter_i32(
                    glow::TEXTURE_2D,
                    glow::TEXTURE_WRAP_T,
                    glow::CLAMP_TO_EDGE as i32,
                );
                gl.pixel_store_i32(glow::UNPACK_ALIGNMENT, 4);

                // Static coastline + graticules VAO
                let static_line_vao = gl.create_vertex_array().map_err(|e| format!("vao: {e}"))?;
                let static_line_vbo = gl.create_buffer().map_err(|e| format!("vbo: {e}"))?;
                gl.bind_vertex_array(Some(static_line_vao));
                gl.bind_buffer(glow::ARRAY_BUFFER, Some(static_line_vbo));
                gl.buffer_data_u8_slice(
                    glow::ARRAY_BUFFER,
                    as_u8_slice(&mesh.static_line_vertices),
                    glow::STATIC_DRAW,
                );
                let l_stride = std::mem::size_of::<LineVertex>() as i32;
                gl.enable_vertex_attrib_array(0);
                gl.vertex_attrib_pointer_f32(0, 3, glow::FLOAT, false, l_stride, 0);
                gl.enable_vertex_attrib_array(1);
                gl.vertex_attrib_pointer_f32(1, 4, glow::FLOAT, false, l_stride, 12);

                // Dynamic 4D lines & tris VAOs
                let setup_dyn_line = || -> Result<(glow::VertexArray, glow::Buffer), String> {
                    let vao = gl.create_vertex_array().map_err(|e| format!("vao: {e}"))?;
                    let vbo = gl.create_buffer().map_err(|e| format!("vbo: {e}"))?;
                    gl.bind_vertex_array(Some(vao));
                    gl.bind_buffer(glow::ARRAY_BUFFER, Some(vbo));
                    gl.enable_vertex_attrib_array(0);
                    gl.vertex_attrib_pointer_f32(0, 3, glow::FLOAT, false, l_stride, 0);
                    gl.enable_vertex_attrib_array(1);
                    gl.vertex_attrib_pointer_f32(1, 4, glow::FLOAT, false, l_stride, 12);
                    Ok((vao, vbo))
                };
                let (dyn_line_vao, dyn_line_vbo) = setup_dyn_line()?;
                let (dyn_tri_vao, dyn_tri_vbo) = setup_dyn_line()?;

                // Lit extruded 3D solids VAO (buildings, piers, runways, UKC columns)
                let solid_vao = gl.create_vertex_array().map_err(|e| format!("vao: {e}"))?;
                let solid_vbo = gl.create_buffer().map_err(|e| format!("vbo: {e}"))?;
                gl.bind_vertex_array(Some(solid_vao));
                gl.bind_buffer(glow::ARRAY_BUFFER, Some(solid_vbo));
                let s_stride = std::mem::size_of::<SolidVertex3D>() as i32;
                for (loc, comps, off) in [(0, 3, 0), (1, 3, 12), (2, 4, 24)] {
                    gl.enable_vertex_attrib_array(loc);
                    gl.vertex_attrib_pointer_f32(loc, comps, glow::FLOAT, false, s_stride, off);
                }

                // Instanced 13-bucket 3D entity glyph VAO
                let (all_mesh_verts, bucket_slices) = build_all_3d_meshes();
                let inst_vao = gl.create_vertex_array().map_err(|e| format!("vao: {e}"))?;
                let inst_mesh_vbo = gl.create_buffer().map_err(|e| format!("vbo: {e}"))?;
                let inst_data_vbo = gl.create_buffer().map_err(|e| format!("vbo: {e}"))?;
                gl.bind_vertex_array(Some(inst_vao));
                gl.bind_buffer(glow::ARRAY_BUFFER, Some(inst_mesh_vbo));
                gl.buffer_data_u8_slice(
                    glow::ARRAY_BUFFER,
                    as_u8_slice(&all_mesh_verts),
                    glow::STATIC_DRAW,
                );
                let mv_stride = std::mem::size_of::<MeshVertex3D>() as i32;
                gl.enable_vertex_attrib_array(0);
                gl.vertex_attrib_pointer_f32(0, 3, glow::FLOAT, false, mv_stride, 0);
                gl.enable_vertex_attrib_array(1);
                gl.vertex_attrib_pointer_f32(1, 3, glow::FLOAT, false, mv_stride, 12);

                gl.bind_buffer(glow::ARRAY_BUFFER, Some(inst_data_vbo));
                let i_stride = std::mem::size_of::<EntityInstance3DGpu>() as i32;
                for (loc, comps, off) in [(2, 3, 0), (3, 3, 12), (4, 3, 24), (5, 4, 36), (6, 3, 52)]
                {
                    gl.enable_vertex_attrib_array(loc);
                    gl.vertex_attrib_pointer_f32(loc, comps, glow::FLOAT, false, i_stride, off);
                    gl.vertex_attrib_divisor(loc, 1);
                }

                // Overlay quad VAO + RGBA8 texture
                let overlay_vao = gl.create_vertex_array().map_err(|e| format!("vao: {e}"))?;
                let overlay_tex = gl.create_texture().map_err(|e| format!("tex: {e}"))?;
                gl.active_texture(glow::TEXTURE0);
                gl.bind_texture(glow::TEXTURE_2D, Some(overlay_tex));
                gl.tex_parameter_i32(
                    glow::TEXTURE_2D,
                    glow::TEXTURE_MIN_FILTER,
                    glow::NEAREST as i32,
                );
                gl.tex_parameter_i32(
                    glow::TEXTURE_2D,
                    glow::TEXTURE_MAG_FILTER,
                    glow::NEAREST as i32,
                );
                gl.tex_parameter_i32(
                    glow::TEXTURE_2D,
                    glow::TEXTURE_WRAP_S,
                    glow::CLAMP_TO_EDGE as i32,
                );
                gl.tex_parameter_i32(
                    glow::TEXTURE_2D,
                    glow::TEXTURE_WRAP_T,
                    glow::CLAMP_TO_EDGE as i32,
                );
                gl.tex_image_2d(
                    glow::TEXTURE_2D,
                    0,
                    glow::RGBA8 as i32,
                    size.width.max(1) as i32,
                    size.height.max(1) as i32,
                    0,
                    glow::RGBA,
                    glow::UNSIGNED_BYTE,
                    glow::PixelUnpackData::Slice(None),
                );
                gl.bind_vertex_array(None);

                Ok(Self {
                    gl_surface,
                    gl_context,
                    gl,
                    globe_prog,
                    line_prog,
                    inst_prog,
                    solid_prog,
                    overlay_prog,
                    globe_vao,
                    globe_vbo,
                    globe_vert_count: mesh.globe_vertices.len() as i32,
                    earth_tex,
                    static_line_vao,
                    static_line_vbo,
                    static_line_count: mesh.static_line_vertices.len() as i32,
                    dyn_line_vao,
                    dyn_line_vbo,
                    dyn_tri_vao,
                    dyn_tri_vbo,
                    solid_vao,
                    solid_vbo,
                    inst_vao,
                    inst_mesh_vbo,
                    inst_data_vbo,
                    bucket_slices,
                    overlay_vao,
                    overlay_tex,
                    tex_w: size.width.max(1),
                    tex_h: size.height.max(1),
                })
            }
        }

        pub fn resize(&mut self, width: u32, height: u32) {
            if let (Some(nw), Some(nh)) = (NonZeroU32::new(width), NonZeroU32::new(height)) {
                self.gl_surface.resize(&self.gl_context, nw, nh);
            }
        }

        #[allow(clippy::too_many_arguments)]
        pub fn render_frame(
            &mut self,
            win_w: u32,
            win_h: u32,
            globe_w: u32,
            globe_h: u32,
            camera: &super::Camera4D,
            scene: &super::Scene4DState,
            overlay_rgba: &[u8],
            bg_rgb: [f32; 3],
        ) {
            let full_w = win_w.max(1);
            let full_h = win_h.max(1);
            let vw = globe_w.clamp(1, full_w);
            let vh = globe_h.clamp(1, full_h);
            let aspect = vw as f32 / vh as f32;
            let (eye_pos, _view, view_proj) = camera.view_matrices(aspect);
            let vp_slice = view_proj.to_cols_array();

            unsafe {
                let gl = &self.gl;
                gl.disable(glow::SCISSOR_TEST);
                gl.viewport(0, 0, full_w as i32, full_h as i32);
                gl.clear_color(bg_rgb[0], bg_rgb[1], bg_rgb[2], 1.0);
                gl.clear_depth_f32(1.0);
                gl.clear(glow::COLOR_BUFFER_BIT | glow::DEPTH_BUFFER_BIT);

                // Restrict 3D globe & depth buffer passes to left globe canvas
                let gl_y = (full_h.saturating_sub(vh)) as i32;
                gl.enable(glow::SCISSOR_TEST);
                gl.scissor(0, gl_y, vw as i32, vh as i32);
                gl.viewport(0, gl_y, vw as i32, vh as i32);

                // 1) Ocean + Blue Marble + GEBCO Bathymetry Continents with Z-buffer + Polygon Offset
                gl.enable(glow::DEPTH_TEST);
                gl.depth_func(glow::LEQUAL);
                gl.depth_mask(true);
                gl.enable(glow::CULL_FACE);
                gl.cull_face(glow::BACK);
                gl.front_face(glow::CCW);
                gl.disable(glow::BLEND);
                gl.enable(glow::POLYGON_OFFSET_FILL);
                gl.polygon_offset(1.5, 2.0);

                gl.use_program(Some(self.globe_prog));
                let loc_vp = gl.get_uniform_location(self.globe_prog, "u_view_proj");
                gl.uniform_matrix_4_f32_slice(loc_vp.as_ref(), false, &vp_slice);
                let loc_sun = gl.get_uniform_location(self.globe_prog, "u_sun_dir");
                gl.uniform_3_f32(
                    loc_sun.as_ref(),
                    scene.sun_dir.x,
                    scene.sun_dir.y,
                    scene.sun_dir.z,
                );
                let loc_eye = gl.get_uniform_location(self.globe_prog, "u_eye_pos");
                gl.uniform_3_f32(loc_eye.as_ref(), eye_pos.x, eye_pos.y, eye_pos.z);
                gl.active_texture(glow::TEXTURE1);
                gl.bind_texture(glow::TEXTURE_2D, Some(self.earth_tex));
                let loc_earth = gl.get_uniform_location(self.globe_prog, "u_earth_tex");
                gl.uniform_1_i32(loc_earth.as_ref(), 1);

                gl.bind_vertex_array(Some(self.globe_vao));
                gl.draw_arrays(glow::TRIANGLES, 0, self.globe_vert_count);
                gl.disable(glow::POLYGON_OFFSET_FILL);

                // 2) Lit Extruded 3D Buildings, Piers, Runways & Vertical 3D UKC Clearance Prisms
                gl.enable(glow::BLEND);
                gl.blend_func(glow::SRC_ALPHA, glow::ONE_MINUS_SRC_ALPHA);
                gl.disable(glow::CULL_FACE);
                if !scene.solid_tris.is_empty() {
                    gl.use_program(Some(self.solid_prog));
                    let s_vp = gl.get_uniform_location(self.solid_prog, "u_view_proj");
                    gl.uniform_matrix_4_f32_slice(s_vp.as_ref(), false, &vp_slice);
                    let s_sun = gl.get_uniform_location(self.solid_prog, "u_sun_dir");
                    gl.uniform_3_f32(
                        s_sun.as_ref(),
                        scene.sun_dir.x,
                        scene.sun_dir.y,
                        scene.sun_dir.z,
                    );
                    let s_eye = gl.get_uniform_location(self.solid_prog, "u_eye_pos");
                    gl.uniform_3_f32(s_eye.as_ref(), eye_pos.x, eye_pos.y, eye_pos.z);

                    gl.bind_vertex_array(Some(self.solid_vao));
                    gl.bind_buffer(glow::ARRAY_BUFFER, Some(self.solid_vbo));
                    gl.buffer_data_u8_slice(
                        glow::ARRAY_BUFFER,
                        as_u8_slice(&scene.solid_tris),
                        glow::STREAM_DRAW,
                    );
                    gl.draw_arrays(glow::TRIANGLES, 0, scene.solid_tris.len() as i32);
                }

                // 3) Hardware-Instanced 13-Bucket Opaque 3D Ships, Aircraft, Satellites & Facilities
                let set_inst_uniforms = || {
                    gl.use_program(Some(self.inst_prog));
                    let i_vp = gl.get_uniform_location(self.inst_prog, "u_view_proj");
                    gl.uniform_matrix_4_f32_slice(i_vp.as_ref(), false, &vp_slice);
                    let i_sun = gl.get_uniform_location(self.inst_prog, "u_sun_dir");
                    gl.uniform_3_f32(
                        i_sun.as_ref(),
                        scene.sun_dir.x,
                        scene.sun_dir.y,
                        scene.sun_dir.z,
                    );
                    let i_eye = gl.get_uniform_location(self.inst_prog, "u_eye_pos");
                    gl.uniform_3_f32(i_eye.as_ref(), eye_pos.x, eye_pos.y, eye_pos.z);
                };
                if scene.buckets.iter().any(|b| !b.is_empty()) {
                    set_inst_uniforms();
                    gl.bind_vertex_array(Some(self.inst_vao));
                    gl.bind_buffer(glow::ARRAY_BUFFER, Some(self.inst_data_vbo));
                    for (idx, bucket) in scene.buckets.iter().enumerate() {
                        if bucket.is_empty() {
                            continue;
                        }
                        let (first_v, count_v) = self.bucket_slices[idx];
                        if count_v <= 0 {
                            continue;
                        }
                        gl.buffer_data_u8_slice(
                            glow::ARRAY_BUFFER,
                            as_u8_slice(bucket),
                            glow::STREAM_DRAW,
                        );
                        gl.draw_arrays_instanced(
                            glow::TRIANGLES,
                            first_v,
                            count_v,
                            bucket.len() as i32,
                        );
                    }
                }

                // 4) Coastlines, Graticules, Orbits, Wakes & Translucent Cones / Ghost Delta Phantoms
                gl.use_program(Some(self.line_prog));
                let l_vp = gl.get_uniform_location(self.line_prog, "u_view_proj");
                gl.uniform_matrix_4_f32_slice(l_vp.as_ref(), false, &vp_slice);

                gl.bind_vertex_array(Some(self.static_line_vao));
                gl.draw_arrays(glow::LINES, 0, self.static_line_count);

                if !scene.dynamic_lines.is_empty() {
                    gl.bind_vertex_array(Some(self.dyn_line_vao));
                    gl.bind_buffer(glow::ARRAY_BUFFER, Some(self.dyn_line_vbo));
                    gl.buffer_data_u8_slice(
                        glow::ARRAY_BUFFER,
                        as_u8_slice(&scene.dynamic_lines),
                        glow::STREAM_DRAW,
                    );
                    gl.draw_arrays(glow::LINES, 0, scene.dynamic_lines.len() as i32);
                }

                gl.depth_mask(false);
                if !scene.dynamic_tris.is_empty() {
                    gl.bind_vertex_array(Some(self.dyn_tri_vao));
                    gl.bind_buffer(glow::ARRAY_BUFFER, Some(self.dyn_tri_vbo));
                    gl.buffer_data_u8_slice(
                        glow::ARRAY_BUFFER,
                        as_u8_slice(&scene.dynamic_tris),
                        glow::STREAM_DRAW,
                    );
                    gl.draw_arrays(glow::TRIANGLES, 0, scene.dynamic_tris.len() as i32);
                }

                if scene.ghost_buckets.iter().any(|b| !b.is_empty()) {
                    set_inst_uniforms();
                    gl.bind_vertex_array(Some(self.inst_vao));
                    gl.bind_buffer(glow::ARRAY_BUFFER, Some(self.inst_data_vbo));
                    for (idx, bucket) in scene.ghost_buckets.iter().enumerate() {
                        if bucket.is_empty() {
                            continue;
                        }
                        let (first_v, count_v) = self.bucket_slices[idx];
                        if count_v <= 0 {
                            continue;
                        }
                        gl.buffer_data_u8_slice(
                            glow::ARRAY_BUFFER,
                            as_u8_slice(bucket),
                            glow::STREAM_DRAW,
                        );
                        gl.draw_arrays_instanced(
                            glow::TRIANGLES,
                            first_v,
                            count_v,
                            bucket.len() as i32,
                        );
                    }
                }
                gl.depth_mask(true);

                // 5) Fullscreen 2D Premultiplied Overlay Blit (tiny-skia HUD, Radial Menu, Dossier)
                gl.disable(glow::SCISSOR_TEST);
                gl.disable(glow::DEPTH_TEST);
                gl.viewport(0, 0, full_w as i32, full_h as i32);
                gl.blend_func(glow::ONE, glow::ONE_MINUS_SRC_ALPHA);

                if overlay_rgba.len() == (full_w as usize * full_h as usize * 4) {
                    gl.active_texture(glow::TEXTURE0);
                    gl.bind_texture(glow::TEXTURE_2D, Some(self.overlay_tex));
                    if self.tex_w != full_w || self.tex_h != full_h {
                        gl.tex_image_2d(
                            glow::TEXTURE_2D,
                            0,
                            glow::RGBA8 as i32,
                            full_w as i32,
                            full_h as i32,
                            0,
                            glow::RGBA,
                            glow::UNSIGNED_BYTE,
                            glow::PixelUnpackData::Slice(Some(overlay_rgba)),
                        );
                        self.tex_w = full_w;
                        self.tex_h = full_h;
                    } else {
                        gl.tex_sub_image_2d(
                            glow::TEXTURE_2D,
                            0,
                            0,
                            0,
                            full_w as i32,
                            full_h as i32,
                            glow::RGBA,
                            glow::UNSIGNED_BYTE,
                            glow::PixelUnpackData::Slice(Some(overlay_rgba)),
                        );
                    }
                    gl.use_program(Some(self.overlay_prog));
                    let t_loc = gl.get_uniform_location(self.overlay_prog, "u_tex");
                    gl.uniform_1_i32(t_loc.as_ref(), 0);
                    gl.bind_vertex_array(Some(self.overlay_vao));
                    gl.draw_arrays(glow::TRIANGLE_STRIP, 0, 4);
                }

                gl.bind_vertex_array(None);
                let _ = self.gl_surface.swap_buffers(&self.gl_context);
            }
        }
    }

    impl Drop for GlWorldRenderer {
        fn drop(&mut self) {
            unsafe {
                let gl = &self.gl;
                gl.delete_program(self.globe_prog);
                gl.delete_program(self.line_prog);
                gl.delete_program(self.inst_prog);
                gl.delete_program(self.solid_prog);
                gl.delete_program(self.overlay_prog);
                gl.delete_vertex_array(self.globe_vao);
                gl.delete_buffer(self.globe_vbo);
                gl.delete_texture(self.earth_tex);
                gl.delete_vertex_array(self.static_line_vao);
                gl.delete_buffer(self.static_line_vbo);
                gl.delete_vertex_array(self.dyn_line_vao);
                gl.delete_buffer(self.dyn_line_vbo);
                gl.delete_vertex_array(self.dyn_tri_vao);
                gl.delete_buffer(self.dyn_tri_vbo);
                gl.delete_vertex_array(self.solid_vao);
                gl.delete_buffer(self.solid_vbo);
                gl.delete_vertex_array(self.inst_vao);
                gl.delete_buffer(self.inst_mesh_vbo);
                gl.delete_buffer(self.inst_data_vbo);
                gl.delete_vertex_array(self.overlay_vao);
                gl.delete_texture(self.overlay_tex);
            }
        }
    }
}

pub use gl_backend::GlWorldRenderer;

/// Builds a baseline Aegean-Eastern Med 72h storm/wave probability cone envelope (`T0 -> T+72h`).
pub fn default_aegean_corridor_cone_72h(
    storm_active: bool,
    issued_unix_s: u64,
) -> WeatherNext2CycloneCone {
    let wind_boost = if storm_active { 18.0 } else { 0.0 };
    WeatherNext2CycloneCone {
        storm_id: "AEGEAN-WN2-72H".to_string(),
        basin: "Aegean / Levantine".to_string(),
        model_name: "WeatherNext2+Earth2-CorrDiff".to_string(),
        issued_unix_s,
        steps: vec![
            WeatherNext2TrackStep {
                lead_hour: 0,
                lat_deg: 36.8,
                lon_deg: 25.1,
                max_sustained_wind_kn: 26.0 + wind_boost,
                central_pressure_hpa: 1004.0 - wind_boost * 0.6,
                radius_34kt_nm: 22.0,
                spread_radius_nm: 18.0,
                strike_probability: 0.92,
            },
            WeatherNext2TrackStep {
                lead_hour: 24,
                lat_deg: 37.4,
                lon_deg: 25.9,
                max_sustained_wind_kn: 31.0 + wind_boost,
                central_pressure_hpa: 998.0 - wind_boost * 0.6,
                radius_34kt_nm: 36.0,
                spread_radius_nm: 34.0,
                strike_probability: 0.78,
            },
            WeatherNext2TrackStep {
                lead_hour: 48,
                lat_deg: 37.9,
                lon_deg: 26.5,
                max_sustained_wind_kn: 34.0 + wind_boost,
                central_pressure_hpa: 993.0 - wind_boost * 0.6,
                radius_34kt_nm: 48.0,
                spread_radius_nm: 52.0,
                strike_probability: 0.64,
            },
            WeatherNext2TrackStep {
                lead_hour: 72,
                lat_deg: 38.3,
                lon_deg: 27.0,
                max_sustained_wind_kn: 30.0 + wind_boost,
                central_pressure_hpa: 996.0 - wind_boost * 0.5,
                radius_34kt_nm: 56.0,
                spread_radius_nm: 68.0,
                strike_probability: 0.52,
            },
        ],
    }
}

/// Atomically writes `T0 -> T+72h` storm/wave cones to `data/offline_cache/weather/cones_72h.json`.
#[allow(dead_code)]
pub fn persist_weather_cones_atomic(
    cache_root: Option<&Path>,
    cones: &[WeatherNext2CycloneCone],
) -> Result<(), String> {
    let bytes = serde_json::to_vec_pretty(cones).map_err(|e| format!("weather cone json: {e}"))?;
    persist_weather_cache_atomic(cache_root, "cones_72h.json", &bytes)
}

/// Loads previously persisted 72h cones from `data/offline_cache/weather/cones_72h.json`
/// and optional Earth-2 gridded downscaled forecasts from `weather/earth2_latest.json`.
pub fn load_cached_weather_cones(
    cache_root: Option<&Path>,
) -> Option<Vec<WeatherNext2CycloneCone>> {
    let weather_dir = cache_root
        .map(PathBuf::from)
        .unwrap_or_else(default_cache_dir)
        .join("weather");
    let mut cones = Vec::new();
    let cones_path = weather_dir.join("cones_72h.json");
    if let Ok(raw) = fs::read_to_string(&cones_path) {
        if let Ok(mut parsed) = serde_json::from_str::<Vec<WeatherNext2CycloneCone>>(&raw) {
            cones.append(&mut parsed);
        }
    }
    let earth2_path = weather_dir.join("earth2_latest.json");
    if let Ok(raw) = fs::read_to_string(&earth2_path) {
        if let Ok(cells) = caelus_ingest::earth2_feed::parse_earth2_forecast_json(&raw) {
            if !cells.is_empty() && !cones.iter().any(|c| c.storm_id == "EARTH2-AEGEAN-72H") {
                cones.push(caelus_ingest::earth2_feed::earth2_cells_to_72h_cone(
                    "EARTH2-AEGEAN-72H",
                    &cells,
                ));
            }
        }
    }
    if cones.is_empty() {
        None
    } else {
        Some(cones)
    }
}

/// Renders `T0 -> T+72h` storm/wave probability cones and GNSS/AIS space-weather drift rings
/// onto the 4D globe geometry buffers, returning active interpolated storm cone states at `active_time_hour`.
pub fn append_weather_probability_cones_72h(
    dynamic_lines: &mut Vec<LineVertex>,
    dynamic_tris: &mut Vec<LineVertex>,
    cones: &[WeatherNext2CycloneCone],
    gnss_risk: &caelus_ingest::ocean_sar_space::SpaceWeatherGnssRisk,
    active_time_hour: f64,
) -> Vec<WorldStormCone3D> {
    let lead_cutoff = active_time_hour.clamp(0.0, 72.0);
    let mut out_cones = Vec::with_capacity(cones.len());
    for cone in cones {
        let mut prev_center: Option<Vec3> = None;
        for step in &cone.steps {
            let center_p = lat_lon_alt_to_vec3(step.lat_deg, step.lon_deg, 1.0062);
            if let Some(prev) = prev_center {
                let track_col = if f64::from(step.lead_hour) <= lead_cutoff {
                    [217.0 / 255.0, 96.0 / 255.0, 26.0 / 255.0, 0.88]
                } else {
                    [217.0 / 255.0, 148.0 / 255.0, 26.0 / 255.0, 0.42]
                };
                dynamic_lines.push(LineVertex {
                    pos: prev.to_array(),
                    color: track_col,
                });
                dynamic_lines.push(LineVertex {
                    pos: center_p.to_array(),
                    color: track_col,
                });
            }
            prev_center = Some(center_p);

            let rad_deg = (step.spread_radius_nm / 60.0).clamp(0.25, 6.0);
            let cos_lat = step.lat_deg.to_radians().cos().abs().max(0.2);
            let alpha = (0.14 + step.strike_probability * 0.22) as f32;
            let ring_col = [212.0 / 255.0, 82.0 / 255.0, 42.0 / 255.0, alpha];
            let mut ring_pts = Vec::with_capacity(13);
            for k in 0..=12 {
                let ang = (k as f64 / 12.0) * std::f64::consts::TAU;
                let la = step.lat_deg + rad_deg * ang.sin();
                let lo = step.lon_deg + (rad_deg / cos_lat) * ang.cos();
                ring_pts.push(lat_lon_alt_to_vec3(la, lo, 1.0056));
            }
            for win in ring_pts.windows(2) {
                dynamic_tris.push(LineVertex {
                    pos: center_p.to_array(),
                    color: [ring_col[0], ring_col[1], ring_col[2], alpha * 0.45],
                });
                dynamic_tris.push(LineVertex {
                    pos: win[0].to_array(),
                    color: ring_col,
                });
                dynamic_tris.push(LineVertex {
                    pos: win[1].to_array(),
                    color: ring_col,
                });
                dynamic_lines.push(LineVertex {
                    pos: win[0].to_array(),
                    color: [
                        ring_col[0],
                        ring_col[1],
                        ring_col[2],
                        (alpha + 0.25).min(0.9),
                    ],
                });
                dynamic_lines.push(LineVertex {
                    pos: win[1].to_array(),
                    color: [
                        ring_col[0],
                        ring_col[1],
                        ring_col[2],
                        (alpha + 0.25).min(0.9),
                    ],
                });
            }
        }

        if let Some(interp) = interpolate_cone_step_at_hour(&cone.steps, lead_cutoff) {
            let active_p = lat_lon_alt_to_vec3(interp.lat_deg, interp.lon_deg, 1.0074);
            let eye_col = [1.0, 0.36, 0.22, 0.96];
            let eye_r = (interp.radius_34kt_nm / 60.0).clamp(0.18, 2.2);
            let cos_l = interp.lat_deg.to_radians().cos().abs().max(0.2);
            for k in 0..16 {
                let a0 = (k as f64 / 16.0) * std::f64::consts::TAU;
                let a1 = ((k + 1) as f64 / 16.0) * std::f64::consts::TAU;
                let p0 = lat_lon_alt_to_vec3(
                    interp.lat_deg + eye_r * a0.sin(),
                    interp.lon_deg + (eye_r / cos_l) * a0.cos(),
                    1.0072,
                );
                let p1 = lat_lon_alt_to_vec3(
                    interp.lat_deg + eye_r * a1.sin(),
                    interp.lon_deg + (eye_r / cos_l) * a1.cos(),
                    1.0072,
                );
                dynamic_lines.push(LineVertex {
                    pos: p0.to_array(),
                    color: eye_col,
                });
                dynamic_lines.push(LineVertex {
                    pos: p1.to_array(),
                    color: eye_col,
                });
            }
            out_cones.push(WorldStormCone3D {
                storm_id: cone.storm_id.clone(),
                name: format!("{} {}", cone.storm_id, cone.basin),
                world_pos: active_p,
                lat_deg: interp.lat_deg,
                lon_deg: interp.lon_deg,
                max_wind_kn: interp.max_sustained_wind_kn,
                central_pressure_hpa: interp.central_pressure_hpa,
                radius_34kt_nm: interp.radius_34kt_nm,
                strike_probability: interp.strike_probability,
                lead_hour: lead_cutoff,
            });
        }
    }

    if gnss_risk.alert_active {
        // Draw high-latitude / Aegean GNSS/AIS scintillation risk halo when NOAA SWPC + Solar threshold triggers
        let drift_deg = (gnss_risk.gnss_drift_m / 111_111.0 * 600.0).clamp(0.35, 3.5);
        let center_lat = 38.0;
        let center_lon = 26.2;
        let drift_col = [0.68, 0.28, 0.88, 0.72];
        for k in 0..16 {
            let a0 = (k as f64 / 16.0) * std::f64::consts::TAU;
            let a1 = ((k + 1) as f64 / 16.0) * std::f64::consts::TAU;
            let p0 = lat_lon_alt_to_vec3(
                center_lat + drift_deg * a0.sin(),
                center_lon + drift_deg * a0.cos(),
                1.0068,
            );
            let p1 = lat_lon_alt_to_vec3(
                center_lat + drift_deg * a1.sin(),
                center_lon + drift_deg * a1.cos(),
                1.0068,
            );
            dynamic_lines.push(LineVertex {
                pos: p0.to_array(),
                color: drift_col,
            });
            dynamic_lines.push(LineVertex {
                pos: p1.to_array(),
                color: drift_col,
            });
        }
    }
    out_cones
}

fn interpolate_cone_step_at_hour(
    steps: &[WeatherNext2TrackStep],
    lead_h: f64,
) -> Option<WeatherNext2TrackStep> {
    if steps.is_empty() {
        return None;
    }
    if lead_h <= f64::from(steps[0].lead_hour) {
        return Some(steps[0].clone());
    }
    for win in steps.windows(2) {
        let a = &win[0];
        let b = &win[1];
        let h0 = f64::from(a.lead_hour);
        let h1 = f64::from(b.lead_hour);
        if lead_h <= h1 && h1 > h0 {
            let t = ((lead_h - h0) / (h1 - h0)).clamp(0.0, 1.0);
            return Some(WeatherNext2TrackStep {
                lead_hour: lead_h.round() as u16,
                lat_deg: a.lat_deg + (b.lat_deg - a.lat_deg) * t,
                lon_deg: a.lon_deg + (b.lon_deg - a.lon_deg) * t,
                max_sustained_wind_kn: a.max_sustained_wind_kn
                    + (b.max_sustained_wind_kn - a.max_sustained_wind_kn) * t,
                central_pressure_hpa: a.central_pressure_hpa
                    + (b.central_pressure_hpa - a.central_pressure_hpa) * t,
                radius_34kt_nm: a.radius_34kt_nm + (b.radius_34kt_nm - a.radius_34kt_nm) * t,
                spread_radius_nm: a.spread_radius_nm
                    + (b.spread_radius_nm - a.spread_radius_nm) * t,
                strike_probability: a.strike_probability
                    + (b.strike_probability - a.strike_probability) * t,
            });
        }
    }
    steps.last().cloned()
}

/// Renders Sept 2026 `JWC JWLA-035` war risk polygons, `NATO` GNSS jamming regions,
/// and subsea fiber-cable / gas-pipeline corridors (with `Helsing Lura` watch markers) on the 4D globe.
pub fn append_mda_zones_and_subsea_cables(
    dynamic_lines: &mut Vec<LineVertex>,
    zones: &[MaritimeThreatZone],
    subsea_corridors: &[SubseaCorridorSegment],
) {
    for zone in zones {
        if zone.polygon.len() < 3 {
            continue;
        }
        let col = match zone.kind {
            MaritimeThreatZoneKind::JwcJwla035WarRisk => {
                [212.0 / 255.0, 54.0 / 255.0, 44.0 / 255.0, 0.78]
            }
            MaritimeThreatZoneKind::NatoGnssJammingSpoofing => {
                [217.0 / 255.0, 148.0 / 255.0, 26.0 / 255.0, 0.76]
            }
        };
        for i in 0..zone.polygon.len() {
            let a = zone.polygon[i];
            let b = zone.polygon[(i + 1) % zone.polygon.len()];
            let va = lat_lon_alt_to_vec3(a.0, a.1, 1.0048);
            let vb = lat_lon_alt_to_vec3(b.0, b.1, 1.0048);
            dynamic_lines.push(LineVertex {
                pos: va.to_array(),
                color: col,
            });
            dynamic_lines.push(LineVertex {
                pos: vb.to_array(),
                color: col,
            });
        }
    }

    let cable_col = [0.16, 0.68, 0.78, 0.72];
    for seg in subsea_corridors {
        let va = lat_lon_alt_to_vec3(seg.a_lat_deg, seg.a_lon_deg, 1.0018);
        let vb = lat_lon_alt_to_vec3(seg.b_lat_deg, seg.b_lon_deg, 1.0018);
        dynamic_lines.push(LineVertex {
            pos: va.to_array(),
            color: cable_col,
        });
        dynamic_lines.push(LineVertex {
            pos: vb.to_array(),
            color: cable_col,
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use caelus_core::worker::{CoreParams, HeadlessCoreHandle};
    use caelus_ingest::collect_ingest_snapshot_in_dir;

    #[test]
    fn natural_earth_land_and_coast_meshes_triangulate_without_degeneracy() {
        let mesh = GeoWorldMesh::build_default();
        assert!(mesh.stats.ocean_triangles >= 10_000);
        assert!(
            mesh.stats.land_triangles >= 15_000,
            "land_tris={}",
            mesh.stats.land_triangles
        );
        assert!(
            mesh.stats.coastline_segments >= 10_000,
            "coast_segs={}",
            mesh.stats.coastline_segments
        );
        for v in &mesh.globe_vertices {
            let p = Vec3::from_array(v.pos);
            let n = Vec3::from_array(v.norm);
            assert!(p.is_finite() && n.is_finite());
            assert!(p.length() >= 0.999);
            assert!((n.length() - 1.0).abs() < 0.02);
        }
    }

    #[test]
    fn camera_4d_orbit_tilt_dive_and_horizon_occlusion_work() {
        let cam = Camera4D::from_app_params(38.196, 26.836, 1.4, 28.0, 15.0);
        let vp = RectF::from_xywh(0.0, 0.0, 940.0, 760.0);
        let front = lat_lon_alt_to_vec3(38.196, 26.836, 1.003);
        let proj_front = cam.project_world_to_screen(front, vp);
        assert!(proj_front.is_some());

        let antipode = lat_lon_alt_to_vec3(-38.196, -153.164, 1.003);
        assert!(cam.project_world_to_screen(antipode, vp).is_none());
    }

    #[test]
    fn scene_4d_replays_history_and_builds_forecast_cones_and_sgp4_orbits() {
        let dir = std::env::temp_dir().join(format!("caelus_world4d_t_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("mkdir");
        fs::write(
            dir.join("digitraffic_locations.json"),
            r#"{"type":"FeatureCollection","features":[{"mmsi":230099110,"type":"Feature","geometry":{"type":"Point","coordinates":[24.94,60.15]},"properties":{"sog":12.0,"cog":180.0,"heading":180,"timestampExternal":1760000000000}}]}"#,
        )
        .expect("ais");
        fs::write(
            dir.join("feed_celestrak_stations.json"),
            r#"[{"OBJECT_NAME":"ISS (ZARYA)","OBJECT_ID":"1998-067A","EPOCH":"2026-10-15T12:00:00.000000","MEAN_MOTION":15.495,"ECCENTRICITY":0.00045,"INCLINATION":51.64,"RA_OF_ASC_NODE":140.2,"ARG_OF_PERICENTER":95.1,"MEAN_ANOMALY":265.0,"EPHEMERIS_TYPE":0,"CLASSIFICATION_TYPE":"U","NORAD_CAT_ID":25544,"ELEMENT_SET_NO":999,"REV_AT_EPOCH":47800,"BSTAR":0.00012,"MEAN_MOTION_DOT":0.00009,"MEAN_MOTION_DDOT":0.0}]"#,
        )
        .expect("sat");

        let snap_ing = collect_ingest_snapshot_in_dir(&dir, false, 150);
        let elems = caelus_ingest::load_celestrak_elements(&dir);
        let core = HeadlessCoreHandle::initial_snapshot(CoreParams::default());

        let cam_orbital = Camera4D::from_app_params(38.196, 26.836, 1.5, 22.0, 0.0);
        let s_past = Scene4DState::build(
            &snap_ing,
            &elems,
            -12.0,
            DomainMode::SpaceTle,
            &core,
            WhatIfSliders::default(),
            true,
            true,
            0,
            1,
            &cam_orbital,
            &[],
            false,
            None,
        );
        let s_future = Scene4DState::build(
            &snap_ing,
            &elems,
            24.0,
            DomainMode::MaritimeAis,
            &core,
            WhatIfSliders::default(),
            true,
            true,
            0,
            1,
            &cam_orbital,
            &[],
            false,
            None,
        );
        assert_eq!(s_past.summary.satellite_count, 1);
        assert_eq!(s_past.summary.orbit_ring_count, 1);
        assert!(s_future.summary.forecast_arc_points >= 10);
        assert!(s_future.summary.ghost_delta_points >= 10);
        assert!(s_future.summary.cone_radius_nm > 1.0);
        assert!(
            s_future.summary.ship_tug_count
                + s_future.summary.ship_bulk_count
                + s_future.summary.ship_container_count
                + s_future.summary.ship_tanker_count
                + s_future.summary.ship_ferry_count
                >= 1
        );
        assert!(s_future.summary.ghost_3d_count >= 1);
        assert_ne!(s_past.pins_3d[0].world_pos, s_future.pins_3d[0].world_pos);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn all_13_procedural_meshes_have_unit_normals_and_nonempty_triangles() {
        let (verts, slices) = build_all_3d_meshes();
        for (idx, &(first, count)) in slices.iter().enumerate() {
            assert!(count >= 6, "bucket {idx} has too few vertices: {count}");
            assert_eq!(count % 3, 0, "bucket {idx} vertices must form triangles");
            let slice = &verts[first as usize..(first + count) as usize];
            for v in slice {
                let p = Vec3::from_array(v.pos);
                let n = Vec3::from_array(v.norm);
                assert!(
                    p.is_finite() && n.is_finite(),
                    "bucket {idx} NaN/Inf vertex"
                );
                assert!(
                    (n.length() - 1.0).abs() < 1e-3,
                    "bucket {idx} non-unit normal: {}",
                    n.length()
                );
            }
        }
    }

    #[test]
    fn lod2_harbor_extrudes_earcut_buildings_and_ukc_columns() {
        let snap = ArchivedIngestSnapshot {
            epoch_unix_s: 1_760_000_000,
            ..Default::default()
        };
        let core = HeadlessCoreHandle::initial_snapshot(CoreParams::default());
        let cam_dive = Camera4D::from_app_params(38.423, 27.142, 16.0, 56.0, 12.0);
        assert_eq!(
            lod_tier_for_distance(cam_dive.distance),
            LodTier::Lod2Harbor
        );

        let scene = Scene4DState::build(
            &snap,
            &[],
            0.0,
            DomainMode::MaritimeAis,
            &core,
            WhatIfSliders::default(),
            true,
            false,
            0,
            1,
            &cam_dive,
            &[],
            false,
            None,
        );
        assert_eq!(scene.summary.lod_tier, 2);
        assert!(
            !scene.solid_tris.is_empty(),
            "expected 3D solid harbor geometry"
        );
        assert!(
            scene.summary.lod2_building_count >= 1
                || scene.summary.lod2_seamark_count >= 1
                || scene.summary.lod2_ukc_count >= 1
        );
        for sv in &scene.solid_tris {
            let p = Vec3::from_array(sv.pos);
            let n = Vec3::from_array(sv.norm);
            assert!(p.is_finite() && n.is_finite());
            assert!((n.length() - 1.0).abs() < 1e-3);
        }
    }

    #[test]
    fn weather_72h_cones_persist_atomically_and_emit_4d_vertices() {
        let dir = std::env::temp_dir().join(format!("caelus_weather4d_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let cone = default_aegean_corridor_cone_72h(true, 1_794_700_800);
        persist_weather_cones_atomic(Some(&dir), std::slice::from_ref(&cone))
            .expect("atomic weather save");
        let loaded = load_cached_weather_cones(Some(&dir)).expect("load cached weather cones");
        assert_eq!(loaded.len(), 1);
        assert_eq!(loaded[0].steps.len(), cone.steps.len());

        let risk = evaluate_space_weather_gnss_ais_risk("2026-11-15T05:00Z", 6.5, 0.65);
        let mut lines = Vec::new();
        let mut tris = Vec::new();
        let cones =
            append_weather_probability_cones_72h(&mut lines, &mut tris, &loaded, &risk, 48.0);
        assert!(!cones.is_empty());
        assert!(!lines.is_empty());
        assert!(!tris.is_empty());
        let _ = fs::remove_dir_all(&dir);
    }
}
