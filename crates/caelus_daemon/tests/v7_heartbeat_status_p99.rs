use axum::{
    routing::{get, post},
    Json, Router,
};
use serde_json::{json, Value};
use std::fs;
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

fn workspace_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .and_then(Path::parent)
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."))
}

fn find_duckdb_lib_dirs(root: &Path) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    let targets = [
        root.join("target").join("release"),
        root.join("target").join("release").join("build"),
        root.join("target").join("debug"),
        root.join("target").join("debug").join("build"),
        root.join("target").join("duckdb-download"),
    ];
    let lib_names = ["duckdb.dll", "libduckdb.so", "libduckdb.dylib"];
    for base in targets {
        if !base.is_dir() {
            continue;
        }
        collect_lib_dirs(&base, &lib_names, 0, &mut dirs);
    }
    dirs.sort();
    dirs.dedup();
    dirs
}

fn collect_lib_dirs(dir: &Path, lib_names: &[&str], depth: usize, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut subdirs = Vec::new();
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_file() {
            if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
                if lib_names.contains(&name) {
                    out.push(dir.to_path_buf());
                }
            }
        } else if p.is_dir() && depth < 3 {
            subdirs.push(p);
        }
    }
    for sub in subdirs {
        collect_lib_dirs(&sub, lib_names, depth + 1, out);
    }
}

fn allocate_free_port() -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind ephemeral port");
    listener.local_addr().expect("local addr").port()
}

struct ChildGuard(Child);

impl Drop for ChildGuard {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

async fn start_slow_ollama_if_needed() -> (String, bool, Option<tokio::sync::oneshot::Sender<()>>) {
    let default_addr: SocketAddr = "127.0.0.1:11434".parse().expect("valid addr");
    if TcpStream::connect_timeout(&default_addr, Duration::from_millis(250)).is_ok() {
        return ("http://127.0.0.1:11434".to_string(), true, None);
    }

    let app = Router::new()
        .route(
            "/api/tags",
            get(|| async {
                Json(json!({
                    "models": [
                        { "name": "qwen2.5:1.5b" },
                        { "name": "qwen2.5:3b" }
                    ]
                }))
            }),
        )
        .route(
            "/api/generate",
            post(|| async {
                // Simulate realistic multi-second local SLM generation latency per agent step
                tokio::time::sleep(Duration::from_millis(2_500)).await;
                Json(json!({
                    "model": "qwen2.5:1.5b",
                    "response": "CAELUS Cekirdek otonom algi adimi dogrulandi.",
                    "done": true
                }))
            }),
        );

    let listener = match tokio::net::TcpListener::bind(default_addr).await {
        Ok(l) => l,
        Err(_) => tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .expect("bind slow ollama simulator"),
    };
    let addr = listener.local_addr().expect("ollama sim addr");
    let (tx, rx) = tokio::sync::oneshot::channel::<()>();
    tokio::spawn(async move {
        let _ = axum::serve(listener, app)
            .with_graceful_shutdown(async move {
                let _ = rx.await;
            })
            .await;
    });
    (format!("http://{addr}"), false, Some(tx))
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn v7_status_p99_stays_below_250ms_under_active_ollama_slm_perception() {
    let root = workspace_root();
    let daemon_bin = PathBuf::from(env!("CARGO_BIN_EXE_caelus_daemon"));
    let lib_dirs = find_duckdb_lib_dirs(&root);

    // Ensure Windows finds duckdb.dll adjacent to the daemon binary or on PATH
    if cfg!(windows) {
        if let Some(bin_dir) = daemon_bin.parent() {
            let adjacent = bin_dir.join("duckdb.dll");
            if !adjacent.is_file() {
                for dir in &lib_dirs {
                    let candidate = dir.join("duckdb.dll");
                    if candidate.is_file() {
                        let _ = fs::copy(&candidate, &adjacent);
                        break;
                    }
                }
            }
        }
    }

    let (ollama_url, used_live_host_ollama, ollama_shutdown) = start_slow_ollama_if_needed().await;

    let tmp_dir = std::env::temp_dir().join(format!(
        "caelus_k2_p99_test_{}_{}",
        std::process::id(),
        chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)
    ));
    let _ = fs::remove_dir_all(&tmp_dir);
    fs::create_dir_all(tmp_dir.join("inbox")).expect("create tmp inbox");
    fs::create_dir_all(tmp_dir.join("dlq")).expect("create tmp dlq");

    let daemon_port = allocate_free_port();
    let base_url = format!("http://127.0.0.1:{daemon_port}");
    let session_token = "k2-p99-test-session-token-0123456789abcdef";

    let mut cmd = Command::new(&daemon_bin);
    cmd.current_dir(&root)
        .env("CAELUS_DAEMON_PORT", daemon_port.to_string())
        .env("CAELUS_DATA_DIR", &tmp_dir)
        .env("CAELUS_DB_PATH", tmp_dir.join("world.db"))
        .env("CAELUS_INBOX_DIR", tmp_dir.join("inbox"))
        .env("CAELUS_DLQ_DIR", tmp_dir.join("dlq"))
        .env("CAELUS_USER_VAULT_DIR", tmp_dir.join("user_vault"))
        .env("CAELUS_SESSION_TOKEN", session_token)
        .env("CAELUS_AIRGAP_STRICT", "1")
        .env("CAELUS_OLLAMA_URL", &ollama_url)
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    if !lib_dirs.is_empty() {
        let joined_dirs: Vec<String> = lib_dirs
            .iter()
            .map(|p| p.to_string_lossy().into_owned())
            .collect();
        let sep = if cfg!(windows) { ";" } else { ":" };
        let existing_path = std::env::var("PATH").unwrap_or_default();
        cmd.env(
            "PATH",
            format!("{}{sep}{existing_path}", joined_dirs.join(sep)),
        );
        if !cfg!(windows) {
            let existing_ld = std::env::var("LD_LIBRARY_PATH").unwrap_or_default();
            cmd.env(
                "LD_LIBRARY_PATH",
                format!("{}{sep}{existing_ld}", joined_dirs.join(sep)),
            );
        }
    }

    let _daemon = ChildGuard(cmd.spawn().expect("spawn caelus_daemon"));

    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(30))
        .build()
        .expect("build http client");

    // Wait for daemon boot & initial watch snapshot readiness
    let boot_deadline = Instant::now() + Duration::from_secs(20);
    let mut ready = false;
    while Instant::now() < boot_deadline {
        if let Ok(resp) = client
            .get(format!("{base_url}/api/v1/core/v7/status"))
            .send()
            .await
        {
            if resp.status().is_success() {
                ready = true;
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(120)).await;
    }
    assert!(
        ready,
        "caelus_daemon did not become ready on {base_url}/api/v1/core/v7/status within 20s"
    );

    // Fire slow SLM-backed perception and orchestrator dispatch concurrently in the background
    let perceive_client = client.clone();
    let perceive_url = format!("{base_url}/api/v1/core/v7/perceive");
    let perceive_handle = tokio::spawn(async move {
        let now_ms = chrono::Utc::now().timestamp_millis();
        perceive_client
            .post(perceive_url)
            .json(&json!({
                "frame_id": "k2-p99-anomaly-1",
                "observed_at_ms": now_ms,
                "vessel_imo": 9217254,
                "mmsi": 271044119,
                "lat_deg": 41.12,
                "lon_deg": 29.07,
                "sog_knots": 18.5,
                "cog_deg": 28.0,
                "ais_gap_minutes": 42.0,
                "expected_ais_interval_minutes": 2.0,
                "significant_wave_m": 3.4,
                "wind_knots": 31.0,
                "surface_current_knots": 2.6,
                "water_depth_m": 12.0,
                "vessel_draft_m": 8.4,
                "approaching_corridor": "ISTANBUL_STRAIT",
                "source_uri": "https://ais.openwaters.io/v1/vessels"
            }))
            .send()
            .await
    });

    let dispatch_client = client.clone();
    let dispatch_url = format!("{base_url}/api/v1/core/dispatch");
    let dispatch_handle = tokio::spawn(async move {
        dispatch_client
            .post(dispatch_url)
            .json(&json!({
                "prompt": "IMO 9217254 bogaz trafik, SOLAS dalga limiti ve klas durumu ozeti",
                "maxSteps": 3,
                "maxTokens": 1024,
                "imoNumber": 9217254
            }))
            .send()
            .await
    });

    // Give both slow SLM calls a brief head start so they enter Ollama HTTP wait
    tokio::time::sleep(Duration::from_millis(250)).await;

    // Hammer GET /api/v1/core/v7/status (80 samples) + interleaved workspace & agents checks
    let mut status_latencies_ms: Vec<f64> = Vec::with_capacity(80);
    for i in 0..80usize {
        let t0 = Instant::now();
        let resp = client
            .get(format!("{base_url}/api/v1/core/v7/status"))
            .send()
            .await
            .expect("GET v7/status failed");
        let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;
        assert_eq!(resp.status(), reqwest::StatusCode::OK);
        let body: Value = resp.json().await.expect("parse v7/status json");
        assert_eq!(body["ok"], true, "unexpected status body: {body}");
        assert_eq!(body["status"]["immutable_kernel_intact"], true);
        status_latencies_ms.push(elapsed_ms);

        if i % 10 == 0 {
            let ws_t0 = Instant::now();
            let ws_resp = client
                .get(format!("{base_url}/api/v1/core/v7/workspace"))
                .send()
                .await
                .expect("GET v7/workspace failed");
            assert_eq!(ws_resp.status(), reqwest::StatusCode::OK);
            assert!(
                ws_t0.elapsed() < Duration::from_millis(250),
                "v7/workspace blocked for {:?}",
                ws_t0.elapsed()
            );

            let ag_t0 = Instant::now();
            let ag_resp = client
                .get(format!("{base_url}/api/v1/core/agents"))
                .send()
                .await
                .expect("GET core/agents failed");
            assert_eq!(ag_resp.status(), reqwest::StatusCode::OK);
            assert!(
                ag_t0.elapsed() < Duration::from_millis(250),
                "core/agents blocked behind orchestrator lock for {:?}",
                ag_t0.elapsed()
            );
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }

    status_latencies_ms.sort_by(|a, b| a.total_cmp(b));
    let p50 = status_latencies_ms[status_latencies_ms.len() / 2];
    let p95 = status_latencies_ms[(status_latencies_ms.len() * 95) / 100];
    let p99_idx = ((status_latencies_ms.len() * 99) / 100).min(status_latencies_ms.len() - 1);
    let p99 = status_latencies_ms[p99_idx];
    let max_ms = *status_latencies_ms.last().unwrap_or(&0.0);

    println!(
        "[K2 PROOF] ollama={ollama_url} (live_host={used_live_host_ollama}) n={} p50={p50:.2}ms p95={p95:.2}ms p99={p99:.2}ms max={max_ms:.2}ms",
        status_latencies_ms.len()
    );

    assert!(
        p99 < 250.0,
        "GET /api/v1/core/v7/status p99 must be < 250 ms while Ollama SLM is active, got {p99:.2} ms (max={max_ms:.2} ms)"
    );

    // Ensure background SLM-backed endpoints also complete cleanly with HTTP 200
    let p_resp = perceive_handle
        .await
        .expect("perceive task join")
        .expect("perceive http response");
    assert_eq!(p_resp.status(), reqwest::StatusCode::OK);

    let d_resp = dispatch_handle
        .await
        .expect("dispatch task join")
        .expect("dispatch http response");
    assert_eq!(d_resp.status(), reqwest::StatusCode::OK);

    if let Some(tx) = ollama_shutdown {
        let _ = tx.send(());
    }
    drop(_daemon);
    let _ = fs::remove_dir_all(&tmp_dir);
}
