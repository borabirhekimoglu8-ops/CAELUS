use caelus_station::{
    build_ingest_sign_message, build_signed_register_payload, check_station_release_from_url,
    classify_nmea_aivdm_line, post_register_with_session, sha256_hex,
    start_station_forwarder_with_deps, station_release_manifest_url, AtomicFileSeqStore,
    ForwarderConfig, InMemorySeqStore, IngestBatchPayload, IngestTransport, NmeaLineVerdict,
    RawHttpOutcome, SeqStore, SerialOpener, SourceState, StationError, StationIdentity,
    StationSource, DEFAULT_FLUSH_MS, DEFAULT_SERIAL_BAUD,
};
use flate2::read::GzDecoder;
use std::collections::VecDeque;
use std::future::Future;
use std::io::{self, Read};
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, UdpSocket};
use zeroize::Zeroizing;

const SENTENCE_A: &str = "!AIVDM,1,1,,B,177KQJ5000G?tO`K>RA1wUbN0TKH,0*5C";
const SENTENCE_B: &str = "!AIVDM,1,1,,A,13u?etPv2;0n:dDPwUM1U1Cb069D,0*24";
const SENTENCE_BAD_CS: &str = "!AIVDM,1,1,,B,177KQJ5000G?tO`K>RA1wUbN0TKH,0*00";
const SENTENCE_GPS: &str = "$GPGGA,123519,4807.038,N,01131.000,E,1,08,0.9,545.4,M,46.9,M,,*47";

static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

fn fresh_temp_dir(tag: &str) -> PathBuf {
    let n = TMP_COUNTER.fetch_add(1, Ordering::SeqCst);
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let dir = std::env::temp_dir().join(format!(
        "caelus-station-c11-{tag}-{}-{n}-{nanos}",
        std::process::id()
    ));
    std::fs::create_dir_all(&dir).expect("create temp dir");
    dir
}

struct MockTransport {
    outcomes: Mutex<VecDeque<Result<RawHttpOutcome, StationError>>>,
    received: Mutex<Vec<(tokio::time::Instant, IngestBatchPayload)>>,
    identity_for_verify: Option<StationIdentity>,
}

impl MockTransport {
    fn new(
        outcomes: Vec<Result<RawHttpOutcome, StationError>>,
        identity_for_verify: Option<StationIdentity>,
    ) -> Self {
        Self {
            outcomes: Mutex::new(outcomes.into()),
            received: Mutex::new(Vec::new()),
            identity_for_verify,
        }
    }

    fn received_batches(&self) -> Vec<(tokio::time::Instant, IngestBatchPayload)> {
        self.received.lock().expect("lock received").clone()
    }
}

impl IngestTransport for MockTransport {
    fn send_batch<'a>(
        &'a self,
        _endpoint_base: &'a str,
        payload: &'a IngestBatchPayload,
    ) -> Pin<Box<dyn Future<Output = Result<RawHttpOutcome, StationError>> + Send + 'a>> {
        let now = tokio::time::Instant::now();
        if let Some(ref id) = self.identity_for_verify {
            let joined = payload.sentences.join("\n");
            let msg = build_ingest_sign_message(
                &payload.station_id,
                &payload.station_clock_utc,
                payload.seq,
                &sha256_hex(joined.as_bytes()),
            );
            id.verify_hex(msg.as_bytes(), &payload.signature_hex)
                .expect("every sent batch must have a valid Ed25519 signature");
        }
        self.received
            .lock()
            .expect("lock received")
            .push((now, payload.clone()));
        let next = self
            .outcomes
            .lock()
            .expect("lock outcomes")
            .pop_front()
            .unwrap_or_else(|| {
                Ok(RawHttpOutcome {
                    status: 200,
                    retry_after_secs: None,
                    body: format!(r#"{{"ok":true,"seq":{}}}"#, payload.seq),
                })
            });
        Box::pin(async move { next })
    }
}

struct DynamicOutageTransport {
    online_at: tokio::time::Instant,
    identity: StationIdentity,
    attempts: Mutex<Vec<(tokio::time::Instant, u16, IngestBatchPayload)>>,
}

impl IngestTransport for DynamicOutageTransport {
    fn send_batch<'a>(
        &'a self,
        _endpoint_base: &'a str,
        payload: &'a IngestBatchPayload,
    ) -> Pin<Box<dyn Future<Output = Result<RawHttpOutcome, StationError>> + Send + 'a>> {
        let now = tokio::time::Instant::now();
        let joined = payload.sentences.join("\n");
        let msg = build_ingest_sign_message(
            &payload.station_id,
            &payload.station_clock_utc,
            payload.seq,
            &sha256_hex(joined.as_bytes()),
        );
        self.identity
            .verify_hex(msg.as_bytes(), &payload.signature_hex)
            .expect("re-signed batch signature must verify");
        let online = now >= self.online_at;
        let status = if online { 200 } else { 503 };
        self.attempts
            .lock()
            .expect("lock attempts")
            .push((now, status, payload.clone()));
        let outcome = if online {
            RawHttpOutcome {
                status: 200,
                retry_after_secs: None,
                body: format!(r#"{{"ok":true,"seq":{}}}"#, payload.seq),
            }
        } else {
            RawHttpOutcome {
                status: 503,
                retry_after_secs: None,
                body: r#"{"ok":false,"error":"OFFLINE"}"#.to_string(),
            }
        };
        Box::pin(async move { Ok(outcome) })
    }
}

struct MockSerialOpener {
    mode: MockSerialMode,
}

enum MockSerialMode {
    PermissionDenied,
    StreamThenUnplug(Vec<u8>),
}

struct StreamThenUnplugReader {
    data: Vec<u8>,
    pos: usize,
    emitted_eof_err: bool,
}

impl Read for StreamThenUnplugReader {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if self.pos < self.data.len() {
            let n = (self.data.len() - self.pos).min(buf.len());
            buf[..n].copy_from_slice(&self.data[self.pos..self.pos + n]);
            self.pos += n;
            Ok(n)
        } else if !self.emitted_eof_err {
            self.emitted_eof_err = true;
            Err(io::Error::new(
                io::ErrorKind::BrokenPipe,
                "USB AIS receiver unplugged",
            ))
        } else {
            Ok(0)
        }
    }
}

impl SerialOpener for MockSerialOpener {
    fn open(&self, port_name: &str, _baud_rate: u32) -> Result<Box<dyn Read + Send>, StationError> {
        match &self.mode {
            MockSerialMode::PermissionDenied => {
                Err(StationError::PortInUse(format!("{port_name} already open")))
            }
            MockSerialMode::StreamThenUnplug(bytes) => Ok(Box::new(StreamThenUnplugReader {
                data: bytes.clone(),
                pos: 0,
                emitted_eof_err: false,
            })),
        }
    }
}

async fn send_udp(port: u16, line: &str) {
    let sock = UdpSocket::bind("127.0.0.1:0").await.expect("bind sender");
    let wire = format!("{line}\r\n");
    sock.send_to(wire.as_bytes(), format!("127.0.0.1:{port}"))
        .await
        .expect("send udp");
}

type MockHttpResponse = (u16, String, Vec<(String, String)>);
type CapturedHttpRequest = (String, String, Vec<u8>);

async fn spawn_one_shot_http_server(
    responses: Vec<MockHttpResponse>,
) -> (String, Arc<Mutex<Vec<CapturedHttpRequest>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind http");
    let addr = listener.local_addr().expect("http addr");
    let captured: Arc<Mutex<Vec<CapturedHttpRequest>>> = Arc::new(Mutex::new(Vec::new()));
    let captured_bg = Arc::clone(&captured);
    let queue = Arc::new(Mutex::new(VecDeque::from(responses)));
    tokio::spawn(async move {
        loop {
            let Ok((mut stream, _)) = listener.accept().await else {
                break;
            };
            let mut raw = Vec::new();
            let mut tmp = [0u8; 4096];
            let mut header_end = None;
            let mut content_len = 0usize;
            while let Ok(n) = stream.read(&mut tmp).await {
                if n == 0 {
                    break;
                }
                raw.extend_from_slice(&tmp[..n]);
                if header_end.is_none() {
                    if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
                        header_end = Some(pos + 4);
                        let hdr_txt = String::from_utf8_lossy(&raw[..pos]);
                        for line in hdr_txt.lines() {
                            if let Some((k, v)) = line.split_once(':') {
                                if k.eq_ignore_ascii_case("content-length") {
                                    content_len = v.trim().parse().unwrap_or(0);
                                }
                            }
                        }
                    }
                }
                if let Some(end) = header_end {
                    if raw.len() >= end + content_len {
                        break;
                    }
                }
            }
            let end = header_end.unwrap_or(raw.len());
            let hdr_txt = String::from_utf8_lossy(&raw[..end]).into_owned();
            let first_line = hdr_txt.lines().next().unwrap_or("").to_string();
            let body = raw[end..].to_vec();
            captured_bg
                .lock()
                .expect("capture lock")
                .push((first_line, hdr_txt, body));

            let (status, resp_body, extra_headers) = queue
                .lock()
                .expect("queue lock")
                .pop_front()
                .unwrap_or_else(|| (200, r#"{"ok":true}"#.to_string(), vec![]));
            let reason = match status {
                200 => "OK",
                201 => "Created",
                404 => "Not Found",
                409 => "Conflict",
                429 => "Too Many Requests",
                503 => "Service Unavailable",
                _ => "Status",
            };
            let mut resp = format!(
                "HTTP/1.1 {status} {reason}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n",
                resp_body.len()
            );
            for (k, v) in extra_headers {
                resp.push_str(&format!("{k}: {v}\r\n"));
            }
            resp.push_str("\r\n");
            resp.push_str(&resp_body);
            let _ = stream.write_all(resp.as_bytes()).await;
            let _ = stream.shutdown().await;
        }
    });
    (format!("http://{addr}"), captured)
}

#[test]
fn s3_default_flush_is_at_least_10_seconds_and_serial_baud_is_38400() {
    let cfg = ForwarderConfig::default();
    assert!(
        cfg.flush_ms >= 10_000,
        "S3: default flush must be >= 10_000 ms to stay well below anonymous 12/min limit, got {}",
        cfg.flush_ms
    );
    assert_eq!(cfg.flush_ms, DEFAULT_FLUSH_MS);
    assert_eq!(DEFAULT_SERIAL_BAUD, 38_400);
}

#[test]
fn s5_sealed_v2_key_file_hides_plaintext_seed_and_loads_legacy_v1() {
    let dir = fresh_temp_dir("s5");
    let key_path = dir.join("station-key.json");
    let seed = Zeroizing::new([0x5Au8; 32]);
    let orig = StationIdentity::from_seed(seed);
    let seed_hex = hex::encode(&orig.seed_bytes()[..]);

    orig.save(&key_path).expect("save sealed v2 key");
    let raw_on_disk = std::fs::read_to_string(&key_path).expect("read key file");
    assert!(
        !raw_on_disk.contains(&seed_hex),
        "S5: key file on disk must not store raw seed_hex in plaintext"
    );
    assert!(raw_on_disk.contains(r#""version": 2"#));

    let reloaded = StationIdentity::load(&key_path).expect("load sealed v2 key");
    assert_eq!(reloaded.station_id, orig.station_id);
    assert_eq!(reloaded.pubkey_hex, orig.pubkey_hex);
    assert_eq!(&reloaded.seed_bytes()[..], &orig.seed_bytes()[..]);

    // Legacy v1 key file must still load for existing Linux stations & C1.2 migration
    let legacy_path = dir.join("legacy-v1-key.json");
    orig.export_portable_key_file(&legacy_path)
        .expect("export portable v1");
    let legacy_loaded = StationIdentity::load(&legacy_path).expect("load v1 key");
    assert_eq!(legacy_loaded.station_id, orig.station_id);
    assert_eq!(&legacy_loaded.seed_bytes()[..], &orig.seed_bytes()[..]);
}

#[tokio::test]
async fn s4_post_register_with_session_sends_cookie_header() {
    let (base, captured) = spawn_one_shot_http_server(vec![(
        201,
        r#"{"ok":true,"station_id":"stn_test","linked_company":true}"#.to_string(),
        vec![],
    )])
    .await;
    let id = StationIdentity::generate();
    let payload = build_signed_register_payload(
        &id,
        Some("Desk".into()),
        "desktop",
        None,
        "2026-12-22T00:00:00Z",
    )
    .expect("register payload");
    let client = reqwest::Client::new();
    let resp = post_register_with_session(&client, &base, &payload, Some("caelus_sid=tok_abc123"))
        .await
        .expect("register ok");
    assert_eq!(resp["linked_company"], serde_json::json!(true));

    let reqs = captured.lock().expect("lock");
    assert_eq!(reqs.len(), 1);
    assert!(
        reqs[0]
            .1
            .to_ascii_lowercase()
            .contains("cookie: caelus_sid=tok_abc123"),
        "expected Cookie header, got:\n{}",
        reqs[0].1
    );
}

#[tokio::test]
async fn s6_check_update_targets_station_release_tag_and_ignores_data_releases_or_404() {
    let url = station_release_manifest_url("borabirhekimoglu8-ops/CAELUS");
    assert!(
        !url.contains("/releases/latest"),
        "S6: check-update must never call /releases/latest: {url}"
    );
    assert!(url.contains("station-stable"));

    let (base, _captured) = spawn_one_shot_http_server(vec![
        (404, r#"{"message":"Not Found"}"#.to_string(), vec![]),
        (
            200,
            r#"{"tag_name":"sea-layers-latest","html_url":"https://example.test/sea-layers"}"#
                .to_string(),
            vec![],
        ),
        (
            200,
            r#"{"tag_name":"caelus-station-v0.4.0","version":"0.4.0","url":"https://example.test/0.4.0"}"#
                .to_string(),
            vec![],
        ),
        (
            200,
            r#"{"tag_name":"caelus-station-v0.5.0","version":"0.5.0","url":"https://example.test/0.5.0"}"#
                .to_string(),
            vec![],
        ),
    ])
    .await;

    let client = reqwest::Client::new();
    let r_404 = check_station_release_from_url(&client, &format!("{base}/1"), "0.4.0")
        .await
        .expect("404 is clean no-update");
    assert!(!r_404.update_available);

    let r_data = check_station_release_from_url(&client, &format!("{base}/2"), "0.4.0")
        .await
        .expect("non-station tag ignored");
    assert!(!r_data.update_available);

    let r_same = check_station_release_from_url(&client, &format!("{base}/3"), "0.4.0")
        .await
        .expect("same version");
    assert!(!r_same.update_available);

    let r_new = check_station_release_from_url(&client, &format!("{base}/4"), "0.4.0")
        .await
        .expect("newer version");
    assert!(r_new.update_available);
    assert_eq!(r_new.latest_tag, "caelus-station-v0.5.0");
}

#[tokio::test]
async fn s1_persists_seq_across_restarts_and_recovers_once_from_409_last_seq() {
    let dir = fresh_temp_dir("s1");
    let state_path = dir.join("station.seq.json");
    let id = StationIdentity::generate();

    // Part A: Run #1 sends seq=1 and persists next_seq=2 atomically; Run #2 resumes at seq=2
    let transport1 = Arc::new(MockTransport::new(vec![], Some(id.clone())));
    let store1: Arc<dyn SeqStore> = Arc::new(AtomicFileSeqStore::new(state_path.clone()));
    let cfg1 = ForwarderConfig {
        endpoint_base: "http://127.0.0.1:1".into(),
        source: StationSource::Udp {
            bind_addr: "127.0.0.1:0".into(),
            allow_non_loopback: false,
        },
        flush_ms: 80,
        base_retry_ms: 50,
        once_batches: Some(1),
        ..ForwarderConfig::default()
    };
    let h1 = start_station_forwarder_with_deps(
        id.clone(),
        cfg1,
        store1,
        transport1.clone(),
        Arc::new(caelus_station::DefaultSerialOpener),
    )
    .await
    .expect("start run 1");
    let udp1 = h1.local_udp_addr().expect("udp1").port();
    send_udp(udp1, SENTENCE_A).await;
    h1.wait_stopped().await;
    assert_eq!(transport1.received_batches().len(), 1);
    assert_eq!(transport1.received_batches()[0].1.seq, 1);

    let store2: Arc<dyn SeqStore> = Arc::new(AtomicFileSeqStore::new(state_path.clone()));
    assert_eq!(store2.load_next_seq().expect("load seq"), 2);
    let transport2 = Arc::new(MockTransport::new(vec![], Some(id.clone())));
    let cfg2 = ForwarderConfig {
        endpoint_base: "http://127.0.0.1:1".into(),
        source: StationSource::Udp {
            bind_addr: "127.0.0.1:0".into(),
            allow_non_loopback: false,
        },
        flush_ms: 80,
        base_retry_ms: 50,
        once_batches: Some(1),
        ..ForwarderConfig::default()
    };
    let h2 = start_station_forwarder_with_deps(
        id.clone(),
        cfg2,
        store2,
        transport2.clone(),
        Arc::new(caelus_station::DefaultSerialOpener),
    )
    .await
    .expect("start run 2");
    let udp2 = h2.local_udp_addr().expect("udp2").port();
    send_udp(udp2, SENTENCE_B).await;
    h2.wait_stopped().await;
    assert_eq!(transport2.received_batches().len(), 1);
    assert_eq!(transport2.received_batches()[0].1.seq, 2);

    // Part B: Lost seq file -> 409 NON_MONOTONIC_SEQ with last_seq=41 -> recovers once to seq=42
    let fresh_state = dir.join("recovered.seq.json");
    let store3: Arc<dyn SeqStore> = Arc::new(AtomicFileSeqStore::new(fresh_state.clone()));
    let transport3 = Arc::new(MockTransport::new(
        vec![
            Ok(RawHttpOutcome {
                status: 409,
                retry_after_secs: None,
                body: r#"{"ok":false,"error":"REPLAY_DETECTED","reason":"NON_MONOTONIC_SEQ","last_seq":41}"#.into(),
            }),
            Ok(RawHttpOutcome {
                status: 200,
                retry_after_secs: None,
                body: r#"{"ok":true,"seq":42}"#.into(),
            }),
        ],
        Some(id.clone()),
    ));
    let cfg3 = ForwarderConfig {
        endpoint_base: "http://127.0.0.1:1".into(),
        source: StationSource::Udp {
            bind_addr: "127.0.0.1:0".into(),
            allow_non_loopback: false,
        },
        flush_ms: 80,
        base_retry_ms: 50,
        once_batches: Some(1),
        ..ForwarderConfig::default()
    };
    let h3 = start_station_forwarder_with_deps(
        id.clone(),
        cfg3,
        store3,
        transport3.clone(),
        Arc::new(caelus_station::DefaultSerialOpener),
    )
    .await
    .expect("start run 3");
    let udp3 = h3.local_udp_addr().expect("udp3").port();
    send_udp(udp3, SENTENCE_A).await;
    h3.wait_stopped().await;

    let batches3 = transport3.received_batches();
    assert_eq!(batches3.len(), 2);
    assert_eq!(batches3[0].1.seq, 1);
    assert_eq!(batches3[1].1.seq, 42);
    assert_eq!(batches3[1].1.sentences, vec![SENTENCE_A.to_string()]);
    assert_eq!(h3.snapshot().seq_resyncs_409, 1);
    assert_eq!(
        AtomicFileSeqStore::new(fresh_state)
            .load_next_seq()
            .expect("persisted seq"),
        43
    );
}

#[tokio::test(start_paused = true)]
async fn s2_ten_minutes_offline_caps_queue_drops_expired_resigns_and_delivers_fresh() {
    let id = StationIdentity::generate();
    let start = tokio::time::Instant::now();
    let transport = Arc::new(DynamicOutageTransport {
        online_at: start + Duration::from_secs(600),
        identity: id.clone(),
        attempts: Mutex::new(Vec::new()),
    });
    let cfg = ForwarderConfig {
        endpoint_base: "http://127.0.0.1:1".into(),
        source: StationSource::Udp {
            bind_addr: "127.0.0.1:0".into(),
            allow_non_loopback: false,
        },
        batch_max: 2, // full batch triggers immediate attempt on outage -> must NOT crash
        flush_ms: 10_000,
        max_queue_sentences: 5,
        max_sentence_age: Duration::from_secs(180),
        base_retry_ms: 1_000,
        max_retry_ms: 60_000,
        contribute_enabled: true,
        ..ForwarderConfig::default()
    };
    let h = start_station_forwarder_with_deps(
        id,
        cfg,
        Arc::new(InMemorySeqStore::new(1)),
        transport.clone(),
        Arc::new(caelus_station::DefaultSerialOpener),
    )
    .await
    .expect("start");

    // Feed 7 sentences at t=0 -> queue caps at 5, dropping oldest 2 immediately
    for _ in 0..7 {
        h.inject_line_for_test(SENTENCE_A);
    }
    tokio::task::yield_now().await;

    // Advance through 585s of offline 503s -> old 5 sentences exceed 180s age and are dropped, never sent stale
    for _ in 0..11 {
        tokio::time::advance(Duration::from_secs(50)).await;
        tokio::task::yield_now().await;
    }
    tokio::time::advance(Duration::from_secs(35)).await;
    tokio::task::yield_now().await;

    // Feed 2 fresh sentences at t=585s (still offline, 15s before recovery at t=600s)
    h.inject_line_for_test(SENTENCE_B);
    h.inject_line_for_test(SENTENCE_B);
    tokio::task::yield_now().await;
    // Advance past t=600s and past max 60s backoff so retry fires while sentences are still fresh (< 180s)
    for _ in 0..8 {
        tokio::time::advance(Duration::from_secs(10)).await;
        tokio::task::yield_now().await;
    }

    let snap = h.snapshot();
    assert_eq!(snap.dropped_queue_full, 2);
    assert_eq!(snap.dropped_expired_age, 5);
    assert_eq!(snap.accepted_sentences_total, 2);
    assert_eq!(snap.waiting_sentences, 0);

    let accepted: Vec<_> = transport
        .attempts
        .lock()
        .expect("lock")
        .iter()
        .filter(|(_, st, _)| *st == 200)
        .cloned()
        .collect();
    assert_eq!(accepted.len(), 1);
    assert_eq!(accepted[0].2.sentences, vec![SENTENCE_B, SENTENCE_B]);
    h.flush_and_stop(Duration::from_secs(1))
        .await
        .expect("stop");
}

#[tokio::test(start_paused = true)]
async fn s3_429_honours_retry_after_and_delivers_without_loss() {
    let id = StationIdentity::generate();
    let transport = Arc::new(MockTransport::new(
        vec![
            Ok(RawHttpOutcome {
                status: 429,
                retry_after_secs: Some(60),
                body: r#"{"ok":false,"error":"STATION_RATE_LIMITED"}"#.into(),
            }),
            Ok(RawHttpOutcome {
                status: 200,
                retry_after_secs: None,
                body: r#"{"ok":true,"seq":1}"#.into(),
            }),
        ],
        Some(id.clone()),
    ));
    let cfg = ForwarderConfig {
        endpoint_base: "http://127.0.0.1:1".into(),
        source: StationSource::Udp {
            bind_addr: "127.0.0.1:0".into(),
            allow_non_loopback: false,
        },
        batch_max: 1,
        flush_ms: 10_000,
        max_sentence_age: Duration::from_secs(240),
        base_retry_ms: 1_000,
        max_retry_ms: 60_000,
        contribute_enabled: true,
        ..ForwarderConfig::default()
    };
    let h = start_station_forwarder_with_deps(
        id,
        cfg,
        Arc::new(InMemorySeqStore::new(1)),
        transport.clone(),
        Arc::new(caelus_station::DefaultSerialOpener),
    )
    .await
    .expect("start");

    h.inject_line_for_test(SENTENCE_A);
    tokio::time::advance(Duration::from_millis(50)).await;
    tokio::task::yield_now().await;
    assert_eq!(transport.received_batches().len(), 1);
    assert_eq!(h.snapshot().rate_limited_429_total, 1);
    assert_eq!(h.snapshot().waiting_sentences, 1);

    // At +30s (still inside Retry-After: 60s), must NOT have retried yet
    tokio::time::advance(Duration::from_secs(30)).await;
    tokio::task::yield_now().await;
    assert_eq!(transport.received_batches().len(), 1);

    // After +35s more (total 65s >= 60s), retry succeeds and queue clears
    tokio::time::advance(Duration::from_secs(35)).await;
    tokio::task::yield_now().await;
    assert_eq!(transport.received_batches().len(), 2);
    assert_eq!(h.snapshot().accepted_sentences_total, 1);
    assert_eq!(h.snapshot().waiting_sentences, 0);
    h.flush_and_stop(Duration::from_secs(1))
        .await
        .expect("stop");
}

#[tokio::test]
async fn listen_only_counts_checksum_failures_and_sends_zero_http_until_enabled() {
    assert_eq!(
        classify_nmea_aivdm_line(SENTENCE_BAD_CS),
        NmeaLineVerdict::ChecksumFailed
    );
    assert_eq!(
        classify_nmea_aivdm_line(SENTENCE_GPS),
        NmeaLineVerdict::IgnoredOther
    );

    let id = StationIdentity::generate();
    let transport = Arc::new(MockTransport::new(vec![], Some(id.clone())));
    let cfg = ForwarderConfig {
        endpoint_base: "http://127.0.0.1:1".into(),
        source: StationSource::Udp {
            bind_addr: "127.0.0.1:0".into(),
            allow_non_loopback: false,
        },
        flush_ms: 80,
        contribute_enabled: false,
        ..ForwarderConfig::default()
    };
    let h = start_station_forwarder_with_deps(
        id,
        cfg,
        Arc::new(InMemorySeqStore::new(1)),
        transport.clone(),
        Arc::new(caelus_station::DefaultSerialOpener),
    )
    .await
    .expect("start listen-only");

    let udp = h.local_udp_addr().expect("udp").port();
    send_udp(udp, SENTENCE_A).await;
    send_udp(udp, SENTENCE_B).await;
    send_udp(udp, SENTENCE_BAD_CS).await;
    send_udp(udp, SENTENCE_GPS).await;
    tokio::time::sleep(Duration::from_millis(220)).await;

    let snap = h.snapshot();
    assert_eq!(snap.valid_sentences_total, 2);
    assert_eq!(snap.sentences_per_minute, 2);
    assert_eq!(snap.checksum_failed_total, 1);
    assert_eq!(snap.waiting_sentences, 0);
    assert_eq!(transport.received_batches().len(), 0);
    let heard = h.recent_sentences_since(0, 10);
    assert_eq!(heard.len(), 2);

    // Enable contribution: only newly arriving sentences are sent
    h.set_contribute(true);
    send_udp(udp, SENTENCE_A).await;
    tokio::time::sleep(Duration::from_millis(220)).await;
    assert_eq!(transport.received_batches().len(), 1);
    assert_eq!(
        transport.received_batches()[0].1.sentences,
        vec![SENTENCE_A.to_string()]
    );
    h.flush_and_stop(Duration::from_secs(1))
        .await
        .expect("stop");
}

#[tokio::test]
async fn udp_port_in_use_non_loopback_guard_and_usb_serial_unplug_and_busy() {
    let id = StationIdentity::generate();
    let transport = Arc::new(MockTransport::new(vec![], Some(id.clone())));

    // 1. Non-loopback UDP refused unless explicitly allowed
    let non_loop_cfg = ForwarderConfig {
        endpoint_base: "http://127.0.0.1:1".into(),
        source: StationSource::Udp {
            bind_addr: "0.0.0.0:10110".into(),
            allow_non_loopback: false,
        },
        ..ForwarderConfig::default()
    };
    let err = match start_station_forwarder_with_deps(
        id.clone(),
        non_loop_cfg,
        Arc::new(InMemorySeqStore::new(1)),
        transport.clone(),
        Arc::new(caelus_station::DefaultSerialOpener),
    )
    .await
    {
        Ok(_) => panic!("expected NonLoopbackRefused"),
        Err(e) => e,
    };
    assert!(matches!(err, StationError::NonLoopbackRefused(_)));

    // 2. UDP port already in use
    let busy_sock = UdpSocket::bind("127.0.0.1:0").await.expect("hold port");
    let busy_addr = busy_sock.local_addr().expect("busy addr").to_string();
    let busy_cfg = ForwarderConfig {
        endpoint_base: "http://127.0.0.1:1".into(),
        source: StationSource::Udp {
            bind_addr: busy_addr,
            allow_non_loopback: false,
        },
        ..ForwarderConfig::default()
    };
    let err_udp = match start_station_forwarder_with_deps(
        id.clone(),
        busy_cfg,
        Arc::new(InMemorySeqStore::new(1)),
        transport.clone(),
        Arc::new(caelus_station::DefaultSerialOpener),
    )
    .await
    {
        Ok(_) => panic!("expected PortInUse"),
        Err(e) => e,
    };
    assert!(matches!(err_udp, StationError::PortInUse(_)));
    drop(busy_sock);

    // 3. Serial port already in use
    let serial_busy_cfg = ForwarderConfig {
        endpoint_base: "http://127.0.0.1:1".into(),
        source: StationSource::Serial {
            port_name: "COM9".into(),
            baud_rate: DEFAULT_SERIAL_BAUD,
        },
        ..ForwarderConfig::default()
    };
    let err_ser = match start_station_forwarder_with_deps(
        id.clone(),
        serial_busy_cfg,
        Arc::new(InMemorySeqStore::new(1)),
        transport.clone(),
        Arc::new(MockSerialOpener {
            mode: MockSerialMode::PermissionDenied,
        }),
    )
    .await
    {
        Ok(_) => panic!("expected serial PortInUse"),
        Err(e) => e,
    };
    assert!(matches!(err_ser, StationError::PortInUse(_)));

    // 4. USB serial receiver unplugged mid-stream: delivers captured sentences & reports USB_UNPLUGGED
    let stream_bytes = format!("{SENTENCE_A}\r\n{SENTENCE_B}\r\n").into_bytes();
    let serial_unplug_cfg = ForwarderConfig {
        endpoint_base: "http://127.0.0.1:1".into(),
        source: StationSource::Serial {
            port_name: "COM4".into(),
            baud_rate: DEFAULT_SERIAL_BAUD,
        },
        flush_ms: 80,
        contribute_enabled: true,
        ..ForwarderConfig::default()
    };
    let serial_transport = Arc::new(MockTransport::new(vec![], Some(id.clone())));
    let h = start_station_forwarder_with_deps(
        id,
        serial_unplug_cfg,
        Arc::new(InMemorySeqStore::new(1)),
        serial_transport.clone(),
        Arc::new(MockSerialOpener {
            mode: MockSerialMode::StreamThenUnplug(stream_bytes),
        }),
    )
    .await
    .expect("start serial");

    tokio::time::sleep(Duration::from_millis(250)).await;
    let snap = h.snapshot();
    assert_eq!(snap.source_state, SourceState::Disconnected);
    assert_eq!(snap.source_error_code.as_deref(), Some("USB_UNPLUGGED"));
    assert_eq!(snap.accepted_sentences_total, 2);
    h.flush_and_stop(Duration::from_secs(1))
        .await
        .expect("stop");
}

#[tokio::test]
async fn real_http_short_outage_retains_batch_and_delivers_gzip_on_recovery() {
    let calls = Arc::new(AtomicUsize::new(0));
    let (base, captured) = spawn_one_shot_http_server(vec![
        (503, r#"{"ok":false,"error":"TEMP"}"#.into(), vec![]),
        (200, r#"{"ok":true,"seq":1}"#.into(), vec![]),
    ])
    .await;
    let _ = calls;
    let id = StationIdentity::generate();
    let cfg = ForwarderConfig {
        endpoint_base: base,
        source: StationSource::Udp {
            bind_addr: "127.0.0.1:0".into(),
            allow_non_loopback: false,
        },
        batch_max: 1,
        flush_ms: 100,
        base_retry_ms: 80,
        max_retry_ms: 200,
        once_batches: Some(1),
        ..ForwarderConfig::default()
    };
    let h = caelus_station::start_station_forwarder(
        id,
        cfg,
        Arc::new(InMemorySeqStore::new(1)),
        reqwest::Client::new(),
    )
    .await
    .expect("start");
    let udp = h.local_udp_addr().expect("udp").port();
    send_udp(udp, SENTENCE_A).await;
    h.wait_stopped().await;

    let reqs = captured.lock().expect("lock");
    assert_eq!(
        reqs.len(),
        2,
        "must retry once after 503 and succeed on 2nd attempt"
    );
    let mut dec = GzDecoder::new(&reqs[1].2[..]);
    let mut raw = String::new();
    dec.read_to_string(&mut raw).expect("gunzip");
    let batch: IngestBatchPayload = serde_json::from_str(&raw).expect("parse batch");
    assert_eq!(batch.seq, 1);
    assert_eq!(batch.sentences, vec![SENTENCE_A.to_string()]);
}
