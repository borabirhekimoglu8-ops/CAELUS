//! RFC 8785 (JSON Canonicalization Scheme — JCS), UUIDv7 (RFC 9562), and RFC 4180 CSV Primitives.

use serde_json::Value;
use sha2::{Digest, Sha256};
use std::sync::atomic::{AtomicU64, Ordering};

static UUID_V7_COUNTER: AtomicU64 = AtomicU64::new(1);

/// Formats an IEEE-754 finite `f64` strictly according to ECMAScript `Number::toString` (RFC 8785 §3.2.2.3).
pub fn format_es6_number(n: f64) -> Result<String, String> {
    if !n.is_finite() {
        return Err("RFC 8785 violation: NaN and Infinity are not permitted in JCS".to_string());
    }
    if n == 0.0 {
        return Ok("0".to_string());
    }

    let abs = n.abs();
    // Exact integer fast-path within [1, 1e21) (ensures 100.0 -> "100", matching ES6 & RFC 8785)
    if n.fract() == 0.0 && abs < 1e21 {
        return Ok(format!("{}", n as i128));
    }

    let mut buf = ryu::Buffer::new();
    let raw = buf.format_finite(n);

    // Parse sign, mantissa digits, and decimal exponent `k` (value = digits * 10^(k - len))
    let (sign, unsigned) = if let Some(rest) = raw.strip_prefix('-') {
        ("-", rest)
    } else {
        ("", raw)
    };

    let (mantissa, exp_part) = if let Some(idx) = unsigned.find(['e', 'E']) {
        let exp: i32 = unsigned[idx + 1..]
            .parse()
            .map_err(|_| "Failed parsing float exponent".to_string())?;
        (&unsigned[..idx], exp)
    } else {
        (unsigned, 0)
    };

    let mut digits = String::with_capacity(mantissa.len());
    let mut frac_digits = 0i32;
    let mut seen_dot = false;
    for ch in mantissa.chars() {
        if ch == '.' {
            seen_dot = true;
        } else {
            digits.push(ch);
            if seen_dot {
                frac_digits += 1;
            }
        }
    }

    // Trim trailing zeros in significand
    while digits.len() > 1 && digits.ends_with('0') {
        digits.pop();
        frac_digits -= 1;
    }
    // Trim leading zeros if any (e.g. "0.005" -> digits "5", k adjusted)
    let leading_zeros = digits.chars().take_while(|&c| c == '0').count();
    if leading_zeros > 0 && leading_zeros < digits.len() {
        digits.drain(..leading_zeros);
    }

    let k = digits.len() as i32;
    let n_exp = exp_part - frac_digits + k; // scientific exponent + 1 (per ECMA-262 §7.1.12.1)

    let mut out = String::new();
    out.push_str(sign);

    if k <= n_exp && n_exp <= 21 {
        out.push_str(&digits);
        for _ in 0..(n_exp - k) {
            out.push('0');
        }
    } else if 0 < n_exp && n_exp <= 21 {
        let split = n_exp as usize;
        out.push_str(&digits[..split]);
        out.push('.');
        out.push_str(&digits[split..]);
    } else if (-5..=0).contains(&n_exp) {
        out.push_str("0.");
        for _ in 0..(-n_exp) {
            out.push('0');
        }
        out.push_str(&digits);
    } else {
        // Exponential notation: d.ddde+X or d.ddde-X
        out.push_str(&digits[..1]);
        if k > 1 {
            out.push('.');
            out.push_str(&digits[1..]);
        }
        let sci_exp = n_exp - 1;
        if sci_exp >= 0 {
            out.push_str(&format!("e+{}", sci_exp));
        } else {
            out.push_str(&format!("e{}", sci_exp));
        }
    }

    Ok(out)
}

/// Escapes a UTF-8 string strictly per RFC 8785 §3.2.2.2.
pub fn write_jcs_string(s: &str, out: &mut String) {
    out.push('"');
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\x08' => out.push_str("\\b"),
            '\x09' => out.push_str("\\t"),
            '\x0A' => out.push_str("\\n"),
            '\x0C' => out.push_str("\\f"),
            '\x0D' => out.push_str("\\r"),
            c if (c as u32) < 0x20 => {
                out.push_str(&format!("\\u{:04x}", c as u32));
            }
            c => out.push(c),
        }
    }
    out.push('"');
}

fn write_jcs_value(val: &Value, out: &mut String) -> Result<(), String> {
    match val {
        Value::Null => out.push_str("null"),
        Value::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        Value::Number(num) => {
            if let Some(i) = num.as_i64() {
                out.push_str(&i.to_string());
            } else if let Some(u) = num.as_u64() {
                out.push_str(&u.to_string());
            } else if let Some(f) = num.as_f64() {
                out.push_str(&format_es6_number(f)?);
            } else {
                return Err("Unsupported JSON number representation".to_string());
            }
        }
        Value::String(s) => write_jcs_string(s, out),
        Value::Array(arr) => {
            out.push('[');
            for (idx, item) in arr.iter().enumerate() {
                if idx > 0 {
                    out.push(',');
                }
                write_jcs_value(item, out)?;
            }
            out.push(']');
        }
        Value::Object(map) => {
            // RFC 8785 §3.2.3: Sort object member names lexicographically by UTF-16 code units
            let mut entries: Vec<(&String, &Value)> = map.iter().collect();
            entries.sort_by(|(ka, _), (kb, _)| ka.encode_utf16().cmp(kb.encode_utf16()));

            out.push('{');
            for (idx, (k, v)) in entries.iter().enumerate() {
                if idx > 0 {
                    out.push(',');
                }
                write_jcs_string(k, out);
                out.push(':');
                write_jcs_value(v, out)?;
            }
            out.push('}');
        }
    }
    Ok(())
}

/// Serializes any `serde_json::Value` into canonical RFC 8785 (JCS) UTF-8 text.
pub fn canonicalize_jcs(val: &Value) -> Result<String, String> {
    let mut out = String::with_capacity(256);
    write_jcs_value(val, &mut out)?;
    Ok(out)
}

/// Computes `(jcs_string, lowercase_64_hex_sha256)` per RFC 8785.
pub fn jcs_sha256_seal(val: &Value) -> Result<(String, String), String> {
    let canonical = canonicalize_jcs(val)?;
    let mut hasher = Sha256::new();
    hasher.update(canonical.as_bytes());
    let hex_digest = hex::encode(hasher.finalize());
    Ok((canonical, hex_digest))
}

/// Generates a deterministic RFC 9562 UUIDv7 from `timestamp_ms` and a seed key (for idempotent upserts).
pub fn uuid_v7_deterministic(timestamp_ms: u64, seed_key: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(seed_key.as_bytes());
    let hash = hasher.finalize();

    let mut bytes = [0u8; 16];
    let ts48 = timestamp_ms & 0x0000_FFFF_FFFF_FFFF;
    bytes[0] = ((ts48 >> 40) & 0xFF) as u8;
    bytes[1] = ((ts48 >> 32) & 0xFF) as u8;
    bytes[2] = ((ts48 >> 24) & 0xFF) as u8;
    bytes[3] = ((ts48 >> 16) & 0xFF) as u8;
    bytes[4] = ((ts48 >> 8) & 0xFF) as u8;
    bytes[5] = (ts48 & 0xFF) as u8;

    // Version 7 (0b0111_xxxx)
    bytes[6] = 0x70 | (hash[0] & 0x0F);
    bytes[7] = hash[1];
    // Variant RFC 4122 / RFC 9562 (0b10xx_xxxx)
    bytes[8] = 0x80 | (hash[2] & 0x3F);
    bytes[9..16].copy_from_slice(&hash[3..10]);

    format_uuid_bytes(&bytes)
}

/// Generates a monotonic time-ordered RFC 9562 UUIDv7 for new primary records (SOF, events, scorecards).
pub fn uuid_v7_now() -> String {
    let now_ms = chrono::Utc::now().timestamp_millis().max(0) as u64;
    let seq = UUID_V7_COUNTER.fetch_add(1, Ordering::Relaxed);
    let seed = format!("caelus-uuidv7:{}:{}", now_ms, seq);
    uuid_v7_deterministic(now_ms, &seed)
}

fn format_uuid_bytes(b: &[u8; 16]) -> String {
    format!(
        "{:02x}{:02x}{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",
        b[0], b[1], b[2], b[3],
        b[4], b[5],
        b[6], b[7],
        b[8], b[9],
        b[10], b[11], b[12], b[13], b[14], b[15]
    )
}

pub fn is_valid_uuid(s: &str) -> bool {
    if s.len() != 36 {
        return false;
    }
    for (idx, ch) in s.chars().enumerate() {
        if matches!(idx, 8 | 13 | 18 | 23) {
            if ch != '-' {
                return false;
            }
        } else if !ch.is_ascii_hexdigit() {
            return false;
        }
    }
    true
}

/// Formats tabular records strictly per RFC 4180 (`CRLF` line breaks and doubled internal quotes).
pub fn format_rfc4180_csv(headers: &[&str], rows: &[Vec<String>]) -> String {
    fn escape_cell(cell: &str) -> String {
        if cell.contains([',', '"', '\r', '\n']) {
            format!("\"{}\"", cell.replace('"', "\"\""))
        } else {
            cell.to_string()
        }
    }

    let mut out = String::new();
    let hdr_line: Vec<String> = headers.iter().map(|h| escape_cell(h)).collect();
    out.push_str(&hdr_line.join(","));
    out.push_str("\r\n");

    for row in rows {
        let cells: Vec<String> = row.iter().map(|c| escape_cell(c)).collect();
        out.push_str(&cells.join(","));
        out.push_str("\r\n");
    }
    out
}
