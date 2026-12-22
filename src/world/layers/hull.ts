/**
 * The nearest look at a ship before real models (tek dünya Phase 1.6): a plain hull outline,
 * raised off the sea. It states no type and no size; AIS positions from this feed carry neither.
 */
import type { StageShip } from '../data/ships';

/** The drawn length, metres. A display size, said so on screen. */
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

export function hullPolygon(ship: Pick<StageShip, 'lat' | 'lon' | 'headingDeg'>): GeoJSON.Polygon {
  const outline = ship.headingDeg === null ? ROUND : POINTED;
  const h = ((ship.headingDeg ?? 0) * Math.PI) / 180;
  const lonScale = M_PER_DEG * Math.max(0.01, Math.cos((ship.lat * Math.PI) / 180));
  const ring = outline.map(([x, y]) => {
    // Clockwise from north.
    const east = (x * Math.cos(h) + y * Math.sin(h)) * HULL_LENGTH_M;
    const north = (y * Math.cos(h) - x * Math.sin(h)) * HULL_LENGTH_M;
    return [ship.lon + east / lonScale, ship.lat + north / M_PER_DEG];
  });
  ring.push(ring[0]!);
  return { type: 'Polygon', coordinates: [ring] };
}
