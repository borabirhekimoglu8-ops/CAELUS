import { describe, expect, it } from 'vitest';
import { SEA_GRID_OFFSETS_H, type WaveGridFile } from '../../src/domain/seaLayers/grid';
import { parseSeaGrid, stepNear, STEP_REACH_MS, waveHeightAt } from '../../src/world/data/seaGrid';
import { fillCoast, waveColour, waveField } from '../../src/world/layers/waves';

const file: WaveGridFile = {
  version: 1, generated_utc: '2026-12-22T00:00:00Z', model: 'fixture', step_deg: 90, lat_min: -45, lon_min: -180, nlat: 2, nlon: 4,
  steps: [{ valid_utc: '2026-12-22T00:00:00Z', wave_height_m: [1, null, 2, 3, 4, 5, 6, 7] }],
};

describe('wave grid', () => {
  it('reads anything but a full ok envelope as unknown', () => {
    for (const body of [null, { ok: false, error: 'FEATURE_OFF' }, { status: 'bilinmiyor', data: null }, { status: 'ok', data: {} }])
      expect(parseSeaGrid(body)).toEqual({ status: 'unknown' });
    expect(parseSeaGrid({ status: 'ok', data: file, stale: true })).toMatchObject({ status: 'ok', source: { model: 'fixture', stale: true } });
  });

  it('never shows a step beyond the model times', () => {
    const at = Date.parse('2026-12-22T00:00:00Z');
    expect(stepNear(['2026-12-22T00:00:00Z', '2026-12-22T03:00:00Z'], at + 2 * 3_600_000)).toBe(1);
    expect(stepNear(['2026-12-22T00:00:00Z'], at + STEP_REACH_MS + 1)).toBeNull();
    expect(stepNear([], at)).toBeNull();
  });

  it('has a published step for every hour of the two days ahead', () => {
    const start = Date.parse('2026-12-22T00:00:00Z');
    const published = SEA_GRID_OFFSETS_H.map((h) => new Date(start + h * 3_600_000).toISOString());
    for (let h = 0; h <= 48; h++) expect(stepNear(published, start + h * 3_600_000)).not.toBeNull();
  });

  it('gives the cell value at a point, across the date line, and null on land or off the grid', () => {
    expect(waveHeightAt(file, 0, -180, -45)).toBe(1);
    expect(waveHeightAt(file, 0, 179, -45)).toBe(1);
    expect(waveHeightAt(file, 0, -90, -45)).toBeNull();
    expect(waveHeightAt(file, 0, 0, 135)).toBeNull();
  });

  it('fills empty cells beside the sea for drawing only, and leaves a far one empty', () => {
    // The row goes all the way round the globe, so its two ends are neighbours.
    expect(fillCoast([2, null, null, null, null, null, null, null, null, 4], 1, 10)).toEqual([2, 2, 2, 2, null, null, 4, 4, 4, 4]);
  });

  it('colours the smoothed height, so an even sea is one even colour', () => {
    const calm: WaveGridFile = { ...file, step_deg: 10, lat_min: -80, nlat: 17, nlon: 36, steps: [{ valid_utc: '2026-12-22T00:00:00Z', wave_height_m: Array(17 * 36).fill(2.5) }] };
    const pixels = waveField(calm, 0, 64);
    const seen = new Set<string>();
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 3]) seen.add(pixels.slice(i, i + 3).join());
    expect([...seen]).toEqual([waveColour(2.5).join()]);
    expect(pixels[3]).toBe(0); // beyond the grid's last row nothing is painted
  });
});
