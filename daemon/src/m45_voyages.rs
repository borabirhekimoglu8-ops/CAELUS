//! `M45` (`WRK-DIFF`) Deterministic Actual Voyage CSV Validator & Scenario Variance Engine
//! (`schemas/m45_actual_voyage_csv_spec.json` & `03_VERIFICATION_AND_DST_SPEC.md` §3 F2).
//!
//! Enforces atomic all-or-nothing CSV ingestion: any truncated row, missing header, invalid
//! 7-digit IMO check-digit, invalid UN/LOCODE, `arrival <= departure`, or negative metric
//! rejects the file with `diag-fail-closed-data-missing` and ZERO partial state mutation.

use caelus_core::diagnostics::{CaelusDiagnostic, DiagnosticEvent, ProvenanceEnvelope};
use caelus_core::ontology::validate_unlocode;
use caelus_core::units::{rfc3339_to_epoch_ms, validate_imo_number};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

pub const REQUIRED_M45_HEADERS: [&str; 12] = [
    "voyage_id",
    "scenario_id",
    "imo_number",
    "origin_unlocode",
    "dest_unlocode",
    "departure_utc_iso",
    "arrival_utc_iso",
    "actual_pax",
    "actual_vehicles",
    "actual_fuel_mt",
    "actual_port_dues_eur",
    "actual_gross_revenue_eur",
];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlannedCorridorScenario {
    pub scenario_id: String,
    pub planned_pax: u32,
    pub planned_duration_min: f64,
    pub planned_fuel_mt: f64,
    pub bunker_price_eur_per_mt: f64,
    pub planned_net_margin_eur: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct M45ActualVoyageRow {
    pub voyage_id: String,
    pub scenario_id: String,
    pub imo_number: u32,
    pub origin_unlocode: String,
    pub dest_unlocode: String,
    pub departure_utc_iso: String,
    pub arrival_utc_iso: String,
    pub departure_epoch_ms: i64,
    pub arrival_epoch_ms: i64,
    pub actual_pax: u32,
    pub actual_vehicles: u32,
    pub actual_fuel_mt: f64,
    pub actual_port_dues_eur: f64,
    pub actual_gross_revenue_eur: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct M45ComputedVariance {
    pub voyage_id: String,
    pub scenario_id: String,
    pub pax_variance_pct: Option<f64>,
    pub duration_variance_min: Option<f64>,
    pub fuel_variance_mt: Option<f64>,
    pub net_margin_variance_eur: Option<f64>,
    pub provenance: ProvenanceEnvelope,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct M45ModuleSnapshot {
    /// `None` (`VERI YOK`) until at least 1 valid CSV row passes `m45_actual_voyage_csv_spec.json`.
    pub rows: Option<Vec<M45ActualVoyageRow>>,
    pub variances: Option<Vec<M45ComputedVariance>>,
    pub diagnostics: Vec<DiagnosticEvent>,
}

/// Validates an entire UTF-8 CSV byte slice atomically against `schemas/m45_actual_voyage_csv_spec.json`.
/// On ANY malformed/truncated line (`DST F2`), returns `Err(DiagnosticEvent)` with zero partial rows.
#[allow(clippy::result_large_err)]
pub fn parse_and_validate_m45_csv_atomic(
    raw_bytes: &[u8],
    source_uri: &str,
    observed_at_iso: &str,
) -> Result<(Vec<M45ActualVoyageRow>, ProvenanceEnvelope), DiagnosticEvent> {
    let fail = |step: &str| {
        let prov = ProvenanceEnvelope::seal(
            source_uri,
            observed_at_iso,
            raw_bytes,
            vec![
                "daemon::m45_voyages::parse_and_validate_m45_csv_atomic".to_string(),
                step.to_string(),
            ],
        );
        DiagnosticEvent::from_diagnostic(
            CaelusDiagnostic::FailClosedDataMissing {
                module_id: "M45".to_string(),
                required_source: source_uri.to_string(),
            },
            prov,
        )
    };

    let text = core::str::from_utf8(raw_bytes).map_err(|_| fail("M45_NON_UTF8"))?;
    if !text.ends_with('\n') {
        return Err(fail("M45_TORN_EOF_MISSING_NEWLINE"));
    }
    let mut non_empty = text.lines().filter(|l| !l.trim().is_empty());
    let header_line = non_empty.next().ok_or_else(|| fail("M45_EMPTY_CSV"))?;
    let headers: Vec<&str> = header_line
        .trim_start_matches('\u{feff}')
        .split(',')
        .map(str::trim)
        .collect();
    if headers.as_slice() != REQUIRED_M45_HEADERS {
        return Err(fail("M45_HEADER_MISMATCH"));
    }

    let mut rows = Vec::new();
    for line in non_empty {
        let cols: Vec<&str> = line.split(',').map(str::trim).collect();
        if cols.len() != REQUIRED_M45_HEADERS.len() {
            return Err(fail("M45_TRUNCATED_OR_EXTRA_COLUMNS"));
        }
        let voyage_id = cols[0];
        let scenario_id = cols[1];
        if voyage_id.is_empty() || scenario_id.is_empty() {
            return Err(fail("M45_EMPTY_IDS"));
        }
        let raw_imo: u32 = cols[2].parse().map_err(|_| fail("M45_IMO_NOT_INT"))?;
        let imo_number = validate_imo_number(raw_imo).map_err(|_| fail("M45_IMO_CHECK_DIGIT"))?;
        if validate_unlocode(cols[3]).is_err() || validate_unlocode(cols[4]).is_err() {
            return Err(fail("M45_UNLOCODE_INVALID"));
        }
        let dep_ms = rfc3339_to_epoch_ms(cols[5]).map_err(|_| fail("M45_DEPARTURE_ISO"))?;
        let arr_ms = rfc3339_to_epoch_ms(cols[6]).map_err(|_| fail("M45_ARRIVAL_ISO"))?;
        if arr_ms <= dep_ms {
            return Err(fail("M45_ARRIVAL_NOT_AFTER_DEPARTURE"));
        }

        let actual_pax: u32 = cols[7].parse().map_err(|_| fail("M45_PAX_INT"))?;
        let actual_vehicles: u32 = cols[8].parse().map_err(|_| fail("M45_VEHICLES_INT"))?;
        let actual_fuel_mt: f64 = cols[9].parse().map_err(|_| fail("M45_FUEL_FLOAT"))?;
        let actual_port_dues_eur: f64 = cols[10].parse().map_err(|_| fail("M45_DUES_FLOAT"))?;
        let actual_gross_revenue_eur: f64 =
            cols[11].parse().map_err(|_| fail("M45_REVENUE_FLOAT"))?;

        if !actual_fuel_mt.is_finite()
            || actual_fuel_mt < 0.0
            || !actual_port_dues_eur.is_finite()
            || actual_port_dues_eur < 0.0
            || !actual_gross_revenue_eur.is_finite()
            || actual_gross_revenue_eur < 0.0
        {
            return Err(fail("M45_NEGATIVE_OR_NONFINITE_METRIC"));
        }

        rows.push(M45ActualVoyageRow {
            voyage_id: voyage_id.to_string(),
            scenario_id: scenario_id.to_string(),
            imo_number,
            origin_unlocode: cols[3].to_string(),
            dest_unlocode: cols[4].to_string(),
            departure_utc_iso: cols[5].to_string(),
            arrival_utc_iso: cols[6].to_string(),
            departure_epoch_ms: dep_ms,
            arrival_epoch_ms: arr_ms,
            actual_pax,
            actual_vehicles,
            actual_fuel_mt,
            actual_port_dues_eur,
            actual_gross_revenue_eur,
        });
    }

    if rows.is_empty() {
        return Err(fail("M45_ZERO_DATA_ROWS"));
    }

    let prov = ProvenanceEnvelope::seal(
        source_uri,
        observed_at_iso,
        raw_bytes,
        vec![
            "m45_csv_spec_v1_validate".to_string(),
            "imo_mod10_verify".to_string(),
            "variance_delta_compute".to_string(),
        ],
    );
    Ok((rows, prov))
}

/// Computes deterministic variances (`pax_variance_pct`, `duration_variance_min`, `fuel_variance_mt`,
/// `net_margin_variance_eur`) when a verified `PlannedCorridorScenario` exists; emits `None` per delta
/// if no matching scenario is registered (never fabricates baseline numbers!).
#[must_use]
pub fn compute_m45_variance(
    row: &M45ActualVoyageRow,
    scenarios: &BTreeMap<String, PlannedCorridorScenario>,
    provenance: ProvenanceEnvelope,
) -> M45ComputedVariance {
    if let Some(plan) = scenarios.get(&row.scenario_id) {
        let pax_variance_pct = if plan.planned_pax > 0 {
            Some(
                ((row.actual_pax as f64 - plan.planned_pax as f64) / plan.planned_pax as f64)
                    * 100.0,
            )
        } else {
            None
        };
        let actual_duration_min = (row.arrival_epoch_ms - row.departure_epoch_ms) as f64 / 60_000.0;
        let duration_variance_min = Some(actual_duration_min - plan.planned_duration_min);
        let fuel_variance_mt = Some(row.actual_fuel_mt - plan.planned_fuel_mt);
        let actual_net_margin_eur = row.actual_gross_revenue_eur
            - row.actual_port_dues_eur
            - (row.actual_fuel_mt * plan.bunker_price_eur_per_mt);
        let net_margin_variance_eur = Some(actual_net_margin_eur - plan.planned_net_margin_eur);

        M45ComputedVariance {
            voyage_id: row.voyage_id.clone(),
            scenario_id: row.scenario_id.clone(),
            pax_variance_pct,
            duration_variance_min,
            fuel_variance_mt,
            net_margin_variance_eur,
            provenance,
        }
    } else {
        M45ComputedVariance {
            voyage_id: row.voyage_id.clone(),
            scenario_id: row.scenario_id.clone(),
            pax_variance_pct: None,
            duration_variance_min: None,
            fuel_variance_mt: None,
            net_margin_variance_eur: None,
            provenance,
        }
    }
}

/// Scans `voyages_dir` (`inbox/voyages/`) deterministically. Remains `None` (`VERI YOK`) until
/// at least 1 valid CSV is ingested.
#[must_use]
pub fn scan_m45_voyages_dir(
    voyages_dir: &Path,
    scenarios: &BTreeMap<String, PlannedCorridorScenario>,
    observed_at_iso: &str,
) -> M45ModuleSnapshot {
    let mut all_rows = Vec::new();
    let mut all_variances = Vec::new();
    let mut diagnostics = Vec::new();

    if let Ok(entries) = fs::read_dir(voyages_dir) {
        let mut paths: Vec<_> = entries.flatten().map(|e| e.path()).collect();
        paths.sort();
        for p in paths {
            if p.extension().and_then(|s| s.to_str()) != Some("csv") {
                continue;
            }
            let uri = format!(
                "USER_VAULT://inbox/voyages/{}",
                p.file_name().and_then(|n| n.to_str()).unwrap_or("unknown")
            );
            match fs::read(&p) {
                Ok(bytes) => match parse_and_validate_m45_csv_atomic(&bytes, &uri, observed_at_iso)
                {
                    Ok((rows, prov)) => {
                        for r in rows {
                            all_variances.push(compute_m45_variance(&r, scenarios, prov.clone()));
                            all_rows.push(r);
                        }
                    }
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
                            module_id: "M45".to_string(),
                            required_source: uri,
                        },
                        prov,
                    ));
                }
            }
        }
    }

    if all_rows.is_empty() {
        if diagnostics.is_empty() {
            let prov = ProvenanceEnvelope::seal(
                "USER_VAULT://inbox/voyages",
                observed_at_iso,
                b"empty",
                vec!["scan_m45_voyages_dir".to_string()],
            );
            diagnostics.push(DiagnosticEvent::from_diagnostic(
                CaelusDiagnostic::FailClosedDataMissing {
                    module_id: "M45".to_string(),
                    required_source: "USER_VAULT://inbox/voyages".to_string(),
                },
                prov,
            ));
        }
        M45ModuleSnapshot {
            rows: None,
            variances: None,
            diagnostics,
        }
    } else {
        M45ModuleSnapshot {
            rows: Some(all_rows),
            variances: Some(all_variances),
            diagnostics,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn m45_rejects_truncated_csv_with_zero_partial_mutation_and_computes_deltas() {
        let mut scenarios = BTreeMap::new();
        let _ = scenarios.insert(
            "SCN-IZM-PIR".to_string(),
            PlannedCorridorScenario {
                scenario_id: "SCN-IZM-PIR".to_string(),
                planned_pax: 400,
                planned_duration_min: 480.0,
                planned_fuel_mt: 18.0,
                bunker_price_eur_per_mt: 600.0,
                planned_net_margin_eur: 25_000.0,
            },
        );

        let valid_csv = b"voyage_id,scenario_id,imo_number,origin_unlocode,dest_unlocode,departure_utc_iso,arrival_utc_iso,actual_pax,actual_vehicles,actual_fuel_mt,actual_port_dues_eur,actual_gross_revenue_eur\nVOY-01,SCN-IZM-PIR,9552070,TRIZM,GRPIR,2026-12-01T08:00:00Z,2026-12-01T16:30:00Z,440,95,19.5,3200.0,42000.0\n";
        let res = parse_and_validate_m45_csv_atomic(
            valid_csv,
            "USER_VAULT://inbox/voyages/v01.csv",
            "2026-12-02T12:00:00Z",
        );
        assert!(res.is_ok());
        if let Ok((rows, prov)) = res {
            let var = compute_m45_variance(&rows[0], &scenarios, prov);
            assert!(var
                .pax_variance_pct
                .is_some_and(|v| (v - 10.0).abs() < 1e-6));
            assert!(var
                .duration_variance_min
                .is_some_and(|v| (v - 30.0).abs() < 1e-6));
            assert!(var.fuel_variance_mt.is_some_and(|v| (v - 1.5).abs() < 1e-6));
        }

        // Truncated second line (DST F2) MUST reject the entire CSV with diag-fail-closed-data-missing!
        let truncated_csv = b"voyage_id,scenario_id,imo_number,origin_unlocode,dest_unlocode,departure_utc_iso,arrival_utc_iso,actual_pax,actual_vehicles,actual_fuel_mt,actual_port_dues_eur,actual_gross_revenue_eur\nVOY-01,SCN-IZM-PIR,9552070,TRIZM,GRPIR,2026-12-01T08:00:00Z,2026-12-01T16:30:00Z,440,95,19.5,3200.0,42000.0\nVOY-02,SCN-IZM-PIR,9552070,TRIZM";
        let bad = parse_and_validate_m45_csv_atomic(
            truncated_csv,
            "USER_VAULT://inbox/voyages/trunc.csv",
            "2026-12-02T12:00:00Z",
        );
        assert!(bad.is_err());
        if let Err(diag) = bad {
            assert_eq!(diag.diagnostic.i18n_key(), "diag-fail-closed-data-missing");
        }
    }
}
