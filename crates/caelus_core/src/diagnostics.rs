//! Typed Diagnostic & Provenance Contract for Zero-Missing i18n (`CARBON -> NEON`).
//!
//! RULE: Never return raw English prose from Rust, WASM, Z3, TLA+, or Lean 4 verifiers.
//! Every variant of [`CaelusDiagnostic`] maps 1:1 to a Fluent (`.ftl`) message ID in
//! `schemas/diagnostic_keys.json` (`tr-TR`, `en-US`, `el-GR`, `fr-FR`).

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

pub const DIAGNOSTIC_KEYS_SCHEMA_JSON: &str = include_str!("../../../schemas/diagnostic_keys.json");

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProvenanceEnvelope {
    /// Canonical data origin URI, e.g. `"LIVE_TELEMETRY://ais"` or `"USER_VAULT://inbox/contracts"`.
    pub source_uri: String,
    /// RFC 3339 UTC timestamp supplied by deterministic monotonic/virtual clock or verified frame.
    pub observed_at_iso: String,
    /// Hex-encoded SHA-256 of canonical payload bytes.
    pub sha256: String,
    /// Ordered deterministic computation trace.
    pub formula_chain: Vec<String>,
}

impl ProvenanceEnvelope {
    #[must_use]
    pub fn seal(
        source_uri: impl Into<String>,
        observed_at_iso: impl Into<String>,
        canonical_payload: &[u8],
        formula_chain: Vec<String>,
    ) -> Self {
        let sha256 = hex::encode(Sha256::digest(canonical_payload));
        Self {
            source_uri: source_uri.into(),
            observed_at_iso: observed_at_iso.into(),
            sha256,
            formula_chain,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Severity {
    Info,
    Advisory,
    FailClosedHalt,
}

/// Every variant maps 1:1 to a Fluent (`.ftl`) message ID in NEON's i18n bundle.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "i18nKey", content = "params")]
pub enum CaelusDiagnostic {
    #[serde(rename = "diag-z3-berth-loa-exceeded")]
    Z3BerthLoaExceeded {
        vessel_imo: u32,
        vessel_loa_m: f64,
        berth_max_loa_m: f64,
        port_unlocode: String,
    },
    #[serde(rename = "diag-z3-ukc-below-minimum")]
    Z3UkcBelowMinimum {
        effective_ukc_m: f64,
        required_min_ukc_m: f64,
        port_unlocode: String,
    },
    #[serde(rename = "diag-colreg-rule19-visibility")]
    ColregRule19Visibility {
        visibility_nm: f64,
        threshold_nm: f64,
        recommended_safe_speed_kn: f64,
    },
    #[serde(rename = "diag-stcw-double-watch-required")]
    StcwDoubleWatchRequired {
        daily_nav_hours: f64,
        stcw_limit_hours: f64,
    },
    #[serde(rename = "diag-fail-closed-data-missing")]
    FailClosedDataMissing {
        module_id: String,
        required_source: String,
    },
    #[serde(rename = "diag-vault-hash-tamper-detected")]
    VaultHashTamperDetected {
        record_id: String,
        expected_sha256: String,
        actual_sha256: String,
    },
    #[serde(rename = "diag-lean4-proof-rejected")]
    Lean4ProofRejected {
        theorem_name: String,
        proposal_sha256: String,
    },
    #[serde(rename = "diag-lean4-kernel-timeout")]
    Lean4KernelTimeout {
        theorem_name: String,
        timeout_ms: u64,
    },
    #[serde(rename = "diag-crypto-signature-invalid")]
    CryptoSignatureInvalid {
        record_id: String,
        merkle_height: u64,
    },
    #[serde(rename = "diag-tla-trace-invariant-breach")]
    TlaTraceInvariantBreach {
        invariant_name: String,
        state_step: u64,
    },
    #[serde(rename = "diag-spark-berth-ukc-rejected")]
    SparkBerthUkcRejected {
        vessel_imo: u32,
        effective_ukc_mm: i64,
        min_ukc_mm: i64,
        port_unlocode: String,
    },
    #[serde(rename = "diag-spark-colreg19-rejected")]
    SparkColreg19Rejected {
        visibility_mnm: u32,
        safe_speed_ckn: u32,
        rec_speed_ckn: u32,
    },
    #[serde(rename = "diag-spark-imo-checkdigit-invalid")]
    SparkImoCheckdigitInvalid { imo_candidate: u32 },
    #[serde(rename = "diag-spark-stcw-rest-rejected")]
    SparkStcwRestRejected {
        rest_24h_tenths: u32,
        rest_7d_tenths: u32,
        longest_rest_tenths: u32,
        rest_periods_24h: u32,
    },
    #[serde(rename = "diag-spark-sanction-lock-active")]
    SparkSanctionLockActive {
        vessel_imo: u32,
        sanction_flags_mask: u32,
        ais_gap_minutes: u32,
    },
    #[serde(rename = "diag-spark-weather-wave-rejected")]
    SparkWeatherWaveRejected {
        hs_mm: u32,
        max_hs_mm: u32,
        wind_ckn: u32,
        max_wind_ckn: u32,
    },
    #[serde(rename = "diag-dual-kernel-discrepancy")]
    DualKernelDiscrepancy {
        gate_name: String,
        spark_verdict: bool,
        lean4_verdict: bool,
    },
}

impl CaelusDiagnostic {
    pub const ALL_I18N_KEYS: [&'static str; 17] = [
        "diag-z3-berth-loa-exceeded",
        "diag-z3-ukc-below-minimum",
        "diag-colreg-rule19-visibility",
        "diag-stcw-double-watch-required",
        "diag-fail-closed-data-missing",
        "diag-vault-hash-tamper-detected",
        "diag-lean4-proof-rejected",
        "diag-lean4-kernel-timeout",
        "diag-crypto-signature-invalid",
        "diag-tla-trace-invariant-breach",
        "diag-spark-berth-ukc-rejected",
        "diag-spark-colreg19-rejected",
        "diag-spark-imo-checkdigit-invalid",
        "diag-spark-stcw-rest-rejected",
        "diag-spark-sanction-lock-active",
        "diag-spark-weather-wave-rejected",
        "diag-dual-kernel-discrepancy",
    ];

    #[must_use]
    pub const fn i18n_key(&self) -> &'static str {
        match self {
            Self::Z3BerthLoaExceeded { .. } => "diag-z3-berth-loa-exceeded",
            Self::Z3UkcBelowMinimum { .. } => "diag-z3-ukc-below-minimum",
            Self::ColregRule19Visibility { .. } => "diag-colreg-rule19-visibility",
            Self::StcwDoubleWatchRequired { .. } => "diag-stcw-double-watch-required",
            Self::FailClosedDataMissing { .. } => "diag-fail-closed-data-missing",
            Self::VaultHashTamperDetected { .. } => "diag-vault-hash-tamper-detected",
            Self::Lean4ProofRejected { .. } => "diag-lean4-proof-rejected",
            Self::Lean4KernelTimeout { .. } => "diag-lean4-kernel-timeout",
            Self::CryptoSignatureInvalid { .. } => "diag-crypto-signature-invalid",
            Self::TlaTraceInvariantBreach { .. } => "diag-tla-trace-invariant-breach",
            Self::SparkBerthUkcRejected { .. } => "diag-spark-berth-ukc-rejected",
            Self::SparkColreg19Rejected { .. } => "diag-spark-colreg19-rejected",
            Self::SparkImoCheckdigitInvalid { .. } => "diag-spark-imo-checkdigit-invalid",
            Self::SparkStcwRestRejected { .. } => "diag-spark-stcw-rest-rejected",
            Self::SparkSanctionLockActive { .. } => "diag-spark-sanction-lock-active",
            Self::SparkWeatherWaveRejected { .. } => "diag-spark-weather-wave-rejected",
            Self::DualKernelDiscrepancy { .. } => "diag-dual-kernel-discrepancy",
        }
    }

    #[must_use]
    pub const fn default_severity(&self) -> Severity {
        match self {
            Self::FailClosedDataMissing { .. } => Severity::Advisory,
            Self::Z3BerthLoaExceeded { .. }
            | Self::Z3UkcBelowMinimum { .. }
            | Self::ColregRule19Visibility { .. }
            | Self::StcwDoubleWatchRequired { .. }
            | Self::VaultHashTamperDetected { .. }
            | Self::Lean4ProofRejected { .. }
            | Self::Lean4KernelTimeout { .. }
            | Self::CryptoSignatureInvalid { .. }
            | Self::TlaTraceInvariantBreach { .. }
            | Self::SparkBerthUkcRejected { .. }
            | Self::SparkColreg19Rejected { .. }
            | Self::SparkImoCheckdigitInvalid { .. }
            | Self::SparkStcwRestRejected { .. }
            | Self::SparkSanctionLockActive { .. }
            | Self::SparkWeatherWaveRejected { .. }
            | Self::DualKernelDiscrepancy { .. } => Severity::FailClosedHalt,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticEvent {
    pub severity: Severity,
    pub diagnostic: CaelusDiagnostic,
    pub provenance: ProvenanceEnvelope,
}

impl DiagnosticEvent {
    #[must_use]
    pub fn from_diagnostic(diagnostic: CaelusDiagnostic, provenance: ProvenanceEnvelope) -> Self {
        let severity = diagnostic.default_severity();
        Self {
            severity,
            diagnostic,
            provenance,
        }
    }

    #[must_use]
    pub const fn is_fail_closed_halt(&self) -> bool {
        matches!(self.severity, Severity::FailClosedHalt)
    }
}

/// Verifies that every variant of [`CaelusDiagnostic`] is registered in `schemas/diagnostic_keys.json`
/// with complete Fluent localization coverage for `tr-TR`, `en-US`, `el-GR`, and `fr-FR`.
pub fn verify_diagnostic_i18n_registry() -> Result<usize, &'static str> {
    let parsed: serde_json::Value = serde_json::from_str(DIAGNOSTIC_KEYS_SCHEMA_JSON)
        .map_err(|_| "DIAG_SCHEMA_PARSE_FAILURE")?;
    let keys_obj = parsed
        .get("keys")
        .and_then(serde_json::Value::as_object)
        .ok_or("DIAG_SCHEMA_MISSING_KEYS_MAP")?;

    let required_locales = ["tr-TR", "en-US", "el-GR", "fr-FR"];
    for expected_key in CaelusDiagnostic::ALL_I18N_KEYS {
        let entry = keys_obj
            .get(expected_key)
            .ok_or("DIAG_SCHEMA_MISSING_VARIANT_KEY")?;
        let fluent = entry
            .get("fluent")
            .and_then(serde_json::Value::as_object)
            .ok_or("DIAG_SCHEMA_MISSING_FLUENT_BUNDLE")?;
        for loc in required_locales {
            let msg = fluent
                .get(loc)
                .and_then(serde_json::Value::as_str)
                .ok_or("DIAG_SCHEMA_MISSING_LOCALE_TRANSLATION")?;
            if msg.trim().is_empty() {
                return Err("DIAG_SCHEMA_EMPTY_LOCALE_TRANSLATION");
            }
        }
    }
    Ok(CaelusDiagnostic::ALL_I18N_KEYS.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn diagnostic_i18n_registry_covers_all_variants_and_four_locales() -> Result<(), &'static str> {
        let count = verify_diagnostic_i18n_registry()?;
        assert_eq!(count, 17);

        let prov = ProvenanceEnvelope::seal(
            "USER_VAULT://inbox/contracts",
            "2026-12-02T12:00:00Z",
            b"m38-empty",
            vec!["inbox::scan_contracts".to_string()],
        );
        let evt = DiagnosticEvent::from_diagnostic(
            CaelusDiagnostic::FailClosedDataMissing {
                module_id: "M38".to_string(),
                required_source: "USER_VAULT://inbox/contracts".to_string(),
            },
            prov.clone(),
        );
        let json = serde_json::to_string(&evt).map_err(|_| "serialize_err")?;
        assert!(json.contains(r#""i18nKey":"diag-fail-closed-data-missing""#));
        assert!(json.contains(r#""severity":"ADVISORY""#));
        assert!(json.contains(r#""sourceUri":"USER_VAULT://inbox/contracts""#));

        let lean_evt = DiagnosticEvent::from_diagnostic(
            CaelusDiagnostic::Lean4ProofRejected {
                theorem_name: "BerthSafetyEnvelope".to_string(),
                proposal_sha256: "abc123".to_string(),
            },
            prov,
        );
        assert!(lean_evt.is_fail_closed_halt());
        assert_eq!(lean_evt.diagnostic.i18n_key(), "diag-lean4-proof-rejected");
        Ok(())
    }
}
