import { describe, expect, it } from 'vitest';
import type { WaveGridFile } from '../../src/domain/seaLayers/grid';
import { parseSeaGrid, stepNear, STEP_REACH_MS, waveHeightAt } from '../../src/world/data/seaGrid';
import { wavePoints } from '../../src/world/layers/waves';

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

  it('gives the cell value at a point, across the date line, and null on land or off the grid', () => {
    expect(waveHeightAt(file, 0, -180, -45)).toBe(1);
    expect(waveHeightAt(file, 0, 179, -45)).toBe(1);
    expect(waveHeightAt(file, 0, -90, -45)).toBeNull();
    expect(waveHeightAt(file, 0, 0, 135)).toBeNull();
  });

  it('draws one point per cell with a value, fewer with less detail', () => {
    expect(wavePoints(file, 0, 1).features).toHaveLength(7);
    expect(wavePoints(file, 0, 2).features.map((f) => f.properties?.h)).toEqual([1, 2]);
  });
});
