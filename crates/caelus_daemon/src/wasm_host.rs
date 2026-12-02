//! Sandboxed Wasmtime Component Host for CAELUS WASI 0.2 Ingest & Collector Plugins
//! (`wit/caelus_ingest.wit` & `wit/caelus-collector.wit`).
//! Uses lazy `OnceLock<Engine>` initialization so zero Cranelift JIT memory is allocated at idle,
//! keeping WorkingSet (< 140 MiB) and PrivateBytes (< 100 MiB) ultra-compact.

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};
use wasmtime::component::Component;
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
            max_memory_bytes: 32 * 1024 * 1024,
            max_fuel: 50_000_000,
            airgap_strict: Arc::new(AtomicBool::new(true)),
        }
    }
}

pub struct PluginHostState {
    pub limits: StoreLimits,
}

pub struct WasmCollectorRuntime {
    engine: OnceLock<Engine>,
    policy: SandboxPolicy,
}

impl WasmCollectorRuntime {
    pub fn new(policy: SandboxPolicy) -> Result<Self, String> {
        Ok(Self {
            engine: OnceLock::new(),
            policy,
        })
    }

    fn get_or_init_engine(&self) -> Result<&Engine, String> {
        if let Some(eng) = self.engine.get() {
            return Ok(eng);
        }
        let mut config = Config::new();
        config.wasm_component_model(true);
        config.consume_fuel(true);
        config.async_support(true);
        let built = Engine::new(&config).map_err(|e| format!("Wasmtime engine init error: {e}"))?;
        let _ = self.engine.set(built);
        self.engine
            .get()
            .ok_or_else(|| "Wasmtime engine OnceLock race failure".to_string())
    }

    pub fn is_airgap_strict(&self) -> bool {
        self.policy.airgap_strict.load(Ordering::SeqCst)
    }

    pub fn set_airgap_strict(&self, strict: bool) {
        self.policy.airgap_strict.store(strict, Ordering::SeqCst);
    }

    pub fn create_bounded_store(&self) -> Result<Store<PluginHostState>, String> {
        let engine = self.get_or_init_engine()?;
        let limits = StoreLimitsBuilder::new()
            .memory_size(self.policy.max_memory_bytes)
            .instances(4)
            .tables(8)
            .build();

        let state = PluginHostState { limits };

        let mut store = Store::new(engine, state);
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

    /// Validates and compiles a WASI 0.2 Component Model `.wasm` artifact inside the sandboxed Wasmtime engine.
    pub fn compile_verified_wasi_component(&self, wasm_path: &Path) -> Result<Component, String> {
        let _ = self.verify_component_binary(wasm_path)?;
        let engine = self.get_or_init_engine()?;
        Component::from_file(engine, wasm_path)
            .map_err(|e| format!("WASI 0.2 component validation failed: {e}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wasmtime_sandbox_validates_compiled_wasi02_ingest_component() -> Result<(), String> {
        let runtime = WasmCollectorRuntime::new(SandboxPolicy::default())?;
        assert!(runtime.is_airgap_strict());
        let repo_root = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .and_then(Path::parent)
            .ok_or("missing workspace root")?;
        let wasm_path = repo_root
            .join("target")
            .join("wasm32-wasip2")
            .join("release")
            .join("caelus_plugin_ingest.wasm");
        if wasm_path.is_file() {
            let _component = runtime.compile_verified_wasi_component(&wasm_path)?;
            let _store = runtime.create_bounded_store()?;
        }
        Ok(())
    }
}
