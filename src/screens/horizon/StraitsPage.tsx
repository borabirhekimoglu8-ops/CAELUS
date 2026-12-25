/**
 * Straits & Sea Watch on the Horizon design (`K5.04` `gecit` / `worldmonitor`).
 *
 * Preserves 100% of live AIS strait monitoring, session trend, 24 IMF PortWatch global passages,
 * and SHA-256-sealed operator vault overrides while keeping `WebGLRenderer <= 1` (zero second globe).
 */
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { CaelusNetworkPanel } from '../../components/CaelusNetworkPanel';
import { buildChokepointOverrideRecord, type ChokepointOperatorOverride } from '../../components/WorldMonitorTab';
import { useSeaDraws } from '../../components/caelus/oneScene';
import { readBrowserFeatureFlags } from '../../domain/flags/featureFlags';
import {
  formatGnssUtc,
  formatGnssWindowUtc,
  getGnssSafetyCopy,
} from '../../domain/gnss';
import type { ChokepointSummary } from '../../domain/portwatch/portwatch';
import { fetchGnssSafetyFeed, type GnssSafetyFeedState } from '../../world/data/gnssSafety';
import {
  localizeFeedModeLabel,
  localizeFeedName,
  localizeResearchCitationText,
  localizeStraitName,
  localizeStraitTreaty,
  useI18n,
} from '../../i18n';
import { useCarbonDaemonStore } from '../../modules/carbonDaemonStore';
import type { SeaPlace } from '../../sea/useSeaHere';
import {
  fetchLiveFeedsStatus,
  fetchLiveResearchCitations,
  fetchLiveStraitsSummary,
  fetchLiveTrafficVessels,
  type LiveFeedsStatusPayload,
  type LiveResearchCitation,
  type LiveStraitCorridorItem,
  type LiveStraitsPayload,
  type LiveTrafficPayload,
} from '../../services/liveMaritimeFeeds';
import {
  dateLocaleFor,
  formatAgeSeconds,
  loadStraitWatch,
  localizeStraitText,
  peekStraitWatch,
  straitDisplayName,
  straitTreatyLabel,
  type LoadResult,
  type StraitVesselRole,
  type StraitWatchPayload,
  type StraitWatchSummary,
  type StraitWatchVessel,
} from '../../services/marketIntel';
import { recordStraitTrend, type TrendPoint } from '../../services/straitTrend';
import { keepIfSame, usePolling } from '../../services/usePolling';
import { STRAIT_RISK_THRESHOLDS } from '../../theme/caelusPalette';
import { StraitsMap } from '../../views/Straits/StraitsMap';
import { straitsCopyFor } from '../../views/Straits/straitsCopy';
import '../../views/Straits/straits.css';
import { HorizonPage, PageField, PageRows, PageSection, type PageRow } from './HorizonPage';
import { STRAITS_PAGE_COPY, type StraitsPageCopy } from './straitsPageCopy';
import { useHorizonWords } from './words';

const SavedFiltersBarLazy = lazy(() =>
  import('../../components/filters/SavedFiltersBar').then((m) => ({ default: m.SavedFiltersBar }))
);

const REFRESH_MS = 30_000;
const IDB_CHOKEPOINT_OVERRIDES_KEY = 'caelus:worldmonitor_chokepoint_overrides:v1';

const ROLE_ORDER: Record<StraitVesselRole, number> = {
  transit_forward: 0,
  transit_backward: 1,
  anchored_queue: 2,
  moored_or_other: 3,
};

type Tab = 'watch' | 'chokepoints' | 'operator';
type RoleFilter = 'all' | 'transit' | 'queue';

interface ChokepointsApiPayload {
  readonly ok: boolean;
  readonly count: number;
  readonly disrupted_count: number;
  readonly estimate_label: string;
  readonly source_url: string;
  readonly fetched_at: string;
  readonly chokepoints: ChokepointSummary[];
}

function formatClock(iso: string | null, locale: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString(dateLocaleFor(locale), { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function hasIdb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function SessionTrendFigure({ points, copy }: { readonly points: readonly TrendPoint[]; readonly copy: StraitsPageCopy }) {
  if (points.length < 2) return <p>{copy.trendBuilding}</p>;
  const w = 320;
  const h = 64;
  const pad = 4;
  const t0 = points[0]!.t;
  const t1 = points[points.length - 1]!.t;
  const maxQ = Math.max(1, ...points.map((p) => p.queue));
  const maxT = Math.max(1, ...points.map((p) => p.transit));
  const x = (t: number) => pad + ((t - t0) / Math.max(1, t1 - t0)) * (w - 2 * pad);
  const y = (v: number, max: number) => h - pad - (v / max) * (h - 2 * pad);
  const path = (key: 'queue' | 'transit', max: number) =>
    points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p[key], max).toFixed(1)}`).join(' ');
  const last = points[points.length - 1]!;
  return (
    <figure style={{ margin: '0 0 16px' }} data-testid="straits-trend">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={copy.trendTitle}
        preserveAspectRatio="none"
        style={{ display: 'block', width: '100%', height: '68px', borderBottom: '1px solid var(--hp-line)' }}
      >
        <path d={path('queue', maxQ)} fill="none" stroke="var(--hp-warn)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        <path d={path('transit', maxT)} fill="none" stroke="var(--hp-live)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      <small>
        {copy.trendSummary(last.queue, maxQ, last.transit, maxT, points.length, Math.max(1, Math.round((t1 - t0) / 60000)))}
      </small>
    </figure>
  );
}

export function StraitsPage({
  place,
  onOpenWorld,
  onBack,
}: {
  readonly place: SeaPlace | null;
  readonly onOpenWorld: () => void;
  readonly onBack: () => void;
}) {
  const { locale, t } = useI18n();
  const copy = useHorizonWords('straitsPage', STRAITS_PAGE_COPY);
  const mapCopy = straitsCopyFor(locale);
  const loc = useCallback((text: string) => localizeStraitText(text, locale), [locale]);
  const seaDrawing = useSeaDraws();

  const [tab, setTab] = useState<Tab>('watch');
  const [res, setRes] = useState<LoadResult<StraitWatchPayload> | null>(() => peekStraitWatch());
  const [busy, setBusy] = useState(true);
  const [straitId, setStraitId] = useState('istanbul');
  const [selectedMmsi, setSelectedMmsi] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [query, setQuery] = useState('');
  const [mapOpen, setMapOpen] = useState(false);
  const [viewRequest, setViewRequest] = useState<{ kind: 'all' | 'anchorage' | 'strait'; n: number } | null>(null);
  const [trend, setTrend] = useState<Record<string, TrendPoint[]>>({});
  const mapSectionRef = useRef<HTMLDivElement | null>(null);
  const savedFiltersEnabled = useMemo(() => readBrowserFeatureFlags().saved_filters, []);
  const gnssSafetyEnabled = useMemo(() => readBrowserFeatureFlags().gnss_safety_warning, []);
  const [gnssFeed, setGnssFeed] = useState<GnssSafetyFeedState | null>(null);
  const gnssCopy = useMemo(() => getGnssSafetyCopy(locale), [locale]);

  useEffect(() => {
    if (!gnssSafetyEnabled) return;
    const abort = new AbortController();
    void fetchGnssSafetyFeed(abort.signal).then((next) => {
      if (!abort.signal.aborted) setGnssFeed(next);
    });
    return () => abort.abort();
  }, [gnssSafetyEnabled]);

  const refresh = useCallback(async () => {
    setBusy(true);
    const next = await loadStraitWatch();
    setRes((prev) => keepIfSame(prev, next));
    setBusy(false);
  }, []);

  usePolling(refresh, REFRESH_MS);

  const payload = res?.data ?? null;
  useEffect(() => {
    if (payload) setTrend(recordStraitTrend(payload));
  }, [payload]);

  const strait: StraitWatchSummary | null =
    payload?.straits.find((s) => s.id === straitId) ?? payload?.straits[0] ?? null;

  const straitPlace: SeaPlace | null = useMemo(() => {
    if (!strait) return place;
    const mid = strait.centerline[Math.floor(strait.centerline.length / 2)];
    if (!mid) return place;
    return {
      lat: mid[0],
      lon: mid[1],
      name: straitDisplayName(strait, locale),
    };
  }, [strait, locale, place]);

  const vessels = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (payload?.vessels ?? [])
      .filter((v) => (strait ? v.strait_id === strait.id : true))
      .filter((v) => {
        if (roleFilter === 'transit') return v.role === 'transit_forward' || v.role === 'transit_backward';
        if (roleFilter === 'queue') return v.role === 'anchored_queue';
        return true;
      })
      .filter((v) => !q || `${v.name} ${v.mmsi} ${v.destination} ${v.category}`.toLowerCase().includes(q))
      .sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || b.sog_knots - a.sog_knots || a.name.localeCompare(b.name));
  }, [payload, strait, roleFilter, query]);

  // Global 24 Chokepoints (IMF PortWatch)
  const [cpLoading, setCpLoading] = useState(false);
  const [cpFailed, setCpFailed] = useState(false);
  const [cpPayload, setCpPayload] = useState<ChokepointsApiPayload | null>(null);
  const [onlyDisrupted, setOnlyDisrupted] = useState(false);

  const loadChokepoints = useCallback(async () => {
    setCpLoading(true);
    setCpFailed(false);
    try {
      const resp = await fetch('/api/v1/traffic/chokepoints', { headers: { Accept: 'application/json' } });
      if (!resp.ok) {
        setCpFailed(true);
        return;
      }
      const data = (await resp.json()) as ChokepointsApiPayload;
      setCpPayload(data);
      if (!data.ok && (!data.chokepoints || data.chokepoints.length === 0)) {
        setCpFailed(true);
      }
    } catch {
      setCpFailed(true);
    } finally {
      setCpLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'chokepoints' && !cpPayload && !cpLoading) {
      void loadChokepoints();
    }
  }, [tab, cpPayload, cpLoading, loadChokepoints]);

  // Operator & Live Provenance Tab state
  const daemonState = useCarbonDaemonStore();
  const [overrides, setOverrides] = useState<Record<string, ChokepointOperatorOverride>>({});
  const [feedsStatus, setFeedsStatus] = useState<LiveFeedsStatusPayload | null>(null);
  const [straitsLive, setStraitsLive] = useState<LiveStraitsPayload | null>(null);
  const [trafficLive, setTrafficLive] = useState<LiveTrafficPayload | null>(null);
  const [citations, setCitations] = useState<LiveResearchCitation[]>([]);
  const [opLoading, setOpLoading] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftNb, setDraftNb] = useState('');
  const [draftSb, setDraftSb] = useState('');
  const [draftCurrent, setDraftCurrent] = useState('');
  const [draftTransits, setDraftTransits] = useState('');
  const [draftRisk, setDraftRisk] = useState<'normal' | 'elevated' | 'high'>('normal');
  const [draftNote, setDraftNote] = useState('');
  const [draftSource, setDraftSource] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (hasIdb()) {
      idbGet<Record<string, ChokepointOperatorOverride>>(IDB_CHOKEPOINT_OVERRIDES_KEY)
        .then((stored) => {
          if (active && stored && typeof stored === 'object') setOverrides(stored);
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, []);

  const refreshOperatorFeeds = useCallback(async () => {
    setOpLoading(true);
    try {
      const [feeds, straits, traffic, research] = await Promise.all([
        fetchLiveFeedsStatus(),
        fetchLiveStraitsSummary(),
        fetchLiveTrafficVessels(),
        fetchLiveResearchCitations('', 'all'),
      ]);
      setFeedsStatus(feeds);
      setStraitsLive(straits);
      setTrafficLive(traffic);
      setCitations(Array.isArray(research?.citations) ? research.citations : []);
    } finally {
      setOpLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'operator') {
      void refreshOperatorFeeds();
    }
  }, [tab, daemonState.connected, refreshOperatorFeeds]);

  const startEditing = (st: LiveStraitCorridorItem) => {
    const ov = overrides[st.id];
    setEditingId(st.id);
    setDraftNb(String(ov?.waitHoursNorthbound ?? st.wait_hours_northbound));
    setDraftSb(String(ov?.waitHoursSouthbound ?? st.wait_hours_southbound));
    setDraftCurrent(String(ov?.surfaceCurrentKnots ?? st.surface_current_knots));
    setDraftTransits(String(ov?.dailyTransits ?? st.vessels_within_60nm));
    setDraftRisk(ov?.riskLevel ?? st.risk_level);
    setDraftNote(ov?.noteText ?? st.governing_treaty);
    setDraftSource(ov?.sourceUri ?? st.source_url);
    setFormError(null);
  };

  const handleSaveOverride = async (id: string) => {
    if (!draftSource.trim()) {
      setFormError(copy.operator.sourceRequiredError);
      return;
    }
    const record = buildChokepointOverrideRecord({
      id,
      waitHoursNorthbound: Math.max(0, Number(draftNb) || 0),
      waitHoursSouthbound: Math.max(0, Number(draftSb) || 0),
      surfaceCurrentKnots: Math.max(0, Number(draftCurrent) || 0),
      dailyTransits: Math.max(0, Math.round(Number(draftTransits) || 0)),
      riskLevel: draftRisk,
      noteText: draftNote,
      sourceUri: draftSource,
    });
    const next = { ...overrides, [id]: record };
    setOverrides(next);
    setEditingId(null);
    setFormError(null);
    if (hasIdb()) {
      await idbSet(IDB_CHOKEPOINT_OVERRIDES_KEY, next).catch(() => {});
    }
  };

  const handleResetOverride = async (id: string) => {
    const next = { ...overrides };
    delete next[id];
    setOverrides(next);
    if (hasIdb()) {
      await idbSet(IDB_CHOKEPOINT_OVERRIDES_KEY, next).catch(() => {});
    }
  };

  const isDaemonLive = Boolean(daemonState.connected && feedsStatus?.daemon_live && !feedsStatus?.isOfflineCache);
  const straitsList = Array.isArray(straitsLive?.straits) ? straitsLive.straits : [];
  const lastLiveIso = straitsLive?.lastLiveAt ?? feedsStatus?.lastLiveAt ?? null;
  const syncStatusText = isDaemonLive
    ? `${copy.operator.liveMode} · ${feedsStatus?.fetched_at ?? ''}`
    : lastLiveIso
      ? `${copy.operator.offlineCache} (${lastLiveIso.slice(0, 19).replace('T', ' ')} UTC)`
      : copy.operator.awaitingLive;

  const title =
    tab === 'chokepoints'
      ? copy.chokepoints.title
      : tab === 'operator'
        ? copy.operator.title
        : !payload || !strait
          ? busy
            ? copy.loadingTitle
            : copy.failedTitle
          : strait.coverage === 'strait'
            ? copy.headline(straitDisplayName(strait, locale), strait.in_transit, strait.queue_total)
            : copy.headlineRegion(straitDisplayName(strait, locale));

  const leadNode =
    tab === 'chokepoints' ? (
      <p>
        {cpPayload
          ? copy.chokepoints.lead(cpPayload.disrupted_count, cpPayload.count || cpPayload.chokepoints.length)
          : cpLoading
            ? copy.chokepoints.loading
            : copy.chokepoints.unavailable}
      </p>
    ) : tab === 'operator' ? (
      <p>{straitsList.length > 0 ? copy.operator.leadLive(straitsList.length) : copy.operator.leadWaiting}</p>
    ) : !payload || !strait ? (
      <>
        <p>{busy ? copy.loadingLead : copy.failedLead}</p>
        <div className="hp-row">
          <button type="button" className="hp-act" data-testid="straits-open-world" onClick={onOpenWorld}>
            {copy.openWorld}
          </button>
          {!busy && (
            <button type="button" className="hp-word" data-testid="straits-refresh" onClick={() => void refresh()}>
              {copy.retry}
            </button>
          )}
        </div>
      </>
    ) : (
      <>
        <p>
          <span data-testid="straits-live-badge">{res?.fromCache ? copy.cachedBadge : copy.liveBadge}</span>
          {' · '}
          {copy.updatedAt(formatClock(res?.asOf ?? payload.fetched_at, locale))}
          {' · '}
          <span
            data-testid="straits-risk"
            data-risk={strait.risk_level}
            data-risk-docs={STRAIT_RISK_THRESHOLDS.docsRef}
          >
            {`${copy.risk}: ${copy.riskLabels[strait.risk_level]}`}
          </span>
        </p>
        <div className="hp-row">
          <button type="button" className="hp-act" data-testid="straits-open-world" onClick={onOpenWorld}>
            {copy.openWorld}
          </button>
          <button
            type="button"
            className="hp-word"
            data-testid="straits-toggle-map"
            aria-expanded={mapOpen}
            onClick={() => {
              const next = !mapOpen;
              setMapOpen(next);
              if (next) {
                window.setTimeout(() => {
                  mapSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }, 40);
              }
            }}
          >
            {mapOpen ? copy.hideMap : copy.showMap}
          </button>
          <button type="button" className="hp-word" data-testid="straits-refresh" disabled={busy} onClick={() => void refresh()}>
            {copy.refresh}
          </button>
        </div>
      </>
    );

  const ageUnits = copy.units;
  const roleLabel = (v: StraitWatchVessel): string => {
    if (!strait) return copy.roles[v.role];
    if (v.role === 'transit_forward') return loc(strait.forward_label);
    if (v.role === 'transit_backward') return loc(strait.backward_label);
    return copy.roles[v.role];
  };

  const weatherRows: PageRow[] = useMemo(() => {
    if (!strait) return [];
    const w = strait.weather;
    const fmtVal = (v: number | null, unit: string, digits = 1) =>
      v === null ? copy.noWeather : `${v.toFixed(digits)} ${unit}`;
    return [
      {
        name: copy.wind,
        value:
          w.wind_kn === null
            ? copy.noWeather
            : `${w.wind_kn.toFixed(1)} ${copy.units.kn}${w.wind_dir_deg !== null ? ` · ${Math.round(w.wind_dir_deg)}°` : ''}`,
      },
      { name: copy.waves, value: fmtVal(w.wave_height_m, copy.units.m, 2) },
      { name: copy.visibility, value: w.visibility_m === null ? copy.noWeather : `${(w.visibility_m / 1000).toFixed(1)} km` },
      { name: copy.current, value: fmtVal(w.current_kn, copy.units.kn, 2) },
      { name: copy.seaTemp, value: w.sea_temp_c === null ? copy.noWeather : `${w.sea_temp_c.toFixed(1)} °C` },
    ];
  }, [strait, copy]);

  const cpRows = useMemo(
    () => (cpPayload?.chokepoints ?? []).filter((cp) => (onlyDisrupted ? cp.disruption : true)),
    [cpPayload, onlyDisrupted]
  );

  return (
    <HorizonPage testId="straits-page" screen="worldmonitor" title={title} lead={leadNode} place={straitPlace} onBack={onBack}>
      <div className="hp-tabs" role="tablist" aria-label={copy.tabsAria}>
        {(['watch', 'chokepoints', 'operator'] as const).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            data-testid={`straits-tab-${id}`}
            aria-selected={tab === id}
            onClick={() => setTab(id)}
          >
            {copy.tabs[id]}
          </button>
        ))}
      </div>

      {gnssSafetyEnabled && (
        <PageSection
          title={gnssCopy.sectionTitle}
          note={
            gnssFeed?.stale
              ? gnssCopy.offlineCacheBadge(formatGnssUtc(gnssFeed.windowEndUtc ?? gnssFeed.fetchedAtUtc))
              : formatGnssWindowUtc(gnssFeed?.windowStartUtc ?? null, gnssFeed?.windowEndUtc ?? null)
          }
          testId="straits-gnss-safety"
        >
          {gnssFeed === null ? (
            <p>{gnssCopy.loadingStatus}</p>
          ) : !gnssFeed.stale && gnssFeed.verifiedCells.length > 0 ? (
            <div
              data-testid="straits-gnss-verified"
              style={{ borderInlineStart: '3px solid #b8452f', paddingInlineStart: 14 }}
            >
              <p style={{ fontWeight: 600 }}>{gnssCopy.warningHeadline}</p>
              <p>{gnssCopy.warningDetail}</p>
              <ul className="hp-list">
                {gnssFeed.verifiedCells.map((cell) => (
                  <li key={cell.cellId} data-testid={`straits-gnss-cell-${cell.cellId}`}>
                    <strong>
                      {`${cell.cellId} (${cell.centerLat.toFixed(2)}°, ${cell.centerLon.toFixed(2)}°) — ${gnssCopy.cellSummary(cell.anomalousShips, cell.pairedShips)}`}
                    </strong>
                    <small>
                      {`${cell.signals.map((s) => gnssCopy.signalLabels[s]).join(' · ')} · ${formatGnssWindowUtc(cell.windowStartUtc, cell.windowEndUtc)} · ${cell.sources.map((s) => `${s.label} (${s.licence})`).join(', ')} · SHA-256:${cell.sha256.slice(0, 12)}`}
                    </small>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p data-testid="straits-gnss-honest-state">
              {gnssFeed.status === 'unknown'
                ? gnssCopy.unknownStatus
                : gnssFeed.status === 'candidate'
                  ? gnssCopy.candidateStatus
                  : gnssCopy.normalStatus}
            </p>
          )}
        </PageSection>
      )}

      {tab === 'watch' && payload && strait && (
        <>
          <PageSection title={copy.sectionCorridors} note={copy.sectionCorridorsNote}>
            <div className="hp-chips" role="group" aria-label={copy.sectionCorridors}>
              {payload.straits.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={s.id === strait.id}
                  data-testid={`straits-chip-${s.id}`}
                  onClick={() => {
                    setStraitId(s.id);
                    setSelectedMmsi(null);
                  }}
                >
                  {`${straitDisplayName(s, locale)} · `}
                  <span data-testid={`straits-chip-risk-${s.id}`}>{copy.riskLabels[s.risk_level]}</span>
                </button>
              ))}
            </div>
            {strait.coverage !== 'strait' && (
              <p data-testid="straits-coverage-banner">
                {strait.coverage === 'region_only' ? copy.coverageRegion : copy.coverageNone}
              </p>
            )}
          </PageSection>

          {mapOpen && (
            <PageSection title={copy.showMap} testId="straits-map-section">
              <div ref={mapSectionRef}>
                {seaDrawing ? (
                  <p data-testid="straits-map-yield-note">{copy.mapYieldNote}</p>
                ) : (
                  <div data-testid="straits-map-frame">
                    <div style={{ height: '380px', border: '1px solid var(--hp-line)' }}>
                      <StraitsMap
                        payload={payload}
                        strait={strait}
                        selectedMmsi={selectedMmsi}
                        viewRequest={viewRequest}
                        labelOf={loc}
                        onSelectVessel={setSelectedMmsi}
                        c={mapCopy}
                      />
                    </div>
                    <div className="hp-chips" role="group" aria-label={mapCopy.mapViewLabel}>
                      {(['strait', 'all', 'anchorage'] as const).map((kind) => (
                        <button
                          key={kind}
                          type="button"
                          data-testid={`straits-view-${kind}`}
                          onClick={() => setViewRequest((r) => ({ kind, n: (r?.n ?? 0) + 1 }))}
                        >
                          {kind === 'all' ? mapCopy.viewAll : kind === 'anchorage' ? mapCopy.viewAnchorage : mapCopy.viewStrait}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </PageSection>
          )}

          <PageSection
            title={copy.sectionTraffic}
            note={strait.risk_reasons.length > 0 ? strait.risk_reasons.map(loc).join(' · ') : copy.riskClear}
          >
            <PageRows
              rows={[
                {
                  name: copy.inTransit,
                  note: `${strait.transit_forward} ${loc(strait.forward_label)} · ${strait.transit_backward} ${loc(strait.backward_label)}`,
                  value: <span data-testid="straits-kpi-transit">{strait.in_transit}</span>,
                },
                {
                  name: copy.atAnchor,
                  note: strait.anchorages.map((a) => `${a.waiting} · ${loc(a.label.split(' (')[0]!)}`).join(' · ') || null,
                  value: (
                    <span data-testid="straits-kpi-queue" className={strait.queue_total >= 40 ? 'hp-late' : undefined}>
                      {strait.queue_total}
                    </span>
                  ),
                },
                {
                  name: copy.risk,
                  value: copy.riskLabels[strait.risk_level],
                },
              ]}
            />
            <h3>{copy.trendTitle}</h3>
            <SessionTrendFigure points={trend[strait.id] ?? []} copy={copy} />
          </PageSection>

          <PageSection title={copy.sectionWeather} note={copy.sectionWeatherNote}>
            <PageRows rows={weatherRows} />
          </PageSection>

          <PageSection title={copy.sectionApproaching} note={copy.sectionApproachingNote}>
            {strait.declared_bound.length === 0 ? (
              <p>{copy.noneDeclared}</p>
            ) : (
              <ul className="hp-list">
                {strait.declared_bound.slice(0, 8).map((d) => (
                  <li key={d.mmsi}>
                    <button
                      type="button"
                      className="hp-word"
                      disabled={!payload.vessels.some((v) => v.mmsi === d.mmsi)}
                      onClick={() => setSelectedMmsi(d.mmsi)}
                    >
                      {d.name}
                    </button>
                    <small>{`${d.distance_nm} ${copy.units.nm} · ${d.sog_knots} ${copy.units.kn}`}</small>
                  </li>
                ))}
              </ul>
            )}
          </PageSection>

          <PageSection title={copy.sectionRules}>
            <PageRows
              rows={[
                { name: copy.pilotage, value: strait.pilotage_mandatory ? copy.pilotageYes : copy.pilotageNo },
                { name: copy.minWidth, value: `${strait.min_width_nm} ${copy.units.nm}` },
                { name: copy.minDepth, value: `${strait.min_depth_m} ${copy.units.m}` },
                {
                  name: copy.avgSpeed,
                  value: strait.avg_transit_sog_knots === null ? '—' : `${strait.avg_transit_sog_knots} ${copy.units.kn}`,
                },
                { name: copy.largestLoa, value: strait.largest_loa_m === null ? '—' : `${strait.largest_loa_m} ${copy.units.m}` },
                {
                  name: copy.deepestDraft,
                  value: strait.deepest_draught_m === null ? '—' : `${strait.deepest_draught_m} ${copy.units.m}`,
                },
                { name: copy.treaty, value: straitTreatyLabel(strait, locale) },
                { name: copy.newestReport, value: formatAgeSeconds(strait.newest_report_age_s, ageUnits) },
              ]}
            />
          </PageSection>

          <PageSection title={copy.sectionVessels(vessels.length)} note={payload.coverage_note} testId="straits-vessel-table">
            <div className="hp-chips" role="group" aria-label={copy.sectionVessels(vessels.length)}>
              {(['all', 'transit', 'queue'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={roleFilter === f}
                  data-testid={`straits-filter-${f}`}
                  onClick={() => setRoleFilter(f)}
                >
                  {f === 'all' ? copy.filterAll : f === 'transit' ? copy.filterTransit : copy.filterQueue}
                </button>
              ))}
            </div>
            <div className="hp-form">
              <PageField name={copy.searchLabel}>
                <input
                  type="search"
                  data-testid="straits-vessel-search"
                  value={query}
                  placeholder={copy.searchPlaceholder}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </PageField>
            </div>
            {savedFiltersEnabled && (
              <div className="hp-old">
                <Suspense fallback={null}>
                  <SavedFiltersBarLazy
                    screen="straits"
                    currentQuery={{ straitId, roleFilter, query }}
                    onApply={(q) => {
                      if (typeof q.straitId === 'string' && q.straitId) setStraitId(q.straitId);
                      if (q.roleFilter === 'all' || q.roleFilter === 'transit' || q.roleFilter === 'queue') {
                        setRoleFilter(q.roleFilter);
                      }
                      if (typeof q.query === 'string') setQuery(q.query);
                    }}
                  />
                </Suspense>
              </div>
            )}
            {vessels.length === 0 ? (
              <p>{copy.noVessels}</p>
            ) : (
              <ol className="hp-list">
                {vessels.slice(0, 80).map((v) => {
                  const isStale = Boolean(v.stale) || v.age_s > 900;
                  return (
                    <li
                      key={v.mmsi}
                      data-testid={`straits-vessel-${v.mmsi}`}
                      data-stale={isStale ? 'true' : 'false'}
                      aria-current={selectedMmsi === v.mmsi || undefined}
                    >
                      <button
                        type="button"
                        className="hp-word"
                        onClick={() => setSelectedMmsi(selectedMmsi === v.mmsi ? null : v.mmsi)}
                      >
                        {`${v.name} (MMSI ${v.mmsi})`}
                      </button>
                      <PageRows
                        rows={[
                          { name: copy.colState, value: `${roleLabel(v)} · ${v.category}` },
                          { name: copy.colSpeedCourse, value: `${v.sog_knots} ${copy.units.kn} · ${Math.round(v.cog_deg)}°` },
                          {
                            name: copy.colSizeDraft,
                            value: `${v.length_m ?? '—'} ${copy.units.m} / ${v.draught_m ?? '—'} ${copy.units.m}`,
                          },
                          { name: copy.colDestination, value: v.destination || '—' },
                          {
                            name: copy.colAgeSource,
                            value: `${formatAgeSeconds(v.age_s, ageUnits)}${v.source ? ` · ${v.source}` : ''}`,
                          },
                        ]}
                      />
                    </li>
                  );
                })}
              </ol>
            )}
          </PageSection>
        </>
      )}

      {tab === 'chokepoints' && (
        <PageSection
          title={copy.chokepoints.title}
          note={cpPayload?.estimate_label ?? null}
          testId="global-chokepoints-section"
        >
          <div className="hp-chips" role="group" aria-label={copy.chokepoints.title}>
            <button
              type="button"
              aria-pressed={!onlyDisrupted}
              data-testid="chokepoints-filter-all"
              onClick={() => setOnlyDisrupted(false)}
            >
              {copy.chokepoints.filterAll(cpPayload?.count ?? 24)}
            </button>
            <button
              type="button"
              aria-pressed={onlyDisrupted}
              data-testid="chokepoints-filter-disrupted"
              onClick={() => setOnlyDisrupted(true)}
            >
              {copy.chokepoints.filterDisrupted}
            </button>
          </div>
          <div className="hp-row">
            <button
              type="button"
              className="hp-word"
              data-testid="chokepoints-retry"
              disabled={cpLoading}
              onClick={() => void loadChokepoints()}
            >
              {copy.retry}
            </button>
            {cpPayload?.source_url && (
              <a className="hp-word" href={cpPayload.source_url} target="_blank" rel="noreferrer">
                {copy.chokepoints.sourceLabel}
              </a>
            )}
          </div>
          {cpLoading && <p role="status">{copy.chokepoints.loading}</p>}
          {cpFailed && !cpLoading && <p>{copy.chokepoints.unavailable}</p>}
          {!cpLoading && cpPayload && (
            cpRows.length === 0 ? (
              <p>{copy.chokepoints.noRows}</p>
            ) : (
              <ol className="hp-list" data-testid="global-chokepoints-table">
                {cpRows.map((cp) => {
                  const statusText = cp.disruption
                    ? cp.disruptionDirection === 'drop'
                      ? copy.chokepoints.statusDrop
                      : copy.chokepoints.statusSurge
                    : copy.chokepoints.statusNormal;
                  return (
                    <li
                      key={cp.portid}
                      data-chokepoint={cp.slug}
                      data-disrupted={cp.disruption ? 'true' : 'false'}
                      data-urgent={cp.disruption || undefined}
                    >
                      <h3>{`${cp.name} — ${statusText}`}</h3>
                      <PageRows
                        rows={[
                          { name: copy.chokepoints.avg7d, value: cp.avg7d === null ? '—' : cp.avg7d.toFixed(1) },
                          { name: copy.chokepoints.baseline1y, value: cp.baseline1yAvg === null ? '—' : cp.baseline1yAvg.toFixed(1) },
                          {
                            name: copy.chokepoints.delta,
                            value:
                              cp.pctVsBaseline === null
                                ? '—'
                                : `${cp.pctVsBaseline > 0 ? '+' : ''}${cp.pctVsBaseline.toFixed(1)}%`,
                          },
                          { name: copy.chokepoints.zScore, value: cp.zScore === null ? '—' : cp.zScore.toFixed(2) },
                          { name: copy.chokepoints.latestDay, value: cp.latestDate ?? '—' },
                        ]}
                      />
                    </li>
                  );
                })}
              </ol>
            )
          )}
        </PageSection>
      )}

      {tab === 'operator' && (
        <div data-testid="worldmonitor-tab">
          <PageSection title={copy.operator.kpiSection} testId="worldmonitor-live-kpis">
            <div className="hp-row">
              <span data-testid="worldmonitor-reference-badge">{syncStatusText}</span>
              <button
                type="button"
                className="hp-word"
                data-testid="worldmonitor-refresh-btn"
                disabled={opLoading}
                onClick={() => void refreshOperatorFeeds()}
              >
                {copy.refresh}
              </button>
            </div>
            <PageRows
              rows={[
                {
                  name: copy.operator.kpiCorridorVessels,
                  note: straitsLive?.source_url ?? null,
                  value: straitsLive ? String(straitsLive.total_vessels_in_corridors) : '—',
                },
                {
                  name: copy.operator.kpiAisTargets,
                  note: trafficLive?.fetched_at ?? null,
                  value: trafficLive ? `${trafficLive.vessel_count} (${localizeFeedModeLabel(trafficLive.source_mode, locale)})` : '—',
                },
                {
                  name: copy.operator.kpiWaveHeight,
                  value:
                    typeof straitsLive?.significant_wave_m === 'number'
                      ? `${straitsLive.significant_wave_m.toFixed(2)} ${copy.units.m}`
                      : copy.noWeather,
                },
                {
                  name: copy.operator.kpiFeedSync,
                  value: isDaemonLive ? copy.operator.liveMode : copy.operator.offlineCache,
                },
              ]}
            />
          </PageSection>

          <PageSection title={copy.operator.corridorsSection}>
            {straitsList.length === 0 ? (
              <div data-testid="worldmonitor-empty-live-state">
                <p>{copy.operator.leadWaiting}</p>
                <small>{copy.operator.awaitingDetail}</small>
              </div>
            ) : (
              <ol className="hp-list">
                {straitsList.map((st) => {
                  const ov = overrides[st.id];
                  const waitNb = ov?.waitHoursNorthbound ?? st.wait_hours_northbound;
                  const waitSb = ov?.waitHoursSouthbound ?? st.wait_hours_southbound;
                  const currentKt = ov?.surfaceCurrentKnots ?? st.surface_current_knots;
                  const transits = ov?.dailyTransits ?? st.vessels_within_60nm;
                  const risk = ov?.riskLevel ?? st.risk_level;
                  const noteText = ov?.noteText ?? localizeStraitTreaty(st.id, st.governing_treaty, locale);
                  const isEditing = editingId === st.id;

                  return (
                    <li
                      key={st.id}
                      data-testid={`chokepoint-card-${st.id}`}
                      data-urgent={risk === 'high' || undefined}
                    >
                      <h3>{localizeStraitName(st.id, st.name, locale)}</h3>
                      <small>{`${st.center_lat_deg.toFixed(2)}°N · ${st.center_lon_deg.toFixed(2)}°E · SHA-256:${st.sha256.slice(0, 12)}`}</small>

                      {ov && (
                        <div className="hp-row" data-testid={`chokepoint-provenance-${st.id}`}>
                          <small>{`${copy.operator.overrideBadge} · ${ov.sourceUri} · SHA-256:${ov.sha256Hex.slice(0, 12)}`}</small>
                          <button
                            type="button"
                            className="hp-word"
                            data-testid={`chokepoint-reset-btn-${st.id}`}
                            onClick={() => void handleResetOverride(st.id)}
                          >
                            {copy.operator.resetToLive}
                          </button>
                        </div>
                      )}

                      {isEditing ? (
                        <div data-testid={`chokepoint-edit-form-${st.id}`}>
                          <div className="hp-form">
                            <PageField name={copy.operator.waitNb}>
                              <input type="number" step="0.1" value={draftNb} onChange={(e) => setDraftNb(e.target.value)} />
                            </PageField>
                            <PageField name={copy.operator.waitSb}>
                              <input type="number" step="0.1" value={draftSb} onChange={(e) => setDraftSb(e.target.value)} />
                            </PageField>
                            <PageField name={copy.operator.surfaceCurrent}>
                              <input type="number" step="0.1" value={draftCurrent} onChange={(e) => setDraftCurrent(e.target.value)} />
                            </PageField>
                            <PageField name={copy.operator.vessels60nm}>
                              <input type="number" value={draftTransits} onChange={(e) => setDraftTransits(e.target.value)} />
                            </PageField>
                            <PageField name={copy.operator.sourceRequiredLabel} error={formError}>
                              <input
                                type="text"
                                data-testid={`chokepoint-source-input-${st.id}`}
                                value={draftSource}
                                placeholder={copy.operator.sourcePlaceholder}
                                onChange={(e) => setDraftSource(e.target.value)}
                              />
                            </PageField>
                            <PageField name={copy.risk}>
                              <select value={draftRisk} onChange={(e) => setDraftRisk(e.target.value as 'normal' | 'elevated' | 'high')}>
                                <option value="normal">{t('ui.riskNormal')}</option>
                                <option value="elevated">{t('ui.riskElevated')}</option>
                                <option value="high">{t('ui.riskHigh')}</option>
                              </select>
                            </PageField>
                            <PageField name={copy.operator.noteLabel}>
                              <input type="text" value={draftNote} onChange={(e) => setDraftNote(e.target.value)} />
                            </PageField>
                          </div>
                          <div className="hp-row">
                            <button
                              type="button"
                              className="hp-act"
                              data-testid={`chokepoint-save-btn-${st.id}`}
                              onClick={() => void handleSaveOverride(st.id)}
                            >
                              {copy.operator.saveWithSha}
                            </button>
                            <button type="button" className="hp-word" onClick={() => setEditingId(null)}>
                              {copy.operator.cancel}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <PageRows
                            rows={[
                              {
                                name: copy.operator.waitPair,
                                value: `${waitNb} ${copy.operator.hourUnit} / ${waitSb} ${copy.operator.hourUnit}`,
                              },
                              { name: copy.operator.surfaceCurrent, value: `${currentKt} ${copy.units.kn}` },
                              { name: copy.operator.vessels60nm, value: String(transits) },
                            ]}
                          />
                          <p>{noteText}</p>
                          <button
                            type="button"
                            className="hp-word"
                            data-testid={`chokepoint-edit-btn-${st.id}`}
                            onClick={() => startEditing(st)}
                          >
                            {copy.operator.editWithSource}
                          </button>
                        </>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </PageSection>

          {feedsStatus && Array.isArray(feedsStatus.feeds) && feedsStatus.feeds.length > 0 && (
            <PageSection title={copy.operator.feedsSection}>
              <PageRows
                rows={feedsStatus.feeds.map((f) => ({
                  name: localizeFeedName(f.id, f.name, locale),
                  note: `${f.source_url} · ${f.fetched_at.slice(0, 19)}`,
                  value: localizeFeedModeLabel(f.mode, locale),
                }))}
              />
            </PageSection>
          )}

          <PageSection title={copy.operator.citationsSection}>
            {citations.length === 0 ? (
              <p>{copy.operator.citationsEmpty}</p>
            ) : (
              <ul className="hp-list">
                {citations.map((cit) => {
                  const locCit = localizeResearchCitationText(cit, locale);
                  return (
                    <li key={cit.id}>
                      <a className="hp-word" href={cit.url} target="_blank" rel="noreferrer">
                        {locCit.title}
                      </a>
                      <p>{locCit.summary}</p>
                      <small>{`${cit.fetched_at.slice(0, 19)} UTC · SHA-256:${cit.sha256.slice(0, 16)} · ${cit.category}`}</small>
                    </li>
                  );
                })}
              </ul>
            )}
          </PageSection>

          <PageSection title={copy.operator.networkSection}>
            <div className="hp-old">
              <CaelusNetworkPanel />
            </div>
          </PageSection>
        </div>
      )}
    </HorizonPage>
  );
}
