//! Instant Cold-Start Persistence (`redb` ACID B-tree + `rkyv` zero-copy `bytecheck` validation)
//! (`00_MASTER_PROMPT_CARBON.md` §1 & `01_SYSTEM_ARCHITECTURE_RFC.md` §1).
//!
//! Stores 8-byte aligned `rkyv` archived state slices inside pure-Rust `redb` tables so
//! cold-start hydration validates and reads records directly from mmap-backed pages without
//! heap deserialization churn.

use redb::{Database, ReadableDatabase, TableDefinition};
use rkyv::{Archive, Deserialize, Serialize};
use std::path::Path;

const HYDRATION_TABLE: TableDefinition<&str, &[u8]> =
    TableDefinition::new("carbon_rkyv_hydration_v1");

#[derive(
    Archive, Serialize, Deserialize, serde::Serialize, serde::Deserialize, Debug, Clone, PartialEq,
)]
pub struct ColdStartVesselEntry {
    pub imo: u32,
    pub mmsi: u32,
    pub h3_res9: u64,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub sog_knots: f32,
    pub cog_deg: f32,
    pub draft_m: f32,
    pub observed_epoch_ms: i64,
}

#[derive(
    Archive,
    Serialize,
    Deserialize,
    serde::Serialize,
    serde::Deserialize,
    Debug,
    Clone,
    PartialEq,
    Default,
)]
pub struct ColdStartHydrationBundle {
    pub snapshot_epoch_ms: i64,
    pub schema_version: u32,
    pub state_blake3_hex: String,
    pub vessels: Vec<ColdStartVesselEntry>,
    pub active_port_unlocodes: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RedbRkyvError {
    DatabaseOpen(String),
    Transaction(String),
    Table(String),
    Commit(String),
    RkyvEncode(String),
    RkyvBytecheckFailed(String),
    KeyNotFound(String),
}

impl std::fmt::Display for RedbRkyvError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::DatabaseOpen(e) => write!(f, "REDB_OPEN_ERR:{e}"),
            Self::Transaction(e) => write!(f, "REDB_TXN_ERR:{e}"),
            Self::Table(e) => write!(f, "REDB_TABLE_ERR:{e}"),
            Self::Commit(e) => write!(f, "REDB_COMMIT_ERR:{e}"),
            Self::RkyvEncode(e) => write!(f, "RKYV_ENCODE_ERR:{e}"),
            Self::RkyvBytecheckFailed(e) => write!(f, "RKYV_BYTECHECK_ERR:{e}"),
            Self::KeyNotFound(k) => write!(f, "REDB_KEY_MISSING:{k}"),
        }
    }
}

impl std::error::Error for RedbRkyvError {}

/// Pure-Rust ACID `redb` store backing validated zero-copy `rkyv` (`bytecheck`) hydration.
pub struct RedbRkyvHydrationStore {
    db: Database,
}

impl RedbRkyvHydrationStore {
    pub fn open(path: &Path) -> Result<Self, RedbRkyvError> {
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)
                    .map_err(|e| RedbRkyvError::DatabaseOpen(e.to_string()))?;
            }
        }
        let db = Database::create(path).map_err(|e| RedbRkyvError::DatabaseOpen(e.to_string()))?;
        let write_txn = db
            .begin_write()
            .map_err(|e| RedbRkyvError::Transaction(e.to_string()))?;
        {
            let _ = write_txn
                .open_table(HYDRATION_TABLE)
                .map_err(|e| RedbRkyvError::Table(e.to_string()))?;
        }
        write_txn
            .commit()
            .map_err(|e| RedbRkyvError::Commit(e.to_string()))?;
        Ok(Self { db })
    }

    /// Serializes `bundle` with `rkyv` and commits it atomically into `redb`.
    pub fn put_bundle(
        &self,
        key: &str,
        bundle: &ColdStartHydrationBundle,
    ) -> Result<usize, RedbRkyvError> {
        let aligned = rkyv::to_bytes::<rkyv::rancor::Error>(bundle)
            .map_err(|e| RedbRkyvError::RkyvEncode(e.to_string()))?;
        let write_txn = self
            .db
            .begin_write()
            .map_err(|e| RedbRkyvError::Transaction(e.to_string()))?;
        {
            let mut table = write_txn
                .open_table(HYDRATION_TABLE)
                .map_err(|e| RedbRkyvError::Table(e.to_string()))?;
            let _ = table
                .insert(key, aligned.as_slice())
                .map_err(|e| RedbRkyvError::Table(e.to_string()))?;
        }
        write_txn
            .commit()
            .map_err(|e| RedbRkyvError::Commit(e.to_string()))?;
        Ok(aligned.len())
    }

    /// Zero-copy cold-start reader: validates layout via `rkyv::access` (`bytecheck`) and invokes `f`
    /// on `&ArchivedColdStartHydrationBundle` without deserializing heap Strings/Vecs.
    pub fn with_archived_bundle<F, R>(&self, key: &str, f: F) -> Result<R, RedbRkyvError>
    where
        F: FnOnce(&ArchivedColdStartHydrationBundle) -> R,
    {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|e| RedbRkyvError::Transaction(e.to_string()))?;
        let table = read_txn
            .open_table(HYDRATION_TABLE)
            .map_err(|e| RedbRkyvError::Table(e.to_string()))?;
        let Some(guard) = table
            .get(key)
            .map_err(|e| RedbRkyvError::Table(e.to_string()))?
        else {
            return Err(RedbRkyvError::KeyNotFound(key.to_string()));
        };
        let raw = guard.value();
        // Copy into 16-byte aligned rkyv::util::AlignedVec only when redb page slice is unaligned
        if (raw.as_ptr() as usize).is_multiple_of(8) {
            let archived =
                rkyv::access::<ArchivedColdStartHydrationBundle, rkyv::rancor::Error>(raw)
                    .map_err(|e| RedbRkyvError::RkyvBytecheckFailed(e.to_string()))?;
            Ok(f(archived))
        } else {
            let mut aligned = rkyv::util::AlignedVec::<16>::with_capacity(raw.len());
            aligned.extend_from_slice(raw);
            let archived = rkyv::access::<ArchivedColdStartHydrationBundle, rkyv::rancor::Error>(
                aligned.as_slice(),
            )
            .map_err(|e| RedbRkyvError::RkyvBytecheckFailed(e.to_string()))?;
            Ok(f(archived))
        }
    }

    /// Hydrates an owned [`ColdStartHydrationBundle`] after `bytecheck` validation.
    pub fn get_owned_bundle(&self, key: &str) -> Result<ColdStartHydrationBundle, RedbRkyvError> {
        self.with_archived_bundle(key, |arch| {
            rkyv::deserialize::<ColdStartHydrationBundle, rkyv::rancor::Error>(arch)
                .map_err(|e| RedbRkyvError::RkyvBytecheckFailed(e.to_string()))
        })?
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redb_rkyv_zero_copy_hydration_roundtrips_and_validates_bytecheck(
    ) -> Result<(), RedbRkyvError> {
        let path =
            std::env::temp_dir().join(format!("caelus_redb_rkyv_test_{}.redb", std::process::id()));
        let _ = std::fs::remove_file(&path);

        let store = RedbRkyvHydrationStore::open(&path)?;
        let bundle = ColdStartHydrationBundle {
            snapshot_epoch_ms: 1_796_000_000_000,
            schema_version: 1,
            state_blake3_hex: "b".repeat(64),
            vessels: vec![ColdStartVesselEntry {
                imo: 9552070,
                mmsi: 271000500,
                h3_res9: 0x891e341b003ffff,
                lat_deg: 38.423,
                lon_deg: 27.142,
                sog_knots: 16.5,
                cog_deg: 270.0,
                draft_m: 6.2,
                observed_epoch_ms: 1_796_000_000_000,
            }],
            active_port_unlocodes: vec!["TRIZM".to_string(), "GRPIR".to_string()],
        };
        let written = store.put_bundle("boot_state", &bundle)?;
        assert!(written > 32);

        let (vessel_count, first_imo) = store.with_archived_bundle("boot_state", |arch| {
            (arch.vessels.len(), u32::from(arch.vessels[0].imo))
        })?;
        assert_eq!(vessel_count, 1);
        assert_eq!(first_imo, 9552070);

        let owned = store.get_owned_bundle("boot_state")?;
        assert_eq!(owned, bundle);

        drop(store);
        let _ = std::fs::remove_file(&path);
        Ok(())
    }
}
