import { describe, expect, it } from 'vitest';
import { crestLight, waveNumbers } from '../src/screens/port/livingSea';
import { isSameSea } from '../src/domain/seaState/sameSea';
import { nearestSea } from '../src/screens/port/openSea';
import { namesThatFit } from '../src/screens/port/placeLabels';
import type { WaveGridFile } from '../src/domain/seaLayers/grid';

describe('the moving sea', () => {
  it('runs away from where the waves come from', () => {
    const [north] = waveNumbers({ fromDeg: 0, periodS: 6 });
    expect(north!.y).toBeGreaterThan(0); // from the north: down the screen
    expect(north!.x).toBe(0);
    expect(waveNumbers({ fromDeg: 270, periodS: 6 })[0]!.x).toBeGreaterThan(0); // from the west: to the right
  });
  it('makes longer crests for a longer period, and always whole ones', () => {
    const across = (periodS: number) => waveNumbers({ fromDeg: 270, periodS })[0]!.x;
    expect(across(12)).toBeLessThan(across(5));
    for (const w of waveNumbers({ fromDeg: 33, periodS: 7 })) expect(Number.isInteger(w.x) && Number.isInteger(w.y) && (w.x !== 0 || w.y !== 0)).toBe(true);
  });
  it('gives a flat calm no light', () => {
    expect(crestLight(0)).toBe(0);
    expect(crestLight(1)).toBeGreaterThan(crestLight(0.3));
    expect(crestLight(9)).toBe(1);
  });
});

describe('the open sea next to a port', () => {
  const file = (cells: Record<string, number>): WaveGridFile => {
    const wave_height_m = Array.from({ length: 63 * 144 }, (_, i) => cells[`${-77.5 + Math.floor(i / 144) * 2.5}_${-180 + (i % 144) * 2.5}`] ?? null);
    return { version: 1, generated_utc: '2026-12-23T00:00:00Z', model: 'm', step_deg: 2.5, lat_min: -77.5, lon_min: -180, nlat: 63, nlon: 144, steps: [{ valid_utc: '2026-12-23T03:00:00Z', wave_height_m }] };
  };
  const now = Date.parse('2026-12-23T03:40:00Z');
  const mersin = { lat: 36.8, lon: 34.63 };
  it('takes the nearest cell that has sea in it, and says how far it is', () => {
    const sea = nearestSea(file({ '35_32.5': 1.4, '35_35': 0.9 }), mersin, now, isSameSea);
    expect(sea?.heightM).toBe(0.9);
    expect(sea!.nm).toBeGreaterThan(100);
  });
  it('says nothing far inland or outside the hours of the model', () => {
    expect(nearestSea(file({}), mersin, now, isSameSea)).toBeNull();
    expect(nearestSea(file({ '35_35': 0 }), mersin, now, isSameSea)).toBeNull();
    expect(nearestSea(file({ '35_35': 0.9 }), mersin, now + 86_400_000, isSameSea)).toBeNull();
  });
  it('gives Marmara no wave of the Aegean', () => {
    const tekirdag = { lat: 40.97, lon: 27.5 };
    expect(nearestSea(file({ '40_25': 1.3 }), tekirdag, now, () => true)?.heightM).toBe(1.3); // near enough, but across land
    expect(nearestSea(file({ '40_25': 1.3 }), tekirdag, now, isSameSea)).toBeNull();
  });
});

describe('names on the map', () => {
  it('leaves out a name that would cover another, or stand under the words of the page', () => {
    const size = { width: 1000, height: 700 };
    const kept = namesThatFit([{ id: 1, x: 500, y: 300, width: 100 }, { id: 2, x: 550, y: 305, width: 100 }, { id: 3, x: 500, y: 360, width: 100 }, { id: 4, x: 100, y: 300, width: 100 }], size, { left: 400, right: 0 }, 9);
    expect(kept.map((k) => (k as unknown as { id: number }).id)).toEqual([1, 3]);
  });
});
