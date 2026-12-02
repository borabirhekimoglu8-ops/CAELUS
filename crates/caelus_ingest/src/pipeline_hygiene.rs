//! CARBON Ingest Pipeline Hygiene, Bounded Backpressure, Circuit Breaker & Columnar Storage
//! (Section A Items 1, 2, 3, 4, 5, 6, 7, 9, 10, 13, 20, 21).

use caelus_core::ring_buffer::RingBuffer;
use caelus_core::telemetry_parsers::{
    parse_aivdm_zerocopy, parse_nmea_rmc_zerocopy, verify_crc16_ccitt, TelemetryParseError,
};
use caelus_core::units::MAX_PLAUSIBLE_SOG_KNOTS;
use crossbeam_channel::{bounded, Receiver, Sender, TrySendError};
use rustc_hash::{FxHashMap, FxHashSet};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use uuid::Uuid;

pub const CACHE_ENVELOPE_SCHEMA_VERSION: u32 = 4;
pub const INGEST_RING_CAPACITY: usize = 512;
static ATOMIC_TMP_COUNTER: AtomicU64 = AtomicU64::new(1);

/// Validated canonical AIS/NMEA position sample entering the bounded pipeline.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ValidatedAisSample {
    pub mmsi: u32,
    pub timestamp_ms: i64,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub sog_kn: f32,
    pub cog_deg: f32,
    pub heading_deg: u16,
    pub nav_status_id: u8,
    /// `1` = highest (`USER_VAULT`), `2` = `OFFICIAL_REGISTRY`, `3` = `LIVE_TELEMETRY`, etc.
    pub source_priority: u8,
}

impl ValidatedAisSample {
    pub fn validate(&self) -> Result<(), TelemetryParseError> {
        if self.mmsi == 0 {
            return Err(TelemetryParseError::OutOfRange("mmsi_zero"));
        }
        if !self.lat_deg.is_finite()
            || !self.lon_deg.is_finite()
            || !(-90.0..=90.0).contains(&self.lat_deg)
            || !(-180.0..=180.0).contains(&self.lon_deg)
        {
            return Err(TelemetryParseError::OutOfRange("lat_lon_bounds"));
        }
        if !self.sog_kn.is_finite() || !(0.0..=MAX_PLAUSIBLE_SOG_KNOTS).contains(&self.sog_kn) {
            return Err(TelemetryParseError::ImpossibleSog);
        }
        if !self.cog_deg.is_finite() || !(0.0..=360.0).contains(&self.cog_deg) {
            return Err(TelemetryParseError::OutOfRange("cog_bounds"));
        }
        if self.source_priority == 0 {
            return Err(TelemetryParseError::OutOfRange("source_priority_zero"));
        }
        Ok(())
    }
}

/// Zero-copy hot-path parser converting raw `!AIVDM` or `$GPRMC`/`$GNRMC` bytes + optional CRC16
/// into a `ValidatedAisSample` without allocating intermediate `Vec`s (Items 1 & 3).
pub fn parse_frame_zerocopy_validated(
    raw_frame: &[u8],
    expected_crc16: Option<u16>,
    fallback_mmsi: u32,
    timestamp_ms: i64,
    source_priority: u8,
) -> Result<ValidatedAisSample, TelemetryParseError> {
    if let Some(crc) = expected_crc16 {
        verify_crc16_ccitt(raw_frame, crc)?;
    }
    if raw_frame.first().copied() == Some(b'!') {
        let ais = parse_aivdm_zerocopy(raw_frame)?;
        let sample = ValidatedAisSample {
            mmsi: ais.mmsi,
            timestamp_ms,
            lat_deg: ais.lat_deg,
            lon_deg: ais.lon_deg,
            sog_kn: ais.sog_knots,
            cog_deg: ais.cog_deg,
            heading_deg: ais.heading_deg,
            nav_status_id: ais.nav_status_id,
            source_priority,
        };
        sample.validate()?;
        return Ok(sample);
    }

    let text =
        std::str::from_utf8(raw_frame).map_err(|_| TelemetryParseError::MalformedField("utf8"))?;
    let rmc = parse_nmea_rmc_zerocopy(text)?;
    let sample = ValidatedAisSample {
        mmsi: fallback_mmsi,
        timestamp_ms,
        lat_deg: rmc.lat_deg,
        lon_deg: rmc.lon_deg,
        sog_kn: rmc.sog_knots,
        cog_deg: rmc.cog_deg,
        heading_deg: rmc.cog_deg.round() as u16,
        nav_status_id: 0,
        source_priority,
    };
    sample.validate()?;
    Ok(sample)
}

/// Bounded backpressure channel + local fixed-capacity ring buffer (Item 2).
pub struct BoundedIngestPipeline {
    tx: Sender<ValidatedAisSample>,
    rx: Receiver<ValidatedAisSample>,
    ring: RingBuffer<ValidatedAisSample, INGEST_RING_CAPACITY>,
    dropped_backpressure_count: u64,
}

impl BoundedIngestPipeline {
    #[must_use]
    pub fn new(channel_capacity: usize) -> Self {
        let cap = channel_capacity.max(1);
        let (tx, rx) = bounded(cap);
        Self {
            tx,
            rx,
            ring: RingBuffer::new(),
            dropped_backpressure_count: 0,
        }
    }

    /// Non-blocking enqueue enforcing bounded channel capacity; records backpressure drops cleanly.
    pub fn try_enqueue(&mut self, sample: ValidatedAisSample) -> Result<bool, TelemetryParseError> {
        sample.validate()?;
        let _ = self.ring.push(sample);
        match self.tx.try_send(sample) {
            Ok(()) => Ok(true),
            Err(TrySendError::Full(_)) => {
                self.dropped_backpressure_count = self.dropped_backpressure_count.saturating_add(1);
                Ok(false)
            }
            Err(TrySendError::Disconnected(_)) => {
                self.dropped_backpressure_count = self.dropped_backpressure_count.saturating_add(1);
                Ok(false)
            }
        }
    }

    /// Drains up to `max_batch` samples from the bounded channel.
    pub fn drain_batch(&self, max_batch: usize) -> Vec<ValidatedAisSample> {
        let mut out = Vec::with_capacity(max_batch.min(256));
        for _ in 0..max_batch {
            match self.rx.try_recv() {
                Ok(item) => out.push(item),
                Err(_) => break,
            }
        }
        out
    }

    #[must_use]
    pub const fn dropped_backpressure_count(&self) -> u64 {
        self.dropped_backpressure_count
    }

    #[must_use]
    pub const fn ring_len(&self) -> usize {
        self.ring.len()
    }
}

/// Deterministic Deduplicator keyed by `(MMSI, timestamp_ms)` with `source_priority` dominance
/// (`1` beats `2` beats `3`) and deterministic coordinate tie-breaking (Item 4, 10, 21).
#[must_use]
pub fn deduplicate_ais_deterministic(samples: &[ValidatedAisSample]) -> Vec<ValidatedAisSample> {
    let mut map: FxHashMap<(u32, i64), ValidatedAisSample> = FxHashMap::default();
    map.reserve(samples.len());

    for &cand in samples {
        if cand.validate().is_err() {
            continue;
        }
        let key = (cand.mmsi, cand.timestamp_ms);
        match map.get_mut(&key) {
            None => {
                let _ = map.insert(key, cand);
            }
            Some(existing) => {
                let higher_priority = cand.source_priority < existing.source_priority;
                let tie_break = cand.source_priority == existing.source_priority
                    && (
                        cand.lat_deg.to_bits(),
                        cand.lon_deg.to_bits(),
                        cand.sog_kn.to_bits(),
                    ) < (
                        existing.lat_deg.to_bits(),
                        existing.lon_deg.to_bits(),
                        existing.sog_kn.to_bits(),
                    );
                if higher_priority || tie_break {
                    *existing = cand;
                }
            }
        }
    }

    let mut deduped: Vec<ValidatedAisSample> = map.into_values().collect();
    // Canonical deterministic ordering: `(mmsi ASC, timestamp_ms ASC, source_priority ASC)`
    deduped.sort_by(|a, b| {
        a.mmsi
            .cmp(&b.mmsi)
            .then_with(|| a.timestamp_ms.cmp(&b.timestamp_ms))
            .then_with(|| a.source_priority.cmp(&b.source_priority))
    });
    deduped
}

/// Schema-versioned local snapshot envelope persisted via temp-file + `sync_all` + atomic `rename` (Item 5 & 6).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct VersionedSnapshotEnvelope<T> {
    pub schema_version: u32,
    pub written_at_ms: i64,
    pub payload_sha256: String,
    pub payload: T,
}

pub fn write_versioned_snapshot_atomic<T: Serialize>(
    path: &Path,
    written_at_ms: i64,
    payload: &T,
) -> Result<String, String> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| format!("create_dir_all failed: {e}"))?;
        }
    }
    let payload_bytes =
        serde_json::to_vec(payload).map_err(|e| format!("serialize payload failed: {e}"))?;
    let payload_sha256 = hex::encode(Sha256::digest(&payload_bytes));

    let envelope = VersionedSnapshotEnvelope {
        schema_version: CACHE_ENVELOPE_SCHEMA_VERSION,
        written_at_ms,
        payload_sha256: payload_sha256.clone(),
        payload,
    };
    let encoded =
        serde_json::to_vec(&envelope).map_err(|e| format!("serialize envelope failed: {e}"))?;

    let seq = ATOMIC_TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("snapshot.json");
    let tmp_path = path.with_file_name(format!(".{file_name}.tmp.{}.{seq}", std::process::id()));

    {
        let mut f = OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(&tmp_path)
            .map_err(|e| format!("open temp snapshot failed: {e}"))?;
        f.write_all(&encoded)
            .map_err(|e| format!("write temp snapshot failed: {e}"))?;
        f.sync_all()
            .map_err(|e| format!("fsync temp snapshot failed: {e}"))?;
    }

    fs::rename(&tmp_path, path).map_err(|e| {
        let _ = fs::remove_file(&tmp_path);
        format!("atomic snapshot rename failed: {e}")
    })?;

    Ok(payload_sha256)
}

pub fn read_versioned_snapshot_verified<T: DeserializeOwned + Serialize>(
    path: &Path,
) -> Result<VersionedSnapshotEnvelope<T>, String> {
    let raw = fs::read(path).map_err(|e| format!("read snapshot failed: {e}"))?;
    let env: VersionedSnapshotEnvelope<T> =
        serde_json::from_slice(&raw).map_err(|e| format!("parse snapshot envelope failed: {e}"))?;
    if env.schema_version != CACHE_ENVELOPE_SCHEMA_VERSION {
        return Err(format!(
            "snapshot schema version mismatch: expected {}, got {}",
            CACHE_ENVELOPE_SCHEMA_VERSION, env.schema_version
        ));
    }
    let payload_bytes = serde_json::to_vec(&env.payload)
        .map_err(|e| format!("re-encode snapshot payload failed: {e}"))?;
    let actual_sha = hex::encode(Sha256::digest(&payload_bytes));
    if actual_sha != env.payload_sha256 {
        return Err("snapshot SHA-256 integrity mismatch".to_string());
    }
    Ok(env)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CircuitState {
    Closed,
    Open { reopen_probe_at_ms: i64 },
    HalfOpen,
}

/// Circuit Breaker with exponential backoff and silent local-snapshot fallback (Item 7).
/// Never hard-fails on missing network; always degrades gracefully to local verified cache.
#[derive(Debug, Clone)]
pub struct FeedCircuitBreaker {
    state: CircuitState,
    failure_streak: u32,
    failure_threshold: u32,
    base_backoff_ms: i64,
    max_backoff_ms: i64,
}

impl Default for FeedCircuitBreaker {
    fn default() -> Self {
        Self::new(3, 1_000, 300_000)
    }
}

impl FeedCircuitBreaker {
    #[must_use]
    pub fn new(failure_threshold: u32, base_backoff_ms: i64, max_backoff_ms: i64) -> Self {
        Self {
            state: CircuitState::Closed,
            failure_streak: 0,
            failure_threshold: failure_threshold.max(1),
            base_backoff_ms: base_backoff_ms.max(100),
            max_backoff_ms: max_backoff_ms.max(base_backoff_ms.max(100)),
        }
    }

    #[must_use]
    pub const fn state(&self) -> CircuitState {
        self.state
    }

    #[must_use]
    pub const fn failure_streak(&self) -> u32 {
        self.failure_streak
    }

    #[must_use]
    pub fn compute_backoff_ms(&self) -> i64 {
        let shift = self.failure_streak.saturating_sub(1).min(10);
        let scaled = self.base_backoff_ms.saturating_mul(1i64 << shift);
        scaled.min(self.max_backoff_ms)
    }

    pub fn allow_network_attempt(&mut self, now_ms: i64, airgap_strict: bool) -> bool {
        if airgap_strict {
            return false;
        }
        match self.state {
            CircuitState::Closed | CircuitState::HalfOpen => true,
            CircuitState::Open { reopen_probe_at_ms } => {
                if now_ms >= reopen_probe_at_ms {
                    self.state = CircuitState::HalfOpen;
                    true
                } else {
                    false
                }
            }
        }
    }

    pub fn record_success(&mut self) {
        self.failure_streak = 0;
        self.state = CircuitState::Closed;
    }

    pub fn record_failure(&mut self, now_ms: i64) {
        self.failure_streak = self.failure_streak.saturating_add(1);
        if self.failure_streak >= self.failure_threshold
            || matches!(self.state, CircuitState::HalfOpen)
        {
            let delay = self.compute_backoff_ms();
            self.state = CircuitState::Open {
                reopen_probe_at_ms: now_ms.saturating_add(delay),
            };
        }
    }

    /// Executes `live_fetch` when permitted by air-gap & circuit breaker; on any network failure or
    /// open circuit, silently falls back to the local schema-versioned snapshot at `snapshot_path`.
    pub fn fetch_or_silent_snapshot<T, F>(
        &mut self,
        now_ms: i64,
        airgap_strict: bool,
        snapshot_path: &Path,
        live_fetch: F,
    ) -> Result<(T, bool), String>
    where
        T: Serialize + DeserializeOwned + Clone,
        F: FnOnce() -> Result<T, String>,
    {
        if self.allow_network_attempt(now_ms, airgap_strict) {
            match live_fetch() {
                Ok(fresh) => {
                    self.record_success();
                    let _ = write_versioned_snapshot_atomic(snapshot_path, now_ms, &fresh);
                    return Ok((fresh, false));
                }
                Err(_) => {
                    self.record_failure(now_ms);
                }
            }
        }
        let cached = read_versioned_snapshot_verified::<T>(snapshot_path)?;
        Ok((cached.payload, true))
    }
}

/// Referential Integrity Check (`CoastalFacility -> PortAuthority`, zero orphans) (Item 9).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FacilityAuthorityBinding {
    pub facility_uid: Uuid,
    pub authority_uid: Option<Uuid>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ReferentialIntegrityError {
    OrphanFacility(Uuid),
    UnknownPortAuthority {
        facility_uid: Uuid,
        authority_uid: Uuid,
    },
    DuplicateFacilityGovernance(Uuid),
}

pub fn verify_coastal_facility_referential_integrity(
    known_port_authorities: &[Uuid],
    bindings: &[FacilityAuthorityBinding],
) -> Result<(), ReferentialIntegrityError> {
    let auth_set: FxHashSet<Uuid> = known_port_authorities.iter().copied().collect();
    let mut seen_facilities: FxHashSet<Uuid> = FxHashSet::default();

    for b in bindings {
        if !seen_facilities.insert(b.facility_uid) {
            return Err(ReferentialIntegrityError::DuplicateFacilityGovernance(
                b.facility_uid,
            ));
        }
        let Some(auth_uid) = b.authority_uid else {
            return Err(ReferentialIntegrityError::OrphanFacility(b.facility_uid));
        };
        if !auth_set.contains(&auth_uid) {
            return Err(ReferentialIntegrityError::UnknownPortAuthority {
                facility_uid: b.facility_uid,
                authority_uid: auth_uid,
            });
        }
    }
    Ok(())
}

/// Compact Columnar Historical Storage layout (Structure-of-Arrays + Zstd) (Item 13).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ColumnarAisHistoryBatch {
    pub mmsi_col: Vec<u32>,
    pub timestamp_ms_col: Vec<i64>,
    pub lat_microdeg_col: Vec<i32>,
    pub lon_microdeg_col: Vec<i32>,
    pub sog_centikn_col: Vec<u16>,
    pub cog_tenth_deg_col: Vec<u16>,
    pub priority_col: Vec<u8>,
}

impl ColumnarAisHistoryBatch {
    #[must_use]
    pub fn from_samples(samples: &[ValidatedAisSample]) -> Self {
        let n = samples.len();
        let mut batch = Self {
            mmsi_col: Vec::with_capacity(n),
            timestamp_ms_col: Vec::with_capacity(n),
            lat_microdeg_col: Vec::with_capacity(n),
            lon_microdeg_col: Vec::with_capacity(n),
            sog_centikn_col: Vec::with_capacity(n),
            cog_tenth_deg_col: Vec::with_capacity(n),
            priority_col: Vec::with_capacity(n),
        };
        for s in samples {
            batch.mmsi_col.push(s.mmsi);
            batch.timestamp_ms_col.push(s.timestamp_ms);
            batch
                .lat_microdeg_col
                .push((s.lat_deg * 1_000_000.0).round() as i32);
            batch
                .lon_microdeg_col
                .push((s.lon_deg * 1_000_000.0).round() as i32);
            batch
                .sog_centikn_col
                .push((f64::from(s.sog_kn) * 100.0).round().clamp(0.0, 65_000.0) as u16);
            batch
                .cog_tenth_deg_col
                .push((f64::from(s.cog_deg) * 10.0).round().clamp(0.0, 3_600.0) as u16);
            batch.priority_col.push(s.source_priority);
        }
        batch
    }

    #[must_use]
    pub fn row_count(&self) -> usize {
        self.mmsi_col.len()
    }

    pub fn encode_zstd(&self, level: i32) -> Result<Vec<u8>, String> {
        let json_bytes =
            serde_json::to_vec(self).map_err(|e| format!("columnar serialize failed: {e}"))?;
        zstd::encode_all(json_bytes.as_slice(), level)
            .map_err(|e| format!("zstd compress failed: {e}"))
    }

    pub fn decode_zstd(compressed: &[u8]) -> Result<Self, String> {
        let raw = zstd::decode_all(compressed).map_err(|e| format!("zstd decode failed: {e}"))?;
        serde_json::from_slice(&raw).map_err(|e| format!("columnar deserialize failed: {e}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bounded_backpressure_dedup_circuit_breaker_and_referential_integrity() -> Result<(), String>
    {
        // 1. Bounded backpressure
        let mut pipe = BoundedIngestPipeline::new(2);
        let s1 = ValidatedAisSample {
            mmsi: 255_916_067,
            timestamp_ms: 1_796_000_000_000,
            lat_deg: 38.42,
            lon_deg: 27.14,
            sog_kn: 13.5,
            cog_deg: 180.0,
            heading_deg: 180,
            nav_status_id: 0,
            source_priority: 3,
        };
        assert!(pipe.try_enqueue(s1).map_err(|e| e.to_string())?);
        assert!(pipe.try_enqueue(s1).map_err(|e| e.to_string())?);
        // 3rd push hits bounded channel limit without blocking or panicking
        assert!(!pipe.try_enqueue(s1).map_err(|e| e.to_string())?);
        assert_eq!(pipe.dropped_backpressure_count(), 1);
        assert_eq!(pipe.drain_batch(10).len(), 2);

        // 2. Deterministic deduplication: USER_VAULT (1) beats LIVE_TELEMETRY (3)
        let mut s_vault = s1;
        s_vault.source_priority = 1;
        s_vault.sog_kn = 14.2;
        let dedup = deduplicate_ais_deterministic(&[s1, s_vault]);
        assert_eq!(dedup.len(), 1);
        assert_eq!(dedup[0].source_priority, 1);
        assert!((dedup[0].sog_kn - 14.2).abs() < 1e-4);

        // 3. Circuit breaker & silent snapshot fallback
        let snap_path =
            std::env::temp_dir().join(format!("caelus_cb_snap_{}.json", std::process::id()));
        write_versioned_snapshot_atomic(&snap_path, 1_796_000_000_000, &dedup)?;

        let mut cb = FeedCircuitBreaker::new(2, 1_000, 16_000);
        let (fallback_data, used_cache) = cb
            .fetch_or_silent_snapshot::<Vec<ValidatedAisSample>, _>(
                1_796_000_001_000,
                false,
                &snap_path,
                || Err("simulated offline network unreachable".to_string()),
            )?;
        assert!(used_cache);
        assert_eq!(fallback_data, dedup);
        let _ = cb.fetch_or_silent_snapshot::<Vec<ValidatedAisSample>, _>(
            1_796_000_001_100,
            false,
            &snap_path,
            || Err("second failure opens circuit".to_string()),
        )?;
        assert!(matches!(cb.state(), CircuitState::Open { .. }));
        let _ = fs::remove_file(&snap_path);

        // 4. Referential integrity check (zero orphans)
        let auth_a = Uuid::from_u128(100);
        let fac_1 = Uuid::from_u128(201);
        let fac_orphan = Uuid::from_u128(202);
        assert!(verify_coastal_facility_referential_integrity(
            &[auth_a],
            &[FacilityAuthorityBinding {
                facility_uid: fac_1,
                authority_uid: Some(auth_a),
            }]
        )
        .is_ok());
        assert_eq!(
            verify_coastal_facility_referential_integrity(
                &[auth_a],
                &[FacilityAuthorityBinding {
                    facility_uid: fac_orphan,
                    authority_uid: None,
                }]
            ),
            Err(ReferentialIntegrityError::OrphanFacility(fac_orphan))
        );

        // 5. Columnar Zstd batch roundtrip
        let col = ColumnarAisHistoryBatch::from_samples(&dedup);
        let zbytes = col.encode_zstd(3)?;
        let decoded = ColumnarAisHistoryBatch::decode_zstd(&zbytes)?;
        assert_eq!(decoded, col);

        Ok(())
    }
}
