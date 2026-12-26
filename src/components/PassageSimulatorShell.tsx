import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { consumePendingTarget } from '../screens/navigation';
import { useI18n } from '../i18n';
import {
  LAYOUT_CONSTANTS,
  type PassageDrawerId,
  type SceneViewMode,
} from '../theme/caelusPalette';
import {
  applyBridgePaletteToDocument,
  type BridgeLightingMode,
} from '../theme/ecdisPalettes';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';
import type { MaritimePort } from '../data/portsRegistry';
import { CompactVesselSelector } from './CompactVesselSelector';
import { BathymetryUkcProfileStrip } from './BathymetryUkcProfileStrip';
import { PanelTransition } from './motion/PanelTransition';
import type { Wave2MapLayerFlags } from './TacticalPhysicsOverlaysDrawer';
import type {
  EphemeralSpatialLayerRecord,
  ParsedSpatialIntentOutcome,
} from '../assistant/spatialIntentEngine';
import { CaelusErrorBoundary } from './ui/CaelusErrorBoundary';
import { RouteResultPanel } from './route/RouteResultPanel';
import { RouteMapTools } from './route/RouteMapTools';
import { routeMapCopy } from './route/routeMapCopy';
import './route/routeMap.css';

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
  const { locale, t } = useI18n();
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
  // No departure time is asked for here, so the voyage is played as if the ship left now.
  const [departsAtMs] = useState<number>(() => Date.now());
  const [playing4d, setPlaying4d] = useState<boolean>(false);
  const [forceVesselPrompt, setForceVesselPrompt] = useState<boolean>(false);
  const [toolsOpen, setToolsOpen] = useState<boolean>(false);
  const [chartPanelOpen, setChartPanelOpen] = useState<boolean>(false);
  /** The 3D chart could not start and the flat drawing stands in for it: there are no chart layers to choose. */
  const [flatDrawing, setFlatDrawing] = useState(false);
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
      departsAtMs +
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
        setToolsOpen(false);
        setChartPanelOpen(false);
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

  const copy = routeMapCopy();
  const summaryShown =
    viewMode !== 'ship360' && !activeDrawer && !tacticalLayersDrawerOpen && !crisisMode;

  return (
    <div className="caelus-passage-layout rm-root" data-testid="passage-simulator-shell">
      {!zenMode && !crisisMode && (
        <RouteMapTools
          open={toolsOpen}
          onClose={() => setToolsOpen(false)}
          onBackToHome={onBackToHome}
          activeDrawer={activeDrawer}
          onToggleDrawer={toggleDrawer}
          tacticalLayersOpen={tacticalLayersDrawerOpen}
          onToggleTacticalLayers={() => {
            if (!tacticalLayersDrawerOpen && activeDrawer) setActiveDrawer(null);
            setTacticalLayersDrawerOpen((prev) => !prev);
          }}
          bridgeLighting={bridgeLighting}
          onCycleBridgeLighting={cycleBridgeLighting}
          windShown={showWindParticles}
          onToggleWind={() => setShowWindParticles((v) => !v)}
          portDensityShown={showPortDensity}
          onTogglePortDensity={() => setShowPortDensity((v) => !v)}
          watchlistCount={watchlistCount}
          watchlistVisible={watchlistVisible}
          onToggleWatchlist={onToggleWatchlist}
          guidedDemoActive={guidedDemoActive}
          onStartGuidedDemo={onStartGuidedDemo}
          onToggleCommandShell={onToggleCommandShell}
          bridgeInspectorOpen={bridgeInspectorOpen}
          onToggleBridgeInspector={visionCtx ? toggleBridgeInspector : undefined}
        />
      )}

      {/* One drawer at a time, over the chart */}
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
              <h2 className="caelus-drawer-title">
                {tacticalLayersDrawerOpen
                  ? t('ui.tacticalPhysicsLayers')
                  : (activeDrawer ? drawerTitles[activeDrawer] : '')}
              </h2>
              <p className="caelus-drawer-route">
                {route.origin.name} → {route.destination.name}, {route.totalDistanceNm} {t('ui.unitNm')}
              </p>
            </div>
            <button
              type="button"
              data-testid="drawer-close-btn"
              className="rm-word"
              onClick={() => {
                setTacticalLayersDrawerOpen(false);
                setActiveDrawer(null);
              }}
              aria-label={t('ui.closeDrawerAria')}
            >
              {copy.close}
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
                        className="rm-late"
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
            className="rm-word rm-leave-zen no-print"
          >
            {t('ui.exitZenModeEsc')}
          </button>
        )}
        {!zenMode && (
          <header className="rm-head no-print">
            {summaryShown && (
              <div className="rm-summary">
                <h1 data-testid="route-map-title">
                  {route.origin.name} <span aria-hidden="true">→</span> {route.destination.name}
                </h1>
                <RouteResultPanel
                  route={route}
                  vesselSelected={Boolean(selectedVessel)}
                  draftKnown={hasKnownDraft(selectedVessel)}
                  onJumpToProgress={setVoyageProgress}
                  onOpenKahin={onOpenKahin}
                />
              </div>
            )}
            <div className="rm-choices" data-testid="passage-topright-cluster">
              <div
                role="group"
                aria-label={t('ui.sceneViewModeAria')}
                data-testid="scene-mode-switch"
                className="rm-tabs"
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
                    aria-pressed={viewMode === m.id}
                    onClick={() => setViewMode(m.id)}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <div className="rm-words">
                {typeof speedOverrideKnots === 'number' && (
                  <button
                    type="button"
                    className="rm-word"
                    data-testid="active-speed-override-pill"
                    onClick={onClearSpeedOverride}
                    title={t('ui.resetVoiceSpeedTitle')}
                  >
                    {speedOverrideKnots} {t('ui.unitKn')} ×
                  </button>
                )}
                <CompactVesselSelector
                  selectedVessel={selectedVessel}
                  onSelectVessel={onSelectVessel}
                  offlineMode={offlineMode}
                  forceOpen={forceVesselPrompt}
                  onCloseForceOpen={() => setForceVesselPrompt(false)}
                />
                {viewMode !== 'ship360' && !flatDrawing && (
                  <button
                    type="button"
                    className="rm-word"
                    data-testid="map-controls-toggle"
                    aria-expanded={chartPanelOpen}
                    onClick={() => setChartPanelOpen((v) => !v)}
                  >
                    {copy.chart}
                  </button>
                )}
                <button
                  type="button"
                  className="rm-word"
                  data-testid="route-map-tools-btn"
                  aria-expanded={toolsOpen}
                  onClick={() => setToolsOpen((v) => !v)}
                >
                  {copy.tools}
                </button>
                {onOpenHorizonRoute && (
                  <button
                    type="button"
                    className="rm-word"
                    data-testid="open-horizon-route-page-btn"
                    onClick={onOpenHorizonRoute}
                  >
                    {copy.routePage}
                  </button>
                )}
              </div>
            </div>
          </header>
        )}

        {/* Tekil WebGL Bütçeli Sahne İçeriği (Lazy Code-Split) */}
        <CaelusErrorBoundary
          fallbackTitle={locale === 'tr' ? '3B Sahne Başlatılamadı' : '3D Stage Failed to Initialize'}
          onResetToHome={onBackToHome}
          renderFallback={
            viewMode === 'ship360'
              ? undefined
              : ({ retry }) => <RouteFlatFallback route={route} onRetry={retry} onShown={setFlatDrawing} />
          }
        >
          <Suspense
            fallback={
              <div className="rm-wait" role="status">{t('ui.loading3dSceneCaps')}</div>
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
              controlsOpen={chartPanelOpen}
              onControlsOpenChange={setChartPanelOpen}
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
                  departsAtMs +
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
