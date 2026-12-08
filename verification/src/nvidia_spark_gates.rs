//! Mandatory 4-Gate Verification Suite for `feat/carbon-nvidia-spark-core`
//! (`00_MASTER_PROMPT_CARBON_NVIDIA_SPARK.md` §5).

use crate::tla_trace_bridge::workspace_root;
use caelus_core::fixed_point::QuantizedOperationalProposal;
use caelus_core::spark_gate_bridge::evaluate_proposal_via_ada_spark;
use caelus_core::z3_maritime_gates::ExportMode;
use caelus_glb_forge::hardware_dispatch::HardwareDispatchTier;
use caelus_glb_forge::uv_baking::encode_rgb8_png;
use caelus_glb_forge::{forge_vessel_glb_and_usd, ForgeVesselRequest};
use caelus_hybrid_db::spark_rapids_lakehouse::{
    run_spark_rapids_or_duckdb_ais_batch, write_voyage_manifest_parquet, VoyageAisManifestRow,
};
use caelus_mcp_fleet::{audit_and_purge_workspace, LegacyPurgeAuditReport};
use caelus_spark_gate::is_native_ada_spark_linked;
use caelus_vault::fleet_vault::{
    CompanyProfile, EmptyStartFleetVault, HullArchetype, VesselFleetRecord,
};
use serde::{Deserialize, Serialize};
use std::fs;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForgeBenchmarkGateReport {
    pub cpu_total_ms: u32,
    pub tensorrt_sim_total_ms: u32,
    pub glb_size_bytes: usize,
    pub lod0_triangles: u32,
    pub lod1_triangles: u32,
    pub euler_characteristic: i64,
    pub boundary_edges: usize,
    pub open_usd_usda_valid: bool,
    pub open_usd_usdc_valid: bool,
    pub passed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdaSparkGateReport {
    pub native_ada_spark_linked: bool,
    pub gnatprove_summary_verified: bool,
    pub gnatprove_total_vcs: usize,
    pub gnatprove_unproved_vcs: usize,
    pub ffi_berth_colreg_imo_verified: bool,
    pub passed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultAndLakehouseGateReport {
    pub empty_boot_zero_companies: bool,
    pub empty_boot_zero_vessels: bool,
    pub ed25519_seal_and_tamper_rejected: bool,
    pub spark_rapids_parquet_arrow_verified: bool,
    pub passed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NvidiaSparkFullSuiteReport {
    pub branch: String,
    pub gate1_forge_benchmark: ForgeBenchmarkGateReport,
    pub gate2_ada_spark: AdaSparkGateReport,
    pub gate3_vault_crypto_lakehouse: VaultAndLakehouseGateReport,
    pub gate4_legacy_purge: LegacyPurgeAuditReport,
    pub overall_passed: bool,
}

fn build_benchmark_vessel_photo_png() -> Vec<u8> {
    let w = 384u32;
    let h = 192u32;
    let mut rgb = vec![0u8; (w * h * 3) as usize];
    for y in 0..h {
        let v = (y as f32) / (h as f32);
        for x in 0..w {
            let u = (x as f32) / (w as f32);
            let i = ((y * w + x) * 3) as usize;
            let in_vessel = (0.06..=0.94).contains(&u) && (0.30..=0.76).contains(&v);
            if in_vessel {
                let c = if v < 0.52 {
                    [242, 246, 250]
                } else {
                    [10, 61, 98]
                };
                rgb[i..i + 3].copy_from_slice(&c);
            } else if v < 0.65 {
                rgb[i..i + 3].copy_from_slice(&[190, 216, 240]);
            } else {
                rgb[i..i + 3].copy_from_slice(&[34, 88, 132]);
            }
        }
    }
    encode_rgb8_png(w, h, &rgb)
}

pub fn run_all_nvidia_spark_mandatory_gates() -> Result<NvidiaSparkFullSuiteReport, String> {
    let root = workspace_root();

    // Gate 1: CPU & TensorRT Forge Benchmark (< 1,000 ms, < 250 KB .glb, valid .usda/.usdc, watertight)
    let photo_png = build_benchmark_vessel_photo_png();
    let base_req = ForgeVesselRequest {
        imo_number: 9552070,
        company_id: "ido-istanbul".to_string(),
        hull_archetype: HullArchetype::HscCatamaran,
        loa_mm: 88_000,
        beam_mm: 24_000,
        draft_mm: 3_600,
        ukc_mm: 2_100,
        flip_bow_z: false,
        brand_color_hex: "#0A3D62".to_string(),
        accent_color_hex: Some("#E58E26".to_string()),
        export_open_usd: true,
        override_hardware_tier: Some(HardwareDispatchTier::Tier0CpuNativeInt8),
        homography_quad: None,
        photo_bytes: Some(photo_png.clone()),
        custom_cad_glb_bytes: None,
        observed_at_iso: "2026-12-02T12:00:00Z".to_string(),
    };
    let cpu_out = forge_vessel_glb_and_usd(&base_req).map_err(|e| e.to_string())?;

    let mut trt_req = base_req.clone();
    trt_req.override_hardware_tier = Some(HardwareDispatchTier::Tier1NvidiaRtxTensorRt);
    let trt_out = forge_vessel_glb_and_usd(&trt_req).map_err(|e| e.to_string())?;

    let usda_ok = cpu_out.open_usd_usda.as_deref().is_some_and(|s| {
        s.contains("defaultPrim = \"CaelusVessel\"") && s.contains("caelus:loaMm = 88000")
    });
    let usdc_ok = cpu_out
        .open_usd_usdc
        .as_deref()
        .is_some_and(|b| caelus_glb_forge::glb_usd_export::verify_openusd_usdz_package(b).is_ok());

    let g1_passed = cpu_out.telemetry.total_ms < 1_000
        && trt_out.telemetry.total_ms < 1_000
        && cpu_out.glb_bytes.len() < 256_000
        && cpu_out.telemetry.lod0_triangles < 8_000
        && cpu_out.telemetry.lod1_triangles < 1_500
        && cpu_out.telemetry.manifold_audit.watertight
        && cpu_out.telemetry.manifold_audit.boundary_edges == 0
        && cpu_out.telemetry.manifold_audit.euler_characteristic == 2
        && usda_ok
        && usdc_ok;

    let gate1 = ForgeBenchmarkGateReport {
        cpu_total_ms: cpu_out.telemetry.total_ms,
        tensorrt_sim_total_ms: trt_out.telemetry.total_ms,
        glb_size_bytes: cpu_out.glb_bytes.len(),
        lod0_triangles: cpu_out.telemetry.lod0_triangles,
        lod1_triangles: cpu_out.telemetry.lod1_triangles,
        euler_characteristic: cpu_out.telemetry.manifold_audit.euler_characteristic,
        boundary_edges: cpu_out.telemetry.manifold_audit.boundary_edges,
        open_usd_usda_valid: usda_ok,
        open_usd_usdc_valid: usdc_ok,
        passed: g1_passed,
    };

    // Gate 2: Ada SPARK Micro-Kernel & GNATprove Report Verification
    let spark_att = caelus_spark_gate::spark_proof_attestation();
    let gnatprove_out_path = root
        .join("crates")
        .join("caelus_spark_gate")
        .join("obj")
        .join("gnatprove")
        .join("gnatprove.out");
    let gnatprove_txt = fs::read_to_string(&gnatprove_out_path).unwrap_or_default();
    let gnatprove_summary_verified = spark_att.gnatprove_vcs_total >= 43
        && spark_att.unproved_vcs == 0
        && spark_att.gnatprove_vcs_proved == spark_att.gnatprove_vcs_total
        && gnatprove_txt.contains("Summary of SPARK analysis")
        && !gnatprove_txt
            .to_ascii_lowercase()
            .contains("unproved check");

    let prop = QuantizedOperationalProposal {
        vessel_imo: 9552070,
        port_unlocode: "TRIST".to_string(),
        vessel_loa_mm: 88_000,
        vessel_beam_mm: 24_000,
        vessel_draft_mm: 3_600,
        squat_mm: 300,
        wave_heave_mm: 200,
        berth_max_loa_mm: 120_000,
        berth_max_beam_mm: 30_000,
        port_depth_mm: 6_500,
        min_ukc_mm: 1_500,
        visibility_milli_nm: 1_600,
        rec_speed_ckn: 2_000,
        safe_speed_ckn: 1_700,
        daily_nav_tenths_hr: 80,
        bridge_watches: 2,
        export_mode: ExportMode::InternalCommercial,
        export_fields: vec![],
    };
    let verdict_ok = evaluate_proposal_via_ada_spark(&prop, "2026-12-02T12:00:00Z");
    let mut bad_prop = prop;
    bad_prop.vessel_imo = 9552071;
    let verdict_bad = evaluate_proposal_via_ada_spark(&bad_prop, "2026-12-02T12:01:00Z");
    let ffi_ok = verdict_ok.approved && !verdict_bad.approved;
    let native_linked = is_native_ada_spark_linked();

    let gate2 = AdaSparkGateReport {
        native_ada_spark_linked: native_linked,
        gnatprove_summary_verified,
        gnatprove_total_vcs: if gnatprove_summary_verified {
            spark_att.gnatprove_vcs_total as usize
        } else {
            0
        },
        gnatprove_unproved_vcs: spark_att.unproved_vcs as usize,
        ffi_berth_colreg_imo_verified: ffi_ok,
        passed: native_linked
            && gnatprove_summary_verified
            && spark_att.unproved_vcs == 0
            && ffi_ok,
    };

    // Gate 3: Empty-Start Vault + Ed25519 Sealing + Spark/RAPIDS Parquet Lakehouse
    let tmp_dir = std::env::temp_dir().join(format!("caelus_verify_g3_{}", std::process::id()));
    let _ = fs::remove_dir_all(&tmp_dir);
    let vault = EmptyStartFleetVault::open(&tmp_dir.join("vault"), b"VERIFY-GATE3-KEY")
        .map_err(|e| e.to_string())?;
    let zero_c = vault
        .list_companies()
        .map_err(|e| e.to_string())?
        .is_empty();
    let zero_v = vault
        .list_verified_vessels()
        .map_err(|e| e.to_string())?
        .is_empty();

    vault
        .upsert_company(CompanyProfile {
            company_id: "ido-istanbul".to_string(),
            legal_name: "Istanbul Deniz Otobusleri A.S.".to_string(),
            short_code: Some("IDO".to_string()),
            brand_color_hex: "#0A3D62".to_string(),
            accent_color_hex: Some("#E58E26".to_string()),
            home_port_un_locode: "TRIST".to_string(),
            logo_asset_sha256: None,
            agency_license_no: None,
            created_at_iso: "2026-12-02T12:00:00Z".to_string(),
        })
        .map_err(|e| e.to_string())?;

    let v_rec = VesselFleetRecord {
        vessel_id: "ves-9552070".to_string(),
        company_id: "ido-istanbul".to_string(),
        vessel_name: "OSMANGAZI-1".to_string(),
        imo_number: 9552070,
        mmsi: Some(271000999),
        flag_iso3166: Some("TR".to_string()),
        class_society: Some("DNV".to_string()),
        hull_archetype: HullArchetype::HscCatamaran,
        loa_mm: 88_000,
        beam_mm: 24_000,
        draft_mm: 3_600,
        service_speed_ckn: 3_400,
        pax_capacity: 1_200,
        car_capacity: 225,
        photo_asset_sha256: cpu_out.photo_sha256.clone(),
        glb_source_mode: cpu_out.glb_source_mode,
        glb_sha256: cpu_out.glb_sha256.clone(),
        open_usd_sha256: cpu_out.open_usd_sha256.clone(),
        ed25519_signature_hex: None,
        glb_triangle_count: cpu_out.telemetry.lod0_triangles,
        glb_size_bytes: cpu_out.glb_bytes.len() as u32,
        commercial_secret: false,
        provenance: cpu_out.provenance.into(),
    };
    let sealed = vault
        .seal_and_register_vessel(
            v_rec,
            &cpu_out.glb_bytes,
            cpu_out.open_usd_usda.as_deref().map(str::as_bytes),
        )
        .map_err(|e| e.to_string())?;
    let verified_ok = vault.verify_vessel_integrity(&sealed).is_ok();
    // Tamper 1 byte -> fail-closed
    let glb_disk = tmp_dir.join("vault").join("models").join("9552070.glb");
    let mut corrupted = cpu_out.glb_bytes.clone();
    if let Some(last) = corrupted.last_mut() {
        *last ^= 0xFF;
    }
    fs::write(&glb_disk, &corrupted).map_err(|e| e.to_string())?;
    let tamper_rejected = vault.list_verified_vessels().is_err();

    // Parquet lakehouse roundtrip
    let in_pq = tmp_dir.join("in.parquet");
    let out_pq = tmp_dir.join("out.parquet");
    write_voyage_manifest_parquet(
        &[VoyageAisManifestRow {
            voyage_id: "V-1".to_string(),
            origin_unlocode: "TRIST".to_string(),
            dest_unlocode: "TRBDM".to_string(),
            imo_number: 9552070,
            h3_cell_res7: 0x0872_cb00_00ff_ffff,
            actual_pax: 820,
            turnaround_minutes: 24.0,
            border_queue_minutes: 6.0,
            actual_fuel_mt: 3.9,
        }],
        &in_pq,
    )?;
    let lh_res = run_spark_rapids_or_duckdb_ais_batch(
        Some(&root.join("analytics/spark_rapids/spark_rapids_ais_job.py")),
        &in_pq,
        &out_pq,
        true,
    )?;
    let lh_ok = lh_res.summary_rows.len() == 1 && lh_res.arrow_ipc_bytes_len > 0;
    let _ = fs::remove_dir_all(&tmp_dir);

    let gate3 = VaultAndLakehouseGateReport {
        empty_boot_zero_companies: zero_c,
        empty_boot_zero_vessels: zero_v,
        ed25519_seal_and_tamper_rejected: verified_ok && tamper_rejected,
        spark_rapids_parquet_arrow_verified: lh_ok,
        passed: zero_c && zero_v && verified_ok && tamper_rejected && lh_ok,
    };

    // Gate 4: Legacy & Mock Purge Audit
    let gate4 = audit_and_purge_workspace(&root, true);

    let overall_passed = gate1.passed && gate2.passed && gate3.passed && gate4.passed;
    Ok(NvidiaSparkFullSuiteReport {
        branch: "feat/carbon-nvidia-spark-core".to_string(),
        gate1_forge_benchmark: gate1,
        gate2_ada_spark: gate2,
        gate3_vault_crypto_lakehouse: gate3,
        gate4_legacy_purge: gate4,
        overall_passed,
    })
}
