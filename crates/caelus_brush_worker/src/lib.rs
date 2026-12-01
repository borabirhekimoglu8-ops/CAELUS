#![forbid(unsafe_code)]
#![deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

//! Isolated `Brush`-Architecture 3D Gaussian Splatting (3DGS) Port Twin Engine (`wgpu`).
//!
//! Runs in a strictly separate OS worker process (`caelus-brush-worker`) spawned ONLY on
//! `"3D İkize Dal"` so `caelus_ui` (`glow` OpenGL) and `wgpu` never share GPU driver state,
//! returning 100% RAM/VRAM immediately when the user closes the 3D twin window.

use bytemuck::{Pod, Zeroable};
use serde::{Deserialize, Serialize};
use std::path::Path;

#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable, Serialize, Deserialize)]
pub struct GaussianSplat3D {
    pub mean_xyz: [f32; 3],
    pub opacity: f32,
    pub scale_xyz: [f32; 3],
    pub sh_r: f32,
    pub sh_g: f32,
    pub sh_b: f32,
    pub depth_hint: f32,
    pub _pad: f32,
}

/// WGSL shader projecting 3D Gaussian ellipsoids into splatted screen-space quads.
pub const BRUSH_3DGS_WGSL: &str = r#"
struct Uniforms {
    view_proj: mat4x4<f32>,
    viewport_wh: vec2<f32>,
    time_sec: f32,
    _pad: f32,
};

@group(0) @binding(0)
var<uniform> u: Uniforms;

struct SplatInput {
    @builtin(vertex_index) vid: u32,
    @location(0) mean_xyz: vec3<f32>,
    @location(1) opacity: f32,
    @location(2) scale_xyz: vec3<f32>,
    @location(3) sh_rgb: vec3<f32>,
};

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) local_uv: vec2<f32>,
    @location(1) color_alpha: vec4<f32>,
};

@vertex
fn vs_main(in: SplatInput) -> VsOut {
    var corners = array<vec2<f32>, 6>(
        vec2<f32>(-1.0, -1.0), vec2<f32>( 1.0, -1.0), vec2<f32>( 1.0,  1.0),
        vec2<f32>(-1.0, -1.0), vec2<f32>( 1.0,  1.0), vec2<f32>(-1.0,  1.0),
    );
    let corner = corners[in.vid % 6u];
    let center_clip = u.view_proj * vec4<f32>(in.mean_xyz, 1.0);
    let splat_px = max(in.scale_xyz.x * 42.0, 2.5);
    let ndc_offset = (corner * splat_px) / max(u.viewport_wh * 0.5, vec2<f32>(1.0, 1.0));
    var out: VsOut;
    out.clip_pos = vec4<f32>(center_clip.xy + ndc_offset * center_clip.w, center_clip.z, center_clip.w);
    out.local_uv = corner;
    let pulse = 0.94 + 0.06 * sin(u.time_sec * 1.4 + in.mean_xyz.x);
    out.color_alpha = vec4<f32>(clamp(in.sh_rgb * pulse, vec3<f32>(0.0), vec3<f32>(1.0)), clamp(in.opacity, 0.05, 0.98));
    return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let r2 = dot(in.local_uv, in.local_uv);
    let gauss = exp(-2.2 * r2);
    let alpha = in.color_alpha.a * gauss;
    if (alpha < 0.02) {
        discard;
    }
    return vec4<f32>(in.color_alpha.rgb * alpha, alpha);
}
"#;

/// Builds deterministic 3D Gaussian splats representing a port basin, quayside cranes, and Pier B.
#[must_use]
pub fn build_harbor_twin_splats(unlocode: &str) -> Vec<GaussianSplat3D> {
    let mut splats = Vec::with_capacity(256);
    let seed_bias = if unlocode.eq_ignore_ascii_case("GRSMI") {
        0.18_f32
    } else {
        0.0_f32
    };

    // Pier A & Pier B Gaussian quay geometry
    for i in 0..96 {
        let t = (i as f32) / 96.0;
        let is_pier_b = i >= 48;
        let x = -0.7 + t * 1.4;
        let z = if is_pier_b { -0.32 } else { 0.28 } + seed_bias * 0.1;
        let rgb = if is_pier_b {
            [0.16, 0.58, 0.44]
        } else {
            [0.72, 0.56, 0.24]
        };
        splats.push(GaussianSplat3D {
            mean_xyz: [x, 0.04, z],
            opacity: 0.88,
            scale_xyz: [0.06, 0.03, 0.05],
            sh_r: rgb[0],
            sh_g: rgb[1],
            sh_b: rgb[2],
            depth_hint: z + 2.0,
            _pad: 0.0,
        });
    }

    // Breakwater & fairway bathymetry splats
    for k in 0..160 {
        let a = (k as f32) * 0.095;
        let x = (a * 1.3).cos() * 0.82;
        let z = (a * 0.9).sin() * 0.65;
        let depth_color = 0.25 + 0.45 * ((k % 7) as f32 / 6.0);
        splats.push(GaussianSplat3D {
            mean_xyz: [x, -0.05, z],
            opacity: 0.65,
            scale_xyz: [0.08, 0.02, 0.08],
            sh_r: 0.08,
            sh_g: depth_color * 0.72,
            sh_b: depth_color,
            depth_hint: z + 2.0,
            _pad: 0.0,
        });
    }

    sort_splats_back_to_front(&mut splats);
    splats
}

/// Depth-sorts splats back-to-front so alpha blending remains physically consistent.
pub fn sort_splats_back_to_front(splats: &mut [GaussianSplat3D]) {
    splats.sort_by(|a, b| b.depth_hint.total_cmp(&a.depth_hint));
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum PlyFormat {
    Ascii,
    BinaryLittleEndian,
}

#[derive(Debug, Clone, Copy, Default)]
struct PlyPropertyMap {
    x: Option<usize>,
    y: Option<usize>,
    z: Option<usize>,
    nx: Option<usize>,
    ny: Option<usize>,
    nz: Option<usize>,
    f_dc_0: Option<usize>,
    f_dc_1: Option<usize>,
    f_dc_2: Option<usize>,
    red: Option<usize>,
    green: Option<usize>,
    blue: Option<usize>,
    opacity: Option<usize>,
    scale_0: Option<usize>,
    scale_1: Option<usize>,
    scale_2: Option<usize>,
    prop_count: usize,
    types_ok_binary_f32: bool,
}

/// Parses an ASCII or binary-little-endian 3DGS `.ply` file into normalized [`GaussianSplat3D`] splats.
pub fn load_ply_splat_vertices(path: &Path) -> Result<Vec<GaussianSplat3D>, String> {
    let bytes = std::fs::read(path).map_err(|e| format!("read ply {}: {e}", path.display()))?;
    let header_end = find_ply_header_end(&bytes)
        .ok_or_else(|| format!("missing end_header in {}", path.display()))?;
    let header = std::str::from_utf8(&bytes[..header_end])
        .map_err(|e| format!("non-utf8 ply header: {e}"))?;

    let mut format = None;
    let mut vertex_count: Option<usize> = None;
    let mut in_vertex_element = false;
    let mut pmap = PlyPropertyMap {
        types_ok_binary_f32: true,
        ..PlyPropertyMap::default()
    };

    for line in header.lines() {
        let trimmed = line.trim();
        let parts: Vec<&str> = trimmed.split_whitespace().collect();
        if parts.is_empty() {
            continue;
        }
        match parts[0] {
            "format" if parts.len() >= 2 => {
                format = match parts[1] {
                    "ascii" => Some(PlyFormat::Ascii),
                    "binary_little_endian" => Some(PlyFormat::BinaryLittleEndian),
                    other => return Err(format!("unsupported ply format: {other}")),
                };
            }
            "element" if parts.len() >= 3 => {
                in_vertex_element = parts[1] == "vertex";
                if in_vertex_element {
                    vertex_count = parts[2].parse::<usize>().ok();
                }
            }
            "property" if in_vertex_element && parts.len() >= 3 => {
                if parts[1] == "list" {
                    pmap.types_ok_binary_f32 = false;
                    continue;
                }
                if !matches!(parts[1], "float" | "float32" | "double" | "float64") {
                    pmap.types_ok_binary_f32 = false;
                }
                let name = parts[parts.len() - 1];
                let idx = pmap.prop_count;
                match name {
                    "x" => pmap.x = Some(idx),
                    "y" => pmap.y = Some(idx),
                    "z" => pmap.z = Some(idx),
                    "nx" => pmap.nx = Some(idx),
                    "ny" => pmap.ny = Some(idx),
                    "nz" => pmap.nz = Some(idx),
                    "f_dc_0" => pmap.f_dc_0 = Some(idx),
                    "f_dc_1" => pmap.f_dc_1 = Some(idx),
                    "f_dc_2" => pmap.f_dc_2 = Some(idx),
                    "red" => pmap.red = Some(idx),
                    "green" => pmap.green = Some(idx),
                    "blue" => pmap.blue = Some(idx),
                    "opacity" => pmap.opacity = Some(idx),
                    "scale_0" => pmap.scale_0 = Some(idx),
                    "scale_1" => pmap.scale_1 = Some(idx),
                    "scale_2" => pmap.scale_2 = Some(idx),
                    _ => {}
                }
                pmap.prop_count += 1;
            }
            _ => {}
        }
    }

    let fmt = format.ok_or_else(|| "ply header missing format".to_string())?;
    let expected =
        vertex_count.ok_or_else(|| "ply header missing element vertex count".to_string())?;
    let (Some(ix), Some(iy), Some(iz)) = (pmap.x, pmap.y, pmap.z) else {
        return Err("ply vertex missing x/y/z coordinates".to_string());
    };
    let _ = (pmap.nx, pmap.ny, pmap.nz);

    let max_verts = expected.min(250_000);
    let mut splats = Vec::with_capacity(max_verts);
    let body = &bytes[header_end..];

    match fmt {
        PlyFormat::Ascii => {
            let text = std::str::from_utf8(body).map_err(|e| format!("non-utf8 ply body: {e}"))?;
            for line in text.lines().take(max_verts) {
                let cols: Vec<&str> = line.split_whitespace().collect();
                if cols.len() <= ix.max(iy).max(iz) {
                    continue;
                }
                let x = cols[ix].parse::<f32>().unwrap_or(0.0);
                let y = cols[iy].parse::<f32>().unwrap_or(0.0);
                let z = cols[iz].parse::<f32>().unwrap_or(0.0);
                let (r, g, b) = extract_ply_rgb_str(&cols, &pmap);
                let opacity = pmap
                    .opacity
                    .and_then(|i| cols.get(i))
                    .and_then(|s| s.parse::<f32>().ok())
                    .map_or(0.85, |v| {
                        if !(0.0..=1.0).contains(&v) {
                            1.0 / (1.0 + (-v).exp())
                        } else {
                            v
                        }
                    });
                let sx = extract_ply_scale_str(&cols, pmap.scale_0);
                let sy = extract_ply_scale_str(&cols, pmap.scale_1);
                let sz = extract_ply_scale_str(&cols, pmap.scale_2);
                splats.push(GaussianSplat3D {
                    mean_xyz: [x, y, z],
                    opacity: opacity.clamp(0.08, 0.98),
                    scale_xyz: [sx, sy, sz],
                    sh_r: r,
                    sh_g: g,
                    sh_b: b,
                    depth_hint: z,
                    _pad: 0.0,
                });
            }
        }
        PlyFormat::BinaryLittleEndian => {
            if !pmap.types_ok_binary_f32 || pmap.prop_count == 0 {
                return Err("binary ply vertex contains unsupported non-float property".to_string());
            }
            let stride = pmap.prop_count * 4;
            for i in 0..max_verts {
                let off = i * stride;
                if off + stride > body.len() {
                    break;
                }
                let read_f32 = |prop_idx: usize| -> f32 {
                    let b = off + prop_idx * 4;
                    if let (Some(b0), Some(b1), Some(b2), Some(b3)) = (
                        body.get(b),
                        body.get(b + 1),
                        body.get(b + 2),
                        body.get(b + 3),
                    ) {
                        f32::from_le_bytes([*b0, *b1, *b2, *b3])
                    } else {
                        0.0
                    }
                };
                let x = read_f32(ix);
                let y = read_f32(iy);
                let z = read_f32(iz);
                let (r, g, b) = if let (Some(c0), Some(c1), Some(c2)) =
                    (pmap.f_dc_0, pmap.f_dc_1, pmap.f_dc_2)
                {
                    const SH_C0: f32 = 0.282_094_8;
                    (
                        (0.5 + SH_C0 * read_f32(c0)).clamp(0.0, 1.0),
                        (0.5 + SH_C0 * read_f32(c1)).clamp(0.0, 1.0),
                        (0.5 + SH_C0 * read_f32(c2)).clamp(0.0, 1.0),
                    )
                } else {
                    (0.35, 0.72, 0.85)
                };
                let opacity = pmap.opacity.map_or(0.85, |idx| {
                    let raw = read_f32(idx);
                    1.0 / (1.0 + (-raw).exp())
                });
                let sx = pmap
                    .scale_0
                    .map_or(0.05, |idx| read_f32(idx).exp().clamp(0.01, 0.35));
                let sy = pmap
                    .scale_1
                    .map_or(0.05, |idx| read_f32(idx).exp().clamp(0.01, 0.35));
                let sz = pmap
                    .scale_2
                    .map_or(0.05, |idx| read_f32(idx).exp().clamp(0.01, 0.35));
                splats.push(GaussianSplat3D {
                    mean_xyz: [x, y, z],
                    opacity: opacity.clamp(0.08, 0.98),
                    scale_xyz: [sx, sy, sz],
                    sh_r: r,
                    sh_g: g,
                    sh_b: b,
                    depth_hint: z,
                    _pad: 0.0,
                });
            }
        }
    }

    if splats.is_empty() {
        return Err(format!("no readable vertices in {}", path.display()));
    }

    normalize_splat_bounds(&mut splats);
    sort_splats_back_to_front(&mut splats);
    Ok(splats)
}

fn find_ply_header_end(bytes: &[u8]) -> Option<usize> {
    let needle_lf = b"end_header\n";
    let needle_crlf = b"end_header\r\n";
    let search_cap = bytes.len().min(64 * 1024);
    let head = &bytes[..search_cap];
    if let Some(pos) = head
        .windows(needle_crlf.len())
        .position(|w| w == needle_crlf)
    {
        return Some(pos + needle_crlf.len());
    }
    head.windows(needle_lf.len())
        .position(|w| w == needle_lf)
        .map(|pos| pos + needle_lf.len())
}

fn extract_ply_rgb_str(cols: &[&str], pmap: &PlyPropertyMap) -> (f32, f32, f32) {
    if let (Some(c0), Some(c1), Some(c2)) = (pmap.f_dc_0, pmap.f_dc_1, pmap.f_dc_2) {
        const SH_C0: f32 = 0.282_094_8;
        let r = cols
            .get(c0)
            .and_then(|s| s.parse::<f32>().ok())
            .unwrap_or(0.0);
        let g = cols
            .get(c1)
            .and_then(|s| s.parse::<f32>().ok())
            .unwrap_or(0.0);
        let b = cols
            .get(c2)
            .and_then(|s| s.parse::<f32>().ok())
            .unwrap_or(0.0);
        return (
            (0.5 + SH_C0 * r).clamp(0.0, 1.0),
            (0.5 + SH_C0 * g).clamp(0.0, 1.0),
            (0.5 + SH_C0 * b).clamp(0.0, 1.0),
        );
    }
    if let (Some(ir), Some(ig), Some(ib)) = (pmap.red, pmap.green, pmap.blue) {
        let norm = |idx: usize| -> f32 {
            let v = cols
                .get(idx)
                .and_then(|s| s.parse::<f32>().ok())
                .unwrap_or(180.0);
            if v > 1.0 {
                (v / 255.0).clamp(0.0, 1.0)
            } else {
                v.clamp(0.0, 1.0)
            }
        };
        return (norm(ir), norm(ig), norm(ib));
    }
    (0.32, 0.70, 0.84)
}

fn extract_ply_scale_str(cols: &[&str], idx_opt: Option<usize>) -> f32 {
    idx_opt
        .and_then(|i| cols.get(i))
        .and_then(|s| s.parse::<f32>().ok())
        .map_or(0.05, |s| s.exp().clamp(0.01, 0.35))
}

fn normalize_splat_bounds(splats: &mut [GaussianSplat3D]) {
    let mut min_v = [f32::INFINITY; 3];
    let mut max_v = [f32::NEG_INFINITY; 3];
    for s in splats.iter() {
        for axis in 0..3 {
            min_v[axis] = min_v[axis].min(s.mean_xyz[axis]);
            max_v[axis] = max_v[axis].max(s.mean_xyz[axis]);
        }
    }
    let center = [
        0.5 * (min_v[0] + max_v[0]),
        0.5 * (min_v[1] + max_v[1]),
        0.5 * (min_v[2] + max_v[2]),
    ];
    let extent = (max_v[0] - min_v[0])
        .max(max_v[1] - min_v[1])
        .max(max_v[2] - min_v[2])
        .max(1e-4);
    let scale = 1.6 / extent;
    for s in splats.iter_mut() {
        for (axis, &c) in center.iter().enumerate() {
            s.mean_xyz[axis] = (s.mean_xyz[axis] - c) * scale;
        }
        s.depth_hint = s.mean_xyz[2] + 2.0;
    }
}

/// Computes a right-handed `wgpu` column-major `view_proj` matrix from orbit yaw, pitch, and zoom distance.
#[must_use]
pub fn build_perspective_orbit_matrix(
    yaw_rad: f32,
    pitch_rad: f32,
    distance: f32,
    aspect: f32,
) -> [[f32; 4]; 4] {
    let dist = distance.clamp(0.65, 8.0);
    let pitch = pitch_rad.clamp(-1.35, 1.35);
    let eye = [
        dist * pitch.cos() * yaw_rad.sin(),
        dist * pitch.sin(),
        dist * pitch.cos() * yaw_rad.cos(),
    ];
    let f = normalize3([-eye[0], -eye[1], -eye[2]]);
    let r = normalize3(cross3(f, [0.0, 1.0, 0.0]));
    let u = cross3(r, f);

    let view = [
        [r[0], u[0], -f[0], 0.0],
        [r[1], u[1], -f[1], 0.0],
        [r[2], u[2], -f[2], 0.0],
        [-dot3(r, eye), -dot3(u, eye), dot3(f, eye), 1.0],
    ];

    let fov_y = 46.0_f32.to_radians();
    let f_len = 1.0 / (0.5 * fov_y).tan();
    let near = 0.08_f32;
    let far = 30.0_f32;
    let proj = [
        [f_len / aspect.max(0.25), 0.0, 0.0, 0.0],
        [0.0, f_len, 0.0, 0.0],
        [0.0, 0.0, far / (near - far), -1.0],
        [0.0, 0.0, (far * near) / (near - far), 0.0],
    ];
    mul_mat4(proj, view)
}

fn dot3(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn cross3(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

fn normalize3(v: [f32; 3]) -> [f32; 3] {
    let len = dot3(v, v).sqrt().max(1e-6);
    [v[0] / len, v[1] / len, v[2] / len]
}

fn mul_mat4(a: [[f32; 4]; 4], b: [[f32; 4]; 4]) -> [[f32; 4]; 4] {
    let mut out = [[0.0_f32; 4]; 4];
    for c in 0..4 {
        for r in 0..4 {
            out[c][r] =
                a[0][r] * b[c][0] + a[1][r] * b[c][1] + a[2][r] * b[c][2] + a[3][r] * b[c][3];
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn brush_harbor_3dgs_splats_sort_back_to_front_and_shader_nonempty() {
        let splats = build_harbor_twin_splats("TRSEF");
        assert_eq!(splats.len(), 256);
        assert!(splats
            .windows(2)
            .all(|w| w[0].depth_hint >= w[1].depth_hint));
        assert!(BRUSH_3DGS_WGSL.contains("vs_main"));
        assert!(BRUSH_3DGS_WGSL.contains("fs_main"));
    }

    #[test]
    fn ply_loader_and_orbit_matrix_produce_valid_splats_and_perspective() {
        let tmp = std::env::temp_dir().join(format!("caelus_brush_ply_{}.ply", std::process::id()));
        let ply = "\
ply
format ascii 1.0
element vertex 3
property float x
property float y
property float z
property uchar red
property uchar green
property uchar blue
end_header
-1.0 0.0 -0.5 255 120 40
0.0 0.5 0.0 40 200 180
1.0 0.0 0.5 60 150 240
";
        assert!(std::fs::write(&tmp, ply).is_ok());
        let loaded = load_ply_splat_vertices(&tmp);
        let _ = std::fs::remove_file(&tmp);
        assert!(loaded.is_ok());
        if let Ok(splats) = loaded {
            assert_eq!(splats.len(), 3);
            assert!(splats
                .windows(2)
                .all(|w| w[0].depth_hint >= w[1].depth_hint));
        }

        let m_far = build_perspective_orbit_matrix(0.35, 0.42, 2.4, 16.0 / 9.0);
        let m_close = build_perspective_orbit_matrix(0.35, 0.42, 1.2, 16.0 / 9.0);
        // Column 3 transforms origin [0,0,0,1] into clip space (w_clip > 0, ndc_z in (0, 1) for wgpu)
        let ndc_z = m_far[3][2] / m_far[3][3];
        assert!(m_far[0][0].is_finite() && m_far[3][3] > 0.0);
        assert!(
            ndc_z > 0.0 && ndc_z < 1.0,
            "expected wgpu ndc_z in (0,1), got {ndc_z}"
        );
        assert!(m_close[3][3] < m_far[3][3]);
    }
}
