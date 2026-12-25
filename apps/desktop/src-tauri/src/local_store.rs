//! Cihazdaki şifreli yerel depo (SQLite).
//!
//! Her değer, cihazın kendi `ML-KEM-768 + X25519` arşiv anahtarıyla (`caelus_vault::pq_hybrid`)
//! mühürlenip SQLite'a yazılır; diskte düz metin tutulmaz. Anahtar tohumları
//! `caelus_vault::device_keystore` ile uygulama veri klasörünün `.keystore/` altında, yalnız
//! kullanıcının okuyabileceği dosyalarda durur. AAD satırın anahtarını içerir: bir satırın şifreli
//! içeriği başka bir satıra taşınırsa açılmaz.
//!
//! Bu modül tek bir genel anahtar-değer tablosu sunar; CRDT durumu (`crdt_store.rs`) ve ileride
//! çevrimdışı önbellek aynı depoyu kullanır.

use caelus_vault::device_keystore::load_or_init_device_keystore;
use caelus_vault::pq_hybrid::{
    unwrap_vault_archive_pq_hybrid, wrap_vault_archive_pq_hybrid_os_rng, PqHybridArchiveKeyPair,
    PqHybridRecipientPublicKey, PqHybridWrappedArchive,
};
use rusqlite::{params, Connection, OptionalExtension};
use std::path::Path;

/// Depo dosyasının adı (uygulama veri klasöründe).
pub const STORE_FILE_NAME: &str = "caelus-local.sqlite";
const AAD_PREFIX: &[u8] = b"CAELUS_DESKTOP_LOCAL_STORE_V1|";

pub struct LocalStore {
    conn: Connection,
    keypair: PqHybridArchiveKeyPair,
    public_key: PqHybridRecipientPublicKey,
    device_id: String,
}

fn aad_for(key: &str) -> Vec<u8> {
    let mut aad = AAD_PREFIX.to_vec();
    aad.extend_from_slice(key.as_bytes());
    aad
}

impl LocalStore {
    /// `data_dir` altında depoyu açar (yoksa oluşturur). Anahtar tohumları ilk açılışta üretilir.
    pub fn open(data_dir: &Path) -> Result<Self, String> {
        std::fs::create_dir_all(data_dir).map_err(|e| format!("LOCAL_STORE_DIR:{e}"))?;
        let material = load_or_init_device_keystore(data_dir)?;
        let keypair = PqHybridArchiveKeyPair::from_device_keystore(&material)
            .map_err(|e| format!("LOCAL_STORE_KEYPAIR:{e}"))?;
        let public_key = keypair.public_key_bundle();
        let fingerprint = keypair.mlkem768_public_key_sha256_hex();
        let device_id = format!("desk-{}", &fingerprint[..fingerprint.len().min(16)]);

        let conn = Connection::open(data_dir.join(STORE_FILE_NAME))
            .map_err(|e| format!("LOCAL_STORE_OPEN:{e}"))?;
        conn.execute_batch(
            "PRAGMA journal_mode=WAL;
             CREATE TABLE IF NOT EXISTS sealed_kv (
               key TEXT PRIMARY KEY,
               envelope_json TEXT NOT NULL,
               updated_utc TEXT NOT NULL
             );",
        )
        .map_err(|e| format!("LOCAL_STORE_SCHEMA:{e}"))?;
        Ok(Self {
            conn,
            keypair,
            public_key,
            device_id,
        })
    }

    /// Bu cihazın kalıcı kimliği (arşiv genel anahtarının parmak izinden türetilir).
    pub fn device_id(&self) -> &str {
        &self.device_id
    }

    /// Değeri mühürleyip yazar (aynı anahtar varsa üzerine yazar).
    pub fn put(&self, key: &str, plaintext: &[u8]) -> Result<(), String> {
        let env = wrap_vault_archive_pq_hybrid_os_rng(&self.public_key, &aad_for(key), plaintext)
            .map_err(|e| format!("LOCAL_STORE_SEAL:{e}"))?;
        let env_json =
            serde_json::to_string(&env).map_err(|e| format!("LOCAL_STORE_ENCODE:{e}"))?;
        self.conn
            .execute(
                "INSERT INTO sealed_kv (key, envelope_json, updated_utc) VALUES (?1, ?2, ?3)
                 ON CONFLICT(key) DO UPDATE SET envelope_json = excluded.envelope_json,
                                                updated_utc = excluded.updated_utc",
                params![key, env_json, chrono::Utc::now().to_rfc3339()],
            )
            .map_err(|e| format!("LOCAL_STORE_WRITE:{e}"))?;
        Ok(())
    }

    /// Değeri okuyup açar. Yoksa `None`; bozuk ya da başka satırdan taşınmışsa hata.
    pub fn get(&self, key: &str) -> Result<Option<Vec<u8>>, String> {
        let row: Option<String> = self
            .conn
            .query_row(
                "SELECT envelope_json FROM sealed_kv WHERE key = ?1",
                params![key],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| format!("LOCAL_STORE_READ:{e}"))?;
        let Some(env_json) = row else {
            return Ok(None);
        };
        let env: PqHybridWrappedArchive =
            serde_json::from_str(&env_json).map_err(|e| format!("LOCAL_STORE_DECODE:{e}"))?;
        unwrap_vault_archive_pq_hybrid(&self.keypair, &env, &aad_for(key))
            .map(Some)
            .map_err(|e| format!("LOCAL_STORE_UNSEAL:{e}"))
    }

    /// Son yazma zamanı (UTC, RFC 3339). "son veri" göstergesi için.
    pub fn updated_utc(&self, key: &str) -> Result<Option<String>, String> {
        self.conn
            .query_row(
                "SELECT updated_utc FROM sealed_kv WHERE key = ?1",
                params![key],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| format!("LOCAL_STORE_READ:{e}"))
    }

    /// WAL günlüğünü ana SQLite dosyasına aktarır ve keser (güncelleme/kapanış öncesi).
    pub fn checkpoint_wal(&self) -> Result<(), String> {
        self.conn
            .execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")
            .map_err(|e| format!("LOCAL_STORE_WAL_CHECKPOINT:{e}"))
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU32, Ordering};

    static COUNTER: AtomicU32 = AtomicU32::new(0);

    /// Test başına boş bir klasör.
    pub(crate) fn temp_dir(tag: &str) -> PathBuf {
        let n = COUNTER.fetch_add(1, Ordering::SeqCst);
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!(
            "caelus-desktop-{tag}-{}-{n}-{nanos}",
            std::process::id()
        ));
        std::fs::create_dir_all(&dir).expect("temp dir");
        dir
    }

    #[test]
    fn values_are_sealed_on_disk_and_reopen_after_restart() {
        let dir = temp_dir("store");
        let secret = b"MEMO-01 rihtim E2, dalga 2.1 m";
        let device_id = {
            let store = LocalStore::open(&dir).expect("open");
            store.put("memo", secret).expect("put");
            assert_eq!(
                store.get("memo").expect("get").as_deref(),
                Some(&secret[..])
            );
            store.device_id().to_string()
        };
        // Diskte düz metin yok.
        let raw = std::fs::read(dir.join(STORE_FILE_NAME)).expect("read db");
        let wal = std::fs::read(dir.join(format!("{STORE_FILE_NAME}-wal"))).unwrap_or_default();
        for bytes in [&raw, &wal] {
            assert!(!bytes.windows(secret.len()).any(|w| w == secret));
        }
        // Yeniden açılınca aynı cihaz kimliği ve aynı değer.
        let store = LocalStore::open(&dir).expect("reopen");
        assert_eq!(store.device_id(), device_id);
        assert!(device_id.starts_with("desk-") && device_id.len() == 21);
        assert_eq!(
            store.get("memo").expect("get").as_deref(),
            Some(&secret[..])
        );
        assert!(store.get("yok").expect("get").is_none());
        assert!(store.updated_utc("memo").expect("ts").is_some());
    }

    #[test]
    fn envelope_moved_to_another_key_is_rejected() {
        let dir = temp_dir("aad");
        let store = LocalStore::open(&dir).expect("open");
        store.put("a", b"bir").expect("put");
        store
            .conn
            .execute(
                "INSERT INTO sealed_kv (key, envelope_json, updated_utc)
                 SELECT 'b', envelope_json, updated_utc FROM sealed_kv WHERE key = 'a'",
                [],
            )
            .expect("copy row");
        assert!(store.get("b").is_err());
    }

    #[test]
    fn another_device_cannot_open_the_store() {
        let dir = temp_dir("dev-a");
        let store = LocalStore::open(&dir).expect("open");
        store.put("k", b"gizli").expect("put");
        drop(store);
        // Depo dosyası başka bir cihazın anahtar klasörüyle açılırsa değer çözülemez.
        let other = temp_dir("dev-b");
        std::fs::copy(dir.join(STORE_FILE_NAME), other.join(STORE_FILE_NAME)).expect("copy");
        let foreign = LocalStore::open(&other).expect("open other");
        assert!(foreign.get("k").is_err());
    }
}
