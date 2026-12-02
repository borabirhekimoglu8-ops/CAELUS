//! Adaptive Hardware Dispatch (`03_NVIDIA_TENSORRT_USD_BRIDGE/nvidia_hardware_dispatch.md`).
//!
//! Zero GPU Lock-In:
//! - **Tier 0 (`CpuNativeInt8` — Default Laptop):** 100% offline CPU execution (< 1.0 s Photo-to-GLB,
//!   < 120 MiB RAM) using INT8 silhouette matting + Pure-Rust Naval Lofting + Projective UV Baking.
//! - **Tier 1 (`NvidiaRtxTensorRt` — Auto-Detected):** Unlocks TensorRT Execution Provider (< 40 ms
//!   segmentation), OpenUSD `.usda`/`.usdc` digital-twin export, NVIDIA Warp 6-DoF physics descriptors,
//!   and local air-gapped NIM endpoint binding.

use serde::{Deserialize, Serialize};
use std::env;
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum HardwareDispatchTier {
    /// Default laptop CPU baseline (Intel UHD / Iris Xe / Apple Silicon / x86_64 AVX2).
    Tier0CpuNativeInt8,
    /// Auto-detected NVIDIA RTX Workstation or Jetson Orin/Thor with CUDA + TensorRT.
    Tier1NvidiaRtxTensorRt,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrtExecutionProviderPlan {
    pub provider_name: String,
    pub precision_mode: String,
    pub target_matting_budget_ms: u32,
    pub engine_cache_enabled: bool,
    pub zero_internet: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareCapabilities {
    pub active_tier: HardwareDispatchTier,
    pub cuda_driver_detected: bool,
    pub tensorrt_runtime_detected: bool,
    pub jetson_tegra_detected: bool,
    pub ort_plan: OrtExecutionProviderPlan,
    pub open_usd_enabled: bool,
    pub nvidia_warp_6dof_ready: bool,
    pub local_nim_endpoint: Option<String>,
}

fn system_has_library(candidates: &[&str]) -> bool {
    if let Ok(path_var) = env::var("PATH") {
        for dir in env::split_paths(&path_var) {
            for name in candidates {
                if dir.join(name).exists() {
                    return true;
                }
            }
        }
    }
    for std_dir in [
        r"C:\Windows\System32",
        "/usr/lib/x86_64-linux-gnu",
        "/usr/lib/aarch64-linux-gnu",
        "/usr/local/cuda/lib64",
    ] {
        let p = Path::new(std_dir);
        for name in candidates {
            if p.join(name).exists() {
                return true;
            }
        }
    }
    false
}

/// Probes local OS libraries without spawning external network requests or crashing when no GPU exists.
#[must_use]
pub fn detect_hardware_capabilities(
    override_tier: Option<HardwareDispatchTier>,
) -> HardwareCapabilities {
    let cuda_driver_detected = system_has_library(&["nvcuda.dll", "libcuda.so.1", "libcuda.so"]);
    let tensorrt_runtime_detected = system_has_library(&[
        "nvinfer_10.dll",
        "nvinfer.dll",
        "libnvinfer.so.10",
        "libnvinfer.so",
    ]);
    let jetson_tegra_detected = Path::new("/dev/nvhost-gpu").exists();

    let env_override = env::var("CAELUS_HARDWARE_TIER").ok().and_then(|v| {
        match v.trim().to_ascii_uppercase().as_str() {
            "TIER1" | "NVIDIA" | "TENSORRT" => Some(HardwareDispatchTier::Tier1NvidiaRtxTensorRt),
            "TIER0" | "CPU" => Some(HardwareDispatchTier::Tier0CpuNativeInt8),
            _ => None,
        }
    });

    let active_tier = override_tier.or(env_override).unwrap_or(
        if cuda_driver_detected && (tensorrt_runtime_detected || jetson_tegra_detected) {
            HardwareDispatchTier::Tier1NvidiaRtxTensorRt
        } else {
            HardwareDispatchTier::Tier0CpuNativeInt8
        },
    );

    let ort_plan = match active_tier {
        HardwareDispatchTier::Tier0CpuNativeInt8 => OrtExecutionProviderPlan {
            provider_name: "CPUExecutionProvider_INT8_SIMD".to_string(),
            precision_mode: "INT8".to_string(),
            target_matting_budget_ms: 350,
            engine_cache_enabled: false,
            zero_internet: true,
        },
        HardwareDispatchTier::Tier1NvidiaRtxTensorRt => OrtExecutionProviderPlan {
            provider_name: "TensorrtExecutionProvider".to_string(),
            precision_mode: "FP16_INT8_CALIBRATED".to_string(),
            target_matting_budget_ms: 40,
            engine_cache_enabled: true,
            zero_internet: true,
        },
    };

    let local_nim_endpoint = if active_tier == HardwareDispatchTier::Tier1NvidiaRtxTensorRt {
        Some(
            env::var("CAELUS_LOCAL_NIM_URL")
                .unwrap_or_else(|_| "http://127.0.0.1:8000/v1".to_string()),
        )
    } else {
        None
    };

    HardwareCapabilities {
        active_tier,
        cuda_driver_detected,
        tensorrt_runtime_detected,
        jetson_tegra_detected,
        ort_plan,
        open_usd_enabled: true,
        nvidia_warp_6dof_ready: active_tier == HardwareDispatchTier::Tier1NvidiaRtxTensorRt,
        local_nim_endpoint,
    }
}
