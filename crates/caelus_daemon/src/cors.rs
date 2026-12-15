//! Strict CORS, `Cross-Origin-Resource-Policy: cross-origin` (COEP compatibility),
//! and Trusted-Origin Private Network Access (PNA) Middleware (`127.0.0.1:8787`).

use axum::{
    extract::Request,
    http::{header, HeaderValue, Method, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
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

/// The daemon only listens on loopback, so every legitimate request names a
/// loopback host. Any other `Host` value means a browser resolved some other
/// name to 127.0.0.1, and those requests are refused.
pub(crate) fn is_loopback_host_header(host: &str) -> bool {
    let host = host.trim().to_ascii_lowercase();
    let name = if let Some(rest) = host.strip_prefix('[') {
        match rest.split_once(']') {
            Some((inner, tail)) if tail.is_empty() || tail.starts_with(':') => inner,
            _ => return false,
        }
    } else {
        host.split_once(':')
            .map_or(host.as_str(), |(name, _port)| name)
    };
    matches!(name, "127.0.0.1" | "localhost" | "::1")
}

pub(crate) async fn loopback_host_middleware(req: Request, next: Next) -> Response {
    let host_ok = match req.headers().get(header::HOST) {
        None => true,
        Some(value) => value.to_str().is_ok_and(is_loopback_host_header),
    };
    if !host_ok {
        return (
            StatusCode::MISDIRECTED_REQUEST,
            "host not allowed for the local daemon",
        )
            .into_response();
    }
    next.run(req).await
}

pub(crate) fn attach_pna_and_cors(router: Router) -> Router {
    router
        .layer(build_cors_layer())
        .layer(middleware::from_fn(pna_header_middleware))
        .layer(middleware::from_fn(loopback_host_middleware))
}

#[cfg(test)]
mod loopback_host_tests {
    use super::{attach_pna_and_cors, is_loopback_host_header};
    use axum::{routing::get, Router};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::{TcpListener, TcpStream};

    #[test]
    fn loopback_hosts_are_accepted() {
        for host in [
            "127.0.0.1",
            "127.0.0.1:8787",
            "localhost",
            "LOCALHOST:5173",
            "[::1]",
            "[::1]:8787",
        ] {
            assert!(is_loopback_host_header(host), "{host}");
        }
    }

    #[test]
    fn other_hosts_are_refused() {
        for host in [
            "example.com",
            "example.com:8787",
            "127.0.0.1.example.com:8787",
            "localhost.example.com",
            "[::1].example.com",
            "",
        ] {
            assert!(!is_loopback_host_header(host), "{host}");
        }
    }

    async fn raw_get_with_host(addr: std::net::SocketAddr, host_header: &str) -> String {
        let mut stream = TcpStream::connect(addr).await.expect("connect loopback");
        let req = format!("GET /ping HTTP/1.1\r\nHost: {host_header}\r\nConnection: close\r\n\r\n");
        stream.write_all(req.as_bytes()).await.expect("write req");
        let mut buf = Vec::new();
        stream.read_to_end(&mut buf).await.expect("read resp");
        String::from_utf8_lossy(&buf).into_owned()
    }

    #[tokio::test]
    async fn loopback_host_middleware_blocks_non_loopback_host_with_421() {
        let app = attach_pna_and_cors(Router::new().route("/ping", get(|| async { "ok" })));
        let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let addr = listener.local_addr().expect("addr");
        let server = tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });

        let evil = raw_get_with_host(addr, "evil.example.com:8787").await;
        assert!(
            evil.starts_with("HTTP/1.1 421"),
            "expected 421 Misdirected Request for evil Host, got: {evil}"
        );

        let local_ip = raw_get_with_host(addr, &format!("127.0.0.1:{}", addr.port())).await;
        assert!(
            local_ip.starts_with("HTTP/1.1 200"),
            "expected 200 OK for 127.0.0.1 Host, got: {local_ip}"
        );

        let local_name = raw_get_with_host(addr, &format!("localhost:{}", addr.port())).await;
        assert!(
            local_name.starts_with("HTTP/1.1 200"),
            "expected 200 OK for localhost Host, got: {local_name}"
        );

        server.abort();
    }
}
