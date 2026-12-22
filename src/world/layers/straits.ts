/**
 * A ring at each chokepoint (tek dünya Phase 2.5): thicker with more daily transits, dashed when
 * the count is not known, red when PortWatch marks a disruption.
 */
import type maplibregl from 'maplibre-gl';
import type { Strait } from '../data/straits';

const RADIUS_DEG = 1.4;
const POINTS = 36;

export function ringWidth(daily: number): number {
  return 1.5 + Math.min(4, Math.sqrt(daily) / 4);
}

export function straitRings(straits: readonly Strait[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: straits.map((s) => {
      const lonScale = Math.max(0.2, Math.cos((s.lat * Math.PI) / 180));
      const ring = Array.from({ length: POINTS + 1 }, (_, i) => {
        const a = (i / POINTS) * Math.PI * 2;
        return [s.lon + (RADIUS_DEG * Math.cos(a)) / lonScale, s.lat + RADIUS_DEG * Math.sin(a)];
      });
      return {
        type: 'Feature',
        properties: { known: s.daily !== null, width: s.daily === null ? 1.5 : ringWidth(s.daily), disrupted: s.disruption !== null },
        geometry: { type: 'LineString', coordinates: ring },
      };
    }),
  };
}

const ID = 'world-straits';
const COLOR: maplibregl.ExpressionSpecification = ['case', ['get', 'disrupted'], '#b8452f', '#a9bccb'];
const FADE: maplibregl.ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 6, 0.9, 8, 0];

export function drawStraits(map: maplibregl.Map, straits: readonly Strait[], before: string): void {
  const data = straitRings(straits);
  const source = map.getSource(ID) as maplibregl.GeoJSONSource | undefined;
  if (source) {
    source.setData(data);
    return;
  }
  map.addSource(ID, { type: 'geojson', data });
  map.addLayer({ id: ID, type: 'line', source: ID, maxzoom: 8, filter: ['get', 'known'], paint: { 'line-color': COLOR, 'line-width': ['get', 'width'], 'line-opacity': FADE } }, before);
  map.addLayer({ id: `${ID}-unknown`, type: 'line', source: ID, maxzoom: 8, filter: ['!', ['get', 'known']], paint: { 'line-color': COLOR, 'line-width': 1.5, 'line-dasharray': [2, 2], 'line-opacity': FADE } }, before);
}
