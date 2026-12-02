//! Coalesced Snapshot & Deterministic Module Feeds (`127.0.0.1:8787`) (`00_MASTER_PROMPT_CARBON.md` §5).
//!
//! Feeds `M15` (Captain Memo), `M32` (Agency Scorecard), `M36` (Local Events CSV/ICS),
//! `M38` (`AUTH-CONTRACT`), `M43` (Morning 60s Brief), and `M45` (`WRK-DIFF`) from a single
//! coalesced endpoint and SSE/WebSocket delta stream without duplicate polling or fake data.

use crate::m38_contracts::{scan_m38_contracts_dir, M38ModuleSnapshot};
use crate::m45_voyages::{scan_m45_voyages_dir, M45ModuleSnapshot, PlannedCorridorScenario};
use caelus_core::diagnostics::{CaelusDiagnostic, DiagnosticEvent, ProvenanceEnvelope};
use caelus_hybrid_db::pier_crdt::{PierCrdtEntry, PierCrdtNamespace, PierCrdtNode};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct M36LocalEventItem {
    pub event_id: String,
    pub summary: String,
    pub start_iso: String,
    pub port_unlocode: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct M43MorningBriefMetrics {
    pub verified_contract_count: usize,
    pub verified_voyage_count: usize,
    pub captain_memo_count: usize,
    pub agency_record_count: usize,
    pub local_event_count: usize,
    pub crdt_state_blake3: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CoalescedDaemonSnapshot {
    pub observed_at_iso: String,
    pub airgap_strict: bool,
    pub vault_head_blake3: String,
    pub crdt_root_blake3: String,
    /// `M15` Captain Memos (`None` when zero verified CRDT memos exist)
    pub m15_captain_memos: Option<Vec<PierCrdtEntry>>,
    /// `M32` Agency Records (`None` when zero verified agency records exist)
    pub m32_agency_records: Option<Vec<PierCrdtEntry>>,
    /// `M36` Local Events CSV/ICS (`None` when `inbox/events/` has no verified items)
    pub m36_local_events: Option<Vec<M36LocalEventItem>>,
    /// `M38` (`AUTH-CONTRACT`)
    pub m38_contracts: M38ModuleSnapshot,
    /// `M43` Morning 60s Brief (`None` if zero verified operational inputs exist — never fabricated!)
    pub m43_morning_brief: Option<M43MorningBriefMetrics>,
    /// `M45` (`WRK-DIFF`)
    pub m45_voyage_diff: M45ModuleSnapshot,
    pub diagnostics: Vec<DiagnosticEvent>,
    pub provenance: ProvenanceEnvelope,
}

/// Parses verified `.ics` (`BEGIN:VEVENT` / `UID:` / `SUMMARY:` / `DTSTART:` / `LOCATION:`) or `.csv`
/// (`event_id,summary,start_iso,port_unlocode`) files in `inbox/events/` for `M36`.
#[must_use]
pub fn scan_m36_events_dir(
    events_dir: &Path,
    observed_at_iso: &str,
) -> (Option<Vec<M36LocalEventItem>>, Vec<DiagnosticEvent>) {
    let mut items = Vec::new();
    let mut diags = Vec::new();

    if let Ok(entries) = fs::read_dir(events_dir) {
        let mut paths: Vec<_> = entries.flatten().map(|e| e.path()).collect();
        paths.sort();
        for p in paths {
            let ext = p
                .extension()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            let Ok(text) = fs::read_to_string(&p) else {
                continue;
            };
            if ext == "csv" {
                for (idx, line) in text.lines().enumerate() {
                    if idx == 0 && line.contains("event_id") {
                        continue;
                    }
                    let cols: Vec<&str> = line.split(',').map(str::trim).collect();
                    if cols.len() >= 4 && !cols[0].is_empty() {
                        items.push(M36LocalEventItem {
                            event_id: cols[0].to_string(),
                            summary: cols[1].to_string(),
                            start_iso: cols[2].to_string(),
                            port_unlocode: cols[3].to_string(),
                        });
                    }
                }
            } else if ext == "ics" {
                let mut uid = String::new();
                let mut summary = String::new();
                let mut dtstart = String::new();
                let mut location = String::new();
                for line in text.lines().map(str::trim) {
                    if line == "BEGIN:VEVENT" {
                        uid.clear();
                        summary.clear();
                        dtstart.clear();
                        location.clear();
                    } else if let Some(v) = line.strip_prefix("UID:") {
                        uid = v.trim().to_string();
                    } else if let Some(v) = line.strip_prefix("SUMMARY:") {
                        summary = v.trim().to_string();
                    } else if let Some(v) = line.strip_prefix("DTSTART:") {
                        dtstart = v.trim().to_string();
                    } else if let Some(v) = line.strip_prefix("LOCATION:") {
                        location = v.trim().to_string();
                    } else if line == "END:VEVENT" && !uid.is_empty() && !summary.is_empty() {
                        items.push(M36LocalEventItem {
                            event_id: uid.clone(),
                            summary: summary.clone(),
                            start_iso: dtstart.clone(),
                            port_unlocode: location.clone(),
                        });
                    }
                }
            }
        }
    }

    if items.is_empty() {
        let prov = ProvenanceEnvelope::seal(
            "USER_VAULT://inbox/events",
            observed_at_iso,
            b"empty",
            vec!["scan_m36_events_dir".to_string()],
        );
        diags.push(DiagnosticEvent::from_diagnostic(
            CaelusDiagnostic::FailClosedDataMissing {
                module_id: "M36".to_string(),
                required_source: "USER_VAULT://inbox/events".to_string(),
            },
            prov,
        ));
        (None, diags)
    } else {
        (Some(items), diags)
    }
}

/// Builds a deterministic coalesced snapshot across `inbox/` (`contracts/`, `voyages/`, `events/`)
/// and the local pier CRDT node (`M15`, `M32`).
#[must_use]
pub fn build_coalesced_snapshot(
    inbox_root: &Path,
    crdt: &PierCrdtNode,
    scenarios: &BTreeMap<String, PlannedCorridorScenario>,
    vault_head_blake3: &str,
    airgap_strict: bool,
    observed_at_iso: &str,
) -> CoalescedDaemonSnapshot {
    let mut diagnostics = Vec::new();

    let memos = crdt.list_namespace(PierCrdtNamespace::M15CaptainMemos);
    let m15_captain_memos = if memos.is_empty() {
        diagnostics.push(DiagnosticEvent::from_diagnostic(
            CaelusDiagnostic::FailClosedDataMissing {
                module_id: "M15".to_string(),
                required_source: "PIER_CRDT://m15_captain_memos".to_string(),
            },
            ProvenanceEnvelope::seal(
                "PIER_CRDT://m15_captain_memos",
                observed_at_iso,
                b"empty",
                vec!["crdt::list_namespace(M15)".to_string()],
            ),
        ));
        None
    } else {
        Some(memos)
    };

    let agencies = crdt.list_namespace(PierCrdtNamespace::M32AgencyRecords);
    let m32_agency_records = if agencies.is_empty() {
        diagnostics.push(DiagnosticEvent::from_diagnostic(
            CaelusDiagnostic::FailClosedDataMissing {
                module_id: "M32".to_string(),
                required_source: "PIER_CRDT://m32_agency_records".to_string(),
            },
            ProvenanceEnvelope::seal(
                "PIER_CRDT://m32_agency_records",
                observed_at_iso,
                b"empty",
                vec!["crdt::list_namespace(M32)".to_string()],
            ),
        ));
        None
    } else {
        Some(agencies)
    };

    let (m36_local_events, mut m36_diags) =
        scan_m36_events_dir(&inbox_root.join("events"), observed_at_iso);
    diagnostics.append(&mut m36_diags);

    let m38_contracts = scan_m38_contracts_dir(&inbox_root.join("contracts"), observed_at_iso);
    diagnostics.extend(m38_contracts.diagnostics.clone());

    let m45_voyage_diff =
        scan_m45_voyages_dir(&inbox_root.join("voyages"), scenarios, observed_at_iso);
    diagnostics.extend(m45_voyage_diff.diagnostics.clone());

    let crdt_root_blake3 = crdt.blake3_root_hex();
    let contract_cnt = m38_contracts.contracts.as_ref().map_or(0, Vec::len);
    let voyage_cnt = m45_voyage_diff.rows.as_ref().map_or(0, Vec::len);
    let memo_cnt = m15_captain_memos.as_ref().map_or(0, Vec::len);
    let agy_cnt = m32_agency_records.as_ref().map_or(0, Vec::len);
    let evt_cnt = m36_local_events.as_ref().map_or(0, Vec::len);

    let m43_morning_brief = if contract_cnt + voyage_cnt + memo_cnt + agy_cnt + evt_cnt == 0 {
        diagnostics.push(DiagnosticEvent::from_diagnostic(
            CaelusDiagnostic::FailClosedDataMissing {
                module_id: "M43".to_string(),
                required_source: "COALESCED://m15+m32+m36+m38+m45".to_string(),
            },
            ProvenanceEnvelope::seal(
                "COALESCED://m43_morning_brief",
                observed_at_iso,
                b"empty",
                vec!["coalesced::synthesize_m43".to_string()],
            ),
        ));
        None
    } else {
        Some(M43MorningBriefMetrics {
            verified_contract_count: contract_cnt,
            verified_voyage_count: voyage_cnt,
            captain_memo_count: memo_cnt,
            agency_record_count: agy_cnt,
            local_event_count: evt_cnt,
            crdt_state_blake3: crdt_root_blake3.clone(),
        })
    };

    let seal_material = format!(
        "{observed_at_iso}|{airgap_strict}|{vault_head_blake3}|{crdt_root_blake3}|{contract_cnt}|{voyage_cnt}|{memo_cnt}|{agy_cnt}|{evt_cnt}"
    );
    let provenance = ProvenanceEnvelope::seal(
        "CARBON_DAEMON://127.0.0.1:8787/api/v1/snapshot",
        observed_at_iso,
        seal_material.as_bytes(),
        vec![
            "scan_m38_contracts_dir".to_string(),
            "scan_m45_voyages_dir".to_string(),
            "scan_m36_events_dir".to_string(),
            "pier_crdt_snapshot".to_string(),
        ],
    );

    CoalescedDaemonSnapshot {
        observed_at_iso: observed_at_iso.to_string(),
        airgap_strict,
        vault_head_blake3: vault_head_blake3.to_string(),
        crdt_root_blake3,
        m15_captain_memos,
        m32_agency_records,
        m36_local_events,
        m38_contracts,
        m43_morning_brief,
        m45_voyage_diff,
        diagnostics,
        provenance,
    }
}
