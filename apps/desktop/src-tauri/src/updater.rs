//! İmzalı uygulama içi güncelleyici (`C3.3`).
//!
//! - `plugins.updater.pubkey` yapılandırılmamışsa (sahip `C3.2` minisign anahtarını ekleyene dek)
//!   **kapalı-güvenli (fail-closed)** çalışır: paniklemez, ağa çıkmaz, imzasız ikili indirmez;
//!   `status: "awaiting_signing_key"` ve GitHub Releases `SHA256SUMS.txt` yönlendirmesi döner.
//! - Anahtar eklendikten sonra başlangıçta ve günde bir (24 saat aralıkla) sabit `desktop-stable`
//!   bildirim dosyasını (`latest.json`) denetler.
//! - Windows NSIS güncellemesi kurulumundan hemen önce `flush_before_install` çalışır:
//!   `LocalStore` üzerinde `PRAGMA wal_checkpoint(TRUNCATE)` uygular (SQLite + CRDT kayıtlarını
//!   diske tam yazar) ve çalışan AIS istasyonunu sırayı koruyarak durdurur.

use crate::local_api::LocalApiResponse;
use crate::local_store::LocalStore;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::Path;

pub const UPDATER_MANIFEST_URL: &str =
    "https://github.com/borabirhekimoglu8-ops/CAELUS/releases/download/desktop-stable/latest.json";
pub const FALLBACK_RELEASES_URL: &str =
    "https://github.com/borabirhekimoglu8-ops/CAELUS/releases/tag/desktop-stable";
pub const DAILY_CHECK_INTERVAL_SECS: i64 = 86_400;
pub const UPDATER_STATE_KEY: &str = "desktop_updater_state_v1";
pub const MANUAL_INSTALL_HINT_TR: &str =
    "Windows MSI veya Linux .deb kurulumları için GitHub Releases sayfasındaki imzalı SHA256SUMS.txt doğrulamasını kullanın.";

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct UpdaterPersistedState {
    #[serde(default)]
    pub last_check_utc: Option<String>,
    #[serde(default)]
    pub last_check_epoch_secs: Option<i64>,
    #[serde(default)]
    pub available_version: Option<String>,
    #[serde(default)]
    pub last_status: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FlushBeforeInstallReport {
    pub wal_checkpointed: bool,
    pub station_stopped: bool,
    pub flushed_at_utc: String,
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[derive(Debug, Deserialize, Default)]
struct CheckUpdateRequest {
    #[serde(default)]
    force: bool,
}

fn respond(status: u16, mut body: Value) -> LocalApiResponse {
    if let Value::Object(map) = &mut body {
        map.insert("answered_by".into(), json!("cihazda"));
    }
    LocalApiResponse { status, body }
}

fn err_response(status: u16, code: &str, detail: impl Into<String>) -> LocalApiResponse {
    respond(
        status,
        json!({
            "ok": false,
            "error": code,
            "detail": detail.into(),
        }),
    )
}

fn decode_base64_ascii(input: &str) -> Option<String> {
    let bytes: Vec<u8> = input.bytes().filter(|b| !b.is_ascii_whitespace()).collect();
    if bytes.is_empty() || !bytes.len().is_multiple_of(4) {
        return None;
    }
    let val = |b: u8| -> Option<u8> {
        match b {
            b'A'..=b'Z' => Some(b - b'A'),
            b'a'..=b'z' => Some(b - b'a' + 26),
            b'0'..=b'9' => Some(b - b'0' + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    };
    let mut out = Vec::with_capacity((bytes.len() / 4) * 3);
    for chunk in bytes.chunks_exact(4) {
        let a = val(chunk[0])?;
        let b = val(chunk[1])?;
        out.push((a << 2) | (b >> 4));
        if chunk[2] != b'=' {
            let c = val(chunk[2])?;
            out.push((b << 4) | (c >> 2));
            if chunk[3] != b'=' {
                let d = val(chunk[3])?;
                out.push((c << 6) | d);
            }
        }
    }
    String::from_utf8(out).ok()
}

/// Yapılandırılmış minisign açık anahtarının boş/yer tutucu olmadığını doğrular.
pub fn is_valid_configured_pubkey(raw: Option<&str>) -> bool {
    let Some(trimmed) = raw.map(str::trim) else {
        return false;
    };
    if trimmed.len() < 32 {
        return false;
    }
    let placeholders = [
        "REPLACE",
        "PLACEHOLDER",
        "TODO",
        "CHANGEME",
        "YOUR_",
        "FAKE",
        "DUMMY",
        "EXAMPLE",
    ];
    let upper = trimmed.to_ascii_uppercase();
    if placeholders.iter().any(|p| upper.contains(p)) {
        return false;
    }
    if let Some(decoded) = decode_base64_ascii(trimmed) {
        let decoded_upper = decoded.to_ascii_uppercase();
        if placeholders.iter().any(|p| decoded_upper.contains(p)) {
            return false;
        }
    }
    true
}

/// `tauri.conf.json` içindeki isteğe bağlı `plugins.updater.pubkey` değerini okur.
pub fn extract_pubkey_from_config(config: &tauri::Config) -> Option<String> {
    let raw = config
        .plugins
        .0
        .get("updater")
        .and_then(|v| v.get("pubkey"))
        .and_then(Value::as_str);
    if is_valid_configured_pubkey(raw) {
        raw.map(|s| s.trim().to_string())
    } else {
        None
    }
}

/// 24 saatlik günlük denetim aralığının dolup dolmadığını hesaplar.
pub fn should_run_daily_check(
    last_check_epoch_secs: Option<i64>,
    now_epoch_secs: i64,
    force: bool,
) -> bool {
    if force {
        return true;
    }
    let Some(last) = last_check_epoch_secs else {
        return true;
    };
    now_epoch_secs.saturating_sub(last) >= DAILY_CHECK_INTERVAL_SECS
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn load_state(data_dir: &Path) -> UpdaterPersistedState {
    LocalStore::open(data_dir)
        .ok()
        .and_then(|store| store.get(UPDATER_STATE_KEY).ok().flatten())
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn save_state(data_dir: &Path, state: &UpdaterPersistedState) -> Result<(), String> {
    let store = LocalStore::open(data_dir)?;
    let bytes = serde_json::to_vec(state).map_err(|e| format!("UPDATER_STATE_ENCODE:{e}"))?;
    store.put(UPDATER_STATE_KEY, &bytes)
}

/// Güncelleme kurulumundan önce SQLite/CRDT WAL günlüğünü diske aktarır ve AIS istasyonunu
/// paket sırasını (`seq`) koruyarak temiz şekilde durdurur.
pub fn flush_before_install(data_dir: &Path) -> Result<FlushBeforeInstallReport, String> {
    let station_stopped = crate::station::stop_for_shutdown(data_dir);
    let store = LocalStore::open(data_dir)?;
    store.checkpoint_wal()?;
    Ok(FlushBeforeInstallReport {
        wal_checkpointed: true,
        station_stopped,
        flushed_at_utc: Utc::now().to_rfc3339(),
    })
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn status_payload(
    current_version: &str,
    pubkey: Option<&str>,
    persisted: &UpdaterPersistedState,
) -> Value {
    let configured = is_valid_configured_pubkey(pubkey);
    let status = if !configured {
        "awaiting_signing_key"
    } else {
        persisted.last_status.as_deref().unwrap_or("ready")
    };
    json!({
        "ok": true,
        "supported": true,
        "platform": std::env::consts::OS,
        "configured": configured,
        "status": status,
        "current_version": current_version,
        "manifest_url": UPDATER_MANIFEST_URL,
        "fallback_releases_url": FALLBACK_RELEASES_URL,
        "manual_install_hint": MANUAL_INSTALL_HINT_TR,
        "daily_check_interval_secs": DAILY_CHECK_INTERVAL_SECS,
        "last_check_utc": persisted.last_check_utc,
        "available_version": if configured { persisted.available_version.clone() } else { None },
    })
}

/// `GET /api/v1/desktop/updater/status`
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn status(data_dir: &Path, current_version: &str, pubkey: Option<&str>) -> LocalApiResponse {
    let persisted = load_state(data_dir);
    respond(200, status_payload(current_version, pubkey, &persisted))
}

/// `GET /api/v1/desktop/updater/status` (mobil hedef: uygulama içi masaüstü güncelleyicisi yok).
#[cfg(any(target_os = "android", target_os = "ios"))]
pub fn status(_data_dir: &Path, current_version: &str, _pubkey: Option<&str>) -> LocalApiResponse {
    respond(
        200,
        json!({
            "ok": true,
            "supported": false,
            "platform": std::env::consts::OS,
            "configured": false,
            "status": "desktop_only",
            "current_version": current_version,
            "fallback_releases_url": FALLBACK_RELEASES_URL,
        }),
    )
}

/// Senkron/çevrimdışı/birim-test denetim yolu: anahtar yoksa kapalı-güvenli döner.
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn check_sync(
    data_dir: &Path,
    current_version: &str,
    pubkey: Option<&str>,
    body: Option<&Value>,
) -> LocalApiResponse {
    let parsed: CheckUpdateRequest = match body {
        None | Some(Value::Null) => CheckUpdateRequest::default(),
        Some(v) if v.is_object() => serde_json::from_value(v.clone()).unwrap_or_default(),
        Some(_) => {
            return err_response(400, "UPDATER_CHECK_BODY_INVALID", "JSON nesnesi bekleniyor")
        }
    };
    let persisted = load_state(data_dir);
    if !is_valid_configured_pubkey(pubkey) {
        let mut payload = status_payload(current_version, None, &persisted);
        if let Value::Object(map) = &mut payload {
            map.insert("update_available".into(), json!(false));
            map.insert("checked_network".into(), json!(false));
        }
        return respond(200, payload);
    }

    let now_secs = Utc::now().timestamp();
    let due = should_run_daily_check(persisted.last_check_epoch_secs, now_secs, parsed.force);
    let mut payload = status_payload(current_version, pubkey, &persisted);
    if let Value::Object(map) = &mut payload {
        map.insert(
            "update_available".into(),
            json!(persisted.available_version.is_some()),
        );
        map.insert("checked_network".into(), json!(false));
        map.insert("check_due".into(), json!(due));
    }
    respond(200, payload)
}

/// `POST /api/v1/desktop/updater/check` (mobil hedef: masaüstü güncelleyicisi desteklenmez).
#[cfg(any(target_os = "android", target_os = "ios"))]
pub fn check_sync(
    _data_dir: &Path,
    current_version: &str,
    _pubkey: Option<&str>,
    _body: Option<&Value>,
) -> LocalApiResponse {
    respond(
        200,
        json!({
            "ok": true,
            "supported": false,
            "platform": std::env::consts::OS,
            "configured": false,
            "status": "desktop_only",
            "current_version": current_version,
            "update_available": false,
            "checked_network": false,
            "fallback_releases_url": FALLBACK_RELEASES_URL,
        }),
    )
}

/// Masaüstü Tauri çalışma zamanında `pubkey` yapılandırılmışsa imzalı güncelleyiciyi çalıştırır.
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub async fn check_async(
    app: &tauri::AppHandle,
    data_dir: &Path,
    current_version: &str,
    body: Option<&Value>,
) -> LocalApiResponse {
    let pubkey = extract_pubkey_from_config(app.config());
    let Some(pk) = pubkey else {
        return check_sync(data_dir, current_version, None, body);
    };

    let parsed: CheckUpdateRequest = match body {
        None | Some(Value::Null) => CheckUpdateRequest::default(),
        Some(v) if v.is_object() => serde_json::from_value(v.clone()).unwrap_or_default(),
        Some(_) => {
            return err_response(400, "UPDATER_CHECK_BODY_INVALID", "JSON nesnesi bekleniyor")
        }
    };

    let mut persisted = load_state(data_dir);
    let now = Utc::now();
    if !should_run_daily_check(
        persisted.last_check_epoch_secs,
        now.timestamp(),
        parsed.force,
    ) {
        let mut payload = status_payload(current_version, Some(&pk), &persisted);
        if let Value::Object(map) = &mut payload {
            map.insert(
                "update_available".into(),
                json!(persisted.available_version.is_some()),
            );
            map.insert("checked_network".into(), json!(false));
            map.insert("throttled_daily".into(), json!(true));
        }
        return respond(200, payload);
    }

    use tauri_plugin_updater::UpdaterExt;
    let endpoint = match reqwest::Url::parse(UPDATER_MANIFEST_URL) {
        Ok(u) => u,
        Err(e) => return err_response(500, "UPDATER_ENDPOINT_INVALID", e.to_string()),
    };
    let flush_dir = data_dir.to_path_buf();
    let updater = match app
        .updater_builder()
        .pubkey(pk.clone())
        .endpoints(vec![endpoint])
        .and_then(|b| {
            b.on_before_exit(move || {
                let _ = flush_before_install(&flush_dir);
            })
            .build()
        }) {
        Ok(u) => u,
        Err(e) => return err_response(500, "UPDATER_BUILD_FAILED", e.to_string()),
    };

    match updater.check().await {
        Ok(Some(update)) => {
            persisted.last_check_utc = Some(now.to_rfc3339());
            persisted.last_check_epoch_secs = Some(now.timestamp());
            persisted.available_version = Some(update.version.clone());
            persisted.last_status = Some("update_available".into());
            let _ = save_state(data_dir, &persisted);
            let mut payload = status_payload(current_version, Some(&pk), &persisted);
            if let Value::Object(map) = &mut payload {
                map.insert("update_available".into(), json!(true));
                map.insert("checked_network".into(), json!(true));
                map.insert("release_notes".into(), json!(update.body));
            }
            respond(200, payload)
        }
        Ok(None) => {
            persisted.last_check_utc = Some(now.to_rfc3339());
            persisted.last_check_epoch_secs = Some(now.timestamp());
            persisted.available_version = None;
            persisted.last_status = Some("up_to_date".into());
            let _ = save_state(data_dir, &persisted);
            let mut payload = status_payload(current_version, Some(&pk), &persisted);
            if let Value::Object(map) = &mut payload {
                map.insert("update_available".into(), json!(false));
                map.insert("checked_network".into(), json!(true));
            }
            respond(200, payload)
        }
        Err(e) => {
            persisted.last_status = Some("check_error".into());
            let _ = save_state(data_dir, &persisted);
            respond(
                200,
                json!({
                    "ok": true,
                    "configured": true,
                    "status": "check_error",
                    "error_detail": e.to_string(),
                    "update_available": false,
                    "checked_network": true,
                    "current_version": current_version,
                    "manifest_url": UPDATER_MANIFEST_URL,
                    "fallback_releases_url": FALLBACK_RELEASES_URL,
                    "manual_install_hint": MANUAL_INSTALL_HINT_TR,
                }),
            )
        }
    }
}

/// `POST /api/v1/desktop/updater/prepare-install`
pub fn prepare_install(data_dir: &Path, pubkey: Option<&str>) -> LocalApiResponse {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let (supported, configured) = (true, is_valid_configured_pubkey(pubkey));
    #[cfg(any(target_os = "android", target_os = "ios"))]
    let (supported, configured) = {
        let _ = pubkey;
        (false, false)
    };
    match flush_before_install(data_dir) {
        Ok(report) => respond(
            200,
            json!({
                "ok": true,
                "supported": supported,
                "platform": std::env::consts::OS,
                "flushed": true,
                "wal_checkpointed": report.wal_checkpointed,
                "station_stopped": report.station_stopped,
                "flushed_at_utc": report.flushed_at_utc,
                "configured": configured,
                "fallback_releases_url": FALLBACK_RELEASES_URL,
                "manual_install_hint": MANUAL_INSTALL_HINT_TR,
            }),
        ),
        Err(e) => err_response(500, "UPDATER_FLUSH_FAILED", e),
    }
}

/// Yalnız `plugins.updater.pubkey` yapılandırıldığında eklentiyi kaydeder ve başlangıç/günlük
/// denetim görevini başlatır. Anahtar yokken hiçbir şey yapmaz (sıfır başlangıç çökmesi).
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn setup_updater_if_configured(app: &tauri::App) {
    let Some(pubkey) = extract_pubkey_from_config(app.config()) else {
        return;
    };
    if let Err(e) = app
        .handle()
        .plugin(tauri_plugin_updater::Builder::new().pubkey(pubkey).build())
    {
        eprintln!("CAELUS güncelleyici eklentisi başlatılamadı: {e}");
        return;
    }

    use tauri::Manager;
    let handle = app.handle().clone();
    let version = app.package_info().version.to_string();
    let Ok(data_dir) = app.path().app_data_dir() else {
        return;
    };

    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(15)).await;
        loop {
            let _ = check_async(&handle, &data_dir, &version, None).await;
            tokio::time::sleep(std::time::Duration::from_secs(
                DAILY_CHECK_INTERVAL_SECS as u64,
            ))
            .await;
        }
    });
}

#[cfg(any(target_os = "android", target_os = "ios"))]
pub fn setup_updater_if_configured(_app: &tauri::App) {}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::crdt_store::{self, CrdtSyncBody};
    use crate::local_store::tests::temp_dir;
    use caelus_pier_crdt::{PierCrdtEntry, PierCrdtNamespace, PierSyncPacket};

    #[test]
    fn pubkey_validation_is_fail_closed_for_empty_and_placeholders() {
        assert!(!is_valid_configured_pubkey(None));
        assert!(!is_valid_configured_pubkey(Some("")));
        assert!(!is_valid_configured_pubkey(Some("   ")));
        assert!(!is_valid_configured_pubkey(Some("short")));
        assert!(!is_valid_configured_pubkey(Some(
            "REPLACE_WITH_MINISIGN_PUBKEY_BASE64_VALUE"
        )));
        assert!(!is_valid_configured_pubkey(Some(
            "dW50cnVzdGVkIGNvbW1lbnQ6IFBMQUNFSE9MREVSCg=="
        )));
        // Non-placeholder base64-shaped public key of realistic length passes.
        assert!(is_valid_configured_pubkey(Some(
            "RWT1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz=="
        )));
    }

    #[test]
    fn unconfigured_updater_fails_closed_without_network_or_panic() {
        let dir = temp_dir("updater-unconf");
        let st = status(&dir, "25.0.0", None);
        assert_eq!(st.status, 200);
        assert_eq!(st.body["ok"], json!(true));
        assert_eq!(st.body["configured"], json!(false));
        assert_eq!(st.body["status"], json!("awaiting_signing_key"));
        assert_eq!(st.body["current_version"], json!("25.0.0"));
        assert_eq!(st.body["manifest_url"], json!(UPDATER_MANIFEST_URL));
        assert_eq!(
            st.body["fallback_releases_url"],
            json!(FALLBACK_RELEASES_URL)
        );
        assert!(st.body["manual_install_hint"]
            .as_str()
            .is_some_and(|s| s.contains("SHA256SUMS.txt")));
        assert_eq!(st.body["answered_by"], json!("cihazda"));

        let chk = check_sync(&dir, "25.0.0", None, Some(&json!({ "force": true })));
        assert_eq!(chk.status, 200);
        assert_eq!(chk.body["configured"], json!(false));
        assert_eq!(chk.body["status"], json!("awaiting_signing_key"));
        assert_eq!(chk.body["update_available"], json!(false));
        assert_eq!(chk.body["checked_network"], json!(false));
    }

    #[test]
    fn daily_check_interval_throttles_until_24h_unless_forced() {
        assert!(should_run_daily_check(None, 1_700_000_000, false));
        assert!(!should_run_daily_check(
            Some(1_700_000_000),
            1_700_000_000 + 3_600,
            false
        ));
        assert!(should_run_daily_check(
            Some(1_700_000_000),
            1_700_000_000 + 3_600,
            true
        ));
        assert!(should_run_daily_check(
            Some(1_700_000_000),
            1_700_000_000 + DAILY_CHECK_INTERVAL_SECS,
            false
        ));
    }

    #[test]
    fn flush_before_install_checkpoints_wal_and_preserves_crdt_state() {
        let dir = temp_dir("updater-flush");
        {
            let store = LocalStore::open(&dir).expect("open store");
            let body = CrdtSyncBody {
                packet: PierSyncPacket {
                    origin_pier_id: "gemiden".into(),
                    automerge_save_bytes: Vec::new(),
                    entries_snapshot: vec![(
                        PierCrdtNamespace::M15CaptainMemos,
                        PierCrdtEntry {
                            record_key: "memo:pre-update".into(),
                            payload_json: r#"{"hazir":true}"#.into(),
                            hlc_ms: 42,
                            author_pier_id: "gemiden".into(),
                        },
                    )],
                },
                remote_packets: Vec::new(),
            };
            crdt_store::sync(&store, &body).expect("crdt sync");
        }

        let prep = prepare_install(&dir, None);
        assert_eq!(prep.status, 200);
        assert_eq!(prep.body["ok"], json!(true));
        assert_eq!(prep.body["flushed"], json!(true));
        assert_eq!(prep.body["wal_checkpointed"], json!(true));
        assert_eq!(prep.body["configured"], json!(false));
        assert_eq!(
            prep.body["fallback_releases_url"],
            json!(FALLBACK_RELEASES_URL)
        );

        // Verify CRDT record survived WAL truncate checkpoint cleanly.
        let store = LocalStore::open(&dir).expect("reopen store");
        let synced = crdt_store::sync(
            &store,
            &CrdtSyncBody {
                packet: PierSyncPacket {
                    origin_pier_id: "gemiden".into(),
                    automerge_save_bytes: Vec::new(),
                    entries_snapshot: Vec::new(),
                },
                remote_packets: Vec::new(),
            },
        )
        .expect("re-sync");
        assert_eq!(
            synced["syncPacket"]["entries_snapshot"]
                .as_array()
                .map(Vec::len),
            Some(1)
        );
    }
}
