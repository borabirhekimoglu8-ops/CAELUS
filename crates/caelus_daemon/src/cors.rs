//! Strict CORS, `Cross-Origin-Resource-Policy: cross-origin` (COEP compatibility),
//! and Trusted-Origin Private Network Access (PNA) Middleware (`127.0.0.1:8787`).

use axum::{
    extract::Request,
    http::{header, HeaderValue, Method},
    middleware::{self, Next},
    response::Response,
    Router,
};
use tower_http::cors::CorsLayer;

pub(crate) const ALLOWED_CORS_ORIGINS: &[&str] = &[
    "https://app.caelusmaritime.dev",
    "https://caelusmaritime.dev",
    "http://127.0.0.1:5173",
    "http://localhost:5173",
    "http://127.0.0.1:4173",
    "http://localhost:4173",
];

pub(crate) fn is_allowed_cors_origin(origin: &str) -> bool {
    ALLOWED_CORS_ORIGINS.contains(&origin.trim())
}

pub(crate) fn build_cors_layer() -> CorsLayer {
    CorsLayer::new()
        .allow_origin([
            HeaderValue::from_static("https://app.caelusmaritime.dev"),
            HeaderValue::from_static("https://caelusmaritime.dev"),
            HeaderValue::from_static("http://127.0.0.1:5173"),
            HeaderValue::from_static("http://localhost:5173"),
            HeaderValue::from_static("http://127.0.0.1:4173"),
            HeaderValue::from_static("http://localhost:4173"),
        ])
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers([
            header::CONTENT_TYPE,
            header::AUTHORIZATION,
            header::IF_NONE_MATCH,
            header::ACCEPT,
        ])
        .expose_headers([
            header::HeaderName::from_static("x-caelus-execution-tier"),
            header::HeaderName::from_static("x-caelus-glb-source-mode"),
            header::HeaderName::from_static("x-caelus-openusd-url"),
            header::HeaderName::from_static("x-caelus-openusd-sha256"),
            header::HeaderName::from_static("x-caelus-usd-container"),
            header::HeaderName::from_static("x-caelus-ada-spark-verified"),
            header::HeaderName::from_static("x-caelus-ada-spark-native"),
            header::HeaderName::from_static("x-caelus-triangles"),
            header::HeaderName::from_static("x-caelus-sha256"),
            header::HeaderName::from_static("x-caelus-forge-ms"),
            header::ETAG,
            header::CONTENT_DISPOSITION,
            header::HeaderName::from_static("x-caelus-glb-sha256"),
            header::HeaderName::from_static("x-caelus-provenance"),
        ])
}

pub(crate) async fn pna_header_middleware(req: Request, next: Next) -> Response {
    let wants_private_network = req
        .headers()
        .contains_key("access-control-request-private-network");
    let origin_is_trusted = req
        .headers()
        .get(header::ORIGIN)
        .and_then(|v| v.to_str().ok())
        .is_some_and(is_allowed_cors_origin);
    let mut resp = next.run(req).await;
    resp.headers_mut().insert(
        header::HeaderName::from_static("cross-origin-resource-policy"),
        HeaderValue::from_static("cross-origin"),
    );
    if wants_private_network && origin_is_trusted {
        resp.headers_mut().insert(
            header::HeaderName::from_static("access-control-allow-private-network"),
            HeaderValue::from_static("true"),
        );
    }
    resp
}

pub(crate) fn attach_pna_and_cors(router: Router) -> Router {
    router
        .layer(build_cors_layer())
        .layer(middleware::from_fn(pna_header_middleware))
}
