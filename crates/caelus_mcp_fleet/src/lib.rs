#![forbid(unsafe_code)]
#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]
#![deny(dead_code, unused_imports)]

//! `caelus_mcp_fleet` — Deterministic Zero-Internet MCP Server (`mcp/mcp_fleet_nvidia_spark.json`
//! & `mcp/mcp_fleet_server_spec.json`).
//!
//! Exposes fail-closed tools for autonomous local agents (CARBON, NEON, local GGUF+GBNF):
//! - `forge_vessel_glb_and_usd` / `forge_vessel_glb`
//! - `verify_ada_spark_safety_gate` / `validate_imo_and_berth_envelope` (`validate_imo_and_ukc`)
//! - `upsert_company_profile`
//! - `run_spark_rapids_ais_batch`
//! - `audit_and_purge_legacy_mocks` (`audit_legacy_mocks`)

use caelus_core::spark_gate_bridge::evaluate_berth_and_imo_via_spark;
use caelus_glb_forge::{forge_vessel_glb_and_usd, ForgeVesselRequest};
use caelus_hybrid_db::spark_rapids_lakehouse::run_spark_rapids_or_duckdb_ais_batch;
use caelus_spark_gate::{spark_verify_colreg19, SparkBerthUkcInput};
use caelus_vault::fleet_vault::{CompanyProfile, EmptyStartFleetVault, HullArchetype};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Component, Path, PathBuf};

pub const MCP_NVIDIA_SPARK_SPEC_JSON: &str =
    include_str!("../../../mcp/mcp_fleet_nvidia_spark.json");
pub const MCP_FLEET_SPEC_JSON: &str = include_str!("../../../mcp/mcp_fleet_server_spec.json");

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PurgeFinding {
    pub path: String,
    pub category: String,
    pub size_bytes: u64,
    pub deleted: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LegacyPurgeAuditReport {
    pub dry_run: bool,
    pub scanned_files: usize,
    pub oversized_or_dead_count: usize,
    pub mock_fleet_or_box_mesh_count: usize,
    pub findings: Vec<PurgeFinding>,
    pub report_sha256: String,
    pub passed: bool,
}

fn scan_dir_for_purge(
    root: &Path,
    dir: &Path,
    dry_run: bool,
    scanned_files: &mut usize,
    oversized_count: &mut usize,
    mock_count: &mut usize,
    findings: &mut Vec<PurgeFinding>,
) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut paths: Vec<_> = entries.flatten().map(|e| e.path()).collect();
    paths.sort();

    for p in paths {
        let Some(name) = p.file_name().and_then(|s| s.to_str()) else {
            continue;
        };
        if matches!(
            name,
            ".git" | "target" | "node_modules" | "dist" | ".caelus_quarantine" | ".caelus_sync"
        ) {
            continue;
        }
        if p.is_dir() {
            if name == "vendor" || name == "tmp_audit" {
                *oversized_count += 1;
                let mut deleted = false;
                // Defense-in-depth: even when CLI purge is explicitly authorized, ONLY `tmp_audit`
                // inside `root` may ever be removed (never `vendor` or user files).
                if !dry_run && name == "tmp_audit" {
                    if let (Ok(canon_root), Ok(canon_p)) =
                        (fs::canonicalize(root), fs::canonicalize(&p))
                    {
                        if canon_p.starts_with(&canon_root) && fs::remove_dir_all(&canon_p).is_ok()
                        {
                            deleted = true;
                        }
                    }
                }
                findings.push(PurgeFinding {
                    path: p
                        .strip_prefix(root)
                        .unwrap_or(&p)
                        .to_string_lossy()
                        .replace('\\', "/"),
                    category: "LEGACY_DEAD_DIRECTORY".to_string(),
                    size_bytes: 0,
                    deleted,
                });
                continue;
            }
            scan_dir_for_purge(
                root,
                &p,
                dry_run,
                scanned_files,
                oversized_count,
                mock_count,
                findings,
            );
            continue;
        }

        *scanned_files += 1;
        let rel = p
            .strip_prefix(root)
            .unwrap_or(&p)
            .to_string_lossy()
            .replace('\\', "/");
        let sz = p.metadata().map(|m| m.len()).unwrap_or(0);

        // 1. >50 MB dead artifact check (strictly read-only audit; never auto-deletes user/workspace files)
        if sz > 50 * 1024 * 1024
            && !rel.starts_with("data/atlas_mmap/")
            && !rel.starts_with("data/offline_cache/")
        {
            *oversized_count += 1;
            findings.push(PurgeFinding {
                path: rel.clone(),
                category: "OVERSIZED_ARTIFACT_GT_50MB".to_string(),
                size_bytes: sz,
                deleted: false,
            });
        }

        // 2. Active workspace source scan for static mock fleets or BoxGeometry ship builders
        let is_active_source = (rel.starts_with("crates/caelus_core/src/")
            || rel.starts_with("crates/caelus_vault/src/")
            || rel.starts_with("crates/caelus_glb_forge/src/")
            || rel.starts_with("crates/caelus_daemon/src/")
            || rel.starts_with("crates/caelus_hybrid_db/src/")
            || rel.starts_with("crates/caelus_mcp_fleet/src/")
            || rel.starts_with("daemon/src/"))
            && rel != "crates/caelus_daemon/src/carbon_gates.rs"
            && rel != "crates/caelus_mcp_fleet/src/lib.rs";

        if is_active_source {
            if let Ok(src) = fs::read_to_string(&p) {
                let prod = src.split("#[cfg(test)]").next().unwrap_or(&src);
                for forbidden in [
                    ["M/V ", "Aegean Star"].concat(),
                    ["DEMO_", "FLEET"].concat(),
                    ["Box", "Geometry"].concat(),
                ] {
                    if prod.contains(&forbidden) {
                        *mock_count += 1;
                        findings.push(PurgeFinding {
                            path: rel.clone(),
                            category: format!("FORBIDDEN_MOCK_OR_BOX_TOKEN:{forbidden}"),
                            size_bytes: sz,
                            deleted: false,
                        });
                    }
                }
            }
        }
    }
}

/// Audits (and optionally purges) hardcoded demo fleets, primitive box meshes, and >50 MB dead files.
#[must_use]
pub fn audit_and_purge_workspace(workspace_root: &Path, dry_run: bool) -> LegacyPurgeAuditReport {
    let mut scanned_files = 0usize;
    let mut oversized_or_dead_count = 0usize;
    let mut mock_fleet_or_box_mesh_count = 0usize;
    let mut findings = Vec::new();

    scan_dir_for_purge(
        workspace_root,
        workspace_root,
        dry_run,
        &mut scanned_files,
        &mut oversized_or_dead_count,
        &mut mock_fleet_or_box_mesh_count,
        &mut findings,
    );

    let report_json = serde_json::to_vec(&findings).unwrap_or_default();
    let report_sha256 = hex::encode(Sha256::digest(&report_json));
    let passed = oversized_or_dead_count == 0 && mock_fleet_or_box_mesh_count == 0;
    LegacyPurgeAuditReport {
        dry_run,
        scanned_files,
        oversized_or_dead_count,
        mock_fleet_or_box_mesh_count,
        findings,
        report_sha256,
        passed,
    }
}

#[must_use]
pub fn mcp_fleet_tools_manifest() -> Value {
    let nvidia_spec: Value = serde_json::from_str(MCP_NVIDIA_SPARK_SPEC_JSON).unwrap_or_default();
    let fleet_spec: Value = serde_json::from_str(MCP_FLEET_SPEC_JSON).unwrap_or_default();
    let mut tools = Vec::new();
    let mut seen = std::collections::BTreeSet::new();
    for src in [&nvidia_spec, &fleet_spec] {
        if let Some(arr) = src.get("tools").and_then(Value::as_array) {
            for t in arr {
                if let Some(name) = t.get("name").and_then(Value::as_str) {
                    if seen.insert(name.to_string()) {
                        tools.push(t.clone());
                    }
                }
            }
        }
    }
    json!({ "tools": tools })
}

fn has_parent_traversal(path: &Path) -> bool {
    path.components().any(|c| matches!(c, Component::ParentDir))
}

fn contains_sensitive_segment(path: &Path) -> bool {
    path.components().any(|c| {
        if let Component::Normal(os) = c {
            let lower = os.to_string_lossy().to_ascii_lowercase();
            matches!(
                lower.as_str(),
                ".git" | ".keystore" | ".env" | "daemon_session.token"
            )
        } else {
            false
        }
    })
}

/// Validates that `raw_photo_path` contains no traversal (`..`), resides strictly inside
/// `workspace_root` or `vault_dir` uploads, carries an image extension, and is `<= 16 MiB`.
fn resolve_confined_photo_path(
    workspace_root: &Path,
    vault_dir: &Path,
    raw_photo_path: &str,
) -> Result<PathBuf, String> {
    let trimmed = raw_photo_path.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err("PHOTO_PATH_INVALID: empty or NUL byte".to_string());
    }
    let candidate = Path::new(trimmed);
    if has_parent_traversal(candidate) || contains_sensitive_segment(candidate) {
        return Err(
            "PHOTO_PATH_TRAVERSAL_BLOCKED: '..' or sensitive segment forbidden".to_string(),
        );
    }
    let ext_ok = candidate
        .extension()
        .and_then(|s| s.to_str())
        .is_some_and(|e| {
            matches!(
                e.to_ascii_lowercase().as_str(),
                "png" | "jpg" | "jpeg" | "webp" | "bmp"
            )
        });
    if !ext_ok {
        return Err("PHOTO_PATH_EXTENSION_BLOCKED: only png/jpg/jpeg/webp/bmp allowed".to_string());
    }

    let joined = if candidate.is_absolute() {
        candidate.to_path_buf()
    } else {
        workspace_root.join(candidate)
    };
    let canon_target = fs::canonicalize(&joined)
        .map_err(|e| format!("PHOTO_READ_ERR:cannot resolve target ({e})"))?;
    if contains_sensitive_segment(&canon_target) {
        return Err("PHOTO_PATH_SENSITIVE_BLOCKED".to_string());
    }

    let allowed_roots: [PathBuf; 3] = [
        workspace_root.join("data").join("uploads"),
        vault_dir.to_path_buf(),
        workspace_root.to_path_buf(),
    ];
    let within_allowed = allowed_roots.iter().any(|root| {
        fs::canonicalize(root)
            .ok()
            .is_some_and(|canon_root| canon_target.starts_with(&canon_root))
    });
    if !within_allowed {
        return Err(
            "PHOTO_PATH_OUTSIDE_WORKSPACE: external absolute paths are prohibited".to_string(),
        );
    }

    let meta = fs::metadata(&canon_target).map_err(|e| format!("PHOTO_READ_ERR:{e}"))?;
    if !meta.is_file() || meta.len() > 16 * 1024 * 1024 {
        return Err("PHOTO_SIZE_EXCEEDED_OR_NOT_FILE".to_string());
    }
    Ok(canon_target)
}

/// Validates and confines `inputParquet` (within workspace/vault) and `outputParquet`
/// (strictly within `<workspace_root>/data/lakehouse_out`, `<workspace_root>/data/inbox/lakehouse`,
/// or `<vault_dir>/lakehouse_out`) to prevent arbitrary file overwrite via DuckDB `COPY ... TO`.
fn resolve_confined_lakehouse_paths(
    workspace_root: &Path,
    vault_dir: &Path,
    raw_in: &str,
    raw_out: &str,
) -> Result<(PathBuf, PathBuf), String> {
    let in_trim = raw_in.trim();
    let out_trim = raw_out.trim();
    if in_trim.is_empty()
        || out_trim.is_empty()
        || in_trim.contains('\0')
        || out_trim.contains('\0')
    {
        return Err("LAKEHOUSE_PATH_INVALID".to_string());
    }
    let in_cand = Path::new(in_trim);
    let out_cand = Path::new(out_trim);
    if has_parent_traversal(in_cand)
        || has_parent_traversal(out_cand)
        || contains_sensitive_segment(in_cand)
        || contains_sensitive_segment(out_cand)
    {
        return Err("LAKEHOUSE_PATH_TRAVERSAL_BLOCKED".to_string());
    }

    for (label, p) in [("INPUT", in_cand), ("OUTPUT", out_cand)] {
        let is_pq = p
            .extension()
            .and_then(|s| s.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("parquet"));
        if !is_pq {
            return Err(format!("LAKEHOUSE_{label}_EXTENSION_MUST_BE_PARQUET"));
        }
    }

    let in_joined = if in_cand.is_absolute() {
        in_cand.to_path_buf()
    } else {
        workspace_root.join(in_cand)
    };
    let canon_in = fs::canonicalize(&in_joined)
        .map_err(|_| format!("LAKEHOUSE_INPUT_PARQUET_NOT_FOUND:{}", in_joined.display()))?;
    let in_allowed = [workspace_root.to_path_buf(), vault_dir.to_path_buf()]
        .iter()
        .any(|r| {
            fs::canonicalize(r)
                .ok()
                .is_some_and(|cr| canon_in.starts_with(&cr))
        });
    if !in_allowed {
        return Err("LAKEHOUSE_INPUT_OUTSIDE_WORKSPACE".to_string());
    }

    // Confine output strictly to dedicated lakehouse sandbox directories
    let sandbox_dirs = [
        workspace_root.join("data").join("lakehouse_out"),
        workspace_root.join("data").join("inbox").join("lakehouse"),
        vault_dir.join("lakehouse_out"),
    ];
    for sd in &sandbox_dirs {
        let _ = fs::create_dir_all(sd);
    }

    let out_file_name = out_cand
        .file_name()
        .ok_or_else(|| "LAKEHOUSE_OUTPUT_MISSING_FILENAME".to_string())?;
    let out_joined = if out_cand.is_absolute() {
        out_cand.to_path_buf()
    } else if out_cand.parent().is_none_or(|p| p.as_os_str().is_empty()) {
        sandbox_dirs[0].join(out_file_name)
    } else {
        workspace_root.join(out_cand)
    };

    let out_parent = out_joined
        .parent()
        .ok_or_else(|| "LAKEHOUSE_OUTPUT_INVALID_PARENT".to_string())?;
    let _ = fs::create_dir_all(out_parent);
    let canon_out_parent =
        fs::canonicalize(out_parent).map_err(|e| format!("LAKEHOUSE_OUTPUT_SANDBOX_ERR:{e}"))?;

    let out_in_sandbox = sandbox_dirs.iter().any(|sd| {
        fs::canonicalize(sd)
            .ok()
            .is_some_and(|canon_sd| canon_out_parent.starts_with(&canon_sd))
    });
    if !out_in_sandbox {
        return Err(
            "LAKEHOUSE_OUTPUT_OUTSIDE_SANDBOX: outputParquet must reside under data/lakehouse_out, data/inbox/lakehouse, or vault/lakehouse_out".to_string(),
        );
    }

    Ok((canon_in, canon_out_parent.join(out_file_name)))
}

/// Executes any `caelus-mcp-nvidia-spark-core` / `caelus-mcp-fleet-forge` tool call deterministically.
pub fn execute_fleet_mcp_tool(
    tool_name: &str,
    args: &Value,
    workspace_root: &Path,
    vault_dir: &Path,
    vault_secret: &[u8],
) -> Result<Value, String> {
    execute_fleet_mcp_tool_with_vault(
        tool_name,
        args,
        workspace_root,
        vault_dir,
        vault_secret,
        None,
    )
}

/// Executes any fleet MCP tool while reusing an already-open [`EmptyStartFleetVault`] (`Arc<Database>`)
/// when invoked inside `caelus_daemon` so `redb` never raises `DatabaseAlreadyOpen`.
pub fn execute_fleet_mcp_tool_with_vault(
    tool_name: &str,
    args: &Value,
    workspace_root: &Path,
    vault_dir: &Path,
    vault_secret: &[u8],
    existing_vault: Option<&EmptyStartFleetVault>,
) -> Result<Value, String> {
    let now_iso = chrono::Utc::now().to_rfc3339();

    match tool_name {
        "forge_vessel_glb_and_usd" | "forge_vessel_glb" => {
            let imo = args
                .get("imoNumber")
                .and_then(Value::as_u64)
                .ok_or("MISSING_imoNumber")? as u32;
            let arch_str = args
                .get("hullArchetype")
                .and_then(Value::as_str)
                .ok_or("MISSING_hullArchetype")?;
            let arch = HullArchetype::parse_schema_str(arch_str).map_err(|e| e.to_string())?;
            let loa_mm = args
                .get("loaMm")
                .and_then(Value::as_i64)
                .ok_or("MISSING_loaMm")?;
            let beam_mm = args
                .get("beamMm")
                .and_then(Value::as_i64)
                .ok_or("MISSING_beamMm")?;
            let draft_mm = args
                .get("draftMm")
                .and_then(Value::as_i64)
                .ok_or("MISSING_draftMm")?;
            let flip_bow_z = args
                .get("flipBowZ")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let export_usd = args
                .get("exportOpenUsd")
                .and_then(Value::as_bool)
                .unwrap_or(tool_name == "forge_vessel_glb_and_usd");
            let company_id = args
                .get("companyId")
                .and_then(Value::as_str)
                .unwrap_or("unassigned-operator")
                .to_string();
            let brand_color = args
                .get("brandColorHex")
                .and_then(Value::as_str)
                .unwrap_or("#0A3D62")
                .to_string();

            let photo_bytes = match args.get("photoPath").and_then(Value::as_str) {
                Some(p) if !p.trim().is_empty() => {
                    let safe_photo = resolve_confined_photo_path(workspace_root, vault_dir, p)?;
                    Some(fs::read(&safe_photo).map_err(|e| format!("PHOTO_READ_ERR:{e}"))?)
                }
                _ => None,
            };

            let req = ForgeVesselRequest {
                imo_number: imo,
                company_id,
                hull_archetype: arch,
                loa_mm,
                beam_mm,
                draft_mm,
                ukc_mm: args.get("ukcMm").and_then(Value::as_i64).unwrap_or(1_500),
                flip_bow_z,
                brand_color_hex: brand_color,
                accent_color_hex: None,
                export_open_usd: export_usd,
                override_hardware_tier: None,
                homography_quad: None,
                photo_bytes,
                custom_cad_glb_bytes: None,
                observed_at_iso: now_iso,
            };
            let forged = forge_vessel_glb_and_usd(&req).map_err(|e| e.to_string())?;
            Ok(json!({
                "imoNumber": imo,
                "glbSha256": forged.glb_sha256,
                "glbSizeBytes": forged.glb_bytes.len(),
                "glbSourceMode": forged.glb_source_mode,
                "openUsdSha256": forged.open_usd_sha256,
                "openUsdExported": forged.open_usd_usda.is_some(),
                "provenance": forged.provenance,
                "telemetry": forged.telemetry,
            }))
        }
        "verify_ada_spark_safety_gate"
        | "validate_imo_and_berth_envelope"
        | "validate_imo_and_ukc" => {
            let imo_opt = args
                .get("imoNumber")
                .and_then(Value::as_u64)
                .map(|v| v as u32);
            let loa_mm = args
                .get("vesselLoaMm")
                .or_else(|| args.get("loaMm"))
                .and_then(Value::as_i64)
                .ok_or("MISSING_vesselLoaMm")?;
            let beam_mm = args
                .get("vesselBeamMm")
                .or_else(|| args.get("beamMm"))
                .and_then(Value::as_i64)
                .ok_or("MISSING_vesselBeamMm")?;
            let draft_mm = args
                .get("vesselDraftMm")
                .or_else(|| args.get("draftMm"))
                .and_then(Value::as_i64)
                .ok_or("MISSING_vesselDraftMm")?;
            let squat_mm = args.get("squatMm").and_then(Value::as_i64).unwrap_or(0);
            let wave_heave_mm = args.get("waveHeaveMm").and_then(Value::as_i64).unwrap_or(0);
            let berth_max_loa_mm = args
                .get("berthMaxLoaMm")
                .and_then(Value::as_i64)
                .unwrap_or(250_000);
            let berth_max_beam_mm = args
                .get("berthMaxBeamMm")
                .and_then(Value::as_i64)
                .unwrap_or(45_000);
            let port_depth_mm = args
                .get("portDepthMm")
                .and_then(Value::as_i64)
                .unwrap_or(10_000);
            let min_ukc_mm = args
                .get("minUkcMm")
                .and_then(Value::as_i64)
                .unwrap_or(1_500);
            let port_unlocode = args
                .get("portUnLocode")
                .and_then(Value::as_str)
                .unwrap_or("UNKNW");

            let berth_input = SparkBerthUkcInput {
                vessel_loa_mm: loa_mm,
                vessel_beam_mm: beam_mm,
                vessel_draft_mm: draft_mm,
                squat_mm,
                wave_heave_mm,
                berth_max_loa_mm,
                berth_max_beam_mm,
                port_depth_mm,
                min_ukc_mm,
            };
            let mut verdict =
                evaluate_berth_and_imo_via_spark(imo_opt, &berth_input, port_unlocode, &now_iso);

            if let (Some(vis), Some(rec_s), Some(safe_s)) = (
                args.get("visibilityMilliNm").and_then(Value::as_u64),
                args.get("recSpeedCkn").and_then(Value::as_u64),
                args.get("safeSpeedCkn").and_then(Value::as_u64),
            ) {
                let c_ok =
                    spark_verify_colreg19(vis as u32, rec_s as u32, safe_s as u32).unwrap_or(false);
                verdict.colreg19_valid = c_ok;
                verdict.approved = verdict.approved && c_ok;
            }

            serde_json::to_value(&verdict).map_err(|e| e.to_string())
        }
        "upsert_company_profile" => {
            let profile = CompanyProfile {
                company_id: args
                    .get("companyId")
                    .and_then(Value::as_str)
                    .ok_or("MISSING_companyId")?
                    .to_string(),
                legal_name: args
                    .get("legalName")
                    .and_then(Value::as_str)
                    .ok_or("MISSING_legalName")?
                    .to_string(),
                short_code: args
                    .get("shortCode")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                brand_color_hex: args
                    .get("brandColorHex")
                    .and_then(Value::as_str)
                    .ok_or("MISSING_brandColorHex")?
                    .to_string(),
                accent_color_hex: args
                    .get("accentColorHex")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                home_port_un_locode: args
                    .get("homePortUnLocode")
                    .and_then(Value::as_str)
                    .ok_or("MISSING_homePortUnLocode")?
                    .to_string(),
                logo_asset_sha256: args
                    .get("logoAssetSha256")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                agency_license_no: args
                    .get("agencyLicenseNo")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                created_at_iso: now_iso,
            };
            let saved = match existing_vault {
                Some(shared_vault) => shared_vault
                    .upsert_company(profile)
                    .map_err(|e| e.to_string())?,
                None => {
                    let vault = EmptyStartFleetVault::open(vault_dir, vault_secret)
                        .map_err(|e| e.to_string())?;
                    vault.upsert_company(profile).map_err(|e| e.to_string())?
                }
            };
            serde_json::to_value(&saved).map_err(|e| e.to_string())
        }
        "run_spark_rapids_ais_batch" => {
            let in_pq = args
                .get("inputParquet")
                .and_then(Value::as_str)
                .ok_or("MISSING_inputParquet")?;
            let out_pq = args
                .get("outputParquet")
                .and_then(Value::as_str)
                .ok_or("MISSING_outputParquet")?;
            let (safe_in_pq, safe_out_pq) =
                resolve_confined_lakehouse_paths(workspace_root, vault_dir, in_pq, out_pq)?;
            let enable_gpu = args
                .get("enableRapidsGpu")
                .and_then(Value::as_bool)
                .unwrap_or(true);
            let script = workspace_root
                .join("analytics")
                .join("spark_rapids")
                .join("spark_rapids_ais_job.py");
            let res = run_spark_rapids_or_duckdb_ais_batch(
                Some(&script),
                &safe_in_pq,
                &safe_out_pq,
                enable_gpu,
            )?;
            serde_json::to_value(&res).map_err(|e| e.to_string())
        }
        "audit_and_purge_legacy_mocks" | "audit_legacy_mocks" => {
            // Default & standard MCP surface is strictly read-only (`dry_run = true`).
            // File deletion requires explicit `CAELUS_MCP_ALLOW_PURGE=1` + `confirmPurge` token.
            let requested_purge = args.get("dryRun").and_then(Value::as_bool) == Some(false);
            let confirmed = args
                .get("confirmPurge")
                .and_then(Value::as_str)
                .is_some_and(|t| t == "ALLOW_SANDBOX_PURGE")
                && std::env::var("CAELUS_MCP_ALLOW_PURGE").as_deref() == Ok("1");
            if requested_purge && !confirmed {
                return Err(
                    "MCP_PURGE_FORBIDDEN: destructive file purge is disabled on MCP surface (use dryRun: true)".to_string(),
                );
            }
            let dry_run = !(requested_purge && confirmed);
            let rep = audit_and_purge_workspace(workspace_root, dry_run);
            serde_json::to_value(&rep).map_err(|e| e.to_string())
        }
        other => Err(format!("UNKNOWN_FLEET_MCP_TOOL:{other}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mcp_tools_execute_forge_spark_gate_and_workspace_purge_audit() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .and_then(Path::parent)
            .expect("workspace root");
        let tmp_vault =
            std::env::temp_dir().join(format!("caelus_mcp_fleet_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp_vault);

        let forge_res = execute_fleet_mcp_tool(
            "forge_vessel_glb_and_usd",
            &json!({
                "imoNumber": 9552070,
                "hullArchetype": "HSC_CATAMARAN",
                "loaMm": 88000,
                "beamMm": 24000,
                "draftMm": 3600,
                "exportOpenUsd": true
            }),
            root,
            &tmp_vault,
            b"MCP-SECRET",
        )
        .expect("mcp forge");
        assert_eq!(forge_res["openUsdExported"], json!(true));
        assert!(forge_res["glbSizeBytes"].as_u64().unwrap_or(999_999) < 256_000);

        let spark_res = execute_fleet_mcp_tool(
            "verify_ada_spark_safety_gate",
            &json!({
                "imoNumber": 9552070,
                "vesselLoaMm": 88000,
                "vesselBeamMm": 24000,
                "vesselDraftMm": 3600,
                "portDepthMm": 6500,
                "minUkcMm": 1500
            }),
            root,
            &tmp_vault,
            b"MCP-SECRET",
        )
        .expect("mcp spark");
        assert_eq!(spark_res["approved"], json!(true));

        let purge_res = execute_fleet_mcp_tool(
            "audit_and_purge_legacy_mocks",
            &json!({ "dryRun": true }),
            root,
            &tmp_vault,
            b"MCP-SECRET",
        )
        .expect("mcp purge audit");
        assert_eq!(purge_res["passed"], json!(true));
        assert_eq!(purge_res["dryRun"], json!(true));

        // Destructive dryRun:false MUST be rejected on the MCP surface
        assert!(execute_fleet_mcp_tool(
            "audit_and_purge_legacy_mocks",
            &json!({ "dryRun": false }),
            root,
            &tmp_vault,
            b"MCP-SECRET",
        )
        .is_err());

        // photoPath traversal (`..` or non-image Cargo.toml) MUST be blocked
        assert!(execute_fleet_mcp_tool(
            "forge_vessel_glb",
            &json!({
                "imoNumber": 9552070,
                "hullArchetype": "HSC_CATAMARAN",
                "loaMm": 88000,
                "beamMm": 24000,
                "draftMm": 3600,
                "photoPath": "../Cargo.toml"
            }),
            root,
            &tmp_vault,
            b"MCP-SECRET",
        )
        .is_err());

        // DuckDB COPY ... TO outside sandbox MUST be blocked
        assert!(execute_fleet_mcp_tool(
            "run_spark_rapids_ais_batch",
            &json!({
                "inputParquet": "Cargo.toml",
                "outputParquet": "../evil.parquet"
            }),
            root,
            &tmp_vault,
            b"MCP-SECRET",
        )
        .is_err());

        // Shared EmptyStartFleetVault handle upserts company concurrently without DatabaseAlreadyOpen
        let open_vault = EmptyStartFleetVault::open(&tmp_vault, b"MCP-SECRET").expect("open vault");
        let upsert_res = execute_fleet_mcp_tool_with_vault(
            "upsert_company_profile",
            &json!({
                "companyId": "aegean-fast-lines",
                "legalName": "Aegean Fast Ferries S.A.",
                "brandColorHex": "#0A3D62",
                "homePortUnLocode": "TRIZM"
            }),
            root,
            &tmp_vault,
            b"MCP-SECRET",
            Some(&open_vault),
        )
        .expect("shared redb upsert");
        assert_eq!(upsert_res["companyId"], json!("aegean-fast-lines"));

        drop(open_vault);
        let _ = fs::remove_dir_all(&tmp_vault);
    }
}
