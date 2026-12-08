//! SSRF-Protected Same-Origin Maritime Vessel Photo Proxy (`LIVE-02`).
//!
//! `GET /api/v1/fleet/photo-proxy?url={encoded_https_url}`
//!
//! Enforces:
//! - Only `https://` scheme on standard port 443.
//! - Strict allowlist of verified open/official ship photography CDNs (`upload.wikimedia.org`,
//!   `commons.wikimedia.org`, `photos.marinetraffic.com`, `static.vesselfinder.net`,
//!   `images.shipspotting.com`, `www.shipspotting.com`).
//! - Blocks literal IPs, userinfo `@`, `localhost`, private/loopback/metadata domains, and
//!   any redirect hop leaving the allowlist.
//! - Rejects non-raster (`image/*`, non-SVG) responses and payloads > 12 MiB.
//! - Emits `Cross-Origin-Resource-Policy: same-origin` for COEP/WebGL UV texture baking.

use crate::state::AppState;
use axum::extract::{Query, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use caelus_vault::verified_sha256;
use serde::Deserialize;
use serde_json::json;
use std::sync::Arc;
use std::time::Duration;

pub(crate) const ALLOWED_VESSEL_PHOTO_HOSTS: &[&str] = &[
    "upload.wikimedia.org",
    "commons.wikimedia.org",
    "photos.marinetraffic.com",
    "static.vesselfinder.net",
    "images.shipspotting.com",
    "www.shipspotting.com",
];

const MAX_PHOTO_BYTES: usize = 12 * 1024 * 1024;
const PHOTO_PROXY_UA: &str =
    "CAELUS-Maritime-PhotoProxy/6.5 (+https://caelusmaritime.dev; compliant-open-maritime-apis)";

#[derive(Debug, Default, Deserialize)]
pub(crate) struct PhotoProxyQuery {
    #[serde(default)]
    pub url: Option<String>,
}

pub(crate) fn validate_photo_proxy_target_url(
    raw_url: &str,
) -> Result<reqwest::Url, (StatusCode, &'static str)> {
    let trimmed = raw_url.trim();
    if trimmed.is_empty()
        || trimmed.len() > 2048
        || trimmed.contains(['\r', '\n', '\t', '\\'])
    {
        return Err((StatusCode::BAD_REQUEST, "SSRF_INVALID_URL"));
    }
    let parsed = reqwest::Url::parse(trimmed)
        .map_err(|_| (StatusCode::BAD_REQUEST, "SSRF_MALFORMED_URL"))?;
    if parsed.scheme() != "https" {
        return Err((StatusCode::FORBIDDEN, "SSRF_HTTPS_REQUIRED"));
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err((StatusCode::FORBIDDEN, "SSRF_USERINFO_FORBIDDEN"));
    }
    if let Some(port) = parsed.port() {
        if port != 443 {
            return Err((StatusCode::FORBIDDEN, "SSRF_PORT_FORBIDDEN"));
        }
    }
    let Some(host_raw) = parsed.host_str() else {
        return Err((StatusCode::FORBIDDEN, "SSRF_HOST_FORBIDDEN"));
    };
    let host = host_raw.trim_end_matches('.').to_ascii_lowercase();
    if host.is_empty()
        || host == "localhost"
        || host.ends_with(".localhost")
        || host.ends_with(".local")
        || host.ends_with(".internal")
        || host.contains(':')
        || host.bytes().all(|b| b.is_ascii_digit() || b == b'.')
    {
        return Err((StatusCode::FORBIDDEN, "SSRF_HOST_FORBIDDEN"));
    }
    if !ALLOWED_VESSEL_PHOTO_HOSTS.iter().any(|&allowed| allowed == host) {
        return Err((StatusCode::FORBIDDEN, "SSRF_HOST_NOT_ALLOWLISTED"));
    }
    Ok(parsed)
}

fn err_resp(status: StatusCode, code: &str) -> Response {
    (status, Json(json!({ "ok": false, "error": code }))).into_response()
}

pub(crate) async fn v65_fleet_photo_proxy_handler(
    State(state): State<Arc<AppState>>,
    Query(q): Query<PhotoProxyQuery>,
) -> Response {
    let raw = q.url.as_deref().unwrap_or("");
    let target = match validate_photo_proxy_target_url(raw) {
        Ok(u) => u,
        Err((status, code)) => return err_resp(status, code),
    };

    if state.wasm.is_airgap_strict() {
        return err_resp(
            StatusCode::SERVICE_UNAVAILABLE,
            "AIRGAP_STRICT_EXTERNAL_PHOTO_BLOCKED",
        );
    }

    let source_host = target
        .host_str()
        .unwrap_or("allowlisted")
        .to_ascii_lowercase();

    let redirect_policy = reqwest::redirect::Policy::custom(|attempt| {
        if attempt.previous().len() >= 4 {
            return attempt.error("SSRF_TOO_MANY_REDIRECTS");
        }
        let next_str = attempt.url().as_str();
        match validate_photo_proxy_target_url(next_str) {
            Ok(_) => attempt.follow(),
            Err((_, code)) => attempt.error(code),
        }
    });

    let Ok(client) = reqwest::Client::builder()
        .timeout(Duration::from_secs(8))
        .redirect(redirect_policy)
        .user_agent(PHOTO_PROXY_UA)
        .build()
    else {
        return err_resp(StatusCode::INTERNAL_SERVER_ERROR, "HTTP_CLIENT_INIT_FAILED");
    };

    let upstream = match client
        .get(target)
        .header(
            header::ACCEPT,
            "image/webp,image/jpeg,image/png,image/*;q=0.8",
        )
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => {
            let msg = e.to_string();
            if msg.contains("SSRF_") {
                return err_resp(StatusCode::FORBIDDEN, "SSRF_REDIRECT_HOST_NOT_ALLOWLISTED");
            }
            return (
                StatusCode::BAD_GATEWAY,
                Json(json!({
                    "ok": false,
                    "error": "PHOTO_PROXY_FETCH_FAILED",
                    "detail": msg,
                })),
            )
                .into_response();
        }
    };

    if !upstream.status().is_success() {
        return (
            StatusCode::BAD_GATEWAY,
            Json(json!({
                "ok": false,
                "error": "UPSTREAM_PHOTO_HTTP_ERROR",
                "upstream_status": upstream.status().as_u16(),
            })),
        )
            .into_response();
    }

    if validate_photo_proxy_target_url(upstream.url().as_str()).is_err() {
        return err_resp(StatusCode::FORBIDDEN, "SSRF_REDIRECT_HOST_NOT_ALLOWLISTED");
    }

    let ct_raw = upstream
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    let ct_clean = ct_raw.split(';').next().unwrap_or("").trim().to_string();
    if !ct_clean.starts_with("image/") || ct_clean.contains("svg") {
        return (
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            Json(json!({
                "ok": false,
                "error": "UPSTREAM_NOT_RASTER_IMAGE",
                "content_type": ct_raw,
            })),
        )
            .into_response();
    }

    let Ok(bytes) = upstream.bytes().await else {
        return err_resp(StatusCode::BAD_GATEWAY, "PHOTO_PROXY_BODY_READ_FAILED");
    };
    if bytes.len() < 64 || bytes.len() > MAX_PHOTO_BYTES {
        return (
            StatusCode::PAYLOAD_TOO_LARGE,
            Json(json!({
                "ok": false,
                "error": "PHOTO_SIZE_OUT_OF_BOUNDS",
                "bytes": bytes.len(),
            })),
        )
            .into_response();
    }

    let digest = verified_sha256(&bytes).map(hex::encode).unwrap_or_default();

    let mut headers = HeaderMap::new();
    if let Ok(v) = HeaderValue::from_str(&ct_clean) {
        headers.insert(header::CONTENT_TYPE, v);
    }
    if let Ok(v) = HeaderValue::from_str(&bytes.len().to_string()) {
        headers.insert(header::CONTENT_LENGTH, v);
    }
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=86400, s-maxage=86400"),
    );
    headers.insert(
        header::HeaderName::from_static("cross-origin-resource-policy"),
        HeaderValue::from_static("same-origin"),
    );
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    if let Ok(v) = HeaderValue::from_str(&digest) {
        headers.insert(
            header::HeaderName::from_static("x-caelus-photo-sha256"),
            v,
        );
    }
    if let Ok(v) = HeaderValue::from_str(&source_host) {
        headers.insert(
            header::HeaderName::from_static("x-caelus-photo-source"),
            v,
        );
    }

    (StatusCode::OK, headers, bytes).into_response()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn photo_proxy_ssrf_allowlist_blocks_private_ips_non_https_and_unlisted_hosts() {
        assert!(validate_photo_proxy_target_url(
            "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Ship.jpg/1280px-Ship.jpg"
        )
        .is_ok());
        assert!(validate_photo_proxy_target_url(
            "https://commons.wikimedia.org/wiki/Special:FilePath/Ship.jpg"
        )
        .is_ok());
        assert!(validate_photo_proxy_target_url(
            "http://upload.wikimedia.org/wikipedia/commons/a/ab/Ship.jpg"
        )
        .is_err());
        assert!(validate_photo_proxy_target_url("https://169.254.169.254/latest/meta-data/").is_err());
        assert!(validate_photo_proxy_target_url("https://127.0.0.1/ship.jpg").is_err());
        assert!(validate_photo_proxy_target_url("https://localhost/ship.jpg").is_err());
        assert!(validate_photo_proxy_target_url("https://evil.example.com/ship.jpg").is_err());
        assert!(validate_photo_proxy_target_url(
            "https://user:pass@upload.wikimedia.org/ship.jpg"
        )
        .is_err());
        assert!(validate_photo_proxy_target_url(
            "https://upload.wikimedia.org:8443/ship.jpg"
        )
        .is_err());
    }
}
