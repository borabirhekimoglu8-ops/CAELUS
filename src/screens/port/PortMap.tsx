/**
 * The sea in front of the chosen port, with the ships that report a position there. Without a port
 * it is the whole world with every port as a point; pressing one opens it.
 */
import { useEffect, useRef, useState } from 'react';
import type maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { LIGHTING_CHANGE_EVENT } from '../../theme/caelusPalette';
import { fetchPortShape, hasShape, portView, type PortShape } from '../../world/data/portShape';
import type { StageShip } from '../../world/data/ships';
import { hullPolygon, wakeLine } from '../../world/layers/hull';
import { mountWorldMap } from '../../world/mapHost';
import { shipState } from '../../world/region';
import type { PortAgent } from './portAgents';
import type { PagePort, PortWarning } from './portLive';

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
const worldView = (el: HTMLElement) => ({ center: [20, 25] as [number, number], zoom: el.clientWidth < 760 ? 0.7 : 1.7 });
/** The shipped coast is too coarse for a port: up close it would put ships on land, so it fades out. */
const COARSE_FADE: maplibregl.ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 7, 1, 9, 0];
/** Distance rings around a port that has no drawn harbour, nautical miles. */
const RINGS_NM = [5, 10] as const;

type Colours = Readonly<Record<'water' | 'land' | 'coast' | 'text' | 'live' | 'warn', string>>;

function readColours(el: Element): Colours {
  const css = getComputedStyle(el);
  const v = (name: string) => css.getPropertyValue(`--sea-${name}`).trim() || '#808080';
  return { water: v('water'), land: v('land'), coast: v('coast'), text: v('text'), live: v('live'), warn: v('warn') };
}

/** Every colour on the map, so that a change of light repaints the same layers. */
const paints = (c: Colours): ReadonlyArray<readonly [layer: string, prop: string, value: unknown]> => [
  ['sea', 'background-color', c.water],
  ['land', 'fill-color', c.land],
  ['coast', 'line-color', c.coast],
  ['quay-area', 'fill-color', c.live],
  ['quay', 'line-color', ['match', ['get', 'kind'], 'coast', c.coast, 'anchorage', c.warn, c.text]],
  ['rings', 'line-color', c.coast],
  ['here', 'circle-color', c.text],
  ['ports', 'circle-color', c.live],
  ['offices', 'circle-color', c.text],
  ['offices', 'circle-stroke-color', c.water],
  ['wakes', 'line-color', c.live],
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
    },
    layers: [
      { id: 'sea', type: 'background' },
      { id: 'land', type: 'fill', source: 'base', 'source-layer': 'land', paint: { 'fill-opacity': COARSE_FADE } },
      { id: 'coast', type: 'line', source: 'base', 'source-layer': 'coastline', paint: { 'line-width': 1, 'line-opacity': COARSE_FADE } },
      { id: 'quay-area', type: 'fill', source: 'harbour', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-opacity': 0.08 } },
      { id: 'quay', type: 'line', source: 'harbour', paint: { 'line-width': 1.1, 'line-opacity': 0.7 } },
      { id: 'rings', type: 'line', source: 'rings', filter: ['==', ['geometry-type'], 'LineString'], minzoom: 6, paint: { 'line-width': 1, 'line-opacity': 0.7 } },
      { id: 'here', type: 'circle', source: 'rings', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 3 } },
      { id: 'ports', type: 'circle', source: 'ports', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 1.1, 5, 2.4, 9, 4], 'circle-opacity': ['interpolate', ['linear'], ['zoom'], 1, 0.55, 6, 0.8] } },
      { id: 'warnings', type: 'circle', source: 'warnings', paint: { 'circle-radius': 6, 'circle-opacity': 0, 'circle-stroke-width': 1.5 } },
      // The agencies' offices: small dark points ashore, the chosen one larger.
      { id: 'offices', type: 'circle', source: 'offices', minzoom: 8, paint: { 'circle-radius': ['case', ['get', 'chosen'], 7, 2.6], 'circle-opacity': ['case', ['get', 'chosen'], 1, 0.7], 'circle-stroke-width': 1 } },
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

function ring(at: { lat: number; lon: number }, nm: number): GeoJSON.Feature {
  const up = nm / 60;
  const across = up / Math.max(0.05, Math.cos((at.lat * Math.PI) / 180));
  const coordinates = Array.from({ length: 73 }, (_, i) => [at.lon + across * Math.sin((i * Math.PI) / 36), at.lat + up * Math.cos((i * Math.PI) / 36)]);
  return { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } };
}

/** The words stand over the left of a wide screen, so the port goes to the right of them. */
const besideWords = (map: maplibregl.Map, share = 0.36) => {
  const width = map.getContainer().clientWidth;
  return { left: width > 900 ? width * share : 0, right: 0, top: 0, bottom: 0 };
};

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
  readonly onCredit: (credit: string | null) => void;
  readonly words: { readonly zoomIn: string; readonly zoomOut: string; readonly scrollHint: string; readonly touchHint: string };
}

export default function PortMap(props: PortMapProps) {
  const { port, ports, ships, warnings, offices, chosenAgent, chosenMmsi, onCredit, words } = props;
  const container = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = useState(false);
  const [shape, setShape] = useState<PortShape | null>(null);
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
        ...(start ? { center: [portView(start).lon, portView(start).lat] as [number, number], zoom: portView(start).zoom } : worldView(el)),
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
    const paint = () => {
      if (!map || host.isDisposed()) return;
      for (const [layer, prop, value] of paints(readColours(el))) if (map.getLayer(layer)) map.setPaintProperty(layer, prop, value);
    };
    // Before the first tile, so that the map never flashes in another colour.
    map?.on('style.load', paint);
    map?.on('load', () => setReady(true));
    map?.on('click', (e) => {
      const near: [maplibregl.PointLike, maplibregl.PointLike] = [[e.point.x - 10, e.point.y - 10], [e.point.x + 10, e.point.y + 10]];
      const { ships: shown, ports: known, offices: firms, onPickPort, onPickShip, onPickAgent } = latest.current;
      const hit = map.queryRenderedFeatures(near, { layers: ['ships', 'offices', 'ports'] });
      const ship = shown.find((s) => s.mmsi === hit.find((f) => f.layer.id === 'ships')?.properties.mmsi);
      const other = known.find((p) => p.unlocode === hit.find((f) => f.layer.id === 'ports')?.properties.unlocode);
      const firm = firms.find((a) => a.id === hit.find((f) => f.layer.id === 'offices')?.properties.id);
      if (firm && !ship) onPickAgent(firm);
      else if (ship || !other) onPickShip(ship ?? null);
      else onPickPort(other);
    });
    for (const layer of ['ships', 'offices', 'ports']) {
      map?.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'));
      map?.on('mouseleave', layer, () => (map.getCanvas().style.cursor = ''));
    }
    window.addEventListener(LIGHTING_CHANGE_EVENT, paint);
    return () => {
      window.removeEventListener(LIGHTING_CHANGE_EVENT, paint);
      mapRef.current = null;
      host.release();
    };
    // The map lives as long as the page; later changes of its content go through the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
    onCredit(shape?.attribution ?? null);
  }, [ready, shape, onCredit]);

  useEffect(() => {
    if (ready) put('rings', port && !hasShape(port.unlocode) ? collection([point(port.lon, port.lat, {}), ...RINGS_NM.map((nm) => ring(port, nm))]) : EMPTY);
  }, [ready, port]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const target = latest.current.port;
    const view = target ? portView(target) : null;
    map.flyTo({ ...(view ? { center: [view.lon, view.lat] as [number, number], zoom: view.zoom } : worldView(map.getContainer())), padding: besideWords(map), duration: 1800 });
  }, [ready, unlocode]);

  // Choosing an agent brings its office and its ships into view together.
  const agentId = chosenAgent?.id ?? null;
  useEffect(() => {
    const map = mapRef.current;
    const { chosenAgent: a, chosenMmsi: ids, ships: near, port: home } = latest.current;
    if (!ready || !map || !a) return;
    const at = near.filter((s) => ids.includes(s.mmsi)).map((s) => [s.lon, s.lat]);
    if (a.lat !== null && a.lon !== null) at.push([a.lon, a.lat]);
    if (at.length === 0) return;
    // One office alone on the water says nothing: the port itself stays in view beside it.
    if (home) at.push([home.lon, home.lat]);
    const lons = at.map((p) => p[0]);
    const lats = at.map((p) => p[1]);
    const box: [number, number, number, number] = [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
    // Every point has to be readable here, so the whole of the words' shade is kept free.
    const clear = besideWords(map, 0.52);
    const zoom = map.cameraForBounds(box, { padding: { top: 140, bottom: 70, right: 80, left: Math.max(70, clear.left - (map.getPadding().left ?? 0) + 40) }, maxZoom: 13 })?.zoom;
    map.flyTo({ center: [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], ...(zoom === undefined ? {} : { zoom }), padding: clear, duration: 1200 });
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
