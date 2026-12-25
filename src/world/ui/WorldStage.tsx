/**
 * The world stage (tek dünya Phase 1.6), behind `world_stage`: the planet, the live ships, and
 * one flight down to a ship. Back flies back. It replaces nothing while the flag is off.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { getActiveLocale, pickLocaleText } from '../../i18n/activeLocale';
import { formatFluent } from '../../i18n/fluentEngine';
import { readBrowserFeatureFlags } from '../../domain/flags/featureFlags';
import { HorizonSea } from '../../sea/HorizonSea';
import { UNKNOWN_SEA } from '../../sea/forecast';
import { connectStopHistory } from '../camera/history';
import type { StopCamera, WorldStop } from '../camera/stops';
import {
  cameraFromScaleValue,
  createDescentController,
  CROSSFADE_START,
  DESCENT_MS,
  DESCENT_PITCH_DEG,
  mapHorizonShare,
  seaCrossfadeOpacity,
  type DescentSnapshot,
} from '../descent';
import { fetchWaveGrid, fetchWindGrid, waveHeightAt, type SeaGrid } from '../data/seaGrid';
import type { StageShip } from '../data/ships';
import { useStageShips } from '../data/useStageShips';
import { viewToAsk } from '../../services/viewShips';
import { fetchStraits, type Strait } from '../data/straits';
import { drawStraits } from '../layers/straits';
import { StraitList } from './StraitList';
import { fetchCyclones, type Cyclones } from '../data/cyclones';
import { drawCyclones } from '../layers/cyclones';
import { StormList } from './StormList';
import { fetchGhostLights, type GhostLightDetection, type GhostLightFeed } from '../data/ghostLights';
import { drawGhostLights, GHOST_LIGHTS_CORE_LAYER } from '../layers/ghostLights';
import { GhostLightPanel } from './GhostLightPanel';
import {
  appendStageShipsToRollingBuffer,
  combinePackAndLiveGnssSafety,
  fetchGnssSafetyFeed,
  type GnssSafetyFeedState,
} from '../data/gnssSafety';
import { drawGnssSafetyCells } from '../layers/gnssSafety';
import { GnssSafetyNote } from './GnssSafetyNote';
import type { GnssAisObservation } from '../../domain/gnss';
import { fetchPorts, type Port } from '../data/ports';
import { portView, type PortShape } from '../data/portShape';
import { PortSheet } from './PortSheet';
import { drawPorts } from '../layers/ports';
import { PortSearch } from './PortSearch';
import { WorldMenu } from './WorldMenu';
import { FindShip, type FoundFix } from './FindShip';
import { keepAsked, wasAsked } from '../data/findShip';
import { fetchMyShips, type MyShip } from '../data/myShips';
import { openingSentence } from '../sentence';
import { createFlights, FLIGHT_MS } from '../flight';
import { hullPolygon, hullZoom, wakeLine } from '../layers/hull';
import { inside, regionCounts, shipState, type Box } from '../region';
import { RegionFacts } from './RegionFacts';
import { createOwnModelLayer, type OwnModelLayer } from '../../naval/realShip/ownModelLayer';
import type { OwnModel } from '../../naval/realShip/ownModel';
import { shipLook } from '../../naval/realShip/shipLook';
import { ShipList } from './ShipList';
import { ShipSheet } from './ShipSheet';
import { ShipTime, type ShipView } from './ShipTime';
import { cellLines } from './cellLines';
import { MeasuredNote } from './MeasuredNote';
import { DayTour } from './DayTour';
import { HeightScale } from './HeightScale';
import { ShipRoute } from './ShipRoute';
import type { KahinArrivalPort } from '../../sea/kahinSea';
import { WorldTimeBar } from './WorldTimeBar';
import { mountLayers, type LayerStack } from '../layers/layer';
import { createQualityLadder } from '../layers/quality';
import { computePhysicalSolarAngleCore } from '../../three/solarAngle';
import { createGroundLayer } from '../layers/ground';
import { createMeasuredPortLayer, measuredPort, type MeasuredPortLayer } from '../layers/measuredPort';
import type { PortManifest } from '../port/pack';
import { createSunLayer, daylightAt } from '../layers/sun';
import { createWindLayer, windAt, type Bracket, type WindLayer } from '../layers/wind';
import { createWaveLayer, type WaveLayer } from '../layers/waves';
import { worldClock } from '../time/worldTime';
import { windFromUv, type WaveGridFile, type WindGridFile } from '../../domain/seaLayers/grid';
import { mountWorldMap } from '../mapHost';
import './stage.css';
import '../../styles/sea-palette.css';
import { keepLightChoice, lightAt, paintMapLight, readLightChoice, type LightChoice } from '../light';

// The speaking sea and the Core behind it load when they are first opened.
const CoreSea = lazy(() => import('./CoreSea'));

const PLANET: WorldStop = { kind: 'planet', id: null, camera: { lon: 27, lat: 30, zoom: 1.6, pitch: 0, bearing: 0 } };

const shipStop = (ship: StageShip): WorldStop => ({
  kind: 'ship',
  id: ship.mmsi,
  camera: { lon: ship.lon, lat: ship.lat, zoom: hullZoom(ship, Math.min(window.innerWidth, window.innerHeight)), pitch: 60, bearing: (ship.headingDeg ?? 0) + 50 },
});

const portStop = (port: Port): WorldStop => ({
  kind: 'port',
  id: port.unlocode,
  // A port that stands on the map in full is seen from its quays; any other from above.
  camera: measuredPort(port.unlocode)?.view ?? { ...portView(port), pitch: 0, bearing: 0 },
});

const regionStop = (lon: number, lat: number): WorldStop => ({
  kind: 'region',
  id: `${lat.toFixed(2)},${lon.toFixed(2)}`,
  camera: { lon, lat, zoom: 6.5, pitch: 0, bearing: 0 },
});

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

const COARSE_FADE: maplibregl.ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 8, 1, 11, 0];

function stageStyle(origin: string): maplibregl.StyleSpecification {
  return {
    version: 8,
    projection: { type: 'globe' },
    sources: {
      // The shipped archive has zoom 6 tiles for Europe only; stopping at 5 keeps every coast.
      // The API route answers Range requests; the static file does not in production.
      base: { type: 'vector', tiles: [`pmtiles://${origin}/api/tiles/basemap.pmtiles/{z}/{x}/{y}`], maxzoom: 5 },
      ships: { type: 'geojson', data: EMPTY },
      wakes: { type: 'geojson', lineMetrics: true, data: EMPTY },
      hull: { type: 'geojson', data: EMPTY },
      harbour: { type: 'geojson', data: EMPTY },
      track: { type: 'geojson', data: EMPTY },
      mist: { type: 'geojson', data: EMPTY },
    },
    layers: [
      { id: 'sea', type: 'background', paint: { 'background-color': '#071729' } },
      // The coast is too coarse to hold up close (it would put ships on land), so it fades out; port
      // geometry is Phase 4.
      { id: 'land', type: 'fill', source: 'base', 'source-layer': 'land', paint: { 'fill-color': '#0c2033', 'fill-opacity': COARSE_FADE } },
      { id: 'coast-light', type: 'line', source: 'base', 'source-layer': 'coastline', paint: { 'line-color': '#2b5873', 'line-width': 7, 'line-blur': 6, 'line-opacity': COARSE_FADE } },
      { id: 'coast', type: 'line', source: 'base', 'source-layer': 'coastline', paint: { 'line-color': '#2b5873', 'line-width': 1, 'line-opacity': COARSE_FADE } },
      // The harbour's water and works, where published (OpenStreetMap).
      { id: 'harbour-water', type: 'fill', source: 'harbour', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': ['match', ['get', 'kind'], 'anchorage', '#fbbf24', 'basin', '#38bdf8', '#a9bccb'], 'fill-opacity': ['match', ['get', 'kind'], ['anchorage', 'basin'], 0.08, 0.3] } },
      { id: 'harbour-line', type: 'line', source: 'harbour', paint: { 'line-color': ['match', ['get', 'kind'], 'coast', '#2b5873', 'anchorage', '#fbbf24', 'basin', '#38bdf8', '#e8f4f8'], 'line-width': 1.2, 'line-opacity': ['match', ['get', 'kind'], ['anchorage', 'basin'], 0.4, 0.85] } },
      // Where one ship has been (recorded fixes) and how far its forecast may miss (measured p90).
      { id: 'mist', type: 'fill', source: 'mist', paint: { 'fill-color': '#9fe8df', 'fill-opacity': 0.16 } },
      { id: 'mist-centre', type: 'circle', source: 'mist', filter: ['==', ['geometry-type'], 'Point'], maxzoom: 12, paint: { 'circle-color': '#9fe8df', 'circle-radius': 4 } },
      { id: 'track', type: 'line', source: 'track', paint: { 'line-color': '#eef3f7', 'line-width': 1, 'line-opacity': 0.6 } },
      { id: 'wakes', type: 'line', source: 'wakes', minzoom: 5, paint: { 'line-width': 2, 'line-gradient': ['interpolate', ['linear'], ['line-progress'], 0, 'rgba(87,224,210,0)', 1, 'rgba(238,243,247,0.8)'] } },
      // A moving ship is a solid point, a waiting one a hollow ring, unknown speed a dim point.
      {
        id: 'ships',
        type: 'circle',
        source: 'ships',
        paint: {
          'circle-color': '#57e0d2',
          'circle-radius': ['match', ['get', 'state'], 'waiting', 3.5, 'unknown', 2.5, 3],
          // Close by, the outline takes over from the point; a ship without one keeps its point.
          'circle-opacity': ['interpolate', ['linear'], ['zoom'], 14, ['match', ['get', 'state'], 'waiting', 0, 'unknown', 0.55, 1], 15, ['case', ['get', 'drawn'], 0, ['==', ['get', 'state'], 'waiting'], 0, 1]],
          'circle-stroke-color': '#57e0d2',
          'circle-stroke-width': ['match', ['get', 'state'], 'waiting', 1.5, 0],
          'circle-stroke-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0.8, 15, ['case', ['get', 'drawn'], 0, 0.8]],
        },
      },
      // True length and beam, flat: AIS says nothing about what stands above the water.
      { id: 'hull', type: 'fill', source: 'hull', minzoom: 12, filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#9fe8df', 'fill-opacity': ['case', ['get', 'dim'], 0.12, ['get', 'chosen'], 0.4, 0.22] } },
      { id: 'hull-line', type: 'line', source: 'hull', minzoom: 12, filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'line-color': '#9fe8df', 'line-width': ['case', ['get', 'chosen'], 2, 1], 'line-opacity': ['case', ['get', 'dim'], 0.4, 0.9] } },
      { id: 'hull-mark', type: 'circle', source: 'hull', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 9, 'circle-opacity': 0, 'circle-stroke-color': '#9fe8df', 'circle-stroke-width': 1.5, 'circle-stroke-opacity': ['case', ['get', 'dim'], 0.4, 0.9] } },
    ],
  };
}

const setData = (map: maplibregl.Map, id: string, data: GeoJSON.GeoJSON) =>
  (map.getSource(id) as maplibregl.GeoJSONSource | undefined)?.setData(data);

export function WorldStage() {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const goRef = useRef<(stop: WorldStop) => void>(() => {});
  const haltRef = useRef<() => void>(() => {});
  const shipsRef = useRef<readonly StageShip[]>([]);
  const [stop, setStop] = useState<WorldStop>(PLANET);
  const [mapReady, setMapReady] = useState(false);
  const [ground, setGround] = useState(false);
  const [measured, setMeasured] = useState<PortManifest | null>(null);
  const [waves, setWaves] = useState<SeaGrid<WaveGridFile> | null>(null);
  const [picked, setPicked] = useState<{ lon: number; lat: number } | null>(null);
  const [waveStep, setWaveStep] = useState<number | null>(null);
  const waveRef = useRef<WaveLayer | null>(null);
  const [wind, setWind] = useState<SeaGrid<WindGridFile> | null>(null);
  const [windShown, setWindShown] = useState<Bracket | null>(null);
  const windRef = useRef<WindLayer | null>(null);
  const measuredRef = useRef<MeasuredPortLayer | null>(null);
  const [myShips, setMyShips] = useState<readonly MyShip[]>([]);
  const [ports, setPorts] = useState<readonly Port[]>([]);
  const [cyclones, setCyclones] = useState<Cyclones | null>(null);
  const [straits, setStraits] = useState<readonly Strait[] | null>(null);
  const ghostLightsEnabled = useMemo(() => readBrowserFeatureFlags().sentinel1_ghost_lights, []);
  const [ghostFeed, setGhostFeed] = useState<GhostLightFeed | null>(null);
  const [selectedGhost, setSelectedGhost] = useState<GhostLightDetection | null>(null);
  const ghostDetectionsRef = useRef<readonly GhostLightDetection[]>([]);
  const gnssSafetyEnabled = useMemo(() => readBrowserFeatureFlags().gnss_safety_warning, []);
  const [gnssPackFeed, setGnssPackFeed] = useState<GnssSafetyFeedState | null>(null);
  const [gnssRollingObs, setGnssRollingObs] = useState<readonly GnssAisObservation[]>([]);
  const [view, setView] = useState<Box | null>(null);
  const ships = useStageShips(view);
  const [shipView, setShipView] = useState<ShipView | null>(null);
  const [ownModel, setOwnModel] = useState<OwnModel | null>(null);
  const modelRef = useRef<OwnModelLayer | null>(null);
  const [portShape, setPortShape] = useState<PortShape | null>(null);
  const narrow = window.innerWidth < 760;
  const [more, setMore] = useState(false);
  // Asked once, on a first visit to the planet (bare `/` or `#/world`); a link to a ship or a port goes straight there.
  const [finding, setFinding] = useState(
    () =>
      !wasAsked() &&
      (window.location.hash === '' ||
        window.location.hash === '#' ||
        window.location.hash === '#/' ||
        /^#\/world\/?$/.test(window.location.hash))
  );
  const closeFind = useCallback(() => {
    keepAsked();
    setFinding(false);
  }, []);
  const [lastFix, setLastFix] = useState<FoundFix | null>(null);
  const [sea, setSea] = useState(false);
  const [worldKahin, setWorldKahin] = useState<{
    nonce: number;
    arrivalPort: KahinArrivalPort | null;
    arrivalEtaMs: number | null;
  }>({ nonce: 0, arrivalPort: null, arrivalEtaMs: null });
  const closeSea = useCallback(() => {
    setSea(false);
    setWorldKahin((prev) => ({ ...prev, arrivalPort: null, arrivalEtaMs: null }));
  }, []);
  const [lightChoice, setLightChoice] = useState<LightChoice>(readLightChoice);
  const [sunHere, setSunHere] = useState<number>(0);
  const [clockMs, setClockMs] = useState<number>(() => worldClock.get().atMs);
  const [fovDeg, setFovDeg] = useState<number>(36.86989764584402);
  const [descent, setDescent] = useState<DescentSnapshot>({
    progress: 0,
    active: false,
    moving: false,
    seaPoint: null,
    camera: null,
  });
  const descentRef = useRef<ReturnType<typeof createDescentController> | null>(null);
  const descendToSeaRef = useRef<(pt: { lon: number; lat: number }) => void>(() => {});
  const wavesDataRef = useRef<SeaGrid<WaveGridFile> | null>(null);
  const waveStepValueRef = useRef<number | null>(null);
  wavesDataRef.current = waves;
  waveStepValueRef.current = waveStep;

  const riseFromSea = useCallback(() => {
    const reduced = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    descentRef.current?.rise(reduced ? 0 : DESCENT_MS);
  }, []);

  useEffect(() => {
    if (!descent.active || sea || finding) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') riseFromSea();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [descent.active, sea, finding, riseFromSea]);

  useEffect(() => {
    const el = container.current;
    if (!el) return;
    const host = mountWorldMap(
      el,
      () => ({ style: stageStyle(window.location.origin), center: [PLANET.camera.lon, PLANET.camera.lat], zoom: PLANET.camera.zoom, maxZoom: 19, maxPitch: DESCENT_PITCH_DEG, attributionControl: false }),
      { releaseScene: () => {}, onPixelRatio: () => {}, onContextRestored: () => {} }
    );
    const map = host.map;
    mapRef.current = map;
    const readCam = (): StopCamera => {
      const c = map?.getCenter();
      return map && c ? { lon: c.lng, lat: c.lat, zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() } : PLANET.camera;
    };
    const writeCam = (c: StopCamera) => map?.jumpTo({ center: [c.lon, c.lat], zoom: c.zoom, pitch: c.pitch, bearing: c.bearing });
    const flights = createFlights(
      {
        read: readCam,
        write: writeCam,
      },
      (step) => requestAnimationFrame(step),
      (id) => cancelAnimationFrame(id)
    );
    const descentCtrl = createDescentController(
      (snap) => {
        if (snap.camera) writeCam(snap.camera);
        setDescent(snap);
      },
      (step) => requestAnimationFrame(step),
      (id) => cancelAnimationFrame(id),
    );
    descentRef.current = descentCtrl;
    const isReducedMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    const show = (next: WorldStop, durationMs: number) => {
      descentCtrl.cancel();
      setStop(next);
      flights.fly(next.camera, isReducedMotion() ? 0 : durationMs);
    };
    const history = connectStopHistory(window, PLANET, (next) => show(next, FLIGHT_MS));
    goRef.current = history.go;
    haltRef.current = () => flights.stop();
    descendToSeaRef.current = (pt) => {
      flights.stop();
      descentCtrl.descend(readCam(), pt, worldClock.get().atMs, isReducedMotion() ? 0 : DESCENT_MS);
    };
    // A linked stop opens where it points.
    show(history.current(), 0);

    let stack: LayerStack | null = null;
    let tick: ReturnType<typeof setInterval> | null = null;
    const ladder = createQualityLadder();
    const redraw = () => {
      const nowClock = worldClock.get();
      setClockMs(nowClock.atMs);
      const c = map?.getCenter();
      if (map && c) stack?.update(nowClock, { lon: c.lng, lat: c.lat, zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() });
      setWaveStep(waveRef.current?.step() ?? null);
      setWindShown(windRef.current?.bracket() ?? null);
    };
    map?.on('load', () => {
      setFovDeg(map.getVerticalFieldOfView());
      const storedLight = readLightChoice();
      const initialWaveLook = storedLight === 'bridge' ? 'bridge' : storedLight === 'day' ? 'day' : 'dark';
      const wave = createWaveLayer('land', initialWaveLook);
      const windLayer = createWindLayer('ships');
      const measuredLayer = createMeasuredPortLayer('wakes', setMeasured);
      stack = mountLayers(map, [wave, createGroundLayer('coast-light', () => setGround(true)), createSunLayer('ships'), windLayer, measuredLayer], ladder.step(), (id, error) => console.warn(`[world] layer ${id}`, error));
      waveRef.current = wave;
      windRef.current = windLayer;
      measuredRef.current = measuredLayer;
      worldClock.goLive();
      redraw();
      const unfollow = worldClock.subscribe(redraw);
      map.once('remove', unfollow);
      tick = setInterval(() => {
        // A moved lever stays where it was put.
        if (worldClock.get().mode === 'live') worldClock.goLive();
        redraw();
      }, 60_000);
      setMapReady(true);
    });
    map?.on('render', () => ladder.frame(performance.now()));
    const look = () => {
      const centre = map?.getCenter();
      if (centre) setSunHere(computePhysicalSolarAngleCore(worldClock.get().atMs, centre.lat, centre.lng).elevationDeg);
      const b = map?.getBounds();
      if (b) setView({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() });
    };
    map?.on('moveend', look);
    map?.on('load', look);
    const unsubscribeQuality = ladder.subscribe((step) => stack?.setQuality(step));
    map?.on('click', (e) => {
      const pt = { lon: e.lngLat.lng, lat: e.lngLat.lat };
      setPicked(pt);
      const hitLayers = ['ships', 'hull', 'world-ports', GHOST_LIGHTS_CORE_LAYER].filter((id) => Boolean(map.getLayer(id)));
      if (hitLayers.length > 0 && map.queryRenderedFeatures(e.point, { layers: hitLayers }).length > 0) return;
      if (map.getLayer('land') && map.queryRenderedFeatures(e.point, { layers: ['land'] }).length > 0) return;
      if (!map.isSourceLoaded('base') && wavesDataRef.current?.status === 'ok' && waveStepValueRef.current !== null) {
        if (waveHeightAt(wavesDataRef.current.file, waveStepValueRef.current, pt.lon, pt.lat) === null) return;
      }
      descendToSeaRef.current(pt);
    });
    for (const layer of ['ships', 'hull']) map?.on('click', layer, (e) => {
      const mmsi = e.features?.[0]?.properties?.mmsi;
      const ship = shipsRef.current.find((s) => s.mmsi === mmsi);
      if (ship) history.go(shipStop(ship));
    });
    for (const layer of ['ships', 'hull']) {
      map?.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'));
      map?.on('mouseleave', layer, () => (map.getCanvas().style.cursor = ''));
    }
    map?.on('click', GHOST_LIGHTS_CORE_LAYER, (e) => {
      const id = e.features?.[0]?.properties?.id;
      const found = ghostDetectionsRef.current.find((d) => d.id === id);
      if (found) setSelectedGhost(found);
    });
    map?.on('mouseenter', GHOST_LIGHTS_CORE_LAYER, () => (map.getCanvas().style.cursor = 'pointer'));
    map?.on('mouseleave', GHOST_LIGHTS_CORE_LAYER, () => (map.getCanvas().style.cursor = ''));

    return () => {
      descentCtrl.dispose();
      descentRef.current = null;
      flights.stop();
      history.dispose();
      if (tick) clearInterval(tick);
      unsubscribeQuality();
      modelRef.current?.dispose();
      modelRef.current = null;
      stack?.dispose();
      waveRef.current = null;
      windRef.current = null;
      measuredRef.current = null;
      mapRef.current = null;
      host.release();
    };
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    const load = () => void fetchWaveGrid(abort.signal).then((next) => {
      // A failed refresh keeps the last real grid; it stops showing once the clock passes its steps.
      if (!abort.signal.aborted) setWaves((previous) => (next.status === 'unknown' && previous?.status === 'ok' ? previous : next));
    });
    load();
    const every = setInterval(load, 30 * 60_000);
    return () => {
      abort.abort();
      clearInterval(every);
    };
  }, []);

  useEffect(() => {
    if (!mapReady) return;
    waveRef.current?.setGrid(waves?.status === 'ok' ? waves.file : null);
    setWaveStep(waveRef.current?.step() ?? null);
  }, [waves, mapReady]);

  useEffect(() => {
    const abort = new AbortController();
    const load = () => void fetchWindGrid(abort.signal).then((next) => {
      if (!abort.signal.aborted) setWind((previous) => (next.status === 'unknown' && previous?.status === 'ok' ? previous : next));
    });
    load();
    const every = setInterval(load, 30 * 60_000);
    return () => {
      abort.abort();
      clearInterval(every);
    };
  }, []);

  useEffect(() => {
    if (!mapReady) return;
    // One live scene at a time: the wind stands still while the sea is open over the map.
    windRef.current?.setGrid(!sea && wind?.status === 'ok' ? wind.file : null);
    setWindShown(windRef.current?.bracket() ?? null);
  }, [wind, mapReady, sea]);

  useEffect(() => {
    const abort = new AbortController();
    const load = () => void fetchStraits(abort.signal).then((next) => {
      // A failed refresh keeps the last real counts, with their own dates.
      if (!abort.signal.aborted) setStraits((previous) => (previous?.some((s) => s.daily !== null) && !next.some((s) => s.daily !== null) ? previous : next));
    });
    load();
    const every = setInterval(load, 60 * 60_000);
    return () => {
      abort.abort();
      clearInterval(every);
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (map && mapReady && straits) drawStraits(map, straits, 'ships');
  }, [straits, mapReady]);

  useEffect(() => {
    const abort = new AbortController();
    const load = () => void fetchCyclones(abort.signal).then((next) => {
      // A failed refresh keeps the last real pack, with its own time.
      if (!abort.signal.aborted) setCyclones((previous) => (next.status === 'unknown' && previous?.status === 'ok' ? previous : next));
    });
    load();
    const every = setInterval(load, 30 * 60_000);
    return () => {
      abort.abort();
      clearInterval(every);
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (map && mapReady && cyclones) drawCyclones(map, cyclones.status === 'ok' ? cyclones.storms : [], 'ships');
  }, [cyclones, mapReady]);

  useEffect(() => {
    if (!ghostLightsEnabled) return;
    const abort = new AbortController();
    const load = () =>
      void fetchGhostLights(abort.signal).then((next) => {
        if (!abort.signal.aborted) setGhostFeed(next);
      });
    load();
    const every = setInterval(load, 60 * 60_000);
    return () => {
      abort.abort();
      clearInterval(every);
    };
  }, [ghostLightsEnabled]);

  useEffect(() => {
    if (!ghostLightsEnabled) return;
    const detections = ghostFeed?.status === 'ok' ? ghostFeed.detections : [];
    ghostDetectionsRef.current = detections;
    const map = mapRef.current;
    if (map && mapReady) drawGhostLights(map, detections, 'ships', lightChoice === 'auto' ? lightAt(sunHere) : lightChoice);
  }, [ghostLightsEnabled, ghostFeed, mapReady, lightChoice, sunHere]);

  useEffect(() => {
    if (!gnssSafetyEnabled) return;
    const abort = new AbortController();
    const load = () =>
      void fetchGnssSafetyFeed(abort.signal).then((next) => {
        if (!abort.signal.aborted) setGnssPackFeed(next);
      });
    load();
    const every = setInterval(load, 15 * 60_000);
    return () => {
      abort.abort();
      clearInterval(every);
    };
  }, [gnssSafetyEnabled]);

  useEffect(() => {
    const abort = new AbortController();
    void fetchPorts(abort.signal).then((next) => {
      if (!abort.signal.aborted) setPorts(next);
    });
    return () => abort.abort();
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (map && mapReady) drawPorts(map, ports, 'ships');
  }, [ports, mapReady]);

  const port = stop.kind === 'port' ? (ports.find((p) => p.unlocode === stop.id) ?? null) : null;

  useEffect(() => {
    let gone = false;
    void fetchMyShips().then((next) => {
      if (!gone) setMyShips(next);
    });
    return () => {
      gone = true;
    };
  }, []);

  const sentence = openingSentence({
    myShips,
    ships: ships?.status === 'ok' ? ships.ships : null,
    cyclones,
    straits,
    waves: waves?.status === 'ok' && waveStep !== null ? { file: waves.file, step: waveStep, model: waves.source.model } : null,
  });

  const pickedWind = picked && wind?.status === 'ok' && windShown ? windAt(wind.file, windShown, picked.lon, picked.lat) : null;
  const air = pickedWind ? windFromUv(pickedWind.u, pickedWind.v) : null;
  const windText = air && pickLocaleText({ tr: `${air.speedKn.toFixed(1)} kn, ${air.fromDeg}° yönünden`, en: `${air.speedKn.toFixed(1)} kn from ${air.fromDeg}°` });
  const pickedHeight = picked && waves?.status === 'ok' && waveStep !== null ? waveHeightAt(waves.file, waveStep, picked.lon, picked.lat) : null;

  const list = useMemo(() => (ships?.status === 'ok' ? ships.ships : []), [ships]);
  useEffect(() => {
    if (!gnssSafetyEnabled || list.length === 0) return;
    setGnssRollingObs((prev) => appendStageShipsToRollingBuffer(prev, list, worldClock.get().atMs));
  }, [gnssSafetyEnabled, list]);
  const gnssFeed = useMemo(
    () =>
      gnssSafetyEnabled
        ? combinePackAndLiveGnssSafety(gnssPackFeed, gnssRollingObs, ports, clockMs)
        : null,
    [gnssSafetyEnabled, gnssPackFeed, gnssRollingObs, ports, clockMs]
  );
  const selected = stop.kind === 'ship' ? (list.find((s) => s.mmsi === stop.id) ?? null) : null;
  // The sun where the user is looking: the tapped point on the planet, the ship when close.
  const sunPlace = stop.kind === 'ship' ? selected : picked;
  const elevation = sunPlace ? computePhysicalSolarAngleCore(worldClock.get().atMs, sunPlace.lat, sunPlace.lon).elevationDeg : null;
  const daylight = elevation === null ? null : daylightAt(elevation);
  const sunText = daylight && elevation !== null
    ? `${pickLocaleText(daylight === 'day' ? { tr: 'Gündüz', en: 'Daylight' } : daylight === 'twilight' ? { tr: 'Alacakaranlık', en: 'Twilight' } : { tr: 'Gece', en: 'Night' })}, ${pickLocaleText({ tr: 'güneş', en: 'sun' })} ${elevation.toFixed(0)}°`
    : null;
  // On a phone the words sit at the bottom, so the camera's centre moves up out of their way.
  const under = !narrow ? 0 : stop.kind === 'ship' ? 0.5 : stop.kind === 'planet' ? 0.3 : port && measuredPort(port.unlocode) ? 0.45 : 0;
  useEffect(() => {
    mapRef.current?.setPadding({ top: 0, left: 0, right: 0, bottom: window.innerHeight * under });
  }, [under, mapReady]);
  useEffect(() => {
    const map = mapRef.current;
    if (map && mapReady) setData(map, 'harbour', portShape?.features ?? EMPTY);
  }, [portShape, mapReady]);
  const newest = useMemo(
    () => list.reduce<StageShip | null>((best, s) => (!best || s.reportedAt > best.reportedAt ? s : best), null),
    [list]
  );

  useEffect(() => {
    shipsRef.current = list;
    const map = mapRef.current;
    if (!map || !mapReady) return;
    setData(map, 'ships', {
      type: 'FeatureCollection',
      features: list.map((s) => ({ type: 'Feature', properties: { mmsi: s.mmsi, state: shipState(s), drawn: hullPolygon(s) !== null }, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } })),
    });
    setData(map, 'wakes', {
      type: 'FeatureCollection',
      features: list.flatMap((s) => {
        const line = wakeLine(s);
        return line ? [{ type: 'Feature' as const, properties: {}, geometry: line }] : [];
      }),
    });
  }, [list, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const hull = shipView ? shipView.ship : selected;
    const dim = shipView?.dim ?? false;
    const modelled = hull !== null && ownModel !== null && shipLook(hull, true) === 'model';
    const outline = (s: StageShip, chosen: boolean): GeoJSON.Feature[] => {
      const geometry = hullPolygon(s) ?? (chosen ? { type: 'Point' as const, coordinates: [s.lon, s.lat] } : null);
      return geometry ? [{ type: 'Feature', properties: { mmsi: s.mmsi, chosen, dim: chosen && dim }, geometry }] : [];
    };
    setData(map, 'hull', {
      type: 'FeatureCollection',
      features: [...list.filter((s) => s.mmsi !== selected?.mmsi).flatMap((s) => outline(s, false)), ...(hull && !modelled ? outline(hull, true) : [])],
    });
    if (ownModel) modelRef.current ??= createOwnModelLayer(map);
    void modelRef.current
      ?.show(modelled ? ownModel : null, modelled && hull?.headingDeg != null ? { lat: hull.lat, lon: hull.lon, headingDeg: hull.headingDeg, dim } : null)
      .catch((error) => {
        console.warn('[world] ship model', error);
        setOwnModel(null);
      });
    setData(map, 'track', shipView ? { type: 'Feature', properties: {}, geometry: shipView.track } : EMPTY);
    // The ring, and the expected position in it for views too far out to draw the hull.
    const centre = hull ? { type: 'Point' as const, coordinates: [hull.lon, hull.lat] } : null;
    setData(map, 'mist', shipView?.mist && centre ? { type: 'FeatureCollection', features: [shipView.mist, centre].map((geometry) => ({ type: 'Feature' as const, properties: {}, geometry })) } : EMPTY);
  }, [list, selected, shipView, ownModel, mapReady]);

  // The camera goes with the ship through time, and far enough out to hold the whole error ring.
  const shown = useRef(false);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !selected) return;
    // A flight still under way would pull the camera back.
    if (shipView) haltRef.current();
    const at = shipView?.ship;
    if (shipView?.mist) {
      const ring = shipView.mist.coordinates[0] as [number, number][];
      const box = ring.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(ring[0], ring[0]));
      map.fitBounds(box, { padding: 60, duration: 0, maxZoom: shipStop(selected).camera.zoom });
    } else if (at) {
      map.jumpTo({ center: [at.lon, at.lat], zoom: shipStop(at).camera.zoom });
    } else if (!shipView && shown.current) {
      map.jumpTo({ center: [selected.lon, selected.lat], zoom: shipStop(selected).camera.zoom });
    }
    shown.current = shipView !== null;
  }, [shipView, mapReady]);

  useEffect(() => {
    const centre = mapRef.current?.getCenter();
    if (centre) setSunHere(computePhysicalSolarAngleCore(clockMs, centre.lat, centre.lng).elevationDeg);
  }, [clockMs]);

  const light = lightChoice === 'auto' ? lightAt(sunHere) : lightChoice;
  useEffect(() => {
    if (!gnssSafetyEnabled) return;
    const map = mapRef.current;
    if (map && mapReady) {
      drawGnssSafetyCells(map, gnssFeed?.cells ?? [], 'ships', light);
    }
  }, [gnssSafetyEnabled, gnssFeed, mapReady, light]);
  useEffect(() => {
    document.documentElement.dataset.lighting = light;
    const map = mapRef.current;
    if (!map || !mapReady) return;
    paintMapLight(map, light);
    measuredRef.current?.setLook(light);
    waveRef.current?.setLook(light === 'day' || light === 'bridge' ? light : 'dark');
  }, [light, mapReady, ports, straits, cyclones, wind, ground, ghostFeed, gnssFeed]);
  useEffect(() => () => void delete document.documentElement.dataset.lighting, []);
  const unknown = pickLocaleText({ tr: 'bilinmiyor', en: 'unknown' });
  const inViewCount = view ? list.filter((s) => inside(view, s.lon, s.lat)).length : list.length;
  const region = stop.kind === 'region' && ships?.status === 'ok' && view ? regionCounts(view, ships) : null;
  const goHere = () => {
    const c = picked ?? mapRef.current?.getCenter();
    if (c) goRef.current(regionStop('lng' in c ? c.lng : c.lon, c.lat));
  };

  const handleScrubScale = useCallback(
    (scaleValue: number) => {
      const map = mapRef.current;
      if (!map) return;
      haltRef.current();
      const mapped = cameraFromScaleValue(scaleValue);
      const c = map.getCenter();
      const currentCam: StopCamera = {
        lon: c.lng,
        lat: c.lat,
        zoom: map.getZoom(),
        pitch: map.getPitch(),
        bearing: map.getBearing(),
      };
      if (mapped.descentProgress <= 0) {
        descentRef.current?.cancel();
        map.jumpTo({ zoom: mapped.zoom, pitch: 0 });
        return;
      }
      const targetPoint = descent.seaPoint ?? picked ?? { lon: c.lng, lat: c.lat };
      if (!picked) setPicked(targetPoint);
      descentRef.current?.scrub(mapped.descentProgress, currentCam, targetPoint, worldClock.get().atMs);
    },
    [descent.seaPoint, picked],
  );

  const activeSeaPoint = descent.seaPoint ?? picked;
  const rawSurfaceWave =
    activeSeaPoint && waves?.status === 'ok' && waveStep !== null
      ? waveHeightAt(waves.file, waveStep, activeSeaPoint.lon, activeSeaPoint.lat)
      : null;
  const surfaceWaveM = rawSurfaceWave !== null && Number.isFinite(rawSurfaceWave) && rawSurfaceWave > 0 ? rawSurfaceWave : null;
  const surfaceWindVec =
    activeSeaPoint && wind?.status === 'ok' && windShown
      ? windAt(wind.file, windShown, activeSeaPoint.lon, activeSeaPoint.lat)
      : null;
  const surfaceAir = surfaceWindVec ? windFromUv(surfaceWindVec.u, surfaceWindVec.v) : null;
  const surfaceForecast = useMemo(
    () => ({
      ...UNKNOWN_SEA,
      waveM: surfaceWaveM,
      windMs: surfaceWindVec ? Math.hypot(surfaceWindVec.u, surfaceWindVec.v) : null,
      windFromDeg: surfaceAir ? surfaceAir.fromDeg : null,
      place: activeSeaPoint ? { lat: activeSeaPoint.lat, lon: activeSeaPoint.lon } : null,
      timeMs: clockMs,
    }),
    [
      surfaceWaveM,
      surfaceWindVec?.u,
      surfaceWindVec?.v,
      surfaceAir?.fromDeg,
      activeSeaPoint?.lat,
      activeSeaPoint?.lon,
      clockMs,
    ],
  );
  const reducedMotion = Boolean(typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const showSurfaceSea = !sea && (reducedMotion ? descent.progress >= 1 : descent.progress >= CROSSFADE_START);
  const surfaceOpacity = seaCrossfadeOpacity(descent.progress, reducedMotion);
  const surfaceHorizonShare = mapHorizonShare(descent.camera?.pitch ?? DESCENT_PITCH_DEG, fovDeg);
  const surfaceLight = useMemo(() => {
    if (lightChoice === 'bridge') return 'bridge';
    if (!activeSeaPoint) return 'dusk';
    return lightAt(computePhysicalSolarAngleCore(clockMs, activeSeaPoint.lat, activeSeaPoint.lon).elevationDeg);
  }, [lightChoice, activeSeaPoint, clockMs]);

  return (
    <main
      data-testid="world-stage"
      data-ready={mapReady}
      data-stop={stop.kind}
      data-descended={descent.active ? 'true' : undefined}
      data-surface-sea={showSurfaceSea ? 'true' : undefined}
      data-surface-light={showSurfaceSea ? surfaceLight : undefined}
      style={{ position: 'fixed', inset: 0, background: 'var(--sea-bg)', color: 'var(--sea-text)' }}
    >
      <div ref={container} style={{ position: 'absolute', inset: 0 }} />
      {showSurfaceSea && (
        <div
          className="ws-surface-sea"
          data-testid="world-stage-surface-sea"
          data-settled={descent.progress >= 1 ? 'true' : 'false'}
          data-horizon={surfaceHorizonShare.toFixed(4)}
          style={{ opacity: surfaceOpacity }}
        >
          <HorizonSea forecast={surfaceForecast} horizon={surfaceHorizonShare} words={0.18} />
        </div>
      )}
      <div className="ws-scrim" />
      <WorldMenu
        ships={list}
        ports={ports}
        onFind={() => setFinding(true)}
        onShip={(ship) => goRef.current(shipStop(ship))}
        onPort={(p) => goRef.current(portStop(p))}
        onLightChange={(next) => {
          keepLightChoice(next);
          setLightChoice(next);
        }}
      />
      <section className="ws-panel" data-stop={stop.kind} data-more={more} data-descended={descent.active ? 'true' : undefined}>
        {stop.kind === 'planet' && sentence && (
          <p data-testid="world-stage-sentence" className="ws-headline">
            <span>{sentence.text}</span>
            <span className="ws-source">{sentence.source}</span>
          </p>
        )}
        {lastFix && stop.kind === 'region' && (
          <p data-testid="world-stage-last-fix" className="ws-headline">
            <span>{lastFix.name}</span>
            <span className="ws-source">
              {pickLocaleText({ tr: 'Son kayıtlı konum', en: 'Last recorded position' })}: {new Date(lastFix.observedUtc).toLocaleString()} · {lastFix.source}
            </span>
          </p>
        )}
        <h1 data-testid="world-stage-headline" style={{ margin: 0, fontSize: 16 }}>
          {ships === null
            ? pickLocaleText({ tr: 'Gemi konumları alınıyor…', en: 'Loading ship positions…' })
            : ships.status === 'unknown'
              ? pickLocaleText({ tr: 'Gemi konumları alınamadı.', en: 'Ship positions could not be read.' })
              : ships.coverage === 'world'
                ? pickLocaleText({ tr: `Bakılan denizde ${inViewCount} gemi konum bildiriyor.`, en: `${inViewCount} ${inViewCount === 1 ? 'ship reports' : 'ships report'} a position in this view.` })
                : pickLocaleText({ tr: `Ege ve Marmara’da ${list.length} gemi konum bildiriyor.`, en: `${list.length} ${list.length === 1 ? 'ship reports' : 'ships report'} a position in the Aegean and Marmara.` })}
        </h1>
        <div className="ws-extra">
        {stop.kind === 'planet' && ships?.status === 'ok' && (
          <div data-testid="world-stage-coverage" style={{ color: 'var(--sea-quiet)' }}>
            {(ships.coverage === 'region'
              ? [
                  pickLocaleText({ tr: 'Dünyanın geri kalanındaki gemiler: bilinmiyor.', en: 'Ships in the rest of the world: unknown.' }),
                  ...(view && !viewToAsk(view) ? [pickLocaleText({ tr: 'Başka bir denizin gemileri için haritayı yaklaştırın.', en: 'Zoom in to ask for the ships of another sea.' })] : []),
                ]
              : cellLines(ships.cells)
            ).map((line) => (
              <p key={line} style={{ margin: 0 }}>{line}</p>
            ))}
          </div>
        )}
        </div>
        {mapReady && <DayTour waves={waves} ships={list} myShips={myShips} straits={straits} ports={ports} onShip={(ship) => goRef.current(shipStop(ship))} onPlace={(place) => goRef.current(place)} />}
        {mapReady && stop.kind !== 'ship' && <WorldTimeBar waves={waves} />}
        {stop.kind === 'port' && <PortSheet key={stop.id} id={stop.id ?? ''} port={port} feed={ships} measured={measured !== null} onShape={setPortShape} onPick={(ship) => goRef.current(shipStop(ship))} />}
        {measured && <MeasuredNote port={measured} />}
        {region && ships?.status === 'ok' && view && <RegionFacts counts={region} feed={ships} view={view} />}
        {region && region.ships.length > 0 && <ShipList ships={region.ships} onPick={(ship) => goRef.current(shipStop(ship))} />}
        <div className="ws-extra">
        {stop.kind === 'planet' && ports.length > 0 && <PortSearch ports={ports} onPick={(p) => goRef.current(portStop(p))} />}
        {stop.kind === 'planet' && cyclones && <StormList cyclones={cyclones} />}
        {stop.kind === 'planet' && straits && <StraitList straits={straits} />}
        {ghostLightsEnabled && (stop.kind === 'planet' || stop.kind === 'region') && (
          <GhostLightPanel
            feed={ghostFeed}
            selected={selectedGhost}
            onPick={(detection) => {
              setSelectedGhost(detection);
              goRef.current(regionStop(detection.lon, detection.lat));
            }}
            onClearSelected={() => setSelectedGhost(null)}
          />
        )}
        {gnssSafetyEnabled && (stop.kind === 'planet' || stop.kind === 'region') && (
          <GnssSafetyNote
            feed={gnssFeed}
            light={light}
            onPickCell={(cell) => goRef.current(regionStop(cell.centerLon, cell.centerLat))}
          />
        )}
        {stop.kind === 'planet' && list.length > 0 && <ShipList ships={list} onPick={(ship) => goRef.current(shipStop(ship))} />}
        {stop.kind === 'planet' && mapReady && waves !== null && (
          <p data-testid="world-stage-waves" style={{ margin: 0 }}>
            {waves.status === 'ok' && waveStep !== null
              ? picked
                ? `${pickLocaleText({ tr: 'Seçilen noktada dalga', en: 'Wave height at the chosen point' })}: ${pickedHeight === null ? pickLocaleText({ tr: 'bilinmiyor', en: 'unknown' }) : `${pickedHeight.toFixed(1)} m`}`
                : pickLocaleText({ tr: 'Deniz ışığı dalga yüksekliğidir; bir noktaya dokunun.', en: 'The sea light is wave height; tap a point.' })
              : pickLocaleText({ tr: 'Dalga yüksekliği: bilinmiyor.', en: 'Wave height: unknown.' })}
            {waves.status === 'ok' && waveStep !== null && (
              <span style={{ display: 'block', color: 'var(--sea-quiet)' }}>
                {pickLocaleText({ tr: 'Model', en: 'Model' })} {waves.source.model} · {new Date(waves.file.steps[waveStep]!.valid_utc).toLocaleString()}
                {waves.source.stale ? ` · ${pickLocaleText({ tr: 'eski', en: 'old' })}` : ''} · {waves.source.attribution}
              </span>
            )}
          </p>
        )}
        {stop.kind === 'planet' && mapReady && wind !== null && (
          <p data-testid="world-stage-wind" style={{ margin: 0 }}>
            {wind.status !== 'ok'
              ? pickLocaleText({ tr: 'Rüzgâr: bilinmiyor.', en: 'Wind: unknown.' })
              : !windShown
                ? pickLocaleText({ tr: 'Rüzgâr: model bu saate ulaşmıyor.', en: 'Wind: the model does not reach this time.' })
                : picked
                  ? `${pickLocaleText({ tr: 'Seçilen noktada rüzgâr', en: 'Wind at the chosen point' })}: ${windText ?? unknown}`
                  : pickLocaleText({ tr: 'Beyaz çizgiler rüzgârın yönünü gösterir.', en: 'White lines follow the wind.' })}
            {wind.status === 'ok' && windShown && (
              <span style={{ display: 'block', color: 'var(--sea-quiet)' }}>
                {pickLocaleText({ tr: 'Model', en: 'Model' })} {wind.source.model} · {new Date(wind.file.steps[windShown.from]!.valid_utc).toLocaleString()}
                {windShown.to !== windShown.from && ` – ${new Date(wind.file.steps[windShown.to]!.valid_utc).toLocaleString()}`}
                {wind.source.stale ? ` · ${pickLocaleText({ tr: 'eski', en: 'old' })}` : ''} · {wind.source.attribution}
              </span>
            )}
          </p>
        )}
        {sunText && (
          <p data-testid="world-stage-sun" style={{ margin: 0 }}>
            {sunText}
          </p>
        )}
        {stop.kind === 'ship' && selected && <ShipTime key={`time-${selected.mmsi}`} ship={selected} onView={setShipView} />}
        {stop.kind === 'ship' && selected && (
          <ShipRoute
            key={`route-${selected.mmsi}`}
            map={mapReady ? mapRef.current : null}
            ship={selected}
            waves={waves}
            ports={ports}
            onOpenKahin={({ arrivalPort, arrivalEtaMs }) => {
              setWorldKahin((prev) => ({ nonce: prev.nonce + 1, arrivalPort, arrivalEtaMs }));
              setSea(true);
            }}
          />
        )}
        {stop.kind === 'ship' && <ShipSheet key={stop.id} mmsi={stop.id ?? ''} ship={selected} myShips={myShips} model={ownModel} onModel={setOwnModel} />}
        </div>
        <div className="ws-extra">
          <label className="ws-light">
            {pickLocaleText({ tr: 'Işık', en: 'Light' })}
            <select data-testid="world-stage-light" value={lightChoice} onChange={(e) => { const next = e.target.value as LightChoice; keepLightChoice(next); setLightChoice(next); }}>
              <option value="auto">{pickLocaleText({ tr: 'Güneşe göre', en: 'With the sun' })}</option>
              <option value="day">{pickLocaleText({ tr: 'Gündüz', en: 'Day' })}</option>
              <option value="dusk">{pickLocaleText({ tr: 'Alacakaranlık', en: 'Dusk' })}</option>
              <option value="night">{pickLocaleText({ tr: 'Gece', en: 'Night' })}</option>
              <option value="bridge">{pickLocaleText({ tr: 'Köprü, kırmızı', en: 'Bridge, red' })}</option>
            </select>
          </label>
        </div>
        <div className="ws-actions">
          <button type="button" className="ws-ask" data-testid="world-stage-core" onClick={() => setSea(true)} style={button}>
            {pickLocaleText({ tr: 'CAELUS’a sor', en: 'Ask CAELUS' })}
          </button>
          {descent.active && (
            <button type="button" data-testid="world-stage-rise" onClick={riseFromSea} style={button}>
              {formatFluent(getActiveLocale(), 'world-stage-rise')}
            </button>
          )}
          {stop.kind === 'planet' && descent.active && (
            <button type="button" className="ws-more-toggle" data-testid="world-stage-more" aria-expanded={more} onClick={() => setMore((v) => !v)} style={button}>
              {more ? pickLocaleText({ tr: 'Kapat', en: 'Close' }) : pickLocaleText({ tr: 'Ayrıntı', en: 'Details' })}
            </button>
          )}
          {stop.kind === 'planet' && mapReady && (
            <button type="button" data-testid="world-stage-region-go" onClick={goHere} style={button}>
              {picked ? pickLocaleText({ tr: 'Seçilen bölgeye yaklaş', en: 'Go to the chosen region' }) : pickLocaleText({ tr: 'Görünen bölgeye yaklaş', en: 'Go to the region in view' })}
            </button>
          )}
          {stop.kind === 'planet' && !descent.active && (
            <button type="button" className="ws-more-toggle" data-testid="world-stage-more" aria-expanded={more} onClick={() => setMore((v) => !v)} style={button}>
              {more ? pickLocaleText({ tr: 'Kapat', en: 'Close' }) : pickLocaleText({ tr: 'Ayrıntı', en: 'Details' })}
            </button>
          )}
          {stop.kind === 'planet' ? (
            <button type="button" data-testid="world-stage-fly" disabled={!newest} onClick={() => newest && goRef.current(shipStop(newest))} style={button}>
              {pickLocaleText({ tr: 'En yeni bildiren gemiye uç', en: 'Fly to the latest report' })}
            </button>
          ) : (
            <button type="button" data-testid="world-stage-planet" onClick={() => goRef.current(PLANET)} style={button}>
              {pickLocaleText({ tr: 'Gezegene dön', en: 'Back to the planet' })}
            </button>
          )}
          <a href="#/home" data-testid="world-stage-return-app" style={{ ...button, textDecoration: 'none' }}>
            {pickLocaleText({ tr: 'Uygulamaya dön', en: 'Return to the app' })}
          </a>
        </div>
      </section>
      {finding && (
        <FindShip
          ships={list}
          myShips={myShips}
          onShip={(ship) => goRef.current(shipStop(ship))}
          onFix={(fix) => {
            setLastFix(fix);
            goRef.current(regionStop(fix.lon, fix.lat));
          }}
          onClose={closeFind}
        />
      )}
      {sea && (
        <Suspense fallback={null}>
          <CoreSea
            ships={list}
            point={picked}
            waveM={pickedHeight}
            timeMs={worldClock.get().atMs}
            arrivalPort={worldKahin.arrivalPort}
            arrivalEtaMs={worldKahin.arrivalEtaMs}
            openKahinNonce={worldKahin.nonce}
            onShip={(ship) => goRef.current(shipStop(ship))}
            onClose={closeSea}
          />
        </Suspense>
      )}
      {mapReady && (
        <div
          style={
            narrow
              ? { position: 'absolute', right: 8, top: 88, height: 168, zIndex: more ? 1 : 2 }
              : { position: 'absolute', right: 16, top: 104, bottom: 96, zIndex: 2 }
          }
        >
          <HeightScale
            map={mapRef.current}
            descentProgress={descent.progress}
            compact={narrow}
            onHold={() => haltRef.current()}
            onScrubScale={handleScrubScale}
          />
        </div>
      )}
      <span className="ws-credit" style={{ position: 'absolute', left: 8, right: 8, bottom: 6, textAlign: 'right', pointerEvents: 'none', color: 'var(--sea-quiet)' }}>
        <span>
          {ground && <span data-testid="world-stage-ground">{pickLocaleText({ tr: 'Kara görüntüsü: NASA Blue Marble, MODIS 2004, GIBS/ESDIS', en: 'Land imagery: NASA Blue Marble, MODIS 2004, GIBS/ESDIS' })} · </span>}
          {ghostLightsEnabled && ghostFeed?.status === 'ok' && <span data-testid="world-stage-ghost-credit">{ghostFeed.attribution} · </span>}
          Natural Earth · UNECE UN/LOCODE
        </span>
      </span>
    </main>
  );
}

const button: React.CSSProperties = { background: 'transparent', color: 'var(--sea-text)', border: '1px solid var(--sea-live)', borderRadius: 0, padding: '6px 10px', fontSize: 14, cursor: 'pointer' };
