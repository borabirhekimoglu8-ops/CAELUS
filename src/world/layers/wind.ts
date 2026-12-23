/**
 * Wind streamlines from the model wind grid (tek dünya Phase 2.2): white lines that follow the
 * 10 m wind, faint at the tail and bright at the head. The field is interpolated between two
 * model steps; outside the model's time range nothing is drawn.
 */
import type maplibregl from 'maplibre-gl';
import type { WindGridFile } from '../../domain/seaLayers/grid';
import type { WorldLayer } from './layer';

/** The two model steps around a time and how far it lies between them. */
export interface Bracket {
  readonly from: number;
  readonly to: number;
  readonly part: number;
}

/** `null` outside the model's time range: no extrapolation. */
export function windBracket(validUtc: readonly string[], atMs: number): Bracket | null {
  const times = validUtc.map((v) => Date.parse(v));
  for (let i = 0; i < times.length; i++) {
    const a = times[i]!;
    if (atMs === a) return { from: i, to: i, part: 0 };
    const b = times[i + 1];
    if (b !== undefined && atMs > a && atMs < b) return { from: i, to: i + 1, part: (atMs - a) / (b - a) };
  }
  return null;
}

/** Wind at a point in m/s, bilinear in space and linear in time; `null` when a corner was not sent. */
export function windAt(file: WindGridFile, at: Bracket, lon: number, lat: number): { u: number; v: number } | null {
  const columns = Math.round(360 / file.step_deg);
  const y = (lat - file.lat_min) / file.step_deg;
  const x = ((((lon - file.lon_min) % 360) + 360) % 360) / file.step_deg;
  const r = Math.floor(y);
  const c = Math.floor(x);
  if (r < 0 || y > file.nlat - 1) return null;
  const fy = y - r;
  const fx = x - c;
  const corners = [
    [r, c, (1 - fy) * (1 - fx)],
    [r, c + 1, (1 - fy) * fx],
    [r + 1, c, fy * (1 - fx)],
    [r + 1, c + 1, fy * fx],
  ] as const;
  let u = 0;
  let v = 0;
  for (const [row, column, weight] of corners) {
    if (weight === 0) continue;
    const i = row * file.nlon + (column % columns);
    for (const [step, share] of [[at.from, 1 - at.part], [at.to, at.part]] as const) {
      if (share === 0) continue;
      const su = file.steps[step]?.u_ms[i];
      const sv = file.steps[step]?.v_ms[i];
      if (su === null || su === undefined || sv === null || sv === undefined) return null;
      u += su * weight * share;
      v += sv * weight * share;
    }
  }
  return { u, v };
}

const SEGMENTS = 10;
const SEGMENT_S = 3600;
const METRES_PER_DEG = 111_320;

/** One line from each seed of a regular grid, following the wind for ten hours. */
export function streamlines(file: WindGridFile, at: Bracket, spacingDeg: number): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (let lat0 = -70; lat0 <= 70; lat0 += spacingDeg) {
    for (let lon0 = -180; lon0 < 180; lon0 += spacingDeg) {
      let lon = lon0;
      let lat = lat0;
      const line: [number, number][] = [[lon, lat]];
      for (let s = 0; s < SEGMENTS; s++) {
        const w = windAt(file, at, lon, lat);
        if (!w) break;
        lat += (w.v * SEGMENT_S) / METRES_PER_DEG;
        lon += (w.u * SEGMENT_S) / (METRES_PER_DEG * Math.cos((line[line.length - 1]![1] * Math.PI) / 180));
        if (Math.abs(lat) > 80) break;
        line.push([lon, lat]);
      }
      if (line.length > 1) features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: line } });
    }
  }
  return { type: 'FeatureCollection', features };
}

export interface WindLayer extends WorldLayer<maplibregl.Map> {
  setGrid(file: WindGridFile | null): void;
  /** The steps on show, `null` when the model does not reach the world's time. */
  bracket(): Bracket | null;
}

const ID = 'world-wind';
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

export function createWindLayer(before: string): WindLayer {
  let map: maplibregl.Map | null = null;
  let grid: WindGridFile | null = null;
  let atMs: number | null = null;
  let spacing = 6;
  let shown: Bracket | null = null;
  let drawn = '';

  const draw = () => {
    shown = grid && atMs !== null ? windBracket(grid.steps.map((s) => s.valid_utc), atMs) : null;
    const source = map?.getSource(ID) as maplibregl.GeoJSONSource | undefined;
    if (!source) return;
    // The lines move slowly: redrawing for a tenth of a model step is enough.
    const key = grid && shown ? `${grid.generated_utc}|${shown.from}|${shown.part.toFixed(1)}|${spacing}` : '';
    if (key === drawn) return;
    drawn = key;
    source.setData(grid && shown ? streamlines(grid, shown, spacing) : EMPTY);
  };

  return {
    id: ID,
    mount(host) {
      map = host;
      host.addSource(ID, { type: 'geojson', lineMetrics: true, data: EMPTY });
      host.addLayer(
        {
          id: ID,
          type: 'line',
          source: ID,
          maxzoom: 9,
          paint: {
            'line-width': 1.2,
            'line-gradient': ['interpolate', ['linear'], ['line-progress'], 0, 'rgba(255,255,255,0)', 1, 'rgba(255,255,255,0.7)'],
            'line-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0.8, 9, 0],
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
      spacing = quality.waveDetail === 'full' ? 6 : 10;
      draw();
    },
    setGrid(file) {
      grid = file;
      draw();
    },
    bracket: () => shown,
    dispose() {
      if (map?.getLayer(ID)) map.removeLayer(ID);
      if (map?.getSource(ID)) map.removeSource(ID);
      map = null;
      drawn = '';
    },
  };
}
