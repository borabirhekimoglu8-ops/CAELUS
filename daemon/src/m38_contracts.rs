//! `M38` (`AUTH-CONTRACT`) Deterministic Local Inbox Contract Validator & `M31` Redactor
//! (`schemas/m38_contract_schema.json`).
//!
//! Remains `None` (`VERI YOK` / `diag-fail-closed-data-missing`) until at least one valid JSON
//! contract in `inbox/contracts/` passes schema validation and is SHA-256 sealed.

use caelus_core::diagnostics::{CaelusDiagnostic, DiagnosticEvent, ProvenanceEnvelope};
use caelus_core::ontology::{validate_iso3166_alpha2, validate_unlocode};
use caelus_core::z3_maritime_gates::{CommercialSecretFieldState, ExportMode};
use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum CounterpartyRole {
    PortAgency,
    TerminalOperator,
    BunkerSupplier,
    PiClub,
    OtaPartner,
}

/// Exact Rust representation of `schemas/m38_contract_schema.json` (`additionalProperties: false`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct M38ContractRecord {
    pub contract_id: String,
    pub counterparty_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub counterparty_role: Option<CounterpartyRole>,
    pub port_un_locode: String,
    pub jurisdiction_iso3166: String,
    pub effective_date_iso: String,
    pub expiry_date_iso: String,
    pub notice_period_days: u16,
    #[serde(default)]
    pub auto_renew: bool,
    pub commercial_secret: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_document_sha256: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VerifiedM38Contract {
    pub record: M38ContractRecord,
    pub provenance: ProvenanceEnvelope,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct M38ModuleSnapshot {
    /// `None` (`VERI YOK`) until `>= 1` valid contract passes `m38_contract_schema.json`.
    pub contracts: Option<Vec<VerifiedM38Contract>>,
    pub diagnostics: Vec<DiagnosticEvent>,
}

/// Validates an M38 JSON payload strictly against `schemas/m38_contract_schema.json`.
#[allow(clippy::result_large_err)]
pub fn validate_m38_contract_bytes(
    raw_bytes: &[u8],
    source_uri: &str,
    observed_at_iso: &str,
) -> Result<VerifiedM38Contract, DiagnosticEvent> {
    let make_missing = |reason_code: &str| {
        let prov = ProvenanceEnvelope::seal(
            source_uri,
            observed_at_iso,
            raw_bytes,
            vec![
                "daemon::m38_contracts::validate_m38_contract_bytes".to_string(),
                reason_code.to_string(),
            ],
        );
        DiagnosticEvent::from_diagnostic(
            CaelusDiagnostic::FailClosedDataMissing {
                module_id: "M38".to_string(),
                required_source: source_uri.to_string(),
            },
            prov,
        )
    };

    // Verify required keys exist explicitly in raw JSON object (since `commercialSecret` is required even if bool)
    let raw_val: serde_json::Value =
        serde_json::from_slice(raw_bytes).map_err(|_| make_missing("M38_INVALID_JSON"))?;
    let Some(obj) = raw_val.as_object() else {
        return Err(make_missing("M38_NOT_OBJECT"));
    };
    for req_key in [
        "contractId",
        "counterpartyName",
        "portUnLocode",
        "jurisdictionIso3166",
        "effectiveDateIso",
        "expiryDateIso",
        "noticePeriodDays",
        "commercialSecret",
    ] {
        if !obj.contains_key(req_key) {
            return Err(make_missing("M38_MISSING_REQUIRED_FIELD"));
        }
    }

    let mut rec: M38ContractRecord =
        serde_json::from_slice(raw_bytes).map_err(|_| make_missing("M38_SCHEMA_VIOLATION"))?;

    let cid_len = rec.contract_id.chars().count();
    if !(3..=64).contains(&cid_len) {
        return Err(make_missing("M38_CONTRACT_ID_LEN"));
    }
    if rec.counterparty_name.chars().count() < 2 {
        return Err(make_missing("M38_COUNTERPARTY_NAME_LEN"));
    }
    if validate_unlocode(&rec.port_un_locode).is_err() {
        return Err(make_missing("M38_PORT_UNLOCODE_PATTERN"));
    }
    if validate_iso3166_alpha2(&rec.jurisdiction_iso3166).is_err() {
        return Err(make_missing("M38_ISO3166_PATTERN"));
    }
    let eff_date = NaiveDate::parse_from_str(&rec.effective_date_iso, "%Y-%m-%d")
        .map_err(|_| make_missing("M38_EFFECTIVE_DATE_FORMAT"))?;
    let exp_date = NaiveDate::parse_from_str(&rec.expiry_date_iso, "%Y-%m-%d")
        .map_err(|_| make_missing("M38_EXPIRY_DATE_FORMAT"))?;
    if exp_date < eff_date {
        return Err(make_missing("M38_EXPIRY_BEFORE_EFFECTIVE"));
    }
    if rec.notice_period_days > 365 {
        return Err(make_missing("M38_NOTICE_PERIOD_MAX_365"));
    }
    if let Some(ref doc_sha) = rec.source_document_sha256 {
        let valid_hex = doc_sha.len() == 64
            && doc_sha
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
        if !valid_hex {
            return Err(make_missing("M38_SOURCE_SHA256_PATTERN"));
        }
    } else {
        rec.source_document_sha256 = Some(hex::encode(Sha256::digest(raw_bytes)));
    }

    let provenance = ProvenanceEnvelope::seal(
        source_uri,
        observed_at_iso,
        raw_bytes,
        vec![
            "m38_schema_v1_validate".to_string(),
            "sha256_seal".to_string(),
        ],
    );
    Ok(VerifiedM38Contract {
        record: rec,
        provenance,
    })
}

/// Applies the `M31` Commercial Secret Redaction Gate when exporting in `AUTHORITY_TECHNICAL` mode,
/// returning the redacted record and Z3 secret-field state witnesses.
#[must_use]
pub fn apply_m31_redaction(
    contract: &VerifiedM38Contract,
    mode: ExportMode,
) -> (VerifiedM38Contract, Vec<CommercialSecretFieldState>) {
    let mut cloned = contract.clone();
    let mut secret_states = Vec::new();
    if cloned.record.commercial_secret {
        if mode == ExportMode::AuthorityTechnical {
            cloned.record.counterparty_name = "[REDACTED_M31]".to_string();
            secret_states.push(CommercialSecretFieldState {
                field_key: format!("m38.{}.counterpartyName", cloned.record.contract_id),
                is_redacted: true,
            });
        } else {
            secret_states.push(CommercialSecretFieldState {
                field_key: format!("m38.{}.counterpartyName", cloned.record.contract_id),
                is_redacted: false,
            });
        }
    }
    (cloned, secret_states)
}

/// Scans `contracts_dir` (`inbox/contracts/`) deterministically (sorted by filename).
/// Remains `None` (`VERI YOK`) until at least 1 valid `.json` contract is verified.
#[must_use]
pub fn scan_m38_contracts_dir(contracts_dir: &Path, observed_at_iso: &str) -> M38ModuleSnapshot {
    let mut verified = Vec::new();
    let mut diagnostics = Vec::new();

    if let Ok(entries) = fs::read_dir(contracts_dir) {
        let mut paths: Vec<_> = entries.flatten().map(|e| e.path()).collect();
        paths.sort();
        for p in paths {
            if p.extension().and_then(|s| s.to_str()) != Some("json") {
                continue;
            }
            let uri = format!(
                "USER_VAULT://inbox/contracts/{}",
                p.file_name().and_then(|n| n.to_str()).unwrap_or("unknown")
            );
            match fs::read(&p) {
                Ok(bytes) => match validate_m38_contract_bytes(&bytes, &uri, observed_at_iso) {
                    Ok(item) => verified.push(item),
                    Err(diag) => diagnostics.push(diag),
                },
                Err(_) => {
                    let prov = ProvenanceEnvelope::seal(
                        &uri,
                        observed_at_iso,
                        b"",
                        vec!["fs_read_failed".to_string()],
                    );
                    diagnostics.push(DiagnosticEvent::from_diagnostic(
                        CaelusDiagnostic::FailClosedDataMissing {
                            module_id: "M38".to_string(),
                            required_source: uri,
                        },
                        prov,
                    ));
                }
            }
        }
    }

    if verified.is_empty() {
        if diagnostics.is_empty() {
            let prov = ProvenanceEnvelope::seal(
                "USER_VAULT://inbox/contracts",
                observed_at_iso,
                b"empty",
                vec!["scan_m38_contracts_dir".to_string()],
            );
            diagnostics.push(DiagnosticEvent::from_diagnostic(
                CaelusDiagnostic::FailClosedDataMissing {
                    module_id: "M38".to_string(),
                    required_source: "USER_VAULT://inbox/contracts".to_string(),
                },
                prov,
            ));
        }
        M38ModuleSnapshot {
            contracts: None,
            diagnostics,
        }
    } else {
        M38ModuleSnapshot {
            contracts: Some(verified),
            diagnostics,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn m38_stays_none_until_valid_contract_and_enforces_m31_redaction() {
        let empty_snap = scan_m38_contracts_dir(
            Path::new("nonexistent_inbox_contracts_test_dir"),
            "2026-12-02T12:00:00Z",
        );
        assert!(empty_snap.contracts.is_none());
        assert_eq!(
            empty_snap.diagnostics[0].diagnostic.i18n_key(),
            "diag-fail-closed-data-missing"
        );

        let good_json = br#"{
            "contractId": "CTR-GRPIR-2026-01",
            "counterpartyName": "Piraeus Maritime Agency SA",
            "counterpartyRole": "PORT_AGENCY",
            "portUnLocode": "GRPIR",
            "jurisdictionIso3166": "GR",
            "effectiveDateIso": "2026-01-01",
            "expiryDateIso": "2027-01-01",
            "noticePeriodDays": 60,
            "autoRenew": true,
            "commercialSecret": true
        }"#;
        let verified = validate_m38_contract_bytes(
            good_json,
            "USER_VAULT://inbox/contracts/ctr01.json",
            "2026-12-02T12:00:00Z",
        );
        assert!(verified.is_ok());
        if let Ok(v) = verified {
            let (redacted, states) = apply_m31_redaction(&v, ExportMode::AuthorityTechnical);
            assert_eq!(redacted.record.counterparty_name, "[REDACTED_M31]");
            assert!(states[0].is_redacted);
        }

        // Rogue additional property must fail closed (`additionalProperties: false`)
        let rogue_json = br#"{
            "contractId": "CTR-GRPIR-2026-02",
            "counterpartyName": "Agency",
            "portUnLocode": "GRPIR",
            "jurisdictionIso3166": "GR",
            "effectiveDateIso": "2026-01-01",
            "expiryDateIso": "2027-01-01",
            "noticePeriodDays": 30,
            "commercialSecret": false,
            "rogueField": 123
        }"#;
        assert!(validate_m38_contract_bytes(
            rogue_json,
            "USER_VAULT://inbox/contracts/rogue.json",
            "2026-12-02T12:00:00Z"
        )
        .is_err());
    }
}
