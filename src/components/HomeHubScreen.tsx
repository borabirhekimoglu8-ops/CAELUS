import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Wind, Clock, Search, Film } from 'lucide-react';
import { EditorialReveal } from './motion/EditorialReveal';
import { TelemetryNumber } from './motion/TelemetryNumber';
import { useI18n } from '../i18n';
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
  tabContentRenderer?: (tab: Exclude<HomeHubTab, 'passage'>) => React.ReactNode;
  offlineMode?: boolean;
  onStartGuidedDemo?: () => void;
  passageExtra?: React.ReactNode;
}

export const HomeHubScreen: React.FC<HomeHubScreenProps> = ({
  originPort,
  destinationPort,
  onSelectOrigin,
  onSelectDestination,
  onLaunchPassage,
  activeTab,
  tabContentRenderer,
  offlineMode = false,
  onStartGuidedDemo,
  passageExtra,
}) => {
  const { t } = useI18n();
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
  const portCardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openDropdown) return;
    const onPointerDown = (e: MouseEvent) => {
      if (portCardRef.current && !portCardRef.current.contains(e.target as Node)) {
        setOpenDropdown(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenDropdown(null);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openDropdown]);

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
        width: '100%',
        height: '100%',
        minHeight: 0,
        overflow: 'hidden',
        backgroundColor: 'transparent',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Ana İçerik Gövdesi (Tekil 48px Üst Bar & Sol Navigasyon Altında Sıfır Kırpılma) */}
      <main
        style={{
          position: 'relative',
          zIndex: 5,
          flex: 1,
          minHeight: 0,
          overflowY: activeTab === 'fleet_studio' ? 'hidden' : 'auto',
          display: activeTab === 'fleet_studio' ? 'flex' : 'block',
          alignItems: activeTab === 'fleet_studio' ? 'stretch' : undefined,
          justifyContent: activeTab === 'fleet_studio' ? 'center' : undefined,
          padding: activeTab === 'fleet_studio' ? '12px 16px' : '24px 32px 36px',
          scrollPaddingTop: '24px',
        }}
      >
        {activeTab === 'passage' ? (
          <div style={{ maxWidth: '1040px', width: '100%', margin: '0 auto' }}>
            <div style={{ marginBottom: '22px' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                <span
                  data-testid="deterministic-hero-badge"
                  className="caelus-label-xs"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '4px 10px',
                    borderRadius: 'var(--radius-sharp)',
                    background: 'var(--caelus-surface)',
                    backdropFilter: 'blur(12px)',
                    WebkitBackdropFilter: 'blur(12px)',
                    border: '1px solid var(--caelus-border-subtle)',
                    color: 'var(--caelus-ink-primary)',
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
                  color: 'var(--caelus-ink-primary)',
                  margin: '0 0 8px 0',
                  lineHeight: 1.15,
                }}
              >
                <EditorialReveal lines={[t('app.heroTitle')]} showHairline={false} />
              </h1>
              <p style={{ color: 'var(--caelus-ink-secondary)', fontSize: '13.5px', maxWidth: '760px', margin: 0, lineHeight: 1.55 }}>
                {t('app.heroSubtitle')}
              </p>
            </div>

            {/* Dinamik UN/LOCODE Kalkış & Varış Liman Seçici */}
            <div
              ref={portCardRef}
              className="caelus-frosted-panel"
              style={{
                position: 'relative',
                zIndex: openDropdown ? 60 : 10,
                padding: '18px',
                borderColor: 'var(--caelus-border-subtle)',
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
                      background: 'rgba(11, 20, 38, 0.84)',
                      border: '1px solid var(--caelus-border-strong)',
                      borderRadius: 'var(--radius-sharp)',
                      padding: '0 12px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      color: 'var(--caelus-ink-primary)',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--caelus-ink-primary)' }}>
                        {originPort ? originPort.name : t('app.selectOriginPlaceholder')}
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--caelus-ink-muted)' }}>
                        {originPort
                          ? `${originPort.unlocode} • Su derinliği ${originPort.maxDepthMeters} m`
                          : '116.000+ resmi liman kodu içinde arayın'}
                      </div>
                    </div>
                    <span className="caelus-mono-num" style={{ fontSize: '11.5px', color: 'var(--caelus-accent-cyan)', fontWeight: 700 }}>
                      {originPort?.unlocode || 'KOD'}
                    </span>
                  </button>

                  {openDropdown === 'origin' && (
                    <div
                      data-testid="origin-port-dropdown"
                      style={{
                        position: 'absolute',
                        top: 'calc(100% + 6px)',
                        left: 0,
                        right: 0,
                        maxHeight: '320px',
                        background: '#0B1426',
                        border: '1px solid rgba(56, 189, 248, 0.45)',
                        borderRadius: 'var(--radius-sharp)',
                        boxShadow: 'none',
                        padding: '10px',
                        zIndex: 80,
                        overflow: 'hidden',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                        color: 'var(--caelus-ink-primary)',
                      }}
                    >
                      <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: '8px', background: 'rgba(7, 13, 25, 0.92)', padding: '7px 10px', borderRadius: 'var(--radius-sharp)', border: '1px solid var(--caelus-border-strong)' }}>
                        <Search size={14} color="var(--caelus-ink-muted)" />
                        <input
                          type="text"
                          aria-label={t('ui.searchDeparturePortAria')}
                          value={originSearch}
                          onChange={(e) => setOriginSearch(e.target.value)}
                          placeholder={t('ui.departurePortPlaceholder')}
                          style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', color: 'var(--caelus-ink-primary)', fontSize: '12px', fontFamily: 'var(--font-mono)' }}
                        />
                      </div>
                      <div style={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '4px', paddingRight: '2px' }}>
                        {originOptions.map((p) => (
                          <button
                            key={p.unlocode}
                            type="button"
                            onClick={() => {
                              onSelectOrigin(p);
                              setOpenDropdown(null);
                            }}
                            style={{
                              flexShrink: 0,
                              width: '100%',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: '10px',
                              padding: '7px 10px',
                              borderRadius: 'var(--radius-sharp)',
                              border: '1px solid transparent',
                              background: originPort?.unlocode === p.unlocode ? 'rgba(56, 189, 248, 0.14)' : 'transparent',
                              borderColor: originPort?.unlocode === p.unlocode ? 'rgba(56, 189, 248, 0.42)' : 'transparent',
                              color: 'var(--caelus-ink-primary)',
                              cursor: 'pointer',
                              textAlign: 'left',
                            }}
                          >
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--caelus-ink-primary)' }}>{p.name}</div>
                              <div style={{ fontSize: '11px', color: 'var(--caelus-ink-muted)' }}>{p.regionLabel} {t('ui.maxBullet')} {p.maxDepthMeters} {t('ui.unitMeter')}</div>
                            </div>
                            <span className="caelus-mono-num" style={{ flexShrink: 0, fontSize: '11.5px', color: 'var(--caelus-accent-cyan)', fontWeight: 600 }}>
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
                      background: 'rgba(11, 20, 38, 0.84)',
                      border: '1px solid var(--caelus-border-strong)',
                      borderRadius: 'var(--radius-sharp)',
                      padding: '0 12px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      color: 'var(--caelus-ink-primary)',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--caelus-ink-primary)' }}>
                        {destinationPort ? destinationPort.name : t('app.selectDestinationPlaceholder')}
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--caelus-ink-muted)' }}>
                        {destinationPort
                          ? `${destinationPort.unlocode} • ${destinationPort.schengenGate ? 'Schengen Kapısı' : 'Ulusal Kapı'}`
                          : 'Hedef liman kodunu seçin'}
                      </div>
                    </div>
                    <span className="caelus-mono-num" style={{ fontSize: '11.5px', color: 'var(--caelus-accent-cyan)', fontWeight: 700 }}>
                      {destinationPort?.unlocode || 'KOD'}
                    </span>
                  </button>

                  {openDropdown === 'dest' && (
                    <div
                      data-testid="dest-port-dropdown"
                      style={{
                        position: 'absolute',
                        top: 'calc(100% + 6px)',
                        left: 0,
                        right: 0,
                        maxHeight: '320px',
                        background: '#0B1426',
                        border: '1px solid rgba(56, 189, 248, 0.45)',
                        borderRadius: 'var(--radius-sharp)',
                        boxShadow: 'none',
                        padding: '10px',
                        zIndex: 80,
                        overflow: 'hidden',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                        color: 'var(--caelus-ink-primary)',
                      }}
                    >
                      <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: '8px', background: 'rgba(7, 13, 25, 0.92)', padding: '7px 10px', borderRadius: 'var(--radius-sharp)', border: '1px solid var(--caelus-border-strong)' }}>
                        <Search size={14} color="var(--caelus-ink-muted)" />
                        <input
                          type="text"
                          aria-label={t('ui.searchArrivalPortAria')}
                          value={destSearch}
                          onChange={(e) => setDestSearch(e.target.value)}
                          placeholder={t('ui.arrivalPortPlaceholder')}
                          style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', color: 'var(--caelus-ink-primary)', fontSize: '12px', fontFamily: 'var(--font-mono)' }}
                        />
                      </div>
                      <div style={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '4px', paddingRight: '2px' }}>
                        {destOptions.map((p) => (
                          <button
                            key={p.unlocode}
                            type="button"
                            onClick={() => {
                              onSelectDestination(p);
                              setOpenDropdown(null);
                            }}
                            style={{
                              flexShrink: 0,
                              width: '100%',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: '10px',
                              padding: '7px 10px',
                              borderRadius: 'var(--radius-sharp)',
                              border: '1px solid transparent',
                              background: destinationPort?.unlocode === p.unlocode ? 'rgba(56, 189, 248, 0.14)' : 'transparent',
                              borderColor: destinationPort?.unlocode === p.unlocode ? 'rgba(56, 189, 248, 0.42)' : 'transparent',
                              color: 'var(--caelus-ink-primary)',
                              cursor: 'pointer',
                              textAlign: 'left',
                            }}
                          >
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--caelus-ink-primary)' }}>{p.name}</div>
                              <div style={{ fontSize: '11px', color: 'var(--caelus-ink-muted)' }}>{p.regionLabel} {t('ui.maxBullet')} {p.maxDepthMeters} {t('ui.unitMeter')}</div>
                            </div>
                            <span className="caelus-mono-num" style={{ flexShrink: 0, fontSize: '11.5px', color: 'var(--caelus-accent-cyan)', fontWeight: 600 }}>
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
                  borderTop: '1px solid var(--caelus-border-subtle)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '10px',
                  fontSize: '11.5px',
                  color: 'var(--caelus-ink-secondary)',
                }}
              >
                <span>{weather.advisoryTr}</span>
                <span className="caelus-mono-num" style={{ color: 'var(--caelus-ink-primary)', display: 'inline-flex', alignItems: 'center', gap: '10px' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <Clock size={11} /> {weather.localTimeFormatted}
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <Wind size={11} /> <TelemetryNumber value={weather.windSpeedKnots} unit="kn" decimals={1} />
                  </span>
                  <span>
                    {t('ui.waterShortCaps')} <TelemetryNumber value={weather.seaTempCelsius} unit="°C" decimals={1} />
                  </span>
                  <span>
                    {t('ui.visibilityShortCaps')} <TelemetryNumber value={weather.visibilityNm} unit="NM" decimals={1} />
                  </span>
                </span>
              </div>
            </div>

            {passageExtra ? <div style={{ position: 'relative', zIndex: 1, marginTop: '16px' }}>{passageExtra}</div> : null}
          </div>
        ) : (
          <div
            style={{
              width: '100%',
              maxWidth: activeTab === 'fleet_studio' ? 'none' : '1340px',
              margin: activeTab === 'fleet_studio' ? undefined : '0 auto',
              height: activeTab === 'fleet_studio' ? '100%' : undefined,
              minHeight: 0,
            }}
          >
            {tabContentRenderer ? tabContentRenderer(activeTab) : null}
          </div>
        )}
      </main>
    </div>
  );
};
