/** Every port as a faint point on the world (tek dünya Phase 2.7). */
import type maplibregl from 'maplibre-gl';
import type { Port } from '../data/ports';

const ID = 'world-ports';

export function drawPorts(map: maplibregl.Map, ports: readonly Port[], before: string): void {
  if (map.getSource(ID) || ports.length === 0) return;
  map.addSource(ID, {
    type: 'geojson',
    data: {
      type: 'FeatureCollection',
      features: ports.map((p) => ({ type: 'Feature', properties: { unlocode: p.unlocode }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } })),
    },
  });
  map.addLayer(
    {
      id: ID,
      type: 'circle',
      source: ID,
      // Faint already on the planet, brighter closer in.
      paint: {
        'circle-color': '#a9bccb',
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 0.6, 8, 3],
        'circle-opacity': ['interpolate', ['linear'], ['zoom'], 1, 0.2, 8, 0.7],
      },
    },
    before
  );
}
