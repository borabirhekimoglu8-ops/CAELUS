#![forbid(unsafe_code)]
#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]

//! `caelus-station` CLI: headless shore/ship AIS receiver forwarder for CAELUS Ağı.

use caelus_station::{
    build_signed_ingest_batch, build_signed_register_payload, check_github_release,
    post_ingest_gzip, post_register, validate_nmea_aivdm_line, StationError, StationIdentity,
    StationPositionArg, MAX_BATCH_SENTENCES,
};
use chrono::Utc;
use std::path::PathBuf;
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
            let out = serde_json::json!({
                "ok": true,
                "station_id": identity.station_id,
                "pubkey_hex": identity.pubkey_hex,
                "key_file": key_path.display().to_string(),
            });
            println!("{}", serde_json::to_string_pretty(&out)?);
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
                arg_value(&args, "--target").unwrap_or_else(|| "127.0.0.1:10110".to_string());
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
            let udp_bind =
                arg_value(&args, "--udp").unwrap_or_else(|| "127.0.0.1:10110".to_string());
            let endpoint = arg_value(&args, "--endpoint")
                .unwrap_or_else(|| "https://app.caelusmaritime.dev".to_string());
            let batch_max = arg_value(&args, "--batch-max")
                .and_then(|s| s.parse::<usize>().ok())
                .unwrap_or(MAX_BATCH_SENTENCES)
                .clamp(1, MAX_BATCH_SENTENCES);
            let flush_ms = arg_value(&args, "--flush-ms")
                .and_then(|s| s.parse::<u64>().ok())
                .unwrap_or(5000)
                .max(100);
            let once_batches =
                arg_value(&args, "--once-batches").and_then(|s| s.parse::<u64>().ok());
            let start_seq = arg_value(&args, "--start-seq")
                .and_then(|s| s.parse::<u64>().ok())
                .unwrap_or(1)
                .max(1);
            let pos = parse_optional_pos(&args);

            let identity = StationIdentity::load_or_create(&key_path)?;
            let sock = UdpSocket::bind(&udp_bind).await?;
            let local_addr = sock.local_addr()?;
            eprintln!(
                "caelus-station listening udp={} station_id={} endpoint={}",
                local_addr, identity.station_id, endpoint
            );

            let client = reqwest::Client::builder()
                .timeout(Duration::from_secs(15))
                .build()?;

            let mut buf = [0u8; 8192];
            let mut pending: Vec<String> = Vec::with_capacity(batch_max);
            let mut seq = start_seq;
            let mut flushed_batches: u64 = 0;
            let mut interval = tokio::time::interval(Duration::from_millis(flush_ms));
            interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
            // Consume immediate initial tick
            interval.tick().await;

            loop {
                tokio::select! {
                    recv_res = sock.recv_from(&mut buf) => {
                        let (n, _) = recv_res?;
                        if let Ok(chunk) = std::str::from_utf8(&buf[..n]) {
                            for line in chunk.lines() {
                                if let Some(valid) = validate_nmea_aivdm_line(line) {
                                    pending.push(valid);
                                }
                            }
                        }
                        if pending.len() >= batch_max {
                            let to_send: Vec<String> = pending.drain(..batch_max).collect();
                            let now_iso = Utc::now().to_rfc3339();
                            let batch = build_signed_ingest_batch(&identity, to_send, seq, pos.clone(), &now_iso)?;
                            let resp = post_ingest_gzip(&client, &endpoint, &batch).await?;
                            println!("{}", serde_json::to_string(&resp)?);
                            seq += 1;
                            flushed_batches += 1;
                            if let Some(limit) = once_batches {
                                if flushed_batches >= limit {
                                    break;
                                }
                            }
                        }
                    }
                    _ = interval.tick() => {
                        if !pending.is_empty() {
                            let take = pending.len().min(batch_max);
                            let to_send: Vec<String> = pending.drain(..take).collect();
                            let now_iso = Utc::now().to_rfc3339();
                            let batch = build_signed_ingest_batch(&identity, to_send, seq, pos.clone(), &now_iso)?;
                            match post_ingest_gzip(&client, &endpoint, &batch).await {
                                Ok(resp) => {
                                    println!("{}", serde_json::to_string(&resp)?);
                                    seq += 1;
                                    flushed_batches += 1;
                                    if let Some(limit) = once_batches {
                                        if flushed_batches >= limit {
                                            break;
                                        }
                                    }
                                }
                                Err(err) => {
                                    eprintln!("ingest retryable error: {err}");
                                    if once_batches.is_some() {
                                        return Err(err);
                                    }
                                }
                            }
                        }
                    }
                }
            }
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
                   caelus-station keygen [--key-file path]\n  \
                   caelus-station register --endpoint URL [--key-file path] [--label name] [--kind shore|ship|desktop] [--lat DEG --lon DEG] [--opt-in-exact-location]\n  \
                   caelus-station run --udp 127.0.0.1:10110 --endpoint URL [--key-file path] [--batch-max 500] [--flush-ms 5000] [--once-batches N]\n  \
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
