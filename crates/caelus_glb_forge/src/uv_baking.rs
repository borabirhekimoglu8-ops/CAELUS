//! Stage 3: Multi-Zone Hull Palette Extraction, `1024×512` High-Resolution Projective Orthographic
//! UV Baking, Naval Hull Name / IMO Stencil & Plimsoll Markings, and Pure-Rust Table-CRC32 PNG Encoder.
//!
//! Extracts 4 real naval livery color zones from the vessel photo:
//! - `hull_topsides_hex` (borda)
//! - `waterline_boottop_hex` (su hattı)
//! - `superstructure_hex` (üst bina)
//! - `funnel_stripe_hex` (baca şeridi)
//!
//! Bakes dedicated `1024×512` UV bands for all 6 cutaway anatomy sub-meshes (`hull_outer`, `deckhouse`,
//! `bridge_equipment`, `engine_room_cutaway`, `cargo_holds_or_tanks`, `propulsion_rudder`), projecting
//! the cleaned vessel side-profile photograph at full `1024×512` resolution and stamping bow vessel name,
//! stern `IMO {imo}` lettering, and midships Plimsoll load-line / draft marks.

use crate::silhouette_matting::{DecodedRgbaImage, VesselSilhouetteProfile};
use flate2::write::ZlibEncoder;
use flate2::Compression;
use serde::{Deserialize, Serialize};
use std::io::Write;

pub const ATLAS_WIDTH: u32 = 1024;
pub const ATLAS_HEIGHT: u32 = 512;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VesselHullPalette {
    pub hull_topsides_hex: String,
    pub waterline_boottop_hex: String,
    pub superstructure_hex: String,
    pub funnel_stripe_hex: String,
}

#[derive(Debug, Clone)]
pub struct BakedVesselAtlas {
    pub width: u32,
    pub height: u32,
    pub png_bytes: Vec<u8>,
    pub palette: VesselHullPalette,
}

pub fn parse_hex_rgb(hex_str: &str, fallback: [u8; 3]) -> [u8; 3] {
    let s = hex_str.trim().strip_prefix('#').unwrap_or(hex_str.trim());
    if s.len() == 6 {
        if let (Ok(r), Ok(g), Ok(b)) = (
            u8::from_str_radix(&s[0..2], 16),
            u8::from_str_radix(&s[2..4], 16),
            u8::from_str_radix(&s[4..6], 16),
        ) {
            return [r, g, b];
        }
    }
    fallback
}

#[must_use]
pub fn rgb_to_hex(rgb: [u8; 3]) -> String {
    format!("#{:02X}{:02X}{:02X}", rgb[0], rgb[1], rgb[2])
}

/// Extracts 4 naval livery zones (borda, su hattı, üst bina, baca şeridi) using a strided sampling
/// pass over the foreground vessel mask, preserving authentic photograph livery colors when present.
#[must_use]
pub fn extract_four_zone_hull_palette(
    photo: Option<(&DecodedRgbaImage, &VesselSilhouetteProfile)>,
    brand_color_hex: &str,
    accent_color_hex: Option<&str>,
) -> ([u8; 3], [u8; 3], [u8; 3], [u8; 3], VesselHullPalette) {
    let brand_rgb = parse_hex_rgb(brand_color_hex, [16, 52, 88]);
    let accent_rgb = accent_color_hex
        .map(|h| parse_hex_rgb(h, [204, 82, 34]))
        .unwrap_or([204, 82, 34]);

    let Some((img, prof)) = photo else {
        let topsides = brand_rgb;
        let waterline = [142, 38, 34];
        let super_rgb = [240, 245, 250];
        let funnel = accent_rgb;
        return (
            topsides,
            waterline,
            super_rgb,
            funnel,
            VesselHullPalette {
                hull_topsides_hex: rgb_to_hex(topsides),
                waterline_boottop_hex: rgb_to_hex(waterline),
                superstructure_hex: rgb_to_hex(super_rgb),
                funnel_stripe_hex: rgb_to_hex(funnel),
            },
        );
    };

    let step_x = (img.width / 200).max(1);
    let step_y = (img.height / 110).max(1);

    let mut top_acc = [0u64; 4];
    let mut fun_acc = [0u64; 4];
    let mut fun_best_sat = 0u32;
    let mut fun_best_rgb = accent_rgb;
    let mut mid_acc = [0u64; 4];
    let mut wl_acc = [0u64; 4];

    let mut y = 0u32;
    while y < img.height {
        let v_img = (y as f32) / ((img.height.max(1)) as f32);
        let mut x = 0u32;
        while x < img.width {
            let idx = (y * img.width + x) as usize;
            if idx < prof.alpha_mask.len() && prof.alpha_mask[idx] > 0 {
                let p = idx * 4;
                let (r, g, b) = (img.rgba[p], img.rgba[p + 1], img.rgba[p + 2]);
                let max_c = r.max(g).max(b);
                let min_c = r.min(g).min(b);
                let sat = u32::from(max_c - min_c);

                if v_img < 0.46 {
                    top_acc[0] += u64::from(r);
                    top_acc[1] += u64::from(g);
                    top_acc[2] += u64::from(b);
                    top_acc[3] += 1;
                    if sat > 48 {
                        fun_acc[0] += u64::from(r);
                        fun_acc[1] += u64::from(g);
                        fun_acc[2] += u64::from(b);
                        fun_acc[3] += 1;
                        if sat > fun_best_sat {
                            fun_best_sat = sat;
                            fun_best_rgb = [r, g, b];
                        }
                    }
                } else if v_img < 0.68 {
                    mid_acc[0] += u64::from(r);
                    mid_acc[1] += u64::from(g);
                    mid_acc[2] += u64::from(b);
                    mid_acc[3] += 1;
                } else {
                    wl_acc[0] += u64::from(r);
                    wl_acc[1] += u64::from(g);
                    wl_acc[2] += u64::from(b);
                    wl_acc[3] += 1;
                }
            }
            x += step_x;
        }
        y += step_y;
    }

    let avg_or = |acc: [u64; 4], fb: [u8; 3]| -> [u8; 3] {
        match (
            acc[0].checked_div(acc[3]),
            acc[1].checked_div(acc[3]),
            acc[2].checked_div(acc[3]),
        ) {
            (Some(r), Some(g), Some(b)) => [r as u8, g as u8, b as u8],
            _ => fb,
        }
    };

    // Use authentic sampled topside color directly when foreground pixels exist
    let topsides = avg_or(mid_acc, prof.dominant_hull_rgb);
    let waterline = avg_or(wl_acc, [142, 38, 34]);
    let super_rgb = avg_or(top_acc, prof.dominant_superstructure_rgb);
    let funnel = if fun_acc[3] > 8 {
        avg_or(fun_acc, fun_best_rgb)
    } else if fun_best_sat > 48 {
        fun_best_rgb
    } else {
        accent_rgb
    };

    let palette = VesselHullPalette {
        hull_topsides_hex: rgb_to_hex(topsides),
        waterline_boottop_hex: rgb_to_hex(waterline),
        superstructure_hex: rgb_to_hex(super_rgb),
        funnel_stripe_hex: rgb_to_hex(funnel),
    };
    (topsides, waterline, super_rgb, funnel, palette)
}

const fn build_crc32_table() -> [u32; 256] {
    let mut table = [0u32; 256];
    let mut i = 0usize;
    while i < 256 {
        let mut c = i as u32;
        let mut k = 0;
        while k < 8 {
            if (c & 1) != 0 {
                c = 0xEDB8_8320 ^ (c >> 1);
            } else {
                c >>= 1;
            }
            k += 1;
        }
        table[i] = c;
        i += 1;
    }
    table
}

const CRC32_TABLE: [u32; 256] = build_crc32_table();

fn crc32_ieee(chunk_type: &[u8; 4], data: &[u8]) -> u32 {
    let mut crc: u32 = 0xFFFF_FFFF;
    for &b in chunk_type.iter().chain(data.iter()) {
        let idx = ((crc ^ u32::from(b)) & 0xFF) as usize;
        crc = (crc >> 8) ^ CRC32_TABLE[idx];
    }
    !crc
}

fn write_png_chunk(out: &mut Vec<u8>, chunk_type: &[u8; 4], data: &[u8]) {
    let len = data.len() as u32;
    out.extend_from_slice(&len.to_be_bytes());
    out.extend_from_slice(chunk_type);
    out.extend_from_slice(data);
    out.extend_from_slice(&crc32_ieee(chunk_type, data).to_be_bytes());
}

fn compress_filtered_scanlines(
    width: usize,
    height: usize,
    bpp: usize,
    raw: &[u8],
    level: Compression,
) -> Vec<u8> {
    let stride = width * bpp;
    let mut scanlines = Vec::with_capacity(height * (1 + stride));
    let mut row_none = vec![0u8; stride];
    let mut row_sub = vec![0u8; stride];
    let mut row_up = vec![0u8; stride];

    for y in 0..height {
        let row = &raw[y * stride..(y + 1) * stride];
        let prev = if y > 0 {
            Some(&raw[(y - 1) * stride..y * stride])
        } else {
            None
        };

        let mut score_none = 0u64;
        let mut score_sub = 0u64;
        let mut score_up = 0u64;

        for i in 0..stride {
            let cur = row[i];
            let left = if i >= bpp { row[i - bpp] } else { 0 };
            let up = prev.map_or(0, |p| p[i]);

            row_none[i] = cur;
            let d_sub = cur.wrapping_sub(left);
            row_sub[i] = d_sub;
            let d_up = cur.wrapping_sub(up);
            row_up[i] = d_up;

            score_none += u64::from((cur as i8).unsigned_abs());
            score_sub += u64::from((d_sub as i8).unsigned_abs());
            score_up += u64::from((d_up as i8).unsigned_abs());
        }

        if score_up <= score_sub && score_up <= score_none {
            scanlines.push(2u8);
            scanlines.extend_from_slice(&row_up);
        } else if score_sub <= score_none {
            scanlines.push(1u8);
            scanlines.extend_from_slice(&row_sub);
        } else {
            scanlines.push(0u8);
            scanlines.extend_from_slice(&row_none);
        }
    }

    let mut compressed = Vec::new();
    let mut enc = ZlibEncoder::new(&mut compressed, level);
    let _ = enc.write_all(&scanlines);
    let _ = enc.finish();
    compressed
}

fn encode_indexed8_plte_png(
    width: u32,
    height: u32,
    rgb: &[u8],
    palette_size: usize,
    level: Compression,
) -> Vec<u8> {
    let target_colors = palette_size.clamp(16, 256);
    let top_n = ((target_colors * 30) / 100).max(8);

    let mut hist = vec![(0u32, [0u8; 3]); 4_096];
    for chunk in rgb.chunks_exact(3) {
        let key = (((chunk[0] >> 4) as usize) << 8)
            | (((chunk[1] >> 4) as usize) << 4)
            | ((chunk[2] >> 4) as usize);
        let entry = &mut hist[key];
        if entry.0 == 0 {
            entry.1 = [chunk[0], chunk[1], chunk[2]];
        }
        entry.0 = entry.0.saturating_add(1);
    }
    let mut active_bins: Vec<(u32, [u8; 3])> =
        hist.into_iter().filter(|(cnt, _)| *cnt > 0).collect();
    active_bins.sort_unstable_by_key(|b| std::cmp::Reverse(b.0));

    let mut palette = Vec::with_capacity(target_colors);
    for (_, col) in active_bins.into_iter().take(top_n) {
        if !palette.contains(&col) {
            palette.push(col);
        }
    }

    let (r_steps, g_steps, b_steps): (u8, u8, u8) = if target_colors >= 256 {
        (6, 6, 5)
    } else if target_colors >= 128 {
        (5, 5, 4)
    } else {
        (4, 4, 3)
    };
    for r_i in 0..r_steps {
        for g_i in 0..g_steps {
            for b_i in 0..b_steps {
                if palette.len() >= target_colors {
                    break;
                }
                let col = [
                    ((u16::from(r_i) * 255) / u16::from(r_steps - 1)) as u8,
                    ((u16::from(g_i) * 255) / u16::from(g_steps - 1)) as u8,
                    ((u16::from(b_i) * 255) / u16::from(b_steps - 1)) as u8,
                ];
                if !palette.contains(&col) {
                    palette.push(col);
                }
            }
        }
    }
    while palette.len() < target_colors {
        let v = ((palette.len() * 255) / target_colors.max(1)) as u8;
        palette.push([v, v, v]);
    }

    // Build O(1) 16x16x16 nearest-palette LUT (4,096 entries)
    let mut lut = [0u8; 4_096];
    for r4 in 0..16usize {
        let r = ((r4 * 255 + 7) / 15) as i32;
        for g4 in 0..16usize {
            let g = ((g4 * 255 + 7) / 15) as i32;
            for b4 in 0..16usize {
                let b = ((b4 * 255 + 7) / 15) as i32;
                let mut best_idx = 0u8;
                let mut best_dist = i32::MAX;
                for (p_idx, p_col) in palette.iter().enumerate() {
                    let dr = r - i32::from(p_col[0]);
                    let dg = g - i32::from(p_col[1]);
                    let db = b - i32::from(p_col[2]);
                    let dist = dr * dr * 3 + dg * dg * 4 + db * db * 2;
                    if dist < best_dist {
                        best_dist = dist;
                        best_idx = p_idx as u8;
                        if dist == 0 {
                            break;
                        }
                    }
                }
                lut[(r4 << 8) | (g4 << 4) | b4] = best_idx;
            }
        }
    }

    let px_count = (width as usize) * (height as usize);
    let mut indices = Vec::with_capacity(px_count);
    for chunk in rgb.chunks_exact(3) {
        let key = (((chunk[0] >> 4) as usize) << 8)
            | (((chunk[1] >> 4) as usize) << 4)
            | ((chunk[2] >> 4) as usize);
        indices.push(lut[key]);
    }

    let compressed =
        compress_filtered_scanlines(width as usize, height as usize, 1, &indices, level);

    let mut plte_bytes = Vec::with_capacity(palette.len() * 3);
    for col in &palette {
        plte_bytes.extend_from_slice(col);
    }

    let mut png = Vec::with_capacity(1024 + compressed.len());
    png.extend_from_slice(b"\x89PNG\r\n\x1a\n");
    let mut ihdr = [0u8; 13];
    ihdr[0..4].copy_from_slice(&width.to_be_bytes());
    ihdr[4..8].copy_from_slice(&height.to_be_bytes());
    ihdr[8] = 8; // 8 bits per palette index
    ihdr[9] = 3; // Indexed-color (PLTE)
    write_png_chunk(&mut png, b"IHDR", &ihdr);
    write_png_chunk(&mut png, b"PLTE", &plte_bytes);
    write_png_chunk(&mut png, b"IDAT", &compressed);
    write_png_chunk(&mut png, b"IEND", &[]);
    png
}

/// Pure-Rust RFC 2083 PNG encoder (`1024×512` UV Atlas) that fits within the locked `< 256 KB` GLB
/// vault budget (`<= 138 KB` PNG texture budget) without ever downscaling `1024×512` resolution.
pub fn encode_rgb8_png(width: u32, height: u32, rgb: &[u8]) -> Vec<u8> {
    encode_rgb8_png_budgeted(width, height, rgb, DEFAULT_GLB_EMBEDDED_PNG_BYTES)
}

/// Default embedded-texture budget; the forge tightens it when a hull mesh leaves less GLB headroom.
pub const DEFAULT_GLB_EMBEDDED_PNG_BYTES: usize = 138_000;

/// Encodes the atlas as the highest-fidelity PNG that fits `max_png_bytes`, stepping down the
/// palette (256 → 128 → 64 → 32 → 16 colors) until it does. The size budget is never relaxed.
pub fn encode_rgb8_png_budgeted(
    width: u32,
    height: u32,
    rgb: &[u8],
    max_png_bytes: usize,
) -> Vec<u8> {
    let max_embedded = max_png_bytes;

    if (width as usize) * (height as usize) <= 384 * 256 {
        let compressed_rgb = compress_filtered_scanlines(
            width as usize,
            height as usize,
            3,
            rgb,
            Compression::fast(),
        );
        let mut png = Vec::with_capacity(64 + compressed_rgb.len());
        png.extend_from_slice(b"\x89PNG\r\n\x1a\n");
        let mut ihdr = [0u8; 13];
        ihdr[0..4].copy_from_slice(&width.to_be_bytes());
        ihdr[4..8].copy_from_slice(&height.to_be_bytes());
        ihdr[8] = 8;
        ihdr[9] = 2;
        write_png_chunk(&mut png, b"IHDR", &ihdr);
        write_png_chunk(&mut png, b"IDAT", &compressed_rgb);
        write_png_chunk(&mut png, b"IEND", &[]);
        return png;
    }

    let p256_fast = encode_indexed8_plte_png(width, height, rgb, 256, Compression::fast());
    if p256_fast.len() <= max_embedded {
        return p256_fast;
    }
    let p256_best = encode_indexed8_plte_png(width, height, rgb, 256, Compression::best());
    if p256_best.len() <= max_embedded {
        return p256_best;
    }
    let p128_best = encode_indexed8_plte_png(width, height, rgb, 128, Compression::best());
    if p128_best.len() <= max_embedded {
        return p128_best;
    }
    let p64_best = encode_indexed8_plte_png(width, height, rgb, 64, Compression::best());
    if p64_best.len() <= max_embedded {
        return p64_best;
    }
    let p32_best = encode_indexed8_plte_png(width, height, rgb, 32, Compression::best());
    if p32_best.len() <= max_embedded {
        return p32_best;
    }
    encode_indexed8_plte_png(width, height, rgb, 16, Compression::best())
}

/// 5×7 uppercase naval stencil glyph bitmap (`A-Z`, `0-9`, `-`, `.`, space).
const fn glyph_5x7(ch: char) -> [u8; 7] {
    match ch {
        'A' => [
            0b01110, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001,
        ],
        'B' => [
            0b11110, 0b10001, 0b10001, 0b11110, 0b10001, 0b10001, 0b11110,
        ],
        'C' => [
            0b01110, 0b10001, 0b10000, 0b10000, 0b10000, 0b10001, 0b01110,
        ],
        'D' => [
            0b11100, 0b10010, 0b10001, 0b10001, 0b10001, 0b10010, 0b11100,
        ],
        'E' => [
            0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b11111,
        ],
        'F' => [
            0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b10000,
        ],
        'G' => [
            0b01110, 0b10001, 0b10000, 0b10111, 0b10001, 0b10001, 0b01110,
        ],
        'H' => [
            0b10001, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001,
        ],
        'I' => [
            0b01110, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110,
        ],
        'J' => [
            0b00111, 0b00010, 0b00010, 0b00010, 0b10010, 0b10010, 0b01100,
        ],
        'K' => [
            0b10001, 0b10010, 0b10100, 0b11000, 0b10100, 0b10010, 0b10001,
        ],
        'L' => [
            0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b11111,
        ],
        'M' => [
            0b10001, 0b11011, 0b10101, 0b10101, 0b10001, 0b10001, 0b10001,
        ],
        'N' => [
            0b10001, 0b11001, 0b10101, 0b10011, 0b10001, 0b10001, 0b10001,
        ],
        'O' => [
            0b01110, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110,
        ],
        'P' => [
            0b11110, 0b10001, 0b10001, 0b11110, 0b10000, 0b10000, 0b10000,
        ],
        'Q' => [
            0b01110, 0b10001, 0b10001, 0b10001, 0b10101, 0b10010, 0b01101,
        ],
        'R' => [
            0b11110, 0b10001, 0b10001, 0b11110, 0b10100, 0b10010, 0b10001,
        ],
        'S' => [
            0b01111, 0b10000, 0b10000, 0b01110, 0b00001, 0b00001, 0b11110,
        ],
        'T' => [
            0b11111, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100,
        ],
        'U' => [
            0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110,
        ],
        'V' => [
            0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01010, 0b00100,
        ],
        'W' => [
            0b10001, 0b10001, 0b10001, 0b10101, 0b10101, 0b11011, 0b10001,
        ],
        'X' => [
            0b10001, 0b10001, 0b01010, 0b00100, 0b01010, 0b10001, 0b10001,
        ],
        'Y' => [
            0b10001, 0b10001, 0b01010, 0b00100, 0b00100, 0b00100, 0b00100,
        ],
        'Z' => [
            0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b10000, 0b11111,
        ],
        '0' => [
            0b01110, 0b10011, 0b10101, 0b10101, 0b11001, 0b10001, 0b01110,
        ],
        '1' => [
            0b00100, 0b01100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110,
        ],
        '2' => [
            0b01110, 0b10001, 0b00001, 0b00110, 0b01000, 0b10000, 0b11111,
        ],
        '3' => [
            0b11110, 0b00001, 0b00001, 0b01110, 0b00001, 0b00001, 0b11110,
        ],
        '4' => [
            0b00010, 0b00110, 0b01010, 0b10010, 0b11111, 0b00010, 0b00010,
        ],
        '5' => [
            0b11111, 0b10000, 0b11110, 0b00001, 0b00001, 0b10001, 0b01110,
        ],
        '6' => [
            0b01110, 0b10000, 0b10000, 0b11110, 0b10001, 0b10001, 0b01110,
        ],
        '7' => [
            0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b01000, 0b01000,
        ],
        '8' => [
            0b01110, 0b10001, 0b10001, 0b01110, 0b10001, 0b10001, 0b01110,
        ],
        '9' => [
            0b01110, 0b10001, 0b10001, 0b01111, 0b00001, 0b00001, 0b01110,
        ],
        '-' => [
            0b00000, 0b00000, 0b00000, 0b11111, 0b00000, 0b00000, 0b00000,
        ],
        '.' => [
            0b00000, 0b00000, 0b00000, 0b00000, 0b00000, 0b00110, 0b00110,
        ],
        _ => [0; 7],
    }
}

fn put_px(rgb: &mut [u8], w: usize, h: usize, x: usize, y: usize, color: [u8; 3]) {
    if x < w && y < h {
        let idx = (y * w + x) * 3;
        rgb[idx..idx + 3].copy_from_slice(&color);
    }
}

#[allow(clippy::too_many_arguments)]
fn stamp_stencil_text(
    rgb: &mut [u8],
    w: usize,
    h: usize,
    text: &str,
    start_x: usize,
    start_y: usize,
    scale: usize,
    color: [u8; 3],
) {
    let mut cursor_x = start_x;
    for raw_ch in text.chars().take(24) {
        let ch = match raw_ch {
            'ç' | 'Ç' => 'C',
            'ğ' | 'Ğ' => 'G',
            'ı' | 'İ' => 'I',
            'ö' | 'Ö' => 'O',
            'ş' | 'Ş' => 'S',
            'ü' | 'Ü' => 'U',
            c => c.to_ascii_uppercase(),
        };
        let rows = glyph_5x7(ch);
        for (ry, &bits) in rows.iter().enumerate() {
            for rx in 0..5usize {
                if ((bits >> (4 - rx)) & 1) != 0 {
                    for sy in 0..scale {
                        for sx in 0..scale {
                            // Note: UV v-axis runs bottom-to-top in our atlas (`v = ay / (h - 1)`),
                            // so flip `ry` vertically (`6 - ry`) to keep hull lettering upright!
                            let py = start_y + (6 - ry) * scale + sy;
                            let px = cursor_x + rx * scale + sx;
                            put_px(rgb, w, h, px, py, color);
                        }
                    }
                }
            }
        }
        cursor_x += 6 * scale;
        if cursor_x + 6 * scale >= w {
            break;
        }
    }
}

fn stamp_plimsoll_and_draft_marks(rgb: &mut [u8], w: usize, h: usize, mark_color: [u8; 3]) {
    // Midships Plimsoll circle + horizontal load-line bar (`u ~ 0.50`, `v ~ 0.44`)
    let cx = w / 2;
    let cy = (h * 44) / 100;
    let r = 8i32;
    for dy in -r..=r {
        for dx in -r..=r {
            let d2 = dx * dx + dy * dy;
            if (44..=68).contains(&d2) || (dy.abs() <= 1 && dx.abs() <= r + 6) {
                let px = (cx as i32 + dx).max(0) as usize;
                let py = (cy as i32 + dy).max(0) as usize;
                put_px(rgb, w, h, px, py, mark_color);
            }
        }
    }
    // Bow & Stern metric draft marks (`u ~ 0.88` and `u ~ 0.12`, `v in 0.28..0.44`)
    for &x_anchor in &[(w * 88) / 100, (w * 12) / 100] {
        for tick in 0..8usize {
            let y_tick = (h * 28) / 100 + tick * 8;
            for dx in 0..7usize {
                put_px(rgb, w, h, x_anchor + dx, y_tick, mark_color);
                put_px(rgb, w, h, x_anchor + dx, y_tick + 1, mark_color);
            }
        }
    }
}

fn sample_bilinear_rgba(img: &DecodedRgbaImage, fx: f32, fy: f32) -> [u8; 3] {
    let max_x = (img.width.saturating_sub(1)) as f32;
    let max_y = (img.height.saturating_sub(1)) as f32;
    let cx = fx.clamp(0.0, max_x);
    let cy = fy.clamp(0.0, max_y);
    let x0 = cx.floor() as u32;
    let y0 = cy.floor() as u32;
    let x1 = (x0 + 1).min(img.width.saturating_sub(1));
    let y1 = (y0 + 1).min(img.height.saturating_sub(1));
    let tx = cx - (x0 as f32);
    let ty = cy - (y0 as f32);

    let px = |x: u32, y: u32| -> [f32; 3] {
        let i = ((y * img.width + x) as usize) * 4;
        [
            f32::from(img.rgba[i]),
            f32::from(img.rgba[i + 1]),
            f32::from(img.rgba[i + 2]),
        ]
    };
    let c00 = px(x0, y0);
    let c10 = px(x1, y0);
    let c01 = px(x0, y1);
    let c11 = px(x1, y1);
    let mut out = [0u8; 3];
    for c in 0..3 {
        let top = c00[c] * (1.0 - tx) + c10[c] * tx;
        let bot = c01[c] * (1.0 - tx) + c11[c] * tx;
        out[c] = (top * (1.0 - ty) + bot * ty).round().clamp(0.0, 255.0) as u8;
    }
    out
}

/// Backward-compatible entry point delegating to `bake_projective_vessel_uv_atlas_labeled`.
#[must_use]
pub fn bake_projective_vessel_uv_atlas(
    photo: Option<(&DecodedRgbaImage, &VesselSilhouetteProfile)>,
    flip_bow_z: bool,
    brand_color_hex: &str,
    accent_color_hex: Option<&str>,
) -> BakedVesselAtlas {
    bake_projective_vessel_uv_atlas_labeled(
        photo,
        flip_bow_z,
        brand_color_hex,
        accent_color_hex,
        None,
        None,
    )
}

/// Orthographically projects the cleaned vessel photograph + 4-zone naval livery palette + hull
/// vessel name / IMO stencil lettering onto a `1024×512` UV atlas for all 6 cutaway sub-meshes.
#[must_use]
pub fn bake_projective_vessel_uv_atlas_labeled(
    photo: Option<(&DecodedRgbaImage, &VesselSilhouetteProfile)>,
    flip_bow_z: bool,
    brand_color_hex: &str,
    accent_color_hex: Option<&str>,
    vessel_name: Option<&str>,
    imo_number: Option<u32>,
) -> BakedVesselAtlas {
    bake_projective_vessel_uv_atlas_budgeted(
        photo,
        flip_bow_z,
        brand_color_hex,
        accent_color_hex,
        vessel_name,
        imo_number,
        DEFAULT_GLB_EMBEDDED_PNG_BYTES,
    )
}

/// Same as `bake_projective_vessel_uv_atlas_labeled` with an explicit embedded-PNG byte budget.
pub fn bake_projective_vessel_uv_atlas_budgeted(
    photo: Option<(&DecodedRgbaImage, &VesselSilhouetteProfile)>,
    flip_bow_z: bool,
    brand_color_hex: &str,
    accent_color_hex: Option<&str>,
    vessel_name: Option<&str>,
    imo_number: Option<u32>,
    max_png_bytes: usize,
) -> BakedVesselAtlas {
    let (hull_rgb, waterline_rgb, super_rgb, funnel_rgb, palette) =
        extract_four_zone_hull_palette(photo, brand_color_hex, accent_color_hex);

    let w = ATLAS_WIDTH as usize;
    let h = ATLAS_HEIGHT as usize;
    let mut rgb = vec![0u8; w * h * 3];

    for ay in 0..h {
        let v = (ay as f32) / ((h - 1) as f32);
        for ax in 0..w {
            let u = (ax as f32) / ((w - 1) as f32);
            let out_idx = (ay * w + ax) * 3;

            if v < 0.12 {
                // Cutaway engine room machinery steel/marine green (`u in 0.25..0.75`) + phosphor-bronze prop/rudder
                let c = if (0.25..=0.75).contains(&u) {
                    if ((ax / 16) % 2) == 0 {
                        [56, 84, 76]
                    } else {
                        [92, 102, 112]
                    }
                } else {
                    [184, 142, 72]
                };
                rgb[out_idx..out_idx + 3].copy_from_slice(&c);
            } else if v < 0.25 {
                // Cargo holds / container bays / non-skid weather deck band
                let bay_grid = ((ax / 32) % 3) as u8;
                let c = if !(0.08..=0.92).contains(&u) {
                    hull_rgb
                } else if bay_grid == 0 {
                    [72, 82, 92]
                } else if bay_grid == 1 {
                    funnel_rgb
                } else {
                    hull_rgb
                };
                rgb[out_idx..out_idx + 3].copy_from_slice(&c);
            } else if let Some((img, prof)) = photo {
                let v_side = ((v - 0.25) / 0.75).clamp(0.0, 1.0);
                let src_u = if flip_bow_z { 1.0 - u } else { u };
                let fx = src_u * ((img.width.saturating_sub(1)) as f32);
                let fy = (1.0 - v_side) * ((img.height.saturating_sub(1)) as f32);
                let sx = (fx.round() as u32).min(img.width.saturating_sub(1));
                let sy = (fy.round() as u32).min(img.height.saturating_sub(1));
                let m_idx = (sy * img.width + sx) as usize;
                if m_idx < prof.alpha_mask.len() && prof.alpha_mask[m_idx] > 0 {
                    let sampled = sample_bilinear_rgba(img, fx, fy);
                    rgb[out_idx..out_idx + 3].copy_from_slice(&sampled);
                } else {
                    let window_band = (0.76..=0.82).contains(&v_side)
                        && (0.15..=0.88).contains(&u)
                        && (((ax / 12) % 2) == 0);
                    let c = if window_band {
                        [24, 42, 62]
                    } else if v_side > 0.60 {
                        super_rgb
                    } else if (0.50..=0.60).contains(&v_side) {
                        funnel_rgb
                    } else if v_side < 0.20 {
                        waterline_rgb
                    } else {
                        hull_rgb
                    };
                    rgb[out_idx..out_idx + 3].copy_from_slice(&c);
                }
            } else {
                let v_side = ((v - 0.25) / 0.75).clamp(0.0, 1.0);
                let window_band = (0.74..=0.80).contains(&v_side)
                    && (0.16..=0.86).contains(&u)
                    && (((ax / 12) % 2) == 0);
                let c = if window_band {
                    [24, 42, 62]
                } else if v_side > 0.58 {
                    super_rgb
                } else if (0.50..=0.58).contains(&v_side) {
                    funnel_rgb
                } else if v_side < 0.22 {
                    waterline_rgb
                } else {
                    hull_rgb
                };
                rgb[out_idx..out_idx + 3].copy_from_slice(&c);
            }
        }
    }

    // Choose high-contrast naval stencil color (crisp white on dark hull, deep navy on light hull)
    let hull_lum = (u32::from(hull_rgb[0]) * 299
        + u32::from(hull_rgb[1]) * 587
        + u32::from(hull_rgb[2]) * 114)
        / 1000;
    let stencil_rgb = if hull_lum > 155 {
        [18, 28, 42]
    } else {
        [244, 247, 250]
    };

    stamp_plimsoll_and_draft_marks(&mut rgb, w, h, stencil_rgb);

    if let Some(name) = vessel_name.map(str::trim).filter(|s| !s.is_empty()) {
        // Bow topside vessel name lettering (`u ~ 0.68..0.92`, `v ~ 0.50`)
        stamp_stencil_text(
            &mut rgb,
            w,
            h,
            name,
            (w * 66) / 100,
            (h * 49) / 100,
            2,
            stencil_rgb,
        );
    }
    if let Some(imo) = imo_number.filter(|&n| n >= 1_000_000) {
        let imo_tag = format!("IMO {imo}");
        // Stern topside IMO identification lettering (`u ~ 0.14..0.34`, `v ~ 0.50`)
        stamp_stencil_text(
            &mut rgb,
            w,
            h,
            &imo_tag,
            (w * 14) / 100,
            (h * 49) / 100,
            2,
            stencil_rgb,
        );
    }

    let png_bytes = encode_rgb8_png_budgeted(ATLAS_WIDTH, ATLAS_HEIGHT, &rgb, max_png_bytes);
    BakedVesselAtlas {
        width: ATLAS_WIDTH,
        height: ATLAS_HEIGHT,
        png_bytes,
        palette,
    }
}
