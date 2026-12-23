/**
 * The sea in front of the chosen port, with the ships that report a position there. Without a port
 * it is the whole world with every port as a point; pressing one opens it.
 */
import { useEffect, useRef, useState } from 'react';
import type maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { CoastalPlace } from '../../domain/coast/coastalPlaces';
import { LIGHTING_CHANGE_EVENT } from '../../theme/caelusPalette';
import { fetchPortShape, hasShape, portView, type PortShape } from '../../world/data/portShape';
import type { StageShip } from '../../world/data/ships';
import { createGroundLayer } from '../../world/layers/ground';
import { hullPolygon, wakeLine } from '../../world/layers/hull';
import { mountWorldMap } from '../../world/mapHost';
import { shipState } from '../../world/region';
import { addEarth, earthPaints, EARTH_CREDIT, gold, lightFromSun, PIER_LAYERS, seaFloor, type SeaColours } from './earthLayers';
import { moveSea, type SeaMotion } from './livingSea';
import type { PortAgent } from './portAgents';
import { writeNames } from './placeLabels';
import { waterfront, type NearAgent, type PlaceNear } from './portCoast';
import type { PagePort, PortWarning } from './portLive';

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
const worldView = (el: HTMLElement) => ({ center: [20, 25] as [number, number], zoom: el.clientWidth < 760 ? 0.7 : 1.7 });
/** The shipped coast is too coarse for a port: up close it would put ships on land, so it fades out. */
const COARSE_FADE: maplibregl.ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 6.8, 1, 7.6, 0];
/** Distance rings around a port that has no drawn harbour, nautical miles. */
const RINGS_NM = [5, 10] as const;

function readColours(el: Element): SeaColours {
  const css = getComputedStyle(el);
  const v = (name: string) => css.getPropertyValue(`--sea-${name}`).trim() || '#808080';
  return { water: v('water'), land: v('land'), coast: v('coast'), text: v('text'), live: v('live'), warn: v('warn'), act: v('act') };
}

/** Every colour on the map, so that a change of light repaints the same layers. */
const paints = (c: SeaColours): ReadonlyArray<readonly [layer: string, prop: string, value: unknown]> => [
  ['sea', 'background-color', seaFloor(c)],
  ['land', 'fill-color', c.land],
  ['coast', 'line-color', c.coast],
  ['quay-area', 'fill-color', c.live],
  ['quay', 'line-color', ['match', ['get', 'kind'], 'coast', c.coast, 'anchorage', c.warn, c.text]],
  ['rings', 'line-color', c.coast],
  ['here', 'circle-color', c.text],
  ['ports', 'circle-color', c.live],
  ['offices', 'circle-color', c.text],
  ['offices', 'circle-stroke-color', c.water],
  ['places', 'circle-color', gold(c)],
  ['places', 'circle-stroke-color', gold(c)],
  ['links-glow', 'line-color', gold(c)],
  ['links', 'line-gradient', ['interpolate', ['linear'], ['line-progress'], 0, gold(c), 1, c.live]],
  ['ship-glow', 'circle-color', c.live],
  ['wakes', 'line-color', c.live],
  ...earthPaints(c),
  ['hulls', 'fill-color', c.live],
  ['hull-lines', 'line-color', c.live],
  ['ships', 'circle-color', c.live],
  ['ships', 'circle-stroke-color', c.live],
  ['warnings', 'circle-stroke-color', c.warn],
];

function style(origin: string): maplibregl.StyleSpecification {
  const source = (): maplibregl.GeoJSONSourceSpecification => ({ type: 'geojson', data: EMPTY });
  return {
    version: 8,
    projection: { type: 'globe' },
    sources: {
      base: { type: 'vector', tiles: [`pmtiles://${origin}/api/tiles/basemap.pmtiles/{z}/{x}/{y}`], maxzoom: 5 },
      harbour: source(),
      rings: source(),
      ports: source(),
      ships: source(),
      shapes: source(),
      warnings: source(),
      offices: source(),
      places: source(),
      links: { ...source(), lineMetrics: true },
    },
    layers: [
      { id: 'sea', type: 'background' },
      { id: 'land', type: 'fill', source: 'base', 'source-layer': 'land', paint: { 'fill-opacity': COARSE_FADE } },
      { id: 'coast', type: 'line', source: 'base', 'source-layer': 'coastline', paint: { 'line-width': 1, 'line-opacity': COARSE_FADE } },
      { id: 'quay-area', type: 'fill', source: 'harbour', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-opacity': 0.08 } },
      { id: 'quay', type: 'line', source: 'harbour', paint: { 'line-width': 1.1, 'line-opacity': 0.7 } },
      { id: 'rings', type: 'line', source: 'rings', filter: ['==', ['geometry-type'], 'LineString'], minzoom: 6, paint: { 'line-width': 1, 'line-opacity': 0.35 } },
      { id: 'here', type: 'circle', source: 'rings', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 3 } },
      { id: 'ports', type: 'circle', source: 'ports', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 1.1, 5, 2.4, 9, 4], 'circle-opacity': ['interpolate', ['linear'], ['zoom'], 1, 0.55, 6, 0.8] } },
      { id: 'warnings', type: 'circle', source: 'warnings', paint: { 'circle-radius': 6, 'circle-opacity': 0, 'circle-stroke-width': 1.5 } },
      // The agencies' offices: small dark points ashore, the chosen one larger.
      { id: 'offices', type: 'circle', source: 'offices', minzoom: 8, paint: { 'circle-radius': ['case', ['get', 'chosen'], 7, 2.6], 'circle-opacity': ['case', ['get', 'chosen'], 1, 0.7], 'circle-stroke-width': 1 } },
      { id: 'places', type: 'circle', source: 'places', minzoom: 8, paint: { 'circle-radius': ['case', ['get', 'chosen'], 7, ['get', 'large'], 4, 2.8], 'circle-stroke-width': ['case', ['get', 'chosen'], 2, 1.2], 'circle-opacity': ['case', ['get', 'chosen'], 1, 0] } },
      // From the chosen facility to its nearest agents.
      { id: 'links-glow', type: 'line', source: 'links', layout: { 'line-cap': 'round' }, paint: { 'line-width': 9, 'line-blur': 9, 'line-opacity': 0.4 } },
      { id: 'links', type: 'line', source: 'links', layout: { 'line-cap': 'round' }, paint: { 'line-width': 1.6 } },
      // Every moving ship lights the water under it.
      { id: 'ship-glow', type: 'circle', source: 'ships', filter: ['==', ['get', 'state'], 'moving'], paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 9, 14, 22], 'circle-blur': 1, 'circle-opacity': 0.32 } },
      { id: 'wakes', type: 'line', source: 'shapes', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-width': 1.5, 'line-opacity': 0.55 } },
      { id: 'hulls', type: 'fill', source: 'shapes', minzoom: 12, filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-opacity': 0.35 } },
      { id: 'hull-lines', type: 'line', source: 'shapes', minzoom: 12, filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'line-width': 1 } },
      // A moving ship is a solid point, a waiting one a ring, a ship of unknown speed a dim point.
      {
        id: 'ships',
        type: 'circle',
        source: 'ships',
        paint: {
          'circle-radius': ['case', ['get', 'chosen'], 7, ['match', ['get', 'state'], 'waiting', 3.5, 4]],
          'circle-opacity': ['match', ['get', 'state'], 'waiting', 0, 'unknown', 0.5, 1],
          'circle-stroke-width': ['case', ['get', 'chosen'], 2.5, ['match', ['get', 'state'], 'waiting', 1.5, 0]],
        },
      },
    ],
  };
}

const point = (lon: number, lat: number, properties: GeoJSON.GeoJsonProperties): GeoJSON.Feature => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: [lon, lat] } });
const collection = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features });

/** Working facilities stand out from piers and marinas. */
const LARGE: ReadonlySet<string> = new Set(['port', 'shipyard', 'terminal']);

/** A line that swings a little to one side, so that two offices in one street stay two lines. */
function arc(from: { lat: number; lon: number }, to: { lat: number; lon: number }): GeoJSON.Feature {
  const [dx, dy] = [to.lon - from.lon, to.lat - from.lat];
  const mid = [from.lon + dx / 2 - dy * 0.18, from.lat + dy / 2 + dx * 0.18] as const;
  const coordinates = Array.from({ length: 33 }, (_, i) => {
    const t = i / 32;
    const at = (a: number, m: number, b: number) => (1 - t) ** 2 * a + 2 * t * (1 - t) * m + t ** 2 * b;
    return [at(from.lon, mid[0], to.lon), at(from.lat, mid[1], to.lat)];
  });
  return { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } };
}

function ring(at: { lat: number; lon: number }, nm: number): GeoJSON.Feature {
  const up = nm / 60;
  const across = up / Math.max(0.05, Math.cos((at.lat * Math.PI) / 180));
  const coordinates = Array.from({ length: 73 }, (_, i) => [at.lon + across * Math.sin((i * Math.PI) / 36), at.lat + up * Math.cos((i * Math.PI) / 36)]);
  return { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } };
}

/** Low over the water, as from a helicopter: near enough for the real coast, the piers and the hulls. */
const closeView = (port: PagePort, places: readonly PlaceNear[] | null, el: HTMLElement) => {
  const drawn = portView(port);
  const at = hasShape(port.unlocode) ? drawn : waterfront(port, places);
  const narrow = el.clientWidth < 760;
  return { center: [at.lon, at.lat] as [number, number], zoom: narrow ? 12.4 : 13.05, pitch: narrow ? 40 : 56 };
};

/** The words stand over the left of a wide screen, so the port goes to the right of them. */
const besideWords = (map: maplibregl.Map, share = 0.36) => {
  const width = map.getContainer().clientWidth;
  return { left: width > 900 ? width * share : 0, right: 0, top: 0, bottom: 0 };
};

/** The card of the chosen facility stands over the right of a wide screen. */
const cardWidth = (map: maplibregl.Map) => (map.getContainer().clientWidth > 900 ? 350 : 0);

/** Brings all the points into the part of the map that no words stand on. */
function frame(map: maplibregl.Map, at: ReadonlyArray<{ lat: number; lon: number }>, maxZoom: number, card = 0): void {
  const lons = at.map((p) => p.lon);
  const lats = at.map((p) => p.lat);
  const box: [number, number, number, number] = [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
  const clear = { ...besideWords(map, card ? 0.44 : 0.52), right: card };
  const zoom = map.cameraForBounds(box, { padding: { top: 140, bottom: 70, right: 80 + card - (map.getPadding().right ?? 0), left: Math.max(70, clear.left - (map.getPadding().left ?? 0) + 40) }, maxZoom })?.zoom;
  // The source draws its coast in full from zoom 10. If that is too near for all of them, the first one is the middle.
  const near = zoom !== undefined && zoom < 10;
  const center: [number, number] = near ? [at[0]!.lon, at[0]!.lat] : [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
  map.flyTo({ center, ...(zoom === undefined ? {} : { zoom: Math.max(10, zoom) }), pitch: 30, padding: clear, duration: 1400 });
}

export interface PortMapProps {
  readonly port: PagePort | null;
  readonly ports: readonly PagePort[];
  readonly ships: readonly StageShip[];
  readonly warnings: readonly PortWarning[];
  readonly offices: readonly PortAgent[];
  readonly chosenAgent: PortAgent | null;
  /** The chosen ship, or the ships of the chosen agent. */
  readonly chosenMmsi: readonly string[];
  readonly onPickPort: (port: PagePort) => void;
  readonly onPickShip: (ship: StageShip | null) => void;
  readonly onPickAgent: (agent: PortAgent) => void;
  /** The waves at the port, or `null` while they are unknown: then the water lies still. */
  readonly motion: SeaMotion | null;
  readonly places: readonly PlaceNear[] | null | undefined;
  readonly place: CoastalPlace | null;
  readonly placeAgents: readonly NearAgent[];
  readonly onPickPlace: (place: CoastalPlace) => void;
  /** What to call a pier that has no name on the map. */
  readonly unnamed: string;
  readonly onCredit: (credit: string | null) => void;
  readonly words: { readonly zoomIn: string; readonly zoomOut: string; readonly scrollHint: string; readonly touchHint: string };
}

export default function PortMap(props: PortMapProps) {
  const { port, ports, ships, warnings, offices, chosenAgent, chosenMmsi, motion, places, place, placeAgents, onCredit, words } = props;
  const container = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = useState(false);
  const [shape, setShape] = useState<PortShape | null>(null);
  const [earth, setEarth] = useState(false);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    const el = container.current;
    if (!el) return;
    const start = latest.current.port;
    const host = mountWorldMap(
      el,
      () => ({
        style: style(window.location.origin),
        ...(start ? { center: [start.lon, start.lat] as [number, number], zoom: 9 } : worldView(el)),
        maxZoom: 17,
        attributionControl: false,
        dragRotate: false,
        // The page scrolls past the map; the map answers to two fingers or Ctrl and the wheel.
        cooperativeGestures: true,
        locale: {
          'CooperativeGesturesHandler.WindowsHelpText': words.scrollHint,
          'CooperativeGesturesHandler.MacHelpText': words.scrollHint,
          'CooperativeGesturesHandler.MobileHelpText': words.touchHint,
        },
      }),
      { releaseScene: () => {}, onPixelRatio: () => {}, onContextRestored: () => {} }
    );
    const map = host.map;
    mapRef.current = map;
    // The satellite picture is in every colour, which the bridge's red light cannot be.
    const showGround = () => {
      if (map?.getLayer('world-ground')) map.setLayoutProperty('world-ground', 'visibility', document.documentElement.dataset.lighting === 'bridge' ? 'none' : 'visible');
    };
    const paint = () => {
      if (!map || host.isDisposed()) return;
      showGround();
      lightFromSun(map, latest.current.port ?? { lat: 0, lon: 0 }, readColours(el));
      for (const [layer, prop, value] of paints(readColours(el))) if (map.getLayer(layer)) map.setPaintProperty(layer, prop, value);
    };
    // Before the first tile, so that the map never flashes in another colour.
    map?.on('style.load', paint);
    const leave = new AbortController();
    const ground = createGroundLayer('coast', () => {});
    map?.on('load', () => {
      setReady(true);
      void addEarth(map, 'quay-area', () => readColours(el), leave.signal).then((shown) => {
        // Without its picture service (offline, or a local copy) the map keeps its plain colours.
        if (!shown || leave.signal.aborted) return;
        setEarth(true);
        ground.mount(map);
        // It is cut at the coarse coast, so it leaves before the real coast comes.
        if (map.getLayer('world-ground')) map.setPaintProperty('world-ground', 'raster-opacity', ['interpolate', ['linear'], ['zoom'], 6.4, 1, 7.4, 0]);
        showGround();
      });
    });
    map?.on('click', (e) => {
      const near: [maplibregl.PointLike, maplibregl.PointLike] = [[e.point.x - 10, e.point.y - 10], [e.point.x + 10, e.point.y + 10]];
      const { ships: shown, ports: known, offices: firms, places: coast, unnamed, onPickPort, onPickShip, onPickAgent, onPickPlace } = latest.current;
      const hit = map.queryRenderedFeatures(near, { layers: ['ships', 'places', 'offices', 'ports', ...PIER_LAYERS].filter((l) => map.getLayer(l)) });
      const ship = shown.find((s) => s.mmsi === hit.find((f) => f.layer.id === 'ships')?.properties.mmsi);
      const other = known.find((p) => p.unlocode === hit.find((f) => f.layer.id === 'ports')?.properties.unlocode);
      const firm = firms.find((a) => a.id === hit.find((f) => f.layer.id === 'offices')?.properties.id);
      const facility = coast?.[(hit.find((f) => f.layer.id === 'places')?.properties.n as number | undefined) ?? -1];
      const pier = hit.find((f) => (PIER_LAYERS as readonly string[]).includes(f.layer.id));
      if (!ship && facility) onPickPlace(facility);
      else if (firm && !ship) onPickAgent(firm);
      else if (!ship && !other && pier) onPickPlace({ name: typeof pier.properties['@name'] === 'string' ? pier.properties['@name'] : unnamed, kind: 'pier', lat: e.lngLat.lat, lon: e.lngLat.lng });
      else if (ship || !other) onPickShip(ship ?? null);
      else onPickPort(other);
    });
    for (const layer of ['ships', 'offices', 'ports', 'places', ...PIER_LAYERS]) {
      map?.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'));
      map?.on('mouseleave', layer, () => (map.getCanvas().style.cursor = ''));
    }
    window.addEventListener(LIGHTING_CHANGE_EVENT, paint);
    return () => {
      leave.abort();
      window.removeEventListener(LIGHTING_CHANGE_EVENT, paint);
      mapRef.current = null;
      host.release();
    };
    // The map lives as long as the page; later changes of its content go through the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const coastKnown = places !== undefined;
  const put = (id: string, data: GeoJSON.FeatureCollection) => (mapRef.current?.getSource(id) as maplibregl.GeoJSONSource | undefined)?.setData(data);

  useEffect(() => {
    if (ready) put('ports', collection(ports.filter((p) => p.unlocode !== port?.unlocode).map((p) => point(p.lon, p.lat, { unlocode: p.unlocode }))));
  }, [ready, ports, port]);

  useEffect(() => {
    if (!ready) return;
    put('ships', collection(ships.map((s) => point(s.lon, s.lat, { mmsi: s.mmsi, state: shipState(s), chosen: chosenMmsi.includes(s.mmsi) }))));
    put('shapes', collection(ships.flatMap((s) => [hullPolygon(s), wakeLine(s)]).flatMap((geometry) => (geometry ? [{ type: 'Feature' as const, properties: {}, geometry }] : []))));
  }, [ready, ships, chosenMmsi]);

  useEffect(() => {
    if (ready) put('warnings', collection(warnings.flatMap((w) => w.points.map((p) => point(p.lon, p.lat, { id: w.id })))));
  }, [ready, warnings]);

  useEffect(() => {
    if (ready) put('offices', collection(offices.flatMap((a) => (a.lat === null || a.lon === null ? [] : [point(a.lon, a.lat, { id: a.id, chosen: a.id === chosenAgent?.id })]))));
  }, [ready, offices, chosenAgent]);

  useEffect(() => {
    if (!ready) return;
    const isChosen = (p: CoastalPlace) => p.name === place?.name && p.lat === place.lat && p.lon === place.lon;
    const shown = (places ?? []).map((p, n) => point(p.lon, p.lat, { n, large: LARGE.has(p.kind), chosen: isChosen(p) }));
    if (place && !places?.some(isChosen)) shown.push(point(place.lon, place.lat, { n: -1, large: false, chosen: true }));
    put('places', collection(shown));
    put('links', collection(place ? placeAgents.map((a) => arc(place, a)) : []));
  }, [ready, places, place, placeAgents]);

  useEffect(() => {
    const map = mapRef.current;
    const el = container.current;
    if (!earth || !motion || !map || !el) return;
    return moveSea(map, motion, () => readColours(el));
  }, [earth, motion]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || (!places?.length && !place)) return;
    return writeNames(map, places ?? [], place, () => ({ left: besideWords(map, 0.44).left, right: place ? cardWidth(map) : 0 }));
  }, [ready, places, place]);

  const unlocode = port?.unlocode ?? null;
  useEffect(() => {
    setShape(null);
    if (!unlocode) return;
    const ctrl = new AbortController();
    void fetchPortShape(unlocode, ctrl.signal).then((s) => {
      if (!ctrl.signal.aborted) setShape(s);
    });
    return () => ctrl.abort();
  }, [unlocode]);

  useEffect(() => {
    if (ready) put('harbour', shape?.features ?? EMPTY);
    onCredit([shape?.attribution, earth ? EARTH_CREDIT : null].filter(Boolean).join(' · ') || null);
  }, [ready, shape, earth, onCredit]);

  useEffect(() => {
    if (ready) put('rings', port && !hasShape(port.unlocode) ? collection([point(port.lon, port.lat, {}), ...RINGS_NM.map((nm) => ring(port, nm))]) : EMPTY);
  }, [ready, port]);

  useEffect(() => {
    const map = mapRef.current;
    // The flight starts once it is known where the port's waterfront is.
    if (!ready || !map || (unlocode && !coastKnown) || latest.current.place) return;
    const target = latest.current.port;
    const view = target ? closeView(target, latest.current.places ?? null, map.getContainer()) : { ...worldView(map.getContainer()), pitch: 0 };
    if (target) lightFromSun(map, target, readColours(map.getContainer()));
    map.flyTo({ ...view, padding: besideWords(map), duration: target ? 3200 : 1800, curve: 1.5 });
  }, [ready, unlocode, coastKnown]);

  // A chosen facility and the agents nearest to it, together.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !place) return;
    const near = placeAgents.filter((a) => a.nm <= 25);
    frame(map, [place, ...near], near.length > 0 ? 14.5 : 15, cardWidth(map));
  }, [ready, place, placeAgents]);

  // Choosing an agent brings its office and its ships into view together.
  const agentId = chosenAgent?.id ?? null;
  useEffect(() => {
    const map = mapRef.current;
    const { chosenAgent: a, chosenMmsi: ids, ships: near, port: home } = latest.current;
    if (!ready || !map || !a) return;
    const at: { lat: number; lon: number }[] = near.filter((s) => ids.includes(s.mmsi));
    if (a.lat !== null && a.lon !== null) at.push({ lat: a.lat, lon: a.lon });
    if (at.length === 0) return;
    // One office alone on the water says nothing: the port itself stays in view beside it.
    if (home) at.push(home);
    frame(map, at, 13);
  }, [ready, agentId]);

  return (
    <>
      <div ref={container} className="port-map" data-testid="port-map" data-ready={ready} />
      <div className="port-map-zoom">
        <button type="button" aria-label={words.zoomIn} onClick={() => mapRef.current?.zoomIn()}>+</button>
        <button type="button" aria-label={words.zoomOut} onClick={() => mapRef.current?.zoomOut()}>−</button>
      </div>
    </>
  );
}
