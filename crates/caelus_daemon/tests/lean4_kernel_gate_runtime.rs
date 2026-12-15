use caelus_core::spark_gate_bridge::{discover_lean4_gate_binary, DualKernelSixGateRequest};
use serde_json::Value;
use std::fs;
use std::net::TcpListener;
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

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn lean4_kernel_gate_binds_live_to_caelus_daemon_invariants_endpoints() {
    let root = workspace_root();
    let lean4_bin = discover_lean4_gate_binary(&root).expect(
        "compiled caelus_lean4_gate binary must exist under verification/lean4/.lake/build/bin or CAELUS_LEAN4_GATE_BIN",
    );
    let daemon_bin = PathBuf::from(env!("CARGO_BIN_EXE_caelus_daemon"));
    let lib_dirs = find_duckdb_lib_dirs(&root);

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

    let tmp_dir = std::env::temp_dir().join(format!(
        "caelus_k5_lean4_runtime_{}_{}",
        std::process::id(),
        chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)
    ));
    let _ = fs::remove_dir_all(&tmp_dir);
    fs::create_dir_all(tmp_dir.join("inbox")).expect("create tmp inbox");
    fs::create_dir_all(tmp_dir.join("dlq")).expect("create tmp dlq");

    let daemon_port = allocate_free_port();
    let base_url = format!("http://127.0.0.1:{daemon_port}");
    let session_token = "k5-lean4-runtime-test-token-0123456789abcdef";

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
        .env("CAELUS_LEAN4_GATE_BIN", &lean4_bin)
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
        .timeout(Duration::from_secs(20))
        .build()
        .expect("build http client");

    let boot_deadline = Instant::now() + Duration::from_secs(20);
    let mut ready = false;
    while Instant::now() < boot_deadline {
        if let Ok(resp) = client.get(format!("{base_url}/api/health")).send().await {
            if resp.status().is_success() {
                ready = true;
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(120)).await;
    }
    assert!(ready, "caelus_daemon did not become ready on {base_url}");

    // 1. GET /api/v1/invariants — verifies live Ada SPARK 2014 + Lean 4 KernelGate + .olean + 0 sorry + clean axioms
    let inv_resp = client
        .get(format!("{base_url}/api/v1/invariants"))
        .send()
        .await
        .expect("GET /api/v1/invariants");
    assert_eq!(inv_resp.status(), reqwest::StatusCode::OK);
    let inv: Value = inv_resp.json().await.expect("parse invariants JSON");
    println!(
        "[K5 PROOF] GET /api/v1/invariants: spark_ada_native={} unproved_vc={} lean4_verified={} olean_verified={} sorry_count={} axioms_clean={} cross_check_match={}",
        inv["spark_ada_native"],
        inv["unproved_vc_count"],
        inv["lean4_verified"],
        inv["lean4_olean_verified"],
        inv["sorry_count"],
        inv["axioms_clean"],
        inv["cross_check_match"]
    );
    assert_eq!(inv["ok"], true, "unexpected invariants payload: {inv}");
    assert_eq!(inv["verdict"], "ALLOW");
    assert_eq!(inv["spark_ada_native"], true);
    assert_eq!(inv["spark_gate_mode"], "spark_ada_native");
    assert_eq!(inv["unproved_vc_count"], 0);
    assert_eq!(inv["lean4_verified"], true);
    assert_eq!(inv["lean4_olean_verified"], true);
    assert_eq!(inv["sorry_count"], 0);
    assert_eq!(inv["axioms_clean"], true);
    assert_eq!(inv["cross_check_match"], true);
    assert_eq!(inv["proof_sha256"].as_str().map(str::len), Some(64));
    assert_eq!(inv["lean4_proof_sha256"].as_str().map(str::len), Some(64));

    let gates = inv["gates"].as_array().expect("6 safety gates array");
    assert_eq!(gates.len(), 6);
    for g in gates {
        assert_eq!(g["passed"], true, "gate did not pass: {g}");
        assert_eq!(g["status"], "PASS");
    }

    // 2. POST /api/v1/invariants/verify — canonical safe proposal -> ALLOW in lockstep
    let safe_req = DualKernelSixGateRequest::canonical_self_test();
    let allow_resp = client
        .post(format!("{base_url}/api/v1/invariants/verify"))
        .json(&safe_req)
        .send()
        .await
        .expect("POST /api/v1/invariants/verify (safe)");
    assert_eq!(allow_resp.status(), reqwest::StatusCode::OK);
    let allow_body: Value = allow_resp.json().await.expect("parse verify allow JSON");
    assert_eq!(allow_body["verdict"], "ALLOW");
    assert_eq!(allow_body["approved"], true);
    assert_eq!(allow_body["cross_check_match"], true);
    assert_eq!(allow_body["spark_ada_native"], true);
    assert_eq!(allow_body["lean4_verified"], true);
    assert_eq!(allow_body["lean4_output"]["approved"], true);
    assert_eq!(allow_body["lean4_output"]["sorry_count"], 0);
    assert_eq!(allow_body["lean4_output"]["axioms_clean"], true);

    // 3. POST /api/v1/invariants/verify — Berth UKC grounding violation -> BLOCK in lockstep
    let mut bad_ukc = safe_req.clone();
    bad_ukc.berth.vessel_draft_mm = 5_400; // 6500 - 5400 - 350 - 250 = 500 mm < 1500 mm min UKC
    let ukc_resp = client
        .post(format!("{base_url}/api/v1/invariants/verify"))
        .json(&bad_ukc)
        .send()
        .await
        .expect("POST /api/v1/invariants/verify (bad UKC)");
    assert_eq!(ukc_resp.status(), reqwest::StatusCode::OK);
    let ukc_body: Value = ukc_resp.json().await.expect("parse UKC block JSON");
    assert_eq!(ukc_body["verdict"], "BLOCK");
    assert_eq!(ukc_body["approved"], false);
    assert_eq!(ukc_body["cross_check_match"], true);
    assert_eq!(ukc_body["spark_verdict"]["berthUkcOk"], false);
    assert_eq!(ukc_body["lean4_output"]["berth_ukc_ok"], false);

    // 4. POST /api/v1/invariants/verify — Invalid IMO mod-10 check digit -> BLOCK in lockstep
    let mut bad_imo = safe_req.clone();
    bad_imo.imo_candidate = 9_217_255; // valid is 9217254
    let imo_resp = client
        .post(format!("{base_url}/api/v1/invariants/verify"))
        .json(&bad_imo)
        .send()
        .await
        .expect("POST /api/v1/invariants/verify (bad IMO)");
    assert_eq!(imo_resp.status(), reqwest::StatusCode::OK);
    let imo_body: Value = imo_resp.json().await.expect("parse IMO block JSON");
    assert_eq!(imo_body["verdict"], "BLOCK");
    assert_eq!(imo_body["approved"], false);
    assert_eq!(imo_body["cross_check_match"], true);
    assert_eq!(imo_body["spark_verdict"]["imoOk"], false);
    assert_eq!(imo_body["lean4_output"]["imo_ok"], false);

    // 5. POST /api/v1/invariants/verify — STCW 24h rest hours < 10h -> BLOCK in lockstep
    let mut bad_stcw = safe_req;
    bad_stcw.stcw_rest.rest_24h_tenths = 85; // 8.5h < 10.0h STCW A-VIII/1 floor
    let stcw_resp = client
        .post(format!("{base_url}/api/v1/invariants/verify"))
        .json(&bad_stcw)
        .send()
        .await
        .expect("POST /api/v1/invariants/verify (bad STCW)");
    assert_eq!(stcw_resp.status(), reqwest::StatusCode::OK);
    let stcw_body: Value = stcw_resp.json().await.expect("parse STCW block JSON");
    assert_eq!(stcw_body["verdict"], "BLOCK");
    assert_eq!(stcw_body["approved"], false);
    assert_eq!(stcw_body["cross_check_match"], true);
    assert_eq!(stcw_body["spark_verdict"]["stcwRestOk"], false);
    assert_eq!(stcw_body["lean4_output"]["stcw_rest_ok"], false);

    println!(
        "[K5 PROOF] POST /api/v1/invariants/verify lockstep SPARK+Lean4 verified: ALLOW(canonical), BLOCK(UKC), BLOCK(IMO), BLOCK(STCW) all cross_check_match=true"
    );

    drop(_daemon);
    let _ = fs::remove_dir_all(&tmp_dir);
}
