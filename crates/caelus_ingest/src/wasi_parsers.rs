//! Multi-Modal Offline Parsers conforming to `wit/caelus_ingest.wit` (`00_MASTER_PROMPT_CARBON.md` §2):
//! - NMEA-0183 (`$GPRMC`/`$GNRMC`) & NMEA-2000 (`PGN 129025` Position Rapid Update, `1e-7 deg`)
//! - AIS (`ITU-R M.1371` `!AIVDM`/`!AIVDO` + 7-digit IMO modulo-10 check-digit verification)
//! - Metocean Environment Frames (`H3 res6`, wind, significant wave height, visibility NM)
//! - OpenSky ADS-B State Vectors
//! - USGS Seismic / Tsunami GeoJSON Features
//! - OpenSanctions / OSINT Entity & Vessel Screening JSONL
//! - MobilityData GTFS (`stops.txt`) Ferry & Intermodal Pier Stops

use caelus_core::telemetry_parsers::{
    parse_aivdm_zerocopy, parse_nmea_rmc_zerocopy, parse_opensky_adsb, TelemetryParseError,
};
use caelus_core::units::{lat_lon_to_h3_u64, validate_imo_number};
use h3o::Resolution;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

pub const INGEST_PARSER_VERSION: &str = "caelus-ingest-wasi-0.2.0";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WitProvenance {
    pub source_uri: String,
    pub observed_at_iso: String,
    pub sha256_hex: String,
    pub parser_version: String,
}

impl WitProvenance {
    #[must_use]
    pub fn seal(source_uri: &str, observed_at_iso: &str, raw_bytes: &[u8]) -> Self {
        Self {
            source_uri: source_uri.to_string(),
            observed_at_iso: observed_at_iso.to_string(),
            sha256_hex: hex::encode(Sha256::digest(raw_bytes)),
            parser_version: INGEST_PARSER_VERSION.to_string(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WitVesselPosition {
    pub imo: Option<u32>,
    pub mmsi: u32,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub sog_knots: f32,
    pub cog_deg: f32,
    pub true_heading_deg: Option<f32>,
    pub nav_status: u8,
    pub h3_cell_res9: u64,
    pub prov: WitProvenance,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WitWeatherObservation {
    pub h3_cell_res6: u64,
    pub wind_speed_knots: f32,
    pub wind_dir_deg: f32,
    pub significant_wave_height_m: f32,
    pub visibility_nm: f32,
    pub prov: WitProvenance,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum WitIngestError {
    ChecksumMismatch(String),
    InvalidImoCheckDigit(u32),
    MalformedFrame(String),
    SchemaViolation(String),
}

/// Parses an NMEA-2000 PGN 129025 (Position, Rapid Update) 8-byte little-endian CAN payload
/// (`latitude_1e7: i32`, `longitude_1e7: i32`) into `(lat_deg, lon_deg, h3_res9)`.
pub fn parse_nmea2000_pgn129025(frame_8b: &[u8]) -> Result<(f64, f64, u64), WitIngestError> {
    if frame_8b.len() != 8 {
        return Err(WitIngestError::MalformedFrame(
            "N2K_PGN129025_LEN".to_string(),
        ));
    }
    let lat_raw = i32::from_le_bytes([frame_8b[0], frame_8b[1], frame_8b[2], frame_8b[3]]);
    let lon_raw = i32::from_le_bytes([frame_8b[4], frame_8b[5], frame_8b[6], frame_8b[7]]);
    // NMEA-2000 0x7FFFFFFF sentinel means "data not available"
    if lat_raw == i32::MAX || lon_raw == i32::MAX {
        return Err(WitIngestError::MalformedFrame(
            "N2K_SENTINEL_UNAVAILABLE".to_string(),
        ));
    }
    let lat_deg = f64::from(lat_raw) * 1e-7;
    let lon_deg = f64::from(lon_raw) * 1e-7;
    let h3_res9 = lat_lon_to_h3_u64(lat_deg, lon_deg, Resolution::Nine)
        .map_err(|_| WitIngestError::SchemaViolation("N2K_COORD_BOUNDS".to_string()))?;
    Ok((lat_deg, lon_deg, h3_res9))
}

/// Host-side reference implementation of `nmea-ais-parser::parse-ais-batch` (`wit/caelus_ingest.wit`).
/// Supports `!AIVDM`/`!AIVDO` (with optional `IMO=<u32>;` prefix tag) and `$GPRMC`/`$GNRMC`.
pub fn parse_ais_batch_contract(
    raw_lines: &[String],
    observed_at_iso: &str,
) -> Result<Vec<WitVesselPosition>, WitIngestError> {
    let mut out = Vec::with_capacity(raw_lines.len());
    for raw in raw_lines {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        // Optional `IMO=9552070;!AIVDM,...` metadata prefix for static+dynamic correlation
        let (imo_opt, sentence) = if let Some(rest) = trimmed.strip_prefix("IMO=") {
            let Some((imo_str, tail)) = rest.split_once(';') else {
                return Err(WitIngestError::MalformedFrame(
                    "IMO_TAG_DELIMITER".to_string(),
                ));
            };
            let raw_imo: u32 = imo_str
                .parse()
                .map_err(|_| WitIngestError::MalformedFrame("IMO_NOT_U32".to_string()))?;
            let valid_imo = validate_imo_number(raw_imo)
                .map_err(|_| WitIngestError::InvalidImoCheckDigit(raw_imo))?;
            (Some(valid_imo), tail.trim())
        } else {
            (None, trimmed)
        };

        if sentence.starts_with('!') {
            let ais = parse_aivdm_zerocopy(sentence.as_bytes()).map_err(map_telemetry_err)?;
            let h3_cell_res9 = lat_lon_to_h3_u64(ais.lat_deg, ais.lon_deg, Resolution::Nine)
                .map_err(|_| WitIngestError::SchemaViolation("AIS_H3_BOUNDS".to_string()))?;
            let true_heading_deg = if ais.heading_deg < 360 {
                Some(f32::from(ais.heading_deg))
            } else {
                None
            };
            out.push(WitVesselPosition {
                imo: imo_opt,
                mmsi: ais.mmsi,
                lat_deg: ais.lat_deg,
                lon_deg: ais.lon_deg,
                sog_knots: ais.sog_knots,
                cog_deg: ais.cog_deg,
                true_heading_deg,
                nav_status: ais.nav_status_id,
                h3_cell_res9,
                prov: WitProvenance::seal("LIVE_TELEMETRY://ais", observed_at_iso, raw.as_bytes()),
            });
        } else if sentence.starts_with('$') {
            let rmc = parse_nmea_rmc_zerocopy(sentence).map_err(map_telemetry_err)?;
            let h3_cell_res9 = lat_lon_to_h3_u64(rmc.lat_deg, rmc.lon_deg, Resolution::Nine)
                .map_err(|_| WitIngestError::SchemaViolation("NMEA_H3_BOUNDS".to_string()))?;
            out.push(WitVesselPosition {
                imo: imo_opt,
                mmsi: 0,
                lat_deg: rmc.lat_deg,
                lon_deg: rmc.lon_deg,
                sog_knots: rmc.sog_knots,
                cog_deg: rmc.cog_deg,
                true_heading_deg: None,
                nav_status: 0,
                h3_cell_res9,
                prov: WitProvenance::seal(
                    "LIVE_TELEMETRY://nmea0183",
                    observed_at_iso,
                    raw.as_bytes(),
                ),
            });
        } else {
            return Err(WitIngestError::MalformedFrame(
                "UNRECOGNIZED_NMEA_AIS_PREFIX".to_string(),
            ));
        }
    }
    Ok(out)
}

fn map_telemetry_err(e: TelemetryParseError) -> WitIngestError {
    match e {
        TelemetryParseError::MissingOrBadChecksum | TelemetryParseError::BadCrc16 => {
            WitIngestError::ChecksumMismatch("NMEA_XOR_OR_CRC16".to_string())
        }
        TelemetryParseError::OutOfRange(f) => WitIngestError::SchemaViolation(f.to_string()),
        TelemetryParseError::ImpossibleSog => {
            WitIngestError::SchemaViolation("IMPOSSIBLE_SOG".to_string())
        }
        _ => WitIngestError::MalformedFrame("NMEA_AIS_FRAME".to_string()),
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawMetoceanCell {
    lat_deg: f64,
    lon_deg: f64,
    wind_speed_knots: f32,
    wind_dir_deg: f32,
    significant_wave_height_m: f32,
    visibility_nm: f32,
}

/// Host-side reference implementation of `environment-parser::parse-metocean-frame` (`wit/caelus_ingest.wit`).
pub fn parse_metocean_frame_contract(
    payload: &[u8],
    observed_at_iso: &str,
) -> Result<Vec<WitWeatherObservation>, WitIngestError> {
    if payload.is_empty() {
        return Err(WitIngestError::MalformedFrame("EMPTY_METOCEAN".to_string()));
    }
    let cells: Vec<RawMetoceanCell> = serde_json::from_slice(payload)
        .map_err(|_| WitIngestError::SchemaViolation("METOCEAN_JSON_SCHEMA".to_string()))?;
    let mut out = Vec::with_capacity(cells.len());
    for c in cells {
        if !c.wind_speed_knots.is_finite()
            || c.wind_speed_knots < 0.0
            || !c.wind_dir_deg.is_finite()
            || !(0.0..=360.0).contains(&c.wind_dir_deg)
            || !c.significant_wave_height_m.is_finite()
            || c.significant_wave_height_m < 0.0
            || !c.visibility_nm.is_finite()
            || c.visibility_nm < 0.0
        {
            return Err(WitIngestError::SchemaViolation(
                "METOCEAN_BOUNDS".to_string(),
            ));
        }
        let h3_cell_res6 = lat_lon_to_h3_u64(c.lat_deg, c.lon_deg, Resolution::Six)
            .map_err(|_| WitIngestError::SchemaViolation("METOCEAN_COORD".to_string()))?;
        out.push(WitWeatherObservation {
            h3_cell_res6,
            wind_speed_knots: c.wind_speed_knots,
            wind_dir_deg: c.wind_dir_deg,
            significant_wave_height_m: c.significant_wave_height_m,
            visibility_nm: c.visibility_nm,
            prov: WitProvenance::seal("LIVE_TELEMETRY://metocean", observed_at_iso, payload),
        });
    }
    Ok(out)
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UsgsSeismicTsunamiRecord {
    pub event_id: String,
    pub magnitude: f64,
    pub depth_km: f64,
    pub tsunami_alert: bool,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub h3_cell_res6: u64,
    pub prov: WitProvenance,
}

/// Parses USGS GeoJSON `FeatureCollection` seismic/tsunami coastal events fail-closed.
pub fn parse_usgs_seismic_geojson(
    payload: &[u8],
    observed_at_iso: &str,
) -> Result<Vec<UsgsSeismicTsunamiRecord>, WitIngestError> {
    let root: serde_json::Value = serde_json::from_slice(payload)
        .map_err(|_| WitIngestError::MalformedFrame("USGS_JSON".to_string()))?;
    let features = root
        .get("features")
        .and_then(serde_json::Value::as_array)
        .ok_or_else(|| WitIngestError::SchemaViolation("USGS_MISSING_FEATURES".to_string()))?;

    let mut out = Vec::with_capacity(features.len());
    for feat in features {
        let id = feat
            .get("id")
            .and_then(serde_json::Value::as_str)
            .ok_or_else(|| WitIngestError::SchemaViolation("USGS_ID".to_string()))?;
        let props = feat
            .get("properties")
            .ok_or_else(|| WitIngestError::SchemaViolation("USGS_PROPS".to_string()))?;
        let mag = props
            .get("mag")
            .and_then(serde_json::Value::as_f64)
            .ok_or_else(|| WitIngestError::SchemaViolation("USGS_MAG".to_string()))?;
        let tsunami_flag = props
            .get("tsunami")
            .and_then(serde_json::Value::as_i64)
            .unwrap_or(0)
            > 0;
        let coords = feat
            .get("geometry")
            .and_then(|g| g.get("coordinates"))
            .and_then(serde_json::Value::as_array)
            .ok_or_else(|| WitIngestError::SchemaViolation("USGS_COORDS".to_string()))?;
        if coords.len() < 3 {
            return Err(WitIngestError::SchemaViolation(
                "USGS_COORD_ARITY".to_string(),
            ));
        }
        let lon_deg = coords[0]
            .as_f64()
            .ok_or_else(|| WitIngestError::SchemaViolation("USGS_LON".to_string()))?;
        let lat_deg = coords[1]
            .as_f64()
            .ok_or_else(|| WitIngestError::SchemaViolation("USGS_LAT".to_string()))?;
        let depth_km = coords[2]
            .as_f64()
            .ok_or_else(|| WitIngestError::SchemaViolation("USGS_DEPTH".to_string()))?;
        let h3_cell_res6 = lat_lon_to_h3_u64(lat_deg, lon_deg, Resolution::Six)
            .map_err(|_| WitIngestError::SchemaViolation("USGS_H3".to_string()))?;

        out.push(UsgsSeismicTsunamiRecord {
            event_id: id.to_string(),
            magnitude: mag,
            depth_km,
            tsunami_alert: tsunami_flag,
            lat_deg,
            lon_deg,
            h3_cell_res6,
            prov: WitProvenance::seal("OSINT://usgs_seismic", observed_at_iso, payload),
        });
    }
    Ok(out)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenSanctionsEntityRecord {
    pub entity_id: String,
    pub schema_kind: String,
    pub caption: String,
    pub imo: Option<u32>,
    pub datasets: Vec<String>,
    pub prov: WitProvenance,
}

/// Parses OpenSanctions FollowTheMoney (`FtM`) JSONL rows with strict IMO check-digit validation.
pub fn parse_opensanctions_jsonl(
    jsonl_text: &str,
    observed_at_iso: &str,
) -> Result<Vec<OpenSanctionsEntityRecord>, WitIngestError> {
    let mut out = Vec::new();
    for line in jsonl_text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let val: serde_json::Value = serde_json::from_str(trimmed)
            .map_err(|_| WitIngestError::MalformedFrame("OPENSANCTIONS_JSONL".to_string()))?;
        let id = val
            .get("id")
            .and_then(serde_json::Value::as_str)
            .ok_or_else(|| WitIngestError::SchemaViolation("OSINT_MISSING_ID".to_string()))?;
        let schema = val
            .get("schema")
            .and_then(serde_json::Value::as_str)
            .ok_or_else(|| WitIngestError::SchemaViolation("OSINT_MISSING_SCHEMA".to_string()))?;
        let caption = val
            .get("caption")
            .and_then(serde_json::Value::as_str)
            .unwrap_or(id);

        let imo = if let Some(imo_arr) = val
            .get("properties")
            .and_then(|p| p.get("imoNumber"))
            .and_then(serde_json::Value::as_array)
        {
            if let Some(first_str) = imo_arr.first().and_then(serde_json::Value::as_str) {
                let digits = first_str
                    .trim()
                    .strip_prefix("IMO")
                    .unwrap_or(first_str)
                    .trim();
                let parsed: u32 = digits
                    .parse()
                    .map_err(|_| WitIngestError::MalformedFrame("OSINT_IMO_PARSE".to_string()))?;
                let verified = validate_imo_number(parsed)
                    .map_err(|_| WitIngestError::InvalidImoCheckDigit(parsed))?;
                Some(verified)
            } else {
                None
            }
        } else {
            None
        };

        let datasets = val
            .get("datasets")
            .and_then(serde_json::Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter_map(|x| x.as_str().map(str::to_string))
                    .collect()
            })
            .unwrap_or_default();

        out.push(OpenSanctionsEntityRecord {
            entity_id: id.to_string(),
            schema_kind: schema.to_string(),
            caption: caption.to_string(),
            imo,
            datasets,
            prov: WitProvenance::seal("OSINT://opensanctions", observed_at_iso, trimmed.as_bytes()),
        });
    }
    Ok(out)
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GtfsStopRecord {
    pub stop_id: String,
    pub stop_name: String,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub h3_cell_res9: u64,
    pub prov: WitProvenance,
}

/// Parses MobilityData GTFS `stops.txt` (`stop_id,stop_name,stop_lat,stop_lon`) fail-closed.
pub fn parse_gtfs_stops_csv(
    csv_text: &str,
    observed_at_iso: &str,
) -> Result<Vec<GtfsStopRecord>, WitIngestError> {
    let mut lines = csv_text.lines().filter(|l| !l.trim().is_empty());
    let header_line = lines
        .next()
        .ok_or_else(|| WitIngestError::MalformedFrame("GTFS_EMPTY".to_string()))?;
    let headers: Vec<&str> = header_line.split(',').map(str::trim).collect();
    let idx_id = headers
        .iter()
        .position(|&h| h == "stop_id")
        .ok_or_else(|| WitIngestError::SchemaViolation("GTFS_MISSING_STOP_ID".to_string()))?;
    let idx_name = headers
        .iter()
        .position(|&h| h == "stop_name")
        .ok_or_else(|| WitIngestError::SchemaViolation("GTFS_MISSING_STOP_NAME".to_string()))?;
    let idx_lat = headers
        .iter()
        .position(|&h| h == "stop_lat")
        .ok_or_else(|| WitIngestError::SchemaViolation("GTFS_MISSING_STOP_LAT".to_string()))?;
    let idx_lon = headers
        .iter()
        .position(|&h| h == "stop_lon")
        .ok_or_else(|| WitIngestError::SchemaViolation("GTFS_MISSING_STOP_LON".to_string()))?;

    let min_cols = idx_id.max(idx_name).max(idx_lat).max(idx_lon) + 1;
    let mut out = Vec::new();
    for row in lines {
        let cols: Vec<&str> = row.split(',').map(|c| c.trim().trim_matches('"')).collect();
        if cols.len() < min_cols {
            return Err(WitIngestError::MalformedFrame(
                "GTFS_TRUNCATED_ROW".to_string(),
            ));
        }
        let lat_deg: f64 = cols[idx_lat]
            .parse()
            .map_err(|_| WitIngestError::SchemaViolation("GTFS_LAT".to_string()))?;
        let lon_deg: f64 = cols[idx_lon]
            .parse()
            .map_err(|_| WitIngestError::SchemaViolation("GTFS_LON".to_string()))?;
        let h3_cell_res9 = lat_lon_to_h3_u64(lat_deg, lon_deg, Resolution::Nine)
            .map_err(|_| WitIngestError::SchemaViolation("GTFS_COORD_BOUNDS".to_string()))?;
        out.push(GtfsStopRecord {
            stop_id: cols[idx_id].to_string(),
            stop_name: cols[idx_name].to_string(),
            lat_deg,
            lon_deg,
            h3_cell_res9,
            prov: WitProvenance::seal("OSINT://mobilitydata_gtfs", observed_at_iso, row.as_bytes()),
        });
    }
    Ok(out)
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VerifiedAdsbObservation {
    pub icao24: String,
    pub callsign: String,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub alt_m: f64,
    pub h3_cell_res7: u64,
    pub is_emergency: bool,
    pub prov: WitProvenance,
}

/// Parses OpenSky ADS-B state vectors with H3 `res7` indexing and `WitProvenance`.
pub fn parse_opensky_adsb_batch(
    lines: &[String],
    observed_at_iso: &str,
) -> Result<Vec<VerifiedAdsbObservation>, WitIngestError> {
    let mut out = Vec::with_capacity(lines.len());
    for line in lines {
        if line.trim().is_empty() {
            continue;
        }
        let fix = parse_opensky_adsb(line).map_err(map_telemetry_err)?;
        let h3_cell_res7 = lat_lon_to_h3_u64(fix.lat_deg, fix.lon_deg, Resolution::Seven)
            .map_err(|_| WitIngestError::SchemaViolation("ADSB_H3_BOUNDS".to_string()))?;
        out.push(VerifiedAdsbObservation {
            icao24: fix.icao24,
            callsign: fix.callsign,
            lat_deg: fix.lat_deg,
            lon_deg: fix.lon_deg,
            alt_m: fix.alt_m,
            h3_cell_res7,
            is_emergency: fix.is_emergency,
            prov: WitProvenance::seal(
                "LIVE_TELEMETRY://opensky_adsb",
                observed_at_iso,
                line.as_bytes(),
            ),
        });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn multimodal_nmea_n2k_ais_usgs_opensanctions_adsb_and_gtfs_parse_deterministically(
    ) -> Result<(), WitIngestError> {
        // 1. NMEA-2000 PGN 129025 binary frame (37.9420000 N, 23.6420000 E)
        let mut pgn = [0u8; 8];
        pgn[0..4].copy_from_slice(&379_420_000i32.to_le_bytes());
        pgn[4..8].copy_from_slice(&236_420_000i32.to_le_bytes());
        let (lat, lon, h3) = parse_nmea2000_pgn129025(&pgn)?;
        assert!((lat - 37.942).abs() < 1e-6);
        assert!((lon - 23.642).abs() < 1e-6);
        assert_ne!(h3, 0);

        // 2. AIS / NMEA batch with valid & invalid IMO check digit
        let body = "GPRMC,082500.00,A,3811.7600,N,02650.1600,E,14.8,162.5,111125,,,A";
        let csum = body.bytes().fold(0u8, |a, b| a ^ b);
        let tagged = format!("IMO=9552070;${body}*{csum:02X}");
        let positions = parse_ais_batch_contract(&[tagged], "2026-12-02T12:00:00Z")?;
        assert_eq!(positions.len(), 1);
        assert_eq!(positions[0].imo, Some(9552070));

        let bad_imo = format!("IMO=9552071;${body}*{csum:02X}");
        assert_eq!(
            parse_ais_batch_contract(&[bad_imo], "2026-12-02T12:00:00Z"),
            Err(WitIngestError::InvalidImoCheckDigit(9552071))
        );

        // 3. Metocean frame
        let wx = parse_metocean_frame_contract(
            br#"[{"lat_deg":37.94,"lon_deg":23.64,"wind_speed_knots":18.5,"wind_dir_deg":310.0,"significant_wave_height_m":1.2,"visibility_nm":5.0}]"#,
            "2026-12-02T12:00:00Z",
        )?;
        assert_eq!(wx.len(), 1);

        // 4. USGS GeoJSON
        let usgs = parse_usgs_seismic_geojson(
            br#"{"type":"FeatureCollection","features":[{"id":"us7000abcd","properties":{"mag":5.4,"tsunami":1},"geometry":{"coordinates":[26.85,37.82,12.5]}}]}"#,
            "2026-12-02T12:00:00Z",
        )?;
        assert_eq!(usgs.len(), 1);
        assert!(usgs[0].tsunami_alert);

        // 5. OpenSanctions JSONL
        let osint = parse_opensanctions_jsonl(
            r#"{"id":"nk-vessel-1","schema":"Vessel","caption":"OCEAN CARRIER","properties":{"imoNumber":["IMO9552070"]},"datasets":["eu_fsf"]}"#,
            "2026-12-02T12:00:00Z",
        )?;
        assert_eq!(osint[0].imo, Some(9552070));

        // 6. MobilityData GTFS stops.txt
        let gtfs = parse_gtfs_stops_csv(
            "stop_id,stop_name,stop_lat,stop_lon\nPIR-E2,Piraeus Gate E2,37.9425,23.6418\n",
            "2026-12-02T12:00:00Z",
        )?;
        assert_eq!(gtfs.len(), 1);

        // 7. OpenSky ADS-B
        let adsb = parse_opensky_adsb_batch(
            &["4baa12,THY123,Turkey,27.15,38.42,3200,195.0,180.0,1000".to_string()],
            "2026-12-02T12:00:00Z",
        )?;
        assert_eq!(adsb.len(), 1);
        Ok(())
    }
}
