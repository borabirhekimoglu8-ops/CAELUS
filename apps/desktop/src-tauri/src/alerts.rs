//! Arka plan bildirimleri, çevrimdışı gemi sertifikası hatırlatmaları ve A1 benzetim koruması (`C2.4`).
//!
//! - Kullanıcı tarafından girilmiş gerçek gemi sertifikalarının aynası (`mirrored_certificates_v1`)
//!   cihazdaki şifreli depoda (`LocalStore`) saklanır; çevrimdışı modda bile 30 gün / 7 gün / süresi
//!   dolmuş sertifikalar deterministik olarak değerlendirilir. Hiçbir sertifika uydurulmaz.
//! - **A1 Benzetim Koruması:** Benzetim (`simulated`, `is_simulation`), şok senaryosu (`shock_scenario`)
//!   veya `sim*`/`demo*`/`scenario*` kaynaklı kayıtlar ASLA işletim sistemi bildirimi üretmez.
//! - Yinelenen bildirimleri önlemek için bildirilen kimlikler (`notified_alert_ids_v1`) şifreli depoda
//!   sınırlı küme olarak tutulur.

use crate::local_api::LocalApiResponse;
use crate::local_store::LocalStore;
use chrono::{Days, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::path::Path;

pub const MIRRORED_CERTIFICATES_KEY: &str = "mirrored_certificates_v1";
pub const NOTIFIED_ALERT_IDS_KEY: &str = "notified_alert_ids_v1";
pub const ALERTS_PREFS_KEY: &str = "alerts_prefs_v1";

const MAX_STORED_NOTIFIED_IDS: usize = 500;
const NO_EXPIRY_KINDS: &[&str] = &["itc", "iee", "afs"];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct MirroredCertificate {
    pub id: String,
    pub imo: String,
    pub kind: String,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default, alias = "customTitle")]
    pub custom_title: Option<String>,
    #[serde(default, alias = "expiresOn")]
    pub expires_on: Option<String>,
    #[serde(default, alias = "noExpiry")]
    pub no_expiry: bool,
}

impl MirroredCertificate {
    pub fn display_title(&self) -> String {
        self.title
            .as_deref()
            .or(self.custom_title.as_deref())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from)
            .unwrap_or_else(|| self.kind.to_ascii_uppercase())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AlertsPrefs {
    pub enabled: bool,
    #[serde(default)]
    pub last_poll_utc: Option<String>,
    #[serde(default)]
    pub last_cursor_utc: Option<String>,
    #[serde(default)]
    pub stay_on_in_tray: bool,
    #[serde(default)]
    pub expected_interval_ms: Option<u64>,
    #[serde(default)]
    pub last_measured_delay_ms: Option<i64>,
    #[serde(default)]
    pub last_poll_epoch_ms: Option<i64>,
}

impl Default for AlertsPrefs {
    fn default() -> Self {
        Self {
            enabled: true,
            last_poll_utc: None,
            last_cursor_utc: None,
            stay_on_in_tray: false,
            expected_interval_ms: None,
            last_measured_delay_ms: None,
            last_poll_epoch_ms: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CertificateReminder {
    pub dedup_id: String,
    pub certificate_id: String,
    pub imo: String,
    pub kind: String,
    pub title: String,
    pub expires_on: String,
    pub days_left: i64,
    pub bucket: String,
    pub severity: String,
}

/// Çevrimdışı zamanlanmış yerel sertifika bildirimi (`C4.3`: 30 gün önce, 7 gün önce ve bitiş günü `09:00:00Z`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ScheduledCertificateNotification {
    pub schedule_id: String,
    pub certificate_id: String,
    pub imo: String,
    pub kind: String,
    pub title: String,
    pub expires_on: String,
    pub offset_days: u64,
    pub bucket: String,
    pub severity: String,
    pub fire_date_ymd: String,
    pub fire_at_utc: String,
    pub notification_title: String,
    pub notification_body: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct IncomingAlert {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub severity: String,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub simulated: bool,
    #[serde(default, alias = "isSimulation")]
    pub is_simulation: bool,
    #[serde(default, alias = "shockScenario")]
    pub shock_scenario: Option<String>,
    #[serde(default, alias = "createdAtUtc")]
    pub created_at_utc: Option<String>,
    #[serde(default)]
    pub kind: Option<String>,
}

#[derive(Debug, Deserialize, Default)]
struct UpdatePrefsRequest {
    #[serde(default)]
    enabled: Option<bool>,
    #[serde(default)]
    stay_on_in_tray: Option<bool>,
    #[serde(default)]
    last_poll_utc: Option<String>,
    #[serde(default)]
    last_cursor_utc: Option<String>,
    #[serde(default)]
    expected_interval_ms: Option<u64>,
}

#[derive(Debug, Deserialize, Default)]
struct EvaluateAlertsRequest {
    #[serde(default)]
    alerts: Vec<IncomingAlert>,
    #[serde(default)]
    today_ymd: Option<String>,
    #[serde(default)]
    cursor_utc: Option<String>,
    #[serde(default)]
    expected_interval_ms: Option<u64>,
    #[serde(default)]
    now_epoch_ms: Option<i64>,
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

fn today_utc_ymd() -> String {
    Utc::now().format("%Y-%m-%d").to_string()
}

pub fn parse_ymd(ymd: &str) -> Option<NaiveDate> {
    let trimmed = ymd.trim();
    if trimmed.len() != 10 {
        return None;
    }
    NaiveDate::parse_from_str(trimmed, "%Y-%m-%d").ok()
}

/// A1 benzetim koruması: benzetim/senaryo/demo kökenli kayıtları kesin olarak tespit eder.
pub fn is_simulated_alert(alert: &IncomingAlert) -> bool {
    if alert.simulated || alert.is_simulation {
        return true;
    }
    if let Some(scenario) = alert.shock_scenario.as_deref().map(str::trim) {
        if !scenario.is_empty() && !scenario.eq_ignore_ascii_case("none") {
            return true;
        }
    }
    if let Some(source) = alert.source.as_deref().map(str::trim) {
        let lower = source.to_ascii_lowercase();
        if lower.starts_with("sim") || lower.starts_with("demo") || lower.starts_with("scenario") {
            return true;
        }
    }
    false
}

/// A1 benzetim koruması + önem eşiği: yalnız gerçek `high`/`critical` uyarılar (veya gerçek
/// sertifika hatırlatmaları) işletim sistemi bildirimi olarak gönderilebilir.
pub fn filter_alert_for_native_notification(alert: &IncomingAlert) -> bool {
    if is_simulated_alert(alert) {
        return false;
    }
    if alert.id.trim().is_empty() {
        return false;
    }
    if alert
        .kind
        .as_deref()
        .is_some_and(|k| k.eq_ignore_ascii_case("certificate_reminder"))
    {
        return true;
    }
    matches!(
        alert.severity.trim().to_ascii_lowercase().as_str(),
        "high" | "critical"
    )
}

/// Yalnız kullanıcının girdiği gerçek sertifikalar için süresi dolmuş (`<= 0 gün`), kritik
/// (`1..=7 gün`) ve uyarı (`8..=30 gün`) hatırlatmalarını üretir.
pub fn evaluate_certificate_reminders(
    certs: &[MirroredCertificate],
    today_ymd: &str,
    already_notified: &HashSet<String>,
) -> Vec<CertificateReminder> {
    let Some(today) = parse_ymd(today_ymd) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for cert in certs {
        if cert.id.trim().is_empty() || cert.no_expiry {
            continue;
        }
        if NO_EXPIRY_KINDS
            .iter()
            .any(|k| k.eq_ignore_ascii_case(cert.kind.trim()))
        {
            continue;
        }
        let Some(expires_raw) = cert.expires_on.as_deref().map(str::trim) else {
            continue;
        };
        let Some(expires_date) = parse_ymd(expires_raw) else {
            continue;
        };
        let days_left = (expires_date - today).num_days();
        let (bucket, severity) = if days_left <= 0 {
            ("expired", "critical")
        } else if days_left <= 7 {
            ("le_7d", "critical")
        } else if days_left <= 30 {
            ("le_30d", "high")
        } else {
            continue;
        };
        let dedup_id = format!("cert:{}:{}:{bucket}", cert.id.trim(), expires_raw);
        if already_notified.contains(&dedup_id) {
            continue;
        }
        out.push(CertificateReminder {
            dedup_id,
            certificate_id: cert.id.clone(),
            imo: cert.imo.clone(),
            kind: cert.kind.clone(),
            title: cert.display_title(),
            expires_on: expires_raw.to_string(),
            days_left,
            bucket: bucket.to_string(),
            severity: severity.to_string(),
        });
    }
    out.sort_by(|a, b| {
        a.days_left
            .cmp(&b.days_left)
            .then_with(|| a.certificate_id.cmp(&b.certificate_id))
    });
    out
}

/// Kullanıcının girdiği gerçek gemi sertifikaları için gelecekteki yerel bildirim takvimini
/// deterministik olarak üretir (`C4.3`):
/// - bitiş tarihinden 30 gün önce (`09:00:00Z`),
/// - bitiş tarihinden 7 gün önce (`09:00:00Z`),
/// - bitiş günü (`09:00:00Z`).
///
/// `no_expiry` sertifikaları (`itc`, `iee`, `afs` dahil) ve geçmiş tarihler (`fire_date < today`)
/// atlanır; hiçbir sertifika uydurulmaz.
pub fn build_scheduled_certificate_reminders(
    certs: &[MirroredCertificate],
    today: NaiveDate,
) -> Vec<ScheduledCertificateNotification> {
    const OFFSETS: &[(u64, &str, &str)] = &[
        (30, "30d_before", "high"),
        (7, "7d_before", "critical"),
        (0, "expiry_day", "critical"),
    ];

    let mut out = Vec::new();
    for cert in certs {
        if cert.id.trim().is_empty() || cert.no_expiry {
            continue;
        }
        if NO_EXPIRY_KINDS
            .iter()
            .any(|k| k.eq_ignore_ascii_case(cert.kind.trim()))
        {
            continue;
        }
        let Some(expires_raw) = cert.expires_on.as_deref().map(str::trim) else {
            continue;
        };
        let Some(expires_date) = parse_ymd(expires_raw) else {
            continue;
        };
        let title = cert.display_title();
        let notification_title = format!("CAELUS — Sertifika hatırlatması (IMO {})", cert.imo);

        for &(offset_days, bucket, severity) in OFFSETS {
            let Some(fire_date) = expires_date.checked_sub_days(Days::new(offset_days)) else {
                continue;
            };
            if fire_date < today {
                continue;
            }
            let fire_date_ymd = fire_date.format("%Y-%m-%d").to_string();
            let fire_at_utc = format!("{fire_date_ymd}T09:00:00Z");
            let notification_body = if offset_days == 0 {
                format!("{title} bugün sona eriyor ({expires_raw}).")
            } else {
                format!("{title} için {offset_days} gün kaldı (son tarih {expires_raw}).")
            };
            out.push(ScheduledCertificateNotification {
                schedule_id: format!("sched:{}:{expires_raw}:{bucket}", cert.id.trim()),
                certificate_id: cert.id.clone(),
                imo: cert.imo.clone(),
                kind: cert.kind.clone(),
                title: title.clone(),
                expires_on: expires_raw.to_string(),
                offset_days,
                bucket: bucket.to_string(),
                severity: severity.to_string(),
                fire_date_ymd,
                fire_at_utc,
                notification_title: notification_title.clone(),
                notification_body,
            });
        }
    }

    out.sort_by(|a, b| {
        a.fire_date_ymd
            .cmp(&b.fire_date_ymd)
            .then_with(|| a.certificate_id.cmp(&b.certificate_id))
            .then_with(|| b.offset_days.cmp(&a.offset_days))
    });
    out
}

/// İki periyodik denetim arasındaki gerçek gecikme sapmasını (`ms`) hesaplar (`C4.3`):
/// `measured_delay_ms = (now_epoch_ms - prev_poll_epoch_ms) - expected_interval_ms`.
/// Önceki yoklama veya beklenen aralık yoksa ya da sistem saati geriye gittiyse `None` döner.
pub fn compute_periodic_delay_ms(
    prev_poll_epoch_ms: Option<i64>,
    now_epoch_ms: i64,
    expected_interval_ms: Option<u64>,
) -> Option<i64> {
    let prev = prev_poll_epoch_ms?;
    let expected = expected_interval_ms.filter(|&v| v > 0)?;
    let expected_i64 = i64::try_from(expected).ok()?;
    let actual_elapsed_ms = now_epoch_ms.checked_sub(prev)?;
    if actual_elapsed_ms < 0 {
        return None;
    }
    actual_elapsed_ms.checked_sub(expected_i64)
}

pub fn load_prefs(store: &LocalStore) -> AlertsPrefs {
    store
        .get(ALERTS_PREFS_KEY)
        .ok()
        .flatten()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

pub fn save_prefs(store: &LocalStore, prefs: &AlertsPrefs) -> Result<(), String> {
    let bytes = serde_json::to_vec(prefs).map_err(|e| format!("ALERTS_PREFS_ENCODE:{e}"))?;
    store.put(ALERTS_PREFS_KEY, &bytes)
}

pub fn load_mirrored_certificates(store: &LocalStore) -> Vec<MirroredCertificate> {
    store
        .get(MIRRORED_CERTIFICATES_KEY)
        .ok()
        .flatten()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

pub fn save_mirrored_certificates(
    store: &LocalStore,
    certs: &[MirroredCertificate],
) -> Result<(), String> {
    let bytes = serde_json::to_vec(certs).map_err(|e| format!("CERT_MIRROR_ENCODE:{e}"))?;
    store.put(MIRRORED_CERTIFICATES_KEY, &bytes)
}

pub fn load_notified_ids(store: &LocalStore) -> Vec<String> {
    store
        .get(NOTIFIED_ALERT_IDS_KEY)
        .ok()
        .flatten()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

pub fn save_notified_ids(store: &LocalStore, ids: &[String]) -> Result<(), String> {
    let slice = if ids.len() > MAX_STORED_NOTIFIED_IDS {
        &ids[ids.len() - MAX_STORED_NOTIFIED_IDS..]
    } else {
        ids
    };
    let bytes = serde_json::to_vec(slice).map_err(|e| format!("NOTIFIED_IDS_ENCODE:{e}"))?;
    store.put(NOTIFIED_ALERT_IDS_KEY, &bytes)
}

/// Ana pencere kapatılırken arka plan uyarıları için sistem tepsisinde kalma tercihi açık mı?
pub fn stay_on_in_tray_enabled(data_dir: &Path) -> bool {
    LocalStore::open(data_dir)
        .map(|store| load_prefs(&store).stay_on_in_tray)
        .unwrap_or(false)
}

fn dispatch_os_notification(app: Option<&tauri::AppHandle>, title: &str, body: &str) -> bool {
    let Some(handle) = app else {
        return false;
    };
    use tauri_plugin_notification::NotificationExt;
    match handle
        .notification()
        .builder()
        .title(title)
        .body(body)
        .show()
    {
        Ok(()) => true,
        Err(e) => {
            eprintln!("CAELUS işletim sistemi bildirimi gönderilemedi: {e}");
            false
        }
    }
}

fn format_certificate_notification(rem: &CertificateReminder) -> (String, String) {
    let title = format!("CAELUS — Sertifika uyarısı (IMO {})", rem.imo);
    let body = if rem.days_left <= 0 {
        format!("{} süresi doldu ({}).", rem.title, rem.expires_on)
    } else {
        format!(
            "{} için {} gün kaldı (son tarih {}).",
            rem.title, rem.days_left, rem.expires_on
        )
    };
    (title, body)
}

/// `GET /api/v1/desktop/alerts/state`
pub fn state(data_dir: &Path) -> LocalApiResponse {
    let store = match LocalStore::open(data_dir) {
        Ok(s) => s,
        Err(e) => return err_response(500, "LOCAL_STORE_OPEN_FAILED", e),
    };
    let prefs = load_prefs(&store);
    let certs = load_mirrored_certificates(&store);
    let notified = load_notified_ids(&store);
    let empty_seen = HashSet::new();
    let today_date = Utc::now().date_naive();
    let today_ymd = today_date.format("%Y-%m-%d").to_string();
    let upcoming_reminders = evaluate_certificate_reminders(&certs, &today_ymd, &empty_seen);
    let scheduled_reminders = build_scheduled_certificate_reminders(&certs, today_date);

    respond(
        200,
        json!({
            "ok": true,
            "platform": std::env::consts::OS,
            "prefs": prefs,
            "mirrored_certificate_count": certs.len(),
            "upcoming_reminders": upcoming_reminders,
            "scheduled_certificate_reminders": scheduled_reminders,
            "measured_delay_ms": prefs.last_measured_delay_ms,
            "last_measured_delay_ms": prefs.last_measured_delay_ms,
            "expected_interval_ms": prefs.expected_interval_ms,
            "notified_count": notified.len(),
            "a1_simulation_guard": true,
        }),
    )
}

/// `GET /api/v1/desktop/alerts/schedule` (`C4.3`)
pub fn schedule(data_dir: &Path) -> LocalApiResponse {
    let store = match LocalStore::open(data_dir) {
        Ok(s) => s,
        Err(e) => return err_response(500, "LOCAL_STORE_OPEN_FAILED", e),
    };
    let prefs = load_prefs(&store);
    let certs = load_mirrored_certificates(&store);
    let today_date = Utc::now().date_naive();
    let scheduled_reminders = build_scheduled_certificate_reminders(&certs, today_date);

    respond(
        200,
        json!({
            "ok": true,
            "platform": std::env::consts::OS,
            "scheduled_reminders": scheduled_reminders,
            "last_measured_delay_ms": prefs.last_measured_delay_ms,
            "expected_interval_ms": prefs.expected_interval_ms,
            "last_poll_epoch_ms": prefs.last_poll_epoch_ms,
            "mirrored_certificate_count": certs.len(),
        }),
    )
}

/// `POST /api/v1/desktop/alerts/prefs`
pub fn update_prefs(data_dir: &Path, body: Option<&Value>) -> LocalApiResponse {
    let Some(raw) = body else {
        return err_response(400, "ALERTS_PREFS_BODY_REQUIRED", "JSON gövde gerekli");
    };
    let parsed: UpdatePrefsRequest = match serde_json::from_value(raw.clone()) {
        Ok(v) => v,
        Err(e) => return err_response(400, "ALERTS_PREFS_INVALID", e.to_string()),
    };
    let store = match LocalStore::open(data_dir) {
        Ok(s) => s,
        Err(e) => return err_response(500, "LOCAL_STORE_OPEN_FAILED", e),
    };
    let mut prefs = load_prefs(&store);
    if let Some(enabled) = parsed.enabled {
        prefs.enabled = enabled;
    }
    if let Some(stay) = parsed.stay_on_in_tray {
        prefs.stay_on_in_tray = stay;
    }
    if let Some(poll) = parsed.last_poll_utc {
        prefs.last_poll_utc = Some(poll);
    }
    if let Some(cursor) = parsed.last_cursor_utc {
        prefs.last_cursor_utc = Some(cursor);
    }
    if let Some(interval_ms) = parsed.expected_interval_ms.filter(|&v| v > 0) {
        prefs.expected_interval_ms = Some(interval_ms);
    }
    if let Err(e) = save_prefs(&store, &prefs) {
        return err_response(500, "ALERTS_PREFS_SAVE_FAILED", e);
    }
    respond(
        200,
        json!({
            "ok": true,
            "prefs": prefs,
            "a1_simulation_guard": true,
        }),
    )
}

/// `POST /api/v1/desktop/certificates/mirror`
pub fn mirror_certificates(data_dir: &Path, body: Option<&Value>) -> LocalApiResponse {
    let Some(raw) = body else {
        return err_response(
            400,
            "CERT_MIRROR_BODY_REQUIRED",
            "Sertifika listesi gerekli",
        );
    };
    let array_val = if raw.is_array() {
        raw.clone()
    } else if let Some(inner) = raw.get("certificates") {
        inner.clone()
    } else {
        return err_response(
            400,
            "CERT_MIRROR_INVALID",
            "Dizi veya { certificates: [...] } bekleniyor",
        );
    };
    let certs: Vec<MirroredCertificate> = match serde_json::from_value(array_val) {
        Ok(list) => list,
        Err(e) => return err_response(400, "CERT_MIRROR_INVALID", e.to_string()),
    };
    let sanitized: Vec<MirroredCertificate> = certs
        .into_iter()
        .filter(|c| {
            !c.id.trim().is_empty() && !c.imo.trim().is_empty() && !c.kind.trim().is_empty()
        })
        .collect();

    let store = match LocalStore::open(data_dir) {
        Ok(s) => s,
        Err(e) => return err_response(500, "LOCAL_STORE_OPEN_FAILED", e),
    };
    if let Err(e) = save_mirrored_certificates(&store, &sanitized) {
        return err_response(500, "CERT_MIRROR_SAVE_FAILED", e);
    }
    let empty_seen = HashSet::new();
    let upcoming_reminders =
        evaluate_certificate_reminders(&sanitized, &today_utc_ymd(), &empty_seen);

    respond(
        200,
        json!({
            "ok": true,
            "count": sanitized.len(),
            "upcoming_reminders": upcoming_reminders,
        }),
    )
}

/// `POST /api/v1/desktop/alerts/evaluate`
pub fn evaluate(
    data_dir: &Path,
    app: Option<&tauri::AppHandle>,
    body: Option<&Value>,
) -> LocalApiResponse {
    let parsed: EvaluateAlertsRequest = match body {
        None | Some(Value::Null) => EvaluateAlertsRequest::default(),
        Some(v) if v.is_object() => match serde_json::from_value(v.clone()) {
            Ok(req) => req,
            Err(e) => return err_response(400, "ALERTS_EVAL_INVALID", e.to_string()),
        },
        Some(_) => return err_response(400, "ALERTS_EVAL_INVALID", "JSON nesnesi bekleniyor"),
    };

    let store = match LocalStore::open(data_dir) {
        Ok(s) => s,
        Err(e) => return err_response(500, "LOCAL_STORE_OPEN_FAILED", e),
    };
    let mut prefs = load_prefs(&store);
    let certs = load_mirrored_certificates(&store);
    let mut notified_vec = load_notified_ids(&store);
    let mut notified_set: HashSet<String> = notified_vec.iter().cloned().collect();

    let today = parsed
        .today_ymd
        .as_deref()
        .filter(|s| parse_ymd(s).is_some())
        .map(String::from)
        .unwrap_or_else(today_utc_ymd);

    let mut dispatched: Vec<Value> = Vec::new();
    let mut suppressed_simulated: usize = 0;
    let mut suppressed_duplicate: usize = 0;

    for alert in &parsed.alerts {
        if is_simulated_alert(alert) {
            suppressed_simulated += 1;
            continue;
        }
        if !filter_alert_for_native_notification(alert) {
            continue;
        }
        let id = alert.id.trim().to_string();
        if notified_set.contains(&id) {
            suppressed_duplicate += 1;
            continue;
        }
        let title = if alert.title.trim().is_empty() {
            "CAELUS — Operasyon uyarısı".to_string()
        } else {
            alert.title.trim().to_string()
        };
        let os_sent = if prefs.enabled {
            dispatch_os_notification(app, &title, alert.body.trim())
        } else {
            false
        };
        notified_set.insert(id.clone());
        notified_vec.push(id.clone());
        dispatched.push(json!({
            "id": id,
            "kind": alert.kind.as_deref().unwrap_or("live_alert"),
            "severity": alert.severity,
            "title": title,
            "os_notified": os_sent,
        }));
    }

    let cert_reminders = evaluate_certificate_reminders(&certs, &today, &notified_set);
    for rem in &cert_reminders {
        let (title, msg) = format_certificate_notification(rem);
        let os_sent = if prefs.enabled {
            dispatch_os_notification(app, &title, &msg)
        } else {
            false
        };
        notified_set.insert(rem.dedup_id.clone());
        notified_vec.push(rem.dedup_id.clone());
        dispatched.push(json!({
            "id": rem.dedup_id,
            "kind": "certificate_reminder",
            "severity": rem.severity,
            "title": title,
            "imo": rem.imo,
            "days_left": rem.days_left,
            "bucket": rem.bucket,
            "os_notified": os_sent,
        }));
    }

    let now = Utc::now();
    let now_epoch_ms = parsed
        .now_epoch_ms
        .unwrap_or_else(|| now.timestamp_millis());
    if let Some(interval_ms) = parsed.expected_interval_ms.filter(|&v| v > 0) {
        prefs.expected_interval_ms = Some(interval_ms);
    }
    let measured_delay_ms = compute_periodic_delay_ms(
        prefs.last_poll_epoch_ms,
        now_epoch_ms,
        prefs.expected_interval_ms,
    );
    if measured_delay_ms.is_some() {
        prefs.last_measured_delay_ms = measured_delay_ms;
    }
    prefs.last_poll_epoch_ms = Some(now_epoch_ms);
    prefs.last_poll_utc = Some(now.to_rfc3339());
    if let Some(cursor) = parsed
        .cursor_utc
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        prefs.last_cursor_utc = Some(cursor.to_string());
    }
    let _ = save_notified_ids(&store, &notified_vec);
    let _ = save_prefs(&store, &prefs);

    let today_date = parse_ymd(&today).unwrap_or_else(|| now.date_naive());
    let scheduled_reminders = build_scheduled_certificate_reminders(&certs, today_date);

    respond(
        200,
        json!({
            "ok": true,
            "dispatched": dispatched,
            "suppressed_simulated": suppressed_simulated,
            "suppressed_duplicate": suppressed_duplicate,
            "certificate_reminders": cert_reminders,
            "scheduled_certificate_reminders": scheduled_reminders,
            "measured_delay_ms": measured_delay_ms,
            "last_measured_delay_ms": prefs.last_measured_delay_ms,
            "expected_interval_ms": prefs.expected_interval_ms,
            "last_poll_epoch_ms": prefs.last_poll_epoch_ms,
            "a1_simulation_guard": true,
        }),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::local_store::tests::temp_dir;

    #[test]
    fn a1_simulation_guard_blocks_all_simulated_and_shock_scenario_alerts() {
        let sim_flag = IncomingAlert {
            id: "a1".into(),
            title: "Meltem".into(),
            severity: "critical".into(),
            simulated: true,
            ..Default::default()
        };
        assert!(!filter_alert_for_native_notification(&sim_flag));

        let is_sim = IncomingAlert {
            id: "a2".into(),
            title: "Test".into(),
            severity: "high".into(),
            is_simulation: true,
            ..Default::default()
        };
        assert!(!filter_alert_for_native_notification(&is_sim));

        let shock = IncomingAlert {
            id: "a3".into(),
            title: "Strait closure".into(),
            severity: "critical".into(),
            shock_scenario: Some("meltem_surge".into()),
            ..Default::default()
        };
        assert!(!filter_alert_for_native_notification(&shock));

        for src in ["sim_engine", "demo_feed", "scenario_runner"] {
            let from_sim = IncomingAlert {
                id: "a4".into(),
                title: "Sim".into(),
                severity: "critical".into(),
                source: Some(src.into()),
                ..Default::default()
            };
            assert!(
                !filter_alert_for_native_notification(&from_sim),
                "source {src} must be blocked by A1 guard"
            );
        }

        // Low severity live alert is filtered out; high/critical live alert passes.
        let low = IncomingAlert {
            id: "a5".into(),
            title: "Info".into(),
            severity: "low".into(),
            source: Some("live_weather".into()),
            ..Default::default()
        };
        assert!(!filter_alert_for_native_notification(&low));

        let live_high = IncomingAlert {
            id: "a6".into(),
            title: "Fırtına uyarısı".into(),
            severity: "high".into(),
            source: Some("live_weather".into()),
            ..Default::default()
        };
        assert!(filter_alert_for_native_notification(&live_high));
    }

    #[test]
    fn offline_certificate_reminders_evaluate_buckets_and_skip_no_expiry_and_duplicates() {
        let certs = vec![
            MirroredCertificate {
                id: "c-expired".into(),
                imo: "9811000".into(),
                kind: "smc".into(),
                title: Some("SMC".into()),
                custom_title: None,
                expires_on: Some("2026-12-20".into()),
                no_expiry: false,
            },
            MirroredCertificate {
                id: "c-7d".into(),
                imo: "9811000".into(),
                kind: "issc".into(),
                title: Some("ISSC".into()),
                custom_title: None,
                expires_on: Some("2026-12-30".into()),
                no_expiry: false,
            },
            MirroredCertificate {
                id: "c-30d".into(),
                imo: "9811000".into(),
                kind: "iopp".into(),
                title: Some("IOPP".into()),
                custom_title: None,
                expires_on: Some("2027-01-15".into()),
                no_expiry: false,
            },
            MirroredCertificate {
                id: "c-far".into(),
                imo: "9811000".into(),
                kind: "mlc".into(),
                title: Some("MLC".into()),
                custom_title: None,
                expires_on: Some("2027-06-01".into()),
                no_expiry: false,
            },
            MirroredCertificate {
                id: "c-itc".into(),
                imo: "9811000".into(),
                kind: "itc".into(),
                title: Some("ITC 1969".into()),
                custom_title: None,
                expires_on: Some("2026-12-26".into()),
                no_expiry: false,
            },
            MirroredCertificate {
                id: "c-no-date".into(),
                imo: "9811000".into(),
                kind: "load-line".into(),
                title: None,
                custom_title: None,
                expires_on: None,
                no_expiry: false,
            },
        ];

        let mut seen = HashSet::new();
        let reminders = evaluate_certificate_reminders(&certs, "2026-12-25", &seen);
        assert_eq!(reminders.len(), 3);
        assert_eq!(reminders[0].certificate_id, "c-expired");
        assert_eq!(reminders[0].bucket, "expired");
        assert_eq!(reminders[0].days_left, -5);
        assert_eq!(reminders[1].certificate_id, "c-7d");
        assert_eq!(reminders[1].bucket, "le_7d");
        assert_eq!(reminders[1].days_left, 5);
        assert_eq!(reminders[2].certificate_id, "c-30d");
        assert_eq!(reminders[2].bucket, "le_30d");
        assert_eq!(reminders[2].days_left, 21);

        // Once recorded in `already_notified`, duplicate reminders are suppressed.
        for r in &reminders {
            seen.insert(r.dedup_id.clone());
        }
        assert!(evaluate_certificate_reminders(&certs, "2026-12-25", &seen).is_empty());
    }

    #[test]
    fn mirror_and_evaluate_persist_encrypted_and_deduplicate_across_calls() {
        let dir = temp_dir("alerts");
        let mirrored = mirror_certificates(
            &dir,
            Some(&json!({
                "certificates": [
                    {
                        "id": "cert-1",
                        "imo": "9357597",
                        "kind": "smc",
                        "customTitle": "Emniyet Yönetim Belgesi",
                        "expiresOn": "2026-12-28"
                    }
                ]
            })),
        );
        assert_eq!(mirrored.status, 200);
        assert_eq!(mirrored.body["count"], json!(1));

        let eval1 = evaluate(
            &dir,
            None,
            Some(&json!({
                "today_ymd": "2026-12-25",
                "alerts": [
                    {
                        "id": "sim-1",
                        "title": "Meltem sim",
                        "severity": "critical",
                        "shock_scenario": "meltem_surge"
                    },
                    {
                        "id": "live-1",
                        "title": "Yüksek dalga",
                        "body": "Pire çıkışı 4.1 m",
                        "severity": "high",
                        "source": "live_weather"
                    }
                ]
            })),
        );
        assert_eq!(eval1.status, 200);
        assert_eq!(eval1.body["suppressed_simulated"], json!(1));
        assert_eq!(eval1.body["suppressed_duplicate"], json!(0));
        assert_eq!(eval1.body["dispatched"].as_array().map(Vec::len), Some(2));
        assert_eq!(
            eval1.body["certificate_reminders"].as_array().map(Vec::len),
            Some(1)
        );

        // Second evaluation with the exact same live alert and cert must suppress duplicates.
        let eval2 = evaluate(
            &dir,
            None,
            Some(&json!({
                "today_ymd": "2026-12-25",
                "alerts": [
                    {
                        "id": "live-1",
                        "title": "Yüksek dalga",
                        "severity": "high",
                        "source": "live_weather"
                    }
                ]
            })),
        );
        assert_eq!(eval2.status, 200);
        assert_eq!(eval2.body["suppressed_duplicate"], json!(1));
        assert_eq!(eval2.body["dispatched"].as_array().map(Vec::len), Some(0));
        assert_eq!(
            eval2.body["certificate_reminders"].as_array().map(Vec::len),
            Some(0)
        );

        let pref_res = update_prefs(&dir, Some(&json!({ "stay_on_in_tray": true })));
        assert_eq!(pref_res.status, 200);
        assert!(stay_on_in_tray_enabled(&dir));
    }

    #[test]
    fn scheduled_certificate_reminders_cover_30d_7d_0d_at_0900z_and_skip_no_expiry_and_past() {
        let today = NaiveDate::from_ymd_opt(2026, 12, 25).expect("valid today");

        // Empty list produces zero reminders (zero invented certificates).
        assert!(build_scheduled_certificate_reminders(&[], today).is_empty());

        let certs = vec![
            // Future > 30 days: all three schedule points (30d, 7d, 0d) are upcoming.
            MirroredCertificate {
                id: "c-future".into(),
                imo: "9811000".into(),
                kind: "smc".into(),
                title: Some("Emniyet Yönetim Belgesi".into()),
                custom_title: None,
                expires_on: Some("2027-02-10".into()),
                no_expiry: false,
            },
            // 16 days left: 30d mark (2026-12-11) is past & skipped; 7d (2027-01-03) and 0d (2027-01-10) kept.
            MirroredCertificate {
                id: "c-mid".into(),
                imo: "9357597".into(),
                kind: "issc".into(),
                title: Some("ISSC".into()),
                custom_title: None,
                expires_on: Some("2027-01-10".into()),
                no_expiry: false,
            },
            // Expires today: only 0d mark (2026-12-25T09:00:00Z) kept.
            MirroredCertificate {
                id: "c-today".into(),
                imo: "9357597".into(),
                kind: "iopp".into(),
                title: Some("IOPP".into()),
                custom_title: None,
                expires_on: Some("2026-12-25".into()),
                no_expiry: false,
            },
            // Already expired in the past: all three marks skipped.
            MirroredCertificate {
                id: "c-past".into(),
                imo: "9811000".into(),
                kind: "mlc".into(),
                title: Some("MLC".into()),
                custom_title: None,
                expires_on: Some("2026-12-20".into()),
                no_expiry: false,
            },
            // Explicit no_expiry flag: skipped even with a future date.
            MirroredCertificate {
                id: "c-no-exp-flag".into(),
                imo: "9811000".into(),
                kind: "class".into(),
                title: Some("Süresiz".into()),
                custom_title: None,
                expires_on: Some("2027-03-01".into()),
                no_expiry: true,
            },
            // Built-in no-expiry statutory kind (itc / iee / afs): skipped.
            MirroredCertificate {
                id: "c-itc".into(),
                imo: "9811000".into(),
                kind: "itc".into(),
                title: Some("ITC 1969".into()),
                custom_title: None,
                expires_on: Some("2027-03-01".into()),
                no_expiry: false,
            },
        ];

        let scheduled = build_scheduled_certificate_reminders(&certs, today);
        let summary: Vec<(&str, u64, &str, &str)> = scheduled
            .iter()
            .map(|s| {
                (
                    s.certificate_id.as_str(),
                    s.offset_days,
                    s.bucket.as_str(),
                    s.fire_at_utc.as_str(),
                )
            })
            .collect();

        assert_eq!(
            summary,
            vec![
                ("c-today", 0, "expiry_day", "2026-12-25T09:00:00Z"),
                ("c-mid", 7, "7d_before", "2027-01-03T09:00:00Z"),
                ("c-mid", 0, "expiry_day", "2027-01-10T09:00:00Z"),
                ("c-future", 30, "30d_before", "2027-01-11T09:00:00Z"),
                ("c-future", 7, "7d_before", "2027-02-03T09:00:00Z"),
                ("c-future", 0, "expiry_day", "2027-02-10T09:00:00Z"),
            ]
        );
        assert!(scheduled
            .iter()
            .all(|s| s.fire_at_utc.ends_with("T09:00:00Z")));
    }

    #[test]
    fn periodic_alert_delay_measurement_and_schedule_route_report_real_drift() {
        // Pure helper edge cases.
        assert_eq!(
            compute_periodic_delay_ms(None, 1_000_000, Some(900_000)),
            None
        );
        assert_eq!(
            compute_periodic_delay_ms(Some(1_000_000), 1_900_000, None),
            None
        );
        assert_eq!(
            compute_periodic_delay_ms(Some(1_000_000), 1_900_000, Some(0)),
            None
        );
        // Backward clock jump returns None rather than fabricated negative drift.
        assert_eq!(
            compute_periodic_delay_ms(Some(2_000_000), 1_900_000, Some(900_000)),
            None
        );
        // Positive Doze delay (+150_000 ms) and slightly early wakeup (-10_000 ms).
        assert_eq!(
            compute_periodic_delay_ms(Some(1_000_000), 2_050_000, Some(900_000)),
            Some(150_000)
        );
        assert_eq!(
            compute_periodic_delay_ms(Some(2_050_000), 2_940_000, Some(900_000)),
            Some(-10_000)
        );

        let dir = temp_dir("alerts-delay");
        let mirrored = mirror_certificates(
            &dir,
            Some(&json!({
                "certificates": [
                    {
                        "id": "cert-sched-1",
                        "imo": "9811000",
                        "kind": "smc",
                        "title": "SMC",
                        "expiresOn": "2030-06-15"
                    }
                ]
            })),
        );
        assert_eq!(mirrored.status, 200);

        // First poll establishes baseline timestamp without fabricating a delay.
        let poll1 = evaluate(
            &dir,
            None,
            Some(&json!({
                "today_ymd": "2026-12-25",
                "expected_interval_ms": 900_000,
                "now_epoch_ms": 1_798_240_000_000i64,
                "alerts": []
            })),
        );
        assert_eq!(poll1.status, 200);
        assert_eq!(poll1.body["measured_delay_ms"], Value::Null);
        assert_eq!(poll1.body["last_measured_delay_ms"], Value::Null);
        assert_eq!(poll1.body["expected_interval_ms"], json!(900_000));
        assert_eq!(
            poll1.body["scheduled_certificate_reminders"]
                .as_array()
                .map(Vec::len),
            Some(3)
        );

        // Second poll arrives 150 seconds late (e.g., Android Doze): +150_000 ms drift.
        let poll2 = evaluate(
            &dir,
            None,
            Some(&json!({
                "today_ymd": "2026-12-25",
                "expected_interval_ms": 900_000,
                "now_epoch_ms": 1_798_241_050_000i64,
                "alerts": []
            })),
        );
        assert_eq!(poll2.status, 200);
        assert_eq!(poll2.body["measured_delay_ms"], json!(150_000));
        assert_eq!(poll2.body["last_measured_delay_ms"], json!(150_000));

        // Both /state and /schedule expose the persisted real drift and scheduled reminders.
        let st = state(&dir);
        assert_eq!(st.status, 200);
        assert_eq!(st.body["last_measured_delay_ms"], json!(150_000));
        assert_eq!(st.body["expected_interval_ms"], json!(900_000));
        assert_eq!(
            st.body["scheduled_certificate_reminders"]
                .as_array()
                .map(Vec::len),
            Some(3)
        );

        let sched = schedule(&dir);
        assert_eq!(sched.status, 200);
        assert_eq!(sched.body["ok"], json!(true));
        assert_eq!(sched.body["platform"], json!(std::env::consts::OS));
        assert_eq!(sched.body["last_measured_delay_ms"], json!(150_000));
        assert_eq!(sched.body["expected_interval_ms"], json!(900_000));
        assert_eq!(sched.body["answered_by"], json!("cihazda"));
        assert_eq!(
            sched.body["scheduled_reminders"].as_array().map(Vec::len),
            Some(3)
        );
    }
}
