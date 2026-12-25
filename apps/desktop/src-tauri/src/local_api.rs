//! Cihazda yanıtlanan `/api/...` uçları.
//!
//! Web arayüzü her isteği tek veri erişim modülünden (`src/platform/dataAccess.ts`) geçirir.
//! O modül, yolu bu tablodaki bir yerel uçla eşleşirse Tauri komutu `local_api` ile buraya
//! gönderir; eşleşmezse canlı API'yi çağırır. Burada olmayan hiçbir uç uydurulmaz: yerel
//! karşılığı olmayan istek `None` döner ve web yoluna düşer.

use crate::alerts;
use crate::bridge_window;
use crate::crdt_store::{self, CrdtSyncBody};
use crate::local_model;
use crate::local_store::LocalStore;
use crate::station;
use crate::tray;
use crate::updater;
use caelus_vault::pq_hybrid::{run_live_pq_hybrid_self_test, self_test_status_json};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::Mutex;

/// Şifreli depoya yazan uçları sıraya koyar (iki eşitleme aynı anda okuyup yazmasın).
static STORE_LOCK: Mutex<()> = Mutex::new(());

/// Cihazda yanıtlanan uçların tek listesi (yöntem, yol).
pub const LOCAL_ROUTES: &[(&str, &str)] = &[
    ("GET", "/api/v1/vault/crypto-status"),
    ("GET", "/api/v1/vault/self-test"),
    ("POST", "/api/v1/vault/self-test"),
    ("GET", "/api/v1/desktop/status"),
    ("POST", "/api/v1/crdt/sync"),
    ("GET", "/api/v1/desktop/local-model"),
    ("POST", "/api/v1/desktop/local-model/download"),
    ("POST", "/api/v1/desktop/local-model/cancel"),
    ("POST", "/api/v1/desktop/local-model/remove"),
    ("POST", "/api/v1/desktop/local-model/ask"),
    ("GET", "/api/v1/desktop/station/status"),
    ("GET", "/api/v1/desktop/station/ports"),
    ("GET", "/api/v1/desktop/station/heard"),
    ("POST", "/api/v1/desktop/station/start"),
    ("POST", "/api/v1/desktop/station/stop"),
    ("POST", "/api/v1/desktop/station/recover"),
    ("POST", "/api/v1/desktop/station/register-payload"),
    ("GET", "/api/v1/desktop/autostart"),
    ("POST", "/api/v1/desktop/autostart"),
    ("POST", "/api/v1/desktop/bridge-window/open"),
    ("POST", "/api/v1/desktop/bridge-window/close"),
    ("POST", "/api/v1/desktop/bridge-window/telemetry"),
    ("GET", "/api/v1/desktop/bridge-window/state"),
    ("GET", "/api/v1/desktop/alerts/state"),
    ("GET", "/api/v1/desktop/alerts/schedule"),
    ("POST", "/api/v1/desktop/alerts/prefs"),
    ("POST", "/api/v1/desktop/certificates/mirror"),
    ("POST", "/api/v1/desktop/alerts/evaluate"),
    ("GET", "/api/v1/desktop/updater/status"),
    ("POST", "/api/v1/desktop/updater/check"),
    ("POST", "/api/v1/desktop/updater/prepare-install"),
];

#[derive(Debug, Clone, Deserialize)]
pub struct LocalApiRequest {
    pub method: String,
    pub path: String,
    /// JSON gövde (yalnız gövde isteyen uçlarda).
    #[serde(default)]
    pub body: Option<Value>,
}

/// Uçların ihtiyaç duyduğu uygulama bilgisi.
#[derive(Debug, Clone)]
pub struct LocalContext {
    pub app_version: String,
    /// Uygulamanın veri klasörü (şifreli depo ve anahtar tohumları burada).
    pub data_dir: PathBuf,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct LocalApiResponse {
    pub status: u16,
    pub body: Value,
}

/// Sorgu dizesini atıp yolu tablo biçimine getirir.
pub fn normalize_path(path: &str) -> &str {
    let no_query = path.split(['?', '#']).next().unwrap_or(path);
    if no_query.len() > 1 {
        no_query.trim_end_matches('/')
    } else {
        no_query
    }
}

pub fn is_local_route(method: &str, path: &str) -> bool {
    let p = normalize_path(path);
    LOCAL_ROUTES
        .iter()
        .any(|(m, r)| m.eq_ignore_ascii_case(method) && *r == p)
}

fn now_utc() -> String {
    chrono::Utc::now().to_rfc3339()
}

fn vault_self_test() -> LocalApiResponse {
    match run_live_pq_hybrid_self_test() {
        Ok(rep) => {
            let mut body = self_test_status_json(&rep, &now_utc());
            if let Value::Object(map) = &mut body {
                map.insert("answered_by".into(), json!("cihazda"));
            }
            LocalApiResponse { status: 200, body }
        }
        Err(e) => LocalApiResponse {
            status: 500,
            body: json!({ "ok": false, "error": e.to_string(), "answered_by": "cihazda" }),
        },
    }
}

fn bad_request(code: &str, detail: String) -> LocalApiResponse {
    LocalApiResponse {
        status: 400,
        body: json!({ "ok": false, "error": code, "detail": detail, "answered_by": "cihazda" }),
    }
}

fn crdt_sync(ctx: &LocalContext, body: Option<&Value>) -> LocalApiResponse {
    let Some(raw) = body else {
        return bad_request("CRDT_BODY_REQUIRED", String::new());
    };
    let parsed: CrdtSyncBody = match serde_json::from_value(raw.clone()) {
        Ok(b) => b,
        Err(e) => return bad_request("CRDT_BODY_INVALID", e.to_string()),
    };
    let _guard = STORE_LOCK.lock().unwrap_or_else(|p| p.into_inner());
    let result =
        LocalStore::open(&ctx.data_dir).and_then(|store| crdt_store::sync(&store, &parsed));
    match result {
        Ok(body) => LocalApiResponse { status: 200, body },
        // Birleştirilemeyen paket (bozuk Automerge baytı vb.) daemon gibi 422 döner.
        Err(e) => LocalApiResponse {
            status: 422,
            body: json!({ "ok": false, "error": e, "answered_by": "cihazda" }),
        },
    }
}

fn desktop_status(app_version: &str) -> LocalApiResponse {
    LocalApiResponse {
        status: 200,
        body: json!({
            "ok": true,
            "app": "caelus-desktop",
            "app_version": app_version,
            "os": std::env::consts::OS,
            "arch": std::env::consts::ARCH,
            "local_routes": LOCAL_ROUTES
                .iter()
                .map(|(m, p)| json!({ "method": m, "path": p }))
                .collect::<Vec<_>>(),
            "z3_backend": "z3-solver WASM (webview, çevrimdışı)",
            "local_model": "isteğe bağlı (GET /api/v1/desktop/local-model)",
            "timestamp_utc": now_utc(),
        }),
    }
}

/// Yerel uç varsa yanıtlar; yoksa `None` (istek canlı API'ye gider).
pub fn handle(req: &LocalApiRequest, ctx: &LocalContext) -> Option<LocalApiResponse> {
    handle_with_app(req, ctx, None)
}

/// Tauri `AppHandle` bağlamıyla yerel uçları yanıtlar (pencere, bildirim, otomatik başlatma).
pub fn handle_with_app(
    req: &LocalApiRequest,
    ctx: &LocalContext,
    app: Option<&tauri::AppHandle>,
) -> Option<LocalApiResponse> {
    if !is_local_route(&req.method, &req.path) {
        return None;
    }
    let updater_pubkey = app.and_then(|a| updater::extract_pubkey_from_config(a.config()));
    match (
        req.method.to_ascii_uppercase().as_str(),
        normalize_path(&req.path),
    ) {
        (_, "/api/v1/vault/crypto-status" | "/api/v1/vault/self-test") => Some(vault_self_test()),
        (_, "/api/v1/desktop/status") => Some(desktop_status(&ctx.app_version)),
        (_, "/api/v1/crdt/sync") => Some(crdt_sync(ctx, req.body.as_ref())),
        (_, "/api/v1/desktop/local-model") => Some(local_model::status(&ctx.data_dir)),
        (_, "/api/v1/desktop/local-model/download") => Some(local_model::start_download(
            &ctx.data_dir,
            &ctx.app_version,
            req.body.as_ref(),
        )),
        (_, "/api/v1/desktop/local-model/cancel") => Some(local_model::cancel_download()),
        (_, "/api/v1/desktop/local-model/remove") => Some(local_model::remove(&ctx.data_dir)),
        (_, "/api/v1/desktop/local-model/ask") => {
            Some(local_model::ask(&ctx.data_dir, req.body.as_ref()))
        }
        (_, "/api/v1/desktop/station/status") => Some(station::status(&ctx.data_dir)),
        (_, "/api/v1/desktop/station/ports") => Some(station::ports()),
        (_, "/api/v1/desktop/station/heard") => Some(station::heard(&ctx.data_dir)),
        (_, "/api/v1/desktop/station/start") => {
            Some(station::start(&ctx.data_dir, req.body.as_ref()))
        }
        (_, "/api/v1/desktop/station/stop") => Some(station::stop(&ctx.data_dir)),
        (_, "/api/v1/desktop/station/recover") => {
            Some(station::recover(&ctx.data_dir, req.body.as_ref()))
        }
        (_, "/api/v1/desktop/station/register-payload") => {
            Some(station::register_payload(&ctx.data_dir, req.body.as_ref()))
        }
        ("GET", "/api/v1/desktop/autostart") => Some(tray::autostart_status(&ctx.data_dir, app)),
        ("POST", "/api/v1/desktop/autostart") => {
            Some(tray::set_autostart(&ctx.data_dir, app, req.body.as_ref()))
        }
        (_, "/api/v1/desktop/bridge-window/open") => Some(bridge_window::open_bridge_window(
            &ctx.data_dir,
            app,
            req.body.as_ref(),
        )),
        (_, "/api/v1/desktop/bridge-window/close") => {
            Some(bridge_window::close_bridge_window(&ctx.data_dir, app))
        }
        (_, "/api/v1/desktop/bridge-window/telemetry") => {
            Some(bridge_window::push_telemetry(app, req.body.as_ref()))
        }
        (_, "/api/v1/desktop/bridge-window/state") => {
            Some(bridge_window::state(&ctx.data_dir, app))
        }
        (_, "/api/v1/desktop/alerts/state") => Some(alerts::state(&ctx.data_dir)),
        ("GET", "/api/v1/desktop/alerts/schedule") => Some(alerts::schedule(&ctx.data_dir)),
        (_, "/api/v1/desktop/alerts/prefs") => {
            Some(alerts::update_prefs(&ctx.data_dir, req.body.as_ref()))
        }
        (_, "/api/v1/desktop/certificates/mirror") => Some(alerts::mirror_certificates(
            &ctx.data_dir,
            req.body.as_ref(),
        )),
        (_, "/api/v1/desktop/alerts/evaluate") => {
            Some(alerts::evaluate(&ctx.data_dir, app, req.body.as_ref()))
        }
        (_, "/api/v1/desktop/updater/status") => Some(updater::status(
            &ctx.data_dir,
            &ctx.app_version,
            updater_pubkey.as_deref(),
        )),
        (_, "/api/v1/desktop/updater/check") => Some(updater::check_sync(
            &ctx.data_dir,
            &ctx.app_version,
            updater_pubkey.as_deref(),
            req.body.as_ref(),
        )),
        (_, "/api/v1/desktop/updater/prepare-install") => Some(updater::prepare_install(
            &ctx.data_dir,
            updater_pubkey.as_deref(),
        )),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::local_store::tests::temp_dir;

    fn ctx(version: &str) -> LocalContext {
        LocalContext {
            app_version: version.into(),
            data_dir: temp_dir("api"),
        }
    }

    #[test]
    fn unknown_routes_fall_through_to_live_api() {
        let req = LocalApiRequest {
            method: "GET".into(),
            path: "/api/v1/vessels/9811000".into(),
            body: None,
        };
        assert!(handle(&req, &ctx("0.0.0")).is_none());
    }

    #[test]
    fn method_must_match() {
        assert!(!is_local_route("DELETE", "/api/v1/vault/crypto-status"));
        assert!(is_local_route("get", "/api/v1/vault/crypto-status?x=1"));
        assert!(is_local_route("GET", "/api/v1/desktop/status/"));
    }

    #[test]
    fn vault_self_test_runs_real_pq_hybrid_on_device() {
        let req = LocalApiRequest {
            method: "GET".into(),
            path: "/api/v1/vault/crypto-status".into(),
            body: None,
        };
        let res = handle(&req, &ctx("0.0.0")).expect("local route");
        assert_eq!(res.status, 200);
        assert_eq!(res.body["self_test_passed"], json!(true));
        assert_eq!(res.body["ml_kem_768_fips203"], json!(true));
        assert_eq!(res.body["tamper_rejection_verified"], json!(true));
        assert_eq!(res.body["answered_by"], json!("cihazda"));
        assert_eq!(res.body["proof_sha256"].as_str().map(str::len), Some(64));
    }

    #[test]
    fn status_lists_every_local_route() {
        let req = LocalApiRequest {
            method: "GET".into(),
            path: "/api/v1/desktop/status".into(),
            body: None,
        };
        let res = handle(&req, &ctx("1.2.3")).expect("local route");
        assert_eq!(res.body["app_version"], json!("1.2.3"));
        assert_eq!(
            res.body["local_routes"].as_array().map(Vec::len),
            Some(LOCAL_ROUTES.len())
        );
    }

    #[test]
    fn crdt_sync_route_answers_like_the_daemon_and_rejects_bad_bodies() {
        let c = ctx("0.0.0");
        let ok = LocalApiRequest {
            method: "POST".into(),
            path: "/api/v1/crdt/sync".into(),
            body: Some(json!({
                "origin_pier_id": "ofis",
                "automerge_save_bytes": [],
                "entries_snapshot": [["M42_DECISION_NOTES", {
                    "recordKey": "karar:1", "payloadJson": "{\"onay\":true}",
                    "hlcMs": 7, "authorPierId": "ofis"
                }]]
            })),
        };
        let res = handle(&ok, &c).expect("local route");
        assert_eq!(res.status, 200);
        assert_eq!(res.body["updatedEntries"], json!(1));
        assert_eq!(res.body["crdtRootBlake3"].as_str().map(str::len), Some(64));
        assert_eq!(res.body["answered_by"], json!("cihazda"));

        let missing = LocalApiRequest {
            body: None,
            ..ok.clone()
        };
        assert_eq!(handle(&missing, &c).expect("route").status, 400);
        let wrong = LocalApiRequest {
            body: Some(json!({ "x": 1 })),
            ..ok.clone()
        };
        assert_eq!(handle(&wrong, &c).expect("route").status, 400);
        let broken = LocalApiRequest {
            body: Some(json!({
                "origin_pier_id": "x", "automerge_save_bytes": [1, 2, 3], "entries_snapshot": []
            })),
            ..ok
        };
        assert_eq!(handle(&broken, &c).expect("route").status, 422);
    }

    #[test]
    fn alerts_schedule_route_answers_on_device() {
        let c = ctx("25.0.0");
        let req = LocalApiRequest {
            method: "GET".into(),
            path: "/api/v1/desktop/alerts/schedule".into(),
            body: None,
        };
        let res = handle(&req, &c).expect("alerts schedule route");
        assert_eq!(res.status, 200);
        assert_eq!(res.body["ok"], json!(true));
        assert_eq!(res.body["platform"], json!(std::env::consts::OS));
        assert_eq!(res.body["scheduled_reminders"], json!([]));
        assert_eq!(res.body["answered_by"], json!("cihazda"));
    }
}
