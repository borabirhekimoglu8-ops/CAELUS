//! IALA VDES (`VDE-TER`, `VDE-SAT`, `ASM`) messaging schema and multi-path satellite
//! failover (`Starlink` broadband -> `Iridium L-band` / `VDE-SAT` compact `Protobuf` deltas)
//! encoded cleanly via Pure-Rust `#[derive(prost::Message)]` with `blake3` frame digests.

use prost::Message;

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum SatcomLinkTier {
    StarlinkBroadband,
    IridiumLBandGmdss,
    VdesVdeSat,
    VdesVdeTer,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum VdesChannelKind {
    Ais12,
    Asm12,
    VdeTer,
    VdeSat,
}

/// IALA VDES message descriptor matching VDE-TER / VDE-SAT / ASM scheduling envelopes.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct VdesMessageEnvelope {
    pub channel: VdesChannelKind,
    pub source_mmsi: u32,
    pub message_id: u16,
    pub payload_bits: usize,
    pub slot_reservation: bool,
    pub raw_ascii_armor: String,
}

/// Encodes a binary slice into 6-bit NMEA VDM/VDE ASCII-armor framing (no unsafe, deterministic).
#[must_use]
pub fn encode_vdes_6bit_payload(
    channel: VdesChannelKind,
    source_mmsi: u32,
    payload: &[u8],
) -> VdesMessageEnvelope {
    let mut armored = String::with_capacity(payload.len() * 2);
    for &b in payload {
        let hi = ((b >> 4) & 0x0F) + 48;
        let lo = (b & 0x0F) + 48;
        armored.push(hi as char);
        armored.push(lo as char);
    }
    VdesMessageEnvelope {
        channel,
        source_mmsi,
        message_id: match channel {
            VdesChannelKind::Ais12 => 1,
            VdesChannelKind::Asm12 => 8,
            VdesChannelKind::VdeTer => 28,
            VdesChannelKind::VdeSat => 29,
        },
        payload_bits: payload.len() * 8,
        slot_reservation: matches!(channel, VdesChannelKind::VdeTer | VdesChannelKind::Asm12),
        raw_ascii_armor: armored,
    }
}

/// Compact Protobuf vessel delta sent over constrained Iridium L-band / VDE-SAT channels.
#[derive(Clone, PartialEq, Message)]
pub struct VesselDeltaProto {
    #[prost(uint32, tag = "1")]
    pub mmsi: u32,
    /// Quantized latitude in micro-degrees (1e-6 deg ~= 0.11 m resolution).
    #[prost(sint32, tag = "2")]
    pub lat_udeg: i32,
    /// Quantized longitude in micro-degrees.
    #[prost(sint32, tag = "3")]
    pub lon_udeg: i32,
    /// Speed over ground * 10 (deci-knots).
    #[prost(uint32, tag = "4")]
    pub sog_dkn: u32,
    /// Course over ground * 10 (deci-degrees).
    #[prost(uint32, tag = "5")]
    pub cog_ddeg: u32,
}

/// Compact Protobuf storm / tsunami / space-weather hazard delta.
#[derive(Clone, PartialEq, Message)]
pub struct HazardAlertDeltaProto {
    #[prost(string, tag = "1")]
    pub alert_id: String,
    #[prost(sint32, tag = "2")]
    pub center_lat_udeg: i32,
    #[prost(sint32, tag = "3")]
    pub center_lon_udeg: i32,
    #[prost(uint32, tag = "4")]
    pub radius_nm: u32,
    #[prost(uint32, tag = "5")]
    pub severity_pct: u32,
}

/// Top-level Iridium L-band / VDE-SAT Protobuf sync packet when Starlink drops out.
#[derive(Clone, PartialEq, Message)]
pub struct CompactMaritimeDeltaFrame {
    #[prost(uint64, tag = "1")]
    pub seq_id: u64,
    #[prost(uint64, tag = "2")]
    pub epoch_unix_s: u64,
    #[prost(string, tag = "3")]
    pub link_mode: String,
    #[prost(message, repeated, tag = "4")]
    pub vessels: Vec<VesselDeltaProto>,
    #[prost(message, repeated, tag = "5")]
    pub hazards: Vec<HazardAlertDeltaProto>,
    #[prost(bytes = "vec", tag = "6")]
    pub blake3_tag: Vec<u8>,
}

/// Selects the active bearer tier given Starlink availability, open-ocean shore range, and storm margin.
#[must_use]
pub fn select_failover_bearer(
    starlink_up: bool,
    distance_to_shore_nm: f64,
    iridium_lband_locked: bool,
) -> SatcomLinkTier {
    if starlink_up {
        SatcomLinkTier::StarlinkBroadband
    } else if distance_to_shore_nm <= 45.0 {
        SatcomLinkTier::VdesVdeTer
    } else if iridium_lband_locked {
        SatcomLinkTier::IridiumLBandGmdss
    } else {
        SatcomLinkTier::VdesVdeSat
    }
}

/// Packs compact delta entries into a sealed Protobuf payload sized for Iridium L-band (typically < 1 KiB).
#[must_use]
pub fn seal_compact_delta_frame(
    seq_id: u64,
    epoch_unix_s: u64,
    bearer: SatcomLinkTier,
    vessels: Vec<VesselDeltaProto>,
    hazards: Vec<HazardAlertDeltaProto>,
) -> Vec<u8> {
    let mut frame = CompactMaritimeDeltaFrame {
        seq_id,
        epoch_unix_s,
        link_mode: format!("{bearer:?}"),
        vessels,
        hazards,
        blake3_tag: Vec::new(),
    };
    let unsigned = frame.encode_to_vec();
    let digest = blake3::hash(&unsigned);
    frame.blake3_tag = digest.as_bytes()[..16].to_vec();
    frame.encode_to_vec()
}

/// Decodes and verifies the `blake3` integrity tag of a compact Iridium/VDE-SAT Protobuf frame.
pub fn verify_and_decode_compact_delta(bytes: &[u8]) -> Result<CompactMaritimeDeltaFrame, String> {
    let decoded = CompactMaritimeDeltaFrame::decode(bytes)
        .map_err(|e| format!("protobuf delta decode failed: {e}"))?;
    let expected_tag = decoded.blake3_tag.clone();
    if expected_tag.len() != 16 {
        return Err("invalid blake3 compact tag length".to_string());
    }
    let mut unsigned = decoded.clone();
    unsigned.blake3_tag.clear();
    let check_hash = blake3::hash(&unsigned.encode_to_vec());
    if check_hash.as_bytes()[..16] != expected_tag[..] {
        return Err("compact delta blake3 integrity check failed".to_string());
    }
    Ok(decoded)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn starlink_failover_to_iridium_lband_and_vdes_roundtrips_compact_protobuf() {
        let bearer = select_failover_bearer(false, 180.0, true);
        assert_eq!(bearer, SatcomLinkTier::IridiumLBandGmdss);

        let v = VesselDeltaProto {
            mmsi: 271044321,
            lat_udeg: 38_196_120,
            lon_udeg: 26_783_450,
            sog_dkn: 134,
            cog_ddeg: 2450,
        };
        let h = HazardAlertDeltaProto {
            alert_id: "CYC-09".to_string(),
            center_lat_udeg: 37_500_000,
            center_lon_udeg: 25_900_000,
            radius_nm: 65,
            severity_pct: 78,
        };

        let wire = seal_compact_delta_frame(42, 1_794_701_200, bearer, vec![v.clone()], vec![h]);
        assert!(wire.len() < 256);

        let decoded = verify_and_decode_compact_delta(&wire).expect("verify compact delta");
        assert_eq!(decoded.seq_id, 42);
        assert_eq!(decoded.vessels.len(), 1);
        assert_eq!(decoded.vessels[0], v);

        let vdes = encode_vdes_6bit_payload(VdesChannelKind::VdeSat, 271044321, &wire[..16]);
        assert_eq!(vdes.payload_bits, 128);
        assert_eq!(vdes.message_id, 29);
    }
}
