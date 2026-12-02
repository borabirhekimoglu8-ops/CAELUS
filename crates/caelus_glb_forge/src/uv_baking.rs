//! Stage 3: Projective Orthographic UV Texture Baking & Pure-Rust RFC 2083 PNG Encoder.
//!
//! - Upper UV island (`v in [0.25, 1.0]`): Orthographic side-profile projection of the cleaned
//!   vessel photograph (real livery, window rows, superstructure, hull boot-top stripe).
//! - Lower UV island (`v in [0.0, 0.25]`): Sampled dominant hull/deck colors + Company Profile
//!   `brand_color_hex` & `accent_color_hex` tokens so horizontal deck surfaces have zero stretching.

use crate::silhouette_matting::{DecodedRgbaImage, VesselSilhouetteProfile};
use flate2::write::ZlibEncoder;
use flate2::Compression;
use std::io::Write;

pub const ATLAS_WIDTH: u32 = 192;
pub const ATLAS_HEIGHT: u32 = 96;

#[derive(Debug, Clone)]
pub struct BakedVesselAtlas {
    pub width: u32,
    pub height: u32,
    pub png_bytes: Vec<u8>,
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

fn crc32_ieee(chunk_type: &[u8; 4], data: &[u8]) -> u32 {
    let mut crc: u32 = 0xFFFF_FFFF;
    for &b in chunk_type.iter().chain(data.iter()) {
        crc ^= u32::from(b);
        for _ in 0..8 {
            if (crc & 1) != 0 {
                crc = (crc >> 1) ^ 0xEDB8_8320;
            } else {
                crc >>= 1;
            }
        }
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

/// Pure-Rust RFC 2083 PNG encoder (`RGB8`, Zlib level-9 compression) producing compact `< 25 KB` textures.
pub fn encode_rgb8_png(width: u32, height: u32, rgb: &[u8]) -> Vec<u8> {
    let stride = (width as usize) * 3;
    let mut raw_scanlines = Vec::with_capacity((height as usize) * (1 + stride));
    for y in 0..(height as usize) {
        // Filter 1 (Sub) compresses horizontal ship livery stripes & decks tightly
        raw_scanlines.push(1u8);
        let row = &rgb[y * stride..(y + 1) * stride];
        for i in 0..stride {
            let left = if i >= 3 { row[i - 3] } else { 0 };
            raw_scanlines.push(row[i].wrapping_sub(left));
        }
    }

    let mut compressed = Vec::new();
    let mut enc = ZlibEncoder::new(&mut compressed, Compression::best());
    let _ = enc.write_all(&raw_scanlines);
    let _ = enc.finish();

    let mut png = Vec::with_capacity(64 + compressed.len());
    png.extend_from_slice(b"\x89PNG\r\n\x1a\n");

    let mut ihdr = [0u8; 13];
    ihdr[0..4].copy_from_slice(&width.to_be_bytes());
    ihdr[4..8].copy_from_slice(&height.to_be_bytes());
    ihdr[8] = 8; // 8-bit
    ihdr[9] = 2; // RGB truecolor
    write_png_chunk(&mut png, b"IHDR", &ihdr);
    write_png_chunk(&mut png, b"IDAT", &compressed);
    write_png_chunk(&mut png, b"IEND", &[]);
    png
}

/// Orthographically projects the cleaned vessel photograph onto side UV islands (`v in [0.25, 1.0]`)
/// and fills horizontal deck/bottom islands (`v in [0.0, 0.25]`) using Company Profile brand colors.
#[must_use]
pub fn bake_projective_vessel_uv_atlas(
    photo: Option<(&DecodedRgbaImage, &VesselSilhouetteProfile)>,
    flip_bow_z: bool,
    brand_color_hex: &str,
    accent_color_hex: Option<&str>,
) -> BakedVesselAtlas {
    let brand_rgb = parse_hex_rgb(brand_color_hex, [12, 58, 108]);
    let accent_rgb = accent_color_hex
        .map(|h| parse_hex_rgb(h, [229, 142, 38]))
        .unwrap_or([229, 142, 38]);

    let (hull_rgb, super_rgb) = match photo {
        Some((_, prof)) => (
            [
                ((u16::from(prof.dominant_hull_rgb[0]) + u16::from(brand_rgb[0])) / 2) as u8,
                ((u16::from(prof.dominant_hull_rgb[1]) + u16::from(brand_rgb[1])) / 2) as u8,
                ((u16::from(prof.dominant_hull_rgb[2]) + u16::from(brand_rgb[2])) / 2) as u8,
            ],
            prof.dominant_superstructure_rgb,
        ),
        None => (brand_rgb, [242, 246, 250]),
    };

    let w = ATLAS_WIDTH as usize;
    let h = ATLAS_HEIGHT as usize;
    let mut rgb = vec![0u8; w * h * 3];

    for ay in 0..h {
        // glTF V=0 is image top in buffer convention (`v = ay / (h - 1)` when UV matches image row)
        let v = (ay as f32) / ((h - 1) as f32);
        for ax in 0..w {
            let u = (ax as f32) / ((w - 1) as f32);
            let out_idx = (ay * w + ax) * 3;

            if v < 0.12 {
                // Anti-fouling underwater hull bottom band
                rgb[out_idx] = 138;
                rgb[out_idx + 1] = 38;
                rgb[out_idx + 2] = 34;
            } else if v < 0.25 {
                // Non-skid horizontal weather deck + brand gunwale trim (zero stretching)
                let edge_trim = !(0.08..=0.92).contains(&u);
                let c = if edge_trim { brand_rgb } else { [68, 78, 88] };
                rgb[out_idx] = c[0];
                rgb[out_idx + 1] = c[1];
                rgb[out_idx + 2] = c[2];
            } else if let Some((img, prof)) = photo {
                // Orthographic side-profile photo projection onto hull & superstructure island
                let v_side = ((v - 0.25) / 0.75).clamp(0.0, 1.0);
                let src_u = if flip_bow_z { 1.0 - u } else { u };
                let sx = ((src_u * ((img.width - 1) as f32)).round() as u32).min(img.width - 1);
                // v_side=1.0 is mast top (image y near top), v_side=0.0 is keel (image y near bottom)
                let sy = (((1.0 - v_side) * ((img.height - 1) as f32)).round() as u32)
                    .min(img.height - 1);
                let m_idx = (sy * img.width + sx) as usize;
                let px_idx = m_idx * 4;
                if prof.alpha_mask[m_idx] > 0 {
                    rgb[out_idx] = img.rgba[px_idx];
                    rgb[out_idx + 1] = img.rgba[px_idx + 1];
                    rgb[out_idx + 2] = img.rgba[px_idx + 2];
                } else {
                    // Clean livery fill outside tight alpha contour so UV seam padding never bleeds sky
                    let c = if v_side > 0.56 {
                        super_rgb
                    } else if (0.50..=0.56).contains(&v_side) {
                        accent_rgb
                    } else {
                        hull_rgb
                    };
                    rgb[out_idx] = c[0];
                    rgb[out_idx + 1] = c[1];
                    rgb[out_idx + 2] = c[2];
                }
            } else {
                // Parametric clean naval livery with boot-top stripe, accent ribbon & bridge windows
                let v_side = ((v - 0.25) / 0.75).clamp(0.0, 1.0);
                let window_band = (0.68..=0.75).contains(&v_side)
                    && (0.20..=0.80).contains(&u)
                    && (((ax / 4) % 2) == 0);
                let c = if window_band {
                    [28, 44, 64]
                } else if v_side > 0.56 {
                    super_rgb
                } else if (0.51..=0.56).contains(&v_side) {
                    accent_rgb
                } else if v_side < 0.22 {
                    [138, 38, 34]
                } else {
                    hull_rgb
                };
                rgb[out_idx] = c[0];
                rgb[out_idx + 1] = c[1];
                rgb[out_idx + 2] = c[2];
            }
        }
    }

    let png_bytes = encode_rgb8_png(ATLAS_WIDTH, ATLAS_HEIGHT, &rgb);
    BakedVesselAtlas {
        width: ATLAS_WIDTH,
        height: ATLAS_HEIGHT,
        png_bytes,
    }
}
