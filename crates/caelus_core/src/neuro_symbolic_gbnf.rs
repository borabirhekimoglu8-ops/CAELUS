//! Neuro-Symbolic Fail-Closed Loop with Grammar-Guided Decoding (`GBNF` / `CFG`) &
//! Dual Z3 (`< 8 ms`) + Lean 4 Kernel (`< 500 ms`, `0 sorry`) Proof Gate
//! (`00_MASTER_PROMPT_CARBON_FORMAL_RD.md` §3.2).

use crate::diagnostics::{CaelusDiagnostic, DiagnosticEvent, ProvenanceEnvelope};
use crate::fixed_point::QuantizedOperationalProposal;
use crate::lean4_bridge::SandboxedLean4KernelBridge;
use crate::z3_formal::{Z3FormalVerdict, Z3IncrementalSolver};
use crate::z3_maritime_gates::{
    verify_operational_plan_z3, CarbonOperationalPlanInput, MaritimeGateVerdict,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// Canonical GBNF grammar passed to `llama.cpp` / `candle` grammar-guided sampler so local
/// quantized decoding can NEVER emit free-form prose or untyped JSON keys.
pub const CARBON_OPERATIONAL_PLAN_GBNF: &str = r#"root ::= ws "{" ws
  "\"vessel_imo\":" ws uint "," ws
  "\"port_unlocode\":" ws unlocode "," ws
  "\"origin_iso3166\":" ws iso2 "," ws
  "\"dest_iso3166\":" ws iso2 "," ws
  "\"vessel_loa_m\":" ws num "," ws
  "\"berth_max_loa_m\":" ws num "," ws
  "\"vessel_beam_m\":" ws num "," ws
  "\"berth_max_beam_m\":" ws num "," ws
  "\"min_port_depth_m\":" ws num "," ws
  "\"vessel_draft_m\":" ws num "," ws
  "\"squat_m\":" ws num "," ws
  "\"wave_heave_m\":" ws num "," ws
  "\"required_min_ukc_m\":" ws num "," ws
  "\"visibility_nm\":" ws num "," ws
  "\"recommended_speed_kn\":" ws num "," ws
  "\"effective_speed_kn\":" ws num "," ws
  "\"daily_navigation_hours\":" ws num "," ws
  "\"assigned_bridge_watches\":" ws uint "," ws
  "\"manifest_pax_count\":" ws uint "," ws
  "\"vessel_pax_capacity\":" ws uint "," ws
  "\"manifest_vehicle_count\":" ws uint "," ws
  "\"vessel_car_capacity\":" ws uint "," ws
  "\"export_mode\":" ws exportmode "," ws
  "\"commercial_secret_fields\":" ws secretlist "," ws
  "\"fal_forms_complete\":" ws bool "," ws
  "\"manifest_submitted_epoch_ms\":" ws int "," ws
  "\"etd_epoch_ms\":" ws int "," ws
  "\"manifest_cutoff_lead_ms\":" ws int ws
"}" ws
exportmode ::= "\"INTERNAL_COMMERCIAL\"" | "\"AUTHORITY_TECHNICAL\""
secretlist ::= "[" ws "]" | "[" ws secretitem ("," ws secretitem)* ws "]"
secretitem ::= "{" ws "\"field_key\":" ws str "," ws "\"is_redacted\":" ws bool ws "}"
unlocode ::= "\"" [A-Z][A-Z][A-Z2-9][A-Z2-9][A-Z2-9] "\""
iso2 ::= "\"" [A-Z][A-Z] "\""
bool ::= "true" | "false"
uint ::= [0-9]+
int ::= "-"? [0-9]+
num ::= "-"? [0-9]+ ("." [0-9]+)?
str ::= "\"" [a-zA-Z0-9_.-]+ "\""
ws ::= [ \t\n\r]*
"#;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum GbnfViolationCode {
    EmptyStream,
    NonUtf8Token,
    ProsePrefixForbidden,
    UnbalancedDelimiters,
    IllegalControlByte,
    SchemaViolation,
}

/// Deterministic incremental pushdown automaton validating token-by-token GBNF structural safety
/// (zero prose prefix/suffix, balanced `{}` / `[]`, string literal escaping, ASCII printable JSON).
#[derive(Debug, Clone, Default)]
pub struct GbnfStreamValidator {
    stack: Vec<u8>,
    in_string: bool,
    escape_next: bool,
    started_root: bool,
    completed_root: bool,
    buffer: Vec<u8>,
}

impl GbnfStreamValidator {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    pub fn push_token(&mut self, token: &str) -> Result<(), GbnfViolationCode> {
        for &b in token.as_bytes() {
            self.push_byte(b)?;
        }
        Ok(())
    }

    pub fn push_byte(&mut self, b: u8) -> Result<(), GbnfViolationCode> {
        if b < 0x20 && !matches!(b, b' ' | b'\t' | b'\n' | b'\r') {
            return Err(GbnfViolationCode::IllegalControlByte);
        }
        if !self.started_root {
            if matches!(b, b' ' | b'\t' | b'\n' | b'\r') {
                self.buffer.push(b);
                return Ok(());
            }
            if b != b'{' {
                return Err(GbnfViolationCode::ProsePrefixForbidden);
            }
            self.started_root = true;
            self.stack.push(b'}');
            self.buffer.push(b);
            return Ok(());
        }
        if self.completed_root {
            if !matches!(b, b' ' | b'\t' | b'\n' | b'\r') {
                return Err(GbnfViolationCode::ProsePrefixForbidden);
            }
            self.buffer.push(b);
            return Ok(());
        }

        self.buffer.push(b);
        if self.in_string {
            if self.escape_next {
                self.escape_next = false;
            } else if b == b'\\' {
                self.escape_next = true;
            } else if b == b'"' {
                self.in_string = false;
            }
            return Ok(());
        }

        match b {
            b'"' => self.in_string = true,
            b'{' => self.stack.push(b'}'),
            b'[' => self.stack.push(b']'),
            b'}' | b']' => {
                let Some(expected) = self.stack.pop() else {
                    return Err(GbnfViolationCode::UnbalancedDelimiters);
                };
                if expected != b {
                    return Err(GbnfViolationCode::UnbalancedDelimiters);
                }
                if self.stack.is_empty() {
                    self.completed_root = true;
                }
            }
            _ => {}
        }
        Ok(())
    }

    pub fn finalize_typed(&self) -> Result<CarbonOperationalPlanInput, GbnfViolationCode> {
        if !self.started_root {
            return Err(GbnfViolationCode::EmptyStream);
        }
        if self.in_string || !self.stack.is_empty() || !self.completed_root {
            return Err(GbnfViolationCode::UnbalancedDelimiters);
        }
        let s = core::str::from_utf8(&self.buffer).map_err(|_| GbnfViolationCode::NonUtf8Token)?;
        serde_json::from_str::<CarbonOperationalPlanInput>(s)
            .map_err(|_| GbnfViolationCode::SchemaViolation)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NeuroSymbolicDecision {
    pub grammar_valid: bool,
    pub parsed_plan: Option<CarbonOperationalPlanInput>,
    pub z3_gate: Option<MaritimeGateVerdict>,
    pub state_mutation_committed: bool,
    pub gbnf_violation: Option<GbnfViolationCode>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Lean4NeuroSymbolicDecision {
    pub grammar_valid: bool,
    pub quantized_proposal: Option<QuantizedOperationalProposal>,
    pub z3_gate: Option<MaritimeGateVerdict>,
    pub lean4_proof_sha256: Option<String>,
    pub lean4_diagnostic: Option<DiagnosticEvent>,
    pub state_mutation_committed: bool,
    pub gbnf_violation: Option<GbnfViolationCode>,
}

/// Executes the fast Neuro-Symbolic Fail-Closed Loop:
/// `Token Stream -> GBNF Grammar Validator -> Strict Typed Struct -> Z3 QF_LIA Gate -> Commit iff SAT`.
pub fn evaluate_neuro_symbolic_stream(
    tokens: &[&str],
    observed_at_iso: &str,
    solver: &mut Z3IncrementalSolver,
) -> NeuroSymbolicDecision {
    let mut validator = GbnfStreamValidator::new();
    for &tok in tokens {
        if let Err(code) = validator.push_token(tok) {
            return NeuroSymbolicDecision {
                grammar_valid: false,
                parsed_plan: None,
                z3_gate: None,
                state_mutation_committed: false,
                gbnf_violation: Some(code),
            };
        }
    }
    match validator.finalize_typed() {
        Ok(plan) => {
            let gate = verify_operational_plan_z3(solver, &plan, observed_at_iso);
            let commit = gate.verdict == Z3FormalVerdict::Sat && gate.mutation_allowed;
            NeuroSymbolicDecision {
                grammar_valid: true,
                parsed_plan: Some(plan),
                z3_gate: Some(gate),
                state_mutation_committed: commit,
                gbnf_violation: None,
            }
        }
        Err(code) => NeuroSymbolicDecision {
            grammar_valid: false,
            parsed_plan: None,
            z3_gate: None,
            state_mutation_committed: false,
            gbnf_violation: Some(code),
        },
    }
}

/// Executes the full Dual-Gate Neuro-Symbolic Fail-Closed Loop (`Workstream 3 §2`):
/// `Token Stream -> GBNF -> Fixed-Point Quantizer -> Fast Gate: Z3 (< 8 ms) -> Deep Gate: Lean 4 Kernel (< 500 ms, 0 sorry)`.
/// Only proposals accepted by BOTH Z3 (`SAT`) and the Lean 4 kernel (`exit 0`, `0 sorry`) set `state_mutation_committed = true`.
pub fn evaluate_neuro_symbolic_with_lean4_gate(
    tokens: &[&str],
    observed_at_iso: &str,
    solver: &mut Z3IncrementalSolver,
    lean4_bridge: &SandboxedLean4KernelBridge,
    lean4_timeout_ms: u64,
) -> Lean4NeuroSymbolicDecision {
    let base = evaluate_neuro_symbolic_stream(tokens, observed_at_iso, solver);
    let Some(plan) = base.parsed_plan else {
        return Lean4NeuroSymbolicDecision {
            grammar_valid: base.grammar_valid,
            quantized_proposal: None,
            z3_gate: base.z3_gate,
            lean4_proof_sha256: None,
            lean4_diagnostic: None,
            state_mutation_committed: false,
            gbnf_violation: base.gbnf_violation,
        };
    };

    let raw_bytes = serde_json::to_vec(&plan).unwrap_or_default();
    let proposal_sha256 = hex::encode(Sha256::digest(&raw_bytes));

    let Ok(quantized) = QuantizedOperationalProposal::from_plan_boundary(&plan) else {
        let evt = DiagnosticEvent::from_diagnostic(
            CaelusDiagnostic::Lean4ProofRejected {
                theorem_name: "FixedPointQuantizationBoundary".to_string(),
                proposal_sha256,
            },
            ProvenanceEnvelope::seal(
                "LEAN4_KERNEL://CaelusMaritime.Invariants",
                observed_at_iso,
                &raw_bytes,
                vec!["caelus_core::fixed_point::from_plan_boundary".to_string()],
            ),
        );
        return Lean4NeuroSymbolicDecision {
            grammar_valid: true,
            quantized_proposal: None,
            z3_gate: base.z3_gate,
            lean4_proof_sha256: None,
            lean4_diagnostic: Some(evt),
            state_mutation_committed: false,
            gbnf_violation: None,
        };
    };

    match lean4_bridge.verify_operational_proposal(&quantized, lean4_timeout_ms) {
        Ok(proof_sha) => {
            let z3_ok = base
                .z3_gate
                .as_ref()
                .map(|g| g.verdict == Z3FormalVerdict::Sat && g.mutation_allowed)
                .unwrap_or(false);
            Lean4NeuroSymbolicDecision {
                grammar_valid: true,
                quantized_proposal: Some(quantized),
                z3_gate: base.z3_gate,
                lean4_proof_sha256: Some(proof_sha),
                lean4_diagnostic: None,
                state_mutation_committed: z3_ok,
                gbnf_violation: None,
            }
        }
        Err(formal_err) => {
            let evt = formal_err.into_diagnostic_event(
                "LEAN4_KERNEL://CaelusMaritime.Invariants",
                observed_at_iso,
                &raw_bytes,
            );
            Lean4NeuroSymbolicDecision {
                grammar_valid: true,
                quantized_proposal: Some(quantized),
                z3_gate: base.z3_gate,
                lean4_proof_sha256: None,
                lean4_diagnostic: Some(evt),
                state_mutation_committed: false,
                gbnf_violation: None,
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gbnf_rejects_prose_and_z3_blocks_unsafe_llm_proposals() {
        let mut solver = Z3IncrementalSolver::default();

        let prose = evaluate_neuro_symbolic_stream(
            &["Sure! Here is the plan: ", r#"{"vessel_imo":9552070}"#],
            "2026-12-02T12:00:00Z",
            &mut solver,
        );
        assert!(!prose.grammar_valid);
        assert!(!prose.state_mutation_committed);
        assert_eq!(
            prose.gbnf_violation,
            Some(GbnfViolationCode::ProsePrefixForbidden)
        );

        let unsafe_json = r#"{"vessel_imo":9552070,"port_unlocode":"GRPIR","origin_iso3166":"GR","dest_iso3166":"GR","vessel_loa_m":120.0,"berth_max_loa_m":180.0,"vessel_beam_m":20.0,"berth_max_beam_m":30.0,"min_port_depth_m":10.0,"vessel_draft_m":5.5,"squat_m":0.3,"wave_heave_m":0.2,"required_min_ukc_m":1.5,"visibility_nm":0.8,"recommended_speed_kn":18.0,"effective_speed_kn":18.0,"daily_navigation_hours":8.0,"assigned_bridge_watches":2,"manifest_pax_count":200,"vessel_pax_capacity":400,"manifest_vehicle_count":40,"vessel_car_capacity":100,"export_mode":"INTERNAL_COMMERCIAL","commercial_secret_fields":[],"fal_forms_complete":true,"manifest_submitted_epoch_ms":1000,"etd_epoch_ms":9000000,"manifest_cutoff_lead_ms":3600000}"#;
        let blocked =
            evaluate_neuro_symbolic_stream(&[unsafe_json], "2026-12-02T12:00:00Z", &mut solver);
        assert!(blocked.grammar_valid);
        assert!(!blocked.state_mutation_committed);
    }
}
