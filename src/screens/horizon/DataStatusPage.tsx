/** K5.25 · Data Status: live freshness and honest connectivity of every active data source. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DataSourceRow, DataSourceState } from '../../components/home/DataStatus';
import { useStation } from '../../components/hud/useStation';
import { readBrowserFeatureFlags } from '../../domain/flags/featureFlags';
import {
  formatGnssUtc,
  formatGnssWindowUtc,
  getGnssSafetyCopy,
} from '../../domain/gnss';
import type { WorkScreenId } from '../../domain/navigation/workScreens';
import { fetchGnssSafetyFeed, type GnssSafetyFeedState } from '../../world/data/gnssSafety';
import { useI18n } from '../../i18n';
import { useCarbonDaemonStore } from '../../modules/carbonDaemonStore';
import { useSeaHere, type SeaPlace } from '../../sea/useSeaHere';
import {
  fetchLiveFeedsStatus,
  fetchLiveInvariants,
  fetchLiveSbomReport,
  type LiveFeedsStatusPayload,
  type LiveInvariantsPayload,
  type LiveSbomReport,
} from '../../services/liveMaritimeFeeds';
import { loadVoyages } from '../../voyage/voyageStore';
import { DATA_STATUS_COPY } from './dataStatusCopy';
import { HorizonPage, PageRows, PageSection } from './HorizonPage';
import { useHorizonWords } from './words';

export function DataStatusPage({ place, offlineMode, onOpen, onBack }: {
  readonly place: SeaPlace | null;
  readonly offlineMode: boolean;
  readonly onOpen: (screen: WorkScreenId) => void;
  readonly onBack: () => void;
}) {
  const { locale } = useI18n();
  const copy = useHorizonWords('dataStatus', DATA_STATUS_COPY);
  const station = useStation();
  const daemon = useCarbonDaemonStore();
  const here = useSeaHere(place);
  const [feeds, setFeeds] = useState<LiveFeedsStatusPayload | null>(null);
  const [invariants, setInvariants] = useState<LiveInvariantsPayload | null>(null);
  const [sbom, setSbom] = useState<LiveSbomReport | null>(null);
  const [loading, setLoading] = useState(false);
  const browserStorage = typeof window === 'undefined' ? null : window.localStorage;
  const [voyageCount, setVoyageCount] = useState(() => loadVoyages(browserStorage).length);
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
  }, [gnssSafetyEnabled, offlineMode]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setVoyageCount(loadVoyages(typeof window === 'undefined' ? null : window.localStorage).length);
    try {
      const [feedsRes, invRes, sbomRes] = await Promise.all([
        fetchLiveFeedsStatus(),
        fetchLiveInvariants(),
        fetchLiveSbomReport(),
      ]);
      setFeeds(feedsRes);
      setInvariants(invRes);
      setSbom(sbomRes);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh, daemon.connected, offlineMode]);

  const fmtTime = (iso: string | null) => {
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const tag = locale === 'tr' ? 'tr-TR' : locale === 'el' ? 'el-GR' : locale === 'fr' ? 'fr-FR' : 'en-GB';
    return d.toLocaleString(tag, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  };

  const rows = useMemo<readonly DataSourceRow[]>(() => {
    const engineState: DataSourceState = station.online || daemon.connected ? 'live' : 'off';
    const feedState: DataSourceState = !feeds
      ? 'waiting'
      : feeds.daemon_live && !feeds.isOfflineCache
        ? 'live'
        : feeds.isOfflineCache && feeds.lastLiveAt
          ? 'cached'
          : 'off';
    const seaState: DataSourceState =
      here.waveM === null ? 'off' : offlineMode ? 'cached' : 'live';
    const nativeProofOk = Boolean(
      invariants && invariants.source === 'daemon' && invariants.spark_ada_native && invariants.lean4_verified
    );
    const invState: DataSourceState = !invariants
      ? 'waiting'
      : nativeProofOk
        ? 'live'
        : invariants.source === 'offline_cache'
          ? 'cached'
          : 'off';
    const sbomState: DataSourceState = !sbom ? 'waiting' : sbom.ok ? 'local' : 'off';

    return [
      {
        id: 'local-engine',
        name: copy.sourceNames.localEngine,
        state: engineState,
        asOf: null,
        detail: engineState === 'live'
          ? (station.airgapStrict ? copy.details.airgapStrict : station.age)
          : copy.details.notConnected,
      },
      {
        id: 'sea-feeds',
        name: copy.sourceNames.seaFeeds,
        state: feedState,
        asOf: feeds ? (feeds.isOfflineCache ? feeds.lastLiveAt ?? null : feeds.fetched_at) : null,
        detail: feeds && feeds.feeds.length > 0
          ? copy.details.feedCount(feeds.feeds.length)
          : offlineMode
            ? copy.details.offlineModeOn
            : copy.details.notConnected,
      },
      {
        id: 'sea-wave',
        name: copy.sourceNames.seaWave,
        state: seaState,
        asOf: here.atMs ? new Date(here.atMs).toISOString() : null,
        detail: here.waveM !== null
          ? [here.name, `${here.waveM.toFixed(1)} m`, here.source].filter(Boolean).join(' · ')
          : copy.details.notConnected,
      },
      {
        id: 'invariants',
        name: copy.sourceNames.invariants,
        state: invState,
        asOf: invariants?.fetched_at ?? null,
        detail: nativeProofOk ? copy.details.nativeVerified : copy.details.edgeUnverified,
      },
      {
        id: 'sbom',
        name: copy.sourceNames.sbom,
        state: sbomState,
        asOf: sbom?.signed_at_iso ?? null,
        detail: sbom ? copy.details.sbomComponents(sbom.component_count) : copy.details.unknown,
      },
      {
        id: 'voyages',
        name: copy.sourceNames.voyages,
        state: 'local',
        asOf: null,
        detail: copy.details.voyageCount(voyageCount),
      },
    ];
  }, [station, daemon.connected, feeds, here, offlineMode, invariants, sbom, voyageCount, copy]);

  const liveCount = rows.filter((r) => r.state === 'live').length;
  const title =
    liveCount === 0
      ? copy.titleOffline
      : liveCount === rows.length
        ? copy.titleAllLive
        : copy.titlePartial(liveCount, rows.length);

  return (
    <HorizonPage
      testId="data-status-page"
      screen="data_status"
      title={title}
      place={place}
      onBack={onBack}
      lead={
        <>
          <p>{copy.lead}</p>
          {offlineMode && <p data-testid="data-status-offline-note">{copy.offlineNotice}</p>}
          <button
            type="button"
            className="hp-act"
            data-testid="data-status-refresh"
            disabled={loading}
            onClick={() => void refresh()}
          >
            {loading ? copy.refreshing : copy.refresh}
          </button>
        </>
      }
    >
      <PageSection title={copy.sourcesHeading} note={copy.sourcesNote} testId="data-status-sources">
        <ul className="hp-list">
          {rows.map((r) => {
            const when = fmtTime(r.asOf);
            const meta = [r.detail, when ? copy.asOf(when) : null].filter(Boolean).join(' · ');
            return (
              <li
                key={r.id}
                data-testid={`data-status-row-${r.id}`}
                data-state={r.state}
                data-urgent={r.state === 'off' || undefined}
              >
                <div className="hp-row" style={{ justifyContent: 'space-between' }}>
                  <span>{r.name}</span>
                  <strong>{copy.state[r.state]}</strong>
                </div>
                {meta && <small>{meta}</small>}
              </li>
            );
          })}
        </ul>
      </PageSection>

      <PageSection title={copy.feedsHeading} note={copy.feedsNote} testId="data-status-feeds">
        {!feeds || feeds.feeds.length === 0 ? (
          <p>{copy.feedsEmpty}</p>
        ) : (
          <PageRows
            rows={feeds.feeds.map((f) => ({
              name: f.name,
              value: `${f.mode} · ${f.records}`,
              note: [f.source_url, fmtTime(f.fetched_at), f.sha256 ? f.sha256.slice(0, 12) : null].filter(Boolean).join(' · '),
            }))}
          />
        )}
      </PageSection>

      {gnssSafetyEnabled && (
        <PageSection
          title={gnssCopy.sectionTitle}
          note={
            gnssFeed?.stale
              ? gnssCopy.offlineCacheBadge(formatGnssUtc(gnssFeed.windowEndUtc ?? gnssFeed.fetchedAtUtc))
              : formatGnssWindowUtc(gnssFeed?.windowStartUtc ?? null, gnssFeed?.windowEndUtc ?? null)
          }
          testId="data-status-gnss-safety"
        >
          {gnssFeed === null ? (
            <p>{gnssCopy.loadingStatus}</p>
          ) : (
            <div
              data-testid="data-status-gnss-summary"
              style={
                !gnssFeed.stale && gnssFeed.verifiedCells.length > 0
                  ? { borderInlineStart: '3px solid #b8452f', paddingInlineStart: 14 }
                  : undefined
              }
            >
              <p>
                {!gnssFeed.stale && gnssFeed.verifiedCells.length > 0
                  ? gnssCopy.warningHeadline
                  : gnssFeed.status === 'unknown'
                    ? gnssCopy.unknownStatus
                    : gnssFeed.status === 'candidate'
                      ? gnssCopy.candidateStatus
                      : gnssCopy.normalStatus}
              </p>
              <small>
                {[
                  gnssFeed.sources.map((s) => `${s.label} (${s.licence})`).join(' · ') || null,
                  gnssFeed.sha256 ? `SHA-256:${gnssFeed.sha256.slice(0, 12)}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </div>
          )}
        </PageSection>
      )}

      <PageSection title={copy.ruleHeading} testId="data-status-rule">
        <p>{copy.rule}</p>
        <div className="hp-row">
          <button type="button" className="hp-word" data-testid="data-status-open-verification" onClick={() => onOpen('verification')}>
            {copy.openVerification}
          </button>
          <button type="button" className="hp-word" data-testid="data-status-open-settings" onClick={() => onOpen('settings')}>
            {copy.openSettings}
          </button>
        </div>
      </PageSection>
    </HorizonPage>
  );
}
