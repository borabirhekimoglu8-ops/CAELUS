//! Post-Quantum Hybrid Archival KEM (`NIST FIPS 203 ML-KEM-768` + `X25519`)
//! (`00_MASTER_PROMPT_CARBON_FORMAL_RD.md` Workstream 2 §2, `feature = "pq-hybrid"`).
//!
//! Protects long-term encrypted maritime `USER_VAULT` archives against "harvest now, decrypt later"
//! quantum adversaries using Cryspen `libcrux-ml-kem` (formally verified in F*/hax) combined
//! with `libcrux-curve25519` (`X25519`) via F*-verified `HKDF-SHA256` key combiner and
//! `ChaCha20-Poly1305` authenticated payload wrapping.

use crate::{
    chacha20poly1305_open_with_nonce, chacha20poly1305_seal_with_nonce, derive_hkdf_subkey_32,
    verified_hkdf_sha256_extract, verified_sha256, VaultCryptoError,
};
use libcrux_ml_kem::mlkem768::{self, MlKem768Ciphertext, MlKem768PrivateKey, MlKem768PublicKey};
use secrecy::{ExposeSecret, SecretBox};
use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

pub const MLKEM768_PUBLIC_KEY_BYTES: usize = 1_184;
pub const MLKEM768_PRIVATE_KEY_BYTES: usize = 2_400;
pub const MLKEM768_CIPHERTEXT_BYTES: usize = 1_088;
pub const PQ_HYBRID_DOMAIN_INFO: &[u8] = b"CAELUS_PQ_HYBRID_MLKEM768_X25519_ARCHIVE_V1";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PqHybridError {
    InvalidMlKemPublicKey,
    InvalidX25519SharedSecret,
    MalformedEnvelope,
    VaultCrypto(VaultCryptoError),
}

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

    #[must_use]
    pub fn public_key_bundle(&self) -> PqHybridRecipientPublicKey {
        PqHybridRecipientPublicKey {
            mlkem768_pk_hex: hex::encode(self.mlkem_pk.as_slice()),
            x25519_pk_hex: hex::encode(self.x25519_pk),
        }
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
    // Zeroized IKM concatenating PQ shared secret + classical X25519 shared secret + transcript bindings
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

    // FIPS 203 §7.2 mandatory encapsulation key check (rejects unreduced ring coefficients >= 3329)
    if !mlkem768::validate_public_key(&mlkem_pk) {
        return Err(PqHybridError::InvalidMlKemPublicKey);
    }

    let pk_x_vec =
        hex::decode(&recipient.x25519_pk_hex).map_err(|_| PqHybridError::MalformedEnvelope)?;
    let recip_x_pk: [u8; 32] = pk_x_vec
        .try_into()
        .map_err(|_| PqHybridError::MalformedEnvelope)?;

    // 1. ML-KEM-768 Encapsulation
    let (mlkem_ct, ss_mlkem_raw) = mlkem768::encapsulate(&mlkem_pk, mlkem_encaps_rand_32);
    let ss_mlkem = Zeroizing::new(ss_mlkem_raw);

    // 2. X25519 Ephemeral ECDH (rejects low-order / all-zero shared secret!)
    let mut eph_sk = Zeroizing::new(x25519_ephemeral_seed_32);
    libcrux_curve25519::clamp(&mut eph_sk);
    let mut eph_pk = [0u8; 32];
    libcrux_curve25519::secret_to_public(&mut eph_pk, &eph_sk);
    let mut ss_x25519 = Zeroizing::new([0u8; 32]);
    libcrux_curve25519::ecdh(&mut ss_x25519, &recip_x_pk, &eph_sk)
        .map_err(|_| PqHybridError::InvalidX25519SharedSecret)?;

    // 3. Hybrid KDF + ChaCha20-Poly1305 AEAD Seal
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
