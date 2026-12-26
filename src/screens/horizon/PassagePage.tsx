/**
 * Route Planner on the Horizon design (`K5.12` `rota` / `globe`).
 *
 * Stands on `HorizonPage` (`HorizonSea` single WebGL canvas — zero second globe), plots the land-free
 * maritime track between two ports, samples real wave/wind forecast grids along `route.pathCoords`
 * (or shows `"Hava verisi yok"` / user-named assumption honestly), checks under-keel clearance only
 * when ship draught is verified, and opens the full interactive MapLibre `PassageSimulatorShell` on demand.
 */
import { useEffect, useMemo, useState } from 'react';
import { hasKnownDraft } from '../../components/route/vesselDraft';
import type { VerifiedImoVessel } from '../../data/imoVesselsRegistry';
import { getPortByUnlocode, searchMaritimePortsDynamic, type MaritimePort } from '../../data/portsRegistry';
import type { WaveGridFile, WindGridFile } from '../../domain/seaLayers/grid';
import { useI18n } from '../../i18n';
import type { ComputedSeaRoute } from '../../routing/maritimeSeaRouter';
import type { RouteState } from '../../routing/noSeaRoute';
import { positionLabel, type SeaPlace } from '../../sea/useSeaHere';
import { fetchWaveGrid, fetchWindGrid } from '../../world/data/seaGrid';
import { sampleRouteForecastProfile } from '../../world/route/routeForecastProfile';
import type { RouteWeatherReading } from '../../world/route/routeWeather';
import { takesOwnLimits, type OwnPortLimits } from '../../domain/ports/ownPortLimits';
import { PortLimitsForm } from './PortLimitsForm';
import { HorizonPage, PageField, PageRows, PageSection } from './HorizonPage';
import { PortField } from './PortField';
import { PASSAGE_COPY, type PassageCopy } from './passageCopy';
import { useHorizonWords } from './words';

/** The licence of the coastline the route is drawn around asks for this line, the same in every language. */
const COAST_CREDIT = '© OpenStreetMap contributors (ODbL)';
/** Nearer than this the end of the line is the port's own basin or roads. */
const ASHORE_WORTH_SAYING_NM = 5;

async function resolvePort(code: string): Promise<MaritimePort | null> {
  return (
    getPortByUnlocode(code) ??
    (await searchMaritimePortsDynamic(code).catch(() => [])).find((p) => p.unlocode === code) ??
    null
  );
}

function TrackProfileSvg({
  route,
  waveSamples,
  progressRatio,
  copy,
}: {
  readonly route: ComputedSeaRoute;
  readonly waveSamples: ReadonlyArray<{ readonly ratio: number; readonly waveM: number | null }>;
  readonly progressRatio: number;
  readonly copy: PassageCopy;
}) {
  const bathy = route.bathymetryProfile;
  if (bathy.length < 2) return null;
  const w = 360;
  const h = 84;
  const pad = 6;
  const depths = bathy.map((b) => b.seabedDepthMeters);
  const minDepth = Math.min(...depths);
  const maxDepth = Math.max(minDepth + 1, ...depths);
  const xOf = (ratio: number) => pad + Math.max(0, Math.min(1, ratio)) * (w - 2 * pad);
  const yDepth = (d: number) => pad + ((d - minDepth) / (maxDepth - minDepth)) * (h - 2 * pad);
  const depthPath = bathy
    .map((b, i) => `${i === 0 ? 'M' : 'L'}${xOf(b.progressRatio).toFixed(1)} ${yDepth(b.seabedDepthMeters).toFixed(1)}`)
    .join(' ');

  const knownWaves = waveSamples.filter((s): s is { ratio: number; waveM: number } => s.waveM !== null);
  const peakWave = knownWaves.length > 0 ? Math.max(...knownWaves.map((s) => s.waveM)) : null;
  const maxWaveScale = Math.max(1, peakWave ?? 1);
  const yWave = (m: number) => h - pad - (m / maxWaveScale) * (h * 0.45);
  const wavePath =
    knownWaves.length >= 2
      ? knownWaves.map((s, i) => `${i === 0 ? 'M' : 'L'}${xOf(s.ratio).toFixed(1)} ${yWave(s.waveM).toFixed(1)}`).join(' ')
      : null;

  const cursorX = xOf(progressRatio).toFixed(1);
  const depthRange = `${minDepth.toFixed(1)}–${maxDepth.toFixed(1)} ${copy.units.m}`;
  const wavePeakLabel = peakWave !== null ? `${peakWave.toFixed(2)} ${copy.units.m}` : copy.chartNoWaveForecast;

  return (
    <figure style={{ margin: '0 0 16px' }} data-testid="passage-wave-depth-chart">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={copy.chartAria}
        preserveAspectRatio="none"
        style={{ display: 'block', width: '100%', height: '84px', borderBottom: '1px solid var(--hp-line)' }}
      >
        <path d={depthPath} fill="none" stroke="var(--hp-quiet)" strokeWidth="1.8" vectorEffect="non-scaling-stroke" />
        {wavePath && (
          <path d={wavePath} fill="none" stroke="var(--hp-live)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        )}
        <line
          x1={cursorX}
          y1={0}
          x2={cursorX}
          y2={h}
          stroke="var(--hp-warn)"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <small>{copy.chartCaption(depthRange, wavePeakLabel)}</small>
    </figure>
  );
}

export function PassagePage({
  place,
  origin,
  destination,
  route,
  routeState = 'ready',
  vessel,
  fleet,
  speedKnots,
  windOverrideKnots,
  weather,
  offlineMode,
  onSelectOrigin,
  onSelectDestination,
  onPortLimits,
  onSelectVessel,
  onChangeSpeed,
  onChangeWindOverride,
  onOpenLiveMap,
  onOpenKahin,
  onOpenAlternatives,
  onOpenSafety,
  onOpenFuel,
  onOpenLog,
  onBack,
}: {
  readonly place: SeaPlace | null;
  readonly origin: MaritimePort | null;
  readonly destination: MaritimePort | null;
  readonly route: ComputedSeaRoute | null;
  readonly routeState?: RouteState;
  readonly vessel: VerifiedImoVessel | null;
  readonly fleet: readonly VerifiedImoVessel[];
  readonly speedKnots: number;
  readonly windOverrideKnots: number | null;
  readonly weather: RouteWeatherReading;
  readonly offlineMode: boolean;
  readonly onSelectOrigin: (port: MaritimePort) => void;
  readonly onSelectDestination: (port: MaritimePort) => void;
  /** Keeps, or with `null` forgets, the limits the user wrote for a port without a record. */
  readonly onPortLimits: (unlocode: string, limits: OwnPortLimits | null) => void;
  readonly onSelectVessel: (vessel: VerifiedImoVessel | null) => void;
  readonly onChangeSpeed: (knots: number | null) => void;
  readonly onChangeWindOverride: (knots: number | null) => void;
  readonly onOpenLiveMap: () => void;
  readonly onOpenKahin: () => void;
  readonly onOpenAlternatives: () => void;
  readonly onOpenSafety: () => void;
  readonly onOpenFuel: () => void;
  readonly onOpenLog: () => void;
  readonly onBack: () => void;
}) {
  const { intlLocale } = useI18n();
  const copy = useHorizonWords('passage', PASSAGE_COPY);

  const [progressPct, setProgressPct] = useState(0);
  const [speedDraft, setSpeedDraft] = useState(() => String(speedKnots));
  const [windDraft, setWindDraft] = useState(() => (windOverrideKnots === null ? '' : String(windOverrideKnots)));
  const [waveFile, setWaveFile] = useState<WaveGridFile | null>(null);
  const [windFile, setWindFile] = useState<WindGridFile | null>(null);

  useEffect(() => {
    setSpeedDraft(String(speedKnots));
  }, [speedKnots]);

  useEffect(() => {
    setWindDraft(windOverrideKnots === null ? '' : String(windOverrideKnots));
  }, [windOverrideKnots]);

  useEffect(() => {
    if (offlineMode) {
      setWaveFile(null);
      setWindFile(null);
      return;
    }
    const ctrl = new AbortController();
    void Promise.all([fetchWaveGrid(ctrl.signal), fetchWindGrid(ctrl.signal)]).then(([waves, winds]) => {
      if (ctrl.signal.aborted) return;
      setWaveFile(waves.status === 'ok' ? waves.file : null);
      setWindFile(winds.status === 'ok' ? winds.file : null);
    });
    return () => ctrl.abort();
  }, [offlineMode]);

  const samePort = Boolean(origin && destination && origin.unlocode === destination.unlocode);
  const ports = Boolean(origin && destination && !samePort);
  const routed = Boolean(route) && ports;
  const draftKnown = hasKnownDraft(vessel);
  const loaKnown = Boolean(vessel && vessel.loaMeters > 5);

  const forecastProfile = useMemo(() => {
    if (!routed || !route) return [];
    return sampleRouteForecastProfile({
      pathCoords: route.pathCoords,
      totalDistanceNm: route.totalDistanceNm,
      speedKnots,
      waveFile,
      windFile,
      startMs: Date.now(),
      samples: 25,
    });
  }, [routed, route, speedKnots, waveFile, windFile]);

  const progressRatio = Math.max(0, Math.min(1, progressPct / 100));

  const scrubbedCoord = useMemo((): [number, number] | null => {
    if (!routed || !route || route.pathCoords.length === 0) return null;
    const idx = Math.min(route.pathCoords.length - 1, Math.round(progressRatio * (route.pathCoords.length - 1)));
    return route.pathCoords[idx] ?? null;
  }, [routed, route, progressRatio]);

  const scrubbedPlace: SeaPlace | null = useMemo(() => {
    if (scrubbedCoord && route) {
      return {
        lat: scrubbedCoord[1],
        lon: scrubbedCoord[0],
        name: `${route.origin.name} → ${route.destination.name}`,
      };
    }
    if (origin) return { lat: origin.lat, lon: origin.lon, name: origin.name };
    if (destination) return { lat: destination.lat, lon: destination.lon, name: destination.name };
    return place;
  }, [scrubbedCoord, route, origin, destination, place]);

  const scrubbedBathy = useMemo(() => {
    if (!routed || !route || route.bathymetryProfile.length === 0) return null;
    const idx = Math.min(
      route.bathymetryProfile.length - 1,
      Math.round(progressRatio * (route.bathymetryProfile.length - 1))
    );
    return route.bathymetryProfile[idx] ?? null;
  }, [routed, route, progressRatio]);

  const scrubbedForecast = useMemo(() => {
    if (forecastProfile.length === 0) return null;
    const idx = Math.min(forecastProfile.length - 1, Math.round(progressRatio * (forecastProfile.length - 1)));
    return forecastProfile[idx] ?? null;
  }, [forecastProfile, progressRatio]);

  const shoalSample = useMemo(() => {
    if (!routed || !route || !draftKnown || route.bathymetryProfile.length === 0) return null;
    return route.bathymetryProfile.reduce((worst, cur) => (cur.netUkcMeters < worst.netUkcMeters ? cur : worst));
  }, [routed, route, draftKnown]);

  const n = (val: number, digits = 1) => val.toLocaleString(intlLocale, { maximumFractionDigits: digits });
  const straitsText =
    routed && route && route.chokepointsTransited.length > 0
      ? route.chokepointsTransited.join(', ')
      : copy.summaryOpenSea;

  const title =
    routed && route
      ? copy.headline(n(route.totalDistanceNm, 1), n(route.estimatedHours, 1))
      : ports && routeState !== 'ready'
        ? { calculating: copy.calculatingTitle, 'no-sea-route': copy.noSeaRouteTitle, failed: copy.routeFailedTitle }[routeState]
        : copy.askTitle;

  const leadText =
    routed && route
      ? draftKnown && shoalSample
        ? copy.leadWithUkc(straitsText, n(shoalSample.netUkcMeters, 2), weather.statusText)
        : draftKnown && route.bathymetryProfile.length === 0
          ? copy.leadNoDepth(straitsText, weather.statusText)
          : copy.leadNoDraft(straitsText, weather.statusText)
      : ports && routeState !== 'ready'
        ? { calculating: copy.calculatingLead, 'no-sea-route': copy.noSeaRouteLead, failed: copy.routeFailedLead }[routeState]
        : copy.askLead;
  const warnsOfRoute = ports && !routed && (routeState === 'no-sea-route' || routeState === 'failed');
  const ashoreNm = routed && route ? (route.networkGapNm ?? 0) : 0;

  const handlePortPick = (which: 'origin' | 'dest', code: string) => {
    void resolvePort(code).then((p) => {
      if (!p) return;
      if (which === 'origin') onSelectOrigin(p);
      else onSelectDestination(p);
    });
  };

  const pointWaveText =
    scrubbedForecast?.waveM !== null && scrubbedForecast?.waveM !== undefined
      ? `${n(scrubbedForecast.waveM, 2)} ${copy.units.m}`
      : weather.waveHeightMeters !== null
        ? `${n(weather.waveHeightMeters, 2)} ${copy.units.m} (${weather.statusText})`
        : copy.noWeather;

  const pointWindText =
    scrubbedForecast?.windKn !== null && scrubbedForecast?.windKn !== undefined
      ? `${n(scrubbedForecast.windKn, 1)} ${copy.units.kn}${scrubbedForecast.windFromDeg !== null ? ` · ${scrubbedForecast.windFromDeg}°` : ''}`
      : weather.windSpeedKnots !== null
        ? `${n(weather.windSpeedKnots, 1)} ${copy.units.kn} (${weather.statusText})`
        : copy.noWeather;

  return (
    <HorizonPage
      testId="passage-page"
      screen="globe"
      title={title}
      place={scrubbedPlace}
      onBack={onBack}
      lead={
        <>
          <p data-testid="passage-lead" role={warnsOfRoute ? 'alert' : undefined}>
            {leadText}
          </p>
          {ashoreNm > ASHORE_WORTH_SAYING_NM && <p data-testid="passage-ashore">{copy.ashoreNote(n(ashoreNm, 0))}</p>}
          <div className="hp-row">
            <button
              type="button"
              className="hp-act"
              data-testid="passage-open-live-map"
              disabled={!routed}
              onClick={onOpenLiveMap}
            >
              {copy.openLiveMap}
            </button>
            <button type="button" className="hp-word" data-testid="passage-open-kahin" onClick={onOpenKahin}>
              {copy.openKahin}
            </button>
          </div>
        </>
      }
    >
      <PageSection
        title={copy.portsSection}
        note={samePort ? <span role="alert">{copy.samePortAlert}</span> : copy.portsSectionNote}
        testId="passage-ports-section"
      >
        <div className="hp-form">
          <PortField
            name={copy.originLabel}
            hint={copy.portHint}
            code={origin ? `${origin.name} (${origin.unlocode})` : ''}
            testId="passage-origin"
            onCode={(code) => handlePortPick('origin', code)}
          />
          <PortField
            name={copy.destLabel}
            hint={copy.portHint}
            code={destination ? `${destination.name} (${destination.unlocode})` : ''}
            testId="passage-dest"
            onCode={(code) => handlePortPick('dest', code)}
          />
          <PageField name={copy.shipLabel}>
            <select
              data-testid="passage-ship"
              value={vessel?.imo ?? ''}
              onChange={(e) => {
                const imo = e.target.value;
                onSelectVessel(imo ? (fleet.find((v) => v.imo === imo) ?? null) : null);
              }}
            >
              <option value="">{copy.shipNone}</option>
              {fleet.map((v) => (
                <option key={v.imo} value={v.imo}>
                  {`${v.name} (IMO ${v.imo})`}
                </option>
              ))}
            </select>
          </PageField>
          <PageField name={copy.speedLabel}>
            <input
              type="number"
              min={4}
              max={45}
              step="0.5"
              data-testid="passage-speed"
              value={speedDraft}
              onChange={(e) => {
                const raw = e.target.value;
                setSpeedDraft(raw);
                const parsed = Number(raw);
                if (Number.isFinite(parsed) && parsed >= 4 && parsed <= 45) {
                  onChangeSpeed(parsed);
                }
              }}
            />
          </PageField>
          <PageField name={copy.windAssumptionLabel}>
            <input
              type="number"
              min={0}
              max={80}
              step="1"
              data-testid="passage-wind-override"
              placeholder={copy.windAssumptionHint}
              value={windDraft}
              onChange={(e) => {
                const raw = e.target.value.trim();
                setWindDraft(e.target.value);
                if (!raw) {
                  onChangeWindOverride(null);
                  return;
                }
                const parsed = Number(raw);
                if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 80) {
                  onChangeWindOverride(parsed);
                }
              }}
            />
          </PageField>
        </div>
        <div className="hp-row">
          {origin && destination && (
            <button
              type="button"
              className="hp-word"
              data-testid="passage-swap-ports"
              onClick={() => {
                const prevOrigin = origin;
                onSelectOrigin(destination);
                onSelectDestination(prevOrigin);
              }}
            >
              {copy.swapPorts}
            </button>
          )}
          {windOverrideKnots !== null && (
            <button
              type="button"
              className="hp-word"
              data-testid="passage-clear-weather"
              onClick={() => {
                setWindDraft('');
                onChangeWindOverride(null);
              }}
            >
              {copy.clearAssumption}
            </button>
          )}
        </div>
        {[origin, destination === origin ? null : destination].map(
          (port) =>
            port &&
            takesOwnLimits(port) && (
              <PortLimitsForm
                key={port.unlocode}
                port={port}
                copy={copy.ownPort}
                metres={(m) => n(m, 1)}
                onSave={(limits) => onPortLimits(port.unlocode, limits)}
              />
            )
        )}
      </PageSection>

      {routed && route && (
        <>
          <PageSection
            title={copy.profileSection}
            note={copy.profileSectionNote(weather.statusText)}
            testId="passage-profile-section"
          >
            <TrackProfileSvg route={route} waveSamples={forecastProfile} progressRatio={progressRatio} copy={copy} />

            <div className="hp-form">
              <PageField
                name={copy.scrubLabel(
                  n(route.totalDistanceNm * progressRatio, 1),
                  n(route.totalDistanceNm, 1)
                )}
              >
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  data-testid="passage-progress-slider"
                  value={progressPct}
                  onChange={(e) => setProgressPct(Number(e.target.value))}
                />
              </PageField>
            </div>

            <div className="hp-chips" role="group" aria-label={copy.profileSection}>
              {[0, 25, 50, 75, 100].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  aria-pressed={progressPct === pct}
                  data-testid={`passage-milestone-${pct}`}
                  onClick={() => setProgressPct(pct)}
                >
                  {`${pct}%`}
                </button>
              ))}
            </div>

            {shoalSample && (
              <div className="hp-row" style={{ marginBottom: '12px' }}>
                <button
                  type="button"
                  className="hp-word"
                  data-testid="passage-jump-shoal"
                  onClick={() => setProgressPct(Math.round(shoalSample.progressRatio * 100))}
                >
                  {copy.jumpShoal(n(shoalSample.netUkcMeters, 2))}
                </button>
              </div>
            )}

            <PageRows
              rows={[
                {
                  name: copy.atPointPosition,
                  value: scrubbedCoord ? positionLabel(scrubbedCoord[1], scrubbedCoord[0]) : '—',
                },
                {
                  name: copy.atPointDepth,
                  value: scrubbedBathy
                    ? `${n(scrubbedBathy.seabedDepthMeters, 1)} ${copy.units.m}`
                    : routed
                      ? copy.depthUnknownUkc
                      : '—',
                },
                {
                  name: copy.atPointUkc,
                  value:
                    draftKnown && scrubbedBathy ? (
                      <span className={scrubbedBathy.shoalingRisk !== 'safe' ? 'hp-late' : undefined}>
                        {`${n(scrubbedBathy.netUkcMeters, 2)} ${copy.units.m}`}
                      </span>
                    ) : (
                      draftKnown && routed ? copy.depthUnknownUkc : copy.draftUnknownUkc
                    ),
                },
                { name: copy.atPointWave, value: pointWaveText },
                { name: copy.atPointWind, value: pointWindText },
              ]}
            />
          </PageSection>

          <PageSection title={copy.summarySection} testId="passage-summary-section">
            <PageRows
              rows={[
                {
                  name: copy.summaryDistance,
                  note: copy.summaryDirectNote(n(route.haversineDistanceNm, 1), n(route.detourRatio, 2)),
                  value: `${n(route.totalDistanceNm, 1)} ${copy.units.nm}`,
                },
                { name: copy.summaryDuration, value: `${n(route.estimatedHours, 1)} ${copy.units.hours}` },
                { name: copy.summaryStraits, value: straitsText },
                {
                  name: copy.summaryTurningBasin,
                  value: loaKnown ? `${n(route.destinationTurningBasin.diameterMeters, 0)} ${copy.units.m}` : copy.summaryShipUnknown,
                },
                {
                  name: copy.summaryWeatherBasis,
                  note: weather.kind === 'live' ? weather.sourceLabel : null,
                  value: <span data-testid="passage-weather-basis">{weather.statusText}</span>,
                },
              ]}
            />
            <small data-testid="passage-coast-source">{COAST_CREDIT}</small>
            <div className="hp-row" style={{ marginTop: '12px' }}>
              <button type="button" className="hp-word" data-testid="passage-open-alternatives" onClick={onOpenAlternatives}>
                {copy.openAlternatives}
              </button>
              <button type="button" className="hp-word" data-testid="passage-open-safety" onClick={onOpenSafety}>
                {copy.openSafety}
              </button>
              <button type="button" className="hp-word" data-testid="passage-open-fuel" onClick={onOpenFuel}>
                {copy.openFuel}
              </button>
              <button type="button" className="hp-word" data-testid="passage-open-log" onClick={onOpenLog}>
                {copy.openLogbook}
              </button>
            </div>
          </PageSection>
        </>
      )}
    </HorizonPage>
  );
}
