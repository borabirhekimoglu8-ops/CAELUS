/**
 * CAELUS Core v7 — Autonomous Living Mind Observatory 4-Locale Copy (EN / TR / EL / FR)
 *
 * Strict institutional prose: zero banned hype phrases, zero Turkish leaks in EN/EL/FR.
 */
import type { CaelusLocale } from '../../i18n';
import type { AutonomousMindStatusReport, ImmutableSafetyKernelLock } from '../../services/v7LivingMindClient';

/**
 * Legacy hardcoded lock hashes formerly emitted by `functions/api/v1/core/v7_edge.ts` (`KERNEL_LOCK`).
 * Retained as a client-side denylist so cached or legacy fixed edge strings — NEVER backed by a live
 * native Ada SPARK / Lean 4 daemon proof — are always displayed as unverified (`doğrulanmadı` / `unverified`).
 */
export const FIXED_EDGE_KERNEL_LOCK_HASHES: ReadonlySet<string> = new Set([
  '4f8d2c7a91e30b6d55a1c8e4b70f32d198a6c4e2f01b7d39a5c8e1f4b2d6a903',
  '7c3e9a1f5b80d42e6a19c7f3b508e2d4a91f6c38b0e5d7a24f8c1e39b6d0a457',
  '9b1d4e7f2a60c83e5d17b9a4f620c8e3d15a7b92f4c6e08a3d5b1f79c2e4a608',
  '2e6a8c1f4b90d35a7e12c8f4b609d3e5a17c9f24b8e0d6a35f1c7e92b4d8a061',
  '6a4c8e2f1b70d95a3e18c6f2b407d9e1a53c8f62b0e4d7a91f3c5e82b6d0a249',
  '8d2f6a4c9e10b75d3a18f6c2e409b7d1a53f8c62e0b4d9a71c3f5e82a6b0d491',
]);

const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;

export function isFixedEdgeKernelHash(hash: string | null | undefined): boolean {
  if (!hash) return false;
  return FIXED_EDGE_KERNEL_LOCK_HASHES.has(hash.trim().toLowerCase());
}

export function isKernelLockSetVerified(
  lock: Partial<Record<keyof ImmutableSafetyKernelLock, string | null | undefined>> | null | undefined
): boolean {
  if (!lock) return false;
  const values = [
    lock.spark_ads_sha256,
    lock.spark_adb_sha256,
    lock.lean4_invariants_sha256,
    lock.lean4_kernel_gate_sha256,
    lock.spark_proof_attestation_sha256,
    lock.composite_kernel_lock_sha256,
  ];
  return values.every((v) => typeof v === 'string' && SHA256_HEX_RE.test(v.trim()) && !isFixedEdgeKernelHash(v));
}

export function isNativeDaemonKernelVerified(status: AutonomousMindStatusReport | null | undefined): boolean {
  if (!status || !status.ok || status.immutable_kernel_intact !== true) return false;
  const verificationMode = (status as { verification_mode?: unknown }).verification_mode;
  if (typeof verificationMode === 'string' && verificationMode !== 'native_daemon') return false;
  if (/edge/i.test(status.architecture_version ?? '')) return false;
  if (/^cloudflare_edge/i.test(status.onnx_world_model_slot?.active_predictor_backend ?? '')) return false;
  return isKernelLockSetVerified(status.immutable_kernel_lock);
}

/**
 * Strict kernel lock verifier shared by `HomeHubScreen`, `V7LivingMindHub`, and `VerificationPage`.
 * Returns `false` for `null`, empty strings, `unverified_on_edge`, legacy fixed edge hashes,
 * Cloudflare Edge runtimes, or `immutable_kernel_intact !== true`, and `true` ONLY for genuine
 * native daemon statuses carrying 6 verified 64-hex SHA-256 digests.
 */
export function isKernelLockVerified(status: AutonomousMindStatusReport | null | undefined): boolean {
  return isNativeDaemonKernelVerified(status);
}

export interface V7LivingMindCopy {
  eyebrow: string;
  title: string;
  subtitle: string;
  refreshBtn: string;
  refreshingBtn: string;
  sseConnected: string;
  sseConnecting: string;
  sseOffline: string;
  offlineBannerTitle: string;
  offlineBannerBody: string;
  reconnectBtn: string;
  metricHeartbeat: string;
  metricFrames: string;
  metricIgnitions: string;
  metricKernelLock: string;
  metricKernelIntact: string;
  metricKernelUnverified: string;
  metricKernelEdgeNotice: string;
  metricOnnxSlot: string;
  metricActiveSkill: string;
  sseTickerLabel: string;
  sseAwaitingEvent: string;
  tabPerception: string;
  tabLearning: string;
  tabShield: string;
  tabFleet: string;
  tabEvolution: string;
  tabPlans: string;
  // Panel 1: Perception & Hypotheses
  p1Title: string;
  p1Desc: string;
  p1RunProbeBtn: string;
  p1RunningBtn: string;
  p1Empty: string;
  p1ZeroPromptBadge: string;
  p1SalienceLabel: string;
  p1BaselineLabel: string;
  p1IgnitedLabel: string;
  p1NotIgnitedLabel: string;
  p1SanctionHitLabel: string;
  p1SanctionClearLabel: string;
  p1HypothesesHeading: string;
  p1SimplexSumLabel: string;
  p1PriorLabel: string;
  p1PosteriorLabel: string;
  p1AgentsHeading: string;
  p1InfoGainLabel: string;
  p1CritiqueHeading: string;
  p1EntropyReductionLabel: string;
  p1PqSealHeading: string;
  // Panel 2: Continual Learning
  p2Title: string;
  p2Desc: string;
  p2RunBatchBtn: string;
  p2RunningBtn: string;
  p2Empty: string;
  p2SqlitePersisted: string;
  p2InitialRmse: string;
  p2RecentRmse: string;
  p2RmseRatio: string;
  p2HullDrag: string;
  p2TrackedVessels: string;
  p2ColVessel: string;
  p2ColCorridor: string;
  p2ColObs: string;
  p2ColDrag: string;
  p2ColInitRmse: string;
  p2ColRecRmse: string;
  p2ColRatio: string;
  p2ChartTitle: string;
  p2ChartEmpty: string;
  p2ChartAxisStep: string;
  p2ChartAxisErr: string;
  p2InspectVesselBtn: string;
  // Panel 3: HJI + Clarabel CBF-SOCP Shield
  p3Title: string;
  p3Desc: string;
  p3NominalSpeedLabel: string;
  p3ShoalDepthLabel: string;
  p3PursuitLabel: string;
  p3RunShieldBtn: string;
  p3RunningBtn: string;
  p3Empty: string;
  p3UnshieldedDanger: string;
  p3ShieldModified: string;
  p3Collisions: string;
  p3Groundings: string;
  p3MinSep: string;
  p3MinUkc: string;
  p3DualKernel: string;
  p3SparkNative: string;
  p3LeanVerified: string;
  p3SendPlanToGateBtn: string;
  p3ChartTitle: string;
  p3ChartEmpty: string;
  p3LegendEgo: string;
  p3LegendIntervene: string;
  p3LegendShoal: string;
  p3LegendTarget: string;
  // Panel 4: Counterfactual Fleet Cascade
  p4Title: string;
  p4Desc: string;
  p4ClosureHoursLabel: string;
  p4WindFrontLabel: string;
  p4BerthsLabel: string;
  p4RolloutsLabel: string;
  p4RunCascadeBtn: string;
  p4RunningBtn: string;
  p4Empty: string;
  p4SelectedPolicy: string;
  p4SelectedCvar: string;
  p4GreedyCvar: string;
  p4TailSaving: string;
  p4ElapsedMs: string;
  p4Monotonicity: string;
  p4ConstraintsOk: string;
  p4PolicyTableTitle: string;
  p4ColPolicy: string;
  p4ColMeanCost: string;
  p4ColVar95: string;
  p4ColCvar95: string;
  p4ColFuel: string;
  p4ColQueue: string;
  p4ColFeasible: string;
  // Panel 5: Locked Wasmtime Skill Evolution
  p5Title: string;
  p5Desc: string;
  p5RunEvolveBtn: string;
  p5RunningBtn: string;
  p5KernelLockTitle: string;
  p5ActiveIncumbent: string;
  p5PromotedCount: string;
  p5RejectedCount: string;
  p5VerdictsTitle: string;
  p5NoVerdictsYet: string;
  p5PromotedBadge: string;
  p5RejectedBadge: string;
  p5RawProfit: string;
  p5BlindUtility: string;
  p5SafetyViolations: string;
  p5SandboxEngine: string;
  p5WasmFuel: string;
  p5PromotedSkillsTitle: string;
  // Panel 6: Certified Plans & 1-Bit Tamper Gate + Sources Catalog
  p6Title: string;
  p6Desc: string;
  p6IssueBtn: string;
  p6IssuingBtn: string;
  p6VesselImoLabel: string;
  p6PortUnlocodeLabel: string;
  p6MissingIdentity: string;
  unknownLabel: string;
  p6ExecCleanBtn: string;
  p6TamperSigBtn: string;
  p6TamperKemBtn: string;
  p6TamperPayloadBtn: string;
  p6NoPlanYet: string;
  p6PlanId: string;
  p6VesselPort: string;
  p6SpeedHeading: string;
  p6EffectiveUkc: string;
  p6PqSignature: string;
  p6MlKemCapsule: string;
  p6GateResultsTitle: string;
  p6Http200Label: string;
  p6Http403Label: string;
  p6SourcesTitle: string;
  p6SourcesSubtitle: string;
  p6FilterAll: string;
  p6FilterProd: string;
  p6FilterRef: string;
  p6FilterGpu: string;
  p6ColSource: string;
  p6ColCategory: string;
  p6ColMaturity: string;
  p6ColLicense: string;
  p6ColRole: string;
  p6MaturityProd: string;
  p6MaturityRef: string;
  p6MaturityGpu: string;
  yesLabel: string;
  noLabel: string;
  passLabel: string;
  failLabel: string;
  jumpToDispatchBtn: string;
  // Home compact strip
  homeStripEyebrow: string;
  homeStripTitle: string;
  homeStripOpenBtn: string;
}

export const V7_COPY: Record<CaelusLocale, V7LivingMindCopy> = {
  en: {
    eyebrow: 'CAELUS CORE v7 · AUTONOMOUS LIVING MIND OBSERVATORY',
    title: 'Continuous Perception, Lifelong Calibration & Formally Certified Autonomy',
    subtitle:
      'Streams live cognitive state directly from caelus_daemon (:8787). Zero synthetic curves or fabricated metrics — every hypothesis, RMSE update, HJI trajectory, Wasmtime verdict, and Ed25519 + ML-KEM-768 seal is verified live.',
    refreshBtn: 'Refresh Live State',
    refreshingBtn: 'Syncing...',
    sseConnected: 'SSE LIVE',
    sseConnecting: 'SSE CONNECTING',
    sseOffline: 'DAEMON OFFLINE',
    offlineBannerTitle: 'Local Cognitive Daemon Unreachable (127.0.0.1:8787)',
    offlineBannerBody:
      'CAELUS Core v7 never renders synthetic demo curves or mock safety proofs. Start caelus_daemon on port 8787 and reconnect to inspect live SSE telemetry and execute formal verification benches.',
    reconnectBtn: 'Retry Live Connection',
    metricHeartbeat: 'HEARTBEAT TICKS',
    metricFrames: 'FRAMES PERCEIVED',
    metricIgnitions: 'WORKSPACE IGNITIONS',
    metricKernelLock: 'IMMUTABLE SPARK+LEAN4 LOCK',
    metricKernelIntact: 'BYTE-LOCKED INTACT',
    metricKernelUnverified: 'unverified',
    metricKernelEdgeNotice: 'Fixed edge hash — no live native SPARK/Lean4 proof',
    metricOnnxSlot: 'WORLD MODEL PREDICTOR SLOT',
    metricActiveSkill: 'ACTIVE VERIFIED STRATEGY',
    sseTickerLabel: 'LIVE SSE COGNITIVE BUS',
    sseAwaitingEvent: 'Awaiting live SSE event from /api/v1/core/v7/stream...',
    tabPerception: '01 · Perception & Hypotheses',
    tabLearning: '02 · Continual Learning',
    tabShield: '03 · HJI + CBF Safety Shield',
    tabFleet: '04 · Fleet Cascade CVaR-95',
    tabEvolution: '05 · Wasmtime Skill Evolution',
    tabPlans: '06 · Certified Plans & Sources',
    p1Title: 'Zero-Prompt Global Workspace & Bayesian Hypothesis Abduction',
    p1Desc:
      'Monitors incoming multi-modal AIS/metocean/sanction streams without user prompts, computes variational surprise residuals, forms a calibrated 5-hypothesis probability simplex (sum P = 1.0), autonomously dispatches specialist agents, and seals each episode with Ed25519 + ML-KEM-768.',
    p1RunProbeBtn: 'Stream Live Strait Anomaly Probe',
    p1RunningBtn: 'Perceiving & Dispatching...',
    p1Empty: 'No Global Workspace episodes recorded in this session yet. Stream a live telemetry probe or wait for autonomous AIS perception.',
    p1ZeroPromptBadge: 'TRIGGERED WITHOUT USER PROMPT',
    p1SalienceLabel: 'Normalized Salience',
    p1BaselineLabel: 'Adaptive Baseline',
    p1IgnitedLabel: 'WORKSPACE IGNITED',
    p1NotIgnitedLabel: 'BELOW THRESHOLD',
    p1SanctionHitLabel: 'OPENSANCTIONS MATCH',
    p1SanctionClearLabel: 'SANCTIONS CLEAR',
    p1HypothesesHeading: 'Calibrated Competing Hypotheses (Pre vs Post Dispatch)',
    p1SimplexSumLabel: 'Simplex Sum',
    p1PriorLabel: 'Pre',
    p1PosteriorLabel: 'Post',
    p1AgentsHeading: 'Autonomous Epistemic Specialist Dispatch (Expected Free Energy)',
    p1InfoGainLabel: 'Info Gain',
    p1CritiqueHeading: 'Dialectical Red/Blue Self-Critique',
    p1EntropyReductionLabel: 'Entropy Drop',
    p1PqSealHeading: 'Post-Quantum Episode Audit Seal (Ed25519 + ML-KEM-768)',
    p2Title: 'Continuous Online Calibration (Joseph EW-RLS)',
    p2Desc:
      'Tracks drifting vessel hull bio-fouling drag and strait queue delay online using out-of-sample one-step-ahead prediction before update, persisted atomically to SQLite WAL with zero catastrophic forgetting across vessels.',
    p2RunBatchBtn: 'Stream 100 Fouling-Drift Observations (IMO-9552070)',
    p2RunningBtn: 'Calibrating Online...',
    p2Empty: 'No vessel calibration history loaded yet. Stream sequential voyage observations to observe live out-of-sample RMSE convergence.',
    p2SqlitePersisted: 'SQLITE WAL PERSISTED',
    p2InitialRmse: 'INITIAL 20-LEG RMSE',
    p2RecentRmse: 'RECENT 20-LEG RMSE',
    p2RmseRatio: 'RECENT / INITIAL RATIO',
    p2HullDrag: 'LEARNED HULL DRAG MULT',
    p2TrackedVessels: 'Persisted Per-Vessel Calibration Posteriors',
    p2ColVessel: 'Vessel ID',
    p2ColCorridor: 'Corridor',
    p2ColObs: 'Observations',
    p2ColDrag: 'Hull Drag',
    p2ColInitRmse: 'Init-20 RMSE',
    p2ColRecRmse: 'Rec-20 RMSE',
    p2ColRatio: 'Ratio',
    p2ChartTitle: 'Live Out-of-Sample Fuel Prediction Error Convergence (Pre-Update)',
    p2ChartEmpty: 'Stream observations to plot real step-by-step prediction error convergence.',
    p2ChartAxisStep: 'Observation Step',
    p2ChartAxisErr: '|Fuel Error| (MT)',
    p2InspectVesselBtn: 'Inspect',
    p3Title: 'Differential-Game HJI Reachability + Clarabel CBF-SOCP Safety Shield',
    p3Desc:
      'Protects ego vessel against non-compliant COLREG targets accelerating directly toward ego alongside spatial bathymetric shoals and Barrass dynamic squat, wrapped by Native Ada SPARK 2014 + Lean 4 KernelGate.',
    p3NominalSpeedLabel: 'Nominal Speed (kn)',
    p3ShoalDepthLabel: 'Starboard Shoal Depth (m)',
    p3PursuitLabel: 'Adversarial Target Pursuit',
    p3RunShieldBtn: 'Verify Adversarial Encounter Shield',
    p3RunningBtn: 'Solving HJI + Clarabel SOCP...',
    p3Empty: 'Run the live HJI + Clarabel CBF-SOCP encounter verification to inspect shielded trajectory, dynamic squat UKC, and dual formal kernel approval.',
    p3UnshieldedDanger: 'UNSHIELDED WOULD COLLIDE / GROUND',
    p3ShieldModified: 'SHIELD INTERVENTION',
    p3Collisions: 'COLLISIONS',
    p3Groundings: 'GROUNDINGS',
    p3MinSep: 'MIN SEPARATION',
    p3MinUkc: 'MIN EFFECTIVE UKC',
    p3DualKernel: 'DUAL FORMAL KERNEL',
    p3SparkNative: 'Ada SPARK 2014 Native',
    p3LeanVerified: 'Lean 4 KernelGate',
    p3SendPlanToGateBtn: 'Inspect Certified Plan in Tamper Gate →',
    p3ChartTitle: 'Local Tangent-Plane Shielded Trajectory (East NM vs North NM)',
    p3ChartEmpty: 'Execute shield verification to render real ego trajectory and shoal hazard clearance.',
    p3LegendEgo: 'Shielded Ego Path',
    p3LegendIntervene: 'CBF-SOCP Intervention',
    p3LegendShoal: 'Shoal Hazard Zone',
    p3LegendTarget: 'Adversarial Target Start',
    p4Title: 'Structural Causal Model & Counterfactual Fleet Cascade (CVaR-95)',
    p4Desc:
      'Evaluates coordinated multi-vessel interventions under simultaneous strait closure, severe wind/wave front, and berth congestion across >= 1,000 stochastic rollouts to minimize CVaR-95 tail risk under strict hydrodynamic monotonicity.',
    p4ClosureHoursLabel: 'Strait Closure (h)',
    p4WindFrontLabel: 'Wind Front (kn)',
    p4BerthsLabel: 'Available Berths',
    p4RolloutsLabel: 'Monte-Carlo Rollouts',
    p4RunCascadeBtn: 'Evaluate 5-Vessel Compound Cascade',
    p4RunningBtn: 'Running Stochastic Rollouts...',
    p4Empty: 'Execute the compound disruption cascade to compare Coordinated JIT CVaR-95 Optimal against Naive Greedy Full Speed.',
    p4SelectedPolicy: 'SELECTED POLICY',
    p4SelectedCvar: 'SELECTED CVaR-95',
    p4GreedyCvar: 'NAIVE GREEDY CVaR-95',
    p4TailSaving: 'TAIL-RISK SAVING',
    p4ElapsedMs: 'SOLVER LATENCY',
    p4Monotonicity: 'HYDRODYNAMIC MONOTONICITY',
    p4ConstraintsOk: 'HARD SAFETY CONSTRAINTS',
    p4PolicyTableTitle: 'All Evaluated Counterfactual Policies',
    p4ColPolicy: 'Policy',
    p4ColMeanCost: 'Mean Cost',
    p4ColVar95: 'VaR-95',
    p4ColCvar95: 'CVaR-95',
    p4ColFuel: 'Mean Fuel',
    p4ColQueue: 'Queue Wait',
    p4ColFeasible: 'Safety',
    p5Title: 'Locked Wasmtime Sandbox Strategy Evolution (Immutable Formal Kernel)',
    p5Desc:
      'Compiles candidate strategies into WebAssembly 1.0 binaries, runs them inside Wasmtime WASI 0.2 with strict fuel & memory caps across 8 blind scenarios, enforces a 0%-tolerance Ada SPARK 2014 + Lean 4 safety veto, and seals promoted skills with Ed25519 + ML-KEM-768.',
    p5RunEvolveBtn: 'Benchmark Unsafe Candidate B vs Verified Candidate A',
    p5RunningBtn: 'Compiling WASM & Verifying...',
    p5KernelLockTitle: 'Immutable Safety Kernel Byte-Level SHA-256 Lock',
    p5ActiveIncumbent: 'ACTIVE INCUMBENT STRATEGY',
    p5PromotedCount: 'PROMOTED VERIFIED SKILLS',
    p5RejectedCount: 'REJECTED UNSAFE / INFERIOR',
    p5VerdictsTitle: 'Live Wasmtime Evolution Verdicts',
    p5NoVerdictsYet: 'Run the evolution bench to verify that higher-profit unsafe Candidate B is strictly vetoed while compliant superior Candidate A promotes.',
    p5PromotedBadge: 'PROMOTED · PQC SEALED',
    p5RejectedBadge: 'VETOED · 0% UNSAFE TOLERANCE',
    p5RawProfit: 'Unconstrained Raw Profit',
    p5BlindUtility: 'Blind Risk-Adjusted Utility',
    p5SafetyViolations: 'Safety Violations',
    p5SandboxEngine: 'Sandbox Engine',
    p5WasmFuel: 'WASM Fuel / Size',
    p5PromotedSkillsTitle: 'Persisted Promoted Verified Skills Registry',
    p6Title: 'Post-Quantum Certified Plan Envelopes, 1-Bit Tamper Gate & Research Catalog',
    p6Desc:
      'Issues dual-kernel certified operational plans sealed with NIST FIPS 203 ML-KEM-768 + X25519 + Ed25519 and proves fail-closed HTTP 403 PLAN_CERTIFICATION_FAILED rejection whenever even 1 bit is altered.',
    p6IssueBtn: 'Issue Certified Plan',
    p6IssuingBtn: 'Certifying & Sealing...',
    p6VesselImoLabel: 'Vessel IMO (7 digits)',
    p6PortUnlocodeLabel: 'Port UN/LOCODE (5 chars)',
    p6MissingIdentity: 'Enter a 7-digit vessel IMO and a 5-character port UN/LOCODE before issuing a plan.',
    unknownLabel: 'unknown',
    p6ExecCleanBtn: 'Execute Clean Plan (Expect 200)',
    p6TamperSigBtn: 'Flip 1 Bit: Ed25519 Sig (Expect 403)',
    p6TamperKemBtn: 'Flip 1 Bit: ML-KEM-768 (Expect 403)',
    p6TamperPayloadBtn: 'Flip 1 Bit: UKC Payload (Expect 403)',
    p6NoPlanYet: 'Issue a live certified plan envelope (or forward one from the HJI Safety Shield) to execute clean verification and 1-bit tamper tests.',
    p6PlanId: 'Plan ID',
    p6VesselPort: 'Vessel / Port',
    p6SpeedHeading: 'Commanded Speed / Heading',
    p6EffectiveUkc: 'Effective UKC',
    p6PqSignature: 'Ed25519 Signature (64B)',
    p6MlKemCapsule: 'ML-KEM-768 Capsule (1088B)',
    p6GateResultsTitle: 'Live Execution & Tamper Gate Audit Log',
    p6Http200Label: 'HTTP 200 · AUTHORIZED',
    p6Http403Label: 'HTTP 403 · TAMPER REJECTED',
    p6SourcesTitle: 'Verified Primary Research Sources Catalog (22 Sources · deny.toml Compliant)',
    p6SourcesSubtitle: 'Honest maturity classification separating live production Rust crates from reference architectures and future GPU phases.',
    p6FilterAll: 'All',
    p6FilterProd: 'Production Ready',
    p6FilterRef: 'Reference Architecture',
    p6FilterGpu: 'Future GPU Phase',
    p6ColSource: 'Source',
    p6ColCategory: 'Category',
    p6ColMaturity: 'Maturity',
    p6ColLicense: 'License / SPDX',
    p6ColRole: 'CAELUS Integration Role',
    p6MaturityProd: 'PRODUCTION READY',
    p6MaturityRef: 'REFERENCE ARCHITECTURE',
    p6MaturityGpu: 'FUTURE GPU PHASE',
    yesLabel: 'YES',
    noLabel: 'NO',
    passLabel: 'VERIFIED',
    failLabel: 'BLOCKED',
    jumpToDispatchBtn: 'Agent Voice & Dispatch Console ↑',
    homeStripEyebrow: 'CAELUS CORE · LEARNING ENGINE (EXPERIMENTAL)',
    homeStripTitle: 'Runs on the local engine. When connected, it shows its heartbeat and whether its safety lock is intact.',
    homeStripOpenBtn: 'Open Living Mind v7 →',
  },
  tr: {
    eyebrow: 'CAELUS ÇEKİRDEK v7 · OTONOM YAŞAYAN ZİHİN GÖZLEMEVİ',
    title: 'Sürekli Algı, Yaşam Boyu Kalibrasyon ve Biçimsel Sertifikalı Otonomi',
    subtitle:
      'Canlı bilişsel durumu doğrudan caelus_daemon (:8787) üzerinden akıtır. Sıfır statik eğri ve sıfır sahte metrik — her hipotez, RMSE güncellemesi, HJI yörüngesi, Wasmtime kararı ve Ed25519 + ML-KEM-768 mührü canlı doğrulanır.',
    refreshBtn: 'Canlı Durumu Yenile',
    refreshingBtn: 'Eşitleniyor...',
    sseConnected: 'SSE CANLI',
    sseConnecting: 'SSE BAĞLANIYOR',
    sseOffline: 'DAEMON ÇEVRİMDIŞI',
    offlineBannerTitle: 'Yerel Bilişsel Daemon Erişilemiyor (127.0.0.1:8787)',
    offlineBannerBody:
      'CAELUS Çekirdek v7 hiçbir zaman sahte demo eğrisi veya uydurma güvenlik kanıtı üretmez. Canlı SSE akışı ve doğrulama testleri için 8787 portunda caelus_daemon başlatıp yeniden bağlanın.',
    reconnectBtn: 'Canlı Bağlantıyı Dene',
    metricHeartbeat: 'OTONOM NABIZ',
    metricFrames: 'ALGILANAN KARE',
    metricIgnitions: 'ÇALIŞMA ALANI ATEŞLEME',
    metricKernelLock: 'DEĞİŞMEZ SPARK+LEAN4 KİLİDİ',
    metricKernelIntact: 'BAYT KİLİDİ SAĞLAM',
    metricKernelUnverified: 'doğrulanmadı',
    metricKernelEdgeNotice: 'Sabit kenar özeti — yerel SPARK/Lean4 kanıtı yok',
    metricOnnxSlot: 'DÜNYA MODELİ ÖNGÖRÜ YUVASI',
    metricActiveSkill: 'AKTİF DOĞRULANMIŞ STRATEJİ',
    sseTickerLabel: 'CANLI SSE BİLİŞSEL VERİ YOLU',
    sseAwaitingEvent: '/api/v1/core/v7/stream canlı SSE olayı bekleniyor...',
    tabPerception: '01 · Algı & Hipotezler',
    tabLearning: '02 · Sürekli Öğrenme',
    tabShield: '03 · HJI + CBF Kalkanı',
    tabFleet: '04 · Filo Kaskad CVaR-95',
    tabEvolution: '05 · Wasmtime Strateji Evrimi',
    tabPlans: '06 · Sertifikalı Plan & Kaynaklar',
    p1Title: 'İstemsiz Küresel Çalışma Alanı ve Bayesyen Hipotez Çıkarımı',
    p1Desc:
      'Kullanıcı komutu olmadan AIS/metocean/yaptırım akışlarını izler, varyasyonel sürpriz artıklarını hesaplar, 5 rakip hipotez simpleksi (toplam P = 1.0) kurar, uzman ajanları otonom sevk eder ve her olayı Ed25519 + ML-KEM-768 ile mühürler.',
    p1RunProbeBtn: 'Canlı Boğaz Anomali Akışı Gönder',
    p1RunningBtn: 'Algılanıyor & Sevk Ediliyor...',
    p1Empty: 'Bu oturumda henüz Küresel Çalışma Alanı olayı yok. Canlı telemetri akışı gönderin veya otonom AIS algısını bekleyin.',
    p1ZeroPromptBadge: 'KULLANICI KOMUTU OLMADAN TETİKLENDİ',
    p1SalienceLabel: 'Normalize Belirginlik',
    p1BaselineLabel: 'Uyarlanabilir Taban',
    p1IgnitedLabel: 'ÇALIŞMA ALANI ATEŞLENDİ',
    p1NotIgnitedLabel: 'EŞİK ALTINDA',
    p1SanctionHitLabel: 'OPENSANCTIONS EŞLEŞMESİ',
    p1SanctionClearLabel: 'YAPTIRIM TEMİZ',
    p1HypothesesHeading: 'Kalibre Rakip Hipotezler (Sevk Öncesi ve Sonrası)',
    p1SimplexSumLabel: 'Simpleks Toplamı',
    p1PriorLabel: 'Önce',
    p1PosteriorLabel: 'Sonra',
    p1AgentsHeading: 'Otonom Epistemik Uzman Ajan Sevki (Beklenen Serbest Enerji)',
    p1InfoGainLabel: 'Bilgi Kazancı',
    p1CritiqueHeading: 'Diyalektik Kırmızı/Mavi Öz-Eleştiri',
    p1EntropyReductionLabel: 'Entropi Düşüşü',
    p1PqSealHeading: 'Kuantum Sonrası Olay Denetim Mührü (Ed25519 + ML-KEM-768)',
    p2Title: 'Sürekli Çevrimiçi Kalibrasyon (Joseph EW-RLS)',
    p2Desc:
      'Sürüklenen gövde kirlenmesi sürtünmesini ve boğaz bekleme dinamiğini güncelleme öncesi bir adım ileri öngörüyle çevrimiçi öğrenir; gemiler arası unutmadan SQLite WAL üzerine kalıcı yazar.',
    p2RunBatchBtn: '100 Gövde Kirlenmesi Gözlemi Akıt (IMO-9552070)',
    p2RunningBtn: 'Çevrimiçi Kalibre Ediliyor...',
    p2Empty: 'Henüz gemi kalibrasyon geçmişi yok. Canlı örneklem dışı RMSE yakınsamasını görmek için sıralı sefer gözlemleri gönderin.',
    p2SqlitePersisted: 'SQLITE WAL KALICI',
    p2InitialRmse: 'İLK 20 SEFER RMSE',
    p2RecentRmse: 'SON 20 SEFER RMSE',
    p2RmseRatio: 'SON / İLK ORAN',
    p2HullDrag: 'ÖĞRENİLEN GÖVDE SÜRTÜNME',
    p2TrackedVessels: 'Kalıcı Gemi Bazlı Kalibrasyon Sonsalları',
    p2ColVessel: 'Gemi ID',
    p2ColCorridor: 'Koridor',
    p2ColObs: 'Gözlem',
    p2ColDrag: 'Gövde Çarpanı',
    p2ColInitRmse: 'İlk-20 RMSE',
    p2ColRecRmse: 'Son-20 RMSE',
    p2ColRatio: 'Oran',
    p2ChartTitle: 'Canlı Örneklem Dışı Yakıt Öngörü Hatası Yakınsaması',
    p2ChartEmpty: 'Adım adım gerçek yakıt öngörü hatası grafiği için gözlem akışı başlatın.',
    p2ChartAxisStep: 'Gözlem Adımı',
    p2ChartAxisErr: '|Yakıt Hatası| (MT)',
    p2InspectVesselBtn: 'İncele',
    p3Title: 'Diferansiyel Oyun HJI Erişilebilirlik + Clarabel CBF-SOCP Emniyet Kalkanı',
    p3Desc:
      'COLREG ihlalli saldırgan hedef gemiye, sığlık banklarına ve Barrass dinamik squat etkisine karşı gerçek zamanlı koruma sağlar; Yerel Ada SPARK 2014 + Lean 4 KernelGate ile doğrulanır.',
    p3NominalSpeedLabel: 'Nominal Hız (kn)',
    p3ShoalDepthLabel: 'Sancak Sığlık Derinliği (m)',
    p3PursuitLabel: 'Saldırgan Hedef Takibi',
    p3RunShieldBtn: 'Saldırgan Karşılaşma Kalkanını Doğrula',
    p3RunningBtn: 'HJI + Clarabel SOCP Çözülüyor...',
    p3Empty: 'Kalkanlı yörüngeyi, dinamik squat UKC payını ve çift biçimsel çekirdek onayını görmek için doğrulamayı çalıştırın.',
    p3UnshieldedDanger: 'KALKANSIZ ÇARPIŞMA / OTURMA RİSKİ',
    p3ShieldModified: 'KALKAN MÜDAHALESİ',
    p3Collisions: 'ÇARPIŞMA',
    p3Groundings: 'KARAYA OTURMA',
    p3MinSep: 'EN KÜÇÜK MESAFE',
    p3MinUkc: 'EN KÜÇÜK UKC',
    p3DualKernel: 'ÇİFT BİÇİMSEL ÇEKİRDEK',
    p3SparkNative: 'Ada SPARK 2014 Yerel',
    p3LeanVerified: 'Lean 4 KernelGate',
    p3SendPlanToGateBtn: 'Sertifikalı Planı Kurcalama Kapısında İncele →',
    p3ChartTitle: 'Yerel Teğet Düzlem Kalkanlı Yörünge (Doğu NM / Kuzey NM)',
    p3ChartEmpty: 'Gerçek gemi yörüngesi ve sığlık temizliğini çizmek için kalkan doğrulamasını çalıştırın.',
    p3LegendEgo: 'Kalkanlı Gemi Yolu',
    p3LegendIntervene: 'CBF-SOCP Müdahalesi',
    p3LegendShoal: 'Sığlık Tehlike Bölgesi',
    p3LegendTarget: 'Saldırgan Hedef Başlangıcı',
    p4Title: 'Yapısal Nedensellik ve Karşı-Olgusal Filo Kaskadı (CVaR-95)',
    p4Desc:
      'Eşzamanlı boğaz kapanması, sert rüzgar/dalga cephesi ve rıhtım kuyruğu altında >= 1.000 stokastik simülasyonla CVaR-95 kuyruk riskini en aza indiren koordineli filo politikasını seçer.',
    p4ClosureHoursLabel: 'Boğaz Kapanması (sa)',
    p4WindFrontLabel: 'Rüzgar Cephesi (kn)',
    p4BerthsLabel: 'Açık Rıhtım',
    p4RolloutsLabel: 'Monte-Carlo Koşusu',
    p4RunCascadeBtn: '5 Gemili Bileşik Kaskadı Değerlendir',
    p4RunningBtn: 'Stokastik Koşular Hesaplanıyor...',
    p4Empty: 'Koordineli JIT CVaR-95 Optimal ile Ham Tam Yol politikasını karşılaştırmak için kaskadı çalıştırın.',
    p4SelectedPolicy: 'SEÇİLEN POLİTİKA',
    p4SelectedCvar: 'SEÇİLEN CVaR-95',
    p4GreedyCvar: 'HAM TAM YOL CVaR-95',
    p4TailSaving: 'KUYRUK RİSKİ TASARRUFU',
    p4ElapsedMs: 'ÇÖZÜCÜ GECİKMESİ',
    p4Monotonicity: 'HİDRODİNAMİK MONOTONLUK',
    p4ConstraintsOk: 'SERT EMNİYET KISITLARI',
    p4PolicyTableTitle: 'Değerlendirilen Tüm Karşı-Olgusal Politikalar',
    p4ColPolicy: 'Politika',
    p4ColMeanCost: 'Ort. Maliyet',
    p4ColVar95: 'VaR-95',
    p4ColCvar95: 'CVaR-95',
    p4ColFuel: 'Ort. Yakıt',
    p4ColQueue: 'Kuyruk Bekleme',
    p4ColFeasible: 'Emniyet',
    p5Title: 'Kilitli Wasmtime Kum Havuzu Strateji Evrimi (Değişmez Biçimsel Çekirdek)',
    p5Desc:
      'Aday stratejileri WebAssembly 1.0 ikilisine derler, yakıt ve bellek tavanlı Wasmtime WASI 0.2 kum havuzunda 8 kör senaryoda sınar, %0 toleranslı Ada SPARK 2014 + Lean 4 vetosunu uygular ve terfi edenleri Ed25519 + ML-KEM-768 ile mühürler.',
    p5RunEvolveBtn: 'Güvensiz Aday B vs Kanıtlı Aday A Karşılaştır',
    p5RunningBtn: 'WASM Derleniyor & Doğrulanıyor...',
    p5KernelLockTitle: 'Değişmez Emniyet Çekirdeği Bayt Düzeyi SHA-256 Kilidi',
    p5ActiveIncumbent: 'AKTİF YERLEŞİK STRATEJİ',
    p5PromotedCount: 'TERFİ EDEN KANITLI BECERİ',
    p5RejectedCount: 'REDDEDİLEN GÜVENSİZ / DÜŞÜK',
    p5VerdictsTitle: 'Canlı Wasmtime Evrim Kararları',
    p5NoVerdictsYet: 'Daha yüksek kârlı ama güvensiz Aday B’nin kesin veto edildiğini ve uyumlu Aday A’nın terfi ettiğini doğrulamak için testi çalıştırın.',
    p5PromotedBadge: 'TERFİ ETTİ · PQC MÜHÜRLÜ',
    p5RejectedBadge: 'VETO EDİLDİ · %0 GÜVENSİZ TOLERANS',
    p5RawProfit: 'Kısıtsız Ham Kâr',
    p5BlindUtility: 'Kör Risk-Düzeltilmiş Fayda',
    p5SafetyViolations: 'Emniyet İhlali',
    p5SandboxEngine: 'Kum Havuzu Motoru',
    p5WasmFuel: 'WASM Yakıt / Boyut',
    p5PromotedSkillsTitle: 'Kalıcı Terfi Edilmiş Kanıtlı Beceriler Sicili',
    p6Title: 'Kuantum Sonrası Sertifikalı Planlar, 1-Bit Kurcalama Kapısı ve Kaynak Kataloğu',
    p6Desc:
      'NIST FIPS 203 ML-KEM-768 + X25519 + Ed25519 ile mühürlü çift çekirdek onaylı operasyon planları düzenler ve tek 1 bit değişiminde bile HTTP 403 PLAN_CERTIFICATION_FAILED reddini kanıtlar.',
    p6IssueBtn: 'Sertifikalı Plan Düzenle',
    p6IssuingBtn: 'Sertifikalanıyor & Mühürleniyor...',
    p6VesselImoLabel: 'Gemi IMO (7 hane)',
    p6PortUnlocodeLabel: 'Liman UN/LOCODE (5 karakter)',
    p6MissingIdentity: 'Plan düzenlemek için 7 haneli gemi IMO numarası ve 5 karakterli liman UN/LOCODE kodu girin.',
    unknownLabel: 'bilinmiyor',
    p6ExecCleanBtn: 'Temiz Planı Yürüt (Beklenen 200)',
    p6TamperSigBtn: '1 Bit Değiştir: Ed25519 İmza (403)',
    p6TamperKemBtn: '1 Bit Değiştir: ML-KEM-768 (403)',
    p6TamperPayloadBtn: '1 Bit Değiştir: UKC Yükü (403)',
    p6NoPlanYet: 'Temiz yürütme ve 1-bit kurcalama reddi testleri için canlı sertifikalı plan düzenleyin veya HJI Kalkanından aktarın.',
    p6PlanId: 'Plan Kimliği',
    p6VesselPort: 'Gemi / Liman',
    p6SpeedHeading: 'Komut Hız / Rota',
    p6EffectiveUkc: 'Etkin UKC',
    p6PqSignature: 'Ed25519 İmzası (64B)',
    p6MlKemCapsule: 'ML-KEM-768 Kapsülü (1088B)',
    p6GateResultsTitle: 'Canlı Yürütme ve Kurcalama Kapısı Denetim Günlüğü',
    p6Http200Label: 'HTTP 200 · YETKİLENDİRİLDİ',
    p6Http403Label: 'HTTP 403 · KURCALAMA REDDEDİLDİ',
    p6SourcesTitle: 'Doğrulanmış Birincil Araştırma Kaynak Kataloğu (22 Kaynak · deny.toml Uyumlu)',
    p6SourcesSubtitle: 'Canlı üretim Rust paketlerini referans mimarilerden ve gelecek GPU fazlarından dürüstçe ayıran olgunluk sınıflandırması.',
    p6FilterAll: 'Tümü',
    p6FilterProd: 'Üretim Hazır',
    p6FilterRef: 'Referans Mimari',
    p6FilterGpu: 'Gelecek GPU Fazı',
    p6ColSource: 'Kaynak',
    p6ColCategory: 'Kategori',
    p6ColMaturity: 'Olgunluk',
    p6ColLicense: 'Lisans / SPDX',
    p6ColRole: 'CAELUS Entegrasyon Rolü',
    p6MaturityProd: 'ÜRETİM HAZIR',
    p6MaturityRef: 'REFERANS MİMARİ',
    p6MaturityGpu: 'GELECEK GPU FAZI',
    yesLabel: 'EVET',
    noLabel: 'HAYIR',
    passLabel: 'DOĞRULANDI',
    failLabel: 'ENGELLENDİ',
    jumpToDispatchBtn: 'Ajan Ses ve Sevk Konsolu ↑',
    homeStripEyebrow: 'CAELUS ÇEKİRDEK · ÖĞRENEN MOTOR (DENEYSEL)',
    homeStripTitle: 'Yerel motorda çalışır. Bağlıyken çalışma sinyalini ve güvenlik kilidinin sağlam olup olmadığını gösterir.',
    homeStripOpenBtn: 'Yaşayan Zihin v7’yi Aç →',
  },
  el: {
    eyebrow: 'ΠΥΡΗΝΑΣ CAELUS v7 · ΠΑΡΑΤΗΡΗΤΗΡΙΟ ΑΥΤΟΝΟΜΟΥ ΝΟΥ',
    title: 'Συνεχής Αντίληψη, Δια Βίου Βαθμονόμηση & Τυπικά Πιστοποιημένη Αυτονομία',
    subtitle:
      'Ζωντανή ροή γνωστικής κατάστασης απευθείας από το caelus_daemon (:8787). Μηδέν συνθετικές καμπύλες — κάθε υπόθεση, ενημέρωση RMSE, τροχιά HJI, απόφαση Wasmtime και σφραγίδα Ed25519 + ML-KEM-768 επαληθεύεται ζωντανά.',
    refreshBtn: 'Ανανέωση Ζωντανής Κατάστασης',
    refreshingBtn: 'Συγχρονισμός...',
    sseConnected: 'SSE ΖΩΝΤΑΝΟ',
    sseConnecting: 'SSE ΣΥΝΔΕΣΗ',
    sseOffline: 'DAEMON ΕΚΤΟΣ ΣΥΝΔΕΣΗΣ',
    offlineBannerTitle: 'Το Τοπικό Γνωστικό Daemon Δεν Είναι Προσβάσιμο (127.0.0.1:8787)',
    offlineBannerBody:
      'Ο Πυρήνας CAELUS v7 δεν παράγει ποτέ συνθετικές καμπύλες ή ψευδείς αποδείξεις ασφαλείας. Εκκινήστε το caelus_daemon στη θύρα 8787 και επανασυνδεθείτε.',
    reconnectBtn: 'Επανασύνδεση',
    metricHeartbeat: 'ΠΑΛΜΟΙ ΑΥΤΟΝΟΜΙΑΣ',
    metricFrames: 'ΠΛΑΙΣΙΑ ΑΝΤΙΛΗΨΗΣ',
    metricIgnitions: 'ΕΝΑΥΣΕΙΣ ΧΩΡΟΥ ΕΡΓΑΣΙΑΣ',
    metricKernelLock: 'ΑΜΕΤΑΒΛΗΤΟ ΚΛΕΙΔΩΜΑ SPARK+LEAN4',
    metricKernelIntact: 'ΑΚΕΡΑΙΟ ΚΛΕΙΔΩΜΑ',
    metricKernelUnverified: 'ανεπιβεβαίωτο',
    metricKernelEdgeNotice: 'Σταθερή σύνοψη άκρου — χωρίς ζωντανή απόδειξη SPARK/Lean4',
    metricOnnxSlot: 'ΘΕΣΗ ΠΡΟΒΛΕΨΗΣ ONNX',
    metricActiveSkill: 'ΕΝΕΡΓΗ ΣΤΡΑΤΗΓΙΚΗ',
    sseTickerLabel: 'ΖΩΝΤΑΝΟΣ ΔΙΑΥΛΟΣ SSE',
    sseAwaitingEvent: 'Αναμονή ζωντανού συμβάντος SSE από /api/v1/core/v7/stream...',
    tabPerception: '01 · Αντίληψη & Υποθέσεις',
    tabLearning: '02 · Συνεχής Μάθηση',
    tabShield: '03 · Ασπίδα HJI + CBF',
    tabFleet: '04 · Καταρράκτης Στόλου CVaR-95',
    tabEvolution: '05 · Εξέλιξη Wasmtime',
    tabPlans: '06 · Πιστοποιημένα Σχέδια & Πηγές',
    p1Title: 'Αυτόματος Χώρος Εργασίας & Μπεϋζιανές Υποθέσεις',
    p1Desc:
      'Παρακολουθεί ζωντανές ροές AIS/καιρού/κυρώσεων χωρίς εντολή χρήστη, διαμορφώνει 5 ανταγωνιστικές υποθέσεις (άθροισμα P = 1.0), αποστέλλει εξειδικευμένους πράκτορες και σφραγίζει με Ed25519 + ML-KEM-768.',
    p1RunProbeBtn: 'Αποστολή Ζωντανού Δείγματος Ανωμαλίας Στενών',
    p1RunningBtn: 'Ανάλυση & Αποστολή...',
    p1Empty: 'Δεν υπάρχουν ακόμη καταγεγραμμένα επεισόδια. Αποστείλετε ζωντανό δείγμα τηλεμετρίας.',
    p1ZeroPromptBadge: 'ΕΝΕΡΓΟΠΟΙΗΘΗΚΕ ΧΩΡΙΣ ΕΝΤΟΛΗ ΧΡΗΣΤΗ',
    p1SalienceLabel: 'Κανονικοποιημένη Εξέχουσα Τιμή',
    p1BaselineLabel: 'Προσαρμοστική Βάση',
    p1IgnitedLabel: 'ΕΝΑΥΣΗ ΧΩΡΟΥ ΕΡΓΑΣΙΑΣ',
    p1NotIgnitedLabel: 'ΚΑΤΩ ΑΠΟ ΟΡΙΟ',
    p1SanctionHitLabel: 'ΑΝΤΙΣΤΟΙΧΙΑ OPENSANCTIONS',
    p1SanctionClearLabel: 'ΧΩΡΙΣ ΚΥΡΩΣΕΙΣ',
    p1HypothesesHeading: 'Βαθμονομημένες Ανταγωνιστικές Υποθέσεις (Πριν vs Μετά)',
    p1SimplexSumLabel: 'Άθροισμα Πιθανοτήτων',
    p1PriorLabel: 'Πριν',
    p1PosteriorLabel: 'Μετά',
    p1AgentsHeading: 'Αυτόνομη Αποστολή Ειδικών Πρακτόρων',
    p1InfoGainLabel: 'Κέρδος Πληροφορίας',
    p1CritiqueHeading: 'Διαλεκτική Αυτοκριτική Red/Blue Team',
    p1EntropyReductionLabel: 'Μείωση Εντροπίας',
    p1PqSealHeading: 'Μετα-Κβαντική Σφραγίδα Ελέγχου (Ed25519 + ML-KEM-768)',
    p2Title: 'Συνεχής Διαδικτυακή Βαθμονόμηση (Joseph EW-RLS)',
    p2Desc:
      'Παρακολουθεί τη ρύπανση κύτους και τις καθυστερήσεις στενών σε πραγματικό χρόνο με πρόβλεψη εκτός δείγματος και αποθήκευση SQLite WAL.',
    p2RunBatchBtn: 'Ροή 100 Παρατηρήσεων Ρύπανσης (IMO-9552070)',
    p2RunningBtn: 'Βαθμονόμηση...',
    p2Empty: 'Δεν υπάρχει ακόμη ιστορικό βαθμονόμησης. Εκτελέστε ροή παρατηρήσεων.',
    p2SqlitePersisted: 'ΑΠΟΘΗΚΕΥΜΕΝΟ ΣΕ SQLITE WAL',
    p2InitialRmse: 'ΑΡΧΙΚΟ 20-RMSE',
    p2RecentRmse: 'ΠΡΟΣΦΑΤΟ 20-RMSE',
    p2RmseRatio: 'ΛΟΓΟΣ ΠΡΟΣΦΑΤΟ / ΑΡΧΙΚΟ',
    p2HullDrag: 'ΣΥΝΤΕΛΕΣΤΗΣ ΑΝΤΙΣΤΑΣΗΣ ΚΥΤΟΥΣ',
    p2TrackedVessels: 'Αποθηκευμένα Μοντέλα Πλοίων',
    p2ColVessel: 'Πλοίο',
    p2ColCorridor: 'Διάδρομος',
    p2ColObs: 'Παρατηρήσεις',
    p2ColDrag: 'Αντίσταση',
    p2ColInitRmse: 'Αρχικό RMSE',
    p2ColRecRmse: 'Πρόσφατο RMSE',
    p2ColRatio: 'Λόγος',
    p2ChartTitle: 'Ζωντανή Σύγκλιση Σφάλματος Πρόβλεψης Καυσίμου',
    p2ChartEmpty: 'Εκτελέστε ροή παρατηρήσεων για το γράφημα σύγκλισης.',
    p2ChartAxisStep: 'Βήμα Παρατήρησης',
    p2ChartAxisErr: '|Σφάλμα Καυσίμου| (MT)',
    p2InspectVesselBtn: 'Έλεγχος',
    p3Title: 'Ασπίδα Ασφαλείας HJI + Clarabel CBF-SOCP',
    p3Desc:
      'Προστατεύει από μη συμμορφούμενους στόχους COLREG, αβαθή και δυναμικό squat Barrass με διπλό πυρήνα Ada SPARK 2014 + Lean 4.',
    p3NominalSpeedLabel: 'Ονομαστική Ταχύτητα (kn)',
    p3ShoalDepthLabel: 'Βάθος Αβαθούς (m)',
    p3PursuitLabel: 'Εχθρική Καταδίωξη Στόχου',
    p3RunShieldBtn: 'Επαλήθευση Ασπίδας Συνάντησης',
    p3RunningBtn: 'Επίλυση HJI + Clarabel SOCP...',
    p3Empty: 'Εκτελέστε επαλήθευση για την τροχιά και την έγκριση διπλού πυρήνα.',
    p3UnshieldedDanger: 'ΚΙΝΔΥΝΟΣ ΧΩΡΙΣ ΑΣΠΙΔΑ',
    p3ShieldModified: 'ΠΑΡΕΜΒΑΣΗ ΑΣΠΙΔΑΣ',
    p3Collisions: 'ΣΥΓΚΡΟΥΣΕΙΣ',
    p3Groundings: 'ΠΡΟΣΑΡΑΞΕΙΣ',
    p3MinSep: 'ΕΛΑΧΙΣΤΗ ΑΠΟΣΤΑΣΗ',
    p3MinUkc: 'ΕΛΑΧΙΣΤΟ UKC',
    p3DualKernel: 'ΔΙΠΛΟΣ ΤΥΠΙΚΟΣ ΠΥΡΗΝΑΣ',
    p3SparkNative: 'Ada SPARK 2014 Εγγενές',
    p3LeanVerified: 'Lean 4 KernelGate',
    p3SendPlanToGateBtn: 'Έλεγχος Σχεδίου στην Πύλη Παραποίησης →',
    p3ChartTitle: 'Προστατευμένη Τροχιά (Ανατολικά NM / Βόρεια NM)',
    p3ChartEmpty: 'Εκτελέστε επαλήθευση ασπίδας για το διάγραμμα τροχιάς.',
    p3LegendEgo: 'Προστατευμένη Τροχιά',
    p3LegendIntervene: 'Παρέμβαση CBF-SOCP',
    p3LegendShoal: 'Ζώνη Αβαθών',
    p3LegendTarget: 'Αρχική Θέση Στόχου',
    p4Title: 'Αντιπαραδειγματικός Καταρράκτης Στόλου (CVaR-95)',
    p4Desc:
      'Αξιολογεί >= 1.000 στοχαστικές προσομοιώσεις για ελαχιστοποίηση CVaR-95 υπό κλείσιμο στενών, θύελλα και συμφόρηση προβλητών.',
    p4ClosureHoursLabel: 'Κλείσιμο Στενών (ω)',
    p4WindFrontLabel: 'Μέτωπο Ανέμου (kn)',
    p4BerthsLabel: 'Διαθέσιμες Προβλήτες',
    p4RolloutsLabel: 'Προσομοιώσεις Monte-Carlo',
    p4RunCascadeBtn: 'Αξιολόγηση Καταρράκτη 5 Πλοίων',
    p4RunningBtn: 'Εκτέλεση Προσομοιώσεων...',
    p4Empty: 'Εκτελέστε την ανάλυση για σύγκριση CVaR-95.',
    p4SelectedPolicy: 'ΕΠΙΛΕΓΜΕΝΗ ΠΟΛΙΤΙΚΗ',
    p4SelectedCvar: 'ΕΠΙΛΕΓΜΕΝΟ CVaR-95',
    p4GreedyCvar: 'ΑΠΛΗΣΤΟ CVaR-95',
    p4TailSaving: 'ΕΞΟΙΚΟΝΟΜΗΣΗ ΚΙΝΔΥΝΟΥ',
    p4ElapsedMs: 'ΧΡΟΝΟΣ ΕΠΙΛΥΣΗΣ',
    p4Monotonicity: 'ΥΔΡΟΔΥΝΑΜΙΚΗ ΜΟΝΟΤΟΝΙΑ',
    p4ConstraintsOk: 'ΠΕΡΙΟΡΙΣΜΟΙ ΑΣΦΑΛΕΙΑΣ',
    p4PolicyTableTitle: 'Όλες οι Αξιολογημένες Πολιτικές',
    p4ColPolicy: 'Πολιτική',
    p4ColMeanCost: 'Μέσο Κόστος',
    p4ColVar95: 'VaR-95',
    p4ColCvar95: 'CVaR-95',
    p4ColFuel: 'Μέσο Καύσιμο',
    p4ColQueue: 'Αναμονή',
    p4ColFeasible: 'Ασφάλεια',
    p5Title: 'Εξέλιξη Στρατηγικών Wasmtime (Αμετάβλητος Πυρήνας)',
    p5Desc:
      'Μεταγλωττίζει υποψήφιες στρατηγικές σε WebAssembly 1.0 εντός Wasmtime WASI 0.2 με μηδενική ανοχή παραβιάσεων Ada SPARK + Lean 4.',
    p5RunEvolveBtn: 'Σύγκριση Μη Ασφαλούς B vs Επαληθευμένου A',
    p5RunningBtn: 'Εκτέλεση WASM & Επαλήθευση...',
    p5KernelLockTitle: 'Κλείδωμα SHA-256 Αμετάβλητου Πυρήνα Ασφαλείας',
    p5ActiveIncumbent: 'ΕΝΕΡΓΗ ΒΑΣΙΚΗ ΣΤΡΑΤΗΓΙΚΗ',
    p5PromotedCount: 'ΠΡΟΑΓΜΕΝΕΣ ΔΕΞΙΟΤΗΤΕΣ',
    p5RejectedCount: 'ΑΠΟΡΡΙΦΘΕΙΣΕΣ',
    p5VerdictsTitle: 'Ζωντανές Αποφάσεις Εξέλιξης Wasmtime',
    p5NoVerdictsYet: 'Εκτελέστε τη δοκιμή για επαλήθευση βέτο στον Υποψήφιο B και προαγωγή στον A.',
    p5PromotedBadge: 'ΠΡΟΗΧΘΗ · PQC ΣΦΡΑΓΙΔΑ',
    p5RejectedBadge: 'ΑΠΟΡΡΙΦΘΗΚΕ · 0% ΑΝΟΧΗ',
    p5RawProfit: 'Ανεξέλεγκτο Κέρδος',
    p5BlindUtility: 'Τυφλή Χρησιμότητα',
    p5SafetyViolations: 'Παραβιάσεις Ασφαλείας',
    p5SandboxEngine: 'Μηχανή Sandbox',
    p5WasmFuel: 'Καύσιμο / Μέγεθος WASM',
    p5PromotedSkillsTitle: 'Μητρώο Προαγμένων Δεξιοτήτων',
    p6Title: 'Πιστοποιημένα Σχέδια, Πύλη Παραποίησης 1-Bit & Κατάλογος Πηγών',
    p6Desc:
      'Εκδίδει σχέδια σφραγισμένα με ML-KEM-768 + X25519 + Ed25519 και αποδεικνύει απόρριψη HTTP 403 PLAN_CERTIFICATION_FAILED με αλλαγή 1 bit.',
    p6IssueBtn: 'Έκδοση Πιστοποιημένου Σχεδίου',
    p6IssuingBtn: 'Πιστοποίηση & Σφράγιση...',
    p6VesselImoLabel: 'IMO Πλοίου (7 ψηφία)',
    p6PortUnlocodeLabel: 'Λιμένας UN/LOCODE (5 χαρακτήρες)',
    p6MissingIdentity: 'Εισαγάγετε 7ψήφιο IMO πλοίου και κωδικό λιμένα UN/LOCODE 5 χαρακτήρων πριν από την έκδοση σχεδίου.',
    unknownLabel: 'άγνωστο',
    p6ExecCleanBtn: 'Εκτέλεση Καθαρού Σχεδίου (200)',
    p6TamperSigBtn: 'Αλλαγή 1 Bit: Υπογραφή Ed25519 (403)',
    p6TamperKemBtn: 'Αλλαγή 1 Bit: ML-KEM-768 (403)',
    p6TamperPayloadBtn: 'Αλλαγή 1 Bit: Φορτίο UKC (403)',
    p6NoPlanYet: 'Εκδώστε πιστοποιημένο σχέδιο για δοκιμή εκτέλεσης και παραποίησης 1-bit.',
    p6PlanId: 'Κωδικός Σχεδίου',
    p6VesselPort: 'Πλοίο / Λιμένας',
    p6SpeedHeading: 'Ταχύτητα / Πορεία',
    p6EffectiveUkc: 'Ενεργό UKC',
    p6PqSignature: 'Υπογραφή Ed25519 (64B)',
    p6MlKemCapsule: 'Κάψουλα ML-KEM-768 (1088B)',
    p6GateResultsTitle: 'Αρχείο Ελέγχου Πύλης Εκτέλεσης & Παραποίησης',
    p6Http200Label: 'HTTP 200 · ΕΓΚΕΚΡΙΜΕΝΟ',
    p6Http403Label: 'HTTP 403 · ΑΠΟΡΡΙΨΗ ΠΑΡΑΠΟΙΗΣΗΣ',
    p6SourcesTitle: 'Κατάλογος Επαληθευμένων Πηγών (22 Πηγές · deny.toml)',
    p6SourcesSubtitle: 'Ειλικρινής ταξινόμηση ωριμότητας μεταξύ παραγωγικών πακέτων, αρχιτεκτονικών αναφοράς και μελλοντικών φάσεων GPU.',
    p6FilterAll: 'Όλες',
    p6FilterProd: 'Παραγωγικές',
    p6FilterRef: 'Αναφοράς',
    p6FilterGpu: 'Μελλοντική GPU',
    p6ColSource: 'Πηγή',
    p6ColCategory: 'Κατηγορία',
    p6ColMaturity: 'Ωριμότητα',
    p6ColLicense: 'Άδεια / SPDX',
    p6ColRole: 'Ρόλος Ενσωμάτωσης CAELUS',
    p6MaturityProd: 'ΕΤΟΙΜΟ ΠΑΡΑΓΩΓΗΣ',
    p6MaturityRef: 'ΑΡΧΙΤΕΚΤΟΝΙΚΗ ΑΝΑΦΟΡΑΣ',
    p6MaturityGpu: 'ΜΕΛΛΟΝΤΙΚΗ ΦΑΣΗ GPU',
    yesLabel: 'ΝΑΙ',
    noLabel: 'ΟΧΙ',
    passLabel: 'ΕΠΑΛΗΘΕΥΜΕΝΟ',
    failLabel: 'ΑΠΟΚΛΕΙΣΜΕΝΟ',
    jumpToDispatchBtn: 'Κονσόλα Πρακτόρων & Φωνής ↑',
    homeStripEyebrow: 'ΠΥΡΗΝΑΣ CAELUS · ΜΗΧΑΝΗ ΜΑΘΗΣΗΣ (ΠΕΙΡΑΜΑΤΙΚΗ)',
    homeStripTitle: 'Τρέχει στην τοπική μηχανή. Όταν συνδεθεί, δείχνει τον παλμό λειτουργίας και αν η κλειδαριά ασφαλείας είναι άθικτη.',
    homeStripOpenBtn: 'Άνοιγμα Living Mind v7 →',
  },
  fr: {
    eyebrow: 'NOYAU CAELUS v7 · OBSERVATOIRE DE L’ESPRIT AUTONOME',
    title: 'Perception Continue, Calibration Continue & Autonomie Formellement Certifiée',
    subtitle:
      'Diffuse l’état cognitif en direct depuis caelus_daemon (:8787). Zéro courbe synthétique — chaque hypothèse, mise à jour RMSE, trajectoire HJI, verdict Wasmtime et sceau Ed25519 + ML-KEM-768 est vérifié en direct.',
    refreshBtn: 'Actualiser l’état direct',
    refreshingBtn: 'Synchronisation...',
    sseConnected: 'SSE DIRECT',
    sseConnecting: 'SSE CONNEXION',
    sseOffline: 'DAEMON HORS LIGNE',
    offlineBannerTitle: 'Daemon Cognitif Local Inaccessible (127.0.0.1:8787)',
    offlineBannerBody:
      'Noyau CAELUS v7 n’affiche jamais de courbes synthétiques ou de preuves fictives. Démarrez caelus_daemon sur le port 8787 puis reconnectez-vous.',
    reconnectBtn: 'Réessayer la connexion',
    metricHeartbeat: 'BATTEMENTS AUTONOMES',
    metricFrames: 'TRAMES PERÇUES',
    metricIgnitions: 'IGNITIONS ESPACE GLOBAL',
    metricKernelLock: 'VERROU IMMUABLE SPARK+LEAN4',
    metricKernelIntact: 'VERROU OCTET INTACT',
    metricKernelUnverified: 'non vérifié',
    metricKernelEdgeNotice: 'Empreinte fixe — aucune preuve native SPARK/Lean4',
    metricOnnxSlot: 'SLOT MODÈLE MONDE ONNX',
    metricActiveSkill: 'STRATÉGIE VÉRIFIÉE ACTIVE',
    sseTickerLabel: 'BUS COGNITIF SSE EN DIRECT',
    sseAwaitingEvent: 'En attente d’événement SSE depuis /api/v1/core/v7/stream...',
    tabPerception: '01 · Perception & Hypothèses',
    tabLearning: '02 · Apprentissage Continu',
    tabShield: '03 · Bouclier HJI + CBF',
    tabFleet: '04 · Cascade Flotte CVaR-95',
    tabEvolution: '05 · Évolution Wasmtime',
    tabPlans: '06 · Plans Certifiés & Sources',
    p1Title: 'Espace Global Sans Prompt & Abduction Bayésienne',
    p1Desc:
      'Surveille les flux AIS/météo/sanctions sans commande utilisateur, forme un simplexe de 5 hypothèses (somme P = 1.0), déploie des agents spécialistes et scelle chaque épisode en Ed25519 + ML-KEM-768.',
    p1RunProbeBtn: 'Injecter Sonde Anomalie Détroit',
    p1RunningBtn: 'Perception & Déploiement...',
    p1Empty: 'Aucun épisode enregistré dans cette session. Lancez une sonde télémétrique en direct.',
    p1ZeroPromptBadge: 'DÉCLENCHÉ SANS COMMANDE UTILISATEUR',
    p1SalienceLabel: 'Saillance Normalisée',
    p1BaselineLabel: 'Ligne de Base Adaptative',
    p1IgnitedLabel: 'ESPACE GLOBAL ALLUMÉ',
    p1NotIgnitedLabel: 'SOUS LE SEUIL',
    p1SanctionHitLabel: 'CORRESPONDANCE OPENSANCTIONS',
    p1SanctionClearLabel: 'SANCTIONS CONFORMES',
    p1HypothesesHeading: 'Hypothèses Concurrentes Calibrées (Avant vs Après)',
    p1SimplexSumLabel: 'Somme Simplexe',
    p1PriorLabel: 'Avant',
    p1PosteriorLabel: 'Après',
    p1AgentsHeading: 'Déploiement Épistémique Autonome des Agents',
    p1InfoGainLabel: 'Gain Info',
    p1CritiqueHeading: 'Autocritique Dialectique Red/Blue Team',
    p1EntropyReductionLabel: 'Baisse Entropie',
    p1PqSealHeading: 'Sceau d’Audit Post-Quantique (Ed25519 + ML-KEM-768)',
    p2Title: 'Calibration continue en ligne (Joseph EW-RLS)',
    p2Desc:
      'Suit la dérive d’encrassement de coque et les délais de détroit par prédiction hors échantillon avant mise à jour, avec persistance atomique SQLite WAL.',
    p2RunBatchBtn: 'Flux 100 Observations Encrassement (IMO-9552070)',
    p2RunningBtn: 'Calibration en cours...',
    p2Empty: 'Aucun historique de calibration chargé. Lancez un lot d’observations séquentielles.',
    p2SqlitePersisted: 'PERSISTÉ SQLITE WAL',
    p2InitialRmse: 'RMSE 20 INITIAUX',
    p2RecentRmse: 'RMSE 20 RÉCENTS',
    p2RmseRatio: 'RATIO RÉCENT / INITIAL',
    p2HullDrag: 'MULT. TRAÎNÉE COQUE',
    p2TrackedVessels: 'Postérieurs de Calibration par Navire',
    p2ColVessel: 'Navire',
    p2ColCorridor: 'Corridor',
    p2ColObs: 'Observations',
    p2ColDrag: 'Traînée',
    p2ColInitRmse: 'RMSE Init',
    p2ColRecRmse: 'RMSE Réc',
    p2ColRatio: 'Ratio',
    p2ChartTitle: 'Convergence d’Erreur Carburant Hors Échantillon',
    p2ChartEmpty: 'Envoyez des observations pour tracer la convergence réelle.',
    p2ChartAxisStep: 'Étape d’Observation',
    p2ChartAxisErr: '|Erreur Carburant| (MT)',
    p2InspectVesselBtn: 'Inspecter',
    p3Title: 'Bouclier de Sécurité HJI + Clarabel CBF-SOCP',
    p3Desc:
      'Protège contre les cibles COLREG non conformes, les hauts-fonds bathymétriques et le squat dynamique de Barrass sous double noyau Ada SPARK 2014 + Lean 4.',
    p3NominalSpeedLabel: 'Vitesse Nominale (nd)',
    p3ShoalDepthLabel: 'Profondeur Haut-Fond (m)',
    p3PursuitLabel: 'Poursuite Cible Adversariale',
    p3RunShieldBtn: 'Vérifier Bouclier de Rencontre',
    p3RunningBtn: 'Résolution HJI + Clarabel SOCP...',
    p3Empty: 'Exécutez la vérification pour inspecter la trajectoire sécurisée et l’approbation double noyau.',
    p3UnshieldedDanger: 'COLLISION / ÉCHOUEMENT SANS BOUCLIER',
    p3ShieldModified: 'INTERVENTION BOUCLIER',
    p3Collisions: 'COLLISIONS',
    p3Groundings: 'ÉCHOUEMENTS',
    p3MinSep: 'SÉPARATION MIN',
    p3MinUkc: 'UKC EFFECTIF MIN',
    p3DualKernel: 'DOUBLE NOYAU FORMEL',
    p3SparkNative: 'Ada SPARK 2014 Natif',
    p3LeanVerified: 'Lean 4 KernelGate',
    p3SendPlanToGateBtn: 'Inspecter Plan Certifié en Porte Anti-Altération →',
    p3ChartTitle: 'Trajectoire Sécurisée Plan Tangent (Est NM / Nord NM)',
    p3ChartEmpty: 'Lancez la vérification pour afficher la trajectoire réelle.',
    p3LegendEgo: 'Trajectoire Sécurisée',
    p3LegendIntervene: 'Intervention CBF-SOCP',
    p3LegendShoal: 'Zone Haut-Fond',
    p3LegendTarget: 'Départ Cible Adversariale',
    p4Title: 'Modèle Causal & Cascade Contrefactuelle Flotte (CVaR-95)',
    p4Desc:
      'Évalue >= 1 000 simulations stochastiques sous fermeture de détroit, front de vent et congestion de quai pour minimiser le CVaR-95.',
    p4ClosureHoursLabel: 'Fermeture Détroit (h)',
    p4WindFrontLabel: 'Front Vent (nd)',
    p4BerthsLabel: 'Quais Disponibles',
    p4RolloutsLabel: 'Simulations Monte-Carlo',
    p4RunCascadeBtn: 'Évaluer Cascade 5 Navires',
    p4RunningBtn: 'Simulations en cours...',
    p4Empty: 'Lancez l’évaluation pour comparer JIT CVaR-95 Optimal et Pleine Vitesse Gloutonne.',
    p4SelectedPolicy: 'POLITIQUE SÉLECTIONNÉE',
    p4SelectedCvar: 'CVaR-95 SÉLECTIONNÉ',
    p4GreedyCvar: 'CVaR-95 GLOUTON',
    p4TailSaving: 'ÉCONOMIE RISQUE QUEUE',
    p4ElapsedMs: 'LATENCE SOLVEUR',
    p4Monotonicity: 'MONOTONIE HYDRODYNAMIQUE',
    p4ConstraintsOk: 'CONTRAINTES SÉCURITÉ',
    p4PolicyTableTitle: 'Toutes les Politiques Évaluées',
    p4ColPolicy: 'Politique',
    p4ColMeanCost: 'Coût Moyen',
    p4ColVar95: 'VaR-95',
    p4ColCvar95: 'CVaR-95',
    p4ColFuel: 'Carburant',
    p4ColQueue: 'Attente Quai',
    p4ColFeasible: 'Sécurité',
    p5Title: 'Évolution de Stratégies Wasmtime (Noyau Formel Immuable)',
    p5Desc:
      'Compile les stratégies candidates en WebAssembly 1.0 dans Wasmtime WASI 0.2 borné en carburant/mémoire avec veto 0 % tolérance Ada SPARK 2014 + Lean 4.',
    p5RunEvolveBtn: 'Comparer Candidat B Risqué vs Candidat A Vérifié',
    p5RunningBtn: 'Compilation WASM & Vérification...',
    p5KernelLockTitle: 'Verrou SHA-256 Octet du Noyau de Sécurité Immuable',
    p5ActiveIncumbent: 'STRATÉGIE TITULAIRE ACTIVE',
    p5PromotedCount: 'COMPÉTENCES PROMUES',
    p5RejectedCount: 'REJETÉES',
    p5VerdictsTitle: 'Verdicts d’Évolution Wasmtime en Direct',
    p5NoVerdictsYet: 'Exécutez le banc pour vérifier le veto strict du Candidat B et la promotion du Candidat A.',
    p5PromotedBadge: 'PROMU · SCELLÉ PQC',
    p5RejectedBadge: 'VETO · 0 % TOLÉRANCE RISQUE',
    p5RawProfit: 'Profit Brut Non Contraint',
    p5BlindUtility: 'Utilité Aveugle Ajustée',
    p5SafetyViolations: 'Violations Sécurité',
    p5SandboxEngine: 'Moteur Sandbox',
    p5WasmFuel: 'Carburant / Taille WASM',
    p5PromotedSkillsTitle: 'Registre Persistant des Compétences Promues',
    p6Title: 'Plans Certifiés Post-Quantiques, Porte 1-Bit & Catalogue de Sources',
    p6Desc:
      'Émet des plans scellés ML-KEM-768 + X25519 + Ed25519 et prouve le rejet HTTP 403 PLAN_CERTIFICATION_FAILED dès qu’un seul bit est altéré.',
    p6IssueBtn: 'Émettre Plan Certifié',
    p6IssuingBtn: 'Certification & Scellement...',
    p6VesselImoLabel: 'IMO Navire (7 chiffres)',
    p6PortUnlocodeLabel: 'Port UN/LOCODE (5 car.)',
    p6MissingIdentity: 'Saisissez un IMO à 7 chiffres et un code port UN/LOCODE à 5 caractères avant d’émettre un plan.',
    unknownLabel: 'inconnu',
    p6ExecCleanBtn: 'Exécuter Plan Intact (Attendu 200)',
    p6TamperSigBtn: 'Altérer 1 Bit : Sig Ed25519 (403)',
    p6TamperKemBtn: 'Altérer 1 Bit : ML-KEM-768 (403)',
    p6TamperPayloadBtn: 'Altérer 1 Bit : Charge UKC (403)',
    p6NoPlanYet: 'Émettez un plan certifié pour exécuter la vérification intacte et les tests d’altération 1-bit.',
    p6PlanId: 'ID du Plan',
    p6VesselPort: 'Navire / Port',
    p6SpeedHeading: 'Vitesse / Cap Commandé',
    p6EffectiveUkc: 'UKC Effectif',
    p6PqSignature: 'Signature Ed25519 (64o)',
    p6MlKemCapsule: 'Capsule ML-KEM-768 (1088o)',
    p6GateResultsTitle: 'Journal d’Audit Exécution & Altération 1-Bit',
    p6Http200Label: 'HTTP 200 · AUTORISÉ',
    p6Http403Label: 'HTTP 403 · ALTÉRATION REJETÉE',
    p6SourcesTitle: 'Catalogue de Sources Vérifiées (22 Sources · Conforme deny.toml)',
    p6SourcesSubtitle: 'Classification honnête distinguant les crates Rust en production des architectures de référence et phases GPU futures.',
    p6FilterAll: 'Toutes',
    p6FilterProd: 'Prêt Production',
    p6FilterRef: 'Architecture Réf.',
    p6FilterGpu: 'Phase GPU Future',
    p6ColSource: 'Source',
    p6ColCategory: 'Catégorie',
    p6ColMaturity: 'Maturité',
    p6ColLicense: 'Licence / SPDX',
    p6ColRole: 'Rôle d’Intégration CAELUS',
    p6MaturityProd: 'PRÊT PRODUCTION',
    p6MaturityRef: 'ARCHITECTURE RÉFÉRENCE',
    p6MaturityGpu: 'PHASE GPU FUTURE',
    yesLabel: 'OUI',
    noLabel: 'NON',
    passLabel: 'VÉRIFIÉ',
    failLabel: 'BLOQUÉ',
    jumpToDispatchBtn: 'Console Agents & Voix ↑',
    homeStripEyebrow: 'NOYAU CAELUS · MOTEUR D’APPRENTISSAGE (EXPÉRIMENTAL)',
    homeStripTitle: 'Fonctionne sur le moteur local. Une fois connecté, il affiche son signal d’activité et l’état de son verrou de sécurité.',
    homeStripOpenBtn: 'Ouvrir Living Mind v7 →',
  },
};
