/**
 * Map & Sea Stage on the Horizon design (`K5.05` `harita` / `world`).
 *
 * Stands on `HorizonPage` (`HorizonSea` single WebGL canvas — zero second globe), inspects live
 * official NAVAREA / NGA MSI navigational warnings, GDACS tropical cyclones, and global wave/wind/AIS
 * layer readiness, and hands off in one click to the single-camera `#/world` (`WorldStage`).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { NavWarningItem } from '../../domain/navwarnings/parser';
import { localizeFeedModeLabel, useI18n } from '../../i18n';
import { positionLabel, type SeaPlace } from '../../sea/useSeaHere';
import { fetchLiveTrafficVessels, type LiveTrafficPayload } from '../../services/liveMaritimeFeeds';
import { fetchCyclones, isPlace, type Cyclones } from '../../world/data/cyclones';
import { fetchWaveGrid, fetchWindGrid, type GridSource } from '../../world/data/seaGrid';
import { HorizonPage, PageRows, PageSection } from './HorizonPage';
import { SEA_MAP_COPY, type SeaRegionFilter } from './seaMapCopy';
import { useHorizonWords } from './words';

interface NavWarningsResp {
  readonly ok: boolean;
  readonly count: number;
  readonly with_geometry_count: number;
  readonly warnings: readonly NavWarningItem[];
}

const REGIONS: readonly SeaRegionFilter[] = ['all', 'med_europe', 'atlantic', 'indo_pacific', 'americas_polar'];

function classifyWarningRegion(w: NavWarningItem): SeaRegionFilter {
  const first = w.positions[0];
  if (first) {
    if (first.lat >= 25 && first.lat <= 72 && first.lon >= -15 && first.lon <= 45) return 'med_europe';
    if (Math.abs(first.lat) > 66) return 'americas_polar';
    if (first.lon >= -85 && first.lon < -15) return 'atlantic';
    if (first.lon >= 45 || first.lon < -130) return 'indo_pacific';
    return 'americas_polar';
  }
  const nav = w.navarea.toUpperCase();
  if (/\b(NAVAREA\s+(I|II|III))\b/.test(nav)) return 'med_europe';
  if (/\b(HYDROLANT|NAVAREA\s+(IV|V|VI))\b/.test(nav)) return 'atlantic';
  if (/\b(HYDROPAC|NAVAREA\s+(VII|VIII|IX|X|XI|XIII|XIV))\b/.test(nav)) return 'indo_pacific';
  return 'americas_polar';
}

export function SeaMapPage({
  place,
  onOpenWorldStage,
  onOpenRoute,
  onOpenStraits,
  onBack,
}: {
  readonly place: SeaPlace | null;
  readonly onOpenWorldStage: () => void;
  readonly onOpenRoute: () => void;
  readonly onOpenStraits: () => void;
  readonly onBack: () => void;
}) {
  const { locale } = useI18n();
  const copy = useHorizonWords('seaMap', SEA_MAP_COPY);

  const [loading, setLoading] = useState(true);
  const [warningsOk, setWarningsOk] = useState(false);
  const [warnings, setWarnings] = useState<readonly NavWarningItem[]>([]);
  const [cyclones, setCyclones] = useState<Cyclones>({ status: 'unknown' });
  const [waveSource, setWaveSource] = useState<GridSource | null>(null);
  const [windSource, setWindSource] = useState<GridSource | null>(null);
  const [traffic, setTraffic] = useState<LiveTrafficPayload | null>(null);

  const [region, setRegion] = useState<SeaRegionFilter>('all');
  const [index, setIndex] = useState(0);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [warnRes, cycRes, waveRes, windRes, aisRes] = await Promise.all([
        fetch('/api/v1/navwarnings?limit=80', { headers: { Accept: 'application/json' } })
          .then((r) => (r.ok ? (r.json() as Promise<NavWarningsResp>) : null))
          .catch(() => null),
        fetchCyclones(),
        fetchWaveGrid(),
        fetchWindGrid(),
        fetchLiveTrafficVessels().catch(() => null),
      ]);
      if (warnRes && Array.isArray(warnRes.warnings)) {
        setWarnings(warnRes.warnings);
        setWarningsOk(true);
      } else {
        setWarnings([]);
        setWarningsOk(false);
      }
      setCyclones(cycRes);
      setWaveSource(waveRes.status === 'ok' ? waveRes.source : null);
      setWindSource(windRes.status === 'ok' ? windRes.source : null);
      setTraffic(aisRes);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const filteredWarnings = useMemo(
    () => (region === 'all' ? warnings : warnings.filter((w) => classifyWarningRegion(w) === region)),
    [warnings, region]
  );

  const safeIdx = filteredWarnings.length === 0 ? 0 : Math.min(index, filteredWarnings.length - 1);
  const currentWarning = filteredWarnings[safeIdx] ?? null;

  const activePlace: SeaPlace | null = useMemo(() => {
    const pos = currentWarning?.positions[0];
    if (pos) {
      return { lat: pos.lat, lon: pos.lon, name: `${currentWarning.navarea} ${currentWarning.number}` };
    }
    if (cyclones.status === 'ok' && cyclones.storms.length > 0) {
      const firstStorm = cyclones.storms[0]!;
      const pt = firstStorm.position ?? firstStorm.geometry?.track.at(-1) ?? null;
      if (isPlace(pt)) {
        return { lat: pt[1], lon: pt[0], name: firstStorm.name };
      }
    }
    return place;
  }, [currentWarning, cyclones, place]);

  const mappedCount = warnings.filter((w) => w.geometry !== null).length;
  const unmappedCount = warnings.length - mappedCount;
  const stormsCount = cyclones.status === 'ok' ? cyclones.storms.length : null;

  const title = loading
    ? copy.loadingTitle
    : !warningsOk
      ? copy.unreadTitle
      : copy.warningsHeadline(warnings.length, stormsCount);

  return (
    <HorizonPage
      testId="sea-map-page"
      screen="world"
      title={title}
      place={activePlace}
      onBack={onBack}
      lead={
        <>
          <p data-testid="sea-map-lead">
            {warningsOk ? copy.leadSummary(mappedCount, unmappedCount) : copy.leadUnread}
          </p>
          <div className="hp-row">
            <button type="button" className="hp-act" data-testid="open-world-stage-btn" onClick={onOpenWorldStage}>
              {copy.openWorldStage}
            </button>
            <button type="button" className="hp-word" data-testid="sea-map-open-route" onClick={onOpenRoute}>
              {copy.openRoutePlanner}
            </button>
            <button type="button" className="hp-word" data-testid="sea-map-open-straits" onClick={onOpenStraits}>
              {copy.openStraitsWatch}
            </button>
            <button type="button" className="hp-word" data-testid="sea-map-refresh" disabled={loading} onClick={() => void loadAll()}>
              {copy.refresh}
            </button>
          </div>
        </>
      }
    >
      <PageSection title={copy.warningsSection} note={copy.warningsSectionNote} testId="sea-map-warnings-section">
        <div className="hp-chips" role="group" aria-label={copy.regionsAria}>
          {REGIONS.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={region === r}
              data-testid={`sea-map-region-${r}`}
              onClick={() => {
                setRegion(r);
                setIndex(0);
              }}
            >
              {copy.regions[r]}
            </button>
          ))}
        </div>

        {!currentWarning ? (
          <p data-testid="sea-map-no-warnings">{ warningsOk ? copy.noWarningsInRegion : copy.leadUnread }</p>
        ) : (
          <div data-testid="sea-map-active-warning">
            <div className="hp-row" style={{ marginBottom: '12px' }}>
              <button
                type="button"
                className="hp-word"
                data-testid="sea-map-prev-warning"
                disabled={filteredWarnings.length <= 1}
                onClick={() => setIndex((i) => (i - 1 + filteredWarnings.length) % filteredWarnings.length)}
              >
                {copy.prevWarning}
              </button>
              <span>{copy.counterOf(safeIdx + 1, filteredWarnings.length)}</span>
              <button
                type="button"
                className="hp-word"
                data-testid="sea-map-next-warning"
                disabled={filteredWarnings.length <= 1}
                onClick={() => setIndex((i) => (i + 1) % filteredWarnings.length)}
              >
                {copy.nextWarning}
              </button>
            </div>

            <div className="hp-paper">
              <strong>{`${currentWarning.navarea} · ${currentWarning.title}`}</strong>
              {currentWarning.rawText}
            </div>

            <PageRows
              rows={[
                {
                  name: copy.coordinatesLabel,
                  value:
                    currentWarning.positions.length > 0
                      ? currentWarning.positions
                          .slice(0, 3)
                          .map((p) => positionLabel(p.lat, p.lon))
                          .join(' · ')
                      : copy.navareaOnlyCoordinate,
                },
                {
                  name: copy.issuedAtLabel,
                  value: currentWarning.issuedUtc ? currentWarning.issuedUtc.slice(0, 16).replace('T', ' ') : copy.statusUnknown,
                },
                { name: copy.issuerLabel, value: currentWarning.issuer },
              ]}
            />

            <div className="hp-row" style={{ marginTop: '8px' }}>
              <a className="hp-word" href={currentWarning.rawTextUrl} target="_blank" rel="noreferrer">
                {copy.officialBulletin}
              </a>
            </div>
          </div>
        )}

        {filteredWarnings.length > 1 && (
          <>
            <h3>{copy.allWarningsHeading(filteredWarnings.length)}</h3>
            <ol className="hp-list" data-testid="sea-map-warning-list">
              {filteredWarnings.slice(0, 20).map((w, idx) => (
                <li key={w.id} aria-current={idx === safeIdx || undefined}>
                  <button type="button" className="hp-word" onClick={() => setIndex(idx)}>
                    {`${w.navarea} · ${w.title}`}
                  </button>
                  <small>
                    {w.positions.length > 0
                      ? positionLabel(w.positions[0]!.lat, w.positions[0]!.lon)
                      : copy.navareaOnlyCoordinate}
                  </small>
                </li>
              ))}
            </ol>
          </>
        )}
      </PageSection>

      <PageSection title={copy.cyclonesSection} note={copy.cyclonesNote} testId="sea-map-cyclones">
        {cyclones.status === 'unknown' ? (
          <p>{copy.cyclonesUnknown}</p>
        ) : cyclones.storms.length === 0 ? (
          <p>{copy.cyclonesNone}</p>
        ) : (
          <ul className="hp-list">
            {cyclones.storms.map((storm) => {
              const latestPt = storm.position ?? storm.geometry?.track.at(-1) ?? null;
              const windKn = storm.maxWindKmh !== null ? storm.maxWindKmh / 1.852 : null;
              return (
                <li key={`${storm.eventId}-${storm.episodeId}`} data-urgent>
                  <h3>{storm.name}</h3>
                  <p>{copy.cycloneWind(windKn)}</p>
                  {isPlace(latestPt) && <small>{positionLabel(latestPt[1], latestPt[0])}</small>}
                </li>
              );
            })}
          </ul>
        )}
      </PageSection>

      <PageSection title={copy.layersSection} note={copy.layersNote} testId="sea-map-layers">
        <PageRows
          rows={[
            {
              name: copy.layerNavWarnings,
              value: warningsOk ? copy.activeCount(warnings.length) : copy.statusUnknown,
            },
            {
              name: copy.layerCyclones,
              value:
                cyclones.status === 'ok'
                  ? `${copy.activeCount(cyclones.storms.length)}${cyclones.stale ? ` (${copy.statusStale})` : ''}`
                  : copy.statusUnknown,
            },
            {
              name: copy.layerWaves,
              note: waveSource?.attribution || null,
              value: waveSource ? `${waveSource.model}${waveSource.stale ? ` (${copy.statusStale})` : ''}` : copy.statusNoWeather,
            },
            {
              name: copy.layerWind,
              note: windSource?.attribution || null,
              value: windSource ? `${windSource.model}${windSource.stale ? ` (${copy.statusStale})` : ''}` : copy.statusNoWeather,
            },
            {
              name: copy.layerAis,
              value: traffic ? `${traffic.vessel_count} (${localizeFeedModeLabel(traffic.source_mode, locale)})` : copy.statusUnknown,
            },
          ]}
        />
      </PageSection>
    </HorizonPage>
  );
}
