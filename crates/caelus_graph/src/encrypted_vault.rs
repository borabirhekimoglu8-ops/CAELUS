//! Encrypted Embedded Key-Value Vault (`redb` + `ChaCha20-Poly1305` + `BLAKE3` key derivation).
//!
//! All values are authenticated with their key name as AAD, stored inside an ACID
//! copy-on-write B+tree (`redb`), with zero plaintext written to disk.

use blake3::derive_key;
use chacha20poly1305::aead::{Aead, Generate, Key, KeyInit, Payload};
use chacha20poly1305::{ChaCha20Poly1305, Nonce};
use redb::{Database, ReadableDatabase, ReadableTable, TableDefinition};
use std::path::Path;

const VAULT_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("caelus_aead_vault_v1");
const KDF_CONTEXT: &str = "CAELUS-OS-WAVE1-VAULT-AEAD-V1";
const NONCE_LEN: usize = 12;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum VaultError {
    Storage(String),
    EncryptionFailed,
    DecryptionFailed,
    CorruptEnvelope,
}

impl std::fmt::Display for VaultError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Storage(msg) => write!(f, "vault storage error: {msg}"),
            Self::EncryptionFailed => write!(f, "vault encryption failed"),
            Self::DecryptionFailed => write!(f, "vault decryption authentication failed"),
            Self::CorruptEnvelope => write!(f, "vault ciphertext envelope truncated"),
        }
    }
}

impl std::error::Error for VaultError {}

pub struct EncryptedVault {
    db: Database,
    cipher: ChaCha20Poly1305,
}

impl EncryptedVault {
    /// Opens or creates an encrypted `redb` vault at `path`, deriving a 256-bit ChaCha20-Poly1305
    /// key from `master_secret` via `BLAKE3` key derivation.
    pub fn open(path: &Path, master_secret: &str) -> Result<Self, VaultError> {
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent).map_err(|e| VaultError::Storage(e.to_string()))?;
            }
        }
        let db = Database::create(path).map_err(|e| VaultError::Storage(e.to_string()))?;
        let tx = db
            .begin_write()
            .map_err(|e| VaultError::Storage(e.to_string()))?;
        {
            let _tbl = tx
                .open_table(VAULT_TABLE)
                .map_err(|e| VaultError::Storage(e.to_string()))?;
        }
        tx.commit()
            .map_err(|e| VaultError::Storage(e.to_string()))?;

        let raw_key = derive_key(KDF_CONTEXT, master_secret.as_bytes());
        let key = Key::<ChaCha20Poly1305>::from(raw_key);
        let cipher = ChaCha20Poly1305::new(&key);
        Ok(Self { db, cipher })
    }

    /// Encrypts `plaintext` with a fresh random 96-bit nonce and key-bound AAD, then commits atomically.
    pub fn put(&self, key: &str, plaintext: &[u8]) -> Result<(), VaultError> {
        let nonce = Nonce::generate();
        let payload = Payload {
            msg: plaintext,
            aad: key.as_bytes(),
        };
        let ciphertext = self
            .cipher
            .encrypt(&nonce, payload)
            .map_err(|_| VaultError::EncryptionFailed)?;

        let mut stored = Vec::with_capacity(NONCE_LEN + ciphertext.len());
        stored.extend_from_slice(nonce.as_ref());
        stored.extend_from_slice(&ciphertext);

        let tx = self
            .db
            .begin_write()
            .map_err(|e| VaultError::Storage(e.to_string()))?;
        {
            let mut tbl = tx
                .open_table(VAULT_TABLE)
                .map_err(|e| VaultError::Storage(e.to_string()))?;
            tbl.insert(key, stored.as_slice())
                .map_err(|e| VaultError::Storage(e.to_string()))?;
        }
        tx.commit()
            .map_err(|e| VaultError::Storage(e.to_string()))?;
        Ok(())
    }

    /// Decrypts and authenticates the value stored at `key`.
    pub fn get(&self, key: &str) -> Result<Option<Vec<u8>>, VaultError> {
        let tx = self
            .db
            .begin_read()
            .map_err(|e| VaultError::Storage(e.to_string()))?;
        let tbl = tx
            .open_table(VAULT_TABLE)
            .map_err(|e| VaultError::Storage(e.to_string()))?;
        let guard = tbl
            .get(key)
            .map_err(|e| VaultError::Storage(e.to_string()))?;
        let Some(access) = guard else {
            return Ok(None);
        };
        let bytes = access.value();
        if bytes.len() <= NONCE_LEN {
            return Err(VaultError::CorruptEnvelope);
        }
        let mut nonce_arr = [0u8; NONCE_LEN];
        nonce_arr.copy_from_slice(&bytes[..NONCE_LEN]);
        let nonce = Nonce::from(nonce_arr);
        let payload = Payload {
            msg: &bytes[NONCE_LEN..],
            aad: key.as_bytes(),
        };
        let plaintext = self
            .cipher
            .decrypt(&nonce, payload)
            .map_err(|_| VaultError::DecryptionFailed)?;
        Ok(Some(plaintext))
    }

    /// Removes a record by `key`, returning `true` if a record existed.
    pub fn delete(&self, key: &str) -> Result<bool, VaultError> {
        let tx = self
            .db
            .begin_write()
            .map_err(|e| VaultError::Storage(e.to_string()))?;
        let existed = {
            let mut tbl = tx
                .open_table(VAULT_TABLE)
                .map_err(|e| VaultError::Storage(e.to_string()))?;
            let removed = tbl
                .remove(key)
                .map_err(|e| VaultError::Storage(e.to_string()))?;
            removed.is_some()
        };
        tx.commit()
            .map_err(|e| VaultError::Storage(e.to_string()))?;
        Ok(existed)
    }

    /// Lists all keys stored in the vault.
    pub fn keys(&self) -> Result<Vec<String>, VaultError> {
        let tx = self
            .db
            .begin_read()
            .map_err(|e| VaultError::Storage(e.to_string()))?;
        let tbl = tx
            .open_table(VAULT_TABLE)
            .map_err(|e| VaultError::Storage(e.to_string()))?;
        let mut out = Vec::new();
        for item in tbl.iter().map_err(|e| VaultError::Storage(e.to_string()))? {
            let (k, _) = item.map_err(|e| VaultError::Storage(e.to_string()))?;
            out.push(k.value().to_string());
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_vault_path(name: &str) -> std::path::PathBuf {
        std::env::temp_dir().join(format!("caelus_vault_{}_{}.redb", name, std::process::id()))
    }

    #[test]
    fn roundtrips_encrypted_records_and_rejects_plaintext_leak_on_disk() {
        let path = temp_vault_path("roundtrip");
        let _ = std::fs::remove_file(&path);
        let secret_payload = b"IMO9512340|CHARTER-FREIGHT-USD29500|GARD-BLUE-CARD-SECRET";
        {
            let vault = EncryptedVault::open(&path, "master-captain-key-2026").unwrap();
            vault.put("voyage/aegean-01", secret_payload).unwrap();
            let fetched = vault.get("voyage/aegean-01").unwrap();
            assert_eq!(fetched.as_deref(), Some(secret_payload.as_slice()));
            assert_eq!(vault.keys().unwrap(), vec!["voyage/aegean-01".to_string()]);
        }
        let raw_db_bytes = std::fs::read(&path).unwrap();
        assert!(
            !raw_db_bytes
                .windows(b"CHARTER-FREIGHT-USD29500".len())
                .any(|w| w == b"CHARTER-FREIGHT-USD29500"),
            "Plaintext payload must never appear unencrypted inside redb storage file"
        );
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn rejects_wrong_key_and_tampered_ciphertext() {
        let path = temp_vault_path("tamper");
        let _ = std::fs::remove_file(&path);
        {
            let vault = EncryptedVault::open(&path, "correct-key").unwrap();
            vault.put("pin/izmir", b"berth-b-restriction").unwrap();
        }
        // Wrong key must fail AEAD authentication
        {
            let wrong_vault = EncryptedVault::open(&path, "wrong-key").unwrap();
            assert_eq!(
                wrong_vault.get("pin/izmir"),
                Err(VaultError::DecryptionFailed)
            );
        }
        // Direct storage byte mutation must fail AEAD tag check
        {
            let db = Database::create(&path).unwrap();
            let tx = db.begin_write().unwrap();
            let mut bytes = {
                let tbl = tx.open_table(VAULT_TABLE).unwrap();
                let guard = tbl.get("pin/izmir").unwrap().unwrap();
                guard.value().to_vec()
            };
            let last = bytes.len() - 1;
            bytes[last] ^= 0xAA;
            {
                let mut tbl = tx.open_table(VAULT_TABLE).unwrap();
                tbl.insert("pin/izmir", bytes.as_slice()).unwrap();
            }
            tx.commit().unwrap();
        }
        {
            let vault = EncryptedVault::open(&path, "correct-key").unwrap();
            assert_eq!(vault.get("pin/izmir"), Err(VaultError::DecryptionFailed));
        }
        let _ = std::fs::remove_file(&path);
    }
}
