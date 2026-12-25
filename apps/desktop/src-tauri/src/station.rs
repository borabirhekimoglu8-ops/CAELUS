//! Cihazdaki AIS istasyon motoru (`C1.2`).
//!
//! `caelus_station` kitaplığını (yalnızca Apache-2.0 / MIT / MPL-2.0 bağımlılıklar; GPL araçlar
//! hiçbir zaman bağlanmaz) doğrudan masaüstü sürecinde çalıştırır:
//! - Ed25519 kimlik tohumu `caelus_vault::pq_hybrid` (ML-KEM-768 + X25519) cihaz anahtarlığıyla
//!   mühürlenir (`S5`: diskte düz metin `seed_hex` yoktur).
//! - Monotonik paket sırası (`seq`) atomik durum dosyasında saklanır (`S1`).
//! - Gönderim aralığı en az `10_000 ms` olarak zorlanır (`S3`) ve 503/ağ kesintisinde
//!   kuyruk-tamponlu yeniden deneme uygulanır (`S2`).
//! - Duyulan geçerli `!AIVDM`/`!AIVDO` cümleleri en fazla 250 satırlık halka tamponda tutulur.

use crate::local_api::LocalApiResponse;
#[cfg(not(target_os = "android"))]
use caelus_station::list_serial_ports;
use caelus_station::{
    build_signed_register_payload, start_station_forwarder, validate_udp_bind_addr,
    AtomicFileSeqStore, ForwarderConfig, ForwarderHandle, ForwarderSnapshot, HeardSentence,
    SeqStore, SourceState, StationError, StationIdentity, StationPositionArg, StationSource,
    DEFAULT_FLUSH_MS, DEFAULT_SERIAL_BAUD, DEFAULT_UDP_ADDR,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::future::Future;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

pub const DEFAULT_ENDPOINT_URL: &str = "https://app.caelusmaritime.dev";
pub const STATION_KEY_FILE: &str = "station-key.json";
pub const HEARD_RING_CAPACITY: usize = 250;
pub const CLOCK_JUMP_RECOVERY_THRESHOLD_SECS: i64 = 30;
const MAX_FLUSH_MS: u64 = 3_600_000;
const STOP_TIMEOUT: Duration = Duration::from_secs(3);

static STATION_RUNTIME: OnceLock<Result<tokio::runtime::Runtime, String>> = OnceLock::new();
static STATION_MANAGER: OnceLock<Mutex<StationManager>> = OnceLock::new();

fn station_runtime() -> Result<&'static tokio::runtime::Runtime, String> {
    STATION_RUNTIME
        .get_or_init(|| {
            tokio::runtime::Builder::new_multi_thread()
                .worker_threads(2)
                .enable_all()
                .thread_name("caelus-station")
                .build()
                .map_err(|e| format!("STATION_RUNTIME_INIT:{e}"))
        })
        .as_ref()
        .map_err(Clone::clone)
}

/// Runs a short async station lifecycle future (`start` / `stop`) on the dedicated station runtime
/// without ever panicking if called from inside another Tokio runtime or `spawn_blocking` thread.
fn run_on_station_runtime<F, T>(fut: F) -> Result<T, String>
where
    F: Future<Output = T> + Send,
    T: Send,
{
    let rt = station_runtime()?;
    if tokio::runtime::Handle::try_current().is_ok() {
        std::thread::scope(|s| {
            s.spawn(|| rt.block_on(fut))
                .join()
                .map_err(|_| "STATION_RUNTIME_THREAD_PANICKED".to_string())
        })
    } else {
        Ok(rt.block_on(fut))
    }
}

fn global_manager() -> &'static Mutex<StationManager> {
    STATION_MANAGER.get_or_init(|| Mutex::new(StationManager::new()))
}

fn respond(status: u16, mut body: Value) -> LocalApiResponse {
    if let Value::Object(map) = &mut body {
        map.insert("answered_by".into(), json!("cihazda"));
    }
    LocalApiResponse { status, body }
}

fn err_response(status: u16, code: &str, detail: impl Into<String>) -> LocalApiResponse {
    let detail_str = detail.into();
    let mut obj = Map::new();
    obj.insert("ok".into(), json!(false));
    obj.insert("error".into(), json!(code));
    if !detail_str.is_empty() {
        obj.insert("detail".into(), json!(detail_str));
    }
    respond(status, Value::Object(obj))
}

/// Path of the ML-KEM-768 + X25519 sealed station key file inside `data_dir`.
pub fn key_file_path(data_dir: &Path) -> PathBuf {
    data_dir.join(STATION_KEY_FILE)
}

/// Path of the atomic monotonic `seq` state file inside `data_dir`.
pub fn seq_file_path(data_dir: &Path) -> PathBuf {
    AtomicFileSeqStore::default_for_key_file(&key_file_path(data_dir))
        .path()
        .to_path_buf()
}

/// Loads (or creates on first run) the device-sealed Ed25519 station identity in `data_dir`.
pub fn load_or_create_identity(data_dir: &Path) -> Result<StationIdentity, String> {
    std::fs::create_dir_all(data_dir).map_err(|e| format!("STATION_DATA_DIR:{e}"))?;
    let path = key_file_path(data_dir);
    StationIdentity::load_or_create(&path).map_err(|e| format!("STATION_IDENTITY:{e}"))
}

fn load_persisted_seq(data_dir: &Path) -> u64 {
    AtomicFileSeqStore::default_for_key_file(&key_file_path(data_dir))
        .load_next_seq()
        .unwrap_or(1)
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct StartStationConfig {
    #[serde(default)]
    pub input_mode: Option<String>,
    #[serde(default)]
    pub udp_addr: Option<String>,
    #[serde(default)]
    pub allow_non_loopback: Option<bool>,
    #[serde(default)]
    pub serial_port: Option<String>,
    #[serde(default, alias = "baud_rate")]
    pub serial_baud: Option<u32>,
    #[serde(default, alias = "endpoint_base")]
    pub endpoint_url: Option<String>,
    #[serde(default)]
    pub flush_ms: Option<u64>,
    #[serde(default)]
    pub contribute_enabled: Option<bool>,
    #[serde(default)]
    pub lat: Option<f64>,
    #[serde(default)]
    pub lon: Option<f64>,
    #[serde(default)]
    pub location_opt_in: Option<bool>,
}

#[derive(Debug, Clone, Deserialize, Default)]
pub struct RegisterPayloadRequest {
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub station_kind: Option<String>,
    #[serde(default)]
    pub lat: Option<f64>,
    #[serde(default)]
    pub lon: Option<f64>,
    #[serde(default)]
    pub location_opt_in: Option<bool>,
    #[serde(default)]
    pub company_id: Option<String>,
}

#[derive(Debug, Clone)]
struct RuntimeMeta {
    station_id: String,
    input_mode: String,
    udp_addr: Option<String>,
    serial_port: Option<String>,
    serial_baud: u32,
    endpoint_url: String,
    flush_ms: u64,
    contribute_enabled: bool,
}

struct ActiveRun {
    handle: ForwarderHandle,
    meta: RuntimeMeta,
}

struct LastRunRecord {
    meta: RuntimeMeta,
    snapshot: ForwarderSnapshot,
    heard: Vec<HeardSentence>,
}

#[derive(Debug, Clone, Deserialize, Default)]
pub struct RecoverStationRequest {
    #[serde(default)]
    pub reason: Option<String>,
    #[serde(default)]
    pub prev_epoch_secs: Option<i64>,
    #[serde(default)]
    pub now_epoch_secs: Option<i64>,
    #[serde(default)]
    pub force_restart: bool,
}

/// Sistem saati 30 saniyeden fazla ileri atladıysa (uyku/hazırda bekletme dönüşü) atlama süresini döner.
pub fn detect_clock_jump_secs(prev_epoch_secs: i64, now_epoch_secs: i64) -> Option<i64> {
    let delta = now_epoch_secs.saturating_sub(prev_epoch_secs);
    if delta > CLOCK_JUMP_RECOVERY_THRESHOLD_SECS {
        Some(delta)
    } else {
        None
    }
}

pub struct StationManager {
    active: Option<ActiveRun>,
    last: Option<LastRunRecord>,
    last_start_config: Option<StartStationConfig>,
    user_stopped: bool,
}

impl Default for StationManager {
    fn default() -> Self {
        Self::new()
    }
}

impl StationManager {
    pub fn new() -> Self {
        Self {
            active: None,
            last: None,
            last_start_config: None,
            user_stopped: false,
        }
    }

    pub fn is_active_running(&self) -> bool {
        self.active
            .as_ref()
            .is_some_and(|a| a.handle.snapshot().source_state != SourceState::Stopped)
    }

    fn build_status_value(&self, identity: &StationIdentity, data_dir: &Path) -> Value {
        if let Some(active) = &self.active {
            if active.meta.station_id == identity.station_id {
                let snap = active.handle.snapshot();
                let running = snap.source_state != SourceState::Stopped;
                let effective_udp = if active.meta.input_mode == "udp" {
                    active
                        .handle
                        .local_udp_addr()
                        .map(|a| a.to_string())
                        .or_else(|| active.meta.udp_addr.clone())
                } else {
                    None
                };
                let heard_count = active
                    .handle
                    .recent_sentences_since(0, HEARD_RING_CAPACITY)
                    .len();
                return status_json_from_parts(
                    identity,
                    running,
                    &active.meta,
                    effective_udp,
                    Some(&snap),
                    snap.next_seq,
                    heard_count,
                );
            }
        }

        let seq = load_persisted_seq(data_dir);
        if let Some(last) = &self.last {
            if last.meta.station_id == identity.station_id {
                return status_json_from_parts(
                    identity,
                    false,
                    &last.meta,
                    last.meta.udp_addr.clone(),
                    Some(&last.snapshot),
                    seq.max(last.snapshot.next_seq),
                    last.heard.len(),
                );
            }
        }

        let idle_meta = RuntimeMeta {
            station_id: identity.station_id.clone(),
            input_mode: "udp".to_string(),
            udp_addr: Some(DEFAULT_UDP_ADDR.to_string()),
            serial_port: None,
            serial_baud: DEFAULT_SERIAL_BAUD,
            endpoint_url: DEFAULT_ENDPOINT_URL.to_string(),
            flush_ms: DEFAULT_FLUSH_MS,
            contribute_enabled: true,
        };
        status_json_from_parts(
            identity,
            false,
            &idle_meta,
            idle_meta.udp_addr.clone(),
            None,
            seq,
            0,
        )
    }

    pub fn status(&self, data_dir: &Path) -> LocalApiResponse {
        let identity = match load_or_create_identity(data_dir) {
            Ok(id) => id,
            Err(e) => return err_response(500, "STATION_IDENTITY_FAILED", e),
        };
        respond(200, self.build_status_value(&identity, data_dir))
    }

    pub fn heard(&self, data_dir: &Path) -> LocalApiResponse {
        let identity = match load_or_create_identity(data_dir) {
            Ok(id) => id,
            Err(e) => return err_response(500, "STATION_IDENTITY_FAILED", e),
        };

        if let Some(active) = &self.active {
            if active.meta.station_id == identity.station_id {
                let snap = active.handle.snapshot();
                let running = snap.source_state != SourceState::Stopped;
                let sentences: Vec<Value> = active
                    .handle
                    .recent_sentences_since(0, HEARD_RING_CAPACITY)
                    .into_iter()
                    .map(|s| {
                        json!({
                            "id": s.id,
                            "raw": s.sentence,
                            "received_at_utc": s.received_utc,
                        })
                    })
                    .collect();
                return respond(
                    200,
                    json!({
                        "ok": true,
                        "station_id": identity.station_id,
                        "running": running,
                        "sentences": sentences,
                        "total_received": snap.valid_sentences_total,
                    }),
                );
            }
        }

        if let Some(last) = &self.last {
            if last.meta.station_id == identity.station_id {
                let sentences: Vec<Value> = last
                    .heard
                    .iter()
                    .map(|s| {
                        json!({
                            "id": s.id,
                            "raw": s.sentence,
                            "received_at_utc": s.received_utc,
                        })
                    })
                    .collect();
                return respond(
                    200,
                    json!({
                        "ok": true,
                        "station_id": identity.station_id,
                        "running": false,
                        "sentences": sentences,
                        "total_received": last.snapshot.valid_sentences_total,
                    }),
                );
            }
        }

        respond(
            200,
            json!({
                "ok": true,
                "station_id": identity.station_id,
                "running": false,
                "sentences": [],
                "total_received": 0,
            }),
        )
    }

    pub fn start(&mut self, data_dir: &Path, body: Option<&Value>) -> LocalApiResponse {
        if let Some(active) = &self.active {
            if active.handle.snapshot().source_state != SourceState::Stopped {
                return err_response(
                    409,
                    "STATION_ALREADY_RUNNING",
                    "Station forwarder is already running; call /stop first",
                );
            }
        }
        // Clean up any previously self-stopped handle before starting anew.
        self.active = None;

        let parsed: StartStationConfig = match body {
            None | Some(Value::Null) => StartStationConfig::default(),
            Some(v) if v.is_object() => match serde_json::from_value(v.clone()) {
                Ok(c) => c,
                Err(e) => return err_response(400, "STATION_CONFIG_INVALID", e.to_string()),
            },
            Some(_) => {
                return err_response(
                    400,
                    "STATION_CONFIG_INVALID",
                    "Expected a JSON object for station start configuration",
                )
            }
        };

        let validated = match validate_start_config(&parsed) {
            Ok(v) => v,
            Err(resp) => return resp,
        };

        let identity = match load_or_create_identity(data_dir) {
            Ok(id) => id,
            Err(e) => return err_response(500, "STATION_IDENTITY_FAILED", e),
        };

        let seq_store: Arc<dyn SeqStore> = Arc::new(AtomicFileSeqStore::default_for_key_file(
            &key_file_path(data_dir),
        ));
        let client = match reqwest::Client::builder()
            .timeout(Duration::from_secs(15))
            .build()
        {
            Ok(c) => c,
            Err(e) => return err_response(500, "HTTP_CLIENT_INIT_FAILED", e.to_string()),
        };

        let cfg = ForwarderConfig {
            endpoint_base: validated.endpoint_url.clone(),
            source: validated.source.clone(),
            flush_ms: validated.flush_ms,
            contribute_enabled: validated.contribute_enabled,
            station_pos: validated.station_pos.clone(),
            recent_sentences_cap: HEARD_RING_CAPACITY,
            ..ForwarderConfig::default()
        };

        let id_for_task = identity.clone();
        let start_res = run_on_station_runtime(async move {
            start_station_forwarder(id_for_task, cfg, seq_store, client).await
        });

        let handle = match start_res {
            Ok(Ok(h)) => h,
            Ok(Err(e)) => return map_station_error(e),
            Err(e) => return err_response(500, "STATION_RUNTIME_ERROR", e),
        };

        let bound_udp = handle
            .local_udp_addr()
            .map(|a| a.to_string())
            .or_else(|| validated.udp_addr.clone());

        let meta = RuntimeMeta {
            station_id: identity.station_id.clone(),
            input_mode: validated.input_mode,
            udp_addr: bound_udp,
            serial_port: validated.serial_port,
            serial_baud: validated.serial_baud,
            endpoint_url: validated.endpoint_url,
            flush_ms: validated.flush_ms,
            contribute_enabled: validated.contribute_enabled,
        };

        self.active = Some(ActiveRun { handle, meta });
        self.last_start_config = Some(parsed);
        self.user_stopped = false;
        respond(200, self.build_status_value(&identity, data_dir))
    }

    fn take_active_for_stop(&mut self) -> Option<ActiveRun> {
        self.active.take()
    }

    fn record_stopped(&mut self, record: LastRunRecord) {
        self.last = Some(record);
    }

    pub fn stop(&mut self, data_dir: &Path) -> LocalApiResponse {
        self.user_stopped = true;
        let active = self.take_active_for_stop();
        let Some(active) = active else {
            let identity = match load_or_create_identity(data_dir) {
                Ok(id) => id,
                Err(e) => return err_response(500, "STATION_IDENTITY_FAILED", e),
            };
            let seq = load_persisted_seq(data_dir);
            return respond(
                200,
                json!({
                    "ok": true,
                    "running": false,
                    "stopped": false,
                    "station_id": identity.station_id,
                    "batches_sent": 0,
                    "sentences_received": 0,
                    "sentences_forwarded": 0,
                    "seq": seq,
                    "heard_count": 0,
                }),
            );
        };

        let record = finalize_active_run(active);
        let resp_body = stopped_response_body(&record, load_persisted_seq(data_dir));
        self.record_stopped(record);
        respond(200, resp_body)
    }

    /// Uyku/ağ kesintisi dönüşünde etkin istasyonun sağlığını denetler; kaynak koptuysa veya
    /// saat > 30 sn ileri atladıysa aynı kimlik ve atomik `seq` ile temiz yeniden başlatır.
    pub fn recover(&mut self, data_dir: &Path, body: Option<&Value>) -> LocalApiResponse {
        let parsed: RecoverStationRequest = match body {
            None | Some(Value::Null) => RecoverStationRequest::default(),
            Some(v) if v.is_object() => match serde_json::from_value(v.clone()) {
                Ok(req) => req,
                Err(e) => return err_response(400, "STATION_RECOVER_INVALID", e.to_string()),
            },
            Some(_) => {
                return err_response(
                    400,
                    "STATION_RECOVER_INVALID",
                    "Expected a JSON object for station recover request",
                )
            }
        };

        let reason = parsed
            .reason
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("wake_or_online")
            .to_string();
        let clock_jump_secs = match (parsed.prev_epoch_secs, parsed.now_epoch_secs) {
            (Some(prev), Some(now)) => detect_clock_jump_secs(prev, now),
            _ => None,
        };

        if let Some(active) = &self.active {
            let snap = active.handle.snapshot();
            let unhealthy = matches!(
                snap.source_state,
                SourceState::Error | SourceState::Disconnected | SourceState::Stopped
            );
            if !unhealthy && clock_jump_secs.is_none() && !parsed.force_restart {
                return respond(
                    200,
                    json!({
                        "ok": true,
                        "recovered": false,
                        "restarted": false,
                        "action": "healthy_noop",
                        "reason": reason,
                        "clock_jump_secs": Value::Null,
                        "running": true,
                        "station_id": active.meta.station_id,
                        "seq": snap.next_seq,
                    }),
                );
            }

            let Some(saved_cfg) = self.last_start_config.clone() else {
                return respond(
                    200,
                    json!({
                        "ok": true,
                        "recovered": false,
                        "restarted": false,
                        "action": "no_saved_config",
                        "reason": reason,
                        "clock_jump_secs": clock_jump_secs,
                        "running": !unhealthy,
                    }),
                );
            };
            if let Some(old) = self.take_active_for_stop() {
                let record = finalize_active_run(old);
                self.record_stopped(record);
            }
            let restart_body = serde_json::to_value(saved_cfg).ok();
            let started = self.start(data_dir, restart_body.as_ref());
            if started.status != 200 {
                return started;
            }
            return respond(
                200,
                json!({
                    "ok": true,
                    "recovered": true,
                    "restarted": true,
                    "action": "restarted",
                    "reason": reason,
                    "clock_jump_secs": clock_jump_secs,
                    "running": started.body["running"],
                    "station_id": started.body["station_id"],
                    "seq": started.body["seq"],
                    "udp_addr": started.body["udp_addr"],
                    "source_state": started.body["source_state"],
                }),
            );
        }

        let unexpected_stop = self.last.as_ref().is_some_and(|l| {
            matches!(
                l.snapshot.source_state,
                SourceState::Error | SourceState::Disconnected
            )
        });
        let should_restart_stopped = self.last_start_config.is_some()
            && (parsed.force_restart
                || (!self.user_stopped && (clock_jump_secs.is_some() || unexpected_stop)));

        if should_restart_stopped {
            if let Some(saved_cfg) = self.last_start_config.clone() {
                let restart_body = serde_json::to_value(saved_cfg).ok();
                let started = self.start(data_dir, restart_body.as_ref());
                if started.status != 200 {
                    return started;
                }
                return respond(
                    200,
                    json!({
                        "ok": true,
                        "recovered": true,
                        "restarted": true,
                        "action": "restarted",
                        "reason": reason,
                        "clock_jump_secs": clock_jump_secs,
                        "running": started.body["running"],
                        "station_id": started.body["station_id"],
                        "seq": started.body["seq"],
                        "udp_addr": started.body["udp_addr"],
                        "source_state": started.body["source_state"],
                    }),
                );
            }
        }

        respond(
            200,
            json!({
                "ok": true,
                "recovered": false,
                "restarted": false,
                "action": "idle",
                "reason": reason,
                "clock_jump_secs": clock_jump_secs,
                "running": false,
                "seq": load_persisted_seq(data_dir),
            }),
        )
    }
}

fn finalize_active_run(active: ActiveRun) -> LastRunRecord {
    let ActiveRun { handle, mut meta } = active;
    if let Some(addr) = handle.local_udp_addr() {
        if meta.input_mode == "udp" {
            meta.udp_addr = Some(addr.to_string());
        }
    }
    let _ = run_on_station_runtime(async { handle.flush_and_stop(STOP_TIMEOUT).await });
    let mut snapshot = handle.snapshot();
    snapshot.source_state = SourceState::Stopped;
    let heard = handle.recent_sentences_since(0, HEARD_RING_CAPACITY);
    LastRunRecord {
        meta,
        snapshot,
        heard,
    }
}

fn stopped_response_body(record: &LastRunRecord, persisted_seq: u64) -> Value {
    json!({
        "ok": true,
        "running": false,
        "stopped": true,
        "station_id": record.meta.station_id,
        "batches_sent": record.snapshot.accepted_batches_total,
        "sentences_received": record.snapshot.valid_sentences_total,
        "sentences_forwarded": record.snapshot.accepted_sentences_total,
        "seq": persisted_seq.max(record.snapshot.next_seq),
        "heard_count": record.heard.len(),
    })
}

struct ValidatedStartConfig {
    input_mode: String,
    udp_addr: Option<String>,
    serial_port: Option<String>,
    serial_baud: u32,
    endpoint_url: String,
    flush_ms: u64,
    contribute_enabled: bool,
    station_pos: Option<StationPositionArg>,
    source: StationSource,
}

fn validate_endpoint_url(raw: Option<&str>) -> Result<String, LocalApiResponse> {
    let endpoint = raw
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_ENDPOINT_URL)
        .trim_end_matches('/')
        .to_string();
    let allowed = endpoint.starts_with("https://")
        || endpoint.starts_with("http://127.0.0.1")
        || endpoint.starts_with("http://localhost")
        || endpoint.starts_with("http://[::1]");
    if !allowed || endpoint.len() > 512 {
        return Err(err_response(
            400,
            "INVALID_ENDPOINT_URL",
            "Endpoint URL must use https:// (or loopback http://127.0.0.1 for local testing)",
        ));
    }
    Ok(endpoint)
}

fn validate_optional_coords(
    lat: Option<f64>,
    lon: Option<f64>,
    opt_in: bool,
    require_coords_when_opt_in: bool,
) -> Result<Option<StationPositionArg>, LocalApiResponse> {
    match (lat, lon) {
        (Some(la), Some(lo)) => {
            if !la.is_finite()
                || !(-90.0..=90.0).contains(&la)
                || !lo.is_finite()
                || !(-180.0..=180.0).contains(&lo)
            {
                return Err(err_response(
                    400,
                    "INVALID_COORDINATES",
                    "lat must be in [-90, 90] and lon must be in [-180, 180]",
                ));
            }
            Ok(Some(StationPositionArg {
                lat: la,
                lon: lo,
                opt_in,
            }))
        }
        (None, None) => {
            if require_coords_when_opt_in && opt_in {
                return Err(err_response(
                    400,
                    "COORDINATES_REQUIRED_FOR_OPT_IN",
                    "location_opt_in=true requires both lat and lon",
                ));
            }
            Ok(None)
        }
        _ => Err(err_response(
            400,
            "INVALID_COORDINATES",
            "Both lat and lon must be provided together",
        )),
    }
}

fn validate_udp_syntax(addr: &str) -> Result<(), LocalApiResponse> {
    if addr.parse::<SocketAddr>().is_ok() {
        return Ok(());
    }
    if let Some((host, port_str)) = addr.rsplit_once(':') {
        let clean_host = host.trim_matches(|c| c == '[' || c == ']');
        if clean_host.eq_ignore_ascii_case("localhost") && port_str.parse::<u16>().is_ok() {
            return Ok(());
        }
    }
    Err(err_response(
        400,
        "INVALID_UDP_ADDR",
        format!("Invalid UDP bind address '{addr}'; expected host:port such as 127.0.0.1:10110"),
    ))
}

fn validate_start_config(
    cfg: &StartStationConfig,
) -> Result<ValidatedStartConfig, LocalApiResponse> {
    let flush_ms = cfg.flush_ms.unwrap_or(DEFAULT_FLUSH_MS);
    if flush_ms < DEFAULT_FLUSH_MS {
        return Err(respond(
            400,
            json!({
                "ok": false,
                "error": "FLUSH_MS_TOO_LOW",
                "detail": format!("flush_ms must be >= {DEFAULT_FLUSH_MS} ms (S3 rate-limit guard)"),
                "min_flush_ms": DEFAULT_FLUSH_MS,
            }),
        ));
    }
    if flush_ms > MAX_FLUSH_MS {
        return Err(err_response(
            400,
            "FLUSH_MS_TOO_HIGH",
            format!("flush_ms must be <= {MAX_FLUSH_MS} ms"),
        ));
    }

    let endpoint_url = validate_endpoint_url(cfg.endpoint_url.as_deref())?;
    let contribute_enabled = cfg.contribute_enabled.unwrap_or(true);
    let opt_in = cfg.location_opt_in.unwrap_or(false);
    let station_pos = validate_optional_coords(cfg.lat, cfg.lon, opt_in, false)?;

    let raw_mode = match cfg.input_mode.as_deref().map(str::trim) {
        Some(m) if !m.is_empty() => m.to_ascii_lowercase(),
        _ => {
            if cfg
                .serial_port
                .as_deref()
                .map(str::trim)
                .is_some_and(|s| !s.is_empty())
            {
                "serial".to_string()
            } else {
                "udp".to_string()
            }
        }
    };

    let serial_baud = cfg.serial_baud.unwrap_or(DEFAULT_SERIAL_BAUD);
    if !(300..=921_600).contains(&serial_baud) {
        return Err(err_response(
            400,
            "INVALID_SERIAL_BAUD",
            "serial_baud must be between 300 and 921600",
        ));
    }

    match raw_mode.as_str() {
        "udp" => {
            let udp_addr = cfg
                .udp_addr
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(DEFAULT_UDP_ADDR)
                .to_string();
            validate_udp_syntax(&udp_addr)?;
            let allow_non_loopback = cfg.allow_non_loopback.unwrap_or(false);
            if let Err(e) = validate_udp_bind_addr(&udp_addr, allow_non_loopback) {
                return Err(map_station_error(e));
            }
            Ok(ValidatedStartConfig {
                input_mode: "udp".to_string(),
                udp_addr: Some(udp_addr.clone()),
                serial_port: None,
                serial_baud,
                endpoint_url,
                flush_ms,
                contribute_enabled,
                station_pos,
                source: StationSource::Udp {
                    bind_addr: udp_addr,
                    allow_non_loopback,
                },
            })
        }
        "serial" => {
            #[cfg(target_os = "android")]
            {
                Err(err_response(
                    400,
                    "USB_SERIAL_UNSUPPORTED_ON_ANDROID",
                    "USB serial AIS receivers are not supported on Android; use UDP instead",
                ))
            }
            #[cfg(not(target_os = "android"))]
            {
                let Some(port_name) = cfg
                    .serial_port
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(String::from)
                else {
                    return Err(err_response(
                        400,
                        "SERIAL_PORT_REQUIRED",
                        "serial_port is required when input_mode is 'serial'",
                    ));
                };
                Ok(ValidatedStartConfig {
                    input_mode: "serial".to_string(),
                    udp_addr: None,
                    serial_port: Some(port_name.clone()),
                    serial_baud,
                    endpoint_url,
                    flush_ms,
                    contribute_enabled,
                    station_pos,
                    source: StationSource::Serial {
                        port_name,
                        baud_rate: serial_baud,
                    },
                })
            }
        }
        other => Err(err_response(
            400,
            "INVALID_INPUT_MODE",
            format!("Unsupported input_mode '{other}'; expected 'udp' or 'serial'"),
        )),
    }
}

fn map_station_error(err: StationError) -> LocalApiResponse {
    match err {
        StationError::NonLoopbackRefused(detail) => {
            err_response(400, "NON_LOOPBACK_REFUSED", detail)
        }
        StationError::PortInUse(detail) => err_response(409, "PORT_IN_USE", detail),
        StationError::InvalidArg(detail) => err_response(400, "INVALID_ARGUMENT", detail),
        StationError::UnsupportedSource(detail) => err_response(400, "UNSUPPORTED_SOURCE", detail),
        StationError::SerialDisconnected(detail) => {
            err_response(404, "SERIAL_PORT_NOT_FOUND", detail)
        }
        other => err_response(500, "STATION_START_FAILED", other.to_string()),
    }
}

fn status_json_from_parts(
    identity: &StationIdentity,
    running: bool,
    meta: &RuntimeMeta,
    effective_udp: Option<String>,
    snap: Option<&ForwarderSnapshot>,
    seq: u64,
    heard_count: usize,
) -> Value {
    let last_error = snap.and_then(|s| {
        s.source_error_detail
            .clone()
            .or_else(|| s.last_server_error_detail.clone())
            .or_else(|| s.source_error_code.clone())
            .or_else(|| s.last_server_error_code.clone())
    });
    let source_state = match snap.map(|s| s.source_state) {
        Some(SourceState::Starting) => "starting",
        Some(SourceState::Listening) => "listening",
        Some(SourceState::Disconnected) => "disconnected",
        Some(SourceState::Error) => "error",
        Some(SourceState::Stopped) => "stopped",
        None => "idle",
    };

    json!({
        "ok": true,
        "running": running,
        "station_id": identity.station_id,
        "pubkey_hex": identity.pubkey_hex,
        "input_mode": meta.input_mode,
        "udp_addr": effective_udp,
        "serial_port": meta.serial_port,
        "serial_baud": meta.serial_baud,
        "endpoint_url": meta.endpoint_url,
        "flush_ms": meta.flush_ms,
        "contribute_enabled": snap.map(|s| s.contribute_enabled).unwrap_or(meta.contribute_enabled),
        "batches_sent": snap.map(|s| s.accepted_batches_total).unwrap_or(0),
        "sentences_received": snap.map(|s| s.valid_sentences_total).unwrap_or(0),
        "sentences_forwarded": snap.map(|s| s.accepted_sentences_total).unwrap_or(0),
        "last_flush_utc": snap.and_then(|s| s.last_accepted_utc.clone()),
        "last_error": last_error,
        "seq": seq,
        "heard_count": heard_count,
        "source_state": source_state,
        "sentences_per_minute": snap.map(|s| s.sentences_per_minute).unwrap_or(0),
        "checksum_failed": snap.map(|s| s.checksum_failed_total).unwrap_or(0),
        "waiting_sentences": snap.map(|s| s.waiting_sentences).unwrap_or(0),
        "dropped_queue_full": snap.map(|s| s.dropped_queue_full).unwrap_or(0),
        "dropped_expired_age": snap.map(|s| s.dropped_expired_age).unwrap_or(0),
        "seq_resyncs_409": snap.map(|s| s.seq_resyncs_409).unwrap_or(0),
        "rate_limited_429": snap.map(|s| s.rate_limited_429_total).unwrap_or(0),
        "quarantined": snap.map(|s| s.quarantined).unwrap_or(false),
        "quarantine_reason": snap.and_then(|s| s.quarantine_reason.clone()),
    })
}

// ---------------------------------------------------------------------------------------------
// Local API handlers (`/api/v1/desktop/station/*`)
// ---------------------------------------------------------------------------------------------

/// `GET /api/v1/desktop/station/status`
pub fn status(data_dir: &Path) -> LocalApiResponse {
    let guard = global_manager().lock().unwrap_or_else(|p| p.into_inner());
    guard.status(data_dir)
}

/// `GET /api/v1/desktop/station/ports`
#[cfg(target_os = "android")]
pub fn ports() -> LocalApiResponse {
    respond(
        200,
        json!({
            "ok": true,
            "ports": [],
            "usb_supported": false,
            "reason": "USB_SERIAL_UNSUPPORTED_ON_ANDROID",
            "default_baud": DEFAULT_SERIAL_BAUD,
        }),
    )
}

/// `GET /api/v1/desktop/station/ports`
#[cfg(not(target_os = "android"))]
pub fn ports() -> LocalApiResponse {
    match list_serial_ports() {
        Ok(list) => respond(
            200,
            json!({
                "ok": true,
                "usb_supported": true,
                "default_baud": DEFAULT_SERIAL_BAUD,
                "ports": list,
            }),
        ),
        Err(StationError::SerialDisconnected(_)) => respond(
            200,
            json!({
                "ok": true,
                "usb_supported": true,
                "default_baud": DEFAULT_SERIAL_BAUD,
                "ports": [],
            }),
        ),
        Err(e) => err_response(500, "SERIAL_PORTS_ENUM_FAILED", e.to_string()),
    }
}

/// `GET /api/v1/desktop/station/heard`
pub fn heard(data_dir: &Path) -> LocalApiResponse {
    let guard = global_manager().lock().unwrap_or_else(|p| p.into_inner());
    guard.heard(data_dir)
}

/// `POST /api/v1/desktop/station/start`
pub fn start(data_dir: &Path, body: Option<&Value>) -> LocalApiResponse {
    let mut guard = global_manager().lock().unwrap_or_else(|p| p.into_inner());
    guard.start(data_dir, body)
}

/// Etkin AIS istasyonunun çalışıp çalışmadığını bildirir (sistem tepsisi kapanış kuralı için).
pub fn is_running() -> bool {
    let guard = global_manager().lock().unwrap_or_else(|p| p.into_inner());
    guard.is_active_running()
}

/// Uygulama çıkışı veya güncelleme kurulumu öncesinde istasyonu temizce boşaltıp durdurur.
pub fn stop_for_shutdown(data_dir: &Path) -> bool {
    let _ = data_dir;
    let active = {
        let mut guard = global_manager().lock().unwrap_or_else(|p| p.into_inner());
        guard.user_stopped = true;
        guard.take_active_for_stop()
    };
    let Some(active) = active else {
        return false;
    };
    let record = finalize_active_run(active);
    let mut guard = global_manager().lock().unwrap_or_else(|p| p.into_inner());
    guard.record_stopped(record);
    true
}

/// `POST /api/v1/desktop/station/recover`
pub fn recover(data_dir: &Path, body: Option<&Value>) -> LocalApiResponse {
    let mut guard = global_manager().lock().unwrap_or_else(|p| p.into_inner());
    guard.recover(data_dir, body)
}

/// `POST /api/v1/desktop/station/stop`
pub fn stop(data_dir: &Path) -> LocalApiResponse {
    // Release mutex across the async flush/stop so concurrent `status`/`heard` calls never stall.
    let active = {
        let mut guard = global_manager().lock().unwrap_or_else(|p| p.into_inner());
        guard.user_stopped = true;
        guard.take_active_for_stop()
    };
    let Some(active) = active else {
        let identity = match load_or_create_identity(data_dir) {
            Ok(id) => id,
            Err(e) => return err_response(500, "STATION_IDENTITY_FAILED", e),
        };
        let seq = load_persisted_seq(data_dir);
        return respond(
            200,
            json!({
                "ok": true,
                "running": false,
                "stopped": false,
                "station_id": identity.station_id,
                "batches_sent": 0,
                "sentences_received": 0,
                "sentences_forwarded": 0,
                "seq": seq,
                "heard_count": 0,
            }),
        );
    };

    let record = finalize_active_run(active);
    let resp_body = stopped_response_body(&record, load_persisted_seq(data_dir));
    let mut guard = global_manager().lock().unwrap_or_else(|p| p.into_inner());
    guard.record_stopped(record);
    respond(200, resp_body)
}

/// `POST /api/v1/desktop/station/register-payload`
pub fn register_payload(data_dir: &Path, body: Option<&Value>) -> LocalApiResponse {
    let parsed: RegisterPayloadRequest = match body {
        None | Some(Value::Null) => RegisterPayloadRequest::default(),
        Some(v) if v.is_object() => match serde_json::from_value(v.clone()) {
            Ok(req) => req,
            Err(e) => return err_response(400, "REGISTER_BODY_INVALID", e.to_string()),
        },
        Some(_) => {
            return err_response(
                400,
                "REGISTER_BODY_INVALID",
                "Expected a JSON object for register-payload",
            )
        }
    };

    let station_kind = match parsed.station_kind.as_deref().map(str::trim) {
        None | Some("") => "desktop",
        Some(k) if k.eq_ignore_ascii_case("desktop") => "desktop",
        Some(k) if k.eq_ignore_ascii_case("shore") => "shore",
        Some(k) if k.eq_ignore_ascii_case("ship") => "ship",
        Some(other) => {
            return err_response(
                400,
                "INVALID_STATION_KIND",
                format!(
                    "Unsupported station_kind '{other}'; expected 'desktop', 'shore', or 'ship'"
                ),
            )
        }
    };

    let label = parsed
        .label
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(64).collect::<String>());

    let opt_in = parsed.location_opt_in.unwrap_or(false);
    // Validate coordinates if provided, and include them in the signed payload ONLY when opted in.
    let validated_coords = match validate_optional_coords(parsed.lat, parsed.lon, opt_in, true) {
        Ok(c) => c,
        Err(resp) => return resp,
    };
    let signed_pos = if opt_in { validated_coords } else { None };

    let identity = match load_or_create_identity(data_dir) {
        Ok(id) => id,
        Err(e) => return err_response(500, "STATION_IDENTITY_FAILED", e),
    };
    let timestamp_utc = chrono::Utc::now().to_rfc3339();
    let payload = match build_signed_register_payload(
        &identity,
        label,
        station_kind,
        signed_pos,
        &timestamp_utc,
    ) {
        Ok(p) => p,
        Err(e) => return err_response(500, "REGISTER_SIGN_FAILED", e.to_string()),
    };

    let mut obj = Map::new();
    obj.insert("ok".into(), json!(true));
    obj.insert("station_id".into(), json!(identity.station_id));
    obj.insert("pubkey_hex".into(), json!(payload.pubkey_hex));
    obj.insert("timestamp_utc".into(), json!(payload.timestamp_utc));
    obj.insert("signature_hex".into(), json!(payload.signature_hex));
    if let Some(lbl) = payload.label {
        obj.insert("label".into(), json!(lbl));
    }
    obj.insert("station_kind".into(), json!(payload.station_kind));
    if payload.location_opt_in {
        if let (Some(lat), Some(lon)) = (payload.lat, payload.lon) {
            obj.insert("lat".into(), json!(lat));
            obj.insert("lon".into(), json!(lon));
        }
    }
    obj.insert("location_opt_in".into(), json!(payload.location_opt_in));
    if let Some(cid) = parsed
        .company_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        obj.insert("company_id".into(), json!(cid));
    }

    respond(200, Value::Object(obj))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::local_api::{self, LocalApiRequest, LocalContext};
    use crate::local_store::tests::temp_dir;
    use caelus_station::{build_register_sign_message, derive_station_id};
    use caelus_vault::ed25519_verify_verified;
    use std::net::UdpSocket;

    const VALID_AIVDM: &str = "!AIVDM,1,1,,B,177KQJ5000G?tO`K>RA1wUbN0TKH,0*5C";
    const BAD_CHECKSUM_AIVDM: &str = "!AIVDM,1,1,,B,177KQJ5000G?tO`K>RA1wUbN0TKH,0*00";

    /// Serializes tests that touch the global `STATION_MANAGER` through `local_api::handle`.
    static GLOBAL_API_TEST_LOCK: Mutex<()> = Mutex::new(());

    fn decode_hex(s: &str) -> Vec<u8> {
        assert_eq!(s.len() % 2, 0);
        (0..s.len())
            .step_by(2)
            .map(|i| u8::from_str_radix(&s[i..i + 2], 16).expect("valid hex byte"))
            .collect()
    }

    fn encode_hex(bytes: &[u8]) -> String {
        bytes.iter().map(|b| format!("{b:02x}")).collect()
    }

    fn ctx_for(dir: PathBuf) -> LocalContext {
        LocalContext {
            app_version: "0.4.0-test".into(),
            data_dir: dir,
        }
    }

    #[test]
    fn sealed_identity_round_trip_never_writes_plaintext_seed_hex() {
        let dir = temp_dir("station-id");
        let id1 = load_or_create_identity(&dir).expect("create sealed identity");
        assert!(id1.station_id.starts_with("stn_"));
        assert_eq!(id1.station_id, derive_station_id(&id1.pubkey_hex));
        assert_eq!(id1.pubkey_hex.len(), 64);

        let key_path = key_file_path(&dir);
        let raw_disk = std::fs::read_to_string(&key_path).expect("read key file");
        let seed_hex = encode_hex(&id1.seed_bytes()[..]);
        assert!(
            !raw_disk.contains(&seed_hex),
            "S5 violation: plaintext Ed25519 seed hex found on disk"
        );
        assert!(
            !raw_disk.contains("seed_hex"),
            "S5 violation: key file must not contain seed_hex field"
        );
        assert!(raw_disk.contains("sealed_seed_envelope"));
        assert!(raw_disk.contains(r#""version": 2"#));

        let id2 = load_or_create_identity(&dir).expect("reload sealed identity");
        assert_eq!(id2.station_id, id1.station_id);
        assert_eq!(id2.pubkey_hex, id1.pubkey_hex);
        assert_eq!(&id2.seed_bytes()[..], &id1.seed_bytes()[..]);
    }

    #[test]
    fn signed_registration_payload_verifies_with_caelus_vault_and_respects_location_opt_in() {
        let dir = temp_dir("station-reg");

        // Without location_opt_in, lat/lon must NOT leak into the payload even if passed.
        let res = register_payload(
            &dir,
            Some(&json!({
                "label": "Pire Ofis",
                "station_kind": "desktop",
                "lat": 37.9422,
                "lon": 23.6418,
                "location_opt_in": false
            })),
        );
        assert_eq!(res.status, 200);
        assert_eq!(res.body["ok"], json!(true));
        assert_eq!(res.body["answered_by"], json!("cihazda"));
        assert_eq!(res.body["station_kind"], json!("desktop"));
        assert_eq!(res.body["label"], json!("Pire Ofis"));
        assert_eq!(res.body["location_opt_in"], json!(false));
        assert!(res.body.get("lat").is_none());
        assert!(res.body.get("lon").is_none());

        let station_id = res.body["station_id"].as_str().expect("station_id");
        let pubkey_hex = res.body["pubkey_hex"].as_str().expect("pubkey_hex");
        let timestamp_utc = res.body["timestamp_utc"].as_str().expect("timestamp_utc");
        let signature_hex = res.body["signature_hex"].as_str().expect("signature_hex");
        assert_eq!(station_id, derive_station_id(pubkey_hex));

        let msg = build_register_sign_message(pubkey_hex, timestamp_utc);
        let pub_bytes: [u8; 32] = decode_hex(pubkey_hex).try_into().expect("32-byte pubkey");
        let sig_bytes: [u8; 64] = decode_hex(signature_hex)
            .try_into()
            .expect("64-byte signature");
        ed25519_verify_verified(&pub_bytes, msg.as_bytes(), &sig_bytes)
            .expect("caelus_vault Ed25519 verification must pass");

        // With explicit opt-in, lat/lon ARE included and verify identically.
        let res_opt_in = register_payload(
            &dir,
            Some(&json!({
                "label": "Pire Ofis",
                "station_kind": "shore",
                "lat": 37.9422,
                "lon": 23.6418,
                "location_opt_in": true,
                "company_id": "cmp_test"
            })),
        );
        assert_eq!(res_opt_in.status, 200);
        assert_eq!(res_opt_in.body["location_opt_in"], json!(true));
        assert_eq!(res_opt_in.body["lat"], json!(37.9422));
        assert_eq!(res_opt_in.body["lon"], json!(23.6418));
        assert_eq!(res_opt_in.body["company_id"], json!("cmp_test"));

        // Invalid inputs rejected cleanly.
        assert_eq!(
            register_payload(&dir, Some(&json!({ "station_kind": "satellite" }))).status,
            400
        );
        assert_eq!(
            register_payload(&dir, Some(&json!({ "location_opt_in": true }))).status,
            400
        );
        assert_eq!(
            register_payload(
                &dir,
                Some(&json!({ "lat": 95.0, "lon": 23.0, "location_opt_in": true }))
            )
            .status,
            400
        );
    }

    #[test]
    fn local_api_routes_answer_honestly_and_reject_invalid_inputs() {
        let _guard = GLOBAL_API_TEST_LOCK
            .lock()
            .unwrap_or_else(|p| p.into_inner());
        let dir = temp_dir("station-local-api");
        let c = ctx_for(dir.clone());

        // Ensure clean initial stop state.
        let _ = local_api::handle(
            &LocalApiRequest {
                method: "POST".into(),
                path: "/api/v1/desktop/station/stop".into(),
                body: None,
            },
            &c,
        );

        let st = local_api::handle(
            &LocalApiRequest {
                method: "GET".into(),
                path: "/api/v1/desktop/station/status".into(),
                body: None,
            },
            &c,
        )
        .expect("status route");
        assert_eq!(st.status, 200);
        assert_eq!(st.body["ok"], json!(true));
        assert_eq!(st.body["running"], json!(false));
        assert_eq!(st.body["input_mode"], json!("udp"));
        assert_eq!(st.body["serial_baud"], json!(38_400));
        assert_eq!(st.body["seq"], json!(1));
        assert_eq!(st.body["heard_count"], json!(0));
        assert_eq!(st.body["answered_by"], json!("cihazda"));
        assert!(st.body["station_id"]
            .as_str()
            .is_some_and(|s| s.starts_with("stn_")));

        let pt = local_api::handle(
            &LocalApiRequest {
                method: "GET".into(),
                path: "/api/v1/desktop/station/ports".into(),
                body: None,
            },
            &c,
        )
        .expect("ports route");
        assert_eq!(pt.status, 200);
        assert_eq!(pt.body["ok"], json!(true));
        assert!(pt.body["ports"].is_array());
        assert_eq!(pt.body["answered_by"], json!("cihazda"));

        let hd = local_api::handle(
            &LocalApiRequest {
                method: "GET".into(),
                path: "/api/v1/desktop/station/heard".into(),
                body: None,
            },
            &c,
        )
        .expect("heard route");
        assert_eq!(hd.status, 200);
        assert_eq!(hd.body["ok"], json!(true));
        assert_eq!(hd.body["running"], json!(false));
        assert_eq!(hd.body["sentences"], json!([]));
        assert_eq!(hd.body["total_received"], json!(0));
        assert_eq!(hd.body["answered_by"], json!("cihazda"));

        let rp = local_api::handle(
            &LocalApiRequest {
                method: "POST".into(),
                path: "/api/v1/desktop/station/register-payload".into(),
                body: Some(json!({ "label": "Istanbul" })),
            },
            &c,
        )
        .expect("register-payload route");
        assert_eq!(rp.status, 200);
        assert_eq!(rp.body["station_id"], st.body["station_id"]);
        assert_eq!(rp.body["answered_by"], json!("cihazda"));

        // S3: flush_ms < 10_000 must be rejected.
        let low_flush = local_api::handle(
            &LocalApiRequest {
                method: "POST".into(),
                path: "/api/v1/desktop/station/start".into(),
                body: Some(json!({ "flush_ms": 5000 })),
            },
            &c,
        )
        .expect("start route");
        assert_eq!(low_flush.status, 400);
        assert_eq!(low_flush.body["error"], json!("FLUSH_MS_TOO_LOW"));

        // Non-loopback UDP refused unless explicitly allowed.
        let non_loop = local_api::handle(
            &LocalApiRequest {
                method: "POST".into(),
                path: "/api/v1/desktop/station/start".into(),
                body: Some(json!({ "udp_addr": "0.0.0.0:10110" })),
            },
            &c,
        )
        .expect("start route");
        assert_eq!(non_loop.status, 400);
        assert_eq!(non_loop.body["error"], json!("NON_LOOPBACK_REFUSED"));

        // Serial mode without port name rejected.
        let no_serial = local_api::handle(
            &LocalApiRequest {
                method: "POST".into(),
                path: "/api/v1/desktop/station/start".into(),
                body: Some(json!({ "input_mode": "serial" })),
            },
            &c,
        )
        .expect("start route");
        assert_eq!(no_serial.status, 400);
        assert_eq!(no_serial.body["error"], json!("SERIAL_PORT_REQUIRED"));

        // Remote register endpoint MUST NOT be intercepted locally (goes to Cloudflare Worker).
        let remote = local_api::handle(
            &LocalApiRequest {
                method: "POST".into(),
                path: "/api/v1/desktop/station/register".into(),
                body: Some(json!({})),
            },
            &c,
        );
        assert!(remote.is_none());
    }

    #[test]
    fn start_and_stop_over_loopback_udp_records_valid_aivdm_in_heard_buffer() {
        let dir = temp_dir("station-udp");
        let mut mgr = StationManager::new();

        let started = mgr.start(
            &dir,
            Some(&json!({
                "input_mode": "udp",
                "udp_addr": "127.0.0.1:0",
                "flush_ms": 10_000,
                "contribute_enabled": false
            })),
        );
        assert_eq!(started.status, 200, "start failed: {:?}", started.body);
        assert_eq!(started.body["running"], json!(true));
        let bound_addr = started.body["udp_addr"]
            .as_str()
            .expect("bound udp addr")
            .to_string();
        assert!(bound_addr.starts_with("127.0.0.1:"));
        assert!(!bound_addr.ends_with(":0"));

        // Send one bad checksum line and one valid AIVDM line over real loopback UDP.
        let sender = UdpSocket::bind("127.0.0.1:0").expect("bind udp sender");
        sender
            .send_to(format!("{BAD_CHECKSUM_AIVDM}\r\n").as_bytes(), &bound_addr)
            .expect("send bad checksum");
        sender
            .send_to(format!("{VALID_AIVDM}\r\n").as_bytes(), &bound_addr)
            .expect("send valid aivdm");

        // Poll briefly for async UDP receive (bounded at 2s).
        let deadline = std::time::Instant::now() + Duration::from_secs(2);
        let mut received = false;
        while std::time::Instant::now() < deadline {
            let heard = mgr.heard(&dir);
            if heard.body["total_received"].as_u64().unwrap_or(0) >= 1 {
                received = true;
                break;
            }
            std::thread::sleep(Duration::from_millis(25));
        }
        assert!(received, "station did not receive loopback AIVDM sentence");

        let heard = mgr.heard(&dir);
        assert_eq!(heard.status, 200);
        assert_eq!(heard.body["running"], json!(true));
        assert_eq!(heard.body["total_received"], json!(1));
        assert_eq!(heard.body["answered_by"], json!("cihazda"));
        let sentences = heard.body["sentences"].as_array().expect("sentences array");
        assert_eq!(sentences.len(), 1);
        assert_eq!(sentences[0]["raw"], json!(VALID_AIVDM));
        assert!(sentences[0]["received_at_utc"]
            .as_str()
            .is_some_and(|s| !s.is_empty()));

        let status_running = mgr.status(&dir);
        assert_eq!(status_running.body["sentences_received"], json!(1));
        assert_eq!(status_running.body["checksum_failed"], json!(1));
        assert_eq!(status_running.body["heard_count"], json!(1));

        // Clean shutdown.
        let stopped = mgr.stop(&dir);
        assert_eq!(stopped.status, 200);
        assert_eq!(stopped.body["ok"], json!(true));
        assert_eq!(stopped.body["running"], json!(false));
        assert_eq!(stopped.body["stopped"], json!(true));
        assert_eq!(stopped.body["sentences_received"], json!(1));
        assert_eq!(stopped.body["answered_by"], json!("cihazda"));

        let status_after = mgr.status(&dir);
        assert_eq!(status_after.body["running"], json!(false));

        // Second stop is idempotent.
        let stopped_again = mgr.stop(&dir);
        assert_eq!(stopped_again.status, 200);
        assert_eq!(stopped_again.body["stopped"], json!(false));
    }

    #[test]
    fn clock_jump_detection_and_wake_recovery_preserve_identity_and_seq() {
        assert_eq!(detect_clock_jump_secs(1_000, 1_030), None);
        assert_eq!(detect_clock_jump_secs(1_000, 995), None);
        assert_eq!(detect_clock_jump_secs(1_000, 1_031), Some(31));
        assert_eq!(detect_clock_jump_secs(1_000, 5_000), Some(4_000));

        let dir = temp_dir("station-recover");
        let mut mgr = StationManager::new();

        // Idle recovery does not start anything.
        let idle = mgr.recover(&dir, Some(&json!({ "reason": "online" })));
        assert_eq!(idle.status, 200);
        assert_eq!(idle.body["action"], json!("idle"));
        assert_eq!(idle.body["restarted"], json!(false));

        let started = mgr.start(
            &dir,
            Some(&json!({
                "input_mode": "udp",
                "udp_addr": "127.0.0.1:0",
                "flush_ms": 10_000,
                "contribute_enabled": false
            })),
        );
        assert_eq!(started.status, 200);
        assert!(mgr.is_active_running());
        let orig_station_id = started.body["station_id"].clone();
        let orig_seq = started.body["seq"].as_u64().expect("seq");

        // Healthy active station without clock jump is left undisturbed.
        let healthy = mgr.recover(
            &dir,
            Some(&json!({
                "reason": "online",
                "prev_epoch_secs": 1_000,
                "now_epoch_secs": 1_010
            })),
        );
        assert_eq!(healthy.status, 200);
        assert_eq!(healthy.body["action"], json!("healthy_noop"));
        assert_eq!(healthy.body["restarted"], json!(false));

        // Sleep/wake forward clock jump > 30s cleanly restarts while preserving identity and seq.
        let recovered = mgr.recover(
            &dir,
            Some(&json!({
                "reason": "system_wake",
                "prev_epoch_secs": 1_000,
                "now_epoch_secs": 1_450
            })),
        );
        assert_eq!(recovered.status, 200);
        assert_eq!(recovered.body["recovered"], json!(true));
        assert_eq!(recovered.body["restarted"], json!(true));
        assert_eq!(recovered.body["action"], json!("restarted"));
        assert_eq!(recovered.body["clock_jump_secs"], json!(450));
        assert_eq!(recovered.body["station_id"], orig_station_id);
        assert!(recovered.body["seq"].as_u64().unwrap_or(0) >= orig_seq);
        assert!(mgr.is_active_running());

        // User-initiated stop must NOT be auto-restarted by a subsequent wake event.
        let stopped = mgr.stop(&dir);
        assert_eq!(stopped.status, 200);
        assert!(!mgr.is_active_running());
        let after_stop = mgr.recover(
            &dir,
            Some(&json!({
                "reason": "system_wake",
                "prev_epoch_secs": 2_000,
                "now_epoch_secs": 2_200
            })),
        );
        assert_eq!(after_stop.status, 200);
        assert_eq!(after_stop.body["action"], json!("idle"));
        assert_eq!(after_stop.body["restarted"], json!(false));
    }
}
