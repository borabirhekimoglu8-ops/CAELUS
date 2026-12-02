//! Proof-Carrying Actions, Unsat-Core Minimal Parameter Fix Translator, Citation-Bound Schema,
//! Counterfactual Engine, Red-Team/Blue-Team Cross-Check & RBAC Boundaries (Items 56–60, 71, 72).

use caelus_core::z3_formal::{
    DecisionAuditRecord, MaritimeActionProposal, Z3CheckResult, Z3FormalVerdict,
    RULE_INV_BERTH_DRAFT, RULE_INV_CERT_VALIDITY, RULE_INV_PAX_CAP, RULE_INV_PORT_DAG,
    RULE_INV_SANCTION_BLOCK, RULE_INV_WEATHER_LIMIT,
};
use caelus_hybrid_db::arrow_bridge::{
    build_assistant_spatial_intent_batch, encode_record_batch_ipc_stream,
    AssistantSpatialIntentArrowRow, SpatialIntentActionType,
};
use caelus_hybrid_db::duckdb_engine::CounterfactualBranchRow;
use caelus_hybrid_db::HybridMaritimeKernel;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

/// Item 72: Role-Based Access & Action Boundaries (`Captain`, `Agent`, `PortAuthority`, `Auditor`,
/// plus operational bridge/director roles).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ActorRole {
    Captain,
    Agent,
    PortAuthority,
    Auditor,
    ObserverReadOnly,
    WatchOfficer,
    PortCaptain,
    FleetDirector,
    SystemAuditor,
}

impl ActorRole {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Captain => "CAPTAIN",
            Self::Agent => "AGENT",
            Self::PortAuthority => "PORT_AUTHORITY",
            Self::Auditor => "AUDITOR",
            Self::ObserverReadOnly => "OBSERVER_READ_ONLY",
            Self::WatchOfficer => "WATCH_OFFICER",
            Self::PortCaptain => "PORT_CAPTAIN",
            Self::FleetDirector => "FLEET_DIRECTOR",
            Self::SystemAuditor => "SYSTEM_AUDITOR",
        }
    }

    #[must_use]
    pub const fn can_propose_state_mutation(self) -> bool {
        matches!(
            self,
            Self::Captain
                | Self::Agent
                | Self::PortAuthority
                | Self::WatchOfficer
                | Self::PortCaptain
                | Self::FleetDirector
        )
    }

    /// Scopes allowed spatial/operational action categories per role (Item 72).
    #[must_use]
    pub const fn can_execute_action_type(self, action_type: SpatialIntentActionType) -> bool {
        match self {
            Self::Auditor | Self::SystemAuditor | Self::ObserverReadOnly => false,
            Self::Agent => matches!(
                action_type,
                SpatialIntentActionType::Briefing
                    | SpatialIntentActionType::EphemeralLayer
                    | SpatialIntentActionType::Scrub4D
            ),
            Self::Captain
            | Self::PortAuthority
            | Self::WatchOfficer
            | Self::PortCaptain
            | Self::FleetDirector => true,
        }
    }

    #[must_use]
    pub const fn can_authorize_sanction_override(self) -> bool {
        matches!(self, Self::PortAuthority | Self::FleetDirector)
    }

    #[must_use]
    pub const fn can_read_full_audit_ledger(self) -> bool {
        matches!(
            self,
            Self::Auditor | Self::SystemAuditor | Self::PortAuthority | Self::FleetDirector
        )
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GovernanceError {
    RbacDenied(String),
    UncitedClaimBlocked,
    DanglingCitationUid(Uuid),
    ProofNotSat(Z3FormalVerdict),
    ProofTamperDetected,
    Storage(String),
}

impl std::fmt::Display for GovernanceError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::RbacDenied(msg) => write!(f, "RBAC boundary violation: {msg}"),
            Self::UncitedClaimBlocked => {
                write!(f, "citation-bound generation blocked uncited claim")
            }
            Self::DanglingCitationUid(uid) => {
                write!(f, "cited caelus_uid {uid} not found in verified ontology")
            }
            Self::ProofNotSat(v) => write!(f, "proof-carrying action rejected: Z3={}", v.as_str()),
            Self::ProofTamperDetected => write!(f, "Z3 proof SHA-256 digest mismatch"),
            Self::Storage(msg) => write!(f, "governance storage error: {msg}"),
        }
    }
}

impl std::error::Error for GovernanceError {}

/// Minimal actionable parameter repair synthesized from Z3 `unsat_core` witnesses (Item 57).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MinimalParameterFix {
    pub rule_id: String,
    pub target_parameter: String,
    pub current_value: f64,
    pub required_target_value: f64,
    pub adjustment_delta: f64,
    pub unit: String,
    pub instruction_en: String,
    pub instruction_tr: String,
}

/// Translates Z3 `UNSAT` witnesses into minimal deterministic parameter fixes (Item 57).
#[must_use]
pub fn translate_unsat_core_minimal_fixes(
    check: &Z3CheckResult,
    proposal: &MaritimeActionProposal,
) -> Vec<MinimalParameterFix> {
    if check.verdict == Z3FormalVerdict::Sat {
        return Vec::new();
    }
    let mut fixes = Vec::with_capacity(check.witnesses.len().max(1));
    for w in &check.witnesses {
        match w.rule_id.as_str() {
            RULE_INV_BERTH_DRAFT => {
                let max_vessel_draft = (f64::from(proposal.berth_max_draft_m)
                    - f64::from(proposal.under_keel_clearance_m))
                .max(0.0);
                let reduce_by = (f64::from(proposal.vessel_draft_m) - max_vessel_draft).max(0.01);
                fixes.push(MinimalParameterFix {
                    rule_id: w.rule_id.clone(),
                    target_parameter: "vessel_draft_m".to_string(),
                    current_value: f64::from(proposal.vessel_draft_m),
                    required_target_value: max_vessel_draft,
                    adjustment_delta: -reduce_by,
                    unit: "meters".to_string(),
                    instruction_en: format!(
                        "Reduce vessel draft by {reduce_by:.2} m (to <= {max_vessel_draft:.2} m) or reassign to a berth with max_draft_m >= {:.2} m.",
                        w.observed
                    ),
                    instruction_tr: format!(
                        "Gemi su cekimini {reduce_by:.2} m azaltin (<= {max_vessel_draft:.2} m) veya en az {:.2} m derinlikli rihtima yonlendirin.",
                        w.observed
                    ),
                });
            }
            RULE_INV_PAX_CAP => {
                let excess = proposal
                    .manifest_pax_count
                    .saturating_sub(proposal.vessel_pax_cert_cap);
                fixes.push(MinimalParameterFix {
                    rule_id: w.rule_id.clone(),
                    target_parameter: "manifest_pax_count".to_string(),
                    current_value: f64::from(proposal.manifest_pax_count),
                    required_target_value: f64::from(proposal.vessel_pax_cert_cap),
                    adjustment_delta: -(excess as f64),
                    unit: "passengers".to_string(),
                    instruction_en: format!(
                        "Reduce manifest passenger count by {excess} (to certified cap {}).",
                        proposal.vessel_pax_cert_cap
                    ),
                    instruction_tr: format!(
                        "Manifesto yolcu sayisini {excess} kisi azaltarak sertifika sinirina ({}) indirin.",
                        proposal.vessel_pax_cert_cap
                    ),
                });
            }
            RULE_INV_WEATHER_LIMIT => {
                let wave_excess = (f64::from(proposal.forecast_wave_height_m)
                    - f64::from(proposal.vessel_class_max_sig_wave_m))
                .max(0.01);
                fixes.push(MinimalParameterFix {
                    rule_id: w.rule_id.clone(),
                    target_parameter: "forecast_wave_height_m".to_string(),
                    current_value: f64::from(proposal.forecast_wave_height_m),
                    required_target_value: f64::from(proposal.vessel_class_max_sig_wave_m),
                    adjustment_delta: -wave_excess,
                    unit: "meters".to_string(),
                    instruction_en: format!(
                        "Hold departure until significant wave height drops by {wave_excess:.2} m (<= {:.2} m class limit).",
                        proposal.vessel_class_max_sig_wave_m
                    ),
                    instruction_tr: format!(
                        "Belirgin dalga yuksekligi {wave_excess:.2} m dusene kadar (<= {:.2} m klas siniri) kalkisi bekletin.",
                        proposal.vessel_class_max_sig_wave_m
                    ),
                });
            }
            RULE_INV_CERT_VALIDITY => {
                let overrun_ms = (proposal.voyage_eta_ms - proposal.cert_expiry_ms).max(0) + 60_000;
                let overrun_hours = overrun_ms as f64 / 3_600_000.0;
                fixes.push(MinimalParameterFix {
                    rule_id: w.rule_id.clone(),
                    target_parameter: "voyage_eta_ms".to_string(),
                    current_value: proposal.voyage_eta_ms as f64,
                    required_target_value: (proposal.cert_expiry_ms - 60_000) as f64,
                    adjustment_delta: -(overrun_ms as f64),
                    unit: "epoch_ms".to_string(),
                    instruction_en: format!(
                        "Renew statutory certificate or advance ETA by {overrun_hours:.2} hours before certificate expiry."
                    ),
                    instruction_tr: format!(
                        "Yasal sertifikayi yenileyin veya varis zamanini sertifika bitisinden {overrun_hours:.2} saat onceye cekin."
                    ),
                });
            }
            RULE_INV_SANCTION_BLOCK => {
                fixes.push(MinimalParameterFix {
                    rule_id: w.rule_id.clone(),
                    target_parameter: "explicit_authority_override".to_string(),
                    current_value: f64::from(proposal.sanction_risk_tier),
                    required_target_value: 2.0,
                    adjustment_delta: 0.0,
                    unit: "risk_tier".to_string(),
                    instruction_en: "Critical sanctions exposure detected: block port call or attach FleetDirector explicit_authority_override license.".to_string(),
                    instruction_tr: "Kritik yaptirim maruziyeti: ugragi engelleyin veya Filo Direktoru yetki istisnasi tanimlayin.".to_string(),
                });
            }
            RULE_INV_PORT_DAG => {
                fixes.push(MinimalParameterFix {
                    rule_id: w.rule_id.clone(),
                    target_parameter: "governing_authority_count".to_string(),
                    current_value: w.observed,
                    required_target_value: 1.0,
                    adjustment_delta: 1.0 - w.observed,
                    unit: "edges".to_string(),
                    instruction_en: "Bind each CoastalFacility to exactly one governing PortAuthority in Kuzu ontology.".to_string(),
                    instruction_tr: "Her kiyi tesisini Kuzu ontolojisinde tam olarak tek bir Liman Baskanligina baglayin.".to_string(),
                });
            }
            other => {
                fixes.push(MinimalParameterFix {
                    rule_id: other.to_string(),
                    target_parameter: w.parameter.clone(),
                    current_value: w.observed,
                    required_target_value: w.required_bound,
                    adjustment_delta: w.minimal_delta,
                    unit: "canonical".to_string(),
                    instruction_en: format!(
                        "Adjust {} from {:.3} to satisfy bound {:.3}.",
                        w.parameter, w.observed, w.required_bound
                    ),
                    instruction_tr: format!(
                        "{} parametresini {:.3} degerinden {:.3} sinirina getirin.",
                        w.parameter, w.observed, w.required_bound
                    ),
                });
            }
        }
    }
    if fixes.is_empty() && check.verdict == Z3FormalVerdict::UnknownRejected {
        fixes.push(MinimalParameterFix {
            rule_id: "Z3_TIMEOUT_FAIL_CLOSED".to_string(),
            target_parameter: "solver_budget_ms".to_string(),
            current_value: check.elapsed_micros as f64 / 1000.0,
            required_target_value: 250.0,
            adjustment_delta: 0.0,
            unit: "ms".to_string(),
            instruction_en: "Solver exceeded 250ms fail-closed timeout; decompose batch constraints and retry.".to_string(),
            instruction_tr: "Cozucu 250ms emniyet suresini asti (fail-closed); kisitlari bolerek tekrar deneyin.".to_string(),
        });
    }
    fixes
}

/// Citation-Bound Claim Schema (`deny_unknown_fields`, Item 58).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CitedAssistantClaim {
    pub statement: String,
    pub cited_node_uids: Vec<Uuid>,
    pub clause_ref: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CitationBoundGeneration {
    pub generation_id: Uuid,
    pub snapshot_version: String,
    pub claims: Vec<CitedAssistantClaim>,
}

impl CitationBoundGeneration {
    /// Rejects empty claim sets, uncited statements (`cited_node_uids.is_empty()`), or UIDs absent from Kuzu!
    pub fn validate_against_kernel(
        &self,
        kernel: &HybridMaritimeKernel,
    ) -> Result<(), GovernanceError> {
        if self.claims.is_empty() || self.snapshot_version.trim().is_empty() {
            return Err(GovernanceError::UncitedClaimBlocked);
        }
        for claim in &self.claims {
            if claim.statement.trim().is_empty() || claim.cited_node_uids.is_empty() {
                return Err(GovernanceError::UncitedClaimBlocked);
            }
            for &uid in &claim.cited_node_uids {
                if !kernel.kuzu.contains_uid(&uid) {
                    return Err(GovernanceError::DanglingCitationUid(uid));
                }
            }
        }
        Ok(())
    }
}

/// Proof-Carrying Action Envelope (Items 56, 71, 72): guarantees RBAC, Citations, Z3 `SAT`, and Flight Recorder seal.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ProofCarryingActionEnvelope {
    pub intent_id: Uuid,
    pub actor_role: ActorRole,
    pub action_type: SpatialIntentActionType,
    pub z3_check: Z3CheckResult,
    pub audit_record: DecisionAuditRecord,
    pub minimal_fixes: Vec<MinimalParameterFix>,
    pub execution_permitted: bool,
}

impl ProofCarryingActionEnvelope {
    /// Verifies cryptographic proof hash & `SAT` verdict before allowing state execution.
    pub fn verify_before_execution(&self) -> Result<(), GovernanceError> {
        let recomputed_sha =
            hex::encode(Sha256::digest(self.z3_check.smt2_proof_script.as_bytes()));
        if recomputed_sha != self.z3_check.proof_sha256 {
            return Err(GovernanceError::ProofTamperDetected);
        }
        if self.z3_check.verdict != Z3FormalVerdict::Sat || !self.execution_permitted {
            return Err(GovernanceError::ProofNotSat(self.z3_check.verdict));
        }
        Ok(())
    }

    /// Converts this decision envelope into an `AssistantSpatialIntentArrowRow` (`contracts/ipc_arrow_contract.json`).
    pub fn to_arrow_intent_row(
        &self,
        target_time_start_ms: Option<i64>,
        target_time_end_ms: Option<i64>,
        payload_json: String,
    ) -> Result<AssistantSpatialIntentArrowRow, GovernanceError> {
        let raw_sha = hex::decode(&self.audit_record.record_sha256)
            .map_err(|e| GovernanceError::Storage(format!("ledger sha256 hex decode: {e}")))?;
        let ledger_sha256: [u8; 32] = raw_sha
            .try_into()
            .map_err(|_| GovernanceError::Storage("ledger sha256 must be 32 bytes".to_string()))?;

        Ok(AssistantSpatialIntentArrowRow {
            intent_id: self.intent_id,
            z3_verdict: self.z3_check.verdict,
            unsat_core_rule_ids: self.z3_check.unsat_core_ids.clone(),
            cited_node_uids: self.audit_record.cited_uids.clone(),
            action_type: self.action_type,
            target_time_start_ms,
            target_time_end_ms,
            payload_json,
            ledger_sha256,
        })
    }

    pub fn to_arrow_ipc_bytes(
        &self,
        target_time_start_ms: Option<i64>,
        target_time_end_ms: Option<i64>,
        payload_json: String,
    ) -> Result<Vec<u8>, GovernanceError> {
        let row =
            self.to_arrow_intent_row(target_time_start_ms, target_time_end_ms, payload_json)?;
        let batch =
            build_assistant_spatial_intent_batch(&[row]).map_err(GovernanceError::Storage)?;
        encode_record_batch_ipc_stream(&batch).map_err(GovernanceError::Storage)
    }
}

/// Evaluates RBAC boundaries, Citation FK existence, Z3 Formal Invariants, and Flight Recorder sealing (Items 56, 57, 58, 71, 72).
pub fn evaluate_governed_action(
    kernel: &mut HybridMaritimeKernel,
    actor_role: ActorRole,
    action_type: SpatialIntentActionType,
    mut proposal: MaritimeActionProposal,
    timestamp_ms: i64,
) -> Result<ProofCarryingActionEnvelope, GovernanceError> {
    if !actor_role.can_propose_state_mutation() {
        return Err(GovernanceError::RbacDenied(format!(
            "role {} cannot propose operational actions",
            actor_role.as_str()
        )));
    }
    if !actor_role.can_execute_action_type(action_type) {
        return Err(GovernanceError::RbacDenied(format!(
            "role {} is scoped out of action_type {}",
            actor_role.as_str(),
            action_type.as_str()
        )));
    }
    if proposal.explicit_authority_override && !actor_role.can_authorize_sanction_override() {
        return Err(GovernanceError::RbacDenied(format!(
            "role {} is not permitted to set explicit_authority_override",
            actor_role.as_str()
        )));
    }
    if proposal.cited_uids.is_empty() {
        return Err(GovernanceError::UncitedClaimBlocked);
    }
    for &uid in &proposal.cited_uids {
        if !kernel.kuzu.contains_uid(&uid) {
            return Err(GovernanceError::DanglingCitationUid(uid));
        }
    }

    // Bind live Kuzu Port Hierarchy DAG facts into proposal if empty
    if proposal.port_dag_facts.is_empty() {
        proposal.port_dag_facts = kernel
            .kuzu
            .verify_port_dag_facts()
            .map_err(GovernanceError::Storage)?;
    }

    let snapshot_hash = kernel.kuzu.snapshot_version_sha256();
    let (audit_record, z3_check) = kernel
        .duckdb
        .evaluate_and_record_z3_decision(
            &mut kernel.z3,
            actor_role.as_str(),
            &snapshot_hash,
            &proposal,
            timestamp_ms,
        )
        .map_err(GovernanceError::Storage)?;

    let minimal_fixes = translate_unsat_core_minimal_fixes(&z3_check, &proposal);
    let execution_permitted = z3_check.verdict == Z3FormalVerdict::Sat;

    Ok(ProofCarryingActionEnvelope {
        intent_id: proposal.proposal_id,
        actor_role,
        action_type,
        z3_check,
        audit_record,
        minimal_fixes,
        execution_permitted,
    })
}

/// Deterministic Counterfactual Comparison Report (Item 59).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CounterfactualComparisonReport {
    pub baseline_branch: CounterfactualBranchRow,
    pub candidate_branch: CounterfactualBranchRow,
    pub candidate_fixes: Vec<MinimalParameterFix>,
    pub net_fuel_saving_kg: f64,
    pub net_eta_delta_min: f64,
    pub recommended_branch_id: String,
}

pub fn run_deterministic_counterfactual(
    kernel: &mut HybridMaritimeKernel,
    baseline_proposal: &MaritimeActionProposal,
    baseline_speed_kn: f32,
    candidate_proposal: &MaritimeActionProposal,
    candidate_speed_kn: f32,
    distance_nm: f64,
    now_ms: i64,
) -> Result<CounterfactualComparisonReport, GovernanceError> {
    let (base_row, _base_z3) = kernel
        .duckdb
        .evaluate_isolated_counterfactual_branch(
            &mut kernel.z3,
            "CF_BASELINE",
            baseline_proposal,
            baseline_speed_kn,
            baseline_speed_kn,
            distance_nm,
            now_ms,
        )
        .map_err(GovernanceError::Storage)?;

    let (cand_row, cand_z3) = kernel
        .duckdb
        .evaluate_isolated_counterfactual_branch(
            &mut kernel.z3,
            "CF_CANDIDATE",
            candidate_proposal,
            baseline_speed_kn,
            candidate_speed_kn,
            distance_nm,
            now_ms,
        )
        .map_err(GovernanceError::Storage)?;

    let candidate_fixes = translate_unsat_core_minimal_fixes(&cand_z3, candidate_proposal);
    let net_fuel_saving_kg = -cand_row.delta_fuel_kg;
    let net_eta_delta_min = cand_row.delta_eta_min;

    let recommended_branch_id = if cand_row.z3_verdict == Z3FormalVerdict::Sat
        && (base_row.z3_verdict != Z3FormalVerdict::Sat || cand_row.delta_fuel_kg <= 0.0)
    {
        "CF_CANDIDATE".to_string()
    } else {
        "CF_BASELINE".to_string()
    };

    Ok(CounterfactualComparisonReport {
        baseline_branch: base_row,
        candidate_branch: cand_row,
        candidate_fixes,
        net_fuel_saving_kg,
        net_eta_delta_min,
        recommended_branch_id,
    })
}

/// Red-Team / Blue-Team Adversarial Stress Cross-Check for High-Risk Decisions (Item 60).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CrossCheckPosture {
    RobustSat,
    FragileUnderAdversarialShock,
    BlockedNominalUnsat,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RedBlueCrossCheckReport {
    pub posture: CrossCheckPosture,
    pub blue_team_nominal: Z3CheckResult,
    pub red_team_stressed: Z3CheckResult,
    pub red_team_failure_modes: Vec<MinimalParameterFix>,
}

/// Blue-Team evaluates nominal proposal; Red-Team injects worst-case physical/temporal shocks
/// (`+25%` wave height, `+0.35m` dynamic squat draft, `+4h` ETA delay) inside an isolated Z3 frame!
pub fn cross_check_red_blue_high_risk(
    kernel: &mut HybridMaritimeKernel,
    proposal: &MaritimeActionProposal,
) -> RedBlueCrossCheckReport {
    let blue = kernel.z3.check_proposal_transaction(proposal);
    if blue.verdict != Z3FormalVerdict::Sat {
        let fixes = translate_unsat_core_minimal_fixes(&blue, proposal);
        return RedBlueCrossCheckReport {
            posture: CrossCheckPosture::BlockedNominalUnsat,
            blue_team_nominal: blue.clone(),
            red_team_stressed: blue,
            red_team_failure_modes: fixes,
        };
    }

    let mut stressed = proposal.clone();
    stressed.vessel_draft_m += 0.35;
    stressed.forecast_wave_height_m *= 1.25;
    stressed.voyage_eta_ms = stressed.voyage_eta_ms.saturating_add(4 * 3_600_000);

    let red = kernel.z3.check_proposal_transaction(&stressed);
    let red_fixes = translate_unsat_core_minimal_fixes(&red, &stressed);
    let posture = if red.verdict == Z3FormalVerdict::Sat {
        CrossCheckPosture::RobustSat
    } else {
        CrossCheckPosture::FragileUnderAdversarialShock
    };

    RedBlueCrossCheckReport {
        posture,
        blue_team_nominal: blue,
        red_team_stressed: red,
        red_team_failure_modes: red_fixes,
    }
}
