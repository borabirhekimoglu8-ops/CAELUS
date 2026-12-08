import React, { useEffect, useState } from 'react';
import {
  Anchor,
  Compass,
  Layers,
  Radar,
  ShieldAlert,
  Sun,
  Moon,
  Sunset,
  X,
  Play,
  Pause,
} from 'lucide-react';
import {
  applyBridgePaletteToDocument,
  ECDIS_BRIDGE_PALETTES,
  type BridgeLightingMode,
} from '../../theme/ecdisPalettes';
import type { GlobalPort, SeaRouteResult, VesselSpec } from '../../contracts';
import {
  probeLocalSyncService,
  type LocalSyncServiceStatus,
} from '../../contracts/telemetry';
import { caelusEventBus } from '../../contracts/events';
import {
  formatVesselMetric,
  searchVerifiedImoVessels,
  type VerifiedImoVessel,
} from '../../data/imoVesselsRegistry';
import { pickLocaleText, useI18n } from '../../i18n';

export type CarbonShellDrawerId =
  | 'route_physics'
  | 'colregs_radar'
  | 'berthing_convoy'
  | 'seakeeping_xray'
  | null;

export type CarbonSceneMode = 'map3d' | 'globe3d' | 'studio3d';

export function computeAppShellOpenSceneRatio(
  viewportWidth: number,
  viewportHeight: number,
  drawerOpen: boolean,
  zenMode: boolean
): number {
  if (zenMode) return 1.0;
  const total = Math.max(1, viewportWidth * viewportHeight);
  const railArea = 56 * viewportHeight;
  const topRightArea = 560 * 42;
  const bottom4dBarArea = 680 * 54;
  const drawerArea = drawerOpen ? 390 * viewportHeight : 0;
  const occupied = Math.min(total, railArea + topRightArea + bottom4dBarArea + drawerArea);
  return Number(((total - occupied) / total).toFixed(4));
}

export interface AppShellProps {
  route: SeaRouteResult | null;
  selectedVessel: VesselSpec | null;
  onSelectVessel: (vessel: VesselSpec | null) => void;
  originPort?: GlobalPort | null;
  destinationPort?: GlobalPort | null;
  sceneMode?: CarbonSceneMode;
  onChangeSceneMode?: (mode: CarbonSceneMode) => void;
  voyageProgress?: number;
  onChangeVoyageProgress?: (val: number) => void;
  renderSceneStage?: (ctx: {
    sceneMode: CarbonSceneMode;
    lighting: BridgeLightingMode;
    voyageProgress: number;
    zenMode: boolean;
  }) => React.ReactNode;
  renderDrawerContent?: (drawerId: NonNullable<CarbonShellDrawerId>) => React.ReactNode;
  localSyncEndpoint?: string;
}

const ECDIS_LOGO_MAP: Record<BridgeLightingMode, string> = {
  day: '/brand/caelus-logo-day.svg',
  dusk: '/brand/caelus-logo-dusk.svg',
  night: '/brand/caelus-logo-night.svg',
};

/**
 * Modül 2 — Bağımsız CAELUS Komuta Kabuğu (`AppShell.tsx`):
 * - CAELUS logo yuvası (ECDIS Gündüz / Alacakaranlık / Gece uyumlu)
 * - Solda 56px dikey ikon çubuğu + tıklanınca açılan tek kayan çekmece
 * - Sağ üstte kompakt IMO Gemi Seçici (sıfır varsayılan gemi) + yerel servis durumu
 * - Alt kenarda 4B sefer zaman kaydırıcısı
 * - `Space` tuşu ile tek tıkla %100 Zen Modu (normal modda >= %85 açık sahne)
 */
export const AppShell: React.FC<AppShellProps> = ({
  route,
  selectedVessel,
  onSelectVessel,
  sceneMode: controlledMode,
  onChangeSceneMode,
  voyageProgress: controlledProgress,
  onChangeVoyageProgress,
  renderSceneStage,
  renderDrawerContent,
  localSyncEndpoint,
}) => {
  const { t, locale } = useI18n();
  const [activeDrawer, setActiveDrawer] = useState<CarbonShellDrawerId>(null);
  const [internalMode, setInternalMode] = useState<CarbonSceneMode>('map3d');
  const [lighting, setLighting] = useState<BridgeLightingMode>('dusk');
  const [zenMode, setZenMode] = useState<boolean>(false);
  const [internalProgress, setInternalProgress] = useState<number>(0.2);
  const [playing4d, setPlaying4d] = useState<boolean>(false);
  const [vesselDropdownOpen, setVesselDropdownOpen] = useState<boolean>(false);
  const [vesselQuery, setVesselQuery] = useState<string>('');
  const [vesselOptions, setVesselOptions] = useState<VerifiedImoVessel[]>([]);
  const [syncStatus, setSyncStatus] = useState<LocalSyncServiceStatus>({
    endpoint: localSyncEndpoint ?? 'http://127.0.0.1:8787',
    online: false,
    statusLabelTr: locale === 'tr' ? 'Yerel Servis Bekleniyor' : 'Awaiting Local Service',
    checkedAtIso: new Date().toISOString(),
    latencyMs: null,
  });

  const sceneMode = controlledMode ?? internalMode;
  const setSceneMode = (m: CarbonSceneMode) => {
    if (onChangeSceneMode) onChangeSceneMode(m);
    else setInternalMode(m);
  };

  const voyageProgress = controlledProgress ?? internalProgress;
  const setVoyageProgress = (v: number) => {
    if (onChangeVoyageProgress) onChangeVoyageProgress(v);
    else setInternalProgress(v);
  };

  useEffect(() => {
    if (!vesselDropdownOpen || vesselQuery.trim().length < 2) {
      setVesselOptions([]);
      return;
    }
    let active = true;
    searchVerifiedImoVessels(vesselQuery, 10).then((res) => {
      if (active) setVesselOptions(res);
    });
    return () => {
      active = false;
    };
  }, [vesselDropdownOpen, vesselQuery]);

  useEffect(() => {
    let active = true;
    probeLocalSyncService(localSyncEndpoint).then((status) => {
      if (!active) return;
      setSyncStatus(status);
      caelusEventBus.publish('telemetry:local-sync', {
        online: status.online,
        statusLabelTr: status.statusLabelTr,
      });
    });
    return () => {
      active = false;
    };
  }, [localSyncEndpoint]);

  useEffect(() => {
    applyBridgePaletteToDocument(lighting);
    caelusEventBus.publish('ui:ecdis-palette', { mode: lighting });
  }, [lighting]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        setZenMode((prev) => {
          const next = !prev;
          caelusEventBus.publish('ui:zen-mode', { enabled: next });
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!playing4d) return;
    const timer = window.setInterval(() => {
      setVoyageProgress(voyageProgress >= 0.99 ? 0 : Number((voyageProgress + 0.015).toFixed(3)));
    }, 180);
    return () => window.clearInterval(timer);
  }, [playing4d, voyageProgress]);

  const cycleLighting = () => {
    setLighting((prev) => (prev === 'dusk' ? 'night' : prev === 'night' ? 'day' : 'dusk'));
  };

  const drawerLabels: Record<NonNullable<CarbonShellDrawerId>, string> = {
    route_physics: pickLocaleText(
      {
        tr: 'Küresel Rota, Batimetri ve Dalga Kaybı',
        en: 'Global Route, Bathymetry & Wave Loss',
        el: 'Παγκόσμια Διαδρομή, Βαθυμετρία & Απώλεια Κύματος',
        fr: 'Route mondiale, bathymétrie et perte par houle',
      },
      locale
    ),
    colregs_radar: pickLocaleText(
      {
        tr: 'Çarpışma Önleme, Radar ve Su Altı Akustik',
        en: 'Collision Avoidance, Radar & Underwater Acoustics',
        el: 'Αποφυγή Σύγκρουσης, Ραντάρ & Υποβρύχια Ακουστική',
        fr: 'Anti-collision, radar et acoustique sous-marine',
      },
      locale
    ),
    berthing_convoy: pickLocaleText(
      {
        tr: 'Römorkör Yanaşma, Rampa ve Konvoy Operasyonu',
        en: 'Tug Berthing, Ramp & Convoy Operations',
        el: 'Πρόσδεση με Ρυμουλκά, Ράμπα & Νηοπομπή',
        fr: 'Accostage remorqueur, rampe et convoi',
      },
      locale
    ),
    seakeeping_xray: pickLocaleText(
      {
        tr: '6-DOF Deniz Tutması, Stabilite ve 3B Kesit',
        en: '6-DOF Seakeeping, Stability & 3D Cross-Section',
        el: '6-DOF Πλεύση, Ευστάθεια & 3D Διατομή',
        fr: 'Tenue à la mer 6-DOF, stabilité et coupe 3D',
      },
      locale
    ),
  };

  const pal = ECDIS_BRIDGE_PALETTES[lighting];

  return (
    <div
      data-testid="carbon-app-shell"
      style={{
        position: 'relative',
        width: '100vw',
        height: '100vh',
        overflow: 'hidden',
        display: 'flex',
        backgroundColor: pal.seaBg,
        color: pal.textPrimary,
      }}
    >
      {/* 56px Sol Dikey İkon Çubuğu */}
      {!zenMode && (
        <aside
          data-testid="carbon-56px-rail"
          style={{
            width: '56px',
            minWidth: '56px',
            height: '100%',
            backgroundColor: pal.surfacePanel,
            borderRight: '1px solid rgba(148, 179, 214, 0.16)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '10px 0',
            zIndex: 30,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px' }}>
            <div
              data-testid="carbon-logo-slot"
              title={t('ui.caelusEmblemTitle')}
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '10px',
                border: '1px solid rgba(148, 179, 214, 0.22)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'rgba(11, 20, 38, 0.84)',
              }}
            >
              <img src={ECDIS_LOGO_MAP[lighting]} alt="CAELUS" width={32} height={32} />
            </div>

            {[
              { id: 'route_physics' as const, icon: Compass, label: drawerLabels.route_physics },
              { id: 'colregs_radar' as const, icon: Radar, label: drawerLabels.colregs_radar },
              { id: 'berthing_convoy' as const, icon: Anchor, label: drawerLabels.berthing_convoy },
              { id: 'seakeeping_xray' as const, icon: Layers, label: drawerLabels.seakeeping_xray },
            ].map((item) => {
              const Icon = item.icon;
              const active = activeDrawer === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`carbon-rail-${item.id}`}
                  title={item.label}
                  aria-label={item.label}
                  onClick={() => setActiveDrawer(active ? null : item.id)}
                  style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '9px',
                    border: active
                      ? '1px solid rgba(56, 189, 248, 0.45)'
                      : '1px solid transparent',
                    background: active ? pal.primaryAccent : 'transparent',
                    color: active ? pal.headingGold : pal.textPrimary,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                >
                  <Icon size={18} />
                </button>
              );
            })}
          </div>

          <button
            type="button"
            data-testid="carbon-ecdis-palette-btn"
            onClick={cycleLighting}
            title={`${pickLocaleText(
              {
                tr: 'Köprüüstü Aydınlatma',
                en: 'Bridge Lighting',
                el: 'Φωτισμός Γέφυρας',
                fr: 'Éclairage passerelle',
              },
              locale
            )}: ${
              locale === 'tr'
                ? pal.labelTr
                : lighting === 'day'
                  ? pickLocaleText({ tr: 'Gündüz', en: 'Day', el: 'Ημέρα', fr: 'Jour' }, locale)
                  : lighting === 'night'
                    ? pickLocaleText({ tr: 'Gece', en: 'Night', el: 'Νύχτα', fr: 'Nuit' }, locale)
                    : pickLocaleText({ tr: 'Alacakaranlık', en: 'Dusk', el: 'Λυκόφως', fr: 'Crépuscule' }, locale)
            }`}
            aria-label={t('ui.bridgeLightingModeAria')}
            style={{
              width: '40px',
              height: '40px',
              borderRadius: '9px',
              border: '1px solid rgba(148, 179, 214, 0.22)',
              background: 'rgba(11, 20, 38, 0.84)',
              color: pal.headingGold,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            {lighting === 'night' ? (
              <Moon size={17} />
            ) : lighting === 'day' ? (
              <Sun size={17} />
            ) : (
              <Sunset size={17} />
            )}
          </button>
        </aside>
      )}

      {/* Tek Kayan Çekmece */}
      {!zenMode && activeDrawer && (
        <section
          data-testid="carbon-single-drawer"
          aria-label={drawerLabels[activeDrawer]}
          style={{
            width: '390px',
            height: '100%',
            backgroundColor: pal.surfacePanel,
            borderRight: '1px solid rgba(148, 179, 214, 0.16)',
            display: 'flex',
            flexDirection: 'column',
            zIndex: 25,
          }}
        >
          <div
            style={{
              padding: '14px 16px',
              borderBottom: '1px solid rgba(148, 179, 214, 0.16)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <span style={{ fontSize: '13.5px', fontWeight: 700, color: pal.headingGold }}>
              {drawerLabels[activeDrawer]}
            </span>
            <button
              type="button"
              onClick={() => setActiveDrawer(null)}
              aria-label={t('ui.closeDrawerTitleCap')}
              style={{
                background: 'transparent',
                border: '1px solid rgba(148, 179, 214, 0.22)',
                borderRadius: '6px',
                color: pal.textPrimary,
                width: '28px',
                height: '28px',
                cursor: 'pointer',
              }}
            >
              <X size={14} />
            </button>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: '14px 16px', fontSize: '12.5px' }}>
            {renderDrawerContent ? renderDrawerContent(activeDrawer) : null}
          </div>
        </section>
      )}

      {/* >= %85 Açık Sahne Gövdesi */}
      <main style={{ position: 'relative', flex: 1, height: '100%' }}>
        {!zenMode && (
          <div
            data-testid="carbon-topright-controls"
            style={{
              position: 'absolute',
              top: '12px',
              right: '14px',
              zIndex: 20,
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            {/* Bağımsız Yerel Veri Servisi (127.0.0.1:8787) Rozeti */}
            <div
              data-testid="local-sync-status-badge"
              style={{
                height: '36px',
                padding: '0 10px',
                borderRadius: '8px',
                background: 'rgba(15, 25, 45, 0.88)',
                border: '1px solid rgba(148, 179, 214, 0.18)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '11px',
                color: syncStatus.online ? '#34D399' : '#CBD5E1',
              }}
            >
              <ShieldAlert size={13} color={syncStatus.online ? '#34D399' : '#38BDF8'} />
              <span>
                {locale === 'tr'
                  ? syncStatus.statusLabelTr
                  : syncStatus.online
                    ? pickLocaleText(
                        {
                          tr: syncStatus.statusLabelTr,
                          en:
                            syncStatus.latencyMs !== null
                              ? `Local Service Online (${syncStatus.latencyMs} ms)`
                              : 'Local Service Online',
                          el:
                            syncStatus.latencyMs !== null
                              ? `Τοπική Υπηρεσία Ενεργή (${syncStatus.latencyMs} ms)`
                              : 'Τοπική Υπηρεσία Ενεργή',
                          fr:
                            syncStatus.latencyMs !== null
                              ? `Service local actif (${syncStatus.latencyMs} ms)`
                              : 'Service local actif',
                        },
                        locale
                      )
                    : pickLocaleText(
                        {
                          tr: syncStatus.statusLabelTr,
                          en: 'Awaiting Local Service',
                          el: 'Αναμονή Τοπικής Υπηρεσίας',
                          fr: 'Service local en attente',
                        },
                        locale
                      )}
              </span>
            </div>

            {/* Sahne Görünüm Modu Anahtarı */}
            <div
              role="group"
              aria-label={t('ui.sceneModeAria')}
              style={{
                display: 'flex',
                height: '36px',
                padding: '3px',
                borderRadius: '8px',
                background: 'rgba(15, 25, 45, 0.88)',
                border: '1px solid rgba(148, 179, 214, 0.18)',
              }}
            >
              {[
                { id: 'map3d' as const, label: pickLocaleText({ tr: '3B Harita', en: '3D Map', el: '3D Χάρτης', fr: 'Carte 3D' }, locale) },
                { id: 'globe3d' as const, label: pickLocaleText({ tr: '3B Dünya Küresi', en: '3D Globe', el: '3D Υδρόγειος', fr: 'Globe 3D' }, locale) },
                { id: 'studio3d' as const, label: pickLocaleText({ tr: '360° Gemi', en: '360° Vessel', el: '360° Πλοίο', fr: 'Navire 360°' }, locale) },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSceneMode(m.id)}
                  style={{
                    border: 'none',
                    borderRadius: '6px',
                    padding: '0 9px',
                    background: sceneMode === m.id ? pal.primaryAccent : 'transparent',
                    color: sceneMode === m.id ? pal.headingGold : pal.textSecondary,
                    fontSize: '11.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {/* Sağ Üst Kompakt IMO Gemi Seçici (Varsayılan Gemi Yok) */}
            <div style={{ position: 'relative' }}>
              <button
                type="button"
                data-testid="carbon-vessel-selector-btn"
                onClick={() => setVesselDropdownOpen((v) => !v)}
                style={{
                  height: '36px',
                  padding: '0 12px',
                  borderRadius: '8px',
                  background: 'rgba(15, 25, 45, 0.88)',
                  border: '1px solid rgba(148, 179, 214, 0.22)',
                  color: pal.headingGold,
                  fontSize: '11.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {selectedVessel
                  ? `${selectedVessel.name} • IMO ${selectedVessel.imo}`
                  : pickLocaleText({ tr: 'Gemi Seçin (IMO Sicilli)', en: 'Select Vessel (IMO Registry)', el: 'Επιλογή Πλοίου (Μητρώο IMO)', fr: 'Sélectionner un navire (Registre IMO)' }, locale)}
              </button>

              {vesselDropdownOpen && (
                <div
                  style={{
                    position: 'absolute',
                    right: 0,
                    top: '42px',
                    width: '280px',
                    background: '#0F192D',
                    border: '1px solid rgba(148, 179, 214, 0.22)',
                    borderRadius: '10px',
                    padding: '6px',
                    zIndex: 40,
                  }}
                >
                  <input
                    type="text"
                    value={vesselQuery}
                    onChange={(e) => setVesselQuery(e.target.value)}
                    placeholder={t('ui.searchImoPlaceholderShort')}
                    style={{
                      width: '100%',
                      padding: '6px 8px',
                      marginBottom: '6px',
                      borderRadius: '6px',
                      border: '1px solid rgba(148, 179, 214, 0.22)',
                      background: 'rgba(7, 13, 25, 0.88)',
                      color: '#F1F5F9',
                      fontSize: '11.5px',
                      outline: 'none',
                    }}
                  />
                  {vesselOptions.length === 0 ? (
                    <div style={{ padding: '8px', color: '#94A3B8', fontSize: '11px' }}>
                      {t('ui.min2CharsImoHint')}
                    </div>
                  ) : (
                    vesselOptions.map((v) => (
                      <button
                        key={v.imo}
                        type="button"
                        onClick={() => {
                          onSelectVessel(v as unknown as VesselSpec);
                          setVesselDropdownOpen(false);
                          caelusEventBus.publish('vessel:selected', { imo: v.imo, name: v.name });
                        }}
                        style={{
                          width: '100%',
                          textAlign: 'left',
                          padding: '7px 9px',
                          border: 'none',
                          borderRadius: '6px',
                          background: 'transparent',
                          color: '#F1F5F9',
                          fontSize: '12px',
                          cursor: 'pointer',
                        }}
                      >
                        <strong>{v.name}</strong> {t('ui.dotImoPrefix')} {v.imo} ({formatVesselMetric(v, v.loaMeters, 1, 'm')})
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Sahne İçeriği */}
        {renderSceneStage
          ? renderSceneStage({ sceneMode, lighting, voyageProgress, zenMode })
          : null}

        {/* Alt Kenar 4B Sefer Zaman Kaydırıcısı */}
        {!zenMode && route && sceneMode !== 'studio3d' && (
          <div
            data-testid="carbon-4d-timeline-bar"
            style={{
              position: 'absolute',
              bottom: '14px',
              left: '50%',
              transform: 'translateX(-50%)',
              width: 'min(680px, calc(100% - 160px))',
              height: '46px',
              padding: '0 14px',
              borderRadius: '10px',
              background: 'rgba(15, 25, 45, 0.88)',
              border: '1px solid rgba(148, 179, 214, 0.18)',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              zIndex: 20,
              fontSize: '11.5px',
            }}
          >
            <button
              type="button"
              onClick={() => setPlaying4d((v) => !v)}
              aria-label={playing4d ? pickLocaleText({ tr: 'Duraklat', en: 'Pause', el: 'Παύση', fr: 'Pause' }, locale) : pickLocaleText({ tr: '4B Seferi Oynat', en: 'Play 4D Voyage', el: 'Αναπαραγωγή 4D Ταξιδιού', fr: 'Lire le voyage 4D' }, locale)}
              style={{
                width: '28px',
                height: '28px',
                borderRadius: '7px',
                border: '1px solid rgba(56, 189, 248, 0.45)',
                background: pal.primaryAccent,
                color: pal.headingGold,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              {playing4d ? <Pause size={13} /> : <Play size={13} />}
            </button>
            <span style={{ whiteSpace: 'nowrap', color: pal.headingGold, fontWeight: 700 }}>
              {route.origin.unlocode} → {route.destination.unlocode} ({route.totalDistanceNm} {t('ui.unitNmCloseParen')}
            </span>
            <input
              type="range"
              aria-label={t('ui.voyage4dSliderAria')}
              min={0}
              max={1000}
              value={Math.round(voyageProgress * 1000)}
              onChange={(e) => setVoyageProgress(Number(e.target.value) / 1000)}
              style={{ flex: 1 }}
            />
            <span style={{ whiteSpace: 'nowrap', color: pal.textSecondary }}>
              {locale === 'tr' ? `%${Math.round(voyageProgress * 100)}` : `${Math.round(voyageProgress * 100)}%`}
            </span>
          </div>
        )}
      </main>
    </div>
  );
};
