//! Sistem tepsisi, tek örnek odaklama ve isteğe bağlı otomatik başlatma (`C1.4`).
//!
//! - Sistem tepsisi simgesi uygulamanın kutsal logosundan (`public/brand/caelus-logo.svg`)
//!   türetilmiş varsayılan pencere simgesini kullanır.
//! - Başsız Linux / Xvfb ortamlarında (AppIndicator/tepsi yoksa) asla paniklemez veya çıkmaz;
//!   bir kez stderr'e yazar ve uygulamanın normal açılmasına izin verir.
//! - İsteğe bağlı otomatik başlatma varsayılan olarak **kapalıdır** (`enabled: false`).

use crate::local_api::LocalApiResponse;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use crate::local_store::LocalStore;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

pub const AUTOSTART_PREF_KEY: &str = "desktop_autostart_v1";

pub const MENU_SHOW: &str = "tray_show";
pub const MENU_BRIDGE: &str = "tray_bridge";
pub const MENU_STATION: &str = "tray_station";
pub const MENU_QUIT: &str = "tray_quit";

static TRAY_AVAILABLE: AtomicBool = AtomicBool::new(false);

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct AutostartPref {
    enabled: bool,
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[derive(Debug, Deserialize)]
struct SetAutostartRequest {
    enabled: bool,
}

fn respond(status: u16, mut body: Value) -> LocalApiResponse {
    if let Value::Object(map) = &mut body {
        map.insert("answered_by".into(), json!("cihazda"));
    }
    LocalApiResponse { status, body }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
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

/// Sistem tepsisi menü öğeleri (sade Türkçe, sıfır yasaklı ifade).
pub fn tray_menu_labels() -> [(&'static str, &'static str); 4] {
    [
        (MENU_SHOW, "CAELUS'u Göster"),
        (MENU_BRIDGE, "Köprü Gece Penceresi"),
        (MENU_STATION, "İstasyon Durumu"),
        (MENU_QUIT, "Çıkış"),
    ]
}

/// Ana pencere kapatma düğmesine basıldığında çıkış yerine tepsiye gizleme kuralı.
pub fn should_hide_on_close(station_running: bool, stay_on_in_tray: bool) -> bool {
    station_running || stay_on_in_tray
}

pub fn is_tray_available() -> bool {
    TRAY_AVAILABLE.load(Ordering::Relaxed)
}

/// İkinci bir örnek başlatıldığında veya tepsiden tıklandığında ana pencereyi görünür ve odaklı yapar.
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn focus_main_window(app: &tauri::AppHandle) {
    use tauri::Manager;
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[cfg(any(target_os = "android", target_os = "ios"))]
pub fn focus_main_window(_app: &tauri::AppHandle) {}

/// Masaüstü sistem tepsisini kurar. Başsız ortamda (ör. Xvfb) başarısız olursa bir kez stderr'e
/// yazar ve `false` döner; hiçbir zaman paniklemez veya uygulamayı sonlandırmaz.
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn setup_tray(app: &tauri::App) -> bool {
    use tauri::menu::{Menu, MenuItem};
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
    use tauri::{Emitter, Manager};

    let labels = tray_menu_labels();
    let mut items = Vec::with_capacity(labels.len());
    for (id, label) in labels {
        match MenuItem::with_id(app, id, label, true, None::<&str>) {
            Ok(item) => items.push(item),
            Err(e) => {
                eprintln!("CAELUS sistem tepsisi menüsü oluşturulamadı: {e}");
                TRAY_AVAILABLE.store(false, Ordering::Relaxed);
                return false;
            }
        }
    }
    let refs: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> = items
        .iter()
        .map(|i| i as &dyn tauri::menu::IsMenuItem<tauri::Wry>)
        .collect();
    let menu = match Menu::with_items(app, &refs) {
        Ok(m) => m,
        Err(e) => {
            eprintln!("CAELUS sistem tepsisi menüsü bağlanamadı: {e}");
            TRAY_AVAILABLE.store(false, Ordering::Relaxed);
            return false;
        }
    };

    let mut builder = TrayIconBuilder::with_id("caelus-tray")
        .tooltip("CAELUS")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app_handle, event| match event.id().as_ref() {
            MENU_SHOW => focus_main_window(app_handle),
            MENU_BRIDGE => {
                if let Ok(data_dir) = app_handle.path().app_data_dir() {
                    let _ = crate::bridge_window::open_bridge_window_handle(
                        app_handle, &data_dir, None,
                    );
                }
            }
            MENU_STATION => {
                focus_main_window(app_handle);
                let _ = app_handle.emit_to("main", "caelus:navigate", "station");
            }
            MENU_QUIT => {
                if let Ok(data_dir) = app_handle.path().app_data_dir() {
                    let _ = crate::station::stop_for_shutdown(&data_dir);
                    if let Ok(store) = LocalStore::open(&data_dir) {
                        let _ = store.checkpoint_wal();
                    }
                }
                app_handle.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                focus_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    match builder.build(app) {
        Ok(_) => {
            TRAY_AVAILABLE.store(true, Ordering::Relaxed);
            true
        }
        Err(e) => {
            eprintln!("CAELUS sistem tepsisi başlatılamadı (başsız ortam olabilir): {e}");
            TRAY_AVAILABLE.store(false, Ordering::Relaxed);
            false
        }
    }
}

#[cfg(any(target_os = "android", target_os = "ios"))]
pub fn setup_tray(_app: &tauri::App) -> bool {
    false
}

/// Ana pencere kapatma isteği: istasyon çalışıyorsa veya tepside kalma açıksa (ve tepsi hazırsa)
/// süreci sonlandırmak yerine pencereyi gizler; aksi halde istasyonu düzgün durdurur.
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn handle_main_window_close_requested(
    app: &tauri::AppHandle,
    window: &tauri::Window,
    api: &tauri::CloseRequestApi,
) {
    use tauri::Manager;
    let data_dir = app.path().app_data_dir().ok();
    let station_running = crate::station::is_running();
    let stay_on_alerts = data_dir
        .as_deref()
        .is_some_and(crate::alerts::stay_on_in_tray_enabled);

    if is_tray_available() && should_hide_on_close(station_running, stay_on_alerts) {
        api.prevent_close();
        let _ = window.hide();
        return;
    }

    if let Some(dir) = data_dir {
        let _ = crate::station::stop_for_shutdown(&dir);
        if let Ok(store) = LocalStore::open(&dir) {
            let _ = store.checkpoint_wal();
        }
    }
}

#[cfg(any(target_os = "android", target_os = "ios"))]
pub fn handle_main_window_close_requested(
    _app: &tauri::AppHandle,
    _window: &tauri::Window,
    _api: &tauri::CloseRequestApi,
) {
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn load_stored_autostart(data_dir: &Path) -> bool {
    LocalStore::open(data_dir)
        .ok()
        .and_then(|store| store.get(AUTOSTART_PREF_KEY).ok().flatten())
        .and_then(|bytes| serde_json::from_slice::<AutostartPref>(&bytes).ok())
        .map(|p| p.enabled)
        .unwrap_or(false)
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn save_stored_autostart(data_dir: &Path, enabled: bool) -> Result<(), String> {
    let store = LocalStore::open(data_dir)?;
    let bytes = serde_json::to_vec(&AutostartPref { enabled })
        .map_err(|e| format!("AUTOSTART_PREF_ENCODE:{e}"))?;
    store.put(AUTOSTART_PREF_KEY, &bytes)
}

/// `GET /api/v1/desktop/autostart`
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn autostart_status(data_dir: &Path, app: Option<&tauri::AppHandle>) -> LocalApiResponse {
    let mut enabled = load_stored_autostart(data_dir);

    if let Some(handle) = app {
        use tauri::Manager;
        if let Some(mgr) = handle.try_state::<tauri_plugin_autostart::AutoLaunchManager>() {
            if let Ok(os_enabled) = mgr.is_enabled() {
                enabled = os_enabled;
            }
        }
    }

    respond(
        200,
        json!({
            "ok": true,
            "enabled": enabled,
            "supported": true,
            "platform": std::env::consts::OS,
        }),
    )
}

/// `GET /api/v1/desktop/autostart` (mobil hedef: işletim sistemi otomatik başlatması yok).
#[cfg(any(target_os = "android", target_os = "ios"))]
pub fn autostart_status(_data_dir: &Path, _app: Option<&tauri::AppHandle>) -> LocalApiResponse {
    respond(
        200,
        json!({
            "ok": true,
            "enabled": false,
            "supported": false,
            "platform": std::env::consts::OS,
        }),
    )
}

/// `POST /api/v1/desktop/autostart`
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn set_autostart(
    data_dir: &Path,
    app: Option<&tauri::AppHandle>,
    body: Option<&Value>,
) -> LocalApiResponse {
    let Some(raw) = body else {
        return err_response(
            400,
            "AUTOSTART_BODY_REQUIRED",
            "{ enabled: boolean } gerekli",
        );
    };
    let parsed: SetAutostartRequest = match serde_json::from_value(raw.clone()) {
        Ok(v) => v,
        Err(e) => return err_response(400, "AUTOSTART_BODY_INVALID", e.to_string()),
    };

    if let Some(handle) = app {
        use tauri::Manager;
        if let Some(mgr) = handle.try_state::<tauri_plugin_autostart::AutoLaunchManager>() {
            let os_res = if parsed.enabled {
                mgr.enable()
            } else {
                mgr.disable()
            };
            if let Err(e) = os_res {
                return err_response(500, "AUTOSTART_OS_FAILED", e.to_string());
            }
        }
    }

    if let Err(e) = save_stored_autostart(data_dir, parsed.enabled) {
        return err_response(500, "AUTOSTART_PREF_SAVE_FAILED", e);
    }

    respond(
        200,
        json!({
            "ok": true,
            "enabled": parsed.enabled,
            "supported": true,
            "platform": std::env::consts::OS,
        }),
    )
}

/// `POST /api/v1/desktop/autostart` (mobil hedef: yalnız masaüstü özelliği).
#[cfg(any(target_os = "android", target_os = "ios"))]
pub fn set_autostart(
    _data_dir: &Path,
    _app: Option<&tauri::AppHandle>,
    _body: Option<&Value>,
) -> LocalApiResponse {
    respond(
        400,
        json!({
            "ok": false,
            "error": "DESKTOP_ONLY_FEATURE",
            "detail": "Otomatik başlatma yalnız masaüstü platformlarda desteklenir.",
            "enabled": false,
            "supported": false,
            "platform": std::env::consts::OS,
        }),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::local_store::tests::temp_dir;

    #[test]
    fn tray_menu_has_exact_turkish_labels_and_zero_banned_words() {
        let labels = tray_menu_labels();
        assert_eq!(labels.len(), 4);
        assert_eq!(labels[0].1, "CAELUS'u Göster");
        assert_eq!(labels[1].1, "Köprü Gece Penceresi");
        assert_eq!(labels[2].1, "İstasyon Durumu");
        assert_eq!(labels[3].1, "Çıkış");

        let banned = [
            "asistan",
            "taktik",
            "egemen",
            "yeni nesil",
            "komuta alanı",
            "operasyon resmi",
            "devrimsel",
            "sinerji",
        ];
        for (_, label) in labels {
            let lower = label.to_lowercase();
            for word in banned {
                assert!(
                    !lower.contains(word),
                    "tray label '{label}' contains banned word '{word}'"
                );
            }
        }
    }

    #[test]
    fn close_hide_rule_keeps_app_alive_only_when_station_or_alerts_stay_on() {
        assert!(!should_hide_on_close(false, false));
        assert!(should_hide_on_close(true, false));
        assert!(should_hide_on_close(false, true));
        assert!(should_hide_on_close(true, true));
    }

    #[test]
    fn autostart_defaults_off_and_persists_encrypted() {
        let dir = temp_dir("autostart");
        let initial = autostart_status(&dir, None);
        assert_eq!(initial.status, 200);
        assert_eq!(initial.body["enabled"], json!(false));
        assert_eq!(initial.body["answered_by"], json!("cihazda"));

        let on = set_autostart(&dir, None, Some(&json!({ "enabled": true })));
        assert_eq!(on.status, 200);
        assert_eq!(on.body["enabled"], json!(true));
        assert_eq!(autostart_status(&dir, None).body["enabled"], json!(true));

        let off = set_autostart(&dir, None, Some(&json!({ "enabled": false })));
        assert_eq!(off.status, 200);
        assert_eq!(off.body["enabled"], json!(false));
        assert_eq!(autostart_status(&dir, None).body["enabled"], json!(false));

        assert_eq!(set_autostart(&dir, None, None).status, 400);
        assert_eq!(
            set_autostart(&dir, None, Some(&json!({ "enabled": "yes" }))).status,
            400
        );
    }
}
