#![forbid(unsafe_code)]
#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]
//! Multi-Pier Offline Sync CRDT (`Automerge` + Deterministic BLAKE3 State Root)
//! (`00_MASTER_PROMPT_CARBON.md` §4 & `03_VERIFICATION_AND_DST_SPEC.md` §3 F4).
//!
//! Synchronizes offline pier terminals across:
//! - `M15`: Captain Memos (`captain_memos`)
//! - `M32`: Agency Records (`agency_records`)
//! - `M42`: Operational Decision Notes (`decision_notes`)
//!
//! Guarantees strong eventual consistency and an identical canonical BLAKE3 root digest across
//! arbitrary out-of-order / duplicate / delayed merges across 3+ pier terminals.

use automerge::transaction::Transactable;
use automerge::{ActorId, AutoCommit, ObjId, ObjType, Prop, ReadDoc, ScalarValue};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PierCrdtNamespace {
    /// `M15` Captain Memos
    M15CaptainMemos,
    /// `M32` Agency Field Records
    M32AgencyRecords,
    /// `M42` Decision Notes
    M42DecisionNotes,
}

impl PierCrdtNamespace {
    #[must_use]
    pub const fn map_key(self) -> &'static str {
        match self {
            Self::M15CaptainMemos => "m15_captain_memos",
            Self::M32AgencyRecords => "m32_agency_records",
            Self::M42DecisionNotes => "m42_decision_notes",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PierCrdtEntry {
    pub record_key: String,
    pub payload_json: String,
    pub hlc_ms: u64,
    pub author_pier_id: String,
}

/// Offline-first CRDT terminal state backed by `Automerge` binary document + deterministic HLC LWW resolution.
pub struct PierCrdtNode {
    pier_id: String,
    doc: AutoCommit,
    /// Deterministic HLC LWW register mirror ensuring commutative/associative/idempotent winner selection
    /// even when two offline piers initialize top-level maps independently before their first sync!
    entries: BTreeMap<(PierCrdtNamespace, String), PierCrdtEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PierSyncPacket {
    pub origin_pier_id: String,
    pub automerge_save_bytes: Vec<u8>,
    pub entries_snapshot: Vec<(PierCrdtNamespace, PierCrdtEntry)>,
}

impl PierCrdtNode {
    pub fn new(pier_id: impl Into<String>, deterministic_actor_seed: u64) -> Self {
        let pier_id_s = pier_id.into();
        let mut actor_bytes = [0u8; 16];
        actor_bytes[0..8].copy_from_slice(&deterministic_actor_seed.to_le_bytes());
        let hash = blake3::hash(pier_id_s.as_bytes());
        actor_bytes[8..16].copy_from_slice(&hash.as_bytes()[0..8]);

        let doc = AutoCommit::new().with_actor(ActorId::from(actor_bytes));
        Self {
            pier_id: pier_id_s,
            doc,
            entries: BTreeMap::new(),
        }
    }

    #[must_use]
    pub fn pier_id(&self) -> &str {
        &self.pier_id
    }

    fn ensure_namespace_obj(&mut self, ns: PierCrdtNamespace) -> Result<ObjId, String> {
        if let Ok(Some((_, id))) = self.doc.get(automerge::ROOT, ns.map_key()) {
            return Ok(id);
        }
        self.doc
            .put_object(automerge::ROOT, ns.map_key(), ObjType::Map)
            .map_err(|e| format!("CRDT_MAP_INIT:{e}"))
    }

    pub fn upsert_entry(
        &mut self,
        ns: PierCrdtNamespace,
        record_key: impl Into<String>,
        payload_json: impl Into<String>,
        hlc_ms: u64,
    ) -> Result<(), String> {
        let key_s = record_key.into();
        let payload_s = payload_json.into();
        let entry = PierCrdtEntry {
            record_key: key_s.clone(),
            payload_json: payload_s.clone(),
            hlc_ms,
            author_pier_id: self.pier_id.clone(),
        };
        self.apply_entry_lww(ns, entry)?;
        Ok(())
    }

    fn apply_entry_lww(
        &mut self,
        ns: PierCrdtNamespace,
        candidate: PierCrdtEntry,
    ) -> Result<bool, String> {
        let map_key = (ns, candidate.record_key.clone());
        let should_replace = match self.entries.get(&map_key) {
            None => true,
            Some(existing) => {
                (
                    candidate.hlc_ms,
                    candidate.author_pier_id.as_str(),
                    candidate.payload_json.as_str(),
                ) > (
                    existing.hlc_ms,
                    existing.author_pier_id.as_str(),
                    existing.payload_json.as_str(),
                )
            }
        };
        if should_replace {
            let ns_obj = self.ensure_namespace_obj(ns)?;
            let encoded = serde_json::to_string(&candidate)
                .map_err(|e| format!("CRDT_ENTRY_SERIALIZE:{e}"))?;
            self.doc
                .put(
                    &ns_obj,
                    Prop::Map(candidate.record_key.clone()),
                    ScalarValue::Str(encoded.into()),
                )
                .map_err(|e| format!("CRDT_DOC_PUT:{e}"))?;
            let _ = self.entries.insert(map_key, candidate);
            Ok(true)
        } else {
            Ok(false)
        }
    }

    /// Exports an air-gap transferable CRDT sync packet (USB / VDES / local LAN pier sync).
    pub fn export_sync_packet(&mut self) -> PierSyncPacket {
        let automerge_save_bytes = self.doc.save();
        let entries_snapshot = self
            .entries
            .iter()
            .map(|((ns, _), v)| (*ns, v.clone()))
            .collect();
        PierSyncPacket {
            origin_pier_id: self.pier_id.clone(),
            automerge_save_bytes,
            entries_snapshot,
        }
    }

    /// Merges a remote pier's Automerge CRDT log + HLC LWW entries (idempotent, commutative, associative).
    pub fn merge_sync_packet(&mut self, packet: &PierSyncPacket) -> Result<usize, String> {
        let mut remote_doc = AutoCommit::load(&packet.automerge_save_bytes)
            .map_err(|e| format!("CRDT_AUTOMERGE_LOAD:{e}"))?;
        let _ = self
            .doc
            .merge(&mut remote_doc)
            .map_err(|e| format!("CRDT_AUTOMERGE_MERGE:{e}"))?;

        let mut updated = 0usize;
        for (ns, entry) in &packet.entries_snapshot {
            if self.apply_entry_lww(*ns, entry.clone())? {
                updated += 1;
            }
        }

        // Also reconcile any entries embedded directly inside the Automerge document map
        for ns in [
            PierCrdtNamespace::M15CaptainMemos,
            PierCrdtNamespace::M32AgencyRecords,
            PierCrdtNamespace::M42DecisionNotes,
        ] {
            if let Ok(Some((_, obj_id))) = self.doc.get(automerge::ROOT, ns.map_key()) {
                let keys: Vec<String> = self.doc.keys(&obj_id).collect();
                for k in keys {
                    if let Ok(Some((automerge::Value::Scalar(s), _))) =
                        self.doc.get(&obj_id, k.as_str())
                    {
                        if let ScalarValue::Str(raw_json) = s.as_ref() {
                            if let Ok(parsed) = serde_json::from_str::<PierCrdtEntry>(raw_json) {
                                if self.apply_entry_lww(ns, parsed)? {
                                    updated += 1;
                                }
                            }
                        }
                    }
                }
            }
        }
        Ok(updated)
    }

    #[must_use]
    pub fn list_namespace(&self, ns: PierCrdtNamespace) -> Vec<PierCrdtEntry> {
        self.entries
            .iter()
            .filter_map(|((entry_ns, _), val)| {
                if *entry_ns == ns {
                    Some(val.clone())
                } else {
                    None
                }
            })
            .collect()
    }

    /// Computes canonical BLAKE3 Merkle state digest over all converged CRDT registers.
    #[must_use]
    pub fn blake3_root_hex(&self) -> String {
        let mut hasher = blake3::Hasher::new();
        hasher.update(b"CAELUS_PIER_CRDT_ROOT_V1");
        for ((ns, key), entry) in &self.entries {
            hasher.update(b"|");
            hasher.update(ns.map_key().as_bytes());
            hasher.update(b":");
            hasher.update(key.as_bytes());
            hasher.update(b":");
            hasher.update(&entry.hlc_ms.to_le_bytes());
            hasher.update(b":");
            hasher.update(entry.author_pier_id.as_bytes());
            hasher.update(b":");
            hasher.update(entry.payload_json.as_bytes());
        }
        hasher.finalize().to_hex().to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn three_pier_out_of_order_crdt_merges_converge_to_identical_blake3_root() -> Result<(), String>
    {
        let mut pier_a = PierCrdtNode::new("PIER-A", 1);
        let mut pier_b = PierCrdtNode::new("PIER-B", 2);
        let mut pier_c = PierCrdtNode::new("PIER-C", 3);

        pier_a.upsert_entry(
            PierCrdtNamespace::M15CaptainMemos,
            "MEMO-01",
            r#"{"swell_m":1.8,"berth":"E2"}"#,
            1_001,
        )?;
        pier_b.upsert_entry(
            PierCrdtNamespace::M32AgencyRecords,
            "AGY-GRPIR",
            r#"{"turnaround_min":42}"#,
            1_002,
        )?;
        // Concurrent edit to MEMO-01 on Pier-C with higher HLC timestamp
        pier_c.upsert_entry(
            PierCrdtNamespace::M15CaptainMemos,
            "MEMO-01",
            r#"{"swell_m":2.1,"berth":"E2"}"#,
            1_005,
        )?;
        pier_c.upsert_entry(
            PierCrdtNamespace::M42DecisionNotes,
            "DEC-09",
            r#"{"approved":true}"#,
            1_006,
        )?;

        let pkt_a = pier_a.export_sync_packet();
        let pkt_b = pier_b.export_sync_packet();
        let pkt_c = pier_c.export_sync_packet();

        // Out-of-order & duplicate delivery permutations across the 3 piers:
        // Pier-A receives C then B then C again
        let _ = pier_a.merge_sync_packet(&pkt_c)?;
        let _ = pier_a.merge_sync_packet(&pkt_b)?;
        let _ = pier_a.merge_sync_packet(&pkt_c)?;

        // Pier-B receives A then C
        let _ = pier_b.merge_sync_packet(&pkt_a)?;
        let _ = pier_b.merge_sync_packet(&pkt_c)?;

        // Pier-C receives B then A
        let _ = pier_c.merge_sync_packet(&pkt_b)?;
        let _ = pier_c.merge_sync_packet(&pkt_a)?;

        let root_a = pier_a.blake3_root_hex();
        let root_b = pier_b.blake3_root_hex();
        let root_c = pier_c.blake3_root_hex();
        assert_eq!(root_a, root_b);
        assert_eq!(root_b, root_c);
        Ok(())
    }
}
