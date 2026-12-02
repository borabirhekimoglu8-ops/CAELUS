//! Capability-Sandboxed WASI 0.2 Ingest Component (`wit/caelus_ingest.wit`).
//! Zero host network imports, zero filesystem access, zero raw prose diagnostics.

#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]

wit_bindgen::generate!({
    path: "../../wit/caelus_ingest.wit",
    world: "caelus-ingest-plugin",
});

use caelus::ingest::types::{IngestError, Provenance, VesselPosition, WeatherObservation};
use exports::caelus::ingest::environment_parser::Guest as EnvironmentGuest;
use exports::caelus::ingest::nmea_ais_parser::Guest as NmeaAisGuest;
use h3o::{LatLng, Resolution};
use serde::Deserialize;
use sha2::{Digest, Sha256};

const PARSER_VERSION: &str = "caelus-wasi02-ingest-0.2.0";

struct CaelusWasiIngestComponent;

fn seal_provenance(source_uri: &str, observed_at_iso: &str, raw: &[u8]) -> Provenance {
    Provenance {
        source_uri: source_uri.to_string(),
        observed_at_iso: observed_at_iso.to_string(),
        sha256_hex: hex::encode(Sha256::digest(raw)),
        parser_version: PARSER_VERSION.to_string(),
    }
}

const fn verify_imo_mod10(imo: u32) -> bool {
    if imo < 1_000_000 || imo > 9_999_999 {
        return false;
    }
    let d1 = (imo / 1_000_000) % 10;
    let d2 = (imo / 100_000) % 10;
    let d3 = (imo / 10_000) % 10;
    let d4 = (imo / 1_000) % 10;
    let d5 = (imo / 100) % 10;
    let d6 = (imo / 10) % 10;
    let d7 = imo % 10;
    let weighted = d1 * 7 + d2 * 6 + d3 * 5 + d4 * 4 + d5 * 3 + d6 * 2;
    weighted % 10 == d7
}

fn verify_nmea_xor(sentence: &str) -> Result<&str, IngestError> {
    let trimmed = sentence.trim();
    if trimmed.len() < 5 || (!trimmed.starts_with('!') && !trimmed.starts_with('$')) {
        return Err(IngestError::MalformedFrame("NMEA_PREFIX".to_string()));
    }
    let star = trimmed.len() - 3;
    let bytes = trimmed.as_bytes();
    if bytes[star] != b'*' {
        return Err(IngestError::ChecksumMismatch("MISSING_STAR".to_string()));
    }
    let expected = u8::from_str_radix(&trimmed[star + 1..], 16)
        .map_err(|_| IngestError::ChecksumMismatch("HEX_CHECKSUM".to_string()))?;
    let body = &trimmed[1..star];
    let actual = body.bytes().fold(0u8, |acc, b| acc ^ b);
    if actual != expected {
        return Err(IngestError::ChecksumMismatch("XOR_MISMATCH".to_string()));
    }
    Ok(body)
}

fn read_sixbit_u64(sixes: &[u8], start_bit: usize, bit_len: usize) -> u64 {
    let mut val = 0u64;
    for offset in 0..bit_len {
        let pos = start_bit + offset;
        let sym = sixes[pos / 6];
        let shift = 5 - (pos % 6);
        val = (val << 1) | u64::from((sym >> shift) & 1);
    }
    val
}

fn read_sixbit_i32(sixes: &[u8], start_bit: usize, bit_len: usize) -> i32 {
    let raw = read_sixbit_u64(sixes, start_bit, bit_len);
    let sign = 1u64 << (bit_len - 1);
    if (raw & sign) != 0 {
        (raw | ((!0u64) << bit_len)) as i64 as i32
    } else {
        raw as i32
    }
}

fn parse_nmea_coord_deg(raw: &str, hemi: &str, is_lon: bool) -> Result<f64, IngestError> {
    let v: f64 = raw
        .parse()
        .map_err(|_| IngestError::MalformedFrame("COORD_NUM".to_string()))?;
    if !v.is_finite() || v < 0.0 {
        return Err(IngestError::MalformedFrame("COORD_NEG".to_string()));
    }
    let deg_part = (v / 100.0).floor();
    let min_part = v - deg_part * 100.0;
    if min_part >= 60.0 {
        return Err(IngestError::SchemaViolation("NMEA_MINUTES".to_string()));
    }
    let mut deg = deg_part + min_part / 60.0;
    match (is_lon, hemi) {
        (false, "N") | (true, "E") => {}
        (false, "S") | (true, "W") => deg = -deg,
        _ => return Err(IngestError::MalformedFrame("HEMISPHERE".to_string())),
    }
    let bound = if is_lon { 180.0 } else { 90.0 };
    if deg.abs() > bound {
        return Err(IngestError::SchemaViolation("COORD_BOUNDS".to_string()));
    }
    Ok(deg)
}

impl NmeaAisGuest for CaelusWasiIngestComponent {
    fn parse_ais_batch(
        raw_lines: Vec<String>,
        observed_at_iso: String,
    ) -> Result<Vec<VesselPosition>, IngestError> {
        let mut out = Vec::with_capacity(raw_lines.len());
        for raw in raw_lines {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                continue;
            }
            let (imo_opt, sentence) = if let Some(rest) = trimmed.strip_prefix("IMO=") {
                let Some((imo_s, tail)) = rest.split_once(';') else {
                    return Err(IngestError::MalformedFrame("IMO_TAG".to_string()));
                };
                let imo_val: u32 = imo_s
                    .parse()
                    .map_err(|_| IngestError::MalformedFrame("IMO_U32".to_string()))?;
                if !verify_imo_mod10(imo_val) {
                    return Err(IngestError::InvalidImoCheckDigit(imo_val));
                }
                (Some(imo_val), tail.trim())
            } else {
                (None, trimmed)
            };

            let body = verify_nmea_xor(sentence)?;
            if sentence.starts_with('!') {
                let fields: Vec<&str> = body.split(',').collect();
                if fields.len() < 7 || (fields[0] != "AIVDM" && fields[0] != "AIVDO") {
                    return Err(IngestError::MalformedFrame("AIVDM_FIELDS".to_string()));
                }
                let payload = fields[5].as_bytes();
                if payload.is_empty() || payload.len() > 64 {
                    return Err(IngestError::MalformedFrame("AIS_PAYLOAD_LEN".to_string()));
                }
                let mut sixes = [0u8; 64];
                for (i, &b) in payload.iter().enumerate() {
                    if !(48..=119).contains(&b) || (88..=95).contains(&b) {
                        return Err(IngestError::MalformedFrame("AIS_ARMOR".to_string()));
                    }
                    let mut s = b - 48;
                    if s > 40 {
                        s -= 8;
                    }
                    sixes[i] = s;
                }
                if payload.len() * 6 < 168 {
                    return Err(IngestError::MalformedFrame("AIS_BITS".to_string()));
                }
                let msg_type = read_sixbit_u64(&sixes, 0, 6) as u8;
                if !(1..=3).contains(&msg_type) {
                    return Err(IngestError::MalformedFrame("AIS_MSG_TYPE".to_string()));
                }
                let mmsi = read_sixbit_u64(&sixes, 8, 30) as u32;
                let nav_status = read_sixbit_u64(&sixes, 38, 4) as u8;
                let sog_raw = read_sixbit_u64(&sixes, 50, 10);
                let lon_deg = f64::from(read_sixbit_i32(&sixes, 61, 28)) / 600_000.0;
                let lat_deg = f64::from(read_sixbit_i32(&sixes, 89, 27)) / 600_000.0;
                let cog_raw = read_sixbit_u64(&sixes, 116, 12);
                let hdg_raw = read_sixbit_u64(&sixes, 128, 9) as u16;

                let ll = LatLng::new(lat_deg, lon_deg)
                    .map_err(|_| IngestError::SchemaViolation("AIS_LATLON".to_string()))?;
                let sog_knots = if sog_raw == 1_023 {
                    0.0
                } else {
                    (sog_raw as f32) / 10.0
                };
                if sog_knots > 65.0 {
                    return Err(IngestError::SchemaViolation("AIS_SOG_CAP".to_string()));
                }
                let cog_deg = if cog_raw >= 3_600 {
                    0.0
                } else {
                    (cog_raw as f32) / 10.0
                };
                let true_heading_deg = if hdg_raw < 360 {
                    Some(f32::from(hdg_raw))
                } else {
                    None
                };
                out.push(VesselPosition {
                    imo: imo_opt,
                    mmsi,
                    lat_deg,
                    lon_deg,
                    sog_knots,
                    cog_deg,
                    true_heading_deg,
                    nav_status,
                    h3_cell_res9: u64::from(ll.to_cell(Resolution::Nine)),
                    prov: seal_provenance("WASI_INGEST://ais", &observed_at_iso, raw.as_bytes()),
                });
            } else {
                let fields: Vec<&str> = body.split(',').collect();
                if fields.len() < 9 || (fields[0] != "GPRMC" && fields[0] != "GNRMC") {
                    return Err(IngestError::MalformedFrame("RMC_FIELDS".to_string()));
                }
                if fields[2] != "A" {
                    return Err(IngestError::MalformedFrame("RMC_INACTIVE".to_string()));
                }
                let lat_deg = parse_nmea_coord_deg(fields[3], fields[4], false)?;
                let lon_deg = parse_nmea_coord_deg(fields[5], fields[6], true)?;
                let sog_knots: f32 = if fields[7].is_empty() {
                    0.0
                } else {
                    fields[7]
                        .parse()
                        .map_err(|_| IngestError::MalformedFrame("RMC_SOG".to_string()))?
                };
                let cog_deg: f32 = if fields[8].is_empty() {
                    0.0
                } else {
                    fields[8]
                        .parse()
                        .map_err(|_| IngestError::MalformedFrame("RMC_COG".to_string()))?
                };
                let ll = LatLng::new(lat_deg, lon_deg)
                    .map_err(|_| IngestError::SchemaViolation("RMC_LATLON".to_string()))?;
                out.push(VesselPosition {
                    imo: imo_opt,
                    mmsi: 0,
                    lat_deg,
                    lon_deg,
                    sog_knots,
                    cog_deg,
                    true_heading_deg: None,
                    nav_status: 0,
                    h3_cell_res9: u64::from(ll.to_cell(Resolution::Nine)),
                    prov: seal_provenance(
                        "WASI_INGEST://nmea0183",
                        &observed_at_iso,
                        raw.as_bytes(),
                    ),
                });
            }
        }
        Ok(out)
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct MetoceanInput {
    lat_deg: f64,
    lon_deg: f64,
    wind_speed_knots: f32,
    wind_dir_deg: f32,
    significant_wave_height_m: f32,
    visibility_nm: f32,
}

impl EnvironmentGuest for CaelusWasiIngestComponent {
    fn parse_metocean_frame(
        payload: Vec<u8>,
        observed_at_iso: String,
    ) -> Result<Vec<WeatherObservation>, IngestError> {
        if payload.is_empty() {
            return Err(IngestError::MalformedFrame("EMPTY_PAYLOAD".to_string()));
        }
        let rows: Vec<MetoceanInput> = serde_json::from_slice(&payload)
            .map_err(|_| IngestError::SchemaViolation("METOCEAN_SCHEMA".to_string()))?;
        let mut out = Vec::with_capacity(rows.len());
        for r in rows {
            if !r.wind_speed_knots.is_finite()
                || r.wind_speed_knots < 0.0
                || !r.wind_dir_deg.is_finite()
                || !(0.0..=360.0).contains(&r.wind_dir_deg)
                || !r.significant_wave_height_m.is_finite()
                || r.significant_wave_height_m < 0.0
                || !r.visibility_nm.is_finite()
                || r.visibility_nm < 0.0
            {
                return Err(IngestError::SchemaViolation("METOCEAN_RANGE".to_string()));
            }
            let ll = LatLng::new(r.lat_deg, r.lon_deg)
                .map_err(|_| IngestError::SchemaViolation("METOCEAN_LATLON".to_string()))?;
            out.push(WeatherObservation {
                h3_cell_res6: u64::from(ll.to_cell(Resolution::Six)),
                wind_speed_knots: r.wind_speed_knots,
                wind_dir_deg: r.wind_dir_deg,
                significant_wave_height_m: r.significant_wave_height_m,
                visibility_nm: r.visibility_nm,
                prov: seal_provenance("WASI_INGEST://metocean", &observed_at_iso, &payload),
            });
        }
        Ok(out)
    }
}

export!(CaelusWasiIngestComponent);
