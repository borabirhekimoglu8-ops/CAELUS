//! İsteğe bağlı cihaz modeli.
//!
//! Kurulum paketinde ne model ne de onu çalıştıran program vardır. Kullanıcı ekranda boyutu
//! ve bellek ihtiyacını gördükten sonra "Cihaz modelini indir" derse iki dosya indirilir:
//!
//! 1. Çalışma ortamı `caelus-local-model` (llama.cpp, MIT): adresi ve SHA-256'sı
//!    `local-model-runtime.json`'da sabittir.
//! 2. Model: Google Gemma 4 E2B talimat sürümü, Q4_0 GGUF (Apache-2.0). Adres belirli bir
//!    depo sürümüne sabitlenmiştir; SHA-256 indirme bitince denetlenir.
//!
//! Doğrulanmayan dosya kullanılmaz ve silinir. Soru, çalışma ortamı ayrı süreç olarak
//! başlatılıp standart girdiden verilerek yanıtlanır; süreç yanıttan sonra kapanır.

use caelus_vault::VerifiedSha256Stream;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Mutex};
use std::time::Duration;

use crate::local_api::LocalApiResponse;

/// Uygulamanın sunduğu tek model. Batı menşeli, izin veren lisanslı, en küçük uygun Gemma.
#[derive(Debug, Clone, Copy, Serialize)]
pub struct ModelCatalogEntry {
    pub id: &'static str,
    pub name: &'static str,
    pub publisher: &'static str,
    pub license: &'static str,
    pub license_url: &'static str,
    pub source_page: &'static str,
    pub url: &'static str,
    pub file_name: &'static str,
    pub sha256: &'static str,
    /// Dosyanın kesin boyutu (CI'da aynı adresten indirilip SHA-256 ile doğrulandı). İndirme bu
    /// boyutla da denetlenir. Alan adı arayüzle uyum için korunur.
    pub approx_bytes: u64,
    /// Bellek ihtiyacı: CI'daki Linux makinesinde 4096 belirteçlik bağlamla ölçülen en yüksek
    /// yerleşik bellek (3.985.244 KiB), yukarı yuvarlanmış. Kullanıcının bilgisayarında ölçülmedi.
    pub ram_estimate_bytes: u64,
}

pub const MODEL: ModelCatalogEntry = ModelCatalogEntry {
    id: "gemma-4-e2b-it-q4_0",
    name: "Gemma 4 E2B (talimat, Q4_0)",
    publisher: "Google DeepMind",
    license: "Apache-2.0",
    license_url: "https://www.apache.org/licenses/LICENSE-2.0",
    source_page: "https://huggingface.co/ggml-org/gemma-4-E2B-it-GGUF",
    url: "https://huggingface.co/ggml-org/gemma-4-E2B-it-GGUF/resolve/64ef033dc9f85a88f88e70cceb0a7457366bea64/gemma-4-E2B-it-Q4_0.gguf",
    file_name: "gemma-4-E2B-it-Q4_0.gguf",
    sha256: "8e30dff3ac4c8434c49a7036fa15564bdbb6044e42bf04550bf1a096ad7e6a52",
    approx_bytes: 2_841_481_184,
    ram_estimate_bytes: 4_100_000_000,
};

/// Çalışma ortamı ikilisinin derleme bayrakları (x86_64): AVX2, FMA, F16C.
pub const X86_REQUIRED_CPU_FEATURES: &str = "AVX2, FMA, F16C";

/// Bir yanıt için en uzun bekleme.
const ASK_TIMEOUT: Duration = Duration::from_secs(240);
/// İstem ve sistem metni için üst sınırlar (bayt).
const MAX_QUESTION_BYTES: usize = 4_000;
const MAX_SYSTEM_BYTES: usize = 12_000;
/// İndirme sırasında izin verilen en büyük dosyalar (uydurma bir sunucu diski doldurmasın).
const MAX_RUNTIME_BYTES: u64 = 64 * 1024 * 1024;
const MAX_MODEL_BYTES: u64 = 4_000_000_000;

const RUNTIME_PIN_JSON: &str = include_str!("../local-model-runtime.json");
/// Yalnız bu önekle başlayan çalışma ortamı adresleri kabul edilir.
pub const RUNTIME_URL_PREFIX: &str =
    "https://github.com/borabirhekimoglu8-ops/CAELUS/releases/download/";

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct RuntimeAsset {
    pub url: String,
    pub sha256: String,
    pub bytes: u64,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct RuntimePin {
    pub runtime: String,
    pub version: String,
    pub release_tag: String,
    #[serde(default)]
    pub assets: std::collections::BTreeMap<String, RuntimeAsset>,
}

pub fn runtime_pin() -> Result<RuntimePin, String> {
    serde_json::from_str(RUNTIME_PIN_JSON).map_err(|e| format!("RUNTIME_PIN_INVALID:{e}"))
}

/// Bu derlemenin hedefi (ör. `x86_64-pc-windows-msvc`).
pub fn target_triple() -> &'static str {
    option_env!("CAELUS_TARGET_TRIPLE").unwrap_or("bilinmiyor")
}

/// Bu platform için yayımlanmış ve geçerli görünen çalışma ortamı.
pub fn runtime_asset_for(pin: &RuntimePin, target: &str) -> Option<RuntimeAsset> {
    pin.assets
        .get(target)
        .filter(|a| a.url.starts_with(RUNTIME_URL_PREFIX) && is_sha256_hex(&a.sha256))
        .cloned()
}

pub fn is_sha256_hex(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
}

fn runtime_file_name() -> &'static str {
    if cfg!(windows) {
        "caelus-local-model.exe"
    } else {
        "caelus-local-model"
    }
}

/// Dosyaların yeri: `<uygulama verisi>/local-model/`.
#[derive(Debug, Clone)]
pub struct Paths {
    pub root: PathBuf,
}

impl Paths {
    pub fn new(data_dir: &Path) -> Self {
        Self {
            root: data_dir.join("local-model"),
        }
    }
    pub fn runtime(&self) -> PathBuf {
        self.root.join("runtime").join(runtime_file_name())
    }
    pub fn runtime_marker(&self) -> PathBuf {
        self.root.join("runtime").join("verified.json")
    }
    pub fn model(&self) -> PathBuf {
        self.root.join("models").join(MODEL.file_name)
    }
    pub fn model_marker(&self) -> PathBuf {
        self.root.join("models").join("verified.json")
    }
}

/// Doğrulama sonrası yazılan işaret: hangi özet, kaç bayt.
#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct VerifiedMarker {
    pub sha256: String,
    pub bytes: u64,
    pub verified_at_utc: String,
}

fn read_marker(path: &Path) -> Option<VerifiedMarker> {
    let raw = fs::read_to_string(path).ok()?;
    serde_json::from_str(&raw).ok()
}

/// Dosya var, boyutu işaretle aynı ve işaretteki özet beklenen özet mi?
pub fn installed_and_verified(file: &Path, marker: &Path, expected_sha: &str) -> bool {
    let (Some(m), Ok(meta)) = (read_marker(marker), fs::metadata(file)) else {
        return false;
    };
    m.sha256 == expected_sha && meta.len() == m.bytes
}

/// İşlemci, çalışma ortamının derlendiği komut kümelerini destekliyor mu?
pub fn cpu_supported() -> bool {
    #[cfg(target_arch = "x86_64")]
    {
        std::arch::is_x86_feature_detected!("avx2")
            && std::arch::is_x86_feature_detected!("fma")
            && std::arch::is_x86_feature_detected!("f16c")
    }
    #[cfg(target_arch = "aarch64")]
    {
        true
    }
    #[cfg(not(any(target_arch = "x86_64", target_arch = "aarch64")))]
    {
        false
    }
}

/// Toplam ve kullanılabilir bellek (bayt). Yalnız Linux'ta işletim sisteminden okunur;
/// başka yerde `None` döner ve ekran yalnız ihtiyacı gösterir.
pub fn device_memory() -> (Option<u64>, Option<u64>) {
    match fs::read_to_string("/proc/meminfo") {
        Ok(raw) => parse_meminfo(&raw),
        Err(_) => (None, None),
    }
}

pub fn parse_meminfo(raw: &str) -> (Option<u64>, Option<u64>) {
    let field = |name: &str| {
        raw.lines()
            .find(|l| l.starts_with(name))
            .and_then(|l| l.split_whitespace().nth(1))
            .and_then(|kb| kb.parse::<u64>().ok())
            .map(|kb| kb * 1024)
    };
    (field("MemTotal:"), field("MemAvailable:"))
}

// ---------------------------------------------------------------------------------------------
// İndirme durumu
// ---------------------------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct DownloadState {
    /// idle | downloading | verifying | done | error | cancelled
    pub state: &'static str,
    /// runtime | model
    pub part: Option<&'static str>,
    pub received_bytes: u64,
    pub total_bytes: Option<u64>,
    pub error: Option<String>,
}

impl DownloadState {
    const fn idle() -> Self {
        Self {
            state: "idle",
            part: None,
            received_bytes: 0,
            total_bytes: None,
            error: None,
        }
    }
}

static DOWNLOAD: Mutex<DownloadState> = Mutex::new(DownloadState::idle());
static CANCEL: AtomicBool = AtomicBool::new(false);
static ASK_LOCK: Mutex<()> = Mutex::new(());

fn set_state(f: impl FnOnce(&mut DownloadState)) {
    let mut s = DOWNLOAD.lock().unwrap_or_else(|p| p.into_inner());
    f(&mut s);
}

fn download_state() -> DownloadState {
    DOWNLOAD.lock().unwrap_or_else(|p| p.into_inner()).clone()
}

/// Gelen baytları `.part` dosyasına yazar, aynı anda özetler; bitince boyutu ve özeti denetler.
pub struct PartWriter {
    file: File,
    part_path: PathBuf,
    hasher: VerifiedSha256Stream,
    pub received: u64,
    max_bytes: u64,
}

impl PartWriter {
    pub fn create(final_path: &Path, max_bytes: u64) -> Result<Self, String> {
        if let Some(dir) = final_path.parent() {
            fs::create_dir_all(dir).map_err(|e| format!("MKDIR:{e}"))?;
        }
        let part_path = part_path_of(final_path);
        let file = File::create(&part_path).map_err(|e| format!("PART_CREATE:{e}"))?;
        Ok(Self {
            file,
            part_path,
            hasher: VerifiedSha256Stream::new(),
            received: 0,
            max_bytes,
        })
    }

    pub fn push(&mut self, chunk: &[u8]) -> Result<(), String> {
        self.received += chunk.len() as u64;
        if self.received > self.max_bytes {
            return Err("TOO_LARGE".into());
        }
        self.hasher.update(chunk).map_err(|e| e.to_string())?;
        self.file.write_all(chunk).map_err(|e| format!("WRITE:{e}"))
    }

    /// Özet ve (biliniyorsa) boyut tutarsa dosyayı yerine taşır ve işareti yazar.
    pub fn finish(
        mut self,
        final_path: &Path,
        marker_path: &Path,
        expected_sha: &str,
        expected_bytes: Option<u64>,
        now_utc: &str,
    ) -> Result<VerifiedMarker, String> {
        self.file.flush().map_err(|e| format!("FLUSH:{e}"))?;
        self.file.sync_all().map_err(|e| format!("SYNC:{e}"))?;
        drop(self.file);
        let got = hex(&self.hasher.finish());
        let size_ok = expected_bytes.is_none_or(|b| b == self.received);
        if got != expected_sha || !size_ok {
            let _ = fs::remove_file(&self.part_path);
            return Err(format!(
                "VERIFY_FAILED: beklenen {expected_sha}, gelen {got} ({} bayt)",
                self.received
            ));
        }
        fs::rename(&self.part_path, final_path).map_err(|e| format!("RENAME:{e}"))?;
        let marker = VerifiedMarker {
            sha256: got,
            bytes: self.received,
            verified_at_utc: now_utc.to_string(),
        };
        let raw = serde_json::to_vec_pretty(&marker).map_err(|e| e.to_string())?;
        fs::write(marker_path, raw).map_err(|e| format!("MARKER:{e}"))?;
        Ok(marker)
    }

    pub fn abort(self) {
        let part = self.part_path.clone();
        drop(self.file);
        let _ = fs::remove_file(part);
    }
}

fn part_path_of(final_path: &Path) -> PathBuf {
    let mut name = final_path
        .file_name()
        .map(|n| n.to_os_string())
        .unwrap_or_default();
    name.push(".part");
    final_path.with_file_name(name)
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn now_utc() -> String {
    chrono::Utc::now().to_rfc3339()
}

/// Tek bir dosyanın nereden, nereye ve hangi özetle indirileceği.
struct FetchSpec<'a> {
    url: &'a str,
    part: &'static str,
    final_path: PathBuf,
    marker_path: PathBuf,
    expected_sha: &'a str,
    expected_bytes: Option<u64>,
    max_bytes: u64,
}

async fn fetch_into(
    client: &tauri_plugin_http::reqwest::Client,
    spec: FetchSpec<'_>,
) -> Result<(), String> {
    let FetchSpec {
        url,
        part,
        final_path,
        marker_path,
        expected_sha,
        expected_bytes,
        max_bytes,
    } = spec;
    let mut res = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("HTTP:{e}"))?;
    if !res.status().is_success() {
        return Err(format!("HTTP_STATUS:{}", res.status().as_u16()));
    }
    let total = expected_bytes.or(res.content_length());
    set_state(|s| {
        s.state = "downloading";
        s.part = Some(part);
        s.received_bytes = 0;
        s.total_bytes = total;
        s.error = None;
    });
    let mut writer = PartWriter::create(&final_path, max_bytes)?;
    loop {
        if CANCEL.load(Ordering::SeqCst) {
            writer.abort();
            return Err("CANCELLED".into());
        }
        match res.chunk().await {
            Ok(Some(chunk)) => {
                if let Err(e) = writer.push(&chunk) {
                    writer.abort();
                    return Err(e);
                }
                let got = writer.received;
                set_state(|s| s.received_bytes = got);
            }
            Ok(None) => break,
            Err(e) => {
                writer.abort();
                return Err(format!("HTTP_BODY:{e}"));
            }
        }
    }
    set_state(|s| s.state = "verifying");
    let path = final_path;
    let marker = marker_path;
    let sha = expected_sha.to_string();
    let now = now_utc();
    tauri::async_runtime::spawn_blocking(move || {
        writer.finish(&path, &marker, &sha, expected_bytes, &now)
    })
    .await
    .map_err(|e| format!("JOIN:{e}"))??;
    Ok(())
}

async fn run_download(paths: Paths, runtime: RuntimeAsset, app_version: String) {
    let client = match tauri_plugin_http::reqwest::Client::builder()
        .user_agent(format!("CAELUS-desktop/{app_version}"))
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            set_state(|s| {
                s.state = "error";
                s.error = Some(format!("HTTP_CLIENT:{e}"));
            });
            return;
        }
    };
    let result = async {
        if !installed_and_verified(&paths.runtime(), &paths.runtime_marker(), &runtime.sha256) {
            fetch_into(
                &client,
                FetchSpec {
                    url: &runtime.url,
                    part: "runtime",
                    final_path: paths.runtime(),
                    marker_path: paths.runtime_marker(),
                    expected_sha: &runtime.sha256,
                    expected_bytes: Some(runtime.bytes),
                    max_bytes: MAX_RUNTIME_BYTES,
                },
            )
            .await?;
            make_executable(&paths.runtime())?;
        }
        if !installed_and_verified(&paths.model(), &paths.model_marker(), MODEL.sha256) {
            fetch_into(
                &client,
                FetchSpec {
                    url: MODEL.url,
                    part: "model",
                    final_path: paths.model(),
                    marker_path: paths.model_marker(),
                    expected_sha: MODEL.sha256,
                    expected_bytes: Some(MODEL.approx_bytes),
                    max_bytes: MAX_MODEL_BYTES,
                },
            )
            .await?;
        }
        Ok::<(), String>(())
    }
    .await;
    set_state(|s| match result {
        Ok(()) => {
            s.state = "done";
            s.error = None;
        }
        Err(e) if e == "CANCELLED" => {
            s.state = "cancelled";
            s.error = None;
        }
        Err(e) => {
            s.state = "error";
            s.error = Some(e);
        }
    });
}

#[cfg(unix)]
fn make_executable(path: &Path) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(path, fs::Permissions::from_mode(0o755)).map_err(|e| format!("CHMOD:{e}"))
}

#[cfg(not(unix))]
fn make_executable(_path: &Path) -> Result<(), String> {
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Uçlar
// ---------------------------------------------------------------------------------------------

fn respond(status: u16, mut body: Value) -> LocalApiResponse {
    if let Value::Object(map) = &mut body {
        map.insert("answered_by".into(), json!("cihazda"));
    }
    LocalApiResponse { status, body }
}

/// `GET /api/v1/desktop/local-model`
pub fn status(data_dir: &Path) -> LocalApiResponse {
    let paths = Paths::new(data_dir);
    let pin = runtime_pin();
    let target = target_triple();
    let asset = pin.as_ref().ok().and_then(|p| runtime_asset_for(p, target));
    let runtime_installed = asset.as_ref().is_some_and(|a| {
        installed_and_verified(&paths.runtime(), &paths.runtime_marker(), &a.sha256)
    });
    let model_installed =
        installed_and_verified(&paths.model(), &paths.model_marker(), MODEL.sha256);
    let cpu_ok = cpu_supported();
    let (ram_total, ram_available) = device_memory();
    let ready = runtime_installed && model_installed && cpu_ok;
    respond(
        200,
        json!({
            "ok": true,
            "ready": ready,
            "model": {
                "id": MODEL.id,
                "name": MODEL.name,
                "publisher": MODEL.publisher,
                "license": MODEL.license,
                "license_url": MODEL.license_url,
                "source_page": MODEL.source_page,
                "sha256": MODEL.sha256,
                "approx_bytes": MODEL.approx_bytes,
                "ram_estimate_bytes": MODEL.ram_estimate_bytes,
                "installed": model_installed,
            },
            "runtime": {
                "name": "caelus-local-model",
                "engine": "llama.cpp (MIT)",
                "version": pin.as_ref().map(|p| p.version.clone()).unwrap_or_default(),
                "published_for_platform": asset.is_some(),
                "bytes": asset.as_ref().map(|a| a.bytes),
                "installed": runtime_installed,
            },
            "device": {
                "target": target,
                "cpu_supported": cpu_ok,
                "cpu_requirement": if cfg!(target_arch = "x86_64") { X86_REQUIRED_CPU_FEATURES } else { "" },
                "ram_total_bytes": ram_total,
                "ram_available_bytes": ram_available,
            },
            "download": download_state(),
        }),
    )
}

/// `POST /api/v1/desktop/local-model/download` (gövde: `{ "confirm": true }`).
pub fn start_download(
    data_dir: &Path,
    app_version: &str,
    body: Option<&Value>,
) -> LocalApiResponse {
    if body.and_then(|b| b.get("confirm")).and_then(Value::as_bool) != Some(true) {
        return respond(400, json!({ "ok": false, "error": "CONFIRM_REQUIRED" }));
    }
    if !cpu_supported() {
        return respond(
            409,
            json!({ "ok": false, "error": "CPU_UNSUPPORTED", "required": X86_REQUIRED_CPU_FEATURES }),
        );
    }
    let asset = match runtime_pin() {
        Ok(pin) => runtime_asset_for(&pin, target_triple()),
        Err(e) => return respond(500, json!({ "ok": false, "error": e })),
    };
    let Some(asset) = asset else {
        return respond(
            409,
            json!({ "ok": false, "error": "RUNTIME_NOT_PUBLISHED", "target": target_triple() }),
        );
    };
    {
        let mut s = DOWNLOAD.lock().unwrap_or_else(|p| p.into_inner());
        if matches!(s.state, "downloading" | "verifying") {
            return respond(409, json!({ "ok": false, "error": "ALREADY_DOWNLOADING" }));
        }
        *s = DownloadState {
            state: "downloading",
            ..DownloadState::idle()
        };
    }
    CANCEL.store(false, Ordering::SeqCst);
    let paths = Paths::new(data_dir);
    let version = app_version.to_string();
    tauri::async_runtime::spawn(run_download(paths, asset, version));
    respond(202, json!({ "ok": true, "started": true }))
}

/// `POST /api/v1/desktop/local-model/cancel`
pub fn cancel_download() -> LocalApiResponse {
    CANCEL.store(true, Ordering::SeqCst);
    respond(200, json!({ "ok": true }))
}

/// `POST /api/v1/desktop/local-model/remove`: indirilen model ve çalışma ortamı silinir.
pub fn remove(data_dir: &Path) -> LocalApiResponse {
    if matches!(download_state().state, "downloading" | "verifying") {
        return respond(409, json!({ "ok": false, "error": "DOWNLOAD_IN_PROGRESS" }));
    }
    let _guard = ASK_LOCK.lock().unwrap_or_else(|p| p.into_inner());
    let root = Paths::new(data_dir).root;
    let result = if root.exists() {
        fs::remove_dir_all(&root).map_err(|e| e.to_string())
    } else {
        Ok(())
    };
    set_state(|s| *s = DownloadState::idle());
    match result {
        Ok(()) => respond(200, json!({ "ok": true, "removed": true })),
        Err(e) => respond(
            500,
            json!({ "ok": false, "error": "REMOVE_FAILED", "detail": e }),
        ),
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct AskBody {
    pub question: String,
    #[serde(default)]
    pub system: String,
    #[serde(default)]
    pub max_tokens: Option<u32>,
}

/// `POST /api/v1/desktop/local-model/ask`
pub fn ask(data_dir: &Path, body: Option<&Value>) -> LocalApiResponse {
    let parsed: AskBody = match body.map(|b| serde_json::from_value(b.clone())) {
        Some(Ok(b)) => b,
        Some(Err(e)) => {
            return respond(
                400,
                json!({ "ok": false, "error": "BODY_INVALID", "detail": e.to_string() }),
            )
        }
        None => return respond(400, json!({ "ok": false, "error": "BODY_REQUIRED" })),
    };
    if parsed.question.trim().is_empty() || parsed.question.len() > MAX_QUESTION_BYTES {
        return respond(400, json!({ "ok": false, "error": "QUESTION_LENGTH" }));
    }
    if parsed.system.len() > MAX_SYSTEM_BYTES {
        return respond(400, json!({ "ok": false, "error": "SYSTEM_LENGTH" }));
    }
    let paths = Paths::new(data_dir);
    let asset = runtime_pin()
        .ok()
        .and_then(|p| runtime_asset_for(&p, target_triple()));
    let Some(asset) = asset else {
        return respond(
            409,
            json!({ "ok": false, "error": "RUNTIME_NOT_PUBLISHED" }),
        );
    };
    if !cpu_supported() {
        return respond(409, json!({ "ok": false, "error": "CPU_UNSUPPORTED" }));
    }
    if !installed_and_verified(&paths.model(), &paths.model_marker(), MODEL.sha256) {
        return respond(409, json!({ "ok": false, "error": "MODEL_NOT_INSTALLED" }));
    }
    let Ok(_guard) = ASK_LOCK.try_lock() else {
        return respond(409, json!({ "ok": false, "error": "BUSY" }));
    };
    // Çalışma ortamı her soruda yeniden özetlenir (birkaç MB): diskte değiştirilmişse çalıştırılmaz.
    match sha256_file(&paths.runtime()) {
        Ok(got) if got == asset.sha256 => {}
        Ok(_) => return respond(409, json!({ "ok": false, "error": "RUNTIME_TAMPERED" })),
        Err(_) => {
            return respond(
                409,
                json!({ "ok": false, "error": "RUNTIME_NOT_INSTALLED" }),
            )
        }
    }
    let request = json!({
        "model_path": paths.model().to_string_lossy(),
        "system": parsed.system,
        "user": parsed.question,
        "max_tokens": parsed.max_tokens.unwrap_or(384).clamp(16, 768),
        "n_ctx": 4096,
    });
    match run_runtime(&paths.runtime(), &request, ASK_TIMEOUT) {
        Ok(out) if out.get("ok").and_then(Value::as_bool) == Some(true) => respond(
            200,
            json!({
                "ok": true,
                "text": out.get("text").cloned().unwrap_or(Value::Null),
                "model": MODEL.name,
                "model_license": MODEL.license,
                "prompt_tokens": out.get("prompt_tokens").cloned().unwrap_or(Value::Null),
                "generated_tokens": out.get("generated_tokens").cloned().unwrap_or(Value::Null),
                "load_ms": out.get("load_ms").cloned().unwrap_or(Value::Null),
                "generate_ms": out.get("generate_ms").cloned().unwrap_or(Value::Null),
                "runtime": out.get("runtime").cloned().unwrap_or(Value::Null),
            }),
        ),
        Ok(out) => respond(
            502,
            json!({
                "ok": false,
                "error": "RUNTIME_ERROR",
                "runtime_error": out.get("error").cloned().unwrap_or(Value::Null),
                "detail": out.get("detail").cloned().unwrap_or(Value::Null),
            }),
        ),
        Err(e) => respond(502, json!({ "ok": false, "error": e })),
    }
}

pub fn sha256_file(path: &Path) -> Result<String, String> {
    let mut f = File::open(path).map_err(|e| e.to_string())?;
    let mut hasher = VerifiedSha256Stream::new();
    let mut buf = vec![0u8; 1 << 20];
    loop {
        let n = f.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]).map_err(|e| e.to_string())?;
    }
    Ok(hex(&hasher.finish()))
}

/// Çalışma ortamını başlatır, isteği yazar, tek satır JSON yanıtı bekler.
pub fn run_runtime(exe: &Path, request: &Value, timeout: Duration) -> Result<Value, String> {
    let mut cmd = Command::new(exe);
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW: konsol penceresi açılmasın.
        cmd.creation_flags(0x0800_0000);
    }
    let mut child = cmd.spawn().map_err(|e| format!("SPAWN:{e}"))?;
    if let Some(mut stdin) = child.stdin.take() {
        let line = request.to_string();
        stdin
            .write_all(line.as_bytes())
            .map_err(|e| format!("STDIN:{e}"))?;
    }
    let Some(mut stdout) = child.stdout.take() else {
        let _ = child.kill();
        return Err("NO_STDOUT".into());
    };
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let mut out = String::new();
        let res = stdout
            .by_ref()
            .take(1024 * 1024)
            .read_to_string(&mut out)
            .map(|_| out);
        let _ = tx.send(res);
    });
    match rx.recv_timeout(timeout) {
        Ok(Ok(out)) => {
            let _ = child.wait();
            let line = out
                .lines()
                .rev()
                .find(|l| !l.trim().is_empty())
                .unwrap_or("");
            serde_json::from_str(line).map_err(|e| format!("RUNTIME_OUTPUT:{e}"))
        }
        Ok(Err(e)) => {
            let _ = child.kill();
            let _ = child.wait();
            Err(format!("RUNTIME_READ:{e}"))
        }
        Err(_) => {
            let _ = child.kill();
            let _ = child.wait();
            Err("TIMEOUT".into())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::local_store::tests::temp_dir;

    #[test]
    fn model_is_pinned_to_a_revision_and_a_permissive_licence() {
        assert!(MODEL
            .url
            .starts_with("https://huggingface.co/ggml-org/gemma-4-E2B-it-GGUF/resolve/"));
        // Dal adı değil, depo sürümü: içerik sabit.
        assert!(!MODEL.url.contains("/resolve/main/"));
        assert!(MODEL.url.ends_with(MODEL.file_name));
        assert!(is_sha256_hex(MODEL.sha256));
        assert_eq!(MODEL.license, "Apache-2.0");
        const { assert!(MODEL.ram_estimate_bytes > MODEL.approx_bytes) };
    }

    #[test]
    fn runtime_pin_parses_and_only_accepts_release_urls() {
        let pin = runtime_pin().unwrap();
        assert_eq!(pin.runtime, "caelus-local-model");
        for (target, asset) in &pin.assets {
            assert!(
                runtime_asset_for(&pin, target).is_some(),
                "{target}: {asset:?} geçersiz"
            );
        }
        let mut bad = pin.clone();
        bad.assets.insert(
            "x86_64-unknown-linux-gnu".into(),
            RuntimeAsset {
                url: "https://example.com/caelus-local-model".into(),
                sha256: "a".repeat(64),
                bytes: 1,
            },
        );
        assert!(runtime_asset_for(&bad, "x86_64-unknown-linux-gnu").is_none());
        bad.assets.insert(
            "x86_64-unknown-linux-gnu".into(),
            RuntimeAsset {
                url: format!("{RUNTIME_URL_PREFIX}local-model-runtime-v0.1.0/x"),
                sha256: "ABC".into(),
                bytes: 1,
            },
        );
        assert!(runtime_asset_for(&bad, "x86_64-unknown-linux-gnu").is_none());
    }

    #[test]
    fn meminfo_is_read_in_bytes() {
        let raw = "MemTotal:       16303340 kB\nMemFree:  1 kB\nMemAvailable:    9000000 kB\n";
        assert_eq!(
            parse_meminfo(raw),
            (Some(16_303_340 * 1024), Some(9_000_000 * 1024))
        );
        assert_eq!(parse_meminfo(""), (None, None));
    }

    #[test]
    fn part_writer_keeps_only_verified_files() {
        let dir = temp_dir("lm-writer");
        let final_path = dir.join("m.bin");
        let marker = dir.join("m.json");
        let data = b"CAELUS cihaz modeli deneme verisi".repeat(1000);
        let sha = sha256_hex_of(&data);

        let mut w = PartWriter::create(&final_path, 1 << 30).unwrap();
        for c in data.chunks(4096) {
            w.push(c).unwrap();
        }
        let m = w
            .finish(&final_path, &marker, &sha, Some(data.len() as u64), "t")
            .unwrap();
        assert_eq!(m.sha256, sha);
        assert!(installed_and_verified(&final_path, &marker, &sha));
        assert_eq!(sha256_file(&final_path).unwrap(), sha);

        // Yanlış özet: dosya yerine konmaz, .part silinir.
        let other = dir.join("o.bin");
        let mut w = PartWriter::create(&other, 1 << 30).unwrap();
        w.push(b"baska").unwrap();
        let err = w
            .finish(&other, &dir.join("o.json"), &sha, None, "t")
            .unwrap_err();
        assert!(err.starts_with("VERIFY_FAILED"));
        assert!(!other.exists());
        assert!(!part_path_of(&other).exists());

        // Boyut tutmazsa da reddedilir.
        let sized = dir.join("s.bin");
        let mut w = PartWriter::create(&sized, 1 << 30).unwrap();
        w.push(&data).unwrap();
        assert!(w
            .finish(&sized, &dir.join("s.json"), &sha, Some(1), "t")
            .is_err());

        // Üst sınırı aşan akış durdurulur.
        let mut w = PartWriter::create(&dir.join("big.bin"), 8).unwrap();
        assert_eq!(w.push(b"0123456789").unwrap_err(), "TOO_LARGE");
        w.abort();
    }

    #[test]
    fn tampered_file_is_not_installed() {
        let dir = temp_dir("lm-tamper");
        let f = dir.join("m.bin");
        let marker = dir.join("m.json");
        let data = b"veri";
        let sha = sha256_hex_of(data);
        let mut w = PartWriter::create(&f, 100).unwrap();
        w.push(data).unwrap();
        w.finish(&f, &marker, &sha, None, "t").unwrap();
        assert!(installed_and_verified(&f, &marker, &sha));
        fs::write(&f, b"veri ve fazlasi").unwrap();
        assert!(!installed_and_verified(&f, &marker, &sha));
        assert!(!installed_and_verified(&f, &marker, &"0".repeat(64)));
    }

    #[test]
    fn status_reports_nothing_installed_and_why() {
        let dir = temp_dir("lm-status");
        let res = status(&dir);
        assert_eq!(res.status, 200);
        assert_eq!(res.body["ready"], json!(false));
        assert_eq!(res.body["model"]["installed"], json!(false));
        assert_eq!(res.body["model"]["license"], json!("Apache-2.0"));
        assert_eq!(res.body["runtime"]["installed"], json!(false));
        assert_eq!(res.body["answered_by"], json!("cihazda"));
        assert!(res.body["download"]["state"].is_string());
    }

    #[test]
    fn download_needs_explicit_confirmation() {
        let dir = temp_dir("lm-confirm");
        assert_eq!(start_download(&dir, "0", None).status, 400);
        assert_eq!(
            start_download(&dir, "0", Some(&json!({ "confirm": false }))).status,
            400
        );
    }

    #[test]
    fn ask_refuses_until_model_is_installed() {
        let dir = temp_dir("lm-ask");
        assert_eq!(ask(&dir, None).status, 400);
        assert_eq!(ask(&dir, Some(&json!({ "question": " " }))).status, 400);
        let res = ask(&dir, Some(&json!({ "question": "Pire nerede?" })));
        assert_eq!(res.status, 409);
        let err = res.body["error"].as_str().unwrap_or_default().to_string();
        assert!(
            [
                "RUNTIME_NOT_PUBLISHED",
                "CPU_UNSUPPORTED",
                "MODEL_NOT_INSTALLED"
            ]
            .contains(&err.as_str()),
            "{err}"
        );
    }

    #[cfg(unix)]
    #[test]
    fn runtime_protocol_round_trip_and_timeout() {
        let dir = temp_dir("lm-proc");
        let script = dir.join("fake-runtime.sh");
        // Protokol denemesi için sahte çalışma ortamı: girdiyi okur, sabit JSON yazar.
        fs::write(
            &script,
            "#!/bin/sh\ncat > /dev/null\necho '{\"ok\":true,\"text\":\"yanit\",\"prompt_tokens\":3}'\n",
        )
        .unwrap();
        make_executable(&script).unwrap();
        let out = run_runtime(&script, &json!({ "user": "x" }), Duration::from_secs(10)).unwrap();
        assert_eq!(out["text"], json!("yanit"));

        let slow = dir.join("slow.sh");
        fs::write(&slow, "#!/bin/sh\nsleep 5\n").unwrap();
        make_executable(&slow).unwrap();
        assert_eq!(
            run_runtime(&slow, &json!({}), Duration::from_millis(200)).unwrap_err(),
            "TIMEOUT"
        );
    }

    fn sha256_hex_of(data: &[u8]) -> String {
        hex(&caelus_vault::verified_sha256(data).unwrap())
    }
}
