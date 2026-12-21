import { describe, expect, it } from 'vitest';
import { detectArSupport, tableScale, TABLE_MODEL_LENGTH_M } from '../../src/domain/ar/arTable';

describe('Prompt 27 B.7 (24.9): AR ship on a table', () => {
  it('shrinks the model to table size and prints a scale only from a real length', () => {
    const s = tableScale(90, 126);
    expect(s.factor).toBeCloseTo(TABLE_MODEL_LENGTH_M / 90, 9);
    expect(s.ratio).toBe(280);
    expect(tableScale(90, null).ratio).toBeNull();
    expect(tableScale(90, 0).ratio).toBeNull();
    expect(tableScale(0, 126).factor).toBeCloseTo(TABLE_MODEL_LENGTH_M, 9);
  });

  it('reports AR support only when the browser says immersive-ar is supported', async () => {
    expect(await detectArSupport(undefined)).toBe('no_xr');
    expect(await detectArSupport({})).toBe('no_xr');
    expect(await detectArSupport({ isSessionSupported: async () => false })).toBe('no_ar');
    expect(await detectArSupport({ isSessionSupported: async () => Promise.reject(new Error('x')) })).toBe('no_ar');
    expect(await detectArSupport({ isSessionSupported: async (m) => m === 'immersive-ar' })).toBe('ar');
  });
});
