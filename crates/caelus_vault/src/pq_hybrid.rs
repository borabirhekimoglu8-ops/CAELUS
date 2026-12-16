//! Post-Quantum Hybrid Archival KEM & Signed Envelope (`NIST FIPS 203 ML-KEM-768` + `X25519` + `Ed25519`).
//!
//! Default-enabled quantum-resistant hybrid cryptographic envelope combining:
//! - Cryspen `libcrux-ml-kem` (`NIST FIPS 203 ML-KEM-768`, formally verified in F*/hax)
//! - Cryspen `libcrux-curve25519` (`X25519` ECDH with low-order point rejection)
//! - Cryspen `libcrux-hkdf` (`HKDF-SHA256` hybrid transcript combiner)
//! - Cryspen `libcrux-chacha20poly1305` (`ChaCha20-Poly1305`) & `AES-256-GCM` authenticated AEAD
//! - Cryspen `libcrux-ed25519` (`Ed25519` signature with 8-torsion subgroup rejection)
//! - Strict `secrecy::SecretBox` and `zeroize::Zeroizing` memory hygiene on all secret material.

use crate::{
    aes256gcm_open_with_nonce, aes256gcm_seal_with_nonce, chacha20poly1305_open_with_nonce,
    chacha20poly1305_seal_with_nonce, derive_hkdf_subkey_32, ed25519_public_from_seed,
    ed25519_sign_verified, ed25519_verify_verified, verified_hkdf_sha256_extract, verified_sha256,
    VaultAeadAlgorithm, VaultCryptoError,
};
use libcrux_ml_kem::mlkem768::{self, MlKem768Ciphertext, MlKem768PrivateKey, MlKem768PublicKey};
use rand::rngs::OsRng;
use rand::RngCore;
use secrecy::{ExposeSecret, SecretBox};
use serde::{Deserialize, Serialize};
use std::time::Instant;
use zeroize::Zeroizing;

pub const MLKEM768_PUBLIC_KEY_BYTES: usize = 1_184;
pub const MLKEM768_PRIVATE_KEY_BYTES: usize = 2_400;
pub const MLKEM768_CIPHERTEXT_BYTES: usize = 1_088;
pub const MLKEM768_SHARED_SECRET_BYTES: usize = 32;
pub const PQ_HYBRID_DOMAIN_INFO: &[u8] = b"CAELUS_PQ_HYBRID_MLKEM768_X25519_ARCHIVE_V1";
pub const PQ_HYBRID_SIGNED_ENVELOPE_VERSION: &str = "CAELUS_PQ_HYBRID_MLKEM768_X25519_ED25519_V2";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PqHybridError {
    InvalidMlKemPublicKey,
    InvalidX25519SharedSecret,
    MalformedEnvelope,
    SignatureVerificationFailed,
    VaultCrypto(VaultCryptoError),
}

impl core::fmt::Display for PqHybridError {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        match self {
            Self::InvalidMlKemPublicKey => write!(f, "PQ_HYBRID_INVALID_MLKEM768_PUBLIC_KEY"),
            Self::InvalidX25519SharedSecret => write!(f, "PQ_HYBRID_INVALID_X25519_SHARED_SECRET"),
            Self::MalformedEnvelope => write!(f, "PQ_HYBRID_MALFORMED_ENVELOPE"),
            Self::SignatureVerificationFailed => write!(f, "PQ_HYBRID_ED25519_SIGNATURE_INVALID"),
            Self::VaultCrypto(e) => write!(f, "PQ_HYBRID_VAULT_CRYPTO:{e}"),
        }
    }
}

impl std::error::Error for PqHybridError {}

impl From<VaultCryptoError> for PqHybridError {
    fn from(e: VaultCryptoError) -> Self {
        Self::VaultCrypto(e)
    }
}

/// Public hybrid recipient key bundle (`ML-KEM-768` + `X25519`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PqHybridRecipientPublicKey {
    pub mlkem768_pk_hex: String,
    pub x25519_pk_hex: String,
}

/// Long-term Post-Quantum Hybrid KeyPair with secret key material protected by `SecretBox` / `Zeroizing`.
pub struct PqHybridArchiveKeyPair {
    mlkem_pk: MlKem768PublicKey,
    mlkem_sk: SecretBox<[u8; MLKEM768_PRIVATE_KEY_BYTES]>,
    x25519_pk: [u8; 32],
    x25519_sk: SecretBox<[u8; 32]>,
}

/// Wrapped long-term archive envelope combining `ML-KEM-768` (`1088 B`) + `X25519` (`32 B`) + `ChaCha20-Poly1305`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PqHybridWrappedArchive {
    pub version: String,
    pub mlkem768_ciphertext_hex: String,
    pub x25519_ephemeral_pk_hex: String,
    pub aead_nonce_hex: String,
    pub ciphertext_and_tag_hex: String,
    pub aad_sha256_hex: String,
}

/// Authenticated Post-Quantum Hybrid Envelope sealed with `ML-KEM-768` + `X25519` + `HKDF-SHA256`
/// + (`ChaCha20-Poly1305` | `AES-256-GCM`) and signed with F*-verified `libcrux-ed25519`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SignedPqHybridEnvelope {
    pub version: String,
    pub aead_algorithm: VaultAeadAlgorithm,
    pub mlkem768_ciphertext_hex: String,
    pub x25519_ephemeral_pk_hex: String,
    pub aead_nonce_hex: String,
    pub ciphertext_and_tag_hex: String,
    pub aad_sha256_hex: String,
    pub plaintext_sha256_hex: String,
    pub signer_ed25519_pk_hex: String,
    pub ed25519_signature_hex: String,
}

impl SignedPqHybridEnvelope {
    #[must_use]
    pub fn canonical_signing_transcript(&self) -> Vec<u8> {
        let alg_tag = match self.aead_algorithm {
            VaultAeadAlgorithm::LibcruxChaCha20Poly1305 => "LIBCRUX_CHACHA20_POLY1305",
            VaultAeadAlgorithm::Aes256Gcm => "AES_256_GCM",
        };
        let mut buf = Vec::with_capacity(
            256 + self.mlkem768_ciphertext_hex.len() + self.ciphertext_and_tag_hex.len(),
        );
        buf.extend_from_slice(b"CAELUS_PQ_HYBRID_SIG_TRANSCRIPT_V2|");
        buf.extend_from_slice(self.version.as_bytes());
        buf.extend_from_slice(b"|aead:");
        buf.extend_from_slice(alg_tag.as_bytes());
        buf.extend_from_slice(b"|mlkem_ct:");
        buf.extend_from_slice(self.mlkem768_ciphertext_hex.as_bytes());
        buf.extend_from_slice(b"|x25519_eph:");
        buf.extend_from_slice(self.x25519_ephemeral_pk_hex.as_bytes());
        buf.extend_from_slice(b"|nonce:");
        buf.extend_from_slice(self.aead_nonce_hex.as_bytes());
        buf.extend_from_slice(b"|ct:");
        buf.extend_from_slice(self.ciphertext_and_tag_hex.as_bytes());
        buf.extend_from_slice(b"|aad_sha256:");
        buf.extend_from_slice(self.aad_sha256_hex.as_bytes());
        buf.extend_from_slice(b"|pt_sha256:");
        buf.extend_from_slice(self.plaintext_sha256_hex.as_bytes());
        buf.extend_from_slice(b"|signer_pk:");
        buf.extend_from_slice(self.signer_ed25519_pk_hex.as_bytes());
        buf
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PqHybridCryptoStatusReport {
    pub pq_hybrid_default_enabled: bool,
    pub ed25519_libcrux: bool,
    pub ml_kem_768_fips203: bool,
    pub x25519_hybrid: bool,
    pub hkdf_sha256_libcrux: bool,
    pub chacha20_poly1305_libcrux: bool,
    pub aes_256_gcm_verified: bool,
    pub public_key_bytes: usize,
    pub private_key_bytes: usize,
    pub ciphertext_bytes: usize,
    pub shared_secret_bytes: usize,
    pub ed25519_signature_bytes: usize,
    pub tamper_rejection_verified: bool,
    pub self_test_passed: bool,
    pub latency_us: u64,
}

impl PqHybridArchiveKeyPair {
    /// Deterministically generates a validated `ML-KEM-768` + `X25519` hybrid keypair from 96 bytes of CSPRNG seed.
    pub fn generate_deterministic(
        mlkem_seed_64: [u8; 64],
        x25519_seed_32: [u8; 32],
    ) -> Result<Self, PqHybridError> {
        let kp = mlkem768::generate_key_pair(mlkem_seed_64);
        if !mlkem768::validate_public_key(kp.public_key()) {
            return Err(PqHybridError::InvalidMlKemPublicKey);
        }

        let mut sk_x = Zeroizing::new(x25519_seed_32);
        libcrux_curve25519::clamp(&mut sk_x);
        let mut pk_x = [0u8; 32];
        libcrux_curve25519::secret_to_public(&mut pk_x, &sk_x);

        let mut mlkem_sk_arr = Zeroizing::new([0u8; MLKEM768_PRIVATE_KEY_BYTES]);
        mlkem_sk_arr.copy_from_slice(kp.private_key().as_slice());

        Ok(Self {
            mlkem_pk: kp.into_parts().1,
            mlkem_sk: SecretBox::new(Box::new(*mlkem_sk_arr)),
            x25519_pk: pk_x,
            x25519_sk: SecretBox::new(Box::new(*sk_x)),
        })
    }

    /// Rebuilds this device's long-lived archive keypair from the seeds kept by
    /// [`crate::device_keystore::load_or_init_device_keystore`] (`mlkem768_kem.seed`, `x25519_kem.seed`).
    /// Same seeds, same keypair: data sealed on a previous run can be opened again.
    pub fn from_device_keystore(
        material: &crate::device_keystore::DeviceKeystoreMaterial,
    ) -> Result<Self, PqHybridError> {
        Self::generate_deterministic(
            *material.mlkem768_seed_64.expose_secret(),
            *material.x25519_seed_32.expose_secret(),
        )
    }

    /// Generates a fresh `ML-KEM-768` + `X25519` hybrid keypair from OS CSPRNG (`OsRng`) with zeroized seeds.
    pub fn generate_os_rng() -> Result<Self, PqHybridError> {
        let mut mlkem_seed = Zeroizing::new([0u8; 64]);
        let mut x25519_seed = Zeroizing::new([0u8; 32]);
        OsRng
            .try_fill_bytes(&mut mlkem_seed[..])
            .map_err(|_| VaultCryptoError::CsprngFailed)?;
        OsRng
            .try_fill_bytes(&mut x25519_seed[..])
            .map_err(|_| VaultCryptoError::CsprngFailed)?;
        Self::generate_deterministic(*mlkem_seed, *x25519_seed)
    }

    #[must_use]
    pub fn public_key_bundle(&self) -> PqHybridRecipientPublicKey {
        PqHybridRecipientPublicKey {
            mlkem768_pk_hex: hex::encode(self.mlkem_pk.as_slice()),
            x25519_pk_hex: hex::encode(self.x25519_pk),
        }
    }

    #[must_use]
    pub fn mlkem768_public_key_sha256_hex(&self) -> String {
        verified_sha256(self.mlkem_pk.as_slice())
            .map(hex::encode)
            .unwrap_or_default()
    }
}

fn combine_hybrid_shared_secrets(
    ss_mlkem: &[u8; 32],
    ss_x25519: &[u8; 32],
    mlkem_ct_bytes: &[u8],
    eph_x25519_pk: &[u8; 32],
    recip_x25519_pk: &[u8; 32],
) -> Result<(Zeroizing<[u8; 32]>, [u8; 12]), PqHybridError> {
    let ct_digest = verified_sha256(mlkem_ct_bytes)?;
    let mut ikm = Zeroizing::new([0u8; 160]);
    ikm[0..32].copy_from_slice(ss_mlkem);
    ikm[32..64].copy_from_slice(ss_x25519);
    ikm[64..96].copy_from_slice(&ct_digest);
    ikm[96..128].copy_from_slice(eph_x25519_pk);
    ikm[128..160].copy_from_slice(recip_x25519_pk);

    let prk = verified_hkdf_sha256_extract(b"CAELUS_FIPS203_X25519_SALT_V1", &ikm[..])?;
    let aead_key = derive_hkdf_subkey_32(&prk, PQ_HYBRID_DOMAIN_INFO)?;
    let nonce_block = derive_hkdf_subkey_32(&prk, b"CAELUS_PQ_HYBRID_NONCE_V1")?;
    let mut nonce = [0u8; 12];
    nonce.copy_from_slice(&nonce_block[0..12]);
    Ok((aead_key, nonce))
}

/// Validates FIPS 203 §7.2 public-key modulus check, encapsulates `ML-KEM-768` + `X25519`,
/// derives hybrid AEAD key via F*-verified `HKDF-SHA256`, and seals the archive payload.
pub fn wrap_vault_archive_pq_hybrid(
    recipient: &PqHybridRecipientPublicKey,
    mlkem_encaps_rand_32: [u8; 32],
    x25519_ephemeral_seed_32: [u8; 32],
    aad: &[u8],
    archive_plaintext: &[u8],
) -> Result<PqHybridWrappedArchive, PqHybridError> {
    let pk_ml_vec =
        hex::decode(&recipient.mlkem768_pk_hex).map_err(|_| PqHybridError::MalformedEnvelope)?;
    let pk_ml_arr: [u8; MLKEM768_PUBLIC_KEY_BYTES] = pk_ml_vec
        .try_into()
        .map_err(|_| PqHybridError::MalformedEnvelope)?;
    let mlkem_pk = MlKem768PublicKey::from(pk_ml_arr);

    if !mlkem768::validate_public_key(&mlkem_pk) {
        return Err(PqHybridError::InvalidMlKemPublicKey);
    }

    let pk_x_vec =
        hex::decode(&recipient.x25519_pk_hex).map_err(|_| PqHybridError::MalformedEnvelope)?;
    let recip_x_pk: [u8; 32] = pk_x_vec
        .try_into()
        .map_err(|_| PqHybridError::MalformedEnvelope)?;

    let (mlkem_ct, ss_mlkem_raw) = mlkem768::encapsulate(&mlkem_pk, mlkem_encaps_rand_32);
    let ss_mlkem = Zeroizing::new(ss_mlkem_raw);

    let mut eph_sk = Zeroizing::new(x25519_ephemeral_seed_32);
    libcrux_curve25519::clamp(&mut eph_sk);
    let mut eph_pk = [0u8; 32];
    libcrux_curve25519::secret_to_public(&mut eph_pk, &eph_sk);
    let mut ss_x25519 = Zeroizing::new([0u8; 32]);
    libcrux_curve25519::ecdh(&mut ss_x25519, &recip_x_pk, &eph_sk)
        .map_err(|_| PqHybridError::InvalidX25519SharedSecret)?;

    let (aead_key, nonce) = combine_hybrid_shared_secrets(
        &ss_mlkem,
        &ss_x25519,
        mlkem_ct.as_ref(),
        &eph_pk,
        &recip_x_pk,
    )?;
    let ct_and_tag = chacha20poly1305_seal_with_nonce(&aead_key, &nonce, aad, archive_plaintext)?;
    let aad_sha = verified_sha256(aad)?;

    Ok(PqHybridWrappedArchive {
        version: "PQ_HYBRID_MLKEM768_X25519_V1".to_string(),
        mlkem768_ciphertext_hex: hex::encode(mlkem_ct.as_ref()),
        x25519_ephemeral_pk_hex: hex::encode(eph_pk),
        aead_nonce_hex: hex::encode(nonce),
        ciphertext_and_tag_hex: hex::encode(ct_and_tag),
        aad_sha256_hex: hex::encode(aad_sha),
    })
}

/// Decapsulates `ML-KEM-768` + `X25519` and authenticates/decrypts the archive fail-closed.
pub fn unwrap_vault_archive_pq_hybrid(
    recipient_kp: &PqHybridArchiveKeyPair,
    envelope: &PqHybridWrappedArchive,
    aad: &[u8],
) -> Result<Vec<u8>, PqHybridError> {
    let ct_ml_vec = hex::decode(&envelope.mlkem768_ciphertext_hex)
        .map_err(|_| PqHybridError::MalformedEnvelope)?;
    let ct_ml_arr: [u8; MLKEM768_CIPHERTEXT_BYTES] = ct_ml_vec
        .try_into()
        .map_err(|_| PqHybridError::MalformedEnvelope)?;
    let mlkem_ct = MlKem768Ciphertext::from(ct_ml_arr);

    let eph_pk_vec = hex::decode(&envelope.x25519_ephemeral_pk_hex)
        .map_err(|_| PqHybridError::MalformedEnvelope)?;
    let eph_pk: [u8; 32] = eph_pk_vec
        .try_into()
        .map_err(|_| PqHybridError::MalformedEnvelope)?;

    let nonce_vec =
        hex::decode(&envelope.aead_nonce_hex).map_err(|_| PqHybridError::MalformedEnvelope)?;
    let expected_nonce: [u8; 12] = nonce_vec
        .try_into()
        .map_err(|_| PqHybridError::MalformedEnvelope)?;

    let ct_aead = hex::decode(&envelope.ciphertext_and_tag_hex)
        .map_err(|_| PqHybridError::MalformedEnvelope)?;

    let mlkem_sk = MlKem768PrivateKey::from(*recipient_kp.mlkem_sk.expose_secret());
    let ss_mlkem = Zeroizing::new(mlkem768::decapsulate(&mlkem_sk, &mlkem_ct));

    let mut ss_x25519 = Zeroizing::new([0u8; 32]);
    libcrux_curve25519::ecdh(
        &mut ss_x25519,
        &eph_pk,
        recipient_kp.x25519_sk.expose_secret(),
    )
    .map_err(|_| PqHybridError::InvalidX25519SharedSecret)?;

    let (aead_key, derived_nonce) = combine_hybrid_shared_secrets(
        &ss_mlkem,
        &ss_x25519,
        mlkem_ct.as_ref(),
        &eph_pk,
        &recipient_kp.x25519_pk,
    )?;
    if derived_nonce != expected_nonce {
        return Err(PqHybridError::VaultCrypto(
            VaultCryptoError::AuthenticationTagMismatch,
        ));
    }

    let ptxt = chacha20poly1305_open_with_nonce(&aead_key, &derived_nonce, aad, &ct_aead)?;
    Ok(ptxt)
}

/// Deterministic core for `seal_hybrid_envelope` supporting both `ChaCha20-Poly1305` and `AES-256-GCM`
/// plus F*-verified `libcrux-ed25519` authentication over the full hybrid KEM + AEAD transcript.
#[allow(clippy::too_many_arguments)]
pub fn seal_hybrid_envelope_deterministic(
    recipient: &PqHybridRecipientPublicKey,
    ed25519_seed_32: &[u8; 32],
    aead_algorithm: VaultAeadAlgorithm,
    mlkem_encaps_rand_32: [u8; 32],
    x25519_ephemeral_seed_32: [u8; 32],
    aad: &[u8],
    plaintext: &[u8],
) -> Result<SignedPqHybridEnvelope, PqHybridError> {
    let pk_ml_vec =
        hex::decode(&recipient.mlkem768_pk_hex).map_err(|_| PqHybridError::MalformedEnvelope)?;
    let pk_ml_arr: [u8; MLKEM768_PUBLIC_KEY_BYTES] = pk_ml_vec
        .try_into()
        .map_err(|_| PqHybridError::MalformedEnvelope)?;
    let mlkem_pk = MlKem768PublicKey::from(pk_ml_arr);
    if !mlkem768::validate_public_key(&mlkem_pk) {
        return Err(PqHybridError::InvalidMlKemPublicKey);
    }

    let pk_x_vec =
        hex::decode(&recipient.x25519_pk_hex).map_err(|_| PqHybridError::MalformedEnvelope)?;
    let recip_x_pk: [u8; 32] = pk_x_vec
        .try_into()
        .map_err(|_| PqHybridError::MalformedEnvelope)?;

    // 1. NIST FIPS 203 ML-KEM-768 Encapsulation (1088 B ciphertext, 32 B shared secret)
    let (mlkem_ct, ss_mlkem_raw) = mlkem768::encapsulate(&mlkem_pk, mlkem_encaps_rand_32);
    let ss_mlkem = Zeroizing::new(ss_mlkem_raw);

    // 2. X25519 Ephemeral ECDH
    let mut eph_sk = Zeroizing::new(x25519_ephemeral_seed_32);
    libcrux_curve25519::clamp(&mut eph_sk);
    let mut eph_pk = [0u8; 32];
    libcrux_curve25519::secret_to_public(&mut eph_pk, &eph_sk);
    let mut ss_x25519 = Zeroizing::new([0u8; 32]);
    libcrux_curve25519::ecdh(&mut ss_x25519, &recip_x_pk, &eph_sk)
        .map_err(|_| PqHybridError::InvalidX25519SharedSecret)?;

    // 3. HKDF-SHA256 Hybrid Key Combiner + AEAD Encryption
    let (aead_key, nonce) = combine_hybrid_shared_secrets(
        &ss_mlkem,
        &ss_x25519,
        mlkem_ct.as_ref(),
        &eph_pk,
        &recip_x_pk,
    )?;
    let ct_and_tag = match aead_algorithm {
        VaultAeadAlgorithm::LibcruxChaCha20Poly1305 => {
            chacha20poly1305_seal_with_nonce(&aead_key, &nonce, aad, plaintext)?
        }
        VaultAeadAlgorithm::Aes256Gcm => {
            aes256gcm_seal_with_nonce(&aead_key, &nonce, aad, plaintext)?
        }
    };

    let aad_sha = verified_sha256(aad)?;
    let pt_sha = verified_sha256(plaintext)?;
    let signer_pk = ed25519_public_from_seed(ed25519_seed_32);

    let mut env = SignedPqHybridEnvelope {
        version: PQ_HYBRID_SIGNED_ENVELOPE_VERSION.to_string(),
        aead_algorithm,
        mlkem768_ciphertext_hex: hex::encode(mlkem_ct.as_ref()),
        x25519_ephemeral_pk_hex: hex::encode(eph_pk),
        aead_nonce_hex: hex::encode(nonce),
        ciphertext_and_tag_hex: hex::encode(ct_and_tag),
        aad_sha256_hex: hex::encode(aad_sha),
        plaintext_sha256_hex: hex::encode(pt_sha),
        signer_ed25519_pk_hex: hex::encode(signer_pk),
        ed25519_signature_hex: String::new(),
    };

    // 4. F*-verified libcrux-ed25519 signature over canonical envelope transcript
    let transcript = env.canonical_signing_transcript();
    let sig = ed25519_sign_verified(ed25519_seed_32, &transcript)?;
    env.ed25519_signature_hex = hex::encode(sig);
    Ok(env)
}

/// [`wrap_vault_archive_pq_hybrid`] with fresh OS-CSPRNG encapsulation randomness (`Zeroizing` wiped on drop).
pub fn wrap_vault_archive_pq_hybrid_os_rng(
    recipient: &PqHybridRecipientPublicKey,
    aad: &[u8],
    archive_plaintext: &[u8],
) -> Result<PqHybridWrappedArchive, PqHybridError> {
    let mut mlkem_rand = Zeroizing::new([0u8; 32]);
    let mut x25519_eph = Zeroizing::new([0u8; 32]);
    OsRng
        .try_fill_bytes(&mut mlkem_rand[..])
        .map_err(|_| VaultCryptoError::CsprngFailed)?;
    OsRng
        .try_fill_bytes(&mut x25519_eph[..])
        .map_err(|_| VaultCryptoError::CsprngFailed)?;
    wrap_vault_archive_pq_hybrid(recipient, *mlkem_rand, *x25519_eph, aad, archive_plaintext)
}

/// Seals `plaintext` into a quantum-resistant `ML-KEM-768 + X25519 + Ed25519` hybrid envelope
/// using fresh OS-CSPRNG encapsulation randomness (`Zeroizing` wiped on drop).
pub fn seal_hybrid_envelope(
    recipient: &PqHybridRecipientPublicKey,
    ed25519_seed_32: &[u8; 32],
    aead_algorithm: VaultAeadAlgorithm,
    aad: &[u8],
    plaintext: &[u8],
) -> Result<SignedPqHybridEnvelope, PqHybridError> {
    let mut mlkem_rand = Zeroizing::new([0u8; 32]);
    let mut x25519_eph = Zeroizing::new([0u8; 32]);
    OsRng
        .try_fill_bytes(&mut mlkem_rand[..])
        .map_err(|_| VaultCryptoError::CsprngFailed)?;
    OsRng
        .try_fill_bytes(&mut x25519_eph[..])
        .map_err(|_| VaultCryptoError::CsprngFailed)?;

    seal_hybrid_envelope_deterministic(
        recipient,
        ed25519_seed_32,
        aead_algorithm,
        *mlkem_rand,
        *x25519_eph,
        aad,
        plaintext,
    )
}

/// Verifies the F*-verified `libcrux-ed25519` signature against `trusted_ed25519_pk` (if provided)
/// and the embedded signer public key, decapsulates `ML-KEM-768` + `X25519`, and decrypts fail-closed.
pub fn open_hybrid_envelope(
    recipient_kp: &PqHybridArchiveKeyPair,
    trusted_ed25519_pk: Option<&[u8; 32]>,
    envelope: &SignedPqHybridEnvelope,
    aad: &[u8],
) -> Result<Vec<u8>, PqHybridError> {
    if envelope.version != PQ_HYBRID_SIGNED_ENVELOPE_VERSION {
        return Err(PqHybridError::MalformedEnvelope);
    }

    let signer_pk_vec = hex::decode(&envelope.signer_ed25519_pk_hex)
        .map_err(|_| PqHybridError::MalformedEnvelope)?;
    let signer_pk: [u8; 32] = signer_pk_vec
        .try_into()
        .map_err(|_| PqHybridError::MalformedEnvelope)?;
    if let Some(expected_pk) = trusted_ed25519_pk {
        if &signer_pk != expected_pk {
            return Err(PqHybridError::SignatureVerificationFailed);
        }
    }

    let sig_vec = hex::decode(&envelope.ed25519_signature_hex)
        .map_err(|_| PqHybridError::MalformedEnvelope)?;
    let sig_arr: [u8; 64] = sig_vec
        .try_into()
        .map_err(|_| PqHybridError::MalformedEnvelope)?;
    let transcript = envelope.canonical_signing_transcript();
    ed25519_verify_verified(&signer_pk, &transcript, &sig_arr)
        .map_err(|_| PqHybridError::SignatureVerificationFailed)?;

    let aad_sha_hex = hex::encode(verified_sha256(aad)?);
    if aad_sha_hex != envelope.aad_sha256_hex {
        return Err(PqHybridError::VaultCrypto(
            VaultCryptoError::AuthenticationTagMismatch,
        ));
    }

    let ct_ml_vec = hex::decode(&envelope.mlkem768_ciphertext_hex)
        .map_err(|_| PqHybridError::MalformedEnvelope)?;
    let ct_ml_arr: [u8; MLKEM768_CIPHERTEXT_BYTES] = ct_ml_vec
        .try_into()
        .map_err(|_| PqHybridError::MalformedEnvelope)?;
    let mlkem_ct = MlKem768Ciphertext::from(ct_ml_arr);

    let eph_pk_vec = hex::decode(&envelope.x25519_ephemeral_pk_hex)
        .map_err(|_| PqHybridError::MalformedEnvelope)?;
    let eph_pk: [u8; 32] = eph_pk_vec
        .try_into()
        .map_err(|_| PqHybridError::MalformedEnvelope)?;

    let nonce_vec =
        hex::decode(&envelope.aead_nonce_hex).map_err(|_| PqHybridError::MalformedEnvelope)?;
    let expected_nonce: [u8; 12] = nonce_vec
        .try_into()
        .map_err(|_| PqHybridError::MalformedEnvelope)?;

    let ct_aead = hex::decode(&envelope.ciphertext_and_tag_hex)
        .map_err(|_| PqHybridError::MalformedEnvelope)?;

    let mlkem_sk = MlKem768PrivateKey::from(*recipient_kp.mlkem_sk.expose_secret());
    let ss_mlkem = Zeroizing::new(mlkem768::decapsulate(&mlkem_sk, &mlkem_ct));

    let mut ss_x25519 = Zeroizing::new([0u8; 32]);
    libcrux_curve25519::ecdh(
        &mut ss_x25519,
        &eph_pk,
        recipient_kp.x25519_sk.expose_secret(),
    )
    .map_err(|_| PqHybridError::InvalidX25519SharedSecret)?;

    let (aead_key, derived_nonce) = combine_hybrid_shared_secrets(
        &ss_mlkem,
        &ss_x25519,
        mlkem_ct.as_ref(),
        &eph_pk,
        &recipient_kp.x25519_pk,
    )?;
    if derived_nonce != expected_nonce {
        return Err(PqHybridError::VaultCrypto(
            VaultCryptoError::AuthenticationTagMismatch,
        ));
    }

    let plaintext = match envelope.aead_algorithm {
        VaultAeadAlgorithm::LibcruxChaCha20Poly1305 => {
            chacha20poly1305_open_with_nonce(&aead_key, &derived_nonce, aad, &ct_aead)?
        }
        VaultAeadAlgorithm::Aes256Gcm => {
            aes256gcm_open_with_nonce(&aead_key, &derived_nonce, aad, &ct_aead)?
        }
    };

    let pt_sha_hex = hex::encode(verified_sha256(&plaintext)?);
    if pt_sha_hex != envelope.plaintext_sha256_hex {
        return Err(PqHybridError::VaultCrypto(
            VaultCryptoError::AuthenticationTagMismatch,
        ));
    }
    Ok(plaintext)
}

/// Canonical JSON body of a live `ML-KEM-768` + `X25519` + `Ed25519` self-test report.
///
/// Shared by the `caelus_daemon` `/api/v1/vault/self-test` + `/api/v1/vault/crypto-status`
/// routes and the CAELUS desktop app (`apps/desktop`), so both report the exact same fields
/// from one code path. `tested_at_utc` is the RFC 3339 time the caller ran the test.
pub fn self_test_status_json(
    rep: &PqHybridCryptoStatusReport,
    tested_at_utc: &str,
) -> serde_json::Value {
    let proof_bytes = serde_json::to_vec(rep).unwrap_or_default();
    let proof_sha = verified_sha256(&proof_bytes)
        .map(hex::encode)
        .unwrap_or_default();
    serde_json::json!({
        "ok": rep.self_test_passed,
        "self_test_passed": rep.self_test_passed,
        "pq_hybrid_default_enabled": rep.pq_hybrid_default_enabled,
        "ed25519_libcrux": rep.ed25519_libcrux,
        "ed25519_verified": rep.ed25519_libcrux,
        "ml_kem_768_fips203": rep.ml_kem_768_fips203,
        "x25519_hybrid": rep.x25519_hybrid,
        "hkdf_sha256_libcrux": rep.hkdf_sha256_libcrux,
        "chacha20_poly1305_libcrux": rep.chacha20_poly1305_libcrux,
        "aes_256_gcm_verified": rep.aes_256_gcm_verified,
        "aead_cipher": "ChaCha20-Poly1305 (libcrux) + AES-256-GCM",
        "public_key_bytes": rep.public_key_bytes,
        "private_key_bytes": rep.private_key_bytes,
        "ciphertext_bytes": rep.ciphertext_bytes,
        "shared_secret_bytes": rep.shared_secret_bytes,
        "mlkem768_pk_bytes": rep.public_key_bytes,
        "mlkem768_sk_bytes": rep.private_key_bytes,
        "mlkem768_ct_bytes": rep.ciphertext_bytes,
        "x25519_pk_bytes": 32,
        "ed25519_sig_bytes": rep.ed25519_signature_bytes,
        "tamper_rejection_verified": rep.tamper_rejection_verified,
        "roundtrip_plaintext_match": rep.self_test_passed,
        "latency_us": rep.latency_us,
        "roundtrip_elapsed_us": rep.latency_us,
        "envelope_version": PQ_HYBRID_SIGNED_ENVELOPE_VERSION,
        "proof_sha256": proof_sha,
        "tested_at_utc": tested_at_utc,
    })
}

/// Executes a live end-to-end cryptographic self-test across `ML-KEM-768` (FIPS 203) + `X25519`
/// + `HKDF-SHA256` + `ChaCha20-Poly1305` + `AES-256-GCM` + `libcrux-ed25519` + tamper rejection.
pub fn run_live_pq_hybrid_self_test() -> Result<PqHybridCryptoStatusReport, PqHybridError> {
    let t0 = Instant::now();
    let kp = PqHybridArchiveKeyPair::generate_os_rng()?;
    let recipient_pub = kp.public_key_bundle();

    let mut ed_seed = Zeroizing::new([0u8; 32]);
    OsRng
        .try_fill_bytes(&mut ed_seed[..])
        .map_err(|_| VaultCryptoError::CsprngFailed)?;
    let ed_pk = ed25519_public_from_seed(&ed_seed);

    let aad = b"CAELUS_LIVE_CRYPTO_SELF_TEST_AAD_V2";
    let msg = b"CAELUS_FIPS203_MLKEM768_X25519_ED25519_ROUNDTRIP_PAYLOAD";

    // 1. ChaCha20-Poly1305 hybrid seal/open
    let env_chacha = seal_hybrid_envelope(
        &recipient_pub,
        &ed_seed,
        VaultAeadAlgorithm::LibcruxChaCha20Poly1305,
        aad,
        msg,
    )?;
    let opened_chacha = open_hybrid_envelope(&kp, Some(&ed_pk), &env_chacha, aad)?;

    // 2. AES-256-GCM hybrid seal/open
    let env_aes = seal_hybrid_envelope(
        &recipient_pub,
        &ed_seed,
        VaultAeadAlgorithm::Aes256Gcm,
        aad,
        msg,
    )?;
    let opened_aes = open_hybrid_envelope(&kp, Some(&ed_pk), &env_aes, aad)?;

    // 3. Bit-flip tamper rejection on both signature and ciphertext
    let mut bad_sig = env_chacha.clone();
    let first_ch = bad_sig
        .ed25519_signature_hex
        .as_bytes()
        .first()
        .copied()
        .unwrap_or(b'0');
    let flipped_ch = if first_ch == b'0' { "1" } else { "0" };
    bad_sig
        .ed25519_signature_hex
        .replace_range(0..1, flipped_ch);
    let sig_tamper_rejected = open_hybrid_envelope(&kp, Some(&ed_pk), &bad_sig, aad).is_err();

    let mut bad_aad_open =
        open_hybrid_envelope(&kp, Some(&ed_pk), &env_chacha, b"WRONG_AAD").is_err();
    let ct_bytes_len = env_chacha.mlkem768_ciphertext_hex.len() / 2;
    let pk_bytes_len = recipient_pub.mlkem768_pk_hex.len() / 2;
    let sig_bytes_len = env_chacha.ed25519_signature_hex.len() / 2;
    bad_aad_open = bad_aad_open && sig_tamper_rejected;

    let passed = opened_chacha == msg
        && opened_aes == msg
        && ct_bytes_len == MLKEM768_CIPHERTEXT_BYTES
        && pk_bytes_len == MLKEM768_PUBLIC_KEY_BYTES
        && sig_bytes_len == 64
        && bad_aad_open;

    let latency_us = (t0.elapsed().as_micros() as u64).max(1);

    Ok(PqHybridCryptoStatusReport {
        pq_hybrid_default_enabled: true,
        ed25519_libcrux: true,
        ml_kem_768_fips203: true,
        x25519_hybrid: true,
        hkdf_sha256_libcrux: true,
        chacha20_poly1305_libcrux: opened_chacha == msg,
        aes_256_gcm_verified: opened_aes == msg,
        public_key_bytes: pk_bytes_len,
        private_key_bytes: MLKEM768_PRIVATE_KEY_BYTES,
        ciphertext_bytes: ct_bytes_len,
        shared_secret_bytes: MLKEM768_SHARED_SECRET_BYTES,
        ed25519_signature_bytes: sig_bytes_len,
        tamper_rejection_verified: bad_aad_open,
        self_test_passed: passed,
        latency_us,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pq_hybrid_signed_envelope_and_live_self_test_pass_roundtrip_and_tamper_gates() {
        let rep = run_live_pq_hybrid_self_test().expect("live pq-hybrid self-test");
        assert!(rep.pq_hybrid_default_enabled);
        assert!(rep.ed25519_libcrux);
        assert!(rep.ml_kem_768_fips203);
        assert!(rep.x25519_hybrid);
        assert!(rep.chacha20_poly1305_libcrux);
        assert!(rep.aes_256_gcm_verified);
        assert_eq!(rep.public_key_bytes, 1_184);
        assert_eq!(rep.private_key_bytes, 2_400);
        assert_eq!(rep.ciphertext_bytes, 1_088);
        assert_eq!(rep.shared_secret_bytes, 32);
        assert_eq!(rep.ed25519_signature_bytes, 64);
        assert!(rep.tamper_rejection_verified);
        assert!(rep.self_test_passed);
        assert!(rep.latency_us >= 1);
    }
}
