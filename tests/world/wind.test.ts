import { describe, expect, it } from 'vitest';
import type { WindGridFile } from '../../src/domain/seaLayers/grid';
import { streamlines, windAt, windBracket } from '../../src/world/layers/wind';

const T0 = '2026-12-22T00:00:00Z';
const T1 = '2026-12-22T03:00:00Z';
const nlat = 63;
const nlon = 144;

const grid = (u0: number | null, u1: number | null): WindGridFile => ({
  version: 1,
  generated_utc: T0,
  model: 'test',
  step_deg: 2.5,
  lat_min: -77.5,
  lon_min: -180,
  nlat,
  nlon,
  steps: [
    { valid_utc: T0, u_ms: Array(nlat * nlon).fill(u0), v_ms: Array(nlat * nlon).fill(0) },
    { valid_utc: T1, u_ms: Array(nlat * nlon).fill(u1), v_ms: Array(nlat * nlon).fill(0) },
  ],
});

describe('wind layer', () => {
  it('does not extrapolate outside the model range', () => {
    const times = [T0, T1];
    expect(windBracket(times, Date.parse(T0) - 1)).toBeNull();
    expect(windBracket(times, Date.parse(T1) + 1)).toBeNull();
    expect(windBracket(times, Date.parse(T1))).toEqual({ from: 1, to: 1, part: 0 });
    expect(windBracket(times, Date.parse(T0) + 3_600_000)).toEqual({ from: 0, to: 1, part: 1 / 3 });
  });

  it('interpolates between the two steps and across the date line', () => {
    const at = { from: 0, to: 1, part: 0.5 };
    expect(windAt(grid(4, 8), at, 179.4, 12.1)?.u).toBeCloseTo(6);
    expect(windAt(grid(4, 8), at, 0, 89)).toBeNull();
  });

  it('gives no value where the model sent none', () => {
    const at = { from: 0, to: 1, part: 0.5 };
    expect(windAt(grid(4, null), at, 10, 10)).toBeNull();
    expect(streamlines(grid(null, null), at, 30).features).toEqual([]);
  });

  it('draws lines that run downwind', () => {
    const line = streamlines(grid(10, 10), { from: 0, to: 0, part: 0 }, 60).features[0]!.geometry as GeoJSON.LineString;
    expect(line.coordinates.length).toBeGreaterThan(5);
    expect(line.coordinates.at(-1)![0]!).toBeGreaterThan(line.coordinates[0]![0]!);
  });
});
