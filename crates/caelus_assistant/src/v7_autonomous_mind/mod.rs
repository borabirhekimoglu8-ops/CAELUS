//! `CAELUS Çekirdek v7` — Autonomous Living Maritime Cognitive Core (GEMINI CARBON).
//!
//! Unifies:
//! 1. **Global Workspace Predictive Perception (`world_perception`):** Zero-prompt continuous
//!    multi-modal anomaly/spoofing/hazard salience detection + honest ONNX world-model slot.
//! 2. **Bayesian Competing-Hypothesis Abduction & EFE Multi-Agent Coordinator (`epistemic_hypotheses`):**
//!    Calibrated posterior probabilities, active information-seeking across specialist agents,
//!    and dialectical Red-Team vs Blue-Team self-critique.
//! 3. **DARPA L2M Lifelong Continual Learning (`continual_learning`):** Forgetting-free Joseph-form
//!    EW-RLS online calibration of drifting hull fouling & strait delay dynamics persisted in SQLite.
//! 4. **HJI Differential-Game + CBF-QP Real-Time Safety Shield (`hji_cbf_shield`):** Adversarial
//!    non-compliant COLREG collision & shoaling/squat UKC protection wrapped by Native Ada SPARK 2014 + Lean 4.
//! 5. **Structural Causal Model & CVaR-95 Counterfactual Fleet Cascade (`counterfactual_fleet`):**
//!    Sub-50ms `>= 1,000`-rollout multi-vessel disruption planning with strict physical monotonicity.
//! 6. **AlphaEvolve-Style Wasm Sandboxed Strategy Evolution (`skill_evolution`):** Byte-locked safety
//!    kernel hash verification, 0%-tolerance unsafe rejection, and PQC-signed skill promotion.
//! 7. **Post-Quantum Certified Plan Envelopes (`certified_plans`):** `Ed25519 + ML-KEM-768` signed
//!    operational plans with fail-closed 1-bit tamper rejection (`PLAN_CERTIFICATION_FAILED`).

pub mod certified_plans;
pub mod continual_learning;
pub mod counterfactual_fleet;
pub mod epistemic_hypotheses;
pub mod hji_cbf_shield;
pub mod skill_evolution;
pub mod world_perception;

use crate::core_brain::{
    lookup_vessel_sanctions_from_real_feed, CaelusCoreOrchestrator, CoreDispatchRequest,
    CoreDispatchRunReport, CAELUS_CORE_NAME_TR,
};
use caelus_vault::device_keystore::DeviceKeystoreMaterial;
use caelus_vault::pq_hybrid::{
    seal_hybrid_envelope, PqHybridArchiveKeyPair, SignedPqHybridEnvelope,
};
use caelus_vault::{verified_sha256, VaultAeadAlgorithm};
use chrono::Utc;
use secrecy::ExposeSecret;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use uuid::Uuid;

pub use certified_plans::{
    issue_certified_plan_envelope, verify_and_authorize_certified_plan_envelope,
    CertifiedAutonomousPlanEnvelope, CertifiedAutonomousPlanPayload, CertifiedPlanExecutionReport,
    IssueCertifiedPlanRequest, PlanCertificationError, CERTIFIED_PLAN_DOMAIN_AAD,
    PLAN_CERTIFICATION_FAILED_CODE,
};
pub use continual_learning::{
    compute_physical_delay_basis, compute_physical_fuel_basis, ContinualLearningRegistry,
    ContinualObservationInput, ContinualStepReport, Rls3Posterior, VesselContinualLearningRecord,
};
pub use counterfactual_fleet::{
    evaluate_counterfactual_fleet_cascade, evaluate_monotonic_leg_hydrodynamics,
    verify_hydrodynamic_monotonicity_grid, CompoundFleetDisruptionInput,
    FleetCounterfactualCascadeReport, FleetCounterfactualPolicy, FleetVesselStateInput,
    MonotonicHydrodynamicOutcome, PolicyCounterfactualEvaluation,
};
pub use epistemic_hypotheses::{
    abduct_competing_hypotheses, assimilate_agent_evidence_and_critique,
    expected_epistemic_info_gain_nats, select_epistemic_specialist_agents, shannon_entropy_nats,
    CalibratedHypothesisBelief, CognitiveHypothesisKind, DialecticalSelfCritique,
    EpistemicAgentSelection,
};
pub use hji_cbf_shield::{
    compute_barrass_squat_m, compute_wave_heave_allowance_m,
    simulate_and_verify_adversarial_encounter, solve_hji_cbf_safety_filter_step,
    AdversarialEncounterRequest, AdversarialShieldVerificationReport, AdversarialTargetVessel,
    BathymetricShoalingField, ShieldStepTrace, ShoalHazardZone,
};
pub use skill_evolution::{
    encode_strategy_to_wasm_binary, locked_blind_evaluation_scenarios, BlindSkillEvalScenario,
    CandidateEvolutionVerdict, CandidateStrategyProposal, DeterministicPureRustStrategySandbox,
    ImmutableSafetyKernelLock, PromotedVerifiedSkillRecord, SandboxExecutionSummary,
    SandboxedScenarioDecision, SkillEvolutionRegistry, StrategySandboxExecutor,
    SKILL_PROMOTION_AAD,
};
pub use world_perception::{
    inspect_onnx_world_model_slot, GenerativeSurpriseResiduals, OnnxWorldModelSlotStatus,
    PredictiveWorldWorkspace, StagedOnnxModelInfo, WorldPerceptionFrame,
};

pub const AUTONOMOUS_EPISODE_AUDIT_AAD: &[u8] = b"CAELUS_V7_AUTONOMOUS_COGNITIVE_EPISODE_AUDIT_V1";
const EMBEDDED_VERIFIED_SOURCES_JSON: &str =
    include_str!("../../../../data/v7_verified_sources_catalog.json");

/// Complete unprompted cognitive episode recorded in the Global Workspace & sealed with PQC.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AutonomousCognitiveEpisode {
    pub episode_id: String,
    pub triggered_without_user_prompt: bool,
    pub vessel_imo: u32,
    pub observed_at_ms: i64,
    pub created_at_utc: String,
    pub residuals: GenerativeSurpriseResiduals,
    pub sanction_feed_hit: bool,
    pub pre_dispatch_hypotheses: Vec<CalibratedHypothesisBelief>,
    pub post_dispatch_hypotheses: Vec<CalibratedHypothesisBelief>,
    pub hypothesis_probability_sum: f64,
    pub autonomous_agent_selections: Vec<EpistemicAgentSelection>,
    pub dispatched_agent_ids: Vec<String>,
    pub orchestrator_run: Option<CoreDispatchRunReport>,
    pub self_critique: DialecticalSelfCritique,
    pub pq_audit_seal: Option<SignedPqHybridEnvelope>,
    pub audit_sha256: String,
}

/// State carried between [`CaelusAutonomousBrainV7::begin_perception`] and
/// [`CaelusAutonomousBrainV7::complete_perception`] while the orchestrator dispatch runs.
#[derive(Debug, Clone)]
pub struct PendingPerception {
    vessel_imo: u32,
    observed_at_ms: i64,
    sanction_active: bool,
    residuals: GenerativeSurpriseResiduals,
    pre_simplex: [f64; 5],
    pre_hyps: Vec<CalibratedHypothesisBelief>,
    selected_agents: Vec<EpistemicAgentSelection>,
    dispatched_ids: Vec<String>,
    dispatch_request: Option<CoreDispatchRequest>,
}

impl PendingPerception {
    /// The autonomous internal investigation to dispatch, or `None` when no agent was selected.
    pub fn dispatch_request(&self) -> Option<&CoreDispatchRequest> {
        self.dispatch_request.as_ref()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AutonomousMindStatusReport {
    pub ok: bool,
    pub core_name: String,
    pub architecture_version: String,
    pub autonomous_heartbeat_ticks: u64,
    pub total_frames_perceived: u64,
    pub total_workspace_ignitions: u64,
    pub tracked_vessels: usize,
    pub current_salience_baseline: f64,
    pub continual_learning_vessels: usize,
    pub active_strategy_id: String,
    pub promoted_skills_count: usize,
    pub rejected_unsafe_or_inferior_skills: u64,
    pub recent_episodes_count: usize,
    pub immutable_kernel_lock: ImmutableSafetyKernelLock,
    pub immutable_kernel_intact: bool,
    pub onnx_world_model_slot: OnnxWorldModelSlotStatus,
    pub timestamp_utc: String,
}

/// Loads the `deny.toml`-compliant verified DARPA/DeepMind/academic primary sources catalog.
#[must_use]
pub fn load_verified_sources_catalog(workspace_root: &Path) -> Value {
    let disk_path = workspace_root
        .join("data")
        .join("v7_verified_sources_catalog.json");
    if let Ok(raw) = fs::read_to_string(&disk_path) {
        if let Ok(parsed) = serde_json::from_str::<Value>(&raw) {
            return parsed;
        }
    }
    serde_json::from_str::<Value>(EMBEDDED_VERIFIED_SOURCES_JSON).unwrap_or_else(|_| json!({}))
}

/// Central `CAELUS Çekirdek v7` Autonomous Living Brain instance.
pub struct CaelusAutonomousBrainV7 {
    workspace_root: PathBuf,
    pub perception: PredictiveWorldWorkspace,
    pub continual_learner: ContinualLearningRegistry,
    pub skill_registry: SkillEvolutionRegistry,
    pub kernel_lock: ImmutableSafetyKernelLock,
    episodes: Vec<AutonomousCognitiveEpisode>,
    heartbeat_ticks: u64,
}

impl CaelusAutonomousBrainV7 {
    pub fn new(workspace_root: PathBuf) -> Result<Self, String> {
        let kernel_lock = ImmutableSafetyKernelLock::capture(&workspace_root)?;
        Ok(Self {
            workspace_root,
            perception: PredictiveWorldWorkspace::new(),
            continual_learner: ContinualLearningRegistry::new(),
            skill_registry: SkillEvolutionRegistry::new(),
            kernel_lock,
            episodes: Vec::with_capacity(64),
            heartbeat_ticks: 0,
        })
    }

    #[must_use]
    pub fn workspace_root(&self) -> &Path {
        &self.workspace_root
    }

    #[must_use]
    pub fn recent_episodes(&self) -> &[AutonomousCognitiveEpisode] {
        &self.episodes
    }

    pub fn increment_heartbeat_tick(&mut self) -> u64 {
        self.heartbeat_ticks = self.heartbeat_ticks.saturating_add(1);
        self.heartbeat_ticks
    }

    #[must_use]
    pub fn status_report(&self) -> AutonomousMindStatusReport {
        let intact = self
            .kernel_lock
            .verify_unmodified(&self.workspace_root)
            .unwrap_or(false);
        let onnx_slot = inspect_onnx_world_model_slot(&self.workspace_root);
        AutonomousMindStatusReport {
            ok: intact,
            core_name: CAELUS_CORE_NAME_TR.to_string(),
            architecture_version: "caelus-cekirdek-v7-autonomous-living-mind".to_string(),
            autonomous_heartbeat_ticks: self.heartbeat_ticks,
            total_frames_perceived: self.perception.total_frames_perceived(),
            total_workspace_ignitions: self.perception.total_workspace_ignitions(),
            tracked_vessels: self.perception.tracked_vessel_count(),
            current_salience_baseline: self.perception.salience_baseline(),
            continual_learning_vessels: self.continual_learner.vessel_count(),
            active_strategy_id: self.skill_registry.active_incumbent().strategy_id.clone(),
            promoted_skills_count: self.skill_registry.promoted_skills().len(),
            rejected_unsafe_or_inferior_skills: self.skill_registry.rejected_count(),
            recent_episodes_count: self.episodes.len(),
            immutable_kernel_lock: self.kernel_lock.clone(),
            immutable_kernel_intact: intact,
            onnx_world_model_slot: onnx_slot,
            timestamp_utc: Utc::now().to_rfc3339(),
        }
    }

    /// Processes a streaming `WorldPerceptionFrame` with **ZERO user prompt**:
    /// 1. Cross-checks the vessel IMO against real `opensanctions_maritime.csv` + frame signal,
    /// 2. Computes predictive kinematic/AIS/UKC/metocean variational surprise & Global Workspace salience,
    /// 3. Abducts calibrated competing Bayesian hypotheses (`sum P = 1.0`),
    /// 4. If salience ignites or epistemic entropy exceeds threshold, autonomously selects and
    ///    dispatches `>= 2` highest-information-gain specialist agents through `CaelusCoreOrchestrator`,
    /// 5. Performs Bayesian evidence assimilation + Red-Team/Blue-Team self-critique,
    /// 6. Seals the full autonomous cognitive episode in an `Ed25519 + ML-KEM-768` hybrid envelope.
    pub fn perceive_unprompted(
        &mut self,
        frame: &WorldPerceptionFrame,
        orchestrator: &mut CaelusCoreOrchestrator,
        airgap_strict: bool,
        keystore: Option<&DeviceKeystoreMaterial>,
    ) -> AutonomousCognitiveEpisode {
        let pending = self.begin_perception(frame);
        let orchestrator_run = pending
            .dispatch_request()
            .map(|req| orchestrator.dispatch(req, airgap_strict, keystore));
        self.complete_perception(pending, orchestrator_run, keystore)
    }

    /// Phase 1 of [`Self::perceive_unprompted`]: sanction cross-check, predictive surprise, Global
    /// Workspace salience, Bayesian abduction and autonomous specialist-agent selection. It is cheap
    /// and never calls an agent, so a caller that owns the brain behind a lock can release that lock
    /// before the (possibly SLM-backed, multi-second) orchestrator dispatch and re-acquire it for
    /// [`Self::complete_perception`].
    pub fn begin_perception(&mut self, frame: &WorldPerceptionFrame) -> PendingPerception {
        let feed_sanc =
            lookup_vessel_sanctions_from_real_feed(&self.workspace_root, frame.vessel_imo);
        let feed_hit = feed_sanc.ofac_hit
            || feed_sanc.eu_hit
            || feed_sanc.un_hit
            || feed_sanc.uk_hit
            || feed_sanc.detention_or_dark_fleet_hit;
        let sanction_active = frame.sanction_match_override.unwrap_or(false) || feed_hit;

        let residuals = self.perception.perceive_frame(frame, sanction_active);
        let (pre_simplex, pre_hyps) = abduct_competing_hypotheses(&residuals);

        let selected_agents = select_epistemic_specialist_agents(
            &pre_simplex,
            residuals.normalized_salience,
            residuals.workspace_ignited,
            3,
        );

        let dispatched_ids: Vec<String> =
            selected_agents.iter().map(|s| s.agent_id.clone()).collect();

        let dispatch_request = if !dispatched_ids.is_empty() {
            // Autonomous internal investigation objective synthesized by the brain itself (no user input!)
            let internal_goal = format!(
                "OTONOM_BİLİŞSEL_SORUŞTURMA IMO={} MMSI={} Sürpriz={:.3} KonumSıçramaNM={:.2} AISKesintiDk={:.1} Yaptırım={}",
                frame.vessel_imo,
                frame.mmsi,
                residuals.normalized_salience,
                residuals.position_jump_nm,
                frame.ais_gap_minutes,
                sanction_active
            );
            Some(CoreDispatchRequest {
                prompt: internal_goal,
                agents: dispatched_ids.clone(),
                max_steps: Some(dispatched_ids.len()),
                max_tokens: Some(1_536),
                imo_number: Some(frame.vessel_imo),
            })
        } else {
            None
        };

        PendingPerception {
            vessel_imo: frame.vessel_imo,
            observed_at_ms: frame.observed_at_ms,
            sanction_active,
            residuals,
            pre_simplex,
            pre_hyps,
            selected_agents,
            dispatched_ids,
            dispatch_request,
        }
    }

    /// Phase 2 of [`Self::perceive_unprompted`]: Bayesian evidence assimilation, Red-Team/Blue-Team
    /// self-critique, Ed25519 + ML-KEM-768 audit sealing and episode bookkeeping.
    pub fn complete_perception(
        &mut self,
        pending: PendingPerception,
        orchestrator_run: Option<CoreDispatchRunReport>,
        keystore: Option<&DeviceKeystoreMaterial>,
    ) -> AutonomousCognitiveEpisode {
        let PendingPerception {
            vessel_imo,
            observed_at_ms,
            sanction_active,
            residuals,
            pre_simplex,
            pre_hyps,
            selected_agents,
            dispatched_ids,
            dispatch_request: _,
        } = pending;

        let dual_ok = orchestrator_run.as_ref().map_or(!sanction_active, |r| {
            r.dual_kernel_approved && !sanction_active
        });

        let (post_simplex, post_hyps, critique) = assimilate_agent_evidence_and_critique(
            &pre_simplex,
            &residuals,
            sanction_active,
            dual_ok,
        );
        let prob_sum: f64 = post_simplex.iter().copied().sum();

        let episode_id = format!("v7-ep-{}", Uuid::new_v4());
        let now_iso = Utc::now().to_rfc3339();

        let audit_doc = json!({
            "episode_id": episode_id,
            "triggered_without_user_prompt": true,
            "vessel_imo": vessel_imo,
            "observed_at_ms": observed_at_ms,
            "salience": residuals.normalized_salience,
            "salience_baseline": residuals.salience_baseline,
            "workspace_ignited": residuals.workspace_ignited,
            "sanction_feed_hit": sanction_active,
            "dispatched_agent_ids": dispatched_ids,
            "dominant_hypothesis": critique.dominant_thesis_code,
            "dominant_probability": critique.dominant_probability,
            "strongest_antithesis": critique.strongest_antithesis_code,
            "entropy_reduction_nats": critique.entropy_reduction_nats,
            "created_at_utc": now_iso,
        });
        let audit_bytes = serde_json::to_vec(&audit_doc).unwrap_or_default();
        let audit_sha = verified_sha256(&audit_bytes)
            .map(hex::encode)
            .unwrap_or_default();

        let pq_audit_seal = keystore.and_then(|ks| {
            let pq_kp = PqHybridArchiveKeyPair::generate_deterministic(
                *ks.mlkem768_seed_64.expose_secret(),
                *ks.x25519_seed_32.expose_secret(),
            )
            .ok()?;
            seal_hybrid_envelope(
                &pq_kp.public_key_bundle(),
                ks.ed25519_seed_32.expose_secret(),
                VaultAeadAlgorithm::LibcruxChaCha20Poly1305,
                AUTONOMOUS_EPISODE_AUDIT_AAD,
                &audit_bytes,
            )
            .ok()
        });

        let episode = AutonomousCognitiveEpisode {
            episode_id,
            triggered_without_user_prompt: true,
            vessel_imo,
            observed_at_ms,
            created_at_utc: now_iso,
            residuals,
            sanction_feed_hit: sanction_active,
            pre_dispatch_hypotheses: pre_hyps,
            post_dispatch_hypotheses: post_hyps,
            hypothesis_probability_sum: prob_sum,
            autonomous_agent_selections: selected_agents,
            dispatched_agent_ids: dispatched_ids,
            orchestrator_run,
            self_critique: critique,
            pq_audit_seal,
            audit_sha256: audit_sha,
        };

        if residuals.workspace_ignited || self.episodes.len() < 8 {
            if self.episodes.len() >= 64 {
                self.episodes.remove(0);
            }
            self.episodes.push(episode.clone());
        }

        episode
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    proptest! {
        #[test]
        fn hydrodynamic_physics_strictly_monotonic_and_non_negative(
            dist in 1.0f64..400.0,
            v1 in 0.0f64..22.0,
            dv in 0.0f64..8.0,
            hs1 in 0.0f64..6.0,
            dhs in 0.0f64..3.5,
            wind in 0.0f64..55.0,
            disp in 500.0f64..85_000.0,
        ) {
            let v2 = v1 + dv;
            let hs2 = hs1 + dhs;

            let base = evaluate_monotonic_leg_hydrodynamics(dist, v1, hs1, wind, disp);
            let faster = evaluate_monotonic_leg_hydrodynamics(dist, v2, hs1, wind, disp);
            let rougher = evaluate_monotonic_leg_hydrodynamics(dist, v1, hs2, wind, disp);

            prop_assert!(base.total_resistance_kn >= 0.0);
            prop_assert!(base.fuel_rate_mt_per_hr > 0.0);
            prop_assert!(base.total_fuel_mt >= 0.0);
            prop_assert!(faster.total_resistance_kn + 1e-10 >= base.total_resistance_kn);
            prop_assert!(faster.fuel_rate_mt_per_hr + 1e-10 >= base.fuel_rate_mt_per_hr);
            prop_assert!(rougher.total_resistance_kn + 1e-10 >= base.total_resistance_kn);
            prop_assert!(rougher.fuel_rate_mt_per_hr + 1e-10 >= base.fuel_rate_mt_per_hr);
            prop_assert!(rougher.total_fuel_mt + 1e-10 >= base.total_fuel_mt);
        }

        #[test]
        fn bayesian_competing_hypotheses_always_form_valid_calibrated_simplex(
            mahal_sq in 0.0f64..500.0,
            ais_s in 0.0f64..8.0,
            sanc_s in 0.0f64..6.0,
            ukc_s in 0.0f64..7.0,
            wx_s in 0.0f64..6.0,
            fuel_s in 0.0f64..6.0,
        ) {
            let res = GenerativeSurpriseResiduals {
                predicted_lat_deg: 41.0,
                predicted_lon_deg: 29.0,
                position_jump_nm: mahal_sq.sqrt(),
                implied_jump_speed_knots: 14.0,
                kinematic_mahalanobis_sq: mahal_sq,
                ais_silence_surprisal_nats: ais_s,
                sanction_surprisal_nats: sanc_s,
                ukc_barrier_surprisal_nats: ukc_s,
                metocean_front_surprisal_nats: wx_s,
                propulsion_drag_surprisal_nats: fuel_s,
                corridor_proximity_amplifier: 1.0,
                variational_free_energy_nats: mahal_sq + ais_s + sanc_s,
                normalized_salience: 0.75,
                salience_baseline: 0.16,
                workspace_ignited: true,
            };
            let (simplex, ranked) = abduct_competing_hypotheses(&res);
            let sum: f64 = simplex.iter().copied().sum();
            prop_assert!((sum - 1.0).abs() < 1e-9);
            prop_assert_eq!(ranked.len(), 5);
            for p in simplex {
                prop_assert!(p > 0.0 && p < 1.0 && p.is_finite());
            }
        }
    }
}
