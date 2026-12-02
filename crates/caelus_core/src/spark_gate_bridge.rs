//! Ada SPARK 2014 Micro-Kernel Bridge (`00_MASTER_PROMPT_CARBON_NVIDIA_SPARK.md` §2).
//!
//! Routes quantized fixed-point safety proposals (`Millimeters`, `CentiKnots`, `MilliNauticalMiles`,
//! and 7-digit IMO numbers) through the formally proven **Ada SPARK** C-ABI micro-kernel
//! (`libcaelus_spark_gate.a`, proven with `gnatprove` Silver/Gold — AoRTE + functional postconditions).
//! On any violation, emits a typed [`CaelusDiagnostic`] (`DiagnosticEvent`) and NEVER raw English prose.

use crate::diagnostics::{CaelusDiagnostic, DiagnosticEvent, ProvenanceEnvelope};
use crate::fixed_point::QuantizedOperationalProposal;
use caelus_spark_gate::{
    is_native_ada_spark_linked, spark_verify_berth_ukc, spark_verify_colreg19, spark_verify_imo,
    SparkBerthUkcInput,
};
use serde::{Deserialize, Serialize};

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
}
