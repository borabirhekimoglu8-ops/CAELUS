import { describe, expect, it } from 'vitest';
import { addOrigins, buildAccuracy, emptySeaTwinState, pruneState, scoreOrigins } from '../../src/domain/seaTwin/accuracy';
import { destinationPoint, type TwinOrigin } from '../../src/domain/seaTwin/project';
import { beaufortFrom, kwonLossFraction, meanSpeedFactors } from '../../src/domain/seaTwin/seaSpeed';
import type { WindowSample } from '../../src/domain/seaTwin/windows';

const H = 3_600_000;
const T0 = Date.parse('2026-12-21T12:00:00Z');
const at = (k: number, windKn: number | null, waveHeightM: number | null = null): WindowSample => ({
  timeUtc: new Date(T0 + k * H).toISOString(),
  windKn,
  waveHeightM,
});

describe('sea-state speed model (challenger)', () => {
  it('turns wind and waves into a Beaufort number and a growing speed loss', () => {
    expect(beaufortFrom(null, null)).toBeNull();
    expect(beaufortFrom(0, null)).toBe(0);
    const calm = kwonLossFraction(beaufortFrom(5, 0.3)!);
    const gale = kwonLossFraction(beaufortFrom(40, 5)!);
    expect(calm).toBeLessThan(0.02);
    expect(gale).toBeGreaterThan(calm);
    expect(gale).toBeLessThanOrEqual(0.5);
  });

  it('slows a ship when the forecast builds and leaves it when nothing changes', () => {
    const steady = Array.from({ length: 50 }, (_, k) => at(k, 15));
    const f = meanSpeedFactors(at(0, 15), steady, T0);
    expect(f).toEqual([1, 1, 1, 1]);
    const building = Array.from({ length: 50 }, (_, k) => at(k, k < 3 ? 10 : 45));
    const g = meanSpeedFactors(at(0, 10), building, T0);
    expect(g[0]).toBe(1);
    expect(g[1]!).toBeLessThan(1);
    expect(g[3]!).toBeLessThan(g[1]!);
    // Today's sea state unknown, or a forecast with gaps: no factor.
    expect(meanSpeedFactors(null, steady, T0)).toEqual([null, null, null, null]);
    expect(meanSpeedFactors(at(0, 15), steady.slice(0, 10), T0)).toEqual([1, 1, null, null]);
  });

  it('is scored next to plain dead reckoning on the same ships and kept out of the shown buckets', () => {
    const state = emptySeaTwinState();
    const o: TwinOrigin = { mmsi: '271000001', lat: 36.0, lon: -5.6, sogKn: 12, cogDeg: 90, navStatus: 0, destination: null, tMs: T0 };
    const moored: TwinOrigin = { ...o, mmsi: '271000002', sogKn: 0, navStatus: 5 };
    addOrigins(state, [o, moored], { gibraltar: [0.9, 0.9, null, null] });
    expect(state.origins.find((x) => x.mmsi === o.mmsi)?.seaF).toEqual([0.9, 0.9, null, null]);
    expect(state.origins.find((x) => x.mmsi === moored.mmsi)?.seaF).toBeUndefined();
    // The ship really did 10.8 kn for an hour: the challenger (12 x 0.9) is right, plain DR is 1.2 nm out.
    const obs = { ...o, ...destinationPoint(36, -5.6, 90, 10.8), tMs: T0 + H };
    scoreOrigins(state, new Map([[obs.mmsi, obs]]), T0 + H, {});
    const acc = buildAccuracy(state, T0 + H);
    const c = acc.challengers?.find((x) => x.area === 'gibraltar' && x.horizonH === 1);
    expect(c).toMatchObject({ method: 'dead_reckoning_sea', n: 1, p50Nm: 0, closerShare: 1 });
    expect(c?.plainP50Nm).toBeCloseTo(1.2, 2);
    expect(acc.buckets.some((b) => String(b.method) === 'dead_reckoning_sea')).toBe(false);
    expect(acc.buckets.find((b) => b.area === 'gibraltar' && b.horizonH === 1 && b.method === 'all')?.n).toBe(1);
    expect(JSON.stringify(acc.challengers)).not.toContain('271000001');
    pruneState(state, T0 + 9 * 86_400_000);
    expect(state.challenger).toEqual({});
  });
});
