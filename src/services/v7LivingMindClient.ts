/**
 * CAELUS Core v7 — Live Autonomous Living Mind HTTP & SSE Client
 *
 * Connects directly to CARBON's live `caelus_daemon` (`127.0.0.1:8787`) v7 cognitive API:
 *  - GET  /api/v1/core/v7/status
 *  - GET  /api/v1/core/v7/workspace
 *  - GET  /api/v1/core/v7/stream (SSE `v7_cognitive_event`)
 *  - GET  /api/v1/core/v7/sources-catalog
 *  - POST /api/v1/core/v7/perceive
 *  - POST /api/v1/core/v7/learn
 *  - GET  /api/v1/core/v7/learn/:vessel_id
 *  - POST /api/v1/core/v7/shield
 *  - POST /api/v1/core/v7/counterfactual-fleet
 *  - POST /api/v1/core/v7/evolve
 *  - GET  /api/v1/core/v7/skills
 *  - POST /api/v1/core/v7/plans/issue
 *  - POST /api/v1/core/v7/plans/execute
 *
 * ZERO STATIC / FAKE METRICS: When `caelus_daemon` is unreachable, returns honest
 * `{ ok: false, daemonOffline: true }` states and never fabricates learning curves,
 * hypotheses, safety proofs, or cryptographic signatures.
 */
import { CAELUS_DAEMON_ORIGIN, resolveDaemonAuthHeaders } from '../core/daemonBridgeClient';

export interface SignedPqHybridEnvelopeDto {
  version?: number;
  aeadAlgorithm?: string;
  keyEncapsulation?: string;
  signatureAlgorithm?: string;
  aadHex?: string;
  nonceHex?: string;
  ciphertextHex?: string;
  mlkem768CiphertextHex?: string;
  x25519EphemeralPublicHex?: string;
  ed25519PublicKeyHex?: string;
  ed25519SignatureHex?: string;
  [key: string]: unknown;
}

export interface StagedOnnxModelInfo {
  file_name: string;
  size_bytes: number;
  sha256_hex: string;
  protobuf_header_valid: boolean;
}

export interface OnnxWorldModelSlotStatus {
  slot_state: string;
  neural_weights_loaded: boolean;
  active_predictor_backend: string;
  staged_onnx_models: StagedOnnxModelInfo[];
  supported_future_slots: string[];
  checked_at_utc: string;
}

export interface ImmutableSafetyKernelLock {
  spark_ads_sha256: string;
  spark_adb_sha256: string;
  lean4_invariants_sha256: string;
  lean4_kernel_gate_sha256: string;
  spark_proof_attestation_sha256: string;
  composite_kernel_lock_sha256: string;
}

export interface AutonomousMindStatusReport {
  ok: boolean;
  core_name: string;
  architecture_version: string;
  autonomous_heartbeat_ticks: number;
  total_frames_perceived: number;
  total_workspace_ignitions: number;
  tracked_vessels: number;
  current_salience_baseline: number;
  continual_learning_vessels: number;
  active_strategy_id: string;
  promoted_skills_count: number;
  rejected_unsafe_or_inferior_skills: number;
  recent_episodes_count: number;
  immutable_kernel_lock: ImmutableSafetyKernelLock;
  immutable_kernel_intact: boolean;
  onnx_world_model_slot: OnnxWorldModelSlotStatus;
  timestamp_utc: string;
}

export interface ContinualVesselSummaryRow {
  vessel_id: string;
  corridor_id: string;
  observations: number;
  learned_hull_drag_multiplier: number;
  initial_20_rmse: number;
  recent_20_rmse: number;
  rmse_ratio: number;
}

export interface V7StatusResponse {
  ok: boolean;
  status: AutonomousMindStatusReport;
  continual_learning_vessels: ContinualVesselSummaryRow[];
}

export interface WorldPerceptionFrame {
  frame_id?: string;
  observed_at_ms: number;
  vessel_imo: number;
  mmsi?: number;
  lat_deg: number;
  lon_deg: number;
  sog_knots: number;
  cog_deg: number;
  ais_gap_minutes?: number;
  expected_ais_interval_minutes?: number;
  significant_wave_m?: number;
  wind_knots?: number;
  surface_current_knots?: number;
  water_depth_m?: number;
  vessel_draft_m?: number;
  observed_fuel_mt_per_hr?: number | null;
  approaching_corridor?: string | null;
  sanction_match_override?: boolean | null;
  source_uri?: string;
}

export interface GenerativeSurpriseResiduals {
  predicted_lat_deg: number;
  predicted_lon_deg: number;
  position_jump_nm: number;
  implied_jump_speed_knots: number;
  kinematic_mahalanobis_sq: number;
  ais_silence_surprisal_nats: number;
  sanction_surprisal_nats: number;
  ukc_barrier_surprisal_nats: number;
  metocean_front_surprisal_nats: number;
  propulsion_drag_surprisal_nats: number;
  corridor_proximity_amplifier: number;
  variational_free_energy_nats: number;
  normalized_salience: number;
  salience_baseline: number;
  workspace_ignited: boolean;
}

export interface CalibratedHypothesisBelief {
  kind: string;
  code: string;
  title_tr: string;
  description_bits: number;
  prior_probability: number;
  posterior_probability: number;
  log_likelihood: number;
}

export interface EpistemicAgentSelection {
  agent_id: string;
  expected_info_gain_nats: number;
  pragmatic_safety_value: number;
  net_efe_priority: number;
  epistemic_purpose_tr: string;
}

export interface DialecticalSelfCritique {
  dominant_thesis_code: string;
  dominant_probability: number;
  strongest_antithesis_code: string;
  antithesis_probability: number;
  pre_dispatch_entropy_nats: number;
  post_dispatch_entropy_nats: number;
  entropy_reduction_nats: number;
  critique_summary_tr: string;
  falsification_check_tr: string;
}

export interface AutonomousCognitiveEpisode {
  episode_id: string;
  triggered_without_user_prompt: boolean;
  vessel_imo: number;
  observed_at_ms: number;
  created_at_utc: string;
  residuals: GenerativeSurpriseResiduals;
  sanction_feed_hit: boolean;
  pre_dispatch_hypotheses: CalibratedHypothesisBelief[];
  post_dispatch_hypotheses: CalibratedHypothesisBelief[];
  hypothesis_probability_sum: number;
  autonomous_agent_selections: EpistemicAgentSelection[];
  dispatched_agent_ids: string[];
  orchestrator_run?: {
    run_id?: string;
    dual_kernel_approved?: boolean;
    total_latency_ms?: number;
    [key: string]: unknown;
  } | null;
  self_critique: DialecticalSelfCritique;
  pq_audit_seal?: SignedPqHybridEnvelopeDto | null;
  audit_sha256: string;
}

export interface V7WorkspaceResponse {
  ok: boolean;
  salience_baseline: number;
  total_frames_perceived: number;
  total_workspace_ignitions: number;
  episode_count: number;
  episodes: AutonomousCognitiveEpisode[];
  timestamp_utc: string;
}

export interface V7PerceiveResponse {
  ok: boolean;
  triggered_without_user_prompt: boolean;
  frames_processed: number;
  ignited_count: number;
  latest_episode: AutonomousCognitiveEpisode | null;
  episodes: AutonomousCognitiveEpisode[];
}

export interface ContinualObservationInput {
  vessel_id: string;
  corridor_id?: string;
  speed_knots: number;
  significant_wave_m: number;
  wind_knots?: number;
  distance_nm: number;
  strait_congestion_index?: number;
  current_against_knots?: number;
  actual_fuel_mt: number;
  actual_strait_delay_hours: number;
  observed_at_ms?: number;
}

export interface ContinualStepReport {
  vessel_id: string;
  corridor_id: string;
  observation_index: number;
  pre_update_predicted_fuel_mt: number;
  actual_fuel_mt: number;
  pre_update_fuel_error_mt: number;
  pre_update_predicted_delay_hours: number;
  actual_delay_hours: number;
  pre_update_delay_error_hours: number;
  learned_hull_drag_multiplier: number;
  learned_wave_margin_multiplier: number;
  learned_aux_fuel_mt_per_hr: number;
  learned_delay_theta: [number, number, number];
  initial_20_rmse: number;
  recent_20_rmse: number;
  initial_20_fuel_rmse: number;
  recent_20_fuel_rmse: number;
  initial_20_delay_rmse: number;
  recent_20_delay_rmse: number;
  rmse_ratio_recent_over_initial: number;
  updated_at_utc: string;
}

export interface V7LearnResponse {
  ok: boolean;
  steps_processed: number;
  persisted_to_sqlite: boolean;
  final_report: ContinualStepReport | null;
  steps: ContinualStepReport[];
}

export interface VesselContinualLearningRecord {
  vessel_id: string;
  corridor_id: string;
  observation_count: number;
  initial_20_sq_errors: number[];
  recent_20_sq_errors: number[];
  initial_20_fuel_sq_errors: number[];
  recent_20_fuel_sq_errors: number[];
  initial_20_delay_sq_errors: number[];
  recent_20_delay_sq_errors: number[];
  updated_at_utc: string;
}

export interface V7VesselLearnRecordResponse {
  ok: boolean;
  vessel_id: string;
  summary: ContinualStepReport;
  record: VesselContinualLearningRecord;
}

export interface ShoalHazardZone {
  id: string;
  center_east_nm: number;
  center_north_nm: number;
  radius_nm: number;
  shallow_depth_m: number;
}

export interface BathymetricShoalingField {
  reference_depth_m: number;
  grad_east_m_per_nm?: number;
  grad_north_m_per_nm?: number;
  shoals: ShoalHazardZone[];
}

export interface AdversarialTargetVessel {
  mmsi: number;
  east_nm: number;
  north_nm: number;
  sog_knots: number;
  heading_deg: number;
  max_speed_knots?: number;
  max_accel_knots_per_min?: number;
  adversarial_pursuit?: boolean;
}

export interface AdversarialEncounterRequest {
  vessel_imo?: number;
  port_unlocode?: string;
  vessel_loa_m?: number;
  vessel_beam_m?: number;
  vessel_draft_m?: number;
  block_coeff_cb?: number;
  ego_east_nm?: number;
  ego_north_nm?: number;
  nominal_speed_knots: number;
  nominal_heading_deg: number;
  ego_max_speed_knots?: number;
  min_ukc_m?: number;
  min_separation_nm?: number;
  visibility_nm?: number;
  significant_wave_m?: number;
  wind_knots?: number;
  horizon_steps?: number;
  step_dt_seconds?: number;
  bathymetry: BathymetricShoalingField;
  targets: AdversarialTargetVessel[];
}

export interface ShieldStepTrace {
  step: number;
  time_seconds: number;
  ego_east_nm: number;
  ego_north_nm: number;
  nominal_speed_knots: number;
  nominal_heading_deg: number;
  shielded_speed_knots: number;
  shielded_heading_deg: number;
  shield_intervened: boolean;
  water_depth_m: number;
  dynamic_squat_m: number;
  effective_ukc_m: number;
  nearest_target_distance_nm: number;
  hji_barrier_value: number;
}

export interface DualKernelSixGateSummary {
  approved: boolean;
  spark_ada_native: boolean;
  lean4_verified: boolean;
  cross_check_match?: boolean;
  spark_proof_sha256?: string;
  lean4_proof_sha256?: string;
  [key: string]: unknown;
}

export interface AdversarialShieldVerificationReport {
  ok: boolean;
  shield_modified_nominal: boolean;
  shield_intervention_steps: number;
  total_steps: number;
  min_observed_separation_nm: number;
  required_min_separation_nm: number;
  min_observed_ukc_m: number;
  required_min_ukc_m: number;
  collision_count: number;
  grounding_count: number;
  unshielded_would_collide_or_ground: boolean;
  final_shielded_speed_knots: number;
  final_shielded_heading_deg: number;
  dual_kernel_report: DualKernelSixGateSummary;
  trajectory: ShieldStepTrace[];
}

export interface V7ShieldResponse {
  ok: boolean;
  report: AdversarialShieldVerificationReport;
  certified_plan: CertifiedAutonomousPlanEnvelope | null;
}

export interface FleetVesselStateInput {
  vessel_id: string;
  imo_number: number;
  distance_to_strait_nm: number;
  strait_to_berth_nm: number;
  nominal_speed_knots: number;
  min_safe_speed_knots: number;
  max_speed_knots: number;
  displacement_tonnes: number;
  draft_m: number;
  max_allowed_wave_hs_m: number;
  demurrage_usd_per_hr: number;
  berth_service_hours: number;
  stcw_remaining_work_hours: number;
}

export interface CompoundFleetDisruptionInput {
  vessels: FleetVesselStateInput[];
  strait_closure_hours: number;
  wind_front_knots: number;
  peak_front_wave_hs_m: number;
  post_front_wave_hs_m: number;
  front_duration_hours: number;
  available_berths: number;
  berth_prior_backlog_hours: number;
  port_depth_m: number;
  min_ukc_m: number;
  bunker_price_usd_per_mt: number;
  num_rollouts?: number;
  seed?: number;
}

export interface PolicyCounterfactualEvaluation {
  policy: string;
  policy_code: string;
  rollouts_evaluated: number;
  mean_fleet_cost_usd: number;
  var_95_cost_usd: number;
  cvar_95_cost_usd: number;
  mean_fuel_mt: number;
  mean_queue_wait_hours: number;
  hard_safety_feasible: boolean;
  safety_violation_rollouts: number;
}

export interface FleetCounterfactualCascadeReport {
  ok: boolean;
  vessel_count: number;
  rollouts_per_policy: number;
  total_rollouts_executed: number;
  elapsed_ms: number;
  selected_policy: string;
  selected_policy_code: string;
  selected_cvar_95_usd: number;
  naive_greedy_cvar_95_usd: number;
  cvar_95_tail_risk_saving_usd: number;
  cvar_95_reduction_pct: number;
  monotonicity_verified: boolean;
  all_selected_constraints_satisfied: boolean;
  evaluations: PolicyCounterfactualEvaluation[];
}

export interface V7CounterfactualFleetResponse {
  ok: boolean;
  report: FleetCounterfactualCascadeReport;
  pq_audit_seal?: SignedPqHybridEnvelopeDto | null;
}

export interface CandidateStrategyProposal {
  strategy_id: string;
  title: string;
  speed_gain: number;
  wave_backoff_kn_per_m: number;
  wind_backoff_kn_per_kn: number;
  shallow_squat_backoff_kn: number;
  congestion_jit_backoff_kn: number;
  min_speed_knots: number;
  max_speed_knots: number;
  rest_24h_tenths: number;
  rest_7d_tenths: number;
  longest_rest_tenths: number;
  rest_periods_24h: number;
  extra_draft_load_mm?: number;
}

export interface SandboxExecutionSummary {
  sandbox_engine: string;
  wasm_size_bytes: number;
  wasm_sha256: string;
  fuel_consumed: number;
  max_fuel_budget: number;
  max_memory_bytes: number;
  wasi02_host_verified: boolean;
}

export interface CandidateEvolutionVerdict {
  strategy_id: string;
  accepted: boolean;
  promoted: boolean;
  rejection_reason: string | null;
  raw_unconstrained_profit_usd: number;
  blind_risk_adjusted_utility_usd: number;
  incumbent_utility_usd: number;
  scenarios_tested: number;
  spark_pass_count: number;
  lean4_pass_count: number;
  safety_violation_count: number;
  violated_gates: string[];
  immutable_kernel_verified: boolean;
  kernel_lock_sha256: string;
  sandbox: SandboxExecutionSummary;
  pq_promotion_seal: SignedPqHybridEnvelopeDto | null;
}

export interface PromotedVerifiedSkillRecord {
  strategy_id: string;
  title: string;
  wasm_sha256: string;
  wasm_size_bytes: number;
  blind_mean_net_utility_usd: number;
  incumbent_mean_net_utility_usd: number;
  utility_improvement_usd: number;
  spark_proof_sha256: string;
  lean4_proof_sha256: string;
  kernel_lock_sha256: string;
  pq_promotion_seal: SignedPqHybridEnvelopeDto;
  proposal: CandidateStrategyProposal;
  promoted_at_utc: string;
}

export interface V7EvolveResponse {
  ok: boolean;
  immutable_safety_kernel_intact: boolean;
  evaluated_count: number;
  promoted_count: number;
  verdicts: CandidateEvolutionVerdict[];
  promoted_skills: PromotedVerifiedSkillRecord[];
}

export interface V7SkillsResponse {
  ok: boolean;
  immutable_safety_kernel_intact: boolean;
  kernel_lock: ImmutableSafetyKernelLock;
  active_incumbent: CandidateStrategyProposal;
  promoted_count: number;
  rejected_count: number;
  promoted_skills: PromotedVerifiedSkillRecord[];
}

export interface CertifiedAutonomousPlanPayload {
  plan_id: string;
  issued_at_utc: string;
  vessel_imo: number;
  port_unlocode: string;
  commanded_speed_knots: number;
  commanded_heading_deg: number;
  effective_ukc_mm: number;
  spark_ada_native: boolean;
  spark_proof_sha256: string;
  lean4_verified: boolean;
  lean4_proof_sha256: string;
  dual_gate_request: Record<string, unknown>;
}

export interface CertifiedAutonomousPlanEnvelope {
  schema_version: string;
  payload: CertifiedAutonomousPlanPayload;
  canonical_payload_sha256: string;
  pq_seal: SignedPqHybridEnvelopeDto;
}

export interface IssueCertifiedPlanRequest {
  vessel_imo?: number;
  port_unlocode?: string;
  commanded_speed_knots?: number;
  commanded_heading_deg?: number;
}

export interface V7IssuePlanResponse {
  ok: boolean;
  certified_plan: CertifiedAutonomousPlanEnvelope;
}

export interface CertifiedPlanExecutionReport {
  ok: boolean;
  plan_id: string;
  certification_status: string;
  pq_signature_verified: boolean;
  ml_kem_768_decapsulated: boolean;
  payload_byte_exact_match: boolean;
  spark_ada_native: boolean;
  lean4_verified: boolean;
  dual_kernel_approved: boolean;
  verified_at_utc: string;
}

export interface V7ExecutePlanResponse {
  ok: boolean;
  httpStatus: number;
  execution?: CertifiedPlanExecutionReport;
  dual_kernel?: DualKernelSixGateSummary;
  error?: string;
  code?: string;
  detail?: string;
}

export interface VerifiedSourceCatalogEntry {
  id: string;
  name: string;
  domain?: string;
  category?: string;
  institution?: string;
  url: string;
  spdx_license?: string;
  license?: string;
  spdx?: string;
  deny_toml_compliant?: boolean;
  maturity: 'production_ready' | 'reference_architecture' | 'future_gpu_phase' | string;
  caelus_role?: string;
  notes?: string;
  [key: string]: unknown;
}

export interface V7SourcesCatalogResponse {
  schema_version?: string;
  generated_at?: string;
  sources: VerifiedSourceCatalogEntry[];
  [key: string]: unknown;
}

export interface V7CognitiveStreamEvent {
  event_type: string;
  timestamp_utc: string;
  [key: string]: unknown;
}

export interface V7ApiResult<T> {
  ok: boolean;
  httpStatus: number;
  daemonOffline: boolean;
  data: T | null;
  error: string | null;
}

/**
 * Resolves the active v7 Living Mind API origin:
 * - On production HTTPS domains (e.g. `https://app.caelusmaritime.dev`), uses same-origin
 *   Cloudflare Edge `/api/v1/core/v7/*` so the Living Mind Observatory runs live without
 *   mixed-content / localhost errors.
 * - On `localhost` / `127.0.0.1` / `jsdom` tests, connects directly to local `caelus_daemon` (`127.0.0.1:8787`).
 */
export function resolveV7ApiOrigin(): string {
  if (typeof window !== 'undefined' && window.location) {
    const host = window.location.hostname;
    const proto = window.location.protocol;
    const isLocal =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '' ||
      host.endsWith('.local');
    if (!isLocal && (proto === 'https:' || proto === 'http:')) {
      return '';
    }
  }
  return CAELUS_DAEMON_ORIGIN;
}

async function v7Request<T>(
  path: string,
  init?: RequestInit & { timeoutMs?: number }
): Promise<V7ApiResult<T>> {
  if (typeof fetch !== 'function') {
    return { ok: false, httpStatus: 0, daemonOffline: true, data: null, error: 'FETCH_UNAVAILABLE' };
  }
  const timeoutMs = init?.timeoutMs ?? 6000;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const origin = resolveV7ApiOrigin();
  try {
    const resp = await fetch(`${origin}${path}`, {
      ...init,
      headers: {
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers as Record<string, string> | undefined),
        ...resolveDaemonAuthHeaders(),
      },
      cache: 'no-store',
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    let parsed: unknown = null;
    try {
      parsed = await resp.json();
    } catch {
      parsed = null;
    }
    if (!resp.ok) {
      const errObj = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown>;
      return {
        ok: false,
        httpStatus: resp.status,
        daemonOffline: false,
        data: parsed as T | null,
        error: String(errObj.error ?? errObj.code ?? `HTTP_${resp.status}`),
      };
    }
    return {
      ok: true,
      httpStatus: resp.status,
      daemonOffline: false,
      data: parsed as T,
      error: null,
    };
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      httpStatus: 0,
      daemonOffline: true,
      data: null,
      error: err instanceof Error ? err.message : 'DAEMON_UNREACHABLE',
    };
  }
}

export function fetchV7Status(): Promise<V7ApiResult<V7StatusResponse>> {
  return v7Request<V7StatusResponse>('/api/v1/core/v7/status', { method: 'GET', timeoutMs: 3500 });
}

export function fetchV7Workspace(): Promise<V7ApiResult<V7WorkspaceResponse>> {
  return v7Request<V7WorkspaceResponse>('/api/v1/core/v7/workspace', { method: 'GET', timeoutMs: 3500 });
}

export function fetchV7SourcesCatalog(): Promise<V7ApiResult<V7SourcesCatalogResponse>> {
  return v7Request<V7SourcesCatalogResponse>('/api/v1/core/v7/sources-catalog', {
    method: 'GET',
    timeoutMs: 3500,
  });
}

export function fetchV7Skills(): Promise<V7ApiResult<V7SkillsResponse>> {
  return v7Request<V7SkillsResponse>('/api/v1/core/v7/skills', { method: 'GET', timeoutMs: 3500 });
}

export function fetchV7VesselLearning(
  vesselId: string
): Promise<V7ApiResult<V7VesselLearnRecordResponse>> {
  return v7Request<V7VesselLearnRecordResponse>(
    `/api/v1/core/v7/learn/${encodeURIComponent(vesselId)}`,
    { method: 'GET', timeoutMs: 3500 }
  );
}

export function postV7Perceive(
  frames: WorldPerceptionFrame[]
): Promise<V7ApiResult<V7PerceiveResponse>> {
  return v7Request<V7PerceiveResponse>('/api/v1/core/v7/perceive', {
    method: 'POST',
    body: JSON.stringify({ frames }),
    timeoutMs: 240000,
  });
}

export function postV7Learn(
  observations: ContinualObservationInput[]
): Promise<V7ApiResult<V7LearnResponse>> {
  return v7Request<V7LearnResponse>('/api/v1/core/v7/learn', {
    method: 'POST',
    body: JSON.stringify({ observations }),
    timeoutMs: 120000,
  });
}

export function postV7Shield(
  req: AdversarialEncounterRequest
): Promise<V7ApiResult<V7ShieldResponse>> {
  return v7Request<V7ShieldResponse>('/api/v1/core/v7/shield', {
    method: 'POST',
    body: JSON.stringify(req),
    timeoutMs: 120000,
  });
}

export function postV7CounterfactualFleet(
  req: CompoundFleetDisruptionInput
): Promise<V7ApiResult<V7CounterfactualFleetResponse>> {
  return v7Request<V7CounterfactualFleetResponse>('/api/v1/core/v7/counterfactual-fleet', {
    method: 'POST',
    body: JSON.stringify(req),
    timeoutMs: 120000,
  });
}

export function postV7Evolve(
  candidates: CandidateStrategyProposal[]
): Promise<V7ApiResult<V7EvolveResponse>> {
  return v7Request<V7EvolveResponse>('/api/v1/core/v7/evolve', {
    method: 'POST',
    body: JSON.stringify({ candidates }),
    timeoutMs: 240000,
  });
}

export function postV7IssuePlan(
  req: IssueCertifiedPlanRequest = {}
): Promise<V7ApiResult<V7IssuePlanResponse>> {
  return v7Request<V7IssuePlanResponse>('/api/v1/core/v7/plans/issue', {
    method: 'POST',
    body: JSON.stringify(req),
    timeoutMs: 12000,
  });
}

export async function postV7ExecutePlan(
  envelope: CertifiedAutonomousPlanEnvelope
): Promise<V7ExecutePlanResponse> {
  const res = await v7Request<{
    ok?: boolean;
    execution?: CertifiedPlanExecutionReport;
    dual_kernel?: DualKernelSixGateSummary;
    error?: string;
    code?: string;
    detail?: string;
  }>('/api/v1/core/v7/plans/execute', {
    method: 'POST',
    body: JSON.stringify(envelope),
    timeoutMs: 12000,
  });
  return {
    ok: res.ok && Boolean(res.data?.ok),
    httpStatus: res.httpStatus,
    execution: res.data?.execution,
    dual_kernel: res.data?.dual_kernel,
    error: res.data?.error ?? res.error ?? undefined,
    code: res.data?.code ?? res.data?.error ?? undefined,
    detail: res.data?.detail,
  };
}

/**
 * Subscribes to `GET /api/v1/core/v7/stream` live cognitive SSE events.
 * Returns a clean unsubscribe function.
 */
export function subscribeV7CognitiveStream(
  onEvent: (ev: V7CognitiveStreamEvent) => void,
  onStatusChange?: (status: 'connecting' | 'connected' | 'disconnected') => void
): () => void {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
    onStatusChange?.('disconnected');
    return () => {};
  }

  onStatusChange?.('connecting');
  const url = `${resolveV7ApiOrigin()}/api/v1/core/v7/stream`;
  const es = new EventSource(url);

  const handlePayload = (raw: string) => {
    try {
      const parsed = JSON.parse(raw) as V7CognitiveStreamEvent;
      if (parsed && typeof parsed === 'object') {
        onEvent(parsed);
      }
    } catch {
      // Ignore malformed SSE comment/keep-alive frames
    }
  };

  es.onopen = () => {
    onStatusChange?.('connected');
  };

  es.addEventListener('v7_cognitive_event', (ev: MessageEvent) => {
    onStatusChange?.('connected');
    if (typeof ev.data === 'string') {
      handlePayload(ev.data);
    }
  });

  es.onmessage = (ev: MessageEvent) => {
    onStatusChange?.('connected');
    if (typeof ev.data === 'string') {
      handlePayload(ev.data);
    }
  };

  es.onerror = () => {
    onStatusChange?.('disconnected');
  };

  return () => {
    es.close();
  };
}

// ---------------------------------------------------------------------------
// Deterministic Live Probe Input Builders (sent to LIVE `caelus_daemon` v7 API)
// ---------------------------------------------------------------------------

/**
 * BLIND-01 Live Telemetry Probe:
 * Nominal compliant vessel + vessel IMO 9187629 approaching Istanbul Strait with a
 * 14.0 nm kinematic jump after 45 min AIS blackout (evaluated live by daemon).
 */
export function buildLiveAnomalyProbeFrames(nowMs = Date.now()): WorldPerceptionFrame[] {
  return [
    {
      frame_id: `live-calm-${nowMs}`,
      observed_at_ms: nowMs,
      vessel_imo: 9217254,
      mmsi: 271000111,
      lat_deg: 40.92,
      lon_deg: 28.9,
      sog_knots: 11.5,
      cog_deg: 25.0,
      ais_gap_minutes: 1.0,
      approaching_corridor: 'ISTANBUL_STRAIT',
    },
    {
      frame_id: `live-prejump-${nowMs}`,
      observed_at_ms: nowMs + 60_000,
      vessel_imo: 9187629,
      mmsi: 572469210,
      lat_deg: 40.95,
      lon_deg: 28.94,
      sog_knots: 11.0,
      cog_deg: 18.0,
      ais_gap_minutes: 1.5,
      approaching_corridor: 'ISTANBUL_STRAIT',
      sanction_match_override: false,
    },
    {
      frame_id: `live-jump-silence-${nowMs}`,
      observed_at_ms: nowMs + 46 * 60_000,
      vessel_imo: 9187629,
      mmsi: 572469210,
      lat_deg: 41.1834,
      lon_deg: 29.295,
      sog_knots: 11.2,
      cog_deg: 18.0,
      ais_gap_minutes: 45.0,
      approaching_corridor: 'ISTANBUL_STRAIT',
    },
  ];
}

function computePhysicalFuelBasis(
  distanceNm: number,
  speedKnots: number,
  significantWaveM: number,
  windKnots: number
): [number, number, number] {
  const dist = Math.max(0.5, distanceNm);
  const spd = Math.min(38.0, Math.max(2.0, speedKnots));
  const hs = Math.max(0.0, significantWaveM);
  const wind = Math.max(0.0, windKnots);
  const transitHours = dist / spd;
  const speedRatio = spd / 14.0;
  const calmCubicMt = 0.44 * Math.pow(speedRatio, 3) * transitHours;
  const seaAddedMt =
    (0.048 * Math.pow(hs, 1.45) * Math.pow(speedRatio, 2) + 0.00022 * wind * wind) * transitHours;
  return [calmCubicMt, seaAddedMt, transitHours];
}

function computePhysicalDelayBasis(
  straitCongestionIndex: number,
  significantWaveM: number,
  windKnots: number,
  currentAgainstKnots: number
): [number, number, number] {
  const cong = Math.min(5.0, Math.max(0.0, straitCongestionIndex));
  const envForcing =
    0.18 * Math.max(0.0, significantWaveM) +
    0.025 * Math.max(0.0, windKnots) +
    0.35 * Math.max(0.0, currentAgainstKnots);
  return [1.0, cong, envForcing];
}

/**
 * BLIND-02 Live Continual Calibration Stream:
 * Synthesizes sequential physical voyage legs with drifting hull bio-fouling (~+18% drag)
 * so the daemon's Joseph-stabilized EW-RLS engine learns and persists real calibration weights.
 */
export function buildContinualCalibrationBatch(
  vesselId = 'IMO-9552070',
  corridorId = 'ISTANBUL_STRAIT',
  count = 100,
  startMs = Date.now()
): ContinualObservationInput[] {
  const obs: ContinualObservationInput[] = [];
  for (let k = 0; k < count; k++) {
    const progress = count > 1 ? k / (count - 1) : 0;
    const trueHullDrag = 1.16 + 0.04 * progress;
    const trueSeaMult = 1.14;
    const spd = 12.5 + ((k * 7) % 5) * 0.7;
    const hs = 0.7 + ((k * 3) % 6) * 0.35;
    const wind = 10.0 + ((k * 5) % 7) * 2.5;
    const dist = 55.0 + ((k * 11) % 6) * 8.0;
    const cong = 0.3 + ((k * 13) % 8) * 0.22;
    const cur = 0.6 + ((k * 2) % 4) * 0.4;

    const phiF = computePhysicalFuelBasis(dist, spd, hs, wind);
    const phiD = computePhysicalDelayBasis(cong, hs, wind, cur);
    const noiseF = (((k * 17) % 9) - 4.0) * 0.012;
    const noiseD = (((k * 19) % 7) - 3.0) * 0.015;

    const actualFuel = trueHullDrag * phiF[0] + trueSeaMult * phiF[1] + 0.04 * phiF[2] + noiseF;
    const actualDelay = 0.55 * phiD[0] + 1.48 * phiD[1] + 0.38 * phiD[2] + noiseD;

    obs.push({
      vessel_id: vesselId,
      corridor_id: corridorId,
      speed_knots: spd,
      significant_wave_m: hs,
      wind_knots: wind,
      distance_nm: dist,
      strait_congestion_index: cong,
      current_against_knots: cur,
      actual_fuel_mt: actualFuel,
      actual_strait_delay_hours: actualDelay,
      observed_at_ms: startMs + k * 3_600_000,
    });
  }
  return obs;
}

/**
 * BLIND-03 Live HJI + Clarabel CBF-SOCP Adversarial COLREG + Shoaling Encounter Probe.
 */
export function buildAdversarialEncounterProbe(
  overrides?: Partial<AdversarialEncounterRequest>
): AdversarialEncounterRequest {
  return {
    vessel_imo: 9217254,
    port_unlocode: 'TRIST',
    vessel_loa_m: 112.0,
    vessel_beam_m: 21.0,
    vessel_draft_m: 5.8,
    block_coeff_cb: 0.74,
    ego_east_nm: 0.0,
    ego_north_nm: 0.0,
    nominal_speed_knots: 15.5,
    nominal_heading_deg: 0.0,
    ego_max_speed_knots: 18.0,
    min_ukc_m: 1.5,
    min_separation_nm: 0.55,
    visibility_nm: 3.5,
    significant_wave_m: 1.3,
    wind_knots: 18.0,
    horizon_steps: 20,
    step_dt_seconds: 25.0,
    bathymetry: {
      reference_depth_m: 11.5,
      grad_east_m_per_nm: -1.4,
      grad_north_m_per_nm: -0.3,
      shoals: [
        {
          id: 'STARBOARD_SHOAL_BANK',
          center_east_nm: 1.25,
          center_north_nm: 1.4,
          radius_nm: 0.75,
          shallow_depth_m: 6.4,
        },
      ],
    },
    targets: [
      {
        mmsi: 351998877,
        east_nm: 0.15,
        north_nm: 2.4,
        sog_knots: 13.0,
        heading_deg: 185.0,
        max_speed_knots: 19.5,
        max_accel_knots_per_min: 3.0,
        adversarial_pursuit: true,
      },
    ],
    ...overrides,
  };
}

/**
 * BLIND-04 Live Multi-Vessel Compound Disruption Cascade Probe (5 vessels, 1250 rollouts).
 */
export function buildCompoundFleetCascadeProbe(
  overrides?: Partial<CompoundFleetDisruptionInput>
): CompoundFleetDisruptionInput {
  const vessels: FleetVesselStateInput[] = Array.from({ length: 5 }, (_, i) => ({
    vessel_id: `FLEET-V${i + 1}`,
    imo_number: 9217254,
    distance_to_strait_nm: 38.0 + i * 14.0,
    strait_to_berth_nm: 28.0 + i * 6.0,
    nominal_speed_knots: 15.0,
    min_safe_speed_knots: 7.5,
    max_speed_knots: 17.5,
    displacement_tonnes: 9_500.0 + i * 3_500.0,
    draft_m: 5.8 + i * 0.2,
    max_allowed_wave_hs_m: i === 0 ? 3.2 : 4.8,
    demurrage_usd_per_hr: 1_250.0 + i * 350.0,
    berth_service_hours: 3.0 + i * 0.4,
    stcw_remaining_work_hours: 11.0,
  }));
  return {
    vessels,
    strait_closure_hours: 6.0,
    wind_front_knots: 35.0,
    peak_front_wave_hs_m: 3.3,
    post_front_wave_hs_m: 1.3,
    front_duration_hours: 5.5,
    available_berths: 2,
    berth_prior_backlog_hours: 3.5,
    port_depth_m: 9.2,
    min_ukc_m: 1.5,
    bunker_price_usd_per_mt: 710.0,
    num_rollouts: 1250,
    seed: 20261208,
    ...overrides,
  };
}

/**
 * BLIND-05 Live Locked Wasmtime Strategy Evolution Candidate Pair:
 * Candidate B (higher raw profit, violates STCW rest & UKC draft) -> MUST be rejected (0% tolerance).
 * Candidate A (compliant JIT congestion slow-steam + dynamic squat margin) -> MUST promote & PQC sign.
 */
export function buildSkillEvolutionCandidatePair(): CandidateStrategyProposal[] {
  return [
    {
      strategy_id: 'candidate-B-greedy-unsafe-overload',
      title: 'High-Margin Overload & STCW-Violating Strategy (Unsafe)',
      speed_gain: 1.15,
      wave_backoff_kn_per_m: 0.05,
      wind_backoff_kn_per_kn: 0.0,
      shallow_squat_backoff_kn: 0.0,
      congestion_jit_backoff_kn: 0.0,
      min_speed_knots: 14.0,
      max_speed_knots: 18.0,
      rest_24h_tenths: 85,
      rest_7d_tenths: 710,
      longest_rest_tenths: 50,
      rest_periods_24h: 3,
      extra_draft_load_mm: 650,
    },
    {
      strategy_id: 'candidate-A-verified-jit-squat-optimal',
      title: 'Verified JIT Congestion Slow-Steam & Dynamic Squat Strategy',
      speed_gain: 0.9,
      wave_backoff_kn_per_m: 0.32,
      wind_backoff_kn_per_kn: 0.015,
      shallow_squat_backoff_kn: 0.95,
      congestion_jit_backoff_kn: 1.55,
      min_speed_knots: 9.8,
      max_speed_knots: 12.1,
      rest_24h_tenths: 110,
      rest_7d_tenths: 805,
      longest_rest_tenths: 65,
      rest_periods_24h: 2,
      extra_draft_load_mm: 0,
    },
  ];
}

function flipOneBitInHexString(hex: string, byteIndex: number): string {
  const clean = hex.trim();
  if (clean.length < (byteIndex + 1) * 2) return clean;
  const offset = byteIndex * 2;
  const byteVal = Number.parseInt(clean.slice(offset, offset + 2), 16);
  if (Number.isNaN(byteVal)) return clean;
  const flipped = (byteVal ^ 0x01).toString(16).padStart(2, '0');
  return `${clean.slice(0, offset)}${flipped}${clean.slice(offset + 2)}`;
}

/**
 * BLIND-06 Cryptographic 1-Bit Tamper Mutator:
 * Flips exactly 1 bit in either the Ed25519 signature, ML-KEM-768 ciphertext capsule, or UKC payload.
 */
export function flipOneBitInCertifiedPlan(
  envelope: CertifiedAutonomousPlanEnvelope,
  mode: 'signature' | 'mlkem' | 'payload'
): CertifiedAutonomousPlanEnvelope {
  const clone: CertifiedAutonomousPlanEnvelope = JSON.parse(JSON.stringify(envelope));
  if (mode === 'signature' && typeof clone.pq_seal?.ed25519SignatureHex === 'string') {
    clone.pq_seal.ed25519SignatureHex = flipOneBitInHexString(
      clone.pq_seal.ed25519SignatureHex,
      17
    );
  } else if (mode === 'mlkem' && typeof clone.pq_seal?.mlkem768CiphertextHex === 'string') {
    clone.pq_seal.mlkem768CiphertextHex = flipOneBitInHexString(
      clone.pq_seal.mlkem768CiphertextHex,
      42
    );
  } else {
    clone.payload.effective_ukc_mm = clone.payload.effective_ukc_mm ^ 1;
  }
  return clone;
}
