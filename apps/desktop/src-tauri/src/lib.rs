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

pub mod crdt_store;
pub mod local_api;
pub mod local_model;
pub mod local_store;
pub mod station;

use local_api::{LocalApiRequest, LocalApiResponse, LocalContext, LOCAL_ROUTES};
use serde::Serialize;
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
    tauri::async_runtime::spawn_blocking(move || local_api::handle(&request, &ctx))
        .await
        .map_err(|e| format!("LOCAL_API_JOIN_ERR:{e}"))
}

pub fn run() {
    let result = tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .invoke_handler(tauri::generate_handler![local_api_routes, local_api])
        .run(tauri::generate_context!());
    if let Err(e) = result {
        eprintln!("CAELUS masaüstü başlatılamadı: {e}");
        std::process::exit(1);
    }
}
