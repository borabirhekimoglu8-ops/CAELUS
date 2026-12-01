//! Google DeepMind SatWeave / PARDIG, WeatherNext 2 Cyclones, and WMO WIS 2.0
//! Pure-Rust (`rumqttc`) MQTT pub/sub weather notification & 72h cyclone cone ingestion.

use crate::feeds::{default_cache_dir, write_bytes_atomic};
use rumqttc::{Client, Connection, Event, MqttOptions, Packet, QoS, TlsConfiguration, Transport};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::time::Duration;

pub const WIS2_DEFAULT_TOPIC: &str = "origin/a/wis2/#";
pub const WIS2_MARINE_WARNINGS_TOPIC: &str =
    "origin/a/wis2/+/data/core/weather/prediction/forecast/medium-range/probabilistic/#";

/// Google DeepMind SatWeave / PARDIG multi-instrument satellite assimilation frame.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SatWeavePardigObservation {
    pub cycle_id: String,
    pub valid_unix_s: u64,
    pub sensor_family: String,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub tcwv_kg_m2: f64,
    pub surface_wind_u_ms: f64,
    pub surface_wind_v_ms: f64,
    pub mslp_hpa: f64,
    pub ensemble_spread_sigma: f64,
}

/// WeatherNext 2 Cyclones ensemble member track point from T0 to T+72h.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct WeatherNext2TrackStep {
    pub lead_hour: u16,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub max_sustained_wind_kn: f64,
    pub central_pressure_hpa: f64,
    pub radius_34kt_nm: f64,
    pub spread_radius_nm: f64,
    pub strike_probability: f64,
}

/// Unified 72-hour cyclone / gale probability cone exported toward `world_4d` & `weather/` cache.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct WeatherNext2CycloneCone {
    pub storm_id: String,
    pub basin: String,
    pub model_name: String,
    pub issued_unix_s: u64,
    pub steps: Vec<WeatherNext2TrackStep>,
}

/// WMO WIS 2.0 GeoJSON MQTT notification payload (WMO WIS2 Notification Message v1.0).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Wis2NotificationMessage {
    pub id: String,
    pub pubtime: String,
    pub data_id: String,
    pub lat_deg: Option<f64>,
    pub lon_deg: Option<f64>,
    pub canonical_href: Option<String>,
    pub media_type: Option<String>,
}

/// Parses a WMO WIS 2.0 GeoJSON MQTT notification JSON payload.
pub fn parse_wis2_notification_json(raw: &str) -> Result<Wis2NotificationMessage, String> {
    let val: serde_json::Value =
        serde_json::from_str(raw).map_err(|e| format!("wis2 json parse: {e}"))?;
    let id = val
        .get("id")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "missing wis2 id".to_string())?
        .to_string();
    let props = val
        .get("properties")
        .ok_or_else(|| "missing wis2 properties".to_string())?;
    let pubtime = props
        .get("pubtime")
        .and_then(|v| v.as_str())
        .or_else(|| props.get("datetime").and_then(|v| v.as_str()))
        .unwrap_or("")
        .to_string();
    let data_id = props
        .get("data_id")
        .and_then(|v| v.as_str())
        .unwrap_or(&id)
        .to_string();

    let (lon_deg, lat_deg) = match val
        .get("geometry")
        .and_then(|g| g.get("coordinates"))
        .and_then(|c| c.as_array())
    {
        Some(coords) if coords.len() >= 2 => (coords[0].as_f64(), coords[1].as_f64()),
        _ => (None, None),
    };

    let (canonical_href, media_type) = match val.get("links").and_then(|l| l.as_array()) {
        Some(links) => {
            let chosen = links
                .iter()
                .find(|l| l.get("rel").and_then(|r| r.as_str()) == Some("canonical"))
                .or_else(|| links.first());
            match chosen {
                Some(link) => (
                    link.get("href")
                        .and_then(|h| h.as_str())
                        .map(str::to_string),
                    link.get("type")
                        .and_then(|t| t.as_str())
                        .map(str::to_string),
                ),
                None => (None, None),
            }
        }
        None => (None, None),
    };

    Ok(Wis2NotificationMessage {
        id,
        pubtime,
        data_id,
        lat_deg,
        lon_deg,
        canonical_href,
        media_type,
    })
}

/// Parses JSON array or wrapper object containing DeepMind SatWeave / PARDIG frames.
pub fn parse_satweave_pardig_json(raw: &str) -> Result<Vec<SatWeavePardigObservation>, String> {
    if let Ok(list) = serde_json::from_str::<Vec<SatWeavePardigObservation>>(raw) {
        return Ok(list);
    }
    #[derive(Deserialize)]
    struct Wrapper {
        observations: Vec<SatWeavePardigObservation>,
    }
    serde_json::from_str::<Wrapper>(raw)
        .map(|w| w.observations)
        .map_err(|e| format!("satweave json parse: {e}"))
}

/// Parses a WeatherNext 2 / Cyclones ensemble trajectory JSON document and clamps probabilities.
pub fn parse_weathernext2_cyclone_json(raw: &str) -> Result<WeatherNext2CycloneCone, String> {
    let mut cone: WeatherNext2CycloneCone =
        serde_json::from_str(raw).map_err(|e| format!("weathernext2 json parse: {e}"))?;
    cone.steps.sort_by_key(|s| s.lead_hour);
    for step in &mut cone.steps {
        step.lead_hour = step.lead_hour.min(72);
        step.strike_probability = step.strike_probability.clamp(0.0, 1.0);
        step.radius_34kt_nm = step.radius_34kt_nm.max(5.0);
        step.spread_radius_nm = step.spread_radius_nm.max(step.radius_34kt_nm * 0.5);
    }
    Ok(cone)
}

/// Builds `rumqttc` Pure-Rust MQTT options for WMO WIS 2.0 Global Broker connections.
#[must_use]
pub fn build_wis2_mqtt_options(
    client_id: &str,
    host: &str,
    port: u16,
    use_tls: bool,
) -> MqttOptions {
    let mut opts = MqttOptions::new(client_id, host, port);
    opts.set_keep_alive(Duration::from_secs(30));
    if use_tls {
        opts.set_transport(Transport::tls_with_config(TlsConfiguration::Native));
    }
    opts
}

/// Connects via Pure-Rust `rumqttc` to a WMO WIS 2.0 MQTT broker, subscribes to `topic`,
/// collects up to `max_messages` valid WIS 2.0 notifications within `max_events` polls.
pub fn collect_wis2_notifications_sync(
    opts: MqttOptions,
    topic: &str,
    max_messages: usize,
    max_events: usize,
) -> Result<Vec<Wis2NotificationMessage>, String> {
    let (client, mut connection): (Client, Connection) = Client::new(opts, 32);
    client
        .subscribe(topic, QoS::AtMostOnce)
        .map_err(|e| format!("wis2 subscribe failed: {e}"))?;

    let mut out = Vec::new();
    for event in connection.iter().take(max_events) {
        match event {
            Ok(Event::Incoming(Packet::Publish(pub_msg))) => {
                if let Ok(text) = std::str::from_utf8(&pub_msg.payload) {
                    if let Ok(parsed) = parse_wis2_notification_json(text) {
                        out.push(parsed);
                        if out.len() >= max_messages {
                            break;
                        }
                    }
                }
            }
            Ok(_) => {}
            Err(e) => {
                if !out.is_empty() {
                    break;
                }
                return Err(format!("wis2 mqtt connection error: {e}"));
            }
        }
    }
    let _ = client.disconnect();
    Ok(out)
}

/// Atomically persists cyclone / SatWeave weather artifacts into `data/offline_cache/weather/`.
pub fn persist_weather_cache_atomic(
    cache_root: Option<&Path>,
    filename: &str,
    payload: &[u8],
) -> Result<(), String> {
    let base = cache_root.unwrap_or(&default_cache_dir()).join("weather");
    let target = base.join(filename);
    write_bytes_atomic(&target, payload)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;

    fn read_remaining_len(stream: &mut std::net::TcpStream) -> usize {
        let mut mult = 1usize;
        let mut val = 0usize;
        let mut buf = [0u8; 1];
        loop {
            if stream.read_exact(&mut buf).is_err() {
                return val;
            }
            let b = buf[0] as usize;
            val += (b & 0x7f) * mult;
            if (b & 0x80) == 0 {
                break;
            }
            mult *= 128;
        }
        val
    }

    #[test]
    fn satweave_and_weathernext2_parse_and_atomic_cache_work() {
        let sw_raw = r#"[{
            "cycle_id": "20261115T00Z",
            "valid_unix_s": 1794700800,
            "sensor_family": "PARDIG-MetOp-ASCAT+MTG",
            "lat_deg": 37.5,
            "lon_deg": 26.2,
            "tcwv_kg_m2": 34.5,
            "surface_wind_u_ms": -8.4,
            "surface_wind_v_ms": 11.2,
            "mslp_hpa": 996.5,
            "ensemble_spread_sigma": 0.42
        }]"#;
        let obs = parse_satweave_pardig_json(sw_raw).expect("satweave parse");
        assert_eq!(obs.len(), 1);
        assert!((obs[0].mslp_hpa - 996.5).abs() < 1e-6);

        let wn_raw = r#"{
            "storm_id": "MED-CYC-09",
            "basin": "Eastern Mediterranean",
            "model_name": "DeepMind-WeatherNext2-Cyclones",
            "issued_unix_s": 1794700800,
            "steps": [
                {"lead_hour": 0, "lat_deg": 36.2, "lon_deg": 24.8, "max_sustained_wind_kn": 48.0, "central_pressure_hpa": 995.0, "radius_34kt_nm": 45.0, "spread_radius_nm": 35.0, "strike_probability": 0.95},
                {"lead_hour": 72, "lat_deg": 38.1, "lon_deg": 26.8, "max_sustained_wind_kn": 64.0, "central_pressure_hpa": 982.0, "radius_34kt_nm": 75.0, "spread_radius_nm": 95.0, "strike_probability": 0.68}
            ]
        }"#;
        let cone = parse_weathernext2_cyclone_json(wn_raw).expect("weathernext2 parse");
        assert_eq!(cone.steps.len(), 2);
        assert_eq!(cone.steps[1].lead_hour, 72);

        let tmp_dir = std::env::temp_dir().join("caelus_satweave_test_cache");
        let serialized = serde_json::to_vec(&cone).expect("serialize cone");
        persist_weather_cache_atomic(Some(&tmp_dir), "wn2_test.json", &serialized)
            .expect("atomic weather write");
        assert!(tmp_dir.join("weather/wn2_test.json").exists());
        let _ = std::fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn wmo_wis2_mqtt_rumqttc_pubsub_receives_geojson_notification() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind mqtt loopback");
        let port = listener.local_addr().expect("local addr").port();

        let wis2_payload = r#"{
            "id": "wis2-urn-wmo-aegean-2026-01",
            "type": "Feature",
            "geometry": { "type": "Point", "coordinates": [26.836, 38.196] },
            "properties": {
                "pubtime": "2026-11-15T05:00:00Z",
                "data_id": "wis2/tur/mgm/data/core/weather/aegean-gale-warn"
            },
            "links": [
                { "rel": "canonical", "href": "https://wis2.example.org/data/gale.bufr4", "type": "application/bufr" }
            ]
        }"#;
        let payload_bytes = wis2_payload.as_bytes().to_vec();

        let server = std::thread::spawn(move || {
            let (mut sock, _) = listener.accept().expect("accept client");
            let _ = sock.set_read_timeout(Some(Duration::from_secs(3)));

            // 1. Read CONNECT
            let mut hdr = [0u8; 1];
            if sock.read_exact(&mut hdr).is_ok() {
                let rlen = read_remaining_len(&mut sock);
                let mut body = vec![0u8; rlen];
                let _ = sock.read_exact(&mut body);
                // Send CONNACK (0x20, 0x02, 0x00, 0x00)
                let _ = sock.write_all(&[0x20, 0x02, 0x00, 0x00]);
            }

            // 2. Read SUBSCRIBE and extract Packet ID
            if sock.read_exact(&mut hdr).is_ok() {
                let rlen = read_remaining_len(&mut sock);
                let mut body = vec![0u8; rlen];
                let _ = sock.read_exact(&mut body);
                let pid_hi = body.first().copied().unwrap_or(0);
                let pid_lo = body.get(1).copied().unwrap_or(1);
                // Send SUBACK (0x90, 0x03, pid_hi, pid_lo, QoS0=0x00)
                let _ = sock.write_all(&[0x90, 0x03, pid_hi, pid_lo, 0x00]);

                // 3. Send PUBLISH QoS0 with WIS 2.0 GeoJSON payload
                let topic = b"origin/a/wis2/tur/mgm/gale";
                let mut publish_var = Vec::with_capacity(2 + topic.len() + payload_bytes.len());
                publish_var.extend_from_slice(&(topic.len() as u16).to_be_bytes());
                publish_var.extend_from_slice(topic);
                publish_var.extend_from_slice(&payload_bytes);

                let mut pkt = vec![0x30u8]; // PUBLISH QoS 0
                let mut rem = publish_var.len();
                loop {
                    let mut byte = (rem % 128) as u8;
                    rem /= 128;
                    if rem > 0 {
                        byte |= 0x80;
                    }
                    pkt.push(byte);
                    if rem == 0 {
                        break;
                    }
                }
                pkt.extend_from_slice(&publish_var);
                let _ = sock.write_all(&pkt);
            }
            std::thread::sleep(Duration::from_millis(80));
        });

        let opts = build_wis2_mqtt_options("caelus-test-wis2", "127.0.0.1", port, false);
        let msgs = collect_wis2_notifications_sync(opts, WIS2_DEFAULT_TOPIC, 1, 16)
            .expect("collect wis2 mqtt message");
        let _ = server.join();

        assert_eq!(msgs.len(), 1);
        assert_eq!(msgs[0].id, "wis2-urn-wmo-aegean-2026-01");
        assert!((msgs[0].lat_deg.unwrap_or(0.0) - 38.196).abs() < 1e-6);
        assert!(msgs[0]
            .canonical_href
            .as_deref()
            .unwrap_or("")
            .contains("gale.bufr4"));
    }
}
