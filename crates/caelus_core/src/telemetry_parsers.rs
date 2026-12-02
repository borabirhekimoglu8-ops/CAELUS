//! Zero-Copy (`&str` / `&[u8]`) Telemetry Parsers & Input Integrity Validators (Item 1, 3, 19).
//!
//! Supports NMEA 0183 (`$GPRMC`/`$GNRMC`, `$GPGGA`/`$GNGGA`), ITU-R M.1371 AIS (`!AIVDM`/`!AIVDO`
//! Types 1-3), CRC-16-CCITT frame verification, OpenSky ADS-B state vectors, and NORAD 2-line
//! element (TLE) orbit records.
//!
//! Hot-loop NMEA/AIS parsers (`parse_nmea_rmc_zerocopy`, `parse_aivdm_zerocopy`) borrow `&[u8]`
//! / `&str` directly with stack-allocated bit buffers (zero heap allocations) and reject bad XOR/CRC,
//! NaN/out-of-bounds coordinates, AIS unavailable sentinels, and impossible SOG (`> 65.0` knots).

use std::fmt;

/// Physical upper bound for plausible displacement/HSC maritime speed over ground (knots).
pub const MAX_PLAUSIBLE_MARITIME_SOG_KN: f64 = 65.0;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TelemetryParseError {
    EmptyInput,
    MissingOrBadChecksum,
    BadCrc16,
    InactiveFix,
    UnsupportedSentence,
    MalformedField(&'static str),
    OutOfRange(&'static str),
    ImpossibleSog,
}

impl fmt::Display for TelemetryParseError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::EmptyInput => write!(f, "empty telemetry input"),
            Self::MissingOrBadChecksum => write!(f, "missing or invalid XOR checksum"),
            Self::BadCrc16 => write!(f, "CRC-16-CCITT frame integrity mismatch"),
            Self::InactiveFix => write!(f, "NMEA fix status is not active ('A')"),
            Self::UnsupportedSentence => {
                write!(f, "unsupported telemetry sentence or message type")
            }
            Self::MalformedField(field) => write!(f, "malformed field: {field}"),
            Self::OutOfRange(field) => write!(f, "out-of-range coordinate or metric: {field}"),
            Self::ImpossibleSog => write!(f, "impossible maritime speed over ground"),
        }
    }
}

impl std::error::Error for TelemetryParseError {}

/// Zero-copy NMEA `$GPRMC`/`$GNRMC` fix borrowing `utc_hhmmss` directly from the input buffer.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct NmeaRmcZeroCopy<'a> {
    pub talker_sentence: &'a str,
    pub utc_hhmmss: &'a str,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub sog_knots: f32,
    pub cog_deg: f32,
}

/// Zero-copy ITU-R M.1371 `!AIVDM`/`!AIVDO` Type 1-3 fix borrowing `raw_payload` directly.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct AisPositionZeroCopy<'a> {
    pub talker: &'a [u8],
    pub raw_payload: &'a [u8],
    pub message_type: u8,
    pub nav_status_id: u8,
    pub mmsi: u32,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub sog_knots: f32,
    pub cog_deg: f32,
    pub heading_deg: u16,
}

#[derive(Debug, Clone, PartialEq)]
pub struct NmeaRmcFix {
    pub utc_hhmmss: String,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub sog_knots: f64,
    pub cog_deg: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct NmeaGgaFix {
    pub utc_hhmmss: String,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub fix_quality: u8,
    pub satellites: u8,
    pub alt_m: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct AisVesselFix {
    pub message_type: u8,
    pub mmsi: u32,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub sog_knots: f64,
    pub cog_deg: f64,
    pub heading_deg: u16,
}

#[derive(Debug, Clone, PartialEq)]
pub struct AdsbTrackFix {
    pub icao24: String,
    pub callsign: String,
    pub origin_country: String,
    pub lon_deg: f64,
    pub lat_deg: f64,
    pub alt_m: f64,
    pub vel_mps: f64,
    pub heading_deg: f64,
    pub squawk: String,
    pub is_emergency: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct TleOrbit {
    pub name: String,
    pub norad_id: u32,
    pub inclination_deg: f64,
    pub raan_deg: f64,
    pub eccentricity: f64,
    pub arg_perigee_deg: f64,
    pub mean_anomaly_deg: f64,
    pub mean_motion_rev_day: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TleSubpoint {
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub alt_km: f64,
}

/// Computes ITU-T / HDLC CRC-16-CCITT (`poly = 0x1021`, `init = 0xFFFF`) over raw frame bytes (Item 3).
#[must_use]
pub fn crc16_ccitt(bytes: &[u8]) -> u16 {
    let mut crc: u16 = 0xFFFF;
    for &b in bytes {
        crc ^= u16::from(b) << 8;
        for _ in 0..8 {
            if (crc & 0x8000) != 0 {
                crc = (crc << 1) ^ 0x1021;
            } else {
                crc <<= 1;
            }
        }
    }
    crc
}

/// Verifies a frame against an expected CRC-16-CCITT trailer.
pub fn verify_crc16_ccitt(payload: &[u8], expected_crc: u16) -> Result<(), TelemetryParseError> {
    if crc16_ccitt(payload) == expected_crc {
        Ok(())
    } else {
        Err(TelemetryParseError::BadCrc16)
    }
}

#[inline]
fn hex_nibble(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

#[inline]
fn trim_ascii_bytes(mut bytes: &[u8]) -> &[u8] {
    while let Some(&first) = bytes.first() {
        if first.is_ascii_whitespace() {
            bytes = &bytes[1..];
        } else {
            break;
        }
    }
    while let Some(&last) = bytes.last() {
        if last.is_ascii_whitespace() {
            bytes = &bytes[..bytes.len() - 1];
        } else {
            break;
        }
    }
    bytes
}

/// Zero-copy NMEA/AIS XOR checksum verifier operating directly on `&[u8]`.
pub fn verify_nmea_checksum_bytes(sentence: &[u8]) -> Result<&[u8], TelemetryParseError> {
    let trimmed = trim_ascii_bytes(sentence);
    if trimmed.is_empty() {
        return Err(TelemetryParseError::EmptyInput);
    }
    let first = trimmed[0];
    if first != b'$' && first != b'!' {
        return Err(TelemetryParseError::UnsupportedSentence);
    }
    if trimmed.len() < 5 {
        return Err(TelemetryParseError::MissingOrBadChecksum);
    }
    let star_idx = trimmed.len() - 3;
    if trimmed[star_idx] != b'*' {
        return Err(TelemetryParseError::MissingOrBadChecksum);
    }
    let hi = hex_nibble(trimmed[star_idx + 1]).ok_or(TelemetryParseError::MissingOrBadChecksum)?;
    let lo = hex_nibble(trimmed[star_idx + 2]).ok_or(TelemetryParseError::MissingOrBadChecksum)?;
    let expected = (hi << 4) | lo;
    let body = &trimmed[1..star_idx];
    let computed = body.iter().fold(0u8, |acc, &b| acc ^ b);
    if computed != expected {
        return Err(TelemetryParseError::MissingOrBadChecksum);
    }
    Ok(body)
}

fn verify_nmea_checksum(sentence: &str) -> Result<&str, TelemetryParseError> {
    let body = verify_nmea_checksum_bytes(sentence.as_bytes())?;
    std::str::from_utf8(body).map_err(|_| TelemetryParseError::MalformedField("utf8_body"))
}

fn validate_lat_lon_sog_cog(
    lat_deg: f64,
    lon_deg: f64,
    sog_knots: f64,
    cog_deg: f64,
) -> Result<(), TelemetryParseError> {
    if !lat_deg.is_finite()
        || !lon_deg.is_finite()
        || !(-90.0..=90.0).contains(&lat_deg)
        || !(-180.0..=180.0).contains(&lon_deg)
    {
        return Err(TelemetryParseError::OutOfRange("coord_bounds"));
    }
    if !sog_knots.is_finite() || !(0.0..=MAX_PLAUSIBLE_MARITIME_SOG_KN).contains(&sog_knots) {
        return Err(TelemetryParseError::ImpossibleSog);
    }
    if !cog_deg.is_finite() || !(0.0..=360.0).contains(&cog_deg) {
        return Err(TelemetryParseError::OutOfRange("cog_bounds"));
    }
    Ok(())
}

fn parse_nmea_coord(raw: &str, hemi: &str, is_lon: bool) -> Result<f64, TelemetryParseError> {
    let val: f64 = raw
        .parse()
        .map_err(|_| TelemetryParseError::MalformedField("nmea_coord"))?;
    if !val.is_finite() || val < 0.0 {
        return Err(TelemetryParseError::MalformedField("nmea_coord"));
    }
    let deg_part = (val / 100.0).floor();
    let min_part = val - deg_part * 100.0;
    if min_part >= 60.0 {
        return Err(TelemetryParseError::OutOfRange("nmea_minutes"));
    }
    let mut deg = deg_part + min_part / 60.0;
    match (is_lon, hemi) {
        (false, "N") | (true, "E") => {}
        (false, "S") | (true, "W") => deg = -deg,
        _ => return Err(TelemetryParseError::MalformedField("hemisphere")),
    }
    let max_abs = if is_lon { 180.0 } else { 90.0 };
    if !deg.is_finite() || deg.abs() > max_abs {
        return Err(TelemetryParseError::OutOfRange("coord_bounds"));
    }
    Ok(deg)
}

/// Zero-copy, zero-heap-allocation hot-loop NMEA 0183 `$GPRMC` / `$GNRMC` parser (Item 1 & 3).
pub fn parse_nmea_rmc_zerocopy(sentence: &str) -> Result<NmeaRmcZeroCopy<'_>, TelemetryParseError> {
    let body = verify_nmea_checksum(sentence)?;
    let mut fields = body.split(',');
    let talker = fields
        .next()
        .ok_or(TelemetryParseError::UnsupportedSentence)?;
    if talker != "GPRMC" && talker != "GNRMC" {
        return Err(TelemetryParseError::UnsupportedSentence);
    }
    let utc_hhmmss = fields
        .next()
        .ok_or(TelemetryParseError::MalformedField("utc_hhmmss"))?;
    let status = fields
        .next()
        .ok_or(TelemetryParseError::MalformedField("status"))?;
    if status != "A" {
        return Err(TelemetryParseError::InactiveFix);
    }
    let lat_raw = fields
        .next()
        .ok_or(TelemetryParseError::MalformedField("lat"))?;
    let lat_hemi = fields
        .next()
        .ok_or(TelemetryParseError::MalformedField("lat_hemi"))?;
    let lon_raw = fields
        .next()
        .ok_or(TelemetryParseError::MalformedField("lon"))?;
    let lon_hemi = fields
        .next()
        .ok_or(TelemetryParseError::MalformedField("lon_hemi"))?;
    let sog_raw = fields
        .next()
        .ok_or(TelemetryParseError::MalformedField("sog"))?;
    let cog_raw = fields
        .next()
        .ok_or(TelemetryParseError::MalformedField("cog"))?;

    let lat_deg = parse_nmea_coord(lat_raw, lat_hemi, false)?;
    let lon_deg = parse_nmea_coord(lon_raw, lon_hemi, true)?;
    let sog_knots = if sog_raw.is_empty() {
        0.0
    } else {
        sog_raw
            .parse::<f64>()
            .map_err(|_| TelemetryParseError::MalformedField("sog_knots"))?
    };
    let cog_deg = if cog_raw.is_empty() {
        0.0
    } else {
        cog_raw
            .parse::<f64>()
            .map_err(|_| TelemetryParseError::MalformedField("cog_deg"))?
    };

    validate_lat_lon_sog_cog(lat_deg, lon_deg, sog_knots, cog_deg)?;

    Ok(NmeaRmcZeroCopy {
        talker_sentence: talker,
        utc_hhmmss,
        lat_deg,
        lon_deg,
        sog_knots: sog_knots as f32,
        cog_deg: cog_deg as f32,
    })
}

/// Parses and checksum-verifies an NMEA 0183 `$GPRMC` or `$GNRMC` sentence.
pub fn parse_nmea_rmc(sentence: &str) -> Result<NmeaRmcFix, TelemetryParseError> {
    let zc = parse_nmea_rmc_zerocopy(sentence)?;
    Ok(NmeaRmcFix {
        utc_hhmmss: zc.utc_hhmmss.to_string(),
        lat_deg: zc.lat_deg,
        lon_deg: zc.lon_deg,
        sog_knots: f64::from(zc.sog_knots),
        cog_deg: f64::from(zc.cog_deg),
    })
}

/// Parses and checksum-verifies an NMEA 0183 `$GPGGA` or `$GNGGA` sentence without heap field Vec.
pub fn parse_nmea_gga(sentence: &str) -> Result<NmeaGgaFix, TelemetryParseError> {
    let body = verify_nmea_checksum(sentence)?;
    let mut fields = body.split(',');
    let talker = fields
        .next()
        .ok_or(TelemetryParseError::UnsupportedSentence)?;
    if talker != "GPGGA" && talker != "GNGGA" {
        return Err(TelemetryParseError::UnsupportedSentence);
    }
    let utc = fields
        .next()
        .ok_or(TelemetryParseError::MalformedField("utc"))?;
    let lat_s = fields
        .next()
        .ok_or(TelemetryParseError::MalformedField("lat"))?;
    let lat_h = fields
        .next()
        .ok_or(TelemetryParseError::MalformedField("lat_hemi"))?;
    let lon_s = fields
        .next()
        .ok_or(TelemetryParseError::MalformedField("lon"))?;
    let lon_h = fields
        .next()
        .ok_or(TelemetryParseError::MalformedField("lon_hemi"))?;
    let qual_s = fields
        .next()
        .ok_or(TelemetryParseError::MalformedField("fix_quality"))?;
    let sats_s = fields
        .next()
        .ok_or(TelemetryParseError::MalformedField("satellites"))?;
    let _hdop = fields
        .next()
        .ok_or(TelemetryParseError::MalformedField("hdop"))?;
    let alt_s = fields
        .next()
        .ok_or(TelemetryParseError::MalformedField("alt_m"))?;

    let fix_quality = qual_s
        .parse::<u8>()
        .map_err(|_| TelemetryParseError::MalformedField("fix_quality"))?;
    if fix_quality == 0 {
        return Err(TelemetryParseError::InactiveFix);
    }
    let lat_deg = parse_nmea_coord(lat_s, lat_h, false)?;
    let lon_deg = parse_nmea_coord(lon_s, lon_h, true)?;
    let satellites = if sats_s.is_empty() {
        0
    } else {
        sats_s
            .parse::<u8>()
            .map_err(|_| TelemetryParseError::MalformedField("satellites"))?
    };
    let alt_m = if alt_s.is_empty() {
        0.0
    } else {
        let a = alt_s
            .parse::<f64>()
            .map_err(|_| TelemetryParseError::MalformedField("alt_m"))?;
        if !a.is_finite() {
            return Err(TelemetryParseError::OutOfRange("alt_m"));
        }
        a
    };

    Ok(NmeaGgaFix {
        utc_hhmmss: utc.to_string(),
        lat_deg,
        lon_deg,
        fix_quality,
        satellites,
        alt_m,
    })
}

/// Reads `len` bits (`len <= 32`) directly from 6-bit AIS armored payload slice without heap allocation!
#[inline]
fn read_sixbit_u64(sixes: &[u8], start_bit: usize, bit_len: usize) -> u64 {
    let mut val = 0u64;
    for offset in 0..bit_len {
        let bit_pos = start_bit + offset;
        let sym = sixes[bit_pos / 6];
        let shift = 5 - (bit_pos % 6);
        let bit = (sym >> shift) & 1;
        val = (val << 1) | u64::from(bit);
    }
    val
}

#[inline]
fn read_sixbit_i32(sixes: &[u8], start_bit: usize, bit_len: usize) -> i32 {
    let raw = read_sixbit_u64(sixes, start_bit, bit_len);
    let sign_bit = 1u64 << (bit_len - 1);
    if (raw & sign_bit) != 0 {
        let mask = (!0u64) << bit_len;
        (raw | mask) as i64 as i32
    } else {
        raw as i32
    }
}

/// Zero-copy, zero-heap-allocation hot-loop ITU-R M.1371 `!AIVDM`/`!AIVDO` parser on `&[u8]` (Item 1 & 3).
pub fn parse_aivdm_zerocopy(
    sentence: &[u8],
) -> Result<AisPositionZeroCopy<'_>, TelemetryParseError> {
    let body = verify_nmea_checksum_bytes(sentence)?;
    let mut fields = body.split(|&b| b == b',');
    let talker = fields
        .next()
        .ok_or(TelemetryParseError::UnsupportedSentence)?;
    if talker != b"AIVDM" && talker != b"AIVDO" {
        return Err(TelemetryParseError::UnsupportedSentence);
    }
    let _frag_cnt = fields
        .next()
        .ok_or(TelemetryParseError::MalformedField("frag_cnt"))?;
    let _frag_num = fields
        .next()
        .ok_or(TelemetryParseError::MalformedField("frag_num"))?;
    let _seq_id = fields
        .next()
        .ok_or(TelemetryParseError::MalformedField("seq_id"))?;
    let _channel = fields
        .next()
        .ok_or(TelemetryParseError::MalformedField("channel"))?;
    let payload = fields
        .next()
        .ok_or(TelemetryParseError::MalformedField("ais_payload"))?;
    let fill_raw = fields
        .next()
        .ok_or(TelemetryParseError::MalformedField("ais_fill_bits"))?;

    if fill_raw.len() != 1 || !fill_raw[0].is_ascii_digit() {
        return Err(TelemetryParseError::MalformedField("ais_fill_bits"));
    }
    let fill_bits = (fill_raw[0] - b'0') as usize;
    if fill_bits > 5 || payload.is_empty() || payload.len() > 64 {
        return Err(TelemetryParseError::MalformedField("ais_payload"));
    }

    // Stack-allocated 6-bit symbol buffer (zero heap allocation!)
    let mut sixes = [0u8; 64];
    for (idx, &byte) in payload.iter().enumerate() {
        if !(48..=119).contains(&byte) || (88..=95).contains(&byte) {
            return Err(TelemetryParseError::MalformedField("ais_armor_char"));
        }
        let mut six = byte - 48;
        if six > 40 {
            six -= 8;
        }
        if six >= 64 {
            return Err(TelemetryParseError::MalformedField("ais_armor_range"));
        }
        sixes[idx] = six;
    }

    let total_bits = payload.len() * 6;
    if total_bits < fill_bits + 168 {
        return Err(TelemetryParseError::MalformedField("ais_bit_length"));
    }

    let msg_type = read_sixbit_u64(&sixes, 0, 6) as u8;
    if !(1..=3).contains(&msg_type) {
        return Err(TelemetryParseError::UnsupportedSentence);
    }
    let mmsi = read_sixbit_u64(&sixes, 8, 30) as u32;
    if mmsi == 0 {
        return Err(TelemetryParseError::OutOfRange("ais_zero_mmsi"));
    }
    let nav_status_id = read_sixbit_u64(&sixes, 38, 4) as u8;
    let sog_raw = read_sixbit_u64(&sixes, 50, 10);
    let lon_raw = read_sixbit_i32(&sixes, 61, 28);
    let lat_raw = read_sixbit_i32(&sixes, 89, 27);
    let cog_raw = read_sixbit_u64(&sixes, 116, 12);
    let heading_raw = read_sixbit_u64(&sixes, 128, 9) as u16;

    // ITU-R M.1371 unavailable sentinels: lon = 181 deg (0x6791AC0), lat = 91 deg (0x3412140)
    let lon_deg = f64::from(lon_raw) / 600_000.0;
    let lat_deg = f64::from(lat_raw) / 600_000.0;
    if lat_deg.abs() > 90.0 || lon_deg.abs() > 180.0 {
        return Err(TelemetryParseError::OutOfRange("ais_lat_lon"));
    }

    // sog_raw == 1023 means "not available" in ITU-R M.1371; 1022 = 102.2 kn -> rejected by ImpossibleSog!
    let sog_knots = if sog_raw == 1_023 {
        0.0
    } else {
        sog_raw as f64 / 10.0
    };
    let cog_deg = if cog_raw >= 3_600 {
        0.0
    } else {
        cog_raw as f64 / 10.0
    };

    validate_lat_lon_sog_cog(lat_deg, lon_deg, sog_knots, cog_deg)?;

    Ok(AisPositionZeroCopy {
        talker,
        raw_payload: payload,
        message_type: msg_type,
        nav_status_id,
        mmsi,
        lat_deg,
        lon_deg,
        sog_knots: sog_knots as f32,
        cog_deg: cog_deg as f32,
        heading_deg: heading_raw,
    })
}

/// Parses a single-fragment ITU-R M.1371 `!AIVDM` / `!AIVDO` Type 1/2/3 vessel position report.
pub fn parse_aivdm_position(sentence: &str) -> Result<AisVesselFix, TelemetryParseError> {
    let zc = parse_aivdm_zerocopy(sentence.as_bytes())?;
    Ok(AisVesselFix {
        message_type: zc.message_type,
        mmsi: zc.mmsi,
        lat_deg: zc.lat_deg,
        lon_deg: zc.lon_deg,
        sog_knots: f64::from(zc.sog_knots),
        cog_deg: f64::from(zc.cog_deg),
        heading_deg: zc.heading_deg,
    })
}

/// Parses an OpenSky ADS-B state vector from either 9-column CSV or an OpenSky JSON array row.
pub fn parse_opensky_adsb(line: &str) -> Result<AdsbTrackFix, TelemetryParseError> {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return Err(TelemetryParseError::EmptyInput);
    }

    let inner = if trimmed.starts_with('[') && trimmed.ends_with(']') {
        &trimmed[1..trimmed.len() - 1]
    } else {
        trimmed
    };

    let raw_fields: Vec<&str> = inner
        .split(',')
        .map(|s| s.trim().trim_matches('"'))
        .collect();

    let (icao, call, country, lon_s, lat_s, alt_s, vel_s, hdg_s, sqk_s) = if raw_fields.len() >= 15
    {
        (
            raw_fields[0],
            raw_fields[1],
            raw_fields[2],
            raw_fields[5],
            raw_fields[6],
            raw_fields[7],
            raw_fields[9],
            raw_fields[10],
            raw_fields[14],
        )
    } else if raw_fields.len() >= 9 {
        (
            raw_fields[0],
            raw_fields[1],
            raw_fields[2],
            raw_fields[3],
            raw_fields[4],
            raw_fields[5],
            raw_fields[6],
            raw_fields[7],
            raw_fields[8],
        )
    } else {
        return Err(TelemetryParseError::MalformedField("opensky_field_count"));
    };

    if icao.is_empty() {
        return Err(TelemetryParseError::MalformedField("icao24"));
    }
    let lon_deg: f64 = lon_s
        .parse()
        .map_err(|_| TelemetryParseError::MalformedField("lon_deg"))?;
    let lat_deg: f64 = lat_s
        .parse()
        .map_err(|_| TelemetryParseError::MalformedField("lat_deg"))?;
    if !lat_deg.is_finite() || !lon_deg.is_finite() || lat_deg.abs() > 90.0 || lon_deg.abs() > 180.0
    {
        return Err(TelemetryParseError::OutOfRange("adsb_lat_lon"));
    }
    let alt_m: f64 = alt_s.parse::<f64>().unwrap_or(0.0).max(0.0);
    let vel_mps: f64 = vel_s.parse::<f64>().unwrap_or(0.0).max(0.0);
    let heading_deg: f64 = hdg_s.parse().unwrap_or(0.0);
    let squawk: String = sqk_s.chars().filter(|c| c.is_ascii_digit()).collect();
    let squawk = if squawk.is_empty() {
        "1000".to_string()
    } else {
        squawk
    };
    let is_emergency = matches!(squawk.as_str(), "7500" | "7600" | "7700");

    Ok(AdsbTrackFix {
        icao24: icao.to_string(),
        callsign: if call.is_empty() {
            icao.to_ascii_uppercase()
        } else {
            call.to_string()
        },
        origin_country: country.to_string(),
        lon_deg,
        lat_deg,
        alt_m,
        vel_mps,
        heading_deg,
        squawk,
        is_emergency,
    })
}

fn verify_tle_checksum(line: &str) -> Result<(), TelemetryParseError> {
    if line.len() < 69 || !line.is_ascii() {
        return Err(TelemetryParseError::MalformedField("tle_line_length"));
    }
    let expected = line.as_bytes()[68]
        .checked_sub(b'0')
        .filter(|&d| d <= 9)
        .ok_or(TelemetryParseError::MissingOrBadChecksum)? as u32;
    let sum: u32 = line.as_bytes()[..68]
        .iter()
        .map(|&b| match b {
            b'0'..=b'9' => u32::from(b - b'0'),
            b'-' => 1,
            _ => 0,
        })
        .sum();
    if sum % 10 != expected {
        return Err(TelemetryParseError::MissingOrBadChecksum);
    }
    Ok(())
}

/// Parses and checksum-verifies a NORAD two-line element (TLE) record.
pub fn parse_norad_tle(
    name: &str,
    line1: &str,
    line2: &str,
) -> Result<TleOrbit, TelemetryParseError> {
    let l1 = line1.trim();
    let l2 = line2.trim();
    if l1.is_empty() || l2.is_empty() {
        return Err(TelemetryParseError::EmptyInput);
    }
    if !l1.starts_with('1') || !l2.starts_with('2') {
        return Err(TelemetryParseError::UnsupportedSentence);
    }
    verify_tle_checksum(l1)?;
    verify_tle_checksum(l2)?;

    let norad_id: u32 = l1[2..7]
        .trim()
        .parse()
        .map_err(|_| TelemetryParseError::MalformedField("tle_norad_id"))?;
    let inclination_deg: f64 = l2[8..16]
        .trim()
        .parse()
        .map_err(|_| TelemetryParseError::MalformedField("tle_inclination"))?;
    let raan_deg: f64 = l2[17..25]
        .trim()
        .parse()
        .map_err(|_| TelemetryParseError::MalformedField("tle_raan"))?;
    let ecc_str = format!("0.{}", l2[26..33].trim());
    let eccentricity: f64 = ecc_str
        .parse()
        .map_err(|_| TelemetryParseError::MalformedField("tle_eccentricity"))?;
    let arg_perigee_deg: f64 = l2[34..42]
        .trim()
        .parse()
        .map_err(|_| TelemetryParseError::MalformedField("tle_arg_perigee"))?;
    let mean_anomaly_deg: f64 = l2[43..51]
        .trim()
        .parse()
        .map_err(|_| TelemetryParseError::MalformedField("tle_mean_anomaly"))?;
    let mean_motion_rev_day: f64 = l2[52..63]
        .trim()
        .parse()
        .map_err(|_| TelemetryParseError::MalformedField("tle_mean_motion"))?;

    if !mean_motion_rev_day.is_finite() || mean_motion_rev_day <= 0.0 {
        return Err(TelemetryParseError::OutOfRange("tle_mean_motion"));
    }

    Ok(TleOrbit {
        name: name.trim().to_string(),
        norad_id,
        inclination_deg,
        raan_deg,
        eccentricity,
        arg_perigee_deg,
        mean_anomaly_deg,
        mean_motion_rev_day,
    })
}

impl TleOrbit {
    /// Propagates an analytical Keplerian sub-satellite point at `minutes_since_epoch`.
    #[must_use]
    pub fn propagate_subpoint(&self, minutes_since_epoch: f64) -> TleSubpoint {
        let rev_frac = (self.mean_motion_rev_day / 1_440.0) * minutes_since_epoch;
        let u_rad = (self.arg_perigee_deg + self.mean_anomaly_deg + rev_frac * 360.0).to_radians();
        let inc = self.inclination_deg.to_radians();

        let lat_rad = (inc.sin() * u_rad.sin()).clamp(-1.0, 1.0).asin();
        let lon_inertial =
            self.raan_deg.to_radians() + (inc.cos() * u_rad.sin()).atan2(u_rad.cos());
        let earth_rot = (minutes_since_epoch / 1_436.068) * 2.0 * std::f64::consts::PI;
        let mut lon_deg = (lon_inertial - earth_rot).to_degrees();
        lon_deg = (lon_deg + 180.0).rem_euclid(360.0) - 180.0;

        let n_rad_s = self.mean_motion_rev_day * 2.0 * std::f64::consts::PI / 86_400.0;
        let semi_major_km = (398_600.441_8_f64 / (n_rad_s * n_rad_s)).cbrt();
        let alt_km = (semi_major_km - 6_378.137).max(120.0);

        TleSubpoint {
            lat_deg: lat_rad.to_degrees(),
            lon_deg,
            alt_km,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    fn append_nmea_checksum(body: &str, prefix: char) -> String {
        let csum = body.bytes().fold(0u8, |acc, b| acc ^ b);
        format!("{prefix}{body}*{csum:02X}")
    }

    #[test]
    fn zerocopy_nmea_rmc_and_impossible_sog_validation() -> Result<(), TelemetryParseError> {
        let sentence = append_nmea_checksum(
            "GPRMC,082500.00,A,3811.7600,N,02650.1600,E,14.8,162.5,111125,,,A",
            '$',
        );
        let fix = parse_nmea_rmc_zerocopy(&sentence)?;
        assert_eq!(fix.utc_hhmmss, "082500.00");
        assert!((fix.lat_deg - 38.196).abs() < 1e-4);
        assert!((fix.lon_deg - 26.836).abs() < 1e-4);
        assert!((fix.sog_knots - 14.8).abs() < 1e-3);

        // Impossible SOG (> 65 knots) must be rejected
        let impossible_sog = append_nmea_checksum(
            "GPRMC,082500.00,A,3811.7600,N,02650.1600,E,94.2,162.5,111125,,,A",
            '$',
        );
        assert_eq!(
            parse_nmea_rmc_zerocopy(&impossible_sog),
            Err(TelemetryParseError::ImpossibleSog)
        );

        // CRC-16-CCITT frame check
        let payload = b"AIVDM_RAW_FRAME";
        let crc = crc16_ccitt(payload);
        verify_crc16_ccitt(payload, crc)?;
        assert_eq!(
            verify_crc16_ccitt(payload, crc ^ 0x00FF),
            Err(TelemetryParseError::BadCrc16)
        );

        Ok(())
    }

    #[test]
    fn parses_itu_aivdm_zerocopy_without_heap_alloc() -> Result<(), TelemetryParseError> {
        let raw = b"!AIVDM,1,1,,B,177KQJ5000G?tO`K>RA1wUbN0TKH,0*5C";
        let ais = parse_aivdm_zerocopy(raw)?;
        assert_eq!(ais.message_type, 1);
        assert_eq!(ais.mmsi, 477_553_000);
        assert!((ais.lon_deg - (-122.345_833)).abs() < 1e-4);
        assert!((ais.lat_deg - 47.582_833).abs() < 1e-4);
        Ok(())
    }

    proptest! {
        #[test]
        fn fuzz_arbitrary_bytes_never_panic_in_zerocopy_parsers(bytes in proptest::collection::vec(any::<u8>(), 0..256)) {
            let _ = parse_aivdm_zerocopy(&bytes);
            if let Ok(s) = std::str::from_utf8(&bytes) {
                let _ = parse_nmea_rmc_zerocopy(s);
                let _ = parse_nmea_gga(s);
                let _ = parse_opensky_adsb(s);
            }
        }
    }
}
