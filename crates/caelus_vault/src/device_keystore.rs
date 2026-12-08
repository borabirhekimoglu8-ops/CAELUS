//! Per-Device OS-CSPRNG Keystore & Local Session Token Provisioner (`0600` / Windows User-Only ACL).
//!
//! Eliminates all hardcoded fallback secrets, static Argon2id salts, and deterministic Ed25519 seeds.
//! On first startup, generates cryptographically random key material via `OsRng` and persists it in
//! `<data_dir>/.keystore/` with owner-only filesystem permissions (or reads explicit operator environment overrides).

use crate::{verified_hkdf_sha256_expand, verified_hkdf_sha256_extract, VaultCryptoError};
use rand::rngs::OsRng;
use rand::RngCore;
use secrecy::{ExposeSecret, SecretBox};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use zeroize::Zeroizing;

/// Provisioned per-device cryptographic material wrapped in `SecretBox` / `Zeroizing` memory hygiene.
pub struct DeviceKeystoreMaterial {
    pub master_secret: SecretBox<Vec<u8>>,
    pub argon2id_salt_16: [u8; 16],
    pub ed25519_seed_32: SecretBox<[u8; 32]>,
    pub mlkem768_seed_64: SecretBox<[u8; 64]>,
    pub x25519_seed_32: SecretBox<[u8; 32]>,
    pub session_bearer_token: SecretBox<String>,
    pub session_token_path: PathBuf,
}

/// Restricts directory permissions to current OS user (`0700` on Unix, user-only `icacls` on Windows).
pub fn restrict_dir_permissions(dir: &Path) -> Result<(), String> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let perms = fs::Permissions::from_mode(0o700);
        fs::set_permissions(dir, perms).map_err(|e| format!("chmod 0700 failed: {e}"))?;
    }
    #[cfg(windows)]
    {
        apply_windows_owner_only_acl(dir);
    }
    Ok(())
}

/// Restricts file permissions to current OS user (`0600` on Unix, user-only `icacls` on Windows).
pub fn restrict_file_permissions(file_path: &Path) -> Result<(), String> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let perms = fs::Permissions::from_mode(0o600);
        fs::set_permissions(file_path, perms).map_err(|e| format!("chmod 0600 failed: {e}"))?;
    }
    #[cfg(windows)]
    {
        apply_windows_owner_only_acl(file_path);
    }
    Ok(())
}

#[cfg(windows)]
fn apply_windows_owner_only_acl(target: &Path) {
    if let Ok(username) = std::env::var("USERNAME") {
        let trimmed = username.trim();
        if !trimmed.is_empty() {
            let perm_suffix = if target.is_dir() { "(OI)(CI)F" } else { "(F)" };
            let user_grant = if let Ok(domain) = std::env::var("USERDOMAIN") {
                let dom = domain.trim();
                if !dom.is_empty() {
                    format!("{dom}\\{trimmed}:{perm_suffix}")
                } else {
                    format!("{trimmed}:{perm_suffix}")
                }
            } else {
                format!("{trimmed}:{perm_suffix}")
            };
            let admins_grant = format!("*S-1-5-32-544:{perm_suffix}");
            let system_grant = format!("*S-1-5-18:{perm_suffix}");
            let _ = std::process::Command::new("icacls")
                .arg(target)
                .arg("/inheritance:r")
                .arg("/grant:r")
                .arg(&user_grant)
                .arg(&admins_grant)
                .arg(&system_grant)
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .status();
        }
    }
}

/// Atomically writes secret bytes with restricted owner-only permissions (`0600` / Windows ACL).
pub fn write_restricted_secret_file(path: &Path, data: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| format!("keystore mkdir failed: {e}"))?;
            let _ = restrict_dir_permissions(parent);
        }
    }
    let tmp_path = path.with_extension("tmp");
    {
        let mut opts = OpenOptions::new();
        opts.create(true).write(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        let mut f = opts
            .open(&tmp_path)
            .map_err(|e| format!("keystore open failed: {e}"))?;
        f.write_all(data)
            .map_err(|e| format!("keystore write failed: {e}"))?;
        f.sync_all()
            .map_err(|e| format!("keystore sync failed: {e}"))?;
    }
    let _ = restrict_file_permissions(&tmp_path);
    fs::rename(&tmp_path, path).map_err(|e| format!("keystore atomic rename failed: {e}"))?;
    let _ = restrict_file_permissions(path);
    Ok(())
}

/// Loads an exact-length binary secret from `path`, or generates it via `OsRng` on first run.
pub fn load_or_generate_csprng_bytes<const N: usize>(
    path: &Path,
) -> Result<Zeroizing<[u8; N]>, String> {
    if path.is_file() {
        let raw = Zeroizing::new(
            fs::read(path)
                .map_err(|e| format!("failed reading keystore {}: {e}", path.display()))?,
        );
        if let Ok(decoded) = hex::decode(core::str::from_utf8(&raw).unwrap_or("").trim()) {
            if decoded.len() == N {
                let mut out = Zeroizing::new([0u8; N]);
                out.copy_from_slice(&decoded);
                let _ = restrict_file_permissions(path);
                return Ok(out);
            }
        }
        if raw.len() == N {
            let mut out = Zeroizing::new([0u8; N]);
            out.copy_from_slice(&raw);
            let _ = restrict_file_permissions(path);
            return Ok(out);
        }
    }

    let mut fresh = Zeroizing::new([0u8; N]);
    OsRng
        .try_fill_bytes(&mut fresh[..])
        .map_err(|_| "OS CSPRNG entropy failure".to_string())?;
    let encoded = Zeroizing::new(hex::encode(&fresh[..]).into_bytes());
    write_restricted_secret_file(path, &encoded)?;
    Ok(fresh)
}

/// Derives a 32-byte key via salted HKDF-SHA256 when fast non-interactive domain subkeys are required.
pub fn derive_salted_hkdf_key_32(
    ikm: &[u8],
    salt: &[u8],
    info: &[u8],
) -> Result<Zeroizing<[u8; 32]>, VaultCryptoError> {
    if salt.len() < 16 {
        return Err(VaultCryptoError::InvalidKdfParams);
    }
    let prk = verified_hkdf_sha256_extract(salt, ikm)?;
    let mut okm = Zeroizing::new([0u8; 32]);
    verified_hkdf_sha256_expand(&prk, info, &mut okm[..])?;
    Ok(okm)
}

/// Loads or initializes the per-device master secret, 16-byte Argon2id salt, 32-byte Ed25519 signing seed,
/// and a fresh 256-bit local session Bearer token under `<data_dir>/.keystore/` & `<data_dir>/daemon_session.token`.
pub fn load_or_init_device_keystore(data_dir: &Path) -> Result<DeviceKeystoreMaterial, String> {
    let keystore_dir = data_dir.join(".keystore");
    fs::create_dir_all(&keystore_dir)
        .map_err(|e| format!("Failed creating keystore directory: {e}"))?;
    let _ = restrict_dir_permissions(&keystore_dir);

    let master_secret_vec: Vec<u8> = match std::env::var("CAELUS_VAULT_KEY") {
        Ok(val) if !val.trim().is_empty() => val.into_bytes(),
        _ => {
            let key_bytes =
                load_or_generate_csprng_bytes::<32>(&keystore_dir.join("device_master.key"))?;
            hex::encode(&key_bytes[..]).into_bytes()
        }
    };

    let salt_zeroizing = load_or_generate_csprng_bytes::<16>(&keystore_dir.join("argon2id.salt"))?;
    let argon2id_salt_16 = *salt_zeroizing;

    let ed25519_seed = match std::env::var("CAELUS_ED25519_SEED_HEX") {
        Ok(hex_str) if hex_str.trim().len() == 64 => {
            let bytes = hex::decode(hex_str.trim())
                .map_err(|_| "CAELUS_ED25519_SEED_HEX must be 64 hex chars".to_string())?;
            let mut arr = Zeroizing::new([0u8; 32]);
            arr.copy_from_slice(&bytes);
            arr
        }
        _ => load_or_generate_csprng_bytes::<32>(&keystore_dir.join("ed25519_signing.seed"))?,
    };

    let mlkem768_seed =
        load_or_generate_csprng_bytes::<64>(&keystore_dir.join("mlkem768_kem.seed"))?;
    let x25519_seed = load_or_generate_csprng_bytes::<32>(&keystore_dir.join("x25519_kem.seed"))?;

    let session_token_path = data_dir.join("daemon_session.token");
    let token_str = match std::env::var("CAELUS_SESSION_TOKEN") {
        Ok(tok) if tok.trim().len() >= 32 => {
            let trimmed = tok.trim().to_string();
            write_restricted_secret_file(&session_token_path, trimmed.as_bytes())?;
            trimmed
        }
        _ => {
            let existing = if session_token_path.is_file() {
                fs::read_to_string(&session_token_path)
                    .ok()
                    .map(|s| s.trim().to_string())
                    .filter(|s| s.len() >= 32 && s.bytes().all(|b| b.is_ascii_hexdigit()))
            } else {
                None
            };
            if let Some(reused) = existing {
                let _ = restrict_file_permissions(&session_token_path);
                reused
            } else {
                let mut rand_tok = Zeroizing::new([0u8; 32]);
                OsRng
                    .try_fill_bytes(&mut rand_tok[..])
                    .map_err(|_| "OS CSPRNG failed generating session token".to_string())?;
                let generated = hex::encode(&rand_tok[..]);
                write_restricted_secret_file(&session_token_path, generated.as_bytes())?;
                generated
            }
        }
    };

    Ok(DeviceKeystoreMaterial {
        master_secret: SecretBox::new(Box::new(master_secret_vec)),
        argon2id_salt_16,
        ed25519_seed_32: SecretBox::new(Box::new(*ed25519_seed)),
        mlkem768_seed_64: SecretBox::new(Box::new(*mlkem768_seed)),
        x25519_seed_32: SecretBox::new(Box::new(*x25519_seed)),
        session_bearer_token: SecretBox::new(Box::new(token_str)),
        session_token_path,
    })
}

/// Helper returning the master secret as a UTF-8 string slice where string APIs require `&str`.
#[must_use]
pub fn expose_master_secret_utf8(ks: &DeviceKeystoreMaterial) -> String {
    String::from_utf8_lossy(ks.master_secret.expose_secret()).into_owned()
}
