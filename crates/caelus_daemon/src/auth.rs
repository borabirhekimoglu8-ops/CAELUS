//! Constant-Time Session Bearer Token & WebSocket/SSE Authentication Middleware (`127.0.0.1:8787`).

use crate::state::AppState;
use axum::{
    extract::{Request, State},
    http::{header, HeaderValue, Method, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
    Json,
};
use secrecy::ExposeSecret;
use serde_json::json;
use std::sync::Arc;

pub(crate) fn constant_time_str_eq(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    if ab.len() != bb.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in ab.iter().zip(bb.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub(crate) fn extract_bearer_or_ws_token(req: &Request) -> Option<String> {
    if let Some(auth_hdr) = req
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
    {
        if let Some(tok) = auth_hdr
            .strip_prefix("Bearer ")
            .or_else(|| auth_hdr.strip_prefix("bearer "))
        {
            let trimmed = tok.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    // Browser WebSocket (`new WebSocket(url)`) cannot attach custom headers; allow `?token=` ONLY on `/api/stream` & `/api/sse`
    let path = req.uri().path();
    if (path == "/api/stream" || path == "/api/sse") && req.method() == Method::GET {
        if let Some(query) = req.uri().query() {
            for pair in query.split('&') {
                if let Some(val) = pair.strip_prefix("token=") {
                    if !val.trim().is_empty() {
                        return Some(val.trim().to_string());
                    }
                }
            }
        }
    }
    None
}

pub(crate) async fn bearer_auth_middleware(
    State(state): State<Arc<AppState>>,
    req: Request,
    next: Next,
) -> Response {
    if req.method() == Method::OPTIONS
        || (req.method() == Method::GET && req.uri().path() == "/api/health")
    {
        return next.run(req).await;
    }
    let expected = state.session_token.expose_secret();
    let authorized = extract_bearer_or_ws_token(&req)
        .is_some_and(|provided| constant_time_str_eq(&provided, expected));
    if !authorized {
        let mut resp = (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "UNAUTHORIZED_BEARER_TOKEN_REQUIRED" })),
        )
            .into_response();
        resp.headers_mut().insert(
            header::WWW_AUTHENTICATE,
            HeaderValue::from_static("Bearer realm=\"caelus-local-daemon\""),
        );
        return resp;
    }
    next.run(req).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;

    #[test]
    fn constant_time_comparison_rejects_mismatched_lengths_and_bytes() {
        assert!(constant_time_str_eq("caelus-tok-01", "caelus-tok-01"));
        assert!(!constant_time_str_eq("caelus-tok-01", "caelus-tok-02"));
        assert!(!constant_time_str_eq("caelus-tok-01", "caelus-tok-010"));
    }

    #[test]
    fn extract_bearer_or_ws_token_restricts_query_token_to_stream_and_sse() -> Result<(), String> {
        let hdr_req = Request::builder()
            .method(Method::POST)
            .uri("/api/airgap")
            .header(header::AUTHORIZATION, "Bearer tok_alpha_123")
            .body(Body::empty())
            .map_err(|e| e.to_string())?;
        assert_eq!(
            extract_bearer_or_ws_token(&hdr_req).as_deref(),
            Some("tok_alpha_123")
        );

        let ws_req = Request::builder()
            .method(Method::GET)
            .uri("/api/stream?token=ws_tok_999")
            .body(Body::empty())
            .map_err(|e| e.to_string())?;
        assert_eq!(
            extract_bearer_or_ws_token(&ws_req).as_deref(),
            Some("ws_tok_999")
        );

        // Query token on a non-stream mutation route MUST be ignored
        let rejected_query_req = Request::builder()
            .method(Method::POST)
            .uri("/api/airgap?token=ws_tok_999")
            .body(Body::empty())
            .map_err(|e| e.to_string())?;
        assert!(extract_bearer_or_ws_token(&rejected_query_req).is_none());

        Ok(())
    }
}
