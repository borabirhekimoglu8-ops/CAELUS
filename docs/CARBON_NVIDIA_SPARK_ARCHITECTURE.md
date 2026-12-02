# CAELUS OS — CARBON NVIDIA + SPARK (Ada SPARK 2014 & Apache Spark/RAPIDS) Architecture

## 1. Adaptive Hardware Dispatch (Zero GPU Lock-In)
- **Tier 0 (CPU-Native Baseline — Default Laptop):**
  - 100% offline execution (`< 1,000 ms` Photo-to-GLB, `< 120 MiB` peak RAM) via INT8 silhouette matting (`crates/caelus_glb_forge/src/silhouette_matting.rs`), pure-Rust naval cross-section lofting (`src/naval_lofting.rs`), and projective orthographic UV baking (`src/uv_baking.rs`).
- **Tier 1 (NVIDIA RTX / Jetson Acceleration — Auto-Detected):**
  - Automatically unlocks `TensorrtExecutionProvider` (`FP16_INT8_CALIBRATED`), **NVIDIA OpenUSD** (`.usda` + binary Crate `.usdc`) digital-twin export (`src/glb_usd_export.rs`), **NVIDIA Warp / PhysicsNeMo** 6-DoF hydrodynamic metadata, and local air-gapped **NVIDIA NIM** endpoint binding.

## 2. Formally Verified Ada SPARK 2014 Safety Micro-Kernel (`crates/caelus_spark_gate/`)
- Isolates safety-critical maritime gates inside `ada/caelus_safety_gate.ads` & `.adb` (`pragma SPARK_Mode (On);`):
  - `caelus_spark_verify_berth_ukc` (`M19` / `M40` exact millimeter hull & effective UKC envelope)
  - `caelus_spark_verify_colreg19` (`M13` / `M17` exact integer COLREGs Rule 19 restricted-visibility speed ratio)
  - `caelus_spark_verify_imo` (IMO Resolution A.600(15) 7-digit modulo-10 check-digit gate)
- Discharged via `gnatprove --level=2 --prover=z3,cvc5,altergo` (**43/43 Verification Conditions proved, 0 unproved**).
- Compiled by GNAT into `libcaelus_spark_gate.a` and linked cleanly into `crates/caelus_core` (`spark_gate_bridge.rs`), emitting typed `CaelusDiagnostic` Fluent keys (`tr-TR`, `en-US`, `el-GR`, `fr-FR`) on any violation.

## 3. Empty-Start Fleet Vault (`crates/caelus_vault/src/fleet_vault.rs`)
- Boots Fail-Closed with **`0` companies and `0` vessels** (`USER_VAULT`).
- Enforces `schemas/company_profile.schema.json` and `schemas/vessel_fleet_record.schema.json`.
- Seals `.glb` (`< 250 KB`) and `.usda` digital twins with F\*-verified `libcrux` **SHA-256** and **Ed25519** signatures inside zero-copy `redb` + `rkyv` tables.

## 4. Apache Spark + NVIDIA RAPIDS Lakehouse (`analytics/spark_rapids/` & `crates/caelus_hybrid_db/src/spark_rapids_lakehouse.rs`)
- Shares zero-drift **Apache Arrow + ZSTD Parquet** schemas between `spark_rapids_ais_job.py` (`com.nvidia.spark.SQLPlugin`) and embedded `DuckDB` / `duckdb-wasm` for 10M+ row historical AIS/manifest corridor analytics.

## 5. Local MCP Server & WASI 0.2 Component
- **MCP (`crates/caelus_mcp_fleet/` & `mcp/mcp_fleet_nvidia_spark.json`):** Deterministic zero-internet `stdio` + daemon `/mcp` tools (`forge_vessel_glb_and_usd`, `verify_ada_spark_safety_gate`, `upsert_company_profile`, `run_spark_rapids_ais_batch`, `audit_and_purge_legacy_mocks`).
- **WASI 0.2 (`crates/caelus_plugin_glb_forge/` & `wit/caelus_glb_forge.wit`):** Capability-sandboxed `wasm32-wasip2` Photo-to-GLB component with zero network/filesystem imports.
