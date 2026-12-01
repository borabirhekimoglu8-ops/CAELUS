//! Lazy `rmcp` Discovery, Fuel-Bounded `Wasmtime` Telemetry Filter, & `SKILL.md` Parser.
//!
//! Implements Anthropic *Code Execution with MCP* + *Agent Skills* patterns cleanly
//! without loading oversized schemas or unbounded arrays into context windows.

use crate::connectors::{build_rmcp_tool_catalog, McpConnectorSpec};
use rmcp::model::Tool;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use wasmtime::{Config, Engine, Instance, Module, Store};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LazyMcpToolStub {
    pub name: String,
    pub summary_line: String,
    pub estimated_schema_bytes: usize,
}

#[derive(Debug, Clone)]
pub struct LazyMcpToolRegistry {
    connectors: Vec<McpConnectorSpec>,
    stubs: Vec<LazyMcpToolStub>,
}

impl LazyMcpToolRegistry {
    /// Indexes MCP connector names & brief summaries without materializing full schemas.
    #[must_use]
    pub fn from_connectors_lazy(specs: &[McpConnectorSpec]) -> Self {
        let mut stubs = Vec::with_capacity(specs.len());
        for spec in specs {
            let summary_line = format!("{} ({:?})", spec.id, spec.scopes);
            let estimated_schema_bytes = spec.id.len() + summary_line.len() + 256;
            stubs.push(LazyMcpToolStub {
                name: spec.id.clone(),
                summary_line,
                estimated_schema_bytes,
            });
        }
        Self {
            connectors: specs.to_vec(),
            stubs,
        }
    }

    #[must_use]
    pub fn list_stubs(&self) -> &[LazyMcpToolStub] {
        &self.stubs
    }

    /// Materializes the full `rmcp::model::Tool` schema only when explicitly queried by name.
    #[must_use]
    pub fn materialize_tool_on_demand(&self, tool_name: &str) -> Option<Tool> {
        let catalog = build_rmcp_tool_catalog(&self.connectors);
        catalog.into_iter().find(|t| t.name.as_ref() == tool_name)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TelemetryRecordInput {
    pub id: u32,
    pub sog_x10: i32,
    pub ukc_dm: i32,
    pub anomaly: i32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WasmFilterOutcome {
    pub total_scanned: usize,
    pub matched_ids: Vec<u32>,
    pub fuel_consumed: u64,
}

/// Executes a sandboxed WAT/WASM predicate over telemetry rows under strict Wasmtime fuel caps.
pub fn filter_telemetry_in_wasmtime(
    records: &[TelemetryRecordInput],
    fuel_budget: u64,
) -> Result<WasmFilterOutcome, String> {
    const FILTER_WAT: &str = r#"
    (module
      (func (export "keep") (param $sog i32) (param $ukc i32) (param $anom i32) (result i32)
        ;; Trigger alert when UKC < 18 dm (<1.8m), anomaly != 0, or suspicious drag speed (< 30 == 3.0 kn)
        (if (result i32)
          (i32.or
            (i32.lt_s (local.get $ukc) (i32.const 18))
            (i32.or
              (i32.ne (local.get $anom) (i32.const 0))
              (i32.lt_s (local.get $sog) (i32.const 30))))
          (then (i32.const 1))
          (else (i32.const 0)))))
    "#;

    let mut cfg = Config::new();
    cfg.consume_fuel(true);
    let engine = Engine::new(&cfg).map_err(|e| format!("wasmtime engine error: {e}"))?;
    let module =
        Module::new(&engine, FILTER_WAT).map_err(|e| format!("wasm compile error: {e}"))?;
    let mut store = Store::new(&engine, ());
    let budget = fuel_budget.max(1_000);
    store
        .set_fuel(budget)
        .map_err(|e| format!("wasm set_fuel error: {e}"))?;
    let instance =
        Instance::new(&mut store, &module, &[]).map_err(|e| format!("wasm init error: {e}"))?;
    let keep_fn = instance
        .get_typed_func::<(i32, i32, i32), i32>(&mut store, "keep")
        .map_err(|e| format!("wasm export error: {e}"))?;

    let mut matched_ids = Vec::new();
    for rec in records {
        let verdict = keep_fn
            .call(&mut store, (rec.sog_x10, rec.ukc_dm, rec.anomaly))
            .map_err(|e| format!("wasm call trapped/out-of-fuel: {e}"))?;
        if verdict != 0 {
            matched_ids.push(rec.id);
        }
    }

    let remaining = store.get_fuel().unwrap_or(0);
    Ok(WasmFilterOutcome {
        total_scanned: records.len(),
        matched_ids,
        fuel_consumed: budget.saturating_sub(remaining),
    })
}

/// Parsed Anthropic Agent Skill (`SKILL.md`) manifest + instructions body.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AgentSkillPackage {
    pub name: String,
    pub description: String,
    pub body_markdown: String,
}

/// Parses `SKILL.md` YAML frontmatter (`name`, `description`) and markdown instructions.
pub fn parse_skill_markdown(raw: &str) -> Result<AgentSkillPackage, String> {
    let trimmed = raw.trim_start();
    if !trimmed.starts_with("---") {
        return Err("SKILL.md missing opening YAML frontmatter `---`".to_string());
    }
    let rest = &trimmed[3..];
    let Some(end_idx) = rest.find("\n---") else {
        return Err("SKILL.md missing closing YAML frontmatter `---`".to_string());
    };
    let yaml_block = &rest[..end_idx];
    let body = rest[end_idx + 4..].trim().to_string();

    let mut name = String::new();
    let mut description = String::new();
    for line in yaml_block.lines() {
        let l = line.trim();
        if let Some(val) = l.strip_prefix("name:") {
            name = val.trim().trim_matches('"').trim_matches('\'').to_string();
        } else if let Some(val) = l.strip_prefix("description:") {
            description = val.trim().trim_matches('"').trim_matches('\'').to_string();
        }
    }

    if name.is_empty() {
        return Err("SKILL.md frontmatter missing `name` field".to_string());
    }
    Ok(AgentSkillPackage {
        name,
        description,
        body_markdown: body,
    })
}

/// Discovers valid `SKILL.md` folders under a root skills directory.
#[must_use]
pub fn discover_skills_in_dir(root: &Path) -> Vec<AgentSkillPackage> {
    let mut out = Vec::new();
    let Ok(entries) = fs::read_dir(root) else {
        return out;
    };
    for entry in entries.flatten() {
        let p = entry.path().join("SKILL.md");
        if let Ok(raw) = fs::read_to_string(&p) {
            if let Ok(pkg) = parse_skill_markdown(&raw) {
                out.push(pkg);
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::connectors::{load_production_connectors, TransportKind};

    #[test]
    fn lazy_mcp_discovery_filters_in_wasmtime_and_parses_skill_md() {
        let specs = load_production_connectors(None);
        let reg = LazyMcpToolRegistry::from_connectors_lazy(&specs);
        assert!(!reg.list_stubs().is_empty());

        let first_stub = reg.list_stubs()[0].name.clone();
        let mat = reg.materialize_tool_on_demand(&first_stub);
        assert!(mat.is_some());

        let extra = LazyMcpToolRegistry::from_connectors_lazy(&[McpConnectorSpec {
            id: "samos-port".to_string(),
            transport: TransportKind::Stdio,
            command: "caelus-mcp-atlas".to_string(),
            endpoint: "stdio".to_string(),
            scopes: vec!["ukc".to_string()],
        }]);
        assert_eq!(extra.list_stubs()[0].name, "samos-port");

        let rows = vec![
            TelemetryRecordInput {
                id: 101,
                sog_x10: 145,
                ukc_dm: 34,
                anomaly: 0,
            },
            TelemetryRecordInput {
                id: 102,
                sog_x10: 140,
                ukc_dm: 12,
                anomaly: 0,
            },
            TelemetryRecordInput {
                id: 103,
                sog_x10: 18,
                ukc_dm: 40,
                anomaly: 1,
            },
        ];
        let filtered = filter_telemetry_in_wasmtime(&rows, 50_000);
        assert!(filtered.is_ok());
        if let Ok(out) = filtered {
            assert_eq!(out.total_scanned, 3);
            assert_eq!(out.matched_ids, vec![102, 103]);
            assert!(out.fuel_consumed > 0 && out.fuel_consumed < 50_000);
        }

        let skill = parse_skill_markdown(
            "---\nname: harbor-ukc-audit\ndescription: Verify S-129 under-keel margins\n---\n\n# Steps\n1. Run check.\n",
        );
        assert!(skill.is_ok());
        if let Ok(pkg) = skill {
            assert_eq!(pkg.name, "harbor-ukc-audit");
            assert!(pkg.body_markdown.contains("# Steps"));
        }
    }
}
