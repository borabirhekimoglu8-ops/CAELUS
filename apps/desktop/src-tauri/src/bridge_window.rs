//! Ayrı koyu/kırmızı Köprü Gece Penceresi (`C2.2`).
//!
//! - Pencere kimliği `"bridge"`, yalnızca `capabilities/bridge.json` altındaki en küçük pencere ve
//!   olay izinleriyle açılır (`http:default` ve dosya erişimi yoktur).
//! - Pencere konumu, boyutu ve monitör adı cihazdaki şifreli depoda (`bridge_window_bounds_v1`)
//!   saklanır; yeniden açıldığında son monitörde ve saf `#000000` arka planla gelir.
//! - Ana pencereden gelen canlı telemetri karesi zaman damgasıyla saklanır ve `caelus:bridge-telemetry`
//!   olayıyla `"bridge"` penceresine iletilir; 60 saniye aşımı bayat veri göstergesiyle işaretlenir.

use crate::local_api::LocalApiResponse;
use crate::local_store::LocalStore;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::Path;
use std::sync::{Mutex, OnceLock};

pub const BRIDGE_WINDOW_LABEL: &str = "bridge";
pub const BRIDGE_WINDOW_TITLE: &str = "CAELUS — Köprü Gece";
pub const BRIDGE_WINDOW_URL: &str = "index.html#/bridge-window";
pub const BRIDGE_BOUNDS_KEY: &str = "bridge_window_bounds_v1";
pub const BRIDGE_TELEMETRY_EVENT: &str = "caelus:bridge-telemetry";
pub const BRIDGE_STALE_AFTER_SECS: u64 = 60;

const DEFAULT_WIDTH: u32 = 1024;
const DEFAULT_HEIGHT: u32 = 768;
const MIN_WIDTH: u32 = 360;
const MIN_HEIGHT: u32 = 480;
const MAX_DIMENSION: u32 = 16_384;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct BridgeWindowBounds {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    #[serde(default)]
    pub monitor_name: Option<String>,
    #[serde(default)]
    pub always_on_top: bool,
    #[serde(default)]
    pub fullscreen: bool,
}

impl Default for BridgeWindowBounds {
    fn default() -> Self {
        Self {
            x: 80,
            y: 60,
            width: DEFAULT_WIDTH,
            height: DEFAULT_HEIGHT,
            monitor_name: None,
            always_on_top: false,
            fullscreen: false,
        }
    }
}

#[derive(Debug, Default)]
struct BridgeRuntimeState {
    open: bool,
    latest_telemetry: Option<Value>,
    received_at_utc: Option<String>,
    received_at_epoch_ms: Option<i64>,
}

static BRIDGE_STATE: OnceLock<Mutex<BridgeRuntimeState>> = OnceLock::new();

fn runtime_state() -> &'static Mutex<BridgeRuntimeState> {
    BRIDGE_STATE.get_or_init(|| Mutex::new(BridgeRuntimeState::default()))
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

pub fn sanitize_bounds(bounds: &BridgeWindowBounds) -> BridgeWindowBounds {
    BridgeWindowBounds {
        x: bounds.x.clamp(-32_768, 32_768),
        y: bounds.y.clamp(-32_768, 32_768),
        width: bounds.width.clamp(MIN_WIDTH, MAX_DIMENSION),
        height: bounds.height.clamp(MIN_HEIGHT, MAX_DIMENSION),
        monitor_name: bounds
            .monitor_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.chars().take(128).collect()),
        always_on_top: bounds.always_on_top,
        fullscreen: bounds.fullscreen,
    }
}

pub fn load_bounds(data_dir: &Path) -> Option<BridgeWindowBounds> {
    let store = LocalStore::open(data_dir).ok()?;
    let bytes = store.get(BRIDGE_BOUNDS_KEY).ok()??;
    let parsed: BridgeWindowBounds = serde_json::from_slice(&bytes).ok()?;
    Some(sanitize_bounds(&parsed))
}

pub fn save_bounds(
    data_dir: &Path,
    bounds: &BridgeWindowBounds,
) -> Result<BridgeWindowBounds, String> {
    let clean = sanitize_bounds(bounds);
    let store = LocalStore::open(data_dir)?;
    let bytes = serde_json::to_vec(&clean).map_err(|e| format!("BRIDGE_BOUNDS_ENCODE:{e}"))?;
    store.put(BRIDGE_BOUNDS_KEY, &bytes)?;
    Ok(clean)
}

fn record_telemetry_value(telemetry: Value) -> (String, i64) {
    let now = Utc::now();
    let utc = now.to_rfc3339();
    let epoch_ms = now.timestamp_millis();
    let mut guard = runtime_state().lock().unwrap_or_else(|p| p.into_inner());
    guard.latest_telemetry = Some(telemetry);
    guard.received_at_utc = Some(utc.clone());
    guard.received_at_epoch_ms = Some(epoch_ms);
    (utc, epoch_ms)
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn capture_window_bounds(win: &tauri::WebviewWindow) -> Option<BridgeWindowBounds> {
    let pos = win.outer_position().ok()?;
    let size = win.inner_size().ok().or_else(|| win.outer_size().ok())?;
    let monitor_name = win
        .current_monitor()
        .ok()
        .flatten()
        .and_then(|m| m.name().cloned());
    let always_on_top = win.is_always_on_top().unwrap_or(false);
    let fullscreen = win.is_fullscreen().unwrap_or(false);
    Some(sanitize_bounds(&BridgeWindowBounds {
        x: pos.x,
        y: pos.y,
        width: size.width,
        height: size.height,
        monitor_name,
        always_on_top,
        fullscreen,
    }))
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn bounds_fit_any_monitor(app: &tauri::AppHandle, bounds: &BridgeWindowBounds) -> bool {
    let Ok(monitors) = app.available_monitors() else {
        return false;
    };
    if monitors.is_empty() {
        return false;
    }
    if let Some(ref saved_name) = bounds.monitor_name {
        if monitors
            .iter()
            .any(|m| m.name().is_some_and(|n| n == saved_name))
        {
            return true;
        }
    }
    monitors.iter().any(|m| {
        let pos = m.position();
        let size = m.size();
        let right = pos.x.saturating_add(size.width as i32);
        let bottom = pos.y.saturating_add(size.height as i32);
        bounds.x >= pos.x.saturating_sub(200)
            && bounds.x < right
            && bounds.y >= pos.y.saturating_sub(200)
            && bounds.y < bottom
    })
}

/// Masaüstü Tauri çalışma zamanında `"bridge"` penceresini açar veya odaklar.
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn open_bridge_window_handle(
    app: &tauri::AppHandle,
    data_dir: &Path,
    telemetry: Option<Value>,
) -> Result<BridgeWindowBounds, String> {
    use tauri::{Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

    if let Some(snap) = telemetry {
        let (utc, epoch_ms) = record_telemetry_value(snap.clone());
        let _ = app.emit_to(
            BRIDGE_WINDOW_LABEL,
            BRIDGE_TELEMETRY_EVENT,
            json!({
                "telemetry": snap,
                "received_at_utc": utc,
                "received_at_epoch_ms": epoch_ms,
                "stale_after_secs": BRIDGE_STALE_AFTER_SECS,
            }),
        );
    }

    if let Some(existing) = app.get_webview_window(BRIDGE_WINDOW_LABEL) {
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        {
            let mut guard = runtime_state().lock().unwrap_or_else(|p| p.into_inner());
            guard.open = true;
        }
        return Ok(capture_window_bounds(&existing)
            .or_else(|| load_bounds(data_dir))
            .unwrap_or_default());
    }

    let saved = load_bounds(data_dir);
    let initial = saved.clone().unwrap_or_default();
    let mut builder = WebviewWindowBuilder::new(
        app,
        BRIDGE_WINDOW_LABEL,
        WebviewUrl::App(BRIDGE_WINDOW_URL.into()),
    )
    .title(BRIDGE_WINDOW_TITLE)
    .background_color(tauri::window::Color(0, 0, 0, 255))
    .inner_size(f64::from(initial.width), f64::from(initial.height))
    .min_inner_size(f64::from(MIN_WIDTH), f64::from(MIN_HEIGHT))
    .always_on_top(initial.always_on_top)
    .fullscreen(initial.fullscreen);

    if let Some(ref b) = saved {
        if bounds_fit_any_monitor(app, b) {
            builder = builder.position(f64::from(b.x), f64::from(b.y));
        } else {
            builder = builder.center();
        }
    } else {
        builder = builder.center();
    }

    let win = builder
        .build()
        .map_err(|e| format!("BRIDGE_WINDOW_CREATE_FAILED:{e}"))?;

    let data_dir_owned = data_dir.to_path_buf();
    let win_for_events = win.clone();
    win.on_window_event(move |event| match event {
        tauri::WindowEvent::Moved(_)
        | tauri::WindowEvent::Resized(_)
        | tauri::WindowEvent::CloseRequested { .. } => {
            if let Some(bounds) = capture_window_bounds(&win_for_events) {
                let _ = save_bounds(&data_dir_owned, &bounds);
            }
        }
        tauri::WindowEvent::Destroyed => {
            let mut guard = runtime_state().lock().unwrap_or_else(|p| p.into_inner());
            guard.open = false;
        }
        _ => {}
    });

    {
        let mut guard = runtime_state().lock().unwrap_or_else(|p| p.into_inner());
        guard.open = true;
    }

    Ok(capture_window_bounds(&win).unwrap_or(initial))
}

#[cfg(any(target_os = "android", target_os = "ios"))]
pub fn open_bridge_window_handle(
    _app: &tauri::AppHandle,
    _data_dir: &Path,
    telemetry: Option<Value>,
) -> Result<BridgeWindowBounds, String> {
    if let Some(snap) = telemetry {
        let _ = record_telemetry_value(snap);
    }
    Err("DESKTOP_ONLY_FEATURE: Ayrı Köprü Gece penceresi yalnız masaüstü platformlarda desteklenir.".into())
}

/// `POST /api/v1/desktop/bridge-window/open`
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn open_bridge_window(
    data_dir: &Path,
    app: Option<&tauri::AppHandle>,
    body: Option<&Value>,
) -> LocalApiResponse {
    let telemetry = body.and_then(|v| v.get("telemetry").cloned());
    if let Some(bounds_val) = body.and_then(|v| v.get("bounds")) {
        if let Ok(parsed_bounds) = serde_json::from_value::<BridgeWindowBounds>(bounds_val.clone())
        {
            let _ = save_bounds(data_dir, &parsed_bounds);
        }
    }

    if let Some(handle) = app {
        match open_bridge_window_handle(handle, data_dir, telemetry) {
            Ok(bounds) => respond(
                200,
                json!({
                    "ok": true,
                    "open": true,
                    "supported": true,
                    "platform": std::env::consts::OS,
                    "label": BRIDGE_WINDOW_LABEL,
                    "bounds": bounds,
                    "stale_after_secs": BRIDGE_STALE_AFTER_SECS,
                }),
            ),
            Err(e) => err_response(500, "BRIDGE_WINDOW_OPEN_FAILED", e),
        }
    } else {
        if let Some(snap) = telemetry {
            let _ = record_telemetry_value(snap);
        }
        {
            let mut guard = runtime_state().lock().unwrap_or_else(|p| p.into_inner());
            guard.open = true;
        }
        let bounds = load_bounds(data_dir).unwrap_or_default();
        respond(
            200,
            json!({
                "ok": true,
                "open": true,
                "supported": true,
                "platform": std::env::consts::OS,
                "label": BRIDGE_WINDOW_LABEL,
                "bounds": bounds,
                "stale_after_secs": BRIDGE_STALE_AFTER_SECS,
            }),
        )
    }
}

/// `POST /api/v1/desktop/bridge-window/open` (mobil hedef: ayrı pencere desteklenmez).
#[cfg(any(target_os = "android", target_os = "ios"))]
pub fn open_bridge_window(
    _data_dir: &Path,
    _app: Option<&tauri::AppHandle>,
    body: Option<&Value>,
) -> LocalApiResponse {
    if let Some(snap) = body.and_then(|v| v.get("telemetry").cloned()) {
        let _ = record_telemetry_value(snap);
    }
    respond(
        400,
        json!({
            "ok": false,
            "error": "DESKTOP_ONLY_FEATURE",
            "detail": "Ayrı Köprü Gece penceresi yalnız masaüstü platformlarda desteklenir.",
            "open": false,
            "supported": false,
            "platform": std::env::consts::OS,
            "label": BRIDGE_WINDOW_LABEL,
            "stale_after_secs": BRIDGE_STALE_AFTER_SECS,
        }),
    )
}

/// `POST /api/v1/desktop/bridge-window/close`
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn close_bridge_window(data_dir: &Path, app: Option<&tauri::AppHandle>) -> LocalApiResponse {
    let mut saved_bounds = load_bounds(data_dir);
    if let Some(handle) = app {
        use tauri::Manager;
        if let Some(win) = handle.get_webview_window(BRIDGE_WINDOW_LABEL) {
            if let Some(b) = capture_window_bounds(&win) {
                if let Ok(clean) = save_bounds(data_dir, &b) {
                    saved_bounds = Some(clean);
                }
            }
            let _ = win.close();
        }
    }

    {
        let mut guard = runtime_state().lock().unwrap_or_else(|p| p.into_inner());
        guard.open = false;
    }

    respond(
        200,
        json!({
            "ok": true,
            "open": false,
            "supported": true,
            "platform": std::env::consts::OS,
            "label": BRIDGE_WINDOW_LABEL,
            "bounds": saved_bounds,
        }),
    )
}

/// `POST /api/v1/desktop/bridge-window/close` (mobil hedef).
#[cfg(any(target_os = "android", target_os = "ios"))]
pub fn close_bridge_window(_data_dir: &Path, _app: Option<&tauri::AppHandle>) -> LocalApiResponse {
    {
        let mut guard = runtime_state().lock().unwrap_or_else(|p| p.into_inner());
        guard.open = false;
    }
    respond(
        200,
        json!({
            "ok": true,
            "open": false,
            "supported": false,
            "platform": std::env::consts::OS,
            "label": BRIDGE_WINDOW_LABEL,
            "bounds": Value::Null,
        }),
    )
}

/// `POST /api/v1/desktop/bridge-window/telemetry`
pub fn push_telemetry(app: Option<&tauri::AppHandle>, body: Option<&Value>) -> LocalApiResponse {
    let Some(raw) = body else {
        return err_response(400, "BRIDGE_TELEMETRY_REQUIRED", "Telemetri verisi gerekli");
    };
    let snapshot = match raw {
        Value::Object(map) => {
            if let Some(inner) = map.get("telemetry") {
                if !inner.is_object() {
                    return err_response(
                        400,
                        "BRIDGE_TELEMETRY_INVALID",
                        "telemetry alanı JSON nesnesi olmalıdır",
                    );
                }
                inner.clone()
            } else {
                raw.clone()
            }
        }
        _ => {
            return err_response(
                400,
                "BRIDGE_TELEMETRY_INVALID",
                "Telemetri gövdesi JSON nesnesi olmalıdır",
            )
        }
    };

    let (received_at_utc, received_at_epoch_ms) = record_telemetry_value(snapshot.clone());

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    if let Some(handle) = app {
        use tauri::Emitter;
        let _ = handle.emit_to(
            BRIDGE_WINDOW_LABEL,
            BRIDGE_TELEMETRY_EVENT,
            json!({
                "telemetry": snapshot,
                "received_at_utc": received_at_utc,
                "received_at_epoch_ms": received_at_epoch_ms,
                "stale_after_secs": BRIDGE_STALE_AFTER_SECS,
            }),
        );
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    let _ = (app, snapshot);

    respond(
        200,
        json!({
            "ok": true,
            "supported": cfg!(not(any(target_os = "android", target_os = "ios"))),
            "platform": std::env::consts::OS,
            "received_at_utc": received_at_utc,
            "received_at_epoch_ms": received_at_epoch_ms,
            "stale_after_secs": BRIDGE_STALE_AFTER_SECS,
        }),
    )
}

/// `GET /api/v1/desktop/bridge-window/state`
pub fn state(data_dir: &Path, app: Option<&tauri::AppHandle>) -> LocalApiResponse {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let (bounds, live_open, supported) = {
        let bounds = load_bounds(data_dir);
        let live_open = app.map(|handle| {
            use tauri::Manager;
            handle.get_webview_window(BRIDGE_WINDOW_LABEL).is_some()
        });
        (bounds, live_open, true)
    };
    #[cfg(any(target_os = "android", target_os = "ios"))]
    let (bounds, live_open, supported) = {
        let _ = (data_dir, app);
        (None::<BridgeWindowBounds>, Some(false), false)
    };

    let (open, latest_telemetry, received_at_utc, received_at_epoch_ms) = {
        let guard = runtime_state().lock().unwrap_or_else(|p| p.into_inner());
        (
            live_open.unwrap_or(guard.open),
            guard.latest_telemetry.clone(),
            guard.received_at_utc.clone(),
            guard.received_at_epoch_ms,
        )
    };

    respond(
        200,
        json!({
            "ok": true,
            "open": open,
            "supported": supported,
            "platform": std::env::consts::OS,
            "label": BRIDGE_WINDOW_LABEL,
            "bounds": bounds,
            "latest_telemetry": latest_telemetry,
            "received_at_utc": received_at_utc,
            "received_at_epoch_ms": received_at_epoch_ms,
            "stale_after_secs": BRIDGE_STALE_AFTER_SECS,
        }),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::local_store::tests::temp_dir;

    #[test]
    fn bounds_persist_in_encrypted_local_store_and_clamp_corrupt_sizes() {
        let dir = temp_dir("bridge-bounds");
        assert!(load_bounds(&dir).is_none());

        let saved = save_bounds(
            &dir,
            &BridgeWindowBounds {
                x: 1920,
                y: 40,
                width: 120,
                height: 200,
                monitor_name: Some("DISPLAY-2".into()),
                always_on_top: true,
                fullscreen: false,
            },
        )
        .expect("save bounds");
        assert_eq!(saved.width, MIN_WIDTH);
        assert_eq!(saved.height, MIN_HEIGHT);
        assert_eq!(saved.monitor_name.as_deref(), Some("DISPLAY-2"));

        let reloaded = load_bounds(&dir).expect("reload bounds");
        assert_eq!(reloaded, saved);
    }

    #[test]
    fn open_telemetry_state_and_close_round_trip() {
        let dir = temp_dir("bridge-state");
        let opened = open_bridge_window(
            &dir,
            None,
            Some(&json!({
                "bounds": {
                    "x": 1440,
                    "y": 0,
                    "width": 1280,
                    "height": 800,
                    "monitor_name": "HDMI-1",
                    "always_on_top": true,
                    "fullscreen": false
                }
            })),
        );
        assert_eq!(opened.status, 200);
        assert_eq!(opened.body["open"], json!(true));
        assert_eq!(opened.body["stale_after_secs"], json!(60));

        let pushed = push_telemetry(
            None,
            Some(&json!({
                "telemetry": {
                    "vesselName": "MV MARMARA STAR",
                    "speedLabel": "14.2 kn"
                }
            })),
        );
        assert_eq!(pushed.status, 200);
        assert!(pushed.body["received_at_utc"].as_str().is_some());
        assert!(pushed.body["received_at_epoch_ms"].as_i64().is_some());

        let st = state(&dir, None);
        assert_eq!(st.status, 200);
        assert_eq!(st.body["open"], json!(true));
        assert_eq!(st.body["bounds"]["monitor_name"], json!("HDMI-1"));
        assert_eq!(
            st.body["latest_telemetry"]["vesselName"],
            json!("MV MARMARA STAR")
        );
        assert_eq!(st.body["stale_after_secs"], json!(60));
        assert_eq!(st.body["answered_by"], json!("cihazda"));

        let closed = close_bridge_window(&dir, None);
        assert_eq!(closed.status, 200);
        assert_eq!(closed.body["open"], json!(false));

        let bad = push_telemetry(None, Some(&json!("not-an-object")));
        assert_eq!(bad.status, 400);
    }
}
