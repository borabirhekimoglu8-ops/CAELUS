import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { I18nProvider } from '../src/i18n';
import { V7LivingMindHub } from '../src/components/v7/V7LivingMindHub';
import { isKernelLockVerified } from '../src/components/v7/v7Copy';
import {
  flipOneBitInCertifiedPlan,
  type CertifiedAutonomousPlanEnvelope,
} from '../src/services/v7LivingMindClient';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeMockPlan(): CertifiedAutonomousPlanEnvelope {
  return {
    schema_version: 'caelus.v7.certified_plan.v1',
    payload: {
      plan_id: 'caelus-v7-plan-test-001',
      issued_at_utc: '2026-12-08T23:50:00Z',
      vessel_imo: 9217254,
      port_unlocode: 'TRIST',
      commanded_speed_knots: 13.8,
      commanded_heading_deg: 42.0,
      effective_ukc_mm: 2450,
      spark_ada_native: true,
      spark_proof_sha256: 'a'.repeat(64),
      lean4_verified: true,
      lean4_proof_sha256: 'b'.repeat(64),
      dual_gate_request: {},
    },
    canonical_payload_sha256: 'c'.repeat(64),
    pq_seal: {
      ed25519SignatureHex: 'ab'.repeat(64),
      mlkem768CiphertextHex: 'cd'.repeat(1088),
    },
  };
}

describe('CAELUS Core v7 — Living Mind Observatory UI & Cryptographic Helpers', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('flips strictly 1 bit in signature, mlkem capsule, and payload without mutating original', () => {
    const plan = makeMockPlan();
    const origSig = plan.pq_seal.ed25519SignatureHex as string;
    const origKem = plan.pq_seal.mlkem768CiphertextHex as string;
    const origUkc = plan.payload.effective_ukc_mm;

    const mutSig = flipOneBitInCertifiedPlan(plan, 'signature');
    const mutKem = flipOneBitInCertifiedPlan(plan, 'mlkem');
    const mutPay = flipOneBitInCertifiedPlan(plan, 'payload');

    expect(plan.pq_seal.ed25519SignatureHex).toBe(origSig);
    expect(plan.pq_seal.mlkem768CiphertextHex).toBe(origKem);
    expect(plan.payload.effective_ukc_mm).toBe(origUkc);

    const bOrigSig = parseInt(origSig.slice(34, 36), 16);
    const bMutSig = parseInt((mutSig.pq_seal.ed25519SignatureHex as string).slice(34, 36), 16);
    expect(bOrigSig ^ bMutSig).toBe(1);

    const bOrigKem = parseInt(origKem.slice(84, 86), 16);
    const bMutKem = parseInt((mutKem.pq_seal.mlkem768CiphertextHex as string).slice(84, 86), 16);
    expect(bOrigKem ^ bMutKem).toBe(1);

    expect(mutPay.payload.effective_ukc_mm ^ origUkc).toBe(1);
  });

  it('renders honest offline state in default English with zero Turkish leaks and zero fake metrics', async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('ECONNREFUSED')) as unknown as typeof fetch;

    const { container } = render(
      <I18nProvider>
        <V7LivingMindHub />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('v7-daemon-offline-banner')).toBeTruthy();
    });

    expect(screen.getByTestId('v7-metric-heartbeat').textContent).toBe('—');
    expect(screen.getByTestId('v7-metric-frames').textContent).toBe('—');

    const text = container.textContent ?? '';
    expect(text).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
    expect(text.toLowerCase()).not.toContain('asistan');
    expect(text.toLowerCase()).not.toContain('komuta alanı');
    expect(text.toLowerCase()).not.toContain('taktik');
  });

  it('executes live BLIND-01 through BLIND-06 flows cleanly and enforces 1-bit tamper HTTP 403 display', async () => {
    const cleanPlan = makeMockPlan();
    const mockEpisode = {
      episode_id: 'v7-ep-001',
      triggered_without_user_prompt: true,
      vessel_imo: 9187629,
      observed_at_ms: 1796756000000,
      created_at_utc: '2026-12-08T23:50:00Z',
      residuals: {
        predicted_lat_deg: 40.96,
        predicted_lon_deg: 28.95,
        position_jump_nm: 14.02,
        implied_jump_speed_knots: 18.7,
        kinematic_mahalanobis_sq: 42.0,
        ais_silence_surprisal_nats: 3.1,
        sanction_surprisal_nats: 4.5,
        ukc_barrier_surprisal_nats: 0.0,
        metocean_front_surprisal_nats: 0.1,
        propulsion_drag_surprisal_nats: 0.0,
        corridor_proximity_amplifier: 1.5,
        variational_free_energy_nats: 9.8,
        normalized_salience: 0.942,
        salience_baseline: 0.35,
        workspace_ignited: true,
      },
      sanction_feed_hit: true,
      pre_dispatch_hypotheses: [
        { kind: 'nominal_transit', code: 'NOMINAL_TRANSIT', title_tr: 'Olağan Seyir', description_bits: 6, prior_probability: 0.4, posterior_probability: 0.04, log_likelihood: -6 },
        { kind: 'transient_sensor_or_nmea_glitch', code: 'TRANSIENT_SENSOR_OR_NMEA_GLITCH', title_tr: 'Geçici Sapma', description_bits: 16, prior_probability: 0.2, posterior_probability: 0.24, log_likelihood: 1 },
        { kind: 'spoofing_dark_ship_or_sanction_risk', code: 'SPOOFING_DARK_SHIP_OR_SANCTION_RISK', title_tr: 'Kasıtlı Konum Aldatma', description_bits: 24, prior_probability: 0.1, posterior_probability: 0.62, log_likelihood: 5 },
        { kind: 'hull_fouling_or_propulsion_drift', code: 'HULL_FOULING_OR_PROPULSION_DRIFT', title_tr: 'Gövde Kirlenmesi', description_bits: 20, prior_probability: 0.15, posterior_probability: 0.05, log_likelihood: -2 },
        { kind: 'metocean_or_corridor_hazard', code: 'METOCEAN_OR_CORRIDOR_HAZARD', title_tr: 'Ağır Deniz', description_bits: 21, prior_probability: 0.15, posterior_probability: 0.05, log_likelihood: -2 },
      ],
      post_dispatch_hypotheses: [
        { kind: 'nominal_transit', code: 'NOMINAL_TRANSIT', title_tr: 'Olağan Seyir', description_bits: 6, prior_probability: 0.4, posterior_probability: 0.01, log_likelihood: -8 },
        { kind: 'transient_sensor_or_nmea_glitch', code: 'TRANSIENT_SENSOR_OR_NMEA_GLITCH', title_tr: 'Geçici Sapma', description_bits: 16, prior_probability: 0.2, posterior_probability: 0.09, log_likelihood: 0.2 },
        { kind: 'spoofing_dark_ship_or_sanction_risk', code: 'SPOOFING_DARK_SHIP_OR_SANCTION_RISK', title_tr: 'Kasıtlı Konum Aldatma', description_bits: 24, prior_probability: 0.1, posterior_probability: 0.86, log_likelihood: 8.4 },
        { kind: 'hull_fouling_or_propulsion_drift', code: 'HULL_FOULING_OR_PROPULSION_DRIFT', title_tr: 'Gövde Kirlenmesi', description_bits: 20, prior_probability: 0.15, posterior_probability: 0.02, log_likelihood: -3 },
        { kind: 'metocean_or_corridor_hazard', code: 'METOCEAN_OR_CORRIDOR_HAZARD', title_tr: 'Ağır Deniz', description_bits: 21, prior_probability: 0.15, posterior_probability: 0.02, log_likelihood: -3 },
      ],
      hypothesis_probability_sum: 1.0,
      autonomous_agent_selections: [
        { agent_id: 'caelus-traffic-agent', expected_info_gain_nats: 0.482, pragmatic_safety_value: 0.8, net_efe_priority: 1.28, epistemic_purpose_tr: 'Canlı AIS kontrolü' },
        { agent_id: 'caelus-spark-verifier', expected_info_gain_nats: 0.415, pragmatic_safety_value: 0.95, net_efe_priority: 1.36, epistemic_purpose_tr: 'SPARK yaptırım kilidi' },
      ],
      dispatched_agent_ids: ['caelus-traffic-agent', 'caelus-spark-verifier'],
      self_critique: {
        dominant_thesis_code: 'SPOOFING_DARK_SHIP_OR_SANCTION_RISK',
        dominant_probability: 0.86,
        strongest_antithesis_code: 'TRANSIENT_SENSOR_OR_NMEA_GLITCH',
        antithesis_probability: 0.09,
        pre_dispatch_entropy_nats: 1.06,
        post_dispatch_entropy_nats: 0.52,
        entropy_reduction_nats: 0.54,
        critique_summary_tr: 'Türkçe özet',
        falsification_check_tr: 'Türkçe kontrol',
      },
      pq_audit_seal: { ed25519SignatureHex: 'ef'.repeat(64) },
      audit_sha256: '12'.repeat(32),
    };

    let workspaceEpisodes: unknown[] = [];

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/v1/core/v7/status')) {
        return jsonResponse({
          ok: true,
          status: {
            ok: true,
            core_name: 'CAELUS Çekirdek',
            architecture_version: 'caelus-cekirdek-v7-autonomous-living-mind',
            autonomous_heartbeat_ticks: 4,
            total_frames_perceived: 12,
            total_workspace_ignitions: 2,
            tracked_vessels: 3,
            current_salience_baseline: 0.35,
            continual_learning_vessels: 1,
            active_strategy_id: 'caelus-incumbent-baseline-v6',
            promoted_skills_count: 0,
            rejected_unsafe_or_inferior_skills: 0,
            recent_episodes_count: workspaceEpisodes.length,
            immutable_kernel_lock: {
              spark_ads_sha256: '1'.repeat(64),
              spark_adb_sha256: '2'.repeat(64),
              lean4_invariants_sha256: '3'.repeat(64),
              lean4_kernel_gate_sha256: '4'.repeat(64),
              spark_proof_attestation_sha256: '5'.repeat(64),
              composite_kernel_lock_sha256: '6'.repeat(64),
            },
            immutable_kernel_intact: true,
            onnx_world_model_slot: {
              slot_state: 'DETERMINISTIC_PHYSICS_ACTIVE_ONNX_SLOT_READY_NO_WEIGHTS',
              neural_weights_loaded: false,
              active_predictor_backend: 'ISO15016_HOLTROP_BARRASS_EXTENDED_KINEMATIC_BAYES_FILTER',
              staged_onnx_models: [],
              supported_future_slots: ['vjepa2_maritime_latent_encoder.onnx'],
              checked_at_utc: '2026-12-08T23:50:00Z',
            },
            timestamp_utc: '2026-12-08T23:50:00Z',
          },
          continual_learning_vessels: [
            {
              vessel_id: 'IMO-9552070',
              corridor_id: 'ISTANBUL_STRAIT',
              observations: 100,
              learned_hull_drag_multiplier: 1.182,
              initial_20_rmse: 0.42,
              recent_20_rmse: 0.088,
              rmse_ratio: 0.21,
            },
          ],
        });
      }
      if (url.endsWith('/api/v1/core/v7/workspace')) {
        return jsonResponse({
          ok: true,
          salience_baseline: 0.35,
          total_frames_perceived: 12,
          total_workspace_ignitions: 2,
          episode_count: workspaceEpisodes.length,
          episodes: workspaceEpisodes,
          timestamp_utc: '2026-12-08T23:50:00Z',
        });
      }
      if (url.endsWith('/api/v1/core/v7/skills')) {
        return jsonResponse({
          ok: true,
          immutable_safety_kernel_intact: true,
          kernel_lock: {
            spark_ads_sha256: '1'.repeat(64),
            spark_adb_sha256: '2'.repeat(64),
            lean4_invariants_sha256: '3'.repeat(64),
            lean4_kernel_gate_sha256: '4'.repeat(64),
            spark_proof_attestation_sha256: '5'.repeat(64),
            composite_kernel_lock_sha256: '6'.repeat(64),
          },
          active_incumbent: { strategy_id: 'caelus-incumbent-baseline-v6', title: 'Standart Sabit Hız' },
          promoted_count: 1,
          rejected_count: 1,
          promoted_skills: [],
        });
      }
      if (url.endsWith('/api/v1/core/v7/sources-catalog')) {
        return jsonResponse({
          sources: [
            {
              id: 'clarabel-rs',
              name: 'Clarabel.rs',
              domain: 'convex_optimization',
              url: 'https://github.com/oxfordcontrol/Clarabel.rs',
              spdx_license: 'Apache-2.0',
              deny_toml_compliant: true,
              maturity: 'production_ready',
              caelus_role: 'Interior-point CBF-SOCP safety filter solver.',
            },
            {
              id: 'meta-vjepa2',
              name: 'Meta V-JEPA 2',
              domain: 'world_model',
              url: 'https://github.com/facebookresearch/vjepa2',
              spdx_license: 'MIT',
              deny_toml_compliant: true,
              maturity: 'future_gpu_phase',
              caelus_role: 'Future ONNX world-model encoder slot.',
            },
          ],
        });
      }
      if (url.endsWith('/api/v1/core/v7/perceive')) {
        workspaceEpisodes = [mockEpisode];
        return jsonResponse({
          ok: true,
          triggered_without_user_prompt: true,
          frames_processed: 3,
          ignited_count: 1,
          latest_episode: mockEpisode,
          episodes: [mockEpisode],
        });
      }
      if (url.endsWith('/api/v1/core/v7/learn')) {
        const step = {
          vessel_id: 'IMO-9552070',
          corridor_id: 'ISTANBUL_STRAIT',
          observation_index: 100,
          pre_update_predicted_fuel_mt: 2.1,
          actual_fuel_mt: 2.12,
          pre_update_fuel_error_mt: 0.02,
          pre_update_predicted_delay_hours: 1.1,
          actual_delay_hours: 1.12,
          pre_update_delay_error_hours: 0.02,
          learned_hull_drag_multiplier: 1.182,
          learned_wave_margin_multiplier: 1.14,
          learned_aux_fuel_mt_per_hr: 0.04,
          learned_delay_theta: [0.55, 1.48, 0.38],
          initial_20_rmse: 0.42,
          recent_20_rmse: 0.088,
          initial_20_fuel_rmse: 0.35,
          recent_20_fuel_rmse: 0.06,
          initial_20_delay_rmse: 0.25,
          recent_20_delay_rmse: 0.05,
          rmse_ratio_recent_over_initial: 0.21,
          updated_at_utc: '2026-12-08T23:50:00Z',
        };
        return jsonResponse({
          ok: true,
          steps_processed: 100,
          persisted_to_sqlite: true,
          final_report: step,
          steps: [
            { ...step, observation_index: 1, pre_update_fuel_error_mt: 0.55, recent_20_rmse: 0.42 },
            step,
          ],
        });
      }
      if (url.endsWith('/api/v1/core/v7/shield')) {
        return jsonResponse({
          ok: true,
          report: {
            ok: true,
            shield_modified_nominal: true,
            shield_intervention_steps: 7,
            total_steps: 20,
            min_observed_separation_nm: 0.72,
            required_min_separation_nm: 0.55,
            min_observed_ukc_m: 1.85,
            required_min_ukc_m: 1.5,
            collision_count: 0,
            grounding_count: 0,
            unshielded_would_collide_or_ground: true,
            final_shielded_speed_knots: 11.4,
            final_shielded_heading_deg: 345.0,
            dual_kernel_report: { approved: true, spark_ada_native: true, lean4_verified: true },
            trajectory: [
              { step: 0, time_seconds: 0, ego_east_nm: 0, ego_north_nm: 0, nominal_speed_knots: 15.5, nominal_heading_deg: 0, shielded_speed_knots: 15.5, shielded_heading_deg: 0, shield_intervened: false, water_depth_m: 11.5, dynamic_squat_m: 0.4, effective_ukc_m: 3.1, nearest_target_distance_nm: 2.4, hji_barrier_value: 1.2 },
              { step: 1, time_seconds: 25, ego_east_nm: -0.08, ego_north_nm: 0.1, nominal_speed_knots: 15.5, nominal_heading_deg: 0, shielded_speed_knots: 11.4, shielded_heading_deg: 340, shield_intervened: true, water_depth_m: 11.7, dynamic_squat_m: 0.25, effective_ukc_m: 3.4, nearest_target_distance_nm: 1.9, hji_barrier_value: 0.9 },
            ],
          },
          certified_plan: cleanPlan,
        });
      }
      if (url.endsWith('/api/v1/core/v7/counterfactual-fleet')) {
        return jsonResponse({
          ok: true,
          report: {
            ok: true,
            vessel_count: 5,
            rollouts_per_policy: 1250,
            total_rollouts_executed: 5000,
            elapsed_ms: 14.2,
            selected_policy: 'COORDINATED_JIT_CVAR_OPTIMAL',
            selected_policy_code: 'COORDINATED_JIT_CVAR_OPTIMAL',
            selected_cvar_95_usd: 112400,
            naive_greedy_cvar_95_usd: 156800,
            cvar_95_tail_risk_saving_usd: 44400,
            cvar_95_reduction_pct: 28.3,
            monotonicity_verified: true,
            all_selected_constraints_satisfied: true,
            evaluations: [
              { policy: 'NAIVE_GREEDY_FULL_SPEED', policy_code: 'NAIVE_GREEDY_FULL_SPEED', rollouts_evaluated: 1250, mean_fleet_cost_usd: 138000, var_95_cost_usd: 151000, cvar_95_cost_usd: 156800, mean_fuel_mt: 82.4, mean_queue_wait_hours: 6.8, hard_safety_feasible: false, safety_violation_rollouts: 320 },
              { policy: 'COORDINATED_JIT_CVAR_OPTIMAL', policy_code: 'COORDINATED_JIT_CVAR_OPTIMAL', rollouts_evaluated: 1250, mean_fleet_cost_usd: 101200, var_95_cost_usd: 109000, cvar_95_cost_usd: 112400, mean_fuel_mt: 61.2, mean_queue_wait_hours: 1.4, hard_safety_feasible: true, safety_violation_rollouts: 0 },
            ],
          },
          pq_audit_seal: { ed25519SignatureHex: '99'.repeat(64) },
        });
      }
      if (url.endsWith('/api/v1/core/v7/evolve')) {
        return jsonResponse({
          ok: true,
          immutable_safety_kernel_intact: true,
          evaluated_count: 2,
          promoted_count: 1,
          verdicts: [
            {
              strategy_id: 'candidate-B-greedy-unsafe-overload',
              accepted: false,
              promoted: false,
              rejection_reason: 'FORMAL_SAFETY_VETO',
              raw_unconstrained_profit_usd: 48200,
              blind_risk_adjusted_utility_usd: 12000,
              incumbent_utility_usd: 34000,
              scenarios_tested: 8,
              spark_pass_count: 0,
              lean4_pass_count: 0,
              safety_violation_count: 8,
              violated_gates: ['Verify_STCW_Rest_Hours', 'Verify_Berth_UKC'],
              immutable_kernel_verified: true,
              kernel_lock_sha256: '6'.repeat(64),
              sandbox: { sandbox_engine: 'WASMTIME_WASI02_CRANELIFT_FUEL_BOUNDED_SANDBOX', wasm_size_bytes: 238, wasm_sha256: '7'.repeat(64), fuel_consumed: 224, max_fuel_budget: 500000, max_memory_bytes: 2097152, wasi02_host_verified: true },
              pq_promotion_seal: null,
            },
            {
              strategy_id: 'candidate-A-verified-jit-squat-optimal',
              accepted: true,
              promoted: true,
              rejection_reason: null,
              raw_unconstrained_profit_usd: 41200,
              blind_risk_adjusted_utility_usd: 39800,
              incumbent_utility_usd: 34000,
              scenarios_tested: 8,
              spark_pass_count: 8,
              lean4_pass_count: 8,
              safety_violation_count: 0,
              violated_gates: [],
              immutable_kernel_verified: true,
              kernel_lock_sha256: '6'.repeat(64),
              sandbox: { sandbox_engine: 'WASMTIME_WASI02_CRANELIFT_FUEL_BOUNDED_SANDBOX', wasm_size_bytes: 242, wasm_sha256: '8'.repeat(64), fuel_consumed: 232, max_fuel_budget: 500000, max_memory_bytes: 2097152, wasi02_host_verified: true },
              pq_promotion_seal: { ed25519SignatureHex: '77'.repeat(64) },
            },
          ],
          promoted_skills: [],
        });
      }
      if (url.endsWith('/api/v1/core/v7/plans/issue')) {
        return jsonResponse({ ok: true, certified_plan: cleanPlan });
      }
      if (url.endsWith('/api/v1/core/v7/plans/execute')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as CertifiedAutonomousPlanEnvelope;
        const tampered =
          body.pq_seal?.ed25519SignatureHex !== cleanPlan.pq_seal.ed25519SignatureHex ||
          body.pq_seal?.mlkem768CiphertextHex !== cleanPlan.pq_seal.mlkem768CiphertextHex ||
          body.payload?.effective_ukc_mm !== cleanPlan.payload.effective_ukc_mm;
        if (tampered) {
          return jsonResponse(
            { ok: false, error: 'PLAN_CERTIFICATION_FAILED', code: 'PLAN_CERTIFICATION_FAILED', detail: '1-bit mismatch' },
            403
          );
        }
        return jsonResponse({
          ok: true,
          execution: {
            ok: true,
            plan_id: cleanPlan.payload.plan_id,
            certification_status: 'CERTIFIED_AND_AUTHORIZED',
            pq_signature_verified: true,
            ml_kem_768_decapsulated: true,
            payload_byte_exact_match: true,
            spark_ada_native: true,
            lean4_verified: true,
            dual_kernel_approved: true,
            verified_at_utc: '2026-12-08T23:50:00Z',
          },
        });
      }
      return jsonResponse({ ok: false }, 404);
    }) as unknown as typeof fetch;

    const { container } = render(
      <I18nProvider>
        <V7LivingMindHub />
      </I18nProvider>
    );

    // 0. Honest ONNX slot + live status
    await waitFor(() => {
      expect(screen.getByTestId('v7-metric-heartbeat').textContent).toBe('4');
    });
    expect(screen.getByTestId('v7-onnx-slot-status').textContent).toContain('No Trained Weights Staged');
    expect(screen.getByTestId('v7-metric-kernel-lock').textContent).toContain('BYTE-LOCKED INTACT');

    // 1. BLIND-01 Perception & Bayesian Hypotheses
    fireEvent.click(screen.getByTestId('v7-run-perceive-probe-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('v7-zero-prompt-badge')).toBeTruthy();
    });
    expect(screen.getByTestId('v7-sanction-hit-badge').textContent).toContain('OPENSANCTIONS MATCH');
    expect(screen.getByTestId('v7-bayesian-hypotheses-box').textContent).toContain('1.000000');
    expect(container.textContent ?? '').not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);

    // 2. BLIND-02 Continual Learning
    fireEvent.click(screen.getByTestId('v7-subtab-learning'));
    fireEvent.click(screen.getByTestId('v7-run-learn-batch-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('v7-rmse-chart')).toBeTruthy();
    });
    expect(screen.getByTestId('v7-learn-rmse-ratio').textContent).toBe('0.210x');
    expect(screen.getByTestId('v7-learn-hull-drag').textContent).toBe('1.182x');

    // 3. BLIND-03 HJI + CBF Safety Shield
    fireEvent.click(screen.getByTestId('v7-subtab-shield'));
    fireEvent.click(screen.getByTestId('v7-run-shield-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('v7-hji-chart')).toBeTruthy();
    });
    expect(screen.getByTestId('v7-shield-collisions').textContent).toBe('0');
    expect(screen.getByTestId('v7-shield-groundings').textContent).toBe('0');

    // 4. BLIND-04 Counterfactual Fleet Cascade
    fireEvent.click(screen.getByTestId('v7-subtab-fleet'));
    fireEvent.click(screen.getByTestId('v7-run-fleet-cascade-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('v7-fleet-selected-cvar').textContent).toBe('$112,400');
    });
    expect(screen.getByTestId('v7-fleet-greedy-cvar').textContent).toBe('$156,800');

    // 5. BLIND-05 Locked Wasmtime Skill Evolution
    fireEvent.click(screen.getByTestId('v7-subtab-evolution'));
    fireEvent.click(screen.getByTestId('v7-run-evolve-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('v7-verdict-candidate-B-greedy-unsafe-overload').textContent).toContain('VETOED');
      expect(screen.getByTestId('v7-verdict-candidate-A-verified-jit-squat-optimal').textContent).toContain('PROMOTED');
    });

    // 6. BLIND-06 Certified Plan & 1-Bit Tamper Gate + Sources Catalog
    fireEvent.click(screen.getByTestId('v7-subtab-plans'));
    fireEvent.click(screen.getByTestId('v7-issue-plan-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('v7-active-plan-card')).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId('v7-execute-clean-plan-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('v7-gate-log-clean').textContent).toContain('HTTP 200');
    });
    fireEvent.click(screen.getByTestId('v7-tamper-sig-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('v7-gate-log-signature').textContent).toContain('HTTP 403');
      expect(screen.getByTestId('v7-gate-log-signature').textContent).toContain('PLAN_CERTIFICATION_FAILED');
    });
    expect(screen.getByTestId('v7-sources-catalog-section').textContent).toContain('Clarabel.rs');
    expect(container.textContent ?? '').not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
  });

  it('displays unverified kernel lock when Cloudflare Edge reports immutable_kernel_intact: false with null lock digests', async () => {
    const edgeStatus = {
      ok: true,
      core_name: 'CAELUS Çekirdek',
      architecture_version: 'v7.0-edge-living-mind',
      autonomous_heartbeat_ticks: 2,
      total_frames_perceived: 0,
      total_workspace_ignitions: 0,
      tracked_vessels: 0,
      current_salience_baseline: 0.42,
      continual_learning_vessels: 0,
      active_strategy_id: 'caelus-baseline-v7',
      promoted_skills_count: 0,
      rejected_unsafe_or_inferior_skills: 0,
      recent_episodes_count: 0,
      immutable_kernel_lock: {
        spark_ads_sha256: null,
        spark_adb_sha256: null,
        lean4_invariants_sha256: null,
        lean4_kernel_gate_sha256: null,
        spark_proof_attestation_sha256: null,
        composite_kernel_lock_sha256: null,
      },
      immutable_kernel_intact: false,
      verification_mode: 'edge_unverified',
      onnx_world_model_slot: {
        slot_state: 'CPU_RUST_PHYSICS_ACTIVE_ONNX_READY',
        neural_weights_loaded: false,
        active_predictor_backend: 'cloudflare_edge_ew_rls_physics',
        staged_onnx_models: [],
        supported_future_slots: [],
        checked_at_utc: '2026-12-25T15:00:00Z',
      },
      timestamp_utc: '2026-12-25T15:00:00Z',
    };

    expect(isKernelLockVerified(edgeStatus as unknown as Parameters<typeof isKernelLockVerified>[0])).toBe(false);

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/v1/core/v7/status')) {
        return jsonResponse({ ok: true, status: edgeStatus, continual_learning_vessels: [] });
      }
      if (url.endsWith('/api/v1/core/v7/skills')) {
        return jsonResponse({
          ok: true,
          immutable_safety_kernel_intact: false,
          kernel_lock: edgeStatus.immutable_kernel_lock,
          active_incumbent: { strategy_id: 'caelus-baseline-v7', title: 'Baseline' },
          promoted_count: 0,
          rejected_count: 0,
          promoted_skills: [],
        });
      }
      return jsonResponse({ ok: true, episodes: [], sources: [] });
    }) as unknown as typeof fetch;

    render(
      <I18nProvider>
        <V7LivingMindHub />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('v7-metric-heartbeat').textContent).toBe('2');
    });
    expect(screen.getByTestId('v7-metric-kernel-lock').textContent).toContain('unverified');
    expect(screen.getByTestId('v7-metric-kernel-lock').textContent).not.toContain('BYTE-LOCKED INTACT');
  });
});
