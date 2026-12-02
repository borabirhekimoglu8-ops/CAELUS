# CAELUS OS — NVIDIA Hardware Dispatch & Ada/Apache SPARK Architecture

| Capability | Tier 0: CPU-Native (Default Laptop) | Tier 1: NVIDIA RTX / Jetson (Auto-Detected) |
| :--- | :--- | :--- |
| **Photo Silhouette Matting** | ONNX Runtime CPU EP (`MODNet-INT8`, ~350 ms) | ONNX Runtime **TensorRT EP** (FP16/INT8, <40 ms) |
| **3D Vessel Output** | Meshopt `.glb` (<250 KB, <1s) | Meshopt `.glb` + **OpenUSD (`.usda`/`.usdc`)** Digital Twin |
| **6-DoF Maritime Physics** | Lightweight WGSL vertex shader | **NVIDIA Warp / PhysX** high-fidelity hull & mooring solver |
| **Historical AIS / Manifests** | Embedded `duckdb` / `duckdb-wasm` (local Parquet) | **Apache Spark + NVIDIA RAPIDS** GPU batch lakehouse |
| **Local AI / OCR / VLM** | `llama.cpp` / `candle` GGUF CPU SIMD | Local Air-Gapped **NVIDIA NIM** + TensorRT-LLM (FP8/INT4) |
| **Safety-Critical FFI Gate** | **Ada SPARK 2014** (`gnatprove` Silver/Gold, `libcaelus_spark_gate.a`) | **Ada SPARK 2014** (`gnatprove` Silver/Gold, `libcaelus_spark_gate.a`) |
