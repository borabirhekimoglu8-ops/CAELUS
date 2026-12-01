//! Selective non-mmap `cosmic-text 0.19` typography renderer + 6x10 embedded bitmap fallback.
//! Reads at most 2 TTF files (`std::fs::read`) so system-wide `fontdb` scans / mmaps NEVER occur,
//! keeping idle RAM strictly `< 45 MiB` while rendering sharp ASCII, Turkish, Greek & Cyrillic text.

use crate::theme::RgbaColor;
use cosmic_text::{
    Attrs, Buffer, Family, FontSystem, Metrics, Shaping, SwashCache, SwashContent, Weight, Wrap,
};
use std::sync::{Mutex, OnceLock};
use tiny_skia::PixmapMut;

pub const GLYPH_W: u32 = 6;
pub const GLYPH_H: u32 = 10;
pub const GLYPH_ADVANCE: u32 = 7;
pub const LINE_HEIGHT: u32 = 14;

struct CosmicEngine {
    font_system: FontSystem,
    swash: SwashCache,
    buffer: Buffer,
    face_count: usize,
}

static COSMIC_ENGINE: OnceLock<Mutex<CosmicEngine>> = OnceLock::new();

fn cosmic_engine() -> &'static Mutex<CosmicEngine> {
    COSMIC_ENGINE.get_or_init(|| {
        let mut db = cosmic_text::fontdb::Database::new();
        let prop_candidates = [
            "design-canon/fonts/Geist-Regular.ttf",
            "fonts/Geist-Regular.ttf",
            "C:/Windows/Fonts/segoeui.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        ];
        for path in prop_candidates {
            if let Ok(bytes) = std::fs::read(path) {
                db.load_font_data(bytes);
                break;
            }
        }
        let mono_candidates = [
            "design-canon/fonts/IoskeleyMono-Regular.ttf",
            "fonts/IoskeleyMono-Regular.ttf",
            "C:/Windows/Fonts/consola.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
        ];
        for path in mono_candidates {
            if let Ok(bytes) = std::fs::read(path) {
                db.load_font_data(bytes);
                break;
            }
        }
        db.set_sans_serif_family("Segoe UI");
        db.set_monospace_family("Consolas");
        let face_count = db.len();
        let font_system = FontSystem::new_with_locale_and_db("en-US".to_string(), db);
        let swash = SwashCache::new();
        let buffer = Buffer::new_empty(Metrics::new(11.5, LINE_HEIGHT as f32));
        Mutex::new(CosmicEngine {
            font_system,
            swash,
            buffer,
            face_count,
        })
    })
}

/// Number of selectively loaded font faces (`<= 2`, zero system font mmap).
#[must_use]
#[cfg(test)]
pub fn loaded_font_face_count() -> usize {
    cosmic_engine().lock().map_or(0, |e| e.face_count)
}

/// Draws crisp text directly into `pixmap` clipped to canvas bounds.
/// Uses selective `cosmic-text 0.19` shaping with integer-Y baseline snapping when TTF faces are
/// loaded, and falls back to the embedded `6x10` bitmap table otherwise.
pub fn draw_text(
    pixmap: &mut PixmapMut<'_>,
    x: i32,
    y: i32,
    text: &str,
    scale: u32,
    color: RgbaColor,
    bold: bool,
) {
    if text.is_empty() || color.a == 0 {
        return;
    }
    let s = scale.max(1) as f32;
    if let Ok(mut engine) = cosmic_engine().lock() {
        if engine.face_count > 0 {
            let CosmicEngine {
                font_system,
                swash,
                buffer,
                ..
            } = &mut *engine;
            if swash.image_cache.len() > 1024 {
                swash.image_cache.clear();
            }
            let font_size = 11.5 * s;
            let line_height = (LINE_HEIGHT as f32) * s;
            buffer.set_metrics(Metrics::new(font_size, line_height));
            buffer.set_wrap(Wrap::None);
            buffer.set_size(Some(4096.0), None);
            let attrs = Attrs::new().family(Family::SansSerif).weight(if bold {
                Weight::BOLD
            } else {
                Weight::NORMAL
            });
            buffer.set_text(text, &attrs, Shaping::Advanced, None);
            buffer.shape_until_scroll(font_system, false);

            let pw = pixmap.width() as i32;
            let ph = pixmap.height() as i32;
            let data = pixmap.data_mut();
            let mut drew_any = false;

            for run in buffer.layout_runs() {
                let baseline_y = y + run.line_y.round() as i32;
                for glyph in run.glyphs {
                    let phys = glyph.physical((x as f32, baseline_y as f32), 1.0);
                    let Some(image) = swash.get_image(font_system, phys.cache_key).as_ref() else {
                        continue;
                    };
                    drew_any = true;
                    let gx0 = phys.x + image.placement.left;
                    let gy0 = phys.y - image.placement.top;
                    let iw = image.placement.width as i32;
                    let ih = image.placement.height as i32;
                    match image.content {
                        SwashContent::Mask => {
                            let mut idx_px = 0usize;
                            for oy in 0..ih {
                                let dy = gy0 + oy;
                                if dy < 0 || dy >= ph {
                                    idx_px += iw as usize;
                                    continue;
                                }
                                for ox in 0..iw {
                                    let cov = image.data[idx_px];
                                    idx_px += 1;
                                    if cov == 0 {
                                        continue;
                                    }
                                    let dx = gx0 + ox;
                                    if dx < 0 || dx >= pw {
                                        continue;
                                    }
                                    let sa = ((color.a as u32 * cov as u32) + 127) / 255;
                                    if sa == 0 {
                                        continue;
                                    }
                                    let inv_a = 255 - sa;
                                    let p = ((dy as usize * pw as usize) + dx as usize) * 4;
                                    if sa >= 255 {
                                        data[p] = color.r;
                                        data[p + 1] = color.g;
                                        data[p + 2] = color.b;
                                        data[p + 3] = 255;
                                    } else {
                                        data[p] = ((color.r as u32 * sa + data[p] as u32 * inv_a)
                                            / 255)
                                            as u8;
                                        data[p + 1] = ((color.g as u32 * sa
                                            + data[p + 1] as u32 * inv_a)
                                            / 255)
                                            as u8;
                                        data[p + 2] = ((color.b as u32 * sa
                                            + data[p + 2] as u32 * inv_a)
                                            / 255)
                                            as u8;
                                        data[p + 3] = 255;
                                    }
                                }
                            }
                        }
                        SwashContent::Color => {
                            let mut idx_px = 0usize;
                            for oy in 0..ih {
                                let dy = gy0 + oy;
                                for ox in 0..iw {
                                    let dx = gx0 + ox;
                                    let a = image.data[idx_px + 3] as u32;
                                    if dy >= 0 && dy < ph && dx >= 0 && dx < pw && a > 0 {
                                        let inv = 255 - a;
                                        let p = ((dy as usize * pw as usize) + dx as usize) * 4;
                                        data[p] = ((image.data[idx_px] as u32 * a
                                            + data[p] as u32 * inv)
                                            / 255)
                                            as u8;
                                        data[p + 1] = ((image.data[idx_px + 1] as u32 * a
                                            + data[p + 1] as u32 * inv)
                                            / 255)
                                            as u8;
                                        data[p + 2] = ((image.data[idx_px + 2] as u32 * a
                                            + data[p + 2] as u32 * inv)
                                            / 255)
                                            as u8;
                                        data[p + 3] = 255;
                                    }
                                    idx_px += 4;
                                }
                            }
                        }
                        SwashContent::SubpixelMask => {}
                    }
                }
            }
            if drew_any || text.trim().is_empty() {
                return;
            }
        }
    }
    draw_bitmap_fallback_text(pixmap, x, y, text, scale, color, bold);
}

fn draw_bitmap_fallback_text(
    pixmap: &mut PixmapMut<'_>,
    x: i32,
    y: i32,
    text: &str,
    scale: u32,
    color: RgbaColor,
    bold: bool,
) {
    let s = scale.max(1) as i32;
    let pw = pixmap.width() as i32;
    let ph = pixmap.height() as i32;
    let data = pixmap.data_mut();
    let adv = (GLYPH_ADVANCE as i32) * s;
    let lh = (LINE_HEIGHT as i32) * s;

    let mut cx = x;
    let mut cy = y;

    for ch in text.chars() {
        if ch == '\n' {
            cx = x;
            cy += lh;
            continue;
        }
        let mut buf = [0u8; 4];
        let mapped = map_char_slice(ch, &mut buf);
        for &mch in mapped {
            if cx + (GLYPH_W as i32) * s >= 0
                && cx < pw
                && cy + (GLYPH_H as i32) * s >= 0
                && cy < ph
            {
                let rows = glyph_rows(mch);
                blit_glyph(data, pw, ph, cx, cy, s, &rows, color, bold);
            }
            cx += adv;
        }
    }
}

/// Measures rendered text bounding `(width, height)` in pixels.
#[must_use]
pub fn measure_text(text: &str, scale: u32) -> (f32, f32) {
    if text.is_empty() {
        return (0.0, (GLYPH_H * scale.max(1)) as f32);
    }
    let s = scale.max(1) as f32;
    if let Ok(mut engine) = cosmic_engine().lock() {
        if engine.face_count > 0 {
            let CosmicEngine {
                font_system,
                buffer,
                ..
            } = &mut *engine;
            let font_size = 11.5 * s;
            let line_height = (LINE_HEIGHT as f32) * s;
            buffer.set_metrics(Metrics::new(font_size, line_height));
            buffer.set_wrap(Wrap::None);
            buffer.set_size(Some(4096.0), None);
            let attrs = Attrs::new().family(Family::SansSerif);
            buffer.set_text(text, &attrs, Shaping::Advanced, None);
            buffer.shape_until_scroll(font_system, false);

            let mut max_w = 0.0_f32;
            let mut max_bottom = 0.0_f32;
            for run in buffer.layout_runs() {
                max_w = max_w.max(run.line_w);
                max_bottom = max_bottom.max(run.line_top + run.line_height);
            }
            if max_bottom > 0.0 {
                return (max_w.ceil(), max_bottom.ceil());
            }
        }
    }

    measure_bitmap_fallback(text, scale)
}

fn measure_bitmap_fallback(text: &str, scale: u32) -> (f32, f32) {
    let s = scale.max(1);
    let mut max_cols = 0usize;
    let mut cur_cols = 0usize;
    let mut lines = 1usize;
    let mut buf = [0u8; 4];

    for ch in text.chars() {
        if ch == '\n' {
            max_cols = max_cols.max(cur_cols);
            cur_cols = 0;
            lines += 1;
        } else {
            cur_cols += map_char_slice(ch, &mut buf).len();
        }
    }
    max_cols = max_cols.max(cur_cols);
    let w = if max_cols == 0 {
        0.0
    } else {
        (max_cols as f32) * (GLYPH_ADVANCE as f32) * (s as f32) - (s as f32)
    };
    let h = (lines as f32) * (GLYPH_H as f32) * (s as f32)
        + ((lines.saturating_sub(1)) as f32) * ((LINE_HEIGHT - GLYPH_H) as f32) * (s as f32);
    (w, h)
}

#[inline]
#[allow(clippy::too_many_arguments)]
fn blit_glyph(
    rgba: &mut [u8],
    pw: i32,
    ph: i32,
    gx: i32,
    gy: i32,
    scale: i32,
    rows: &[u8; 10],
    color: RgbaColor,
    bold: bool,
) {
    let sa = color.a as u32;
    if sa == 0 {
        return;
    }
    let inv_a = 255 - sa;
    for (row_idx, &bits) in rows.iter().enumerate() {
        if bits == 0 {
            continue;
        }
        let py_base = gy + (row_idx as i32) * scale;
        for col in 0..6i32 {
            let set = ((bits >> (5 - col)) & 1) != 0;
            let bold_set = bold && col > 0 && ((bits >> (6 - col)) & 1) != 0;
            if !set && !bold_set {
                continue;
            }
            let px_base = gx + col * scale;
            for sy in 0..scale {
                let py = py_base + sy;
                if py < 0 || py >= ph {
                    continue;
                }
                for sx in 0..scale {
                    let px = px_base + sx;
                    if px < 0 || px >= pw {
                        continue;
                    }
                    let idx = ((py * pw + px) as usize) * 4;
                    if sa == 255 {
                        rgba[idx] = color.r;
                        rgba[idx + 1] = color.g;
                        rgba[idx + 2] = color.b;
                        rgba[idx + 3] = 255;
                    } else {
                        rgba[idx] = ((color.r as u32 * sa + rgba[idx] as u32 * inv_a) / 255) as u8;
                        rgba[idx + 1] =
                            ((color.g as u32 * sa + rgba[idx + 1] as u32 * inv_a) / 255) as u8;
                        rgba[idx + 2] =
                            ((color.b as u32 * sa + rgba[idx + 2] as u32 * inv_a) / 255) as u8;
                        rgba[idx + 3] = 255;
                    }
                }
            }
        }
    }
}

fn map_char_slice(ch: char, out: &mut [u8; 4]) -> &[u8] {
    if ch.is_ascii() {
        out[0] = ch as u8;
        return &out[..1];
    }
    match ch {
        'Ç' => &[0x80],
        'ç' => &[0x81],
        'Ğ' => &[0x82],
        'ğ' => &[0x83],
        'İ' => &[0x84],
        'ı' => &[0x85],
        'Ö' | 'Ä' => &[0x86],
        'ö' | 'ä' => &[0x87],
        'Ş' => &[0x88],
        'ş' => &[0x89],
        'Ü' => &[0x8A],
        'ü' => &[0x8B],
        '°' => &[0x8C],
        '·' | '•' => &[0x8D],
        '—' | '–' => b"-",
        'é' | 'è' | 'ê' | 'ë' => b"e",
        'É' | 'È' | 'Ê' => b"E",
        'á' | 'à' | 'â' | 'ã' => b"a",
        'Á' | 'À' | 'Â' => b"A",
        'í' | 'ì' | 'î' | 'ï' => b"i",
        'ó' | 'ò' | 'ô' | 'õ' => b"o",
        'ú' | 'ù' | 'û' => b"u",
        'ñ' => b"n",
        'Ñ' => b"N",
        'ß' => b"ss",
        // Greek common transliteration for offline 6x10 clarity
        'Α' | 'Ά' => b"A",
        'Β' => b"B",
        'Γ' => b"G",
        'Δ' => b"D",
        'Ε' | 'Έ' => b"E",
        'Ζ' => b"Z",
        'Η' | 'Ή' => b"I",
        'Θ' => b"TH",
        'Ι' | 'Ί' => b"I",
        'Κ' => b"K",
        'Λ' => b"L",
        'Μ' => b"M",
        'Ν' => b"N",
        'Ξ' => b"X",
        'Ο' | 'Ό' => b"O",
        'Π' => b"P",
        'Ρ' => b"R",
        'Σ' => b"S",
        'Τ' => b"T",
        'Υ' | 'Ύ' => b"Y",
        'Φ' => b"F",
        'Χ' => b"CH",
        'Ψ' => b"PS",
        'Ω' | 'Ώ' => b"O",
        'α' | 'ά' => b"a",
        'β' => b"b",
        'γ' => b"g",
        'δ' => b"d",
        'ε' | 'έ' => b"e",
        'ζ' => b"z",
        'η' | 'ή' => b"i",
        'θ' => b"th",
        'ι' | 'ί' => b"i",
        'κ' => b"k",
        'λ' => b"l",
        'μ' => b"m",
        'ν' => b"n",
        'ξ' => b"x",
        'ο' | 'ό' => b"o",
        'π' => b"p",
        'ρ' => b"r",
        'σ' | 'ς' => b"s",
        'τ' => b"t",
        'υ' | 'ύ' => b"y",
        'φ' => b"f",
        'χ' => b"ch",
        'ψ' => b"ps",
        'ω' | 'ώ' => b"o",
        // Cyrillic common transliteration
        'А' => b"A",
        'Б' => b"B",
        'В' => b"V",
        'Г' => b"G",
        'Д' => b"D",
        'Е' | 'Ё' => b"E",
        'Ж' => b"ZH",
        'З' => b"Z",
        'И' | 'Й' => b"I",
        'К' => b"K",
        'Л' => b"L",
        'М' => b"M",
        'Н' => b"N",
        'О' => b"O",
        'П' => b"P",
        'Р' => b"R",
        'С' => b"S",
        'Т' => b"T",
        'У' => b"U",
        'Ф' => b"F",
        'Х' => b"KH",
        'Ц' => b"TS",
        'Ч' => b"CH",
        'Ш' | 'Щ' => b"SH",
        'Ы' => b"Y",
        'Э' => b"E",
        'Ю' => b"YU",
        'Я' => b"YA",
        'а' => b"a",
        'б' => b"b",
        'в' => b"v",
        'г' => b"g",
        'д' => b"d",
        'е' | 'ё' => b"e",
        'ж' => b"zh",
        'з' => b"z",
        'и' | 'й' => b"i",
        'к' => b"k",
        'л' => b"l",
        'м' => b"m",
        'н' => b"n",
        'о' => b"o",
        'п' => b"p",
        'р' => b"r",
        'с' => b"s",
        'т' => b"t",
        'у' => b"u",
        'ф' => b"f",
        'х' => b"kh",
        'ц' => b"ts",
        'ч' => b"ch",
        'ш' | 'щ' => b"sh",
        'ъ' | 'ь' => b"",
        'ы' => b"y",
        'э' => b"e",
        'ю' => b"yu",
        'я' => b"ya",
        _ => b"?",
    }
}

/// 6x10 bitmap glyph table (bits 5..0 left-to-right, rows 0..9 top-to-bottom).
fn glyph_rows(code: u8) -> [u8; 10] {
    match code {
        b' ' => [0; 10],
        b'!' => [0x08, 0x08, 0x08, 0x08, 0x08, 0x08, 0x00, 0x08, 0x08, 0x00],
        b'"' => [0x14, 0x14, 0x14, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
        b'#' => [0x14, 0x14, 0x3E, 0x14, 0x14, 0x3E, 0x14, 0x14, 0x00, 0x00],
        b'$' => [0x08, 0x1E, 0x28, 0x1C, 0x0A, 0x0A, 0x3C, 0x08, 0x00, 0x00],
        b'%' => [0x22, 0x24, 0x04, 0x08, 0x10, 0x12, 0x22, 0x00, 0x00, 0x00],
        b'&' => [0x18, 0x24, 0x24, 0x18, 0x2A, 0x24, 0x1A, 0x00, 0x00, 0x00],
        b'\'' => [0x08, 0x08, 0x10, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
        b'(' => [0x04, 0x08, 0x10, 0x10, 0x10, 0x10, 0x10, 0x08, 0x04, 0x00],
        b')' => [0x10, 0x08, 0x04, 0x04, 0x04, 0x04, 0x04, 0x08, 0x10, 0x00],
        b'*' => [0x00, 0x08, 0x2A, 0x1C, 0x1C, 0x2A, 0x08, 0x00, 0x00, 0x00],
        b'+' => [0x00, 0x00, 0x08, 0x08, 0x3E, 0x08, 0x08, 0x00, 0x00, 0x00],
        b',' => [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x08, 0x08, 0x10, 0x00],
        b'-' => [0x00, 0x00, 0x00, 0x00, 0x3E, 0x00, 0x00, 0x00, 0x00, 0x00],
        b'.' => [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x0C, 0x0C, 0x00, 0x00],
        b'/' => [0x02, 0x02, 0x04, 0x08, 0x08, 0x10, 0x20, 0x20, 0x00, 0x00],
        b'0' => [0x1C, 0x22, 0x26, 0x2A, 0x2A, 0x32, 0x22, 0x1C, 0x00, 0x00],
        b'1' => [0x08, 0x18, 0x28, 0x08, 0x08, 0x08, 0x08, 0x3E, 0x00, 0x00],
        b'2' => [0x1C, 0x22, 0x02, 0x04, 0x08, 0x10, 0x20, 0x3E, 0x00, 0x00],
        b'3' => [0x1C, 0x22, 0x02, 0x0C, 0x02, 0x02, 0x22, 0x1C, 0x00, 0x00],
        b'4' => [0x04, 0x0C, 0x14, 0x24, 0x3E, 0x04, 0x04, 0x04, 0x00, 0x00],
        b'5' => [0x3E, 0x20, 0x20, 0x3C, 0x02, 0x02, 0x22, 0x1C, 0x00, 0x00],
        b'6' => [0x0C, 0x10, 0x20, 0x3C, 0x22, 0x22, 0x22, 0x1C, 0x00, 0x00],
        b'7' => [0x3E, 0x02, 0x04, 0x08, 0x08, 0x10, 0x10, 0x10, 0x00, 0x00],
        b'8' => [0x1C, 0x22, 0x22, 0x1C, 0x22, 0x22, 0x22, 0x1C, 0x00, 0x00],
        b'9' => [0x1C, 0x22, 0x22, 0x22, 0x1E, 0x02, 0x04, 0x18, 0x00, 0x00],
        b':' => [0x00, 0x00, 0x0C, 0x0C, 0x00, 0x00, 0x0C, 0x0C, 0x00, 0x00],
        b';' => [0x00, 0x00, 0x0C, 0x0C, 0x00, 0x00, 0x0C, 0x08, 0x10, 0x00],
        b'<' => [0x02, 0x04, 0x08, 0x10, 0x10, 0x08, 0x04, 0x02, 0x00, 0x00],
        b'=' => [0x00, 0x00, 0x00, 0x3E, 0x00, 0x3E, 0x00, 0x00, 0x00, 0x00],
        b'>' => [0x20, 0x10, 0x08, 0x04, 0x04, 0x08, 0x10, 0x20, 0x00, 0x00],
        b'?' => [0x1C, 0x22, 0x02, 0x04, 0x08, 0x08, 0x00, 0x08, 0x00, 0x00],
        b'@' => [0x1C, 0x22, 0x2A, 0x2E, 0x2E, 0x20, 0x22, 0x1C, 0x00, 0x00],
        b'A' => [0x08, 0x14, 0x22, 0x22, 0x3E, 0x22, 0x22, 0x22, 0x00, 0x00],
        b'B' => [0x3C, 0x22, 0x22, 0x3C, 0x22, 0x22, 0x22, 0x3C, 0x00, 0x00],
        b'C' => [0x1C, 0x22, 0x20, 0x20, 0x20, 0x20, 0x22, 0x1C, 0x00, 0x00],
        b'D' => [0x38, 0x24, 0x22, 0x22, 0x22, 0x22, 0x24, 0x38, 0x00, 0x00],
        b'E' => [0x3E, 0x20, 0x20, 0x3C, 0x20, 0x20, 0x20, 0x3E, 0x00, 0x00],
        b'F' => [0x3E, 0x20, 0x20, 0x3C, 0x20, 0x20, 0x20, 0x20, 0x00, 0x00],
        b'G' => [0x1C, 0x22, 0x20, 0x20, 0x2E, 0x22, 0x22, 0x1E, 0x00, 0x00],
        b'H' => [0x22, 0x22, 0x22, 0x3E, 0x22, 0x22, 0x22, 0x22, 0x00, 0x00],
        b'I' => [0x1C, 0x08, 0x08, 0x08, 0x08, 0x08, 0x08, 0x1C, 0x00, 0x00],
        b'J' => [0x0E, 0x04, 0x04, 0x04, 0x04, 0x24, 0x24, 0x18, 0x00, 0x00],
        b'K' => [0x22, 0x24, 0x28, 0x30, 0x28, 0x24, 0x22, 0x22, 0x00, 0x00],
        b'L' => [0x20, 0x20, 0x20, 0x20, 0x20, 0x20, 0x20, 0x3E, 0x00, 0x00],
        b'M' => [0x22, 0x36, 0x2A, 0x2A, 0x22, 0x22, 0x22, 0x22, 0x00, 0x00],
        b'N' => [0x22, 0x32, 0x2A, 0x2A, 0x26, 0x22, 0x22, 0x22, 0x00, 0x00],
        b'O' => [0x1C, 0x22, 0x22, 0x22, 0x22, 0x22, 0x22, 0x1C, 0x00, 0x00],
        b'P' => [0x3C, 0x22, 0x22, 0x3C, 0x20, 0x20, 0x20, 0x20, 0x00, 0x00],
        b'Q' => [0x1C, 0x22, 0x22, 0x22, 0x22, 0x2A, 0x24, 0x1A, 0x00, 0x00],
        b'R' => [0x3C, 0x22, 0x22, 0x3C, 0x28, 0x24, 0x22, 0x22, 0x00, 0x00],
        b'S' => [0x1E, 0x20, 0x20, 0x1C, 0x02, 0x02, 0x02, 0x3C, 0x00, 0x00],
        b'T' => [0x3E, 0x08, 0x08, 0x08, 0x08, 0x08, 0x08, 0x08, 0x00, 0x00],
        b'U' => [0x22, 0x22, 0x22, 0x22, 0x22, 0x22, 0x22, 0x1C, 0x00, 0x00],
        b'V' => [0x22, 0x22, 0x22, 0x22, 0x22, 0x14, 0x14, 0x08, 0x00, 0x00],
        b'W' => [0x22, 0x22, 0x22, 0x22, 0x2A, 0x2A, 0x36, 0x22, 0x00, 0x00],
        b'X' => [0x22, 0x22, 0x14, 0x08, 0x08, 0x14, 0x22, 0x22, 0x00, 0x00],
        b'Y' => [0x22, 0x22, 0x14, 0x08, 0x08, 0x08, 0x08, 0x08, 0x00, 0x00],
        b'Z' => [0x3E, 0x02, 0x04, 0x08, 0x10, 0x20, 0x20, 0x3E, 0x00, 0x00],
        b'[' => [0x1C, 0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1C, 0x00],
        b'\\' => [0x20, 0x20, 0x10, 0x08, 0x08, 0x04, 0x02, 0x02, 0x00, 0x00],
        b']' => [0x1C, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04, 0x1C, 0x00],
        b'^' => [0x08, 0x14, 0x22, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
        b'_' => [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x3E, 0x00],
        b'`' => [0x10, 0x08, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
        b'a' => [0x00, 0x00, 0x1C, 0x02, 0x1E, 0x22, 0x22, 0x1E, 0x00, 0x00],
        b'b' => [0x20, 0x20, 0x3C, 0x22, 0x22, 0x22, 0x22, 0x3C, 0x00, 0x00],
        b'c' => [0x00, 0x00, 0x1C, 0x22, 0x20, 0x20, 0x22, 0x1C, 0x00, 0x00],
        b'd' => [0x02, 0x02, 0x1E, 0x22, 0x22, 0x22, 0x22, 0x1E, 0x00, 0x00],
        b'e' => [0x00, 0x00, 0x1C, 0x22, 0x3E, 0x20, 0x22, 0x1C, 0x00, 0x00],
        b'f' => [0x0C, 0x12, 0x10, 0x3C, 0x10, 0x10, 0x10, 0x10, 0x00, 0x00],
        b'g' => [0x00, 0x00, 0x1E, 0x22, 0x22, 0x1E, 0x02, 0x22, 0x1C, 0x00],
        b'h' => [0x20, 0x20, 0x3C, 0x22, 0x22, 0x22, 0x22, 0x22, 0x00, 0x00],
        b'i' => [0x08, 0x00, 0x18, 0x08, 0x08, 0x08, 0x08, 0x1C, 0x00, 0x00],
        b'j' => [0x04, 0x00, 0x0C, 0x04, 0x04, 0x04, 0x24, 0x24, 0x18, 0x00],
        b'k' => [0x20, 0x20, 0x24, 0x28, 0x30, 0x28, 0x24, 0x22, 0x00, 0x00],
        b'l' => [0x18, 0x08, 0x08, 0x08, 0x08, 0x08, 0x08, 0x1C, 0x00, 0x00],
        b'm' => [0x00, 0x00, 0x34, 0x2A, 0x2A, 0x2A, 0x22, 0x22, 0x00, 0x00],
        b'n' => [0x00, 0x00, 0x3C, 0x22, 0x22, 0x22, 0x22, 0x22, 0x00, 0x00],
        b'o' => [0x00, 0x00, 0x1C, 0x22, 0x22, 0x22, 0x22, 0x1C, 0x00, 0x00],
        b'p' => [0x00, 0x00, 0x3C, 0x22, 0x22, 0x3C, 0x20, 0x20, 0x20, 0x00],
        b'q' => [0x00, 0x00, 0x1E, 0x22, 0x22, 0x1E, 0x02, 0x02, 0x02, 0x00],
        b'r' => [0x00, 0x00, 0x2C, 0x32, 0x20, 0x20, 0x20, 0x20, 0x00, 0x00],
        b's' => [0x00, 0x00, 0x1E, 0x20, 0x1C, 0x02, 0x02, 0x3C, 0x00, 0x00],
        b't' => [0x10, 0x10, 0x3C, 0x10, 0x10, 0x10, 0x12, 0x0C, 0x00, 0x00],
        b'u' => [0x00, 0x00, 0x22, 0x22, 0x22, 0x22, 0x26, 0x1A, 0x00, 0x00],
        b'v' => [0x00, 0x00, 0x22, 0x22, 0x22, 0x14, 0x14, 0x08, 0x00, 0x00],
        b'w' => [0x00, 0x00, 0x22, 0x22, 0x2A, 0x2A, 0x2A, 0x14, 0x00, 0x00],
        b'x' => [0x00, 0x00, 0x22, 0x14, 0x08, 0x08, 0x14, 0x22, 0x00, 0x00],
        b'y' => [0x00, 0x00, 0x22, 0x22, 0x22, 0x1E, 0x02, 0x22, 0x1C, 0x00],
        b'z' => [0x00, 0x00, 0x3E, 0x04, 0x08, 0x10, 0x20, 0x3E, 0x00, 0x00],
        b'{' => [0x06, 0x08, 0x08, 0x08, 0x10, 0x08, 0x08, 0x08, 0x06, 0x00],
        b'|' => [0x08, 0x08, 0x08, 0x08, 0x08, 0x08, 0x08, 0x08, 0x08, 0x00],
        b'}' => [0x30, 0x08, 0x08, 0x08, 0x04, 0x08, 0x08, 0x08, 0x30, 0x00],
        b'~' => [0x00, 0x00, 0x00, 0x14, 0x28, 0x00, 0x00, 0x00, 0x00, 0x00],
        // Turkish & symbol extensions
        0x80 => [0x1C, 0x22, 0x20, 0x20, 0x20, 0x22, 0x1C, 0x08, 0x10, 0x00], // Ç
        0x81 => [0x00, 0x00, 0x1C, 0x22, 0x20, 0x22, 0x1C, 0x08, 0x10, 0x00], // ç
        0x82 => [0x0E, 0x00, 0x1C, 0x22, 0x20, 0x2E, 0x22, 0x1E, 0x00, 0x00], // Ğ
        0x83 => [0x0E, 0x00, 0x1E, 0x22, 0x22, 0x1E, 0x02, 0x22, 0x1C, 0x00], // ğ
        0x84 => [0x08, 0x00, 0x1C, 0x08, 0x08, 0x08, 0x08, 0x1C, 0x00, 0x00], // İ
        0x85 => [0x00, 0x00, 0x18, 0x08, 0x08, 0x08, 0x08, 0x1C, 0x00, 0x00], // ı
        0x86 => [0x14, 0x00, 0x1C, 0x22, 0x22, 0x22, 0x22, 0x1C, 0x00, 0x00], // Ö
        0x87 => [0x14, 0x00, 0x1C, 0x22, 0x22, 0x22, 0x1C, 0x00, 0x00, 0x00], // ö
        0x88 => [0x1E, 0x20, 0x20, 0x1C, 0x02, 0x02, 0x3C, 0x08, 0x10, 0x00], // Ş
        0x89 => [0x00, 0x00, 0x1E, 0x20, 0x1C, 0x02, 0x3C, 0x08, 0x10, 0x00], // ş
        0x8A => [0x14, 0x00, 0x22, 0x22, 0x22, 0x22, 0x22, 0x1C, 0x00, 0x00], // Ü
        0x8B => [0x14, 0x00, 0x22, 0x22, 0x22, 0x22, 0x26, 0x1A, 0x00, 0x00], // ü
        0x8C => [0x0C, 0x12, 0x12, 0x0C, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00], // °
        0x8D => [0x00, 0x00, 0x00, 0x0C, 0x0C, 0x00, 0x00, 0x00, 0x00, 0x00], // ·
        _ => [0x1C, 0x22, 0x02, 0x04, 0x08, 0x08, 0x00, 0x08, 0x00, 0x00],
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tiny_skia::Pixmap;

    #[test]
    fn renders_ascii_and_turkish_glyphs_without_mmap() {
        let mut pixmap = Pixmap::new(160, 32).unwrap();
        draw_text(
            &mut pixmap.as_mut(),
            4,
            6,
            "CAELUS ÇĞIÖŞÜ 42.1°",
            1,
            RgbaColor::from_rgb(0x1C, 0x19, 0x17),
            false,
        );
        let (w, h) = measure_text("CAELUS ÇĞIÖŞÜ 42.1°", 1);
        assert!(w > 100.0 && h >= 10.0);
        assert!(pixmap.data().iter().any(|&b| b != 0));
    }
}

#[cfg(test)]
mod wave1_font_tests {
    use super::*;

    #[test]
    fn selective_fontdb_loads_at_most_two_faces_without_system_scan() {
        assert!(
            loaded_font_face_count() <= 2,
            "selective fontdb must load at most 2 faces, got {}",
            loaded_font_face_count()
        );
    }
}
