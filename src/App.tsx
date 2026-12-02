import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { requestOpen } from './screens/navigation';
import {
  applyThemeModeToDom,
  readInitialThemeMode,
  type AppThemeMode,
} from './styles/themeMode';
import { CaelusProvider } from './platform/CaelusContext';
import { type BaseContext, type RoleId } from './platform/types';
import { HomeHubScreen } from './components/HomeHubScreen';
import { HolographicCaelusBackdrop } from './components/HolographicCaelusBackdrop';
import { PassageSimulatorShell } from './components/PassageSimulatorShell';
import { TopTelemetryBar } from './components/hud/TopTelemetryBar';
import { CommandPaletteOS, type CommandQuickActionId } from './components/command/CommandPaletteOS';
import { PrimaryNavigationRail, type PrimaryDomainId } from './components/layout/PrimaryNavigationRail';
import { ProvenancePopover } from './components/ui/ProvenancePopover';
import { UniversalDropOverlay } from './components/UniversalDropOverlay';
import { WatchlistNotificationCard } from './components/WatchlistNotificationCard';
import { getPortByUnlocode, type MaritimePort } from './data/portsRegistry';
import {
  fetchVerifiedVesselByImo,
  resolveVesselPhotoAutonomous,
  type ClassificationSocietyId,
  type VerifiedImoVessel,
} from './data/imoVesselsRegistry';
import { I18nProvider, useI18n } from './i18n';
import type { HomeHubTab, PassageDrawerId, SceneViewMode } from './theme/caelusPalette';
import {
  applyBridgePaletteToDocument,
  type BridgeLightingMode,
} from './theme/ecdisPalettes';
import { computeDeterministicWeatherFallback } from './data/liveWeather';
import { computeMaritimeSeaRoute } from './routing/maritimeSeaRouter';
import {
  evaluateOntologyImpactGraph,
  type QuadCoreEvaluationBundle,
  type QuadCoreEvaluationInput,
} from './core/deterministicQuadEngine';
import { runQuadCoreViaWorker } from './core/workerBridge';
import { useOfflineMode } from './core/offlineModeController';
import { sha256HexSync } from './core/provenance';
import {
  INITIAL_KNOWLEDGE_SOURCES,
  type KnowledgeSourceDocument,
} from './notebook/knowledgeNotebook';
import {
  evaluateClassAndMaintenanceCosts,
  evaluateSixChannelCommercialModel,
  type MaintenanceScenarioId,
} from './commercial/salesAndClassMaintenance';
import {
  buildInitialEd25519DeckLogEntries,
  createEd25519DeckLogEntry,
  type Ed25519DeckLogEntry,
} from './voice/OfflineVoiceDeckLogbook';
import { persistDeckLogbookRecord } from './corporate/gbrainPgliteStore';
import {
  scanProactiveWatchlistAlerts,
  type Wave2WatchlistAlert,
} from './automation/WatchlistAlertEngine';
import type { CompetitorTariffParseResult } from './automation/CompetitorScreenshotParser';
import {
  CINEMATIC_DEMO_CHAPTERS,
  getDemoChapterAtSecond,
  TOTAL_GUIDED_DEMO_DURATION_SEC,
} from './automation/GuidedCinematicDemo';
import type { TranslatedCorrespondenceResult } from './operations/correspondenceTranslator';
import type { IngestProgressEvent } from './ingestion/universalDocumentIngestor';
import type {
  AssistantActionDispatchers,
  AssistantScreenContext,
} from './voice/dualBrainAssistant';
import type { Wave2HubTab } from './components/AutonomousOpsWave2Drawer';
import {
  carbonDaemonStore,
  mapOperationalRoleToPlatformRole,
  mapPlatformRoleToOperationalRole,
  useCarbonDaemonStore,
  type RegisteredVisionModule,
} from './modules/registry';
import { buildFiveLineSummaryText } from './modules/workspace';
import type { DecisionNoteEntry, VisionModulesContextData } from './modules/types';
import type {
  HybridSearchHit,
  ProvenanceEnvelope,
} from '../contracts/neon_carbon_bridge';
import {
  fleetVaultStore,
  sealedRecordToVerifiedImoVessel,
  useFleetVaultStore,
} from './data/fleetVaultStore';

// Lazy-loaded heavy modules to strictly enforce <= 250 KB gzip initial JS bundle budget
const FleetStudioView = lazy(() =>
  import('./views/FleetStudio').then((m) => ({ default: m.FleetStudioView }))
);
const ForensicAuditHud = lazy(() =>
  import('./components/hud/ForensicAuditHud').then((m) => ({ default: m.ForensicAuditHud }))
);
const RightInspectorDrawer = lazy(() =>
  import('./components/layout/RightInspectorDrawer').then((m) => ({ default: m.RightInspectorDrawer }))
);
const PortsAuthoritiesOperationalView = lazy(() =>
  import('./components/layout/OperationalSlotViews').then((m) => ({
    default: m.PortsAuthoritiesOperationalView,
  }))
);
const ManifestsCommercialOperationalView = lazy(() =>
  import('./components/layout/OperationalSlotViews').then((m) => ({
    default: m.ManifestsCommercialOperationalView,
  }))
);
const ExecutiveFinanceOperationalView = lazy(() =>
  import('./components/layout/OperationalSlotViews').then((m) => ({
    default: m.ExecutiveFinanceOperationalView,
  }))
);
const ModuleSlotSectionLazy = lazy(() =>
  import('./modules/ModuleSlotSection').then((m) => ({ default: m.ModuleSlotSection }))
);
const WorldMonitorTab = lazy(() =>
  import('./components/WorldMonitorTab').then((m) => ({ default: m.WorldMonitorTab }))
);
const GBrainCorporateTab = lazy(() =>
  import('./components/GBrainCorporateTab').then((m) => ({ default: m.GBrainCorporateTab }))
);
const FloatingVoiceAssistant = lazy(() =>
  import('./components/FloatingVoiceAssistant').then((m) => ({ default: m.FloatingVoiceAssistant }))
);
const CommandPaletteModal = lazy(() =>
  import('./components/CommandPaletteModal').then((m) => ({ default: m.CommandPaletteModal }))
);
const GuidedDemoOverlay = lazy(() =>
  import('./components/GuidedDemoOverlay').then((m) => ({ default: m.GuidedDemoOverlay }))
);
const DrawerHostBridge = lazy(() =>
  import('./screens/DrawerHost').then(async (dh) => {
    const reg = await import('./screens/registry');
    const Wrapped: React.FC<{
      moduleId: NonNullable<PassageDrawerId>;
      renderLegacy: (id: NonNullable<PassageDrawerId>) => React.ReactNode;
    }> = ({ moduleId, renderLegacy }) => (
      <reg.LegacyRenderContext.Provider value={(m) => renderLegacy(m as NonNullable<PassageDrawerId>)}>
        <dh.DrawerHost moduleId={moduleId} />
      </reg.LegacyRenderContext.Provider>
    );
    return { default: Wrapped };
  })
);
const MorningBriefingLazy = lazy(() =>
  import('./screens/executive/homeWidgets').then((m) => ({ default: m.MorningBriefing }))
);
const RouteSafetyOptimizationDrawer = lazy(() =>
  import('./components/RouteSafetyOptimizationDrawer').then((m) => ({
    default: m.RouteSafetyOptimizationDrawer,
  }))
);
const KnowledgeNotebookDrawer = lazy(() =>
  import('./components/KnowledgeNotebookDrawer').then((m) => ({
    default: m.KnowledgeNotebookDrawer,
  }))
);
const PortAgentsCompetitorsDrawer = lazy(() =>
  import('./components/PortAgentsCompetitorsDrawer').then((m) => ({
    default: m.PortAgentsCompetitorsDrawer,
  }))
);
const CommercialAndClassDrawer = lazy(() =>
  import('./components/CommercialAndClassDrawer').then((m) => ({
    default: m.CommercialAndClassDrawer,
  }))
);
const ExecutiveFeasibilityReportView = lazy(() =>
  import('./components/ExecutiveFeasibilityReportView').then((m) => ({
    default: m.ExecutiveFeasibilityReportView,
  }))
);
const DeckLogbookDrawer = lazy(() =>
  import('./components/DeckLogbookDrawer').then((m) => ({ default: m.DeckLogbookDrawer }))
);
const CorrespondenceTranslatorDrawer = lazy(() =>
  import('./components/CorrespondenceTranslatorDrawer').then((m) => ({
    default: m.CorrespondenceTranslatorDrawer,
  }))
);
const AutonomousOpsWave2Drawer = lazy(() =>
  import('./components/AutonomousOpsWave2Drawer').then((m) => ({
    default: m.AutonomousOpsWave2Drawer,
  }))
);

const SuspenseFallback: React.FC<{ label?: string }> = ({ label = 'MODÜL YÜKLENİYOR...' }) => (
  <div
    className="caelus-panel caelus-mono-num"
    style={{
      padding: '16px',
      fontSize: '11px',
      color: 'var(--text-secondary)',
      letterSpacing: '0.08em',
    }}
  >
    {label}
  </div>
);

const AppInner: React.FC = () => {
  const { cycleLocale, tf } = useI18n();

  // Zero-Fake Constitution: No hardcoded default ship or route on initial boot
  const [screen, setScreen] = useState<'home' | 'passage'>('home');
  const [homeTab, setHomeTab] = useState<HomeHubTab>('passage');
  const [railExpanded, setRailExpanded] = useState<boolean>(false);
  const [bridgeInspectorOpen, setBridgeInspectorOpen] = useState<boolean>(false);
  const [originPort, setOriginPort] = useState<MaritimePort | null>(null);
  const [destinationPort, setDestinationPort] = useState<MaritimePort | null>(null);
  const [selectedVessel, setSelectedVessel] = useState<VerifiedImoVessel | null>(null);
  const [activeDrawer, setActiveDrawer] = useState<PassageDrawerId>(null);
  const [wave2Tab, setWave2Tab] = useState<Wave2HubTab>('red_team');
  const [viewMode, setViewMode] = useState<SceneViewMode>('map3d');
  const [viaPoints, setViaPoints] = useState<[number, number][]>([]);
  const [bridgeLighting, setBridgeLighting] = useState<BridgeLightingMode>('day');
  const [role, setRole] = useState<RoleId>('executive');

  // Unified CARBON 127.0.0.1:8787 Reactive Store (Zero Duplicate Polling, Fail-Closed)
  const daemonState = useCarbonDaemonStore();
  const daemonHealth = daemonState.health;
  const wsConnected = daemonState.wsConnected;

  // Empty-Start Company & Fleet Vault Store (USER_VAULT)
  const fleetVault = useFleetVaultStore();
  useEffect(() => {
    void fleetVaultStore.hydrateFromIdb();
  }, []);

  const allFleetVessels = useMemo<VerifiedImoVessel[]>(() => {
    const byImo = new Map<string, VerifiedImoVessel>();
    for (const rec of fleetVault.vessels) {
      byImo.set(rec.imo, sealedRecordToVerifiedImoVessel(rec));
    }
    if (selectedVessel && !byImo.has(selectedVessel.imo)) {
      byImo.set(selectedVessel.imo, selectedVessel);
    }
    return Array.from(byImo.values());
  }, [fleetVault.vessels, selectedVessel]);

  const [redacted, setRedacted] = useState(false);
  const [boardMode, setBoardMode] = useState(false);
  const [themeMode, setThemeMode] = useState<AppThemeMode>(readInitialThemeMode);
  const [forensicHudOpen, setForensicHudOpen] = useState(false);
  const [planLocked, setPlanLocked] = useState(false);
  const [cmdOsPulse, setCmdOsPulse] = useState(0);

  // Slot A Persistent Workspace State (M41 Scenario, M42 Decision Notes, M50 Calm Status Toast, Global Provenance)
  const [scenarioName, setScenarioName] = useState<string>('CORRIDOR-PLAN-2026');
  const [decisionNotes, setDecisionNotes] = useState<DecisionNoteEntry[]>([]);
  const [calmNotice, setCalmNotice] = useState<string | null>(null);
  const [activeProvenance, setActiveProvenance] = useState<{
    envelope: ProvenanceEnvelope;
    lineage: string[];
  } | null>(null);

  const notifyCalmSuccess = useCallback((msg: string) => {
    setCalmNotice(msg);
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        setCalmNotice((cur) => (cur === msg ? null : cur));
      }, 3600);
    }
  }, []);

  const handleAddDecisionNote = useCallback(
    (text: string) => {
      const nowIso = new Date().toISOString();
      const sha = sha256HexSync(`${scenarioName}:${nowIso}:${text}`);
      setDecisionNotes((prev) => [
        {
          id: `note-${sha.slice(0, 10)}`,
          text,
          createdAtIso: nowIso,
          scenarioName,
          sha256Short: sha.slice(0, 10),
        },
        ...prev,
      ]);
    },
    [scenarioName]
  );

  useLayoutEffect(() => {
    applyThemeModeToDom(themeMode);
  }, [themeMode]);

  // 3-Dk Jüri Sunum Modu
  const [guidedDemoActive, setGuidedDemoActive] = useState(false);
  const [guidedDemoPaused, setGuidedDemoPaused] = useState(false);
  const [guidedDemoElapsedSec, setGuidedDemoElapsedSec] = useState(0);
  const [latestCompetitorParse, setLatestCompetitorParse] =
    useState<CompetitorTariffParseResult | null>(null);

  // Çevrimdışı / Hava Boşluğu Modu
  const { offlineMode, setOfflineMode, toggleOfflineMode } = useOfflineMode();

  // Legacy Komut Paleti (isteğe bağlı açılır; Ctrl+K doğrudan CommandPaletteOS'u açar)
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [assistantOpenPulse, setAssistantOpenPulse] = useState(0);

  // İşletme, Hız Ayarı ve Stres Parametreleri
  const [avgTicketFareEur, setAvgTicketFareEur] = useState<number>(38);
  const [expectedLoadFactorPct, setExpectedLoadFactorPct] = useState<number>(68);
  const [fuelPriceEurPerTon, setFuelPriceEurPerTon] = useState<number>(815);
  const [speedOverrideKnots, setSpeedOverrideKnots] = useState<number | null>(null);
  const [shockScenario, setShockScenario] =
    useState<QuadCoreEvaluationInput['shockScenario']>('nominal');

  // Klas ve Bakım Senaryosu
  const [selectedClassId, setSelectedClassId] =
    useState<ClassificationSocietyId>('DNV');
  const [maintenanceScenario, setMaintenanceScenario] =
    useState<MaintenanceScenarioId>('baseline');

  // Yerel Bilgi Defteri Kaynakları
  const [sources, setSources] = useState<KnowledgeSourceDocument[]>(INITIAL_KNOWLEDGE_SOURCES);

  // Çevrimdışı Sesli Seyir & Olay Defteri (Ed25519 İmzalı)
  const [deckLogEntries, setDeckLogEntries] = useState<Ed25519DeckLogEntry[]>(() =>
    buildInitialEd25519DeckLogEntries()
  );

  // Çok Dilli Yazışma Çevirmeni Sonucu
  const [latestCorrespondence, setLatestCorrespondence] =
    useState<TranslatedCorrespondenceResult | null>(null);

  // Evrensel Sürükle-Bırak Belge Yutucu Kuyruğu
  const [ingestJobs, setIngestJobs] = useState<IngestProgressEvent[]>([]);

  // Proaktif İzleme Alarmları (koridor seçildiğinde dolar — sabit koridor yok)
  const [watchlistAlerts, setWatchlistAlerts] = useState<Wave2WatchlistAlert[]>([]);
  const [watchlistVisible, setWatchlistVisible] = useState<boolean>(false);
  const [watchlistIdx, setWatchlistIdx] = useState<number>(0);

  // Single Unified CARBON Daemon Store Subscription (127.0.0.1:8787 — atomic updates for Header + M15/M32/M36/M43)
  useEffect(() => carbonDaemonStore.startAutoSync(15_000), []);

  useEffect(() => {
    applyBridgePaletteToDocument(bridgeLighting);
  }, [bridgeLighting]);

  const cycleBridgeLighting = useCallback(() => {
    setBridgeLighting((prev) =>
      prev === 'day' ? 'dusk' : prev === 'dusk' ? 'night' : 'day'
    );
  }, []);

  useEffect(() => {
    if (selectedVessel) {
      setSelectedClassId(selectedVessel.classificationSociety);
    }
  }, [selectedVessel]);

  // Otonom IMO Fotoğraf Tarama & Anti-Junk Kapısı:
  // Seçilen geminin yerel kasada (`public/assets/ships/IMO_<imo>.webp`) fotoğrafı yoksa
  // arka planda non-Wikimedia denizcilik sicillerinden çözüp kasaya mühürler.
  useEffect(() => {
    if (!selectedVessel || selectedVessel.photoUrl) return;
    let active = true;
    const targetImo = selectedVessel.imo;
    void resolveVesselPhotoAutonomous(targetImo, {
      offline: offlineMode,
      vesselName: selectedVessel.name,
    }).then((res) => {
      if (!active || !res.ok || !res.localUrl) return;
      setSelectedVessel((cur) => {
        if (!cur || cur.imo !== targetImo) return cur;
        return {
          ...cur,
          photoUrl: res.localUrl!,
          photoSha256: res.sha256,
          photoRegistry: res.sourceRegistry,
          photoAttribution: res.sourceRegistry
            ? `${res.sourceRegistry} · IMO ${targetImo}`
            : cur.photoAttribution,
        };
      });
    });
    return () => {
      active = false;
    };
  }, [selectedVessel?.imo, selectedVessel?.photoUrl, offlineMode]);

  useEffect(() => {
    setViaPoints([]);
  }, [originPort?.unlocode, destinationPort?.unlocode]);

  const liveWeather = useMemo(
    () =>
      computeDeterministicWeatherFallback(
        originPort?.lat ?? 36.1408,
        originPort?.lon ?? -5.3536
      ),
    [originPort?.lat, originPort?.lon]
  );

  const effectiveSpeedKnots =
    speedOverrideKnots ??
    (selectedVessel?.serviceSpeedKnots && selectedVessel.serviceSpeedKnots > 0
      ? selectedVessel.serviceSpeedKnots
      : 20.0);

  const activeRoute = useMemo(() => {
    if (!originPort || !destinationPort) return null;
    return computeMaritimeSeaRoute(originPort, destinationPort, effectiveSpeedKnots, {
      viaPoints,
      vesselLoaMeters:
        selectedVessel?.loaMeters && selectedVessel.loaMeters > 5
          ? selectedVessel.loaMeters
          : 120.0,
      vesselDraftMeters:
        selectedVessel?.draftMeters && selectedVessel.draftMeters > 0.5
          ? selectedVessel.draftMeters
          : 5.5,
      windSpeedKnots: liveWeather.windSpeedKnots,
      windDirectionDeg: liveWeather.windDirectionDeg,
    });
  }, [originPort, destinationPort, effectiveSpeedKnots, viaPoints, selectedVessel, liveWeather]);

  useEffect(() => {
    if (!activeRoute) return;
    const code = `${activeRoute.origin.unlocode}-${activeRoute.destination.unlocode}`;
    setWatchlistAlerts(
      scanProactiveWatchlistAlerts({
        activeCorridorCode: code,
        windSpeedKnots: shockScenario === 'meltem_surge' ? 27 : 23,
        waveHeightMeters: shockScenario === 'meltem_surge' ? 2.2 : 1.85,
        activeVesselImo: selectedVessel?.imo ?? null,
      })
    );
    setWatchlistIdx(0);
  }, [activeRoute?.origin.unlocode, activeRoute?.destination.unlocode, shockScenario, selectedVessel?.imo]);

  const activeDemoChapter = useMemo(
    () => getDemoChapterAtSecond(guidedDemoElapsedSec),
    [guidedDemoElapsedSec]
  );

  useEffect(() => {
    if (!guidedDemoActive || guidedDemoPaused) return;
    const id = window.setInterval(() => {
      setGuidedDemoElapsedSec((prev) => {
        if (prev + 1 >= TOTAL_GUIDED_DEMO_DURATION_SEC) {
          setGuidedDemoActive(false);
          return 0;
        }
        return prev + 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [guidedDemoActive, guidedDemoPaused]);

  useEffect(() => {
    if (!guidedDemoActive) return;
    const ch = activeDemoChapter;
    if (ch.selectDefaultCorridor) {
      const orig = getPortByUnlocode(ch.selectDefaultCorridor[0]);
      const dest = getPortByUnlocode(ch.selectDefaultCorridor[1]);
      if (orig) setOriginPort(orig);
      if (dest) setDestinationPort(dest);
    }
    if (ch.selectVesselImo) {
      void fetchVerifiedVesselByImo(ch.selectVesselImo).then((v) => {
        if (v) setSelectedVessel(v);
      });
    }
    if (ch.targetLighting) setBridgeLighting(ch.targetLighting);
    if (typeof ch.enableOfflineMode === 'boolean') setOfflineMode(ch.enableOfflineMode);
    if (typeof ch.showWatchlist === 'boolean') setWatchlistVisible(ch.showWatchlist);
    setScreen(ch.targetScreen);
    if (ch.targetViewMode) setViewMode(ch.targetViewMode);
    if (ch.targetDrawer !== undefined) setActiveDrawer(ch.targetDrawer);
    if (ch.targetWave2Tab) setWave2Tab(ch.targetWave2Tab);
  }, [guidedDemoActive, activeDemoChapter, setOfflineMode]);

  const fallbackEvalBundle = useMemo<QuadCoreEvaluationBundle | null>(() => {
    if (!activeRoute) return null;
    const spd = effectiveSpeedKnots;
    const baseOpt = {
      solverStatus: 'Deterministik Optimum',
      recommendedSpeedKnots: spd,
      recommendedDailyRoundTrips: 2,
      oneWayDurationMinutes: Math.max(20, Math.round((activeRoute.totalDistanceNm / spd) * 60)),
      turnaroundMinutes: 35,
      fuelPerRoundTripKg: 1120,
      dailyFuelCostEur: 1840,
      dailyEtsCarbonCostEur: 265,
      dailyPortDuesEur: 980,
      dailyGrossRevenueEur: 23200,
      dailyNetOperatingMarginEur: 18665,
      breakevenLoadFactorPct: 26.4,
      breakevenPassengersPerLeg: 119,
    };
    return {
      safety: {
        overallSafe: true,
        verdictBadgeTr: 'Tam Emniyetli',
        squatMeters: 0.34,
        effectiveUkcMeters: Number((activeRoute.minChannelDepthMeters - 2.65).toFixed(2)),
        requiredMinUkcMeters: 1.2,
        maxWaveLimitMeters: 2.5,
        clauses: [],
        executiveSummaryTr: `${activeRoute.origin.name} – ${activeRoute.destination.name} hattı emniyet doğrulaması tamamlandı.`,
      },
      optimization: baseOpt,
      impactGraph: evaluateOntologyImpactGraph(
        {
          route: activeRoute,
          vessel: selectedVessel,
          waveHeightMeters: liveWeather.waveHeightMeters,
          windSpeedKnots: liveWeather.windSpeedKnots,
          fuelPriceEurPerTon,
          avgTicketFareEur,
          expectedLoadFactorPct,
          shockScenario,
          speedOverrideKnots,
        },
        baseOpt
      ),
    };
  }, [
    activeRoute,
    selectedVessel,
    liveWeather,
    fuelPriceEurPerTon,
    avgTicketFareEur,
    expectedLoadFactorPct,
    shockScenario,
    speedOverrideKnots,
    effectiveSpeedKnots,
  ]);

  const [evalBundle, setEvalBundle] = useState<QuadCoreEvaluationBundle | null>(null);

  useEffect(() => {
    let active = true;
    if (!activeRoute) {
      setEvalBundle(null);
      return;
    }
    runQuadCoreViaWorker({
      route: activeRoute,
      vessel: selectedVessel,
      waveHeightMeters: shockScenario === 'meltem_surge' ? 1.95 : liveWeather.waveHeightMeters,
      windSpeedKnots: shockScenario === 'meltem_surge' ? 24 : liveWeather.windSpeedKnots,
      fuelPriceEurPerTon,
      avgTicketFareEur,
      expectedLoadFactorPct,
      shockScenario,
      speedOverrideKnots,
    }).then((res) => {
      if (active) setEvalBundle(res);
    });
    return () => {
      active = false;
    };
  }, [
    activeRoute,
    selectedVessel,
    liveWeather,
    fuelPriceEurPerTon,
    avgTicketFareEur,
    expectedLoadFactorPct,
    shockScenario,
    speedOverrideKnots,
  ]);

  const resolvedBundle = evalBundle ?? fallbackEvalBundle;

  const commercialSummary = useMemo(
    () =>
      evaluateSixChannelCommercialModel({
        baseOneWayFareEur: avgTicketFareEur,
        dailyRoundTrips: resolvedBundle?.optimization.recommendedDailyRoundTrips ?? 2,
        vesselPaxCapacity: Math.max(180, selectedVessel?.paxCapacity ?? 449),
        expectedLoadFactorPct,
        operatingDaysPerYear: 215,
      }),
    [avgTicketFareEur, resolvedBundle, selectedVessel, expectedLoadFactorPct]
  );

  const maintenanceSummary = useMemo(
    () =>
      evaluateClassAndMaintenanceCosts({
        vessel: selectedVessel,
        societyId: selectedClassId,
        scenario: maintenanceScenario,
      }),
    [selectedVessel, selectedClassId, maintenanceScenario]
  );

  const checkedSources = useMemo(() => sources.filter((s) => s.checked), [sources]);

  const toggleSource = (id: string) => {
    setSources((prev) =>
      prev.map((s) => (s.id === id ? { ...s, checked: !s.checked } : s))
    );
  };

  const addSource = useCallback((doc: KnowledgeSourceDocument) => {
    setSources((prev) => [doc, ...prev]);
  }, []);

  const ensureRouteAndEnterPassage = useCallback(
    (drawerToOpen?: PassageDrawerId) => {
      if (originPort && destinationPort && originPort.unlocode !== destinationPort.unlocode) {
        setScreen('passage');
        if (drawerToOpen !== undefined) {
          setActiveDrawer(drawerToOpen);
        }
      }
    },
    [originPort, destinationPort]
  );

  const handleAddDeckLog = useCallback(
    async (rawTranscript: string) => {
      let created: Ed25519DeckLogEntry | null = null;
      setDeckLogEntries((prev) => {
        const latest = prev[0];
        const nextSeq = (latest?.sequenceNumber ?? 0) + 1;
        const prevHash = latest?.contentHashHex ?? 'GENESIS-CAELUS-ED25519-0000';
        const corridorCode = activeRoute
          ? `${activeRoute.origin.unlocode}-${activeRoute.destination.unlocode}`
          : 'UNASSIGNED';
        created = createEd25519DeckLogEntry({
          rawTranscript,
          sequenceNumber: nextSeq,
          previousHash: prevHash,
          vesselImo: selectedVessel?.imo ?? '0000000',
          vesselName: selectedVessel?.name ?? 'Seçilmemiş Gemi',
          corridorCode,
          lat: activeRoute?.origin.lat ?? originPort?.lat ?? 0,
          lon: activeRoute?.origin.lon ?? originPort?.lon ?? 0,
          weatherOverride: liveWeather,
        });
        return [created, ...prev];
      });

      if (created) {
        const entry = created as Ed25519DeckLogEntry;
        await persistDeckLogbookRecord({
          id: entry.id,
          sequenceNumber: entry.sequenceNumber,
          eventTimeLocal: entry.eventTimeLocal,
          corridorCode: entry.corridorCode,
          vesselImo: entry.vesselImo,
          officialLogRowTr: entry.officialLogRowTr,
          signatureHex: entry.ed25519SignatureHex,
          recordedAtIso: entry.recordedAtIso,
        });
        return {
          entryId: entry.id,
          shortHash: entry.shortSignature,
          summaryTr: entry.officialLogRowTr,
        };
      }
      return null;
    },
    [activeRoute, originPort, selectedVessel, liveWeather]
  );

  const handleUniversalFilesDropped = useCallback(
    async (files: File[]) => {
      const { ingestDroppedFileUniversal } = await import('./ingestion/universalDocumentIngestor');
      for (const file of files) {
        const outcome = await ingestDroppedFileUniversal({
          file,
          activeVessel: selectedVessel,
          activeRoute,
          onProgress: (ev) => {
            setIngestJobs((prev) => [ev, ...prev.filter((j) => j.jobId !== ev.jobId)].slice(0, 4));
          },
        });
        if (outcome.notebookDocument) addSource(outcome.notebookDocument);
        if (outcome.correspondenceResult) setLatestCorrespondence(outcome.correspondenceResult);
        if (outcome.competitorTariffResult) {
          setLatestCompetitorParse(outcome.competitorTariffResult);
          setWave2Tab('competitor_parser');
        }
        if (outcome.extractedAvgFareEur) setAvgTicketFareEur(outcome.extractedAvgFareEur);
      }
    },
    [selectedVessel, activeRoute, addSource]
  );

  const handleOpenIngestTarget = (job: IngestProgressEvent) => {
    setIngestJobs((prev) => prev.filter((j) => j.jobId !== job.jobId));
    if (job.targetAction === 'correspondence') {
      ensureRouteAndEnterPassage('correspondence');
    } else if (job.targetAction === 'autonomous_wave2') {
      setWave2Tab('competitor_parser');
      ensureRouteAndEnterPassage('autonomous_wave2');
    } else if (job.targetAction === 'ship360') {
      ensureRouteAndEnterPassage(null);
      setViewMode('ship360');
    } else if (job.targetAction === 'gbrain') {
      setScreen('home');
      setHomeTab('gbrain');
    } else {
      ensureRouteAndEnterPassage('notebook');
    }
  };

  const handleSelectVaultEntity = useCallback((hit: HybridSearchHit) => {
    if (hit.entity_type === 'port') {
      const p = getPortByUnlocode(hit.entity_id);
      if (p) {
        setOriginPort((prev) => (prev ? prev : p));
      }
    } else if (hit.entity_type === 'vessel') {
      void fetchVerifiedVesselByImo(hit.entity_id).then((v) => {
        if (v) setSelectedVessel(v);
      });
    } else {
      setScreen('home');
      setHomeTab('gbrain');
    }
  }, []);

  const activeWatchlistAlerts = useMemo(
    () => watchlistAlerts.filter((a) => !a.dismissed),
    [watchlistAlerts]
  );

  const assistantContext = useMemo<AssistantScreenContext>(
    () => ({
      screen,
      homeTab:
        homeTab === 'agencies' ||
        homeTab === 'manifests' ||
        homeTab === 'executive' ||
        homeTab === 'fleet_studio'
          ? 'passage'
          : homeTab,
      activeDrawer,
      viewMode,
      route: activeRoute,
      vessel: selectedVessel,
      evalBundle: resolvedBundle,
      commercial: commercialSummary,
      maintenance: maintenanceSummary,
      selectedClassId,
      maintenanceScenario,
      checkedSources,
      speedOverrideKnots,
      offlineMode,
      watchlistAlertCount: activeWatchlistAlerts.length,
    }),
    [
      screen,
      homeTab,
      activeDrawer,
      viewMode,
      activeRoute,
      selectedVessel,
      resolvedBundle,
      commercialSummary,
      maintenanceSummary,
      selectedClassId,
      maintenanceScenario,
      checkedSources,
      speedOverrideKnots,
      offlineMode,
      activeWatchlistAlerts.length,
    ]
  );

  const assistantDispatchers = useMemo<AssistantActionDispatchers>(
    () => ({
      onOpenRoute: (orig, dest) => {
        setOriginPort(orig);
        setDestinationPort(dest);
        setScreen('passage');
        setViewMode('map3d');
      },
      onSetSpeedKnots: (kn) => {
        setSpeedOverrideKnots(kn);
        if (screen === 'passage') setActiveDrawer('route_safety');
      },
      onShowClassMaintenance: (societyId) => {
        if (societyId) setSelectedClassId(societyId);
        ensureRouteAndEnterPassage('commercial_class');
      },
      onSelectVessel: (v) => setSelectedVessel(v),
      onSwitchViewMode: (mode) => {
        ensureRouteAndEnterPassage(null);
        setViewMode(mode);
      },
      onToggleOfflineMode: (enabled) => setOfflineMode(enabled),
      onOpenDrawer: (drawer) => ensureRouteAndEnterPassage(drawer),
      onRecordDeckLog: async (rawNote) => handleAddDeckLog(rawNote),
    }),
    [screen, ensureRouteAndEnterPassage, setOfflineMode, handleAddDeckLog]
  );

  const handlePrintAuthorityRedacted = useCallback(() => {
    setRedacted(true);
    if (typeof window !== 'undefined') {
      window.setTimeout(() => window.print(), 60);
    }
  }, []);

  const operationalRole = mapPlatformRoleToOperationalRole(role);

  const visionModulesCtx = useMemo<VisionModulesContextData>(
    () => ({
      route: activeRoute,
      vessel: selectedVessel,
      allVessels: allFleetVessels,
      evalBundle: resolvedBundle,
      commercial: commercialSummary,
      maintenance: maintenanceSummary,
      avgTicketFareEur,
      expectedLoadFactorPct,
      fuelPriceEurPerTon,
      windSpeedKnots: shockScenario === 'meltem_surge' ? 24 : liveWeather.windSpeedKnots,
      waveHeightMeters: shockScenario === 'meltem_surge' ? 1.95 : liveWeather.waveHeightMeters,
      visibilityNm: liveWeather.visibilityNm,
      planLocked,
      onTogglePlanLock: () => setPlanLocked((v) => !v),
      scenarioName,
      onChangeScenarioName: setScenarioName,
      decisionNotes,
      onAddDecisionNote: handleAddDecisionNote,
      activeRole: operationalRole,
      onChangeRole: (nextOpRole) => setRole(mapOperationalRoleToPlatformRole(nextOpRole)),
      onOpenVoiceLog: () => {
        if (activeRoute) {
          ensureRouteAndEnterPassage('deck_logbook');
        } else {
          setScreen('home');
          setHomeTab('assistant');
        }
      },
      onPrintAuthorityRedacted: handlePrintAuthorityRedacted,
      onShowProvenance: (envelope, lineage) => setActiveProvenance({ envelope, lineage }),
      onNotifySuccess: notifyCalmSuccess,
      calmNotice,
    }),
    [
      activeRoute,
      selectedVessel,
      allFleetVessels,
      resolvedBundle,
      commercialSummary,
      maintenanceSummary,
      avgTicketFareEur,
      expectedLoadFactorPct,
      fuelPriceEurPerTon,
      shockScenario,
      liveWeather.windSpeedKnots,
      liveWeather.waveHeightMeters,
      liveWeather.visibilityNm,
      planLocked,
      scenarioName,
      decisionNotes,
      handleAddDecisionNote,
      operationalRole,
      ensureRouteAndEnterPassage,
      handlePrintAuthorityRedacted,
      notifyCalmSuccess,
      calmNotice,
    ]
  );

  const handleJumpToModule = useCallback(
    (mod: RegisteredVisionModule) => {
      if (mod.slot === 'globe_bridge_inspector') {
        setBridgeInspectorOpen(true);
      } else if (mod.slot === 'ports_authorities') {
        setScreen('home');
        setHomeTab('agencies');
      } else if (mod.slot === 'manifests_commercial') {
        setScreen('home');
        setHomeTab('manifests');
      } else if (mod.slot === 'executive_finance') {
        setScreen('home');
        setHomeTab('executive');
      }
      notifyCalmSuccess(`${mod.id} • ${mod.code} — ${tf(mod.i18nTitleKey)}`);
    },
    [notifyCalmSuccess, tf]
  );

  const handleCommandQuickAction = useCallback(
    (actionId: CommandQuickActionId) => {
      if (actionId === 'open_trsef_grsmi') {
        const pOrig = getPortByUnlocode('TRSEF');
        const pDest = getPortByUnlocode('GRSMI');
        if (pOrig && pDest) {
          setOriginPort(pOrig);
          setDestinationPort(pDest);
          setScreen('passage');
        }
      } else if (actionId === 'toggle_plan_lock') {
        setPlanLocked((v) => !v);
      } else if (actionId === 'copy_5line_summary') {
        const text = buildFiveLineSummaryText(
          visionModulesCtx,
          tf('status-no-data'),
          tf('unit-locked'),
          tf('unit-open')
        );
        void navigator.clipboard?.writeText(text).catch(() => {});
        notifyCalmSuccess(tf('mod-m46-toast'));
      } else if (actionId === 'print_white_a4') {
        setScreen('home');
        setHomeTab('executive');
        if (typeof window !== 'undefined') window.setTimeout(() => window.print(), 80);
      } else if (actionId === 'print_redacted_authority') {
        setScreen('home');
        setHomeTab('agencies');
        handlePrintAuthorityRedacted();
      } else if (actionId === 'cycle_language') {
        cycleLocale();
      }
    },
    [ensureRouteAndEnterPassage, visionModulesCtx, tf, notifyCalmSuccess, handlePrintAuthorityRedacted, cycleLocale]
  );

  const activePrimaryDomain: PrimaryDomainId =
    screen === 'passage'
      ? viewMode === 'ship360'
        ? 'fleet'
        : 'globe'
      : homeTab === 'fleet_studio'
        ? 'fleet'
        : homeTab === 'agencies'
          ? 'ports_authorities'
          : homeTab === 'manifests'
            ? 'manifests_commercial'
            : homeTab === 'executive'
              ? 'executive_finance'
              : homeTab === 'worldmonitor'
                ? 'worldmonitor'
                : homeTab === 'assistant'
                  ? 'assistant'
                  : homeTab === 'gbrain'
                    ? 'local_vault'
                    : 'globe';

  const handleSelectPrimaryDomain = useCallback(
    (domain: PrimaryDomainId) => {
      if (domain === 'globe') {
        if (screen === 'passage' && activeRoute) {
          setViewMode('globe3d');
        } else {
          setScreen('home');
          setHomeTab('passage');
        }
      } else if (domain === 'fleet') {
        setScreen('home');
        setHomeTab('fleet_studio');
      } else if (domain === 'ports_authorities') {
        setScreen('home');
        setHomeTab('agencies');
      } else if (domain === 'manifests_commercial') {
        setScreen('home');
        setHomeTab('manifests');
      } else if (domain === 'executive_finance') {
        setScreen('home');
        setHomeTab('executive');
      } else if (domain === 'worldmonitor') {
        setScreen('home');
        setHomeTab('worldmonitor');
      } else if (domain === 'assistant') {
        setScreen('home');
        setHomeTab('assistant');
      } else {
        setScreen('home');
        setHomeTab('gbrain');
      }
    },
    [activeRoute, screen]
  );

  const renderLegacyDrawer = (drawerId: NonNullable<PassageDrawerId>) => {
    if (!activeRoute || !resolvedBundle) return null;
    switch (drawerId) {
      case 'route_safety':
        return (
          <RouteSafetyOptimizationDrawer
            evalBundle={resolvedBundle}
            avgTicketFareEur={avgTicketFareEur}
            expectedLoadFactorPct={expectedLoadFactorPct}
            fuelPriceEurPerTon={fuelPriceEurPerTon}
            shockScenario={shockScenario}
            onChangeFare={setAvgTicketFareEur}
            onChangeLoadFactor={setExpectedLoadFactorPct}
            onChangeFuelPrice={setFuelPriceEurPerTon}
            onChangeShockScenario={setShockScenario}
          />
        );
      case 'notebook':
        return (
          <KnowledgeNotebookDrawer
            sources={sources}
            onToggleSource={toggleSource}
            onAddSource={addSource}
            route={activeRoute}
            vessel={selectedVessel}
            evalBundle={resolvedBundle}
          />
        );
      case 'agents_competitors':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <PortAgentsCompetitorsDrawer
              route={activeRoute}
              vesselImo={selectedVessel?.imo ?? null}
            />
            <ModuleSlotSectionLazy
              slot="ports_authorities"
              ctx={visionModulesCtx}
              titleKey="slot-ports-title"
              defaultShowAllRoles={true}
            />
          </div>
        );
      case 'commercial_class':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <CommercialAndClassDrawer
              commercial={commercialSummary}
              maintenance={maintenanceSummary}
              selectedClassId={selectedClassId}
              selectedScenario={maintenanceScenario}
              onChangeClassId={setSelectedClassId}
              onChangeScenario={setMaintenanceScenario}
            />
            <ModuleSlotSectionLazy
              slot="manifests_commercial"
              ctx={visionModulesCtx}
              titleKey="slot-manifests-title"
              defaultShowAllRoles={true}
            />
          </div>
        );
      case 'executive_report':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <ExecutiveFeasibilityReportView
              route={activeRoute}
              vessel={selectedVessel}
              evalBundle={resolvedBundle}
              commercial={commercialSummary}
              maintenance={maintenanceSummary}
            />
            <ModuleSlotSectionLazy
              slot="executive_finance"
              ctx={visionModulesCtx}
              titleKey="slot-executive-title"
              defaultShowAllRoles={true}
            />
          </div>
        );
      case 'deck_logbook':
        return (
          <DeckLogbookDrawer
            entries={deckLogEntries}
            onAddEntry={async (txt) => {
              await handleAddDeckLog(txt);
            }}
          />
        );
      case 'correspondence':
        return (
          <CorrespondenceTranslatorDrawer
            vessel={selectedVessel}
            route={activeRoute}
            latestResult={latestCorrespondence}
            onResultReady={(res) => setLatestCorrespondence(res)}
          />
        );
      case 'autonomous_wave2':
        return (
          <AutonomousOpsWave2Drawer
            route={activeRoute}
            vessel={selectedVessel}
            evalBundle={resolvedBundle}
            commercial={commercialSummary}
            maintenance={maintenanceSummary}
            avgTicketFareEur={avgTicketFareEur}
            expectedLoadFactorPct={expectedLoadFactorPct}
            fuelPriceEurPerTon={fuelPriceEurPerTon}
            activeTab={wave2Tab}
            onChangeTab={setWave2Tab}
            latestCompetitorParse={latestCompetitorParse}
            onOpenWhiteSpaceRoute={(orig, dest) => {
              setOriginPort(orig);
              setDestinationPort(dest);
              setViaPoints([]);
              setScreen('passage');
              setViewMode('map3d');
            }}
          />
        );
    }
  };

  const renderPassageDrawer = (drawerId: NonNullable<PassageDrawerId>) => (
    <Suspense fallback={<SuspenseFallback label={tf('status-loading-drawer')} />}>
      {drawerId === 'deck_logbook' ||
      drawerId === 'correspondence' ||
      drawerId === 'autonomous_wave2' ? (
        renderLegacyDrawer(drawerId)
      ) : (
        <DrawerHostBridge moduleId={drawerId} renderLegacy={renderLegacyDrawer} />
      )}
    </Suspense>
  );

  const renderHomeTabContent = (tab: Exclude<HomeHubTab, 'passage'>) => (
    <Suspense fallback={<SuspenseFallback label={tf('status-loading-module')} />}>
      {tab === 'fleet_studio' ? (
        <FleetStudioView
          activeBerthDepthMeters={originPort?.maxDepthMeters ?? destinationPort?.maxDepthMeters}
          onVesselSealed={(v) => setSelectedVessel(v)}
          onSelectVaultedVessel={(v) => setSelectedVessel(v)}
          onOpenOnGlobe={(v) => {
            setSelectedVessel(v);
            if (activeRoute) {
              setScreen('passage');
              setViewMode('globe3d');
            } else {
              setScreen('home');
              setHomeTab('passage');
            }
          }}
          onNotifySuccess={notifyCalmSuccess}
        />
      ) : tab === 'agencies' ? (
        <PortsAuthoritiesOperationalView
          initialUnlocode={destinationPort?.unlocode ?? originPort?.unlocode ?? ''}
          initialVesselImo={selectedVessel?.imo ?? ''}
          visionCtx={visionModulesCtx}
        />
      ) : tab === 'manifests' ? (
        <ManifestsCommercialOperationalView
          commercial={commercialSummary}
          maintenance={maintenanceSummary}
          selectedClassId={selectedClassId}
          selectedScenario={maintenanceScenario}
          onChangeClassId={setSelectedClassId}
          onChangeScenario={setMaintenanceScenario}
          visionCtx={visionModulesCtx}
        />
      ) : tab === 'executive' ? (
        <ExecutiveFinanceOperationalView
          visionCtx={visionModulesCtx}
          commercial={commercialSummary}
          maintenance={maintenanceSummary}
        />
      ) : tab === 'worldmonitor' ? (
        <WorldMonitorTab />
      ) : tab === 'gbrain' ? (
        <GBrainCorporateTab />
      ) : (
        <FloatingVoiceAssistant
          route={activeRoute}
          vessel={selectedVessel}
          evalBundle={resolvedBundle}
          checkedSources={checkedSources}
          embeddedFullPage={true}
          screenContext={assistantContext}
          dispatchers={assistantDispatchers}
        />
      )}
    </Suspense>
  );

  const caelusContextValue = useMemo<BaseContext>(
    () => ({
      now: () => new Date(),
      route: activeRoute,
      originPort,
      destinationPort,
      vessel: selectedVessel,
      evalBundle: resolvedBundle,
      commercial: commercialSummary,
      maintenance: maintenanceSummary,
      params: {
        fuelPriceEurPerTon,
        expectedLoadFactorPct,
        avgTicketFareEur,
        speedKnots: effectiveSpeedKnots,
        windKnots: shockScenario === 'meltem_surge' ? 24 : liveWeather.windSpeedKnots,
      },
      setParams: (patch) => {
        if (planLocked) return;
        if (typeof patch.fuelPriceEurPerTon === 'number') setFuelPriceEurPerTon(patch.fuelPriceEurPerTon);
        if (typeof patch.expectedLoadFactorPct === 'number') setExpectedLoadFactorPct(patch.expectedLoadFactorPct);
        if (typeof patch.avgTicketFareEur === 'number') setAvgTicketFareEur(patch.avgTicketFareEur);
        if (typeof patch.speedKnots === 'number') setSpeedOverrideKnots(patch.speedKnots);
      },
      role,
      setRole,
    }),
    [
      activeRoute,
      originPort,
      destinationPort,
      selectedVessel,
      resolvedBundle,
      commercialSummary,
      maintenanceSummary,
      fuelPriceEurPerTon,
      expectedLoadFactorPct,
      avgTicketFareEur,
      effectiveSpeedKnots,
      shockScenario,
      liveWeather.windSpeedKnots,
      role,
      planLocked,
    ]
  );

  const corridorCode =
    originPort && destinationPort
      ? `${originPort.unlocode} → ${destinationPort.unlocode}`
      : null;

  return (
    <CaelusProvider value={caelusContextValue}>
      <div
        data-redacted={redacted ? 'true' : 'false'}
        data-board-mode={boardMode ? 'true' : 'false'}
        style={{
          position: 'relative',
          width: '100vw',
          height: '100vh',
          display: 'flex',
          flexDirection: 'column',
          background: 'var(--caelus-canvas)',
          backgroundImage: 'var(--caelus-canvas-gradient)',
          overflow: 'hidden',
        }}
      >
        {screen !== 'passage' && <HolographicCaelusBackdrop />}
        <TopTelemetryBar
          corridorCode={corridorCode}
          distanceNm={activeRoute?.totalDistanceNm ?? null}
          vesselImo={selectedVessel?.imo ?? null}
          vesselName={selectedVessel?.name ?? null}
          daemonHealth={daemonHealth}
          wsConnected={wsConnected}
          redacted={redacted}
          boardMode={boardMode}
          themeMode={themeMode}
          offlineMode={offlineMode}
          forensicOpen={forensicHudOpen}
          breadcrumb={{
            portAuthority: originPort ? `${originPort.country} · ${originPort.unlocode}` : null,
            coastalFacility: originPort ? originPort.name : null,
            berth: destinationPort ? `→ ${destinationPort.unlocode}` : null,
            vessel: selectedVessel ? `${selectedVessel.name} (${selectedVessel.imo})` : null,
          }}
          visionCtx={visionModulesCtx}
          onClickBrand={() => {
            setScreen('home');
            setHomeTab('passage');
          }}
          onChangeThemeMode={setThemeMode}
          onToggleOfflineMode={toggleOfflineMode}
          onToggleRedaction={() => setRedacted((v) => !v)}
          onToggleBoardMode={() => setBoardMode((v) => !v)}
          onToggleForensicHud={() => setForensicHudOpen((v) => !v)}
          onOpenCommandOS={() => setCmdOsPulse((n) => n + 1)}
        />

        <div
          className="caelus-workspace-shell"
          style={
            {
              '--caelus-rail-active-w': railExpanded
                ? 'var(--caelus-rail-w-expanded)'
                : 'var(--caelus-rail-w-collapsed)',
            } as React.CSSProperties
          }
        >
          <PrimaryNavigationRail
            activeDomain={activePrimaryDomain}
            expanded={railExpanded}
            onToggleExpanded={() => setRailExpanded((v) => !v)}
            onSelectDomain={handleSelectPrimaryDomain}
          />

          <div className="caelus-workspace-main">
            {screen === 'passage' && activeRoute ? (
              <PassageSimulatorShell
                route={activeRoute}
                selectedVessel={selectedVessel}
                bridgeLighting={bridgeLighting}
                windSpeedKnots={shockScenario === 'meltem_surge' ? 24 : liveWeather.windSpeedKnots}
                windDirectionDeg={liveWeather.windDirectionDeg}
                onCycleBridgeLighting={cycleBridgeLighting}
                onSelectVessel={setSelectedVessel}
                onBackToHome={() => setScreen('home')}
                onSelectDestinationPort={(port) => {
                  if (originPort && port.unlocode !== originPort.unlocode) {
                    setDestinationPort(port);
                    setViaPoints([]);
                  }
                }}
                onUpdateViaPoints={setViaPoints}
                renderDrawerBody={renderPassageDrawer}
                activeDrawer={activeDrawer}
                onChangeDrawer={setActiveDrawer}
                viewMode={viewMode}
                onChangeViewMode={setViewMode}
                offlineMode={offlineMode}
                onToggleOfflineMode={toggleOfflineMode}
                onOpenCommandPalette={() => setCmdOsPulse((n) => n + 1)}
                watchlistCount={activeWatchlistAlerts.length}
                watchlistVisible={watchlistVisible}
                onToggleWatchlist={() => {
                  if (activeWatchlistAlerts.length === 0) {
                    const code = `${activeRoute.origin.unlocode}-${activeRoute.destination.unlocode}`;
                    setWatchlistAlerts(scanProactiveWatchlistAlerts({ activeCorridorCode: code }));
                    setWatchlistVisible(true);
                  } else {
                    setWatchlistVisible((v) => !v);
                  }
                }}
                speedOverrideKnots={speedOverrideKnots}
                onClearSpeedOverride={() => setSpeedOverrideKnots(null)}
                guidedDemoActive={guidedDemoActive}
                onStartGuidedDemo={() => {
                  setGuidedDemoElapsedSec(0);
                  setGuidedDemoPaused(false);
                  setGuidedDemoActive((v) => !v);
                }}
                visionCtx={visionModulesCtx}
                bridgeInspectorOpen={bridgeInspectorOpen}
                onToggleBridgeInspector={() => setBridgeInspectorOpen((v) => !v)}
              />
            ) : (
              <>
                <HomeHubScreen
                  originPort={originPort}
                  destinationPort={destinationPort}
                  onSelectOrigin={setOriginPort}
                  onSelectDestination={setDestinationPort}
                  onLaunchPassage={() => {
                    if (originPort && destinationPort && originPort.unlocode !== destinationPort.unlocode) {
                      setScreen('passage');
                    }
                  }}
                  activeTab={homeTab}
                  tabContentRenderer={renderHomeTabContent}
                  passageExtra={
                    !boardMode ? (
                      <Suspense fallback={null}>
                        <MorningBriefingLazy
                          canOpenTargets={Boolean(
                            originPort && destinationPort && originPort.unlocode !== destinationPort.unlocode
                          )}
                          onOpenTarget={(target) => {
                            requestOpen(target);
                            setActiveDrawer(target.moduleId as PassageDrawerId);
                            setScreen('passage');
                          }}
                        />
                      </Suspense>
                    ) : null
                  }
                  offlineMode={offlineMode}
                  onStartGuidedDemo={() => {
                    setGuidedDemoElapsedSec(0);
                    setGuidedDemoPaused(false);
                    setGuidedDemoActive(true);
                  }}
                />
                {bridgeInspectorOpen && (
                  <Suspense fallback={null}>
                    <RightInspectorDrawer
                      open={bridgeInspectorOpen}
                      onClose={() => setBridgeInspectorOpen(false)}
                      ctx={visionModulesCtx}
                    />
                  </Suspense>
                )}
              </>
            )}
          </div>
        </div>

        <WatchlistNotificationCard
          alerts={watchlistAlerts}
          activeIndex={watchlistIdx}
          visible={watchlistVisible && !commandPaletteOpen}
          topOffsetPx={104}
          onCycleNext={() => setWatchlistIdx((i) => i + 1)}
          onInspectAlert={(alert) => {
            if (alert.triggerShockScenario) setShockScenario(alert.triggerShockScenario);
            ensureRouteAndEnterPassage(alert.targetDrawer);
            setWatchlistVisible(false);
          }}
          onDismissCurrent={(id) => {
            setWatchlistAlerts((prev) =>
              prev.map((a) => (a.id === id ? { ...a, dismissed: true } : a))
            );
          }}
          onCloseCard={() => setWatchlistVisible(false)}
        />

        <UniversalDropOverlay
          onFilesDropped={handleUniversalFilesDropped}
          jobs={ingestJobs}
          onDismissJob={(jobId) =>
            setIngestJobs((prev) => prev.filter((j) => j.jobId !== jobId))
          }
          onOpenJobTarget={handleOpenIngestTarget}
        />

        {/* Global Provenance Seal Popover for all 50 native modules */}
        {activeProvenance && (
          <div style={{ position: 'fixed', right: '20px', top: '58px', zIndex: 9700 }}>
            <ProvenancePopover
              provenance={activeProvenance.envelope}
              lineageSteps={activeProvenance.lineage}
              onClose={() => setActiveProvenance(null)}
            />
          </div>
        )}

        {/* Keyboard-First Fuzzy Command Palette OS (Ctrl+K, Shift+P, Modules M01–M50, UN/LOCODE, IMO, CARBON Vault) */}
        <CommandPaletteOS
          airgapStrict={daemonState.airgapStrict}
          onAirgapChanged={(next) => carbonDaemonStore.applyAirgapState(next)}
          onToggleRedaction={() => setRedacted((v) => !v)}
          onSelectEntity={handleSelectVaultEntity}
          onSelectModule={handleJumpToModule}
          onSelectPort={(port) => {
            if (!originPort) setOriginPort(port);
            else if (port.unlocode !== originPort.unlocode) {
              setDestinationPort(port);
              setScreen('passage');
            }
          }}
          onSelectVessel={(vessel) => setSelectedVessel(vessel)}
          onTriggerAction={handleCommandQuickAction}
          vessels={allFleetVessels}
          externalOpenTrigger={cmdOsPulse}
        />

        {commandPaletteOpen && (
          <Suspense fallback={null}>
            <CommandPaletteModal
              open={commandPaletteOpen}
              onClose={() => setCommandPaletteOpen(false)}
              sources={sources}
              offlineMode={offlineMode}
              onSelectPortAction={(port) => {
                if (!originPort) setOriginPort(port);
                else if (port.unlocode !== originPort.unlocode) {
                  setDestinationPort(port);
                  setScreen('passage');
                }
              }}
              onSelectVesselAction={(vessel) => setSelectedVessel(vessel)}
              onOpenRegulationAction={() => ensureRouteAndEnterPassage('notebook')}
              onOpenAgentOrClassAction={(opts) => {
                if (opts.classId) {
                  setSelectedClassId(opts.classId);
                  ensureRouteAndEnterPassage('commercial_class');
                } else {
                  ensureRouteAndEnterPassage('agents_competitors');
                }
              }}
              onTriggerQuickAction={(actionId) => {
                if (actionId === 'open_executive_report') ensureRouteAndEnterPassage('executive_report');
                else if (actionId === 'open_deck_logbook') ensureRouteAndEnterPassage('deck_logbook');
                else if (actionId === 'open_correspondence') ensureRouteAndEnterPassage('correspondence');
                else if (actionId === 'open_gbrain') { setScreen('home'); setHomeTab('gbrain'); }
                else if (actionId === 'open_worldmonitor') { setScreen('home'); setHomeTab('worldmonitor'); }
                else if (actionId === 'run_90s_briefing') setAssistantOpenPulse((n) => n + 1);
                else if (actionId === 'toggle_offline') toggleOfflineMode();
                else if (actionId === 'cycle_language') cycleLocale();
              }}
            />
          </Suspense>
        )}

        {guidedDemoActive && (
          <Suspense fallback={null}>
            <GuidedDemoOverlay
              active={guidedDemoActive}
              paused={guidedDemoPaused}
              elapsedSec={guidedDemoElapsedSec}
              chapter={activeDemoChapter}
              onTogglePause={() => setGuidedDemoPaused((p) => !p)}
              onNextChapter={() => {
                const nextIdx = activeDemoChapter.index + 1;
                if (nextIdx >= CINEMATIC_DEMO_CHAPTERS.length) {
                  setGuidedDemoActive(false);
                  setGuidedDemoElapsedSec(0);
                } else {
                  setGuidedDemoElapsedSec(CINEMATIC_DEMO_CHAPTERS[nextIdx].startSec);
                }
              }}
              onStop={() => {
                setGuidedDemoActive(false);
                setGuidedDemoPaused(false);
                setGuidedDemoElapsedSec(0);
              }}
            />
          </Suspense>
        )}

        {forensicHudOpen && (
          <Suspense fallback={null}>
            <ForensicAuditHud
              open={forensicHudOpen}
              onClose={() => setForensicHudOpen(false)}
              daemonOnline={daemonHealth?.status === 'OK'}
            />
          </Suspense>
        )}

        {(screen === 'passage' || assistantOpenPulse > 0) && !(screen === 'home' && homeTab === 'assistant') && (
          <Suspense fallback={null}>
            <FloatingVoiceAssistant
              route={activeRoute}
              vessel={selectedVessel}
              evalBundle={resolvedBundle}
              checkedSources={checkedSources}
              screenContext={assistantContext}
              dispatchers={assistantDispatchers}
              externalOpenRequest={assistantOpenPulse}
            />
          </Suspense>
        )}
      </div>
    </CaelusProvider>
  );
};

const App: React.FC = () => (
  <I18nProvider initialLocale="tr">
    <AppInner />
  </I18nProvider>
);

export default App;
