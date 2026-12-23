/**
 * The moving surface of the sea at a port. Crests run the way the model's waves run, higher waves
 * show more light, and a longer period makes longer, slower crests. The length is drawn larger than
 * life; a sea whose height nobody knows lies still.
 */
import type maplibregl from 'maplibre-gl';
import type { SeaColours } from './earthLayers';

export interface SeaMotion {
  readonly heightM: number;
  /** Where the waves come from, degrees; the wind's direction when the model sends none for the waves. */
  readonly fromDeg: number;
  readonly periodS: number | null;
}

const ID = 'sea-surface';
const FROM_ZOOM = 10;
const SIZE = 256;
const FRAME_MS = 90;
/** One main train of waves and weaker ones beside it: [turn in degrees, length, share]. */
const TRAINS = [[0, 1, 0.46], [9, 0.8, 0.3], [-11, 1.24, 0.3], [27, 0.6, 0.16], [-34, 0.7, 0.12]] as const;

/** Whole waves across the tile in x and y, so that one tile runs on into the next. */
export function waveNumbers(motion: Pick<SeaMotion, 'fromDeg' | 'periodS'>): ReadonlyArray<{ x: number; y: number; share: number }> {
  const length = Math.min(36, Math.max(10, (motion.periodS ?? 6) * 2.6));
  return TRAINS.map(([turn, scale, share]) => {
    const to = ((motion.fromDeg + 180 + turn) * Math.PI) / 180;
    const n = SIZE / (length * scale);
    const [x, y] = [Math.round(n * Math.sin(to)), Math.round(-n * Math.cos(to))];
    return x === 0 && y === 0 ? { x: 1, y: 0, share } : { x, y, share };
  });
}

/** How much light a crest may carry, 0 to 1: a flat calm none, two metres and more all of it. */
export const crestLight = (heightM: number): number => Math.min(1, Math.max(0, heightM) / 2) ** 0.5;

function draw(data: Uint8ClampedArray, motion: SeaMotion, light: readonly [number, number, number], atMs: number): void {
  const strength = crestLight(motion.heightM) * 150;
  const period = Math.max(3, motion.periodS ?? 6) * 1000;
  const turn = 2 * Math.PI;
  // Each train is a sum of an x part and a y part: sin(a + b) needs no sine per point.
  const trains = waveNumbers(motion).map(({ x, y, share }, i) => {
    const phase = (atMs / (period * (1 - i * 0.07))) * turn + i * 1.7;
    const across = Array.from({ length: SIZE }, (_, n) => (turn * x * n) / SIZE - phase);
    const down = Array.from({ length: SIZE }, (_, n) => (turn * y * n) / SIZE);
    return { share, sx: across.map(Math.sin), cx: across.map(Math.cos), sy: down.map(Math.sin), cy: down.map(Math.cos) };
  });
  for (let py = 0, o = 0; py < SIZE; py += 1) {
    for (let px = 0; px < SIZE; px += 1, o += 4) {
      let h = 0;
      for (const t of trains) h += t.share * (t.sx[px]! * t.cy[py]! + t.cx[px]! * t.sy[py]!);
      data[o] = light[0];
      data[o + 1] = light[1];
      data[o + 2] = light[2];
      data[o + 3] = h > 0 ? Math.min(1, h * h * h * 1.9) * strength : 0;
    }
  }
}

const rgb = (hex: string): [number, number, number] => {
  const n = Number.parseInt(/^#[\da-f]{6}$/i.test(hex) ? hex.slice(1) : 'ffffff', 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** Sets the sea moving above the depth and below the land. Returns the way to stop it. */
export function moveSea(map: maplibregl.Map, motion: SeaMotion, colours: () => SeaColours): () => void {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  // White foam on a light sea, the colour of life on a dark one.
  const light = () => {
    const c = colours();
    const [r, g, b] = rgb(c.water);
    return r + g + b > 380 ? ([255, 255, 255] as const) : rgb(c.live);
  };
  const image = { width: SIZE, height: SIZE, data };
  draw(data, motion, light(), 0);
  if (map.hasImage(ID)) map.updateImage(ID, image);
  else map.addImage(ID, image, { pixelRatio: 1 });
  if (!map.getLayer(ID)) {
    map.addLayer({ id: ID, type: 'background', minzoom: FROM_ZOOM, paint: { 'background-pattern': ID, 'background-opacity': ['interpolate', ['linear'], ['zoom'], FROM_ZOOM, 0, 11.5, 1] } }, 'earth-coast-glow');
  }
  const still = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let last = 0;
  let frame = 0;
  let seen = true;
  const step = (now: number) => {
    frame = requestAnimationFrame(step);
    if (!seen || now - last < FRAME_MS || map.getZoom() < FROM_ZOOM) return;
    last = now;
    draw(data, motion, light(), now);
    map.updateImage(ID, image);
    map.triggerRepaint();
  };
  // Off the screen the sea rests, and so does the battery.
  const watch = typeof IntersectionObserver === 'function' ? new IntersectionObserver(([e]) => (seen = e?.isIntersecting ?? true)) : null;
  watch?.observe(map.getContainer());
  if (!still) frame = requestAnimationFrame(step);
  return () => {
    cancelAnimationFrame(frame);
    watch?.disconnect();
    if (map.getLayer(ID)) map.removeLayer(ID);
  };
}
