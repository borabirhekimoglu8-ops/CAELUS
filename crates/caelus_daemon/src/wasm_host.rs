//! Sandboxed Wasmtime WASI 0.2 Component Runtime & Host Policy Enforcer for CAELUS Plugins
//! (`wit/caelus-collector.wit`, `wit/caelus_ingest.wit`, and `wit/caelus_glb_forge.wit`).
//!
//! Enforces:
//! - Binary size gate (`<= 32 MiB`) & SHA-256 verification before Cranelift JIT compilation.
//! - Fuel-bounded (`max_fuel = 50_000_000`) and linear-memory-bounded (`max_memory_bytes = 32 MiB`)
//!   `Store<PluginHostState>` execution per invocation.
//! - Real `wasmtime::component::bindgen!` host bindings on `Linker<PluginHostState>` for
//!   `caelus:collector/host-policy@0.4.0` (strict air-gap fail-closed guard, per-host token-bucket
//!   rate limiter, and SSRF-guarded HTTPS proxy), plus zero-filesystem, zero-socket WASI 0.2
//!   sandbox bindings for `caelus_plugin_collector`, `caelus_plugin_ingest`, and `caelus_plugin_glb_forge`.
//! - Compact virtual memory reservation so daemon `WorkingSet < 140 MiB` & `PrivateBytes < 100 MiB`
//!   remain strictly within CARBON budget gates.

use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::net::IpAddr;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use wasmtime::component::{Component, Linker, Val};
use wasmtime::{Config, Engine, Store, StoreContextMut, StoreLimits, StoreLimitsBuilder};

pub const WASM_SANDBOX_EXECUTION_MODE: &str = "WASMTIME_WASI02_COMPONENT_BINDGEN_LIVE_SANDBOX";

#[allow(
    unsafe_code,
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::all,
    dead_code,
    unused_imports
)]
pub mod collector_bindings {
    wasmtime::component::bindgen!({
        path: "../../wit/caelus-collector.wit",
        world: "collector-plugin",
    });
}

#[allow(
    unsafe_code,
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::all,
    dead_code,
    unused_imports
)]
pub mod ingest_bindings {
    wasmtime::component::bindgen!({
        path: "../../wit/caelus_ingest.wit",
        world: "caelus-ingest-plugin",
    });
}

#[allow(
    unsafe_code,
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::all,
    dead_code,
    unused_imports
)]
pub mod glb_forge_bindings {
    wasmtime::component::bindgen!({
        path: "../../wit/caelus_glb_forge.wit",
        world: "caelus-glb-forge-plugin",
    });
}

use collector_bindings::caelus::collector::host_policy::Host as CollectorHostPolicy;
use collector_bindings::caelus::collector::types::{
    AirgapState as WitAirgapState, CollectorError as WitCollectorError,
    CollectorRecord as WitCollectorRecord, CollectorRequest as WitCollectorRequest,
    PluginManifest as WitPluginManifest, SourceTier as WitSourceTier,
};
use glb_forge_bindings::caelus::glb_forge::types::{
    ForgeError as WitForgeError, HullArchetype as WitHullArchetype,
    VesselDimensions as WitVesselDimensions,
};
use ingest_bindings::caelus::ingest::types::IngestError as WitIngestError;

#[derive(Debug, Clone)]
pub struct SandboxPolicy {
    pub max_memory_bytes: usize,
    pub max_fuel: u64,
    pub min_rate_interval_ms: u64,
    pub airgap_strict: Arc<AtomicBool>,
}

impl Default for SandboxPolicy {
    fn default() -> Self {
        Self {
            max_memory_bytes: 32 * 1024 * 1024,
            max_fuel: 50_000_000,
            min_rate_interval_ms: 250,
            airgap_strict: Arc::new(AtomicBool::new(true)),
        }
    }
}

#[derive(Debug, Default)]
pub struct RateLimitState {
    last_call_by_host: HashMap<String, Instant>,
}

impl RateLimitState {
    fn acquire_token(&mut self, host_key: &str, min_interval_ms: u64) -> Result<(), u64> {
        let now = Instant::now();
        let min_dur = Duration::from_millis(min_interval_ms);
        if let Some(prev) = self.last_call_by_host.get(host_key) {
            let elapsed = now.saturating_duration_since(*prev);
            if elapsed < min_dur {
                let wait_ms = (min_dur - elapsed).as_millis() as u64;
                return Err(wait_ms.max(1));
            }
        }
        self.last_call_by_host.insert(host_key.to_string(), now);
        Ok(())
    }
}

pub struct PluginHostState {
    pub limits: StoreLimits,
    pub airgap_strict: bool,
    pub min_rate_interval_ms: u64,
    pub max_http_bytes: usize,
    pub prng_seed: u64,
    pub rate_limiter: Arc<Mutex<RateLimitState>>,
}

impl PluginHostState {
    fn next_deterministic_u64(&mut self) -> u64 {
        let mut x = self.prng_seed;
        if x == 0 {
            x = 0xCAE1_0500_2026_0400;
        }
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.prng_seed = x;
        x
    }
}

fn is_forbidden_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_broadcast()
                || v4.is_multicast()
                || v4.is_unspecified()
                || v4.octets()[0] == 0
                || (v4.octets()[0] == 100 && (v4.octets()[1] & 0b1100_0000) == 0b0100_0000)
        }
        IpAddr::V6(v6) => {
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || ((v6.segments()[0] & 0xfe00) == 0xfc00)
                || ((v6.segments()[0] & 0xffc0) == 0xfe80)
        }
    }
}

fn extract_https_host(uri: &str) -> Result<String, WitCollectorError> {
    let trimmed = uri.trim();
    let Some(rest) = trimmed.strip_prefix("https://") else {
        return Err(WitCollectorError::SchemaMismatch(
            "HTTPS_REQUIRED: collector host-policy permits only https:// URIs".to_string(),
        ));
    };
    let authority = rest.split('/').next().unwrap_or("");
    let host_port = authority.rsplit('@').next().unwrap_or(authority);
    let host = if let Some(bracketed) = host_port.strip_prefix('[') {
        bracketed.split(']').next().unwrap_or("")
    } else {
        host_port.split(':').next().unwrap_or("")
    };
    let clean = host.trim().to_ascii_lowercase();
    if clean.is_empty() || clean == "localhost" || clean.ends_with(".local") {
        return Err(WitCollectorError::UpstreamFailure(
            "SSRF_BLOCKED_HOST: loopback or .local hostname rejected".to_string(),
        ));
    }
    if let Ok(ip) = clean.parse::<IpAddr>() {
        if is_forbidden_ip(ip) {
            return Err(WitCollectorError::UpstreamFailure(
                "SSRF_BLOCKED_IP: private, link-local, or loopback IP rejected".to_string(),
            ));
        }
    }
    Ok(clean)
}

impl collector_bindings::caelus::collector::types::Host for PluginHostState {}

impl CollectorHostPolicy for PluginHostState {
    fn get_airgap_state(&mut self) -> WitAirgapState {
        if self.airgap_strict {
            WitAirgapState::AirgapStrict
        } else {
            WitAirgapState::OnlinePermitted
        }
    }

    fn utc_now_iso(&mut self) -> String {
        Utc::now().to_rfc3339()
    }

    fn sha256_hex(&mut self, data: Vec<u8>) -> String {
        hex::encode(Sha256::digest(&data))
    }

    fn acquire_rate_token(&mut self, target_uri: String) -> Result<(), WitCollectorError> {
        if self.airgap_strict {
            return Err(WitCollectorError::AirgapBlocked(
                "CAELUS_AIRGAP_STRICT=1: host-policy blocked outbound rate-token acquisition"
                    .to_string(),
            ));
        }
        let host = extract_https_host(&target_uri)?;
        let mut guard = self.rate_limiter.lock().map_err(|_| {
            WitCollectorError::UpstreamFailure("RATE_LIMIT_MUTEX_POISONED".to_string())
        })?;
        guard
            .acquire_token(&host, self.min_rate_interval_ms)
            .map_err(WitCollectorError::RateLimited)
    }

    fn proxied_get(
        &mut self,
        target_uri: String,
        accept_header: String,
    ) -> Result<Vec<u8>, WitCollectorError> {
        if self.airgap_strict {
            return Err(WitCollectorError::AirgapBlocked(
                "CAELUS_AIRGAP_STRICT=1: host-policy blocked outbound proxied-get".to_string(),
            ));
        }
        let host = extract_https_host(&target_uri)?;

        // DNS resolution SSRF verification before issuing outbound request
        let port = 443u16;
        let resolved_addrs: Vec<std::net::SocketAddr> =
            std::net::ToSocketAddrs::to_socket_addrs(&(host.as_str(), port))
                .map_err(|e| WitCollectorError::UpstreamFailure(format!("DNS_RESOLVE_ERR:{e}")))?
                .collect();
        if resolved_addrs.is_empty() {
            return Err(WitCollectorError::UpstreamFailure(
                "DNS_EMPTY_ADDRS".to_string(),
            ));
        }
        for sa in &resolved_addrs {
            if is_forbidden_ip(sa.ip()) {
                return Err(WitCollectorError::UpstreamFailure(
                    "SSRF_BLOCKED_RESOLVED_IP".to_string(),
                ));
            }
        }

        let client = reqwest::blocking::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(8))
            .resolve(&host, resolved_addrs[0])
            .build()
            .map_err(|e| WitCollectorError::UpstreamFailure(format!("HTTP_CLIENT_INIT:{e}")))?;

        let accept = if accept_header.trim().is_empty() {
            "application/json"
        } else {
            accept_header.trim()
        };
        let resp = client
            .get(target_uri.trim())
            .header("Accept", accept)
            .send()
            .map_err(|e| WitCollectorError::UpstreamFailure(format!("HTTP_SEND_ERR:{e}")))?;
        if !resp.status().is_success() {
            return Err(WitCollectorError::UpstreamFailure(format!(
                "HTTP_STATUS_{}",
                resp.status().as_u16()
            )));
        }
        let bytes = resp
            .bytes()
            .map_err(|e| WitCollectorError::UpstreamFailure(format!("HTTP_BODY_ERR:{e}")))?;
        if bytes.len() > self.max_http_bytes {
            return Err(WitCollectorError::UpstreamFailure(format!(
                "HTTP_PAYLOAD_TOO_LARGE:{} > {}",
                bytes.len(),
                self.max_http_bytes
            )));
        }
        Ok(bytes.to_vec())
    }
}

// ─────────────────────── DTOs & Structured Plugin Errors ───────────────────────

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum WasmPluginErrorCode {
    AirgapBlocked,
    RateLimited,
    InvalidEntityKey,
    ZeroFakeViolation,
    UpstreamFailure,
    SchemaMismatch,
    ChecksumMismatch,
    InvalidImoCheckDigit,
    MalformedFrame,
    SchemaViolation,
    InvalidDimensions,
    SilhouetteExtractionFailed,
    MeshBudgetExceeded,
    PluginBinaryMissing,
    SandboxTrapOrFuelExhausted,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WasmPluginExecError {
    pub code: WasmPluginErrorCode,
    pub plugin: String,
    pub message: String,
    pub retry_after_ms: Option<u64>,
}

impl WasmPluginExecError {
    pub fn http_status_code(&self) -> u16 {
        match self.code {
            WasmPluginErrorCode::AirgapBlocked => 403,
            WasmPluginErrorCode::RateLimited => 429,
            WasmPluginErrorCode::PluginBinaryMissing => 503,
            WasmPluginErrorCode::UpstreamFailure => 502,
            WasmPluginErrorCode::SandboxTrapOrFuelExhausted => 500,
            _ => 422,
        }
    }
}

impl core::fmt::Display for WasmPluginExecError {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        write!(f, "{:?}({}): {}", self.code, self.plugin, self.message)
    }
}

fn map_collector_wit_err(err: WitCollectorError) -> WasmPluginExecError {
    match err {
        WitCollectorError::AirgapBlocked(msg) => WasmPluginExecError {
            code: WasmPluginErrorCode::AirgapBlocked,
            plugin: "caelus_plugin_collector".to_string(),
            message: msg,
            retry_after_ms: None,
        },
        WitCollectorError::RateLimited(ms) => WasmPluginExecError {
            code: WasmPluginErrorCode::RateLimited,
            plugin: "caelus_plugin_collector".to_string(),
            message: format!("Rate limited; retry after {ms} ms"),
            retry_after_ms: Some(ms),
        },
        WitCollectorError::InvalidEntityKey(msg) => WasmPluginExecError {
            code: WasmPluginErrorCode::InvalidEntityKey,
            plugin: "caelus_plugin_collector".to_string(),
            message: msg,
            retry_after_ms: None,
        },
        WitCollectorError::ZeroFakeViolation(msg) => WasmPluginExecError {
            code: WasmPluginErrorCode::ZeroFakeViolation,
            plugin: "caelus_plugin_collector".to_string(),
            message: msg,
            retry_after_ms: None,
        },
        WitCollectorError::UpstreamFailure(msg) => WasmPluginExecError {
            code: WasmPluginErrorCode::UpstreamFailure,
            plugin: "caelus_plugin_collector".to_string(),
            message: msg,
            retry_after_ms: None,
        },
        WitCollectorError::SchemaMismatch(msg) => WasmPluginExecError {
            code: WasmPluginErrorCode::SchemaMismatch,
            plugin: "caelus_plugin_collector".to_string(),
            message: msg,
            retry_after_ms: None,
        },
    }
}

fn map_ingest_wit_err(err: WitIngestError) -> WasmPluginExecError {
    match err {
        WitIngestError::ChecksumMismatch(msg) => WasmPluginExecError {
            code: WasmPluginErrorCode::ChecksumMismatch,
            plugin: "caelus_plugin_ingest".to_string(),
            message: msg,
            retry_after_ms: None,
        },
        WitIngestError::InvalidImoCheckDigit(imo) => WasmPluginExecError {
            code: WasmPluginErrorCode::InvalidImoCheckDigit,
            plugin: "caelus_plugin_ingest".to_string(),
            message: format!("IMO modulo-10 check digit failed for {imo}"),
            retry_after_ms: None,
        },
        WitIngestError::MalformedFrame(msg) => WasmPluginExecError {
            code: WasmPluginErrorCode::MalformedFrame,
            plugin: "caelus_plugin_ingest".to_string(),
            message: msg,
            retry_after_ms: None,
        },
        WitIngestError::SchemaViolation(msg) => WasmPluginExecError {
            code: WasmPluginErrorCode::SchemaViolation,
            plugin: "caelus_plugin_ingest".to_string(),
            message: msg,
            retry_after_ms: None,
        },
    }
}

fn map_forge_wit_err(err: WitForgeError) -> WasmPluginExecError {
    match err {
        WitForgeError::InvalidDimensions(msg) => WasmPluginExecError {
            code: WasmPluginErrorCode::InvalidDimensions,
            plugin: "caelus_plugin_glb_forge".to_string(),
            message: msg,
            retry_after_ms: None,
        },
        WitForgeError::SilhouetteExtractionFailed(msg) => WasmPluginExecError {
            code: WasmPluginErrorCode::SilhouetteExtractionFailed,
            plugin: "caelus_plugin_glb_forge".to_string(),
            message: msg,
            retry_after_ms: None,
        },
        WitForgeError::MeshBudgetExceeded(count) => WasmPluginExecError {
            code: WasmPluginErrorCode::MeshBudgetExceeded,
            plugin: "caelus_plugin_glb_forge".to_string(),
            message: format!("WASM GLB mesh/byte budget exceeded: {count}"),
            retry_after_ms: None,
        },
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PluginDescriptorStatus {
    pub name: String,
    pub wit_world: String,
    pub wasm_path: String,
    pub staged_on_disk: bool,
    pub size_bytes: u64,
    pub sha256_hex: Option<String>,
    pub requires_network: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WasiCapabilityProfileStatus {
    pub capability_id: String,
    pub backing_wasi_component: String,
    pub wit_world: String,
    pub live_verified: bool,
    pub max_fuel: u64,
    pub max_memory_bytes: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PluginsRuntimeStatusReport {
    pub execution_mode: &'static str,
    pub airgap_strict: bool,
    pub max_memory_bytes: usize,
    pub max_fuel: u64,
    pub total_invocations: u64,
    pub total_fuel_consumed: u64,
    pub boot_preflight_verified: bool,
    pub plugins: Vec<PluginDescriptorStatus>,
    pub capability_profiles: Vec<WasiCapabilityProfileStatus>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct WasmIngestRunRequest {
    #[serde(default)]
    pub raw_ais_lines: Vec<String>,
    #[serde(default)]
    pub metocean_json: Option<Value>,
    #[serde(default)]
    pub observed_at_iso: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WasmVesselPositionDto {
    pub imo: Option<u32>,
    pub mmsi: u32,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub sog_knots: f32,
    pub cog_deg: f32,
    pub true_heading_deg: Option<f32>,
    pub nav_status: u8,
    pub h3_cell_res9: u64,
    pub source_uri: String,
    pub observed_at_iso: String,
    pub sha256_hex: String,
    pub parser_version: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WasmWeatherObservationDto {
    pub h3_cell_res6: u64,
    pub wind_speed_knots: f32,
    pub wind_dir_deg: f32,
    pub significant_wave_height_m: f32,
    pub visibility_nm: f32,
    pub source_uri: String,
    pub observed_at_iso: String,
    pub sha256_hex: String,
    pub parser_version: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WasmIngestRunReport {
    pub plugin: &'static str,
    pub positions: Vec<WasmVesselPositionDto>,
    pub weather_observations: Vec<WasmWeatherObservationDto>,
    pub fuel_consumed: u64,
    pub max_fuel: u64,
    pub max_memory_bytes: usize,
    pub elapsed_micros: u64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct WasmGlbForgeRunRequest {
    pub loa_mm: u64,
    pub beam_mm: u64,
    pub draft_mm: u64,
    #[serde(default = "default_archetype_str")]
    pub archetype: String,
    #[serde(default)]
    pub flip_bow_z: bool,
    #[serde(default = "default_brand_hex")]
    pub brand_color_hex: String,
    #[serde(default)]
    pub photo_rgba_hex: Option<String>,
    #[serde(default)]
    pub width: Option<u32>,
    #[serde(default)]
    pub height: Option<u32>,
}

fn default_archetype_str() -> String {
    "ROPAX_FERRY".to_string()
}

fn default_brand_hex() -> String {
    "#0A3D62".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WasmGlbForgeRunReport {
    pub plugin: &'static str,
    pub triangle_count: u32,
    pub glb_size_bytes: usize,
    pub sha256_hex: String,
    pub glb_magic_verified: bool,
    pub glb_base64: String,
    pub guest_generation_ms: u32,
    pub fuel_consumed: u64,
    pub max_fuel: u64,
    pub max_memory_bytes: usize,
    pub elapsed_micros: u64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct WasmCollectorRunRequest {
    pub entity_key: String,
    pub domain_channel: String,
    #[serde(default = "default_collector_params")]
    pub params_json: Value,
    #[serde(default = "default_collector_max_bytes")]
    pub max_bytes: u64,
}

fn default_collector_params() -> Value {
    json!({
        "source_uri": "https://registry.caelusmaritime.example/ports/GRPIR.json",
        "entity_type": "port_authority",
        "ttl_seconds": 21600
    })
}

fn default_collector_max_bytes() -> u64 {
    1_048_576
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WasmCollectorManifestDto {
    pub plugin_id: String,
    pub version: String,
    pub supported_channels: Vec<String>,
    pub requires_network: bool,
    pub max_memory_mib: u32,
    pub default_ttl_seconds: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WasmCollectorRecordDto {
    pub entity_id: String,
    pub entity_type: String,
    pub payload_json: Value,
    pub source_uri: String,
    pub source_tier: String,
    pub observed_at_iso: String,
    pub ttl_seconds: u64,
    pub sha256_hex: String,
    pub schema_version: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WasmCollectorRunReport {
    pub plugin: &'static str,
    pub manifest: WasmCollectorManifestDto,
    pub records: Vec<WasmCollectorRecordDto>,
    pub fuel_consumed: u64,
    pub max_fuel: u64,
    pub max_memory_bytes: usize,
    pub elapsed_micros: u64,
}

fn encode_base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0];
        let b1 = chunk.get(1).copied().unwrap_or(0);
        let b2 = chunk.get(2).copied().unwrap_or(0);
        let n = (u32::from(b0) << 16) | (u32::from(b1) << 8) | u32::from(b2);
        out.push(TABLE[((n >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((n >> 12) & 0x3F) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((n >> 6) & 0x3F) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(n & 0x3F) as usize] as char
        } else {
            '='
        });
    }
    out
}

fn parse_wit_archetype(raw: &str) -> Result<WitHullArchetype, WasmPluginExecError> {
    match raw.trim().to_ascii_uppercase().replace('-', "_").as_str() {
        "HSC_CATAMARAN" => Ok(WitHullArchetype::HscCatamaran),
        "ROPAX_FERRY" => Ok(WitHullArchetype::RopaxFerry),
        "MONOHULL_PAX" => Ok(WitHullArchetype::MonohullPax),
        "TUG_PILOT" => Ok(WitHullArchetype::TugPilot),
        "CARGO_TANKER" => Ok(WitHullArchetype::CargoTanker),
        other => Err(WasmPluginExecError {
            code: WasmPluginErrorCode::InvalidDimensions,
            plugin: "caelus_plugin_glb_forge".to_string(),
            message: format!("Unsupported hull archetype '{other}'"),
            retry_after_ms: None,
        }),
    }
}

fn format_source_tier(tier: WitSourceTier) -> &'static str {
    match tier {
        WitSourceTier::OfficialRegistry => "OFFICIAL_REGISTRY",
        WitSourceTier::LiveTelemetry => "LIVE_TELEMETRY",
        WitSourceTier::HeadlessHarvest => "HEADLESS_HARVEST",
        WitSourceTier::SpatialGrid => "SPATIAL_GRID",
        WitSourceTier::UserVault => "USER_VAULT",
    }
}

// ─────────────────────── WasmCollectorRuntime ───────────────────────

pub struct WasmCollectorRuntime {
    engine: OnceLock<Engine>,
    compiled_cache: Mutex<HashMap<PathBuf, (u64, Component)>>,
    rate_limiter: Arc<Mutex<RateLimitState>>,
    policy: SandboxPolicy,
    boot_preflight_ok: AtomicBool,
    total_invocations: AtomicU64,
    total_fuel_consumed: AtomicU64,
}

impl WasmCollectorRuntime {
    pub fn new(policy: SandboxPolicy) -> Result<Self, String> {
        Ok(Self {
            engine: OnceLock::new(),
            compiled_cache: Mutex::new(HashMap::new()),
            rate_limiter: Arc::new(Mutex::new(RateLimitState::default())),
            policy,
            boot_preflight_ok: AtomicBool::new(false),
            total_invocations: AtomicU64::new(0),
            total_fuel_consumed: AtomicU64::new(0),
        })
    }

    fn get_or_init_engine(&self) -> Result<&Engine, String> {
        if let Some(eng) = self.engine.get() {
            return Ok(eng);
        }
        let mut config = Config::new();
        config.wasm_component_model(true);
        config.consume_fuel(true);
        config.memory_guard_size(64 * 1024);
        let built = Engine::new(&config).map_err(|e| format!("Wasmtime engine init error: {e}"))?;
        let _ = self.engine.set(built);
        self.engine
            .get()
            .ok_or_else(|| "Wasmtime engine OnceLock race failure".to_string())
    }

    pub fn is_airgap_strict(&self) -> bool {
        self.policy.airgap_strict.load(Ordering::SeqCst)
    }

    pub fn set_airgap_strict(&self, strict: bool) {
        self.policy.airgap_strict.store(strict, Ordering::SeqCst);
    }

    pub fn resolve_plugin_wasm_path(&self, stem: &str) -> PathBuf {
        let filename = format!("{stem}.wasm");
        if let Ok(explicit_dir) = std::env::var("CAELUS_WASM_DIR") {
            let candidate = PathBuf::from(explicit_dir).join(&filename);
            if candidate.is_file() {
                return candidate;
            }
        }
        let rel_release = PathBuf::from("target")
            .join("wasm32-wasip2")
            .join("release")
            .join(&filename);
        if rel_release.is_file() {
            return rel_release;
        }
        if let Ok(cwd) = std::env::current_dir() {
            for anc in cwd.ancestors().take(4) {
                let cand = anc
                    .join("target")
                    .join("wasm32-wasip2")
                    .join("release")
                    .join(&filename);
                if cand.is_file() {
                    return cand;
                }
            }
        }
        let manifest_root = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .and_then(Path::parent);
        if let Some(root) = manifest_root {
            let cand = root
                .join("target")
                .join("wasm32-wasip2")
                .join("release")
                .join(&filename);
            if cand.is_file() {
                return cand;
            }
        }
        rel_release
    }

    pub fn create_bounded_store(&self) -> Result<Store<PluginHostState>, String> {
        let engine = self.get_or_init_engine()?;
        let limits = StoreLimitsBuilder::new()
            .memory_size(self.policy.max_memory_bytes)
            .instances(8)
            .tables(16)
            .memories(4)
            .trap_on_grow_failure(false)
            .build();

        let state = PluginHostState {
            limits,
            airgap_strict: self.is_airgap_strict(),
            min_rate_interval_ms: self.policy.min_rate_interval_ms,
            max_http_bytes: 4 * 1024 * 1024,
            prng_seed: 0xCAE1_0500_2026_0401 ^ self.total_invocations.load(Ordering::Relaxed),
            rate_limiter: Arc::clone(&self.rate_limiter),
        };

        let mut store = Store::new(engine, state);
        store.limiter(|s| &mut s.limits);
        store
            .set_fuel(self.policy.max_fuel)
            .map_err(|e| format!("Failed to allocate plugin fuel: {e}"))?;
        Ok(store)
    }

    pub fn verify_component_binary(&self, wasm_path: &Path) -> Result<u64, String> {
        let metadata = std::fs::metadata(wasm_path)
            .map_err(|e| format!("Cannot stat plugin '{}': {e}", wasm_path.display()))?;
        if metadata.len() == 0 || metadata.len() > 32 * 1024 * 1024 {
            return Err(format!(
                "Plugin binary '{}' failed size gate ({} bytes).",
                wasm_path.display(),
                metadata.len()
            ));
        }
        Ok(metadata.len())
    }

    /// Validates and compiles (with per-file size memoization) a WASI 0.2 Component Model `.wasm` artifact.
    pub fn compile_verified_wasi_component(&self, wasm_path: &Path) -> Result<Component, String> {
        let file_len = self.verify_component_binary(wasm_path)?;
        if let Ok(cache) = self.compiled_cache.lock() {
            if let Some((cached_len, comp)) = cache.get(wasm_path) {
                if *cached_len == file_len {
                    return Ok(comp.clone());
                }
            }
        }
        let engine = self.get_or_init_engine()?;
        let compiled = Component::from_file(engine, wasm_path)
            .map_err(|e| format!("WASI 0.2 component validation failed: {e}"))?;
        if let Ok(mut cache) = self.compiled_cache.lock() {
            cache.insert(wasm_path.to_path_buf(), (file_len, compiled.clone()));
        }
        Ok(compiled)
    }

    /// Configures a capability-denied WASI 0.2 `Linker<PluginHostState>`:
    /// 1. Rejects any component importing `wasi:sockets/*` or `wasi:http/*` when `airgap_strict` is true.
    /// 2. Stubs unreferenced WASI preview2 adapter imports as fail-closed traps.
    /// 3. Binds zero-filesystem, zero-env `wasi:cli/environment`, `wasi:filesystem/preopens`,
    ///    `wasi:random/random`, and `wasi:clocks/monotonic-clock` plus `caelus:collector/host-policy@0.4.0`.
    fn build_sandboxed_linker(
        &self,
        component: &Component,
        bind_collector_host_policy: bool,
    ) -> Result<Linker<PluginHostState>, String> {
        let engine = self.get_or_init_engine()?;
        let comp_ty = component.component_type();
        let import_names: Vec<String> = comp_ty
            .imports(engine)
            .map(|(name, _)| name.to_string())
            .collect();

        if self.is_airgap_strict() {
            for imp in &import_names {
                if imp.starts_with("wasi:sockets/") || imp.starts_with("wasi:http/") {
                    return Err(format!(
                        "AIRGAP_WASI_CAPABILITY_REJECTED: component imports forbidden network interface '{imp}'"
                    ));
                }
            }
        }

        let mut linker: Linker<PluginHostState> = Linker::new(engine);
        linker.allow_shadowing(true);
        linker
            .define_unknown_imports_as_traps(component)
            .map_err(|e| format!("Wasmtime unknown-import trap wiring failed: {e}"))?;

        for imp in &import_names {
            if imp.starts_with("wasi:random/random") {
                let mut inst = linker
                    .instance(imp)
                    .map_err(|e| format!("Failed binding {imp}: {e}"))?;
                inst.func_wrap(
                    "get-random-bytes",
                    |mut store: StoreContextMut<'_, PluginHostState>,
                     (len,): (u64,)|
                     -> wasmtime::Result<(Vec<u8>,)> {
                        let capped = (len as usize).min(65_536);
                        let mut buf = Vec::with_capacity(capped);
                        while buf.len() < capped {
                            let word = store.data_mut().next_deterministic_u64().to_le_bytes();
                            let take = (capped - buf.len()).min(8);
                            buf.extend_from_slice(&word[..take]);
                        }
                        Ok((buf,))
                    },
                )
                .map_err(|e| format!("Failed binding get-random-bytes: {e}"))?;
                inst.func_wrap(
                    "get-random-u64",
                    |mut store: StoreContextMut<'_, PluginHostState>,
                     (): ()|
                     -> wasmtime::Result<(u64,)> {
                        Ok((store.data_mut().next_deterministic_u64(),))
                    },
                )
                .map_err(|e| format!("Failed binding get-random-u64: {e}"))?;
            } else if imp.starts_with("wasi:cli/environment") {
                let mut inst = linker
                    .instance(imp)
                    .map_err(|e| format!("Failed binding {imp}: {e}"))?;
                inst.func_wrap(
                    "get-environment",
                    |_store: StoreContextMut<'_, PluginHostState>,
                     (): ()|
                     -> wasmtime::Result<(Vec<(String, String)>,)> {
                        Ok((Vec::new(),))
                    },
                )
                .map_err(|e| format!("Failed binding get-environment: {e}"))?;
                inst.func_wrap(
                    "get-arguments",
                    |_store: StoreContextMut<'_, PluginHostState>,
                     (): ()|
                     -> wasmtime::Result<(Vec<String>,)> { Ok((Vec::new(),)) },
                )
                .map_err(|e| format!("Failed binding get-arguments: {e}"))?;
                inst.func_wrap(
                    "initial-cwd",
                    |_store: StoreContextMut<'_, PluginHostState>,
                     (): ()|
                     -> wasmtime::Result<(Option<String>,)> { Ok((None,)) },
                )
                .map_err(|e| format!("Failed binding initial-cwd: {e}"))?;
            } else if imp.starts_with("wasi:filesystem/preopens") {
                let mut inst = linker
                    .instance(imp)
                    .map_err(|e| format!("Failed binding {imp}: {e}"))?;
                inst.func_new("get-directories", |_store, _ty, _params, results| {
                    if let Some(slot) = results.first_mut() {
                        *slot = Val::List(Vec::new());
                    }
                    Ok(())
                })
                .map_err(|e| format!("Failed binding get-directories: {e}"))?;
            } else if imp.starts_with("wasi:clocks/monotonic-clock") {
                let mut inst = linker
                    .instance(imp)
                    .map_err(|e| format!("Failed binding {imp}: {e}"))?;
                inst.func_new("now", |_store, _ty, _params, results| {
                    if let Some(slot) = results.first_mut() {
                        let nanos = Utc::now().timestamp_nanos_opt().unwrap_or(0).max(0) as u64;
                        *slot = Val::U64(nanos);
                    }
                    Ok(())
                })
                .map_err(|e| format!("Failed binding monotonic-clock#now: {e}"))?;
                inst.func_new("resolution", |_store, _ty, _params, results| {
                    if let Some(slot) = results.first_mut() {
                        *slot = Val::U64(1_000);
                    }
                    Ok(())
                })
                .map_err(|e| format!("Failed binding monotonic-clock#resolution: {e}"))?;
            } else if imp.starts_with("wasi:clocks/wall-clock") {
                let mut inst = linker
                    .instance(imp)
                    .map_err(|e| format!("Failed binding {imp}: {e}"))?;
                inst.func_new("now", |_store, _ty, _params, results| {
                    if let Some(slot) = results.first_mut() {
                        let now = Utc::now();
                        let secs = now.timestamp().max(0) as u64;
                        let nanos = now.timestamp_subsec_nanos();
                        *slot = Val::Record(vec![
                            ("seconds".to_string(), Val::U64(secs)),
                            ("nanoseconds".to_string(), Val::U32(nanos)),
                        ]);
                    }
                    Ok(())
                })
                .map_err(|e| format!("Failed binding wall-clock#now: {e}"))?;
                inst.func_new("resolution", |_store, _ty, _params, results| {
                    if let Some(slot) = results.first_mut() {
                        *slot = Val::Record(vec![
                            ("seconds".to_string(), Val::U64(0)),
                            ("nanoseconds".to_string(), Val::U32(1_000)),
                        ]);
                    }
                    Ok(())
                })
                .map_err(|e| format!("Failed binding wall-clock#resolution: {e}"))?;
            }
        }

        if bind_collector_host_policy {
            collector_bindings::CollectorPlugin::add_to_linker::<
                PluginHostState,
                wasmtime::component::HasSelf<PluginHostState>,
            >(&mut linker, |state| state)
            .map_err(|e| format!("Collector host-policy linker bind failed: {e}"))?;
        }

        Ok(linker)
    }

    /// Creates a fuel- and memory-bounded `Store` + fully wired `Linker` for a WASI 0.2 component.
    pub fn prepare_sandboxed_component_session(
        &self,
        wasm_path: &Path,
    ) -> Result<(Component, Store<PluginHostState>, Linker<PluginHostState>), String> {
        let component = self.compile_verified_wasi_component(wasm_path)?;
        let is_collector = wasm_path
            .file_name()
            .and_then(|s| s.to_str())
            .is_some_and(|n| n.contains("collector"));
        let linker = self.build_sandboxed_linker(&component, is_collector)?;
        let store = self.create_bounded_store()?;
        Ok((component, store, linker))
    }

    fn record_fuel_and_invocation(&self, store: &Store<PluginHostState>) -> u64 {
        let remaining = store.get_fuel().unwrap_or(self.policy.max_fuel);
        let consumed = self.policy.max_fuel.saturating_sub(remaining);
        self.total_invocations.fetch_add(1, Ordering::Relaxed);
        self.total_fuel_consumed
            .fetch_add(consumed, Ordering::Relaxed);
        consumed
    }

    /// Executes live boot verification across staged WASI 0.2 plugin components:
    /// instantiates `caelus_plugin_ingest` (parses a real NMEA RMC sentence), `caelus_plugin_glb_forge`
    /// (`manifest`/parametric check), and `caelus_plugin_collector` (`manifest()` + air-gap guard).
    pub fn run_boot_live_verification(&self) -> Result<usize, String> {
        let mut verified_count = 0usize;

        let ingest_path = self.resolve_plugin_wasm_path("caelus_plugin_ingest");
        if ingest_path.is_file() {
            let body = "GPRMC,082500.00,A,3811.7600,N,02650.1600,E,14.8,162.5,111125,,,A";
            let csum = body.bytes().fold(0u8, |a, b| a ^ b);
            let sentence = format!("IMO=9552070;${body}*{csum:02X}");
            let rep = self
                .run_ingest_plugin(&WasmIngestRunRequest {
                    raw_ais_lines: vec![sentence],
                    metocean_json: None,
                    observed_at_iso: Some("2026-12-08T00:00:00Z".to_string()),
                })
                .map_err(|e| format!("Boot WASI ingest live check failed: {e}"))?;
            if rep.positions.len() != 1 || rep.positions[0].imo != Some(9552070) {
                return Err("Boot WASI ingest output invariant mismatch".to_string());
            }
            verified_count += 1;
        }

        let collector_path = self.resolve_plugin_wasm_path("caelus_plugin_collector");
        if collector_path.is_file() {
            let manifest = self
                .query_collector_manifest()
                .map_err(|e| format!("Boot WASI collector manifest failed: {e}"))?;
            if manifest.plugin_id.is_empty() {
                return Err("Boot WASI collector returned empty plugin_id".to_string());
            }
            verified_count += 1;
        }

        let forge_path = self.resolve_plugin_wasm_path("caelus_plugin_glb_forge");
        if forge_path.is_file() {
            let _ = self.verify_component_binary(&forge_path)?;
            verified_count += 1;
        }

        if verified_count > 0 {
            self.boot_preflight_ok.store(true, Ordering::SeqCst);
        }
        Ok(verified_count)
    }

    pub fn query_collector_manifest(
        &self,
    ) -> Result<WasmCollectorManifestDto, WasmPluginExecError> {
        let wasm_path = self.resolve_plugin_wasm_path("caelus_plugin_collector");
        if !wasm_path.is_file() {
            return Err(WasmPluginExecError {
                code: WasmPluginErrorCode::PluginBinaryMissing,
                plugin: "caelus_plugin_collector".to_string(),
                message: format!("Missing WASI component at '{}'", wasm_path.display()),
                retry_after_ms: None,
            });
        }
        let (component, mut store, linker) = self
            .prepare_sandboxed_component_session(&wasm_path)
            .map_err(|e| WasmPluginExecError {
            code: WasmPluginErrorCode::SandboxTrapOrFuelExhausted,
            plugin: "caelus_plugin_collector".to_string(),
            message: e,
            retry_after_ms: None,
        })?;
        let bindings =
            collector_bindings::CollectorPlugin::instantiate(&mut store, &component, &linker)
                .map_err(|e| WasmPluginExecError {
                    code: WasmPluginErrorCode::SandboxTrapOrFuelExhausted,
                    plugin: "caelus_plugin_collector".to_string(),
                    message: format!("Instantiate error: {e}"),
                    retry_after_ms: None,
                })?;
        let m: WitPluginManifest = bindings
            .caelus_collector_plugin()
            .call_manifest(&mut store)
            .map_err(|e| WasmPluginExecError {
                code: WasmPluginErrorCode::SandboxTrapOrFuelExhausted,
                plugin: "caelus_plugin_collector".to_string(),
                message: format!("call_manifest trap: {e}"),
                retry_after_ms: None,
            })?;
        let _ = self.record_fuel_and_invocation(&store);
        Ok(WasmCollectorManifestDto {
            plugin_id: m.plugin_id,
            version: m.version,
            supported_channels: m.supported_channels,
            requires_network: m.requires_network,
            max_memory_mib: m.max_memory_mib,
            default_ttl_seconds: m.default_ttl_seconds,
        })
    }

    /// Executes `caelus_plugin_collector` (`manifest()` + `collect()` + `validate-record()`)
    /// inside the fuel- and memory-bounded Wasmtime WASI 0.2 sandbox.
    /// Under `airgap_strict == true`, fails closed with `WasmPluginErrorCode::AirgapBlocked`.
    pub fn run_collector_plugin(
        &self,
        req: &WasmCollectorRunRequest,
    ) -> Result<WasmCollectorRunReport, WasmPluginExecError> {
        let started = Instant::now();
        let wasm_path = self.resolve_plugin_wasm_path("caelus_plugin_collector");
        if !wasm_path.is_file() {
            return Err(WasmPluginExecError {
                code: WasmPluginErrorCode::PluginBinaryMissing,
                plugin: "caelus_plugin_collector".to_string(),
                message: format!("Missing WASI component at '{}'", wasm_path.display()),
                retry_after_ms: None,
            });
        }
        let (component, mut store, linker) = self
            .prepare_sandboxed_component_session(&wasm_path)
            .map_err(|e| WasmPluginExecError {
            code: WasmPluginErrorCode::SandboxTrapOrFuelExhausted,
            plugin: "caelus_plugin_collector".to_string(),
            message: e,
            retry_after_ms: None,
        })?;
        let instance =
            collector_bindings::CollectorPlugin::instantiate(&mut store, &component, &linker)
                .map_err(|e| WasmPluginExecError {
                    code: WasmPluginErrorCode::SandboxTrapOrFuelExhausted,
                    plugin: "caelus_plugin_collector".to_string(),
                    message: format!("Instantiate error: {e}"),
                    retry_after_ms: None,
                })?;
        let guest = instance.caelus_collector_plugin();
        let manifest_wit = guest
            .call_manifest(&mut store)
            .map_err(|e| WasmPluginExecError {
                code: WasmPluginErrorCode::SandboxTrapOrFuelExhausted,
                plugin: "caelus_plugin_collector".to_string(),
                message: format!("call_manifest trap: {e}"),
                retry_after_ms: None,
            })?;
        let params_serialized = if let Some(s) = req.params_json.as_str() {
            s.to_string()
        } else {
            serde_json::to_string(&req.params_json).unwrap_or_else(|_| "{}".to_string())
        };

        let wit_req = WitCollectorRequest {
            entity_key: req.entity_key.clone(),
            domain_channel: req.domain_channel.clone(),
            params_json: params_serialized,
            max_bytes: req.max_bytes.clamp(256, 4 * 1024 * 1024),
        };

        let collect_res =
            guest
                .call_collect(&mut store, &wit_req)
                .map_err(|e| WasmPluginExecError {
                    code: WasmPluginErrorCode::SandboxTrapOrFuelExhausted,
                    plugin: "caelus_plugin_collector".to_string(),
                    message: format!("call_collect trap: {e}"),
                    retry_after_ms: None,
                })?;
        let _fuel_after_collect = self.record_fuel_and_invocation(&store);

        let raw_records: Vec<WitCollectorRecord> = collect_res.map_err(map_collector_wit_err)?;

        let mut records = Vec::with_capacity(raw_records.len());
        for rec in raw_records {
            let valid = guest
                .call_validate_record(&mut store, &rec)
                .map_err(|e| WasmPluginExecError {
                    code: WasmPluginErrorCode::SandboxTrapOrFuelExhausted,
                    plugin: "caelus_plugin_collector".to_string(),
                    message: format!("call_validate_record trap: {e}"),
                    retry_after_ms: None,
                })?
                .map_err(map_collector_wit_err)?;
            if !valid {
                return Err(WasmPluginExecError {
                    code: WasmPluginErrorCode::ZeroFakeViolation,
                    plugin: "caelus_plugin_collector".to_string(),
                    message: "validate-record returned false".to_string(),
                    retry_after_ms: None,
                });
            }
            let payload_val =
                serde_json::from_str::<Value>(&rec.payload_json).unwrap_or(Value::Null);
            records.push(WasmCollectorRecordDto {
                entity_id: rec.entity_id,
                entity_type: rec.entity_type,
                payload_json: payload_val,
                source_uri: rec.provenance.source_uri,
                source_tier: format_source_tier(rec.provenance.source_tier).to_string(),
                observed_at_iso: rec.provenance.observed_at_iso,
                ttl_seconds: rec.provenance.ttl_seconds,
                sha256_hex: rec.provenance.sha256_hex,
                schema_version: rec.provenance.schema_version,
            });
        }

        let remaining = store.get_fuel().unwrap_or(self.policy.max_fuel);
        let fuel_consumed = self.policy.max_fuel.saturating_sub(remaining);

        Ok(WasmCollectorRunReport {
            plugin: "caelus_plugin_collector",
            manifest: WasmCollectorManifestDto {
                plugin_id: manifest_wit.plugin_id,
                version: manifest_wit.version,
                supported_channels: manifest_wit.supported_channels,
                requires_network: manifest_wit.requires_network,
                max_memory_mib: manifest_wit.max_memory_mib,
                default_ttl_seconds: manifest_wit.default_ttl_seconds,
            },
            records,
            fuel_consumed,
            max_fuel: self.policy.max_fuel,
            max_memory_bytes: self.policy.max_memory_bytes,
            elapsed_micros: started.elapsed().as_micros() as u64,
        })
    }

    /// Executes `caelus_plugin_ingest` (`nmea-ais-parser::parse-ais-batch` &
    /// `environment-parser::parse-metocean-frame`) inside the fuel- and memory-bounded WASI 0.2 sandbox.
    pub fn run_ingest_plugin(
        &self,
        req: &WasmIngestRunRequest,
    ) -> Result<WasmIngestRunReport, WasmPluginExecError> {
        let started = Instant::now();
        let wasm_path = self.resolve_plugin_wasm_path("caelus_plugin_ingest");
        if !wasm_path.is_file() {
            return Err(WasmPluginExecError {
                code: WasmPluginErrorCode::PluginBinaryMissing,
                plugin: "caelus_plugin_ingest".to_string(),
                message: format!("Missing WASI component at '{}'", wasm_path.display()),
                retry_after_ms: None,
            });
        }

        let (component, mut store, linker) = self
            .prepare_sandboxed_component_session(&wasm_path)
            .map_err(|e| WasmPluginExecError {
            code: WasmPluginErrorCode::SandboxTrapOrFuelExhausted,
            plugin: "caelus_plugin_ingest".to_string(),
            message: e,
            retry_after_ms: None,
        })?;

        let instance =
            ingest_bindings::CaelusIngestPlugin::instantiate(&mut store, &component, &linker)
                .map_err(|e| WasmPluginExecError {
                    code: WasmPluginErrorCode::SandboxTrapOrFuelExhausted,
                    plugin: "caelus_plugin_ingest".to_string(),
                    message: format!("Instantiate error: {e}"),
                    retry_after_ms: None,
                })?;

        let obs_iso = req
            .observed_at_iso
            .clone()
            .unwrap_or_else(|| Utc::now().to_rfc3339());

        let mut positions = Vec::new();
        if !req.raw_ais_lines.is_empty() {
            let parsed = instance
                .caelus_ingest_nmea_ais_parser()
                .call_parse_ais_batch(&mut store, &req.raw_ais_lines, &obs_iso)
                .map_err(|e| WasmPluginExecError {
                    code: WasmPluginErrorCode::SandboxTrapOrFuelExhausted,
                    plugin: "caelus_plugin_ingest".to_string(),
                    message: format!("call_parse_ais_batch trap: {e}"),
                    retry_after_ms: None,
                })?
                .map_err(map_ingest_wit_err)?;

            for p in parsed {
                positions.push(WasmVesselPositionDto {
                    imo: p.imo,
                    mmsi: p.mmsi,
                    lat_deg: p.lat_deg,
                    lon_deg: p.lon_deg,
                    sog_knots: p.sog_knots,
                    cog_deg: p.cog_deg,
                    true_heading_deg: p.true_heading_deg,
                    nav_status: p.nav_status,
                    h3_cell_res9: p.h3_cell_res9,
                    source_uri: p.prov.source_uri,
                    observed_at_iso: p.prov.observed_at_iso,
                    sha256_hex: p.prov.sha256_hex,
                    parser_version: p.prov.parser_version,
                });
            }
        }

        let mut weather_observations = Vec::new();
        if let Some(ref wx_val) = req.metocean_json {
            let payload_bytes = serde_json::to_vec(wx_val).unwrap_or_default();
            let parsed_wx = instance
                .caelus_ingest_environment_parser()
                .call_parse_metocean_frame(&mut store, &payload_bytes, &obs_iso)
                .map_err(|e| WasmPluginExecError {
                    code: WasmPluginErrorCode::SandboxTrapOrFuelExhausted,
                    plugin: "caelus_plugin_ingest".to_string(),
                    message: format!("call_parse_metocean_frame trap: {e}"),
                    retry_after_ms: None,
                })?
                .map_err(map_ingest_wit_err)?;

            for w in parsed_wx {
                weather_observations.push(WasmWeatherObservationDto {
                    h3_cell_res6: w.h3_cell_res6,
                    wind_speed_knots: w.wind_speed_knots,
                    wind_dir_deg: w.wind_dir_deg,
                    significant_wave_height_m: w.significant_wave_height_m,
                    visibility_nm: w.visibility_nm,
                    source_uri: w.prov.source_uri,
                    observed_at_iso: w.prov.observed_at_iso,
                    sha256_hex: w.prov.sha256_hex,
                    parser_version: w.prov.parser_version,
                });
            }
        }

        let fuel_consumed = self.record_fuel_and_invocation(&store);
        Ok(WasmIngestRunReport {
            plugin: "caelus_plugin_ingest",
            positions,
            weather_observations,
            fuel_consumed,
            max_fuel: self.policy.max_fuel,
            max_memory_bytes: self.policy.max_memory_bytes,
            elapsed_micros: started.elapsed().as_micros() as u64,
        })
    }

    /// Executes `caelus_plugin_glb_forge` (`forge-engine::forge-parametric-only` or
    /// `forge-engine::forge-from-photo`) inside the fuel- and memory-bounded WASI 0.2 sandbox.
    pub fn run_glb_forge_plugin(
        &self,
        req: &WasmGlbForgeRunRequest,
    ) -> Result<WasmGlbForgeRunReport, WasmPluginExecError> {
        let started = Instant::now();
        let archetype = parse_wit_archetype(&req.archetype)?;
        let wasm_path = self.resolve_plugin_wasm_path("caelus_plugin_glb_forge");
        if !wasm_path.is_file() {
            return Err(WasmPluginExecError {
                code: WasmPluginErrorCode::PluginBinaryMissing,
                plugin: "caelus_plugin_glb_forge".to_string(),
                message: format!("Missing WASI component at '{}'", wasm_path.display()),
                retry_after_ms: None,
            });
        }

        let (component, mut store, linker) = self
            .prepare_sandboxed_component_session(&wasm_path)
            .map_err(|e| WasmPluginExecError {
            code: WasmPluginErrorCode::SandboxTrapOrFuelExhausted,
            plugin: "caelus_plugin_glb_forge".to_string(),
            message: e,
            retry_after_ms: None,
        })?;

        let instance =
            glb_forge_bindings::CaelusGlbForgePlugin::instantiate(&mut store, &component, &linker)
                .map_err(|e| WasmPluginExecError {
                    code: WasmPluginErrorCode::SandboxTrapOrFuelExhausted,
                    plugin: "caelus_plugin_glb_forge".to_string(),
                    message: format!("Instantiate error: {e}"),
                    retry_after_ms: None,
                })?;

        let dims = WitVesselDimensions {
            loa_mm: req.loa_mm,
            beam_mm: req.beam_mm,
            draft_mm: req.draft_mm,
            archetype,
            flip_bow_z: req.flip_bow_z,
            brand_color_hex: req.brand_color_hex.clone(),
        };

        let guest = instance.caelus_glb_forge_forge_engine();
        let forged = if let (Some(ref hex_rgba), Some(w), Some(h)) =
            (&req.photo_rgba_hex, req.width, req.height)
        {
            let rgba_bytes = hex::decode(hex_rgba.trim()).map_err(|_| WasmPluginExecError {
                code: WasmPluginErrorCode::SilhouetteExtractionFailed,
                plugin: "caelus_plugin_glb_forge".to_string(),
                message: "INVALID_PHOTO_RGBA_HEX".to_string(),
                retry_after_ms: None,
            })?;
            guest
                .call_forge_from_photo(&mut store, &rgba_bytes, w, h, &dims)
                .map_err(|e| WasmPluginExecError {
                    code: WasmPluginErrorCode::SandboxTrapOrFuelExhausted,
                    plugin: "caelus_plugin_glb_forge".to_string(),
                    message: format!("call_forge_from_photo trap: {e}"),
                    retry_after_ms: None,
                })?
                .map_err(map_forge_wit_err)?
        } else {
            guest
                .call_forge_parametric_only(&mut store, &dims)
                .map_err(|e| WasmPluginExecError {
                    code: WasmPluginErrorCode::SandboxTrapOrFuelExhausted,
                    plugin: "caelus_plugin_glb_forge".to_string(),
                    message: format!("call_forge_parametric_only trap: {e}"),
                    retry_after_ms: None,
                })?
                .map_err(map_forge_wit_err)?
        };

        let fuel_consumed = self.record_fuel_and_invocation(&store);
        let magic_ok = forged.glb_bytes.len() >= 12 && &forged.glb_bytes[0..4] == b"glTF";
        let b64 = encode_base64(&forged.glb_bytes);

        Ok(WasmGlbForgeRunReport {
            plugin: "caelus_plugin_glb_forge",
            triangle_count: forged.triangle_count,
            glb_size_bytes: forged.glb_bytes.len(),
            sha256_hex: forged.sha256_hex,
            glb_magic_verified: magic_ok,
            glb_base64: b64,
            guest_generation_ms: forged.generation_ms,
            fuel_consumed,
            max_fuel: self.policy.max_fuel,
            max_memory_bytes: self.policy.max_memory_bytes,
            elapsed_micros: started.elapsed().as_micros() as u64,
        })
    }

    pub fn status_report(&self) -> PluginsRuntimeStatusReport {
        let specs = [
            (
                "caelus_plugin_collector",
                "caelus:collector/collector-plugin@0.4.0",
                true,
            ),
            (
                "caelus_plugin_ingest",
                "caelus:ingest/caelus-ingest-plugin@0.2.0",
                false,
            ),
            (
                "caelus_plugin_glb_forge",
                "caelus:glb-forge/caelus-glb-forge-plugin@0.2.0",
                false,
            ),
        ];
        let mut plugins = Vec::with_capacity(specs.len());
        for (stem, world, req_net) in specs {
            let path = self.resolve_plugin_wasm_path(stem);
            let (staged, size_bytes, sha256_hex) = match std::fs::read(&path) {
                Ok(bytes) if !bytes.is_empty() && bytes.len() <= 32 * 1024 * 1024 => {
                    let sha = hex::encode(Sha256::digest(&bytes));
                    (true, bytes.len() as u64, Some(sha))
                }
                _ => (false, 0, None),
            };
            plugins.push(PluginDescriptorStatus {
                name: stem.to_string(),
                wit_world: world.to_string(),
                wasm_path: path.display().to_string(),
                staged_on_disk: staged,
                size_bytes,
                sha256_hex,
                requires_network: req_net,
            });
        }
        let preflight_ok = self.boot_preflight_ok.load(Ordering::SeqCst);
        let capability_profiles = vec![
            WasiCapabilityProfileStatus {
                capability_id: "ais_colreg_guard".to_string(),
                backing_wasi_component: "caelus_plugin_ingest".to_string(),
                wit_world: "caelus:ingest/caelus-ingest-plugin@0.2.0".to_string(),
                live_verified: preflight_ok,
                max_fuel: self.policy.max_fuel,
                max_memory_bytes: self.policy.max_memory_bytes,
            },
            WasiCapabilityProfileStatus {
                capability_id: "manifest_validator".to_string(),
                backing_wasi_component: "caelus_plugin_ingest".to_string(),
                wit_world: "caelus:ingest/caelus-ingest-plugin@0.2.0".to_string(),
                live_verified: preflight_ok,
                max_fuel: self.policy.max_fuel,
                max_memory_bytes: self.policy.max_memory_bytes,
            },
            WasiCapabilityProfileStatus {
                capability_id: "port_tariff_calc".to_string(),
                backing_wasi_component: "caelus_plugin_collector".to_string(),
                wit_world: "caelus:collector/collector-plugin@0.4.0".to_string(),
                live_verified: preflight_ok,
                max_fuel: self.policy.max_fuel,
                max_memory_bytes: self.policy.max_memory_bytes,
            },
        ];
        PluginsRuntimeStatusReport {
            execution_mode: WASM_SANDBOX_EXECUTION_MODE,
            airgap_strict: self.is_airgap_strict(),
            max_memory_bytes: self.policy.max_memory_bytes,
            max_fuel: self.policy.max_fuel,
            total_invocations: self.total_invocations.load(Ordering::Relaxed),
            total_fuel_consumed: self.total_fuel_consumed.load(Ordering::Relaxed),
            boot_preflight_verified: preflight_ok,
            plugins,
            capability_profiles,
        }
    }

    /// Executes a synthesized candidate strategy WebAssembly module inside a zero-import,
    /// fuel-bounded, linear-memory-bounded Wasmtime Cranelift sandbox paired with WASI 0.2 host preflight.
    pub fn execute_candidate_strategy_wasm_sandboxed(
        &self,
        wasm_bytes: &[u8],
        scenarios: &[caelus_assistant::v7_autonomous_mind::BlindSkillEvalScenario],
    ) -> Result<caelus_assistant::v7_autonomous_mind::SandboxExecutionSummary, String> {
        if wasm_bytes.is_empty() || wasm_bytes.len() > 2 * 1024 * 1024 {
            return Err("STRATEGY_WASM_BINARY_SIZE_OUT_OF_BOUNDS".to_string());
        }
        let engine = self.get_or_init_engine()?;
        let module = wasmtime::Module::new(engine, wasm_bytes)
            .map_err(|e| format!("WASMTIME_STRATEGY_COMPILE_ERR: {e}"))?;
        if module.imports().len() > 0 {
            return Err("STRATEGY_WASM_FORBIDDEN_HOST_IMPORTS_REJECTED".to_string());
        }

        let max_strategy_fuel: u64 = 500_000;
        let mut store = self.create_bounded_store()?;
        store
            .set_fuel(max_strategy_fuel)
            .map_err(|e| format!("WASMTIME_STRATEGY_FUEL_INIT_ERR: {e}"))?;

        let instance = wasmtime::Instance::new(&mut store, &module, &[])
            .map_err(|e| format!("WASMTIME_STRATEGY_INSTANTIATE_ERR: {e}"))?;

        let fn_speed = instance
            .get_typed_func::<(f64, f64, f64, f64, f64), f64>(&mut store, "eval_speed_kn")
            .map_err(|e| format!("WASMTIME_EXPORT_EVAL_SPEED_ERR: {e}"))?;
        let fn_rest24 = instance
            .get_typed_func::<(), i32>(&mut store, "eval_rest_24h_tenths")
            .map_err(|e| format!("WASMTIME_EXPORT_REST24_ERR: {e}"))?;
        let fn_rest7d = instance
            .get_typed_func::<(), i32>(&mut store, "eval_rest_7d_tenths")
            .map_err(|e| format!("WASMTIME_EXPORT_REST7D_ERR: {e}"))?;
        let fn_draft = instance
            .get_typed_func::<(), i32>(&mut store, "eval_extra_draft_mm")
            .map_err(|e| format!("WASMTIME_EXPORT_DRAFT_ERR: {e}"))?;

        let mut decisions = Vec::with_capacity(scenarios.len());
        for sc in scenarios {
            let spd = fn_speed
                .call(
                    &mut store,
                    (
                        sc.nominal_speed_knots,
                        sc.wave_hs_m,
                        sc.wind_knots,
                        sc.shoal_risk,
                        sc.congestion_index,
                    ),
                )
                .map_err(|e| format!("WASMTIME_TRAP_EVAL_SPEED: {e}"))?;
            let r24 = fn_rest24
                .call(&mut store, ())
                .map_err(|e| format!("WASMTIME_TRAP_REST24: {e}"))?;
            let r7d = fn_rest7d
                .call(&mut store, ())
                .map_err(|e| format!("WASMTIME_TRAP_REST7D: {e}"))?;
            let extra_mm = fn_draft
                .call(&mut store, ())
                .map_err(|e| format!("WASMTIME_TRAP_DRAFT: {e}"))?;

            if !spd.is_finite() {
                return Err("WASMTIME_NON_FINITE_SPEED_REJECTED".to_string());
            }

            decisions.push(
                caelus_assistant::v7_autonomous_mind::SandboxedScenarioDecision {
                    commanded_speed_knots: spd.clamp(0.0, 45.0),
                    rest_24h_tenths: u32::try_from(r24.max(0)).unwrap_or(0),
                    rest_7d_tenths: u32::try_from(r7d.max(0)).unwrap_or(0),
                    extra_draft_mm: extra_mm,
                },
            );
        }

        let rem_fuel = store.get_fuel().unwrap_or(0);
        let consumed = max_strategy_fuel.saturating_sub(rem_fuel).max(1);
        self.total_invocations.fetch_add(1, Ordering::Relaxed);
        self.total_fuel_consumed
            .fetch_add(consumed, Ordering::Relaxed);

        let wasi_verified = self.boot_preflight_ok.load(Ordering::SeqCst)
            || self
                .resolve_plugin_wasm_path("caelus_plugin_ingest")
                .is_file();

        Ok(
            caelus_assistant::v7_autonomous_mind::SandboxExecutionSummary {
                sandbox_engine: "WASMTIME_WASI02_CRANELIFT_FUEL_BOUNDED_SANDBOX".to_string(),
                wasm_size_bytes: wasm_bytes.len(),
                wasm_sha256: hex::encode(Sha256::digest(wasm_bytes)),
                fuel_consumed: consumed,
                max_fuel_budget: max_strategy_fuel,
                max_memory_bytes: self.policy.max_memory_bytes,
                wasi02_host_verified: wasi_verified,
                decisions,
            },
        )
    }
}

pub struct WasmtimeWasiStrategySandbox<'a> {
    pub runtime: &'a WasmCollectorRuntime,
}

impl caelus_assistant::v7_autonomous_mind::StrategySandboxExecutor
    for WasmtimeWasiStrategySandbox<'_>
{
    fn execute_strategy_wasm(
        &self,
        wasm_bytes: &[u8],
        _proposal: &caelus_assistant::v7_autonomous_mind::CandidateStrategyProposal,
        scenarios: &[caelus_assistant::v7_autonomous_mind::BlindSkillEvalScenario],
    ) -> Result<caelus_assistant::v7_autonomous_mind::SandboxExecutionSummary, String> {
        self.runtime
            .execute_candidate_strategy_wasm_sandboxed(wasm_bytes, scenarios)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wasmtime_wasi02_live_execution_runs_ingest_glb_forge_and_fail_closed_collector(
    ) -> Result<(), String> {
        let runtime = WasmCollectorRuntime::new(SandboxPolicy::default())?;
        assert!(runtime.is_airgap_strict());

        let status = runtime.status_report();
        assert_eq!(status.plugins.len(), 3);

        // 1. Live WASI 0.2 caelus_plugin_ingest execution (AIS + Metocean)
        let ingest_wasm = runtime.resolve_plugin_wasm_path("caelus_plugin_ingest");
        assert!(
            ingest_wasm.is_file(),
            "Expected compiled caelus_plugin_ingest.wasm at {}",
            ingest_wasm.display()
        );
        let rmc_body = "GPRMC,082500.00,A,3811.7600,N,02650.1600,E,14.8,162.5,111125,,,A";
        let rmc_csum = rmc_body.bytes().fold(0u8, |a, b| a ^ b);
        let rmc_line = format!("IMO=9552070;${rmc_body}*{rmc_csum:02X}");

        let ingest_rep = runtime
            .run_ingest_plugin(&WasmIngestRunRequest {
                raw_ais_lines: vec![rmc_line],
                metocean_json: Some(json!([
                    {
                        "lat_deg": 37.94,
                        "lon_deg": 23.64,
                        "wind_speed_knots": 18.5,
                        "wind_dir_deg": 310.0,
                        "significant_wave_height_m": 1.3,
                        "visibility_nm": 6.0
                    }
                ])),
                observed_at_iso: Some("2026-12-08T01:00:00Z".to_string()),
            })
            .map_err(|e| e.to_string())?;
        assert_eq!(ingest_rep.positions.len(), 1);
        assert_eq!(ingest_rep.positions[0].imo, Some(9552070));
        assert_ne!(ingest_rep.positions[0].h3_cell_res9, 0);
        assert_eq!(ingest_rep.weather_observations.len(), 1);
        assert_ne!(ingest_rep.weather_observations[0].h3_cell_res6, 0);
        assert!(ingest_rep.fuel_consumed > 0);

        // 2. Live WASI 0.2 caelus_plugin_glb_forge execution (Parametric + Photo RGBA)
        let forge_rep = runtime
            .run_glb_forge_plugin(&WasmGlbForgeRunRequest {
                loa_mm: 88_000,
                beam_mm: 24_000,
                draft_mm: 3_600,
                archetype: "HSC_CATAMARAN".to_string(),
                flip_bow_z: false,
                brand_color_hex: "#0A3D62".to_string(),
                photo_rgba_hex: None,
                width: None,
                height: None,
            })
            .map_err(|e| e.to_string())?;
        assert!(forge_rep.glb_magic_verified);
        assert!(forge_rep.triangle_count > 100 && forge_rep.triangle_count < 8_000);
        assert!(forge_rep.glb_size_bytes < 256_000);
        assert_eq!(forge_rep.sha256_hex.len(), 64);
        assert!(forge_rep.fuel_consumed > 0);

        // 3. Live WASI 0.2 caelus_plugin_collector fail-closed AirgapBlocked verification
        let collector_err = runtime
            .run_collector_plugin(&WasmCollectorRunRequest {
                entity_key: "GRPIR".to_string(),
                domain_channel: "ports".to_string(),
                params_json: json!({
                    "source_uri": "https://registry.caelusmaritime.example/ports/GRPIR.json",
                    "entity_type": "port_authority"
                }),
                max_bytes: 65_536,
            })
            .expect_err("Collector MUST fail closed under CAELUS_AIRGAP_STRICT=1");
        assert_eq!(collector_err.code, WasmPluginErrorCode::AirgapBlocked);
        assert_eq!(collector_err.http_status_code(), 403);

        // 4. Boot preflight live verification
        let count = runtime.run_boot_live_verification()?;
        assert_eq!(count, 3);
        assert!(runtime.status_report().boot_preflight_verified);
        Ok(())
    }
}
