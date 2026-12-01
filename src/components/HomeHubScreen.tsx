import React, { useEffect, useState } from 'react';
import {
  Anchor,
  ArrowRight,
  Wind,
  Clock,
  Globe2,
  Database,
  Mic,
  Search,
  Command,
  Plane,
  Wifi,
  Film,
  Languages,
  Layers,
  Building2,
  Sun,
  Moon,
  Contrast,
} from 'lucide-react';
import { CaelusBrandMark } from './CaelusBrandMark';
import { EditorialReveal } from './motion/EditorialReveal';
import { TelemetryNumber } from './motion/TelemetryNumber';
import { useI18n } from '../i18n';
import type { AppThemeMode } from '../styles/themeMode';
import type { BridgeLightingMode } from '../theme/ecdisPalettes';
import {
  searchMaritimePortsDynamic,
  VERIFIED_MARITIME_PORTS,
  type MaritimePort,
} from '../data/portsRegistry';
import {
  computeDeterministicWeatherFallback,
  fetchPortLiveWeather,
  type PortWeatherSnapshot,
} from '../data/liveWeather';
import type { HomeHubTab } from '../theme/caelusPalette';

interface HomeHubScreenProps {
  originPort: MaritimePort | null;
  destinationPort: MaritimePort | null;
  onSelectOrigin: (port: MaritimePort) => void;
  onSelectDestination: (port: MaritimePort) => void;
  onLaunchPassage: () => void;
  activeTab: HomeHubTab;
  onChangeTab: (tab: HomeHubTab) => void;
  tabContentRenderer?: (tab: Exclude<HomeHubTab, 'passage'>) => React.ReactNode;
  offlineMode?: boolean;
  onToggleOfflineMode?: () => void;
  themeMode?: AppThemeMode;
  onChangeThemeMode?: (mode: AppThemeMode) => void;
  onOpenCommandPalette?: () => void;
  onStartGuidedDemo?: () => void;
  bridgeLighting?: BridgeLightingMode;
  onCycleBridgeLighting?: () => void;
  topBarExtra?: React.ReactNode;
  passageExtra?: React.ReactNode;
}

export const HomeHubScreen: React.FC<HomeHubScreenProps> = ({
  originPort,
  destinationPort,
  onSelectOrigin,
  onSelectDestination,
  onLaunchPassage,
  activeTab,
  onChangeTab,
  tabContentRenderer,
  offlineMode = false,
  onToggleOfflineMode,
  themeMode = 'mono-light',
  onChangeThemeMode,
  onOpenCommandPalette,
  onStartGuidedDemo,
  bridgeLighting: _bridgeLighting,
  onCycleBridgeLighting: _onCycleBridgeLighting,
  topBarExtra,
  passageExtra,
}) => {
  const { locale, cycleLocale, t } = useI18n();
  const refLat = originPort?.lat ?? 36.1408;
  const refLon = originPort?.lon ?? -5.3536;

  const [weather, setWeather] = useState<PortWeatherSnapshot>(() =>
    computeDeterministicWeatherFallback(refLat, refLon)
  );
  const [originSearch, setOriginSearch] = useState('');
  const [destSearch, setDestSearch] = useState('');
  const [originOptions, setOriginOptions] = useState<MaritimePort[]>([...VERIFIED_MARITIME_PORTS]);
  const [destOptions, setDestOptions] = useState<MaritimePort[]>([...VERIFIED_MARITIME_PORTS]);
  const [openDropdown, setOpenDropdown] = useState<'origin' | 'dest' | null>(null);

  useEffect(() => {
    let mounted = true;
    fetchPortLiveWeather(refLat, refLon).then((snap) => {
      if (mounted) setWeather(snap);
    });
    return () => {
      mounted = false;
    };
  }, [refLat, refLon, offlineMode]);

  useEffect(() => {
    let active = true;
    searchMaritimePortsDynamic(originSearch).then((list) => {
      if (active) setOriginOptions(list);
    });
    return () => {
      active = false;
    };
  }, [originSearch]);

  useEffect(() => {
    let active = true;
    searchMaritimePortsDynamic(destSearch).then((list) => {
      if (active) setDestOptions(list);
    });
    return () => {
      active = false;
    };
  }, [destSearch]);

  const canLaunch =
    Boolean(originPort) &&
    Boolean(destinationPort) &&
    originPort?.unlocode !== destinationPort?.unlocode;

  return (
    <div
      data-testid="home-hub-screen"
      className="caelus-tech-grid"
      style={{
        position: 'relative',
        width: '100vw',
        height: 'calc(100vh - var(--topbar-height, 44px))',
        overflow: 'hidden',
        backgroundColor: 'var(--bg-canvas)',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Saf SVG İzobat Konturları (<= %5 Opaklık — Sıfır Stok Fotoğraf/Video) */}
      <svg
        viewBox="0 0 1600 900"
        preserveAspectRatio="xMidYMid slice"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
          zIndex: 0,
          opacity: 0.05,
        }}
        aria-hidden="true"
      >
        <path
          d="M 0 620 C 320 570, 640 690, 980 625 C 1240 575, 1430 640, 1600 600"
          fill="none"
          stroke="#1E3A8A"
          strokeWidth="1.2"
        />
        <path
          d="M 0 695 C 360 655, 690 755, 1040 685 C 1310 635, 1460 705, 1600 670"
          fill="none"
          stroke="#1E3A8A"
          strokeWidth="1"
          strokeDasharray="6 6"
        />
        <g transform="translate(1280, 360)" stroke="#1E3A8A" fill="none">
          <circle r="220" strokeWidth="1" strokeDasharray="4 6" />
          <circle r="140" strokeWidth="0.9" />
          <line x1="-240" y1="0" x2="240" y2="0" strokeWidth="0.7" />
          <line x1="0" y1="-240" x2="0" y2="240" strokeWidth="0.7" />
        </g>
      </svg>

      {/* İkincil Çalışma Alanı Navigasyon Bandı */}
      <header
        data-testid="home-top-header"
        className="caelus-no-print"
        style={{
          position: 'relative',
          zIndex: 10,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          padding: '8px 14px',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'var(--bg-panel)',
        }}
      >
        <CaelusBrandMark
          variant="header"
          subtitleTr={t('app.brandSubtitle')}
          onClick={() => onChangeTab('passage')}
        />

        <nav
          aria-label="Ana Merkez Sekmeleri"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '2px',
            background: '#F1F5F9',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-sharp)',
            padding: '2px',
          }}
        >
          {[
            { id: 'passage' as const, label: t('nav.passage'), icon: Anchor },
            { id: 'agencies' as const, label: t('nav.agencies'), icon: Building2 },
            { id: 'vision50' as const, label: t('nav.vision50'), icon: Layers },
            { id: 'worldmonitor' as const, label: t('nav.worldmonitor'), icon: Globe2 },
            { id: 'gbrain' as const, label: t('nav.gbrain'), icon: Database },
            { id: 'assistant' as const, label: t('nav.assistant'), icon: Mic },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`home-tab-${tab.id}`}
                onClick={() => onChangeTab(tab.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '5px 8px',
                  borderRadius: '4px',
                  border: 'none',
                  background: active ? '#1E3A8A' : 'transparent',
                  color: active ? '#FFFFFF' : '#334155',
                  fontSize: '10.5px',
                  fontWeight: active ? 700 : 600,
                  letterSpacing: '0.03em',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                <Icon size={11} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {topBarExtra}

        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
          {onChangeThemeMode && (
            <div
              role="group"
              aria-label={t('app.themeSelectorAria')}
              data-testid="home-theme-selector"
              className="caelus-theme-segmented"
              title={t('app.monochromeTitle')}
            >
              <button
                type="button"
                aria-pressed={themeMode === 'mono-light'}
                onClick={() => onChangeThemeMode('mono-light')}
                className="caelus-theme-seg-btn"
              >
                <Sun size={10} />
                <span>{t('app.themeMonoLight')}</span>
              </button>
              <button
                type="button"
                aria-pressed={themeMode === 'mono-dark'}
                onClick={() => onChangeThemeMode('mono-dark')}
                className="caelus-theme-seg-btn"
              >
                <Moon size={10} />
                <span>{t('app.themeMonoDark')}</span>
              </button>
              <button
                type="button"
                aria-pressed={themeMode === 'color'}
                onClick={() => onChangeThemeMode('color')}
                className="caelus-theme-seg-btn"
              >
                <Contrast size={10} />
                <span>{t('app.themeColor')}</span>
              </button>
            </div>
          )}

          <button
            type="button"
            data-testid="locale-switcher-btn"
            onClick={cycleLocale}
            title={t('app.languageSwitcherTitle')}
            className="caelus-btn-ghost"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              height: '28px',
              padding: '0 7px',
              fontSize: '10px',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <Languages size={11} />
            <span>{locale.toUpperCase()}</span>
          </button>

          {onOpenCommandPalette && (
            <button
              type="button"
              data-testid="cmdk-trigger-btn"
              onClick={onOpenCommandPalette}
              title="Tek Komut Paleti (Ctrl+K)"
              className="caelus-btn-ghost"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                height: '28px',
                padding: '0 7px',
                fontSize: '10px',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <Command size={11} />
              <span>{t('app.cmdKLabel')}</span>
            </button>
          )}

          {onToggleOfflineMode && (
            <button
              type="button"
              data-testid="offline-mode-toggle"
              aria-pressed={offlineMode}
              onClick={onToggleOfflineMode}
              title="Çevrimdışı / Hava Boşluğu Modu"
              className={offlineMode ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                height: '28px',
                padding: '0 7px',
                fontSize: '10px',
              }}
            >
              {offlineMode ? <Plane size={11} /> : <Wifi size={11} />}
              <span>{offlineMode ? t('app.offlineActive') : t('app.airplaneMode')}</span>
            </button>
          )}
        </div>
      </header>

      {/* Ana İçerik Gövdesi */}
      <main
        style={{
          position: 'relative',
          zIndex: 5,
          flex: 1,
          overflowY: 'auto',
          display: 'flex',
          alignItems: activeTab === 'passage' ? 'flex-start' : 'stretch',
          justifyContent: 'center',
          padding: '22px 28px',
        }}
      >
        {activeTab === 'passage' ? (
          <div style={{ maxWidth: '1040px', width: '100%' }}>
            <div style={{ marginBottom: '20px' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                <span
                  className="caelus-label-xs"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '4px 10px',
                    borderRadius: 'var(--radius-sharp)',
                    background: '#FFFFFF',
                    border: '1px solid var(--border-subtle)',
                    color: '#0F172A',
                  }}
                >
                  <span className="caelus-status-dot fresh" />
                  {t('app.badgeDeterministic')}
                </span>
                {onStartGuidedDemo && (
                  <button
                    type="button"
                    data-testid="guided-demo-launch-btn"
                    onClick={onStartGuidedDemo}
                    title={t('wave2.demoBannerTitle')}
                    className="caelus-btn-ghost"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '4px 10px',
                      fontSize: '10.5px',
                    }}
                  >
                    <Film size={11} />
                    <span>{t('app.juryDemoBtn')}</span>
                  </button>
                )}
              </div>

              <h1
                style={{
                  fontFamily: 'var(--font-sans)',
                  fontSize: '30px',
                  fontWeight: 700,
                  letterSpacing: '-0.02em',
                  color: '#0F172A',
                  margin: '0 0 8px 0',
                  lineHeight: 1.15,
                }}
              >
                <EditorialReveal lines={[t('app.heroTitle')]} showHairline={false} />
              </h1>
              <p style={{ color: 'var(--text-secondary)', fontSize: '13.5px', maxWidth: '760px', margin: 0, lineHeight: 1.55 }}>
                {t('app.heroSubtitle')}
              </p>
            </div>

            {/* Dinamik UN/LOCODE Kalkış & Varış Liman Seçici */}
            <div
              className="caelus-panel"
              style={{
                padding: '18px',
                borderColor: 'var(--border-subtle)',
                boxShadow: '0 4px 16px rgba(15, 23, 42, 0.05)',
              }}
            >
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr auto',
                  gap: '14px',
                  alignItems: 'end',
                }}
              >
                {/* Kalkış Limanı */}
                <div style={{ position: 'relative' }}>
                  <div className="caelus-label-xs" style={{ marginBottom: '6px' }}>
                    {t('app.originLabel')}
                  </div>
                  <button
                    type="button"
                    data-testid="origin-port-trigger"
                    onClick={() => setOpenDropdown(openDropdown === 'origin' ? null : 'origin')}
                    style={{
                      width: '100%',
                      height: '52px',
                      background: '#F8FAFC',
                      border: '1px solid var(--border-strong)',
                      borderRadius: 'var(--radius-sharp)',
                      padding: '0 12px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      color: '#0F172A',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: 600, color: '#0F172A' }}>
                        {originPort ? originPort.name : t('app.selectOriginPlaceholder')}
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                        {originPort
                          ? `${originPort.unlocode} • Su derinliği ${originPort.maxDepthMeters} m`
                          : '116.000+ resmi liman kodu içinde arayın'}
                      </div>
                    </div>
                    <span className="caelus-mono-num" style={{ fontSize: '11.5px', color: '#1E3A8A', fontWeight: 700 }}>
                      {originPort?.unlocode || 'KOD'}
                    </span>
                  </button>

                  {openDropdown === 'origin' && (
                    <div
                      className="caelus-panel"
                      style={{
                        position: 'absolute',
                        top: '80px',
                        left: 0,
                        right: 0,
                        maxHeight: '280px',
                        borderColor: '#1E3A8A',
                        boxShadow: '0 14px 32px rgba(15, 23, 42, 0.14)',
                        padding: '10px',
                        zIndex: 50,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#F8FAFC', padding: '7px 10px', borderRadius: 'var(--radius-sharp)', border: '1px solid var(--border-strong)' }}>
                        <Search size={14} color="#64748B" />
                        <input
                          type="text"
                          aria-label="Kalkış limanı ara"
                          value={originSearch}
                          onChange={(e) => setOriginSearch(e.target.value)}
                          placeholder="UN/LOCODE veya liman adı yazın (NLRTM, SGSIN, USNYC, TRIST)..."
                          style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', color: '#0F172A', fontSize: '12px', fontFamily: 'var(--font-mono)' }}
                        />
                      </div>
                      <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '3px' }}>
                        {originOptions.map((p) => (
                          <button
                            key={p.unlocode}
                            type="button"
                            onClick={() => {
                              onSelectOrigin(p);
                              setOpenDropdown(null);
                            }}
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              padding: '7px 10px',
                              borderRadius: 'var(--radius-sharp)',
                              border: '1px solid transparent',
                              background: originPort?.unlocode === p.unlocode ? '#EFF6FF' : 'transparent',
                              borderColor: originPort?.unlocode === p.unlocode ? '#1E3A8A' : 'transparent',
                              color: '#0F172A',
                              cursor: 'pointer',
                              textAlign: 'left',
                            }}
                          >
                            <div>
                              <div style={{ fontSize: '12.5px', fontWeight: 600, color: '#0F172A' }}>{p.name}</div>
                              <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>{p.regionLabel} • Azami {p.maxDepthMeters} m</div>
                            </div>
                            <span className="caelus-mono-num" style={{ fontSize: '11.5px', color: '#1E3A8A', fontWeight: 600 }}>
                              {p.unlocode}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Varış Limanı */}
                <div style={{ position: 'relative' }}>
                  <div className="caelus-label-xs" style={{ marginBottom: '6px' }}>
                    {t('app.destinationLabel')}
                  </div>
                  <button
                    type="button"
                    data-testid="dest-port-trigger"
                    onClick={() => setOpenDropdown(openDropdown === 'dest' ? null : 'dest')}
                    style={{
                      width: '100%',
                      height: '52px',
                      background: '#F8FAFC',
                      border: '1px solid var(--border-strong)',
                      borderRadius: 'var(--radius-sharp)',
                      padding: '0 12px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      color: '#0F172A',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: 600, color: '#0F172A' }}>
                        {destinationPort ? destinationPort.name : t('app.selectDestinationPlaceholder')}
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                        {destinationPort
                          ? `${destinationPort.unlocode} • ${destinationPort.schengenGate ? 'Schengen Kapısı' : 'Ulusal Kapı'}`
                          : 'Hedef liman kodunu seçin'}
                      </div>
                    </div>
                    <span className="caelus-mono-num" style={{ fontSize: '11.5px', color: '#1E3A8A', fontWeight: 700 }}>
                      {destinationPort?.unlocode || 'KOD'}
                    </span>
                  </button>

                  {openDropdown === 'dest' && (
                    <div
                      className="caelus-panel"
                      style={{
                        position: 'absolute',
                        top: '80px',
                        left: 0,
                        right: 0,
                        maxHeight: '280px',
                        borderColor: '#1E3A8A',
                        boxShadow: '0 14px 32px rgba(15, 23, 42, 0.14)',
                        padding: '10px',
                        zIndex: 50,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#F8FAFC', padding: '7px 10px', borderRadius: 'var(--radius-sharp)', border: '1px solid var(--border-strong)' }}>
                        <Search size={14} color="#64748B" />
                        <input
                          type="text"
                          aria-label="Varış limanı ara"
                          value={destSearch}
                          onChange={(e) => setDestSearch(e.target.value)}
                          placeholder="Varış UN/LOCODE veya liman adı yazın (SGSIN, CNSHA, BRSSZ, GRPIR)..."
                          style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', color: '#0F172A', fontSize: '12px', fontFamily: 'var(--font-mono)' }}
                        />
                      </div>
                      <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '3px' }}>
                        {destOptions.map((p) => (
                          <button
                            key={p.unlocode}
                            type="button"
                            onClick={() => {
                              onSelectDestination(p);
                              setOpenDropdown(null);
                            }}
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              padding: '7px 10px',
                              borderRadius: 'var(--radius-sharp)',
                              border: '1px solid transparent',
                              background: destinationPort?.unlocode === p.unlocode ? '#EFF6FF' : 'transparent',
                              borderColor: destinationPort?.unlocode === p.unlocode ? '#1E3A8A' : 'transparent',
                              color: '#0F172A',
                              cursor: 'pointer',
                              textAlign: 'left',
                            }}
                          >
                            <div>
                              <div style={{ fontSize: '12.5px', fontWeight: 600, color: '#0F172A' }}>{p.name}</div>
                              <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>{p.regionLabel} • Azami {p.maxDepthMeters} m</div>
                            </div>
                            <span className="caelus-mono-num" style={{ fontSize: '11.5px', color: '#1E3A8A', fontWeight: 600 }}>
                              {p.unlocode}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* 3B Sefer Sahnesini Aç */}
                <button
                  type="button"
                  data-testid="launch-passage-btn"
                  disabled={!canLaunch}
                  onClick={onLaunchPassage}
                  className="caelus-btn-primary"
                  style={{
                    height: '52px',
                    padding: '0 20px',
                    fontSize: '12px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <span>{t('app.launchPassageBtn')}</span>
                  <ArrowRight size={15} />
                </button>
              </div>

              {/* Alt Telemetri Özeti */}
              <div
                style={{
                  marginTop: '14px',
                  paddingTop: '12px',
                  borderTop: '1px solid var(--border-subtle)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '10px',
                  fontSize: '11.5px',
                  color: 'var(--text-secondary)',
                }}
              >
                <span>{weather.advisoryTr}</span>
                <span className="caelus-mono-num" style={{ color: '#0F172A', display: 'inline-flex', alignItems: 'center', gap: '10px' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <Clock size={11} /> {weather.localTimeFormatted}
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <Wind size={11} /> <TelemetryNumber value={weather.windSpeedKnots} unit="kn" decimals={1} />
                  </span>
                  <span>
                    SU <TelemetryNumber value={weather.seaTempCelsius} unit="°C" decimals={1} />
                  </span>
                  <span>
                    GÖRÜŞ <TelemetryNumber value={weather.visibilityNm} unit="NM" decimals={1} />
                  </span>
                </span>
              </div>
            </div>

            {passageExtra ? <div style={{ marginTop: '16px' }}>{passageExtra}</div> : null}
          </div>
        ) : (
          <div style={{ width: '100%', maxWidth: '1340px' }}>
            {tabContentRenderer ? tabContentRenderer(activeTab) : null}
          </div>
        )}
      </main>
    </div>
  );
};
