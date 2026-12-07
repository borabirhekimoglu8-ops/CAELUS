//! Hardened `USER_VAULT`: F*-Verified `libcrux` / `HACL*` Cryptography + BLAKE3/BLAKE2b Merkle-DAG
//! (`00_MASTER_PROMPT_CARBON_FORMAL_RD.md` Workstream 2 & `DST F3`).
//!
//! Backed by `caelus_vault::LibcruxVerifiedVault`:
//! - **KDF:** Argon2id (`RFC 9106`) + F*-verified `HKDF-SHA256` (`libcrux_hkdf`) domain separation
//! - **AEAD:** AES-256-GCM (hardware AES-NI + constant-time fallback) / F*-verified `ChaCha20-Poly1305`
//! - **Signatures:** F*-verified constant-time `Ed25519` (`libcrux_ed25519`)
//! - **Digests:** F*-verified `SHA-256` (`libcrux_sha2`), `BLAKE2b-256` (`libcrux_blake2`), & `BLAKE3`
//! - **Key Hygiene:** All secret keys strictly wrapped in `SecretBox` / `Zeroizing<[u8; 32]>`

use caelus_core::diagnostics::{CaelusDiagnostic, DiagnosticEvent, ProvenanceEnvelope, Severity};
use caelus_vault::{
    ed25519_verify_verified, generate_random_nonce_96, verified_blake2b_256, verified_sha256,
    LibcruxVerifiedVault, VaultAeadAlgorithm,
};
use serde::{Deserialize, Serialize};

pub const DAG_GENESIS_BLAKE3: &str =
    "0000000000000000000000000000000000000000000000000000000000000000";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultMerkleDagNode {
    pub record_id: String,
    pub seq: u64,
    pub parent_blake3_hashes: Vec<String>,
    pub nonce_hex: String,
    pub ciphertext_hex: String,
    pub plaintext_sha256: String,
    pub provenance: ProvenanceEnvelope,
    pub signer_pubkey_hex: String,
    pub ed25519_signature_hex: String,
    pub node_blake3: String,
}

impl VaultMerkleDagNode {
    #[must_use]
    pub fn compute_canonical_blake3(&self) -> String {
        let mut preimage = Vec::with_capacity(256);
        preimage.extend_from_slice(b"CAELUS_CARBON_VAULT_DAG_V2_HACL|");
        preimage.extend_from_slice(self.record_id.as_bytes());
        preimage.extend_from_slice(b"|");
        preimage.extend_from_slice(&self.seq.to_le_bytes());
        for p in &self.parent_blake3_hashes {
            preimage.extend_from_slice(b"|parent:");
            preimage.extend_from_slice(p.as_bytes());
        }
        preimage.extend_from_slice(b"|nonce:");
        preimage.extend_from_slice(self.nonce_hex.as_bytes());
        preimage.extend_from_slice(b"|ct:");
        preimage.extend_from_slice(self.ciphertext_hex.as_bytes());
        preimage.extend_from_slice(b"|pt_sha256:");
        preimage.extend_from_slice(self.plaintext_sha256.as_bytes());
        preimage.extend_from_slice(b"|prov_sha256:");
        preimage.extend_from_slice(self.provenance.sha256.as_bytes());
        preimage.extend_from_slice(b"|pub:");
        preimage.extend_from_slice(self.signer_pubkey_hex.as_bytes());

        // Dual F*-verified BLAKE2b-256 + BLAKE3 domain-chained digest
        let b2 = verified_blake2b_256(&preimage).unwrap_or([0u8; 32]);
        let mut hasher = blake3::Hasher::new();
        hasher.update(&preimage);
        hasher.update(b"|blake2b:");
        hasher.update(&b2);
        hasher.finalize().to_hex().to_string()
    }
}

/// Tamper-evident cryptographic local vault backed by `caelus_vault::LibcruxVerifiedVault`
/// and a pinned trusted Ed25519 keyring (rejects self-asserted untrusted `signer_pubkey_hex`).
pub struct HardenedCryptoVaultDag {
    inner: LibcruxVerifiedVault,
    trusted_keyrings: Vec<[u8; 32]>,
    nodes: Vec<VaultMerkleDagNode>,
}

impl Clone for HardenedCryptoVaultDag {
    fn clone(&self) -> Self {
        Self {
            inner: self.inner.clone_for_dst(),
            trusted_keyrings: self.trusted_keyrings.clone(),
            nodes: self.nodes.clone(),
        }
    }
}

impl HardenedCryptoVaultDag {
    /// Clones pre-derived Argon2id + HKDF subkeys with an empty DAG log (for fast DST iterations).
    #[must_use]
    pub fn from_template_for_dst(template: &Self) -> Self {
        Self {
            inner: template.inner.clone_for_dst(),
            trusted_keyrings: template.trusted_keyrings.clone(),
            nodes: Vec::new(),
        }
    }

    /// Derives domain-separated AEAD & Ed25519 keys via OWASP **Argon2id** + F*-verified **HKDF-SHA256**,
    /// pinning the vault's public key as the sole initial trusted Ed25519 signer.
    pub fn new_argon2id(
        passphrase: &[u8],
        salt_16: &[u8; 16],
        ed25519_seed_32: &[u8; 32],
    ) -> Result<Self, &'static str> {
        let inner = LibcruxVerifiedVault::from_passphrase_argon2id(
            passphrase,
            salt_16,
            Some(ed25519_seed_32),
            VaultAeadAlgorithm::LibcruxChaCha20Poly1305,
        )
        .map_err(|_| "LIBCRUX_ARGON2ID_VAULT_INIT_FAILED")?;
        let primary_pubkey = *inner.public_key_bytes();

        Ok(Self {
            inner,
            trusted_keyrings: vec![primary_pubkey],
            nodes: Vec::new(),
        })
    }

    /// Registers an additional trusted Ed25519 public key (e.g. rotated peer pier key) into the keyring.
    pub fn register_trusted_public_key(&mut self, pubkey: [u8; 32]) {
        if !self.trusted_keyrings.contains(&pubkey) {
            self.trusted_keyrings.push(pubkey);
        }
    }

    /// Returns the pinned trusted Ed25519 public keys allowed to sign Merkle-DAG nodes.
    #[must_use]
    pub fn trusted_public_keys(&self) -> &[[u8; 32]] {
        &self.trusted_keyrings
    }

    #[must_use]
    pub fn len(&self) -> usize {
        self.nodes.len()
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.nodes.is_empty()
    }

    #[must_use]
    pub fn head_blake3(&self) -> String {
        self.nodes
            .last()
            .map(|n| n.node_blake3.clone())
            .unwrap_or_else(|| DAG_GENESIS_BLAKE3.to_string())
    }

    #[must_use]
    pub fn nodes(&self) -> &[VaultMerkleDagNode] {
        &self.nodes
    }

    /// Exposes mutable slice ONLY for fault-injection testing (`DST F3` bit-flip simulation).
    pub fn nodes_mut_for_fault_injection(&mut self) -> &mut [VaultMerkleDagNode] {
        &mut self.nodes
    }

    /// Encrypts `plaintext` via F*-verified `libcrux` AEAD with a fresh 96-bit OS CSPRNG nonce,
    /// computes F*-verified SHA-256 & BLAKE2b/BLAKE3 Merkle-DAG link, signs with F*-verified
    /// `libcrux_ed25519`, and seals [`ProvenanceEnvelope`].
    pub fn append_signed_record(
        &mut self,
        record_id: impl Into<String>,
        source_uri: impl Into<String>,
        observed_at_iso: impl Into<String>,
        plaintext: &[u8],
    ) -> Result<VaultMerkleDagNode, &'static str> {
        let nonce_bytes = generate_random_nonce_96().map_err(|_| "VAULT_CSPRNG_NONCE_FAILED")?;
        self.append_signed_record_with_nonce(
            record_id,
            source_uri,
            observed_at_iso,
            plaintext,
            &nonce_bytes,
        )
    }

    /// Appends a signed record with an explicit 96-bit random nonce (used internally and by seeded DST replay).
    pub fn append_signed_record_with_nonce(
        &mut self,
        record_id: impl Into<String>,
        source_uri: impl Into<String>,
        observed_at_iso: impl Into<String>,
        plaintext: &[u8],
        nonce_bytes: &[u8; 12],
    ) -> Result<VaultMerkleDagNode, &'static str> {
        let record_id_s = record_id.into();
        let observed_iso_s = observed_at_iso.into();
        let seq = self.nodes.len() as u64;
        let parent = self.head_blake3();

        let aad = format!("{record_id_s}|{seq}|{parent}");
        let ciphertext = self
            .inner
            .seal_with_explicit_nonce(nonce_bytes, aad.as_bytes(), plaintext)
            .map_err(|_| "VAULT_LIBCRUX_AEAD_ENCRYPT_FAILED")?;

        let pt_sha256_bytes =
            verified_sha256(plaintext).map_err(|_| "VAULT_LIBCRUX_SHA256_FAILED")?;
        let pt_sha256 = hex::encode(pt_sha256_bytes);
        let provenance = ProvenanceEnvelope {
            source_uri: source_uri.into(),
            observed_at_iso: observed_iso_s,
            sha256: pt_sha256.clone(),
            formula_chain: vec![
                "argon2id_kdf".to_string(),
                "libcrux_hkdf_sha256".to_string(),
                "libcrux_chacha20poly1305_seal".to_string(),
                "libcrux_blake2b_blake3_merkle_dag".to_string(),
                "libcrux_ed25519_sign".to_string(),
            ],
        };

        let mut node = VaultMerkleDagNode {
            record_id: record_id_s,
            seq,
            parent_blake3_hashes: vec![parent],
            nonce_hex: hex::encode(nonce_bytes),
            ciphertext_hex: hex::encode(ciphertext),
            plaintext_sha256: pt_sha256,
            provenance,
            signer_pubkey_hex: hex::encode(self.inner.public_key_bytes()),
            ed25519_signature_hex: String::new(),
            node_blake3: String::new(),
        };
        node.node_blake3 = node.compute_canonical_blake3();
        let sig = self
            .inner
            .sign_bytes(node.node_blake3.as_bytes())
            .map_err(|_| "VAULT_LIBCRUX_ED25519_SIGN_FAILED")?;
        node.ed25519_signature_hex = hex::encode(sig);

        self.nodes.push(node.clone());
        Ok(node)
    }

    /// Verifies the entire BLAKE2b/BLAKE3 Merkle-DAG, F*-verified Ed25519 signatures, and AEAD tags.
    /// On ANY bit-flip or tamper (`DST F3`), halts immediately with `diag-vault-hash-tamper-detected`.
    #[allow(clippy::result_large_err)]
    pub fn verify_all_and_decrypt(&self) -> Result<Vec<(String, Vec<u8>)>, DiagnosticEvent> {
        let mut expected_parent = DAG_GENESIS_BLAKE3.to_string();
        let mut out = Vec::with_capacity(self.nodes.len());

        for node in &self.nodes {
            let make_tamper_halt = |expected: String, actual: String| DiagnosticEvent {
                severity: Severity::FailClosedHalt,
                diagnostic: CaelusDiagnostic::VaultHashTamperDetected {
                    record_id: node.record_id.clone(),
                    expected_sha256: expected,
                    actual_sha256: actual,
                },
                provenance: node.provenance.clone(),
            };

            let actual_parent = node
                .parent_blake3_hashes
                .first()
                .cloned()
                .unwrap_or_default();
            if actual_parent != expected_parent {
                return Err(make_tamper_halt(expected_parent, actual_parent));
            }

            let recomputed_blake3 = node.compute_canonical_blake3();
            if recomputed_blake3 != node.node_blake3 {
                return Err(make_tamper_halt(
                    node.node_blake3.clone(),
                    recomputed_blake3,
                ));
            }

            let Ok(pub_bytes) = hex::decode(&node.signer_pubkey_hex) else {
                return Err(make_tamper_halt(
                    node.node_blake3.clone(),
                    "INVALID_PUBKEY_HEX".to_string(),
                ));
            };
            let Ok(pub_arr): Result<[u8; 32], _> = pub_bytes.try_into() else {
                return Err(make_tamper_halt(
                    node.node_blake3.clone(),
                    "INVALID_PUBKEY_LEN".to_string(),
                ));
            };
            let Some(trusted_pk) = self.trusted_keyrings.iter().find(|k| *k == &pub_arr) else {
                return Err(make_tamper_halt(
                    hex::encode(self.inner.public_key_bytes()),
                    format!("UNTRUSTED_SIGNER_PUBKEY:{}", node.signer_pubkey_hex),
                ));
            };
            let Ok(sig_bytes) = hex::decode(&node.ed25519_signature_hex) else {
                return Err(make_tamper_halt(
                    node.node_blake3.clone(),
                    "INVALID_SIG_HEX".to_string(),
                ));
            };
            let Ok(sig_arr): Result<[u8; 64], _> = sig_bytes.try_into() else {
                return Err(make_tamper_halt(
                    node.node_blake3.clone(),
                    "INVALID_SIG_LEN".to_string(),
                ));
            };
            if ed25519_verify_verified(trusted_pk, node.node_blake3.as_bytes(), &sig_arr).is_err() {
                return Err(make_tamper_halt(
                    node.ed25519_signature_hex.clone(),
                    "LIBCRUX_ED25519_VERIFY_FAILED".to_string(),
                ));
            }

            let Ok(nonce_vec) = hex::decode(&node.nonce_hex) else {
                return Err(make_tamper_halt(
                    node.plaintext_sha256.clone(),
                    "INVALID_NONCE_HEX".to_string(),
                ));
            };
            let Ok(nonce_arr): Result<[u8; 12], _> = nonce_vec.try_into() else {
                return Err(make_tamper_halt(
                    node.plaintext_sha256.clone(),
                    "INVALID_NONCE_LEN".to_string(),
                ));
            };
            let Ok(ct_vec) = hex::decode(&node.ciphertext_hex) else {
                return Err(make_tamper_halt(
                    node.plaintext_sha256.clone(),
                    "INVALID_CT_HEX".to_string(),
                ));
            };
            let aad = format!("{}|{}|{}", node.record_id, node.seq, expected_parent);
            let Ok(plaintext) =
                self.inner
                    .open_with_explicit_nonce(&nonce_arr, aad.as_bytes(), &ct_vec)
            else {
                return Err(make_tamper_halt(
                    node.plaintext_sha256.clone(),
                    "LIBCRUX_AEAD_TAG_MISMATCH".to_string(),
                ));
            };

            let Ok(actual_pt_sha_bytes) = verified_sha256(&plaintext) else {
                return Err(make_tamper_halt(
                    node.plaintext_sha256.clone(),
                    "SHA256_OVERFLOW".to_string(),
                ));
            };
            let actual_pt_sha = hex::encode(actual_pt_sha_bytes);
            if actual_pt_sha != node.plaintext_sha256 {
                return Err(make_tamper_halt(
                    node.plaintext_sha256.clone(),
                    actual_pt_sha,
                ));
            }

            expected_parent = node.node_blake3.clone();
            out.push((node.record_id.clone(), plaintext));
        }

        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn argon2id_libcrux_ed25519_blake3_vault_detects_bitflip_with_typed_halt(
    ) -> Result<(), &'static str> {
        let mut vault = HardenedCryptoVaultDag::new_argon2id(
            b"carbon-airgap-vault-passphrase",
            b"CAELUS_SALT_2026",
            &[0x42u8; 32],
        )?;
        let _ = vault.append_signed_record(
            "M38:CTR-001",
            "USER_VAULT://inbox/contracts/ctr001.json",
            "2026-12-02T12:00:00Z",
            br#"{"contractId":"CTR-001"}"#,
        )?;
        let _ = vault.append_signed_record(
            "M45:VOY-001",
            "USER_VAULT://inbox/voyages/voy001.csv",
            "2026-12-02T12:05:00Z",
            b"VOY-001,SCN-1,9552070",
        )?;

        let ok = vault
            .verify_all_and_decrypt()
            .map_err(|_| "unexpected tamper")?;
        assert_eq!(ok.len(), 2);

        let orig_first = vault.nodes()[1].ciphertext_hex.as_bytes()[0];
        let flipped = if orig_first == b'0' { '1' } else { '0' };
        vault.nodes_mut_for_fault_injection()[1]
            .ciphertext_hex
            .replace_range(0..1, &flipped.to_string());

        let err = vault
            .verify_all_and_decrypt()
            .err()
            .ok_or("expected tamper halt")?;
        assert_eq!(err.severity, Severity::FailClosedHalt);
        assert_eq!(err.diagnostic.i18n_key(), "diag-vault-hash-tamper-detected");
        Ok(())
    }

    #[test]
    fn restart_never_reuses_aead_nonce_and_rejects_untrusted_rogue_ed25519_signer(
    ) -> Result<(), &'static str> {
        let mut vault_boot1 = HardenedCryptoVaultDag::new_argon2id(
            b"carbon-restart-nonce-safety",
            b"CAELUS_SALT_9911",
            &[0x33u8; 32],
        )?;
        let mut vault_boot2 = HardenedCryptoVaultDag::from_template_for_dst(&vault_boot1);

        let n1 = vault_boot1.append_signed_record(
            "M38:CTR-RESTART",
            "USER_VAULT://inbox/contracts/r1.json",
            "2026-12-07T12:00:00Z",
            b"secret-payload-a",
        )?;
        let n2 = vault_boot2.append_signed_record(
            "M38:CTR-RESTART",
            "USER_VAULT://inbox/contracts/r1.json",
            "2026-12-07T12:00:00Z",
            b"secret-payload-b",
        )?;
        assert_ne!(
            n1.nonce_hex, n2.nonce_hex,
            "OS CSPRNG nonces MUST NOT repeat across vault restarts at seq=0"
        );
        assert_eq!(vault_boot1.trusted_public_keys().len(), 1);

        // Rogue attacker replaces signer_pubkey_hex, recomputes node_blake3, and signs with rogue key
        let rogue_seed = [0x99u8; 32];
        let rogue_pk = caelus_vault::ed25519_public_from_seed(&rogue_seed);
        {
            let slot = &mut vault_boot1.nodes_mut_for_fault_injection()[0];
            slot.signer_pubkey_hex = hex::encode(rogue_pk);
            slot.node_blake3 = slot.compute_canonical_blake3();
            let rogue_sig =
                caelus_vault::ed25519_sign_verified(&rogue_seed, slot.node_blake3.as_bytes())
                    .map_err(|_| "rogue sign failed")?;
            slot.ed25519_signature_hex = hex::encode(rogue_sig);
        }

        let err = vault_boot1
            .verify_all_and_decrypt()
            .err()
            .ok_or("untrusted rogue signer MUST be rejected by trusted keyring")?;
        assert_eq!(err.severity, Severity::FailClosedHalt);
        Ok(())
    }
}
