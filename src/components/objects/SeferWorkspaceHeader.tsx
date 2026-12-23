import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Compass,
  MapPin,
  Navigation,
  Waves,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { OBJECTS_COPY_BY_LOCALE } from '../../domain/objects/objectsCopy';
import { getPortByUnlocode, VERIFIED_MARITIME_PORTS, type MaritimePort } from '../../data/portsRegistry';
import { haversineNm } from '../../domain/math/geo';
import { loadShipCertificates } from '../../data/browserCertificateStore';
import { useVoyages } from '../home/Voyages';
import { createVoyage } from '../../voyage/voyageStore';
import { TrustDot } from '../ui/TrustDot';
import { SkeletonCard } from '../ui/SkeletonCard';
import { AskCoreContextButton, type CoreScreenContextPayload } from '../ui/AskCoreContextButton';
import {
  formatUserCurrencyFromEur,
  formatUserDepth,
  formatUserDistance,
  formatUserSpeed,
  type UserRegionalPrefs,
} from '../../domain/preferences/userRegionalPrefs';
import { useUserRegionalPrefs } from '../../domain/preferences/useUserRegionalPrefs';
import { PortPage } from '../../screens/port/PortPage';
import { usePortLive } from '../../screens/port/usePortLive';
import type { PagePort } from '../../screens/port/portLive';

export type SeferSubViewId = 'port' | 'voyage' | 'wizard';

export interface SeferWorkspaceHeaderProps {
  readonly defaultTab?: SeferSubViewId;
  /** The screen around it is in the "living sea" design, so every tab is drawn without a frame. */
  readonly seaPage?: boolean;
  readonly controlledTab?: SeferSubViewId | null;
  readonly controlledPortFocus?: 'entry' | 'agents' | 'weather_now' | 'weather_tomorrow' | null;
  readonly initialPortUnlocode?: string | null;
  readonly originPort?: MaritimePort | null;
  readonly destinationPort?: MaritimePort | null;
  readonly selectedShipImo?: string | null;
  readonly selectedShipName?: string | null;
  readonly fleetVessels?: ReadonlyArray<{ imo: string; name: string }>;
  readonly routeDistanceNm?: number | null;
  readonly routeCosts?: {
    dailyFuelEur: number;
    dailyEtsEur: number;
    dailyPortDuesEur: number;
    dailyNetMarginEur: number;
  } | null;
  readonly onSelectOriginPort?: (port: MaritimePort) => void;
  readonly onSelectDestinationPort?: (port: MaritimePort) => void;
  readonly onOpenRoutePlanner?: () => void;
  readonly onAskCore?: (context: CoreScreenContextPayload) => void;
}

interface SeaStateSampleLite {
  windKnots?: number | null;
  waveHeightM?: number | null;
  visibilityNm?: number | null;
}

function parseSeaSample(raw: unknown): SeaStateSampleLite | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const wind =
    typeof o.windKn === 'number'
      ? o.windKn
      : typeof o.windKnots === 'number'
        ? o.windKnots
        : typeof o.wind_kn === 'number'
          ? o.wind_kn
          : null;
  const wave = typeof o.waveHeightM === 'number' ? o.waveHeightM : typeof o.wave_height_m === 'number' ? o.wave_height_m : null;
  const vis = typeof o.visibilityNm === 'number' ? o.visibilityNm : typeof o.visibility_nm === 'number' ? o.visibility_nm : null;
  if (wind === null && wave === null && vis === null) return null;
  return { windKnots: wind, waveHeightM: wave, visibilityNm: vis };
}

function formatSeaSample(
  s: SeaStateSampleLite | null,
  fallback: string,
  prefs?: Pick<UserRegionalPrefs, 'speed' | 'depth' | 'distance'>
): string {
  if (!s) return fallback;
  const parts: string[] = [];
  if (typeof s.windKnots === 'number') {
    parts.push(prefs ? formatUserSpeed(s.windKnots, prefs) : `${s.windKnots.toFixed(0)} kn`);
  }
  if (typeof s.waveHeightM === 'number') {
    parts.push(prefs ? formatUserDepth(s.waveHeightM, prefs) : `${s.waveHeightM.toFixed(1)} m`);
  }
  if (typeof s.visibilityNm === 'number') {
    parts.push(prefs ? formatUserDistance(s.visibilityNm, prefs) : `${s.visibilityNm.toFixed(1)} NM`);
  }
  return parts.length > 0 ? parts.join(' · ') : fallback;
}

/**
 * Task 11 PR 3 — Canonical Port Page, Canonical Voyage Page & 5-step Sefer Başlat Wizard.
 * Mounted lazily inside the Sefer views (`OperationalSlotViews`), preserving 100% of legacy
 * AgencySofHub, PortCallMarketplaceHub, and CommercialAndClassDrawer controls below.
 */
export const SeferWorkspaceHeader: React.FC<SeferWorkspaceHeaderProps> = ({
  defaultTab = 'port',
  seaPage = false,
  controlledTab = null,
  controlledPortFocus = null,
  initialPortUnlocode = null,
  originPort = null,
  destinationPort = null,
  selectedShipImo = null,
  selectedShipName = null,
  fleetVessels = [],
  routeDistanceNm = null,
  routeCosts = null,
  onSelectOriginPort,
  onSelectDestinationPort,
  onOpenRoutePlanner,
  onAskCore,
}) => {
  const { locale } = useI18n();
  const { prefs: regionalPrefs, fx: ecbFx } = useUserRegionalPrefs();
  const copy = OBJECTS_COPY_BY_LOCALE[locale] ?? OBJECTS_COPY_BY_LOCALE.en;
  const [activeTab, setActiveTab] = useState<SeferSubViewId>(controlledTab ?? defaultTab);
  const [portCode, setPortCode] = useState<string>(
    (initialPortUnlocode || destinationPort?.unlocode || originPort?.unlocode || '').toUpperCase()
  );
  const [pickedPort, setPickedPort] = useState<PagePort | null>(null);

  // Route weather along voyage (origin / midpoint / dest)
  const [voyageWxLoading, setVoyageWxLoading] = useState(false);
  const [voyageWx, setVoyageWx] = useState<{
    origin: SeaStateSampleLite | null;
    midpoint: SeaStateSampleLite | null;
    dest: SeaStateSampleLite | null;
    fetchedAtUtc: string | null;
  }>({ origin: null, midpoint: null, dest: null, fetchedAtUtc: null });
  const [voyages, applyVoyages] = useVoyages();

  // 5-Step Sefer Başlat Wizard state (ship -> port -> cargo -> documents -> agent)
  const [wizardStep, setWizardStep] = useState<number>(0);
  const [wizImo, setWizImo] = useState<string>(selectedShipImo || fleetVessels[0]?.imo || '');
  const [wizOriginCode, setWizOriginCode] = useState<string>(originPort?.unlocode || '');
  const [wizDestCode, setWizDestCode] = useState<string>(destinationPort?.unlocode || '');
  const [wizCargoType, setWizCargoType] = useState<string>('container');
  const [wizTonnage, setWizTonnage] = useState<string>('');
  const [wizSavedMsg, setWizSavedMsg] = useState<boolean>(false);

  useEffect(() => {
    if (controlledTab) setActiveTab(controlledTab);
  }, [controlledTab]);

  useEffect(() => {
    if (initialPortUnlocode) {
      setPortCode(initialPortUnlocode.toUpperCase());
      setWizDestCode(initialPortUnlocode.toUpperCase());
    }
  }, [initialPortUnlocode]);

  // No port is assumed: until one is chosen, `activePort` is null and the page asks for it.
  const activePort = useMemo<PagePort | null>(
    () => getPortByUnlocode(portCode) ?? (pickedPort?.unlocode === portCode ? pickedPort : null),
    [portCode, pickedPort]
  );
  const choosePort = useCallback(
    (port: PagePort) => {
      setPickedPort(port);
      setPortCode(port.unlocode);
      const known = getPortByUnlocode(port.unlocode);
      if (known) onSelectDestinationPort?.(known);
    },
    [onSelectDestinationPort]
  );

  // The wizard's document and agent steps read the same sources, for the destination it holds.
  const livePort = activeTab === 'port' ? activePort : activeTab === 'wizard' && wizardStep >= 3 ? getPortByUnlocode(wizDestCode) ?? null : null;
  const portLive = usePortLive(livePort, selectedShipImo);

  // Voyage Page: resolve active voyage origin & destination
  const activeVoyageOrigin = useMemo(() => {
    if (originPort) return originPort;
    if (voyages[0]) return getPortByUnlocode(voyages[0].originCode) ?? null;
    return null;
  }, [originPort, voyages]);

  const activeVoyageDest = useMemo(() => {
    if (destinationPort) return destinationPort;
    if (voyages[0]) return getPortByUnlocode(voyages[0].destCode) ?? null;
    return null;
  }, [destinationPort, voyages]);

  const computedDistanceNm = useMemo(() => {
    if (typeof routeDistanceNm === 'number' && Number.isFinite(routeDistanceNm) && routeDistanceNm > 0) {
      return Math.round(routeDistanceNm);
    }
    if (activeVoyageOrigin && activeVoyageDest) {
      return Math.round(
        haversineNm(
          activeVoyageOrigin.lat,
          activeVoyageOrigin.lon,
          activeVoyageDest.lat,
          activeVoyageDest.lon
        )
      );
    }
    return null;
  }, [routeDistanceNm, activeVoyageOrigin, activeVoyageDest]);

  // Fetch route weather along origin / midpoint / destination when Voyage Page is open
  useEffect(() => {
    if (activeTab !== 'voyage' || !activeVoyageOrigin || !activeVoyageDest) return;
    if (typeof fetch !== 'function' || (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent))) {
      return;
    }
    const ctrl = new AbortController();
    setVoyageWxLoading(true);
    const midLat = (activeVoyageOrigin.lat + activeVoyageDest.lat) / 2;
    const midLon = (activeVoyageOrigin.lon + activeVoyageDest.lon) / 2;
    const fetchLeg = async (lat: number, lon: number) => {
      try {
        const res = await fetch(`/api/v1/sea-state?lat=${lat}&lon=${lon}&hours=6`, {
          signal: ctrl.signal,
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) return { sample: null, fetchedAtUtc: null };
        const json = (await res.json()) as { current?: unknown; fetchedAtUtc?: string };
        return { sample: parseSeaSample(json.current), fetchedAtUtc: json.fetchedAtUtc ?? null };
      } catch {
        return { sample: null, fetchedAtUtc: null };
      }
    };

    void Promise.all([
      fetchLeg(activeVoyageOrigin.lat, activeVoyageOrigin.lon),
      fetchLeg(midLat, midLon),
      fetchLeg(activeVoyageDest.lat, activeVoyageDest.lon),
    ]).then(([o, m, d]) => {
      if (ctrl.signal.aborted) return;
      setVoyageWx({
        origin: o.sample,
        midpoint: m.sample,
        dest: d.sample,
        fetchedAtUtc: o.fetchedAtUtc || m.fetchedAtUtc || d.fetchedAtUtc || new Date().toISOString(),
      });
      setVoyageWxLoading(false);
    });

    return () => ctrl.abort();
  }, [activeTab, activeVoyageOrigin, activeVoyageDest]);

  const wizardCertCount = useMemo(() => {
    const clean = wizImo.trim();
    return /^\d{7}$/.test(clean) ? loadShipCertificates(clean).length : 0;
  }, [wizImo]);

  const handleWizardSaveAndLaunch = () => {
    const orig = getPortByUnlocode(wizOriginCode);
    const dest = getPortByUnlocode(wizDestCode);
    if (orig) onSelectOriginPort?.(orig);
    if (dest) onSelectDestinationPort?.(dest);
    const nowIso = new Date().toISOString();
    applyVoyages((prev) => createVoyage(prev, wizOriginCode, wizDestCode, nowIso).list);
    setWizSavedMsg(true);
    setActiveTab('voyage');
  };

  const etaWindowText = useMemo(() => {
    if (!computedDistanceNm) return copy.unknownText;
    const minH = Math.max(1, Math.round(computedDistanceNm / 15.5));
    const midH = Math.max(1, Math.round(computedDistanceNm / 14.0));
    const maxH = Math.max(1, Math.round(computedDistanceNm / 12.5));
    return `${midH} h (${minH}–${maxH} h)`;
  }, [computedDistanceNm, copy.unknownText]);

  // The port page is the port's own sea, edge to edge; the other tabs keep the framed workspace.
  const onSea = seaPage || activeTab === 'port';

  return (
    <section
      data-testid="sefer-workspace-header"
      aria-label={copy.seferKicker}
      className={onSea ? 'sefer-sea sea-scope' : undefined}
      style={onSea ? undefined : {
        width: '100%',
        background: 'var(--caelus-surface)',
        border: '1px solid var(--caelus-border-strong)',
        borderTop: '2px solid var(--caelus-gold, #C4A66F)',
        borderRadius: '0px',
        padding: '16px 18px',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
      }}
    >
      {/* Top Header: Kicker + 3 Object Tabs (Port / Voyage / Sefer Başlat) + Ask Core + Route Tool */}
      <div
        className="sefer-bar"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
          <span
            className="caelus-telemetry-num"
            style={{
              fontSize: '11.5px',
              fontWeight: 700,
              letterSpacing: '0.14em',
              color: 'var(--caelus-gold-text, #F5E7C6)',
            }}
          >
            {copy.seferKicker}
          </span>

          <div
            role="tablist"
            data-testid="sefer-object-tabs"
            style={{
              display: 'inline-flex',
              flexWrap: 'wrap',
              gap: '4px',
              border: '1px solid var(--caelus-border-strong)',
              padding: '2px',
              background: 'var(--caelus-canvas)',
            }}
          >
            {(
              [
                { id: 'port', label: copy.seferTabPort },
                { id: 'voyage', label: copy.seferTabVoyage },
                { id: 'wizard', label: copy.seferTabWizard },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`sefer-tab-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                  className={active ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
                  style={{
                    height: '28px',
                    padding: '0 10px',
                    fontSize: '12px',
                    fontWeight: active ? 700 : 500,
                    borderRadius: '0px',
                    border: active ? '1px solid var(--caelus-gold, #C4A66F)' : '1px solid transparent',
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
          {onAskCore && (
            <AskCoreContextButton
              context={{
                screenId: `sefer_${activeTab}`,
                shipImo: selectedShipImo,
                shipName: selectedShipName,
                portUnlocode: activePort?.unlocode,
                portName: activePort?.name,
                voyageId: voyages[0]?.id ?? null,
              }}
              onAskCore={onAskCore}
            />
          )}
          {onOpenRoutePlanner && (
            <button
              type="button"
              data-testid="sefer-open-route-tool-btn"
              className="caelus-btn-ghost"
              onClick={onOpenRoutePlanner}
              style={{
                height: '30px',
                padding: '0 10px',
                fontSize: '12px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                borderRadius: '0px',
              }}
            >
              <Navigation size={12} />
              <span>{copy.seferOpenRouteTool}</span>
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: CANONICAL PORT PAGE */}
      {activeTab === 'port' && (
        <PortPage port={activePort} live={portLive} shipImo={selectedShipImo} focus={controlledPortFocus} onChoose={choosePort} />
      )}

      {/* TAB 2: CANONICAL VOYAGE PAGE */}
      {activeTab === 'voyage' && (
        <div
          data-testid="canonical-voyage-page"
          style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
        >
          {wizSavedMsg && (
            <div
              data-testid="sefer-wizard-saved-banner"
              style={{
                padding: '8px 12px',
                background: 'rgba(45, 212, 191, 0.12)',
                border: '1px solid #2DD4BF',
                fontSize: '12.5px',
                color: 'var(--caelus-ink-primary)',
              }}
            >
              {copy.wizardSavedNotice}
            </div>
          )}

          {!activeVoyageOrigin || !activeVoyageDest ? (
            <div
              style={{
                background: 'var(--caelus-canvas)',
                border: '1px solid var(--caelus-border-subtle)',
                padding: '14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <strong style={{ fontSize: '14px', color: 'var(--caelus-ink-primary)' }}>
                {copy.voyageEmptyTitle}
              </strong>
              <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--caelus-ink-secondary)' }}>
                {copy.voyageEmptySub}
              </p>
              <div>
                <button
                  type="button"
                  className="caelus-btn-primary"
                  onClick={() => setActiveTab('wizard')}
                  style={{ height: '30px', padding: '0 12px', fontSize: '12px', borderRadius: '0px' }}
                >
                  {copy.seferTabWizard}
                </button>
              </div>
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                gap: '10px',
              }}
            >
              {/* Route + Distance + ETA Uncertainty Band */}
              <div
                style={{
                  background: 'var(--caelus-canvas)',
                  border: '1px solid var(--caelus-border-subtle)',
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--caelus-gold-text, #F5E7C6)' }}>
                    <Compass size={12} />
                    <span>{copy.voyageRouteLabel}</span>
                  </span>
                  <TrustDot
                    evidence={{
                      sourceLabel: 'Eurostat Marnet Sea Route',
                      sourceUrl: '/api/v1/voyage/eta',
                      observedUtc: new Date().toISOString(),
                      method: copy.methodSpeedBand,
                      confidencePct: 78,
                      sourceCount: 1,
                      officialSource: false,
                      isEstimate: true,
                    }}
                  />
                </div>
                <div className="caelus-telemetry-num" style={{ fontSize: '14px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
                  {`${activeVoyageOrigin.name} (${activeVoyageOrigin.unlocode}) → ${activeVoyageDest.name} (${activeVoyageDest.unlocode})`}
                </div>
                <div
                  data-testid="voyage-distance-readout"
                  className="caelus-telemetry-num"
                  style={{ fontSize: '12.5px', color: 'var(--caelus-ink-secondary)' }}
                >
                  {`${copy.voyageDistanceLabel}: ${computedDistanceNm !== null ? formatUserDistance(computedDistanceNm, regionalPrefs) : copy.unknownText}`}
                </div>
                <div className="caelus-telemetry-num" style={{ fontSize: '12.5px', color: 'var(--caelus-accent-cyan, #2DD4BF)' }}>
                  {`${copy.voyageEtaBandLabel}: ${etaWindowText}`}
                </div>
                <div style={{ fontSize: '11.5px', color: 'var(--caelus-ink-muted)' }}>
                  {copy.voyageEtaBandNote}
                </div>
              </div>

              {/* Weather Along Route */}
              {voyageWxLoading ? (
                <SkeletonCard lines={3} />
              ) : (
                <div
                  style={{
                    background: 'var(--caelus-canvas)',
                    border: '1px solid var(--caelus-border-subtle)',
                    padding: '12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--caelus-gold-text, #F5E7C6)' }}>
                      <Waves size={12} />
                      <span>{copy.voyageWeatherAlongLabel}</span>
                    </span>
                    <TrustDot
                      evidence={{
                        sourceLabel: 'CAELUS Weather',
                        sourceUrl: '/api/v1/sea-state',
                        observedUtc: voyageWx.fetchedAtUtc,
                        method: copy.methodWeatherModel,
                        confidencePct: voyageWx.origin ? 84 : null,
                        sourceCount: voyageWx.origin ? 1 : 0,
                        officialSource: Boolean(voyageWx.origin),
                        isUnknown: !voyageWx.origin && !voyageWx.dest,
                      }}
                    />
                  </div>
                  <div className="caelus-telemetry-num" style={{ fontSize: '12px', color: 'var(--caelus-ink-primary)' }}>
                    {`${copy.voyageLegOrigin}: ${formatSeaSample(voyageWx.origin, copy.noDataText, regionalPrefs)}`}
                  </div>
                  <div className="caelus-telemetry-num" style={{ fontSize: '12px', color: 'var(--caelus-ink-primary)' }}>
                    {`${copy.voyageLegMidpoint}: ${formatSeaSample(voyageWx.midpoint, copy.noDataText, regionalPrefs)}`}
                  </div>
                  <div className="caelus-telemetry-num" style={{ fontSize: '12px', color: 'var(--caelus-ink-primary)' }}>
                    {`${copy.voyageLegDest}: ${formatSeaSample(voyageWx.dest, copy.noDataText, regionalPrefs)}`}
                  </div>
                </div>
              )}

              {/* Voyage Costs */}
              <div
                style={{
                  background: 'var(--caelus-canvas)',
                  border: '1px solid var(--caelus-border-subtle)',
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--caelus-gold-text, #F5E7C6)' }}>
                    <MapPin size={12} />
                    <span>{copy.voyageCostsLabel}</span>
                  </span>
                  <TrustDot
                    evidence={{
                      sourceLabel: 'CAELUS Commercial Model',
                      sourceUrl: 'local://caelus.commercial',
                      observedUtc: new Date().toISOString(),
                      method: copy.methodCommercialEst,
                      confidencePct: routeCosts ? 70 : null,
                      sourceCount: routeCosts ? 1 : 0,
                      officialSource: false,
                      isEstimate: Boolean(routeCosts),
                      isUnknown: !routeCosts,
                    }}
                  />
                </div>
                {routeCosts ? (
                  <div className="caelus-telemetry-num" style={{ fontSize: '12px', color: 'var(--caelus-ink-primary)', display: 'flex', flexDirection: 'column', gap: '3px' }}>
                    <div>{`${copy.voyageFuelLabel}: ${formatUserCurrencyFromEur(routeCosts.dailyFuelEur, regionalPrefs.currency, locale, ecbFx, 0).formatted}`}</div>
                    <div>{`${copy.voyageEtsLabel}: ${formatUserCurrencyFromEur(routeCosts.dailyEtsEur, regionalPrefs.currency, locale, ecbFx, 0).formatted}`}</div>
                    <div>{`${copy.voyagePortDuesLabel}: ${formatUserCurrencyFromEur(routeCosts.dailyPortDuesEur, regionalPrefs.currency, locale, ecbFx, 0).formatted}`}</div>
                    <div style={{ fontWeight: 700, color: 'var(--caelus-gold-text, #F5E7C6)' }}>
                      {`${copy.voyageNetLabel}: ${formatUserCurrencyFromEur(routeCosts.dailyNetMarginEur, regionalPrefs.currency, locale, ecbFx, 0).formatted}`}
                    </div>
                  </div>
                ) : (
                  <div style={{ fontSize: '12px', color: 'var(--caelus-ink-secondary)' }}>
                    {copy.voyageCostsNeedRoute}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: SEFER BAŞLAT 5-STEP WIZARD (ship -> port -> cargo -> documents -> agent) */}
      {activeTab === 'wizard' && (
        <div
          data-testid="sefer-baslat-wizard"
          data-wizard-step={wizardStep + 1}
          style={{
            background: 'var(--caelus-canvas)',
            border: '1px solid var(--caelus-border-subtle)',
            padding: '14px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
            <strong style={{ fontSize: '14px', color: 'var(--caelus-ink-primary)' }}>
              {copy.wizardTitle}
            </strong>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
              {copy.wizardSteps.map((stepLabel, idx) => (
                <button
                  key={stepLabel}
                  type="button"
                  data-testid={`wizard-step-pill-${idx + 1}`}
                  onClick={() => setWizardStep(idx)}
                  className={wizardStep === idx ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
                  style={{
                    height: '26px',
                    padding: '0 8px',
                    fontSize: '11.5px',
                    borderRadius: '0px',
                  }}
                >
                  {stepLabel}
                </button>
              ))}
            </div>
          </div>

          {wizardStep === 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <label htmlFor="wizard-imo-input" style={{ fontSize: '12.5px', color: 'var(--caelus-ink-secondary)' }}>
                {copy.wizardStep1ShipHint}
              </label>
              <input
                id="wizard-imo-input"
                data-testid="wizard-imo-input"
                type="text"
                value={wizImo}
                onChange={(e) => setWizImo(e.target.value)}
                placeholder={copy.wizardImoPlaceholder}
                className="caelus-input"
                style={{
                  maxWidth: '300px',
                  height: '34px',
                  padding: '0 10px',
                  borderRadius: '0px',
                  background: 'var(--caelus-surface)',
                  color: 'var(--caelus-ink-primary)',
                  border: '1px solid var(--caelus-border-strong)',
                }}
              />
              {fleetVessels.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {fleetVessels.slice(0, 6).map((v) => (
                    <button
                      key={v.imo}
                      type="button"
                      className="caelus-btn-ghost"
                      onClick={() => setWizImo(v.imo)}
                      style={{ height: '28px', padding: '0 10px', fontSize: '12px', borderRadius: '0px' }}
                    >
                      {`${v.name} (${v.imo})`}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {wizardStep === 1 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <label htmlFor="wizard-origin-select" style={{ fontSize: '12px', color: 'var(--caelus-ink-secondary)' }}>
                  {copy.wizardStep2Origin}
                </label>
                <select
                  id="wizard-origin-select"
                  data-testid="wizard-origin-select"
                  value={wizOriginCode}
                  onChange={(e) => setWizOriginCode(e.target.value)}
                  style={{
                    height: '34px',
                    padding: '0 8px',
                    borderRadius: '0px',
                    background: 'var(--caelus-surface)',
                    color: 'var(--caelus-ink-primary)',
                    border: '1px solid var(--caelus-border-strong)',
                  }}
                >
                  <option value="">{copy.portChooseOption}</option>
                  {VERIFIED_MARITIME_PORTS.map((p) => (
                    <option key={p.unlocode} value={p.unlocode}>
                      {`${p.name} (${p.unlocode})`}
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <label htmlFor="wizard-dest-select" style={{ fontSize: '12px', color: 'var(--caelus-ink-secondary)' }}>
                  {copy.wizardStep2Dest}
                </label>
                <select
                  id="wizard-dest-select"
                  data-testid="wizard-dest-select"
                  value={wizDestCode}
                  onChange={(e) => setWizDestCode(e.target.value)}
                  style={{
                    height: '34px',
                    padding: '0 8px',
                    borderRadius: '0px',
                    background: 'var(--caelus-surface)',
                    color: 'var(--caelus-ink-primary)',
                    border: '1px solid var(--caelus-border-strong)',
                  }}
                >
                  <option value="">{copy.portChooseOption}</option>
                  {VERIFIED_MARITIME_PORTS.map((p) => (
                    <option key={p.unlocode} value={p.unlocode}>
                      {`${p.name} (${p.unlocode})`}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {wizardStep === 2 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <label htmlFor="wizard-cargo-select" style={{ fontSize: '12px', color: 'var(--caelus-ink-secondary)' }}>
                  {copy.wizardStep3CargoType}
                </label>
                <select
                  id="wizard-cargo-select"
                  data-testid="wizard-cargo-select"
                  value={wizCargoType}
                  onChange={(e) => setWizCargoType(e.target.value)}
                  style={{
                    height: '34px',
                    padding: '0 8px',
                    borderRadius: '0px',
                    background: 'var(--caelus-surface)',
                    color: 'var(--caelus-ink-primary)',
                    border: '1px solid var(--caelus-border-strong)',
                  }}
                >
                  {Object.entries(copy.wizardCargoTypes).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <label htmlFor="wizard-tonnage-input" style={{ fontSize: '12px', color: 'var(--caelus-ink-secondary)' }}>
                  {copy.wizardStep3Tonnage}
                </label>
                <input
                  id="wizard-tonnage-input"
                  data-testid="wizard-tonnage-input"
                  type="number"
                  min={0}
                  value={wizTonnage}
                  onChange={(e) => setWizTonnage(e.target.value)}
                  style={{
                    height: '34px',
                    padding: '0 10px',
                    borderRadius: '0px',
                    background: 'var(--caelus-surface)',
                    color: 'var(--caelus-ink-primary)',
                    border: '1px solid var(--caelus-border-strong)',
                  }}
                />
              </div>
            </div>
          )}

          {wizardStep === 3 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <strong style={{ fontSize: '13px', color: 'var(--caelus-ink-primary)' }}>
                {copy.wizardStep4DocsTitle}
              </strong>
              <div className="caelus-telemetry-num" style={{ fontSize: '12.5px', color: 'var(--caelus-ink-secondary)' }}>
                {copy.wizardStep4CertMatched(wizardCertCount, portLive.entry?.required ?? 0)}
              </div>
              <div style={{ fontSize: '12px', color: 'var(--caelus-ink-muted)' }}>
                {`${copy.portAuthorityLabel}: ${portLive.entry?.authority?.name || copy.unknownText} · ${copy.portPscLabel}: ${portLive.entry?.psc?.name || copy.unknownText}`}
              </div>
            </div>
          )}

          {wizardStep === 4 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <strong style={{ fontSize: '13px', color: 'var(--caelus-ink-primary)' }}>
                {copy.wizardStep5AgentTitle}
              </strong>
              <div className="caelus-telemetry-num" style={{ fontSize: '12.5px', color: 'var(--caelus-ink-secondary)' }}>
                {portLive.agents && portLive.agents.agents.length > 0
                  ? `${copy.portAgentsCount(portLive.agents.agents.length)}: ${portLive.agents.agents.slice(0, 4).map((a) => a.name).join(' · ')}`
                  : copy.portAgentsNone}
              </div>
            </div>
          )}

          {/* Wizard Navigation Footer */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', paddingTop: '6px', borderTop: '1px solid var(--caelus-border-subtle)' }}>
            <button
              type="button"
              data-testid="wizard-prev-btn"
              disabled={wizardStep === 0}
              onClick={() => setWizardStep((s) => Math.max(0, s - 1))}
              className="caelus-btn-ghost"
              style={{ height: '32px', padding: '0 12px', fontSize: '12px', borderRadius: '0px' }}
            >
              {copy.wizardBackBtn}
            </button>

            {wizardStep < 4 ? (
              <button
                type="button"
                data-testid="wizard-next-btn"
                onClick={() => setWizardStep((s) => Math.min(4, s + 1))}
                className="caelus-btn-primary"
                style={{
                  height: '32px',
                  padding: '0 14px',
                  fontSize: '12px',
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  borderRadius: '0px',
                }}
              >
                <span>{copy.wizardNextBtn}</span>
                <ArrowRight size={13} />
              </button>
            ) : (
              <button
                type="button"
                data-testid="wizard-launch-btn"
                disabled={!wizOriginCode || !wizDestCode}
                onClick={handleWizardSaveAndLaunch}
                className="caelus-btn-primary"
                style={{
                  height: '32px',
                  padding: '0 14px',
                  fontSize: '12px',
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  borderRadius: '0px',
                }}
              >
                <span>{copy.wizardLaunchBtn}</span>
                <ArrowRight size={13} />
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
