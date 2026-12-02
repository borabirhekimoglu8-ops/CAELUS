//! Deterministic Binary SHA-256 Merkle-Tree Offline Sync Engine (Item 37).
//!
//! Enables air-gapped / intermittent-link CAELUS nodes to compare state in `O(1)` via root digest
//! and isolate missing or newer `(caelus_uid, system_time_ms, record_sha256)` records deterministically.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use uuid::Uuid;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MerkleLeafState {
    pub caelus_uid: Uuid,
    pub system_time_ms: i64,
    pub record_sha256: String,
}

impl MerkleLeafState {
    #[must_use]
    pub fn leaf_digest(&self) -> [u8; 32] {
        let mut h = Sha256::new();
        h.update([0x00]); // RFC 6962 leaf domain separator
        h.update(self.caelus_uid.as_bytes());
        h.update(self.system_time_ms.to_le_bytes());
        h.update(self.record_sha256.as_bytes());
        h.finalize().into()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MerkleSyncSummary {
    pub root_sha256: String,
    pub leaf_count: usize,
    /// 16-bucket prefix hashes (`uid_byte_0 >> 4`) for rapid sub-tree pruning before leaf diffing.
    pub bucket_hashes: [String; 16],
}

/// Deterministic sorted Merkle state index keyed by `caelus_uid`.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct MerkleOfflineSyncTree {
    leaves: BTreeMap<Uuid, MerkleLeafState>,
}

impl MerkleOfflineSyncTree {
    #[must_use]
    pub fn new() -> Self {
        Self {
            leaves: BTreeMap::new(),
        }
    }

    pub fn upsert_leaf(&mut self, leaf: MerkleLeafState) {
        match self.leaves.get(&leaf.caelus_uid) {
            Some(existing) if existing.system_time_ms > leaf.system_time_ms => {}
            Some(existing)
                if existing.system_time_ms == leaf.system_time_ms
                    && existing.record_sha256 >= leaf.record_sha256 => {}
            _ => {
                let _ = self.leaves.insert(leaf.caelus_uid, leaf);
            }
        }
    }

    #[must_use]
    pub fn len(&self) -> usize {
        self.leaves.len()
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.leaves.is_empty()
    }

    #[must_use]
    pub fn root_digest(&self) -> [u8; 32] {
        if self.leaves.is_empty() {
            return Sha256::digest(b"CAELUS_MERKLE_EMPTY_V1").into();
        }
        let mut level: Vec<[u8; 32]> = self
            .leaves
            .values()
            .map(MerkleLeafState::leaf_digest)
            .collect();
        while level.len() > 1 {
            let mut next = Vec::with_capacity(level.len().div_ceil(2));
            let mut idx = 0;
            while idx < level.len() {
                let left = level[idx];
                let right = if idx + 1 < level.len() {
                    level[idx + 1]
                } else {
                    left
                };
                let mut h = Sha256::new();
                h.update([0x01]); // RFC 6962 internal node domain separator
                h.update(left);
                h.update(right);
                next.push(h.finalize().into());
                idx += 2;
            }
            level = next;
        }
        level[0]
    }

    #[must_use]
    pub fn summary(&self) -> MerkleSyncSummary {
        let mut bucket_hashers: [Sha256; 16] = std::array::from_fn(|i| {
            let mut h = Sha256::new();
            h.update([b'B', i as u8]);
            h
        });
        for (uid, leaf) in &self.leaves {
            let bucket = (uid.as_bytes()[0] >> 4) as usize;
            bucket_hashers[bucket].update(leaf.leaf_digest());
        }
        let bucket_hashes =
            std::array::from_fn(|i| hex::encode(bucket_hashers[i].clone().finalize()));
        MerkleSyncSummary {
            root_sha256: hex::encode(self.root_digest()),
            leaf_count: self.leaves.len(),
            bucket_hashes,
        }
    }

    /// Computes leaves present in `self` that `peer` is missing or has stale versions of,
    /// skipping identical buckets in `O(1)` per matching 1/16th keyspace partition.
    #[must_use]
    pub fn diff_outbound_for_peer(&self, peer_leaves: &Self) -> Vec<MerkleLeafState> {
        let my_sum = self.summary();
        let peer_sum = peer_leaves.summary();
        if my_sum.root_sha256 == peer_sum.root_sha256 {
            return Vec::new();
        }

        let mut delta = Vec::new();
        for (uid, my_leaf) in &self.leaves {
            let bucket = (uid.as_bytes()[0] >> 4) as usize;
            if my_sum.bucket_hashes[bucket] == peer_sum.bucket_hashes[bucket] {
                continue;
            }
            let send = match peer_leaves.leaves.get(uid) {
                None => true,
                Some(peer_leaf) => {
                    my_leaf.system_time_ms > peer_leaf.system_time_ms
                        || (my_leaf.system_time_ms == peer_leaf.system_time_ms
                            && my_leaf.record_sha256 != peer_leaf.record_sha256)
                }
            };
            if send {
                delta.push(my_leaf.clone());
            }
        }
        delta
    }

    pub fn apply_inbound_delta(&mut self, inbound: &[MerkleLeafState]) -> usize {
        let before = self.summary().root_sha256;
        for leaf in inbound {
            self.upsert_leaf(leaf.clone());
        }
        if self.summary().root_sha256 == before {
            0
        } else {
            inbound.len()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn merkle_tree_converges_offline_peers_with_bucket_pruning() {
        let mut node_a = MerkleOfflineSyncTree::new();
        let mut node_b = MerkleOfflineSyncTree::new();

        for i in 1..=20u128 {
            let leaf = MerkleLeafState {
                caelus_uid: Uuid::from_u128(i * 0x0100_0000_0000_0000_0000_0000_0000_0001),
                system_time_ms: 1_796_000_000_000,
                record_sha256: format!("{i:064x}"),
            };
            node_a.upsert_leaf(leaf.clone());
            if i <= 18 {
                node_b.upsert_leaf(leaf);
            }
        }

        assert_ne!(node_a.summary().root_sha256, node_b.summary().root_sha256);
        let delta = node_a.diff_outbound_for_peer(&node_b);
        assert_eq!(delta.len(), 2);

        let _ = node_b.apply_inbound_delta(&delta);
        assert_eq!(node_a.summary().root_sha256, node_b.summary().root_sha256);
        assert!(node_a.diff_outbound_for_peer(&node_b).is_empty());
    }
}
