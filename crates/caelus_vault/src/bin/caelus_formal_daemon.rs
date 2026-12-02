#![forbid(unsafe_code)]
#![deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

//! Hermetic Static Formal Crypto & Native FFI Binary (`caelus_formal_daemon`).

use caelus_vault::pq_hybrid::{
    unwrap_vault_archive_pq_hybrid, wrap_vault_archive_pq_hybrid, PqHybridArchiveKeyPair,
};
use caelus_vault::{
    ed25519_verify_verified, verified_blake2b_256, verified_sha256, LibcruxVerifiedVault,
    VaultAeadAlgorithm,
};
use rusqlite::Connection;
use serde_json::json;

fn main() {
    if let Err(code) = run_self_attestation() {
        eprintln!("{code}");
        std::process::exit(1);
    }
}

fn run_self_attestation() -> Result<(), &'static str> {
    let conn = Connection::open_in_memory().map_err(|_| "SQLITE_FFI_OPEN_FAILED")?;
    conn.execute_batch(
        "CREATE TABLE formal_attestation (seq INTEGER PRIMARY KEY, sha256 TEXT NOT NULL, blake2b TEXT NOT NULL);",
    )
    .map_err(|_| "SQLITE_FFI_DDL_FAILED")?;

    let vault = LibcruxVerifiedVault::from_master_secret(
        &[0x42u8; 32],
        b"CAELUS_HERMETIC_SALT",
        Some(&[0x24u8; 32]),
        VaultAeadAlgorithm::LibcruxChaCha20Poly1305,
    )
    .map_err(|_| "LIBCRUX_VAULT_INIT_FAILED")?;
    let ct = vault
        .seal_framed(b"ATTEST", b"CAELUS_CARBON_FORMAL_OK")
        .map_err(|_| "LIBCRUX_SEAL_FAILED")?;
    let pt = vault
        .open_framed(b"ATTEST", &ct)
        .map_err(|_| "LIBCRUX_OPEN_FAILED")?;
    if pt != b"CAELUS_CARBON_FORMAL_OK" {
        return Err("LIBCRUX_ROUNDTRIP_MISMATCH");
    }
    let sig = vault.sign_bytes(&pt).map_err(|_| "ED25519_SIGN_FAILED")?;
    ed25519_verify_verified(vault.public_key_bytes(), &pt, &sig)
        .map_err(|_| "ED25519_VERIFY_FAILED")?;

    let pq_kp = PqHybridArchiveKeyPair::generate_deterministic([0x11u8; 64], [0x22u8; 32])
        .map_err(|_| "PQ_KEYGEN_FAILED")?;
    let wrapped = wrap_vault_archive_pq_hybrid(
        &pq_kp.public_key_bundle(),
        [0x33u8; 32],
        [0x44u8; 32],
        b"ARCHIVE_AAD",
        &pt,
    )
    .map_err(|_| "PQ_WRAP_FAILED")?;
    let unwrapped = unwrap_vault_archive_pq_hybrid(&pq_kp, &wrapped, b"ARCHIVE_AAD")
        .map_err(|_| "PQ_UNWRAP_FAILED")?;
    if unwrapped != pt {
        return Err("PQ_ROUNDTRIP_MISMATCH");
    }

    let sha256_hex = hex::encode(verified_sha256(&unwrapped).map_err(|_| "SHA256_FAILED")?);
    let blake2b_hex = hex::encode(verified_blake2b_256(&unwrapped).map_err(|_| "BLAKE2B_FAILED")?);
    conn.execute(
        "INSERT INTO formal_attestation (seq, sha256, blake2b) VALUES (1, ?1, ?2)",
        [&sha256_hex, &blake2b_hex],
    )
    .map_err(|_| "SQLITE_FFI_INSERT_FAILED")?;

    let out = json!({
        "binary": "caelus_formal_daemon",
        "status": "VERIFIED_OK",
        "pqHybridKem": "ML-KEM-768+X25519",
        "attestationSha256": sha256_hex,
        "attestationBlake2b": blake2b_hex,
    });
    println!("{out}");
    Ok(())
}
