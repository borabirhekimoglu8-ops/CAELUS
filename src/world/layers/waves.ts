/**
 * Sea light from the model wave grid (tek dünya Phase 2.1): one smooth image, dark blue for calm
 * water through to foam white, drawn under the land. The height is smoothed first and coloured
 * after; one soft circle per cell made dots and rings.
 */
import type maplibregl from 'maplibre-gl';
import type { WaveGridFile } from '../../domain/seaLayers/grid';
import { stepNear } from '../data/seaGrid';
import { windBracket as timeBracket } from './wind';
import type { WorldLayer } from './layer';

/** Height in metres to red, green, blue. Up to 15 m, so that a big storm is not flat white. */
const RAMP: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 10, 42, 74], [1.5, 20, 80, 122], [4, 44, 134, 176], [8, 143, 208, 224], [15, 238, 246, 250],
];

/** On a light chart calm water is pale and a storm deep; on the bridge only red light is left. */
const RAMPS: Record<WaveLook, typeof RAMP> = {
  dark: RAMP,
  day: [[0, 207, 223, 228], [1.5, 160, 197, 212], [4, 104, 158, 185], [8, 44, 110, 148], [15, 16, 54, 92]],
  bridge: [[0, 10, 1, 0], [1.5, 26, 4, 2], [4, 56, 10, 5], [8, 104, 26, 16], [15, 190, 60, 40]],
};

export type WaveLook = 'dark' | 'day' | 'bridge';

export function waveColour(h: number, look: WaveLook = 'dark'): [number, number, number] {
  const ramp = RAMPS[look];
  const i = ramp.findIndex(([at]) => h <= at);
  if (i === 0) return [ramp[0]![1], ramp[0]![2], ramp[0]![3]];
  if (i < 0) return [ramp.at(-1)![1], ramp.at(-1)![2], ramp.at(-1)![3]];
  const [a, b] = [ramp[i - 1]!, ramp[i]!];
  const k = (h - a[0]) / (b[0] - a[0]);
  return [1, 2, 3].map((j) => Math.round(a[j]! + (b[j]! - a[j]!) * k)) as [number, number, number];
}

/**
 * Empty cells next to the sea take their neighbours' mean, three rings deep, so the coast has no
 * dark halo. For drawing only: the land covers them, and a number read at a point stays unknown.
 */
export function fillCoast(values: ReadonlyArray<number | null>, nlat: number, nlon: number): Array<number | null> {
  let field = Array.from({ length: nlat * nlon }, (_, i) => values[i] ?? null);
  for (let pass = 0; pass < 3; pass++) {
    field = field.map((v, i) => {
      if (v !== null) return v;
      const r = Math.floor(i / nlon);
      const c = i % nlon;
      let sum = 0;
      let n = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (r + dr < 0 || r + dr >= nlat) continue;
          const near = field[(r + dr) * nlon + ((c + dc + nlon) % nlon)];
          if (near === null || near === undefined) continue;
          sum += near;
          n++;
        }
      }
      return n ? sum / n : null;
    });
  }
  return field;
}

/** Which two steps to draw between, and how far along in sixths; outside the model times, the nearest step. */
export function waveMix(validUtc: readonly string[], atMs: number): { from: number; to: number; part: number } | null {
  const between = timeBracket(validUtc, atMs);
  if (!between) {
    const near = stepNear(validUtc, atMs);
    return near === null ? null : { from: near, to: near, part: 0 };
  }
  return { from: between.from, to: between.to, part: Math.round(between.part * 6) / 6 };
}

/** Metres between two steps; where only one of them has a value, that one. */
function heightsAt(file: WaveGridFile, from: number, to: number, part: number): ReadonlyArray<number | null> {
  const a = file.steps[from]?.wave_height_m ?? [];
  const b = file.steps[to]?.wave_height_m ?? [];
  if (part === 0) return a;
  return a.map((v, i) => {
    const w = b[i] ?? null;
    return v === null ? w : w === null ? v : v + (w - v) * part;
  });
}

/** Cubic B-spline weights of the four cells around a point `t` of the way between the middle two. */
const spline = (t: number) => [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t ** 2 + 4) / 6, (-3 * t ** 3 + 3 * t ** 2 + 3 * t + 1) / 6, t ** 3 / 6];

/** The wave field as a Web Mercator square of RGBA; clear where the grid has nothing. */
export function waveField(file: WaveGridFile, step: number, size: number, to = step, part = 0, look: WaveLook = 'dark'): Uint8ClampedArray {
  const { nlat, nlon, lat_min, lon_min, step_deg } = file;
  const field = fillCoast(heightsAt(file, step, to, part), nlat, nlon);
  const pixels = new Uint8ClampedArray(size * size * 4);
  for (let row = 0; row < size; row++) {
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (row + 0.5)) / size))) * 180) / Math.PI;
    const y = (lat - lat_min) / step_deg;
    if (y < 0 || y > nlat - 1) continue;
    const r0 = Math.floor(y);
    const wy = spline(y - r0);
    for (let column = 0; column < size; column++) {
      const lon = -180 + (360 * (column + 0.5)) / size;
      const x = ((((lon - lon_min) % 360) + 360) % 360) / step_deg;
      const c0 = Math.floor(x);
      const wx = spline(x - c0);
      let sum = 0;
      let weight = 0;
      for (let i = 0; i < 4; i++) {
        const r = Math.min(nlat - 1, Math.max(0, r0 + i - 1));
        for (let j = 0; j < 4; j++) {
          const h = field[r * nlon + ((c0 + j - 1 + nlon) % nlon)];
          if (h === null || h === undefined) continue;
          sum += h * wy[i]! * wx[j]!;
          weight += wy[i]! * wx[j]!;
        }
      }
      if (weight < 0.5) continue;
      pixels.set([...waveColour(sum / weight, look), 255], (row * size + column) * 4);
    }
  }
  return pixels;
}

function paint(file: WaveGridFile, mix: { from: number; to: number; part: number }, size: number, look: WaveLook): string | null {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const image = context.createImageData(size, size);
  image.data.set(waveField(file, mix.from, size, mix.to, mix.part, look));
  context.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

/** The whole Web Mercator square, clockwise from the top left. */
const WORLD: [[number, number], [number, number], [number, number], [number, number]] = [
  [-180, 85.051129], [180, 85.051129], [180, -85.051129], [-180, -85.051129],
];

export interface WaveLayer extends WorldLayer<maplibregl.Map> {
  setGrid(file: WaveGridFile | null): void;
  /** The model step on show, `null` when the grid does not reach the world's time. */
  step(): number | null;
  setLook(look: WaveLook): void;
}

const ID = 'world-waves';

export function createWaveLayer(before: string): WaveLayer {
  let map: maplibregl.Map | null = null;
  let grid: WaveGridFile | null = null;
  let atMs: number | null = null;
  let size = 512;
  let shown: number | null = null;
  let drawn = '';
  let under = before;
  let look: WaveLook = 'dark';

  const draw = () => {
    const times = grid?.steps.map((s) => s.valid_utc) ?? [];
    // Numbers are read from the nearest model step; only the light moves smoothly between steps.
    shown = atMs !== null ? stepNear(times, atMs) : null;
    const mix = atMs !== null ? waveMix(times, atMs) : null;
    if (!map) return;
    const key = grid && mix ? `${grid.generated_utc}|${mix.from}|${mix.to}|${mix.part}|${size}|${look}` : '';
    if (key === drawn) return;
    drawn = key;
    const url = grid && mix ? paint(grid, mix, size, look) : null;
    if (!url) {
      if (map.getLayer(ID)) map.setLayoutProperty(ID, 'visibility', 'none');
      return;
    }
    const source = map.getSource(ID) as maplibregl.ImageSource | undefined;
    if (source) {
      source.updateImage({ url });
      map.setLayoutProperty(ID, 'visibility', 'visible');
      return;
    }
    map.addSource(ID, { type: 'image', url, coordinates: WORLD });
    map.addLayer({ id: ID, type: 'raster', source: ID, maxzoom: 9, paint: { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0.85, 9, 0], 'raster-fade-duration': 0 } }, under);
  };

  return {
    id: ID,
    mount(host) {
      map = host;
      under = before;
      draw();
    },
    update(time) {
      atMs = time.atMs;
      draw();
    },
    setQuality(quality) {
      size = quality.waveDetail === 'full' ? 512 : 256;
      draw();
    },
    setGrid(file) {
      grid = file;
      draw();
    },
    step: () => shown,
    setLook(next) {
      look = next;
      draw();
    },
    dispose() {
      if (map?.getLayer(ID)) map.removeLayer(ID);
      if (map?.getSource(ID)) map.removeSource(ID);
      map = null;
      drawn = '';
    },
  };
}
