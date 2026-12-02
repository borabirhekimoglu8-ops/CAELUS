//! TLA+ Implementation-to-Spec State Machine (`verification/tla/CaelusFailClosedSync.tla`).
//!
//! Binds TLA+ state variables and actions 1:1 to deterministic Rust enums (`00_MASTER_PROMPT_CARBON_FORMAL_RD.md` §1.3)
//! and serializes NDJSON execution traces (`target/dst_trace.ndjson`) replayed directly through TLC
//! (`CaelusFailClosedSyncTrace.tla`) to prove implementation-to-spec refinement.

use crate::diagnostics::CaelusDiagnostic;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

/// Maps 1:1 to TLA+ `uiTelemetry \in {"VERI_YOK", "VERIFIED_LIVE"}`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub enum UiTelemetryMode {
    #[serde(rename = "VERI_YOK")]
    VeriYok,
    #[serde(rename = "VERIFIED_LIVE")]
    VerifiedLive,
}

impl UiTelemetryMode {
    #[must_use]
    pub const fn as_tla_str(self) -> &'static str {
        match self {
            Self::VeriYok => "VERI_YOK",
            Self::VerifiedLive => "VERIFIED_LIVE",
        }
    }
}

/// Maps 1:1 to TLA+ `inboxStage[f] \in {"ABSENT", "WRITING", "CORRUPT", "VERIFIED"}`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub enum InboxFileStage {
    #[serde(rename = "ABSENT")]
    Absent,
    #[serde(rename = "WRITING")]
    Writing,
    #[serde(rename = "CORRUPT")]
    Corrupt,
    #[serde(rename = "VERIFIED")]
    Verified,
}

impl InboxFileStage {
    #[must_use]
    pub const fn as_tla_str(self) -> &'static str {
        match self {
            Self::Absent => "ABSENT",
            Self::Writing => "WRITING",
            Self::Corrupt => "CORRUPT",
            Self::Verified => "VERIFIED",
        }
    }
}

/// Maps 1:1 to the actions in `CaelusFailClosedSync!Next`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "action", content = "args")]
pub enum TlaProtocolAction {
    Init,
    LocalPierWrite { pier: String, record: u32 },
    SyncPiers { p1: String, p2: String },
    LinkDrop { pier: String },
    LinkRecover { pier: String },
    DaemonCrash,
    DaemonRestart,
    DaemonEmitVerified,
    InboxStartWrite { file_id: u32 },
    InboxCorrupt { file_id: u32 },
    InboxVerifyAndCommit { file_id: u32 },
}

impl TlaProtocolAction {
    #[must_use]
    pub const fn action_name(&self) -> &'static str {
        match self {
            Self::Init => "Init",
            Self::LocalPierWrite { .. } => "LocalPierWrite",
            Self::SyncPiers { .. } => "SyncPiers",
            Self::LinkDrop { .. } => "LinkDrop",
            Self::LinkRecover { .. } => "LinkRecover",
            Self::DaemonCrash => "DaemonCrash",
            Self::DaemonRestart => "DaemonRestart",
            Self::DaemonEmitVerified => "DaemonEmitVerified",
            Self::InboxStartWrite { .. } => "InboxStartWrite",
            Self::InboxCorrupt { .. } => "InboxCorrupt",
            Self::InboxVerifyAndCommit { .. } => "InboxVerifyAndCommit",
        }
    }
}

/// Concrete state mirroring `vars == <<pierRecords, merkleRoot, linkUp, dropBudget, daemonUp, uiTelemetry, inboxStage, committedInbox>>`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaelusProtocolState {
    pub step: u64,
    pub action: String,
    pub pier_records: BTreeMap<String, BTreeSet<u32>>,
    pub merkle_root: BTreeMap<String, u64>,
    pub link_up: BTreeMap<String, bool>,
    pub drop_budget: u32,
    pub daemon_up: bool,
    pub ui_telemetry: UiTelemetryMode,
    /// Stringified `1..MaxInboxFiles` keys (`"1"`, `"2"`, ...) so JSON maps parse cleanly in TLA+ `Json` module.
    pub inbox_stage: BTreeMap<String, InboxFileStage>,
    pub committed_inbox: BTreeSet<u32>,
    #[serde(skip)]
    max_records: u32,
    #[serde(skip)]
    max_inbox_files: u32,
}

impl CaelusProtocolState {
    /// Initializes protocol state matching `CaelusFailClosedSync!Init`.
    #[must_use]
    pub fn init(piers: &[&str], max_records: u32, max_inbox_files: u32, drop_budget: u32) -> Self {
        let mut pier_records = BTreeMap::new();
        let mut merkle_root = BTreeMap::new();
        let mut link_up = BTreeMap::new();
        for &p in piers {
            pier_records.insert(p.to_string(), BTreeSet::new());
            merkle_root.insert(p.to_string(), 0u64);
            link_up.insert(p.to_string(), true);
        }
        let mut inbox_stage = BTreeMap::new();
        for f in 1..=max_inbox_files {
            inbox_stage.insert(f.to_string(), InboxFileStage::Absent);
        }
        Self {
            step: 0,
            action: "Init".to_string(),
            pier_records,
            merkle_root,
            link_up,
            drop_budget,
            daemon_up: true,
            ui_telemetry: UiTelemetryMode::VeriYok,
            inbox_stage,
            committed_inbox: BTreeSet::new(),
            max_records,
            max_inbox_files,
        }
    }

    #[must_use]
    pub fn max_merkle_height(&self) -> u64 {
        (self.pier_records.len() as u64) * (self.max_records as u64) * 2
    }

    /// Applies a protocol transition atomically if and only if its TLA+ guard is enabled,
    /// then verifies all 5 TLA+ safety invariants on the resulting state.
    pub fn apply_action(&mut self, act: &TlaProtocolAction) -> Result<bool, CaelusDiagnostic> {
        let prev_merkle = self.merkle_root.clone();
        let act_name = act.action_name().to_string();

        let enabled = match act {
            TlaProtocolAction::Init => false,
            TlaProtocolAction::LocalPierWrite { pier, record } => {
                if *record == 0 || *record > self.max_records {
                    false
                } else if let (Some(recs), Some(root)) = (
                    self.pier_records.get(pier),
                    self.merkle_root.get(pier).copied(),
                ) {
                    if !recs.contains(record) && root < self.max_merkle_height() {
                        if let Some(r_mut) = self.pier_records.get_mut(pier) {
                            r_mut.insert(*record);
                        }
                        if let Some(m_mut) = self.merkle_root.get_mut(pier) {
                            *m_mut = root + 1;
                        }
                        true
                    } else {
                        false
                    }
                } else {
                    false
                }
            }
            TlaProtocolAction::SyncPiers { p1, p2 } => {
                if p1 == p2 {
                    false
                } else {
                    let l1 = self.link_up.get(p1).copied().unwrap_or(false);
                    let l2 = self.link_up.get(p2).copied().unwrap_or(false);
                    let r1_opt = self.pier_records.get(p1).cloned();
                    let r2_opt = self.pier_records.get(p2).cloned();
                    let m1 = self.merkle_root.get(p1).copied().unwrap_or(0);
                    let m2 = self.merkle_root.get(p2).copied().unwrap_or(0);
                    match (r1_opt, r2_opt) {
                        (Some(r1), Some(r2)) if l1 && l2 && r1 != r2 => {
                            let next_root = m1.max(m2) + 1;
                            if next_root <= self.max_merkle_height() {
                                let merged: BTreeSet<u32> = r1.union(&r2).copied().collect();
                                self.pier_records.insert(p1.clone(), merged.clone());
                                self.pier_records.insert(p2.clone(), merged);
                                self.merkle_root.insert(p1.clone(), next_root);
                                self.merkle_root.insert(p2.clone(), next_root);
                                true
                            } else {
                                false
                            }
                        }
                        _ => false,
                    }
                }
            }
            TlaProtocolAction::LinkDrop { pier } => {
                if self.drop_budget > 0 && self.link_up.get(pier).copied() == Some(true) {
                    self.link_up.insert(pier.clone(), false);
                    self.drop_budget -= 1;
                    true
                } else {
                    false
                }
            }
            TlaProtocolAction::LinkRecover { pier } => {
                if self.link_up.get(pier).copied() == Some(false) {
                    self.link_up.insert(pier.clone(), true);
                    true
                } else {
                    false
                }
            }
            TlaProtocolAction::DaemonCrash => {
                if self.daemon_up {
                    self.daemon_up = false;
                    self.ui_telemetry = UiTelemetryMode::VeriYok;
                    true
                } else {
                    false
                }
            }
            TlaProtocolAction::DaemonRestart => {
                if !self.daemon_up {
                    self.daemon_up = true;
                    self.ui_telemetry = UiTelemetryMode::VeriYok;
                    true
                } else {
                    false
                }
            }
            TlaProtocolAction::DaemonEmitVerified => {
                if self.daemon_up && self.ui_telemetry != UiTelemetryMode::VerifiedLive {
                    self.ui_telemetry = UiTelemetryMode::VerifiedLive;
                    true
                } else {
                    false
                }
            }
            TlaProtocolAction::InboxStartWrite { file_id } => {
                let k = file_id.to_string();
                if *file_id >= 1
                    && *file_id <= self.max_inbox_files
                    && self.inbox_stage.get(&k).copied() == Some(InboxFileStage::Absent)
                {
                    self.inbox_stage.insert(k, InboxFileStage::Writing);
                    true
                } else {
                    false
                }
            }
            TlaProtocolAction::InboxCorrupt { file_id } => {
                let k = file_id.to_string();
                if self.inbox_stage.get(&k).copied() == Some(InboxFileStage::Writing) {
                    self.inbox_stage.insert(k, InboxFileStage::Corrupt);
                    true
                } else {
                    false
                }
            }
            TlaProtocolAction::InboxVerifyAndCommit { file_id } => {
                let k = file_id.to_string();
                if self.daemon_up
                    && self.inbox_stage.get(&k).copied() == Some(InboxFileStage::Writing)
                {
                    self.inbox_stage.insert(k, InboxFileStage::Verified);
                    self.committed_inbox.insert(*file_id);
                    true
                } else {
                    false
                }
            }
        };

        if enabled {
            self.step += 1;
            self.action = act_name;
            self.verify_tla_invariants(Some(&prev_merkle))?;
        }

        Ok(enabled)
    }

    /// Checks all 5 TLA+ safety/action invariants directly on the Rust state machine.
    pub fn verify_tla_invariants(
        &self,
        prev_merkle: Option<&BTreeMap<String, u64>>,
    ) -> Result<(), CaelusDiagnostic> {
        let breach = |name: &str| CaelusDiagnostic::TlaTraceInvariantBreach {
            invariant_name: name.to_string(),
            state_step: self.step,
        };

        // 1. TypeOK
        for (p, recs) in &self.pier_records {
            if recs.iter().any(|&r| r == 0 || r > self.max_records) {
                return Err(breach("TypeOK"));
            }
            let Some(&root) = self.merkle_root.get(p) else {
                return Err(breach("TypeOK"));
            };
            if root > self.max_merkle_height() {
                return Err(breach("TypeOK"));
            }
        }
        if self
            .committed_inbox
            .iter()
            .any(|&f| f == 0 || f > self.max_inbox_files)
        {
            return Err(breach("TypeOK"));
        }

        // 2. StrictFailClosedOnMissingData: (~daemonUp) => (uiTelemetry = "VERI_YOK")
        if !self.daemon_up && self.ui_telemetry != UiTelemetryMode::VeriYok {
            return Err(breach("StrictFailClosedOnMissingData"));
        }

        // 3. NoPartialInboxCommit: \A f \in committedInbox : inboxStage[f] = "VERIFIED"
        for &f in &self.committed_inbox {
            if self.inbox_stage.get(&f.to_string()).copied() != Some(InboxFileStage::Verified) {
                return Err(breach("NoPartialInboxCommit"));
            }
        }

        // 4. NoSplitBrainState: \A p \in Piers : Cardinality(pierRecords[p]) <= merkleRoot[p]
        for (p, recs) in &self.pier_records {
            let root = self.merkle_root.get(p).copied().unwrap_or(0);
            if (recs.len() as u64) > root {
                return Err(breach("NoSplitBrainState"));
            }
        }

        // 5. MonotonicMerkleDagRoot: [][\A p \in Piers : merkleRoot'[p] >= merkleRoot[p]]_vars
        if let Some(prev) = prev_merkle {
            for (p, &prev_h) in prev {
                let cur_h = self.merkle_root.get(p).copied().unwrap_or(0);
                if cur_h < prev_h {
                    return Err(breach("MonotonicMerkleDagRoot"));
                }
            }
        }

        Ok(())
    }

    /// Serializes this state as a single canonical NDJSON line for TLC trace validation.
    pub fn to_ndjson_line(&self) -> Result<String, String> {
        serde_json::to_string(self).map_err(|e| format!("NDJSON_TRACE_SERIALIZE_ERR:{e}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn state_machine_enforces_fail_closed_and_monotonic_merkle_invariants() -> Result<(), String> {
        let mut st =
            CaelusProtocolState::init(&["Pier_Cesme", "Pier_Seferihisar", "Pier_Chios"], 3, 2, 4);
        st.verify_tla_invariants(None)
            .map_err(|d| d.i18n_key().to_string())?;

        assert!(st
            .apply_action(&TlaProtocolAction::DaemonEmitVerified)
            .map_err(|d| d.i18n_key().to_string())?);
        assert_eq!(st.ui_telemetry, UiTelemetryMode::VerifiedLive);

        // DaemonCrash atomically resets uiTelemetry to VERI_YOK
        assert!(st
            .apply_action(&TlaProtocolAction::DaemonCrash)
            .map_err(|d| d.i18n_key().to_string())?);
        assert_eq!(st.ui_telemetry, UiTelemetryMode::VeriYok);

        // While daemon is down, InboxVerifyAndCommit is strictly disabled
        assert!(st
            .apply_action(&TlaProtocolAction::InboxStartWrite { file_id: 1 })
            .map_err(|d| d.i18n_key().to_string())?);
        assert!(!st
            .apply_action(&TlaProtocolAction::InboxVerifyAndCommit { file_id: 1 })
            .map_err(|d| d.i18n_key().to_string())?);

        Ok(())
    }
}
