import React, { useEffect, useMemo, useState } from 'react';
import {
  Anchor,
  ArrowRight,
  Compass,
  FileCheck2,
  MapPin,
  Navigation,
  ShieldAlert,
  Users,
  Waves,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { OBJECTS_COPY_BY_LOCALE } from '../../domain/objects/objectsCopy';
import { getPortByUnlocode, VERIFIED_MARITIME_PORTS, type MaritimePort } from '../../data/portsRegistry';
import { haversineNm } from '../../domain/math/geo';
import { lookupWpiPort, type WpiPortRecord } from '../../domain/ports/wpiIndex';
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
  formatUserTimestamp,
  type UserRegionalPrefs,
} from '../../domain/preferences/userRegionalPrefs';
import { useUserRegionalPrefs } from '../../domain/preferences/useUserRegionalPrefs';
import { fetchJsonWithin } from '../../data/fetchJsonWithin';
import { readBrowserFeatureFlags } from '../../domain/flags/featureFlags';
import { AGENCY_PREFILL_COPY, requestAgencyPrefill } from '../../domain/marketplace/agencyRequestPrefill';

/** How long the port page waits for each live source before showing it as unknown. */
const PORT_SOURCE_TIMEOUT_MS = 3500;

export type SeferSubViewId = 'port' | 'voyage' | 'wizard';

export interface SeferWorkspaceHeaderProps {
  readonly defaultTab?: SeferSubViewId;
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

interface PortLiveBundle {
  loading: boolean;
  fetchedAtUtc: string | null;
  reqRequired: number | null;
  reqConditional: number | null;
  authorityName: string | null;
  pscName: string | null;
  weatherNow: SeaStateSampleLite | null;
  weatherTomorrow: SeaStateSampleLite | null;
  weatherProvider: string | null;
  agentsCount: number | null;
  agentNames: string[];
  activityCalls7d: number | null;
  activityCalls30d: number | null;
  activityCovered: boolean;
  chokepointSummary: string | null;
  warningsCount: number | null;
  warningHeadlines: string[];
}

const EMPTY_PORT_BUNDLE: PortLiveBundle = {
  loading: false,
  fetchedAtUtc: null,
  reqRequired: null,
  reqConditional: null,
  authorityName: null,
  pscName: null,
  weatherNow: null,
  weatherTomorrow: null,
  weatherProvider: null,
  agentsCount: null,
  agentNames: [],
  activityCalls7d: null,
  activityCalls30d: null,
  activityCovered: false,
  chokepointSummary: null,
  warningsCount: null,
  warningHeadlines: [],
};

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
  // Prompt 27 (Part A.10): one-click agency request from the port page (behind `agency_one_click`).
  const agencyOneClickOn = useMemo(() => readBrowserFeatureFlags().agency_one_click, []);
  const agencyCopy = AGENCY_PREFILL_COPY[locale] ?? AGENCY_PREFILL_COPY.en;
  const [activeTab, setActiveTab] = useState<SeferSubViewId>(controlledTab ?? defaultTab);
  const [portCode, setPortCode] = useState<string>(
    (initialPortUnlocode || destinationPort?.unlocode || originPort?.unlocode || '').toUpperCase()
  );
  const [portBundle, setPortBundle] = useState<PortLiveBundle>(EMPTY_PORT_BUNDLE);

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
  const activePort: MaritimePort | null = useMemo(() => getPortByUnlocode(portCode) ?? null, [portCode]);

  const portSelectorOptions: readonly MaritimePort[] = useMemo(() => {
    if (!activePort || VERIFIED_MARITIME_PORTS.some((p) => p.unlocode === activePort.unlocode)) {
      return VERIFIED_MARITIME_PORTS;
    }
    return [activePort, ...VERIFIED_MARITIME_PORTS];
  }, [activePort]);

  const [wpiPort, setWpiPort] = useState<WpiPortRecord | null>(null);
  useEffect(() => {
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
      setWpiPort(null);
      return;
    }
    setWpiPort(null);
    if (!activePort) return;
    let alive = true;
    void lookupWpiPort(activePort.unlocode)
      .then((res) => {
        if (alive) setWpiPort(res?.record ?? null);
      })
      .catch(() => {
        if (alive) setWpiPort(null);
      });
    return () => {
      alive = false;
    };
  }, [activePort]);

  // Fetch same-origin live port feeds for Canonical Port Page (0 external browser requests)
  useEffect(() => {
    if (activeTab !== 'port' && !(activeTab === 'wizard' && wizardStep >= 3)) return;
    if (typeof fetch !== 'function' || (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent))) {
      return;
    }
    const ctrl = new AbortController();
    const targetPort = activeTab === 'wizard'
      ? getPortByUnlocode(wizDestCode) ?? null
      : activePort;
    if (!targetPort) {
      setPortBundle(EMPTY_PORT_BUNDLE);
      return;
    }

    setPortBundle((prev) => ({ ...prev, loading: true }));

    // Without a ship the server answers for the port alone; document counts then stay unknown.
    const imoParam = selectedShipImo && /^\d{7}$/.test(selectedShipImo) ? `imo=${selectedShipImo}&` : '';
    // One slow live source must not hold the whole port page: each gets PORT_SOURCE_TIMEOUT_MS and
    // then shows as unknown, instead of every card waiting for the slowest one.
    const safeJson = (url: string) => fetchJsonWithin(url, PORT_SOURCE_TIMEOUT_MS, ctrl.signal);

    void Promise.all([
      safeJson(`/api/v1/port-entry/requirements?${imoParam}unlocode=${encodeURIComponent(targetPort.unlocode)}`),
      safeJson(`/api/v1/sea-state?lat=${targetPort.lat}&lon=${targetPort.lon}&hours=36`),
      safeJson(`/api/v1/entities?unlocode=${encodeURIComponent(targetPort.unlocode)}&portName=${encodeURIComponent(targetPort.name)}`),
      safeJson(`/api/v1/ports/activity?unlocode=${encodeURIComponent(targetPort.unlocode)}`),
      safeJson(`/api/v1/traffic/chokepoints`),
      safeJson(`/api/v1/navwarnings?lat=${targetPort.lat}&lon=${targetPort.lon}&radiusNm=250`),
    ]).then(([reqData, seaData, entData, actData, chokeData, warnData]) => {
      if (ctrl.signal.aborted) return;

      const summary = reqData?.summary as { required?: number; conditional?: number } | undefined;
      const portObj = reqData?.port as {
        authority?: { name?: string } | null;
        pscRegime?: { name?: string } | null;
      } | undefined;

      const hourly = Array.isArray(seaData?.hourly) ? seaData.hourly : [];
      const tomorrowSample = hourly.length > 24 ? parseSeaSample(hourly[24]) : hourly.length > 0 ? parseSeaSample(hourly[hourly.length - 1]) : null;

      const entItems = Array.isArray(entData?.items) ? (entData.items as Array<{ name?: string }>) : [];
      const actObj = actData?.activity as { avg7dCalls?: number; avg30dCalls?: number; calls_7d_avg?: number; calls_30d_avg?: number } | null | undefined;
      const chokeList = Array.isArray(chokeData?.chokepoints)
        ? (chokeData.chokepoints as Array<{ name?: string; name_en?: string; queue_total?: number }>)
        : [];
      const firstChoke = chokeList[0];
      const warnItems = Array.isArray(warnData?.warnings)
        ? (warnData.warnings as Array<{ title?: string; number?: string }>)
        : [];

      setPortBundle({
        loading: false,
        fetchedAtUtc:
          (typeof seaData?.fetchedAtUtc === 'string' && seaData.fetchedAtUtc) ||
          (typeof reqData?.fetchedAtUtc === 'string' && reqData.fetchedAtUtc) ||
          new Date().toISOString(),
        reqRequired: typeof summary?.required === 'number' ? summary.required : null,
        reqConditional: typeof summary?.conditional === 'number' ? summary.conditional : null,
        authorityName: portObj?.authority?.name ?? null,
        pscName: portObj?.pscRegime?.name ?? null,
        weatherNow: parseSeaSample(seaData?.current),
        weatherTomorrow: tomorrowSample,
        weatherProvider: typeof seaData?.provider === 'string' ? seaData.provider : 'CAELUS Weather',
        agentsCount: entData ? entItems.length : null,
        agentNames: entItems.map((e) => e.name || '').filter(Boolean).slice(0, 4),
        activityCalls7d:
          typeof actObj?.avg7dCalls === 'number'
            ? actObj.avg7dCalls
            : typeof actObj?.calls_7d_avg === 'number'
              ? actObj.calls_7d_avg
              : null,
        activityCalls30d:
          typeof actObj?.avg30dCalls === 'number'
            ? actObj.avg30dCalls
            : typeof actObj?.calls_30d_avg === 'number'
              ? actObj.calls_30d_avg
              : null,
        activityCovered: Boolean(actData?.covered),
        chokepointSummary: firstChoke
          ? `${firstChoke.name_en || firstChoke.name || 'Strait'}${typeof firstChoke.queue_total === 'number' ? ` · ${firstChoke.queue_total}` : ''}`
          : null,
        warningsCount: typeof warnData?.count === 'number' ? warnData.count : warnData ? warnItems.length : null,
        warningHeadlines: warnItems.map((w) => w.title || w.number || '').filter(Boolean).slice(0, 3),
      });
    });

    return () => ctrl.abort();
  }, [activeTab, activePort, wizDestCode, wizardStep, selectedShipImo]);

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

  const tideDisplay =
    wpiPort?.tideRangeM != null ? formatUserDepth(wpiPort.tideRangeM, regionalPrefs) : copy.unknownText;

  return (
    <section
      data-testid="sefer-workspace-header"
      aria-label={copy.seferKicker}
      style={{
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
        <div
          data-testid="canonical-port-page"
          data-port-unlocode={activePort?.unlocode ?? ''}
          data-focus-section={controlledPortFocus || 'overview'}
          style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
            <label
              htmlFor="canonical-port-selector"
              style={{ fontSize: '12px', fontWeight: 700, color: 'var(--caelus-ink-secondary)' }}
            >
              {copy.portSelectLabel}
            </label>
            <select
              id="canonical-port-selector"
              data-testid="canonical-port-selector"
              value={activePort?.unlocode ?? ''}
              onChange={(e) => {
                const nextCode = e.target.value;
                setPortCode(nextCode);
                const found = getPortByUnlocode(nextCode);
                if (found) onSelectDestinationPort?.(found);
              }}
              className="caelus-input"
              style={{
                height: '32px',
                padding: '0 10px',
                fontSize: '12.5px',
                borderRadius: '0px',
                background: 'var(--caelus-canvas)',
                color: 'var(--caelus-ink-primary)',
                border: '1px solid var(--caelus-border-strong)',
              }}
            >
              {!activePort && <option value="">{copy.portChooseOption}</option>}
              {portSelectorOptions.map((p) => (
                <option key={p.unlocode} value={p.unlocode}>
                  {`${p.name} (${p.unlocode})`}
                </option>
              ))}
            </select>
            <span className="caelus-telemetry-num" style={{ fontSize: '12px', color: 'var(--caelus-ink-muted)' }}>
              {activePort
                ? `${activePort.lat.toFixed(3)}°, ${activePort.lon.toFixed(3)}° · ${activePort.country}`
                : copy.portChooseHint}
            </span>
          </div>

          {!activePort ? null : portBundle.loading ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '10px' }}>
              <SkeletonCard lines={3} />
              <SkeletonCard lines={3} />
              <SkeletonCard lines={3} />
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
                gap: '10px',
              }}
            >
              {/* 1. Entry Requirements & Authorities */}
              <div
                data-testid="port-entry-req-card"
                style={{
                  background: 'var(--caelus-canvas)',
                  border: '1px solid var(--caelus-border-subtle)',
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--caelus-gold-text, #F5E7C6)' }}>
                    <FileCheck2 size={12} />
                    <span>{copy.portReqTitle}</span>
                  </span>
                  <TrustDot
                    evidence={{
                      sourceLabel: 'IMO / Port-Entry Rules',
                      sourceUrl: '/api/v1/port-entry/requirements',
                      observedUtc: portBundle.fetchedAtUtc,
                      method: copy.methodOfficialPort,
                      confidencePct: portBundle.reqRequired !== null ? 92 : null,
                      sourceCount: portBundle.reqRequired !== null ? 1 : 0,
                      officialSource: portBundle.reqRequired !== null,
                      isUnknown: portBundle.reqRequired === null,
                    }}
                  />
                </div>
                <div className="caelus-telemetry-num" style={{ fontSize: '13px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
                  {portBundle.reqRequired !== null
                    ? copy.portReqSummary(portBundle.reqRequired, portBundle.reqConditional ?? 0)
                    : copy.noDataText}
                </div>
                <div style={{ fontSize: '12px', color: 'var(--caelus-ink-secondary)' }}>
                  {`${copy.portAuthorityLabel}: ${portBundle.authorityName || copy.unknownText}`}
                </div>
                <div style={{ fontSize: '12px', color: 'var(--caelus-ink-muted)' }}>
                  {`${copy.portPscLabel}: ${portBundle.pscName || copy.unknownText}`}
                </div>
              </div>

              {/* 2. Weather & Tide (Now + Tomorrow +24h) */}
              <div
                data-testid="port-weather-tomorrow-card"
                style={{
                  background: 'var(--caelus-canvas)',
                  border:
                    controlledPortFocus === 'weather_tomorrow' || controlledPortFocus === 'weather_now'
                      ? '1px solid var(--caelus-gold, #C4A66F)'
                      : '1px solid var(--caelus-border-subtle)',
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--caelus-gold-text, #F5E7C6)' }}>
                    <Waves size={12} />
                    <span>{copy.portWeatherTitle}</span>
                  </span>
                  <TrustDot
                    evidence={{
                      sourceLabel: portBundle.weatherProvider || 'CAELUS Weather',
                      sourceUrl: '/api/v1/sea-state',
                      observedUtc: portBundle.fetchedAtUtc,
                      method: copy.methodWeatherModel,
                      confidencePct: portBundle.weatherNow ? 85 : null,
                      sourceCount: portBundle.weatherNow ? 1 : 0,
                      officialSource: Boolean(portBundle.weatherNow),
                      isUnknown: !portBundle.weatherNow,
                    }}
                  />
                </div>
                <div className="caelus-telemetry-num" style={{ fontSize: '12.5px', color: 'var(--caelus-ink-primary)' }}>
                  {`${copy.portWeatherNowLabel}: ${formatSeaSample(portBundle.weatherNow, copy.noDataText, regionalPrefs)}`}
                </div>
                <div className="caelus-telemetry-num" style={{ fontSize: '12.5px', color: 'var(--caelus-accent-cyan, #2DD4BF)' }}>
                  {`${copy.portWeatherTomorrowLabel}: ${formatSeaSample(portBundle.weatherTomorrow, copy.noDataText, regionalPrefs)}`}
                </div>
                <div className="caelus-telemetry-num" style={{ fontSize: '12px', color: 'var(--caelus-ink-muted)' }}>
                  {`${copy.portTideLabel}: ${tideDisplay}`}
                </div>
                {portBundle.fetchedAtUtc && (
                  <div
                    data-testid="sefer-last-observed-tz"
                    className="caelus-telemetry-num"
                    style={{ fontSize: '11px', color: 'var(--caelus-ink-muted)' }}
                  >
                    {formatUserTimestamp(portBundle.fetchedAtUtc, locale, regionalPrefs.timeZoneMode, {
                      lat: activePort.lat,
                      lon: activePort.lon,
                    })}
                  </div>
                )}
              </div>

              {/* 3. Verified Agents */}
              <div
                data-testid="port-agents-card"
                style={{
                  background: 'var(--caelus-canvas)',
                  border: '1px solid var(--caelus-border-subtle)',
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--caelus-gold-text, #F5E7C6)' }}>
                    <Users size={12} />
                    <span>{copy.portAgentsTitle}</span>
                  </span>
                  <TrustDot
                    evidence={{
                      sourceLabel: 'CAELUS Entity Registry',
                      sourceUrl: '/api/v1/entities',
                      observedUtc: portBundle.fetchedAtUtc,
                      method: copy.methodOfficialPort,
                      confidencePct: portBundle.agentsCount !== null ? 80 : null,
                      sourceCount: portBundle.agentsCount !== null ? 1 : 0,
                      officialSource: false,
                      isUnknown: portBundle.agentsCount === null,
                    }}
                  />
                </div>
                <div className="caelus-telemetry-num" style={{ fontSize: '13px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
                  {portBundle.agentsCount && portBundle.agentsCount > 0
                    ? copy.portAgentsCount(portBundle.agentsCount)
                    : copy.portAgentsNone}
                </div>
                {portBundle.agentNames.length > 0 && (
                  <div style={{ fontSize: '12px', color: 'var(--caelus-ink-secondary)' }}>
                    {portBundle.agentNames.join(' · ')}
                  </div>
                )}
                {agencyOneClickOn && (
                  <button
                    type="button"
                    data-testid="port-agency-request-btn"
                    className="caelus-btn-ghost"
                    aria-label={agencyCopy.buttonAria}
                    title={agencyCopy.buttonAria}
                    onClick={() => requestAgencyPrefill({ unlocode: activePort.unlocode, shipImo: selectedShipImo })}
                    style={{ alignSelf: 'flex-start', height: '28px', padding: '0 10px', fontSize: '12px', borderRadius: '0px' }}
                  >
                    {agencyCopy.buttonLabel}
                  </button>
                )}
              </div>

              {/* 4. Port Activity & Chokepoints */}
              <div
                data-testid="port-activity-card"
                style={{
                  background: 'var(--caelus-canvas)',
                  border: '1px solid var(--caelus-border-subtle)',
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--caelus-gold-text, #F5E7C6)' }}>
                    <Anchor size={12} />
                    <span>{copy.portActivityTitle}</span>
                  </span>
                  <TrustDot
                    evidence={{
                      sourceLabel: 'IMF PortWatch / Chokepoints',
                      sourceUrl: '/api/v1/ports/activity',
                      observedUtc: portBundle.fetchedAtUtc,
                      method: copy.methodPortWatch,
                      confidencePct: portBundle.activityCovered ? 78 : null,
                      sourceCount: portBundle.activityCovered ? 1 : 0,
                      officialSource: portBundle.activityCovered,
                      isEstimate: portBundle.activityCovered,
                      isUnknown: !portBundle.activityCovered,
                    }}
                  />
                </div>
                <div className="caelus-telemetry-num" style={{ fontSize: '12.5px', color: 'var(--caelus-ink-primary)' }}>
                  {portBundle.activityCovered && portBundle.activityCalls7d !== null
                    ? `7d: ${portBundle.activityCalls7d.toFixed(1)} · 30d: ${(portBundle.activityCalls30d ?? 0).toFixed(1)}`
                    : copy.portActivityNotCovered}
                </div>
                <div style={{ fontSize: '12px', color: 'var(--caelus-ink-muted)' }}>
                  {`${copy.portChokepointLabel}: ${portBundle.chokepointSummary || copy.noDataText}`}
                </div>
              </div>

              {/* 5. Navigational Warnings */}
              <div
                data-testid="port-warnings-card"
                style={{
                  background: 'var(--caelus-canvas)',
                  border: '1px solid var(--caelus-border-subtle)',
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--caelus-gold-text, #F5E7C6)' }}>
                    <ShieldAlert size={12} />
                    <span>{copy.portWarningsTitle}</span>
                  </span>
                  <TrustDot
                    evidence={{
                      sourceLabel: 'NGA MSI NAVAREA',
                      sourceUrl: '/api/v1/navwarnings',
                      observedUtc: portBundle.fetchedAtUtc,
                      method: copy.methodNavarea,
                      confidencePct: portBundle.warningsCount !== null ? 95 : null,
                      sourceCount: portBundle.warningsCount !== null ? 1 : 0,
                      officialSource: portBundle.warningsCount !== null,
                      isUnknown: portBundle.warningsCount === null,
                    }}
                  />
                </div>
                <div className="caelus-telemetry-num" style={{ fontSize: '13px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
                  {portBundle.warningsCount && portBundle.warningsCount > 0
                    ? copy.portWarningsCount(portBundle.warningsCount)
                    : copy.portWarningsNone}
                </div>
                {portBundle.warningHeadlines.length > 0 && (
                  <div style={{ fontSize: '12px', color: 'var(--caelus-ink-secondary)' }}>
                    {portBundle.warningHeadlines.join(' · ')}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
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
                {copy.wizardStep4CertMatched(wizardCertCount, portBundle.reqRequired ?? 0)}
              </div>
              <div style={{ fontSize: '12px', color: 'var(--caelus-ink-muted)' }}>
                {`${copy.portAuthorityLabel}: ${portBundle.authorityName || copy.unknownText} · ${copy.portPscLabel}: ${portBundle.pscName || copy.unknownText}`}
              </div>
            </div>
          )}

          {wizardStep === 4 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <strong style={{ fontSize: '13px', color: 'var(--caelus-ink-primary)' }}>
                {copy.wizardStep5AgentTitle}
              </strong>
              <div className="caelus-telemetry-num" style={{ fontSize: '12.5px', color: 'var(--caelus-ink-secondary)' }}>
                {portBundle.agentsCount && portBundle.agentsCount > 0
                  ? `${copy.portAgentsCount(portBundle.agentsCount)}: ${portBundle.agentNames.join(' · ')}`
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
