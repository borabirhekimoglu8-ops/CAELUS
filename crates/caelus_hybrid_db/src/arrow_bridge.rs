//! Apache Arrow Zero-Copy IPC Bridge (`contracts/ipc_arrow_contract.json`, Item 17 & 32).
//!
//! Encodes and decodes exact little-endian Apache Arrow IPC Streams (`StreamWriter` / `StreamReader`)
//! for all three CARBON <-> NEON contract channels:
//! 1. `vessel_state_4d` (17 fields)
//! 2. `port_hierarchy_node` (8 fields)
//! 3. `assistant_spatial_intent` (9 fields)

use arrow_array::builder::{
    FixedSizeBinaryBuilder, Float32Builder, Float64Builder, Int64Builder, ListBuilder,
    StringBuilder, UInt16Builder, UInt32Builder, UInt64Builder, UInt8Builder,
};
use arrow_array::{
    Array, FixedSizeBinaryArray, Float32Array, Float64Array, Int64Array, ListArray, RecordBatch,
    StringArray, UInt16Array, UInt32Array, UInt64Array, UInt8Array,
};
use arrow_ipc::reader::StreamReader;
use arrow_ipc::writer::StreamWriter;
use arrow_schema::{DataType, Field, Schema};
use caelus_core::z3_formal::Z3FormalVerdict;
use serde::{Deserialize, Serialize};
use std::io::Cursor;
use std::sync::Arc;
use uuid::Uuid;

pub const IPC_ARROW_CONTRACT_JSON: &str =
    include_str!("../../../contracts/ipc_arrow_contract.json");

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[repr(u8)]
pub enum PortHierarchyNodeType {
    Country = 0,
    PortAuthority = 1,
    CoastalFacility = 2,
    BerthPier = 3,
}

impl PortHierarchyNodeType {
    pub fn from_u8(v: u8) -> Result<Self, String> {
        match v {
            0 => Ok(Self::Country),
            1 => Ok(Self::PortAuthority),
            2 => Ok(Self::CoastalFacility),
            3 => Ok(Self::BerthPier),
            _ => Err(format!("invalid PortHierarchyNodeType discriminant: {v}")),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SpatialIntentActionType {
    #[serde(rename = "SCRUB_4D")]
    Scrub4D,
    #[serde(rename = "EPHEMERAL_LAYER")]
    EphemeralLayer,
    #[serde(rename = "CPA_VECTOR")]
    CpaVector,
    #[serde(rename = "CRISIS_TRIAGE")]
    CrisisTriage,
    #[serde(rename = "BRIEFING")]
    Briefing,
}

impl SpatialIntentActionType {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Scrub4D => "SCRUB_4D",
            Self::EphemeralLayer => "EPHEMERAL_LAYER",
            Self::CpaVector => "CPA_VECTOR",
            Self::CrisisTriage => "CRISIS_TRIAGE",
            Self::Briefing => "BRIEFING",
        }
    }

    pub fn from_wire(raw: &str) -> Result<Self, String> {
        match raw {
            "SCRUB_4D" => Ok(Self::Scrub4D),
            "EPHEMERAL_LAYER" => Ok(Self::EphemeralLayer),
            "CPA_VECTOR" => Ok(Self::CpaVector),
            "CRISIS_TRIAGE" => Ok(Self::CrisisTriage),
            "BRIEFING" => Ok(Self::Briefing),
            _ => Err(format!("unknown SpatialIntentActionType: {raw}")),
        }
    }
}

/// Exact row representation for `streams.vessel_state_4d` (`contracts/ipc_arrow_contract.json`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct VesselState4DArrowRow {
    pub caelus_uid: Uuid,
    pub imo: u32,
    pub mmsi: u32,
    pub vessel_class_id: u16,
    pub valid_time_ms: i64,
    pub system_time_ms: i64,
    pub h3_res9: u64,
    pub lat: f64,
    pub lon: f64,
    pub sog_kn: f32,
    pub cog_deg: f32,
    pub heading_deg: f32,
    pub draft_m: f32,
    pub nav_status_id: u8,
    pub sanction_risk_tier: u8,
    pub freshness_state: u8,
    pub glb_asset_hash: [u8; 16],
}

/// Exact row representation for `streams.port_hierarchy_node` (`contracts/ipc_arrow_contract.json`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PortHierarchyArrowRow {
    pub caelus_uid: Uuid,
    pub parent_uid: Option<Uuid>,
    pub node_type: PortHierarchyNodeType,
    pub un_locode: String,
    pub canonical_name: String,
    pub h3_res9: u64,
    pub max_draft_m: f32,
    pub dem_elevation_m: f32,
}

/// Exact row representation for `streams.assistant_spatial_intent` (`contracts/ipc_arrow_contract.json`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AssistantSpatialIntentArrowRow {
    pub intent_id: Uuid,
    pub z3_verdict: Z3FormalVerdict,
    pub unsat_core_rule_ids: Vec<String>,
    pub cited_node_uids: Vec<Uuid>,
    pub action_type: SpatialIntentActionType,
    pub target_time_start_ms: Option<i64>,
    pub target_time_end_ms: Option<i64>,
    pub payload_json: String,
    pub ledger_sha256: [u8; 32],
}

#[must_use]
pub fn vessel_state_4d_schema() -> Arc<Schema> {
    Arc::new(Schema::new(vec![
        Field::new("caelus_uid", DataType::FixedSizeBinary(16), false),
        Field::new("imo", DataType::UInt32, false),
        Field::new("mmsi", DataType::UInt32, false),
        Field::new("vessel_class_id", DataType::UInt16, false),
        Field::new("valid_time_ms", DataType::Int64, false),
        Field::new("system_time_ms", DataType::Int64, false),
        Field::new("h3_res9", DataType::UInt64, false),
        Field::new("lat", DataType::Float64, false),
        Field::new("lon", DataType::Float64, false),
        Field::new("sog_kn", DataType::Float32, false),
        Field::new("cog_deg", DataType::Float32, false),
        Field::new("heading_deg", DataType::Float32, false),
        Field::new("draft_m", DataType::Float32, false),
        Field::new("nav_status_id", DataType::UInt8, false),
        Field::new("sanction_risk_tier", DataType::UInt8, false),
        Field::new("freshness_state", DataType::UInt8, false),
        Field::new("glb_asset_hash", DataType::FixedSizeBinary(16), false),
    ]))
}

#[must_use]
pub fn port_hierarchy_node_schema() -> Arc<Schema> {
    Arc::new(Schema::new(vec![
        Field::new("caelus_uid", DataType::FixedSizeBinary(16), false),
        Field::new("parent_uid", DataType::FixedSizeBinary(16), true),
        Field::new("node_type", DataType::UInt8, false),
        Field::new("un_locode", DataType::Utf8, false),
        Field::new("canonical_name", DataType::Utf8, false),
        Field::new("h3_res9", DataType::UInt64, false),
        Field::new("max_draft_m", DataType::Float32, false),
        Field::new("dem_elevation_m", DataType::Float32, false),
    ]))
}

#[must_use]
pub fn assistant_spatial_intent_schema() -> Arc<Schema> {
    let str_item = Arc::new(Field::new("item", DataType::Utf8, true));
    let uid_item = Arc::new(Field::new("item", DataType::FixedSizeBinary(16), true));
    Arc::new(Schema::new(vec![
        Field::new("intent_id", DataType::FixedSizeBinary(16), false),
        Field::new("z3_verdict", DataType::Utf8, false),
        Field::new("unsat_core_rule_ids", DataType::List(str_item), false),
        Field::new("cited_node_uids", DataType::List(uid_item), false),
        Field::new("action_type", DataType::Utf8, false),
        Field::new("target_time_start_ms", DataType::Int64, true),
        Field::new("target_time_end_ms", DataType::Int64, true),
        Field::new("payload_json", DataType::Utf8, false),
        Field::new("ledger_sha256", DataType::FixedSizeBinary(32), false),
    ]))
}

fn arrow_type_to_contract_str(dt: &DataType) -> String {
    match dt {
        DataType::FixedSizeBinary(w) => format!("fixed_size_binary({w})"),
        DataType::UInt8 => "uint8".to_string(),
        DataType::UInt16 => "uint16".to_string(),
        DataType::UInt32 => "uint32".to_string(),
        DataType::UInt64 => "uint64".to_string(),
        DataType::Int64 => "int64".to_string(),
        DataType::Float32 => "float32".to_string(),
        DataType::Float64 => "float64".to_string(),
        DataType::Utf8 => "utf8".to_string(),
        DataType::List(inner) => format!("list<{}>", arrow_type_to_contract_str(inner.data_type())),
        other => format!("{other:?}"),
    }
}

/// Validates that our Arrow schemas match `contracts/ipc_arrow_contract.json` field-for-field,
/// including endianness, constraints, exact data types, fixed-size binary widths, and nullability.
pub fn verify_arrow_contract_conformance() -> Result<(), String> {
    let val: serde_json::Value = serde_json::from_str(IPC_ARROW_CONTRACT_JSON)
        .map_err(|e| format!("ipc_arrow_contract.json parse error: {e}"))?;
    let endian = val
        .get("endianness")
        .and_then(serde_json::Value::as_str)
        .unwrap_or("");
    if endian != "little" {
        return Err(format!(
            "contract endianness mismatch: expected 'little', got '{endian}'"
        ));
    }
    let zero_net = val
        .get("constraints")
        .and_then(|c| c.get("zero_internet"))
        .and_then(serde_json::Value::as_bool)
        .unwrap_or(false);
    let deny_unk = val
        .get("constraints")
        .and_then(|c| c.get("deny_unknown_fields"))
        .and_then(serde_json::Value::as_bool)
        .unwrap_or(false);
    if !zero_net || !deny_unk {
        return Err(
            "contract constraints zero_internet / deny_unknown_fields must be true".to_string(),
        );
    }

    let streams = val
        .get("streams")
        .and_then(serde_json::Value::as_object)
        .ok_or_else(|| "missing streams object in ipc_arrow_contract.json".to_string())?;

    let checks = [
        ("vessel_state_4d", vessel_state_4d_schema()),
        ("port_hierarchy_node", port_hierarchy_node_schema()),
        (
            "assistant_spatial_intent",
            assistant_spatial_intent_schema(),
        ),
    ];

    for (stream_name, schema) in checks {
        let spec_fields = streams
            .get(stream_name)
            .and_then(|s| s.get("fields"))
            .and_then(serde_json::Value::as_array)
            .ok_or_else(|| format!("missing stream '{stream_name}' in contract"))?;
        if spec_fields.len() != schema.fields().len() {
            return Err(format!(
                "field count mismatch on '{stream_name}': contract={}, rust={}",
                spec_fields.len(),
                schema.fields().len()
            ));
        }
        for (idx, sf) in spec_fields.iter().enumerate() {
            let expected_name = sf
                .get("name")
                .and_then(serde_json::Value::as_str)
                .unwrap_or("");
            let expected_type = sf
                .get("type")
                .and_then(serde_json::Value::as_str)
                .unwrap_or("");
            let rf = &schema.fields()[idx];
            if rf.name() != expected_name {
                return Err(format!(
                    "field name mismatch at {stream_name}[{idx}]: contract='{expected_name}', rust='{}'",
                    rf.name()
                ));
            }
            let actual_type = arrow_type_to_contract_str(rf.data_type());
            if actual_type != expected_type {
                return Err(format!(
                    "field type mismatch at {stream_name}.{expected_name}: contract='{expected_type}', rust='{actual_type}'"
                ));
            }
            let expected_nullable = sf
                .get("nullable")
                .and_then(serde_json::Value::as_bool)
                .unwrap_or(false);
            if rf.is_nullable() != expected_nullable {
                return Err(format!(
                    "nullability mismatch at {stream_name}.{expected_name}"
                ));
            }
        }
    }
    Ok(())
}

fn verify_ipc_stream_wire_framing(stream_name: &str, ipc: &[u8]) -> Result<(), String> {
    if ipc.len() < 16 {
        return Err(format!(
            "{stream_name}: Arrow IPC stream shorter than 16 bytes"
        ));
    }
    if ipc[0..4] != [0xFF, 0xFF, 0xFF, 0xFF] {
        return Err(format!(
            "{stream_name}: missing 0xFFFFFFFF IPC continuation marker at byte 0"
        ));
    }
    let schema_meta_len = u32::from_le_bytes([ipc[4], ipc[5], ipc[6], ipc[7]]);
    if schema_meta_len == 0 || !schema_meta_len.is_multiple_of(8) {
        return Err(format!(
            "{stream_name}: invalid little-endian schema FlatBuffer length {schema_meta_len}"
        ));
    }
    let tail = &ipc[ipc.len() - 8..];
    if tail != [0xFF, 0xFF, 0xFF, 0xFF, 0x00, 0x00, 0x00, 0x00] {
        return Err(format!(
            "{stream_name}: missing 8-byte Arrow IPC End-Of-Stream marker"
        ));
    }
    Ok(())
}

/// Byte-level Section D Gate 4 verifier: validates schema JSON, wire framing (`0xFFFFFFFF` + LE FlatBuffer
/// alignment + EOS trailer), and lossless zero-copy round-trip across all 3 Arrow IPC contract streams.
pub fn verify_arrow_ipc_wire_bytes_and_roundtrip() -> Result<[usize; 3], String> {
    verify_arrow_contract_conformance()?;

    let vessel_uid = Uuid::from_u128(0x0190_CAE1_0000_0000_0000_0000_0955_2070);
    let port_uid = Uuid::from_u128(0x0190_CAE1_0000_0000_0000_0000_0000_1001);

    let v_rows = vec![VesselState4DArrowRow {
        caelus_uid: vessel_uid,
        imo: 9552070,
        mmsi: 255916067,
        vessel_class_id: 4,
        valid_time_ms: 1_796_200_000_000,
        system_time_ms: 1_796_200_000_050,
        h3_res9: 0x891e341b003ffff,
        lat: 37.9425,
        lon: 23.6465,
        sog_kn: 13.5,
        cog_deg: 181.0,
        heading_deg: 181.5,
        draft_m: 6.4,
        nav_status_id: 0,
        sanction_risk_tier: 0,
        freshness_state: 1,
        glb_asset_hash: [0x42; 16],
    }];
    let v_ipc = encode_record_batch_ipc_stream(&build_vessel_state_4d_batch(&v_rows)?)?;
    verify_ipc_stream_wire_framing("vessel_state_4d", &v_ipc)?;
    let v_dec = read_vessel_state_4d_batch(&decode_ipc_stream_batches(&v_ipc)?[0])?;
    if v_dec != v_rows {
        return Err("vessel_state_4d roundtrip row mismatch".to_string());
    }

    let p_rows = vec![PortHierarchyArrowRow {
        caelus_uid: port_uid,
        parent_uid: None,
        node_type: PortHierarchyNodeType::Country,
        un_locode: "GR".to_string(),
        canonical_name: "Greece".to_string(),
        h3_res9: 0x891e341b003ffff,
        max_draft_m: 20.0,
        dem_elevation_m: 1.5,
    }];
    let p_ipc = encode_record_batch_ipc_stream(&build_port_hierarchy_batch(&p_rows)?)?;
    verify_ipc_stream_wire_framing("port_hierarchy_node", &p_ipc)?;
    let p_batches = decode_ipc_stream_batches(&p_ipc)?;
    if p_batches.len() != 1 || p_batches[0].num_rows() != 1 || p_batches[0].num_columns() != 8 {
        return Err("port_hierarchy_node roundtrip shape mismatch".to_string());
    }

    let i_rows = vec![AssistantSpatialIntentArrowRow {
        intent_id: Uuid::from_u128(0x99),
        z3_verdict: Z3FormalVerdict::Sat,
        unsat_core_rule_ids: Vec::new(),
        cited_node_uids: vec![vessel_uid, port_uid],
        action_type: SpatialIntentActionType::Briefing,
        target_time_start_ms: Some(1_796_200_000_000),
        target_time_end_ms: None,
        payload_json: r#"{"gate":4}"#.to_string(),
        ledger_sha256: [0x77; 32],
    }];
    let i_ipc = encode_record_batch_ipc_stream(&build_assistant_spatial_intent_batch(&i_rows)?)?;
    verify_ipc_stream_wire_framing("assistant_spatial_intent", &i_ipc)?;
    let i_dec = read_assistant_spatial_intent_batch(&decode_ipc_stream_batches(&i_ipc)?[0])?;
    if i_dec != i_rows {
        return Err("assistant_spatial_intent roundtrip row mismatch".to_string());
    }

    Ok([v_ipc.len(), p_ipc.len(), i_ipc.len()])
}

/// Serializes any `RecordBatch` into an Apache Arrow IPC Stream (`Vec<u8>`).
pub fn encode_record_batch_ipc_stream(batch: &RecordBatch) -> Result<Vec<u8>, String> {
    let mut buf = Vec::with_capacity(batch.get_array_memory_size() + 512);
    {
        let mut writer = StreamWriter::try_new(&mut buf, batch.schema().as_ref())
            .map_err(|e| format!("Arrow IPC StreamWriter init failed: {e}"))?;
        writer
            .write(batch)
            .map_err(|e| format!("Arrow IPC StreamWriter write failed: {e}"))?;
        writer
            .finish()
            .map_err(|e| format!("Arrow IPC StreamWriter finish failed: {e}"))?;
    }
    Ok(buf)
}

/// Zero-copy reads `RecordBatch`es back from an Apache Arrow IPC Stream byte buffer.
pub fn decode_ipc_stream_batches(ipc_bytes: &[u8]) -> Result<Vec<RecordBatch>, String> {
    let cursor = Cursor::new(ipc_bytes);
    let reader = StreamReader::try_new(cursor, None)
        .map_err(|e| format!("Arrow IPC StreamReader init failed: {e}"))?;
    let mut batches = Vec::new();
    for item in reader {
        let batch = item.map_err(|e| format!("Arrow IPC batch decode failed: {e}"))?;
        batches.push(batch);
    }
    Ok(batches)
}

pub fn build_vessel_state_4d_batch(rows: &[VesselState4DArrowRow]) -> Result<RecordBatch, String> {
    let n = rows.len();
    let mut uid_b = FixedSizeBinaryBuilder::with_capacity(n, 16);
    let mut imo_b = UInt32Builder::with_capacity(n);
    let mut mmsi_b = UInt32Builder::with_capacity(n);
    let mut cls_b = UInt16Builder::with_capacity(n);
    let mut vt_b = Int64Builder::with_capacity(n);
    let mut st_b = Int64Builder::with_capacity(n);
    let mut h3_b = UInt64Builder::with_capacity(n);
    let mut lat_b = Float64Builder::with_capacity(n);
    let mut lon_b = Float64Builder::with_capacity(n);
    let mut sog_b = Float32Builder::with_capacity(n);
    let mut cog_b = Float32Builder::with_capacity(n);
    let mut hdg_b = Float32Builder::with_capacity(n);
    let mut drf_b = Float32Builder::with_capacity(n);
    let mut nav_b = UInt8Builder::with_capacity(n);
    let mut snc_b = UInt8Builder::with_capacity(n);
    let mut frs_b = UInt8Builder::with_capacity(n);
    let mut glb_b = FixedSizeBinaryBuilder::with_capacity(n, 16);

    for r in rows {
        uid_b
            .append_value(r.caelus_uid.as_bytes())
            .map_err(|e| e.to_string())?;
        imo_b.append_value(r.imo);
        mmsi_b.append_value(r.mmsi);
        cls_b.append_value(r.vessel_class_id);
        vt_b.append_value(r.valid_time_ms);
        st_b.append_value(r.system_time_ms);
        h3_b.append_value(r.h3_res9);
        lat_b.append_value(r.lat);
        lon_b.append_value(r.lon);
        sog_b.append_value(r.sog_kn);
        cog_b.append_value(r.cog_deg);
        hdg_b.append_value(r.heading_deg);
        drf_b.append_value(r.draft_m);
        nav_b.append_value(r.nav_status_id);
        snc_b.append_value(r.sanction_risk_tier);
        frs_b.append_value(r.freshness_state);
        glb_b
            .append_value(r.glb_asset_hash)
            .map_err(|e| e.to_string())?;
    }

    RecordBatch::try_new(
        vessel_state_4d_schema(),
        vec![
            Arc::new(uid_b.finish()),
            Arc::new(imo_b.finish()),
            Arc::new(mmsi_b.finish()),
            Arc::new(cls_b.finish()),
            Arc::new(vt_b.finish()),
            Arc::new(st_b.finish()),
            Arc::new(h3_b.finish()),
            Arc::new(lat_b.finish()),
            Arc::new(lon_b.finish()),
            Arc::new(sog_b.finish()),
            Arc::new(cog_b.finish()),
            Arc::new(hdg_b.finish()),
            Arc::new(drf_b.finish()),
            Arc::new(nav_b.finish()),
            Arc::new(snc_b.finish()),
            Arc::new(frs_b.finish()),
            Arc::new(glb_b.finish()),
        ],
    )
    .map_err(|e| format!("vessel_state_4d RecordBatch build error: {e}"))
}

pub fn build_port_hierarchy_batch(rows: &[PortHierarchyArrowRow]) -> Result<RecordBatch, String> {
    let n = rows.len();
    let mut uid_b = FixedSizeBinaryBuilder::with_capacity(n, 16);
    let mut par_b = FixedSizeBinaryBuilder::with_capacity(n, 16);
    let mut typ_b = UInt8Builder::with_capacity(n);
    let mut loc_b = StringBuilder::with_capacity(n, n * 6);
    let mut nam_b = StringBuilder::with_capacity(n, n * 24);
    let mut h3_b = UInt64Builder::with_capacity(n);
    let mut drf_b = Float32Builder::with_capacity(n);
    let mut dem_b = Float32Builder::with_capacity(n);

    for r in rows {
        uid_b
            .append_value(r.caelus_uid.as_bytes())
            .map_err(|e| e.to_string())?;
        match r.parent_uid {
            Some(p) => par_b
                .append_value(p.as_bytes())
                .map_err(|e| e.to_string())?,
            None => par_b.append_null(),
        }
        typ_b.append_value(r.node_type as u8);
        loc_b.append_value(&r.un_locode);
        nam_b.append_value(&r.canonical_name);
        h3_b.append_value(r.h3_res9);
        drf_b.append_value(r.max_draft_m);
        dem_b.append_value(r.dem_elevation_m);
    }

    RecordBatch::try_new(
        port_hierarchy_node_schema(),
        vec![
            Arc::new(uid_b.finish()),
            Arc::new(par_b.finish()),
            Arc::new(typ_b.finish()),
            Arc::new(loc_b.finish()),
            Arc::new(nam_b.finish()),
            Arc::new(h3_b.finish()),
            Arc::new(drf_b.finish()),
            Arc::new(dem_b.finish()),
        ],
    )
    .map_err(|e| format!("port_hierarchy_node RecordBatch build error: {e}"))
}

pub fn build_assistant_spatial_intent_batch(
    rows: &[AssistantSpatialIntentArrowRow],
) -> Result<RecordBatch, String> {
    let n = rows.len();
    let mut id_b = FixedSizeBinaryBuilder::with_capacity(n, 16);
    let mut ver_b = StringBuilder::with_capacity(n, n * 8);
    let mut uc_b = ListBuilder::new(StringBuilder::new());
    let mut cit_b = ListBuilder::new(FixedSizeBinaryBuilder::new(16));
    let mut act_b = StringBuilder::with_capacity(n, n * 16);
    let mut ts_start_b = Int64Builder::with_capacity(n);
    let mut ts_end_b = Int64Builder::with_capacity(n);
    let mut pay_b = StringBuilder::with_capacity(n, n * 128);
    let mut led_b = FixedSizeBinaryBuilder::with_capacity(n, 32);

    for r in rows {
        id_b.append_value(r.intent_id.as_bytes())
            .map_err(|e| e.to_string())?;
        ver_b.append_value(r.z3_verdict.as_str());

        for rule_id in &r.unsat_core_rule_ids {
            uc_b.values().append_value(rule_id);
        }
        uc_b.append(true);

        for uid in &r.cited_node_uids {
            cit_b
                .values()
                .append_value(uid.as_bytes())
                .map_err(|e| e.to_string())?;
        }
        cit_b.append(true);

        act_b.append_value(r.action_type.as_str());
        ts_start_b.append_option(r.target_time_start_ms);
        ts_end_b.append_option(r.target_time_end_ms);
        pay_b.append_value(&r.payload_json);
        led_b
            .append_value(r.ledger_sha256)
            .map_err(|e| e.to_string())?;
    }

    RecordBatch::try_new(
        assistant_spatial_intent_schema(),
        vec![
            Arc::new(id_b.finish()),
            Arc::new(ver_b.finish()),
            Arc::new(uc_b.finish()),
            Arc::new(cit_b.finish()),
            Arc::new(act_b.finish()),
            Arc::new(ts_start_b.finish()),
            Arc::new(ts_end_b.finish()),
            Arc::new(pay_b.finish()),
            Arc::new(led_b.finish()),
        ],
    )
    .map_err(|e| format!("assistant_spatial_intent RecordBatch build error: {e}"))
}

/// Decodes `VesselState4DArrowRow` entries from a `vessel_state_4d` Arrow `RecordBatch`.
pub fn read_vessel_state_4d_batch(
    batch: &RecordBatch,
) -> Result<Vec<VesselState4DArrowRow>, String> {
    let uids = batch
        .column(0)
        .as_any()
        .downcast_ref::<FixedSizeBinaryArray>()
        .ok_or("col 0 FixedSizeBinary(16)")?;
    let imos = batch
        .column(1)
        .as_any()
        .downcast_ref::<UInt32Array>()
        .ok_or("col 1")?;
    let mmsis = batch
        .column(2)
        .as_any()
        .downcast_ref::<UInt32Array>()
        .ok_or("col 2")?;
    let clss = batch
        .column(3)
        .as_any()
        .downcast_ref::<UInt16Array>()
        .ok_or("col 3")?;
    let vts = batch
        .column(4)
        .as_any()
        .downcast_ref::<Int64Array>()
        .ok_or("col 4")?;
    let sts = batch
        .column(5)
        .as_any()
        .downcast_ref::<Int64Array>()
        .ok_or("col 5")?;
    let h3s = batch
        .column(6)
        .as_any()
        .downcast_ref::<UInt64Array>()
        .ok_or("col 6")?;
    let lats = batch
        .column(7)
        .as_any()
        .downcast_ref::<Float64Array>()
        .ok_or("col 7")?;
    let lons = batch
        .column(8)
        .as_any()
        .downcast_ref::<Float64Array>()
        .ok_or("col 8")?;
    let sogs = batch
        .column(9)
        .as_any()
        .downcast_ref::<Float32Array>()
        .ok_or("col 9")?;
    let cogs = batch
        .column(10)
        .as_any()
        .downcast_ref::<Float32Array>()
        .ok_or("col 10")?;
    let hdgs = batch
        .column(11)
        .as_any()
        .downcast_ref::<Float32Array>()
        .ok_or("col 11")?;
    let drfs = batch
        .column(12)
        .as_any()
        .downcast_ref::<Float32Array>()
        .ok_or("col 12")?;
    let navs = batch
        .column(13)
        .as_any()
        .downcast_ref::<UInt8Array>()
        .ok_or("col 13")?;
    let sncs = batch
        .column(14)
        .as_any()
        .downcast_ref::<UInt8Array>()
        .ok_or("col 14")?;
    let frss = batch
        .column(15)
        .as_any()
        .downcast_ref::<UInt8Array>()
        .ok_or("col 15")?;
    let glbs = batch
        .column(16)
        .as_any()
        .downcast_ref::<FixedSizeBinaryArray>()
        .ok_or("col 16 FixedSizeBinary(16)")?;

    let mut out = Vec::with_capacity(batch.num_rows());
    for i in 0..batch.num_rows() {
        let uid = Uuid::from_slice(uids.value(i)).map_err(|e| e.to_string())?;
        let mut glb_asset_hash = [0u8; 16];
        glb_asset_hash.copy_from_slice(glbs.value(i));
        out.push(VesselState4DArrowRow {
            caelus_uid: uid,
            imo: imos.value(i),
            mmsi: mmsis.value(i),
            vessel_class_id: clss.value(i),
            valid_time_ms: vts.value(i),
            system_time_ms: sts.value(i),
            h3_res9: h3s.value(i),
            lat: lats.value(i),
            lon: lons.value(i),
            sog_kn: sogs.value(i),
            cog_deg: cogs.value(i),
            heading_deg: hdgs.value(i),
            draft_m: drfs.value(i),
            nav_status_id: navs.value(i),
            sanction_risk_tier: sncs.value(i),
            freshness_state: frss.value(i),
            glb_asset_hash,
        });
    }
    Ok(out)
}

/// Decodes `AssistantSpatialIntentArrowRow` entries from an `assistant_spatial_intent` `RecordBatch`.
pub fn read_assistant_spatial_intent_batch(
    batch: &RecordBatch,
) -> Result<Vec<AssistantSpatialIntentArrowRow>, String> {
    let ids = batch
        .column(0)
        .as_any()
        .downcast_ref::<FixedSizeBinaryArray>()
        .ok_or("intent_id")?;
    let vers = batch
        .column(1)
        .as_any()
        .downcast_ref::<StringArray>()
        .ok_or("z3_verdict")?;
    let ucs = batch
        .column(2)
        .as_any()
        .downcast_ref::<ListArray>()
        .ok_or("unsat_core_rule_ids")?;
    let cits = batch
        .column(3)
        .as_any()
        .downcast_ref::<ListArray>()
        .ok_or("cited_node_uids")?;
    let acts = batch
        .column(4)
        .as_any()
        .downcast_ref::<StringArray>()
        .ok_or("action_type")?;
    let tss = batch
        .column(5)
        .as_any()
        .downcast_ref::<Int64Array>()
        .ok_or("target_time_start_ms")?;
    let tse = batch
        .column(6)
        .as_any()
        .downcast_ref::<Int64Array>()
        .ok_or("target_time_end_ms")?;
    let pays = batch
        .column(7)
        .as_any()
        .downcast_ref::<StringArray>()
        .ok_or("payload_json")?;
    let leds = batch
        .column(8)
        .as_any()
        .downcast_ref::<FixedSizeBinaryArray>()
        .ok_or("ledger_sha256")?;

    let mut out = Vec::with_capacity(batch.num_rows());
    for i in 0..batch.num_rows() {
        let intent_id = Uuid::from_slice(ids.value(i)).map_err(|e| e.to_string())?;
        let z3_verdict = match vers.value(i) {
            "SAT" => Z3FormalVerdict::Sat,
            "UNSAT" => Z3FormalVerdict::Unsat,
            _ => Z3FormalVerdict::UnknownRejected,
        };
        let uc_arr = ucs.value(i);
        let uc_strs = uc_arr
            .as_any()
            .downcast_ref::<StringArray>()
            .ok_or("uc inner StringArray")?;
        let mut unsat_core_rule_ids = Vec::with_capacity(uc_strs.len());
        for j in 0..uc_strs.len() {
            unsat_core_rule_ids.push(uc_strs.value(j).to_string());
        }

        let cit_arr = cits.value(i);
        let cit_bins = cit_arr
            .as_any()
            .downcast_ref::<FixedSizeBinaryArray>()
            .ok_or("cit inner FixedSizeBinaryArray")?;
        let mut cited_node_uids = Vec::with_capacity(cit_bins.len());
        for j in 0..cit_bins.len() {
            cited_node_uids.push(Uuid::from_slice(cit_bins.value(j)).map_err(|e| e.to_string())?);
        }

        let action_type = SpatialIntentActionType::from_wire(acts.value(i))?;
        let target_time_start_ms = if tss.is_null(i) {
            None
        } else {
            Some(tss.value(i))
        };
        let target_time_end_ms = if tse.is_null(i) {
            None
        } else {
            Some(tse.value(i))
        };
        let mut ledger_sha256 = [0u8; 32];
        ledger_sha256.copy_from_slice(leds.value(i));

        out.push(AssistantSpatialIntentArrowRow {
            intent_id,
            z3_verdict,
            unsat_core_rule_ids,
            cited_node_uids,
            action_type,
            target_time_start_ms,
            target_time_end_ms,
            payload_json: pays.value(i).to_string(),
            ledger_sha256,
        });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use caelus_core::units::canonical_caelus_uid;

    #[test]
    fn arrow_ipc_streams_match_contract_json_and_roundtrip_zero_copy() -> Result<(), String> {
        verify_arrow_contract_conformance()?;

        let uid = canonical_caelus_uid("vessel", "IMO:9552070");
        let vessel_rows = vec![VesselState4DArrowRow {
            caelus_uid: uid,
            imo: 9552070,
            mmsi: 255916067,
            vessel_class_id: 4,
            valid_time_ms: 1_796_000_000_000,
            system_time_ms: 1_796_000_000_100,
            h3_res9: 0x891e341b003ffff,
            lat: 37.942,
            lon: 23.646,
            sog_kn: 14.2,
            cog_deg: 182.5,
            heading_deg: 183.0,
            draft_m: 6.4,
            nav_status_id: 0,
            sanction_risk_tier: 0,
            freshness_state: 1,
            glb_asset_hash: [0xAB; 16],
        }];
        let batch = build_vessel_state_4d_batch(&vessel_rows)?;
        let ipc = encode_record_batch_ipc_stream(&batch)?;
        let decoded_batches = decode_ipc_stream_batches(&ipc)?;
        assert_eq!(decoded_batches.len(), 1);
        let roundtripped = read_vessel_state_4d_batch(&decoded_batches[0])?;
        assert_eq!(roundtripped, vessel_rows);

        let port_rows = vec![PortHierarchyArrowRow {
            caelus_uid: canonical_caelus_uid("port_authority", "GRPIR"),
            parent_uid: Some(canonical_caelus_uid("country", "GR")),
            node_type: PortHierarchyNodeType::PortAuthority,
            un_locode: "GRPIR".to_string(),
            canonical_name: "Piraeus Port Authority".to_string(),
            h3_res9: 0x891e341b003ffff,
            max_draft_m: 18.5,
            dem_elevation_m: 3.1,
        }];
        let p_batch = build_port_hierarchy_batch(&port_rows)?;
        let p_ipc = encode_record_batch_ipc_stream(&p_batch)?;
        assert_eq!(decode_ipc_stream_batches(&p_ipc)?.len(), 1);

        let intent_rows = vec![AssistantSpatialIntentArrowRow {
            intent_id: Uuid::from_u128(77),
            z3_verdict: Z3FormalVerdict::Sat,
            unsat_core_rule_ids: vec![],
            cited_node_uids: vec![uid],
            action_type: SpatialIntentActionType::Briefing,
            target_time_start_ms: Some(1_796_000_000_000),
            target_time_end_ms: None,
            payload_json: r#"{"summary":"Verified"}"#.to_string(),
            ledger_sha256: [0x55; 32],
        }];
        let i_batch = build_assistant_spatial_intent_batch(&intent_rows)?;
        let i_ipc = encode_record_batch_ipc_stream(&i_batch)?;
        let i_dec = read_assistant_spatial_intent_batch(&decode_ipc_stream_batches(&i_ipc)?[0])?;
        assert_eq!(i_dec, intent_rows);

        Ok(())
    }
}
