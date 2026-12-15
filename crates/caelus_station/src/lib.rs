#![forbid(unsafe_code)]
#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]
#![deny(dead_code, unused_imports)]

//! `caelus_station` — Headless Linux / Raspberry Pi / Local AIS Receiver Forwarder for CAELUS Ağı.
//!
//! - Generates and stores an Ed25519 identity locally using `caelus_vault` (`libcrux_ed25519`, F*-verified).
//! - Listens on a local UDP socket for NMEA 0183 `!AIVDM`/`!AIVDO` sentences streamed from an
//!   external user-installed receiver (such as `AIS-catcher` running in a separate process — never
//!   linked or bundled because AIS-catcher is GPL-3.0).
//! - Validates NMEA XOR checksums, batches up to 500 sentences, compresses with gzip (`flate2`),
//!   signs the canonical digest with Ed25519, and posts outbound-only HTTPS batches to
//!   `POST /api/v1/network/ingest`.

use caelus_vault::{ed25519_public_from_seed, ed25519_sign_verified, ed25519_verify_verified};
use chrono::Utc;
use flate2::write::GzEncoder;
use flate2::Compression;
use rand::rngs::OsRng;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::Write;
use std::path::Path;
use thiserror::Error;
use zeroize::Zeroizing;

pub const MAX_BATCH_SENTENCES: usize = 500;
pub const STATION_USER_AGENT: &str = "caelus-station/0.4.0 (+https://caelusmaritime.dev)";

#[derive(Debug, Error)]
pub enum StationError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("JSON error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("HTTP error: {0}")]
    Http(#[from] reqwest::Error),
    #[error("Invalid key file format: {0}")]
    InvalidKey(String),
    #[error("Cryptographic operation failed: {0}")]
    Crypto(String),
    #[error("Server rejected request ({status}): {body}")]
    ServerRejected { status: u16, body: String },
    #[error("Invalid argument: {0}")]
    InvalidArg(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct StoredKeyFile {
    version: u8,
    station_id: String,
    pubkey_hex: String,
    seed_hex: String,
    created_utc: String,
}

#[derive(Clone)]
pub struct StationIdentity {
    seed: Zeroizing<[u8; 32]>,
    pub pubkey_bytes: [u8; 32],
    pub pubkey_hex: String,
    pub station_id: String,
}

impl StationIdentity {
    pub fn generate() -> Self {
        let mut raw = Zeroizing::new([0u8; 32]);
        OsRng.fill_bytes(&mut raw[..]);
        Self::from_seed(raw)
    }

    pub fn from_seed(seed: Zeroizing<[u8; 32]>) -> Self {
        let pubkey_bytes = ed25519_public_from_seed(&seed);
        let pubkey_hex = hex::encode(pubkey_bytes);
        let station_id = derive_station_id(&pubkey_hex);
        Self {
            seed,
            pubkey_bytes,
            pubkey_hex,
            station_id,
        }
    }

    pub fn load_or_create(path: &Path) -> Result<Self, StationError> {
        if path.exists() {
            return Self::load(path);
        }
        let id = Self::generate();
        id.save(path)?;
        Ok(id)
    }

    pub fn load(path: &Path) -> Result<Self, StationError> {
        let text = std::fs::read_to_string(path)?;
        let parsed: StoredKeyFile = serde_json::from_str(&text)?;
        let seed_vec = hex::decode(parsed.seed_hex.trim())
            .map_err(|e| StationError::InvalidKey(e.to_string()))?;
        if seed_vec.len() != 32 {
            return Err(StationError::InvalidKey(
                "Ed25519 seed must be 32 bytes".to_string(),
            ));
        }
        let mut seed = Zeroizing::new([0u8; 32]);
        seed.copy_from_slice(&seed_vec);
        Ok(Self::from_seed(seed))
    }

    pub fn save(&self, path: &Path) -> Result<(), StationError> {
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)?;
            }
        }
        let stored = StoredKeyFile {
            version: 1,
            station_id: self.station_id.clone(),
            pubkey_hex: self.pubkey_hex.clone(),
            seed_hex: hex::encode(&self.seed[..]),
            created_utc: Utc::now().to_rfc3339(),
        };
        let content = serde_json::to_string_pretty(&stored)?;
        std::fs::write(path, content)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let perms = std::fs::Permissions::from_mode(0o600);
            std::fs::set_permissions(path, perms)?;
        }
        Ok(())
    }

    pub fn sign_hex(&self, message: &[u8]) -> Result<String, StationError> {
        let sig = ed25519_sign_verified(&self.seed, message)
            .map_err(|e| StationError::Crypto(e.to_string()))?;
        Ok(hex::encode(sig))
    }

    pub fn verify_hex(&self, message: &[u8], signature_hex: &str) -> Result<(), StationError> {
        let bytes =
            hex::decode(signature_hex.trim()).map_err(|e| StationError::Crypto(e.to_string()))?;
        if bytes.len() != 64 {
            return Err(StationError::Crypto(
                "Signature must be 64 bytes".to_string(),
            ));
        }
        let mut sig = [0u8; 64];
        sig.copy_from_slice(&bytes);
        ed25519_verify_verified(&self.pubkey_bytes, message, &sig)
            .map_err(|e| StationError::Crypto(e.to_string()))
    }
}

pub fn sha256_hex(data: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(data);
    hex::encode(hasher.finalize())
}

pub fn derive_station_id(pubkey_hex: &str) -> String {
    let digest = sha256_hex(pubkey_hex.trim().to_lowercase().as_bytes());
    let prefix = digest.get(0..24).unwrap_or(&digest);
    format!("stn_{prefix}")
}

pub fn build_register_sign_message(pubkey_hex: &str, timestamp_utc: &str) -> String {
    format!(
        "CAELUS-AIS-REGISTER-V1\n{}\n{}",
        pubkey_hex.trim().to_lowercase(),
        timestamp_utc.trim()
    )
}

pub fn build_ingest_sign_message(
    station_id: &str,
    station_clock_utc: &str,
    seq: u64,
    sentences_sha256_hex: &str,
) -> String {
    format!(
        "CAELUS-AIS-INGEST-V1\n{}\n{}\n{}\n{}",
        station_id.trim(),
        station_clock_utc.trim(),
        seq,
        sentences_sha256_hex.trim().to_lowercase()
    )
}

/// Validates NMEA 0183 framing (`!AIVDM` / `!AIVDO` etc., optional `\tag\` block) and `*HH` XOR checksum.
pub fn validate_nmea_aivdm_line(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let stripped = if let Some(rest) = trimmed.strip_prefix('\\') {
        let end_tag = rest.find('\\')?;
        rest.get(end_tag + 1..)?.trim()
    } else {
        trimmed
    };
    if !stripped.starts_with('!') {
        return None;
    }
    let star_idx = stripped.rfind('*')?;
    if star_idx < 7 || star_idx + 3 != stripped.len() {
        return None;
    }
    let body = stripped.get(1..star_idx)?;
    let given_hex = stripped.get(star_idx + 1..)?.to_ascii_uppercase();
    let expected = body.bytes().fold(0u8, |acc, b| acc ^ b);
    let expected_hex = format!("{expected:02X}");
    if expected_hex != given_hex {
        return None;
    }
    let talker = body.split(',').next()?;
    if talker.len() == 5 && (talker.ends_with("VDM") || talker.ends_with("VDO")) {
        Some(stripped.to_string())
    } else {
        None
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StationPositionArg {
    pub lat: f64,
    pub lon: f64,
    #[serde(default)]
    pub opt_in: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegisterRequestPayload {
    pub pubkey_hex: String,
    pub timestamp_utc: String,
    pub signature_hex: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    pub station_kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lat: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lon: Option<f64>,
    pub location_opt_in: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IngestBatchPayload {
    pub station_id: String,
    pub station_clock_utc: String,
    pub seq: u64,
    pub signature_hex: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub station_pos: Option<StationPositionArg>,
    pub sentences: Vec<String>,
}

pub fn build_signed_register_payload(
    identity: &StationIdentity,
    label: Option<String>,
    station_kind: &str,
    pos: Option<StationPositionArg>,
    timestamp_utc: &str,
) -> Result<RegisterRequestPayload, StationError> {
    let msg = build_register_sign_message(&identity.pubkey_hex, timestamp_utc);
    let sig = identity.sign_hex(msg.as_bytes())?;
    Ok(RegisterRequestPayload {
        pubkey_hex: identity.pubkey_hex.clone(),
        timestamp_utc: timestamp_utc.to_string(),
        signature_hex: sig,
        label,
        station_kind: station_kind.to_string(),
        lat: pos.as_ref().map(|p| p.lat),
        lon: pos.as_ref().map(|p| p.lon),
        location_opt_in: pos.as_ref().map(|p| p.opt_in).unwrap_or(false),
    })
}

pub fn build_signed_ingest_batch(
    identity: &StationIdentity,
    sentences: Vec<String>,
    seq: u64,
    station_pos: Option<StationPositionArg>,
    station_clock_utc: &str,
) -> Result<IngestBatchPayload, StationError> {
    if sentences.is_empty() || sentences.len() > MAX_BATCH_SENTENCES {
        return Err(StationError::InvalidArg(format!(
            "Batch size must be 1..={MAX_BATCH_SENTENCES}, got {}",
            sentences.len()
        )));
    }
    let joined = sentences.join("\n");
    let sentences_sha = sha256_hex(joined.as_bytes());
    let msg =
        build_ingest_sign_message(&identity.station_id, station_clock_utc, seq, &sentences_sha);
    let sig = identity.sign_hex(msg.as_bytes())?;
    Ok(IngestBatchPayload {
        station_id: identity.station_id.clone(),
        station_clock_utc: station_clock_utc.to_string(),
        seq,
        signature_hex: sig,
        station_pos,
        sentences,
    })
}

pub fn gzip_json_bytes<T: Serialize>(value: &T) -> Result<Vec<u8>, StationError> {
    let json = serde_json::to_vec(value)?;
    let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
    encoder.write_all(&json)?;
    let compressed = encoder.finish()?;
    Ok(compressed)
}

pub async fn post_register(
    client: &reqwest::Client,
    endpoint_base: &str,
    payload: &RegisterRequestPayload,
) -> Result<serde_json::Value, StationError> {
    let url = format!(
        "{}/api/v1/network/stations/register",
        endpoint_base.trim_end_matches('/')
    );
    let resp = client
        .post(&url)
        .header("User-Agent", STATION_USER_AGENT)
        .json(payload)
        .send()
        .await?;
    let status = resp.status().as_u16();
    let text = resp.text().await?;
    if !(200..300).contains(&status) {
        return Err(StationError::ServerRejected { status, body: text });
    }
    let parsed: serde_json::Value = serde_json::from_str(&text)?;
    Ok(parsed)
}

pub async fn post_ingest_gzip(
    client: &reqwest::Client,
    endpoint_base: &str,
    payload: &IngestBatchPayload,
) -> Result<serde_json::Value, StationError> {
    let url = format!(
        "{}/api/v1/network/ingest",
        endpoint_base.trim_end_matches('/')
    );
    let gz = gzip_json_bytes(payload)?;
    let resp = client
        .post(&url)
        .header("User-Agent", STATION_USER_AGENT)
        .header("Content-Type", "application/json")
        .header("Content-Encoding", "gzip")
        .body(gz)
        .send()
        .await?;
    let status = resp.status().as_u16();
    let text = resp.text().await?;
    if !(200..300).contains(&status) {
        return Err(StationError::ServerRejected { status, body: text });
    }
    let parsed: serde_json::Value = serde_json::from_str(&text)?;
    Ok(parsed)
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct ReleaseCheckResult {
    pub current_version: String,
    pub latest_tag: String,
    pub update_available: bool,
    pub release_url: String,
}

pub async fn check_github_release(
    client: &reqwest::Client,
    repo: &str,
) -> Result<ReleaseCheckResult, StationError> {
    let url = format!("https://api.github.com/repos/{repo}/releases/latest");
    let resp = client
        .get(&url)
        .header("User-Agent", STATION_USER_AGENT)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await?;
    let status = resp.status().as_u16();
    let text = resp.text().await?;
    if !(200..300).contains(&status) {
        return Err(StationError::ServerRejected { status, body: text });
    }
    let v: serde_json::Value = serde_json::from_str(&text)?;
    let latest_tag = v
        .get("tag_name")
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string();
    let release_url = v
        .get("html_url")
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string();
    let current = env!("CARGO_PKG_VERSION").to_string();
    let clean_latest = latest_tag.trim_start_matches('v');
    Ok(ReleaseCheckResult {
        update_available: !clean_latest.is_empty() && clean_latest != current,
        current_version: current,
        latest_tag,
        release_url,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::read::GzDecoder;
    use std::io::Read;

    #[test]
    fn generates_signs_verifies_and_derives_deterministic_station_id() {
        let seed = Zeroizing::new([0x42u8; 32]);
        let id = StationIdentity::from_seed(seed);
        assert!(id.station_id.starts_with("stn_"));
        assert_eq!(id.station_id.len(), 28);
        assert_eq!(id.pubkey_hex.len(), 64);

        let batch = build_signed_ingest_batch(
            &id,
            vec!["!AIVDM,1,1,,B,177KQJ5000G?tO`K>RA1wUbN0TKH,0*5C".to_string()],
            1,
            None,
            "2026-12-15T16:00:00Z",
        )
        .expect("signed batch");
        assert_eq!(batch.signature_hex.len(), 128);

        let msg = build_ingest_sign_message(
            &id.station_id,
            &batch.station_clock_utc,
            batch.seq,
            &sha256_hex(batch.sentences.join("\n").as_bytes()),
        );
        id.verify_hex(msg.as_bytes(), &batch.signature_hex)
            .expect("signature must verify");

        // Tampered sequence must fail verification
        let tampered = build_ingest_sign_message(
            &id.station_id,
            &batch.station_clock_utc,
            2,
            &sha256_hex(batch.sentences.join("\n").as_bytes()),
        );
        assert!(id
            .verify_hex(tampered.as_bytes(), &batch.signature_hex)
            .is_err());
    }

    #[test]
    fn validates_nmea_checksum_and_gzips_payload() {
        let good = "!AIVDM,1,1,,B,177KQJ5000G?tO`K>RA1wUbN0TKH,0*5C";
        let tagged = "\\s:aiscatcher*11\\!AIVDM,1,1,,B,177KQJ5000G?tO`K>RA1wUbN0TKH,0*5C";
        let bad_cs = "!AIVDM,1,1,,B,177KQJ5000G?tO`K>RA1wUbN0TKH,0*00";
        let non_ais = "$GPGGA,123519,4807.038,N,01131.000,E,1,08,0.9,545.4,M,46.9,M,,*47";

        assert_eq!(validate_nmea_aivdm_line(good).as_deref(), Some(good));
        assert_eq!(validate_nmea_aivdm_line(tagged).as_deref(), Some(good));
        assert!(validate_nmea_aivdm_line(bad_cs).is_none());
        assert!(validate_nmea_aivdm_line(non_ais).is_none());

        let id = StationIdentity::generate();
        let batch = build_signed_ingest_batch(
            &id,
            vec![good.to_string()],
            7,
            Some(StationPositionArg {
                lat: 37.9422,
                lon: 23.6418,
                opt_in: false,
            }),
            "2026-12-15T16:00:00Z",
        )
        .expect("batch");
        let gz = gzip_json_bytes(&batch).expect("gzip");
        let mut dec = GzDecoder::new(&gz[..]);
        let mut raw = String::new();
        dec.read_to_string(&mut raw).expect("gunzip");
        let parsed: IngestBatchPayload = serde_json::from_str(&raw).expect("parse");
        assert_eq!(parsed.station_id, id.station_id);
        assert_eq!(parsed.seq, 7);
    }
}
