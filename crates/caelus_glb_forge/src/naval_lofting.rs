//! Stage 2: Silhouette-Guided Hydrodynamic Naval Lofting (Pure Rust, `< 20 ms`).
//!
//! Combines exact millimeter dimensions (`loa_mm`, `beam_mm`, `draft_mm`) and `HullArchetype`
//! (`HSC_CATAMARAN`, `ROPAX_FERRY`, `MONOHULL_PAX`, `TUG_PILOT`, `CARGO_TANKER`) with the extracted
//! side-profile silhouette to produce a **strictly watertight genus-0 2-manifold**:
//! - `LOD0` (`< 8,000` triangles — `2,688` tris) & `LOD1` (`< 1,500` triangles — `512` tris)
//! - Origin `(0, 0, 0)` strictly at **Waterline Midships** (`Y = 0` waterline, `-Draft` keel)
//! - Bow strictly oriented along **`+Z`**, Stern at **`-Z`**.

use crate::silhouette_matting::{VesselSilhouetteProfile, PROFILE_STATIONS};
use caelus_vault::fleet_vault::{validate_vessel_dimensions_mm, FleetVaultError, HullArchetype};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::f32::consts::PI;

#[derive(Debug, Clone)]
pub struct WatertightNavalMesh {
    pub positions: Vec<[f32; 3]>,
    pub normals: Vec<[f32; 3]>,
    pub uvs: Vec<[f32; 2]>,
    pub indices: Vec<u32>,
    pub min_bounds: [f32; 3],
    pub max_bounds: [f32; 3],
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManifoldAuditReport {
    pub vertex_count: usize,
    pub triangle_count: usize,
    pub boundary_edges: usize,
    pub non_manifold_edges: usize,
    pub degenerate_triangles: usize,
    pub euler_characteristic: i64,
    pub watertight: bool,
}

impl WatertightNavalMesh {
    #[must_use]
    pub fn triangle_count(&self) -> u32 {
        (self.indices.len() / 3) as u32
    }

    /// Mathematically verifies that every directed half-edge `(u, v)` has an exact opposite `(v, u)`,
    /// `boundary_edges == 0`, `non_manifold_edges == 0`, and Euler characteristic `V - E + F == 2`.
    #[must_use]
    pub fn verify_watertight_manifold(&self) -> ManifoldAuditReport {
        let mut half_edges: HashMap<(u32, u32), usize> = HashMap::with_capacity(self.indices.len());
        let mut degenerate_triangles = 0usize;

        for tri in self.indices.chunks_exact(3) {
            let (a, b, c) = (tri[0], tri[1], tri[2]);
            if a == b || b == c || c == a {
                degenerate_triangles += 1;
            }
            *half_edges.entry((a, b)).or_insert(0) += 1;
            *half_edges.entry((b, c)).or_insert(0) += 1;
            *half_edges.entry((c, a)).or_insert(0) += 1;
        }

        let mut boundary_edges = 0usize;
        let mut non_manifold_edges = 0usize;
        for (&(u, v), &count) in &half_edges {
            if count != 1 {
                non_manifold_edges += 1;
            }
            match half_edges.get(&(v, u)).copied().unwrap_or(0) {
                0 => boundary_edges += 1,
                1 => {}
                _ => non_manifold_edges += 1,
            }
        }

        let v_cnt = self.positions.len() as i64;
        let f_cnt = (self.indices.len() / 3) as i64;
        let e_cnt = (half_edges.len() / 2) as i64;
        let euler = v_cnt - e_cnt + f_cnt;
        let watertight = boundary_edges == 0
            && non_manifold_edges == 0
            && degenerate_triangles == 0
            && euler == 2;

        ManifoldAuditReport {
            vertex_count: self.positions.len(),
            triangle_count: self.indices.len() / 3,
            boundary_edges,
            non_manifold_edges,
            degenerate_triangles,
            euler_characteristic: euler,
            watertight,
        }
    }
}

fn sample_silhouette_height(
    profile: Option<&VesselSilhouetteProfile>,
    archetype: HullArchetype,
    u_stern_to_bow: f32,
) -> (f32, f32) {
    if let Some(p) = profile {
        let pos = (u_stern_to_bow.clamp(0.0, 1.0)) * ((PROFILE_STATIONS - 1) as f32);
        let idx0 = (pos.floor() as usize).min(PROFILE_STATIONS - 1);
        let idx1 = (idx0 + 1).min(PROFILE_STATIONS - 1);
        let frac = pos - (idx0 as f32);
        let h = p.station_height_norm[idx0] * (1.0 - frac) + p.station_height_norm[idx1] * frac;
        let ff =
            p.station_forefoot_norm[idx0] * (1.0 - frac) + p.station_forefoot_norm[idx1] * frac;
        return (h, ff);
    }

    // Parametric naval sheer, bridge superstructure & stem rake when no photo is provided
    let u = u_stern_to_bow.clamp(0.0, 1.0);
    let h = match archetype {
        HullArchetype::HscCatamaran => {
            if (0.22..=0.78).contains(&u) {
                0.88 + 0.12 * ((u - 0.22) / 0.56 * PI).sin()
            } else {
                0.48
            }
        }
        HullArchetype::RopaxFerry => {
            if (0.15..=0.82).contains(&u) {
                0.92
            } else {
                0.56
            }
        }
        HullArchetype::MonohullPax => {
            if (0.20..=0.76).contains(&u) {
                0.86
            } else {
                0.50
            }
        }
        HullArchetype::TugPilot => {
            if (0.42..=0.74).contains(&u) {
                1.00
            } else {
                0.46
            }
        }
        HullArchetype::CargoTanker => {
            if (0.08..=0.26).contains(&u) {
                0.96 // Aft accommodation tower
            } else if u > 0.86 {
                0.58 // Forecastle
            } else {
                0.42 // Main cargo deck
            }
        }
    };
    let ff = if u > 0.86 { (u - 0.86) * 2.0 } else { 0.0 };
    (h, ff)
}

/// Evaluates the closed 2D transverse naval cross-section `(x, y)` around parameter `t in [0, 1)`
/// at longitudinal station `u in (0, 1)` (`0` = stern `-Z`, `1` = bow `+Z`).
#[allow(clippy::too_many_arguments)]
fn evaluate_cross_section_point(
    archetype: HullArchetype,
    u: f32,
    t_ring: f32,
    half_beam_m: f32,
    draft_m: f32,
    max_super_m: f32,
    height_ratio: f32,
    forefoot_ratio: f32,
) -> (f32, f32, bool) {
    // Longitudinal waterline breadth envelope (Series-60 / NPL entrance & run)
    let entrance_exp = match archetype {
        HullArchetype::CargoTanker => 0.28,
        HullArchetype::RopaxFerry => 0.45,
        HullArchetype::HscCatamaran => 0.38,
        HullArchetype::MonohullPax => 0.52,
        HullArchetype::TugPilot => 0.42,
    };
    let bow_taper = ((1.0 - u) / 0.38).clamp(0.08, 1.0).powf(entrance_exp);
    let stern_taper = (u / 0.16).clamp(0.32, 1.0).powf(0.30);
    let b_local = half_beam_m * bow_taper * stern_taper;

    let local_top_y = (max_super_m * height_ratio).max(draft_m * 0.45);
    let local_keel_y = -draft_m * (1.0 - 0.45 * forefoot_ratio).clamp(0.30, 1.0);

    let theta = t_ring * 2.0 * PI;
    let sin_t = theta.sin(); // + right (starboard +X), - left (port -X)
    let cos_t = theta.cos(); // +1 top centerline, -1 bottom centerline

    match archetype {
        HullArchetype::HscCatamaran => {
            // Closed genus-0 twin-demihull + above-waterline wetdeck tunnel loop
            let x = b_local * sin_t.signum() * sin_t.abs().powf(0.68);
            let y = if cos_t >= 0.0 {
                // Upper superstructure & side gunwales
                let super_narrow = if cos_t > 0.55 { 0.86 } else { 1.0 };
                let _ = super_narrow;
                local_top_y * cos_t.powf(0.55)
            } else {
                // Lower twin NPL demihulls (peaks at |sin_t| ~ 0.72) + wetdeck tunnel at sin_t ~ 0
                let tunnel_clear_y = (max_super_m * 0.16).min(local_top_y * 0.45);
                let demihull_factor = (2.0 * theta).sin().abs(); // 0 at center & outer wall, 1 at demihull keel!
                let hull_depth =
                    tunnel_clear_y * (1.0 - demihull_factor) + local_keel_y * demihull_factor;
                hull_depth * (-cos_t).powf(0.45)
            };
            let is_horizontal_deck = cos_t.abs() > 0.82;
            (x, y, is_horizontal_deck)
        }
        HullArchetype::CargoTanker => {
            // High block-coefficient box-bilge hull (Cb ~ 0.80)
            let x = b_local * sin_t.signum() * sin_t.abs().powf(0.35);
            let y = if cos_t >= 0.0 {
                local_top_y * cos_t.powf(0.38)
            } else {
                local_keel_y * (-cos_t).powf(0.32)
            };
            (x, y, cos_t.abs() > 0.80)
        }
        HullArchetype::RopaxFerry | HullArchetype::MonohullPax | HullArchetype::TugPilot => {
            // Flared bow / V-bilge naval cross-section
            let flare = if u > 0.65 && cos_t > 0.0 { 1.06 } else { 1.0 };
            let bilge_exp = match archetype {
                HullArchetype::TugPilot => 0.75,
                HullArchetype::MonohullPax => 0.65,
                _ => 0.50,
            };
            let x = (b_local * flare).min(half_beam_m) * sin_t.signum() * sin_t.abs().powf(0.58);
            let y = if cos_t >= 0.0 {
                local_top_y * cos_t.powf(0.48)
            } else {
                local_keel_y * (-cos_t).powf(bilge_exp)
            };
            (x, y, cos_t.abs() > 0.82)
        }
    }
}

fn loft_single_lod(
    loa_m: f32,
    beam_m: f32,
    draft_m: f32,
    archetype: HullArchetype,
    profile: Option<&VesselSilhouetteProfile>,
    stations: usize,
    ring_verts: usize,
) -> WatertightNavalMesh {
    let half_loa = loa_m * 0.5;
    let half_beam = beam_m * 0.5;
    let max_super_m = (beam_m * 0.52).max(draft_m * 1.9);

    let total_verts = stations * ring_verts + 2;
    let mut positions = Vec::with_capacity(total_verts);
    let mut uvs = Vec::with_capacity(total_verts);

    // 1. Interior station rings: z strictly inside (-half_loa, +half_loa)
    for s in 0..stations {
        let u = ((s + 1) as f32) / ((stations + 1) as f32);
        let z = -half_loa + u * loa_m;
        let (h_ratio, ff_ratio) = sample_silhouette_height(profile, archetype, u);

        for r in 0..ring_verts {
            let t_ring = (r as f32) / (ring_verts as f32);
            let (x, y, is_deck) = evaluate_cross_section_point(
                archetype,
                u,
                t_ring,
                half_beam,
                draft_m,
                max_super_m,
                h_ratio,
                ff_ratio,
            );
            positions.push([x, y, z]);
            let uv = if is_deck {
                // Horizontal deck & bottom island: v in [0.02, 0.22] (zero side-projection stretching)
                let u_deck = ((x / beam_m) + 0.5).clamp(0.02, 0.98);
                let v_deck = if y >= 0.0 { 0.18 } else { 0.05 };
                [u_deck, v_deck]
            } else {
                // Orthographic side-profile projection island: v in [0.26, 0.98]
                let v_norm = ((y + draft_m) / (max_super_m + draft_m)).clamp(0.0, 1.0);
                [u.clamp(0.01, 0.99), 0.26 + 0.72 * v_norm]
            };
            uvs.push(uv);
        }
    }

    // 2. Exact normalize X -> [-half_beam, +half_beam] and deepest keel Y -> -draft_m
    let mut max_abs_x = 1e-4f32;
    let mut min_y = -1e-4f32;
    let mut max_y = 1e-4f32;
    for p in &positions {
        max_abs_x = max_abs_x.max(p[0].abs());
        min_y = min_y.min(p[1]);
        max_y = max_y.max(p[1]);
    }
    let scale_x = half_beam / max_abs_x;
    let scale_neg_y = draft_m / (-min_y);
    for p in &mut positions {
        p[0] *= scale_x;
        if p[1] < 0.0 {
            p[1] *= scale_neg_y;
        }
    }

    // 3. Stern apex at exact z = -half_loa and Bow stem apex at exact z = +half_loa
    let stern_idx = positions.len() as u32;
    positions.push([0.0, max_super_m * 0.24, -half_loa]);
    uvs.push([0.01, 0.52]);

    let bow_idx = positions.len() as u32;
    positions.push([0.0, max_super_m * 0.34, half_loa]);
    uvs.push([0.99, 0.58]);

    // 4. Watertight closed 2-manifold triangulation (consistent outward winding)
    let rv = ring_verts as u32;
    let mut indices = Vec::with_capacity(2 * stations * ring_verts * 3);

    // Stern cap fan
    for r in 0..rv {
        let r_next = (r + 1) % rv;
        indices.extend_from_slice(&[stern_idx, r_next, r]);
    }

    // Interior quad strips
    for s in 0..(stations as u32 - 1) {
        let base0 = s * rv;
        let base1 = (s + 1) * rv;
        for r in 0..rv {
            let r_next = (r + 1) % rv;
            let v00 = base0 + r;
            let v01 = base0 + r_next;
            let v10 = base1 + r;
            let v11 = base1 + r_next;
            indices.extend_from_slice(&[v00, v01, v11]);
            indices.extend_from_slice(&[v00, v11, v10]);
        }
    }

    // Bow stem cap fan
    let last_base = ((stations - 1) as u32) * rv;
    for r in 0..rv {
        let r_next = (r + 1) % rv;
        indices.extend_from_slice(&[bow_idx, last_base + r, last_base + r_next]);
    }

    // 5. Smooth area-weighted outward vertex normals
    let mut normals = vec![[0.0f32; 3]; positions.len()];
    for tri in indices.chunks_exact(3) {
        let p0 = positions[tri[0] as usize];
        let p1 = positions[tri[1] as usize];
        let p2 = positions[tri[2] as usize];
        let e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
        let e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
        let nx = e1[1] * e2[2] - e1[2] * e2[1];
        let ny = e1[2] * e2[0] - e1[0] * e2[2];
        let nz = e1[0] * e2[1] - e1[1] * e2[0];
        for &vi in tri {
            let n = &mut normals[vi as usize];
            n[0] += nx;
            n[1] += ny;
            n[2] += nz;
        }
    }
    let mut min_bounds = [f32::MAX; 3];
    let mut max_bounds = [f32::MIN; 3];
    for (i, n) in normals.iter_mut().enumerate() {
        let len = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
        if len > 1e-8 {
            n[0] /= len;
            n[1] /= len;
            n[2] /= len;
        } else {
            *n = [0.0, 1.0, 0.0];
        }
        let p = positions[i];
        for k in 0..3 {
            min_bounds[k] = min_bounds[k].min(p[k]);
            max_bounds[k] = max_bounds[k].max(p[k]);
        }
    }

    WatertightNavalMesh {
        positions,
        normals,
        uvs,
        indices,
        min_bounds,
        max_bounds,
    }
}

/// Lofts `LOD0` (`< 8,000` tris) and `LOD1` (`< 1,500` tris) watertight naval meshes from exact integer `mm` inputs.
pub fn loft_naval_vessel_lods(
    loa_mm: i64,
    beam_mm: i64,
    draft_mm: i64,
    archetype: HullArchetype,
    profile: Option<&VesselSilhouetteProfile>,
) -> Result<(WatertightNavalMesh, WatertightNavalMesh), FleetVaultError> {
    validate_vessel_dimensions_mm(loa_mm, beam_mm, draft_mm)?;
    let loa_m = (loa_mm as f32) * 0.001;
    let beam_m = (beam_mm as f32) * 0.001;
    let draft_m = (draft_mm as f32) * 0.001;

    // LOD0: 48 stations x 28 ring verts => 2 * 48 * 28 = 2,688 triangles (< 8,000 budget)
    let lod0 = loft_single_lod(loa_m, beam_m, draft_m, archetype, profile, 48, 28);
    // LOD1: 16 stations x 16 ring verts => 2 * 16 * 16 = 512 triangles (< 1,500 budget)
    let lod1 = loft_single_lod(loa_m, beam_m, draft_m, archetype, profile, 16, 16);
    Ok((lod0, lod1))
}
