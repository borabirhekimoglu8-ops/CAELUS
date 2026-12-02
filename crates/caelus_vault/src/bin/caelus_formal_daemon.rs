#![forbid(unsafe_code)]
#![deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

//! Hermetic Static Formal Core & Verified Crypto Binary (`caelus_formal_daemon`).
//!
//! Cross-compiles hermetically via `cargo-zigbuild` + `zig cc` across:
//! - `x86_64-unknown-linux-musl` (100% static ELF, zero glibc drift, C `sqlite3.c` via `zig cc`)
//! - `x86_64-pc-windows-gnu` (deterministic PE via `zig cc`)
//! Links `caelus_core` (Fixed-Point Z3 `QF_LIA` + TLA+ State Machine + GBNF + Lean 4 Bridge),
//! `caelus_vault` (F*-verified `libcrux` / `HACL*` + `ML-KEM-768` + `X25519`), and C `sqlite3`.

use caelus_core::lean4_bridge::VerifiedMaritimeVault;
use caelus_core::state_machine::{CaelusProtocolState, TlaProtocolAction};
use caelus_core::z3_formal::{Z3FormalVerdict, Z3IncrementalSolver};
use caelus_core::z3_maritime_gates::{
    verify_operational_plan_z3, CarbonOperationalPlanInput, ExportMode,
};
use caelus_vault::pq_hybrid::{
    unwrap_vault_archive_pq_hybrid, wrap_vault_archive_pq_hybrid, PqHybridArchiveKeyPair,
};
use caelus_vault::{verified_sha256, LibcruxVerifiedVault, VaultAeadAlgorithm};
use rusqlite::Connection;
use serde_json::json;

fn main() {
    if let Err(code) = run_self_attestation() {
        eprintln!("{code}");
        std::process::exit(1);
    }
}

fn run_self_attestation() -> Result<(), &'static str> {
    // 1. Native C FFI SQLite (`zig cc` compiled `sqlite3.c`) in-memory WAL ledger check
    let conn = Connection::open_in_memory().map_err(|_| "SQLITE_FFI_OPEN_FAILED")?;
    conn.execute_batch(
        "CREATE TABLE formal_attestation (seq INTEGER PRIMARY KEY, sha256 TEXT NOT NULL);",
    )
    .map_err(|_| "SQLITE_FFI_DDL_FAILED")?;

    // 2. Exact Fixed-Point Z3 QF_LIA Gate check
    let mut solver = Z3IncrementalSolver::default();
    let plan = CarbonOperationalPlanInput {
        vessel_imo: 9552070,
        port_unlocode: "GRPIR".to_string(),
        origin_iso3166: "TR".to_string(),
        dest_iso3166: "GR".to_string(),
        vessel_loa_m: 150.0,
        berth_max_loa_m: 200.0,
        vessel_beam_m: 24.0,
        berth_max_beam_m: 32.0,
        min_port_depth_m: 11.0,
        vessel_draft_m: 6.2,
        squat_m: 0.4,
        wave_heave_m: 0.3,
        required_min_ukc_m: 1.5,
        visibility_nm: 4.0,
        recommended_speed_kn: 18.0,
        effective_speed_kn: 17.0,
        daily_navigation_hours: 9.0,
        assigned_bridge_watches: 1,
        manifest_pax_count: 300,
        vessel_pax_capacity: 500,
        manifest_vehicle_count: 70,
        vessel_car_capacity: 120,
        export_mode: ExportMode::AuthorityTechnical,
        commercial_secret_fields: Vec::new(),
        fal_forms_complete: true,
        manifest_submitted_epoch_ms: 1_000,
        etd_epoch_ms: 9_000_000,
        manifest_cutoff_lead_ms: 3_600_000,
    };
    let verdict = verify_operational_plan_z3(&mut solver, &plan, "2026-12-02T00:00:00Z");
    if verdict.verdict != Z3FormalVerdict::Sat {
        return Err("Z3_QF_LIA_ATTESTATION_FAILED");
    }

    // 3. TLA+ State Machine Transition & Invariant Check
    let mut proto = CaelusProtocolState::init(&["Pier_Cesme", "Pier_Chios"], 2, 2, 2);
    let _ = proto
        .apply_action(&TlaProtocolAction::DaemonEmitVerified)
        .map_err(|_| "TLA_STATE_INVARIANT_FAILED")?;

    // 4. F*-Verified libcrux Vault + NIST FIPS 203 ML-KEM-768 + X25519 PQ-Hybrid Check
    let vault = LibcruxVerifiedVault::from_master_secret(
        &[0x42u8; 32],
        b"CAELUS_HERMETIC_SALT",
        Some(&[0x24u8; 32]),
        VaultAeadAlgorithm::LibcruxChaCha20Poly1305,
    )
    .map_err(|_| "LIBCRUX_VAULT_INIT_FAILED")?;
    let ct = vault
        .seal_record(b"ATTEST", b"CAELUS_CARBON_FORMAL_OK")
        .map_err(|_| "LIBCRUX_SEAL_FAILED")?;
    let pt = vault
        .open_record(b"ATTEST", &ct)
        .map_err(|_| "LIBCRUX_OPEN_FAILED")?;
    if pt != b"CAELUS_CARBON_FORMAL_OK" {
        return Err("LIBCRUX_ROUNDTRIP_MISMATCH");
    }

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

    let digest_hex = hex::encode(verified_sha256(&unwrapped).map_err(|_| "SHA256_FAILED")?);
    conn.execute(
        "INSERT INTO formal_attestation (seq, sha256) VALUES (1, ?1)",
        [&digest_hex],
    )
    .map_err(|_| "SQLITE_FFI_INSERT_FAILED")?;

    let out = json!({
        "binary": "caelus_formal_daemon",
        "status": "VERIFIED_OK",
        "z3Verdict": "SAT",
        "pqHybridKem": "ML-KEM-768+X25519",
        "attestationSha256": digest_hex,
    });
    println!("{out}");
    Ok(())
}
