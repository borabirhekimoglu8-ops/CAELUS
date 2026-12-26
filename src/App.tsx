import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { readModuleParam } from './components/operationalModules';
import { standardViewWord } from './components/standardViewWord';
import { requestOpen } from './screens/navigation';
import {
  applyThemeModeToDom,
  readInitialThemeMode,
  type AppThemeMode,
} from './styles/themeMode';
import { CaelusProvider } from './platform/CaelusContext';
import { type BaseContext, type RoleId } from './platform/types';
import { HomeHubScreen, type HomePanelRequest } from './components/HomeHubScreen';
import { revealWhenMounted } from './lib/revealWhenMounted';
import { HolographicCaelusBackdrop } from './components/HolographicCaelusBackdrop';
import { PassageSimulatorShell } from './components/PassageSimulatorShell';
import { CommandPaletteOS, type CommandQuickActionId } from './components/command/CommandPaletteOS';
import {
  formatClockForTimeZone,
  formatUserDepth,
  formatUserDistance,
  formatUserSpeed,
  resolveShipPortIanaAsync,
} from './domain/preferences/userRegionalPrefs';
import { useUserRegionalPrefs } from './domain/preferences/useUserRegionalPrefs';
import type { BridgeNightTelemetrySnapshot } from './components/bridge/BridgeNightModeView';
import { readBrowserFeatureFlags } from './domain/flags/featureFlags';
import { keepPortLimits, withOwnLimits, type OwnPortLimits } from './domain/ports/ownPortLimits';
import { keepShipFigures, withOwnFigures, type ShipFigures } from './domain/fleet/ownShipFigures';
import { isModulePage, opensAsPage, readWorkPage, workPageHash, type WorkPageId } from './domain/navigation/workPage';
import type { FramePlace, WorkScreenId } from './domain/navigation/workScreens';
import {
  activeCompanyBrandStore,
  applyWhiteLabelToDom,
  clearWhiteLabelFromDom,
  type CompanyWhiteLabelBrand,
} from './domain/company/whiteLabelTheme';
import { emitCoreFaceEvent } from './domain/oceanIntro/coreFaceEvents';
import { DelayedOceanLoadFallback } from './components/ocean/DelayedOceanLoadFallback';
import {
  applyAccessibilityPrefsToDom,
  readAccessibilityPrefs,
  type AccessibilityPrefs,
} from './theme/accessibilityPrefs';
import {
  k7SurfaceHash,
  readNavRecents,
  readStoredMenuPersona,
  recordNavRecent,
  resolveMenuPersona,
  writeStoredMenuPersona,
  type MenuPersonaId,
  type NavRecentEntry,
  type PrimaryDomainId,
} from './domain/navigation/menuModel';
import { ProvenancePopover } from './components/ui/ProvenancePopover';
import { CaelusErrorBoundary } from './components/ui/CaelusErrorBoundary';
import { getPortByUnlocode, VERIFIED_MARITIME_PORTS, type MaritimePort } from './data/portsRegistry';
import { parseCoreDeterministicIntent } from './domain/coreBar/coreQueryRouter';
import type { SeferSubViewId } from './components/objects/SeferWorkspaceHeader';
import type { CoreScreenContextPayload } from './components/ui/AskCoreContextButton';
import {
  fetchVerifiedVesselByImo,
  resolveVesselPhotoAutonomous,
  type ClassificationSocietyId,
  type VerifiedImoVessel,
} from './data/imoVesselsRegistry';
import { I18nProvider, readStoredUserLocale, useI18n } from './i18n';
import {
  applyLightingThemeToDom,
  detectSystemColorScheme,
  readInitialLightingPreference,
  resolveLightingTheme,
  type HomeHubTab,
  type LightingThemePreference,
  type PassageDrawerId,
  type SceneViewMode,
} from './theme/caelusPalette';
import {
  applyBridgePaletteToDocument,
  type BridgeLightingMode,
} from './theme/ecdisPalettes';
import { applyHonestWaveClause, useRouteWeather } from './world/route/routeWeather';
import type { ComputedSeaRoute } from './routing/maritimeSeaRouter';
import {
  computeMaritimeSeaRouteAsync,
} from './routing/seaRouteWorkerBridge';
import { isNoSeaRoute, type RouteState } from './routing/noSeaRoute';
import {
  emptySpeedCostReport,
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
  createEd25519DeckLogEntry,
  type Ed25519DeckLogEntry,
} from './voice/OfflineVoiceDeckLogbook';
import { readDeckLog, writeDeckLog } from './voice/deckLogStore';
import { pickLocaleText } from './i18n/activeLocale';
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
import type { IngestProgressEvent, UniversalIngestOutcome } from './ingestion/universalDocumentIngestor';
import type {
  AssistantActionDispatchers,
  AssistantScreenContext,
} from './voice/dualBrainAssistant';
import type { Wave2HubTab } from './components/AutonomousOpsWave2Drawer';
import {
  carbonDaemonStore,
  useCarbonDaemonStore,
} from './modules/carbonDaemonStore';
import {
  buildFiveLineSummaryText,
  mapOperationalRoleToPlatformRole,
  mapPlatformRoleToOperationalRole,
  type RegisteredVisionModuleMetadata as RegisteredVisionModule,
} from './modules/roleUtils';
import { hasKnownDraft } from './components/route/vesselDraft';
import { isTauriRuntime } from './platform/dataAccess';
import {
  isAndroidTauriRuntime,
  registerAndroidBackHandler,
  syncMobilePlatformDomAttributes,
} from './platform/mobilePlatform';
import {
  getNativeBridgeWindowState,
  getNativeWindowState,
  isBridgeWindowHash,
  openNativeBridgeWindow,
  pushNativeBridgeTelemetry,
  readBridgeAlwaysOnTopPref,
  setNativeAlwaysOnTop,
  setNativeFullscreen,
} from './platform/nativeWindow';
import { startDesktopAlertsPoller } from './platform/desktopAlertsBridge';
import { loadAllShipCertificates } from './data/browserCertificateStore';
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
const FleetHorizon = lazy(() => import('./screens/fleet/FleetHorizon').then((m) => ({ default: m.FleetHorizon })));
const FleetStudioView = lazy(() =>
  import('./views/FleetStudio/FleetStudioView').then((m) => ({ default: m.FleetStudioView }))
);
const CarbonAppShell = lazy(() =>
  import('./ui/layout/AppShell').then((m) => ({ default: m.AppShell }))
);
const MaritimeMapSceneLazy = lazy(() =>
  import('./map/MaritimeMapScene').then((m) => ({ default: m.MaritimeMapScene }))
);
const ShipStudio360Lazy = lazy(() =>
  import('./three/ShipStudio360').then((m) => ({ default: m.ShipStudio360 }))
);
const ForensicAuditHud = lazy(() =>
  import('./components/hud/ForensicAuditHud').then((m) => ({ default: m.ForensicAuditHud }))
);
const WatchlistNotificationCardLazy = lazy(() =>
  import('./components/WatchlistNotificationCard').then((m) => ({
    default: m.WatchlistNotificationCard,
  }))
);
const DroppedDocumentReviewLazy = lazy(() =>
  import('./components/documents/DroppedDocumentReview').then((m) => ({ default: m.DroppedDocumentReview }))
);
const RouteAlternativesDrawerLazy = lazy(() =>
  import('./components/routing/RouteAlternativesDrawer').then((m) => ({ default: m.RouteAlternativesDrawer }))
);
const CrisisRoomDrawerLazy = lazy(() =>
  import('./components/crisis/CrisisRoomDrawer').then((m) => ({ default: m.CrisisRoomDrawer }))
);
const CompareDrawerLazy = lazy(() =>
  import('./components/compare/CompareDrawer').then((m) => ({ default: m.CompareDrawer }))
);
const FuelEmissionsDrawerLazy = lazy(() =>
  import('./components/emissions/FuelEmissionsDrawer').then((m) => ({ default: m.FuelEmissionsDrawer }))
);
const UniversalDropOverlayLazy = lazy(() =>
  import('./components/UniversalDropOverlay').then((m) => ({ default: m.UniversalDropOverlay }))
);
const BulletinMiniPlayerLazy = lazy(() =>
  import('./components/BulletinMiniPlayer').then((m) => ({ default: m.BulletinMiniPlayer }))
);
const HorizonFrameLazy = lazy(() =>
  import('./components/frame/HorizonFrame').then((m) => ({ default: m.HorizonFrame }))
);
const CaptainVoiceModeLazy = lazy(() =>
  import('./components/bridge/CaptainVoiceMode').then((m) => ({ default: m.CaptainVoiceMode }))
);
const BridgeNightModeViewLazy = lazy(() =>
  import('./components/bridge/BridgeNightModeView').then((m) => ({
    default: m.BridgeNightModeView,
  }))
);
const StandaloneBridgeWindowLazy = lazy(() =>
  import('./components/bridge/StandaloneBridgeWindow').then((m) => ({
    default: m.StandaloneBridgeWindow,
  }))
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
const StraitsTrafficView = lazy(() =>
  import('./views/Straits/StraitsTrafficView').then((m) => ({ default: m.StraitsTrafficView }))
);
const MarketWatchView = lazy(() =>
  import('./views/MarketWatch/MarketWatchView').then((m) => ({ default: m.MarketWatchView }))
);
const GBrainCorporateTab = lazy(() =>
  import('./components/GBrainCorporateTab').then((m) => ({ default: m.GBrainCorporateTab }))
);
const CaelusSeaLazy = lazy(() =>
  import('./components/caelus/CaelusSea').then((m) => ({ default: m.CaelusSea }))
);
const FloatingVoiceAssistant = lazy(() =>
  import('./components/FloatingVoiceAssistant').then((m) => ({ default: m.FloatingVoiceAssistant }))
);
const V7LivingMindHubLazy = lazy(() =>
  import('./components/v7/V7LivingMindHub').then((m) => ({ default: m.V7LivingMindHub }))
);
const GuidedDemoOverlay = lazy(() =>
  import('./components/GuidedDemoOverlay').then((m) => ({ default: m.GuidedDemoOverlay }))
);
const DrawerHostBridge = lazy(() =>
  Promise.all([import('./screens/DrawerHost'), import('./screens/legacyContext')]).then(([dh, lc]) => {
    const Wrapped: React.FC<{
      moduleId: NonNullable<PassageDrawerId>;
      renderLegacy: (id: NonNullable<PassageDrawerId>) => React.ReactNode;
    }> = ({ moduleId, renderLegacy }) => (
      <lc.LegacyRenderContext.Provider value={(m) => renderLegacy(m as NonNullable<PassageDrawerId>)}>
        <dh.DrawerHost moduleId={moduleId} />
      </lc.LegacyRenderContext.Provider>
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
const ManifestCheckPanel = lazy(() =>
  import('./components/ManifestCheckPanel').then((m) => ({
    default: m.ManifestCheckPanel,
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
const LettersPageLazy = lazy(() =>
  import('./screens/horizon/LettersPage').then((m) => ({ default: m.LettersPage }))
);
const DeckLogPageLazy = lazy(() =>
  import('./screens/horizon/DeckLogPage').then((m) => ({ default: m.DeckLogPage }))
);
const CrewPageLazy = lazy(() => import('./screens/horizon/CrewPage').then((m) => ({ default: m.CrewPage })));
const ModulePageLazy = lazy(() => import('./screens/horizon/ModulePage').then((m) => ({ default: m.ModulePage })));
const ChannelsScreenLazy = lazy(() => import('./screens/horizon/ChannelsScreen').then((m) => ({ default: m.ChannelsScreen })));
const SafetyScreenLazy = lazy(() => import('./screens/horizon/SafetyScreen').then((m) => ({ default: m.SafetyScreen })));
const RivalsScreenLazy = lazy(() => import('./screens/horizon/RivalsScreen').then((m) => ({ default: m.RivalsScreen })));
const ReportScreenLazy = lazy(() => import('./screens/horizon/ReportScreen').then((m) => ({ default: m.ReportScreen })));
const NotebookScreenLazy = lazy(() => import('./screens/horizon/NotebookScreen').then((m) => ({ default: m.NotebookScreen })));
const AgentsPageLazy = lazy(() => import('./screens/horizon/AgentsPage').then((m) => ({ default: m.AgentsPage })));
const FuelPageLazy = lazy(() => import('./screens/horizon/FuelPage').then((m) => ({ default: m.FuelPage })));
const ComparePageLazy = lazy(() => import('./screens/horizon/ComparePage').then((m) => ({ default: m.ComparePage })));
const RouteOptionsPageLazy = lazy(() => import('./screens/horizon/RouteOptionsPage').then((m) => ({ default: m.RouteOptionsPage })));
const VoyageStartPageLazy = lazy(() => import('./screens/horizon/VoyageStartPage').then((m) => ({ default: m.VoyageStartPage })));
const StraitsPageLazy = lazy(() => import('./screens/horizon/StraitsPage').then((m) => ({ default: m.StraitsPage })));
const SeaMapPageLazy = lazy(() => import('./screens/horizon/SeaMapPage').then((m) => ({ default: m.SeaMapPage })));
const PassagePageLazy = lazy(() => import('./screens/horizon/PassagePage').then((m) => ({ default: m.PassagePage })));
const CompanyPageLazy = lazy(() => import('./screens/horizon/CompanyPage').then((m) => ({ default: m.CompanyPage })));
const MarketPageLazy = lazy(() => import('./screens/horizon/MarketPage').then((m) => ({ default: m.MarketPage })));
const SettingsPageLazy = lazy(() => import('./screens/horizon/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const DataStatusPageLazy = lazy(() => import('./screens/horizon/DataStatusPage').then((m) => ({ default: m.DataStatusPage })));
const VerificationPageLazy = lazy(() => import('./screens/horizon/VerificationPage').then((m) => ({ default: m.VerificationPage })));
const ExportsPageLazy = lazy(() => import('./screens/horizon/ExportsPage').then((m) => ({ default: m.ExportsPage })));
const FieldModePageLazy = lazy(() => import('./screens/horizon/FieldModePage').then((m) => ({ default: m.FieldModePage })));
const DemoPageLazy = lazy(() => import('./screens/horizon/DemoPage').then((m) => ({ default: m.DemoPage })));
const HowItWorksPageLazy = lazy(() => import('./screens/horizon/HowItWorksPage').then((m) => ({ default: m.HowItWorksPage })));
const DesignSystemPageLazy = lazy(() => import('./screens/horizon/DesignSystemPage').then((m) => ({ default: m.DesignSystemPage })));
const GazettePageLazy = lazy(() => import('./screens/horizon/GazettePage').then((m) => ({ default: m.GazettePage })));
const GaugesPageLazy = lazy(() =>
  import('./screens/horizon/GaugesPage').then((m) => ({ default: m.GaugesPage }))
);
const VaultPageLazy = lazy(() =>
  import('./screens/horizon/VaultPage').then((m) => ({ default: m.VaultPage }))
);
const DayEndPageLazy = lazy(() =>
  import('./screens/horizon/DayEndPage').then((m) => ({ default: m.DayEndPage }))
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
const OceanIntroOverlayLazy = lazy(() =>
  import('./components/ocean/OceanIntroOverlay').then((m) => ({
    default: m.OceanIntroOverlay,
  }))
);

const SuspenseFallback: React.FC<{ label?: string; oceanEnabled?: boolean }> = ({
  label,
  oceanEnabled = true,
}) => {
  const { tf } = useI18n();
  return (
    <DelayedOceanLoadFallback
      oceanEnabled={oceanEnabled}
      label={label ?? tf('status-loading-module')}
    />
  );
};

const PATH_TO_HOME_TAB: Record<string, HomeHubTab> = {
  '/': 'passage',
  '/home': 'passage',
  '/fleet': 'fleet_studio',
  '/agencies': 'agencies',
  '/marketplace': 'agencies',
  '/inbox': 'agencies',
  '/manifests': 'manifests',
  '/executive': 'executive',
  '/worldmonitor': 'worldmonitor',
  '/straits': 'worldmonitor',
  '/network': 'worldmonitor',
  '/market': 'market_watch',
  '/vault': 'gbrain',
  '/assistant': 'assistant',
  '/core': 'assistant',
  '/v7': 'assistant',
};

const HOME_TAB_TO_PATH: Record<HomeHubTab, string> = {
  passage: '/',
  fleet_studio: '/fleet',
  agencies: '/agencies',
  manifests: '/manifests',
  executive: '/executive',
  worldmonitor: '/worldmonitor',
  market_watch: '/market',
  gbrain: '/vault',
  assistant: '/assistant',
};

function isValidSceneViewMode(raw: string | null): raw is SceneViewMode {
  return raw === 'map3d' || raw === 'globe3d' || raw === 'ship360';
}

interface InitialUrlBootState {
  screen: 'home' | 'passage';
  homeTab: HomeHubTab;
  originPort: MaritimePort | null;
  destinationPort: MaritimePort | null;
  viewMode: SceneViewMode;
  activeDrawer: PassageDrawerId;
  initialImo: string | null;
  launchDemo: boolean;
  commandShellMode: boolean;
}

function parseRouteLocation(
  hashStr: string,
  pathnameStr: string,
  searchStr: string
): InitialUrlBootState {
  const fallback: InitialUrlBootState = {
    screen: 'home',
    homeTab: 'passage',
    originPort: null,
    destinationPort: null,
    viewMode: 'map3d',
    activeDrawer: null,
    initialImo: null,
    launchDemo: false,
    commandShellMode: false,
  };

  let routePath = (pathnameStr || '/').replace(/\/+$/, '') || '/';
  let queryStr = searchStr || '';

  // Temiz URL Hash Routing önceliği: /#/passage, /#/fleet, /#/agencies, /#/dossier, /#/demo
  if (hashStr && hashStr.startsWith('#/')) {
    const withoutHash = hashStr.slice(1); // '/fleet?...'
    const qIdx = withoutHash.indexOf('?');
    if (qIdx >= 0) {
      routePath = withoutHash.slice(0, qIdx).replace(/\/+$/, '') || '/';
      queryStr = withoutHash.slice(qIdx);
    } else {
      routePath = withoutHash.replace(/\/+$/, '') || '/';
    }
  }

  const params = new URLSearchParams(queryStr);
  const originParam = params.get('origin')?.trim().toUpperCase() || '';
  const destParam = params.get('dest')?.trim().toUpperCase() || '';
  const viewParam = params.get('view');
  const imoParam = params.get('imo')?.replace(/\D/g, '') || '';
  const commandShellMode = params.get('shell') === 'command';

  const resolvedOrigin = originParam ? (getPortByUnlocode(originParam) ?? null) : null;
  const resolvedDest = destParam ? (getPortByUnlocode(destParam) ?? null) : null;
  const hasValidRoute = Boolean(
    resolvedOrigin && resolvedDest && resolvedOrigin.unlocode !== resolvedDest.unlocode
  );

  if (routePath === '/demo') {
    return {
      ...fallback,
      originPort: resolvedOrigin,
      destinationPort: resolvedDest,
      viewMode: isValidSceneViewMode(viewParam) ? viewParam : 'map3d',
      initialImo: imoParam.length === 7 ? imoParam : null,
      launchDemo: true,
      commandShellMode,
    };
  }

  if (routePath === '/dossier') {
    if (hasValidRoute) {
      return {
        ...fallback,
        screen: 'passage',
        homeTab: 'passage',
        originPort: resolvedOrigin,
        destinationPort: resolvedDest,
        viewMode: isValidSceneViewMode(viewParam) ? viewParam : 'map3d',
        activeDrawer: 'port_dossier',
        initialImo: imoParam.length === 7 ? imoParam : null,
        commandShellMode,
      };
    }
    return {
      ...fallback,
      screen: 'home',
      homeTab: 'manifests',
      activeDrawer: 'port_dossier',
      initialImo: imoParam.length === 7 ? imoParam : null,
      commandShellMode,
    };
  }

  if (routePath === '/passage' && hasValidRoute) {
    return {
      ...fallback,
      screen: 'passage',
      homeTab: 'passage',
      originPort: resolvedOrigin,
      destinationPort: resolvedDest,
      viewMode: isValidSceneViewMode(viewParam) ? viewParam : 'map3d',
      initialImo: imoParam.length === 7 ? imoParam : null,
      commandShellMode,
    };
  }

  return {
    ...fallback,
    homeTab: PATH_TO_HOME_TAB[routePath] ?? 'passage',
    originPort: resolvedOrigin,
    destinationPort: resolvedDest,
    viewMode: isValidSceneViewMode(viewParam) ? viewParam : 'map3d',
    initialImo: imoParam.length === 7 ? imoParam : null,
    commandShellMode,
  };
}

function readInitialUrlBootState(): InitialUrlBootState {
  if (typeof window === 'undefined') {
    return parseRouteLocation('', '/', '');
  }
  return parseRouteLocation(
    window.location.hash || '',
    window.location.pathname || '/',
    window.location.search || ''
  );
}

const LocalModelCard = lazy(() =>
  import('./components/core/LocalModelCard').then((m) => ({ default: m.LocalModelCard }))
);
const SystemSecurityAuditPanel = lazy(() =>
  import('./components/security/SystemSecurityAuditPanel').then((m) => ({
    default: m.SystemSecurityAuditPanel,
  }))
);

const AppInner: React.FC = () => {
  const { locale, cycleLocale, tf } = useI18n();
  const initialBoot = useMemo(readInitialUrlBootState, []);

  // Zero-Fake Constitution: No hardcoded default ship or route on initial boot
  const [screen, setScreen] = useState<'home' | 'passage'>(initialBoot.screen);
  const [homeTab, setHomeTab] = useState<HomeHubTab>(initialBoot.homeTab);
  const [logoResetPulse, setLogoResetPulse] = useState<number>(0);
  const [bridgeInspectorOpen, setBridgeInspectorOpen] = useState<boolean>(false);
  const [originPort, setOriginPort] = useState<MaritimePort | null>(initialBoot.originPort);
  const [destinationPort, setDestinationPort] = useState<MaritimePort | null>(initialBoot.destinationPort);
  const [selectedVessel, setSelectedVessel] = useState<VerifiedImoVessel | null>(null);
  const [activeDrawer, setActiveDrawer] = useState<PassageDrawerId>(initialBoot.activeDrawer);
  const [wave2Tab, setWave2Tab] = useState<Wave2HubTab>('red_team');
  const [viewMode, setViewMode] = useState<SceneViewMode>(initialBoot.viewMode);
  const [commandShellMode, setCommandShellMode] = useState<boolean>(initialBoot.commandShellMode);
  const [guidedDemoActive, setGuidedDemoActive] = useState(initialBoot.launchDemo);
  const [guidedDemoPaused, setGuidedDemoPaused] = useState(false);
  const [guidedDemoElapsedSec, setGuidedDemoElapsedSec] = useState(0);
  const [viaPoints, setViaPoints] = useState<[number, number][]>([]);
  const [lightingPref, setLightingPref] = useState<LightingThemePreference>(
    readInitialLightingPreference
  );
  const [lightingTick, setLightingTick] = useState<number>(0);
  const bridgeLighting: BridgeLightingMode = useMemo(() => {
    void lightingTick;
    return resolveLightingTheme(lightingPref, new Date(), detectSystemColorScheme());
  }, [lightingPref, lightingTick]);
  const setBridgeLighting = useCallback((next: BridgeLightingMode) => {
    setLightingPref(next);
  }, []);
  const preDemoLightingRef = useRef<LightingThemePreference | null>(null);
  const [role, setRole] = useState<RoleId>('executive');

  // Task 11 PR 1: Feature flags (`new_menu`), Accessibility prefs, Menu Persona, Recents
  const featureFlags = useMemo(() => readBrowserFeatureFlags(), []);
  const newMenuEnabled = featureFlags.new_menu;
  /** The redrawn work screen that is open over whatever was there before it. */
  const [workPage, setWorkPage] = useState<WorkPageId | null>(() =>
    typeof window !== 'undefined' ? readWorkPage(window.location.hash, featureFlags.horizon_next) : null
  );
  const [homePanel, setHomePanel] = useState<HomePanelRequest | null>(null);
  const [accessibilityPrefs, setAccessibilityPrefs] = useState<AccessibilityPrefs>(readAccessibilityPrefs);
  useLayoutEffect(() => {
    applyAccessibilityPrefsToDom(accessibilityPrefs);
  }, [accessibilityPrefs]);

  const [explicitMenuPersona, setExplicitMenuPersona] = useState<MenuPersonaId | null>(readStoredMenuPersona);
  const activeMenuPersona = useMemo(
    () => resolveMenuPersona({ explicitPersona: explicitMenuPersona, platformRole: role }),
    [explicitMenuPersona, role]
  );
  const handleChangeMenuPersona = useCallback((next: MenuPersonaId) => {
    setExplicitMenuPersona(next);
    writeStoredMenuPersona(next);
  }, []);

  const [navRecents, setNavRecents] = useState<NavRecentEntry[]>(() => readNavRecents());
  const [cmdOsQuery, setCmdOsQuery] = useState<string>('');
  const [seferSubTab, setSeferSubTab] = useState<SeferSubViewId | null>(null);
  const [seferPortFocus, setSeferPortFocus] = useState<
    'entry' | 'agents' | 'weather_now' | 'weather_tomorrow' | null
  >(null);
  const [pendingCoreShipQuery, setPendingCoreShipQuery] = useState<string | null>(null);
  const [externalCorePrompt, setExternalCorePrompt] = useState<{
    nonce: number;
    prompt: string;
  } | null>(null);
  const { prefs: regionalPrefs } = useUserRegionalPrefs();
  const [bridgeNightOpen, setBridgeNightOpen] = useState<boolean>(false);
  const androidTauriRuntime = isAndroidTauriRuntime();
  const nativeBridgeActive =
    isTauriRuntime() && !androidTauriRuntime && featureFlags.native_bridge;
  const [bridgeSeparateWindowOpen, setBridgeSeparateWindowOpen] = useState<boolean>(false);
  const [bridgeAlwaysOnTop, setBridgeAlwaysOnTop] = useState<boolean>(false);
  const [bridgeFullscreen, setBridgeFullscreen] = useState<boolean>(false);
  const bridgeAlwaysOnTopRef = useRef<boolean>(false);
  const bridgeFullscreenRef = useRef<boolean>(false);
  const [compareOpen, setCompareOpen] = useState<boolean>(false);
  const [crisisOpen, setCrisisOpen] = useState<boolean>(false);

  // C4.2: Sync data-caelus-native-platform & Android visualViewport keyboard/back listeners (no-op on web/desktop).
  useEffect(() => syncMobilePlatformDomAttributes(), []);
  const [companyBrand, setCompanyBrand] = useState<CompanyWhiteLabelBrand | null>(() =>
    featureFlags.company_white_label ? activeCompanyBrandStore.get() : null
  );

  // Prompt 27 (Part A.5): sync active company white-label brand across the app shell behind flag.
  useEffect(() => {
    if (!featureFlags.company_white_label) {
      clearWhiteLabelFromDom();
      return;
    }
    const syncBrand = (next: CompanyWhiteLabelBrand | null) => {
      setCompanyBrand(next);
      applyWhiteLabelToDom(next);
    };
    syncBrand(activeCompanyBrandStore.get());
    const unsub = activeCompanyBrandStore.subscribe(syncBrand);

    let cancelled = false;
    const isJsdomEnv = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');
    if (!isJsdomEnv && !activeCompanyBrandStore.get()) {
      void import('./data/companyApi')
        .then(async ({ companyApi }) => {
          const me = await companyApi.me();
          if (cancelled || !me.user || me.companies.length === 0) return;
          const first = me.companies[0];
          const detailRes = await companyApi.getCompany(first.id).catch(() => null);
          if (cancelled) return;
          const detail = detailRes?.company;
          activeCompanyBrandStore.set({
            companyId: first.id,
            legalName: detail?.legal_name ?? first.legal_name,
            shortCode: detail?.short_code ?? first.short_code,
            brandColor: detail?.brand_color ?? first.brand_color,
            accentColor: detail?.accent_color ?? null,
            logoUrl: detail?.has_logo ? companyApi.logoUrl(detail.id, detail.updated_at) : null,
          });
        })
        .catch(() => {
          // signed out or offline: stay on default CAELUS theme without errors
        });
    }

    return () => {
      cancelled = true;
      unsub();
    };
  }, [featureFlags.company_white_label]);
  const [routeAlternativesOpen, setRouteAlternativesOpen] = useState<boolean>(false);
  const [fuelEmissionsOpen, setFuelEmissionsOpen] = useState<boolean>(false);
  const [bridgeClockNow, setBridgeClockNow] = useState<Date>(() => new Date());
  const [bridgePortIana, setBridgePortIana] = useState<string | null>(null);

  // Live 1-second clock & lazy offline IANA timezone only while Bridge Night Mode is active
  useEffect(() => {
    if (!bridgeNightOpen) return;
    setBridgeClockNow(new Date());
    const id = window.setInterval(() => setBridgeClockNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, [bridgeNightOpen]);

  useEffect(() => {
    if (!bridgeNightOpen || regionalPrefs.timeZoneMode !== 'ship_port') return;
    const coordPort = destinationPort ?? originPort;
    if (!coordPort) return;
    let alive = true;
    void resolveShipPortIanaAsync(coordPort.lat, coordPort.lon).then((iana) => {
      if (alive && iana) setBridgePortIana(iana);
    });
    return () => {
      alive = false;
    };
  }, [bridgeNightOpen, regionalPrefs.timeZoneMode, originPort, destinationPort]);

  // C2.1: sync and cleanly reset Tauri native Bridge window controls when Bridge Night Mode opens/closes.
  useEffect(() => {
    if (!nativeBridgeActive || !bridgeNightOpen) return;
    let alive = true;
    const preferredPin = readBridgeAlwaysOnTopPref();
    void (async () => {
      const state = await getNativeWindowState();
      if (!alive) return;
      bridgeFullscreenRef.current = state.fullscreen;
      setBridgeFullscreen(state.fullscreen);
      if (preferredPin && !state.alwaysOnTop) {
        const applied = await setNativeAlwaysOnTop(true, { persist: false });
        if (!alive) return;
        bridgeAlwaysOnTopRef.current = applied;
        setBridgeAlwaysOnTop(applied);
      } else {
        bridgeAlwaysOnTopRef.current = state.alwaysOnTop;
        setBridgeAlwaysOnTop(state.alwaysOnTop);
      }
    })();
    return () => {
      alive = false;
      if (bridgeAlwaysOnTopRef.current) {
        bridgeAlwaysOnTopRef.current = false;
        setBridgeAlwaysOnTop(false);
        void setNativeAlwaysOnTop(false, { persist: false });
      }
      if (bridgeFullscreenRef.current) {
        bridgeFullscreenRef.current = false;
        setBridgeFullscreen(false);
        void setNativeFullscreen(false);
      }
    };
  }, [nativeBridgeActive, bridgeNightOpen]);

  const handleToggleBridgeAlwaysOnTop = useCallback(
    (next: boolean) => {
      if (!nativeBridgeActive) return;
      void setNativeAlwaysOnTop(next).then((applied) => {
        bridgeAlwaysOnTopRef.current = applied;
        setBridgeAlwaysOnTop(applied);
      });
    },
    [nativeBridgeActive]
  );

  const handleToggleBridgeFullscreen = useCallback(() => {
    if (!nativeBridgeActive) return;
    const next = !bridgeFullscreenRef.current;
    void setNativeFullscreen(next).then((applied) => {
      bridgeFullscreenRef.current = applied;
      setBridgeFullscreen(applied);
    });
  }, [nativeBridgeActive]);

  const handleCloseBridgeNight = useCallback(() => {
    if (nativeBridgeActive) {
      if (bridgeAlwaysOnTopRef.current) {
        bridgeAlwaysOnTopRef.current = false;
        setBridgeAlwaysOnTop(false);
        void setNativeAlwaysOnTop(false, { persist: false });
      }
      if (bridgeFullscreenRef.current) {
        bridgeFullscreenRef.current = false;
        setBridgeFullscreen(false);
        void setNativeFullscreen(false);
      }
    }
    setBridgeNightOpen(false);
  }, [nativeBridgeActive]);

  // C4.2: Register LIFO Android Back handlers so hardware/gesture Back closes open overlays cleanly first.
  useEffect(() => {
    if (!bridgeNightOpen) return;
    return registerAndroidBackHandler(() => {
      handleCloseBridgeNight();
      return true;
    });
  }, [bridgeNightOpen, handleCloseBridgeNight]);

  useEffect(() => {
    if (!compareOpen) return;
    return registerAndroidBackHandler(() => {
      setCompareOpen(false);
      return true;
    });
  }, [compareOpen]);

  useEffect(() => {
    if (!crisisOpen) return;
    return registerAndroidBackHandler(() => {
      setCrisisOpen(false);
      return true;
    });
  }, [crisisOpen]);

  // C2.4: Background desktop notifications + offline mirrored certificate reminders (desktop only).
  useEffect(() => {
    if (!isTauriRuntime() || !featureFlags.native_alerts) return;
    return startDesktopAlertsPoller({
      initialCertificates: loadAllShipCertificates(),
    });
  }, [featureFlags.native_alerts]);

  // C1.4: Wake/clock-jump (>30s) & online station recovery hook (desktop only).
  useEffect(() => {
    if (!isTauriRuntime() || !featureFlags.native_station) return;
    let lastTickEpochSecs = Math.floor(Date.now() / 1000);
    const triggerRecover = (reason: string, prevSecs?: number, nowSecs?: number) => {
      void fetch('/api/v1/desktop/station/recover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason,
          ...(typeof prevSecs === 'number' ? { prev_epoch_secs: prevSecs } : {}),
          ...(typeof nowSecs === 'number' ? { now_epoch_secs: nowSecs } : {}),
        }),
      }).catch(() => undefined);
    };
    const onOnline = () => triggerRecover('online');
    window.addEventListener('online', onOnline);
    const intervalId = window.setInterval(() => {
      const nowSecs = Math.floor(Date.now() / 1000);
      if (nowSecs - lastTickEpochSecs > 30) {
        triggerRecover('clock_jump', lastTickEpochSecs, nowSecs);
      }
      lastTickEpochSecs = nowSecs;
    }, 15_000);
    return () => {
      window.removeEventListener('online', onOnline);
      window.clearInterval(intervalId);
    };
  }, [featureFlags.native_station]);

  // Record last 3 real visited ships & ports automatically (zero sample items)
  useEffect(() => {
    if (!selectedVessel) return;
    setNavRecents((prev) =>
      recordNavRecent(prev, {
        kind: 'ship',
        id: selectedVessel.imo,
        label: selectedVessel.name,
        sublabel: `IMO ${selectedVessel.imo}`,
      })
    );
  }, [selectedVessel]);

  useEffect(() => {
    if (!originPort) return;
    setNavRecents((prev) =>
      recordNavRecent(prev, {
        kind: 'port',
        id: originPort.unlocode,
        label: originPort.name,
        sublabel: originPort.unlocode,
      })
    );
  }, [originPort]);

  useEffect(() => {
    if (!destinationPort) return;
    setNavRecents((prev) =>
      recordNavRecent(prev, {
        kind: 'port',
        id: destinationPort.unlocode,
        label: destinationPort.name,
        sublabel: destinationPort.unlocode,
      })
    );
  }, [destinationPort]);

  // The registers have no fuel figure; what the owner wrote about the ship stands wherever the ship came from.
  useEffect(() => setSelectedVessel(withOwnFigures), [selectedVessel]);
  const handleShipFigures = useCallback((imo: string, figures: ShipFigures) => {
    keepShipFigures(imo, figures);
    setSelectedVessel(withOwnFigures);
  }, []);

  // A depth the user wrote for a port without a record stands wherever the port was picked.
  useEffect(() => {
    setOriginPort(withOwnLimits);
    setDestinationPort(withOwnLimits);
  }, [originPort, destinationPort]);
  const handlePortLimits = useCallback((unlocode: string, limits: OwnPortLimits | null) => {
    keepPortLimits(unlocode, limits);
    setOriginPort(withOwnLimits);
    setDestinationPort(withOwnLimits);
  }, []);

  // Hydrate vessel from URL ?imo= on cold boot / F5 reload
  useEffect(() => {
    if (!initialBoot.initialImo) return;
    let active = true;
    void fetchVerifiedVesselByImo(initialBoot.initialImo).then((v) => {
      if (active && v) setSelectedVessel(v);
    });
    return () => {
      active = false;
    };
  }, [initialBoot.initialImo]);

  const hasNavigatedRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !/^https?:$/i.test(window.location.protocol)) return;
    const currentHash = window.location.hash || '';
    if (/^#\/(notary(\/verify)?|wait-killer)($|[/?])/.test(currentHash)) return;
    const isInitialDefaultHome =
      !hasNavigatedRef.current &&
      (!currentHash || currentHash === '#/home') &&
      screen === 'home' &&
      homeTab === 'passage' &&
      !guidedDemoActive;
    if (isInitialDefaultHome) {
      hasNavigatedRef.current = true;
      return;
    }
    hasNavigatedRef.current = true;

    let targetHash = '#/passage';
    if (guidedDemoActive) {
      targetHash = '#/demo';
    } else if (workPage) {
      const base = workPageHash(workPage);
      targetHash = currentHash.split('?')[0].replace(/\/+$/, '') === base ? currentHash : base;
    } else if (screen === 'passage' && originPort && destinationPort) {
      const qs = new URLSearchParams();
      qs.set('origin', originPort.unlocode);
      qs.set('dest', destinationPort.unlocode);
      qs.set('view', viewMode);
      if (selectedVessel?.imo) qs.set('imo', selectedVessel.imo);
      if (commandShellMode) qs.set('shell', 'command');
      const base = activeDrawer === 'port_dossier' ? '#/dossier' : '#/passage';
      targetHash = `${base}?${qs.toString()}`;
    } else if (homeTab === 'manifests' && activeDrawer === 'port_dossier') {
      targetHash = '#/dossier';
    } else {
      const tabPath = HOME_TAB_TO_PATH[homeTab] ?? '/';
      const currentBase = currentHash.split('?')[0].replace(/\/+$/, '');
      const base = tabPath === '/' ? (currentBase === '#/home' ? '#/home' : '#/passage') : `#${tabPath}`;
      targetHash =
        base === '#/agencies' && currentBase === '#/agencies'
          ? currentHash
          : base;
    }

    if (currentHash !== targetHash) {
      const sameRouteBase = currentHash.split('?')[0] === targetHash.split('?')[0];
      // Flags given in the address stay in it, so a reload shows the same screens.
      const search = new URLSearchParams(window.location.search).has('flags') ? window.location.search : '';
      if (sameRouteBase) {
        window.history.replaceState({ screen, homeTab }, '', `/${search}${targetHash}`);
      } else {
        window.history.pushState({ screen, homeTab }, '', `/${search}${targetHash}`);
      }
    }
  }, [
    screen,
    homeTab,
    originPort,
    destinationPort,
    viewMode,
    activeDrawer,
    selectedVessel?.imo,
    guidedDemoActive,
    commandShellMode,
    workPage,
  ]);

  // Whatever moves the app underneath (the search, CAELUS, a dropped file, the tour) also closes the page over it.
  const underPage = `${screen}|${homeTab}|${activeDrawer ?? ''}|${guidedDemoActive}`;
  const underPageRef = useRef(underPage);
  useEffect(() => {
    if (underPageRef.current === underPage) return;
    underPageRef.current = underPage;
    setWorkPage(null);
  }, [underPage]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncFromLocation = () => {
      // Back to the world or a K7 standalone page is the host's to load; reading it here would push a route over its address.
      const isBareRoot =
        (window.location.pathname === '/' || window.location.pathname === '') &&
        (window.location.hash === '' || window.location.hash === '#' || window.location.hash === '#/');
      if ((/^#\/world($|[/?])/.test(window.location.hash) || isBareRoot) && readBrowserFeatureFlags().world_stage) return;
      if (/^#\/(notary(\/verify)?|wait-killer)($|[/?])/.test(window.location.hash)) return;
      const page = readWorkPage(window.location.hash, featureFlags.horizon_next);
      setWorkPage(page);
      const next = readInitialUrlBootState();
      if (page) {
        if (next.originPort) setOriginPort(next.originPort);
        if (next.destinationPort) setDestinationPort(next.destinationPort);
        if (next.initialImo) {
          void fetchVerifiedVesselByImo(next.initialImo).then((v) => {
            if (v) setSelectedVessel(v);
          });
        }
        return;
      }
      setCommandShellMode(next.commandShellMode);
      if (next.launchDemo) {
        setGuidedDemoElapsedSec(0);
        setGuidedDemoPaused(false);
        setGuidedDemoActive(true);
        return;
      }
      setGuidedDemoActive(false);

      if (next.screen === 'passage' && next.originPort && next.destinationPort) {
        setOriginPort(next.originPort);
        setDestinationPort(next.destinationPort);
        setViewMode(next.viewMode);
        setActiveDrawer(next.activeDrawer);
        setScreen('passage');
        if (next.initialImo) {
          void fetchVerifiedVesselByImo(next.initialImo).then((v) => {
            if (v) setSelectedVessel(v);
          });
        }
        return;
      }

      const rawRoute = (
        window.location.hash.startsWith('#/')
          ? window.location.hash.slice(1).split('?')[0]
          : window.location.pathname || '/'
      ).replace(/\/+$/, '') || '/';

      if (rawRoute === '/dossier') {
        if (originPort && destinationPort && originPort.unlocode !== destinationPort.unlocode) {
          setScreen('passage');
          setActiveDrawer('port_dossier');
        } else {
          setScreen('home');
          setHomeTab('manifests');
          setActiveDrawer('port_dossier');
        }
        return;
      }

      setScreen('home');
      setHomeTab(next.homeTab);
      if (next.activeDrawer !== 'port_dossier') {
        setActiveDrawer(null);
      }
    };
    window.addEventListener('popstate', syncFromLocation);
    window.addEventListener('hashchange', syncFromLocation);
    return () => {
      window.removeEventListener('popstate', syncFromLocation);
      window.removeEventListener('hashchange', syncFromLocation);
    };
  }, [originPort, destinationPort, featureFlags.horizon_next]);

  // Unified CARBON 127.0.0.1:8787 Reactive Store (Zero Duplicate Polling, Fail-Closed)
  const daemonState = useCarbonDaemonStore();
  const daemonHealth = daemonState.health;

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

  // 3-Dk Jüri Sunum Modu — guidedDemoActive/Paused/ElapsedSec yukarıda tanımlıdır
  const [latestCompetitorParse, setLatestCompetitorParse] =
    useState<CompetitorTariffParseResult | null>(null);

  // Çevrimdışı / Hava Boşluğu Modu
  const { offlineMode, setOfflineMode, toggleOfflineMode } = useOfflineMode();

  const [assistantOpenPulse, _setAssistantOpenPulse] = useState(0);
  const [kahinOpenNonce, setKahinOpenNonce] = useState(0);
  const [kahinFromRoute, setKahinFromRoute] = useState(false);
  const openKahinOnSea = useCallback((fromRoute = false) => {
    setKahinFromRoute(fromRoute);
    setScreen('home');
    setHomeTab('passage');
    setKahinOpenNonce((n) => n + 1);
  }, []);

  // İşletme, Hız Ayarı, Rüzgâr ve Stres Parametreleri
  const [avgTicketFareEur, setAvgTicketFareEur] = useState<number>(38);
  const [expectedLoadFactorPct, setExpectedLoadFactorPct] = useState<number>(68);
  const [fuelPriceEurPerTon, setFuelPriceEurPerTon] = useState<number>(815);
  const [speedOverrideKnots, setSpeedOverrideKnots] = useState<number | null>(null);
  const [windOverrideKnots, setWindOverrideKnots] = useState<number | null>(null);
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
  // Defter boş açılır; kodda yazılı örnek kayıt gösterilmez.
  const [deckLogEntries, setDeckLogEntries] = useState<Ed25519DeckLogEntry[]>(readDeckLog);
  const deckLogEntriesRef = useRef<Ed25519DeckLogEntry[]>(deckLogEntries);
  deckLogEntriesRef.current = deckLogEntries;

  // Çok Dilli Yazışma Çevirmeni Sonucu
  const [latestCorrespondence, setLatestCorrespondence] =
    useState<TranslatedCorrespondenceResult | null>(null);

  // Evrensel Sürükle-Bırak Belge Yutucu Kuyruğu
  const [ingestJobs, setIngestJobs] = useState<IngestProgressEvent[]>([]);
  const [documentReviews, setDocumentReviews] = useState<Record<string, NonNullable<UniversalIngestOutcome['documentReview']>>>({});
  const [openDocumentReview, setOpenDocumentReview] = useState<string | null>(null);

  // Proaktif İzleme Alarmları (koridor seçildiğinde dolar — sabit koridor yok)
  const [watchlistAlerts, setWatchlistAlerts] = useState<Wave2WatchlistAlert[]>([]);
  const [watchlistAlertsSimulated, setWatchlistAlertsSimulated] = useState<boolean>(false);
  const [watchlistVisible, setWatchlistVisible] = useState<boolean>(false);
  const [watchlistIdx, setWatchlistIdx] = useState<number>(0);

  // Single Unified CARBON Daemon Store Subscription (127.0.0.1:8787 — atomic updates for Header + M15/M32/M36/M43)
  useEffect(() => carbonDaemonStore.startAutoSync(15_000), []);

  // Deep-link from MapLibre v5 AIS Detail Drawer -> Fleet Studio IMO Harvester
  useEffect(() => {
    const onOpenImo = (ev: Event) => {
      const detail = (ev as CustomEvent<{ imo?: string; forwarded?: boolean }>).detail;
      if (!detail?.imo || detail.forwarded) return;
      setScreen('home');
      setHomeTab('fleet_studio');
      window.setTimeout(() => {
        window.dispatchEvent(
          new CustomEvent('caelus:open-imo-fleet-studio', {
            detail: { imo: detail.imo, forwarded: true },
          })
        );
      }, 150);
    };
    window.addEventListener('caelus:open-imo-fleet-studio', onOpenImo);
    return () => window.removeEventListener('caelus:open-imo-fleet-studio', onOpenImo);
  }, []);

  useLayoutEffect(() => {
    applyLightingThemeToDom(lightingPref);
  }, [lightingPref, lightingTick]);

  useEffect(() => {
    if (lightingPref !== 'auto' || typeof window === 'undefined') return;
    const mq =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null;
    const bump = () => setLightingTick((n) => n + 1);
    mq?.addEventListener?.('change', bump);
    const timer = window.setInterval(bump, 5 * 60_000);
    return () => {
      mq?.removeEventListener?.('change', bump);
      window.clearInterval(timer);
    };
  }, [lightingPref]);

  useEffect(() => {
    applyBridgePaletteToDocument(bridgeLighting);
  }, [bridgeLighting]);

  const cycleBridgeLighting = useCallback(() => {
    setLightingPref((prev) => {
      const current = resolveLightingTheme(prev);
      return current === 'day' ? 'dusk' : current === 'dusk' ? 'night' : 'day';
    });
  }, []);

  useEffect(() => {
    if (selectedVessel?.classificationSociety) {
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

  const routeWeather = useRouteWeather({
    origin: originPort,
    destination: destinationPort,
    offlineMode,
    windOverrideKnots,
    shockScenario,
    locale,
  });

  const chosenWindKnots = routeWeather.windSpeedKnots;
  const chosenWindDirDeg = routeWeather.windDirectionDeg;
  const chosenWaveM = routeWeather.waveHeightMeters;
  const watchlistWaveM = routeWeather.watchlistWaveMeters;
  const engineWindKnots = chosenWindKnots ?? 0;
  const engineWaveMeters = chosenWaveM ?? 0;

  const effectiveSpeedKnots =
    speedOverrideKnots ??
    (selectedVessel?.serviceSpeedKnots && selectedVessel.serviceSpeedKnots > 0
      ? selectedVessel.serviceSpeedKnots
      : 20.0);

  const routeOptions = useMemo(
    () => ({
      viaPoints,
      vesselLoaMeters:
        selectedVessel?.loaMeters && selectedVessel.loaMeters > 5
          ? selectedVessel.loaMeters
          : 120.0,
      // Su çekimi bilinmiyorsa rota çizimi için varsayılan kullanılır; ekran bu varsayıma göre UKC göstermez
      vesselDraftMeters:
        selectedVessel && hasKnownDraft(selectedVessel)
          ? selectedVessel.draftMeters
          : 5.5,
      windSpeedKnots: engineWindKnots,
      windDirectionDeg: chosenWindDirDeg ?? 0,
    }),
    [viaPoints, selectedVessel?.loaMeters, selectedVessel?.draftMeters, engineWindKnots, chosenWindDirDeg]
  );

  const [computedRoute, setComputedRoute] = useState<ComputedSeaRoute | null>(null);
  const [routeProblem, setRouteProblem] = useState<'none' | 'no-sea-route' | 'failed'>('none');

  useEffect(() => {
    let active = true;
    setRouteProblem('none');
    if (!originPort || !destinationPort) {
      setComputedRoute(null);
      return;
    }
    computeMaritimeSeaRouteAsync(originPort, destinationPort, effectiveSpeedKnots, routeOptions).then(
      (res) => {
        if (active) setComputedRoute(res);
      },
      (error: unknown) => {
        if (!active) return;
        setComputedRoute(null);
        setRouteProblem(isNoSeaRoute(error) ? 'no-sea-route' : 'failed');
      }
    );
    return () => {
      active = false;
    };
  }, [originPort, destinationPort, effectiveSpeedKnots, routeOptions, locale]);

  // Until the way over water is known there is no route: a straight line would show miles across land.
  const activeRoute =
    computedRoute &&
    originPort &&
    destinationPort &&
    computedRoute.origin.unlocode === originPort.unlocode &&
    computedRoute.destination.unlocode === destinationPort.unlocode
      ? computedRoute
      : null;
  const routeState: RouteState =
    routeProblem !== 'none' ? routeProblem : originPort && destinationPort && !activeRoute ? 'calculating' : 'ready';

  const watchlistWeatherSimulated =
    shockScenario !== 'nominal' ||
    guidedDemoActive ||
    routeWeather.kind === 'assumed' ||
    windOverrideKnots !== null;

  useEffect(() => {
    if (!activeRoute) return;
    const code = `${activeRoute.origin.unlocode}-${activeRoute.destination.unlocode}`;
    setWatchlistAlertsSimulated(watchlistWeatherSimulated);
    setWatchlistAlerts(
      scanProactiveWatchlistAlerts({
        activeCorridorCode: code,
        windSpeedKnots: chosenWindKnots ?? undefined,
        waveHeightMeters: watchlistWaveM ?? undefined,
        activeVesselImo: selectedVessel?.imo ?? null,
      })
    );
    setWatchlistIdx(0);
  }, [
    activeRoute?.origin.unlocode,
    activeRoute?.destination.unlocode,
    chosenWindKnots,
    watchlistWaveM,
    selectedVessel?.imo,
    watchlistWeatherSimulated,
  ]);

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
          if (preDemoLightingRef.current) {
            setLightingPref(preDemoLightingRef.current);
            preDemoLightingRef.current = null;
          }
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
    if (ch.targetLighting) {
      if (!preDemoLightingRef.current) preDemoLightingRef.current = bridgeLighting;
      setBridgeLighting(ch.targetLighting);
    }
    if (typeof ch.enableOfflineMode === 'boolean') setOfflineMode(ch.enableOfflineMode);
    if (typeof ch.showWatchlist === 'boolean') setWatchlistVisible(ch.showWatchlist);
    setScreen(ch.targetScreen);
    if (ch.targetViewMode) setViewMode(ch.targetViewMode);
    if (ch.targetDrawer !== undefined) setActiveDrawer(ch.targetDrawer);
    if (ch.targetWave2Tab) setWave2Tab(ch.targetWave2Tab);
  }, [guidedDemoActive, activeDemoChapter, setOfflineMode]);

  const fallbackEvalBundle = useMemo<QuadCoreEvaluationBundle | null>(() => {
    if (!activeRoute) return null;
    // Until the calculation answers there are no figures; the screens then show their empty state.
    const baseOpt = emptySpeedCostReport(selectedVessel ? 'PENDING' : 'UNCONFIGURED_NO_VESSEL');
    return {
      safety: {
        overallSafe: false,
        verdictBadgeTr: locale === 'tr' ? 'Emniyet Sınırı Aşıldı' : 'Safety Limit Exceeded',
        squatMeters: 0,
        effectiveUkcMeters: 0,
        requiredMinUkcMeters: 0,
        maxWaveLimitMeters: 0,
        clauses: [],
        executiveSummaryTr:
          locale === 'tr'
            ? `${activeRoute.origin.name} – ${activeRoute.destination.name} hattı Z3 biçimsel emniyet doğrulaması bekleniyor.`
            : `${activeRoute.origin.name} – ${activeRoute.destination.name} corridor awaiting Z3 formal safety verification.`,
      },
      optimization: baseOpt,
      impactGraph: evaluateOntologyImpactGraph(
        {
          route: activeRoute,
          vessel: selectedVessel,
          waveHeightMeters: engineWaveMeters,
          windSpeedKnots: engineWindKnots,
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
    engineWaveMeters,
    engineWindKnots,
    fuelPriceEurPerTon,
    avgTicketFareEur,
    expectedLoadFactorPct,
    shockScenario,
    speedOverrideKnots,
    effectiveSpeedKnots,
    locale,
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
      waveHeightMeters: engineWaveMeters,
      windSpeedKnots: engineWindKnots,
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
    engineWaveMeters,
    engineWindKnots,
    fuelPriceEurPerTon,
    avgTicketFareEur,
    expectedLoadFactorPct,
    shockScenario,
    speedOverrideKnots,
    locale,
  ]);

  const resolvedBundle = useMemo(
    () => applyHonestWaveClause(evalBundle ?? fallbackEvalBundle, routeWeather, locale),
    [evalBundle, fallbackEvalBundle, routeWeather, locale]
  );

  const commercialSummary = useMemo(
    () =>
      evaluateSixChannelCommercialModel({
        baseOneWayFareEur: avgTicketFareEur,
        dailyRoundTrips: resolvedBundle?.optimization.recommendedDailyRoundTrips ?? 2,
        vesselPaxCapacity: selectedVessel ? selectedVessel.paxCapacity || 180 : 449,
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
      if (opensAsPage(drawerToOpen, featureFlags.horizon_next)) {
        setWorkPage(drawerToOpen);
        return;
      }
      setWorkPage(null);
      if (originPort && destinationPort && originPort.unlocode !== destinationPort.unlocode) {
        setScreen('passage');
        if (drawerToOpen !== undefined) {
          setActiveDrawer(drawerToOpen);
        }
      } else {
        setScreen('home');
        setHomeTab('passage');
        notifyCalmSuccess(
          locale === 'tr'
            ? 'Lütfen önce kalkış ve varış limanlarını seçin.'
            : locale === 'el'
              ? 'Επιλέξτε πρώτα λιμένα αναχώρησης και προορισμού.'
              : locale === 'fr'
                ? 'Veuillez d’abord sélectionner les ports de départ et de destination.'
                : 'Please select origin and destination ports first.'
        );
      }
    },
    [originPort, destinationPort, notifyCalmSuccess, locale, featureFlags.horizon_next]
  );

  // A module asked for by address (`?module=`, the world screen's search) opens once, on arrival.
  const bootModuleRef = useRef(typeof window === 'undefined' ? null : readModuleParam(window.location.hash));
  useEffect(() => {
    const id = bootModuleRef.current;
    if (!id) return;
    bootModuleRef.current = null;
    ensureRouteAndEnterPassage(id);
  }, [ensureRouteAndEnterPassage]);

  const handleAddDeckLog = useCallback(
    async (rawTranscript: string) => {
      const latest = deckLogEntriesRef.current[0];
      const nextSeq = (latest?.sequenceNumber ?? 0) + 1;
      const prevHash = latest?.contentHashHex ?? 'GENESIS-CAELUS-ED25519-0000';
      const corridorCode = activeRoute
        ? `${activeRoute.origin.unlocode}-${activeRoute.destination.unlocode}`
        : undefined;
      const entry = createEd25519DeckLogEntry({
        rawTranscript,
        sequenceNumber: nextSeq,
        previousHash: prevHash,
        vesselImo: selectedVessel?.imo,
        vesselName: selectedVessel?.name,
        corridorCode,
        // Where the ship is and what the weather does are not known here: the log says only what the note says.
      });

      const rows = [entry, ...deckLogEntriesRef.current];
      deckLogEntriesRef.current = rows;
      setDeckLogEntries(rows);
      if (!writeDeckLog(rows)) {
        notifyCalmSuccess(
          pickLocaleText({
            tr: 'Cihaz bu kaydı saklayamadı. Sayfayı kapatmadan imzalı dosyayı indirin.',
            en: 'This device could not keep the entry. Download the signed file before you close the page.',
          })
        );
      }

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
    },
    [activeRoute, selectedVessel]
  );

  const handleUniversalFilesDropped = useCallback(
    async (files: File[]) => {
      const { ingestDroppedFileUniversal } = await import('./ingestion/universalDocumentIngestor');
      for (const file of files) {
        const outcome = await ingestDroppedFileUniversal({
          file,
          activeVessel: selectedVessel,
          activeRoute,
          reviewDocuments: featureFlags.doc_drop_review,
          onProgress: (ev) => {
            setIngestJobs((prev) => [ev, ...prev.filter((j) => j.jobId !== ev.jobId)].slice(0, 4));
          },
        });
        if (outcome.documentReview) {
          const review = outcome.documentReview;
          setDocumentReviews((prev) => ({ ...prev, [outcome.jobId]: review }));
          setOpenDocumentReview(outcome.jobId);
        }
        if (outcome.notebookDocument) addSource(outcome.notebookDocument);
        if (outcome.correspondenceResult) setLatestCorrespondence(outcome.correspondenceResult);
        if (outcome.competitorTariffResult) {
          setLatestCompetitorParse(outcome.competitorTariffResult);
          setWave2Tab('competitor_parser');
        }
        if (outcome.extractedAvgFareEur) setAvgTicketFareEur(outcome.extractedAvgFareEur);
      }
    },
    [selectedVessel, activeRoute, addSource, featureFlags.doc_drop_review]
  );

  const handleOpenIngestTarget = (job: IngestProgressEvent) => {
    if (job.targetAction === 'document_review') {
      setOpenDocumentReview(job.jobId);
      return;
    }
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
      setWorkPage('local_vault');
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
      setWorkPage('local_vault');
    }
  }, []);

  const activeWatchlistAlerts = useMemo(
    () => watchlistAlerts.filter((a) => !a.dismissed),
    [watchlistAlerts]
  );

  // Task 11 PR 5 + A1 guard: Critical live alerts only — short bronze ship-bell sound when
  // Settings toggle is enabled; never sounded during shock scenarios, assumed weather, or drills.
  useEffect(() => {
    if (!featureFlags.ocean_intro || !accessibilityPrefs.shipBellSound) return;
    if (watchlistWeatherSimulated || watchlistAlertsSimulated) return;
    const critical = activeWatchlistAlerts.find((a) => {
      const sev = String((a as { severity?: string }).severity ?? '').toLowerCase();
      return sev === 'critical' || sev === 'high' || sev === 'halt';
    });
    if (!critical) return;
    let cancelled = false;
    const severity = String((critical as { severity?: string }).severity ?? 'critical');
    void import('./domain/oceanIntro/shipBellAudio').then((m) => {
      if (cancelled) return;
      if (
        !m.shouldSoundShipBellForWatchlist({
          enabled: Boolean(accessibilityPrefs.shipBellSound),
          severity,
          shockScenario,
          isSimulated: watchlistAlertsSimulated || watchlistWeatherSimulated,
          weatherOrigin: routeWeather.kind,
          guidedDemoActive,
          alertKind: critical.kind,
        })
      ) {
        return;
      }
      m.playCriticalShipBell(critical.id, {
        enabled: true,
        severity,
        isSimulated: false,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [
    activeWatchlistAlerts,
    accessibilityPrefs.shipBellSound,
    featureFlags.ocean_intro,
    shockScenario,
    guidedDemoActive,
    routeWeather.kind,
    watchlistWeatherSimulated,
    watchlistAlertsSimulated,
  ]);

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
      windSpeedKnots: chosenWindKnots,
      waveHeightMeters: chosenWaveM,
      visibilityNm: null,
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
      chosenWindKnots,
      chosenWaveM,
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
      } else if (actionId === 'lighting_auto') {
        setLightingPref('auto');
      } else if (actionId === 'lighting_day') {
        setLightingPref('day');
      } else if (actionId === 'lighting_dusk') {
        setLightingPref('dusk');
      } else if (actionId === 'lighting_night') {
        setLightingPref('night');
      } else if (actionId === 'toggle_bridge_night_mode') {
        setBridgeNightOpen((v) => !v);
      }
    },
    [visionModulesCtx, tf, notifyCalmSuccess, handlePrintAuthorityRedacted, cycleLocale]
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
              : homeTab === 'market_watch'
                ? 'market_watch'
              : homeTab === 'worldmonitor'
                ? 'worldmonitor'
                : homeTab === 'assistant'
                  ? 'assistant'
                  : homeTab === 'gbrain'
                    ? 'local_vault'
                    : 'globe';

  const handleSelectPrimaryDomain = useCallback(
    (domain: PrimaryDomainId) => {
      setWorkPage(null);
      if (domain === 'globe') {
        setScreen('home');
        setHomeTab('passage');
      } else if (domain === 'fleet') {
        setScreen('home');
        setHomeTab('fleet_studio');
      } else if (domain === 'ports_authorities') {
        setSeferSubTab(null);
        setSeferPortFocus(null);
        setScreen('home');
        setHomeTab('agencies');
      } else if (domain === 'manifests_commercial') {
        setSeferSubTab(null);
        setSeferPortFocus(null);
        setScreen('home');
        setHomeTab('manifests');
      } else if (domain === 'executive_finance') {
        setScreen('home');
        setHomeTab('executive');
      } else if (domain === 'worldmonitor') {
        setScreen('home');
        setHomeTab('worldmonitor');
      } else if (domain === 'market_watch') {
        setScreen('home');
        setHomeTab('market_watch');
      } else if (domain === 'assistant') {
        setScreen('home');
        setHomeTab('assistant');
      } else {
        setScreen('home');
        setHomeTab('gbrain');
      }
    },
    []
  );

  const handleAskCoreWithContext = useCallback(
    (ctx: CoreScreenContextPayload, customQuestion?: string) => {
      setWorkPage(null);
      emitCoreFaceEvent('thinking', { source: 'ask-core-button' });
      const tags: string[] = [];
      if (ctx.shipName || ctx.shipImo) {
        tags.push(
          ctx.shipImo
            ? `${ctx.shipName ?? 'Ship'} (IMO ${ctx.shipImo})`
            : (ctx.shipName ?? '')
        );
      }
      if (ctx.portUnlocode || ctx.portName) {
        tags.push(
          ctx.portUnlocode
            ? `${ctx.portName ?? ctx.portUnlocode} (${ctx.portUnlocode})`
            : (ctx.portName ?? '')
        );
      }
      if (ctx.voyageId) {
        tags.push(`Voyage ${ctx.voyageId}`);
      }
      const contextPrefix = tags.length > 0 ? `[${ctx.screenId} · ${tags.join(' · ')}] ` : `[${ctx.screenId}] `;
      const prompt = customQuestion ? `${contextPrefix}${customQuestion}` : contextPrefix;
      setExternalCorePrompt({ nonce: Date.now(), prompt });
      setScreen('home');
      setHomeTab('assistant');
      window.setTimeout(() => emitCoreFaceEvent('answering', { source: 'ask-core-button' }), 140);
      window.setTimeout(() => emitCoreFaceEvent('idle', { source: 'ask-core-button' }), 950);
    },
    []
  );

  const handleShipOnboarded = useCallback(
    (vessel: VerifiedImoVessel, elapsedMs: number) => {
      setSelectedVessel(vessel);
      setPendingCoreShipQuery(null);
      setScreen('home');
      setHomeTab('fleet_studio');
      notifyCalmSuccess(
        locale === 'tr'
          ? `${vessel.name} (IMO ${vessel.imo}) ${(elapsedMs / 1000).toFixed(1)} sn içinde filonuza eklendi.`
          : `${vessel.name} (IMO ${vessel.imo}) added to your fleet in ${(elapsedMs / 1000).toFixed(1)} s.`
      );
    },
    [locale, notifyCalmSuccess]
  );

  const handleCoreBarQuery = useCallback(
    (rawQuery: string) => {
      // The answer may lie on the screen already under an open page, which then has to give way.
      setWorkPage(null);
      emitCoreFaceEvent('thinking', { source: 'core-search-bar' });
      const pulseAnswer = () => {
        emitCoreFaceEvent('answering', { source: 'core-search-bar' });
        window.setTimeout(() => emitCoreFaceEvent('idle', { source: 'core-search-bar' }), 700);
      };
      const intent = parseCoreDeterministicIntent(
        rawQuery,
        VERIFIED_MARITIME_PORTS,
        allFleetVessels.map((v) => ({ imo: v.imo, name: v.name }))
      );
      if (intent.kind === 'open_ship') {
        if (intent.imo) {
          const found = allFleetVessels.find((v) => v.imo === intent.imo);
          if (found) setSelectedVessel(found);
          setPendingCoreShipQuery(intent.imo);
        } else {
          const lower = intent.shipQuery.toLowerCase();
          const found = allFleetVessels.find((v) => v.name.toLowerCase().includes(lower));
          if (found) setSelectedVessel(found);
          setPendingCoreShipQuery(intent.shipQuery);
        }
        setScreen('home');
        setHomeTab('fleet_studio');
        pulseAnswer();
        return;
      }
      if (intent.kind === 'open_port') {
        const port = getPortByUnlocode(intent.unlocode);
        if (port) {
          setDestinationPort(port);
        }
        setSeferSubTab('port');
        setSeferPortFocus(intent.focus);
        setScreen('home');
        setHomeTab('agencies');
        pulseAnswer();
        return;
      }
      if (intent.kind === 'open_sefer_wizard') {
        if (intent.originUnlocode) {
          const orig = getPortByUnlocode(intent.originUnlocode);
          if (orig) setOriginPort(orig);
        }
        if (intent.destUnlocode) {
          const dest = getPortByUnlocode(intent.destUnlocode);
          if (dest) setDestinationPort(dest);
        }
        if (opensAsPage('voyage_start', featureFlags.horizon_next)) {
          setWorkPage('voyage_start');
          pulseAnswer();
          return;
        }
        setSeferSubTab('wizard');
        setSeferPortFocus(null);
        setScreen('home');
        setHomeTab('agencies');
        pulseAnswer();
        return;
      }
      if (intent.kind === 'open_straits') {
        setScreen('home');
        setHomeTab('worldmonitor');
        pulseAnswer();
        return;
      }
      handleAskCoreWithContext(
        {
          screenId: activePrimaryDomain,
          shipImo: selectedVessel?.imo ?? null,
          shipName: selectedVessel?.name ?? null,
          portUnlocode: destinationPort?.unlocode ?? originPort?.unlocode ?? null,
          portName: destinationPort?.name ?? originPort?.name ?? null,
        },
        intent.query
      );
    },
    [
      allFleetVessels,
      activePrimaryDomain,
      selectedVessel,
      destinationPort,
      originPort,
      handleAskCoreWithContext,
      featureFlags.horizon_next,
    ]
  );

  /** The first screen of a module on its page; the old drawer keeps its own below. */
  const renderPageMain = (id: string): React.ReactNode =>
    id === 'commercial_class' ? (
      <ChannelsScreenLazy
        society={selectedClassId}
        scenario={maintenanceScenario}
        onSociety={setSelectedClassId}
        onScenario={setMaintenanceScenario}
        onPassengers={() => handleSelectPrimaryDomain('manifests_commercial')}
      />
    ) : id === 'route_safety' ? (
      <SafetyScreenLazy shock={shockScenario} onShock={setShockScenario} />
    ) : id === 'agents_competitors' ? (
      <RivalsScreenLazy onAgents={() => handleSelectPrimaryDomain('ports_authorities')} />
    ) : id === 'executive_report' ? (
      <ReportScreenLazy />
    ) : id === 'notebook' ? (
      <NotebookScreenLazy
        sources={sources}
        onToggleSource={toggleSource}
        onAddSource={addSource}
        deckEntries={deckLogEntries}
        onAddDeckEntry={async (note) => void (await handleAddDeckLog(note))}
        onOpenDeckLog={() => handleOpenWork('deck_logbook')}
      />
    ) : null;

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
            <ManifestCheckPanel />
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
    <CaelusErrorBoundary
      fallbackTitle={locale === 'tr' ? 'Çekmece Yüklenemedi' : 'Drawer Failed to Load'}
      onResetToHome={() => setActiveDrawer(null)}
    >
      <Suspense fallback={<SuspenseFallback oceanEnabled={featureFlags.ocean_intro} label={tf('status-loading-drawer')} />}>
        {drawerId === 'notebook' ||
        drawerId === 'deck_logbook' ||
        drawerId === 'correspondence' ||
        drawerId === 'autonomous_wave2' ? (
          renderLegacyDrawer(drawerId)
        ) : (
          <DrawerHostBridge moduleId={drawerId} renderLegacy={renderLegacyDrawer} />
        )}
      </Suspense>
    </CaelusErrorBoundary>
  );

  const counterPlan = useMemo(
    () =>
      activeRoute && resolvedBundle
        ? { route: activeRoute, vessel: selectedVessel, evalBundle: resolvedBundle, commercial: commercialSummary, maintenance: maintenanceSummary, avgTicketFareEur, expectedLoadFactorPct, fuelPriceEurPerTon }
        : null,
    [activeRoute, selectedVessel, resolvedBundle, commercialSummary, maintenanceSummary, avgTicketFareEur, expectedLoadFactorPct, fuelPriceEurPerTon]
  );

  /** A redrawn screen names itself from the frame's list, so its words stay out of the entry bundle. */
  const renderWorkPage = (id: WorkPageId) => {
    const port = destinationPort ?? originPort;
    const place = port ? { lat: port.lat, lon: port.lon, name: port.name } : null;
    const back = () => {
      // A route page shown in place of the map, for want of a route, goes back to the sea.
      if (!workPage) setScreen('home');
      setWorkPage(null);
    };
    return (
      <CaelusErrorBoundary
        key={id}
        fallbackTitle={locale === 'tr' ? 'Modül Yüklenemedi' : 'Module Failed to Load'}
        onResetToHome={back}
      >
        <Suspense fallback={<SuspenseFallback oceanEnabled={featureFlags.ocean_intro} label={tf('status-loading-module')} />}>
          {id === 'settings' ? (
            <SettingsPageLazy
              place={place}
              light={lightingPref}
              onLight={setLightingPref}
              theme={themeMode}
              onTheme={setThemeMode}
              access={accessibilityPrefs}
              onAccess={setAccessibilityPrefs}
              persona={activeMenuPersona}
              onPersona={handleChangeMenuPersona}
              bridgeNight={{ on: bridgeNightOpen, toggle: () => setBridgeNightOpen((v) => !v) }}
              offline={{ on: offlineMode, toggle: toggleOfflineMode }}
              redaction={{ on: redacted, toggle: () => setRedacted((v) => !v) }}
              board={{ on: boardMode, toggle: () => setBoardMode((v) => !v) }}
              meter={{ on: forensicHudOpen, toggle: () => setForensicHudOpen((v) => !v) }}
              flags={featureFlags}
              onOpen={handleOpenWork}
              onBack={back}
            />
          ) : id === 'voyage_start' ? (
            <VoyageStartPageLazy
              place={place}
              fleet={allFleetVessels}
              ship={selectedVessel}
              from={originPort?.unlocode ?? ''}
              to={destinationPort?.unlocode ?? ''}
              onRoute={(a, b, imo) => {
                setOriginPort(a);
                setDestinationPort(b);
                setViaPoints([]);
                const chosen = allFleetVessels.find((v) => v.imo === imo);
                if (chosen) setSelectedVessel(chosen);
              }}
              onAddShip={() => handleSelectPrimaryDomain('fleet')}
              onMap={() => handleOpenWork('globe')}
              onFollow={() => {
                setWorkPage(null);
                setActiveDrawer(null);
                setScreen('passage');
              }}
              onLog={() => handleOpenWork('deck_logbook')}
              onPort={() => {
                handleSelectPrimaryDomain('ports_authorities');
                setSeferSubTab('port');
              }}
              onBreaks={(question) =>
                handleAskCoreWithContext(
                  { screenId: 'voyage_start', shipImo: selectedVessel?.imo, shipName: selectedVessel?.name, portUnlocode: destinationPort?.unlocode, portName: destinationPort?.name },
                  question
                )
              }
              onBack={back}
            />
          ) : id === 'worldmonitor' ? (
            <StraitsPageLazy
              place={place}
              onOpenWorld={() => {
                window.location.hash = '#/world';
              }}
              onBack={back}
            />
          ) : id === 'world' ? (
            <SeaMapPageLazy
              place={place}
              onOpenWorldStage={() => {
                window.location.hash = '#/world';
              }}
              onOpenRoute={() => handleOpenWork('globe')}
              onOpenStraits={() => handleOpenWork('worldmonitor')}
              onBack={back}
            />
          ) : id === 'globe' ? (
            <PassagePageLazy
              place={place}
              origin={originPort}
              destination={destinationPort}
              route={activeRoute}
              routeState={routeState}
              vessel={selectedVessel}
              fleet={allFleetVessels}
              speedKnots={effectiveSpeedKnots}
              windOverrideKnots={windOverrideKnots}
              weather={routeWeather}
              offlineMode={offlineMode}
              onSelectOrigin={setOriginPort}
              onSelectDestination={setDestinationPort}
              onPortLimits={handlePortLimits}
              onSelectVessel={setSelectedVessel}
              onChangeSpeed={setSpeedOverrideKnots}
              onChangeWindOverride={setWindOverrideKnots}
              onOpenLiveMap={() => {
                if (activeRoute) {
                  setWorkPage(null);
                  setActiveDrawer(null);
                  setScreen('passage');
                }
              }}
              onOpenKahin={() => {
                setWorkPage(null);
                openKahinOnSea(Boolean(activeRoute));
              }}
              onOpenAlternatives={() => handleOpenWork('route_alternatives')}
              onOpenSafety={() => handleOpenWork('route_safety')}
              onOpenFuel={() => handleOpenWork('fuel_emissions')}
              onOpenLog={() => handleOpenWork('deck_logbook')}
              onBack={back}
            />
          ) : isModulePage(id) ? (
            <ModulePageLazy id={id} place={place} onChooseRoute={() => handleOpenWork('globe')} onChooseShip={() => handleSelectPrimaryDomain('fleet')} onShipFigures={handleShipFigures} renderMain={renderPageMain} onBack={back} />
          ) : id === 'port_agents' ? (
            <AgentsPageLazy
              place={place}
              port={port}
              imo={selectedVessel?.imo ?? ''}
              ctx={visionModulesCtx}
              onPort={() => handleSelectPrimaryDomain('ports_authorities')}
              onChooseRoute={() => handleOpenWork('globe')}
              onBack={back}
            />
          ) : id === 'fuel_emissions' ? (
            <FuelPageLazy place={place} onBack={back} />
          ) : id === 'compare' ? (
            <ComparePageLazy place={place} fleetVessels={allFleetVessels} activeShipImo={selectedVessel?.imo ?? null} onBack={back} />
          ) : id === 'route_alternatives' ? (
            <RouteOptionsPageLazy
              place={place}
              origin={originPort ?? null}
              destination={destinationPort ?? null}
              speedKnots={speedOverrideKnots ?? (selectedVessel && selectedVessel.serviceSpeedKnots > 0 ? selectedVessel.serviceSpeedKnots : null)}
              vessel={selectedVessel ?? null}
              routeOptions={routeOptions}
              showAlternatives={featureFlags.route_alternatives}
              showScenario={featureFlags.scenario_simulator}
              onChooseRoute={() => handleOpenWork('globe')}
              onBack={back}
            />
          ) : id === 'crew_stcw' ? (
            <CrewPageLazy place={place} onBack={back} />
          ) : id === 'company_team' ? (
            <CompanyPageLazy place={place} flags={featureFlags} onBack={back} />
          ) : id === 'marketplace' ? (
            <MarketPageLazy unlocode={port?.unlocode ?? ''} place={place} onOpenCompany={() => handleOpenWork('company_team')} onBack={back} />
          ) : id === 'market_watch' ? (
            <GazettePageLazy place={place} onOpenStraits={() => handleOpenWork('worldmonitor')} onBack={back} />
          ) : id === 'gauges' ? (
            <GaugesPageLazy ctx={visionModulesCtx} place={place} onChoose={() => handleOpenWork('globe')} onBack={back} />
          ) : id === 'data_status' ? (
            <DataStatusPageLazy place={place} offlineMode={offlineMode} onOpen={handleOpenWork} onBack={back} />
          ) : id === 'verification' ? (
            <VerificationPageLazy place={place} onBack={back} />
          ) : id === 'exports' ? (
            <ExportsPageLazy place={place} handlers={screenExportHandlers} onBack={back} />
          ) : id === 'field_mode' ? (
            <FieldModePageLazy place={place} onOpen={handleOpenWork} onBack={back} />
          ) : id === 'guided_demo' ? (
            <DemoPageLazy
              place={place}
              active={guidedDemoActive}
              paused={guidedDemoPaused}
              elapsedSec={guidedDemoElapsedSec}
              onStart={() => {
                setWorkPage(null);
                startGuidedDemo();
              }}
              onStartAt={(startSec) => {
                setWorkPage(null);
                setGuidedDemoElapsedSec(startSec);
                setGuidedDemoPaused(false);
                setGuidedDemoActive(true);
              }}
              onTogglePause={() => setGuidedDemoPaused((p) => !p)}
              onStop={() => {
                setGuidedDemoActive(false);
                setGuidedDemoPaused(false);
                setGuidedDemoElapsedSec(0);
              }}
              onBack={back}
            />
          ) : id === 'how_it_works' ? (
            <HowItWorksPageLazy place={place} onOpen={handleOpenWork} onBack={back} />
          ) : id === 'design_system' ? (
            <DesignSystemPageLazy place={place} onOpen={handleOpenWork} onBack={back} />
          ) : id === 'local_vault' ? (
            <VaultPageLazy place={place} onVerify={() => handleOpenWork('verification')} onBack={back} />
          ) : id === 'autonomous_wave2' ? (
            <DayEndPageLazy
              place={place}
              corridor={activeRoute ? `${activeRoute.origin.unlocode}-${activeRoute.destination.unlocode}` : null}
              plan={counterPlan}
              latestTariff={latestCompetitorParse}
              startAtTariff={wave2Tab === 'competitor_parser'}
              onFindRoutes={() => {
                setWave2Tab('whitespace');
                if (!activeRoute) {
                  ensureRouteAndEnterPassage();
                  return;
                }
                // The route finder is still in the old drawer, over the passage map.
                setWorkPage(null);
                setScreen('passage');
                setActiveDrawer('autonomous_wave2');
              }}
              onBack={back}
            />
          ) : id === 'deck_logbook' ? (
            <DeckLogPageLazy
              entries={deckLogEntries}
              place={place}
              onAddEntry={async (note) => void (await handleAddDeckLog(note))}
              onOpenNotebook={opensAsPage('notebook', featureFlags.horizon_next) ? () => handleOpenWork('notebook') : undefined}
              onBack={back}
            />
          ) : (
            <LettersPageLazy
              vessel={selectedVessel}
              route={activeRoute}
              place={place}
              latestResult={latestCorrespondence}
              onResultReady={setLatestCorrespondence}
              onBack={back}
            />
          )}
        </Suspense>
      </CaelusErrorBoundary>
    );
  };

  const startVoyageFromShip = () => {
    if (opensAsPage('voyage_start', featureFlags.horizon_next)) {
      setWorkPage('voyage_start');
      return;
    }
    setSeferSubTab('wizard');
    setSeferPortFocus(null);
    setScreen('home');
    setHomeTab('agencies');
  };
  const openShipOnGlobe = (v: VerifiedImoVessel) => {
    setSelectedVessel(v);
    // No voyage chosen: ask for its ports, never make up a route.
    if (!activeRoute) {
      ensureRouteAndEnterPassage();
      return;
    }
    setScreen('passage');
    setViewMode('globe3d');
  };
  const renderFleetWorkshop = () => (
    <FleetStudioView
      newMenuEnabled={newMenuEnabled}
      oceanIntroEnabled={featureFlags.ocean_intro}
      selectedVessel={selectedVessel}
      destinationUnlocode={destinationPort?.unlocode ?? originPort?.unlocode ?? null}
      destinationName={destinationPort?.name ?? originPort?.name ?? null}
      deckLogCount={deckLogEntries.length}
      pendingCoreShipQuery={pendingCoreShipQuery}
      onStartVoyageFromShip={startVoyageFromShip}
      onAskCore={handleAskCoreWithContext}
      onShipOnboarded={handleShipOnboarded}
      activeBerthDepthMeters={originPort?.maxDepthMeters ?? destinationPort?.maxDepthMeters ?? undefined}
      onVesselSealed={(v) => setSelectedVessel(v)}
      onSelectVaultedVessel={(v) => setSelectedVessel(v)}
      onOpenOnGlobe={openShipOnGlobe}
      onNotifySuccess={notifyCalmSuccess}
    />
  );

  const renderHomeTabContent = (tab: Exclude<HomeHubTab, 'passage'>) => (
    <CaelusErrorBoundary
      fallbackTitle={locale === 'tr' ? 'Modül Yüklenemedi' : 'Module Failed to Load'}
      onResetToHome={() => {
        setScreen('home');
        setHomeTab('passage');
      }}
    >
      <Suspense fallback={<SuspenseFallback oceanEnabled={featureFlags.ocean_intro} label={tf('status-loading-module')} />}>
      {tab === 'fleet_studio' ? (
        <FleetHorizon
          selectedVessel={selectedVessel}
          homePort={destinationPort?.unlocode ?? originPort?.unlocode ?? null}
          asked={pendingCoreShipQuery}
          onSelectVessel={setSelectedVessel}
          onStartVoyage={startVoyageFromShip}
          onAskCore={handleAskCoreWithContext}
          onOpenOnGlobe={openShipOnGlobe}
          onBack={goHomeSea}
          workshop={renderFleetWorkshop()}
        />
      ) : tab === 'agencies' ? (
        <PortsAuthoritiesOperationalView
          initialUnlocode={destinationPort?.unlocode ?? originPort?.unlocode ?? ''}
          initialVesselImo={selectedVessel?.imo ?? ''}
          visionCtx={visionModulesCtx}
          newMenuEnabled={newMenuEnabled}
          controlledSeferTab={seferSubTab}
          controlledPortFocus={seferPortFocus}
          originPort={originPort}
          destinationPort={destinationPort}
          selectedShipName={selectedVessel?.name ?? null}
          fleetVessels={allFleetVessels.map((v) => ({ imo: v.imo, name: v.name }))}
          routeDistanceNm={activeRoute?.totalDistanceNm ?? null}
          routeCosts={
            activeRoute && resolvedBundle
              ? {
                  dailyFuelEur: resolvedBundle.optimization.dailyFuelCostEur,
                  dailyEtsEur: resolvedBundle.optimization.dailyEtsCarbonCostEur,
                  dailyPortDuesEur: resolvedBundle.optimization.dailyPortDuesEur,
                  dailyNetMarginEur: resolvedBundle.optimization.dailyNetOperatingMarginEur,
                }
              : null
          }
          onSelectOriginPort={setOriginPort}
          onSelectDestinationPort={setDestinationPort}
          onOpenRoutePlanner={() => {
            if (originPort && destinationPort && originPort.unlocode !== destinationPort.unlocode) {
              setScreen('passage');
            } else {
              setScreen('home');
              setHomeTab('passage');
            }
          }}
          onAskCore={handleAskCoreWithContext}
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
          initialUnlocode={destinationPort?.unlocode ?? originPort?.unlocode ?? ''}
          initialVesselImo={selectedVessel?.imo ?? ''}
          newMenuEnabled={newMenuEnabled}
          controlledSeferTab={seferSubTab}
          controlledPortFocus={seferPortFocus}
          originPort={originPort}
          destinationPort={destinationPort}
          selectedShipName={selectedVessel?.name ?? null}
          fleetVessels={allFleetVessels.map((v) => ({ imo: v.imo, name: v.name }))}
          routeDistanceNm={activeRoute?.totalDistanceNm ?? null}
          routeCosts={
            activeRoute && resolvedBundle
              ? {
                  dailyFuelEur: resolvedBundle.optimization.dailyFuelCostEur,
                  dailyEtsEur: resolvedBundle.optimization.dailyEtsCarbonCostEur,
                  dailyPortDuesEur: resolvedBundle.optimization.dailyPortDuesEur,
                  dailyNetMarginEur: resolvedBundle.optimization.dailyNetOperatingMarginEur,
                }
              : null
          }
          onSelectOriginPort={setOriginPort}
          onSelectDestinationPort={setDestinationPort}
          onOpenRoutePlanner={() => {
            if (originPort && destinationPort && originPort.unlocode !== destinationPort.unlocode) {
              setScreen('passage');
            } else {
              setScreen('home');
              setHomeTab('passage');
            }
          }}
          onAskCore={handleAskCoreWithContext}
        />
      ) : tab === 'executive' ? (
        <ExecutiveFinanceOperationalView
          visionCtx={visionModulesCtx}
          commercial={commercialSummary}
          maintenance={maintenanceSummary}
          onAskCore={handleAskCoreWithContext}
        />
      ) : tab === 'market_watch' ? (
        <MarketWatchView onOpenStraits={() => handleSelectPrimaryDomain('worldmonitor')} />
      ) : tab === 'worldmonitor' ? (
        <StraitsTrafficView oceanIntroEnabled={featureFlags.ocean_intro} />
      ) : tab === 'gbrain' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', width: '100%' }}>
          <SystemSecurityAuditPanel />
          <GBrainCorporateTab />
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px', width: '100%' }}>
          {isTauriRuntime() ? <LocalModelCard /> : null}
          <div id="caelus-core-7agent-console" style={{ width: '100%' }}>
            <FloatingVoiceAssistant
              route={activeRoute}
              vessel={selectedVessel}
              evalBundle={resolvedBundle}
              checkedSources={checkedSources}
              embeddedFullPage={true}
              screenContext={assistantContext}
              dispatchers={assistantDispatchers}
              externalContextPrompt={externalCorePrompt}
              onOpenKahin={() => openKahinOnSea(false)}
            />
          </div>
          <V7LivingMindHubLazy
            selectedVesselImo={selectedVessel?.imo ?? null}
            selectedPortUnlocode={(destinationPort ?? originPort)?.unlocode ?? null}
            onJumpToConsole={() => {
              if (typeof document !== 'undefined') {
                document
                  .getElementById('caelus-core-7agent-console')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }
            }}
          />
        </div>
      )}
      </Suspense>
    </CaelusErrorBoundary>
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
        windKnots: engineWindKnots,
      },
      setParams: (patch) => {
        if (planLocked) return;
        if (typeof patch.fuelPriceEurPerTon === 'number') setFuelPriceEurPerTon(patch.fuelPriceEurPerTon);
        if (typeof patch.expectedLoadFactorPct === 'number') setExpectedLoadFactorPct(patch.expectedLoadFactorPct);
        if (typeof patch.avgTicketFareEur === 'number') setAvgTicketFareEur(patch.avgTicketFareEur);
        if (typeof patch.speedKnots === 'number') setSpeedOverrideKnots(patch.speedKnots);
        if (typeof patch.windKnots === 'number') setWindOverrideKnots(patch.windKnots);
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
      engineWindKnots,
      role,
      planLocked,
    ]
  );

  const corridorCode =
    originPort && destinationPort
      ? `${originPort.unlocode} → ${destinationPort.unlocode}`
      : null;

  const menuBadgeCounts = useMemo(
    () => ({
      fleetCount: allFleetVessels.length,
      activeVoyageCount: originPort && destinationPort ? 1 : 0,
      openIngestCount: ingestJobs.length,
      warningCount: activeWatchlistAlerts.filter((a) => !a.dismissed).length,
    }),
    [allFleetVessels.length, originPort, destinationPort, ingestJobs.length, activeWatchlistAlerts]
  );

  const bridgeNightTelemetry = useMemo<BridgeNightTelemetrySnapshot>(() => {
    const refPort = destinationPort ?? originPort;
    const clock = formatClockForTimeZone(
      bridgeClockNow,
      locale,
      regionalPrefs.timeZoneMode,
      refPort ? { lat: refPort.lat, lon: refPort.lon, ianaOverride: bridgePortIana } : null
    );
    const activeAlerts = activeWatchlistAlerts.filter((a) => !a.dismissed);
    const ukcVal =
      resolvedBundle?.safety?.status === 'OK' ? resolvedBundle.safety.effectiveUkcMeters : null;
    return {
      vesselName: selectedVessel?.name ?? null,
      vesselImo: selectedVessel?.imo ?? null,
      corridorLabel: corridorCode,
      distanceLabel: activeRoute ? formatUserDistance(activeRoute.totalDistanceNm, regionalPrefs) : null,
      speedLabel:
        selectedVessel && Number.isFinite(effectiveSpeedKnots)
          ? formatUserSpeed(effectiveSpeedKnots, regionalPrefs)
          : null,
      courseDeg: null,
      windLabel:
        activeRoute && chosenWindKnots !== null ? formatUserSpeed(chosenWindKnots, regionalPrefs) : null,
      waveLabel: activeRoute && chosenWaveM !== null ? formatUserDepth(chosenWaveM, regionalPrefs) : null,
      visibilityLabel: null,
      ukcMarginLabel:
        typeof ukcVal === 'number' && Number.isFinite(ukcVal)
          ? formatUserDepth(ukcVal, regionalPrefs)
          : null,
      nextPortLabel: destinationPort ? `${destinationPort.name} (${destinationPort.unlocode})` : null,
      clockLabel: clock.timeText,
      clockZoneLabel: clock.zoneLabel,
      weatherObservedLabel: null,
      weatherSourceLabel: null,
      activeAlertCount: activeAlerts.length,
      topAlertHeadline: activeAlerts[0]?.titleTr ?? null,
    };
  }, [
    destinationPort,
    originPort,
    bridgeClockNow,
    locale,
    regionalPrefs,
    bridgePortIana,
    activeWatchlistAlerts,
    resolvedBundle,
    activeRoute,
    selectedVessel,
    corridorCode,
    effectiveSpeedKnots,
    chosenWindKnots,
    chosenWaveM,
  ]);

  const handleOpenSeparateBridgeWindow = useCallback(() => {
    if (!nativeBridgeActive) return;
    void openNativeBridgeWindow(bridgeNightTelemetry).then((opened) => {
      if (opened) setBridgeSeparateWindowOpen(true);
    });
  }, [nativeBridgeActive, bridgeNightTelemetry]);

  // C2.2: Sync open state of the dedicated `bridge` window and stream live telemetry while open.
  useEffect(() => {
    if (!nativeBridgeActive) return;
    let alive = true;
    const syncOpenState = () => {
      void getNativeBridgeWindowState().then((st) => {
        if (alive && st) setBridgeSeparateWindowOpen(st.open);
      });
    };
    syncOpenState();
    window.addEventListener('focus', syncOpenState);
    const id = window.setInterval(syncOpenState, 15_000);
    return () => {
      alive = false;
      window.removeEventListener('focus', syncOpenState);
      window.clearInterval(id);
    };
  }, [nativeBridgeActive]);

  useEffect(() => {
    if (!nativeBridgeActive || !bridgeSeparateWindowOpen) return;
    void pushNativeBridgeTelemetry(bridgeNightTelemetry);
  }, [nativeBridgeActive, bridgeSeparateWindowOpen, bridgeNightTelemetry]);

  const inPassage = screen === 'passage' && Boolean(activeRoute);
  const goHomeSea = () => {
    setWorkPage(null);
    setScreen('home');
    setHomeTab('passage');
    setLogoResetPulse((n) => n + 1);
  };
  const openQuickJump = useCallback((q?: string) => {
    setCmdOsQuery(q ?? '');
    setCmdOsPulse((n) => n + 1);
  }, []);
  const startGuidedDemo = () => {
    setGuidedDemoElapsedSec(0);
    setGuidedDemoPaused(false);
    setGuidedDemoActive(true);
  };
  const screenExportHandlers = {
    onPrintA4: () => handleCommandQuickAction('print_white_a4'),
    onPrintAuthority: () => handleCommandQuickAction('print_redacted_authority'),
    onCopySummary: () => handleCommandQuickAction('copy_5line_summary'),
    onOpenStudio3d: () => {
      setScreen('home');
      setHomeTab('fleet_studio');
    },
  };
  const handleSelectNavRecent = (rec: NavRecentEntry) => {
    setWorkPage(null);
    if (rec.kind === 'ship') {
      const found = allFleetVessels.find((v) => v.imo === rec.id);
      if (found) setSelectedVessel(found);
      setScreen('home');
      setHomeTab('fleet_studio');
    } else {
      const port = getPortByUnlocode(rec.id);
      if (port) {
        if (!originPort || originPort.unlocode === port.unlocode) setOriginPort(port);
        else setDestinationPort(port);
      }
      setScreen('home');
      setHomeTab('passage');
    }
  };

  /** The horizon frame's list has the open passage drawer and the voyage form as screens of their own. */
  const currentWorkScreen: WorkScreenId | null = workPage
    ? workPage
    : inPassage
      ? (activeDrawer ?? 'globe')
      : homeTab === 'agencies' && seferSubTab === 'wizard'
      ? 'voyage_start'
      : activePrimaryDomain === 'globe'
        ? null
        : activePrimaryDomain;

  const hiddenWorkScreens = useMemo(() => {
    const off: WorkScreenId[] = [];
    if (!featureFlags.world_stage) off.push('world');
    if (!featureFlags.route_alternatives && !featureFlags.scenario_simulator) off.push('route_alternatives');
    if (!featureFlags.fuel_emissions) off.push('fuel_emissions');
    if (!featureFlags.compare_mode) off.push('compare');
    if (!featureFlags.horizon_next) {
      off.push('port_agents');
      off.push('exports');
    }
    return new Set(off);
  }, [featureFlags]);

  /** Opens one screen of the horizon frame's list; each lands where the old rail, bar or home screen led. */
  const handleOpenWork = (id: WorkScreenId) => {
    switch (id) {
      case 'globe':
        if (opensAsPage(id, featureFlags.horizon_next)) {
          setWorkPage(id);
          return;
        }
        if (activeRoute) {
          setWorkPage(null);
          setActiveDrawer(null);
          setScreen('passage');
        } else {
          handleSelectPrimaryDomain('globe');
        }
        return;
      case 'worldmonitor':
        if (opensAsPage(id, featureFlags.horizon_next)) {
          setWorkPage(id);
          return;
        }
        handleSelectPrimaryDomain(id);
        return;
      case 'fleet':
      case 'ports_authorities':
      case 'manifests_commercial':
      case 'executive_finance':
      case 'assistant':
        handleSelectPrimaryDomain(id);
        return;
      case 'market_watch':
        if (opensAsPage(id, featureFlags.horizon_next)) setWorkPage(id);
        else handleSelectPrimaryDomain(id);
        return;
      case 'local_vault':
        setWorkPage('local_vault');
        return;
      case 'verification':
        if (opensAsPage(id, featureFlags.horizon_next)) {
          setWorkPage(id);
          return;
        }
        handleSelectPrimaryDomain('local_vault');
        return;
      case 'exports':
        setWorkPage('exports');
        return;
      case 'voyage_start':
        if (opensAsPage(id, featureFlags.horizon_next)) {
          setWorkPage(id);
          return;
        }
        handleSelectPrimaryDomain('ports_authorities');
        setSeferSubTab('wizard');
        return;
      case 'world':
        if (opensAsPage(id, featureFlags.horizon_next)) {
          setWorkPage(id);
          return;
        }
        window.location.hash = '#/world';
        return;
      case 'route_alternatives':
        if (opensAsPage(id, featureFlags.horizon_next)) setWorkPage(id);
        else setRouteAlternativesOpen(true);
        return;
      case 'fuel_emissions':
        if (opensAsPage(id, featureFlags.horizon_next)) setWorkPage(id);
        else setFuelEmissionsOpen(true);
        return;
      case 'compare':
        if (opensAsPage(id, featureFlags.horizon_next)) setWorkPage(id);
        else setCompareOpen(true);
        return;
      case 'port_agents':
        setWorkPage(id);
        return;
      case 'marketplace':
        if (opensAsPage(id, featureFlags.horizon_next)) {
          setWorkPage(id);
          return;
        }
        handleSelectPrimaryDomain('ports_authorities');
        revealWhenMounted('[data-testid="port-call-marketplace-hub"]');
        return;
      case 'company_team':
        if (opensAsPage(id, featureFlags.horizon_next)) {
          setWorkPage(id);
          return;
        }
        handleSelectPrimaryDomain('fleet');
        revealWhenMounted('[data-testid="company-workspace"], [data-testid="company-onboarding"], [data-testid="company-auth"]');
        return;
      case 'settings':
        setWorkPage('settings');
        return;
      case 'gauges':
        if (opensAsPage(id, featureFlags.horizon_next)) {
          setWorkPage(id);
          return;
        }
        handleSelectPrimaryDomain('globe');
        setBridgeInspectorOpen(true);
        return;
      case 'guided_demo':
        if (opensAsPage(id, featureFlags.horizon_next)) {
          setWorkPage(id);
          return;
        }
        startGuidedDemo();
        return;
      case 'how_it_works':
      case 'data_status':
      case 'field_mode':
      case 'design_system':
        if (opensAsPage(id, featureFlags.horizon_next)) {
          setWorkPage(id);
          return;
        }
        handleSelectPrimaryDomain('globe');
        setHomePanel({ id });
        return;
      case 'notary':
      case 'notary_verify':
      case 'wait_killer': {
        const hash = k7SurfaceHash(id);
        if (hash) window.location.hash = hash;
        return;
      }
      case 'negotiation_room': {
        const hash = k7SurfaceHash(id);
        if (hash) window.location.hash = hash;
        setWorkPage(null);
        setScreen('home');
        setHomeTab('agencies');
        revealWhenMounted('[data-testid="port-call-marketplace-hub"]');
        return;
      }
      case 'autonomous_wave2':
        setWave2Tab('eod_variance');
        ensureRouteAndEnterPassage(id);
        return;
      default:
        ensureRouteAndEnterPassage(id);
    }
  };

  const handleOpenPlace = (place: FramePlace) => {
    if (place === 'filo') handleOpenWork('fleet');
    else if (place === 'sefer') handleOpenWork(activeRoute ? 'globe' : 'voyage_start');
    else if (place === 'cekirdek') handleOpenWork('assistant');
    else handleOpenWork('executive_finance');
  };

  return (
    <CaelusProvider value={caelusContextValue}>
      <div
        className="hf-root"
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
        {featureFlags.ocean_intro && (
          <Suspense fallback={null}>
            <OceanIntroOverlayLazy enabled={featureFlags.ocean_intro} />
          </Suspense>
        )}
        <Suspense fallback={<div style={{ height: '64px', flex: 'none' }} aria-hidden="true" />}>
          <HorizonFrameLazy
            activeDomain={activePrimaryDomain}
            inPassage={inPassage}
            page={workPage}
            badgeCounts={menuBadgeCounts}
            companyBrand={featureFlags.company_white_label ? companyBrand : null}
            oceanIntroEnabled={featureFlags.ocean_intro}
            current={currentWorkScreen}
            persona={activeMenuPersona}
            ship={selectedVessel ? { imo: selectedVessel.imo, name: selectedVessel.name } : null}
            voyage={activeRoute ? corridorCode : null}
            recents={navRecents}
            hidden={hiddenWorkScreens}
            redaction={{ on: redacted, toggle: () => setRedacted((v) => !v) }}
            board={{ on: boardMode, toggle: () => setBoardMode((v) => !v) }}
            bridgeNight={{ on: bridgeNightOpen, toggle: () => setBridgeNightOpen((v) => !v) }}
            exportHandlers={screenExportHandlers}
            onOpen={handleOpenWork}
            onRecent={handleSelectNavRecent}
            onShipPapers={() => ensureRouteAndEnterPassage('class_fleet')}
            onShipRoute={() => handleOpenWork('globe')}
            onSearch={openQuickJump}
            onAsk={handleCoreBarQuery}
            onHome={goHomeSea}
            onPlace={handleOpenPlace}
            onEmergency={() => {
              if (featureFlags.crisis_room) setCrisisOpen(true);
              else handleOpenWork('emergency_cards');
            }}
          />
        </Suspense>

        <div
          className="caelus-workspace-shell"
          data-new-menu={newMenuEnabled ? 'true' : 'false'}
          data-rail-hidden="true"
          style={{ '--caelus-rail-active-w': '0px' } as React.CSSProperties}
        >

          <div className="caelus-workspace-main">
            {workPage ? (
              renderWorkPage(workPage)
            ) : screen === 'passage' && routeState === 'calculating' ? (
              <SuspenseFallback oceanEnabled={featureFlags.ocean_intro} />
            ) : screen === 'passage' && !activeRoute && routeState !== 'ready' ? (
              renderWorkPage('globe')
            ) : screen === 'passage' && activeRoute ? (
              <CaelusErrorBoundary
                fallbackTitle={locale === 'tr' ? '3B Sefer Sahnesi Yüklenemedi' : '3D Passage Scene Failed to Load'}
                onResetToHome={() => {
                  setScreen('home');
                  setHomeTab('passage');
                }}
              >
                {commandShellMode ? (
                  <Suspense fallback={<SuspenseFallback oceanEnabled={featureFlags.ocean_intro} />}>
                    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
                      <button
                        type="button"
                        data-testid="exit-command-shell-btn"
                        onClick={() => setCommandShellMode(false)}
                        className="caelus-btn-ghost"
                        style={{
                          position: 'absolute',
                          bottom: '16px',
                          right: '16px',
                          zIndex: 45,
                          padding: '6px 10px',
                          fontSize: '12px',
                          fontWeight: 600,
                        }}
                      >
                        {standardViewWord()}
                      </button>
                      <CarbonAppShell
                        route={activeRoute as unknown as import('./contracts').SeaRouteResult}
                        selectedVessel={selectedVessel as unknown as import('./contracts').VesselSpec | null}
                        onSelectVessel={(v) => setSelectedVessel(v as unknown as VerifiedImoVessel | null)}
                        sceneMode={viewMode === 'ship360' ? 'studio3d' : viewMode}
                        onChangeSceneMode={(m) =>
                          setViewMode(m === 'studio3d' ? 'ship360' : m)
                        }
                        renderDrawerContent={(drawerId) =>
                          renderPassageDrawer(
                            drawerId === 'route_physics'
                              ? 'route_safety'
                              : drawerId === 'colregs_radar'
                                ? 'agents_competitors'
                                : drawerId === 'berthing_convoy'
                                  ? 'commercial_class'
                                  : 'autonomous_wave2'
                          )
                        }
                        renderSceneStage={({ sceneMode: sm, lighting: lt, voyageProgress: vp }) =>
                          sm === 'studio3d' ? (
                            <ShipStudio360Lazy
                              vessel={selectedVessel}
                              windSpeedKnots={engineWindKnots}
                              windDirectionDeg={chosenWindDirDeg ?? 0}
                              onOpenVesselSelector={() => {
                                setCommandShellMode(false);
                                setScreen('home');
                                setHomeTab('fleet_studio');
                              }}
                            />
                          ) : (
                            <MaritimeMapSceneLazy
                              route={activeRoute}
                              vessel={selectedVessel}
                              globeMode={sm === 'globe3d'}
                              bridgeLighting={lt}
                              voyageProgress={vp}
                              windSpeedKnots={chosenWindKnots}
                              windDirectionDeg={chosenWindDirDeg}
                              weatherStatusLabel={routeWeather.statusText}
                              showPortDensity={false}
                              showWindParticles={true}
                              onSelectPortFromMap={(port) => {
                                if (originPort && port.unlocode !== originPort.unlocode) {
                                  setDestinationPort(port);
                                  setViaPoints([]);
                                }
                              }}
                              onUpdateViaPoints={setViaPoints}
                            />
                          )
                        }
                      />
                    </div>
                  </Suspense>
                ) : (
                <PassageSimulatorShell
                  route={activeRoute}
                  selectedVessel={selectedVessel}
                  bridgeLighting={bridgeLighting}
                  windSpeedKnots={chosenWindKnots}
                  windDirectionDeg={chosenWindDirDeg}
                  weatherStatusLabel={routeWeather.statusText}
                  onOpenHorizonRoute={
                    opensAsPage('globe', featureFlags.horizon_next)
                      ? () => setWorkPage('globe')
                      : undefined
                  }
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
                      setWatchlistAlertsSimulated(watchlistWeatherSimulated);
                      setWatchlistAlerts(
                        scanProactiveWatchlistAlerts({
                          activeCorridorCode: code,
                          windSpeedKnots: chosenWindKnots ?? undefined,
                          waveHeightMeters: watchlistWaveM ?? undefined,
                          activeVesselImo: selectedVessel?.imo ?? null,
                        })
                      );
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
                  onToggleCommandShell={() => setCommandShellMode(true)}
                  onOpenKahin={() => openKahinOnSea(true)}
                />
                )}
              </CaelusErrorBoundary>
            ) : (
              <>
                <HomeHubScreen
                  originPort={originPort}
                  destinationPort={destinationPort}
                  newMenuEnabled={newMenuEnabled}
                  fleetCount={allFleetVessels.length}
                  menuPersona={activeMenuPersona}
                  onChangeMenuPersona={handleChangeMenuPersona}
                  fleetVessels={allFleetVessels.map((v) => ({
                    imo: v.imo,
                    name: v.name,
                    shipType: v.shipTypeUnknown ? null : v.hullType ?? null,
                    flagIso2: v.flag ?? null,
                    loaMeters: v.hasVerifiedParticulars ? v.loaMeters : null,
                    beamMeters: v.hasVerifiedParticulars ? v.beamMeters : null,
                    draftMeters: v.hasVerifiedParticulars ? v.draftMeters : null,
                  }))}
                  selectedVessel={
                    selectedVessel
                      ? {
                          imo: selectedVessel.imo,
                          name: selectedVessel.name,
                          shipType: selectedVessel.shipTypeUnknown ? null : selectedVessel.hullType ?? null,
                          flagIso2: selectedVessel.flag ?? null,
                          loaMeters: selectedVessel.hasVerifiedParticulars ? selectedVessel.loaMeters : null,
                          beamMeters: selectedVessel.hasVerifiedParticulars ? selectedVessel.beamMeters : null,
                          draftMeters: selectedVessel.hasVerifiedParticulars ? selectedVessel.draftMeters : null,
                        }
                      : null
                  }
                  openIngestCount={ingestJobs.length}
                  commercialNetEur={
                    activeRoute && resolvedBundle
                      ? resolvedBundle.optimization.dailyNetOperatingMarginEur
                      : null
                  }
                  logoResetPulse={logoResetPulse}
                  onSelectVesselByImo={(imo) => {
                    const matched = allFleetVessels.find((v) => v.imo === imo);
                    if (matched) setSelectedVessel(matched);
                  }}
                  onAskCore={handleAskCoreWithContext}
                  onShipOnboarded={handleShipOnboarded}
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
                      <Suspense fallback={<div className="caelus-skeleton" data-testid="home-skeleton" aria-hidden="true" />}>
                        <MorningBriefingLazy
                          hideWhenEmpty={newMenuEnabled}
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
                  homeAsk={
                    !boardMode ? (
                      <Suspense fallback={<div className="caelus-skeleton caelus-home-sea-wait" data-testid="home-skeleton" aria-hidden="true" />}>
                        <CaelusSeaLazy
                          context={assistantContext}
                          dispatchers={assistantDispatchers}
                          onOpenFull={() => setHomeTab('assistant')}
                          place={originPort ?? destinationPort}
                          arrivalPort={destinationPort}
                          openKahinNonce={kahinOpenNonce}
                          onReturnToRoute={kahinFromRoute && activeRoute ? () => setScreen('passage') : null}
                        />
                      </Suspense>
                    ) : null
                  }
                  offlineMode={offlineMode}
                  onSelectDomain={handleSelectPrimaryDomain}
                  onOpenModule={(moduleId) => {
                    ensureRouteAndEnterPassage(moduleId as PassageDrawerId);
                  }}
                  onStartGuidedDemo={startGuidedDemo}
                  openPanel={homePanel}
                  onPanelOpened={() => setHomePanel(null)}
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

        {bridgeNightOpen && (
          <Suspense fallback={null}>
            <BridgeNightModeViewLazy
              open={bridgeNightOpen}
              onClose={handleCloseBridgeNight}
              telemetry={bridgeNightTelemetry}
              onNavigateDomain={(domain) => handleSelectPrimaryDomain(domain)}
              isNativeDesktop={nativeBridgeActive}
              alwaysOnTop={nativeBridgeActive ? bridgeAlwaysOnTop : undefined}
              onToggleAlwaysOnTop={nativeBridgeActive ? handleToggleBridgeAlwaysOnTop : undefined}
              isFullscreen={nativeBridgeActive ? bridgeFullscreen : undefined}
              onToggleFullscreen={nativeBridgeActive ? handleToggleBridgeFullscreen : undefined}
              onOpenSeparateWindow={nativeBridgeActive ? handleOpenSeparateBridgeWindow : undefined}
              captainVoiceSlot={featureFlags.captain_voice ? <CaptainVoiceModeLazy telemetry={bridgeNightTelemetry} /> : undefined}
            />
          </Suspense>
        )}

        <Suspense fallback={null}>
          <BulletinMiniPlayerLazy
            locale={locale}
            hidden={screen === 'home' && homeTab === 'market_watch'}
            onOpen={() => {
              setScreen('home');
              setHomeTab('market_watch');
            }}
          />
        </Suspense>

        {watchlistVisible && (
          <Suspense fallback={null}>
            <WatchlistNotificationCardLazy
              alerts={watchlistAlerts}
              activeIndex={watchlistIdx}
              visible={watchlistVisible}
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
          </Suspense>
        )}

        <Suspense fallback={null}>
          <UniversalDropOverlayLazy
            onFilesDropped={handleUniversalFilesDropped}
            jobs={ingestJobs}
            onDismissJob={(jobId) =>
              setIngestJobs((prev) => prev.filter((j) => j.jobId !== jobId))
            }
            onOpenJobTarget={handleOpenIngestTarget}
          />
        </Suspense>

        {openDocumentReview && documentReviews[openDocumentReview] && (
          <Suspense fallback={null}>
            <DroppedDocumentReviewLazy
              filename={documentReviews[openDocumentReview].filename}
              extraction={documentReviews[openDocumentReview].extraction}
              onCancel={() => setOpenDocumentReview(null)}
              onDone={(summary) => {
                const jobId = openDocumentReview;
                setOpenDocumentReview(null);
                setDocumentReviews((prev) => {
                  const next = { ...prev };
                  delete next[jobId];
                  return next;
                });
                setIngestJobs((prev) => prev.map((j) => (j.jobId === jobId ? { ...j, summaryTr: summary, targetAction: undefined } : j)));
              }}
            />
          </Suspense>
        )}

        {(featureFlags.route_alternatives || featureFlags.scenario_simulator) && routeAlternativesOpen && (
          <Suspense fallback={null}>
            <RouteAlternativesDrawerLazy
              origin={originPort ?? null}
              destination={destinationPort ?? null}
              speedKnots={
                speedOverrideKnots ??
                (selectedVessel?.serviceSpeedKnots && selectedVessel.serviceSpeedKnots > 0 ? selectedVessel.serviceSpeedKnots : null)
              }
              vessel={selectedVessel ?? null}
              routeOptions={routeOptions}
              showAlternatives={featureFlags.route_alternatives}
              showScenario={featureFlags.scenario_simulator}
              onClose={() => setRouteAlternativesOpen(false)}
            />
          </Suspense>
        )}

        {featureFlags.fuel_emissions && fuelEmissionsOpen && (
          <Suspense fallback={null}>
            <FuelEmissionsDrawerLazy onClose={() => setFuelEmissionsOpen(false)} />
          </Suspense>
        )}

        {featureFlags.crisis_room && crisisOpen && (
          <Suspense fallback={null}>
            <CrisisRoomDrawerLazy fleet={allFleetVessels.map((v) => ({ imo: v.imo, name: v.name }))} onClose={() => setCrisisOpen(false)} />
          </Suspense>
        )}

        {featureFlags.compare_mode && compareOpen && (
          <Suspense fallback={null}>
            <CompareDrawerLazy
              fleetVessels={allFleetVessels}
              activeShipImo={selectedVessel?.imo ?? null}
              onClose={() => setCompareOpen(false)}
            />
          </Suspense>
        )}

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

        {/* The home screen has no mounted toast of its own, so "choose the ports first" was never seen. */}
        {screen === 'home' && calmNotice && (
          <div role="status" data-testid="home-calm-notice" className="caelus-calm-toast caelus-no-print">
            <span>{calmNotice}</span>
          </div>
        )}

        {/* Keyboard-First Fuzzy Quick Jump ("Hızlı git", Ctrl+K, Shift+P) */}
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
          initialQuery={cmdOsQuery}
          onOpenScreen={handleOpenWork}
          hiddenScreens={hiddenWorkScreens}
          onAsk={handleCoreBarQuery}
        />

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
                  if (preDemoLightingRef.current) {
                    setLightingPref(preDemoLightingRef.current);
                    preDemoLightingRef.current = null;
                  }
                } else {
                  setGuidedDemoElapsedSec(CINEMATIC_DEMO_CHAPTERS[nextIdx].startSec);
                }
              }}
              onStop={() => {
                setGuidedDemoActive(false);
                setGuidedDemoPaused(false);
                setGuidedDemoElapsedSec(0);
                if (preDemoLightingRef.current) {
                  setLightingPref(preDemoLightingRef.current);
                  preDemoLightingRef.current = null;
                }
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
              externalContextPrompt={externalCorePrompt}
              onOpenKahin={() => openKahinOnSea(screen === 'passage')}
            />
          </Suspense>
        )}
      </div>
    </CaelusProvider>
  );
};

const App: React.FC = () => {
  const standaloneBridge =
    isTauriRuntime() &&
    !isAndroidTauriRuntime() &&
    readBrowserFeatureFlags().native_bridge &&
    isBridgeWindowHash();
  return (
    <I18nProvider initialLocale={readStoredUserLocale() ?? 'en'}>
      {standaloneBridge ? (
        <Suspense fallback={<div style={{ background: '#000000', minHeight: '100vh' }} />}>
          <StandaloneBridgeWindowLazy />
        </Suspense>
      ) : (
        <AppInner />
      )}
    </I18nProvider>
  );
};

export default App;
