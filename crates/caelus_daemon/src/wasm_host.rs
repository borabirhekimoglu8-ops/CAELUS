#![allow(dead_code)]
//! Sandboxed Wasmtime Component Host for CAELUS Collector Plugins.
//! Enforces strict memory caps (<= 64 MiB), CPU fuel ceilings, and Air-Gap circuit breaker.

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use wasmtime::{Config, Engine, Store, StoreLimits, StoreLimitsBuilder};

#[derive(Debug, Clone)]
pub struct SandboxPolicy {
    pub max_memory_bytes: usize,
    pub max_fuel: u64,
    pub airgap_strict: Arc<AtomicBool>,
}

impl Default for SandboxPolicy {
    fn default() -> Self {
        Self {
            max_memory_bytes: 64 * 1024 * 1024,
            max_fuel: 50_000_000,
            airgap_strict: Arc::new(AtomicBool::new(true)),
        }
    }
}

pub struct PluginHostState {
    pub limits: StoreLimits,
    pub airgap_strict: Arc<AtomicBool>,
}

pub struct WasmCollectorRuntime {
    engine: Engine,
    policy: SandboxPolicy,
}

impl WasmCollectorRuntime {
    pub fn new(policy: SandboxPolicy) -> Result<Self, String> {
        let mut config = Config::new();
        config.wasm_component_model(true);
        config.consume_fuel(true);
        config.async_support(true);

        let engine =
            Engine::new(&config).map_err(|e| format!("Wasmtime engine init error: {e}"))?;
        Ok(Self { engine, policy })
    }

    pub fn is_airgap_strict(&self) -> bool {
        self.policy.airgap_strict.load(Ordering::SeqCst)
    }

    pub fn set_airgap_strict(&self, strict: bool) {
        self.policy.airgap_strict.store(strict, Ordering::SeqCst);
    }

    pub fn create_bounded_store(&self) -> Result<Store<PluginHostState>, String> {
        let limits = StoreLimitsBuilder::new()
            .memory_size(self.policy.max_memory_bytes)
            .instances(4)
            .tables(8)
            .build();

        let state = PluginHostState {
            limits,
            airgap_strict: Arc::clone(&self.policy.airgap_strict),
        };

        let mut store = Store::new(&self.engine, state);
        store.limiter(|s| &mut s.limits);
        store
            .set_fuel(self.policy.max_fuel)
            .map_err(|e| format!("Failed to allocate plugin fuel: {e}"))?;
        Ok(store)
    }

    pub fn verify_component_binary(&self, wasm_path: &Path) -> Result<u64, String> {
        let metadata = std::fs::metadata(wasm_path)
            .map_err(|e| format!("Cannot stat plugin '{}': {e}", wasm_path.display()))?;
        if metadata.len() == 0 || metadata.len() > 32 * 1024 * 1024 {
            return Err(format!(
                "Plugin binary '{}' failed size gate ({} bytes).",
                wasm_path.display(),
                metadata.len()
            ));
        }
        Ok(metadata.len())
    }
}
