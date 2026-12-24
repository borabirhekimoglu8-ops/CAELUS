import { describe, expect, it } from 'vitest';
import { isSameSea } from '../src/domain/seaState/sameSea';
import type { WaveGridFile } from '../src/domain/seaLayers/grid';
import { positionLabel, roughestSea, seaHere, wrapLon } from '../src/sea/useSeaHere';

const NOW = Date.parse('2026-12-23T12:00:00Z');
// A 3 x 4 grid of 2.5 degree cells: land is null, enclosed water 0.
const grid: WaveGridFile = {
  version: 1, generated_utc: '2026-12-23T09:00:00Z', model: 'GFS-Wave', step_deg: 2.5, lat_min: 40, lon_min: -30, nlat: 3, nlon: 4,
  steps: [
    { valid_utc: '2026-12-22T12:00:00Z', wave_height_m: Array(12).fill(30) },
    { valid_utc: '2026-12-23T12:00:00Z', wave_height_m: [1, 2, null, 0, 3, 4, 12.5, 2, 1, null, 5, 6] },
  ],
};

describe('the place of the sea on screen', () => {
  it('takes the highest wave of the step nearest now, with its place', () => {
    expect(roughestSea(grid, NOW)).toEqual({ lat: 42.5, lon: -25, waveM: 12.5, validUtc: '2026-12-23T12:00:00Z' });
    expect(seaHere(null, grid, 'NOAA', NOW, isSameSea)).toMatchObject({ roughest: true, waveM: 12.5, source: 'NOAA', place: { lat: 42.5, lon: -25 } });
  });

  it('folds 0..360 model longitudes and dateline wraps into chart longitudes (-180..180]', () => {
    const gfs360: WaveGridFile = {
      ...grid,
      lon_min: 330,
      steps: [{ valid_utc: '2026-12-23T12:00:00Z', wave_height_m: [1, 2, null, 0, 3, 4, 12.5, 2, 1, null, 5, 6] }],
    };
    expect(roughestSea(gfs360, NOW)).toEqual({ lat: 42.5, lon: -25, waveM: 12.5, validUtc: '2026-12-23T12:00:00Z' });
    expect(wrapLon(335)).toBe(-25);
    expect(wrapLon(-180)).toBe(180);
    expect(wrapLon(180)).toBe(180);
    expect(positionLabel(42.5, 335)).toBe('42.5°N 25°W');
  });

  it('shows the named place, with the wave of the open sea nearest to it', () => {
    const here = seaHere({ lat: 40.1, lon: -29.9, name: 'Liman' }, grid, 'NOAA', NOW, isSameSea);
    expect(here).toMatchObject({ name: 'Liman', roughest: false, waveM: 1 });
  });

  it('leaves the height unknown until it can tell which sea the place is on', () => {
    expect(seaHere({ lat: 40.1, lon: -29.9, name: 'Liman' }, grid, 'NOAA', NOW, null)).toMatchObject({ name: 'Liman', waveM: null, source: null });
  });

  it('leaves the height unknown without a grid, on enclosed zero cells, or when the model does not reach now', () => {
    expect(seaHere(null, null, null, NOW, isSameSea)).toMatchObject({ place: null, waveM: null, roughest: false, source: null });
    expect(seaHere(null, grid, 'NOAA', NOW + 30 * 86_400_000, isSameSea)).toMatchObject({ place: null, waveM: null, source: null });
    expect(seaHere({ lat: 0, lon: 100, name: 'Liman' }, grid, 'NOAA', NOW, isSameSea)).toMatchObject({ name: 'Liman', waveM: null, source: null });
    const zeroAndNan: WaveGridFile = {
      ...grid,
      steps: [{ valid_utc: '2026-12-23T12:00:00Z', wave_height_m: [0, null, Number.NaN, Number.POSITIVE_INFINITY, 0, null, 0, 0, null, 0, 0, 0] }],
    };
    expect(roughestSea(zeroAndNan, NOW)).toBeNull();
    expect(seaHere(null, zeroAndNan, 'NOAA', NOW, isSameSea)).toMatchObject({ place: null, waveM: null, roughest: false, source: null });
  });

  it('handles invalid coordinates and blank place names without poisoning the sky', () => {
    expect(seaHere({ lat: Number.NaN, lon: 20, name: 'Broken' }, grid, 'NOAA', NOW, isSameSea)).toMatchObject({
      roughest: true,
      waveM: 12.5,
      place: { lat: 42.5, lon: -25 },
    });
    expect(seaHere({ lat: 40.1, lon: -29.9, name: '   ' }, grid, '  NOAA  ', NOW, isSameSea)).toMatchObject({
      name: null,
      waveM: 1,
      source: 'NOAA',
    });
  });

  it('writes a position as a chart does, without -0°S or -0°W near the equator and prime meridian', () => {
    expect(positionLabel(42.5, -25)).toBe('42.5°N 25°W');
    expect(positionLabel(-5, 103.8222)).toBe('5°S 103.8°E');
    expect(positionLabel(-0.02, -0.04)).toBe('0°N 0°E');
  });
});
