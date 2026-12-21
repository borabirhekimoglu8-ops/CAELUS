/**
 * Camera stops: the places the one camera can rest, each linkable by URL. Pure data and maths.
 */
export const STOP_KINDS = ['planet', 'region', 'port', 'ship', 'future', 'evidence'] as const;
export type StopKind = (typeof STOP_KINDS)[number];

export interface StopCamera {
  readonly lon: number;
  readonly lat: number;
  readonly zoom: number;
  readonly pitch: number;
  readonly bearing: number;
}

export interface WorldStop {
  readonly kind: StopKind;
  /** The thing being looked at (UN/LOCODE, MMSI, record id). `null` for the planet. */
  readonly id: string | null;
  readonly camera: StopCamera;
}

const PREFIX = '#/world/';
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Longitude in [-180, 180). */
export const wrapLon = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180;
const wrapBearing = (deg: number) => wrapLon(deg);

/** Limits and URL precision: about 0.1 m on the ground, so a parsed link equals what was written. */
export function normaliseStop(stop: WorldStop): WorldStop {
  const round = (v: number, digits: number) => Number(v.toFixed(digits)) + 0;
  const c = stop.camera;
  return {
    kind: stop.kind,
    id: stop.kind === 'planet' ? null : stop.id,
    camera: {
      lon: round(wrapLon(round(wrapLon(c.lon), 6)), 6),
      lat: round(clamp(c.lat, -85, 85), 6),
      zoom: round(clamp(c.zoom, 0, 19), 3),
      pitch: round(clamp(c.pitch, 0, 70), 2),
      bearing: round(wrapBearing(round(wrapBearing(c.bearing), 2)), 2),
    },
  };
}

export function stopToHash(stop: WorldStop): string {
  const s = normaliseStop(stop);
  const c = s.camera;
  const id = s.id ? `/${encodeURIComponent(s.id)}` : '';
  return `${PREFIX}${s.kind}${id}?c=${c.lon},${c.lat},${c.zoom},${c.pitch},${c.bearing}`;
}

/** `null` for anything that is not a complete, well-formed stop link. */
export function stopFromHash(hash: string): WorldStop | null {
  if (!hash.startsWith(PREFIX)) return null;
  const [path, query = ''] = hash.slice(PREFIX.length).split('?');
  const [kind, rawId, ...rest] = path.split('/');
  if (rest.length || !(STOP_KINDS as readonly string[]).includes(kind)) return null;
  const parts = (new URLSearchParams(query).get('c') ?? '').split(',');
  const numbers = parts.map((p) => (p.trim() === '' ? Number.NaN : Number(p)));
  if (numbers.length !== 5 || !numbers.every(Number.isFinite)) return null;
  let id: string | null = null;
  try {
    id = rawId ? decodeURIComponent(rawId) : null;
  } catch {
    return null;
  }
  if ((kind === 'planet') !== (id === null)) return null;
  const [lon, lat, zoom, pitch, bearing] = numbers;
  return normaliseStop({ kind: kind as StopKind, id, camera: { lon, lat, zoom, pitch, bearing } });
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/**
 * The camera at `t` (0..1) on the way from `a` to `b`, with no cut. Flying back retraces the way in:
 * `cameraBetween(a, b, t)` equals `cameraBetween(b, a, 1 - t)`.
 */
export function cameraBetween(a: StopCamera, b: StopCamera, t: number): StopCamera {
  const k = smooth(clamp(t, 0, 1));
  const zoom = mix(a.zoom, b.zoom, k);
  // Compute from the wider end whichever way we fly, so both directions take the same way round
  // (also for a half turn, where "the short way" would otherwise depend on the direction).
  const forward = (a.zoom - b.zoom || a.lon - b.lon || a.lat - b.lat || a.bearing - b.bearing) <= 0;
  const [wide, close] = forward ? [a, b] : [b, a];
  const fromWide = forward ? k : 1 - k;
  const span = close.zoom - wide.zoom;
  // The target must be near the screen centre long before the zoom gets large.
  const towardsClose = span < 1e-6 ? fromWide : (1 - 2 ** -(zoom - wide.zoom)) / (1 - 2 ** -span);
  const turn = (from: number, to: number, by: number) => wrapBearing(from + wrapBearing(to - from) * by);
  return {
    lon: turn(wide.lon, close.lon, towardsClose),
    lat: mix(wide.lat, close.lat, towardsClose),
    zoom,
    pitch: mix(a.pitch, b.pitch, k),
    bearing: turn(wide.bearing, close.bearing, fromWide),
  };
}
