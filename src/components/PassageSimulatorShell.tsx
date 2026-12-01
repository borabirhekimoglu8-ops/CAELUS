import React, { Suspense, lazy, useEffect, useState } from 'react';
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
  Command,
  Plane,
  Wifi,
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
import { VoyageTimelineStrip } from './analysis/VoyageTimelineStrip';
import {
  DEFAULT_WAVE2_MAP_LAYERS,
  TacticalPhysicsOverlaysDrawer,
  type Wave2MapLayerFlags,
} from './TacticalPhysicsOverlaysDrawer';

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
  windSpeedKnots?: number;
  windDirectionDeg?: number;
  bridgeLighting?: BridgeLightingMode;
  onCycleBridgeLighting?: () => void;
  onStartGuidedDemo?: () => void;
  guidedDemoActive?: boolean;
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
  onToggleOfflineMode,
  onOpenCommandPalette,
  watchlistCount = 0,
  watchlistVisible = false,
  onToggleWatchlist,
  speedOverrideKnots = null,
  onClearSpeedOverride,
  windSpeedKnots = 14,
  windDirectionDeg = 315,
  bridgeLighting: controlledLighting,
  onCycleBridgeLighting,
  onStartGuidedDemo,
  guidedDemoActive = false,
}) => {
  const { locale, cycleLocale, t } = useI18n();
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
  const [wave2Layers, setWave2Layers] = useState<Wave2MapLayerFlags>(DEFAULT_WAVE2_MAP_LAYERS);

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

  // Space tuşu -> Tek Tıkla Zen Modu (%100 açık sahne)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        setZenMode((v) => !v);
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
    operations_ports: 'Liman Operasyonu',
    port_dossier: 'Liman Ziyareti Dosyası',
    class_fleet: 'Klas, Sertifika ve Filo Uyumu',
    suppliers_legal: 'Tedarikçi, Otorite ve Hukuk Masası',
    finance_cash: '52 Haftalık Nakit Akışı',
    crew_stcw: 'Mürettebat STCW ve Denizde Hizmet',
    season_calendar: 'Sezon ve Tarife Takvimi',
    fleet_investment: 'Filo Yatırım Stüdyosu',
    network_strategy: 'Ağ ve Strateji',
    emergency_cards: 'Acil Durum Kartları (SOPEP / SAR)',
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
      {/* SOLDA 56px DİKEY İKON ÇUBUĞU (Zen Modunda gizlenir) */}
      {!zenMode && (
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
              title="Rota Emniyeti ve Hız Optimizasyonu"
              aria-label="Rota Emniyeti ve Hız Optimizasyonu"
            >
              <Compass size={18} />
            </button>

            <button
              type="button"
              data-testid="rail-btn-notebook"
              className={`caelus-rail-btn ${activeDrawer === 'notebook' ? 'active' : ''}`}
              onClick={() => toggleDrawer('notebook')}
              title="Yerel Bilgi Defteri"
              aria-label="Yerel Bilgi Defteri"
            >
              <BookOpen size={18} />
            </button>

            <button
              type="button"
              data-testid="rail-btn-agents_competitors"
              className={`caelus-rail-btn ${activeDrawer === 'agents_competitors' ? 'active' : ''}`}
              onClick={() => toggleDrawer('agents_competitors')}
              title="Yerel Liman Acenteleri ve Rakipler"
              aria-label="Yerel Liman Acenteleri ve Rakipler"
            >
              <Building2 size={18} />
            </button>

            <button
              type="button"
              data-testid="rail-btn-commercial_class"
              className={`caelus-rail-btn ${activeDrawer === 'commercial_class' ? 'active' : ''}`}
              onClick={() => toggleDrawer('commercial_class')}
              title="6 Kanallı Satış ve Klas Bakım Modeli"
              aria-label="6 Kanallı Satış ve Klas Bakım Modeli"
            >
              <TrendingUp size={18} />
            </button>

            <button
              type="button"
              data-testid="rail-btn-executive_report"
              className={`caelus-rail-btn ${activeDrawer === 'executive_report' ? 'active' : ''}`}
              onClick={() => toggleDrawer('executive_report')}
              title="Yönetici Nihai Fizibilite Raporu"
              aria-label="Yönetici Nihai Fizibilite Raporu"
            >
              <FileSpreadsheet size={18} />
            </button>

            {/* CAELUS-SEAM:module-rail */}
            <Suspense fallback={null}>
              <ModuleRailButtons activeDrawer={activeDrawer} onToggle={toggleDrawer} />
            </Suspense>

            <div className="caelus-rail-divider" />

            <button
              type="button"
              data-testid="rail-btn-deck_logbook"
              className={`caelus-rail-btn ${activeDrawer === 'deck_logbook' ? 'active' : ''}`}
              onClick={() => toggleDrawer('deck_logbook')}
              title="Çevrimdışı Sesli Seyir & Olay Defteri"
              aria-label="Çevrimdışı Sesli Seyir ve Olay Defteri"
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

            <button
              type="button"
              data-testid="locale-switcher-btn"
              className="caelus-rail-btn"
              onClick={cycleLocale}
              title={t('app.languageSwitcherTitle')}
              aria-label={t('app.languageSwitcherTitle')}
              style={{
                fontSize: '10.5px',
                fontWeight: 700,
                fontFamily: 'JetBrains Mono, monospace',
                letterSpacing: '0.03em',
                color: '#1E3A8A',
              }}
            >
              {locale.toUpperCase()}
            </button>
          </div>

          {/* Alt İkonlar: Watchlist + ECDIS Aydınlatma + Rüzgâr Parçacığı + Yoğunluk */}
          <div className="caelus-rail-group">
            {onToggleWatchlist && (
              <button
                type="button"
                data-testid="rail-btn-watchlist"
                className={`caelus-rail-btn ${watchlistVisible ? 'active' : ''}`}
                onClick={onToggleWatchlist}
                title={`Proaktif Anomali ve Rakip İzleme (${watchlistCount})`}
                aria-label="Proaktif Koridor İzleme Alarmları"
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
                      borderRadius: '999px',
                      background: '#B9331C',
                      color: '#E5CE9F',
                      fontSize: '9px',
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
              title="3B Fizik ve Coğrafi Taktik Katmanlar"
              aria-label="3B Fizik ve Coğrafi Taktik Katmanlar"
            >
              <Layers size={16} />
            </button>

            <button
              type="button"
              data-testid="rail-btn-ecdis-lighting"
              className={`caelus-rail-btn ${bridgeLighting === 'night' ? 'active' : ''}`}
              onClick={cycleBridgeLighting}
              title={`Köprüüstü Aydınlatma: ${ECDIS_BRIDGE_PALETTES[bridgeLighting].labelTr}`}
              aria-label="Köprüüstü Aydınlatma Modu"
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
              title="Canlı Rüzgâr ve Dalga Akışı"
              aria-label="Canlı Rüzgâr ve Dalga Akışı"
            >
              <Wind size={16} />
            </button>

            <button
              type="button"
              className={`caelus-rail-btn ${showPortDensity ? 'active' : ''}`}
              onClick={() => setShowPortDensity((v) => !v)}
              title="Liman Yoğunluk Isı Haritası"
              aria-label="Liman Yoğunluk Isı Haritası"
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
              ? '3B Fizik ve Coğrafi Taktik Katmanlar'
              : (activeDrawer ? drawerTitles[activeDrawer] : '')
          }
        >
          <div className="caelus-drawer-head">
            <div>
              <div className="caelus-drawer-title">
                {tacticalLayersDrawerOpen
                  ? '3B Fizik ve Coğrafi Taktik Katmanlar'
                  : (activeDrawer ? drawerTitles[activeDrawer] : '')}
              </div>
              <div className="caelus-drawer-route">
                {route.origin.name} ({route.origin.unlocode}) → {route.destination.name} (
                {route.destination.unlocode}) • {route.totalDistanceNm} NM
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
              aria-label="Çekmeceyi kapat"
            >
              <X size={15} />
            </button>
          </div>

          <div className="caelus-drawer-body">
            <PanelTransition transitionKey={tacticalLayersDrawerOpen ? 'tactical' : (activeDrawer ?? 'none')}>
              {tacticalLayersDrawerOpen ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <VoyageTimelineStrip
                    totalDistanceNm={route.totalDistanceNm}
                    speedKnots={speedOverrideKnots ?? selectedVessel?.serviceSpeedKnots ?? null}
                    progress={voyageProgress}
                    minUkcMeters={
                      selectedVessel
                        ? Number((route.minChannelDepthMeters - selectedVessel.draftMeters).toFixed(2))
                        : null
                    }
                    fuelPerLegKg={
                      selectedVessel
                        ? Math.round(
                            (route.totalDistanceNm / Math.max(8, selectedVessel.serviceSpeedKnots)) *
                              selectedVessel.fuelBurnKgPerHourAtService
                          )
                        : null
                    }
                    onChangeProgress={setVoyageProgress}
                  />
                  <TacticalPhysicsOverlaysDrawer
                    route={route}
                    vessel={selectedVessel}
                    voyageProgress={voyageProgress}
                    windSpeedKnots={windSpeedKnots}
                    windDirectionDeg={windDirectionDeg}
                    flags={wave2Layers}
                    onToggleFlag={(key) =>
                      setWave2Layers((prev) => ({ ...prev, [key]: !prev[key] }))
                    }
                  />
                </div>
              ) : activeDrawer && renderDrawerBody ? (
                renderDrawerBody(activeDrawer)
              ) : (
                <div style={{ fontSize: '13px', color: 'var(--text-primary)', lineHeight: 1.6 }}>
                  <div>
                    <strong>Deniz Mesafesi:</strong> {route.totalDistanceNm} deniz mili
                  </div>
                  <div>
                    <strong>En Düşük Kanal Derinliği:</strong> {route.minChannelDepthMeters} m
                  </div>
                </div>
              )}
            </PanelTransition>
          </div>
        </section>
      )}

      {/* >=%85 AÇIK (Zen Modunda %100) 3B HARİTA / KÜRE / 360° GEMİ SAHNESİ */}
      <main className="caelus-scene-stage">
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
                title="Sesli/komut hız ayarını sıfırla"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  height: '36px',
                  padding: '0 8px',
                  borderRadius: '6px',
                  background: '#1E3A8A',
                  border: '1px solid #1E3A8A',
                  color: '#FFFFFF',
                  fontSize: '11px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                <Gauge size={12} />
                <span>{speedOverrideKnots} kn</span>
                <X size={11} />
              </button>
            )}

            {onOpenCommandPalette && (
              <button
                type="button"
                data-testid="cmdk-trigger-btn"
                onClick={onOpenCommandPalette}
                title="Tek Komut Paleti (Ctrl+K / Cmd+K)"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  height: '36px',
                  padding: '0 9px',
                  borderRadius: '6px',
                  background: '#FFFFFF',
                  border: '1px solid #CBD5E1',
                  color: '#0F172A',
                  fontSize: '11px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  boxShadow: '0 2px 8px rgba(15, 23, 42, 0.08)',
                  whiteSpace: 'nowrap',
                }}
              >
                <Command size={12} color="#1E3A8A" />
                <span>{t('app.cmdKLabel')}</span>
              </button>
            )}

            {onToggleOfflineMode && (
              <button
                type="button"
                data-testid="offline-mode-toggle"
                aria-pressed={offlineMode}
                onClick={onToggleOfflineMode}
                title="Tek tıkla Çevrimdışı / Uçak Modu canlı testi"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  height: '36px',
                  padding: '0 9px',
                  borderRadius: '6px',
                  background: offlineMode ? '#B91C1C' : '#FFFFFF',
                  border: offlineMode
                    ? '1px solid #B91C1C'
                    : '1px solid #CBD5E1',
                  color: offlineMode ? '#FFFFFF' : '#0F172A',
                  fontSize: '11px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  boxShadow: '0 2px 8px rgba(15, 23, 42, 0.08)',
                  whiteSpace: 'nowrap',
                }}
              >
                {offlineMode ? <Plane size={12} /> : <Wifi size={12} color="#1E3A8A" />}
                <span>{offlineMode ? t('app.airplaneMode') : t('app.onlineLabel')}</span>
              </button>
            )}

            <div
              role="group"
              aria-label="Sahne Görünüm Modu"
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
                  style={{ whiteSpace: 'nowrap', padding: '0 9px', fontSize: '11.5px' }}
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
          </div>
        )}

        {/* Tekil WebGL Bütçeli Sahne İçeriği (Lazy Code-Split) */}
        <Suspense
          fallback={
            <div
              style={{
                width: '100%',
                height: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: '#F8FAFC',
                color: '#475569',
                fontFamily: 'var(--font-mono)',
                fontSize: '12px',
                letterSpacing: '0.1em',
              }}
            >
              3B SAHNE YÜKLENİYOR...
            </div>
          }
        >
          {viewMode === 'ship360' ? (
            <ShipStudio360
              vessel={selectedVessel}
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
              windSpeedKnots={windSpeedKnots}
              windDirectionDeg={windDirectionDeg}
              wave2Layers={wave2Layers}
              onSelectPortFromMap={onSelectDestinationPort}
              onUpdateViaPoints={onUpdateViaPoints}
            />
          )}
        </Suspense>

        {/* 4B Sefer Zaman Kaydırıcısı + 3B Deniz Tabanı Batimetri ve UKC Kesiti */}
        {viewMode !== 'ship360' && !zenMode && !activeDrawer && !tacticalLayersDrawerOpen && (
          <BathymetryUkcProfileStrip
            route={route}
            voyageProgress={voyageProgress}
            playing4d={playing4d}
            onChangeProgress={setVoyageProgress}
            onTogglePlay={() => setPlaying4d((v) => !v)}
            onResetBentRoute={
              onUpdateViaPoints ? () => onUpdateViaPoints([]) : undefined
            }
          />
        )}
      </main>
    </div>
  );
};
