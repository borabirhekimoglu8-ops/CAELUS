import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { consumePendingTarget } from '../screens/navigation';
import {
  Compass,
  BookOpen,
  Building2,
  TrendingUp,
  FileSpreadsheet,
  Flame,
  X,
  ClipboardList,
  Languages,
  Bell,
  Gauge,
  Wind,
  Sun,
  Moon,
  Sunset,
  Layers,
  Sparkles,
  Film,
} from 'lucide-react';
import { useI18n } from '../i18n';
import {
  LAYOUT_CONSTANTS,
  type PassageDrawerId,
  type SceneViewMode,
} from '../theme/caelusPalette';
import {
  applyBridgePaletteToDocument,
  ECDIS_BRIDGE_PALETTES,
  type BridgeLightingMode,
} from '../theme/ecdisPalettes';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';
import type { MaritimePort } from '../data/portsRegistry';
import { CompactVesselSelector } from './CompactVesselSelector';
import { CaelusBrandMark } from './CaelusBrandMark';
import { BathymetryUkcProfileStrip } from './BathymetryUkcProfileStrip';
import { PanelTransition } from './motion/PanelTransition';
import type { Wave2MapLayerFlags } from './TacticalPhysicsOverlaysDrawer';
import type {
  EphemeralSpatialLayerRecord,
  ParsedSpatialIntentOutcome,
} from '../assistant/spatialIntentEngine';
import { CaelusErrorBoundary } from './ui/CaelusErrorBoundary';
import { RouteResultPanel } from './route/RouteResultPanel';

const VoyageTimelineStripLazy = lazy(() =>
  import('./analysis/VoyageTimelineStrip').then((m) => ({ default: m.VoyageTimelineStrip }))
);
const TacticalPhysicsOverlaysDrawerLazy = lazy(() =>
  import('./TacticalPhysicsOverlaysDrawer').then((m) => ({
    default: m.TacticalPhysicsOverlaysDrawer,
  }))
);
const SpatialAssistantOverlayLazy = lazy(() =>
  import('./hud/SpatialAssistantOverlay').then((m) => ({
    default: m.SpatialAssistantOverlay,
  }))
);

const INITIAL_WAVE2_MAP_LAYERS: Wave2MapLayerFlags = {
  colregsCpa: true,
  iso15016WaveLoss: true,
  bathymetryUkc: true,
  turningBasin: true,
  anchorageHeat: false,
  greenCorridor: true,
  subseaInfra: true,
  spoofingAnomaly: false,
  convoyTactical: false,
};
import { RouteFlatFallback } from './route/RouteFlatFallback';
import { hasKnownDraft } from './route/vesselDraft';
import type { VisionModulesContextData } from '../modules/types';
import type {
  ExecutiveBriefingExportHandlers,
  LockedSpatialEntity,
  MapReadings,
  SpatialViewportContext,
} from '../map/MaritimeMapScene';
import { metresOrUnknown } from '../domain/ports/portLimits';

const RightInspectorDrawer = lazy(() =>
  import('./layout/RightInspectorDrawer').then((m) => ({ default: m.RightInspectorDrawer }))
);

const ModuleRailButtons = lazy(() =>
  import('../screens/ModuleRailButtons').then((m) => ({ default: m.ModuleRailButtons }))
);
const MaritimeMapScene = lazy(() =>
  import('../map/MaritimeMapScene').then((m) => ({ default: m.MaritimeMapScene }))
);
const ShipStudio360 = lazy(() =>
  import('../three/ShipStudio360').then((m) => ({ default: m.ShipStudio360 }))
);

/**
 * Ekran açıklık oranını deterministik olarak hesaplar (>= %85 kuralı ve Zen Modu %100 doğrulaması).
 */
export function computeOpenSceneViewportRatio(
  viewportWidth: number,
  viewportHeight: number,
  drawerOpen: boolean,
  zenMode = false
): number {
  if (zenMode) return 1.0;
  const totalArea = Math.max(1, viewportWidth * viewportHeight);
  const railArea = LAYOUT_CONSTANTS.LEFT_RAIL_WIDTH_PX * viewportHeight;
  const topRightControlArea = 640 * 42;
  const ukcStripArea = 700 * 80;
  const drawerArea = drawerOpen ? LAYOUT_CONSTANTS.DRAWER_WIDTH_PX * viewportHeight : 0;
  const occupied = Math.min(totalArea, railArea + topRightControlArea + ukcStripArea + drawerArea);
  return Number(((totalArea - occupied) / totalArea).toFixed(4));
}

interface PassageSimulatorShellProps {
  route: ComputedSeaRoute;
  selectedVessel: VerifiedImoVessel | null;
  onSelectVessel: (vessel: VerifiedImoVessel | null) => void;
  onBackToHome: () => void;
  onSelectDestinationPort?: (port: MaritimePort) => void;
  onUpdateViaPoints?: (viaPoints: [number, number][]) => void;
  renderDrawerBody?: (drawerId: NonNullable<PassageDrawerId>) => React.ReactNode;
  activeDrawer?: PassageDrawerId;
  onChangeDrawer?: (drawer: PassageDrawerId) => void;
  viewMode?: SceneViewMode;
  onChangeViewMode?: (mode: SceneViewMode) => void;
  offlineMode?: boolean;
  onToggleOfflineMode?: () => void;
  onOpenCommandPalette?: () => void;
  watchlistCount?: number;
  watchlistVisible?: boolean;
  onToggleWatchlist?: () => void;
  speedOverrideKnots?: number | null;
  onClearSpeedOverride?: () => void;
  windSpeedKnots?: number | null;
  windDirectionDeg?: number | null;
  weatherStatusLabel?: string | null;
  bridgeLighting?: BridgeLightingMode;
  onCycleBridgeLighting?: () => void;
  onStartGuidedDemo?: () => void;
  guidedDemoActive?: boolean;
  visionCtx?: VisionModulesContextData;
  bridgeInspectorOpen?: boolean;
  onToggleBridgeInspector?: () => void;
  onToggleCommandShell?: () => void;
  onOpenKahin?: () => void;
  onOpenHorizonRoute?: () => void;
}

export const PassageSimulatorShell: React.FC<PassageSimulatorShellProps> = ({
  route,
  selectedVessel,
  onSelectVessel,
  onBackToHome,
  onSelectDestinationPort,
  onUpdateViaPoints,
  renderDrawerBody,
  activeDrawer: controlledDrawer,
  onChangeDrawer,
  viewMode: controlledViewMode,
  onChangeViewMode,
  offlineMode = false,
  onToggleOfflineMode: _onToggleOfflineMode,
  onOpenCommandPalette: _onOpenCommandPalette,
  watchlistCount = 0,
  watchlistVisible = false,
  onToggleWatchlist,
  speedOverrideKnots = null,
  onClearSpeedOverride,
  windSpeedKnots = null,
  windDirectionDeg = null,
  weatherStatusLabel = null,
  bridgeLighting: controlledLighting,
  onCycleBridgeLighting,
  onStartGuidedDemo,
  guidedDemoActive = false,
  visionCtx,
  bridgeInspectorOpen: controlledBridgeInspector,
  onToggleBridgeInspector,
  onToggleCommandShell,
  onOpenKahin,
  onOpenHorizonRoute,
}) => {
  const { locale, t, tf } = useI18n();
  const [internalBridgeInspector, setInternalBridgeInspector] = useState<boolean>(false);
  const bridgeInspectorOpen = controlledBridgeInspector ?? internalBridgeInspector;
  const toggleBridgeInspector = () => {
    if (onToggleBridgeInspector) onToggleBridgeInspector();
    else setInternalBridgeInspector((v) => !v);
  };
  const [internalDrawer, setInternalDrawer] = useState<PassageDrawerId>(() => (consumePendingTarget()?.moduleId ?? null) as PassageDrawerId);
  const [internalViewMode, setInternalViewMode] = useState<SceneViewMode>('map3d');
  const [showPortDensity, setShowPortDensity] = useState<boolean>(false);
  const [showWindParticles, setShowWindParticles] = useState<boolean>(true);
  const [internalBridgeLighting, setInternalBridgeLighting] = useState<BridgeLightingMode>('day');
  const bridgeLighting = controlledLighting ?? internalBridgeLighting;
  const [zenMode, setZenMode] = useState<boolean>(false);
  const [voyageProgress, setVoyageProgress] = useState<number>(0.22);
  const [playing4d, setPlaying4d] = useState<boolean>(false);
  const [forceVesselPrompt, setForceVesselPrompt] = useState<boolean>(false);
  const [tacticalLayersDrawerOpen, setTacticalLayersDrawerOpen] = useState<boolean>(false);
  const [mapReadings, setMapReadings] = useState<MapReadings | null>(null);
  const [wave2Layers, setWave2Layers] = useState<Wave2MapLayerFlags>(INITIAL_WAVE2_MAP_LAYERS);

  // Section C: Spatial Assistant, Context Lock, Ephemeral Layer, Crisis Triage, CAD & Orbit-Lock
  const [contextLocked, setContextLocked] = useState<boolean>(true);
  const [lockedEntity, setLockedEntity] = useState<LockedSpatialEntity | null>(null);
  const [viewportCtx, setViewportCtx] = useState<SpatialViewportContext | null>(null);
  const [activeEphemeralLayer, setActiveEphemeralLayer] = useState<EphemeralSpatialLayerRecord | null>(null);
  const [lastSpatialOutcome, setLastSpatialOutcome] = useState<ParsedSpatialIntentOutcome | null>(null);
  const [crisisMode, setCrisisMode] = useState<boolean>(false);
  const [blueprintCadMode, setBlueprintCadMode] = useState<boolean>(false);
  const [orbitLock, setOrbitLock] = useState<boolean>(false);
  const exportMapPngRef = useRef<(() => Promise<string | null>) | null>(null);
  const briefingExporterRef = useRef<ExecutiveBriefingExportHandlers | null>(null);

  const handleExportExecutiveBriefing = async () => {
    const fn = briefingExporterRef.current?.exportPng ?? exportMapPngRef.current;
    if (!fn) {
      if (typeof window !== 'undefined') window.print();
      return;
    }
    const dataUrl = await fn();
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `CAELUS_Briefing_${route.origin.unlocode}_${route.destination.unlocode}.png`;
    a.click();
  };

  const handleExportExecutiveBriefingPdf = async () => {
    const fn = briefingExporterRef.current?.exportPdf;
    if (!fn) {
      await handleExportExecutiveBriefing();
      return;
    }
    const pdfBytes = await fn();
    if (!pdfBytes) {
      await handleExportExecutiveBriefing();
      return;
    }
    const blob = new Blob([pdfBytes.slice()], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `CAELUS_Briefing_${route.origin.unlocode}_${route.destination.unlocode}.pdf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handleSpatialQuery = (query: string) => {
    if (
      onOpenKahin &&
      /\bk[aâ]hin\b|plan[ıi]m?[ıi]?\s+ne\s+bozar|what\s+(?:would\s+|will\s+)?break(?:s)?\s+(?:my|the)\s+plan/iu.test(
        query.trim(),
      )
    ) {
      onOpenKahin();
      return;
    }
    const activeUtcMs =
      Date.UTC(2026, 6, 15, 8, 0, 0) +
      Math.round(voyageProgress * (route.totalDistanceNm / Math.max(8, selectedVessel?.serviceSpeedKnots ?? 18)) * 3_600_000);
    void import('../assistant/spatialIntentEngine').then(
      ({ evaluateNaturalLanguageSpatialQuery, enrichSpatialIntentWithDaemon }) => {
        const outcome = evaluateNaturalLanguageSpatialQuery({
          query,
          route,
          vessel: selectedVessel,
          contextLock: {
            locked: contextLocked,
            corridorCode: `${route.origin.unlocode}-${route.destination.unlocode}`,
            vesselImo: selectedVessel?.imo ?? null,
            vesselName: selectedVessel?.name ?? null,
            lockedEntity,
            viewport: viewportCtx,
            activeUtcMs,
            voyageProgress,
          },
        });
        setLastSpatialOutcome(outcome);
        void enrichSpatialIntentWithDaemon(outcome, {
          query,
          corridorCode: `${route.origin.unlocode}-${route.destination.unlocode}`,
          vesselImo: selectedVessel?.imo ?? null,
        }).then((enriched) => {
          if (enriched !== outcome) {
            setLastSpatialOutcome(enriched);
          }
        });
        if (typeof outcome.nextVoyageProgress === 'number') {
          setVoyageProgress(outcome.nextVoyageProgress);
        }
        if (outcome.ephemeralLayer) {
          setActiveEphemeralLayer(outcome.ephemeralLayer);
        }
        if (outcome.activateCpaVectors) {
          setWave2Layers((prev) => ({ ...prev, colregsCpa: true }));
        }
        if (outcome.toggleCrisisMode) {
          setCrisisMode(true);
          setActiveDrawer(null);
          setTacticalLayersDrawerOpen(false);
        }
        if (outcome.triggerBriefingExport) {
          void handleExportExecutiveBriefing();
        }
      }
    );
  };

  const activeDrawer = controlledDrawer !== undefined ? controlledDrawer : internalDrawer;
  const setActiveDrawer = (next: PassageDrawerId) => {
    if (next !== null) setTacticalLayersDrawerOpen(false);
    if (onChangeDrawer) onChangeDrawer(next);
    else setInternalDrawer(next);
  };

  const viewMode = controlledViewMode !== undefined ? controlledViewMode : internalViewMode;
  const setViewMode = (next: SceneViewMode) => {
    if (onChangeViewMode) onChangeViewMode(next);
    else setInternalViewMode(next);
  };

  // Item 22: Full Keyboard Control (Space = Zen, Arrows = 4D scrub, P = Play/Pause, B = CAD, O = Orbit-Lock, L = Layers, Esc = Close)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || tag === 'button' || tag === 'a' || target?.isContentEditable || target?.closest?.('[role="dialog"]')) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        setZenMode((v) => !v);
      } else if (e.key === 'ArrowRight' || e.key === ']') {
        e.preventDefault();
        setVoyageProgress((p) => Number(Math.min(1, p + 0.05).toFixed(3)));
      } else if (e.key === 'ArrowLeft' || e.key === '[') {
        e.preventDefault();
        setVoyageProgress((p) => Number(Math.max(0, p - 0.05).toFixed(3)));
      } else if (e.key === 'p' || e.key === 'P') {
        setPlaying4d((v) => !v);
      } else if (e.key === 'b' || e.key === 'B') {
        setBlueprintCadMode((v) => !v);
      } else if (e.key === 'o' || e.key === 'O') {
        setOrbitLock((v) => !v);
      } else if (e.key === 'l' || e.key === 'L') {
        setTacticalLayersDrawerOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setZenMode(false);
        setCrisisMode(false);
        setTacticalLayersDrawerOpen(false);
        setActiveDrawer(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // ECDIS Köprüüstü Paleti Senkronizasyonu
  useEffect(() => {
    applyBridgePaletteToDocument(bridgeLighting);
  }, [bridgeLighting]);

  // 4B Sefer Zaman Kaydırıcısı Otomatik Oynatma
  useEffect(() => {
    if (!playing4d) return;
    const id = window.setInterval(() => {
      setVoyageProgress((p) => (p >= 0.99 ? 0 : Number((p + 0.015).toFixed(3))));
    }, 180);
    return () => window.clearInterval(id);
  }, [playing4d]);

  const toggleDrawer = (id: NonNullable<PassageDrawerId>) => {
    setActiveDrawer(activeDrawer === id ? null : id);
  };

  const cycleBridgeLighting = () => {
    if (onCycleBridgeLighting) {
      onCycleBridgeLighting();
    } else {
      setInternalBridgeLighting((prev) => (prev === 'dusk' ? 'night' : prev === 'night' ? 'day' : 'dusk'));
    }
  };

  const drawerTitles: Partial<Record<NonNullable<PassageDrawerId>, string>> = {
    operations_ports:
      locale === 'tr' ? 'Liman Operasyonu' : locale === 'el' ? 'Λιμενικές Επιχειρήσεις' : locale === 'fr' ? 'Opérations Portuaires' : 'Port Operations',
    port_dossier:
      locale === 'tr' ? 'Liman Ziyareti Dosyası' : locale === 'el' ? 'Φάκελος Προσέγγισης' : locale === 'fr' ? 'Dossier d’Escale' : 'Port Call Dossier',
    class_fleet:
      locale === 'tr' ? 'Klas, Sertifika ve Filo Uyumu' : locale === 'el' ? 'Νηογνώμονας & Πιστοποιητικά' : locale === 'fr' ? 'Classe, Certificats & Flotte' : 'Class, Certificates & Fleet Compliance',
    suppliers_legal:
      locale === 'tr' ? 'Tedarikçi, Otorite ve Hukuk Masası' : locale === 'el' ? 'Προμηθευτές, Αρχές & Νομικά' : locale === 'fr' ? 'Fournisseurs, Autorités & Juridique' : 'Suppliers, Authorities & Legal Desk',
    finance_cash:
      locale === 'tr' ? '52 Haftalık Nakit Akışı' : locale === 'el' ? 'Ταμειακές Ροές 52 Εβδομάδων' : locale === 'fr' ? 'Flux de Trésorerie 52 Semaines' : '52-Week Cash Flow',
    crew_stcw:
      locale === 'tr' ? 'Mürettebat STCW ve Denizde Hizmet' : locale === 'el' ? 'Πλήρωμα STCW & Θαλάσσια Υπηρεσία' : locale === 'fr' ? 'Équipage STCW & Temps en Mer' : 'Crew STCW & Sea Service',
    season_calendar:
      locale === 'tr' ? 'Sezon ve Tarife Takvimi' : locale === 'el' ? 'Εποχικό Ημερολόγιο & Δρομολόγια' : locale === 'fr' ? 'Calendrier Saisonnier & Tarifs' : 'Season & Schedule Calendar',
    fleet_investment:
      locale === 'tr' ? 'Filo Yatırım Stüdyosu' : locale === 'el' ? 'Στούντιο Επενδύσεων Στόλου' : locale === 'fr' ? 'Studio Investissement Flotte' : 'Fleet Investment Studio',
    network_strategy:
      locale === 'tr' ? 'Ağ ve Strateji' : locale === 'el' ? 'Δίκτυο & Στρατηγική' : locale === 'fr' ? 'Réseau & Stratégie' : 'Network & Strategy',
    emergency_cards:
      locale === 'tr' ? 'Acil Durum Kartları (SOPEP / SAR)' : locale === 'el' ? 'Κάρτες Έκτακτης Ανάγκης (SOPEP / SAR)' : locale === 'fr' ? 'Fiches d’Urgence (SOPEP / SAR)' : 'Emergency Action Cards (SOPEP / SAR)',
    route_safety: t('drawers.route_safety'),
    notebook: t('drawers.notebook'),
    agents_competitors: t('drawers.agents_competitors'),
    commercial_class: t('drawers.commercial_class'),
    executive_report: t('drawers.executive_report'),
    deck_logbook: t('drawers.deck_logbook'),
    correspondence: t('drawers.correspondence'),
    autonomous_wave2: t('drawers.autonomous_wave2'),
  };

  return (
    <div className="caelus-passage-layout" data-testid="passage-simulator-shell">
      {/* SOLDA 56px DİKEY İKON ÇUBUĞU (Zen Modunda ve Kriz Triyaj Modunda gizlenir) */}
      {!zenMode && !crisisMode && (
        <aside className="caelus-left-rail no-print" data-testid="left-56px-rail">
          <div className="caelus-rail-group">
            <CaelusBrandMark
              variant="rail"
              lightingMode={bridgeLighting}
              onClick={onBackToHome}
            />
            <div className="caelus-rail-divider" />
          </div>

          <div className="caelus-rail-scroll">
            <button
              type="button"
              data-testid="rail-btn-route_safety"
              className={`caelus-rail-btn ${activeDrawer === 'route_safety' ? 'active' : ''}`}
              onClick={() => toggleDrawer('route_safety')}
              title={t('ui.routeSafetySpeedTitle')}
              aria-label={t('ui.routeSafetySpeedTitle')}
            >
              <Compass size={18} />
            </button>

            <button
              type="button"
              data-testid="rail-btn-notebook"
              className={`caelus-rail-btn ${activeDrawer === 'notebook' ? 'active' : ''}`}
              onClick={() => toggleDrawer('notebook')}
              title={t('ui.localKnowledgeNotebook')}
              aria-label={t('ui.localKnowledgeNotebook')}
            >
              <BookOpen size={18} />
            </button>

            <button
              type="button"
              data-testid="rail-btn-agents_competitors"
              className={`caelus-rail-btn ${activeDrawer === 'agents_competitors' ? 'active' : ''}`}
              onClick={() => toggleDrawer('agents_competitors')}
              title={t('ui.localPortAgentsComp')}
              aria-label={t('ui.localPortAgentsComp')}
            >
              <Building2 size={18} />
            </button>

            <button
              type="button"
              data-testid="rail-btn-commercial_class"
              className={`caelus-rail-btn ${activeDrawer === 'commercial_class' ? 'active' : ''}`}
              onClick={() => toggleDrawer('commercial_class')}
              title={t('ui.sixChannelSalesClass')}
              aria-label={t('ui.sixChannelSalesClass')}
            >
              <TrendingUp size={18} />
            </button>

            <button
              type="button"
              data-testid="rail-btn-executive_report"
              className={`caelus-rail-btn ${activeDrawer === 'executive_report' ? 'active' : ''}`}
              onClick={() => toggleDrawer('executive_report')}
              title={t('ui.execFinalFeasibilityTitle')}
              aria-label={t('ui.execFinalFeasibilityTitle')}
            >
              <FileSpreadsheet size={18} />
            </button>

            <div className="caelus-rail-divider" />

            <button
              type="button"
              data-testid="rail-btn-deck_logbook"
              className={`caelus-rail-btn ${activeDrawer === 'deck_logbook' ? 'active' : ''}`}
              onClick={() => toggleDrawer('deck_logbook')}
              title={t('ui.offlineVoiceDeckLogAmp')}
              aria-label={t('ui.offlineVoiceDeckLogAnd')}
            >
              <ClipboardList size={18} />
            </button>

            <button
              type="button"
              data-testid="rail-btn-correspondence"
              className={`caelus-rail-btn ${activeDrawer === 'correspondence' ? 'active' : ''}`}
              onClick={() => toggleDrawer('correspondence')}
              title={t('drawers.correspondence')}
              aria-label={t('drawers.correspondence')}
            >
              <Languages size={18} />
            </button>

            <button
              type="button"
              data-testid="rail-btn-autonomous_wave2"
              className={`caelus-rail-btn ${activeDrawer === 'autonomous_wave2' ? 'active' : ''}`}
              onClick={() => toggleDrawer('autonomous_wave2')}
              title={t('drawers.autonomous_wave2')}
              aria-label={t('drawers.autonomous_wave2')}
            >
              <Sparkles size={18} />
            </button>

            {onStartGuidedDemo && (
              <button
                type="button"
                data-testid="rail-btn-guided-demo"
                className={`caelus-rail-btn ${guidedDemoActive ? 'active' : ''}`}
                onClick={onStartGuidedDemo}
                title={t('wave2.demoBannerTitle')}
                aria-label={t('wave2.demoBannerTitle')}
              >
                <Film size={17} />
              </button>
            )}

            {/* CAELUS-SEAM:module-rail (mounted at bottom so async chunk load induces zero CLS) */}
            <Suspense fallback={null}>
              <ModuleRailButtons activeDrawer={activeDrawer} onToggle={toggleDrawer} />
            </Suspense>
          </div>

          {/* Alt İkonlar: Watchlist + ECDIS Aydınlatma + Rüzgâr Parçacığı + Yoğunluk */}
          <div className="caelus-rail-group">
            {onToggleWatchlist && (
              <button
                type="button"
                data-testid="rail-btn-watchlist"
                className={`caelus-rail-btn ${watchlistVisible ? 'active' : ''}`}
                onClick={onToggleWatchlist}
                title={`${t('ui.proactiveWatchlistAlerts')} (${watchlistCount})`}
                aria-label={t('ui.proactiveWatchlistAlerts')}
              >
                <Bell size={16} />
                {watchlistCount > 0 && (
                  <span
                    style={{
                      position: 'absolute',
                      top: '4px',
                      right: '5px',
                      minWidth: '13px',
                      height: '13px',
                      borderRadius: '0px',
                      background: '#B9331C',
                      color: '#E5CE9F',
                      fontSize: '12px',
                      fontWeight: 700,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: '0 2px',
                    }}
                  >
                    {watchlistCount}
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              data-testid="rail-btn-tactical_layers"
              className={`caelus-rail-btn ${tacticalLayersDrawerOpen ? 'active' : ''}`}
              onClick={() => {
                setTacticalLayersDrawerOpen((prev) => {
                  const next = !prev;
                  if (next && activeDrawer) {
                    setActiveDrawer(null);
                  }
                  return next;
                });
              }}
              title={t('ui.tacticalPhysicsLayers')}
              aria-label={t('ui.tacticalPhysicsLayers')}
            >
              <Layers size={16} />
            </button>

            <button
              type="button"
              data-testid="rail-btn-ecdis-lighting"
              className={`caelus-rail-btn ${bridgeLighting === 'night' ? 'active' : ''}`}
              onClick={cycleBridgeLighting}
              title={locale === 'en' ? `Bridge Lighting: ${bridgeLighting === 'day' ? 'Daylight' : bridgeLighting === 'dusk' ? 'Dusk' : 'Night Vision'}` : locale === 'el' ? `Φωτισμός Γέφυρας: ${bridgeLighting === 'day' ? 'Ημέρα' : bridgeLighting === 'dusk' ? 'Λυκόφως' : 'Νυχτερινή Όραση'}` : locale === 'fr' ? `Éclairage Passerelle : ${bridgeLighting === 'day' ? 'Jour' : bridgeLighting === 'dusk' ? 'Crépuscule' : 'Vision Nocturne'}` : `Köprüüstü Aydınlatma: ${ECDIS_BRIDGE_PALETTES[bridgeLighting].labelTr}`}
              aria-label={t('ui.bridgeLightingModeAria')}
            >
              {bridgeLighting === 'night' ? (
                <Moon size={16} />
              ) : bridgeLighting === 'day' ? (
                <Sun size={16} />
              ) : (
                <Sunset size={16} />
              )}
            </button>

            <button
              type="button"
              data-testid="rail-btn-wind-particles"
              className={`caelus-rail-btn ${showWindParticles ? 'active' : ''}`}
              onClick={() => setShowWindParticles((v) => !v)}
              title={t('ui.liveWindWaveFlow')}
              aria-label={t('ui.liveWindWaveFlow')}
            >
              <Wind size={16} />
            </button>

            <button
              type="button"
              className={`caelus-rail-btn ${showPortDensity ? 'active' : ''}`}
              onClick={() => setShowPortDensity((v) => !v)}
              title={t('ui.portDensityHeatmap')}
              aria-label={t('ui.portDensityHeatmap')}
            >
              <Flame size={16} />
            </button>
          </div>
        </aside>
      )}

      {/* TIKLANINCA SAĞA KAYAN TEK TEMİZ ÇEKMECE */}
      {!zenMode && (activeDrawer || tacticalLayersDrawerOpen) && (
        <section
          className="caelus-single-drawer no-print"
          data-testid="passage-single-drawer"
          aria-label={
            tacticalLayersDrawerOpen
              ? t('ui.tacticalPhysicsLayers')
              : (activeDrawer ? drawerTitles[activeDrawer] : '')
          }
        >
          <div className="caelus-drawer-head">
            <div>
              <div className="caelus-drawer-title">
                {tacticalLayersDrawerOpen
                  ? t('ui.tacticalPhysicsLayers')
                  : (activeDrawer ? drawerTitles[activeDrawer] : '')}
              </div>
              <div className="caelus-drawer-route">
                {route.origin.name} ({route.origin.unlocode}) → {route.destination.name} (
                {route.destination.unlocode}) • {route.totalDistanceNm} {t('ui.unitNm')}
              </div>
            </div>
            <button
              type="button"
              data-testid="drawer-close-btn"
              className="caelus-icon-btn"
              onClick={() => {
                setTacticalLayersDrawerOpen(false);
                setActiveDrawer(null);
              }}
              aria-label={t('ui.closeDrawerAria')}
            >
              <X size={15} />
            </button>
          </div>

          <div className="caelus-drawer-body">
            <PanelTransition transitionKey={tacticalLayersDrawerOpen ? 'tactical' : (activeDrawer ?? 'none')}>
              {tacticalLayersDrawerOpen ? (
                <Suspense fallback={null}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <VoyageTimelineStripLazy
                      totalDistanceNm={route.totalDistanceNm}
                      speedKnots={speedOverrideKnots ?? selectedVessel?.serviceSpeedKnots ?? null}
                      progress={voyageProgress}
                      minUkcMeters={
                        selectedVessel && hasKnownDraft(selectedVessel) && route.minChannelDepthMeters !== null
                          ? Number((route.minChannelDepthMeters - selectedVessel.draftMeters).toFixed(2))
                          : null
                      }
                      fuelPerLegKg={
                        selectedVessel && selectedVessel.fuelBurnKgPerHourAtService > 0
                          ? Math.round(
                              (route.totalDistanceNm / Math.max(8, selectedVessel.serviceSpeedKnots)) *
                                selectedVessel.fuelBurnKgPerHourAtService
                            )
                          : null
                      }
                      onChangeProgress={setVoyageProgress}
                    />
                    {(windSpeedKnots ?? mapReadings?.windSpeedKnots ?? null) === null && (
                      <div
                        data-testid="passage-weather-unknown"
                        role="status"
                        style={{
                          padding: '10px 12px',
                          border: '1px solid var(--caelus-border-strong)',
                          background: 'rgba(11, 20, 38, 0.88)',
                          color: '#F5D58A',
                          fontSize: '14px',
                          lineHeight: 1.45,
                        }}
                      >
                        {weatherStatusLabel ??
                          (locale === 'tr'
                            ? 'Hava verisi yok — rüzgâr ve dalga ölçümü olmadan hız kaybı ve yakıt hesaplanmaz.'
                            : locale === 'el'
                              ? 'Χωρίς δεδομένα καιρού — απώλεια ταχύτητας και καύσιμο δεν υπολογίζονται.'
                              : locale === 'fr'
                                ? 'Pas de données météo — perte de vitesse et carburant ne sont pas calculés.'
                                : 'No weather data — speed loss and fuel are not worked out without wind and wave readings.')}
                      </div>
                    )}
                    <TacticalPhysicsOverlaysDrawerLazy
                      route={route}
                      vessel={selectedVessel}
                      voyageProgress={voyageProgress}
                      windSpeedKnots={windSpeedKnots}
                      windDirectionDeg={windDirectionDeg}
                      readings={mapReadings}
                      flags={wave2Layers}
                      onToggleFlag={(key) =>
                        setWave2Layers((prev) => ({ ...prev, [key]: !prev[key] }))
                      }
                    />
                  </div>
                </Suspense>
              ) : activeDrawer && renderDrawerBody ? (
                renderDrawerBody(activeDrawer)
              ) : (
                <div style={{ fontSize: '14px', color: 'var(--text-primary)', lineHeight: 1.6 }}>
                  <div>
                    <strong>{t('ui.seaDistanceLabel')}</strong> {route.totalDistanceNm} {t('ui.nauticalMilesLower')}
                  </div>
                  <div>
                    <strong>{t('ui.minChannelDepthLabel')}</strong> {metresOrUnknown(route.minChannelDepthMeters, t('ui.unitMeter'))}
                  </div>
                </div>
              )}
            </PanelTransition>
          </div>
        </section>
      )}

      {/* >=%85 AÇIK (Zen Modunda %100) 3B HARİTA / KÜRE / 360° GEMİ SAHNESİ */}
      <main className="caelus-scene-stage">
        {zenMode && (
          <button
            type="button"
            data-testid="exit-zen-mode-btn"
            onClick={() => setZenMode(false)}
            className="caelus-btn-ghost no-print"
            style={{
              position: 'absolute',
              top: '14px',
              right: '14px',
              zIndex: 60,
              padding: '8px 14px',
              fontSize: '14px',
              fontWeight: 600,
              background: 'rgba(11, 20, 38, 0.86)',
              border: '1px solid rgba(56, 189, 248, 0.45)',
              color: '#F8FAFC',
            }}
          >
            {t('ui.exitZenModeEsc')}
          </button>
        )}
        {/* Sağ Üst: Tek Temiz Kontrol Kümesi */}
        {!zenMode && (
          <div
            className="caelus-topright-cluster no-print"
            data-testid="passage-topright-cluster"
            style={{ gap: '6px' }}
          >
            {typeof speedOverrideKnots === 'number' && (
              <button
                type="button"
                data-testid="active-speed-override-pill"
                onClick={onClearSpeedOverride}
                title={t('ui.resetVoiceSpeedTitle')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  height: '44px',
                  padding: '0 10px',
                  borderRadius: '0px',
                  background: '#00205B',
                  border: '1px solid #FFFFFF',
                  color: '#FFFFFF',
                  fontSize: '14px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                <Gauge size={12} />
                <span>{speedOverrideKnots} {t('ui.unitKn')}</span>
                <X size={11} />
              </button>
            )}

            <div
              role="group"
              aria-label={t('ui.sceneViewModeAria')}
              data-testid="scene-mode-switch"
              className="caelus-mode-switch"
            >
              {[
                { id: 'map3d' as const, label: t('scene.map3d') },
                { id: 'globe3d' as const, label: t('scene.globe3d') },
                { id: 'ship360' as const, label: t('scene.ship360') },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={viewMode === m.id ? 'active' : ''}
                  onClick={() => setViewMode(m.id)}
                  style={{ whiteSpace: 'nowrap', padding: '0 10px', fontSize: '14px', minHeight: '44px' }}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <CompactVesselSelector
              selectedVessel={selectedVessel}
              onSelectVessel={onSelectVessel}
              offlineMode={offlineMode}
              forceOpen={forceVesselPrompt}
              onCloseForceOpen={() => setForceVesselPrompt(false)}
            />

            {onOpenHorizonRoute && (
              <button
                type="button"
                data-testid="open-horizon-route-page-btn"
                onClick={onOpenHorizonRoute}
                className="caelus-btn-ghost"
                style={{
                  height: '44px',
                  padding: '0 10px',
                  fontSize: '14px',
                  borderRadius: '0px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  whiteSpace: 'nowrap',
                }}
              >
                <span>{locale === 'tr' ? 'Ufuk Özeti' : locale === 'el' ? 'Σύνοψη' : locale === 'fr' ? 'Vue horizon' : 'Horizon Summary'}</span>
              </button>
            )}

            {onToggleCommandShell && (
              <button
                type="button"
                data-testid="toggle-command-shell-btn"
                onClick={onToggleCommandShell}
                className="caelus-btn-ghost"
                style={{
                  height: '44px',
                  padding: '0 10px',
                  fontSize: '14px',
                  borderRadius: '0px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  whiteSpace: 'nowrap',
                }}
              >
                <span>{t('ui.ecdisShellBtn')}</span>
              </button>
            )}

            {visionCtx && (
              <button
                type="button"
                data-testid="toggle-bridge-inspector-btn"
                aria-pressed={bridgeInspectorOpen}
                onClick={toggleBridgeInspector}
                className={bridgeInspectorOpen ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
                style={{
                  height: '44px',
                  padding: '0 12px',
                  fontSize: '14px',
                  borderRadius: '0px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  whiteSpace: 'nowrap',
                }}
              >
                <Compass size={14} />
                <span>{tf('slot-bridge-inspector-toggle')}</span>
              </button>
            )}
          </div>
        )}

        {/* Tekil WebGL Bütçeli Sahne İçeriği (Lazy Code-Split) */}
        <CaelusErrorBoundary
          fallbackTitle={locale === 'tr' ? '3B Sahne Başlatılamadı' : '3D Stage Failed to Initialize'}
          onResetToHome={onBackToHome}
          renderFallback={
            viewMode === 'ship360'
              ? undefined
              : ({ retry }) => <RouteFlatFallback route={route} onRetry={retry} />
          }
        >
          <Suspense
            fallback={
              <div
                style={{
                  width: '100%',
                  height: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: '#070D19',
                  color: '#94A3B8',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '14px',
                  letterSpacing: '0.1em',
                }}
              >
                {t('ui.loading3dSceneCaps')}
              </div>
            }
          >
          {viewMode === 'ship360' ? (
            <ShipStudio360
              vessel={selectedVessel}
              windSpeedKnots={windSpeedKnots ?? 0}
              windDirectionDeg={windDirectionDeg ?? 0}
              onOpenVesselSelector={() => setForceVesselPrompt(true)}
            />
          ) : (
            <MaritimeMapScene
              route={route}
              vessel={selectedVessel}
              globeMode={viewMode === 'globe3d'}
              showPortDensity={showPortDensity}
              showWindParticles={showWindParticles}
              bridgeLighting={bridgeLighting}
              voyageProgress={voyageProgress}
              playing4d={playing4d}
              windSpeedKnots={windSpeedKnots}
              windDirectionDeg={windDirectionDeg}
              weatherStatusLabel={weatherStatusLabel}
              wave2Layers={wave2Layers}
              ephemeralLayerGeoJson={activeEphemeralLayer?.geojson ?? null}
              orbitLock={orbitLock}
              blueprintCadMode={blueprintCadMode}
              onViewportContextChange={setViewportCtx}
              onRegisterExportHandler={(fn) => {
                exportMapPngRef.current = fn;
              }}
              onRegisterBriefingExporter={(handlers) => {
                briefingExporterRef.current = handlers;
              }}
              onLockSpatialEntity={(entity) => {
                setLockedEntity(entity);
                setContextLocked(true);
              }}
              onSelectPortFromMap={onSelectDestinationPort}
              onUpdateViaPoints={onUpdateViaPoints}
              onMapReadings={setMapReadings}
            />
          )}
          </Suspense>
        </CaelusErrorBoundary>

        {/* Section C: Doğal Dil 4B Zaman Kaydırıcı, Geçici Katmanlar, Kriz Triyajı ve Neden? Çekmecesi */}
        {viewMode !== 'ship360' && !zenMode && !activeDrawer && !tacticalLayersDrawerOpen && (
          <Suspense fallback={null}>
            <SpatialAssistantOverlayLazy
              route={route}
              vessel={selectedVessel}
              contextLock={{
                locked: contextLocked,
                corridorCode: `${route.origin.unlocode}-${route.destination.unlocode}`,
                vesselImo: selectedVessel?.imo ?? null,
                vesselName: selectedVessel?.name ?? null,
                lockedEntity,
                viewport: viewportCtx,
                activeUtcMs:
                  Date.UTC(2026, 6, 15, 8, 0, 0) +
                  Math.round(
                    voyageProgress *
                      (route.totalDistanceNm / Math.max(8, selectedVessel?.serviceSpeedKnots ?? 18)) *
                      3_600_000
                  ),
                voyageProgress,
              }}
              onToggleContextLock={() => setContextLocked((v) => !v)}
              onSubmitQuery={handleSpatialQuery}
              activeEphemeralLayer={activeEphemeralLayer}
              onClearEphemeralLayer={() => setActiveEphemeralLayer(null)}
              lastOutcome={lastSpatialOutcome}
              crisisMode={crisisMode}
              onToggleCrisisMode={() => setCrisisMode((v) => !v)}
              onOpenEmergencyCards={() => {
                setCrisisMode(false);
                setActiveDrawer('emergency_cards');
              }}
              onExportExecutiveBriefing={() => void handleExportExecutiveBriefing()}
              onExportExecutiveBriefingPdf={() => void handleExportExecutiveBriefingPdf()}
              onClearLockedEntity={() => setLockedEntity(null)}
              blueprintCadMode={blueprintCadMode}
              onToggleBlueprintCad={() => setBlueprintCadMode((v) => !v)}
              orbitLock={orbitLock}
              onToggleOrbitLock={() => setOrbitLock((v) => !v)}
            />
          </Suspense>
        )}

        {/* 4B Sefer Zaman Kaydırıcısı + 3B Deniz Tabanı Batimetri ve UKC Kesiti */}
        {viewMode !== 'ship360' && !zenMode && !activeDrawer && !tacticalLayersDrawerOpen && !crisisMode && (
          <BathymetryUkcProfileStrip
            route={route}
            voyageProgress={voyageProgress}
            playing4d={playing4d}
            vesselSelected={Boolean(selectedVessel)}
            draftKnown={hasKnownDraft(selectedVessel)}
            onChangeProgress={setVoyageProgress}
            onTogglePlay={() => setPlaying4d((v) => !v)}
            onResetBentRoute={
              onUpdateViaPoints ? () => onUpdateViaPoints([]) : undefined
            }
          />
        )}
        {/* Rota özeti: kullanıcının ilk aradığı beş cevap, her biri "Neden?" açıklamasıyla */}
        {viewMode !== 'ship360' &&
          !zenMode &&
          !activeDrawer &&
          !tacticalLayersDrawerOpen &&
          !crisisMode &&
          !(visionCtx && bridgeInspectorOpen) && (
            <RouteResultPanel
              route={route}
              vesselSelected={Boolean(selectedVessel)}
              draftKnown={hasKnownDraft(selectedVessel)}
              onJumpToProgress={setVoyageProgress}
              onOpenKahin={onOpenKahin}
            />
          )}
        {/* Right Resizable Contextual Bridge Inspector Drawer — Slot B (M11–M20) */}
        {visionCtx && !zenMode && bridgeInspectorOpen && (
          <Suspense fallback={null}>
            <RightInspectorDrawer
              open={bridgeInspectorOpen}
              onClose={toggleBridgeInspector}
              ctx={visionCtx}
            />
          </Suspense>
        )}
      </main>
    </div>
  );
};
