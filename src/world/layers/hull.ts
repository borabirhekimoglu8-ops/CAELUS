/**
 * The ship drawn on the sea (tek dünya Phase 2.4): a plain hull outline at the AIS length and beam
 * when the feed sends them, a representative size when it does not, and the wake behind a moving
 * ship. It states no type.
 */
import type { StageShip } from '../data/ships';

/** The drawn length when the ship's own is not known, metres. Said so on screen. */
export const HULL_LENGTH_M = 150;
const M_PER_DEG = 111_320;

/** Bow along +y, metres, for a unit length. Without a heading the outline has no bow. */
const POINTED: ReadonlyArray<readonly [number, number]> = [
  [0, 0.5], [0.08, 0.3], [0.08, -0.46], [0.05, -0.5], [-0.05, -0.5], [-0.08, -0.46], [-0.08, 0.3],
];
const ROUND: ReadonlyArray<readonly [number, number]> = Array.from({ length: 12 }, (_, i) => {
  const a = (i / 12) * Math.PI * 2;
  return [Math.cos(a) * 0.2, Math.sin(a) * 0.2] as const;
});

/** Width of the unit outline, so that a known beam can be applied. */
const UNIT_BEAM = 0.16;

/** A point `x` metres to starboard and `y` metres ahead of the ship. */
function offset(ship: Pick<StageShip, 'lat' | 'lon' | 'headingDeg'>, x: number, y: number): [number, number] {
  // Clockwise from north.
  const h = ((ship.headingDeg ?? 0) * Math.PI) / 180;
  const lonScale = M_PER_DEG * Math.max(0.01, Math.cos((ship.lat * Math.PI) / 180));
  return [ship.lon + (x * Math.cos(h) + y * Math.sin(h)) / lonScale, ship.lat + (y * Math.cos(h) - x * Math.sin(h)) / M_PER_DEG];
}

export function hullPolygon(ship: Pick<StageShip, 'lat' | 'lon' | 'headingDeg' | 'lengthM' | 'beamM'>): GeoJSON.Polygon {
  const length = ship.lengthM ?? HULL_LENGTH_M;
  const across = ship.headingDeg !== null && ship.beamM !== null ? ship.beamM / UNIT_BEAM : length;
  const ring = (ship.headingDeg === null ? ROUND : POINTED).map(([x, y]) => offset(ship, x * across, y * length));
  ring.push(ring[0]!);
  return { type: 'Polygon', coordinates: [ring] };
}

/** The zoom at which the hull spans about half of the smaller side of the screen. */
export function hullZoom(ship: Pick<StageShip, 'lat' | 'lengthM'>, viewPx: number): number {
  const metres = ship.lengthM ?? HULL_LENGTH_M;
  const around = 40_075_016 * Math.max(0.01, Math.cos((ship.lat * Math.PI) / 180));
  return Math.max(14, Math.min(18.5, Math.log2((0.55 * viewPx * around) / (512 * metres))));
}

/** A ship slower than this counts as waiting. */
export const WAITING_BELOW_KN = 0.5;
/** Wake metres for each knot. A sign of speed, not a measured track. */
const WAKE_M_PER_KN = 60;

/** The wake of a moving ship, `null` when it waits or when its speed or heading is not known. */
export function wakeLine(ship: StageShip): GeoJSON.LineString | null {
  if (ship.sogKn === null || ship.sogKn < WAITING_BELOW_KN || ship.headingDeg === null) return null;
  const stern = (ship.lengthM ?? HULL_LENGTH_M) / 2;
  // Tail first, so that the line's gradient brightens toward the ship.
  return { type: 'LineString', coordinates: [offset(ship, 0, -stern - ship.sogKn * WAKE_M_PER_KN), offset(ship, 0, -stern)] };
}
