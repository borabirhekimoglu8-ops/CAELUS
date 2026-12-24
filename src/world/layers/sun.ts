/**
 * Real day, dusk and night on the world (tek dünya Phase 2.3): a shade computed from the sun's
 * position at the world's time, faint light by day and darkness by night.
 */
import type maplibregl from 'maplibre-gl';
import { computePhysicalSolarAngleCore } from '../../three/solarAngle';
import type { WorldLayer } from './layer';

export type Daylight = 'day' | 'twilight' | 'night';

/** Sunset to the end of nautical twilight counts as twilight. */
export function daylightAt(elevationDeg: number): Daylight {
  return elevationDeg > 0 ? 'day' : elevationDeg > -12 ? 'twilight' : 'night';
}

const DAY = [120, 170, 210] as const;
const DAY_ALPHA = 0.16;
const NIGHT_ALPHA = 0.55;

/** RGBA of the shade at a sun elevation: day fades out to nothing at the horizon, then darkens. */
export function shadeAt(elevationDeg: number): readonly [number, number, number, number] {
  if (elevationDeg >= 0) return [...DAY, Math.round(255 * DAY_ALPHA * Math.min(1, elevationDeg / 8))];
  return [0, 0, 0, Math.round(255 * NIGHT_ALPHA * Math.min(1, -elevationDeg / 12))];
}

/** The latitude edge of the Web Mercator square the image is stretched over. */
export const EDGE_LAT = 85.0511;

/** A size × size shade whose rows are spaced as the map projects them (Web Mercator). */
export function shadeField(atMs: number, size: number): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(size * size * 4);
  for (let row = 0; row < size; row++) {
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (row + 0.5)) / size))) * 180) / Math.PI;
    for (let column = 0; column < size; column++) {
      const lon = -180 + (360 * (column + 0.5)) / size;
      pixels.set(shadeAt(computePhysicalSolarAngleCore(atMs, lat, lon).elevationDeg), (row * size + column) * 4);
    }
  }
  return pixels;
}

const ID = 'world-sun';
const SIZE = 256;
/** The terminator moves a degree in four minutes; redrawing faster shows nothing new. */
const REDRAW_MS = 4 * 60_000;

function paint(atMs: number): string | null {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  // Kept in memory, so reading it back does not wait for the map frames in the graphics queue.
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  const image = context.createImageData(SIZE, SIZE);
  image.data.set(shadeField(atMs, SIZE));
  context.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

export function createSunLayer(before: string): WorldLayer<maplibregl.Map> {
  let map: maplibregl.Map | null = null;
  let drawn: number | null = null;

  return {
    id: ID,
    mount(host) {
      map = host;
    },
    update(time) {
      if (!map || (drawn !== null && Math.abs(time.atMs - drawn) < REDRAW_MS)) return;
      const url = paint(time.atMs);
      if (!url) return;
      drawn = time.atMs;
      const source = map.getSource(ID) as maplibregl.ImageSource | undefined;
      if (source) {
        source.updateImage({ url });
        return;
      }
      map.addSource(ID, {
        type: 'image',
        url,
        coordinates: [[-180, EDGE_LAT], [180, EDGE_LAT], [180, -EDGE_LAT], [-180, -EDGE_LAT]],
      });
      // The shade leaves with the close views: from there the sun is told in words.
      map.addLayer({ id: ID, type: 'raster', source: ID, paint: { 'raster-fade-duration': 0, 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 6, 1, 9, 0] } }, map.getLayer(before) ? before : undefined);
    },
    setQuality() {},
    dispose() {
      if (map?.getLayer(ID)) map.removeLayer(ID);
      if (map?.getSource(ID)) map.removeSource(ID);
      map = null;
      drawn = null;
    },
  };
}
