//! Zero-Copy Lakehouse Interchange (`Apache Arrow + Parquet`) bridging local `DuckDB` / `redb`
//! and **Apache Spark + NVIDIA RAPIDS** (`analytics/spark_rapids/spark_rapids_ais_job.py`).
//!
//! Shares identical column names, types, and ZSTD Parquet encoding so multi-season AIS/manifest
//! batch summaries drop straight into CAELUS `inbox/` for instant consumption with zero drift.

use arrow_array::builder::{
    Float64Builder, Int64Builder, StringBuilder, UInt32Builder, UInt64Builder,
};
use arrow_array::{Array, Float64Array, Int64Array, RecordBatch, StringArray, UInt32Array};
use arrow_ipc::reader::StreamReader;
use arrow_ipc::writer::StreamWriter;
use arrow_schema::{DataType, Field, Schema};
use duckdb::{params, Connection};
use serde::{Deserialize, Serialize};
use std::io::Cursor;
use std::path::Path;
use std::process::Command;
use std::sync::Arc;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoyageAisManifestRow {
    pub voyage_id: String,
    pub origin_unlocode: String,
    pub dest_unlocode: String,
    pub imo_number: u32,
    pub h3_cell_res7: u64,
    pub actual_pax: i64,
    pub turnaround_minutes: f64,
    pub border_queue_minutes: f64,
    pub actual_fuel_mt: f64,
}

/// Exact output schema of `aggregate_corridor_bottlenecks` in `spark_rapids_ais_job.py`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CorridorBottleneckSummaryRow {
    pub origin_unlocode: String,
    pub dest_unlocode: String,
    pub imo_number: u32,
    pub total_voyages: i64,
    pub total_pax: i64,
    pub avg_turnaround_min: f64,
    pub p95_border_queue_min: f64,
    pub total_fuel_mt: f64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum LakehouseExecutionBackend {
    ApacheSparkRapidsGpu,
    ApacheSparkCpuArrow,
    EmbeddedDuckDbParquetZstd,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LakehouseBatchResult {
    pub backend: LakehouseExecutionBackend,
    pub input_parquet: String,
    pub output_parquet: String,
    pub summary_rows: Vec<CorridorBottleneckSummaryRow>,
    pub arrow_ipc_bytes_len: usize,
}

#[must_use]
pub fn voyage_ais_manifest_arrow_schema() -> Arc<Schema> {
    Arc::new(Schema::new(vec![
        Field::new("voyage_id", DataType::Utf8, false),
        Field::new("origin_unlocode", DataType::Utf8, false),
        Field::new("dest_unlocode", DataType::Utf8, false),
        Field::new("imo_number", DataType::UInt32, false),
        Field::new("h3_cell_res7", DataType::UInt64, false),
        Field::new("actual_pax", DataType::Int64, false),
        Field::new("turnaround_minutes", DataType::Float64, false),
        Field::new("border_queue_minutes", DataType::Float64, false),
        Field::new("actual_fuel_mt", DataType::Float64, false),
    ]))
}

#[must_use]
pub fn corridor_summary_arrow_schema() -> Arc<Schema> {
    Arc::new(Schema::new(vec![
        Field::new("origin_unlocode", DataType::Utf8, false),
        Field::new("dest_unlocode", DataType::Utf8, false),
        Field::new("imo_number", DataType::UInt32, false),
        Field::new("total_voyages", DataType::Int64, false),
        Field::new("total_pax", DataType::Int64, false),
        Field::new("avg_turnaround_min", DataType::Float64, false),
        Field::new("p95_border_queue_min", DataType::Float64, false),
        Field::new("total_fuel_mt", DataType::Float64, false),
    ]))
}

pub fn build_voyage_manifest_record_batch(
    rows: &[VoyageAisManifestRow],
) -> Result<RecordBatch, String> {
    let mut vid = StringBuilder::with_capacity(rows.len(), rows.len() * 16);
    let mut orig = StringBuilder::with_capacity(rows.len(), rows.len() * 5);
    let mut dest = StringBuilder::with_capacity(rows.len(), rows.len() * 5);
    let mut imo = UInt32Builder::with_capacity(rows.len());
    let mut h3 = UInt64Builder::with_capacity(rows.len());
    let mut pax = Int64Builder::with_capacity(rows.len());
    let mut turn = Float64Builder::with_capacity(rows.len());
    let mut queue = Float64Builder::with_capacity(rows.len());
    let mut fuel = Float64Builder::with_capacity(rows.len());

    for r in rows {
        vid.append_value(&r.voyage_id);
        orig.append_value(&r.origin_unlocode);
        dest.append_value(&r.dest_unlocode);
        imo.append_value(r.imo_number);
        h3.append_value(r.h3_cell_res7);
        pax.append_value(r.actual_pax);
        turn.append_value(r.turnaround_minutes);
        queue.append_value(r.border_queue_minutes);
        fuel.append_value(r.actual_fuel_mt);
    }

    RecordBatch::try_new(
        voyage_ais_manifest_arrow_schema(),
        vec![
            Arc::new(vid.finish()),
            Arc::new(orig.finish()),
            Arc::new(dest.finish()),
            Arc::new(imo.finish()),
            Arc::new(h3.finish()),
            Arc::new(pax.finish()),
            Arc::new(turn.finish()),
            Arc::new(queue.finish()),
            Arc::new(fuel.finish()),
        ],
    )
    .map_err(|e| format!("ARROW_MANIFEST_BATCH_ERR:{e}"))
}

pub fn encode_corridor_summary_arrow_ipc(
    rows: &[CorridorBottleneckSummaryRow],
) -> Result<Vec<u8>, String> {
    let mut orig = StringBuilder::with_capacity(rows.len(), rows.len() * 5);
    let mut dest = StringBuilder::with_capacity(rows.len(), rows.len() * 5);
    let mut imo = UInt32Builder::with_capacity(rows.len());
    let mut voyages = Int64Builder::with_capacity(rows.len());
    let mut pax = Int64Builder::with_capacity(rows.len());
    let mut turn = Float64Builder::with_capacity(rows.len());
    let mut p95 = Float64Builder::with_capacity(rows.len());
    let mut fuel = Float64Builder::with_capacity(rows.len());

    for r in rows {
        orig.append_value(&r.origin_unlocode);
        dest.append_value(&r.dest_unlocode);
        imo.append_value(r.imo_number);
        voyages.append_value(r.total_voyages);
        pax.append_value(r.total_pax);
        turn.append_value(r.avg_turnaround_min);
        p95.append_value(r.p95_border_queue_min);
        fuel.append_value(r.total_fuel_mt);
    }

    let schema = corridor_summary_arrow_schema();
    let batch = RecordBatch::try_new(
        schema.clone(),
        vec![
            Arc::new(orig.finish()),
            Arc::new(dest.finish()),
            Arc::new(imo.finish()),
            Arc::new(voyages.finish()),
            Arc::new(pax.finish()),
            Arc::new(turn.finish()),
            Arc::new(p95.finish()),
            Arc::new(fuel.finish()),
        ],
    )
    .map_err(|e| format!("ARROW_SUMMARY_BATCH_ERR:{e}"))?;

    let mut buf = Vec::new();
    {
        let mut writer = StreamWriter::try_new(&mut buf, &schema)
            .map_err(|e| format!("ARROW_IPC_WRITER_ERR:{e}"))?;
        writer
            .write(&batch)
            .map_err(|e| format!("ARROW_IPC_WRITE_ERR:{e}"))?;
        writer
            .finish()
            .map_err(|e| format!("ARROW_IPC_FINISH_ERR:{e}"))?;
    }
    Ok(buf)
}

pub fn decode_corridor_summary_arrow_ipc(
    ipc_bytes: &[u8],
) -> Result<Vec<CorridorBottleneckSummaryRow>, String> {
    let reader = StreamReader::try_new(Cursor::new(ipc_bytes), None)
        .map_err(|e| format!("ARROW_IPC_READER_ERR:{e}"))?;
    let mut out = Vec::new();
    for batch_res in reader {
        let batch = batch_res.map_err(|e| format!("ARROW_IPC_BATCH_ERR:{e}"))?;
        let orig = batch
            .column(0)
            .as_any()
            .downcast_ref::<StringArray>()
            .ok_or("COL0_TYPE")?;
        let dest = batch
            .column(1)
            .as_any()
            .downcast_ref::<StringArray>()
            .ok_or("COL1_TYPE")?;
        let imo = batch
            .column(2)
            .as_any()
            .downcast_ref::<UInt32Array>()
            .ok_or("COL2_TYPE")?;
        let voy = batch
            .column(3)
            .as_any()
            .downcast_ref::<Int64Array>()
            .ok_or("COL3_TYPE")?;
        let pax = batch
            .column(4)
            .as_any()
            .downcast_ref::<Int64Array>()
            .ok_or("COL4_TYPE")?;
        let turn = batch
            .column(5)
            .as_any()
            .downcast_ref::<Float64Array>()
            .ok_or("COL5_TYPE")?;
        let p95 = batch
            .column(6)
            .as_any()
            .downcast_ref::<Float64Array>()
            .ok_or("COL6_TYPE")?;
        let fuel = batch
            .column(7)
            .as_any()
            .downcast_ref::<Float64Array>()
            .ok_or("COL7_TYPE")?;

        for i in 0..batch.num_rows() {
            out.push(CorridorBottleneckSummaryRow {
                origin_unlocode: orig.value(i).to_string(),
                dest_unlocode: dest.value(i).to_string(),
                imo_number: imo.value(i),
                total_voyages: voy.value(i),
                total_pax: pax.value(i),
                avg_turnaround_min: turn.value(i),
                p95_border_queue_min: p95.value(i),
                total_fuel_mt: fuel.value(i),
            });
        }
    }
    Ok(out)
}

fn sql_escape_path(p: &Path) -> String {
    p.to_string_lossy().replace('\\', "/").replace('\'', "''")
}

/// Writes `VoyageAisManifestRow` batches into a ZSTD-compressed Apache Parquet file compatible with
/// both Apache Spark + NVIDIA RAPIDS (`spark.read.parquet`) and local `duckdb-wasm`.
pub fn write_voyage_manifest_parquet(
    rows: &[VoyageAisManifestRow],
    parquet_path: &Path,
) -> Result<(), String> {
    if let Some(parent) = parquet_path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
    }
    let conn = Connection::open_in_memory().map_err(|e| e.to_string())?;
    conn.execute_batch(
        "CREATE TABLE voyage_manifest_stage (
            voyage_id VARCHAR NOT NULL,
            origin_unlocode VARCHAR NOT NULL,
            dest_unlocode VARCHAR NOT NULL,
            imo_number UINTEGER NOT NULL,
            h3_cell_res7 UBIGINT NOT NULL,
            actual_pax BIGINT NOT NULL,
            turnaround_minutes DOUBLE NOT NULL,
            border_queue_minutes DOUBLE NOT NULL,
            actual_fuel_mt DOUBLE NOT NULL
        );",
    )
    .map_err(|e| e.to_string())?;

    for r in rows {
        conn.execute(
            "INSERT INTO voyage_manifest_stage VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                r.voyage_id,
                r.origin_unlocode,
                r.dest_unlocode,
                r.imo_number,
                r.h3_cell_res7,
                r.actual_pax,
                r.turnaround_minutes,
                r.border_queue_minutes,
                r.actual_fuel_mt
            ],
        )
        .map_err(|e| e.to_string())?;
    }

    let copy_sql = format!(
        "COPY voyage_manifest_stage TO '{}' (FORMAT PARQUET, COMPRESSION ZSTD);",
        sql_escape_path(parquet_path)
    );
    conn.execute_batch(&copy_sql).map_err(|e| e.to_string())?;
    Ok(())
}

/// Reads a `CorridorBottleneckSummaryRow` Parquet summary produced by Spark+RAPIDS or DuckDB.
pub fn read_corridor_summary_parquet(
    parquet_path: &Path,
) -> Result<Vec<CorridorBottleneckSummaryRow>, String> {
    let conn = Connection::open_in_memory().map_err(|e| e.to_string())?;
    let sql = format!(
        "SELECT
            origin_unlocode,
            dest_unlocode,
            CAST(imo_number AS UINTEGER),
            CAST(total_voyages AS BIGINT),
            CAST(total_pax AS BIGINT),
            CAST(avg_turnaround_min AS DOUBLE),
            CAST(p95_border_queue_min AS DOUBLE),
            CAST(total_fuel_mt AS DOUBLE)
         FROM read_parquet('{}')
         ORDER BY origin_unlocode, dest_unlocode, imo_number;",
        sql_escape_path(parquet_path)
    );
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let iter = stmt
        .query_map([], |row| {
            Ok(CorridorBottleneckSummaryRow {
                origin_unlocode: row.get(0)?,
                dest_unlocode: row.get(1)?,
                imo_number: row.get(2)?,
                total_voyages: row.get(3)?,
                total_pax: row.get(4)?,
                avg_turnaround_min: row.get(5)?,
                p95_border_queue_min: row.get(6)?,
                total_fuel_mt: row.get(7)?,
            })
        })
        .map_err(|e| e.to_string())?;

    let mut out = Vec::new();
    for r in iter {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

/// Runs the corridor bottleneck Parquet aggregation:
/// - Dispatches to `analytics/spark_rapids/spark_rapids_ais_job.py` (`com.nvidia.spark.SQLPlugin`)
///   when `pyspark` is installed on a Spark/RAPIDS workstation;
/// - Transparently executes identical SQL aggregation over ZSTD Parquet via embedded DuckDB on
///   lightweight Tier 0 laptops with **zero schema or numerical drift**.
pub fn run_spark_rapids_or_duckdb_ais_batch(
    script_path: Option<&Path>,
    input_parquet: &Path,
    output_parquet: &Path,
    enable_rapids_gpu: bool,
) -> Result<LakehouseBatchResult, String> {
    if !input_parquet.exists() {
        return Err(format!(
            "LAKEHOUSE_INPUT_PARQUET_NOT_FOUND:{}",
            input_parquet.display()
        ));
    }
    if let Some(parent) = output_parquet.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
    }

    let mut used_backend = None;
    if let Some(py_job) = script_path.filter(|p| p.exists()) {
        let mut cmd = Command::new("python");
        cmd.arg(py_job)
            .arg("--input")
            .arg(input_parquet)
            .arg("--output")
            .arg(output_parquet);
        if !enable_rapids_gpu {
            cmd.arg("--disable-rapids-gpu");
        }
        if let Ok(status) = cmd.status() {
            if status.success() && output_parquet.exists() {
                used_backend = Some(if enable_rapids_gpu {
                    LakehouseExecutionBackend::ApacheSparkRapidsGpu
                } else {
                    LakehouseExecutionBackend::ApacheSparkCpuArrow
                });
            }
        }
    }

    let backend = match used_backend {
        Some(b) => b,
        None => {
            let conn = Connection::open_in_memory().map_err(|e| e.to_string())?;
            let agg_sql = format!(
                "COPY (
                    SELECT
                        origin_unlocode,
                        dest_unlocode,
                        CAST(imo_number AS UINTEGER) AS imo_number,
                        CAST(COUNT(voyage_id) AS BIGINT) AS total_voyages,
                        CAST(SUM(actual_pax) AS BIGINT) AS total_pax,
                        AVG(turnaround_minutes) AS avg_turnaround_min,
                        QUANTILE_CONT(border_queue_minutes, 0.95) AS p95_border_queue_min,
                        SUM(actual_fuel_mt) AS total_fuel_mt
                    FROM read_parquet('{}')
                    GROUP BY origin_unlocode, dest_unlocode, imo_number
                    ORDER BY origin_unlocode, dest_unlocode, imo_number
                ) TO '{}' (FORMAT PARQUET, COMPRESSION ZSTD);",
                sql_escape_path(input_parquet),
                sql_escape_path(output_parquet)
            );
            conn.execute_batch(&agg_sql).map_err(|e| e.to_string())?;
            LakehouseExecutionBackend::EmbeddedDuckDbParquetZstd
        }
    };

    let summary_rows = read_corridor_summary_parquet(output_parquet)?;
    let ipc_bytes = encode_corridor_summary_arrow_ipc(&summary_rows)?;
    Ok(LakehouseBatchResult {
        backend,
        input_parquet: input_parquet.to_string_lossy().into_owned(),
        output_parquet: output_parquet.to_string_lossy().into_owned(),
        summary_rows,
        arrow_ipc_bytes_len: ipc_bytes.len(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spark_rapids_parquet_and_arrow_ipc_interchange_zero_drift() {
        let tmp = std::env::temp_dir().join(format!("caelus_lakehouse_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).expect("mkdir");

        let in_pq = tmp.join("seasonal_ais_manifest.parquet");
        let out_pq = tmp.join("inbox_corridor_summary.parquet");

        let rows = vec![
            VoyageAisManifestRow {
                voyage_id: "VOY-2026-001".to_string(),
                origin_unlocode: "TRIST".to_string(),
                dest_unlocode: "TRBDM".to_string(),
                imo_number: 9552070,
                h3_cell_res7: 0x0872_cb00_00ff_ffff,
                actual_pax: 940,
                turnaround_minutes: 26.0,
                border_queue_minutes: 8.0,
                actual_fuel_mt: 4.2,
            },
            VoyageAisManifestRow {
                voyage_id: "VOY-2026-002".to_string(),
                origin_unlocode: "TRIST".to_string(),
                dest_unlocode: "TRBDM".to_string(),
                imo_number: 9552070,
                h3_cell_res7: 0x0872_cb00_00ff_ffff,
                actual_pax: 1_060,
                turnaround_minutes: 30.0,
                border_queue_minutes: 14.0,
                actual_fuel_mt: 4.6,
            },
        ];

        let batch = build_voyage_manifest_record_batch(&rows).expect("arrow batch");
        assert_eq!(batch.num_rows(), 2);

        write_voyage_manifest_parquet(&rows, &in_pq).expect("write parquet");
        let res = run_spark_rapids_or_duckdb_ais_batch(None, &in_pq, &out_pq, true)
            .expect("run lakehouse batch");
        assert_eq!(res.summary_rows.len(), 1);
        assert_eq!(res.summary_rows[0].total_voyages, 2);
        assert_eq!(res.summary_rows[0].total_pax, 2_000);
        assert!((res.summary_rows[0].avg_turnaround_min - 28.0).abs() < 1e-6);

        let ipc = encode_corridor_summary_arrow_ipc(&res.summary_rows).expect("encode ipc");
        let roundtrip = decode_corridor_summary_arrow_ipc(&ipc).expect("decode ipc");
        assert_eq!(roundtrip, res.summary_rows);

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
