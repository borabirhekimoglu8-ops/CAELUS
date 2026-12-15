//! Z3 SMT Invariant Verifier (`schemas/z3_invariants.md`).
//!
//! Every named constraint is an SMT-LIB2 Boolean term. `check()` loads those terms into a real
//! Z3 solver (the `z3` crate, statically linked `libz3`), guards each one with a tracking literal
//! and asks Z3 for `SAT` / `UNSAT` / `UNKNOWN`. The verdict and the unsat core come from Z3.
//! The Rust-side `satisfied` flag is kept as an independent second evaluation: if it disagrees
//! with Z3, the check fails closed (`UNKNOWN_REJECTED`).
//!
//! Enforces:
//! - Incremental solver context (`push()` / `pop()` per transaction) (Item 14).
//! - Hard `250ms` timeout per `check()` call; fail-closed on `UNKNOWN_REJECTED` / timeout (Item 15).
//! - Structured `unsat_core` rule ID extraction + minimal parameter repair hints (Item 16, 57).
//! - Strict `#[serde(deny_unknown_fields)]` agent schema boundary (Item 17).
//! - Deterministic SHA-256 audit trail (`Snapshot -> Proposal -> Z3 Verdict`) (Item 18, 36).
//! - All 6 Core Invariant Families (`INV_BERTH_DRAFT`, `INV_PAX_CAP`, `INV_PORT_DAG`,
//!   `INV_SANCTION_BLOCK`, `INV_WEATHER_LIMIT`, `INV_CERT_VALIDITY`) (Item 39).

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::time::{Duration, Instant};
use uuid::Uuid;
use z3::ast::{Bool, Int, Real};
use z3::{Params, SatResult, Solver};

pub const DEFAULT_Z3_HARD_TIMEOUT_MS: u64 = 250;
pub const CRITICAL_SANCTION_THRESHOLD: u8 = 3;
pub const Z3_VERIFIER_BACKEND_ID: &str = "Z3_SMT_SOLVER";
pub const Z3_CROSSCHECK_MISMATCH_ID: &str = "Z3_RUST_CROSSCHECK_MISMATCH";
pub const Z3_TIMEOUT_ID: &str = "Z3_TIMEOUT_FAIL_CLOSED";
/// Tolerance used by the Rust-side pre-check for IEEE-754 comparisons, asserted to Z3 as the exact rational 1/1000000.
pub const FLOAT_COMPARISON_TOLERANCE_SMT: &str = "(/ 1 1000000)";

/// Version string of the linked Z3 library (for example `5.4.1.0`).
#[must_use]
pub fn z3_solver_version() -> String {
    z3::full_version().to_string()
}

/// Exact SMT-LIB2 rational literal for a finite `f64` (`None` for NaN / infinity).
///
/// Every finite `f64` is `mantissa * 2^exponent`, so the literal is exact: Z3 sees the same
/// number Rust holds, not a rounded decimal.
#[must_use]
pub fn smt_real(value: f64) -> Option<String> {
    if !value.is_finite() {
        return None;
    }
    if value == 0.0 {
        return Some("0.0".to_string());
    }
    let bits = value.to_bits();
    let negative = (bits >> 63) != 0;
    let raw_exp = ((bits >> 52) & 0x7ff) as i32;
    let frac = bits & 0x000f_ffff_ffff_ffff;
    let (mut mantissa, mut exp) = if raw_exp == 0 {
        (frac, -1074)
    } else {
        (frac | (1u64 << 52), raw_exp - 1075)
    };
    while mantissa % 2 == 0 && exp < 0 {
        mantissa /= 2;
        exp += 1;
    }
    let shift = exp.unsigned_abs();
    let magnitude = if exp >= 0 {
        format!("{}.0", decimal_mul_pow2(mantissa, shift))
    } else {
        format!("(/ {mantissa}.0 {}.0)", decimal_mul_pow2(1, shift))
    };
    Some(if negative {
        format!("(- {magnitude})")
    } else {
        magnitude
    })
}

/// Decimal string of `value * 2^shift` (arbitrary size).
fn decimal_mul_pow2(value: u64, shift: u32) -> String {
    // Little-endian base-10 digits.
    let mut digits: Vec<u8> = value.to_string().bytes().rev().map(|b| b - b'0').collect();
    for _ in 0..shift {
        let mut carry = 0u8;
        for d in &mut digits {
            let v = *d * 2 + carry;
            *d = v % 10;
            carry = v / 10;
        }
        if carry > 0 {
            digits.push(carry);
        }
    }
    digits.iter().rev().map(|d| char::from(b'0' + d)).collect()
}

/// SMT-LIB2 integer literal (negative numbers are written as `(- n)`).
#[must_use]
pub fn smt_int(value: i128) -> String {
    if value < 0 {
        format!("(- {})", value.unsigned_abs())
    } else {
        value.to_string()
    }
}

pub const RULE_INV_BERTH_DRAFT: &str = "INV_BERTH_DRAFT";
pub const RULE_INV_PAX_CAP: &str = "INV_PAX_CAP";
pub const RULE_INV_PORT_DAG: &str = "INV_PORT_DAG";
pub const RULE_INV_SANCTION_BLOCK: &str = "INV_SANCTION_BLOCK";
pub const RULE_INV_WEATHER_LIMIT: &str = "INV_WEATHER_LIMIT";
pub const RULE_INV_CERT_VALIDITY: &str = "INV_CERT_VALIDITY";

/// Exact verdict enum matching `schemas/duckdb_core_ddl.sql` & `contracts/ipc_arrow_contract.json`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Z3FormalVerdict {
    #[serde(rename = "SAT")]
    Sat,
    #[serde(rename = "UNSAT")]
    Unsat,
    #[serde(rename = "UNKNOWN_REJECTED")]
    UnknownRejected,
}

impl Z3FormalVerdict {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Sat => "SAT",
            Self::Unsat => "UNSAT",
            Self::UnknownRejected => "UNKNOWN_REJECTED",
        }
    }

    /// Fail-closed policy: ONLY `SAT` permits state mutation.
    #[must_use]
    pub const fn allows_mutation(self) -> bool {
        matches!(self, Self::Sat)
    }
}

/// CoastalFacility -> PortAuthority governance count used for `INV_PORT_DAG`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FacilityGovernanceFact {
    pub facility_uid: Uuid,
    pub governing_authority_count: usize,
    pub acyclic_verified: bool,
}

/// Strict Agent Proposal Schema Boundary (`deny_unknown_fields` — Item 17).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MaritimeActionProposal {
    pub proposal_id: Uuid,
    pub vessel_uid: Uuid,
    pub berth_uid: Option<Uuid>,
    pub cited_uids: Vec<Uuid>,
    pub vessel_draft_m: f32,
    pub under_keel_clearance_m: f32,
    pub berth_max_draft_m: f32,
    pub manifest_pax_count: u32,
    pub vessel_pax_cert_cap: u32,
    pub sanction_risk_tier: u8,
    pub explicit_authority_override: bool,
    pub forecast_wave_height_m: f32,
    pub vessel_class_max_sig_wave_m: f32,
    pub cert_expiry_ms: i64,
    pub voyage_eta_ms: i64,
    pub port_dag_facts: Vec<FacilityGovernanceFact>,
}

/// Additional named linear / boolean regulation assertion pushed onto the incremental context.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NamedSmtConstraint {
    pub rule_id: String,
    pub smt2_expr: String,
    pub satisfied: bool,
    pub parameter_name: String,
    pub observed_value: f64,
    pub limit_value: f64,
}

/// Quantitative violation witness emitted per conflicting rule in `unsat_core`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct UnsatRuleWitness {
    pub rule_id: String,
    pub parameter: String,
    pub observed: f64,
    pub required_bound: f64,
    pub minimal_delta: f64,
    pub smt2_named_assertion: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Z3CheckResult {
    pub verdict: Z3FormalVerdict,
    pub mutation_allowed: bool,
    pub unsat_core_ids: Vec<String>,
    pub witnesses: Vec<UnsatRuleWitness>,
    #[serde(default)]
    pub witness_model: BTreeMap<String, String>,
    pub elapsed_micros: u64,
    pub smt2_proof_script: String,
    pub proof_sha256: String,
}

/// Deterministic Audit Trail record (`Snapshot -> Proposal -> Z3 Verdict`, Item 18 & 36).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DecisionAuditRecord {
    pub seq_id: i64,
    pub timestamp_ms: i64,
    pub actor_role: String,
    pub snapshot_hash: String,
    pub proposal_json: String,
    pub z3_verdict: Z3FormalVerdict,
    pub unsat_core_ids: Vec<String>,
    pub cited_uids: Vec<Uuid>,
    pub prev_sha256: String,
    pub record_sha256: String,
}

impl DecisionAuditRecord {
    pub fn seal(
        seq_id: i64,
        timestamp_ms: i64,
        actor_role: &str,
        snapshot_hash: &str,
        proposal: &MaritimeActionProposal,
        check: &Z3CheckResult,
        prev_sha256: &str,
    ) -> Result<Self, String> {
        let proposal_json = serde_json::to_string(proposal)
            .map_err(|e| format!("proposal json serialize error: {e}"))?;
        let record_sha256 = compute_audit_record_sha256(
            seq_id,
            timestamp_ms,
            actor_role,
            snapshot_hash,
            &proposal_json,
            check.verdict,
            &check.unsat_core_ids,
            &proposal.cited_uids,
            prev_sha256,
        );
        Ok(Self {
            seq_id,
            timestamp_ms,
            actor_role: actor_role.to_string(),
            snapshot_hash: snapshot_hash.to_string(),
            proposal_json,
            z3_verdict: check.verdict,
            unsat_core_ids: check.unsat_core_ids.clone(),
            cited_uids: proposal.cited_uids.clone(),
            prev_sha256: prev_sha256.to_string(),
            record_sha256,
        })
    }

    #[must_use]
    pub fn verify_integrity(&self, expected_prev_sha256: &str) -> bool {
        if self.prev_sha256 != expected_prev_sha256 {
            return false;
        }
        let recomputed = compute_audit_record_sha256(
            self.seq_id,
            self.timestamp_ms,
            &self.actor_role,
            &self.snapshot_hash,
            &self.proposal_json,
            self.z3_verdict,
            &self.unsat_core_ids,
            &self.cited_uids,
            &self.prev_sha256,
        );
        recomputed == self.record_sha256
    }
}

#[allow(clippy::too_many_arguments)]
#[must_use]
pub fn compute_audit_record_sha256(
    seq_id: i64,
    timestamp_ms: i64,
    actor_role: &str,
    snapshot_hash: &str,
    proposal_json: &str,
    verdict: Z3FormalVerdict,
    unsat_core_ids: &[String],
    cited_uids: &[Uuid],
    prev_sha256: &str,
) -> String {
    let mut hasher = Sha256::new();
    hasher.update(prev_sha256.as_bytes());
    hasher.update(b"|");
    hasher.update(seq_id.to_le_bytes());
    hasher.update(timestamp_ms.to_le_bytes());
    hasher.update(actor_role.as_bytes());
    hasher.update(b"|");
    hasher.update(snapshot_hash.as_bytes());
    hasher.update(b"|");
    hasher.update(proposal_json.as_bytes());
    hasher.update(b"|");
    hasher.update(verdict.as_str().as_bytes());
    for id in unsat_core_ids {
        hasher.update(b"|uc:");
        hasher.update(id.as_bytes());
    }
    for uid in cited_uids {
        hasher.update(b"|uid:");
        hasher.update(uid.as_bytes());
    }
    hex::encode(hasher.finalize())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SmtVarSort {
    Real,
    Int,
    Bool,
}

impl SmtVarSort {
    #[must_use]
    pub const fn smt_name(self) -> &'static str {
        match self {
            Self::Real => "Real",
            Self::Int => "Int",
            Self::Bool => "Bool",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct SmtVarDecl {
    name: String,
    sort: SmtVarSort,
    observed_smt: Option<String>,
}

#[derive(Debug, Clone, Default)]
struct AssertionFrame {
    vars: Vec<SmtVarDecl>,
    constraints: Vec<NamedSmtConstraint>,
}

/// Real Z3 incremental SMT-LIB2 invariant verifier enforcing `schemas/z3_invariants.md`.
#[derive(Debug, Clone)]
pub struct Z3IncrementalSolver {
    frames: Vec<AssertionFrame>,
    hard_timeout: Duration,
    simulated_delay: Duration,
}

impl Default for Z3IncrementalSolver {
    fn default() -> Self {
        Self::new(Duration::from_millis(DEFAULT_Z3_HARD_TIMEOUT_MS))
    }
}

impl Z3IncrementalSolver {
    #[must_use]
    pub fn new(hard_timeout: Duration) -> Self {
        Self {
            frames: vec![AssertionFrame::default()],
            hard_timeout,
            simulated_delay: Duration::ZERO,
        }
    }

    /// Configures a deterministic simulated solver stall (used to prove fail-closed timeout behavior).
    pub fn set_simulated_delay(&mut self, delay: Duration) {
        self.simulated_delay = delay;
    }

    #[must_use]
    pub fn depth(&self) -> usize {
        self.frames.len().saturating_sub(1)
    }

    /// Pushes a new incremental transaction scope (`(push 1)`).
    pub fn push(&mut self) {
        self.frames.push(AssertionFrame::default());
    }

    /// Pops the most recent incremental transaction scope (`(pop 1)`), preserving base frame 0.
    pub fn pop(&mut self) -> Result<(), &'static str> {
        if self.frames.len() <= 1 {
            return Err("cannot pop root Z3 base context frame");
        }
        let _ = self.frames.pop();
        Ok(())
    }

    /// Declares a symbolic Real variable and optionally asserts its observed value.
    pub fn declare_real(&mut self, name: impl Into<String>, observed: Option<f64>) {
        if let Some(top) = self.frames.last_mut() {
            top.vars.push(SmtVarDecl {
                name: smt_symbol(&name.into()),
                sort: SmtVarSort::Real,
                observed_smt: observed.and_then(smt_real),
            });
        }
    }

    /// Declares a symbolic Int variable and optionally asserts its observed value.
    pub fn declare_int(&mut self, name: impl Into<String>, observed: Option<i128>) {
        if let Some(top) = self.frames.last_mut() {
            top.vars.push(SmtVarDecl {
                name: smt_symbol(&name.into()),
                sort: SmtVarSort::Int,
                observed_smt: observed.map(smt_int),
            });
        }
    }

    /// Declares a symbolic Bool variable and optionally asserts its observed value.
    pub fn declare_bool(&mut self, name: impl Into<String>, observed: Option<bool>) {
        if let Some(top) = self.frames.last_mut() {
            top.vars.push(SmtVarDecl {
                name: smt_symbol(&name.into()),
                sort: SmtVarSort::Bool,
                observed_smt: observed.map(|b| if b { "true" } else { "false" }.to_string()),
            });
        }
    }

    /// Asserts a custom named constraint onto the current active frame.
    pub fn assert_named(&mut self, constraint: NamedSmtConstraint) {
        if let Some(top) = self.frames.last_mut() {
            top.constraints.push(constraint);
        }
    }

    /// Compiles all 6 Core Invariant Families from `schemas/z3_invariants.md` into the current frame
    /// using declared Real/Int/Bool variables and observed fact assertions.
    pub fn assert_proposal_invariants(&mut self, p: &MaritimeActionProposal) {
        // 1. INV_BERTH_DRAFT: vessel_draft_m + under_keel_clearance_m <= berth_max_draft_m
        let req_depth = f64::from(p.vessel_draft_m) + f64::from(p.under_keel_clearance_m);
        let max_draft = f64::from(p.berth_max_draft_m);
        let draft_finite = p.vessel_draft_m.is_finite()
            && p.under_keel_clearance_m.is_finite()
            && p.berth_max_draft_m.is_finite()
            && p.vessel_draft_m >= 0.0
            && p.under_keel_clearance_m >= 0.0;
        let draft_smt = if p.vessel_draft_m.is_finite()
            && p.under_keel_clearance_m.is_finite()
            && p.berth_max_draft_m.is_finite()
        {
            self.declare_real("vessel_draft_m", Some(f64::from(p.vessel_draft_m)));
            self.declare_real(
                "under_keel_clearance_m",
                Some(f64::from(p.under_keel_clearance_m)),
            );
            self.declare_real("berth_max_draft_m", Some(max_draft));
            format!(
                "(and (>= vessel_draft_m 0.0) (>= under_keel_clearance_m 0.0) (<= (+ vessel_draft_m under_keel_clearance_m) (+ berth_max_draft_m {FLOAT_COMPARISON_TOLERANCE_SMT})))"
            )
        } else {
            "false".to_string()
        };
        self.assert_named(NamedSmtConstraint {
            rule_id: RULE_INV_BERTH_DRAFT.to_string(),
            smt2_expr: draft_smt,
            satisfied: draft_finite && req_depth <= max_draft + 1e-6,
            parameter_name: "vessel.draft_m".to_string(),
            observed_value: req_depth,
            limit_value: max_draft,
        });

        // 2. INV_PAX_CAP: manifest_pax_count <= vessel_pax_cert_cap
        self.declare_int("manifest_pax_count", Some(i128::from(p.manifest_pax_count)));
        self.declare_int(
            "vessel_pax_cert_cap",
            Some(i128::from(p.vessel_pax_cert_cap)),
        );
        self.assert_named(NamedSmtConstraint {
            rule_id: RULE_INV_PAX_CAP.to_string(),
            smt2_expr: "(<= manifest_pax_count vessel_pax_cert_cap)".to_string(),
            satisfied: p.manifest_pax_count <= p.vessel_pax_cert_cap,
            parameter_name: "manifest.pax_count".to_string(),
            observed_value: f64::from(p.manifest_pax_count),
            limit_value: f64::from(p.vessel_pax_cert_cap),
        });

        // 3. INV_PORT_DAG: forall f in CoastalFacility: exists! p in PortAuthority: GOVERNS_FACILITY(p, f)
        let dag_ok = p
            .port_dag_facts
            .iter()
            .all(|f| f.governing_authority_count == 1 && f.acyclic_verified);
        let bad_count = p
            .port_dag_facts
            .iter()
            .filter(|f| f.governing_authority_count != 1 || !f.acyclic_verified)
            .count();
        self.declare_int("facility_bad_dag_count", Some(bad_count as i128));
        self.assert_named(NamedSmtConstraint {
            rule_id: RULE_INV_PORT_DAG.to_string(),
            smt2_expr: "(= facility_bad_dag_count 0)".to_string(),
            satisfied: dag_ok,
            parameter_name: "facility.governing_authority_count".to_string(),
            observed_value: bad_count as f64,
            limit_value: 0.0,
        });

        // 4. INV_SANCTION_BLOCK: vessel_sanction_risk_tier < CRITICAL_THRESHOLD OR explicit_authority_override
        let sanction_ok =
            p.sanction_risk_tier < CRITICAL_SANCTION_THRESHOLD || p.explicit_authority_override;
        self.declare_int(
            "vessel_sanction_risk_tier",
            Some(i128::from(p.sanction_risk_tier)),
        );
        self.declare_bool(
            "explicit_authority_override",
            Some(p.explicit_authority_override),
        );
        self.assert_named(NamedSmtConstraint {
            rule_id: RULE_INV_SANCTION_BLOCK.to_string(),
            smt2_expr: format!(
                "(or (< vessel_sanction_risk_tier {}) explicit_authority_override)",
                CRITICAL_SANCTION_THRESHOLD
            ),
            satisfied: sanction_ok,
            parameter_name: "vessel.sanction_risk_tier".to_string(),
            observed_value: f64::from(p.sanction_risk_tier),
            limit_value: f64::from(CRITICAL_SANCTION_THRESHOLD - 1),
        });

        // 5. INV_WEATHER_LIMIT: forecast_wave_height_m <= vessel_class_max_sig_wave_m
        let wave_finite = p.forecast_wave_height_m.is_finite()
            && p.vessel_class_max_sig_wave_m.is_finite()
            && p.forecast_wave_height_m >= 0.0;
        let wave_smt = if p.forecast_wave_height_m.is_finite()
            && p.vessel_class_max_sig_wave_m.is_finite()
        {
            self.declare_real(
                "forecast_wave_height_m",
                Some(f64::from(p.forecast_wave_height_m)),
            );
            self.declare_real(
                "vessel_class_max_sig_wave_m",
                Some(f64::from(p.vessel_class_max_sig_wave_m)),
            );
            format!(
                "(and (>= forecast_wave_height_m 0.0) (<= forecast_wave_height_m (+ vessel_class_max_sig_wave_m {FLOAT_COMPARISON_TOLERANCE_SMT})))"
            )
        } else {
            "false".to_string()
        };
        self.assert_named(NamedSmtConstraint {
            rule_id: RULE_INV_WEATHER_LIMIT.to_string(),
            smt2_expr: wave_smt,
            satisfied: wave_finite
                && f64::from(p.forecast_wave_height_m)
                    <= f64::from(p.vessel_class_max_sig_wave_m) + 1e-6,
            parameter_name: "weather.wave_height_m".to_string(),
            observed_value: f64::from(p.forecast_wave_height_m),
            limit_value: f64::from(p.vessel_class_max_sig_wave_m),
        });

        // 6. INV_CERT_VALIDITY: cert_expiry_ms > voyage_eta_ms
        self.declare_int("cert_expiry_ms", Some(i128::from(p.cert_expiry_ms)));
        self.declare_int("voyage_eta_ms", Some(i128::from(p.voyage_eta_ms)));
        self.assert_named(NamedSmtConstraint {
            rule_id: RULE_INV_CERT_VALIDITY.to_string(),
            smt2_expr: "(> cert_expiry_ms voyage_eta_ms)".to_string(),
            satisfied: p.cert_expiry_ms > p.voyage_eta_ms,
            parameter_name: "voyage.eta_ms".to_string(),
            observed_value: p.voyage_eta_ms as f64,
            limit_value: (p.cert_expiry_ms.saturating_sub(1)) as f64,
        });
    }

    /// Runs Z3 over every constraint in all stacked frames under the hard deadline.
    ///
    /// Each constraint `c_i` is loaded as `(assert (=> trk_i c_i))` and checked with
    /// `(check-sat-assuming (trk_0 ... trk_n))`. While Z3 answers `unsat`, the rules in its
    /// unsat core are recorded and dropped from the assumptions, so the result lists every
    /// rule that cannot hold, not only the first one Z3 finds. `unknown` (including the Z3
    /// timeout) is fail-closed.
    #[must_use]
    pub fn check(&self) -> Z3CheckResult {
        let start = Instant::now();
        let deadline = start + self.hard_timeout;

        let mut smt2 = String::with_capacity(1024);
        smt2.push_str("; CAELUS invariant check, reproducible with `z3 <file>.smt2`\n");
        smt2.push_str("(set-option :produce-unsat-cores true)\n");

        if !self.simulated_delay.is_zero() && self.simulated_delay >= self.hard_timeout {
            smt2.push_str("; solver_timeout_exceeded=true\n");
            return fail_closed_result(
                smt2,
                Z3_TIMEOUT_ID,
                self.simulated_delay.as_micros() as u64,
            );
        }

        let mut declared_vars: Vec<&SmtVarDecl> = Vec::new();
        let mut seen_var_names: BTreeSet<&str> = BTreeSet::new();
        for f in &self.frames {
            for v in &f.vars {
                if seen_var_names.insert(v.name.as_str()) {
                    declared_vars.push(v);
                }
            }
        }

        let constraints: Vec<&NamedSmtConstraint> = self
            .frames
            .iter()
            .flat_map(|f| f.constraints.iter())
            .collect();

        let solver = Solver::new();
        let mut params = Params::new();
        let timeout_ms = u32::try_from(self.hard_timeout.as_millis()).unwrap_or(u32::MAX);
        params.set_u32("timeout", timeout_ms.max(1));
        if solver.set_params(&params).is_err() {
            smt2.push_str("; set_params_failed=true\n");
            return fail_closed_result(smt2, "Z3_PARAMS_REJECTED", elapsed_us(start));
        }

        let mut decl_batch = String::with_capacity(declared_vars.len() * 64);
        for v in &declared_vars {
            decl_batch.push_str(&format!(
                "(declare-const {} {})\n",
                v.name,
                v.sort.smt_name()
            ));
            if let Some(obs) = &v.observed_smt {
                decl_batch.push_str(&format!("(assert (= {} {obs}))\n", v.name));
            }
        }
        if !decl_batch.is_empty() {
            if solver.load_smtlib2(decl_batch.as_str()).is_err() {
                smt2.push_str("; var_decl_batch_failed=true\n");
                return fail_closed_result(smt2, "Z3_VAR_DECL_REJECTED", elapsed_us(start));
            }
            smt2.push_str(&decl_batch);
        }

        let mut trackers: Vec<Bool> = Vec::with_capacity(constraints.len());
        let mut tracker_index: HashMap<String, usize> = HashMap::with_capacity(constraints.len());
        let mut rule_batch = String::with_capacity(constraints.len() * 96);
        let mut trk_names: Vec<String> = Vec::with_capacity(constraints.len());
        for (idx, c) in constraints.iter().enumerate() {
            let trk = format!("trk_{idx}_{}", smt_symbol(&c.rule_id));
            rule_batch.push_str(&format!(
                "(declare-const {trk} Bool)\n(assert (=> {trk} {}))\n",
                c.smt2_expr
            ));
            trk_names.push(trk);
        }
        if !rule_batch.is_empty() && solver.load_smtlib2(rule_batch.as_str()).is_ok() {
            smt2.push_str(&rule_batch);
            for (idx, trk) in trk_names.into_iter().enumerate() {
                tracker_index.insert(trk.clone(), idx);
                trackers.push(Bool::new_const(trk));
            }
        } else {
            for (idx, c) in constraints.iter().enumerate() {
                let trk = format!("trk_{idx}_{}", smt_symbol(&c.rule_id));
                let script = format!(
                    "(declare-const {trk} Bool)\n(assert (=> {trk} {}))\n",
                    c.smt2_expr
                );
                if solver.load_smtlib2(script.as_str()).is_ok() {
                    smt2.push_str(&script);
                } else {
                    // Unparseable term: the rule cannot be shown to hold, so it is asserted as false.
                    let fallback = format!(
                        "(declare-const {trk} Bool)\n; parse_error rule={} expr={}\n(assert (=> {trk} false))\n",
                        c.rule_id,
                        c.smt2_expr.replace('\n', " ")
                    );
                    if solver.load_smtlib2(fallback.as_str()).is_err() {
                        return fail_closed_result(smt2, "Z3_SCRIPT_REJECTED", elapsed_us(start));
                    }
                    smt2.push_str(&fallback);
                }
                tracker_index.insert(trk.clone(), idx);
                trackers.push(Bool::new_const(trk));
            }
        }

        smt2.push_str("(check-sat-assuming (");
        let names: Vec<String> = trackers.iter().map(ToString::to_string).collect();
        smt2.push_str(&names.join(" "));
        smt2.push_str("))\n(get-unsat-core)\n");

        let mut active: Vec<usize> = (0..trackers.len()).collect();
        let mut z3_violated: BTreeSet<usize> = BTreeSet::new();
        loop {
            if Instant::now() >= deadline {
                smt2.push_str("; hard_deadline_reached=true\n");
                return fail_closed_result(smt2, Z3_TIMEOUT_ID, elapsed_us(start));
            }
            let assumptions: Vec<Bool> = active.iter().map(|&i| trackers[i].clone()).collect();
            match solver.check_assumptions(&assumptions) {
                SatResult::Sat => break,
                SatResult::Unsat => {
                    let core: Vec<usize> = solver
                        .get_unsat_core()
                        .iter()
                        .filter_map(|b| tracker_index.get(&b.to_string()).copied())
                        .collect();
                    if core.is_empty() {
                        smt2.push_str("; empty_unsat_core=true\n");
                        return fail_closed_result(smt2, "Z3_EMPTY_UNSAT_CORE", elapsed_us(start));
                    }
                    z3_violated.extend(core.iter().copied());
                    active.retain(|i| !core.contains(i));
                }
                SatResult::Unknown => {
                    let reason = solver
                        .get_reason_unknown()
                        .unwrap_or_else(|| "unknown".to_string());
                    smt2.push_str(&format!(
                        "; z3_unknown_reason={}\n",
                        reason.replace('\n', " ")
                    ));
                    let id = if reason.contains("timeout") || reason.contains("canceled") {
                        Z3_TIMEOUT_ID
                    } else {
                        "Z3_UNKNOWN_FAIL_CLOSED"
                    };
                    return fail_closed_result(smt2, id, elapsed_us(start));
                }
            }
        }

        // Independent Rust-side evaluation of the same rules; disagreement fails closed.
        let rust_violated: BTreeSet<usize> = constraints
            .iter()
            .enumerate()
            .filter(|(_, c)| {
                !c.satisfied || !c.observed_value.is_finite() || !c.limit_value.is_finite()
            })
            .map(|(i, _)| i)
            .collect();
        if rust_violated != z3_violated {
            let differing: Vec<String> = rust_violated
                .symmetric_difference(&z3_violated)
                .map(|&i| constraints[i].rule_id.clone())
                .collect();
            smt2.push_str(&format!(
                "; crosscheck_mismatch rules={}\n",
                differing.join(",")
            ));
            return fail_closed_result(smt2, Z3_CROSSCHECK_MISMATCH_ID, elapsed_us(start));
        }

        let mut witnesses: Vec<UnsatRuleWitness> = z3_violated
            .iter()
            .map(|&i| {
                let c = constraints[i];
                let delta = c.limit_value - c.observed_value;
                UnsatRuleWitness {
                    rule_id: c.rule_id.clone(),
                    parameter: c.parameter_name.clone(),
                    observed: if c.observed_value.is_finite() {
                        c.observed_value
                    } else {
                        0.0
                    },
                    required_bound: if c.limit_value.is_finite() {
                        c.limit_value
                    } else {
                        0.0
                    },
                    minimal_delta: if delta.is_finite() { delta } else { 0.0 },
                    smt2_named_assertion: format!("(assert (=> {} {}))", names[i], c.smt2_expr),
                }
            })
            .collect();

        // Canonical deterministic ordering of unsat_core IDs & witnesses (Item 10 & 16)
        witnesses.sort_by(|a, b| a.rule_id.cmp(&b.rule_id));
        witnesses.dedup_by(|a, b| a.rule_id == b.rule_id);

        let unsat_core_ids: Vec<String> = witnesses.iter().map(|w| w.rule_id.clone()).collect();
        let verdict = if unsat_core_ids.is_empty() {
            Z3FormalVerdict::Sat
        } else {
            Z3FormalVerdict::Unsat
        };

        let mut witness_model: BTreeMap<String, String> = BTreeMap::new();
        if verdict == Z3FormalVerdict::Sat {
            if let Some(model) = solver.get_model() {
                for v in &declared_vars {
                    let rendered = match v.sort {
                        SmtVarSort::Real => model
                            .eval(&Real::new_const(v.name.as_str()), true)
                            .map(|val| val.to_string()),
                        SmtVarSort::Int => model
                            .eval(&Int::new_const(v.name.as_str()), true)
                            .map(|val| val.to_string()),
                        SmtVarSort::Bool => model
                            .eval(&Bool::new_const(v.name.as_str()), true)
                            .map(|val| val.to_string()),
                    };
                    if let Some(text) = rendered {
                        witness_model.insert(v.name.clone(), text);
                    }
                }
            }
        }

        // The solver version is reported separately (`z3_solver_version()`) so the script and its
        // hash stay identical across Z3 releases for the same inputs.
        smt2.push_str(&format!("; verdict={}\n", verdict.as_str()));

        let proof_sha256 = hex::encode(Sha256::digest(smt2.as_bytes()));
        Z3CheckResult {
            verdict,
            mutation_allowed: verdict.allows_mutation(),
            unsat_core_ids,
            witnesses,
            witness_model,
            elapsed_micros: elapsed_us(start),
            smt2_proof_script: smt2,
            proof_sha256,
        }
    }

    /// Scoped incremental transaction helper: `push()`, asserts proposal, `check()`, and `pop()`.
    pub fn check_proposal_transaction(
        &mut self,
        proposal: &MaritimeActionProposal,
    ) -> Z3CheckResult {
        self.push();
        self.assert_proposal_invariants(proposal);
        let result = self.check();
        let _ = self.pop();
        #[cfg(feature = "real-z3")]
        let result = Self::cross_check_with_real_z3(proposal, result);
        result
    }

    /// With the `real-z3` feature every proposal verdict is independently cross-checked by a
    /// second integer-millimeter negation encoding in Z3 (`z3_real`). Any disagreement on the six
    /// core invariant families fails closed (`UNKNOWN_REJECTED`).
    #[cfg(feature = "real-z3")]
    pub(crate) fn cross_check_with_real_z3(
        p: &MaritimeActionProposal,
        result: Z3CheckResult,
    ) -> Z3CheckResult {
        // Timeouts and fail-closed verdicts are preserved as-is.
        if result.verdict == Z3FormalVerdict::UnknownRejected {
            return result;
        }
        const CORE_RULES: [&str; 6] = [
            RULE_INV_BERTH_DRAFT,
            RULE_INV_PAX_CAP,
            RULE_INV_PORT_DAG,
            RULE_INV_SANCTION_BLOCK,
            RULE_INV_WEATHER_LIMIT,
            RULE_INV_CERT_VALIDITY,
        ];
        // Outer frames may carry extra rules this cross-check does not model; compare core rules only.
        let reference: Vec<String> = result
            .unsat_core_ids
            .iter()
            .filter(|id| CORE_RULES.contains(&id.as_str()))
            .cloned()
            .collect();
        let real = crate::z3_real::real_z3_violated_rules(p);
        if real == reference {
            return result;
        }
        let mut smt2 = result.smt2_proof_script;
        smt2.push_str("; real_z3_disagreement=true\n; verdict=UNKNOWN_REJECTED\n");
        let proof_sha256 = hex::encode(Sha256::digest(smt2.as_bytes()));
        Z3CheckResult {
            verdict: Z3FormalVerdict::UnknownRejected,
            mutation_allowed: false,
            unsat_core_ids: vec!["Z3_REAL_SOLVER_DISAGREEMENT".to_string()],
            witnesses: result.witnesses,
            witness_model: result.witness_model,
            elapsed_micros: result.elapsed_micros,
            smt2_proof_script: smt2,
            proof_sha256,
        }
    }
}

fn elapsed_us(start: Instant) -> u64 {
    u64::try_from(start.elapsed().as_micros()).unwrap_or(u64::MAX)
}

fn fail_closed_result(mut smt2: String, reason_id: &str, elapsed_micros: u64) -> Z3CheckResult {
    smt2.push_str(&format!("; verdict=UNKNOWN_REJECTED reason={reason_id}\n"));
    let digest = hex::encode(Sha256::digest(smt2.as_bytes()));
    Z3CheckResult {
        verdict: Z3FormalVerdict::UnknownRejected,
        mutation_allowed: false,
        unsat_core_ids: vec![reason_id.to_string()],
        witnesses: Vec::new(),
        witness_model: BTreeMap::new(),
        elapsed_micros,
        smt2_proof_script: smt2,
        proof_sha256: digest,
    }
}

/// Keeps only characters that are safe in an SMT-LIB2 simple symbol.
fn smt_symbol(raw: &str) -> String {
    raw.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    fn valid_proposal() -> MaritimeActionProposal {
        MaritimeActionProposal {
            proposal_id: Uuid::from_u128(1),
            vessel_uid: Uuid::from_u128(2),
            berth_uid: Some(Uuid::from_u128(3)),
            cited_uids: vec![Uuid::from_u128(2), Uuid::from_u128(3)],
            vessel_draft_m: 6.2,
            under_keel_clearance_m: 1.5,
            berth_max_draft_m: 9.0,
            manifest_pax_count: 320,
            vessel_pax_cert_cap: 450,
            sanction_risk_tier: 0,
            explicit_authority_override: false,
            forecast_wave_height_m: 1.8,
            vessel_class_max_sig_wave_m: 3.5,
            cert_expiry_ms: 1_900_000_000_000,
            voyage_eta_ms: 1_800_000_000_000,
            port_dag_facts: vec![FacilityGovernanceFact {
                facility_uid: Uuid::from_u128(10),
                governing_authority_count: 1,
                acyclic_verified: true,
            }],
        }
    }

    #[test]
    fn incremental_push_pop_unsat_core_and_fail_closed_timeout() -> Result<(), String> {
        let mut solver = Z3IncrementalSolver::default();
        assert_eq!(solver.depth(), 0);

        let ok_prop = valid_proposal();
        let ok_res = solver.check_proposal_transaction(&ok_prop);
        assert_eq!(ok_res.verdict, Z3FormalVerdict::Sat);
        assert!(ok_res.mutation_allowed);
        assert!(ok_res.unsat_core_ids.is_empty());
        assert_eq!(solver.depth(), 0);

        // Violate INV_BERTH_DRAFT and INV_PAX_CAP in a pushed transaction
        let mut bad_prop = valid_proposal();
        bad_prop.vessel_draft_m = 8.4; // 8.4 + 1.5 = 9.9 > 9.0
        bad_prop.manifest_pax_count = 500; // 500 > 450
        let bad_res = solver.check_proposal_transaction(&bad_prop);
        assert_eq!(bad_res.verdict, Z3FormalVerdict::Unsat);
        assert!(!bad_res.mutation_allowed);
        assert_eq!(
            bad_res.unsat_core_ids,
            vec![
                RULE_INV_BERTH_DRAFT.to_string(),
                RULE_INV_PAX_CAP.to_string()
            ]
        );

        // Context popped cleanly -> next valid transaction still SAT
        let after_pop = solver.check_proposal_transaction(&ok_prop);
        assert_eq!(after_pop.verdict, Z3FormalVerdict::Sat);

        // Hard 250ms timeout -> UNKNOWN_REJECTED (fail-closed)
        solver.set_simulated_delay(Duration::from_millis(260));
        let timeout_res = solver.check_proposal_transaction(&ok_prop);
        assert_eq!(timeout_res.verdict, Z3FormalVerdict::UnknownRejected);
        assert!(!timeout_res.mutation_allowed);

        // Audit record sealing & integrity verification
        let genesis = "0".repeat(64);
        let audit = DecisionAuditRecord::seal(
            1,
            1_796_000_000_000,
            "PORT_CAPTAIN",
            &"a".repeat(64),
            &ok_prop,
            &ok_res,
            &genesis,
        )?;
        assert!(audit.verify_integrity(&genesis));
        assert!(!audit.verify_integrity(&"f".repeat(64)));

        // Strict deny_unknown_fields check
        let rogue_json = r#"{"rule_id":"X","smt2_expr":"true","satisfied":true,"parameter_name":"p","observed_value":1.0,"limit_value":2.0,"rogue_extra":123}"#;
        assert!(serde_json::from_str::<NamedSmtConstraint>(rogue_json).is_err());

        Ok(())
    }

    proptest! {
        #[test]
        fn prop_z3_berth_draft_and_pax_invariants_exact(
            draft in 1.0f32..20.0f32,
            ukc in 0.5f32..4.0f32,
            berth_max in 2.0f32..25.0f32,
            pax in 0u32..2000u32,
            cap in 50u32..2000u32,
        ) {
            let mut prop = valid_proposal();
            prop.vessel_draft_m = draft;
            prop.under_keel_clearance_m = ukc;
            prop.berth_max_draft_m = berth_max;
            prop.manifest_pax_count = pax;
            prop.vessel_pax_cert_cap = cap;

            let mut solver = Z3IncrementalSolver::default();
            let res = solver.check_proposal_transaction(&prop);

            let draft_ok = f64::from(draft) + f64::from(ukc) <= f64::from(berth_max) + 1e-6;
            let pax_ok = pax <= cap;

            if draft_ok && pax_ok {
                prop_assert_eq!(res.verdict, Z3FormalVerdict::Sat);
                prop_assert!(res.mutation_allowed);
            } else {
                prop_assert_eq!(res.verdict, Z3FormalVerdict::Unsat);
                prop_assert!(!res.mutation_allowed);
                if !draft_ok {
                    prop_assert!(res.unsat_core_ids.iter().any(|r| r == RULE_INV_BERTH_DRAFT));
                }
                if !pax_ok {
                    prop_assert!(res.unsat_core_ids.iter().any(|r| r == RULE_INV_PAX_CAP));
                }
            }
        }
    }
}
