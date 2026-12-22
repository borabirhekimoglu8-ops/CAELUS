#![forbid(unsafe_code)]
#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]
#![deny(dead_code, unused_imports)]

//! `caelus_station` — AIS Receiver Forwarder Library & CLI for CAELUS Ağı.
//!
//! - Generates and seals an Ed25519 identity locally using `caelus_vault` (`libcrux_ed25519` +
//!   `ML-KEM-768 + X25519` device keystore, without pulling in Ada SPARK / GNAT).
//! - Receives NMEA 0183 `!AIVDM`/`!AIVDO` sentences over loopback UDP (from an external
//!   user-installed `AIS-catcher`, never linked because it is GPL-3.0) or directly from a
//!   standalone USB serial AIS receiver (`serialport`, disabled on Android).
//! - Validates NMEA XOR checksums, counts checksum failures, batches up to 500 fresh sentences,
//!   persists `seq` atomically, retries with exponential backoff and `Retry-After`, re-signs on
//!   every try, drops stale sentences instead of sending old fixes with a new clock, and posts
//!   outbound-only gzipped HTTPS batches to `POST /api/v1/network/ingest`.

pub mod forwarder;
pub mod serial_source;

pub use forwarder::{
    start_station_forwarder, start_station_forwarder_with_deps, validate_udp_bind_addr,
    AtomicFileSeqStore, ForwarderConfig, ForwarderHandle, ForwarderSnapshot, HeardSentence,
    HttpIngestTransport, InMemorySeqStore, IngestTransport, SeqStore, SourceState, StationSource,
};
pub use serial_source::{
    classify_serial_io_error, list_serial_ports, DefaultSerialOpener, SerialOpener,
    SerialPortDescriptor, DEFAULT_SERIAL_BAUD,
};

use caelus_vault::device_keystore::{load_or_init_device_keystore, write_restricted_secret_file};
use caelus_vault::pq_hybrid::{
    unwrap_vault_archive_pq_hybrid, wrap_vault_archive_pq_hybrid_os_rng, PqHybridArchiveKeyPair,
    PqHybridWrappedArchive,
};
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
pub const DEFAULT_FLUSH_MS: u64 = 10_000;
pub const DEFAULT_MAX_QUEUE_SENTENCES: usize = 4_000;
pub const DEFAULT_MAX_SENTENCE_AGE_SECS: u64 = 240;
pub const DEFAULT_UDP_ADDR: &str = "127.0.0.1:10110";
pub const DEFAULT_STATION_RELEASE_TAG: &str = "station-stable";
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
    #[error("Port already in use: {0}")]
    PortInUse(String),
    #[error("Serial receiver disconnected: {0}")]
    SerialDisconnected(String),
    #[error("Non-loopback UDP bind refused: {0}")]
    NonLoopbackRefused(String),
    #[error("Unsupported source: {0}")]
    UnsupportedSource(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct StoredKeyFile {
    version: u8,
    station_id: String,
    pubkey_hex: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    seed_hex: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    sealed_seed_envelope: Option<PqHybridWrappedArchive>,
    created_utc: String,
}

#[derive(Clone)]
pub struct StationIdentity {
    seed: Zeroizing<[u8; 32]>,
    pub pubkey_bytes: [u8; 32],
    pub pubkey_hex: String,
    pub station_id: String,
}

fn keystore_root_for(path: &Path) -> &Path {
    path.parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."))
}

fn station_key_aad(station_id: &str) -> Vec<u8> {
    format!("CAELUS_STATION_KEY_V2|{station_id}").into_bytes()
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

    /// Returns a zeroizing copy of the 32-byte Ed25519 private seed (for sealed app keystore storage).
    pub fn seed_bytes(&self) -> Zeroizing<[u8; 32]> {
        self.seed.clone()
    }

    pub fn load_or_create(path: &Path) -> Result<Self, StationError> {
        if path.exists() {
            return Self::load(path);
        }
        let id = Self::generate();
        id.save(path)?;
        Ok(id)
    }

    /// Loads either a Version 2 device-sealed key file or a legacy Version 1 portable key file.
    pub fn load(path: &Path) -> Result<Self, StationError> {
        let text = std::fs::read_to_string(path)?;
        let parsed: StoredKeyFile = serde_json::from_str(&text)?;
        if let Some(envelope) = parsed.sealed_seed_envelope {
            let root = keystore_root_for(path);
            let material = load_or_init_device_keystore(root).map_err(StationError::Crypto)?;
            let kp = PqHybridArchiveKeyPair::from_device_keystore(&material)
                .map_err(|e| StationError::Crypto(e.to_string()))?;
            let aad = station_key_aad(&parsed.station_id);
            let seed_vec = Zeroizing::new(
                unwrap_vault_archive_pq_hybrid(&kp, &envelope, &aad)
                    .map_err(|e| StationError::Crypto(e.to_string()))?,
            );
            if seed_vec.len() != 32 {
                return Err(StationError::InvalidKey(
                    "Unsealed Ed25519 seed must be 32 bytes".to_string(),
                ));
            }
            let mut seed = Zeroizing::new([0u8; 32]);
            seed.copy_from_slice(&seed_vec);
            return Ok(Self::from_seed(seed));
        }

        let Some(seed_hex) = parsed.seed_hex else {
            return Err(StationError::InvalidKey(
                "Key file has neither sealed_seed_envelope nor seed_hex".to_string(),
            ));
        };
        let seed_vec = Zeroizing::new(
            hex::decode(seed_hex.trim()).map_err(|e| StationError::InvalidKey(e.to_string()))?,
        );
        if seed_vec.len() != 32 {
            return Err(StationError::InvalidKey(
                "Ed25519 seed must be 32 bytes".to_string(),
            ));
        }
        let mut seed = Zeroizing::new([0u8; 32]);
        seed.copy_from_slice(&seed_vec);
        Ok(Self::from_seed(seed))
    }

    /// Saves a Version 2 key file with the Ed25519 seed sealed via the per-device ML-KEM-768 +
    /// X25519 keystore and owner-only permissions on both Unix (`0600`) and Windows (ACL).
    pub fn save(&self, path: &Path) -> Result<(), StationError> {
        let root = keystore_root_for(path);
        std::fs::create_dir_all(root)?;
        let material = load_or_init_device_keystore(root).map_err(StationError::Crypto)?;
        let kp = PqHybridArchiveKeyPair::from_device_keystore(&material)
            .map_err(|e| StationError::Crypto(e.to_string()))?;
        let pubkey_bundle = kp.public_key_bundle();
        let aad = station_key_aad(&self.station_id);
        let envelope = wrap_vault_archive_pq_hybrid_os_rng(&pubkey_bundle, &aad, &self.seed[..])
            .map_err(|e| StationError::Crypto(e.to_string()))?;

        let stored = StoredKeyFile {
            version: 2,
            station_id: self.station_id.clone(),
            pubkey_hex: self.pubkey_hex.clone(),
            seed_hex: None,
            sealed_seed_envelope: Some(envelope),
            created_utc: Utc::now().to_rfc3339(),
        };
        let content = serde_json::to_vec_pretty(&stored)?;
        write_restricted_secret_file(path, &content)
            .map_err(|e| StationError::Io(std::io::Error::other(e)))
    }

    /// Explicitly exports a portable Version 1 backup file with owner-only OS permissions.
    pub fn export_portable_key_file(&self, path: &Path) -> Result<(), StationError> {
        let stored = StoredKeyFile {
            version: 1,
            station_id: self.station_id.clone(),
            pubkey_hex: self.pubkey_hex.clone(),
            seed_hex: Some(hex::encode(&self.seed[..])),
            sealed_seed_envelope: None,
            created_utc: Utc::now().to_rfc3339(),
        };
        let content = Zeroizing::new(serde_json::to_vec_pretty(&stored)?);
        write_restricted_secret_file(path, &content)
            .map_err(|e| StationError::Io(std::io::Error::other(e)))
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

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NmeaLineVerdict {
    ValidAivdm(String),
    ChecksumFailed,
    IgnoredOther,
}

/// Classifies an incoming NMEA line into a valid `!..VDM`/`!..VDO` sentence, a checksum/framing
/// failure, or an unrelated non-AIS line (e.g. `$GPGGA` or blank).
pub fn classify_nmea_aivdm_line(raw: &str) -> NmeaLineVerdict {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return NmeaLineVerdict::IgnoredOther;
    }
    let stripped = if let Some(rest) = trimmed.strip_prefix('\\') {
        let Some(end_tag) = rest.find('\\') else {
            return NmeaLineVerdict::ChecksumFailed;
        };
        let Some(after) = rest.get(end_tag + 1..) else {
            return NmeaLineVerdict::ChecksumFailed;
        };
        after.trim()
    } else {
        trimmed
    };
    if !stripped.starts_with('!') {
        return NmeaLineVerdict::IgnoredOther;
    }
    let Some(star_idx) = stripped.rfind('*') else {
        return NmeaLineVerdict::ChecksumFailed;
    };
    if star_idx < 7 || star_idx + 3 != stripped.len() {
        return NmeaLineVerdict::ChecksumFailed;
    }
    let Some(body) = stripped.get(1..star_idx) else {
        return NmeaLineVerdict::ChecksumFailed;
    };
    let Some(given_raw) = stripped.get(star_idx + 1..) else {
        return NmeaLineVerdict::ChecksumFailed;
    };
    let given_hex = given_raw.to_ascii_uppercase();
    let expected = body.bytes().fold(0u8, |acc, b| acc ^ b);
    let expected_hex = format!("{expected:02X}");
    if expected_hex != given_hex {
        return NmeaLineVerdict::ChecksumFailed;
    }
    let Some(talker) = body.split(',').next() else {
        return NmeaLineVerdict::IgnoredOther;
    };
    if talker.len() == 5 && (talker.ends_with("VDM") || talker.ends_with("VDO")) {
        NmeaLineVerdict::ValidAivdm(stripped.to_string())
    } else {
        NmeaLineVerdict::IgnoredOther
    }
}

/// Validates NMEA 0183 framing (`!AIVDM` / `!AIVDO` etc., optional `\tag\` block) and `*HH` XOR checksum.
pub fn validate_nmea_aivdm_line(raw: &str) -> Option<String> {
    match classify_nmea_aivdm_line(raw) {
        NmeaLineVerdict::ValidAivdm(s) => Some(s),
        NmeaLineVerdict::ChecksumFailed | NmeaLineVerdict::IgnoredOther => None,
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
    post_register_with_session(client, endpoint_base, payload, None).await
}

/// Posts a signed station registration, optionally forwarding the user's `Cookie` header so the
/// server links the station to the signed-in company account (required for CAELUS Pro unlock).
pub async fn post_register_with_session(
    client: &reqwest::Client,
    endpoint_base: &str,
    payload: &RegisterRequestPayload,
    session_cookie: Option<&str>,
) -> Result<serde_json::Value, StationError> {
    let url = format!(
        "{}/api/v1/network/stations/register",
        endpoint_base.trim_end_matches('/')
    );
    let mut req = client
        .post(&url)
        .header("User-Agent", STATION_USER_AGENT)
        .json(payload);
    if let Some(cookie) = session_cookie.map(str::trim).filter(|c| !c.is_empty()) {
        req = req.header("Cookie", cookie);
    }
    let resp = req.send().await?;
    let status = resp.status().as_u16();
    let text = resp.text().await?;
    if !(200..300).contains(&status) {
        return Err(StationError::ServerRejected { status, body: text });
    }
    let parsed: serde_json::Value = serde_json::from_str(&text)?;
    Ok(parsed)
}

#[derive(Debug, Clone)]
pub struct RawHttpOutcome {
    pub status: u16,
    pub retry_after_secs: Option<u64>,
    pub body: String,
}

pub async fn post_ingest_gzip_outcome(
    client: &reqwest::Client,
    endpoint_base: &str,
    payload: &IngestBatchPayload,
) -> Result<RawHttpOutcome, StationError> {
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
    let retry_after_secs = resp
        .headers()
        .get("retry-after")
        .and_then(|h| h.to_str().ok())
        .and_then(|s| s.trim().parse::<u64>().ok());
    let body = resp.text().await?;
    Ok(RawHttpOutcome {
        status,
        retry_after_secs,
        body,
    })
}

pub async fn post_ingest_gzip(
    client: &reqwest::Client,
    endpoint_base: &str,
    payload: &IngestBatchPayload,
) -> Result<serde_json::Value, StationError> {
    let out = post_ingest_gzip_outcome(client, endpoint_base, payload).await?;
    if !(200..300).contains(&out.status) {
        return Err(StationError::ServerRejected {
            status: out.status,
            body: out.body,
        });
    }
    let parsed: serde_json::Value = serde_json::from_str(&out.body)?;
    Ok(parsed)
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct ReleaseCheckResult {
    pub current_version: String,
    pub latest_tag: String,
    pub update_available: bool,
    pub release_url: String,
}

/// Fixed station release manifest URL (never `/releases/latest`, which points to data releases).
pub fn station_release_manifest_url(repo: &str) -> String {
    let clean_repo = repo.trim().trim_matches('/');
    format!("https://github.com/{clean_repo}/releases/download/{DEFAULT_STATION_RELEASE_TAG}/latest.json")
}

fn parse_semver_triplet(raw: &str) -> Option<(u64, u64, u64)> {
    let trimmed = raw
        .trim()
        .strip_prefix("caelus-station-v")
        .or_else(|| raw.trim().strip_prefix("station-v"))
        .or_else(|| raw.trim().strip_prefix('v'))
        .unwrap_or_else(|| raw.trim());
    let core = trimmed.split(['-', '+']).next()?;
    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next()?.parse::<u64>().ok()?;
    let patch = parts.next()?.parse::<u64>().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some((major, minor, patch))
}

fn is_station_tag(tag: &str) -> bool {
    let t = tag.trim();
    t.starts_with("caelus-station-v")
        || t.starts_with("station-v")
        || parse_semver_triplet(t).is_some()
}

/// Fetches and evaluates a station release manifest from a fixed URL.
/// HTTP `404` means no station release has been published yet (`update_available: false`).
pub async fn check_station_release_from_url(
    client: &reqwest::Client,
    manifest_url: &str,
    current_version: &str,
) -> Result<ReleaseCheckResult, StationError> {
    let resp = client
        .get(manifest_url)
        .header("User-Agent", STATION_USER_AGENT)
        .header("Accept", "application/json")
        .send()
        .await?;
    let status = resp.status().as_u16();
    if status == 404 {
        return Ok(ReleaseCheckResult {
            current_version: current_version.to_string(),
            latest_tag: String::new(),
            update_available: false,
            release_url: String::new(),
        });
    }
    let text = resp.text().await?;
    if !(200..300).contains(&status) {
        return Err(StationError::ServerRejected { status, body: text });
    }
    let v: serde_json::Value = serde_json::from_str(&text)?;
    let latest_tag = v
        .get("tag_name")
        .or_else(|| v.get("version"))
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let version_str = v
        .get("version")
        .or_else(|| v.get("tag_name"))
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .trim();
    let release_url = v
        .get("url")
        .or_else(|| v.get("html_url"))
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .trim()
        .to_string();

    if !is_station_tag(&latest_tag) {
        return Ok(ReleaseCheckResult {
            current_version: current_version.to_string(),
            latest_tag,
            update_available: false,
            release_url,
        });
    }

    let update_available = match (
        parse_semver_triplet(current_version),
        parse_semver_triplet(version_str),
    ) {
        (Some(cur), Some(cand)) => cand > cur,
        _ => false,
    };

    Ok(ReleaseCheckResult {
        current_version: current_version.to_string(),
        latest_tag,
        update_available,
        release_url,
    })
}

pub async fn check_github_release(
    client: &reqwest::Client,
    repo: &str,
) -> Result<ReleaseCheckResult, StationError> {
    let url = station_release_manifest_url(repo);
    check_station_release_from_url(client, &url, env!("CARGO_PKG_VERSION")).await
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
