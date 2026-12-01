//! Tamper-Evident `BLAKE3` Hash-Chained Execution Audit Log for MCP Tool Calls.

use blake3::Hasher;
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::Path;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AuditEntry {
    pub seq: u64,
    pub timestamp_unix_s: u64,
    pub connector_id: String,
    pub scope: String,
    pub mutation: bool,
    pub rehearsal: bool,
    pub allowed: bool,
    pub reason: String,
    pub prev_hash_hex: String,
    pub entry_hash_hex: String,
}

#[derive(Debug, Clone, Default)]
pub struct Blake3AuditLog {
    entries: Vec<AuditEntry>,
}

impl Blake3AuditLog {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    #[must_use]
    pub fn entries(&self) -> &[AuditEntry] {
        &self.entries
    }

    fn genesis_hash_hex() -> String {
        "0000000000000000000000000000000000000000000000000000000000000000".to_string()
    }

    #[allow(clippy::too_many_arguments)]
    fn compute_entry_hash_hex(
        seq: u64,
        timestamp_unix_s: u64,
        connector_id: &str,
        scope: &str,
        mutation: bool,
        rehearsal: bool,
        allowed: bool,
        reason: &str,
        prev_hash_hex: &str,
    ) -> String {
        let mut h = Hasher::new();
        h.update(b"CAELUS-MCP-AUDIT-V1");
        h.update(&seq.to_le_bytes());
        h.update(&timestamp_unix_s.to_le_bytes());
        h.update(connector_id.as_bytes());
        h.update(&[0u8]);
        h.update(scope.as_bytes());
        h.update(&[mutation as u8, rehearsal as u8, allowed as u8]);
        h.update(reason.as_bytes());
        h.update(&[0u8]);
        h.update(prev_hash_hex.as_bytes());
        h.finalize().to_hex().to_string()
    }

    #[allow(clippy::too_many_arguments)]
    pub fn append(
        &mut self,
        timestamp_unix_s: u64,
        connector_id: &str,
        scope: &str,
        mutation: bool,
        rehearsal: bool,
        allowed: bool,
        reason: &str,
    ) -> AuditEntry {
        let seq = (self.entries.len() as u64) + 1;
        let prev_hash_hex = self
            .entries
            .last()
            .map_or_else(Self::genesis_hash_hex, |e| e.entry_hash_hex.clone());
        let entry_hash_hex = Self::compute_entry_hash_hex(
            seq,
            timestamp_unix_s,
            connector_id,
            scope,
            mutation,
            rehearsal,
            allowed,
            reason,
            &prev_hash_hex,
        );
        let entry = AuditEntry {
            seq,
            timestamp_unix_s,
            connector_id: connector_id.to_string(),
            scope: scope.to_string(),
            mutation,
            rehearsal,
            allowed,
            reason: reason.to_string(),
            prev_hash_hex,
            entry_hash_hex,
        };
        self.entries.push(entry.clone());
        entry
    }

    #[must_use]
    pub fn verify_chain(&self) -> bool {
        let mut expected_prev = Self::genesis_hash_hex();
        for (idx, entry) in self.entries.iter().enumerate() {
            if entry.seq != (idx as u64) + 1 || entry.prev_hash_hex != expected_prev {
                return false;
            }
            let recomputed = Self::compute_entry_hash_hex(
                entry.seq,
                entry.timestamp_unix_s,
                &entry.connector_id,
                &entry.scope,
                entry.mutation,
                entry.rehearsal,
                entry.allowed,
                &entry.reason,
                &entry.prev_hash_hex,
            );
            if recomputed != entry.entry_hash_hex {
                return false;
            }
            expected_prev = entry.entry_hash_hex.clone();
        }
        true
    }

    pub fn save_jsonl(&self, path: &Path) -> Result<(), String> {
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
        }
        let mut file = OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(path)
            .map_err(|e| e.to_string())?;
        for entry in &self.entries {
            let line = serde_json::to_string(entry).map_err(|e| e.to_string())?;
            writeln!(file, "{line}").map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    pub fn load_jsonl(path: &Path) -> Result<Self, String> {
        let raw = fs::read_to_string(path).map_err(|e| e.to_string())?;
        let mut entries = Vec::new();
        for line in raw.lines() {
            let t = line.trim();
            if t.is_empty() {
                continue;
            }
            let entry: AuditEntry = serde_json::from_str(t).map_err(|e| e.to_string())?;
            entries.push(entry);
        }
        Ok(Self { entries })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blake3_audit_log_chains_entries_and_detects_tampering() {
        let mut log = Blake3AuditLog::new();
        log.append(
            1_770_000_000,
            "port-erp-tos",
            "berth:read",
            false,
            false,
            true,
            "OK",
        );
        log.append(
            1_770_000_060,
            "documenso-signing",
            "signatures:write",
            true,
            false,
            true,
            "APPROVED",
        );
        assert!(log.verify_chain());

        let tmp =
            std::env::temp_dir().join(format!("caelus_mcp_audit_{}.jsonl", std::process::id()));
        log.save_jsonl(&tmp).expect("save audit");
        let mut reloaded = Blake3AuditLog::load_jsonl(&tmp).expect("load audit");
        assert!(reloaded.verify_chain());

        reloaded.entries[0].allowed = false;
        assert!(!reloaded.verify_chain());
        let _ = fs::remove_file(&tmp);
    }
}
