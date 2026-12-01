//! Tactical Edge Autonomy, `Anduril Lattice` Protobuf Sensor Contract, `Shield AI`
//! GPS-Denied Dead-Reckoning, Direct `iroh` QUIC P2P Mesh, & `RFC 9171 DTN` Store-and-Forward.

use iroh::{endpoint::presets, Endpoint};
use prost::Message;
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;

pub const CAELUS_DTN_ALPN: &[u8] = b"caelus/dtn-bpv7/1";

/// Anduril Lattice-compatible entity track contract serialized with `prost` Protobuf.
#[derive(Clone, PartialEq, Message)]
pub struct LatticeEntityTrack {
    #[prost(string, tag = "1")]
    pub entity_id: String,
    #[prost(sfixed32, tag = "2")]
    pub lat_e7: i32,
    #[prost(sfixed32, tag = "3")]
    pub lon_e7: i32,
    #[prost(int32, tag = "4")]
    pub hae_cm: i32,
    #[prost(sint32, tag = "5")]
    pub vn_cms: i32,
    #[prost(sint32, tag = "6")]
    pub ve_cms: i32,
    #[prost(string, tag = "7")]
    pub sensor_source: String,
    #[prost(string, tag = "8")]
    pub threat_classification: String,
    #[prost(uint64, tag = "9")]
    pub timestamp_ms: u64,
}

#[must_use]
pub fn encode_lattice_track_proto(track: &LatticeEntityTrack) -> Vec<u8> {
    track.encode_to_vec()
}

pub fn decode_lattice_track_proto(bytes: &[u8]) -> Result<LatticeEntityTrack, String> {
    LatticeEntityTrack::decode(bytes).map_err(|e| format!("protobuf decode error: {e}"))
}

/// Shield AI-inspired GPS-denied dead-reckoning state using IMU heading + DVL velocity + depth contour.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DeadReckoningState {
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub heading_deg: f64,
    pub speed_ms: f64,
    pub drift_sigma_m: f64,
    pub gnss_denied_elapsed_s: u64,
    pub bathymetry_matched_lock: bool,
}

/// Advances GPS-denied dead-reckoning by `dt_s` seconds under IMU + Doppler Velocity Log inputs.
#[must_use]
pub fn step_gps_denied_dead_reckoning(
    prev: &DeadReckoningState,
    imu_heading_deg: f64,
    dvl_speed_ms: f64,
    dt_s: u64,
    bathymetry_matched: bool,
) -> DeadReckoningState {
    let dt_f = dt_s as f64;
    let spd = dvl_speed_ms.clamp(0.0, 35.0);
    let hdg_rad = imu_heading_deg.to_radians();
    let dist_m = spd * dt_f;

    let d_north_m = dist_m * hdg_rad.cos();
    let d_east_m = dist_m * hdg_rad.sin();

    let meters_per_deg_lat = 111_132.0;
    let cos_lat = prev.lat_deg.to_radians().cos().abs().max(0.1);
    let next_lat = prev.lat_deg + d_north_m / meters_per_deg_lat;
    let next_lon = prev.lon_deg + d_east_m / (meters_per_deg_lat * cos_lat);

    // Bathymetry / terrain contour match caps sigma drift at ~22m even with zero GNSS.
    let raw_sigma = (prev.drift_sigma_m.powi(2) + (0.045 * dist_m).powi(2)).sqrt();
    let drift_sigma_m = if bathymetry_matched {
        raw_sigma.min(22.0)
    } else {
        raw_sigma
    };

    DeadReckoningState {
        lat_deg: next_lat,
        lon_deg: next_lon,
        heading_deg: imu_heading_deg.rem_euclid(360.0),
        speed_ms: spd,
        drift_sigma_m,
        gnss_denied_elapsed_s: prev.gnss_denied_elapsed_s + dt_s,
        bathymetry_matched_lock: bathymetry_matched,
    }
}

/// RFC 9171 Bundle Protocol Version 7 (BPv7) Delay-Tolerant Networking bundle.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DtnBundleV7 {
    pub bundle_id: String,
    pub source_eid: String,
    pub destination_eid: String,
    pub creation_ts_ms: u64,
    pub lifetime_ms: u64,
    pub custody_priority: u8,
    pub payload_proto: Vec<u8>,
    pub blake3_hex: String,
}

impl DtnBundleV7 {
    #[must_use]
    pub fn new(
        bundle_id: &str,
        source_eid: &str,
        destination_eid: &str,
        creation_ts_ms: u64,
        lifetime_ms: u64,
        payload_proto: Vec<u8>,
    ) -> Self {
        let blake3_hex = blake3::hash(&payload_proto).to_hex().to_string();
        Self {
            bundle_id: bundle_id.to_string(),
            source_eid: source_eid.to_string(),
            destination_eid: destination_eid.to_string(),
            creation_ts_ms,
            lifetime_ms,
            custody_priority: 1,
            payload_proto,
            blake3_hex,
        }
    }

    #[must_use]
    pub fn verify_integrity(&self) -> bool {
        blake3::hash(&self.payload_proto).to_hex().to_string() == self.blake3_hex
    }

    #[must_use]
    pub fn is_expired(&self, now_ms: u64) -> bool {
        now_ms > self.creation_ts_ms.saturating_add(self.lifetime_ms)
    }
}

/// Bounded RFC 9171 DTN store-and-forward queue holding bundles across satcom blackouts.
#[derive(Debug, Clone, Default)]
pub struct DtnStoreAndForwardQueue {
    max_bundles: usize,
    queue: VecDeque<DtnBundleV7>,
}

impl DtnStoreAndForwardQueue {
    #[must_use]
    pub fn new(max_bundles: usize) -> Self {
        Self {
            max_bundles: max_bundles.max(1),
            queue: VecDeque::new(),
        }
    }

    pub fn enqueue(&mut self, bundle: DtnBundleV7) {
        if self.queue.len() >= self.max_bundles {
            let _ = self.queue.pop_front();
        }
        self.queue.push_back(bundle);
    }

    pub fn drain_valid(&mut self, now_ms: u64) -> Vec<DtnBundleV7> {
        let mut ready = Vec::new();
        while let Some(b) = self.queue.pop_front() {
            if !b.is_expired(now_ms) && b.verify_integrity() {
                ready.push(b);
            }
        }
        ready
    }

    #[must_use]
    pub fn len(&self) -> usize {
        self.queue.len()
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.queue.is_empty()
    }
}

/// Synchronizes a `DtnBundleV7` over a live offline-local `iroh` QUIC P2P bidirectional stream.
pub async fn iroh_p2p_exchange_dtn_bundle_local(
    bundle: &DtnBundleV7,
) -> Result<DtnBundleV7, String> {
    let server = Endpoint::builder(presets::Minimal)
        .alpns(vec![CAELUS_DTN_ALPN.to_vec()])
        .bind()
        .await
        .map_err(|e| format!("iroh server bind error: {e}"))?;
    let client = Endpoint::builder(presets::Minimal)
        .bind()
        .await
        .map_err(|e| format!("iroh client bind error: {e}"))?;

    let server_addr = server.addr();
    let encoded_bytes =
        serde_json::to_vec(bundle).map_err(|e| format!("dtn bundle json encode: {e}"))?;

    let accept_task = tokio::spawn(async move {
        let incoming = server
            .accept()
            .await
            .ok_or_else(|| "iroh server closed without incoming conn".to_string())?;
        let conn = incoming
            .await
            .map_err(|e| format!("iroh incoming accept error: {e}"))?;
        let (mut send, mut recv) = conn
            .accept_bi()
            .await
            .map_err(|e| format!("iroh accept_bi error: {e}"))?;
        let rx = recv
            .read_to_end(256 * 1024)
            .await
            .map_err(|e| format!("iroh read_to_end error: {e}"))?;
        send.write_all(&rx)
            .await
            .map_err(|e| format!("iroh echo write error: {e}"))?;
        send.finish()
            .map_err(|e| format!("iroh finish error: {e}"))?;
        let parsed: DtnBundleV7 =
            serde_json::from_slice(&rx).map_err(|e| format!("dtn decode error: {e}"))?;
        conn.closed().await;
        server.close().await;
        Ok::<DtnBundleV7, String>(parsed)
    });

    let conn = client
        .connect(server_addr, CAELUS_DTN_ALPN)
        .await
        .map_err(|e| format!("iroh client connect error: {e}"))?;
    let (mut send, mut recv) = conn
        .open_bi()
        .await
        .map_err(|e| format!("iroh open_bi error: {e}"))?;
    send.write_all(&encoded_bytes)
        .await
        .map_err(|e| format!("iroh client write error: {e}"))?;
    send.finish()
        .map_err(|e| format!("iroh client finish error: {e}"))?;
    let ack = recv
        .read_to_end(256 * 1024)
        .await
        .map_err(|e| format!("iroh client read ack error: {e}"))?;
    conn.close(0u32.into(), b"dtn-done");
    client.close().await;

    let echoed: DtnBundleV7 =
        serde_json::from_slice(&ack).map_err(|e| format!("dtn ack decode: {e}"))?;
    let received_at_server = accept_task
        .await
        .map_err(|e| format!("iroh server join error: {e}"))??;
    if !received_at_server.verify_integrity() || echoed.bundle_id != received_at_server.bundle_id {
        return Err("DTN bundle integrity mismatch across iroh QUIC link".to_string());
    }
    Ok(received_at_server)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lattice_protobuf_shield_dead_reckoning_and_rfc9171_dtn_work() {
        let track = LatticeEntityTrack {
            entity_id: "MV-EGE-STAR".to_string(),
            lat_e7: 381_960_000,
            lon_e7: 268_360_000,
            hae_cm: 1200,
            vn_cms: 640,
            ve_cms: -280,
            sensor_source: "AIS+LATTICE-EO".to_string(),
            threat_classification: "FRIENDLY_PASSENGER_FERRY".to_string(),
            timestamp_ms: 1_794_700_000_000,
        };
        let wire = encode_lattice_track_proto(&track);
        let decoded = decode_lattice_track_proto(&wire);
        assert_eq!(decoded, Ok(track));

        let dr0 = DeadReckoningState {
            lat_deg: 38.196,
            lon_deg: 26.836,
            heading_deg: 210.0,
            speed_ms: 7.2,
            drift_sigma_m: 3.0,
            gnss_denied_elapsed_s: 0,
            bathymetry_matched_lock: true,
        };
        let dr1 = step_gps_denied_dead_reckoning(&dr0, 212.0, 7.4, 120, true);
        assert!(dr1.lat_deg < dr0.lat_deg);
        assert!(dr1.drift_sigma_m <= 22.0);
        assert_eq!(dr1.gnss_denied_elapsed_s, 120);

        let mut dtn_q = DtnStoreAndForwardQueue::new(16);
        let b1 = DtnBundleV7::new(
            "bpv7-001",
            "dtn://vessel.9876543/bridge",
            "dtn://trsef.hub/dispatch",
            1_794_700_000_000,
            60_000,
            wire,
        );
        dtn_q.enqueue(b1);
        assert_eq!(dtn_q.len(), 1);
        let drained = dtn_q.drain_valid(1_794_700_010_000);
        assert_eq!(drained.len(), 1);
        assert!(drained[0].verify_integrity());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn iroh_minimal_quic_p2p_syncs_dtn_bundles_locally() {
        let track = LatticeEntityTrack {
            entity_id: "SHADOW-PROBE-01".to_string(),
            lat_e7: 377_500_000,
            lon_e7: 269_800_000,
            hae_cm: 0,
            vn_cms: 120,
            ve_cms: 90,
            sensor_source: "SAR-RF".to_string(),
            threat_classification: "DARK_TARGET".to_string(),
            timestamp_ms: 1_794_700_500_000,
        };
        let bundle = DtnBundleV7::new(
            "bpv7-iroh-sync-01",
            "dtn://patrol/uav",
            "dtn://samos/hub",
            1_794_700_500_000,
            300_000,
            encode_lattice_track_proto(&track),
        );
        let synced = iroh_p2p_exchange_dtn_bundle_local(&bundle).await;
        assert!(synced.is_ok(), "iroh P2P error: {:?}", synced.err());
        if let Ok(rx) = synced {
            assert_eq!(rx.bundle_id, "bpv7-iroh-sync-01");
            assert_eq!(decode_lattice_track_proto(&rx.payload_proto), Ok(track));
        }
    }
}
