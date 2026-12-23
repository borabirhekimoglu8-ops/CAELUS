/**
 * The port close up, for any place in the world: the real coastline, the depth of the sea, piers,
 * quays, breakwaters and building outlines from Overture Maps, read through our own Worker
 * (functions/api/tiles/_earth.ts). It takes over from the coarse world coast between zoom 7 and 8.
 * A building stands up only where the source gives its height; the others stay a flat outline.
 */
import type maplibregl from 'maplibre-gl';
import { computePhysicalSolarAngleCore } from '../../three/solarAngle';

export const EARTH_ZOOM = 7;
const API = '/api/tiles/earth';
export const EARTH_CREDIT = '© OpenStreetMap, Overture Maps';

export type SeaColours = Readonly<Record<'water' | 'land' | 'coast' | 'text' | 'live' | 'warn' | 'act', string>>;

type Rgb = readonly [number, number, number];
const rgb = (hex: string): Rgb => {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
/** `share` of `b` in `a`. Both are #rrggbb. */
export function mix(a: string, b: string, share: number): string {
  if (!/^#[\da-f]{6}$/i.test(a) || !/^#[\da-f]{6}$/i.test(b)) return a;
  const [x, y] = [rgb(a), rgb(b)];
  return `rgb(${x.map((v, i) => Math.round(v + (y[i]! - v) * share)).join(',')})`;
}
const bright = (hex: string) => /^#[\da-f]{6}$/i.test(hex) && rgb(hex).reduce((n, v) => n + v, 0) > 380;

/** Metres where the shade of the water changes; the source draws one area for each. */
const DEPTHS = [0, 10, 25, 50, 100, 200, 500, 1000, 2000] as const;

/** Up close by day the sea takes a clear blue-green, so that it stands apart from the pale land. */
const DAY_SEA = '#7fb8c4';
const DAY_SHALLOW = '#a9d5d6';
const shallows = (c: SeaColours) => (bright(c.water) ? DAY_SHALLOW : mix(c.water, c.live, 0.15));

/** Shallow water is lit from below, deep water takes the dark of the sea. */
export function depthShade(c: SeaColours): unknown {
  const [sea, shallow, most] = bright(c.water) ? [DAY_SEA, DAY_SHALLOW, 1] : [c.water, c.live, 0.15];
  const deep = bright(c.water) ? '#1f5f7a' : '#000000';
  return [
    'interpolate', ['linear'], ['coalesce', ['get', 'depth'], 0],
    ...DEPTHS.flatMap((m, i) => {
      const t = i / (DEPTHS.length - 1);
      return [m, t < 0.4 ? mix(sea, shallow, most * (1 - t / 0.4)) : mix(sea, deep, 0.45 * ((t - 0.4) / 0.6))];
    }),
  ];
}

/** The colour of a facility: the design's gold, darker by day so that it reads on pale land. */
export const gold = (c: SeaColours): string => (bright(c.water) ? c.warn : c.act);

type Paint = readonly [layer: string, prop: string, value: unknown];

export const earthPaints = (c: SeaColours): readonly Paint[] => [
  ['earth-depth', 'fill-color', depthShade(c)],
  ['earth-land', 'fill-color', c.land],
  ['earth-green', 'fill-color', mix(c.land, c.live, bright(c.water) ? 0.3 : 0.5)],
  ['earth-town', 'fill-color', mix(c.land, c.coast, 0.6)],
  ['earth-works', 'fill-color', mix(c.land, c.text, 0.3)],
  ['earth-inland', 'fill-color', shallows(c)],
  ['earth-coast-glow', 'line-color', c.live],
  ['earth-coast', 'line-color', mix(c.coast, c.text, 0.35)],
  ['earth-buildings', 'fill-color', mix(c.land, c.text, 0.34)],
  ['earth-towers', 'fill-extrusion-color', mix(c.land, c.text, 0.42)],
  ['earth-pier-areas', 'fill-color', mix(c.land, c.text, 0.55)],
  ['earth-piers', 'line-color', c.text],
];

const PIER = ['in', ['get', 'class'], ['literal', ['pier', 'quay', 'breakwater', 'groyne', 'dam']]];
/** Before zoom 7 the background is open sea; after it, the shallow water that no depth area covers. */
export const seaFloor = (c: SeaColours): unknown => ['interpolate', ['linear'], ['zoom'], 7, c.water, 7.8, shallows(c)];
const from = (at: number, full: number, top: number) => ['interpolate', ['linear'], ['zoom'], at, 0, full, top];

const layers = (): maplibregl.LayerSpecification[] =>
  [
    { id: 'earth-depth', type: 'fill', 'source-layer': 'bathymetry', layout: { 'fill-sort-key': ['coalesce', ['get', 'depth'], 0] }, paint: { 'fill-opacity': from(EARTH_ZOOM, 7.8, 1), 'fill-antialias': false } },
    // The coast lies under the land: the land comes in pieces, and their inner edges must not show.
    { id: 'earth-coast-glow', type: 'line', 'source-layer': 'land', filter: ['all', ['==', ['geometry-type'], 'Polygon'], ['==', ['get', 'subtype'], 'land']], paint: { 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 2, 12, 5, 16, 12], 'line-blur': ['interpolate', ['linear'], ['zoom'], 9, 2, 12, 5, 16, 12], 'line-opacity': from(EARTH_ZOOM, 9, 0.4) } },
    { id: 'earth-coast', type: 'line', 'source-layer': 'land', filter: ['all', ['==', ['geometry-type'], 'Polygon'], ['==', ['get', 'subtype'], 'land']], paint: { 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.6, 15, 3], 'line-opacity': from(EARTH_ZOOM, 7.8, 0.9) } },
    { id: 'earth-land', type: 'fill', 'source-layer': 'land', filter: ['all', ['==', ['geometry-type'], 'Polygon'], ['==', ['get', 'subtype'], 'land']], paint: { 'fill-opacity': from(EARTH_ZOOM, 7.8, 1), 'fill-antialias': false } },
    { id: 'earth-green', type: 'fill', 'source-layer': 'land_cover', filter: ['in', ['get', 'subtype'], ['literal', ['forest', 'mangrove', 'wetland', 'shrub']]], paint: { 'fill-opacity': from(EARTH_ZOOM, 11, 0.16), 'fill-antialias': false } },
    { id: 'earth-town', type: 'fill', 'source-layer': 'land_cover', filter: ['==', ['get', 'subtype'], 'urban'], paint: { 'fill-opacity': from(EARTH_ZOOM, 11, 0.22), 'fill-antialias': false } },
    { id: 'earth-works', type: 'fill', 'source-layer': 'land_use', filter: ['all', ['==', ['geometry-type'], 'Polygon'], ['in', ['get', 'class'], ['literal', ['industrial', 'marina', 'port', 'harbour']]]], paint: { 'fill-opacity': from(EARTH_ZOOM, 11.5, 0.3), 'fill-antialias': false } },
    { id: 'earth-inland', type: 'fill', 'source-layer': 'water', filter: ['all', ['==', ['geometry-type'], 'Polygon'], ['!', ['in', ['get', 'subtype'], ['literal', ['ocean', 'physical', 'human_made']]]]], paint: { 'fill-opacity': from(EARTH_ZOOM, 7.8, 1), 'fill-antialias': false } },
    { id: 'earth-buildings', type: 'fill', source: 'earth-buildings', 'source-layer': 'building', minzoom: 12.5, paint: { 'fill-opacity': from(12.5, 14, 0.75) } },
    { id: 'earth-pier-areas', type: 'fill', 'source-layer': 'infrastructure', minzoom: 12, filter: ['all', ['==', ['geometry-type'], 'Polygon'], PIER], paint: { 'fill-opacity': 0.9 } },
    { id: 'earth-piers', type: 'line', 'source-layer': 'infrastructure', minzoom: 12, filter: PIER, paint: { 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.8, 16, 2.4], 'line-opacity': 0.85 } },
    {
      id: 'earth-towers',
      type: 'fill-extrusion',
      source: 'earth-buildings',
      'source-layer': 'building',
      minzoom: 13,
      filter: ['has', 'height'],
      paint: { 'fill-extrusion-height': ['get', 'height'], 'fill-extrusion-base': ['coalesce', ['get', 'min_height'], 0], 'fill-extrusion-opacity': 0.9, 'fill-extrusion-vertical-gradient': true },
    },
  ].map((l) => ({ source: 'earth', ...l }) as unknown as maplibregl.LayerSpecification);

/** The layers a press on a pier can hit. */
export const PIER_LAYERS = ['earth-piers', 'earth-pier-areas'] as const;

/** Adds the close-up once its newest release is known. `false`: the source is silent, the map stays as it was. */
export async function addEarth(map: maplibregl.Map, before: string, colours: () => SeaColours, signal: AbortSignal): Promise<boolean> {
  let release: unknown;
  try {
    const reply = await fetch(API, { signal });
    release = reply.ok ? ((await reply.json()) as { release?: unknown }).release : null;
  } catch {
    return false;
  }
  if (signal.aborted || typeof release !== 'string' || map.getSource('earth')) return false;
  const tiles = (theme: string) => [`pmtiles://${window.location.origin}${API}/${release}/${theme}.pmtiles/{z}/{x}/{y}`];
  map.addSource('earth', { type: 'vector', tiles: tiles('base'), minzoom: Math.floor(EARTH_ZOOM), maxzoom: 13 });
  map.addSource('earth-buildings', { type: 'vector', tiles: tiles('buildings'), minzoom: 13, maxzoom: 14 });
  for (const layer of layers()) map.addLayer(layer, before);
  for (const [layer, prop, value] of earthPaints(colours())) map.setPaintProperty(layer, prop, value);
  return true;
}

/** The light on the buildings and the sky above them stand where the sun stands over the port now. */
export function lightFromSun(map: maplibregl.Map, at: { lat: number; lon: number }, c: SeaColours, nowMs = Date.now()): void {
  const sun = computePhysicalSolarAngleCore(nowMs, at.lat, at.lon);
  const up = Math.max(8, sun.elevationDeg);
  map.setLight({ anchor: 'map', position: [1.4, sun.azimuthDeg, 90 - up], color: sun.elevationDeg > 12 ? '#ffffff' : sun.elevationDeg > -4 ? '#ffd9ad' : '#b9cbe6', intensity: sun.elevationDeg > 0 ? 0.45 : 0.25 });
  map.setSky({ 'sky-color': c.water, 'horizon-color': mix(c.water, c.live, 0.3), 'fog-color': c.water, 'sky-horizon-blend': 0.7, 'horizon-fog-blend': 0.8, 'fog-ground-blend': 0.75, 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.7, 6, 0.4, 9, 0] });
}
