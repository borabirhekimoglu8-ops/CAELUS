#![forbid(unsafe_code)]
#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]

//! CAELUS yerel uygulaması (Tauri 2).
//!
//! Tek kod tabanı: pencere, web sürümünün `vite build` çıktısını (`dist/`) yükler. Arayüz
//! `window.__TAURI__`'yi görünce veri erişimini `src/platform/dataAccess.ts` üzerinden bu
//! süreçteki Rust komutlarına (yerel uçlar) ya da canlı API'ye yönlendirir. Arayüz çatallanmaz.

pub mod alerts;
pub mod bridge_window;
pub mod crdt_store;
pub mod local_api;
pub mod local_model;
pub mod local_store;
pub mod station;
pub mod tray;
pub mod updater;

use local_api::{LocalApiRequest, LocalApiResponse, LocalContext, LOCAL_ROUTES};
use serde::Serialize;
use serde_json::{json, Value};
use tauri::Manager;

#[derive(Debug, Serialize)]
struct LocalRoute {
    method: &'static str,
    path: &'static str,
}

/// Arayüzün açılışta sorduğu yerel uç listesi (tek kaynak: `local_api::LOCAL_ROUTES`).
#[tauri::command]
fn local_api_routes() -> Vec<LocalRoute> {
    LOCAL_ROUTES
        .iter()
        .map(|(method, path)| LocalRoute { method, path })
        .collect()
}

/// Yerel bir `/api/...` isteğini yanıtlar. Ağır kriptografi ana iş parçacığını bloklamasın
/// diye ayrı iş parçacığında çalışır.
#[tauri::command]
async fn local_api(
    app: tauri::AppHandle,
    request: LocalApiRequest,
) -> Result<Option<LocalApiResponse>, String> {
    let ctx = LocalContext {
        app_version: app.package_info().version.to_string(),
        data_dir: app
            .path()
            .app_data_dir()
            .map_err(|e| format!("APP_DATA_DIR:{e}"))?,
    };

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    if request.method.eq_ignore_ascii_case("POST")
        && local_api::normalize_path(&request.path) == "/api/v1/desktop/updater/check"
    {
        let res =
            updater::check_async(&app, &ctx.data_dir, &ctx.app_version, request.body.as_ref())
                .await;
        return Ok(Some(res));
    }

    let app_handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        local_api::handle_with_app(&request, &ctx, Some(&app_handle))
    })
    .await
    .map_err(|e| format!("LOCAL_API_JOIN_ERR:{e}"))
}

#[tauri::command]
async fn desktop_open_bridge_window(
    app: tauri::AppHandle,
    telemetry: Option<Value>,
) -> Result<bool, String> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("APP_DATA_DIR:{e}"))?;
    let body = telemetry.map(|t| json!({ "telemetry": t }));
    let app_handle = app.clone();
    let res = tauri::async_runtime::spawn_blocking(move || {
        bridge_window::open_bridge_window(&data_dir, Some(&app_handle), body.as_ref())
    })
    .await
    .map_err(|e| format!("BRIDGE_OPEN_JOIN_ERR:{e}"))?;
    Ok(res.status == 200)
}

#[tauri::command]
async fn desktop_close_bridge_window(app: tauri::AppHandle) -> Result<bool, String> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("APP_DATA_DIR:{e}"))?;
    let app_handle = app.clone();
    let res = tauri::async_runtime::spawn_blocking(move || {
        bridge_window::close_bridge_window(&data_dir, Some(&app_handle))
    })
    .await
    .map_err(|e| format!("BRIDGE_CLOSE_JOIN_ERR:{e}"))?;
    Ok(res.status == 200)
}

#[tauri::command]
fn desktop_push_bridge_telemetry(app: tauri::AppHandle, telemetry: Value) -> bool {
    let body = json!({ "telemetry": telemetry });
    bridge_window::push_telemetry(Some(&app), Some(&body)).status == 200
}

#[tauri::command]
fn desktop_bridge_telemetry(app: tauri::AppHandle, telemetry: Value) -> bool {
    desktop_push_bridge_telemetry(app, telemetry)
}

#[tauri::command]
fn desktop_set_always_on_top(window: tauri::WebviewWindow, enabled: bool) -> bool {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        window.set_always_on_top(enabled).is_ok() && enabled
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (window, enabled);
        false
    }
}

#[tauri::command]
fn desktop_get_always_on_top(window: tauri::WebviewWindow) -> bool {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        window.is_always_on_top().unwrap_or(false)
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = window;
        false
    }
}

#[tauri::command]
fn desktop_set_fullscreen(window: tauri::WebviewWindow, enabled: bool) -> bool {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        window.set_fullscreen(enabled).is_ok() && enabled
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (window, enabled);
        false
    }
}

#[tauri::command]
fn desktop_get_fullscreen(window: tauri::WebviewWindow) -> bool {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        window.is_fullscreen().unwrap_or(false)
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = window;
        false
    }
}

#[tauri::command]
async fn desktop_get_autostart(app: tauri::AppHandle) -> Result<Value, String> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("APP_DATA_DIR:{e}"))?;
    let app_handle = app.clone();
    let res = tauri::async_runtime::spawn_blocking(move || {
        tray::autostart_status(&data_dir, Some(&app_handle))
    })
    .await
    .map_err(|e| format!("AUTOSTART_GET_JOIN_ERR:{e}"))?;
    Ok(res.body)
}

#[tauri::command]
async fn desktop_set_autostart(app: tauri::AppHandle, enabled: bool) -> Result<Value, String> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("APP_DATA_DIR:{e}"))?;
    let app_handle = app.clone();
    let body = json!({ "enabled": enabled });
    let res = tauri::async_runtime::spawn_blocking(move || {
        tray::set_autostart(&data_dir, Some(&app_handle), Some(&body))
    })
    .await
    .map_err(|e| format!("AUTOSTART_SET_JOIN_ERR:{e}"))?;
    Ok(res.body)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        tray::focus_main_window(app);
    }));

    let builder = builder
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            #[cfg(any(target_os = "android", target_os = "ios"))]
            let _ = app;
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            {
                if let Err(e) = app.handle().plugin(tauri_plugin_autostart::init(
                    tauri_plugin_autostart::MacosLauncher::LaunchAgent,
                    None,
                )) {
                    eprintln!("CAELUS otomatik başlatma eklentisi başlatılamadı: {e}");
                }
                let _ = tray::setup_tray(app);
                updater::setup_updater_if_configured(app);
            }
            Ok(())
        });

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let builder = builder.on_window_event(|window, event| {
        if window.label() == "main" {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                tray::handle_main_window_close_requested(window.app_handle(), window, api);
            }
        }
    });

    let result = builder
        .invoke_handler(tauri::generate_handler![
            local_api_routes,
            local_api,
            desktop_open_bridge_window,
            desktop_close_bridge_window,
            desktop_push_bridge_telemetry,
            desktop_bridge_telemetry,
            desktop_set_always_on_top,
            desktop_get_always_on_top,
            desktop_set_fullscreen,
            desktop_get_fullscreen,
            desktop_get_autostart,
            desktop_set_autostart,
        ])
        .run(tauri::generate_context!());
    if let Err(e) = result {
        eprintln!("CAELUS uygulaması başlatılamadı: {e}");
        std::process::exit(1);
    }
}
