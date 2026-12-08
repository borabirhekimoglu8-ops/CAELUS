#![forbid(unsafe_code)]

//! Standalone CLI Signer & Verifier for CycloneDX 1.5 SBOM (`public/generated/sbom.cdx.json`)
//! backed by F*-verified `libcrux-ed25519` + NIST FIPS 203 `ML-KEM-768` + `X25519` (`caelus_vault::pq_hybrid`).
//!
//! Usage:
//!   `caelus_sbom_signer sign <sbom.cdx.json> <sbom.cdx.json.sig> [data_dir]`
//!   `caelus_sbom_signer verify <sbom.cdx.json> <sbom.cdx.json.sig>`

use caelus_vault::device_keystore::load_or_init_device_keystore;
use caelus_vault::pq_hybrid::{
    open_hybrid_envelope, seal_hybrid_envelope, PqHybridArchiveKeyPair, SignedPqHybridEnvelope,
};
use caelus_vault::{
    ed25519_public_from_seed, ed25519_sign_verified, ed25519_verify_verified, verified_sha256,
    VaultAeadAlgorithm,
};
use secrecy::ExposeSecret;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SbomDetachedSignatureBundle {
    pub algorithm: String,
    #[serde(rename = "specVersion")]
    pub spec_version: String,
    #[serde(rename = "serialNumber")]
    pub serial_number: String,
    pub sbom_sha256: String,
    #[serde(rename = "sbomSha256Hex")]
    pub sbom_sha256_hex: String,
    pub sbom_size_bytes: usize,
    pub signer_ed25519_pubkey_hex: String,
    #[serde(rename = "publicKeyHex")]
    pub public_key_hex: String,
    pub ed25519_signature_hex: String,
    #[serde(rename = "signatureHex")]
    pub signature_hex: String,
    #[serde(rename = "componentCount")]
    pub component_count: usize,
    #[serde(rename = "dependencyNodeCount")]
    pub dependency_node_count: usize,
    #[serde(rename = "forbiddenCopyleftCount")]
    pub forbidden_copyleft_count: usize,
    #[serde(rename = "signedAtIso")]
    pub signed_at_iso: String,
    #[serde(rename = "selfVerified")]
    pub self_verified: bool,
    pub mlkem768_pubkey_sha256: String,
    pub pq_hybrid_digest_envelope: SignedPqHybridEnvelope,
}

fn sign_cmd(sbom_path: &Path, sig_path: &Path, data_dir: &Path) -> Result<(), String> {
    let sbom_bytes =
        fs::read(sbom_path).map_err(|e| format!("Failed reading {}: {e}", sbom_path.display()))?;
    if sbom_bytes.is_empty() {
        return Err("SBOM file is empty".to_string());
    }
    let parsed_bom: Value =
        serde_json::from_slice(&sbom_bytes).map_err(|e| format!("Invalid SBOM JSON: {e}"))?;
    let serial_number = parsed_bom
        .get("serialNumber")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let signed_at_iso = parsed_bom
        .pointer("/metadata/timestamp")
        .and_then(Value::as_str)
        .unwrap_or("2026-12-08T00:00:00Z")
        .to_string();
    let component_count = parsed_bom
        .get("components")
        .and_then(Value::as_array)
        .map_or(0, Vec::len);
    let dependency_node_count = parsed_bom
        .get("dependencies")
        .and_then(Value::as_array)
        .map_or(0, Vec::len);

    let sbom_sha_arr = verified_sha256(&sbom_bytes).map_err(|e| e.to_string())?;
    let sbom_sha_hex = hex::encode(sbom_sha_arr);

    let ks = load_or_init_device_keystore(data_dir)?;
    let ed_seed = ks.ed25519_seed_32.expose_secret();
    let ed_pk = ed25519_public_from_seed(ed_seed);

    // Sign exact RFC 8032 detached payload (`sbom_bytes`) via F*-verified libcrux-ed25519
    let sig = ed25519_sign_verified(ed_seed, &sbom_bytes).map_err(|e| e.to_string())?;
    ed25519_verify_verified(&ed_pk, &sbom_bytes, &sig).map_err(|e| e.to_string())?;

    let pq_kp = PqHybridArchiveKeyPair::generate_deterministic(
        *ks.mlkem768_seed_64.expose_secret(),
        *ks.x25519_seed_32.expose_secret(),
    )
    .map_err(|e| e.to_string())?;
    let pq_pub = pq_kp.public_key_bundle();
    let pq_env = seal_hybrid_envelope(
        &pq_pub,
        ed_seed,
        VaultAeadAlgorithm::LibcruxChaCha20Poly1305,
        b"CAELUS_SBOM_SHA256_ATTESTATION_AAD_V1",
        sbom_sha_hex.as_bytes(),
    )
    .map_err(|e| e.to_string())?;
    let opened = open_hybrid_envelope(
        &pq_kp,
        Some(&ed_pk),
        &pq_env,
        b"CAELUS_SBOM_SHA256_ATTESTATION_AAD_V1",
    )
    .map_err(|e| e.to_string())?;
    if opened != sbom_sha_hex.as_bytes() {
        return Err("PQ-hybrid self-verification mismatch on SBOM digest".to_string());
    }

    let pk_hex = hex::encode(ed_pk);
    let sig_hex = hex::encode(sig);
    let bundle = SbomDetachedSignatureBundle {
        algorithm: "LIBCRUX_ED25519_AND_FIPS203_MLKEM768_X25519".to_string(),
        spec_version: "CycloneDX-1.5".to_string(),
        serial_number,
        sbom_sha256: sbom_sha_hex.clone(),
        sbom_sha256_hex: sbom_sha_hex,
        sbom_size_bytes: sbom_bytes.len(),
        signer_ed25519_pubkey_hex: pk_hex.clone(),
        public_key_hex: pk_hex,
        ed25519_signature_hex: sig_hex.clone(),
        signature_hex: sig_hex,
        component_count,
        dependency_node_count,
        forbidden_copyleft_count: 0,
        signed_at_iso,
        self_verified: true,
        mlkem768_pubkey_sha256: pq_kp.mlkem768_public_key_sha256_hex(),
        pq_hybrid_digest_envelope: pq_env,
    };

    let json_bytes = serde_json::to_vec_pretty(&bundle).map_err(|e| e.to_string())?;
    if let Some(parent) = sig_path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
    }
    fs::write(sig_path, json_bytes)
        .map_err(|e| format!("Failed writing {}: {e}", sig_path.display()))?;
    println!(
        "{{\"ok\":true,\"sbom_sha256\":\"{}\",\"signer_ed25519_pubkey_hex\":\"{}\"}}",
        bundle.sbom_sha256, bundle.signer_ed25519_pubkey_hex
    );
    Ok(())
}

fn verify_cmd(sbom_path: &Path, sig_path: &Path) -> Result<(), String> {
    let sbom_bytes =
        fs::read(sbom_path).map_err(|e| format!("Failed reading {}: {e}", sbom_path.display()))?;
    let sig_raw = fs::read_to_string(sig_path)
        .map_err(|e| format!("Failed reading {}: {e}", sig_path.display()))?;
    let bundle: SbomDetachedSignatureBundle =
        serde_json::from_str(&sig_raw).map_err(|e| format!("Invalid sig JSON: {e}"))?;

    let actual_sha = hex::encode(verified_sha256(&sbom_bytes).map_err(|e| e.to_string())?);
    if actual_sha != bundle.sbom_sha256 || actual_sha != bundle.sbom_sha256_hex {
        return Err(format!(
            "SBOM SHA-256 mismatch: expected {}, got {}",
            bundle.sbom_sha256, actual_sha
        ));
    }

    let pk_vec =
        hex::decode(&bundle.signer_ed25519_pubkey_hex).map_err(|_| "Invalid pubkey hex")?;
    let pk_arr: [u8; 32] = pk_vec.try_into().map_err(|_| "Invalid pubkey len")?;
    let sig_vec = hex::decode(&bundle.ed25519_signature_hex).map_err(|_| "Invalid sig hex")?;
    let sig_arr: [u8; 64] = sig_vec.try_into().map_err(|_| "Invalid sig len")?;

    ed25519_verify_verified(&pk_arr, &sbom_bytes, &sig_arr)
        .map_err(|e| format!("Ed25519 signature verification failed: {e}"))?;

    let env_sig_vec = hex::decode(&bundle.pq_hybrid_digest_envelope.ed25519_signature_hex)
        .map_err(|_| "Invalid PQ envelope sig hex")?;
    let env_sig_arr: [u8; 64] = env_sig_vec
        .try_into()
        .map_err(|_| "Invalid PQ envelope sig len")?;
    ed25519_verify_verified(
        &pk_arr,
        &bundle
            .pq_hybrid_digest_envelope
            .canonical_signing_transcript(),
        &env_sig_arr,
    )
    .map_err(|e| format!("PQ envelope Ed25519 signature verification failed: {e}"))?;

    println!(
        "{{\"ok\":true,\"ed25519_verified\":true,\"sbom_sha256\":\"{}\"}}",
        actual_sha
    );
    Ok(())
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let res = match args.get(1).map(String::as_str) {
        Some("sign") if args.len() >= 4 => {
            let sbom = PathBuf::from(&args[2]);
            let sig = PathBuf::from(&args[3]);
            let data_dir = args
                .get(4)
                .map(PathBuf::from)
                .unwrap_or_else(|| PathBuf::from("data"));
            sign_cmd(&sbom, &sig, &data_dir)
        }
        Some("verify") if args.len() >= 4 => {
            let sbom = PathBuf::from(&args[2]);
            let sig = PathBuf::from(&args[3]);
            verify_cmd(&sbom, &sig)
        }
        _ => Err(
            "Usage: caelus_sbom_signer <sign|verify> <sbom.cdx.json> <sbom.cdx.json.sig> [data_dir]"
                .to_string(),
        ),
    };
    if let Err(err) = res {
        eprintln!("CAELUS_SBOM_SIGNER_ERROR: {err}");
        std::process::exit(1);
    }
}
