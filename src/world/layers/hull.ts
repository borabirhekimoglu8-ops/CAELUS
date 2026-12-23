/**
 * A ship on the sea at its own size: a flat outline at the length and beam it reports, and the wake
 * behind it when it moves. A ship whose size or heading is not known has no outline.
 */
import type { StageShip } from '../data/ships';

const M_PER_DEG = 111_320;

/** Bow along +y, metres, for a unit length and unit beam. Only the size and the bow's side are data. */
const OUTLINE: ReadonlyArray<readonly [number, number]> = [
  [0, 0.5], [0.5, 0.34], [0.5, -0.46], [0.36, -0.5], [-0.36, -0.5], [-0.5, -0.46], [-0.5, 0.34],
];

/** A point `x` metres to starboard and `y` metres ahead of the ship. */
function offset(ship: Pick<StageShip, 'lat' | 'lon' | 'headingDeg'>, x: number, y: number): [number, number] {
  // Clockwise from north.
  const h = ((ship.headingDeg ?? 0) * Math.PI) / 180;
  const lonScale = M_PER_DEG * Math.max(0.01, Math.cos((ship.lat * Math.PI) / 180));
  return [ship.lon + (x * Math.cos(h) + y * Math.sin(h)) / lonScale, ship.lat + (y * Math.cos(h) - x * Math.sin(h)) / M_PER_DEG];
}

/** `null` when the length, the beam or the heading is not known. */
export function hullPolygon(ship: Pick<StageShip, 'lat' | 'lon' | 'headingDeg' | 'lengthM' | 'beamM'>): GeoJSON.Polygon | null {
  const { lengthM, beamM } = ship;
  if (lengthM === null || beamM === null || ship.headingDeg === null) return null;
  const ring = OUTLINE.map(([x, y]) => offset(ship, x * beamM, y * lengthM));
  ring.push(ring[0]!);
  return { type: 'Polygon', coordinates: [ring] };
}

/** How much sea to show around a ship of unknown length, metres. It moves the camera, nothing is drawn at it. */
const VIEW_M = 150;

/** The zoom at which the ship spans about half of the smaller side of the screen. */
export function hullZoom(ship: Pick<StageShip, 'lat' | 'lengthM'>, viewPx: number): number {
  const metres = ship.lengthM ?? VIEW_M;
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
  const stern = (ship.lengthM ?? 0) / 2;
  // Tail first, so that the line's gradient brightens toward the ship.
  return { type: 'LineString', coordinates: [offset(ship, 0, -stern - ship.sogKn * WAKE_M_PER_KN), offset(ship, 0, -stern)] };
}
