import { describe, expect, it } from 'vitest';
import { hasShape, parsePortShape, portBox } from '../../src/world/data/portShape';

describe('the port stop', () => {
  it('draws a harbour only from a reply with its features and credit', () => {
    expect(parsePortShape({ ok: false, error: 'NOT_MEASURED_YET' })).toBeNull();
    expect(parsePortShape({ ok: true, features: [] })).toBeNull();
    expect(parsePortShape({ ok: true, features: [], attribution: '© OpenStreetMap contributors (ODbL)' })?.features.features).toEqual([]);
    expect([hasShape('NLRTM'), hasShape('BRSSZ')]).toEqual([true, false]);
  });

  it('counts the same stretch of water east to west at every latitude', () => {
    const equator = portBox({ unlocode: 'AAAAA', lat: 0, lon: 10 });
    const north = portBox({ unlocode: 'AAAAA', lat: 60, lon: 10 });
    expect(north.east - north.west).toBeCloseTo((equator.east - equator.west) * 2, 5);
  });
});
