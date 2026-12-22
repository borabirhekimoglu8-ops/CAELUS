import { describe, expect, it } from 'vitest';
import { polygonsInTile } from '../../scripts/build-pmtiles-basemap.mjs';

type Point = [number, number];
const inside = ([px, py]: Point, ring: Point[]) =>
  ring.reduce((odd, [ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length]!;
    return ay > py !== by > py && px < ((bx - ax) * (py - ay)) / (by - ay) + ax ? !odd : odd;
  }, false);

describe('land in a map tile', () => {
  // Tile 1/1/0 is the north-east quarter of the world.
  it('cuts a comb into separate teeth, not one ring running back and forth along the edge', () => {
    const comb: Point[] = [[-60, 10], [40, 10], [40, 20], [-30, 20], [-30, 30], [40, 30], [40, 40], [-60, 40], [-60, 10]];
    const pieces = polygonsInTile([comb], 1, 1, 0);
    expect(pieces).toHaveLength(2);
    for (const [outer] of pieces) expect(outer).toHaveLength(4);
  });

  it('fills a tile that lies wholly inside the land', () => {
    const land: Point[] = [[-170, -80], [170, -80], [170, 80], [-170, 80], [-170, -80]];
    const [piece] = polygonsInTile([land], 3, 4, 3);
    expect(piece).toHaveLength(1);
    expect(inside([2048, 2048], piece![0]!)).toBe(true);
  });

  it('keeps a lake a hole', () => {
    const land: Point[] = [[5, 5], [100, 5], [100, 60], [5, 60], [5, 5]];
    const lake: Point[] = [[40, 20], [40, 40], [60, 40], [60, 20], [40, 20]];
    const [piece] = polygonsInTile([land, lake], 1, 1, 0);
    expect(piece).toHaveLength(2);
  });
});
