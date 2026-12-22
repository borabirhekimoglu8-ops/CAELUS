//! Surviving AIS forwarder library shared by both the `caelus-station` CLI and the CAELUS app.
//!
//! Guarantees:
//! - Atomic `seq` persistence (`SeqStore`) and single automatic resync on HTTP `409` with `last_seq` (S1).
//! - Sentences are removed from the bounded outbound queue only after server acceptance (S2).
//! - Exponential retry backoff honouring `Retry-After` on HTTP `429` (S2/S3).
//! - Every send/retry re-signs with fresh `Utc::now()` AND prunes sentences older than `max_sentence_age`
//!   so old positions are never sent with a falsified batch timestamp.
//! - Listen-first mode (`contribute_enabled = false`) counts valid sentences/min and checksum failures
//!   and buffers heard sentences locally while making zero HTTP requests to `/api/v1/network/ingest`.
//! - Loopback-only UDP bind by default unless `allow_non_loopback` is explicitly set (IACS UR E26/E27).

use crate::serial_source::{classify_serial_io_error, DefaultSerialOpener, SerialOpener};
use crate::{
    build_signed_ingest_batch, classify_nmea_aivdm_line, post_ingest_gzip_outcome,
    IngestBatchPayload, NmeaLineVerdict, RawHttpOutcome, StationError, StationIdentity,
    StationPositionArg, DEFAULT_FLUSH_MS, DEFAULT_MAX_QUEUE_SENTENCES,
    DEFAULT_MAX_SENTENCE_AGE_SECS, DEFAULT_UDP_ADDR, MAX_BATCH_SENTENCES,
};
use caelus_vault::device_keystore::write_restricted_secret_file;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::future::Future;
use std::io;
use std::net::{IpAddr, SocketAddr};
use std::path::{Path, PathBuf};
use std::pin::Pin;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::net::UdpSocket;
use tokio::sync::{broadcast, mpsc, oneshot, Notify};
use tokio::time::Instant;

/// Persists the next monotonic sequence number across restarts.
pub trait SeqStore: Send + Sync {
    fn load_next_seq(&self) -> Result<u64, StationError>;
    fn save_next_seq(&self, next_seq: u64) -> Result<(), StationError>;
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct PersistedSeqFile {
    version: u8,
    next_seq: u64,
    updated_utc: String,
}

/// Atomic on-disk `seq` store (temp file + `sync_all` + restricted permissions + atomic rename).
#[derive(Debug, Clone)]
pub struct AtomicFileSeqStore {
    path: PathBuf,
}

impl AtomicFileSeqStore {
    pub fn new(path: PathBuf) -> Self {
        Self { path }
    }

    /// Default state file adjacent to a key file: `<key_file>.seq.json`.
    pub fn default_for_key_file(key_path: &Path) -> Self {
        let mut os = key_path.as_os_str().to_os_string();
        os.push(".seq.json");
        Self {
            path: PathBuf::from(os),
        }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }
}

impl SeqStore for AtomicFileSeqStore {
    fn load_next_seq(&self) -> Result<u64, StationError> {
        if !self.path.is_file() {
            return Ok(1);
        }
        let raw = std::fs::read_to_string(&self.path)?;
        let parsed: PersistedSeqFile = serde_json::from_str(&raw)?;
        Ok(parsed.next_seq.max(1))
    }

    fn save_next_seq(&self, next_seq: u64) -> Result<(), StationError> {
        let record = PersistedSeqFile {
            version: 1,
            next_seq: next_seq.max(1),
            updated_utc: Utc::now().to_rfc3339(),
        };
        let bytes = serde_json::to_vec_pretty(&record)?;
        write_restricted_secret_file(&self.path, &bytes)
            .map_err(|e| StationError::Io(io::Error::other(e)))
    }
}

/// In-memory `SeqStore` (useful for tests or callers persisting seq elsewhere).
#[derive(Debug)]
pub struct InMemorySeqStore {
    next_seq: AtomicU64,
}

impl InMemorySeqStore {
    pub fn new(initial_next_seq: u64) -> Self {
        Self {
            next_seq: AtomicU64::new(initial_next_seq.max(1)),
        }
    }
}

impl SeqStore for InMemorySeqStore {
    fn load_next_seq(&self) -> Result<u64, StationError> {
        Ok(self.next_seq.load(Ordering::SeqCst).max(1))
    }

    fn save_next_seq(&self, next_seq: u64) -> Result<(), StationError> {
        self.next_seq.store(next_seq.max(1), Ordering::SeqCst);
        Ok(())
    }
}

/// Outbound ingest transport abstraction (real `reqwest::Client` in production, mockable in tests).
pub trait IngestTransport: Send + Sync {
    fn send_batch<'a>(
        &'a self,
        endpoint_base: &'a str,
        payload: &'a IngestBatchPayload,
    ) -> Pin<Box<dyn Future<Output = Result<RawHttpOutcome, StationError>> + Send + 'a>>;
}

#[derive(Debug, Clone)]
pub struct HttpIngestTransport {
    client: reqwest::Client,
}

impl HttpIngestTransport {
    pub fn new(client: reqwest::Client) -> Self {
        Self { client }
    }
}

impl IngestTransport for HttpIngestTransport {
    fn send_batch<'a>(
        &'a self,
        endpoint_base: &'a str,
        payload: &'a IngestBatchPayload,
    ) -> Pin<Box<dyn Future<Output = Result<RawHttpOutcome, StationError>> + Send + 'a>> {
        Box::pin(
            async move { post_ingest_gzip_outcome(&self.client, endpoint_base, payload).await },
        )
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum StationSource {
    Udp {
        bind_addr: String,
        #[serde(default)]
        allow_non_loopback: bool,
    },
    Serial {
        port_name: String,
        baud_rate: u32,
    },
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SourceState {
    Starting,
    Listening,
    Disconnected,
    Error,
    Stopped,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct HeardSentence {
    pub id: u64,
    pub received_utc: String,
    pub sentence: String,
}

#[derive(Debug, Clone)]
pub struct ForwarderConfig {
    pub endpoint_base: String,
    pub source: StationSource,
    pub batch_max: usize,
    pub flush_ms: u64,
    pub max_queue_sentences: usize,
    pub max_sentence_age: Duration,
    pub base_retry_ms: u64,
    pub max_retry_ms: u64,
    pub contribute_enabled: bool,
    pub station_pos: Option<StationPositionArg>,
    pub start_seq: Option<u64>,
    pub once_batches: Option<u64>,
    pub recent_sentences_cap: usize,
}

impl Default for ForwarderConfig {
    fn default() -> Self {
        Self {
            endpoint_base: "https://app.caelusmaritime.dev".to_string(),
            source: StationSource::Udp {
                bind_addr: DEFAULT_UDP_ADDR.to_string(),
                allow_non_loopback: false,
            },
            batch_max: MAX_BATCH_SENTENCES,
            flush_ms: DEFAULT_FLUSH_MS,
            max_queue_sentences: DEFAULT_MAX_QUEUE_SENTENCES,
            max_sentence_age: Duration::from_secs(DEFAULT_MAX_SENTENCE_AGE_SECS),
            base_retry_ms: 1_000,
            max_retry_ms: 60_000,
            contribute_enabled: true,
            station_pos: None,
            start_seq: None,
            once_batches: None,
            recent_sentences_cap: 1_000,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ForwarderSnapshot {
    pub station_id: String,
    pub pubkey_hex: String,
    pub contribute_enabled: bool,
    pub source_kind: String,
    pub source_label: String,
    pub source_state: SourceState,
    pub source_error_code: Option<String>,
    pub source_error_detail: Option<String>,
    pub valid_sentences_total: u64,
    pub sentences_per_minute: u64,
    pub checksum_failed_total: u64,
    pub ignored_non_ais_total: u64,
    pub waiting_sentences: usize,
    pub next_seq: u64,
    pub accepted_batches_total: u64,
    pub accepted_sentences_total: u64,
    pub last_accepted_utc: Option<String>,
    pub last_accepted_seq: Option<u64>,
    pub dropped_queue_full: u64,
    pub dropped_expired_age: u64,
    pub dropped_server_rejected: u64,
    pub seq_resyncs_409: u64,
    pub rate_limited_429_total: u64,
    pub consecutive_send_failures: u32,
    pub next_retry_after_ms: Option<u64>,
    pub last_server_error_code: Option<String>,
    pub last_server_error_detail: Option<String>,
    pub quarantined: bool,
    pub quarantine_reason: Option<String>,
}

struct SharedState {
    snapshot: ForwarderSnapshot,
    minute_window: VecDeque<Instant>,
    recent_sentences: VecDeque<HeardSentence>,
    next_heard_id: u64,
    recent_cap: usize,
    station_pos: Option<StationPositionArg>,
}

impl SharedState {
    fn prune_minute_window(&mut self, now: Instant) {
        let window = Duration::from_secs(60);
        while let Some(&front) = self.minute_window.front() {
            if now.saturating_duration_since(front) > window {
                self.minute_window.pop_front();
            } else {
                break;
            }
        }
        self.snapshot.sentences_per_minute = self.minute_window.len() as u64;
    }

    fn record_valid_sentence(&mut self, sentence: &str, now: Instant) {
        self.snapshot.valid_sentences_total = self.snapshot.valid_sentences_total.saturating_add(1);
        self.minute_window.push_back(now);
        self.prune_minute_window(now);
        if self.recent_cap > 0 {
            if self.recent_sentences.len() >= self.recent_cap {
                self.recent_sentences.pop_front();
            }
            self.next_heard_id = self.next_heard_id.saturating_add(1);
            self.recent_sentences.push_back(HeardSentence {
                id: self.next_heard_id,
                received_utc: Utc::now().to_rfc3339(),
                sentence: sentence.to_string(),
            });
        }
    }
}

enum ControlMsg {
    SetContribute(bool),
    FlushAndStop(oneshot::Sender<()>),
    InjectLine(String),
}

enum SourceEvent {
    Line(String),
    Disconnected { code: String, detail: String },
}

struct QueuedSentence {
    id: u64,
    received_at: Instant,
    sentence: String,
}

/// Live handle to a running station forwarder task.
pub struct ForwarderHandle {
    local_udp_addr: Option<SocketAddr>,
    shared: Arc<Mutex<SharedState>>,
    control_tx: mpsc::UnboundedSender<ControlMsg>,
    accepted_tx: broadcast::Sender<String>,
    serial_stop: Arc<AtomicBool>,
    stopped_notify: Arc<Notify>,
    stopped_flag: Arc<AtomicBool>,
    join_handle: Mutex<Option<tokio::task::JoinHandle<()>>>,
}

impl ForwarderHandle {
    pub fn local_udp_addr(&self) -> Option<SocketAddr> {
        self.local_udp_addr
    }

    pub fn snapshot(&self) -> ForwarderSnapshot {
        let now = Instant::now();
        match self.shared.lock() {
            Ok(mut guard) => {
                guard.prune_minute_window(now);
                guard.snapshot.clone()
            }
            Err(poisoned) => {
                let mut guard = poisoned.into_inner();
                guard.prune_minute_window(now);
                guard.snapshot.clone()
            }
        }
    }

    pub fn recent_sentences_since(&self, after_id: u64, limit: usize) -> Vec<HeardSentence> {
        let cap = limit.max(1);
        let guard = match self.shared.lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        };
        guard
            .recent_sentences
            .iter()
            .filter(|s| s.id > after_id)
            .take(cap)
            .cloned()
            .collect()
    }

    pub fn set_contribute(&self, enabled: bool) {
        if let Ok(mut guard) = self.shared.lock() {
            guard.snapshot.contribute_enabled = enabled;
        }
        let _ = self.control_tx.send(ControlMsg::SetContribute(enabled));
    }

    pub fn set_station_position(&self, pos: Option<StationPositionArg>) {
        if let Ok(mut guard) = self.shared.lock() {
            guard.station_pos = pos;
        }
    }

    pub fn subscribe_accepted(&self) -> broadcast::Receiver<String> {
        self.accepted_tx.subscribe()
    }

    /// Injects a raw NMEA line directly into the running forwarder (used by deterministic tests).
    #[doc(hidden)]
    pub fn inject_line_for_test(&self, line: &str) {
        let _ = self
            .control_tx
            .send(ControlMsg::InjectLine(line.to_string()));
    }

    /// Flushes remaining fresh sentences (if contributing), persists `seq`, and stops the forwarder.
    pub async fn flush_and_stop(&self, timeout: Duration) -> Result<(), StationError> {
        self.serial_stop.store(true, Ordering::SeqCst);
        let (tx, rx) = oneshot::channel();
        let _ = self.control_tx.send(ControlMsg::FlushAndStop(tx));
        let _ = tokio::time::timeout(timeout, rx).await;
        let handle_opt = match self.join_handle.lock() {
            Ok(mut g) => g.take(),
            Err(p) => p.into_inner().take(),
        };
        if let Some(jh) = handle_opt {
            let _ = tokio::time::timeout(timeout, jh).await;
        }
        Ok(())
    }

    /// Waits until the forwarder finishes on its own (e.g. when `once_batches` is set).
    pub async fn wait_stopped(&self) {
        if self.stopped_flag.load(Ordering::SeqCst) {
            return;
        }
        self.stopped_notify.notified().await;
        let handle_opt = match self.join_handle.lock() {
            Ok(mut g) => g.take(),
            Err(p) => p.into_inner().take(),
        };
        if let Some(jh) = handle_opt {
            let _ = jh.await;
        }
    }
}

/// Validates that a UDP bind address is loopback unless `allow_non_loopback` is true.
pub fn validate_udp_bind_addr(
    bind_addr: &str,
    allow_non_loopback: bool,
) -> Result<(), StationError> {
    if allow_non_loopback {
        return Ok(());
    }
    let trimmed = bind_addr.trim();
    if let Ok(sa) = trimmed.parse::<SocketAddr>() {
        if sa.ip().is_loopback() {
            return Ok(());
        }
        return Err(StationError::NonLoopbackRefused(format!(
            "UDP bind address '{trimmed}' is not loopback; non-loopback requires explicit opt-in"
        )));
    }
    if let Some((host, _port)) = trimmed.rsplit_once(':') {
        let clean_host = host.trim_matches(|c| c == '[' || c == ']');
        if clean_host.eq_ignore_ascii_case("localhost") {
            return Ok(());
        }
        if let Ok(ip) = clean_host.parse::<IpAddr>() {
            if ip.is_loopback() {
                return Ok(());
            }
        }
    }
    Err(StationError::NonLoopbackRefused(format!(
        "UDP bind address '{trimmed}' is not loopback; non-loopback requires explicit opt-in"
    )))
}

/// Starts the station forwarder with the standard HTTP transport and OS serial opener.
pub async fn start_station_forwarder(
    identity: StationIdentity,
    config: ForwarderConfig,
    seq_store: Arc<dyn SeqStore>,
    client: reqwest::Client,
) -> Result<ForwarderHandle, StationError> {
    start_station_forwarder_with_deps(
        identity,
        config,
        seq_store,
        Arc::new(HttpIngestTransport::new(client)),
        Arc::new(DefaultSerialOpener),
    )
    .await
}

/// Starts the station forwarder with injectable HTTP transport and serial opener (used by tests).
pub async fn start_station_forwarder_with_deps(
    identity: StationIdentity,
    config: ForwarderConfig,
    seq_store: Arc<dyn SeqStore>,
    transport: Arc<dyn IngestTransport>,
    serial_opener: Arc<dyn SerialOpener>,
) -> Result<ForwarderHandle, StationError> {
    let batch_max = config.batch_max.clamp(1, MAX_BATCH_SENTENCES);
    let flush_ms = config.flush_ms.max(50);
    let max_queue_sentences = config.max_queue_sentences.max(1);
    let base_retry_ms = config.base_retry_ms.max(25);
    let max_retry_ms = config.max_retry_ms.max(base_retry_ms);
    let loaded_seq = seq_store.load_next_seq()?;
    let initial_seq = loaded_seq.max(config.start_seq.unwrap_or(1)).max(1);

    let serial_stop = Arc::new(AtomicBool::new(false));
    let (source_tx, source_rx) = mpsc::channel::<SourceEvent>(2048);

    let (udp_socket, local_udp_addr, source_kind, source_label) = match &config.source {
        StationSource::Udp {
            bind_addr,
            allow_non_loopback,
        } => {
            validate_udp_bind_addr(bind_addr, *allow_non_loopback)?;
            let sock = UdpSocket::bind(bind_addr).await.map_err(|e| {
                if e.kind() == io::ErrorKind::AddrInUse {
                    StationError::PortInUse(format!("UDP address {bind_addr} is already in use"))
                } else {
                    StationError::Io(e)
                }
            })?;
            let local = sock.local_addr()?;
            (
                Some(sock),
                Some(local),
                "udp".to_string(),
                local.to_string(),
            )
        }
        StationSource::Serial {
            port_name,
            baud_rate,
        } => {
            let mut reader = serial_opener.open(port_name, *baud_rate)?;
            let stop_flag = Arc::clone(&serial_stop);
            let tx = source_tx.clone();
            let port_owned = port_name.clone();
            std::thread::Builder::new()
                .name("caelus-station-serial".to_string())
                .spawn(move || {
                    let mut chunk = [0u8; 1024];
                    let mut line_buf = String::new();
                    while !stop_flag.load(Ordering::SeqCst) {
                        match reader.read(&mut chunk) {
                            Ok(0) => {
                                if !line_buf.trim().is_empty() {
                                    let _ = tx.blocking_send(SourceEvent::Line(std::mem::take(
                                        &mut line_buf,
                                    )));
                                }
                                let _ = tx.blocking_send(SourceEvent::Disconnected {
                                    code: "USB_UNPLUGGED".to_string(),
                                    detail: format!(
                                        "USB serial receiver on {port_owned} closed stream"
                                    ),
                                });
                                break;
                            }
                            Ok(n) => {
                                let text = String::from_utf8_lossy(&chunk[..n]);
                                for ch in text.chars() {
                                    if ch == '\n' || ch == '\r' {
                                        if !line_buf.is_empty() {
                                            let line = std::mem::take(&mut line_buf);
                                            if tx.blocking_send(SourceEvent::Line(line)).is_err() {
                                                return;
                                            }
                                        }
                                    } else if line_buf.len() < 512 {
                                        line_buf.push(ch);
                                    }
                                }
                            }
                            Err(e)
                                if matches!(
                                    e.kind(),
                                    io::ErrorKind::TimedOut | io::ErrorKind::WouldBlock
                                ) =>
                            {
                                continue;
                            }
                            Err(e) => {
                                if !line_buf.trim().is_empty() {
                                    let _ = tx.blocking_send(SourceEvent::Line(std::mem::take(
                                        &mut line_buf,
                                    )));
                                }
                                let classified = classify_serial_io_error(&e, &port_owned);
                                let code = match classified {
                                    StationError::PortInUse(_) => "PORT_IN_USE",
                                    StationError::SerialDisconnected(_) => "USB_UNPLUGGED",
                                    _ => "IO_ERROR",
                                };
                                let _ = tx.blocking_send(SourceEvent::Disconnected {
                                    code: code.to_string(),
                                    detail: classified.to_string(),
                                });
                                break;
                            }
                        }
                    }
                })
                .map_err(StationError::Io)?;
            (
                None,
                None,
                "serial".to_string(),
                format!("{port_name} @ {baud_rate}"),
            )
        }
    };

    let initial_snapshot = ForwarderSnapshot {
        station_id: identity.station_id.clone(),
        pubkey_hex: identity.pubkey_hex.clone(),
        contribute_enabled: config.contribute_enabled,
        source_kind,
        source_label,
        source_state: SourceState::Listening,
        source_error_code: None,
        source_error_detail: None,
        valid_sentences_total: 0,
        sentences_per_minute: 0,
        checksum_failed_total: 0,
        ignored_non_ais_total: 0,
        waiting_sentences: 0,
        next_seq: initial_seq,
        accepted_batches_total: 0,
        accepted_sentences_total: 0,
        last_accepted_utc: None,
        last_accepted_seq: None,
        dropped_queue_full: 0,
        dropped_expired_age: 0,
        dropped_server_rejected: 0,
        seq_resyncs_409: 0,
        rate_limited_429_total: 0,
        consecutive_send_failures: 0,
        next_retry_after_ms: None,
        last_server_error_code: None,
        last_server_error_detail: None,
        quarantined: false,
        quarantine_reason: None,
    };

    let shared = Arc::new(Mutex::new(SharedState {
        snapshot: initial_snapshot,
        minute_window: VecDeque::new(),
        recent_sentences: VecDeque::new(),
        next_heard_id: 0,
        recent_cap: config.recent_sentences_cap,
        station_pos: config.station_pos.clone(),
    }));

    let (control_tx, control_rx) = mpsc::unbounded_channel::<ControlMsg>();
    let (accepted_tx, _) = broadcast::channel::<String>(64);
    let stopped_notify = Arc::new(Notify::new());
    let stopped_flag = Arc::new(AtomicBool::new(false));

    let runner = ForwarderRunner {
        identity,
        endpoint_base: config.endpoint_base,
        batch_max,
        flush_ms,
        max_queue_sentences,
        max_sentence_age: config.max_sentence_age,
        base_retry_ms,
        max_retry_ms,
        contribute_enabled: config.contribute_enabled,
        once_batches: config.once_batches,
        seq: initial_seq,
        seq_store,
        transport,
        shared: Arc::clone(&shared),
        accepted_tx: accepted_tx.clone(),
        serial_stop: Arc::clone(&serial_stop),
        stopped_notify: Arc::clone(&stopped_notify),
        stopped_flag: Arc::clone(&stopped_flag),
        queue: VecDeque::new(),
        next_item_id: 0,
        retry_not_before: None,
        consecutive_failures: 0,
        flushed_batches: 0,
    };

    let jh = tokio::spawn(runner.run(udp_socket, source_rx, control_rx));

    Ok(ForwarderHandle {
        local_udp_addr,
        shared,
        control_tx,
        accepted_tx,
        serial_stop,
        stopped_notify,
        stopped_flag,
        join_handle: Mutex::new(Some(jh)),
    })
}

struct ForwarderRunner {
    identity: StationIdentity,
    endpoint_base: String,
    batch_max: usize,
    flush_ms: u64,
    max_queue_sentences: usize,
    max_sentence_age: Duration,
    base_retry_ms: u64,
    max_retry_ms: u64,
    contribute_enabled: bool,
    once_batches: Option<u64>,
    seq: u64,
    seq_store: Arc<dyn SeqStore>,
    transport: Arc<dyn IngestTransport>,
    shared: Arc<Mutex<SharedState>>,
    accepted_tx: broadcast::Sender<String>,
    serial_stop: Arc<AtomicBool>,
    stopped_notify: Arc<Notify>,
    stopped_flag: Arc<AtomicBool>,
    queue: VecDeque<QueuedSentence>,
    next_item_id: u64,
    retry_not_before: Option<Instant>,
    consecutive_failures: u32,
    flushed_batches: u64,
}

impl ForwarderRunner {
    fn ingest_raw_line(&mut self, raw: &str, now: Instant) {
        match classify_nmea_aivdm_line(raw) {
            NmeaLineVerdict::ValidAivdm(valid) => {
                if let Ok(mut guard) = self.shared.lock() {
                    guard.record_valid_sentence(&valid, now);
                }
                if self.contribute_enabled {
                    if self.queue.len() >= self.max_queue_sentences {
                        self.queue.pop_front();
                        if let Ok(mut guard) = self.shared.lock() {
                            guard.snapshot.dropped_queue_full =
                                guard.snapshot.dropped_queue_full.saturating_add(1);
                        }
                    }
                    self.next_item_id = self.next_item_id.saturating_add(1);
                    self.queue.push_back(QueuedSentence {
                        id: self.next_item_id,
                        received_at: now,
                        sentence: valid,
                    });
                    self.sync_waiting();
                }
            }
            NmeaLineVerdict::ChecksumFailed => {
                if let Ok(mut guard) = self.shared.lock() {
                    guard.snapshot.checksum_failed_total =
                        guard.snapshot.checksum_failed_total.saturating_add(1);
                }
            }
            NmeaLineVerdict::IgnoredOther => {
                if !raw.trim().is_empty() {
                    if let Ok(mut guard) = self.shared.lock() {
                        guard.snapshot.ignored_non_ais_total =
                            guard.snapshot.ignored_non_ais_total.saturating_add(1);
                    }
                }
            }
        }
    }

    fn sync_waiting(&self) {
        if let Ok(mut guard) = self.shared.lock() {
            guard.snapshot.waiting_sentences = self.queue.len();
            guard.snapshot.next_seq = self.seq;
            guard.snapshot.consecutive_send_failures = self.consecutive_failures;
            guard.snapshot.next_retry_after_ms = self.retry_not_before.map(|dl| {
                dl.saturating_duration_since(Instant::now())
                    .as_millis()
                    .min(u128::from(u64::MAX)) as u64
            });
        }
    }

    fn prune_expired(&mut self, now: Instant) -> u64 {
        let mut dropped = 0u64;
        while let Some(front) = self.queue.front() {
            if now.saturating_duration_since(front.received_at) > self.max_sentence_age {
                self.queue.pop_front();
                dropped = dropped.saturating_add(1);
            } else {
                break;
            }
        }
        if dropped > 0 {
            if let Ok(mut guard) = self.shared.lock() {
                guard.snapshot.dropped_expired_age =
                    guard.snapshot.dropped_expired_age.saturating_add(dropped);
            }
            self.sync_waiting();
        }
        dropped
    }

    fn remove_up_to(&mut self, last_item_id: u64) -> usize {
        let mut removed = 0usize;
        while let Some(front) = self.queue.front() {
            if front.id <= last_item_id {
                self.queue.pop_front();
                removed += 1;
            } else {
                break;
            }
        }
        self.sync_waiting();
        removed
    }

    fn current_station_pos(&self) -> Option<StationPositionArg> {
        match self.shared.lock() {
            Ok(g) => g.station_pos.clone(),
            Err(p) => p.into_inner().station_pos.clone(),
        }
    }

    fn schedule_backoff(&mut self, min_wait_ms: Option<u64>) {
        self.consecutive_failures = self.consecutive_failures.saturating_add(1);
        let exp_shift = self.consecutive_failures.saturating_sub(1).min(10);
        let exp_ms = self
            .base_retry_ms
            .saturating_mul(1u64 << exp_shift)
            .min(self.max_retry_ms);
        let wait_ms = min_wait_ms.map(|m| m.max(exp_ms)).unwrap_or(exp_ms);
        self.retry_not_before = Some(Instant::now() + Duration::from_millis(wait_ms));
        self.sync_waiting();
    }

    fn record_server_error(&self, code: &str, detail: String) {
        if let Ok(mut guard) = self.shared.lock() {
            guard.snapshot.last_server_error_code = Some(code.to_string());
            guard.snapshot.last_server_error_detail = Some(detail);
        }
    }

    async fn try_flush_once(&mut self, force: bool) -> bool {
        let now = Instant::now();
        self.prune_expired(now);
        if !self.contribute_enabled || self.queue.is_empty() {
            if self.queue.is_empty() {
                self.retry_not_before = None;
                self.sync_waiting();
            }
            return false;
        }
        if !force {
            if let Some(dl) = self.retry_not_before {
                if now < dl {
                    self.sync_waiting();
                    return false;
                }
            }
        }

        let mut recovered_409 = false;
        loop {
            self.prune_expired(Instant::now());
            if self.queue.is_empty() {
                self.retry_not_before = None;
                self.sync_waiting();
                return false;
            }
            let take = self.queue.len().min(self.batch_max);
            let mut sentences = Vec::with_capacity(take);
            let mut last_id = 0u64;
            for item in self.queue.iter().take(take) {
                sentences.push(item.sentence.clone());
                last_id = item.id;
            }

            let now_iso = Utc::now().to_rfc3339();
            let pos = self.current_station_pos();
            let batch =
                match build_signed_ingest_batch(&self.identity, sentences, self.seq, pos, &now_iso)
                {
                    Ok(b) => b,
                    Err(err) => {
                        self.record_server_error("BUILD_BATCH_ERROR", err.to_string());
                        self.schedule_backoff(None);
                        return false;
                    }
                };

            match self.transport.send_batch(&self.endpoint_base, &batch).await {
                Ok(outcome) if (200..300).contains(&outcome.status) => {
                    let removed = self.remove_up_to(last_id);
                    let accepted_seq = self.seq;
                    self.seq = self.seq.saturating_add(1);
                    if let Err(err) = self.seq_store.save_next_seq(self.seq) {
                        eprintln!(
                            "caelus-station warning: failed persisting seq {}: {err}",
                            self.seq
                        );
                    }
                    self.consecutive_failures = 0;
                    self.retry_not_before = None;
                    self.flushed_batches = self.flushed_batches.saturating_add(1);

                    let parsed_resp = serde_json::from_str::<serde_json::Value>(&outcome.body).ok();
                    let quarantined = parsed_resp
                        .as_ref()
                        .and_then(|v| v.get("quarantined"))
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false);
                    let quarantine_reason = parsed_resp
                        .as_ref()
                        .and_then(|v| v.get("quarantine_reason"))
                        .and_then(|v| v.as_str())
                        .map(String::from);

                    if let Ok(mut guard) = self.shared.lock() {
                        guard.snapshot.accepted_batches_total =
                            guard.snapshot.accepted_batches_total.saturating_add(1);
                        guard.snapshot.accepted_sentences_total = guard
                            .snapshot
                            .accepted_sentences_total
                            .saturating_add(removed as u64);
                        guard.snapshot.last_accepted_utc = Some(Utc::now().to_rfc3339());
                        guard.snapshot.last_accepted_seq = Some(accepted_seq);
                        guard.snapshot.last_server_error_code = None;
                        guard.snapshot.last_server_error_detail = None;
                        guard.snapshot.quarantined = quarantined;
                        guard.snapshot.quarantine_reason = quarantine_reason;
                    }
                    self.sync_waiting();
                    let _ = self.accepted_tx.send(outcome.body);
                    return true;
                }
                Ok(outcome) if outcome.status == 409 => {
                    let parsed = serde_json::from_str::<serde_json::Value>(&outcome.body).ok();
                    let reason = parsed
                        .as_ref()
                        .and_then(|v| v.get("reason"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    if reason == "DUPLICATE_NONCE" {
                        let _ = self.remove_up_to(last_id);
                        self.seq = self.seq.saturating_add(1);
                        let _ = self.seq_store.save_next_seq(self.seq);
                        self.consecutive_failures = 0;
                        self.retry_not_before = None;
                        self.sync_waiting();
                        return true;
                    }
                    let server_last_seq = parsed
                        .as_ref()
                        .and_then(|v| v.get("last_seq"))
                        .and_then(|v| v.as_u64());
                    if !recovered_409 {
                        if let Some(last_seq) = server_last_seq {
                            let next = last_seq.saturating_add(1).max(1);
                            eprintln!(
                                "caelus-station seq resynced once after 409 NON_MONOTONIC_SEQ: last_seq={last_seq} -> next_seq={next}"
                            );
                            self.seq = next;
                            if let Err(err) = self.seq_store.save_next_seq(self.seq) {
                                eprintln!(
                                    "caelus-station warning: failed saving resynced seq {}: {err}",
                                    self.seq
                                );
                            }
                            if let Ok(mut guard) = self.shared.lock() {
                                guard.snapshot.seq_resyncs_409 =
                                    guard.snapshot.seq_resyncs_409.saturating_add(1);
                                guard.snapshot.next_seq = self.seq;
                            }
                            recovered_409 = true;
                            continue;
                        }
                    }
                    self.record_server_error("REPLAY_DETECTED", outcome.body);
                    self.schedule_backoff(None);
                    return false;
                }
                Ok(outcome) if outcome.status == 429 => {
                    if let Ok(mut guard) = self.shared.lock() {
                        guard.snapshot.rate_limited_429_total =
                            guard.snapshot.rate_limited_429_total.saturating_add(1);
                    }
                    let wait_secs = outcome.retry_after_secs.unwrap_or(60);
                    self.record_server_error(
                        "STATION_RATE_LIMITED",
                        format!("Rate limited (429); waiting {wait_secs}s"),
                    );
                    self.schedule_backoff(Some(wait_secs.saturating_mul(1_000)));
                    return false;
                }
                Ok(outcome) if outcome.status == 413 || outcome.status == 422 => {
                    let dropped = self.remove_up_to(last_id) as u64;
                    if let Ok(mut guard) = self.shared.lock() {
                        guard.snapshot.dropped_server_rejected = guard
                            .snapshot
                            .dropped_server_rejected
                            .saturating_add(dropped);
                    }
                    let code = extract_server_error_code(&outcome.body)
                        .unwrap_or_else(|| format!("HTTP_{}", outcome.status));
                    self.record_server_error(&code, outcome.body);
                    return false;
                }
                Ok(outcome) => {
                    let code = extract_server_error_code(&outcome.body)
                        .unwrap_or_else(|| format!("HTTP_{}", outcome.status));
                    self.record_server_error(&code, outcome.body);
                    self.schedule_backoff(None);
                    return false;
                }
                Err(err) => {
                    self.record_server_error("NETWORK_UNREACHABLE", err.to_string());
                    self.schedule_backoff(None);
                    return false;
                }
            }
        }
    }

    async fn run(
        mut self,
        udp_socket: Option<UdpSocket>,
        mut source_rx: mpsc::Receiver<SourceEvent>,
        mut control_rx: mpsc::UnboundedReceiver<ControlMsg>,
    ) {
        let mut udp_buf = [0u8; 8192];
        let mut flush_interval = tokio::time::interval(Duration::from_millis(self.flush_ms));
        flush_interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        flush_interval.tick().await;

        // Keep polling `source_rx` for serial sources until `recv()` actually returns `None`
        // (draining all buffered lines and disconnect events even if the serial thread already exited).
        let mut source_closed = udp_socket.is_some();

        loop {
            if let Some(limit) = self.once_batches {
                if self.flushed_batches >= limit {
                    break;
                }
            }

            let retry_sleep = async {
                match self.retry_not_before {
                    Some(dl) if !self.queue.is_empty() => tokio::time::sleep_until(dl).await,
                    _ => std::future::pending::<()>().await,
                }
            };

            tokio::select! {
                Some(ctrl) = control_rx.recv() => {
                    match ctrl {
                        ControlMsg::SetContribute(enabled) => {
                            self.contribute_enabled = enabled;
                            if !enabled {
                                self.queue.clear();
                                self.retry_not_before = None;
                                self.sync_waiting();
                            }
                        }
                        ControlMsg::InjectLine(line) => {
                            self.ingest_raw_line(&line, Instant::now());
                            if self.contribute_enabled && self.queue.len() >= self.batch_max {
                                self.try_flush_once(false).await;
                            }
                        }
                        ControlMsg::FlushAndStop(ack) => {
                            if self.contribute_enabled && !self.queue.is_empty() {
                                let _ = self.try_flush_once(true).await;
                            }
                            let _ = ack.send(());
                            break;
                        }
                    }
                }
                recv_res = async {
                    match udp_socket.as_ref() {
                        Some(sock) => sock.recv_from(&mut udp_buf).await,
                        None => std::future::pending().await,
                    }
                } => {
                    match recv_res {
                        Ok((n, _)) => {
                            if let Ok(chunk) = std::str::from_utf8(&udp_buf[..n]) {
                                let now = Instant::now();
                                for line in chunk.lines() {
                                    self.ingest_raw_line(line, now);
                                }
                            }
                            if self.contribute_enabled && self.queue.len() >= self.batch_max {
                                self.try_flush_once(false).await;
                            }
                        }
                        Err(err) => {
                            if let Ok(mut guard) = self.shared.lock() {
                                guard.snapshot.source_state = SourceState::Error;
                                guard.snapshot.source_error_code = Some("UDP_RECV_ERROR".to_string());
                                guard.snapshot.source_error_detail = Some(err.to_string());
                            }
                        }
                    }
                }
                src_ev = source_rx.recv(), if !source_closed => {
                    match src_ev {
                        Some(SourceEvent::Line(line)) => {
                            self.ingest_raw_line(&line, Instant::now());
                            if self.contribute_enabled && self.queue.len() >= self.batch_max {
                                self.try_flush_once(false).await;
                            }
                        }
                        Some(SourceEvent::Disconnected { code, detail }) => {
                            if let Ok(mut guard) = self.shared.lock() {
                                guard.snapshot.source_state = SourceState::Disconnected;
                                guard.snapshot.source_error_code = Some(code);
                                guard.snapshot.source_error_detail = Some(detail);
                            }
                            source_closed = true;
                            if self.contribute_enabled && !self.queue.is_empty() {
                                self.try_flush_once(false).await;
                            }
                        }
                        None => {
                            source_closed = true;
                        }
                    }
                }
                _ = retry_sleep => {
                    self.try_flush_once(false).await;
                }
                _ = flush_interval.tick() => {
                    self.try_flush_once(false).await;
                }
            }
        }

        self.serial_stop.store(true, Ordering::SeqCst);
        if let Ok(mut guard) = self.shared.lock() {
            if guard.snapshot.source_state == SourceState::Listening {
                guard.snapshot.source_state = SourceState::Stopped;
            }
        }
        self.stopped_flag.store(true, Ordering::SeqCst);
        self.stopped_notify.notify_waiters();
    }
}

fn extract_server_error_code(body: &str) -> Option<String> {
    serde_json::from_str::<serde_json::Value>(body)
        .ok()
        .and_then(|v| v.get("error").and_then(|e| e.as_str()).map(String::from))
}
