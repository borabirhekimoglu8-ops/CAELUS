#![deny(unsafe_code)]

use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Command, Stdio};

fn run_stdio_mcp_session(
    bin_path: &str,
    cli_args: &[&str],
    data_dir: &PathBuf,
    requests: &[Value],
) -> Vec<Value> {
    let mut child = Command::new(bin_path)
        .args(cli_args)
        .env("CAELUS_DATA_DIR", data_dir)
        .env("CAELUS_AIRGAP_STRICT", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn MCP binary");

    {
        let mut stdin = child.stdin.take().expect("child stdin");
        for req in requests {
            let line = serde_json::to_string(req).expect("serialize request");
            writeln!(stdin, "{line}").expect("write jsonrpc line");
        }
        stdin.flush().expect("flush stdin");
    }

    let stdout = child.stdout.take().expect("child stdout");
    let reader = BufReader::new(stdout);
    let mut responses = Vec::new();
    for line_res in reader.lines() {
        let line = line_res.expect("read stdout line");
        if line.trim().is_empty() {
            continue;
        }
        let val: Value = serde_json::from_str(&line).expect("parse jsonrpc response");
        responses.push(val);
    }

    let status = child.wait().expect("wait MCP binary");
    assert!(
        status.success(),
        "MCP binary {bin_path} exited non-zero: {status}"
    );
    responses
}

#[test]
fn all_eight_mcp_connector_binaries_execute_jsonrpc_2_0_over_stdio() {
    let tmp_data =
        std::env::temp_dir().join(format!("caelus_mcp_stdio_e2e_{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp_data);
    std::fs::create_dir_all(tmp_data.join("seeds")).expect("create seeds");
    std::fs::create_dir_all(tmp_data.join("offline_cache")).expect("create offline_cache");
    std::fs::create_dir_all(tmp_data.join("atlas_mmap")).expect("create atlas_mmap");

    std::fs::write(
        tmp_data.join("seeds").join("iacs_classes.json"),
        r#"{"societies":[{"iacsCode":"DNV","fullName":"DNV AS","euRecognizedOrg":true}]}"#,
    )
    .expect("seed iacs");
    std::fs::write(
        tmp_data.join("seeds").join("flag_states_mou.json"),
        r#"{"flagStates":[{"iso2":"GR","countryName":"Greece","parisMou2025":"WHITE"}]}"#,
    )
    .expect("seed flags");
    std::fs::write(
        tmp_data.join("offline_cache").join("opensanctions_maritime.csv"),
        "\"type\",\"caption\",\"imo\",\"risk\",\"countries\",\"flag\",\"mmsi\",\"id\",\"url\",\"datasets\"\n\"Vessel\",\"CLEAN CARRIER\",\"IMO9552070\",\"\",\"gr\",\"gr\",\"240100100\",\"os-1\",\"\",\"default\"\n",
    )
    .expect("seed opensanctions");

    let nmea_body = "GPRMC,082500.00,A,3756.5200,N,02338.5200,E,14.0,090.0,111125,,,A";
    let nmea_xor = nmea_body.bytes().fold(0u8, |acc, b| acc ^ b);
    let valid_nmea_sentence = format!("IMO=9552070;${nmea_body}*{nmea_xor:02X}");

    let cases: Vec<(&str, &str, Vec<&str>, Value)> = vec![
        (
            "caelus-mcp-anytype",
            env!("CARGO_BIN_EXE_caelus-mcp-anytype"),
            vec![],
            json!({ "name": "anytype_objects_read", "arguments": {} }),
        ),
        (
            "caelus-mcp-github",
            env!("CARGO_BIN_EXE_caelus-mcp-github"),
            vec![],
            json!({ "name": "github_repo_read", "arguments": {} }),
        ),
        (
            "caelus-mcp-workspace",
            env!("CARGO_BIN_EXE_caelus-mcp-workspace"),
            vec![],
            json!({ "name": "workspace_drive_read", "arguments": {} }),
        ),
        (
            "caelus-mcp-local-graph",
            env!("CARGO_BIN_EXE_caelus-mcp-local-graph"),
            vec!["--memory-cap-mb", "40", "--zero-copy-rkyv"],
            json!({ "name": "local_graph_verify_dag", "arguments": {} }),
        ),
        (
            "caelus-mcp-nmea",
            env!("CARGO_BIN_EXE_caelus-mcp-nmea"),
            vec![],
            json!({
                "name": "nmea_verify_ais_batch",
                "arguments": {
                    "lines": [valid_nmea_sentence]
                }
            }),
        ),
        (
            "caelus-mcp-atlas",
            env!("CARGO_BIN_EXE_caelus-mcp-atlas"),
            vec!["--zero-copy-rkyv"],
            json!({
                "name": "atlas_spatial_lookup",
                "arguments": { "lat_deg": 37.942, "lon_deg": 23.642, "mmsi": 240100100 }
            }),
        ),
        (
            "caelus-mcp-compliance",
            env!("CARGO_BIN_EXE_caelus-mcp-compliance"),
            vec![],
            json!({
                "name": "compliance_sanctions_verify",
                "arguments": { "imo": 9552070 }
            }),
        ),
        (
            "caelus-mcp-class-pi",
            env!("CARGO_BIN_EXE_caelus-mcp-class-pi"),
            vec![],
            json!({
                "name": "class_blue_card_verify_feb20",
                "arguments": {
                    "imo": 9552070,
                    "policy_year": 2026,
                    "feb20_renewal_confirmed": true,
                    "voyage_eta_utc": "2027-03-01T08:00:00Z"
                }
            }),
        ),
        (
            "caelus-mcp-vessel-harvester",
            env!("CARGO_BIN_EXE_caelus-mcp-vessel-harvester"),
            vec![],
            json!({
                "name": "vessel_imo_verify_dual_kernel",
                "arguments": { "imo": 9217254 }
            }),
        ),
        (
            "caelus-mcp-web-research",
            env!("CARGO_BIN_EXE_caelus-mcp-web-research"),
            vec![],
            json!({
                "name": "maritime_research_query",
                "arguments": { "query": "all", "airgap_strict": true }
            }),
        ),
    ];

    for (expected_name, bin_exe, args, tool_call_params) in cases {
        let reqs = vec![
            json!({
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": { "protocolVersion": "2025-03-26", "capabilities": {} }
            }),
            json!({
                "jsonrpc": "2.0",
                "method": "notifications/initialized"
            }),
            json!({
                "jsonrpc": "2.0",
                "id": 2,
                "method": "tools/list",
                "params": {}
            }),
            json!({
                "jsonrpc": "2.0",
                "id": 3,
                "method": "tools/call",
                "params": tool_call_params
            }),
        ];

        let resps = run_stdio_mcp_session(bin_exe, &args, &tmp_data, &reqs);
        assert_eq!(
            resps.len(),
            3,
            "expected 3 responses (notification suppressed) for {expected_name}, got {resps:?}"
        );
        assert_eq!(
            resps[0]["result"]["serverInfo"]["name"].as_str(),
            Some(expected_name)
        );
        assert_eq!(
            resps[0]["result"]["securityPolicy"].as_str(),
            Some("read_only_until_z3_and_glass_wall_approved")
        );
        let tools = resps[1]["result"]["tools"]
            .as_array()
            .expect("tools array in tools/list");
        assert!(!tools.is_empty(), "{expected_name} returned 0 tools");
        for t in tools {
            assert!(
                t.get("inputSchema").is_some(),
                "{expected_name} tool missing inputSchema: {t}"
            );
        }
        assert_eq!(
            resps[2]["result"]["isError"].as_bool(),
            Some(false),
            "{expected_name} tools/call failed: {:?}",
            resps[2]
        );
    }

    // Also verify fail-closed Z3 + Glass-Wall block over real stdio on caelus-mcp-anytype
    let blocked_resps = run_stdio_mcp_session(
        env!("CARGO_BIN_EXE_caelus-mcp-anytype"),
        &[],
        &tmp_data,
        &[json!({
            "jsonrpc": "2.0",
            "id": 99,
            "method": "tools/call",
            "params": {
                "name": "anytype_dossiers_write_approved",
                "arguments": {
                    "dossier_id": "unapproved_1",
                    "title": "Should Fail",
                    "content": {},
                    "glass_wall_approved": false
                }
            }
        })],
    );
    assert_eq!(blocked_resps.len(), 1);
    assert!(
        blocked_resps[0]["error"]["message"]
            .as_str()
            .unwrap_or("")
            .contains("GLASS_WALL_BLOCKED"),
        "expected GLASS_WALL_BLOCKED error over stdio, got {:?}",
        blocked_resps[0]
    );

    let _ = std::fs::remove_dir_all(&tmp_data);
}
