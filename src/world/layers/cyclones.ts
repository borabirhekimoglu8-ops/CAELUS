/** Each active storm: its eye, the track GDACS gives and the forecast cone (tek dünya Phase 2.6). */
import type maplibregl from 'maplibre-gl';
import type { CyclonePackEntry } from '../../domain/seaLayers/cyclones';
import { isPlace } from '../data/cyclones';

export function stormFeatures(storms: readonly CyclonePackEntry[]): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (const storm of storms) {
    const properties = { red: storm.alertLevel === 'Red' };
    if (isPlace(storm.position)) features.push({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: storm.position } });
    const track = (storm.geometry?.track ?? []).filter(isPlace);
    if (track.length > 1) features.push({ type: 'Feature', properties: { ...properties, kind: 'track' }, geometry: { type: 'LineString', coordinates: track } });
    for (const ring of storm.geometry?.cone ?? []) {
      const cone = ring.filter(isPlace);
      if (cone.length > 3) features.push({ type: 'Feature', properties: { ...properties, kind: 'cone' }, geometry: { type: 'LineString', coordinates: cone } });
    }
  }
  return { type: 'FeatureCollection', features };
}

const ID = 'world-cyclones';
const COLOR: maplibregl.ExpressionSpecification = ['case', ['get', 'red'], '#b8452f', '#eef3f7'];

export function drawCyclones(map: maplibregl.Map, storms: readonly CyclonePackEntry[], before: string): void {
  const data = stormFeatures(storms);
  const source = map.getSource(ID) as maplibregl.GeoJSONSource | undefined;
  if (source) {
    source.setData(data);
    return;
  }
  map.addSource(ID, { type: 'geojson', data });
  map.addLayer({ id: `${ID}-cone`, type: 'line', source: ID, filter: ['==', ['get', 'kind'], 'cone'], paint: { 'line-color': COLOR, 'line-width': 1, 'line-dasharray': [3, 2], 'line-opacity': 0.7 } }, before);
  map.addLayer({ id: `${ID}-track`, type: 'line', source: ID, filter: ['==', ['get', 'kind'], 'track'], paint: { 'line-color': COLOR, 'line-width': 2 } }, before);
  map.addLayer({ id: ID, type: 'circle', source: ID, filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 7, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-width': 3, 'circle-stroke-color': COLOR } }, before);
}
