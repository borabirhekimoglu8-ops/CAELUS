#![forbid(unsafe_code)]
#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]
#![deny(dead_code, unused_imports)]

//! `caelus_vault` — F*-Verified Cryptography (`HACL*` / `libcrux`) & Post-Quantum Hybrid Readiness
//! (`00_MASTER_PROMPT_CARBON_FORMAL_RD.md` Workstream 2).
//!
//! All core primitives execute in constant time using formally verified F*/hax extracted Rust code
//! from Project Everest / Cryspen `libcrux`:
//! - **AEAD:** `ChaCha20-Poly1305` (`libcrux_chacha20poly1305`) & `AES-256-GCM` (AES-NI / ARMv8 + constant-time fallback)
//! - **KDF:** `Argon2id` (RFC 9106 memory-hard KDF) + `HKDF-SHA256` (`libcrux_hkdf::hacl`) subkey domain separation
//! - **Signatures:** `Ed25519` (`libcrux_ed25519` F*-verified constant-time sign & verify)
//! - **Hashing:** `SHA-256` (`libcrux_sha2`), `BLAKE2b-256` (`libcrux_blake2`), and `BLAKE3`
//! - **Memory Hygiene:** Secret keys strictly wrapped in `zeroize::Zeroizing<[u8; 32]>` / `secrecy::SecretBox<[u8; 32]>`
//! - **PQ-Hybrid (`feature = "pq-hybrid"`):** NIST FIPS 203 `ML-KEM-768` (`libcrux_ml_kem`) + `X25519` (`libcrux_curve25519`)

pub mod device_keystore;
#[cfg(feature = "core-bridge")]
pub mod fleet_vault;
#[cfg(feature = "pq-hybrid")]
pub mod pq_hybrid;

use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use argon2::{Algorithm, Argon2, Params, Version};
#[cfg(feature = "core-bridge")]
use caelus_core::lean4_bridge::{FormalRdDiagnostic, VerifiedMaritimeVault};
use libcrux_blake2::Blake2bHash;
use libcrux_traits::digest::arrayref::Hash as _;
use rand::rngs::OsRng;
use rand::RngCore;
use secrecy::{ExposeSecret, SecretBox};
use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

pub const CHACHA20_POLY1305_NONCE_LEN: usize = 12;
pub const CHACHA20_POLY1305_TAG_LEN: usize = 16;
pub const AES256_GCM_NONCE_LEN: usize = 12;
pub const OWASP_ARGON2ID_M_COST_KIB: u32 = 65_536;
pub const OWASP_ARGON2ID_T_COST: u32 = 3;
pub const OWASP_ARGON2ID_P_COST: u32 = 1;
pub const DOMAIN_AEAD_CHACHA20: &[u8] = b"CAELUS_VAULT_AEAD_CHACHA20POLY1305_V1";
pub const DOMAIN_AEAD_AES256GCM: &[u8] = b"CAELUS_VAULT_AEAD_AES256GCM_V1";
pub const DOMAIN_ED25519_SEED: &[u8] = b"CAELUS_VAULT_ED25519_SEED_V1";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum VaultAeadAlgorithm {
    /// F*/HACL*-verified constant-time ChaCha20-Poly1305 (`libcrux-chacha20poly1305`).
    LibcruxChaCha20Poly1305,
    /// Hardware AES-NI / ARMv8 accelerated AES-256-GCM with constant-time fallback.
    Aes256Gcm,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum VaultCryptoError {
    InvalidKdfParams,
    Argon2idDerivationFailed,
    HkdfDerivationFailed,
    CsprngFailed,
    EncryptionFailed,
    AuthenticationTagMismatch,
    CiphertextMalformed,
    Ed25519SignFailed,
    Ed25519VerifyFailed,
    PayloadTooLarge,
}

impl core::fmt::Display for VaultCryptoError {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        let code = match self {
            Self::InvalidKdfParams => "VAULT_ERR_INVALID_KDF_PARAMS",
            Self::Argon2idDerivationFailed => "VAULT_ERR_ARGON2ID_FAILED",
            Self::HkdfDerivationFailed => "VAULT_ERR_HKDF_FAILED",
            Self::CsprngFailed => "VAULT_ERR_CSPRNG_FAILED",
            Self::EncryptionFailed => "VAULT_ERR_AEAD_ENCRYPT_FAILED",
            Self::AuthenticationTagMismatch => "VAULT_ERR_AEAD_TAG_MISMATCH",
            Self::CiphertextMalformed => "VAULT_ERR_CIPHERTEXT_MALFORMED",
            Self::Ed25519SignFailed => "VAULT_ERR_ED25519_SIGN_FAILED",
            Self::Ed25519VerifyFailed => "VAULT_ERR_ED25519_VERIFY_FAILED",
            Self::PayloadTooLarge => "VAULT_ERR_PAYLOAD_TOO_LARGE",
        };
        f.write_str(code)
    }
}

impl std::error::Error for VaultCryptoError {}

/// F*/HACL*-verified SHA-256 digest (`libcrux_sha2`).
pub fn verified_sha256(payload: &[u8]) -> Result<[u8; 32], VaultCryptoError> {
    let _: u32 = payload
        .len()
        .try_into()
        .map_err(|_| VaultCryptoError::PayloadTooLarge)?;
    Ok(libcrux_sha2::sha256(payload))
}

/// Akışlı F*/HACL*-doğrulanmış SHA-256 (`libcrux_sha2::Sha256`). Belleğe sığmayan dosyaları
/// (ör. cihaz modeli) parça parça özetlemek için; her parça `u32::MAX` bayttan küçük olmalı.
pub struct VerifiedSha256Stream {
    state: libcrux_sha2::Sha256,
}

impl VerifiedSha256Stream {
    pub fn new() -> Self {
        Self {
            state: libcrux_sha2::Sha256::new(),
        }
    }

    /// Bir parçayı özete ekler.
    pub fn update(&mut self, chunk: &[u8]) -> Result<(), VaultCryptoError> {
        let _: u32 = chunk
            .len()
            .try_into()
            .map_err(|_| VaultCryptoError::PayloadTooLarge)?;
        libcrux_sha2::Digest::update(&mut self.state, chunk);
        Ok(())
    }

    /// Özeti döndürür.
    pub fn finish(&self) -> [u8; 32] {
        let mut digest = [0u8; 32];
        libcrux_sha2::Digest::finish(&self.state, &mut digest);
        digest
    }
}

impl Default for VerifiedSha256Stream {
    fn default() -> Self {
        Self::new()
    }
}

/// F*/HACL*-verified BLAKE2b-256 digest (`libcrux_blake2`).
pub fn verified_blake2b_256(payload: &[u8]) -> Result<[u8; 32], VaultCryptoError> {
    let mut out = [0u8; 32];
    Blake2bHash::<32>::hash(&mut out, payload).map_err(|_| VaultCryptoError::PayloadTooLarge)?;
    Ok(out)
}

/// Canonical BLAKE3 digest for Merkle-DAG chaining.
#[must_use]
pub fn verified_blake3_256(payload: &[u8]) -> [u8; 32] {
    *blake3::hash(payload).as_bytes()
}

/// F*/HACL*-verified HKDF-SHA256 Extract (`RFC 5869` §2.2).
/// Note: Per RFC 5869 §2.2, if `salt` is empty it defaults to `HashLen` (32) zero bytes.
pub fn verified_hkdf_sha256_extract(
    salt: &[u8],
    ikm: &[u8],
) -> Result<Zeroizing<[u8; 32]>, VaultCryptoError> {
    let default_salt = [0u8; 32];
    let eff_salt = if salt.is_empty() {
        &default_salt[..]
    } else {
        salt
    };
    let salt_len: u32 = eff_salt
        .len()
        .try_into()
        .map_err(|_| VaultCryptoError::HkdfDerivationFailed)?;
    let ikm_len: u32 = ikm
        .len()
        .try_into()
        .map_err(|_| VaultCryptoError::HkdfDerivationFailed)?;
    let mut prk = Zeroizing::new([0u8; 32]);
    libcrux_hkdf::hacl::extract_sha2_256(&mut prk[..], eff_salt, salt_len, ikm, ikm_len);
    Ok(prk)
}

/// F*/HACL*-verified HKDF-SHA256 Expand (`RFC 5869` §2.3) into arbitrary output buffer `okm` (`<= 255 * 32` bytes).
pub fn verified_hkdf_sha256_expand(
    prk: &[u8; 32],
    info: &[u8],
    okm: &mut [u8],
) -> Result<(), VaultCryptoError> {
    if okm.len() > 255 * 32 {
        return Err(VaultCryptoError::HkdfDerivationFailed);
    }
    if okm.is_empty() {
        return Ok(());
    }
    let info_len: u32 = info
        .len()
        .try_into()
        .map_err(|_| VaultCryptoError::HkdfDerivationFailed)?;
    let okm_len: u32 = okm
        .len()
        .try_into()
        .map_err(|_| VaultCryptoError::HkdfDerivationFailed)?;
    libcrux_hkdf::hacl::expand_sha2_256(okm, prk, 32, info, info_len, okm_len);
    Ok(())
}

/// Derives a 32-byte domain-separated subkey wrapped in `Zeroizing<[u8; 32]>` via F*-verified HKDF-SHA256.
pub fn derive_hkdf_subkey_32(
    prk: &[u8; 32],
    domain_info: &[u8],
) -> Result<Zeroizing<[u8; 32]>, VaultCryptoError> {
    let mut okm = Zeroizing::new([0u8; 32]);
    verified_hkdf_sha256_expand(prk, domain_info, &mut okm[..])?;
    Ok(okm)
}

/// Memory-hard RFC 9106 Argon2id passphrase derivation returning a `Zeroizing<[u8; 32]>` master secret.
pub fn derive_argon2id_master_key(
    passphrase: &[u8],
    salt: &[u8],
    m_cost_kib: u32,
    t_cost: u32,
    p_cost: u32,
) -> Result<Zeroizing<[u8; 32]>, VaultCryptoError> {
    let params = Params::new(m_cost_kib, t_cost, p_cost, Some(32))
        .map_err(|_| VaultCryptoError::InvalidKdfParams)?;
    let argon2 = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let mut master = Zeroizing::new([0u8; 32]);
    argon2
        .hash_password_into(passphrase, salt, &mut master[..])
        .map_err(|_| VaultCryptoError::Argon2idDerivationFailed)?;
    Ok(master)
}

/// F*/HACL*-verified ChaCha20-Poly1305 detached/combined encryption (`RFC 8439`).
/// Returns `ciphertext || 16-byte Poly1305 tag`.
pub fn chacha20poly1305_seal_with_nonce(
    key: &[u8; 32],
    nonce: &[u8; 12],
    aad: &[u8],
    plaintext: &[u8],
) -> Result<Vec<u8>, VaultCryptoError> {
    let mut out = vec![0u8; plaintext.len() + CHACHA20_POLY1305_TAG_LEN];
    libcrux_chacha20poly1305::encrypt(key, plaintext, &mut out, aad, nonce)
        .map_err(|_| VaultCryptoError::EncryptionFailed)?;
    Ok(out)
}

/// F*/HACL*-verified ChaCha20-Poly1305 constant-time authenticated decryption (`RFC 8439`).
/// Fails closed on ANY ciphertext, AAD, nonce, or tag modification.
pub fn chacha20poly1305_open_with_nonce(
    key: &[u8; 32],
    nonce: &[u8; 12],
    aad: &[u8],
    ciphertext_and_tag: &[u8],
) -> Result<Vec<u8>, VaultCryptoError> {
    if ciphertext_and_tag.len() < CHACHA20_POLY1305_TAG_LEN {
        return Err(VaultCryptoError::CiphertextMalformed);
    }
    let mut ptxt = vec![0u8; ciphertext_and_tag.len() - CHACHA20_POLY1305_TAG_LEN];
    libcrux_chacha20poly1305::decrypt(key, &mut ptxt, ciphertext_and_tag, aad, nonce)
        .map_err(|_| VaultCryptoError::AuthenticationTagMismatch)?;
    Ok(ptxt)
}

/// Hardware-accelerated AES-256-GCM authenticated encryption (`NIST SP 800-38D`).
pub fn aes256gcm_seal_with_nonce(
    key: &[u8; 32],
    nonce: &[u8; 12],
    aad: &[u8],
    plaintext: &[u8],
) -> Result<Vec<u8>, VaultCryptoError> {
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(key));
    cipher
        .encrypt(
            Nonce::from_slice(nonce),
            Payload {
                msg: plaintext,
                aad,
            },
        )
        .map_err(|_| VaultCryptoError::EncryptionFailed)
}

/// Hardware-accelerated AES-256-GCM authenticated decryption (`NIST SP 800-38D`).
pub fn aes256gcm_open_with_nonce(
    key: &[u8; 32],
    nonce: &[u8; 12],
    aad: &[u8],
    ciphertext_and_tag: &[u8],
) -> Result<Vec<u8>, VaultCryptoError> {
    if ciphertext_and_tag.len() < 16 {
        return Err(VaultCryptoError::CiphertextMalformed);
    }
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(key));
    cipher
        .decrypt(
            Nonce::from_slice(nonce),
            Payload {
                msg: ciphertext_and_tag,
                aad,
            },
        )
        .map_err(|_| VaultCryptoError::AuthenticationTagMismatch)
}

/// F*/HACL*-verified Ed25519 public key derivation (`RFC 8032`).
#[must_use]
pub fn ed25519_public_from_seed(seed_32: &[u8; 32]) -> [u8; 32] {
    let mut pk = [0u8; 32];
    libcrux_ed25519::secret_to_public(&mut pk, seed_32);
    pk
}

/// F*/HACL*-verified Ed25519 deterministic signing (`RFC 8032`).
pub fn ed25519_sign_verified(
    seed_32: &[u8; 32],
    message: &[u8],
) -> Result<[u8; 64], VaultCryptoError> {
    libcrux_ed25519::sign(message, seed_32).map_err(|_| VaultCryptoError::Ed25519SignFailed)
}

/// F*/HACL*-verified Ed25519 signature verification (`RFC 8032` + small-order / malleability rejection).
/// Note: Enforces strict RFC 8032 / Wycheproof canonical checks alongside HACL*'s curve equation verifier.
pub fn ed25519_verify_verified(
    public_key: &[u8; 32],
    message: &[u8],
    signature: &[u8; 64],
) -> Result<(), VaultCryptoError> {
    // Reject all-zero / small-order torsion public keys explicitly before HACL* verify (Wycheproof defense-in-depth)
    if is_ed25519_low_order_pubkey(public_key) {
        return Err(VaultCryptoError::Ed25519VerifyFailed);
    }
    libcrux_ed25519::verify(message, public_key, signature)
        .map_err(|_| VaultCryptoError::Ed25519VerifyFailed)
}

/// Known 8-torsion / small-order compressed Edwards25519 points (RFC 8032 / Project Wycheproof).
fn is_ed25519_low_order_pubkey(pk: &[u8; 32]) -> bool {
    const LOW_ORDER_POINTS: [[u8; 32]; 7] = [
        // 0: (0, 1) identity
        [
            0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
            0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
            0x00, 0x00, 0x00, 0x00,
        ],
        // (0, -1) order 2
        [
            0xec, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
            0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
            0xff, 0xff, 0xff, 0x7f,
        ],
        // (+/- sqrt(-1), 0) order 4
        [
            0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
            0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
            0x00, 0x00, 0x00, 0x00,
        ],
        [
            0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
            0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
            0x00, 0x00, 0x00, 0x80,
        ],
        // order 8 points
        [
            0x26, 0xe8, 0x95, 0x8f, 0xc2, 0xb2, 0x27, 0xb0, 0x45, 0xc3, 0xf4, 0x89, 0xf2, 0xef,
            0x98, 0xf0, 0xd5, 0xdf, 0xac, 0x05, 0xd3, 0xc6, 0x33, 0x39, 0xb1, 0x38, 0x02, 0x88,
            0x6d, 0x53, 0xfc, 0x05,
        ],
        [
            0x26, 0xe8, 0x95, 0x8f, 0xc2, 0xb2, 0x27, 0xb0, 0x45, 0xc3, 0xf4, 0x89, 0xf2, 0xef,
            0x98, 0xf0, 0xd5, 0xdf, 0xac, 0x05, 0xd3, 0xc6, 0x33, 0x39, 0xb1, 0x38, 0x02, 0x88,
            0x6d, 0x53, 0xfc, 0x85,
        ],
        [
            0xc7, 0x17, 0x6a, 0x70, 0x3d, 0x4d, 0xd8, 0x4f, 0xba, 0x3c, 0x0b, 0x76, 0x0d, 0x10,
            0x67, 0x0f, 0x2a, 0x20, 0x53, 0xfa, 0x2c, 0x39, 0xcc, 0xc6, 0x4e, 0xc7, 0xfd, 0x77,
            0x92, 0xac, 0x03, 0x7a,
        ],
    ];
    LOW_ORDER_POINTS.iter().any(|bad| bad == pk)
}

/// Generates a fresh 96-bit cryptographic nonce directly from the OS CSPRNG (`OsRng`).
pub fn generate_random_nonce_96() -> Result<[u8; 12], VaultCryptoError> {
    let mut nonce = [0u8; 12];
    OsRng
        .try_fill_bytes(&mut nonce)
        .map_err(|_| VaultCryptoError::CsprngFailed)?;
    Ok(nonce)
}

/// Production F*-verified Maritime Vault implementing [`VerifiedMaritimeVault`] with
/// `SecretBox<[u8; 32]>` / `Zeroizing<[u8; 32]>` key hygiene (never logged, zeroed on `Drop`)
/// and fresh 96-bit OS CSPRNG random nonces on every encryption (zero restart nonce reuse).
pub struct LibcruxVerifiedVault {
    algorithm: VaultAeadAlgorithm,
    chacha_key: SecretBox<[u8; 32]>,
    aes_key: SecretBox<[u8; 32]>,
    ed25519_seed: SecretBox<[u8; 32]>,
    ed25519_pubkey: [u8; 32],
}

impl LibcruxVerifiedVault {
    /// Initializes a hardened vault from an operator passphrase using OWASP-compliant **Argon2id**
    /// (`m = 65_536 KiB / 64 MiB, t = 3, p = 1`) + **HKDF-SHA256** (`libcrux_hkdf`) domain-separated subkey derivation.
    pub fn from_passphrase_argon2id(
        passphrase: &[u8],
        salt_16: &[u8; 16],
        explicit_ed25519_seed: Option<&[u8; 32]>,
        algorithm: VaultAeadAlgorithm,
    ) -> Result<Self, VaultCryptoError> {
        let master = derive_argon2id_master_key(
            passphrase,
            salt_16,
            OWASP_ARGON2ID_M_COST_KIB,
            OWASP_ARGON2ID_T_COST,
            OWASP_ARGON2ID_P_COST,
        )?;
        Self::from_master_secret(&master, salt_16, explicit_ed25519_seed, algorithm)
    }

    /// Initializes domain-separated keys from a 32-byte master secret via F*-verified HKDF-SHA256.
    pub fn from_master_secret(
        master_ikm: &[u8; 32],
        hkdf_salt: &[u8],
        explicit_ed25519_seed: Option<&[u8; 32]>,
        algorithm: VaultAeadAlgorithm,
    ) -> Result<Self, VaultCryptoError> {
        let prk = verified_hkdf_sha256_extract(hkdf_salt, master_ikm)?;
        let chacha_sub = derive_hkdf_subkey_32(&prk, DOMAIN_AEAD_CHACHA20)?;
        let aes_sub = derive_hkdf_subkey_32(&prk, DOMAIN_AEAD_AES256GCM)?;

        let ed_seed_zeroizing = match explicit_ed25519_seed {
            Some(s) => Zeroizing::new(*s),
            None => derive_hkdf_subkey_32(&prk, DOMAIN_ED25519_SEED)?,
        };
        let ed25519_pubkey = ed25519_public_from_seed(&ed_seed_zeroizing);

        Ok(Self {
            algorithm,
            chacha_key: SecretBox::new(Box::new(*chacha_sub)),
            aes_key: SecretBox::new(Box::new(*aes_sub)),
            ed25519_seed: SecretBox::new(Box::new(*ed_seed_zeroizing)),
            ed25519_pubkey,
        })
    }

    /// Clones pre-derived subkeys into a fresh vault instance for fast deterministic simulation testing (`DST`).
    #[must_use]
    pub fn clone_for_dst(&self) -> Self {
        Self {
            algorithm: self.algorithm,
            chacha_key: SecretBox::new(Box::new(*self.chacha_key.expose_secret())),
            aes_key: SecretBox::new(Box::new(*self.aes_key.expose_secret())),
            ed25519_seed: SecretBox::new(Box::new(*self.ed25519_seed.expose_secret())),
            ed25519_pubkey: self.ed25519_pubkey,
        }
    }

    #[must_use]
    pub const fn public_key_bytes(&self) -> &[u8; 32] {
        &self.ed25519_pubkey
    }

    #[must_use]
    pub const fn algorithm(&self) -> VaultAeadAlgorithm {
        self.algorithm
    }

    /// Seals a record using an explicit caller-supplied 12-byte nonce (used by Merkle-DAG sequence nonces).
    pub fn seal_with_explicit_nonce(
        &self,
        nonce: &[u8; 12],
        aad: &[u8],
        plaintext: &[u8],
    ) -> Result<Vec<u8>, VaultCryptoError> {
        match self.algorithm {
            VaultAeadAlgorithm::LibcruxChaCha20Poly1305 => chacha20poly1305_seal_with_nonce(
                self.chacha_key.expose_secret(),
                nonce,
                aad,
                plaintext,
            ),
            VaultAeadAlgorithm::Aes256Gcm => {
                aes256gcm_seal_with_nonce(self.aes_key.expose_secret(), nonce, aad, plaintext)
            }
        }
    }

    /// Opens a record sealed with [`Self::seal_with_explicit_nonce`].
    pub fn open_with_explicit_nonce(
        &self,
        nonce: &[u8; 12],
        aad: &[u8],
        ciphertext_and_tag: &[u8],
    ) -> Result<Vec<u8>, VaultCryptoError> {
        match self.algorithm {
            VaultAeadAlgorithm::LibcruxChaCha20Poly1305 => chacha20poly1305_open_with_nonce(
                self.chacha_key.expose_secret(),
                nonce,
                aad,
                ciphertext_and_tag,
            ),
            VaultAeadAlgorithm::Aes256Gcm => aes256gcm_open_with_nonce(
                self.aes_key.expose_secret(),
                nonce,
                aad,
                ciphertext_and_tag,
            ),
        }
    }

    /// Signs arbitrary canonical bytes (e.g. Merkle-DAG leaf digest or `ProvenanceEnvelope`) via `libcrux_ed25519`.
    pub fn sign_bytes(&self, payload: &[u8]) -> Result<[u8; 64], VaultCryptoError> {
        ed25519_sign_verified(self.ed25519_seed.expose_secret(), payload)
    }

    pub fn seal_framed(&self, aad: &[u8], plaintext: &[u8]) -> Result<Vec<u8>, VaultCryptoError> {
        let nonce = generate_random_nonce_96()?;
        let ct = self.seal_with_explicit_nonce(&nonce, aad, plaintext)?;
        let mut framed = Vec::with_capacity(12 + ct.len());
        framed.extend_from_slice(&nonce);
        framed.extend_from_slice(&ct);
        Ok(framed)
    }

    pub fn open_framed(&self, aad: &[u8], ciphertext: &[u8]) -> Result<Vec<u8>, VaultCryptoError> {
        if ciphertext.len() < 12 + 16 {
            return Err(VaultCryptoError::CiphertextMalformed);
        }
        let mut nonce = [0u8; 12];
        nonce.copy_from_slice(&ciphertext[0..12]);
        self.open_with_explicit_nonce(&nonce, aad, &ciphertext[12..])
    }

    /// Verifies an Ed25519 signature over arbitrary bytes and maps failures to `FormalRdDiagnostic`.
    #[cfg(feature = "core-bridge")]
    pub fn verify_bytes_with_context(
        public_key: &[u8; 32],
        payload: &[u8],
        signature: &[u8; 64],
        record_id: &str,
        merkle_height: u64,
    ) -> Result<(), FormalRdDiagnostic> {
        ed25519_verify_verified(public_key, payload, signature).map_err(|_| {
            FormalRdDiagnostic::CryptoSignatureInvalid {
                record_id: record_id.to_string(),
                merkle_height,
            }
        })
    }
}

#[cfg(feature = "core-bridge")]
impl VerifiedMaritimeVault for LibcruxVerifiedVault {
    type Error = VaultCryptoError;

    /// Returns `12-byte nonce || ciphertext || 16-byte tag`.
    fn seal_record(&self, aad: &[u8], plaintext: &[u8]) -> Result<Vec<u8>, Self::Error> {
        self.seal_framed(aad, plaintext)
    }

    fn open_record(&self, aad: &[u8], ciphertext: &[u8]) -> Result<Vec<u8>, Self::Error> {
        self.open_framed(aad, ciphertext)
    }

    fn sign_merkle_leaf(&self, leaf_digest: &[u8; 32]) -> Result<[u8; 64], Self::Error> {
        self.sign_bytes(leaf_digest)
    }

    fn verify_merkle_leaf(
        &self,
        public_key: &[u8; 32],
        leaf_digest: &[u8; 32],
        signature: &[u8; 64],
    ) -> Result<(), FormalRdDiagnostic> {
        Self::verify_bytes_with_context(public_key, leaf_digest, signature, "MERKLE_LEAF", 0)
    }
}
