/**
 * Sea light from the model wave grid (tek dünya Phase 2.1): one soft glow per grid cell, dark blue
 * for calm water through to foam white, drawn under the land.
 */
import type maplibregl from 'maplibre-gl';
import type { WaveGridFile } from '../../domain/seaLayers/grid';
import { stepNear } from '../data/seaGrid';
import type { WorldLayer } from './layer';

export function wavePoints(file: WaveGridFile, step: number, stride: number): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  const values = file.steps[step]?.wave_height_m ?? [];
  for (let r = 0; r < file.nlat; r += stride) {
    for (let c = 0; c < file.nlon; c += stride) {
      const h = values[r * file.nlon + c];
      if (h === null || h === undefined) continue;
      features.push({
        type: 'Feature',
        properties: { h },
        geometry: { type: 'Point', coordinates: [file.lon_min + c * file.step_deg, file.lat_min + r * file.step_deg] },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

/** Glow radius in pixels: about one grid cell across at each zoom. */
const radius = (stride: number): maplibregl.ExpressionSpecification => [
  'interpolate', ['exponential', 2], ['zoom'], 0, 2.6 * stride, 8, 2.6 * stride * 256,
];

export interface WaveLayer extends WorldLayer<maplibregl.Map> {
  setGrid(file: WaveGridFile | null): void;
  /** The model step on show, `null` when the grid does not reach the world's time. */
  step(): number | null;
}

const ID = 'world-waves';

export function createWaveLayer(before: string): WaveLayer {
  let map: maplibregl.Map | null = null;
  let grid: WaveGridFile | null = null;
  let atMs: number | null = null;
  let stride = 1;
  let shown: number | null = null;
  let drawn = '';

  const draw = () => {
    shown = grid && atMs !== null ? stepNear(grid.steps.map((s) => s.valid_utc), atMs) : null;
    const source = map?.getSource(ID) as maplibregl.GeoJSONSource | undefined;
    if (!source) return;
    const key = grid && shown !== null ? `${grid.generated_utc}|${shown}|${stride}` : '';
    if (key === drawn) return;
    drawn = key;
    source.setData(grid && shown !== null ? wavePoints(grid, shown, stride) : { type: 'FeatureCollection', features: [] });
    map?.setPaintProperty(ID, 'circle-radius', radius(stride));
  };

  return {
    id: ID,
    mount(host) {
      map = host;
      host.addSource(ID, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      host.addLayer(
        {
          id: ID,
          type: 'circle',
          source: ID,
          maxzoom: 9,
          paint: {
            'circle-color': ['interpolate', ['linear'], ['get', 'h'], 0, '#0a2a4a', 1, '#14507a', 2.5, '#2c86b0', 4, '#8fd0e0', 6, '#eef6fa'],
            'circle-radius': radius(1),
            'circle-blur': 1,
            'circle-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0.85, 9, 0],
            'circle-pitch-alignment': 'map',
          },
        },
        before
      );
      draw();
    },
    update(time) {
      atMs = time.atMs;
      draw();
    },
    setQuality(quality) {
      stride = quality.waveDetail === 'full' ? 1 : 2;
      draw();
    },
    setGrid(file) {
      grid = file;
      draw();
    },
    step: () => shown,
    dispose() {
      if (map?.getLayer(ID)) map.removeLayer(ID);
      if (map?.getSource(ID)) map.removeSource(ID);
      map = null;
      drawn = '';
    },
  };
}
