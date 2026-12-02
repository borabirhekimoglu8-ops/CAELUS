//! Hardened `USER_VAULT`: Argon2id KDF + AES-256-GCM + Ed25519 Signatures + BLAKE3 Merkle-DAG
//! (`00_MASTER_PROMPT_CARBON.md` §4 & `03_VERIFICATION_AND_DST_SPEC.md` §3 F3).
//!
//! Any bit-flip in a DAG node hash, parent link, Ed25519 signature, or AES-256-GCM ciphertext
//! immediately halts fail-closed with [`CaelusDiagnostic::VaultHashTamperDetected`]
//! (`diag-vault-hash-tamper-detected`).

use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use argon2::{Algorithm, Argon2, Params, Version};
use caelus_core::diagnostics::{CaelusDiagnostic, DiagnosticEvent, ProvenanceEnvelope, Severity};
use ed25519_dalek::{Signature, Signer, SigningKey, Verifier, VerifyingKey};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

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
        let mut hasher = blake3::Hasher::new();
        hasher.update(b"CAELUS_CARBON_VAULT_DAG_V1|");
        hasher.update(self.record_id.as_bytes());
        hasher.update(b"|");
        hasher.update(&self.seq.to_le_bytes());
        for p in &self.parent_blake3_hashes {
            hasher.update(b"|parent:");
            hasher.update(p.as_bytes());
        }
        hasher.update(b"|nonce:");
        hasher.update(self.nonce_hex.as_bytes());
        hasher.update(b"|ct:");
        hasher.update(self.ciphertext_hex.as_bytes());
        hasher.update(b"|pt_sha256:");
        hasher.update(self.plaintext_sha256.as_bytes());
        hasher.update(b"|prov_sha256:");
        hasher.update(self.provenance.sha256.as_bytes());
        hasher.update(b"|pub:");
        hasher.update(self.signer_pubkey_hex.as_bytes());
        hasher.finalize().to_hex().to_string()
    }
}

/// Tamper-evident cryptographic local vault backed by Argon2id + AES-256-GCM + Ed25519 + BLAKE3 Merkle-DAG.
#[derive(Clone)]
pub struct HardenedCryptoVaultDag {
    cipher: Aes256Gcm,
    signing_key: SigningKey,
    verifying_key: VerifyingKey,
    nodes: Vec<VaultMerkleDagNode>,
}

impl HardenedCryptoVaultDag {
    /// Clones the pre-derived Argon2id cipher and Ed25519 keypair with an empty DAG log (for fast DST iterations).
    #[must_use]
    pub fn from_template_for_dst(template: &Self) -> Self {
        Self {
            cipher: template.cipher.clone(),
            signing_key: template.signing_key.clone(),
            verifying_key: template.verifying_key,
            nodes: Vec::new(),
        }
    }
    /// Derives a 256-bit AES-GCM key via **Argon2id** (`m=19456 KiB` or custom deterministic params)
    /// and derives a deterministic device Ed25519 signing keypair.
    pub fn new_argon2id(
        passphrase: &[u8],
        salt_16: &[u8; 16],
        ed25519_seed_32: &[u8; 32],
    ) -> Result<Self, &'static str> {
        // Fast yet RFC-9106 compliant Argon2id parameters (4 MiB, t=2, p=1) keeping vault init < 15 ms
        let params = Params::new(4_096, 2, 1, Some(32)).map_err(|_| "ARGON2ID_PARAMS_INVALID")?;
        let argon2 = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
        let mut key_bytes = [0u8; 32];
        argon2
            .hash_password_into(passphrase, salt_16, &mut key_bytes)
            .map_err(|_| "ARGON2ID_KDF_FAILED")?;

        let aes_key = Key::<Aes256Gcm>::from_slice(&key_bytes);
        let cipher = Aes256Gcm::new(aes_key);
        let signing_key = SigningKey::from_bytes(ed25519_seed_32);
        let verifying_key = signing_key.verifying_key();

        Ok(Self {
            cipher,
            signing_key,
            verifying_key,
            nodes: Vec::new(),
        })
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

    /// Encrypts `plaintext` with AES-256-GCM, links to current DAG head via BLAKE3, signs with Ed25519,
    /// and attaches a full [`ProvenanceEnvelope`].
    pub fn append_signed_record(
        &mut self,
        record_id: impl Into<String>,
        source_uri: impl Into<String>,
        observed_at_iso: impl Into<String>,
        plaintext: &[u8],
    ) -> Result<VaultMerkleDagNode, &'static str> {
        let record_id_s = record_id.into();
        let observed_iso_s = observed_at_iso.into();
        let seq = self.nodes.len() as u64;
        let parent = self.head_blake3();

        // Deterministic unique 96-bit nonce derived from (verifying_key, seq)
        let mut nonce_bytes = [0u8; 12];
        nonce_bytes[0..4].copy_from_slice(&self.verifying_key.to_bytes()[0..4]);
        nonce_bytes[4..12].copy_from_slice(&seq.to_le_bytes());
        let nonce = Nonce::from_slice(&nonce_bytes);

        let aad = format!("{record_id_s}|{seq}|{parent}");
        let ciphertext = self
            .cipher
            .encrypt(
                nonce,
                Payload {
                    msg: plaintext,
                    aad: aad.as_bytes(),
                },
            )
            .map_err(|_| "VAULT_AES_GCM_ENCRYPT_FAILED")?;

        let pt_sha256 = hex::encode(Sha256::digest(plaintext));
        let provenance = ProvenanceEnvelope {
            source_uri: source_uri.into(),
            observed_at_iso: observed_iso_s,
            sha256: pt_sha256.clone(),
            formula_chain: vec![
                "argon2id_kdf".to_string(),
                "aes_256_gcm_seal".to_string(),
                "blake3_merkle_dag".to_string(),
                "ed25519_sign".to_string(),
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
            signer_pubkey_hex: hex::encode(self.verifying_key.to_bytes()),
            ed25519_signature_hex: String::new(),
            node_blake3: String::new(),
        };
        node.node_blake3 = node.compute_canonical_blake3();
        let sig: Signature = self.signing_key.sign(node.node_blake3.as_bytes());
        node.ed25519_signature_hex = hex::encode(sig.to_bytes());

        self.nodes.push(node.clone());
        Ok(node)
    }

    /// Verifies the entire BLAKE3 Merkle-DAG, Ed25519 signatures, and AES-256-GCM authentication tags.
    /// On ANY bit-flip or tamper (`DST F3`), halts immediately with `diag-vault-hash-tamper-detected`.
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

            // 1. Verify parent link
            let actual_parent = node
                .parent_blake3_hashes
                .first()
                .cloned()
                .unwrap_or_default();
            if actual_parent != expected_parent {
                return Err(make_tamper_halt(expected_parent, actual_parent));
            }

            // 2. Verify canonical BLAKE3 node digest
            let recomputed_blake3 = node.compute_canonical_blake3();
            if recomputed_blake3 != node.node_blake3 {
                return Err(make_tamper_halt(
                    node.node_blake3.clone(),
                    recomputed_blake3,
                ));
            }

            // 3. Verify Ed25519 signature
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
            let Ok(vk) = VerifyingKey::from_bytes(&pub_arr) else {
                return Err(make_tamper_halt(
                    node.node_blake3.clone(),
                    "INVALID_ED25519_KEY".to_string(),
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
            let sig = Signature::from_bytes(&sig_arr);
            if vk.verify(node.node_blake3.as_bytes(), &sig).is_err() {
                return Err(make_tamper_halt(
                    node.ed25519_signature_hex.clone(),
                    "ED25519_VERIFY_FAILED".to_string(),
                ));
            }

            // 4. Verify AES-256-GCM authentication tag & plaintext SHA-256
            let Ok(nonce_vec) = hex::decode(&node.nonce_hex) else {
                return Err(make_tamper_halt(
                    node.plaintext_sha256.clone(),
                    "INVALID_NONCE_HEX".to_string(),
                ));
            };
            if nonce_vec.len() != 12 {
                return Err(make_tamper_halt(
                    node.plaintext_sha256.clone(),
                    "INVALID_NONCE_LEN".to_string(),
                ));
            }
            let Ok(ct_vec) = hex::decode(&node.ciphertext_hex) else {
                return Err(make_tamper_halt(
                    node.plaintext_sha256.clone(),
                    "INVALID_CT_HEX".to_string(),
                ));
            };
            let aad = format!("{}|{}|{}", node.record_id, node.seq, expected_parent);
            let Ok(plaintext) = self.cipher.decrypt(
                Nonce::from_slice(&nonce_vec),
                Payload {
                    msg: &ct_vec,
                    aad: aad.as_bytes(),
                },
            ) else {
                return Err(make_tamper_halt(
                    node.plaintext_sha256.clone(),
                    "AES_GCM_TAG_MISMATCH".to_string(),
                ));
            };

            let actual_pt_sha = hex::encode(Sha256::digest(&plaintext));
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
    fn argon2id_ed25519_blake3_vault_detects_bitflip_with_typed_halt() -> Result<(), &'static str> {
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

        // Inject single hex nibble flip in ciphertext (DST F3)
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
}
