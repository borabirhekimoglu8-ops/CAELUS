//! Ada SPARK 2014 Micro-Kernel Bridge (`00_MASTER_PROMPT_CARBON_NVIDIA_SPARK.md` §2).
//!
//! Routes quantized fixed-point safety proposals (`Millimeters`, `CentiKnots`, `MilliNauticalMiles`,
//! and 7-digit IMO numbers) through the formally proven **Ada SPARK** C-ABI micro-kernel
//! (`libcaelus_spark_gate.a`, proven with `gnatprove` Silver/Gold — AoRTE + functional postconditions).
//! On any violation, emits a typed [`CaelusDiagnostic`] (`DiagnosticEvent`) and NEVER raw English prose.

use crate::diagnostics::{CaelusDiagnostic, DiagnosticEvent, ProvenanceEnvelope};
use crate::fixed_point::QuantizedOperationalProposal;
use caelus_spark_gate::{
    is_native_ada_spark_linked, spark_proof_attestation, spark_verify_all_six_gates,
    spark_verify_berth_ukc, spark_verify_colreg19, spark_verify_colreg_rule19, spark_verify_imo,
    spark_verify_sanction_lock, spark_verify_stcw_rest_hours, spark_verify_weather_wave_limit,
    SparkBerthUkcInput, SparkColregRule19Input, SparkProofAttestation, SparkSanctionLockInput,
    SparkSixGatesInput, SparkSixGatesVerdict, SparkStcwRestInput, SparkWeatherWaveInput,
};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SparkSafetyGateVerdict {
    pub approved: bool,
    pub native_ada_spark_linked: bool,
    pub imo_valid: bool,
    pub berth_ukc_valid: bool,
    pub colreg19_valid: bool,
    pub effective_ukc_mm: i64,
    pub diagnostics: Vec<DiagnosticEvent>,
    pub provenance: ProvenanceEnvelope,
}

/// Evaluates an operational proposal through all three Ada SPARK C-ABI safety gates:
/// 1. `caelus_spark_verify_imo`
/// 2. `caelus_spark_verify_berth_ukc`
/// 3. `caelus_spark_verify_colreg19`
#[must_use]
pub fn evaluate_proposal_via_ada_spark(
    proposal: &QuantizedOperationalProposal,
    observed_at_iso: &str,
) -> SparkSafetyGateVerdict {
    let canonical_bytes = serde_json::to_vec(proposal).unwrap_or_default();
    let provenance = ProvenanceEnvelope::seal(
        "ADA_SPARK_KERNEL://caelus_safety_gate",
        observed_at_iso,
        &canonical_bytes,
        vec![
            "caelus_spark_verify_imo".to_string(),
            "caelus_spark_verify_berth_ukc".to_string(),
            "caelus_spark_verify_colreg19".to_string(),
        ],
    );

    let mut diagnostics = Vec::new();

    // 1. IMO Modulo-10 Check-Digit Gate
    let imo_valid = spark_verify_imo(proposal.vessel_imo);
    if !imo_valid {
        diagnostics.push(DiagnosticEvent::from_diagnostic(
            CaelusDiagnostic::SparkImoCheckdigitInvalid {
                imo_candidate: proposal.vessel_imo,
            },
            provenance.clone(),
        ));
    }

    // 2. Berth Geometric & Effective UKC Gate
    let loa_i64 = i64::try_from(proposal.vessel_loa_mm).unwrap_or(i64::MAX);
    let beam_i64 = i64::try_from(proposal.vessel_beam_mm).unwrap_or(i64::MAX);
    let draft_i64 = i64::try_from(proposal.vessel_draft_mm).unwrap_or(i64::MAX);
    let squat_i64 = i64::try_from(proposal.squat_mm).unwrap_or(i64::MAX);
    let heave_i64 = i64::try_from(proposal.wave_heave_mm).unwrap_or(i64::MAX);
    let max_loa_i64 = i64::try_from(proposal.berth_max_loa_mm).unwrap_or(i64::MAX);
    let max_beam_i64 = i64::try_from(proposal.berth_max_beam_mm).unwrap_or(i64::MAX);
    let depth_i64 = i64::try_from(proposal.port_depth_mm).unwrap_or(i64::MAX);
    let min_ukc_i64 = i64::try_from(proposal.min_ukc_mm).unwrap_or(i64::MAX);

    let effective_ukc_mm = i64::try_from(proposal.effective_ukc_mm()).unwrap_or(i64::MIN);
    let berth_input = SparkBerthUkcInput {
        vessel_loa_mm: loa_i64,
        vessel_beam_mm: beam_i64,
        vessel_draft_mm: draft_i64,
        squat_mm: squat_i64,
        wave_heave_mm: heave_i64,
        berth_max_loa_mm: max_loa_i64,
        berth_max_beam_mm: max_beam_i64,
        port_depth_mm: depth_i64,
        min_ukc_mm: min_ukc_i64,
    };
    let berth_ukc_valid = spark_verify_berth_ukc(&berth_input).unwrap_or(false);
    if !berth_ukc_valid {
        diagnostics.push(DiagnosticEvent::from_diagnostic(
            CaelusDiagnostic::SparkBerthUkcRejected {
                vessel_imo: proposal.vessel_imo,
                effective_ukc_mm,
                min_ukc_mm: min_ukc_i64,
                port_unlocode: proposal.port_unlocode.clone(),
            },
            provenance.clone(),
        ));
    }

    // 3. COLREGs Rule 19 Restricted Visibility Speed Gate
    let colreg19_valid = spark_verify_colreg19(
        proposal.visibility_milli_nm,
        proposal.rec_speed_ckn,
        proposal.safe_speed_ckn,
    )
    .unwrap_or(false);
    if !colreg19_valid {
        diagnostics.push(DiagnosticEvent::from_diagnostic(
            CaelusDiagnostic::SparkColreg19Rejected {
                visibility_mnm: proposal.visibility_milli_nm,
                safe_speed_ckn: proposal.safe_speed_ckn,
                rec_speed_ckn: proposal.rec_speed_ckn,
            },
            provenance.clone(),
        ));
    }

    let approved = imo_valid && berth_ukc_valid && colreg19_valid && diagnostics.is_empty();
    SparkSafetyGateVerdict {
        approved,
        native_ada_spark_linked: is_native_ada_spark_linked(),
        imo_valid,
        berth_ukc_valid,
        colreg19_valid,
        effective_ukc_mm,
        diagnostics,
        provenance,
    }
}

/// Standalone fixed-point berth & IMO gate for fleet registration and MCP `verify_ada_spark_safety_gate`.
#[must_use]
pub fn evaluate_berth_and_imo_via_spark(
    imo_number: Option<u32>,
    berth: &SparkBerthUkcInput,
    port_unlocode: &str,
    observed_at_iso: &str,
) -> SparkSafetyGateVerdict {
    let canonical = serde_json::to_vec(&(imo_number, berth, port_unlocode)).unwrap_or_default();
    let provenance = ProvenanceEnvelope::seal(
        "ADA_SPARK_KERNEL://berth_ukc",
        observed_at_iso,
        &canonical,
        vec![
            "caelus_spark_verify_imo".to_string(),
            "caelus_spark_verify_berth_ukc".to_string(),
        ],
    );
    let mut diagnostics = Vec::new();
    let imo_valid = match imo_number {
        Some(imo) => {
            let ok = spark_verify_imo(imo);
            if !ok {
                diagnostics.push(DiagnosticEvent::from_diagnostic(
                    CaelusDiagnostic::SparkImoCheckdigitInvalid { imo_candidate: imo },
                    provenance.clone(),
                ));
            }
            ok
        }
        None => true,
    };

    let effective_ukc_mm = berth
        .port_depth_mm
        .saturating_sub(berth.vessel_draft_mm)
        .saturating_sub(berth.squat_mm)
        .saturating_sub(berth.wave_heave_mm);
    let berth_ukc_valid = spark_verify_berth_ukc(berth).unwrap_or(false);
    if !berth_ukc_valid {
        diagnostics.push(DiagnosticEvent::from_diagnostic(
            CaelusDiagnostic::SparkBerthUkcRejected {
                vessel_imo: imo_number.unwrap_or(0),
                effective_ukc_mm,
                min_ukc_mm: berth.min_ukc_mm,
                port_unlocode: port_unlocode.to_string(),
            },
            provenance.clone(),
        ));
    }

    let approved = imo_valid && berth_ukc_valid && diagnostics.is_empty();
    SparkSafetyGateVerdict {
        approved,
        native_ada_spark_linked: is_native_ada_spark_linked(),
        imo_valid,
        berth_ukc_valid,
        colreg19_valid: true,
        effective_ukc_mm,
        diagnostics,
        provenance,
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SparkSixGateFullEvaluation {
    pub approved: bool,
    pub verdict: SparkSixGatesVerdict,
    pub attestation: SparkProofAttestation,
    pub effective_ukc_mm: i64,
    pub diagnostics: Vec<DiagnosticEvent>,
    pub provenance: ProvenanceEnvelope,
}

/// Evaluates all 6 formally proven Ada SPARK 2014 safety gates (`Verify_Berth_UKC`,
/// `Verify_Colreg_Rule19`, `Verify_IMO`, `Verify_STCW_Rest_Hours`, `Verify_Sanction_Lock`,
/// `Verify_Weather_Wave_Limit`) and emits typed 4-locale [`DiagnosticEvent`]s on any violation.
#[must_use]
pub fn evaluate_all_six_gates_via_ada_spark(
    input: &SparkSixGatesInput,
    port_unlocode: &str,
    observed_at_iso: &str,
) -> SparkSixGateFullEvaluation {
    let canonical = serde_json::to_vec(&(input, port_unlocode)).unwrap_or_default();
    let provenance = ProvenanceEnvelope::seal(
        "ADA_SPARK_KERNEL://caelus_safety_gate_6",
        observed_at_iso,
        &canonical,
        vec![
            "caelus_spark_verify_berth_ukc".to_string(),
            "caelus_spark_verify_colreg_rule19".to_string(),
            "caelus_spark_verify_imo".to_string(),
            "caelus_spark_verify_stcw_rest_hours".to_string(),
            "caelus_spark_verify_sanction_lock".to_string(),
            "caelus_spark_verify_weather_wave_limit".to_string(),
        ],
    );

    let berth_ukc_ok = spark_verify_berth_ukc(&input.berth).unwrap_or(false);
    let colreg_rule19_ok = spark_verify_colreg_rule19(&input.colreg19).unwrap_or(false);
    let imo_ok = spark_verify_imo(input.imo_candidate);
    let stcw_rest_ok = spark_verify_stcw_rest_hours(&input.stcw_rest).unwrap_or(false);
    let sanction_lock_ok = spark_verify_sanction_lock(&input.sanction_lock).unwrap_or(false);
    let weather_wave_ok = spark_verify_weather_wave_limit(&input.weather_wave).unwrap_or(false);

    let verdict = spark_verify_all_six_gates(input).unwrap_or(SparkSixGatesVerdict {
        approved: false,
        berth_ukc_ok,
        colreg_rule19_ok,
        imo_ok,
        stcw_rest_ok,
        sanction_lock_ok,
        weather_wave_ok,
    });

    let effective_ukc_mm = input
        .berth
        .port_depth_mm
        .saturating_sub(input.berth.vessel_draft_mm)
        .saturating_sub(input.berth.squat_mm)
        .saturating_sub(input.berth.wave_heave_mm);

    let mut diagnostics = Vec::new();
    if !verdict.imo_ok {
        diagnostics.push(DiagnosticEvent::from_diagnostic(
            CaelusDiagnostic::SparkImoCheckdigitInvalid {
                imo_candidate: input.imo_candidate,
            },
            provenance.clone(),
        ));
    }
    if !verdict.berth_ukc_ok {
        diagnostics.push(DiagnosticEvent::from_diagnostic(
            CaelusDiagnostic::SparkBerthUkcRejected {
                vessel_imo: input.imo_candidate,
                effective_ukc_mm,
                min_ukc_mm: input.berth.min_ukc_mm,
                port_unlocode: port_unlocode.to_string(),
            },
            provenance.clone(),
        ));
    }
    if !verdict.colreg_rule19_ok {
        diagnostics.push(DiagnosticEvent::from_diagnostic(
            CaelusDiagnostic::SparkColreg19Rejected {
                visibility_mnm: input.colreg19.visibility_mnm,
                safe_speed_ckn: input.colreg19.safe_speed_ckn,
                rec_speed_ckn: input.colreg19.rec_speed_ckn,
            },
            provenance.clone(),
        ));
    }
    if !verdict.stcw_rest_ok {
        diagnostics.push(DiagnosticEvent::from_diagnostic(
            CaelusDiagnostic::SparkStcwRestRejected {
                rest_24h_tenths: input.stcw_rest.rest_24h_tenths,
                rest_7d_tenths: input.stcw_rest.rest_7d_tenths,
                longest_rest_tenths: input.stcw_rest.longest_rest_tenths,
                rest_periods_24h: input.stcw_rest.rest_periods_24h,
            },
            provenance.clone(),
        ));
    }
    if !verdict.sanction_lock_ok {
        diagnostics.push(DiagnosticEvent::from_diagnostic(
            CaelusDiagnostic::SparkSanctionLockActive {
                vessel_imo: input.imo_candidate,
                sanction_flags_mask: input.sanction_lock.flags_mask(),
                ais_gap_minutes: input.sanction_lock.ais_gap_minutes,
            },
            provenance.clone(),
        ));
    }
    if !verdict.weather_wave_ok {
        diagnostics.push(DiagnosticEvent::from_diagnostic(
            CaelusDiagnostic::SparkWeatherWaveRejected {
                hs_mm: input.weather_wave.hs_mm,
                max_hs_mm: input.weather_wave.max_hs_mm,
                wind_ckn: input.weather_wave.wind_ckn,
                max_wind_ckn: input.weather_wave.max_wind_ckn,
            },
            provenance.clone(),
        ));
    }

    let approved = verdict.approved && diagnostics.is_empty();
    SparkSixGateFullEvaluation {
        approved,
        verdict,
        attestation: spark_proof_attestation(),
        effective_ukc_mm,
        diagnostics,
        provenance,
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Lean4NativeGateJsonOutput {
    pub approved: bool,
    pub berth_ukc_ok: bool,
    pub colreg_rule19_ok: bool,
    pub imo_ok: bool,
    pub stcw_rest_ok: bool,
    pub sanction_lock_ok: bool,
    pub weather_wave_ok: bool,
    pub authority_redaction_ok: bool,
    pub lean4_toolchain: String,
    pub theorems_count: u32,
    pub sorry_count: u32,
    pub axioms_clean: bool,
    pub proof_sha256: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DualKernelSixGateRequest {
    pub berth: SparkBerthUkcInput,
    pub colreg19: SparkColregRule19Input,
    pub imo_candidate: u32,
    pub stcw_rest: SparkStcwRestInput,
    pub sanction_lock: SparkSanctionLockInput,
    pub weather_wave: SparkWeatherWaveInput,
    #[serde(default)]
    pub authority_technical: bool,
    #[serde(default)]
    pub unredacted_secret_count: u32,
    #[serde(default = "default_port_unlocode")]
    pub port_unlocode: String,
}

fn default_port_unlocode() -> String {
    "TRIST".to_string()
}

impl DualKernelSixGateRequest {
    #[must_use]
    pub fn canonical_self_test() -> Self {
        Self {
            berth: SparkBerthUkcInput {
                vessel_loa_mm: 88_000,
                vessel_beam_mm: 24_000,
                vessel_draft_mm: 3_800,
                squat_mm: 350,
                wave_heave_mm: 250,
                berth_max_loa_mm: 120_000,
                berth_max_beam_mm: 30_000,
                port_depth_mm: 6_500,
                min_ukc_mm: 1_500,
            },
            colreg19: SparkColregRule19Input {
                visibility_mnm: 1_500,
                rec_speed_ckn: 2_000,
                safe_speed_ckn: 1_700,
                cpa_mnm: 1_200,
                min_cpa_mnm: 1_000,
                tcpa_seconds: 900,
                min_tcpa_seconds: 600,
            },
            imo_candidate: 9_217_254,
            stcw_rest: SparkStcwRestInput {
                rest_24h_tenths: 110,
                rest_7d_tenths: 800,
                longest_rest_tenths: 65,
                rest_periods_24h: 2,
            },
            sanction_lock: SparkSanctionLockInput {
                ofac_hit: false,
                eu_hit: false,
                un_hit: false,
                uk_hit: false,
                dark_fleet_sts_hit: false,
                ais_gap_minutes: 30,
                max_allowed_gap_minutes: 360,
            },
            weather_wave: SparkWeatherWaveInput {
                hs_mm: 2_100,
                max_hs_mm: 3_500,
                wind_ckn: 2_400,
                max_wind_ckn: 3_500,
            },
            authority_technical: false,
            unredacted_secret_count: 0,
            port_unlocode: "TRIST".to_string(),
        }
    }

    #[must_use]
    pub fn to_spark_input(&self) -> SparkSixGatesInput {
        SparkSixGatesInput {
            berth: self.berth,
            colreg19: self.colreg19,
            imo_candidate: self.imo_candidate,
            stcw_rest: self.stcw_rest,
            sanction_lock: self.sanction_lock,
            weather_wave: self.weather_wave,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DualKernelSixGateReport {
    pub verdict: String,
    pub approved: bool,
    pub cross_check_match: bool,
    pub spark_ada_native: bool,
    pub spark_proof_sha256: String,
    pub spark_attestation: SparkProofAttestation,
    pub spark_verdict: SparkSixGatesVerdict,
    pub lean4_verified: bool,
    pub lean4_proof_sha256: String,
    pub lean4_output: Option<Lean4NativeGateJsonOutput>,
    pub lean4_error: Option<String>,
    pub diagnostics: Vec<DiagnosticEvent>,
    pub provenance: ProvenanceEnvelope,
}

#[must_use]
pub fn discover_lean4_gate_binary(workspace_root: &Path) -> Option<PathBuf> {
    if let Ok(explicit) = std::env::var("CAELUS_LEAN4_GATE_BIN") {
        let p = PathBuf::from(explicit);
        if p.is_file() {
            return Some(p);
        }
    }
    let bin_dir = workspace_root
        .join("verification")
        .join("lean4")
        .join(".lake")
        .join("build")
        .join("bin");
    for name in ["caelus_lean4_gate.exe", "caelus_lean4_gate"] {
        let cand = bin_dir.join(name);
        if cand.is_file() {
            return Some(cand);
        }
    }
    None
}

/// Invokes the compiled Lean 4 native executable (`caelus_lean4_gate --json <payload>`) and parses its proof report.
pub fn invoke_lean4_native_gate(
    workspace_root: &Path,
    req: &DualKernelSixGateRequest,
) -> Result<Lean4NativeGateJsonOutput, String> {
    let exe = discover_lean4_gate_binary(workspace_root).ok_or_else(|| {
        "LEAN4_GATE_BINARY_NOT_FOUND: run `cd verification/lean4 && lake build`".to_string()
    })?;
    let payload_json = serde_json::json!({
        "vesselLoaMm": req.berth.vessel_loa_mm.max(0),
        "vesselBeamMm": req.berth.vessel_beam_mm.max(0),
        "vesselDraftMm": req.berth.vessel_draft_mm.max(0),
        "squatMm": req.berth.squat_mm.max(0),
        "waveHeaveMm": req.berth.wave_heave_mm.max(0),
        "berthMaxLoaMm": req.berth.berth_max_loa_mm.max(0),
        "berthMaxBeamMm": req.berth.berth_max_beam_mm.max(0),
        "portDepthMm": req.berth.port_depth_mm.max(0),
        "minUkcMm": req.berth.min_ukc_mm.max(0),
        "visibilityMnm": req.colreg19.visibility_mnm,
        "recSpeedCkn": req.colreg19.rec_speed_ckn,
        "safeSpeedCkn": req.colreg19.safe_speed_ckn,
        "cpaMnm": req.colreg19.cpa_mnm,
        "minCpaMnm": req.colreg19.min_cpa_mnm,
        "tcpaSeconds": req.colreg19.tcpa_seconds,
        "minTcpaSeconds": req.colreg19.min_tcpa_seconds,
        "imoCandidate": req.imo_candidate,
        "rest24hTenths": req.stcw_rest.rest_24h_tenths,
        "rest7dTenths": req.stcw_rest.rest_7d_tenths,
        "longestRestTenths": req.stcw_rest.longest_rest_tenths,
        "restPeriods24h": req.stcw_rest.rest_periods_24h,
        "ofacHit": req.sanction_lock.ofac_hit,
        "euHit": req.sanction_lock.eu_hit,
        "unHit": req.sanction_lock.un_hit,
        "ukHit": req.sanction_lock.uk_hit,
        "darkFleetStsHit": req.sanction_lock.dark_fleet_sts_hit,
        "aisGapMinutes": req.sanction_lock.ais_gap_minutes,
        "maxAllowedGapMinutes": req.sanction_lock.max_allowed_gap_minutes,
        "hsMm": req.weather_wave.hs_mm,
        "maxHsMm": req.weather_wave.max_hs_mm,
        "windCkn": req.weather_wave.wind_ckn,
        "maxWindCkn": req.weather_wave.max_wind_ckn,
        "authorityTechnical": req.authority_technical,
        "unredactedSecretCount": req.unredacted_secret_count,
    })
    .to_string();

    let out = Command::new(&exe)
        .arg("--json")
        .arg(&payload_json)
        .output()
        .map_err(|e| format!("LEAN4_GATE_EXEC_ERR:{e}"))?;
    if !out.status.success() {
        return Err(format!(
            "LEAN4_GATE_NONZERO_EXIT:{}",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }
    let stdout_s = String::from_utf8_lossy(&out.stdout);
    let parsed: Lean4NativeGateJsonOutput = serde_json::from_str(stdout_s.trim())
        .map_err(|e| format!("LEAN4_GATE_JSON_PARSE_ERR:{e}"))?;
    if parsed.sorry_count != 0 || !parsed.axioms_clean || parsed.proof_sha256.len() != 64 {
        return Err("LEAN4_GATE_ATTESTATION_INVALID".to_string());
    }
    Ok(parsed)
}

/// Fail-closed Dual-Engine Cross-Verifier executing BOTH Native Ada SPARK 2014 FFI AND
/// compiled Lean 4 `caelus_lean4_gate` across all 6 maritime safety gates.
/// Any mismatch between Ada SPARK and Lean 4 immediately returns `verdict = "BLOCK"`.
#[must_use]
pub fn evaluate_dual_spark_and_lean4_six_gates(
    workspace_root: &Path,
    req: &DualKernelSixGateRequest,
    observed_at_iso: &str,
) -> DualKernelSixGateReport {
    let spark_eval = evaluate_all_six_gates_via_ada_spark(
        &req.to_spark_input(),
        &req.port_unlocode,
        observed_at_iso,
    );
    let mut diagnostics = spark_eval.diagnostics.clone();

    // Negative mm inputs are rejected by SPARK subtype bounds; ensure Lean 4 sees fail-closed match
    let negative_mm = req.berth.vessel_loa_mm < 0
        || req.berth.vessel_beam_mm < 0
        || req.berth.vessel_draft_mm < 0
        || req.berth.squat_mm < 0
        || req.berth.wave_heave_mm < 0
        || req.berth.berth_max_loa_mm < 0
        || req.berth.berth_max_beam_mm < 0
        || req.berth.port_depth_mm < 0
        || req.berth.min_ukc_mm < 0;

    match invoke_lean4_native_gate(workspace_root, req) {
        Ok(lean_out) => {
            let mut cross_check_match = !negative_mm;
            let pairs = [
                (
                    "Verify_Berth_UKC",
                    spark_eval.verdict.berth_ukc_ok,
                    lean_out.berth_ukc_ok,
                ),
                (
                    "Verify_Colreg_Rule19",
                    spark_eval.verdict.colreg_rule19_ok,
                    lean_out.colreg_rule19_ok,
                ),
                ("Verify_IMO", spark_eval.verdict.imo_ok, lean_out.imo_ok),
                (
                    "Verify_STCW_Rest_Hours",
                    spark_eval.verdict.stcw_rest_ok,
                    lean_out.stcw_rest_ok,
                ),
                (
                    "Verify_Sanction_Lock",
                    spark_eval.verdict.sanction_lock_ok,
                    lean_out.sanction_lock_ok,
                ),
                (
                    "Verify_Weather_Wave_Limit",
                    spark_eval.verdict.weather_wave_ok,
                    lean_out.weather_wave_ok,
                ),
            ];
            for (gate_name, s_ok, l_ok) in pairs {
                if s_ok != l_ok {
                    cross_check_match = false;
                    diagnostics.push(DiagnosticEvent::from_diagnostic(
                        CaelusDiagnostic::DualKernelDiscrepancy {
                            gate_name: gate_name.to_string(),
                            spark_verdict: s_ok,
                            lean4_verdict: l_ok,
                        },
                        spark_eval.provenance.clone(),
                    ));
                }
            }

            let approved = spark_eval.attestation.spark_ada_native
                && spark_eval.approved
                && lean_out.approved
                && lean_out.authority_redaction_ok
                && cross_check_match;

            DualKernelSixGateReport {
                verdict: if approved { "ALLOW" } else { "BLOCK" }.to_string(),
                approved,
                cross_check_match,
                spark_ada_native: spark_eval.attestation.spark_ada_native,
                spark_proof_sha256: spark_eval.attestation.proof_sha256.clone(),
                spark_attestation: spark_eval.attestation,
                spark_verdict: spark_eval.verdict,
                lean4_verified: lean_out.sorry_count == 0 && lean_out.axioms_clean,
                lean4_proof_sha256: lean_out.proof_sha256.clone(),
                lean4_output: Some(lean_out),
                lean4_error: None,
                diagnostics,
                provenance: spark_eval.provenance,
            }
        }
        Err(err) => {
            diagnostics.push(DiagnosticEvent::from_diagnostic(
                CaelusDiagnostic::Lean4ProofRejected {
                    theorem_name: "SixGateSafetyEnvelope".to_string(),
                    proposal_sha256: spark_eval.provenance.sha256.clone(),
                },
                spark_eval.provenance.clone(),
            ));
            DualKernelSixGateReport {
                verdict: "BLOCK".to_string(),
                approved: false,
                cross_check_match: false,
                spark_ada_native: spark_eval.attestation.spark_ada_native,
                spark_proof_sha256: spark_eval.attestation.proof_sha256.clone(),
                spark_attestation: spark_eval.attestation,
                spark_verdict: spark_eval.verdict,
                lean4_verified: false,
                lean4_proof_sha256: String::new(),
                lean4_output: None,
                lean4_error: Some(err),
                diagnostics,
                provenance: spark_eval.provenance,
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::z3_maritime_gates::ExportMode;

    #[test]
    fn ada_spark_bridge_approves_safe_proposal_and_emits_typed_i18n_on_violation() {
        let safe = QuantizedOperationalProposal {
            vessel_imo: 9552070,
            port_unlocode: "GRPIR".to_string(),
            vessel_loa_mm: 152_000,
            vessel_beam_mm: 24_500,
            vessel_draft_mm: 6_400,
            squat_mm: 450,
            wave_heave_mm: 350,
            berth_max_loa_mm: 210_000,
            berth_max_beam_mm: 32_000,
            port_depth_mm: 11_000,
            min_ukc_mm: 1_500,
            visibility_milli_nm: 1_500,
            rec_speed_ckn: 2_000,
            safe_speed_ckn: 1_700,
            daily_nav_tenths_hr: 80,
            bridge_watches: 2,
            export_mode: ExportMode::InternalCommercial,
            export_fields: vec![],
        };
        let v_ok = evaluate_proposal_via_ada_spark(&safe, "2026-12-02T12:00:00Z");
        assert!(v_ok.approved);
        assert!(v_ok.diagnostics.is_empty());

        let mut bad = safe;
        bad.vessel_imo = 9552071; // bad check digit
        bad.vessel_draft_mm = 9_500; // UKC 700 mm < 1500 mm
        bad.safe_speed_ckn = 1_850; // > 0.85 * 2000 = 1700
        let v_bad = evaluate_proposal_via_ada_spark(&bad, "2026-12-02T12:01:00Z");
        assert!(!v_bad.approved);
        assert_eq!(v_bad.diagnostics.len(), 3);
        assert_eq!(
            v_bad.diagnostics[0].diagnostic.i18n_key(),
            "diag-spark-imo-checkdigit-invalid"
        );
        assert_eq!(
            v_bad.diagnostics[1].diagnostic.i18n_key(),
            "diag-spark-berth-ukc-rejected"
        );
        assert_eq!(
            v_bad.diagnostics[2].diagnostic.i18n_key(),
            "diag-spark-colreg19-rejected"
        );
    }

    #[test]
    fn dual_ada_spark_and_lean4_six_gates_cross_verify_in_lockstep() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .and_then(Path::parent)
            .expect("workspace root");
        let safe_req = DualKernelSixGateRequest::canonical_self_test();
        let rep_ok =
            evaluate_dual_spark_and_lean4_six_gates(root, &safe_req, "2026-12-08T12:00:00Z");
        assert_eq!(rep_ok.verdict, "ALLOW");
        assert!(rep_ok.approved);
        assert!(rep_ok.cross_check_match);
        assert!(rep_ok.spark_ada_native);
        assert!(rep_ok.lean4_verified);
        assert_eq!(rep_ok.spark_proof_sha256.len(), 64);
        assert_eq!(rep_ok.lean4_proof_sha256.len(), 64);

        let mut ofac_req = safe_req.clone();
        ofac_req.sanction_lock.ofac_hit = true;
        let rep_ofac =
            evaluate_dual_spark_and_lean4_six_gates(root, &ofac_req, "2026-12-08T12:01:00Z");
        assert_eq!(rep_ofac.verdict, "BLOCK");
        assert!(!rep_ofac.approved);
        assert!(rep_ofac.cross_check_match); // Both SPARK and Lean 4 agree on BLOCK!

        let mut storm_req = safe_req;
        storm_req.weather_wave.hs_mm = 4_800;
        let rep_storm =
            evaluate_dual_spark_and_lean4_six_gates(root, &storm_req, "2026-12-08T12:02:00Z");
        assert_eq!(rep_storm.verdict, "BLOCK");
        assert!(!rep_storm.approved);
        assert!(rep_storm.cross_check_match);
    }
}
