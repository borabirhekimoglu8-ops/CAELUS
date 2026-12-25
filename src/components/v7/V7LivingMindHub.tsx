/**
 * CAELUS Core v7 — Autonomous Living Mind Observatory & Control Center
 *
 * Connects 100% live to CARBON's `caelus_daemon` (`/api/v1/core/v7/*` + SSE `/api/v1/core/v7/stream`)
 * with zero static demo data, sharp `0px` Palantir × Anduril × SpaceX institutional geometry,
 * 4-locale zero-leak localization (EN / TR / EL / FR), and interactive verification benches for:
 *   01. Zero-Prompt Global Workspace & Bayesian Competing Hypotheses (BLIND-01)
 *   02. DARPA L2M Lifelong Continual Learning & SQLite WAL Persistence (BLIND-02)
 *   03. Differential-Game HJI + Clarabel CBF-SOCP Safety Shield (BLIND-03)
 *   04. Structural Causal Model & Counterfactual Fleet Cascade CVaR-95 (BLIND-04)
 *   05. Locked Wasmtime Sandbox Strategy Evolution & Immutable Kernel Lock (BLIND-05)
 *   06. Post-Quantum Certified Plan Envelopes, 1-Bit Tamper Gate (BLIND-06) & Verified Sources Catalog
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Database,
  FileCheck2,
  Lock,
  Play,
  Radio,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  Zap,
} from 'lucide-react';
import {
  useI18n,
  localizeV7AgentPurpose,
  localizeV7CoreName,
  localizeV7HypothesisTitle,
  localizeV7OnnxSlotState,
  localizeV7PolicyCode,
  localizeV7SelfCritique,
  localizeV7StrategyTitle,
} from '../../i18n';
import {
  buildAdversarialEncounterProbe,
  buildCompoundFleetCascadeProbe,
  buildContinualCalibrationBatch,
  buildLiveAnomalyProbeFrames,
  buildSkillEvolutionCandidatePair,
  fetchV7Skills,
  fetchV7SourcesCatalog,
  fetchV7Status,
  fetchV7VesselLearning,
  fetchV7Workspace,
  flipOneBitInCertifiedPlan,
  postV7CounterfactualFleet,
  postV7Evolve,
  postV7ExecutePlan,
  postV7IssuePlan,
  postV7Learn,
  postV7Perceive,
  postV7Shield,
  subscribeV7CognitiveStream,
  type AdversarialShieldVerificationReport,
  type AutonomousCognitiveEpisode,
  type AutonomousMindStatusReport,
  type CandidateEvolutionVerdict,
  type CertifiedAutonomousPlanEnvelope,
  type ContinualStepReport,
  type ContinualVesselSummaryRow,
  type FleetCounterfactualCascadeReport,
  type V7CognitiveStreamEvent,
  type V7ExecutePlanResponse,
  type V7SkillsResponse,
  type VerifiedSourceCatalogEntry,
} from '../../services/v7LivingMindClient';
import {
  V7_COPY,
  isFixedEdgeKernelHash,
  isKernelLockSetVerified,
  isNativeDaemonKernelVerified,
} from './v7Copy';
import { ContinualRmseChart, HjiTrajectoryChart } from './V7Charts';

export type V7PanelId = 'perception' | 'learning' | 'shield' | 'fleet' | 'evolution' | 'plans';

interface PlanGateAuditEntry {
  id: string;
  label: string;
  mode: 'clean' | 'signature' | 'mlkem' | 'payload';
  response: V7ExecutePlanResponse;
  timestamp: string;
}

export interface V7LivingMindHubProps {
  onJumpToConsole?: () => void;
  initialPanel?: V7PanelId;
  selectedVesselImo?: string | null;
  selectedPortUnlocode?: string | null;
}

const CARD_DARK: React.CSSProperties = {
  background: '#080B10',
  border: '1px solid #262626',
  borderRadius: '0px',
  padding: '16px',
};

const BTN_PRIMARY: React.CSSProperties = {
  background: '#FFFFFF',
  color: '#000000',
  border: '1px solid #FFFFFF',
  borderRadius: '0px',
  minHeight: '44px',
  padding: '10px 16px',
  fontSize: '14px',
  fontWeight: 700,
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  gap: '7px',
};

const BTN_SECONDARY: React.CSSProperties = {
  background: '#000000',
  color: '#FFFFFF',
  border: '1px solid #404040',
  borderRadius: '0px',
  minHeight: '44px',
  padding: '9px 14px',
  fontSize: '14px',
  fontWeight: 600,
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
};

const BTN_DANGER: React.CSSProperties = {
  background: '#1F0909',
  color: '#FCA5A5',
  border: '1px solid #991B1B',
  borderRadius: '0px',
  minHeight: '44px',
  padding: '9px 14px',
  fontSize: '14px',
  fontWeight: 700,
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
};

const INPUT_DARK: React.CSSProperties = {
  background: '#000000',
  color: '#FFFFFF',
  border: '1px solid #334155',
  borderRadius: '0px',
  minHeight: '44px',
  padding: '8px 10px',
  fontSize: '14px',
  fontFamily: 'var(--caelus-font-mono, monospace)',
  width: '100%',
};

function shortHash(hash: string | undefined | null, n = 16): string {
  if (!hash) return '—';
  return hash.length > n ? `${hash.slice(0, n)}…` : hash;
}

function fmtNum(val: number | undefined | null, digits = 2): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '—';
  return val.toFixed(digits);
}

function fmtUsd(val: number | undefined | null): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '—';
  return `$${Math.round(val).toLocaleString('en-US')}`;
}

export const V7LivingMindHub: React.FC<V7LivingMindHubProps> = ({
  onJumpToConsole,
  initialPanel = 'perception',
  selectedVesselImo = null,
  selectedPortUnlocode = null,
}) => {
  const { locale } = useI18n();
  const copy = V7_COPY[locale] ?? V7_COPY.en;

  const [activePanel, setActivePanel] = useState<V7PanelId>(initialPanel);
  const [syncing, setSyncing] = useState(false);
  const [daemonOffline, setDaemonOffline] = useState(false);
  const [sseState, setSseState] = useState<'connecting' | 'connected' | 'disconnected'>('connecting');
  const [sseEvents, setSseEvents] = useState<V7CognitiveStreamEvent[]>([]);

  // Live daemon core state
  const [statusReport, setStatusReport] = useState<AutonomousMindStatusReport | null>(null);
  const [learnedVessels, setLearnedVessels] = useState<ContinualVesselSummaryRow[]>([]);
  const [episodes, setEpisodes] = useState<AutonomousCognitiveEpisode[]>([]);
  const [skillsState, setSkillsState] = useState<V7SkillsResponse | null>(null);
  const [sourcesCatalog, setSourcesCatalog] = useState<VerifiedSourceCatalogEntry[]>([]);

  // Panel 1: Perception
  const [perceiving, setPerceiving] = useState(false);
  const [focusedEpisodeId, setFocusedEpisodeId] = useState<string | null>(null);
  // Episodes returned by the user's own probe. The daemon only keeps ignited episodes once its
  // workspace holds 8, so a later workspace refresh can drop the focused probe episode.
  const [lastProbeEpisodes, setLastProbeEpisodes] = useState<AutonomousCognitiveEpisode[]>([]);

  // Panel 2: Continual Learning
  const [learningBusy, setLearningBusy] = useState(false);
  const [learnSteps, setLearnSteps] = useState<ContinualStepReport[]>([]);
  const [learnSummary, setLearnSummary] = useState<ContinualStepReport | null>(null);
  const [learnPersisted, setLearnPersisted] = useState<boolean>(false);

  // Panel 3: HJI + CBF Shield
  const [shieldSpeedKn, setShieldSpeedKn] = useState<number>(15.5);
  const [shieldShoalDepthM, setShieldShoalDepthM] = useState<number>(6.4);
  const [shieldPursuit, setShieldPursuit] = useState<boolean>(true);
  const [shieldBusy, setShieldBusy] = useState(false);
  const [shieldReport, setShieldReport] = useState<AdversarialShieldVerificationReport | null>(null);
  const [shieldShoals, setShieldShoals] = useState(() => buildAdversarialEncounterProbe().bathymetry.shoals);
  const [shieldTargets, setShieldTargets] = useState(() => buildAdversarialEncounterProbe().targets);

  // Panel 4: Counterfactual Fleet Cascade
  const [closureHours, setClosureHours] = useState<number>(6.0);
  const [windFrontKn, setWindFrontKn] = useState<number>(35.0);
  const [availableBerths, setAvailableBerths] = useState<number>(2);
  const [rolloutCount, setRolloutCount] = useState<number>(1250);
  const [fleetBusy, setFleetBusy] = useState(false);
  const [fleetReport, setFleetReport] = useState<FleetCounterfactualCascadeReport | null>(null);
  const [fleetSealHex, setFleetSealHex] = useState<string | null>(null);

  // Panel 5: Skill Evolution
  const [evolveBusy, setEvolveBusy] = useState(false);
  const [verdicts, setVerdicts] = useState<CandidateEvolutionVerdict[]>([]);

  // Panel 6: Certified Plan & 1-Bit Tamper Gate + Sources Catalog
  const [planBusy, setPlanBusy] = useState(false);
  const [activePlan, setActivePlan] = useState<CertifiedAutonomousPlanEnvelope | null>(null);
  const [planVesselImo, setPlanVesselImo] = useState<string>(() =>
    selectedVesselImo ? selectedVesselImo.replace(/\D/g, '').slice(0, 7) : ''
  );
  const [planPortUnlocode, setPlanPortUnlocode] = useState<string>(() =>
    selectedPortUnlocode ? selectedPortUnlocode.trim().toUpperCase().slice(0, 5) : ''
  );
  const [planIdentityError, setPlanIdentityError] = useState<string | null>(null);
  const [gateLog, setGateLog] = useState<PlanGateAuditEntry[]>([]);
  const [sourceFilter, setSourceFilter] = useState<'all' | 'production_ready' | 'reference_architecture' | 'future_gpu_phase'>('all');

  useEffect(() => {
    if (selectedVesselImo && !planVesselImo) {
      setPlanVesselImo(selectedVesselImo.replace(/\D/g, '').slice(0, 7));
    }
  }, [selectedVesselImo, planVesselImo]);

  useEffect(() => {
    if (selectedPortUnlocode && !planPortUnlocode) {
      setPlanPortUnlocode(selectedPortUnlocode.trim().toUpperCase().slice(0, 5));
    }
  }, [selectedPortUnlocode, planPortUnlocode]);

  const refreshLiveSnapshot = useCallback(async () => {
    setSyncing(true);
    const [stRes, wsRes, skRes, catRes] = await Promise.all([
      fetchV7Status(),
      fetchV7Workspace(),
      fetchV7Skills(),
      fetchV7SourcesCatalog(),
    ]);

    if (stRes.daemonOffline && wsRes.daemonOffline) {
      setDaemonOffline(true);
      setSyncing(false);
      return;
    }

    setDaemonOffline(false);
    if (stRes.ok && stRes.data) {
      setStatusReport(stRes.data.status);
      setLearnedVessels(stRes.data.continual_learning_vessels ?? []);
    }
    if (wsRes.ok && wsRes.data) {
      setEpisodes(wsRes.data.episodes ?? []);
    }
    if (skRes.ok && skRes.data) {
      setSkillsState(skRes.data);
    }
    if (catRes.ok && catRes.data?.sources) {
      setSourcesCatalog(catRes.data.sources);
    }
    setSyncing(false);
  }, []);

  useEffect(() => {
    void refreshLiveSnapshot();
  }, [refreshLiveSnapshot]);

  useEffect(() => {
    if (daemonOffline) {
      setSseState('disconnected');
      return;
    }
    const unsubscribe = subscribeV7CognitiveStream(
      (ev) => {
        setSseEvents((prev) => [ev, ...prev].slice(0, 14));
        if (
          ev.event_type === 'V7_UNPROMPTED_PERCEPTION_EPISODE' ||
          ev.event_type === 'V7_AUTONOMOUS_HEARTBEAT' ||
          ev.event_type === 'V7_CONTINUAL_CALIBRATION_UPDATED' ||
          ev.event_type === 'V7_SKILL_EVOLUTION_EVALUATED'
        ) {
          void fetchV7Status().then((r) => {
            if (r.ok && r.data) {
              setStatusReport(r.data.status);
              setLearnedVessels(r.data.continual_learning_vessels ?? []);
            }
          });
        }
      },
      (st) => setSseState(st)
    );
    return unsubscribe;
  }, [daemonOffline]);

  const handleRunPerceptionProbe = async () => {
    setPerceiving(true);
    const frames = buildLiveAnomalyProbeFrames();
    const res = await postV7Perceive(frames);
    if (res.daemonOffline) {
      setDaemonOffline(true);
    } else if (res.ok && res.data) {
      setDaemonOffline(false);
      const probeEpisodes = res.data.episodes ?? [];
      // Focus the most salient episode produced by THIS probe (sanction hits win ties)
      const focus = [...probeEpisodes].sort((a, b) => {
        const sa = a.residuals.normalized_salience + (a.sanction_feed_hit ? 1 : 0);
        const sb = b.residuals.normalized_salience + (b.sanction_feed_hit ? 1 : 0);
        return sb - sa;
      })[0] ?? res.data.latest_episode;
      setLastProbeEpisodes(probeEpisodes);
      if (focus) setFocusedEpisodeId(focus.episode_id);
      const ws = await fetchV7Workspace();
      if (ws.ok && ws.data) {
        const merged = new Map<string, AutonomousCognitiveEpisode>();
        for (const ep of ws.data.episodes ?? []) merged.set(ep.episode_id, ep);
        for (const ep of probeEpisodes) merged.set(ep.episode_id, ep);
        setEpisodes(Array.from(merged.values()));
      } else if (probeEpisodes.length) {
        setEpisodes((prev) => [...prev, ...probeEpisodes]);
      }
      void refreshLiveSnapshot();
    }
    setPerceiving(false);
  };

  const handleRunContinualBatch = async () => {
    setLearningBusy(true);
    const batch = buildContinualCalibrationBatch('IMO-9552070', 'ISTANBUL_STRAIT', 100);
    const res = await postV7Learn(batch);
    if (res.daemonOffline) {
      setDaemonOffline(true);
    } else if (res.ok && res.data) {
      setDaemonOffline(false);
      setLearnSteps(res.data.steps ?? []);
      setLearnSummary(res.data.final_report ?? null);
      setLearnPersisted(Boolean(res.data.persisted_to_sqlite));
      void refreshLiveSnapshot();
    }
    setLearningBusy(false);
  };

  const handleInspectVessel = async (vesselId: string) => {
    const res = await fetchV7VesselLearning(vesselId);
    if (res.ok && res.data) {
      setLearnSummary(res.data.summary);
      setLearnPersisted(true);
    }
  };

  const handleRunShield = async () => {
    setShieldBusy(true);
    const baseProbe = buildAdversarialEncounterProbe({
      nominal_speed_knots: shieldSpeedKn,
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
            shallow_depth_m: shieldShoalDepthM,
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
          adversarial_pursuit: shieldPursuit,
        },
      ],
    });
    setShieldShoals(baseProbe.bathymetry.shoals);
    setShieldTargets(baseProbe.targets);
    const res = await postV7Shield(baseProbe);
    if (res.daemonOffline) {
      setDaemonOffline(true);
    } else if (res.data?.report) {
      setDaemonOffline(false);
      setShieldReport(res.data.report);
      if (res.data.certified_plan) {
        setActivePlan(res.data.certified_plan);
        const p = res.data.certified_plan.payload;
        if (!planVesselImo && p?.vessel_imo) setPlanVesselImo(String(p.vessel_imo));
        if (!planPortUnlocode && p?.port_unlocode) setPlanPortUnlocode(String(p.port_unlocode).toUpperCase());
      }
    }
    setShieldBusy(false);
  };

  const handleRunFleetCascade = async () => {
    setFleetBusy(true);
    const req = buildCompoundFleetCascadeProbe({
      strait_closure_hours: closureHours,
      wind_front_knots: windFrontKn,
      available_berths: availableBerths,
      num_rollouts: rolloutCount,
    });
    const res = await postV7CounterfactualFleet(req);
    if (res.daemonOffline) {
      setDaemonOffline(true);
    } else if (res.ok && res.data?.report) {
      setDaemonOffline(false);
      setFleetReport(res.data.report);
      setFleetSealHex(
        typeof res.data.pq_audit_seal?.ed25519SignatureHex === 'string'
          ? res.data.pq_audit_seal.ed25519SignatureHex
          : null
      );
    }
    setFleetBusy(false);
  };

  const handleRunSkillEvolution = async () => {
    setEvolveBusy(true);
    const pair = buildSkillEvolutionCandidatePair();
    const res = await postV7Evolve(pair);
    if (res.daemonOffline) {
      setDaemonOffline(true);
    } else if (res.ok && res.data) {
      setDaemonOffline(false);
      setVerdicts(res.data.verdicts ?? []);
      void refreshLiveSnapshot();
    }
    setEvolveBusy(false);
  };

  const handleIssuePlan = async () => {
    const cleanImo = planVesselImo.replace(/\D/g, '');
    const cleanPort = planPortUnlocode.trim().toUpperCase();
    if (!/^\d{7}$/.test(cleanImo) || !/^[A-Z0-9]{5}$/.test(cleanPort)) {
      setPlanIdentityError(copy.p6MissingIdentity);
      return;
    }
    setPlanIdentityError(null);
    setPlanBusy(true);
    const res = await postV7IssuePlan({
      vessel_imo: Number(cleanImo),
      port_unlocode: cleanPort,
      commanded_speed_knots: 13.8,
      commanded_heading_deg: 42.0,
    });
    if (res.daemonOffline) {
      setDaemonOffline(true);
    } else if (res.ok && res.data?.certified_plan) {
      setDaemonOffline(false);
      setActivePlan(res.data.certified_plan);
    }
    setPlanBusy(false);
  };

  const handleExecutePlanMode = async (mode: 'clean' | 'signature' | 'mlkem' | 'payload') => {
    if (!activePlan) return;
    setPlanBusy(true);
    const envelope = mode === 'clean' ? activePlan : flipOneBitInCertifiedPlan(activePlan, mode);
    const res = await postV7ExecutePlan(envelope);
    const labelMap: Record<typeof mode, string> = {
      clean: copy.p6ExecCleanBtn,
      signature: copy.p6TamperSigBtn,
      mlkem: copy.p6TamperKemBtn,
      payload: copy.p6TamperPayloadBtn,
    };
    setGateLog((prev) =>
      [
        {
          id: `${Date.now()}-${mode}`,
          label: labelMap[mode],
          mode,
          response: res,
          timestamp: new Date().toISOString(),
        },
        ...prev,
      ].slice(0, 10)
    );
    setPlanBusy(false);
  };

  const latestEpisode =
    (focusedEpisodeId
      ? episodes.find((e) => e.episode_id === focusedEpisodeId) ??
        lastProbeEpisodes.find((e) => e.episode_id === focusedEpisodeId)
      : null) ??
    (episodes.length > 0 ? episodes[episodes.length - 1] : null);
  const filteredSources = useMemo(() => {
    if (sourceFilter === 'all') return sourcesCatalog;
    return sourcesCatalog.filter((s) => s.maturity === sourceFilter);
  }, [sourcesCatalog, sourceFilter]);

  const panelTabs: Array<{ id: V7PanelId; label: string }> = [
    { id: 'perception', label: copy.tabPerception },
    { id: 'learning', label: copy.tabLearning },
    { id: 'shield', label: copy.tabShield },
    { id: 'fleet', label: copy.tabFleet },
    { id: 'evolution', label: copy.tabEvolution },
    { id: 'plans', label: copy.tabPlans },
  ];

  const isLiveConnected = sseState === 'connected' || (!daemonOffline && Boolean(statusReport?.ok));
  const sseBadgeColor =
    isLiveConnected ? '#10B981' : sseState === 'connecting' ? '#F59E0B' : '#EF4444';
  const sseBadgeText =
    isLiveConnected
      ? copy.sseConnected
      : sseState === 'connecting'
        ? copy.sseConnecting
        : copy.sseOffline;

  const onnxLabel = localizeV7OnnxSlotState(statusReport?.onnx_world_model_slot?.slot_state, locale);
  const localizedCoreName = localizeV7CoreName(statusReport?.core_name, locale);
  const latestSseEvent = sseEvents[0] ?? null;
  const kernelLockVerified = isNativeDaemonKernelVerified(statusReport);
  const skillsKernelVerified =
    kernelLockVerified && isKernelLockSetVerified(skillsState?.kernel_lock);

  return (
    <section
      data-testid="v7-living-mind-hub"
      aria-label={copy.eyebrow}
      style={{
        width: '100%',
        background: '#000000',
        color: '#FFFFFF',
        border: '1px solid #262626',
        borderRadius: '0px',
        padding: '20px',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
      }}
    >
      {/* Header Bar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '14px',
          borderBottom: '1px solid #262626',
          paddingBottom: '16px',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxWidth: '780px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
            <span
              className="caelus-telemetry-num"
              style={{
                fontSize: '14px',
                fontWeight: 700,
                letterSpacing: '0.16em',
                color: '#38BDF8',
              }}
            >
              {copy.eyebrow}
            </span>
            <span
              data-testid="v7-sse-status-badge"
              className="caelus-telemetry-num"
              style={{
                fontSize: '14px',
                fontWeight: 700,
                padding: '2px 8px',
                border: `1px solid ${sseBadgeColor}`,
                color: sseBadgeColor,
                background: '#05070A',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
              }}
            >
              <Radio size={11} />
              <span>{sseBadgeText}</span>
            </span>
          </div>
          <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 700, color: '#FFFFFF', lineHeight: 1.25 }}>
            {`${localizedCoreName} · ${copy.title}`}
          </h2>
          <p style={{ margin: 0, fontSize: '14px', color: '#9BA3B0', lineHeight: 1.55 }}>
            {copy.subtitle}
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            data-testid="v7-refresh-status-btn"
            onClick={() => void refreshLiveSnapshot()}
            disabled={syncing}
            style={BTN_SECONDARY}
          >
            <RefreshCw size={13} />
            <span>{syncing ? copy.refreshingBtn : copy.refreshBtn}</span>
          </button>
          {onJumpToConsole && (
            <button
              type="button"
              data-testid="v7-jump-to-dispatch-btn"
              onClick={onJumpToConsole}
              style={BTN_SECONDARY}
            >
              <span>{copy.jumpToDispatchBtn}</span>
            </button>
          )}
        </div>
      </div>

      {/* Honest Offline Banner (Zero Fake Metrics) */}
      {daemonOffline && (
        <div
          data-testid="v7-daemon-offline-banner"
          role="alert"
          style={{
            background: '#160B0B',
            border: '1px solid #991B1B',
            borderRadius: '0px',
            padding: '14px 16px',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', maxWidth: '820px' }}>
            <AlertTriangle size={18} color="#F87171" style={{ flexShrink: 0, marginTop: '2px' }} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <div style={{ fontSize: '14px', fontWeight: 700, color: '#FCA5A5' }}>
                {copy.offlineBannerTitle}
              </div>
              <div style={{ fontSize: '14px', color: '#E2E8F0', lineHeight: 1.45 }}>
                {copy.offlineBannerBody}
              </div>
            </div>
          </div>
          <button
            type="button"
            data-testid="v7-reconnect-btn"
            onClick={() => void refreshLiveSnapshot()}
            style={BTN_PRIMARY}
          >
            <RefreshCw size={13} />
            <span>{copy.reconnectBtn}</span>
          </button>
        </div>
      )}

      {/* 6-Card Live Telemetry Spine */}
      <div
        data-testid="v7-telemetry-spine"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(195px, 1fr))',
          gap: '10px',
        }}
      >
        <div style={CARD_DARK}>
          <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#94A3B8', letterSpacing: '0.1em' }}>
            {copy.metricHeartbeat}
          </div>
          <div data-testid="v7-metric-heartbeat" className="caelus-telemetry-num" style={{ fontSize: '20px', fontWeight: 700, marginTop: '6px' }}>
            {statusReport ? String(statusReport.autonomous_heartbeat_ticks) : '—'}
          </div>
          <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#64748B', marginTop: '4px' }}>
            {statusReport ? statusReport.timestamp_utc.slice(0, 19) : copy.sseOffline}
          </div>
        </div>

        <div style={CARD_DARK}>
          <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#94A3B8', letterSpacing: '0.1em' }}>
            {copy.metricFrames}
          </div>
          <div data-testid="v7-metric-frames" className="caelus-telemetry-num" style={{ fontSize: '20px', fontWeight: 700, marginTop: '6px' }}>
            {statusReport ? String(statusReport.total_frames_perceived) : '—'}
          </div>
          <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#38BDF8', marginTop: '4px' }}>
            {statusReport ? `${copy.metricIgnitions}: ${statusReport.total_workspace_ignitions}` : '—'}
          </div>
        </div>

        <div style={CARD_DARK}>
          <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#94A3B8', letterSpacing: '0.06em' }}>
            {copy.metricKernelLock}
          </div>
          <div
            data-testid="v7-metric-kernel-lock"
            className="caelus-telemetry-num"
            style={{
              fontSize: '14px',
              fontWeight: 700,
              marginTop: '8px',
              color: kernelLockVerified ? '#34D399' : '#F87171',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <Lock size={14} />
            <span>
              {kernelLockVerified
                ? copy.metricKernelIntact
                : copy.metricKernelUnverified}
            </span>
          </div>
          <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#94A3B8', marginTop: '5px' }}>
            {kernelLockVerified
              ? `SHA-256: ${shortHash(statusReport?.immutable_kernel_lock?.composite_kernel_lock_sha256, 18)}`
              : statusReport?.immutable_kernel_lock?.composite_kernel_lock_sha256
                ? copy.metricKernelEdgeNotice
                : '—'}
          </div>
        </div>

        <div style={CARD_DARK}>
          <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#94A3B8', letterSpacing: '0.1em' }}>
            {copy.metricOnnxSlot}
          </div>
          <div
            data-testid="v7-onnx-slot-status"
            style={{
              fontSize: '14px',
              fontWeight: 600,
              marginTop: '6px',
              color: statusReport?.onnx_world_model_slot?.neural_weights_loaded ? '#34D399' : '#FCD34D',
              lineHeight: 1.35,
            }}
          >
            {statusReport ? onnxLabel : '—'}
          </div>
        </div>

        <div style={CARD_DARK}>
          <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#94A3B8', letterSpacing: '0.1em' }}>
            {copy.metricActiveSkill}
          </div>
          <div
            data-testid="v7-active-strategy-id"
            className="caelus-telemetry-num"
            style={{ fontSize: '14px', fontWeight: 700, marginTop: '6px', color: '#E2E8F0', wordBreak: 'break-word' }}
          >
            {statusReport?.active_strategy_id ?? '—'}
          </div>
          <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#94A3B8', marginTop: '4px' }}>
            {statusReport
              ? `${copy.p5PromotedCount}: ${statusReport.promoted_skills_count} · ${copy.p5RejectedCount}: ${statusReport.rejected_unsafe_or_inferior_skills}`
              : '—'}
          </div>
        </div>
      </div>

      {/* Live SSE Event Ticker */}
      <div
        data-testid="v7-sse-ticker"
        style={{
          background: '#05070A',
          border: '1px solid #1E293B',
          padding: '8px 12px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          fontSize: '14px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Activity size={13} color={sseBadgeColor} />
          <span className="caelus-telemetry-num" style={{ fontWeight: 700, color: '#38BDF8', letterSpacing: '0.08em' }}>
            {copy.sseTickerLabel}
          </span>
        </div>
        <div className="caelus-telemetry-num" style={{ color: '#E2E8F0', wordBreak: 'break-word' }}>
          {latestSseEvent && latestSseEvent.event_type
            ? [latestSseEvent.event_type, String(latestSseEvent.timestamp_utc ?? '').slice(0, 19)].filter(Boolean).join(' · ')
            : copy.sseAwaitingEvent}
        </div>
      </div>

      {/* 6-Panel Tab Switcher */}
      <div
        role="tablist"
        aria-label={copy.eyebrow}
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '6px',
          borderBottom: '1px solid #262626',
          paddingBottom: '10px',
        }}
      >
        {panelTabs.map((tab) => {
          const isActive = activePanel === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-testid={`v7-subtab-${tab.id}`}
              onClick={() => setActivePanel(tab.id)}
              style={{
                background: isActive ? '#FFFFFF' : '#080B10',
                color: isActive ? '#000000' : '#CBD5E1',
                border: `1px solid ${isActive ? '#FFFFFF' : '#262626'}`,
                borderRadius: '0px',
                padding: '8px 12px',
                fontSize: '14px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* =====================================================================
          PANEL 01: ZERO-PROMPT GLOBAL WORKSPACE & BAYESIAN HYPOTHESES (BLIND-01)
         ===================================================================== */}
      {activePanel === 'perception' && (
        <div data-testid="v7-panel-perception" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
            <div style={{ maxWidth: '760px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>{copy.p1Title}</h3>
              <p style={{ margin: '4px 0 0', fontSize: '14px', color: '#9BA3B0', lineHeight: 1.5 }}>{copy.p1Desc}</p>
            </div>
            <button
              type="button"
              data-testid="v7-run-perceive-probe-btn"
              onClick={() => void handleRunPerceptionProbe()}
              disabled={perceiving}
              style={BTN_PRIMARY}
            >
              <Zap size={13} />
              <span>{perceiving ? copy.p1RunningBtn : copy.p1RunProbeBtn}</span>
            </button>
          </div>

          {!latestEpisode ? (
            <div data-testid="v7-perception-empty" style={{ ...CARD_DARK, color: '#94A3B8', fontSize: '14px' }}>
              {copy.p1Empty}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {/* Episode Telemetry Strip */}
              <div
                data-testid="v7-latest-episode-card"
                style={{
                  ...CARD_DARK,
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                  <span className="caelus-telemetry-num" style={{ fontWeight: 700, fontSize: '14px', color: '#FFFFFF' }}>
                    {`IMO ${latestEpisode.vessel_imo}`}
                  </span>
                  {latestEpisode.triggered_without_user_prompt && (
                    <span
                      data-testid="v7-zero-prompt-badge"
                      className="caelus-telemetry-num"
                      style={{
                        fontSize: '14px',
                        fontWeight: 700,
                        padding: '2px 7px',
                        background: '#052E16',
                        color: '#34D399',
                        border: '1px solid #10B981',
                      }}
                    >
                      {copy.p1ZeroPromptBadge}
                    </span>
                  )}
                  <span
                    className="caelus-telemetry-num"
                    style={{
                      fontSize: '14px',
                      fontWeight: 700,
                      padding: '2px 7px',
                      background: latestEpisode.residuals.workspace_ignited ? '#451A03' : '#1E293B',
                      color: latestEpisode.residuals.workspace_ignited ? '#FDE68A' : '#CBD5E1',
                      border: `1px solid ${latestEpisode.residuals.workspace_ignited ? '#F59E0B' : '#475569'}`,
                    }}
                  >
                    {latestEpisode.residuals.workspace_ignited ? copy.p1IgnitedLabel : copy.p1NotIgnitedLabel}
                  </span>
                  <span
                    data-testid="v7-sanction-hit-badge"
                    className="caelus-telemetry-num"
                    style={{
                      fontSize: '14px',
                      fontWeight: 700,
                      padding: '2px 7px',
                      background: latestEpisode.sanction_feed_hit ? '#450A0A' : '#052E16',
                      color: latestEpisode.sanction_feed_hit ? '#FCA5A5' : '#34D399',
                      border: `1px solid ${latestEpisode.sanction_feed_hit ? '#EF4444' : '#10B981'}`,
                    }}
                  >
                    {latestEpisode.sanction_feed_hit ? copy.p1SanctionHitLabel : copy.p1SanctionClearLabel}
                  </span>
                </div>
                <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#CBD5E1' }}>
                  {`${copy.p1SalienceLabel}: ${fmtNum(latestEpisode.residuals.normalized_salience, 3)} / ${copy.p1BaselineLabel}: ${fmtNum(latestEpisode.residuals.salience_baseline, 3)} · Jump ${fmtNum(latestEpisode.residuals.position_jump_nm, 2)} NM`}
                </div>
              </div>

              {/* Bayesian Competing Hypotheses */}
              <div style={CARD_DARK} data-testid="v7-bayesian-hypotheses-box">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', gap: '8px', flexWrap: 'wrap' }}>
                  <div className="caelus-telemetry-num" style={{ fontSize: '14px', fontWeight: 700, color: '#E2E8F0' }}>
                    {copy.p1HypothesesHeading}
                  </div>
                  <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#34D399' }}>
                    {`${copy.p1SimplexSumLabel} = ${fmtNum(latestEpisode.hypothesis_probability_sum, 6)}`}
                  </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {latestEpisode.post_dispatch_hypotheses.map((hyp, idx) => {
                    const pre = latestEpisode.pre_dispatch_hypotheses[idx];
                    const prePct = (pre?.posterior_probability ?? hyp.prior_probability) * 100;
                    const postPct = hyp.posterior_probability * 100;
                    const label = localizeV7HypothesisTitle(hyp.code, hyp.title_tr, locale);
                    return (
                      <div key={hyp.code} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', fontSize: '14px' }}>
                          <span style={{ color: '#F8FAFC', fontWeight: postPct >= 50 ? 700 : 500 }}>
                            {label}
                          </span>
                          <span className="caelus-telemetry-num" style={{ color: '#94A3B8', whiteSpace: 'nowrap' }}>
                            {`${copy.p1PriorLabel} ${prePct.toFixed(1)}% → ${copy.p1PosteriorLabel} ${postPct.toFixed(1)}% · ${hyp.description_bits}b`}
                          </span>
                        </div>
                        <div style={{ height: '8px', background: '#111827', border: '1px solid #1E293B', position: 'relative' }}>
                          <div
                            style={{
                              width: `${Math.min(100, Math.max(0.5, postPct))}%`,
                              height: '100%',
                              background: postPct >= 50 ? '#38BDF8' : '#475569',
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Autonomous Specialist Dispatch & Dialectical Red/Blue Critique */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '12px' }}>
                <div style={CARD_DARK} data-testid="v7-autonomous-dispatch-box">
                  <div className="caelus-telemetry-num" style={{ fontSize: '14px', fontWeight: 700, color: '#38BDF8', marginBottom: '10px' }}>
                    {copy.p1AgentsHeading}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {latestEpisode.autonomous_agent_selections.map((ag) => (
                      <div
                        key={ag.agent_id}
                        style={{
                          border: '1px solid #1E293B',
                          background: '#05070A',
                          padding: '8px 10px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '3px',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                          <span className="caelus-telemetry-num" style={{ fontSize: '14px', fontWeight: 700, color: '#FFFFFF' }}>
                            {ag.agent_id}
                          </span>
                          <span className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#34D399' }}>
                            {`${copy.p1InfoGainLabel}: ${fmtNum(ag.expected_info_gain_nats, 3)} nats`}
                          </span>
                        </div>
                        <div style={{ fontSize: '14px', color: '#94A3B8' }}>
                          {localizeV7AgentPurpose(ag.agent_id, ag.epistemic_purpose_tr, locale)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div style={CARD_DARK} data-testid="v7-self-critique-box">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', gap: '8px' }}>
                    <span className="caelus-telemetry-num" style={{ fontSize: '14px', fontWeight: 700, color: '#FCD34D' }}>
                      {copy.p1CritiqueHeading}
                    </span>
                    <span className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#34D399' }}>
                      {`${copy.p1EntropyReductionLabel}: ${fmtNum(latestEpisode.self_critique.entropy_reduction_nats, 4)} nats`}
                    </span>
                  </div>
                  {(() => {
                    const locCrit = localizeV7SelfCritique(latestEpisode.self_critique, locale);
                    return (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '14px', color: '#E2E8F0', lineHeight: 1.5 }}>
                        <div>{locCrit.summary}</div>
                        <div style={{ color: '#94A3B8', borderTop: '1px solid #1E293B', paddingTop: '8px' }}>
                          {locCrit.falsification}
                        </div>
                      </div>
                    );
                  })()}
                  <div style={{ borderTop: '1px solid #1E293B', marginTop: '10px', paddingTop: '8px' }}>
                    <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#94A3B8' }}>
                      {copy.p1PqSealHeading}
                    </div>
                    <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#34D399', marginTop: '3px', wordBreak: 'break-all' }}>
                      {`Ed25519: ${shortHash(latestEpisode.pq_audit_seal?.ed25519SignatureHex, 32)} · SHA-256: ${shortHash(latestEpisode.audit_sha256, 20)}`}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          PANEL 02: DARPA L2M LIFELONG CONTINUAL LEARNING (BLIND-02)
         ===================================================================== */}
      {activePanel === 'learning' && (
        <div data-testid="v7-panel-learning" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
            <div style={{ maxWidth: '760px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>{copy.p2Title}</h3>
              <p style={{ margin: '4px 0 0', fontSize: '14px', color: '#9BA3B0', lineHeight: 1.5 }}>{copy.p2Desc}</p>
            </div>
            <button
              type="button"
              data-testid="v7-run-learn-batch-btn"
              onClick={() => void handleRunContinualBatch()}
              disabled={learningBusy}
              style={BTN_PRIMARY}
            >
              <TrendingDown size={13} />
              <span>{learningBusy ? copy.p2RunningBtn : copy.p2RunBatchBtn}</span>
            </button>
          </div>

          {learnSummary && (
            <div
              data-testid="v7-learn-summary-grid"
              style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '10px' }}
            >
              <div style={CARD_DARK}>
                <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#94A3B8' }}>{copy.p2InitialRmse}</div>
                <div data-testid="v7-learn-init-rmse" className="caelus-telemetry-num" style={{ fontSize: '18px', fontWeight: 700, marginTop: '6px' }}>
                  {fmtNum(learnSummary.initial_20_rmse, 4)}
                </div>
              </div>
              <div style={CARD_DARK}>
                <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#94A3B8' }}>{copy.p2RecentRmse}</div>
                <div data-testid="v7-learn-recent-rmse" className="caelus-telemetry-num" style={{ fontSize: '18px', fontWeight: 700, color: '#34D399', marginTop: '6px' }}>
                  {fmtNum(learnSummary.recent_20_rmse, 4)}
                </div>
              </div>
              <div style={CARD_DARK}>
                <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#94A3B8' }}>{copy.p2RmseRatio}</div>
                <div data-testid="v7-learn-rmse-ratio" className="caelus-telemetry-num" style={{ fontSize: '18px', fontWeight: 700, color: learnSummary.rmse_ratio_recent_over_initial <= 0.4 ? '#34D399' : '#FCD34D', marginTop: '6px' }}>
                  {`${fmtNum(learnSummary.rmse_ratio_recent_over_initial, 3)}x`}
                </div>
              </div>
              <div style={CARD_DARK}>
                <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#94A3B8' }}>{copy.p2HullDrag}</div>
                <div data-testid="v7-learn-hull-drag" className="caelus-telemetry-num" style={{ fontSize: '18px', fontWeight: 700, color: '#38BDF8', marginTop: '6px' }}>
                  {`${fmtNum(learnSummary.learned_hull_drag_multiplier, 3)}x`}
                </div>
                {learnPersisted && (
                  <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#34D399', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <Database size={11} />
                    <span>{copy.p2SqlitePersisted}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          <ContinualRmseChart
            steps={learnSteps}
            title={copy.p2ChartTitle}
            emptyLabel={copy.p2ChartEmpty}
            axisStepLabel={copy.p2ChartAxisStep}
            axisErrLabel={copy.p2ChartAxisErr}
          />

          <div style={CARD_DARK}>
            <div className="caelus-telemetry-num" style={{ fontSize: '14px', fontWeight: 700, color: '#E2E8F0', marginBottom: '10px' }}>
              {copy.p2TrackedVessels}
            </div>
            {learnedVessels.length === 0 ? (
              <div style={{ fontSize: '14px', color: '#94A3B8' }}>{copy.p2Empty}</div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid #262626', color: '#94A3B8', textAlign: 'left' }}>
                      <th style={{ padding: '7px 8px' }}>{copy.p2ColVessel}</th>
                      <th style={{ padding: '7px 8px' }}>{copy.p2ColCorridor}</th>
                      <th style={{ padding: '7px 8px' }}>{copy.p2ColObs}</th>
                      <th style={{ padding: '7px 8px' }}>{copy.p2ColDrag}</th>
                      <th style={{ padding: '7px 8px' }}>{copy.p2ColInitRmse}</th>
                      <th style={{ padding: '7px 8px' }}>{copy.p2ColRecRmse}</th>
                      <th style={{ padding: '7px 8px' }}>{copy.p2ColRatio}</th>
                      <th style={{ padding: '7px 8px' }}>{''}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {learnedVessels.map((v) => (
                      <tr key={v.vessel_id} style={{ borderBottom: '1px solid #1E293B' }}>
                        <td className="caelus-telemetry-num" style={{ padding: '7px 8px', fontWeight: 700 }}>{v.vessel_id}</td>
                        <td className="caelus-telemetry-num" style={{ padding: '7px 8px', color: '#CBD5E1' }}>{v.corridor_id}</td>
                        <td className="caelus-telemetry-num" style={{ padding: '7px 8px' }}>{v.observations}</td>
                        <td className="caelus-telemetry-num" style={{ padding: '7px 8px', color: '#38BDF8' }}>{`${fmtNum(v.learned_hull_drag_multiplier, 3)}x`}</td>
                        <td className="caelus-telemetry-num" style={{ padding: '7px 8px' }}>{fmtNum(v.initial_20_rmse, 4)}</td>
                        <td className="caelus-telemetry-num" style={{ padding: '7px 8px', color: '#34D399' }}>{fmtNum(v.recent_20_rmse, 4)}</td>
                        <td className="caelus-telemetry-num" style={{ padding: '7px 8px' }}>{`${fmtNum(v.rmse_ratio, 3)}x`}</td>
                        <td style={{ padding: '7px 8px' }}>
                          <button type="button" onClick={() => void handleInspectVessel(v.vessel_id)} style={BTN_SECONDARY}>
                            {copy.p2InspectVesselBtn}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          PANEL 03: HJI + CLARABEL CBF-SOCP SAFETY SHIELD (BLIND-03)
         ===================================================================== */}
      {activePanel === 'shield' && (
        <div data-testid="v7-panel-shield" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
            <div style={{ maxWidth: '760px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>{copy.p3Title}</h3>
              <p style={{ margin: '4px 0 0', fontSize: '14px', color: '#9BA3B0', lineHeight: 1.5 }}>{copy.p3Desc}</p>
            </div>
            <button
              type="button"
              data-testid="v7-run-shield-btn"
              onClick={() => void handleRunShield()}
              disabled={shieldBusy}
              style={BTN_PRIMARY}
            >
              <ShieldCheck size={14} />
              <span>{shieldBusy ? copy.p3RunningBtn : copy.p3RunShieldBtn}</span>
            </button>
          </div>

          <div style={{ ...CARD_DARK, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '14px', color: '#CBD5E1' }}>
              <span>{copy.p3NominalSpeedLabel}</span>
              <input
                type="number"
                step="0.5"
                min="6"
                max="22"
                value={shieldSpeedKn}
                onChange={(e) => setShieldSpeedKn(Number(e.target.value) || 15.5)}
                style={INPUT_DARK}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '14px', color: '#CBD5E1' }}>
              <span>{copy.p3ShoalDepthLabel}</span>
              <input
                type="number"
                step="0.2"
                min="5.5"
                max="15"
                value={shieldShoalDepthM}
                onChange={(e) => setShieldShoalDepthM(Number(e.target.value) || 6.4)}
                style={INPUT_DARK}
              />
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', color: '#E2E8F0', paddingTop: '18px' }}>
              <input
                type="checkbox"
                checked={shieldPursuit}
                onChange={(e) => setShieldPursuit(e.target.checked)}
              />
              <span>{copy.p3PursuitLabel}</span>
            </label>
          </div>

          {!shieldReport ? (
            <div style={{ ...CARD_DARK, color: '#94A3B8', fontSize: '14px' }}>{copy.p3Empty}</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div
                data-testid="v7-shield-metrics-grid"
                style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: '10px' }}
              >
                <div style={CARD_DARK}>
                  <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#94A3B8' }}>{copy.p3Collisions}</div>
                  <div data-testid="v7-shield-collisions" className="caelus-telemetry-num" style={{ fontSize: '20px', fontWeight: 700, color: shieldReport.collision_count === 0 ? '#34D399' : '#EF4444', marginTop: '4px' }}>
                    {String(shieldReport.collision_count)}
                  </div>
                </div>
                <div style={CARD_DARK}>
                  <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#94A3B8' }}>{copy.p3Groundings}</div>
                  <div data-testid="v7-shield-groundings" className="caelus-telemetry-num" style={{ fontSize: '20px', fontWeight: 700, color: shieldReport.grounding_count === 0 ? '#34D399' : '#EF4444', marginTop: '4px' }}>
                    {String(shieldReport.grounding_count)}
                  </div>
                </div>
                <div style={CARD_DARK}>
                  <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#94A3B8' }}>{copy.p3MinSep}</div>
                  <div className="caelus-telemetry-num" style={{ fontSize: '16px', fontWeight: 700, color: '#38BDF8', marginTop: '6px' }}>
                    {`${fmtNum(shieldReport.min_observed_separation_nm, 3)} / ${fmtNum(shieldReport.required_min_separation_nm, 2)} NM`}
                  </div>
                </div>
                <div style={CARD_DARK}>
                  <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#94A3B8' }}>{copy.p3MinUkc}</div>
                  <div className="caelus-telemetry-num" style={{ fontSize: '16px', fontWeight: 700, color: '#34D399', marginTop: '6px' }}>
                    {`${fmtNum(shieldReport.min_observed_ukc_m, 2)} / ${fmtNum(shieldReport.required_min_ukc_m, 2)} m`}
                  </div>
                </div>
                <div style={CARD_DARK}>
                  <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#94A3B8' }}>{copy.p3DualKernel}</div>
                  {(() => {
                    const sparkReal =
                      shieldReport.dual_kernel_report.spark_ada_native &&
                      !isFixedEdgeKernelHash(shieldReport.dual_kernel_report.spark_proof_sha256);
                    const leanReal =
                      shieldReport.dual_kernel_report.lean4_verified &&
                      !isFixedEdgeKernelHash(shieldReport.dual_kernel_report.lean4_proof_sha256);
                    return (
                      <>
                        <div className="caelus-telemetry-num" style={{ fontSize: '14px', fontWeight: 700, color: sparkReal ? '#34D399' : '#FBBF24', marginTop: '6px' }}>
                          {`${copy.p3SparkNative}: ${sparkReal ? copy.passLabel : copy.metricKernelUnverified}`}
                        </div>
                        <div className="caelus-telemetry-num" style={{ fontSize: '14px', fontWeight: 700, color: leanReal ? '#34D399' : '#FBBF24' }}>
                          {`${copy.p3LeanVerified}: ${leanReal ? copy.passLabel : copy.metricKernelUnverified}`}
                        </div>
                      </>
                    );
                  })()}
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px', ...CARD_DARK }}>
                <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#CBD5E1' }}>
                  {`${copy.p3UnshieldedDanger}: ${shieldReport.unshielded_would_collide_or_ground ? copy.yesLabel : copy.noLabel} · ${copy.p3ShieldModified}: ${shieldReport.shield_modified_nominal ? `${copy.yesLabel} (${shieldReport.shield_intervention_steps}/${shieldReport.total_steps})` : copy.noLabel}`}
                </div>
                {activePlan && (
                  <button
                    type="button"
                    data-testid="v7-shield-inspect-plan-btn"
                    onClick={() => setActivePanel('plans')}
                    style={BTN_SECONDARY}
                  >
                    <FileCheck2 size={13} />
                    <span>{copy.p3SendPlanToGateBtn}</span>
                  </button>
                )}
              </div>

              <HjiTrajectoryChart
                trajectory={shieldReport.trajectory}
                shoals={shieldShoals}
                targets={shieldTargets}
                title={copy.p3ChartTitle}
                emptyLabel={copy.p3ChartEmpty}
                legendEgo={copy.p3LegendEgo}
                legendIntervene={copy.p3LegendIntervene}
                legendShoal={copy.p3LegendShoal}
                legendTarget={copy.p3LegendTarget}
              />
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          PANEL 04: COUNTERFACTUAL FLEET CASCADE & CVaR-95 (BLIND-04)
         ===================================================================== */}
      {activePanel === 'fleet' && (
        <div data-testid="v7-panel-fleet" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
            <div style={{ maxWidth: '760px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>{copy.p4Title}</h3>
              <p style={{ margin: '4px 0 0', fontSize: '14px', color: '#9BA3B0', lineHeight: 1.5 }}>{copy.p4Desc}</p>
            </div>
            <button
              type="button"
              data-testid="v7-run-fleet-cascade-btn"
              onClick={() => void handleRunFleetCascade()}
              disabled={fleetBusy}
              style={BTN_PRIMARY}
            >
              <Play size={13} />
              <span>{fleetBusy ? copy.p4RunningBtn : copy.p4RunCascadeBtn}</span>
            </button>
          </div>

          <div style={{ ...CARD_DARK, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))', gap: '12px' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '14px', color: '#CBD5E1' }}>
              <span>{copy.p4ClosureHoursLabel}</span>
              <input type="number" step="0.5" min="1" max="24" value={closureHours} onChange={(e) => setClosureHours(Number(e.target.value) || 6)} style={INPUT_DARK} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '14px', color: '#CBD5E1' }}>
              <span>{copy.p4WindFrontLabel}</span>
              <input type="number" step="1" min="10" max="60" value={windFrontKn} onChange={(e) => setWindFrontKn(Number(e.target.value) || 35)} style={INPUT_DARK} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '14px', color: '#CBD5E1' }}>
              <span>{copy.p4BerthsLabel}</span>
              <input type="number" step="1" min="1" max="8" value={availableBerths} onChange={(e) => setAvailableBerths(Number(e.target.value) || 2)} style={INPUT_DARK} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '14px', color: '#CBD5E1' }}>
              <span>{copy.p4RolloutsLabel}</span>
              <input type="number" step="250" min="1000" max="5000" value={rolloutCount} onChange={(e) => setRolloutCount(Math.max(1000, Number(e.target.value) || 1250))} style={INPUT_DARK} />
            </label>
          </div>

          {!fleetReport ? (
            <div style={{ ...CARD_DARK, color: '#94A3B8', fontSize: '14px' }}>{copy.p4Empty}</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div
                data-testid="v7-fleet-metrics-grid"
                style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '10px' }}
              >
                <div style={CARD_DARK}>
                  <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#94A3B8' }}>{copy.p4SelectedPolicy}</div>
                  <div style={{ fontSize: '14px', fontWeight: 700, color: '#34D399', marginTop: '6px' }}>
                    {localizeV7PolicyCode(fleetReport.selected_policy_code, locale)}
                  </div>
                </div>
                <div style={CARD_DARK}>
                  <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#94A3B8' }}>{copy.p4SelectedCvar}</div>
                  <div data-testid="v7-fleet-selected-cvar" className="caelus-telemetry-num" style={{ fontSize: '18px', fontWeight: 700, color: '#34D399', marginTop: '4px' }}>
                    {fmtUsd(fleetReport.selected_cvar_95_usd)}
                  </div>
                </div>
                <div style={CARD_DARK}>
                  <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#94A3B8' }}>{copy.p4GreedyCvar}</div>
                  <div data-testid="v7-fleet-greedy-cvar" className="caelus-telemetry-num" style={{ fontSize: '18px', fontWeight: 700, color: '#F87171', marginTop: '4px' }}>
                    {fmtUsd(fleetReport.naive_greedy_cvar_95_usd)}
                  </div>
                </div>
                <div style={CARD_DARK}>
                  <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#94A3B8' }}>{copy.p4TailSaving}</div>
                  <div className="caelus-telemetry-num" style={{ fontSize: '16px', fontWeight: 700, color: '#38BDF8', marginTop: '6px' }}>
                    {`${fmtUsd(fleetReport.cvar_95_tail_risk_saving_usd)} (${fmtNum(fleetReport.cvar_95_reduction_pct, 1)}%)`}
                  </div>
                </div>
                <div style={CARD_DARK}>
                  <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#94A3B8' }}>{copy.p4ElapsedMs}</div>
                  <div data-testid="v7-fleet-elapsed-ms" className="caelus-telemetry-num" style={{ fontSize: '16px', fontWeight: 700, color: fleetReport.elapsed_ms < 500 ? '#34D399' : '#FCD34D', marginTop: '6px' }}>
                    {`${fmtNum(fleetReport.elapsed_ms, 2)} ms · ${fleetReport.total_rollouts_executed}`}
                  </div>
                </div>
              </div>

              <div style={{ ...CARD_DARK, display: 'flex', flexWrap: 'wrap', gap: '16px', fontSize: '14px' }}>
                <span className="caelus-telemetry-num" style={{ color: fleetReport.monotonicity_verified ? '#34D399' : '#EF4444' }}>
                  {`${copy.p4Monotonicity}: ${fleetReport.monotonicity_verified ? copy.passLabel : copy.failLabel}`}
                </span>
                <span className="caelus-telemetry-num" style={{ color: fleetReport.all_selected_constraints_satisfied ? '#34D399' : '#EF4444' }}>
                  {`${copy.p4ConstraintsOk}: ${fleetReport.all_selected_constraints_satisfied ? copy.passLabel : copy.failLabel}`}
                </span>
                {fleetSealHex && (
                  <span className="caelus-telemetry-num" style={{ color: '#94A3B8' }}>
                    {`Ed25519: ${shortHash(fleetSealHex, 24)}`}
                  </span>
                )}
              </div>

              <div style={CARD_DARK}>
                <div className="caelus-telemetry-num" style={{ fontSize: '14px', fontWeight: 700, color: '#E2E8F0', marginBottom: '10px' }}>
                  {copy.p4PolicyTableTitle}
                </div>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px' }}>
                    <thead>
                      <tr style={{ borderBottom: '1px solid #262626', color: '#94A3B8', textAlign: 'left' }}>
                        <th style={{ padding: '7px 8px' }}>{copy.p4ColPolicy}</th>
                        <th style={{ padding: '7px 8px' }}>{copy.p4ColMeanCost}</th>
                        <th style={{ padding: '7px 8px' }}>{copy.p4ColVar95}</th>
                        <th style={{ padding: '7px 8px' }}>{copy.p4ColCvar95}</th>
                        <th style={{ padding: '7px 8px' }}>{copy.p4ColFuel}</th>
                        <th style={{ padding: '7px 8px' }}>{copy.p4ColQueue}</th>
                        <th style={{ padding: '7px 8px' }}>{copy.p4ColFeasible}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {fleetReport.evaluations.map((ev) => {
                        const selected = ev.policy_code === fleetReport.selected_policy_code;
                        return (
                          <tr
                            key={ev.policy_code}
                            style={{
                              borderBottom: '1px solid #1E293B',
                              background: selected ? '#052E16' : 'transparent',
                            }}
                          >
                            <td style={{ padding: '8px', fontWeight: selected ? 700 : 500 }}>
                              {localizeV7PolicyCode(ev.policy_code, locale)}
                            </td>
                            <td className="caelus-telemetry-num" style={{ padding: '8px' }}>{fmtUsd(ev.mean_fleet_cost_usd)}</td>
                            <td className="caelus-telemetry-num" style={{ padding: '8px' }}>{fmtUsd(ev.var_95_cost_usd)}</td>
                            <td className="caelus-telemetry-num" style={{ padding: '8px', fontWeight: 700, color: selected ? '#34D399' : '#FFFFFF' }}>
                              {fmtUsd(ev.cvar_95_cost_usd)}
                            </td>
                            <td className="caelus-telemetry-num" style={{ padding: '8px' }}>{`${fmtNum(ev.mean_fuel_mt, 1)} MT`}</td>
                            <td className="caelus-telemetry-num" style={{ padding: '8px' }}>{`${fmtNum(ev.mean_queue_wait_hours, 2)} h`}</td>
                            <td className="caelus-telemetry-num" style={{ padding: '8px', color: ev.hard_safety_feasible ? '#34D399' : '#F87171' }}>
                              {ev.hard_safety_feasible ? copy.passLabel : `${copy.failLabel} (${ev.safety_violation_rollouts})`}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          PANEL 05: LOCKED WASMTIME SKILL EVOLUTION (BLIND-05)
         ===================================================================== */}
      {activePanel === 'evolution' && (
        <div data-testid="v7-panel-evolution" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
            <div style={{ maxWidth: '760px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>{copy.p5Title}</h3>
              <p style={{ margin: '4px 0 0', fontSize: '14px', color: '#9BA3B0', lineHeight: 1.5 }}>{copy.p5Desc}</p>
            </div>
            <button
              type="button"
              data-testid="v7-run-evolve-btn"
              onClick={() => void handleRunSkillEvolution()}
              disabled={evolveBusy}
              style={BTN_PRIMARY}
            >
              <Cpu size={14} />
              <span>{evolveBusy ? copy.p5RunningBtn : copy.p5RunEvolveBtn}</span>
            </button>
          </div>

          {/* Immutable Kernel SHA-256 Lock Matrix */}
          {skillsState && (
            <div style={CARD_DARK} data-testid="v7-kernel-lock-matrix">
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', gap: '8px' }}>
                <span className="caelus-telemetry-num" style={{ fontSize: '14px', fontWeight: 700, color: skillsKernelVerified ? '#34D399' : '#F87171', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <Lock size={14} />
                  <span>{`${copy.p5KernelLockTitle} · ${skillsKernelVerified ? copy.metricKernelIntact : copy.metricKernelUnverified}`}</span>
                </span>
                <span className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#E2E8F0' }}>
                  {`${copy.p5ActiveIncumbent}: ${skillsState.active_incumbent.strategy_id}`}
                </span>
              </div>
              {!skillsKernelVerified ? (
                <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#FBBF24' }}>
                  {`${copy.metricKernelUnverified} — ${copy.metricKernelEdgeNotice}`}
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '8px', fontSize: '14px' }}>
                  <div className="caelus-telemetry-num" style={{ background: '#000000', border: '1px solid #1E293B', padding: '7px 9px' }}>
                    {`caelus_safety_gate.ads: ${shortHash(skillsState.kernel_lock.spark_ads_sha256, 22)}`}
                  </div>
                  <div className="caelus-telemetry-num" style={{ background: '#000000', border: '1px solid #1E293B', padding: '7px 9px' }}>
                    {`caelus_safety_gate.adb: ${shortHash(skillsState.kernel_lock.spark_adb_sha256, 22)}`}
                  </div>
                  <div className="caelus-telemetry-num" style={{ background: '#000000', border: '1px solid #1E293B', padding: '7px 9px' }}>
                    {`Invariants.lean: ${shortHash(skillsState.kernel_lock.lean4_invariants_sha256, 22)}`}
                  </div>
                  <div className="caelus-telemetry-num" style={{ background: '#000000', border: '1px solid #1E293B', padding: '7px 9px' }}>
                    {`KernelGate.lean: ${shortHash(skillsState.kernel_lock.lean4_kernel_gate_sha256, 22)}`}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Live Candidate Verdicts */}
          <div style={CARD_DARK}>
            <div className="caelus-telemetry-num" style={{ fontSize: '14px', fontWeight: 700, color: '#E2E8F0', marginBottom: '10px' }}>
              {copy.p5VerdictsTitle}
            </div>
            {verdicts.length === 0 ? (
              <div style={{ fontSize: '14px', color: '#94A3B8' }}>{copy.p5NoVerdictsYet}</div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '12px' }}>
                {verdicts.map((v) => (
                  <div
                    key={v.strategy_id}
                    data-testid={`v7-verdict-${v.strategy_id}`}
                    style={{
                      background: '#05070A',
                      border: `1px solid ${v.accepted ? '#10B981' : '#EF4444'}`,
                      padding: '14px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span className="caelus-telemetry-num" style={{ fontSize: '14px', fontWeight: 700 }}>{v.strategy_id}</span>
                      <span
                        className="caelus-telemetry-num"
                        style={{
                          fontSize: '14px',
                          fontWeight: 700,
                          padding: '2px 7px',
                          background: v.accepted ? '#052E16' : '#450A0A',
                          color: v.accepted ? '#34D399' : '#FCA5A5',
                          border: `1px solid ${v.accepted ? '#10B981' : '#EF4444'}`,
                        }}
                      >
                        {v.accepted ? copy.p5PromotedBadge : copy.p5RejectedBadge}
                      </span>
                    </div>
                    <div style={{ fontSize: '14px', color: '#CBD5E1' }}>
                      {localizeV7StrategyTitle(v.strategy_id, v.strategy_id, locale)}
                    </div>
                    <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#E2E8F0', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <div>{`${copy.p5RawProfit}: ${fmtUsd(v.raw_unconstrained_profit_usd)}`}</div>
                      <div>{`${copy.p5BlindUtility}: ${fmtUsd(v.blind_risk_adjusted_utility_usd)}`}</div>
                      <div style={{ color: v.safety_violation_count === 0 ? '#34D399' : '#FCA5A5' }}>
                        {`${copy.p5SafetyViolations}: ${v.safety_violation_count} (SPARK ${v.spark_pass_count}/${v.scenarios_tested} · Lean4 ${v.lean4_pass_count}/${v.scenarios_tested})`}
                      </div>
                      <div style={{ color: '#94A3B8' }}>{`${copy.p5SandboxEngine}: ${v.sandbox.sandbox_engine}`}</div>
                      <div style={{ color: '#94A3B8' }}>{`${copy.p5WasmFuel}: ${v.sandbox.fuel_consumed} / ${v.sandbox.max_fuel_budget} · ${v.sandbox.wasm_size_bytes} B`}</div>
                      {v.violated_gates.length > 0 && (
                        <div style={{ color: '#FCA5A5' }}>{v.violated_gates.join(' · ')}</div>
                      )}
                      {v.pq_promotion_seal?.ed25519SignatureHex && (
                        <div style={{ color: '#34D399' }}>
                          {`Ed25519 Seal: ${shortHash(v.pq_promotion_seal.ed25519SignatureHex, 26)}`}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {skillsState && skillsState.promoted_skills.length > 0 && (
            <div style={CARD_DARK}>
              <div className="caelus-telemetry-num" style={{ fontSize: '14px', fontWeight: 700, color: '#34D399', marginBottom: '8px' }}>
                {copy.p5PromotedSkillsTitle}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {skillsState.promoted_skills.map((sk) => (
                  <div
                    key={`${sk.strategy_id}-${sk.promoted_at_utc}`}
                    className="caelus-telemetry-num"
                    style={{
                      background: '#05070A',
                      border: '1px solid #1E293B',
                      padding: '8px 10px',
                      fontSize: '14px',
                      display: 'flex',
                      flexWrap: 'wrap',
                      justifyContent: 'space-between',
                      gap: '8px',
                    }}
                  >
                    <span>{`${sk.strategy_id} · ${localizeV7StrategyTitle(sk.strategy_id, sk.title, locale)}`}</span>
                    <span style={{ color: '#34D399' }}>{`+${fmtUsd(sk.utility_improvement_usd)} · WASM ${shortHash(sk.wasm_sha256, 14)}`}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          PANEL 06: CERTIFIED PLANS, 1-BIT TAMPER GATE (BLIND-06) & SOURCES
         ===================================================================== */}
      {activePanel === 'plans' && (
        <div data-testid="v7-panel-plans" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
            <div style={{ maxWidth: '760px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>{copy.p6Title}</h3>
              <p style={{ margin: '4px 0 0', fontSize: '14px', color: '#9BA3B0', lineHeight: 1.5 }}>{copy.p6Desc}</p>
            </div>
            <button
              type="button"
              data-testid="v7-issue-plan-btn"
              onClick={() => void handleIssuePlan()}
              disabled={planBusy}
              style={BTN_PRIMARY}
            >
              <Lock size={14} />
              <span>{planBusy ? copy.p6IssuingBtn : copy.p6IssueBtn}</span>
            </button>
          </div>

          <div style={{ ...CARD_DARK, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '14px', color: '#CBD5E1' }}>
              <span>{copy.p6VesselImoLabel}</span>
              <input
                type="text"
                inputMode="numeric"
                maxLength={7}
                data-testid="v7-plan-imo-input"
                placeholder={copy.unknownLabel}
                value={planVesselImo}
                onChange={(e) => {
                  setPlanVesselImo(e.target.value.replace(/\D/g, '').slice(0, 7));
                  setPlanIdentityError(null);
                }}
                style={INPUT_DARK}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '14px', color: '#CBD5E1' }}>
              <span>{copy.p6PortUnlocodeLabel}</span>
              <input
                type="text"
                maxLength={5}
                data-testid="v7-plan-port-input"
                placeholder={copy.unknownLabel}
                value={planPortUnlocode}
                onChange={(e) => {
                  setPlanPortUnlocode(e.target.value.trim().toUpperCase().slice(0, 5));
                  setPlanIdentityError(null);
                }}
                style={INPUT_DARK}
              />
            </label>
            <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: '4px', fontSize: '14px', color: '#CBD5E1' }}>
              <span className="caelus-telemetry-num" style={{ color: '#94A3B8' }}>{copy.p6VesselPort}</span>
              <span data-testid="v7-plan-identity-display" className="caelus-telemetry-num" style={{ fontWeight: 700, color: '#FFFFFF' }}>
                {`${planVesselImo || copy.unknownLabel} · ${planPortUnlocode || copy.unknownLabel}`}
              </span>
            </div>
          </div>

          {planIdentityError && (
            <div
              role="alert"
              data-testid="v7-plan-missing-identity"
              style={{
                background: '#160B0B',
                border: '1px solid #991B1B',
                padding: '10px 14px',
                fontSize: '14px',
                color: '#FCA5A5',
              }}
            >
              {planIdentityError}
            </div>
          )}

          {!activePlan ? (
            <div style={{ ...CARD_DARK, color: '#94A3B8', fontSize: '14px' }}>{copy.p6NoPlanYet}</div>
          ) : (
            <div style={{ ...CARD_DARK, display: 'flex', flexDirection: 'column', gap: '12px' }} data-testid="v7-active-plan-card">
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px', fontSize: '14px' }}>
                <div>
                  <div className="caelus-telemetry-num" style={{ color: '#94A3B8', fontSize: '14px' }}>{copy.p6PlanId}</div>
                  <div className="caelus-telemetry-num" style={{ fontWeight: 700, marginTop: '3px' }}>{activePlan.payload.plan_id}</div>
                </div>
                <div>
                  <div className="caelus-telemetry-num" style={{ color: '#94A3B8', fontSize: '14px' }}>{copy.p6VesselPort}</div>
                  <div className="caelus-telemetry-num" style={{ fontWeight: 700, marginTop: '3px' }}>
                    {`IMO ${activePlan.payload.vessel_imo} · ${activePlan.payload.port_unlocode}`}
                  </div>
                </div>
                <div>
                  <div className="caelus-telemetry-num" style={{ color: '#94A3B8', fontSize: '14px' }}>{copy.p6SpeedHeading}</div>
                  <div className="caelus-telemetry-num" style={{ fontWeight: 700, marginTop: '3px' }}>
                    {`${fmtNum(activePlan.payload.commanded_speed_knots, 1)} kn · ${fmtNum(activePlan.payload.commanded_heading_deg, 1)}°`}
                  </div>
                </div>
                <div>
                  <div className="caelus-telemetry-num" style={{ color: '#94A3B8', fontSize: '14px' }}>{copy.p6EffectiveUkc}</div>
                  <div className="caelus-telemetry-num" style={{ fontWeight: 700, color: '#34D399', marginTop: '3px' }}>
                    {`${activePlan.payload.effective_ukc_mm} mm`}
                  </div>
                </div>
                <div>
                  <div className="caelus-telemetry-num" style={{ color: '#94A3B8', fontSize: '14px' }}>{copy.p6PqSignature}</div>
                  <div className="caelus-telemetry-num" style={{ color: '#38BDF8', marginTop: '3px' }}>
                    {shortHash(activePlan.pq_seal.ed25519SignatureHex, 24)}
                  </div>
                </div>
                <div>
                  <div className="caelus-telemetry-num" style={{ color: '#94A3B8', fontSize: '14px' }}>{copy.p6MlKemCapsule}</div>
                  <div className="caelus-telemetry-num" style={{ color: '#38BDF8', marginTop: '3px' }}>
                    {shortHash(activePlan.pq_seal.mlkem768CiphertextHex, 24)}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', borderTop: '1px solid #1E293B', paddingTop: '12px' }}>
                <button
                  type="button"
                  data-testid="v7-execute-clean-plan-btn"
                  onClick={() => void handleExecutePlanMode('clean')}
                  disabled={planBusy}
                  style={BTN_PRIMARY}
                >
                  <CheckCircle2 size={13} />
                  <span>{copy.p6ExecCleanBtn}</span>
                </button>
                <button
                  type="button"
                  data-testid="v7-tamper-sig-btn"
                  onClick={() => void handleExecutePlanMode('signature')}
                  disabled={planBusy}
                  style={BTN_DANGER}
                >
                  <ShieldAlert size={13} />
                  <span>{copy.p6TamperSigBtn}</span>
                </button>
                <button
                  type="button"
                  data-testid="v7-tamper-kem-btn"
                  onClick={() => void handleExecutePlanMode('mlkem')}
                  disabled={planBusy}
                  style={BTN_DANGER}
                >
                  <ShieldAlert size={13} />
                  <span>{copy.p6TamperKemBtn}</span>
                </button>
                <button
                  type="button"
                  data-testid="v7-tamper-payload-btn"
                  onClick={() => void handleExecutePlanMode('payload')}
                  disabled={planBusy}
                  style={BTN_DANGER}
                >
                  <ShieldAlert size={13} />
                  <span>{copy.p6TamperPayloadBtn}</span>
                </button>
              </div>
            </div>
          )}

          {gateLog.length > 0 && (
            <div style={CARD_DARK} data-testid="v7-tamper-gate-log">
              <div className="caelus-telemetry-num" style={{ fontSize: '14px', fontWeight: 700, color: '#E2E8F0', marginBottom: '10px' }}>
                {copy.p6GateResultsTitle}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {gateLog.map((entry) => {
                  const isOk = entry.response.ok && entry.response.httpStatus === 200;
                  const is403 = entry.response.httpStatus === 403;
                  return (
                    <div
                      key={entry.id}
                      data-testid={`v7-gate-log-${entry.mode}`}
                      style={{
                        background: '#05070A',
                        border: `1px solid ${isOk ? '#10B981' : is403 ? '#EF4444' : '#F59E0B'}`,
                        padding: '9px 12px',
                        display: 'flex',
                        flexWrap: 'wrap',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '8px',
                        fontSize: '14px',
                      }}
                    >
                      <span style={{ fontWeight: 600 }}>{entry.label}</span>
                      <span
                        className="caelus-telemetry-num"
                        style={{
                          fontWeight: 700,
                          color: isOk ? '#34D399' : '#FCA5A5',
                        }}
                      >
                        {isOk
                          ? `${copy.p6Http200Label} · ${entry.response.execution?.certification_status ?? 'VERIFIED'}`
                          : `${copy.p6Http403Label} · ${entry.response.error ?? 'PLAN_CERTIFICATION_FAILED'}`}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Verified Research Sources Catalog (Clean White Corporate Surface Contrast) */}
          <div
            data-testid="v7-sources-catalog-section"
            style={{
              background: '#FFFFFF',
              color: '#0B1220',
              border: '1px solid #DCDCDC',
              padding: '18px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
              <div>
                <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#0B1220' }}>
                  {copy.p6SourcesTitle}
                </h4>
                <p style={{ margin: '3px 0 0', fontSize: '14px', color: '#475569' }}>
                  {copy.p6SourcesSubtitle}
                </p>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {(
                  [
                    { id: 'all', label: `${copy.p6FilterAll} (${sourcesCatalog.length})` },
                    { id: 'production_ready', label: copy.p6FilterProd },
                    { id: 'reference_architecture', label: copy.p6FilterRef },
                    { id: 'future_gpu_phase', label: copy.p6FilterGpu },
                  ] as const
                ).map((flt) => {
                  const active = sourceFilter === flt.id;
                  return (
                    <button
                      key={flt.id}
                      type="button"
                      data-testid={`v7-source-filter-${flt.id}`}
                      onClick={() => setSourceFilter(flt.id)}
                      style={{
                        background: active ? '#00205B' : '#FFFFFF',
                        color: active ? '#FFFFFF' : '#0B1220',
                        border: `1px solid ${active ? '#00205B' : '#CBD5E1'}`,
                        borderRadius: '0px',
                        padding: '5px 10px',
                        fontSize: '14px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {flt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px' }}>
                <thead>
                  <tr style={{ borderBottom: '2px solid #0B1220', textAlign: 'left', color: '#334155' }}>
                    <th style={{ padding: '7px 8px' }}>{copy.p6ColSource}</th>
                    <th style={{ padding: '7px 8px' }}>{copy.p6ColCategory}</th>
                    <th style={{ padding: '7px 8px' }}>{copy.p6ColMaturity}</th>
                    <th style={{ padding: '7px 8px' }}>{copy.p6ColLicense}</th>
                    <th style={{ padding: '7px 8px' }}>{copy.p6ColRole}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSources.map((src) => {
                    const matLabel =
                      src.maturity === 'production_ready'
                        ? copy.p6MaturityProd
                        : src.maturity === 'reference_architecture'
                          ? copy.p6MaturityRef
                          : copy.p6MaturityGpu;
                    const matBg =
                      src.maturity === 'production_ready'
                        ? '#ECFDF5'
                        : src.maturity === 'reference_architecture'
                          ? '#EFF6FF'
                          : '#FEF3C7';
                    const matFg =
                      src.maturity === 'production_ready'
                        ? '#065F46'
                        : src.maturity === 'reference_architecture'
                          ? '#1E40AF'
                          : '#92400E';
                    return (
                      <tr key={src.id} style={{ borderBottom: '1px solid #E2E8F0' }}>
                        <td style={{ padding: '8px', fontWeight: 600 }}>
                          <a
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ color: '#00205B', textDecoration: 'underline' }}
                          >
                            {src.name}
                          </a>
                        </td>
                        <td className="caelus-telemetry-num" style={{ padding: '8px', color: '#475569' }}>
                          {src.domain ?? src.category ?? '—'}
                        </td>
                        <td style={{ padding: '8px' }}>
                          <span
                            className="caelus-telemetry-num"
                            style={{
                              fontSize: '14px',
                              fontWeight: 700,
                              padding: '2px 6px',
                              background: matBg,
                              color: matFg,
                              border: `1px solid ${matFg}`,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {matLabel}
                          </span>
                        </td>
                        <td className="caelus-telemetry-num" style={{ padding: '8px', color: '#334155' }}>
                          {src.spdx_license ?? src.spdx ?? src.license ?? 'SPDX'}
                        </td>
                        <td style={{ padding: '8px', color: '#334155' }}>
                          {src.caelus_role ?? src.notes ?? '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
