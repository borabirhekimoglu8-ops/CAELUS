"""
CAELUS OS — Optional Apache Spark + NVIDIA RAPIDS Historical AIS & Manifest Lakehouse Job
Reads raw seasonal AIS/Manifest Parquet files, executes GPU-accelerated H3/corridor
aggregations, and outputs compact Parquet summaries into CAELUS inbox/ for duckdb-wasm.
"""

from __future__ import annotations

import argparse
import json
import sys
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from pyspark.sql import SparkSession


CANONICAL_INPUT_COLUMNS = (
    "voyage_id",
    "origin_unlocode",
    "dest_unlocode",
    "imo_number",
    "h3_cell_res7",
    "actual_pax",
    "turnaround_minutes",
    "border_queue_minutes",
    "actual_fuel_mt",
)

CANONICAL_SUMMARY_COLUMNS = (
    "origin_unlocode",
    "dest_unlocode",
    "imo_number",
    "total_voyages",
    "total_pax",
    "avg_turnaround_min",
    "p95_border_queue_min",
    "total_fuel_mt",
)


def build_caelus_spark_session(enable_rapids_gpu: bool = True) -> "SparkSession":
    from pyspark.sql import SparkSession

    builder = (
        SparkSession.builder
        .appName("CAELUS-Maritime-Lakehouse")
        .config("spark.sql.execution.arrow.pyspark.enabled", "true")
        .config("spark.sql.parquet.compression.codec", "zstd")
    )
    if enable_rapids_gpu:
        builder = (
            builder
            .config("spark.plugins", "com.nvidia.spark.SQLPlugin")
            .config("spark.rapids.sql.enabled", "true")
            .config("spark.rapids.sql.concurrentGpuTasks", "2")
            .config("spark.rapids.memory.pinnedPool.size", "1G")
        )
    return builder.getOrCreate()


def aggregate_corridor_bottlenecks(
    spark: "SparkSession",
    input_parquet: str,
    output_parquet: str,
) -> None:
    from pyspark.sql import functions as F

    df = spark.read.parquet(input_parquet)
    summary = (
        df.groupBy("origin_unlocode", "dest_unlocode", "imo_number")
        .agg(
            F.count("voyage_id").alias("total_voyages"),
            F.sum("actual_pax").alias("total_pax"),
            F.avg("turnaround_minutes").alias("avg_turnaround_min"),
            F.percentile_approx("border_queue_minutes", 0.95).alias("p95_border_queue_min"),
            F.sum("actual_fuel_mt").alias("total_fuel_mt"),
        )
    )
    summary.write.mode("overwrite").parquet(output_parquet)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="CAELUS Apache Spark + NVIDIA RAPIDS AIS Lakehouse Job")
    parser.add_argument("--input", required=True, help="Input seasonal AIS/manifest Parquet path")
    parser.add_argument("--output", required=True, help="Output corridor summary Parquet path")
    parser.add_argument(
        "--disable-rapids-gpu",
        action="store_true",
        help="Disable com.nvidia.spark.SQLPlugin and run on Apache Spark CPU Arrow mode",
    )
    parser.add_argument(
        "--describe-schema",
        action="store_true",
        help="Print canonical Arrow/Parquet input & summary schemas as JSON and exit",
    )
    args = parser.parse_args(argv)

    if args.describe_schema:
        print(
            json.dumps(
                {
                    "inputColumns": list(CANONICAL_INPUT_COLUMNS),
                    "summaryColumns": list(CANONICAL_SUMMARY_COLUMNS),
                    "compression": "zstd",
                    "rapidsPlugin": "com.nvidia.spark.SQLPlugin",
                }
            )
        )
        return 0

    try:
        spark = build_caelus_spark_session(enable_rapids_gpu=not args.disable_rapids_gpu)
    except ImportError:
        return 2
    try:
        aggregate_corridor_bottlenecks(spark, args.input, args.output)
    finally:
        spark.stop()
    return 0


if __name__ == "__main__":
    sys.exit(main())
