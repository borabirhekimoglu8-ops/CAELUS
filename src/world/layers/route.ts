/**
 * One ship's way ahead: a line as thick as the waves it will meet, dashed where they are not known,
 * and a ring at the point chosen on the wave section.
 */
import type maplibregl from 'maplibre-gl';
import type { RoutePoint, ShipRoute } from '../route/shipRoute';

export function routeWidth(waveM: number): number {
  return 1.5 + Math.min(12, waveM) * 0.75;
}

/** One line per stretch; a stretch is known when both of its ends are. */
export function routeFeatures(route: ShipRoute | null, chosen: RoutePoint | null): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  route?.points.forEach((p, i, all) => {
    const before = all[i - 1];
    if (!before) return;
    const known = p.waveM !== null && before.waveM !== null;
    const width = known ? routeWidth((p.waveM! + before.waveM!) / 2) : 1.5;
    const last = features.at(-1);
    // Dashes only read as dashes on a line that is not cut up.
    if (!known && last?.properties?.known === false) (last.geometry as GeoJSON.LineString).coordinates.push([p.lon, p.lat]);
    else features.push({ type: 'Feature', properties: { known, width }, geometry: { type: 'LineString', coordinates: [[before.lon, before.lat], [p.lon, p.lat]] } });
  });
  if (chosen) features.push({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [chosen.lon, chosen.lat] } });
  return { type: 'FeatureCollection', features };
}

const ID = 'world-route';
const COLOUR = '#9fe8df';

export function drawRoute(map: maplibregl.Map, route: ShipRoute | null, chosen: RoutePoint | null, before: string): void {
  const data = routeFeatures(route, chosen);
  const source = map.getSource(ID) as maplibregl.GeoJSONSource | undefined;
  if (source) {
    source.setData(data);
    return;
  }
  if (!route) return;
  const under = map.getLayer(before) ? before : undefined;
  map.addSource(ID, { type: 'geojson', data });
  map.addLayer({ id: ID, type: 'line', source: ID, filter: ['==', ['get', 'known'], true], layout: { 'line-cap': 'round' }, paint: { 'line-color': COLOUR, 'line-width': ['get', 'width'], 'line-opacity': 0.75 } }, under);
  map.addLayer({ id: `${ID}-unknown`, type: 'line', source: ID, filter: ['==', ['get', 'known'], false], paint: { 'line-color': COLOUR, 'line-width': 1.5, 'line-dasharray': [2, 2], 'line-opacity': 0.75 } }, under);
  map.addLayer({ id: `${ID}-point`, type: 'circle', source: ID, filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 7, 'circle-opacity': 0, 'circle-stroke-color': '#eef3f7', 'circle-stroke-width': 2 } }, under);
}
