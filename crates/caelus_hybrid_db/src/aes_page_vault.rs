//! Page-Level AES-256-GCM Encrypted Vault, Read-Only `mmap` Reference Packs & Self-Verifying
//! Boot Integrity Scanner with Atomic Rollback (Items 41, 43, 55, 73).

use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use blake3::derive_key;
use memmap2::{Mmap, MmapOptions};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

pub const VAULT_PAGE_PLAIN_BYTES: usize = 4_096;
/// Header per disk page: `4B magic ("CVP1") + 4B used_len + 12B nonce + 4096B ciphertext + 16B GCM tag = 4132 bytes`.
pub const VAULT_DISK_PAGE_BYTES: usize = 4 + 4 + 12 + VAULT_PAGE_PLAIN_BYTES + 16;
const PAGE_MAGIC: &[u8; 4] = b"CVP1";
const REF_PACK_MAGIC: &[u8; 8] = b"CAELUSRP";
const KDF_DOMAIN: &str = "CAELUS-CARBON-AES256-GCM-PAGE-VAULT-V1";

static NONCE_COUNTER: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PageVaultError {
    Io(String),
    PayloadTooLarge(usize),
    PageOutOfBounds(u32),
    AuthenticationFailed(u32),
    CorruptHeader,
    Serialization(String),
}

impl std::fmt::Display for PageVaultError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Io(msg) => write!(f, "vault IO error: {msg}"),
            Self::PayloadTooLarge(len) => {
                write!(f, "payload {len} bytes exceeds 4096-byte encrypted page")
            }
            Self::PageOutOfBounds(pid) => write!(f, "encrypted page {pid} does not exist"),
            Self::AuthenticationFailed(pid) => {
                write!(f, "AES-256-GCM authentication failed on page {pid}")
            }
            Self::CorruptHeader => write!(f, "corrupt vault/pack header"),
            Self::Serialization(msg) => write!(f, "vault serialization error: {msg}"),
        }
    }
}

impl std::error::Error for PageVaultError {}

/// Page-Level AES-256-GCM Encrypted Store (Item 41 & Item 73).
/// Every 4 KiB page is independently encrypted with AES-256-GCM and bound to `(page_id)` via AAD.
pub struct Aes256GcmPageVault {
    path: PathBuf,
    cipher: Aes256Gcm,
    salt_prefix: [u8; 4],
}

impl Aes256GcmPageVault {
    pub fn open(path: &Path, master_secret: &str) -> Result<Self, PageVaultError> {
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent).map_err(|e| PageVaultError::Io(e.to_string()))?;
            }
        }
        if !path.exists() {
            let f = OpenOptions::new()
                .create(true)
                .write(true)
                .truncate(false)
                .open(path)
                .map_err(|e| PageVaultError::Io(e.to_string()))?;
            f.sync_all()
                .map_err(|e| PageVaultError::Io(e.to_string()))?;
        }
        let derived = derive_key(KDF_DOMAIN, master_secret.as_bytes());
        let key = Key::<Aes256Gcm>::from_slice(&derived);
        let cipher = Aes256Gcm::new(key);

        let pid_digest =
            Sha256::digest(format!("{}:{}", std::process::id(), path.display()).as_bytes());
        let mut salt_prefix = [0u8; 4];
        salt_prefix.copy_from_slice(&pid_digest[0..4]);

        Ok(Self {
            path: path.to_path_buf(),
            cipher,
            salt_prefix,
        })
    }

    fn next_nonce(&self) -> [u8; 12] {
        let ctr = NONCE_COUNTER.fetch_add(1, Ordering::Relaxed);
        let mut n = [0u8; 12];
        n[0..4].copy_from_slice(&self.salt_prefix);
        n[4..12].copy_from_slice(&ctr.to_le_bytes());
        n
    }

    /// Writes `plaintext` (`<= 4096` bytes) to `page_id` using AES-256-GCM authenticated with `page_id` AAD.
    pub fn write_page(&self, page_id: u32, plaintext: &[u8]) -> Result<(), PageVaultError> {
        if plaintext.len() > VAULT_PAGE_PLAIN_BYTES {
            return Err(PageVaultError::PayloadTooLarge(plaintext.len()));
        }
        let mut padded = [0u8; VAULT_PAGE_PLAIN_BYTES];
        padded[..plaintext.len()].copy_from_slice(plaintext);

        let nonce_bytes = self.next_nonce();
        let nonce = Nonce::from_slice(&nonce_bytes);
        let aad = page_id.to_le_bytes();
        let ciphertext = self
            .cipher
            .encrypt(
                nonce,
                Payload {
                    msg: &padded,
                    aad: &aad,
                },
            )
            .map_err(|_| PageVaultError::AuthenticationFailed(page_id))?;

        let mut frame = Vec::with_capacity(VAULT_DISK_PAGE_BYTES);
        frame.extend_from_slice(PAGE_MAGIC);
        frame.extend_from_slice(&(plaintext.len() as u32).to_le_bytes());
        frame.extend_from_slice(&nonce_bytes);
        frame.extend_from_slice(&ciphertext);

        let mut file = OpenOptions::new()
            .create(true)
            .truncate(false)
            .read(true)
            .write(true)
            .open(&self.path)
            .map_err(|e| PageVaultError::Io(e.to_string()))?;
        let offset = u64::from(page_id) * (VAULT_DISK_PAGE_BYTES as u64);
        file.seek(SeekFrom::Start(offset))
            .map_err(|e| PageVaultError::Io(e.to_string()))?;
        file.write_all(&frame)
            .map_err(|e| PageVaultError::Io(e.to_string()))?;
        file.sync_data()
            .map_err(|e| PageVaultError::Io(e.to_string()))?;
        Ok(())
    }

    /// Reads and authenticates `page_id` using AES-256-GCM. Any bit-flip or page-swap fails closed!
    pub fn read_page(&self, page_id: u32) -> Result<Vec<u8>, PageVaultError> {
        let mut file = File::open(&self.path).map_err(|e| PageVaultError::Io(e.to_string()))?;
        let len = file
            .metadata()
            .map_err(|e| PageVaultError::Io(e.to_string()))?
            .len();
        let offset = u64::from(page_id) * (VAULT_DISK_PAGE_BYTES as u64);
        if offset + (VAULT_DISK_PAGE_BYTES as u64) > len {
            return Err(PageVaultError::PageOutOfBounds(page_id));
        }
        file.seek(SeekFrom::Start(offset))
            .map_err(|e| PageVaultError::Io(e.to_string()))?;
        let mut frame = vec![0u8; VAULT_DISK_PAGE_BYTES];
        file.read_exact(&mut frame)
            .map_err(|e| PageVaultError::Io(e.to_string()))?;

        if &frame[0..4] != PAGE_MAGIC {
            return Err(PageVaultError::CorruptHeader);
        }
        let used_bytes: [u8; 4] = frame[4..8]
            .try_into()
            .map_err(|_| PageVaultError::CorruptHeader)?;
        let used_len = u32::from_le_bytes(used_bytes) as usize;
        if used_len > VAULT_PAGE_PLAIN_BYTES {
            return Err(PageVaultError::CorruptHeader);
        }
        let nonce = Nonce::from_slice(&frame[8..20]);
        let aad = page_id.to_le_bytes();
        let decrypted = self
            .cipher
            .decrypt(
                nonce,
                Payload {
                    msg: &frame[20..],
                    aad: &aad,
                },
            )
            .map_err(|_| PageVaultError::AuthenticationFailed(page_id))?;

        Ok(decrypted[..used_len].to_vec())
    }

    /// Convenience typed JSON store on a given encrypted page (`Item 73` Zero-Cloud Operational Memory).
    pub fn put_json<T: Serialize>(&self, page_id: u32, value: &T) -> Result<(), PageVaultError> {
        let raw =
            serde_json::to_vec(value).map_err(|e| PageVaultError::Serialization(e.to_string()))?;
        self.write_page(page_id, &raw)
    }

    pub fn get_json<T: DeserializeOwned>(&self, page_id: u32) -> Result<T, PageVaultError> {
        let raw = self.read_page(page_id)?;
        serde_json::from_slice(&raw).map_err(|e| PageVaultError::Serialization(e.to_string()))
    }
}

/// Read-only memory-mapped (`mmap`) reference pack with 48-byte SHA-256 verified header (Item 43).
pub struct MmapReferencePack {
    mmap: Mmap,
    schema_version: u32,
}

impl MmapReferencePack {
    pub const HEADER_LEN: usize = 48;

    pub fn write_pack(
        path: &Path,
        schema_version: u32,
        body: &[u8],
    ) -> Result<String, PageVaultError> {
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent).map_err(|e| PageVaultError::Io(e.to_string()))?;
            }
        }
        let digest = Sha256::digest(body);
        let mut header = [0u8; Self::HEADER_LEN];
        header[0..8].copy_from_slice(REF_PACK_MAGIC);
        header[8..12].copy_from_slice(&schema_version.to_le_bytes());
        header[12..16].copy_from_slice(&(body.len() as u32).to_le_bytes());
        header[16..48].copy_from_slice(&digest);

        let tmp = path.with_extension("pack.tmp");
        {
            let mut f = OpenOptions::new()
                .create(true)
                .write(true)
                .truncate(true)
                .open(&tmp)
                .map_err(|e| PageVaultError::Io(e.to_string()))?;
            f.write_all(&header)
                .map_err(|e| PageVaultError::Io(e.to_string()))?;
            f.write_all(body)
                .map_err(|e| PageVaultError::Io(e.to_string()))?;
            f.sync_all()
                .map_err(|e| PageVaultError::Io(e.to_string()))?;
        }
        fs::rename(&tmp, path).map_err(|e| PageVaultError::Io(e.to_string()))?;
        Ok(hex::encode(digest))
    }

    #[allow(unsafe_code)]
    pub fn open_readonly(path: &Path) -> Result<Self, PageVaultError> {
        let file = File::open(path).map_err(|e| PageVaultError::Io(e.to_string()))?;
        let mmap = unsafe { MmapOptions::new().map(&file) }
            .map_err(|e| PageVaultError::Io(e.to_string()))?;
        if mmap.len() < Self::HEADER_LEN || &mmap[0..8] != REF_PACK_MAGIC {
            return Err(PageVaultError::CorruptHeader);
        }
        let ver_bytes: [u8; 4] = mmap[8..12]
            .try_into()
            .map_err(|_| PageVaultError::CorruptHeader)?;
        let len_bytes: [u8; 4] = mmap[12..16]
            .try_into()
            .map_err(|_| PageVaultError::CorruptHeader)?;
        let schema_version = u32::from_le_bytes(ver_bytes);
        let body_len = u32::from_le_bytes(len_bytes) as usize;
        if mmap.len() != Self::HEADER_LEN.saturating_add(body_len) {
            return Err(PageVaultError::CorruptHeader);
        }
        let actual_digest = Sha256::digest(&mmap[Self::HEADER_LEN..]);
        if actual_digest.as_slice() != &mmap[16..48] {
            return Err(PageVaultError::CorruptHeader);
        }
        Ok(Self {
            mmap,
            schema_version,
        })
    }

    #[must_use]
    pub const fn schema_version(&self) -> u32 {
        self.schema_version
    }

    #[must_use]
    pub fn payload_slice(&self) -> &[u8] {
        &self.mmap[Self::HEADER_LEN..]
    }
}

/// Self-Verifying Boot Integrity Report & Auto-Rollback Outcome (Item 55).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BootIntegrityReport {
    pub verified_ok: bool,
    pub rolled_back: bool,
    pub active_sha256: String,
    pub detail: String,
}

/// Manages a primary state file paired with a verified `.checkpoint.bak` + `.sha256` manifest.
/// On boot scan, if the primary file is corrupt or fails custom validator `V`, atomically rolls back!
pub struct BootIntegrityGuard {
    primary_path: PathBuf,
    backup_path: PathBuf,
    manifest_path: PathBuf,
}

impl BootIntegrityGuard {
    #[must_use]
    pub fn new(primary_path: &Path) -> Self {
        Self {
            primary_path: primary_path.to_path_buf(),
            backup_path: primary_path.with_extension("verified_checkpoint.bak"),
            manifest_path: primary_path.with_extension("verified_checkpoint.sha256"),
        }
    }

    /// Seal a known-good state as the verified rollback checkpoint.
    pub fn commit_verified_checkpoint(&self) -> Result<String, String> {
        let bytes = fs::read(&self.primary_path)
            .map_err(|e| format!("read primary for checkpoint failed: {e}"))?;
        let sha = hex::encode(Sha256::digest(&bytes));
        fs::write(&self.backup_path, &bytes)
            .map_err(|e| format!("write backup checkpoint failed: {e}"))?;
        fs::write(&self.manifest_path, &sha)
            .map_err(|e| format!("write sha256 manifest failed: {e}"))?;
        Ok(sha)
    }

    /// Scans `primary_path` at boot using `validator`; if corrupt, restores `backup_path` atomically.
    pub fn scan_and_auto_rollback<F>(&self, validator: F) -> Result<BootIntegrityReport, String>
    where
        F: Fn(&[u8]) -> bool,
    {
        if let Ok(primary_bytes) = fs::read(&self.primary_path) {
            if validator(&primary_bytes) {
                let sha = hex::encode(Sha256::digest(&primary_bytes));
                return Ok(BootIntegrityReport {
                    verified_ok: true,
                    rolled_back: false,
                    active_sha256: sha,
                    detail: "PRIMARY_BOOT_INTEGRITY_VERIFIED".to_string(),
                });
            }
        }

        // Primary failed validation -> attempt verified checkpoint rollback
        let expected_sha = fs::read_to_string(&self.manifest_path)
            .map_err(|e| format!("corrupt primary and missing checkpoint manifest: {e}"))?;
        let backup_bytes = fs::read(&self.backup_path)
            .map_err(|e| format!("corrupt primary and missing backup checkpoint: {e}"))?;
        let backup_sha = hex::encode(Sha256::digest(&backup_bytes));
        if backup_sha != expected_sha.trim() || !validator(&backup_bytes) {
            return Err(
                "CRITICAL: both primary state and backup checkpoint failed verification"
                    .to_string(),
            );
        }

        let tmp = self.primary_path.with_extension("rollback.tmp");
        fs::write(&tmp, &backup_bytes).map_err(|e| format!("write rollback tmp failed: {e}"))?;
        fs::rename(&tmp, &self.primary_path)
            .map_err(|e| format!("atomic rollback rename failed: {e}"))?;

        Ok(BootIntegrityReport {
            verified_ok: true,
            rolled_back: true,
            active_sha256: backup_sha,
            detail: "CORRUPTION_DETECTED_AUTO_ROLLED_BACK_TO_CHECKPOINT".to_string(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aes256_gcm_page_vault_detects_tamper_and_page_swap() -> Result<(), PageVaultError> {
        let path =
            std::env::temp_dir().join(format!("caelus_page_vault_{}.vault", std::process::id()));
        let _ = fs::remove_file(&path);

        let vault = Aes256GcmPageVault::open(&path, "carbon-offline-secret-key")?;
        vault.write_page(0, b"CONFIDENTIAL_MANIFEST_PAGE_0")?;
        vault.write_page(1, b"CONFIDENTIAL_MANIFEST_PAGE_1")?;

        assert_eq!(vault.read_page(0)?, b"CONFIDENTIAL_MANIFEST_PAGE_0");
        assert_eq!(vault.read_page(1)?, b"CONFIDENTIAL_MANIFEST_PAGE_1");

        // Ensure zero plaintext leakage on disk
        let raw_disk = fs::read(&path).map_err(|e| PageVaultError::Io(e.to_string()))?;
        assert!(!raw_disk
            .windows(b"CONFIDENTIAL_MANIFEST".len())
            .any(|w| w == b"CONFIDENTIAL_MANIFEST"));

        // Swap page 0 bytes into page 1 -> AAD mismatch MUST fail closed!
        let mut swapped = raw_disk.clone();
        let p0 = swapped[0..VAULT_DISK_PAGE_BYTES].to_vec();
        swapped[VAULT_DISK_PAGE_BYTES..2 * VAULT_DISK_PAGE_BYTES].copy_from_slice(&p0);
        fs::write(&path, &swapped).map_err(|e| PageVaultError::Io(e.to_string()))?;

        assert_eq!(
            vault.read_page(1),
            Err(PageVaultError::AuthenticationFailed(1))
        );
        let _ = fs::remove_file(&path);
        Ok(())
    }

    #[test]
    fn mmap_reference_pack_and_boot_auto_rollback_work() -> Result<(), String> {
        let pack_path =
            std::env::temp_dir().join(format!("caelus_ref_{}.pack", std::process::id()));
        MmapReferencePack::write_pack(&pack_path, 4, b"UNLOCODE_DICT_V4")
            .map_err(|e| e.to_string())?;
        {
            let mapped = MmapReferencePack::open_readonly(&pack_path).map_err(|e| e.to_string())?;
            assert_eq!(mapped.schema_version(), 4);
            assert_eq!(mapped.payload_slice(), b"UNLOCODE_DICT_V4");
        }
        let _ = fs::remove_file(&pack_path);

        // Boot integrity auto-rollback test
        let state_path =
            std::env::temp_dir().join(format!("caelus_boot_state_{}.json", std::process::id()));
        fs::write(&state_path, br#"{"valid":true}"#).map_err(|e| e.to_string())?;
        let guard = BootIntegrityGuard::new(&state_path);
        let good_sha = guard.commit_verified_checkpoint()?;

        // Corrupt primary file
        fs::write(&state_path, b"CORRUPTED_PARTIAL_WRITE").map_err(|e| e.to_string())?;
        let report = guard.scan_and_auto_rollback(|bytes| {
            serde_json::from_slice::<serde_json::Value>(bytes).is_ok()
        })?;
        assert!(report.verified_ok);
        assert!(report.rolled_back);
        assert_eq!(report.active_sha256, good_sha);
        assert_eq!(
            fs::read(&state_path).map_err(|e| e.to_string())?,
            br#"{"valid":true}"#
        );

        let _ = fs::remove_file(&state_path);
        let _ = fs::remove_file(state_path.with_extension("verified_checkpoint.bak"));
        let _ = fs::remove_file(state_path.with_extension("verified_checkpoint.sha256"));
        Ok(())
    }
}
