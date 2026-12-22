#![forbid(unsafe_code)]
#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]

//! `caelus-station` CLI: headless shore/ship AIS receiver forwarder for CAELUS Ağı.
//!
//! Uses the shared `caelus_station` library forwarder (UDP loopback or standalone USB serial).

use caelus_station::{
    build_signed_register_payload, check_github_release, list_serial_ports, post_register,
    start_station_forwarder, validate_nmea_aivdm_line, AtomicFileSeqStore, ForwarderConfig,
    StationError, StationIdentity, StationPositionArg, StationSource, DEFAULT_FLUSH_MS,
    DEFAULT_MAX_QUEUE_SENTENCES, DEFAULT_MAX_SENTENCE_AGE_SECS, DEFAULT_SERIAL_BAUD,
    DEFAULT_UDP_ADDR, MAX_BATCH_SENTENCES,
};
use chrono::Utc;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;
use tokio::net::UdpSocket;

fn arg_value(args: &[String], flag: &str) -> Option<String> {
    args.iter()
        .position(|a| a == flag)
        .and_then(|i| args.get(i + 1))
        .cloned()
}

fn has_flag(args: &[String], flag: &str) -> bool {
    args.iter().any(|a| a == flag)
}

fn default_key_path() -> PathBuf {
    PathBuf::from("caelus-station-key.json")
}

fn parse_optional_pos(args: &[String]) -> Option<StationPositionArg> {
    let lat = arg_value(args, "--lat").and_then(|s| s.parse::<f64>().ok())?;
    let lon = arg_value(args, "--lon").and_then(|s| s.parse::<f64>().ok())?;
    Some(StationPositionArg {
        lat,
        lon,
        opt_in: has_flag(args, "--opt-in-exact-location"),
    })
}

async fn run_cli() -> Result<(), StationError> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let sub = args.first().map(String::as_str).unwrap_or("help");

    match sub {
        "keygen" => {
            let key_path = arg_value(&args, "--key-file")
                .map(PathBuf::from)
                .unwrap_or_else(default_key_path);
            let identity = StationIdentity::load_or_create(&key_path)?;
            if let Some(export_path) = arg_value(&args, "--export-portable").map(PathBuf::from) {
                identity.export_portable_key_file(&export_path)?;
            }
            let out = serde_json::json!({
                "ok": true,
                "station_id": identity.station_id,
                "pubkey_hex": identity.pubkey_hex,
                "key_file": key_path.display().to_string(),
            });
            println!("{}", serde_json::to_string_pretty(&out)?);
            Ok(())
        }
        "list-serial" => {
            let ports = list_serial_ports()?;
            println!("{}", serde_json::to_string_pretty(&ports)?);
            Ok(())
        }
        "register" => {
            let key_path = arg_value(&args, "--key-file")
                .map(PathBuf::from)
                .unwrap_or_else(default_key_path);
            let endpoint = arg_value(&args, "--endpoint")
                .unwrap_or_else(|| "https://app.caelusmaritime.dev".to_string());
            let label = arg_value(&args, "--label");
            let kind = arg_value(&args, "--kind").unwrap_or_else(|| "shore".to_string());
            let pos = parse_optional_pos(&args);
            let identity = StationIdentity::load_or_create(&key_path)?;
            let now_iso = Utc::now().to_rfc3339();
            let payload = build_signed_register_payload(&identity, label, &kind, pos, &now_iso)?;
            let client = reqwest::Client::builder()
                .timeout(Duration::from_secs(15))
                .build()?;
            let res = post_register(&client, &endpoint, &payload).await?;
            println!("{}", serde_json::to_string_pretty(&res)?);
            Ok(())
        }
        "replay-udp" => {
            let file_path = arg_value(&args, "--file").ok_or_else(|| {
                StationError::InvalidArg("replay-udp requires --file <path>".to_string())
            })?;
            let target =
                arg_value(&args, "--target").unwrap_or_else(|| DEFAULT_UDP_ADDR.to_string());
            let delay_ms = arg_value(&args, "--delay-ms")
                .and_then(|s| s.parse::<u64>().ok())
                .unwrap_or(5);
            let content = std::fs::read_to_string(&file_path)?;
            let sock = UdpSocket::bind("127.0.0.1:0").await?;
            let mut sent = 0usize;
            for line in content.lines() {
                if let Some(valid) = validate_nmea_aivdm_line(line) {
                    let wire = format!("{valid}\r\n");
                    sock.send_to(wire.as_bytes(), &target).await?;
                    sent += 1;
                    if delay_ms > 0 {
                        tokio::time::sleep(Duration::from_millis(delay_ms)).await;
                    }
                }
            }
            println!(
                "{}",
                serde_json::to_string(&serde_json::json!({
                    "ok": true,
                    "replayed_sentences": sent,
                    "target": target,
                }))?
            );
            Ok(())
        }
        "run" => {
            let key_path = arg_value(&args, "--key-file")
                .map(PathBuf::from)
                .unwrap_or_else(default_key_path);
            let state_store = match arg_value(&args, "--state-file") {
                Some(p) => AtomicFileSeqStore::new(PathBuf::from(p)),
                None => AtomicFileSeqStore::default_for_key_file(&key_path),
            };
            let endpoint = arg_value(&args, "--endpoint")
                .unwrap_or_else(|| "https://app.caelusmaritime.dev".to_string());
            let batch_max = arg_value(&args, "--batch-max")
                .and_then(|s| s.parse::<usize>().ok())
                .unwrap_or(MAX_BATCH_SENTENCES)
                .clamp(1, MAX_BATCH_SENTENCES);
            let flush_ms = arg_value(&args, "--flush-ms")
                .and_then(|s| s.parse::<u64>().ok())
                .unwrap_or(DEFAULT_FLUSH_MS)
                .max(100);
            let max_queue_sentences = arg_value(&args, "--max-queue")
                .and_then(|s| s.parse::<usize>().ok())
                .unwrap_or(DEFAULT_MAX_QUEUE_SENTENCES)
                .max(1);
            let max_age_secs = arg_value(&args, "--max-age-secs")
                .and_then(|s| s.parse::<u64>().ok())
                .unwrap_or(DEFAULT_MAX_SENTENCE_AGE_SECS)
                .max(10);
            let once_batches =
                arg_value(&args, "--once-batches").and_then(|s| s.parse::<u64>().ok());
            let start_seq = arg_value(&args, "--start-seq").and_then(|s| s.parse::<u64>().ok());
            let pos = parse_optional_pos(&args);

            let source = if let Some(serial_port) = arg_value(&args, "--serial") {
                let baud_rate = arg_value(&args, "--baud")
                    .and_then(|s| s.parse::<u32>().ok())
                    .unwrap_or(DEFAULT_SERIAL_BAUD);
                StationSource::Serial {
                    port_name: serial_port,
                    baud_rate,
                }
            } else {
                let bind_addr =
                    arg_value(&args, "--udp").unwrap_or_else(|| DEFAULT_UDP_ADDR.to_string());
                let allow_non_loopback = has_flag(&args, "--allow-non-loopback");
                if allow_non_loopback {
                    eprintln!(
                        "caelus-station warning: --allow-non-loopback set; never connect to bridge ECDIS/VDR/OT networks (IACS UR E26/E27)"
                    );
                }
                StationSource::Udp {
                    bind_addr,
                    allow_non_loopback,
                }
            };

            let identity = StationIdentity::load_or_create(&key_path)?;
            let station_id_log = identity.station_id.clone();
            let client = reqwest::Client::builder()
                .timeout(Duration::from_secs(15))
                .build()?;

            let cfg = ForwarderConfig {
                endpoint_base: endpoint.clone(),
                source: source.clone(),
                batch_max,
                flush_ms,
                max_queue_sentences,
                max_sentence_age: Duration::from_secs(max_age_secs),
                contribute_enabled: true,
                station_pos: pos,
                start_seq,
                once_batches,
                ..ForwarderConfig::default()
            };

            let handle =
                start_station_forwarder(identity, cfg, Arc::new(state_store), client).await?;
            match &source {
                StationSource::Udp { .. } => {
                    if let Some(local_addr) = handle.local_udp_addr() {
                        eprintln!(
                            "caelus-station listening udp={local_addr} station_id={station_id_log} endpoint={endpoint}"
                        );
                    }
                }
                StationSource::Serial {
                    port_name,
                    baud_rate,
                } => {
                    eprintln!(
                        "caelus-station listening serial={port_name}@{baud_rate} station_id={station_id_log} endpoint={endpoint}"
                    );
                }
            }

            let mut rx = handle.subscribe_accepted();
            let printer = tokio::spawn(async move {
                while let Ok(body) = rx.recv().await {
                    println!("{body}");
                }
            });

            handle.wait_stopped().await;
            let _ = tokio::time::timeout(Duration::from_millis(250), printer).await;
            Ok(())
        }
        "check-update" => {
            let repo = arg_value(&args, "--repo")
                .unwrap_or_else(|| "borabirhekimoglu8-ops/CAELUS".to_string());
            let client = reqwest::Client::builder()
                .timeout(Duration::from_secs(10))
                .build()?;
            let res = check_github_release(&client, &repo).await?;
            println!("{}", serde_json::to_string_pretty(&res)?);
            Ok(())
        }
        _ => {
            println!(
                "caelus-station {}\n\
                 Usage:\n  \
                   caelus-station keygen [--key-file path] [--export-portable path]\n  \
                   caelus-station list-serial\n  \
                   caelus-station register --endpoint URL [--key-file path] [--label name] [--kind shore|ship|desktop] [--lat DEG --lon DEG] [--opt-in-exact-location]\n  \
                   caelus-station run [--udp 127.0.0.1:10110 [--allow-non-loopback] | --serial PORT [--baud 38400]] --endpoint URL [--key-file path] [--state-file path] [--batch-max 500] [--flush-ms 10000] [--max-queue 4000] [--max-age-secs 240] [--once-batches N]\n  \
                   caelus-station replay-udp --file sample.nmea --target 127.0.0.1:10110 [--delay-ms 5]\n  \
                   caelus-station check-update [--repo borabirhekimoglu8-ops/CAELUS]",
                env!("CARGO_PKG_VERSION")
            );
            Ok(())
        }
    }
}

#[tokio::main]
async fn main() {
    if let Err(err) = run_cli().await {
        eprintln!("caelus-station error: {err}");
        std::process::exit(1);
    }
}
