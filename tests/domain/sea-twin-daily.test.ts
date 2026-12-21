import { describe, expect, it } from 'vitest';
import {
  HIST_BINS,
  addOrigins,
  addToDaily,
  buildAccuracy,
  buildDailyAccuracy,
  emptySeaTwinState,
  histBin,
  histBinEdges,
  histQuantile,
  mergeDaily,
  pruneState,
  scoreOrigins,
  type DailyHistory,
} from '../../src/domain/seaTwin/accuracy';
import { destinationPoint, type TwinOrigin } from '../../src/domain/seaTwin/project';

const H = 3_600_000;
const T0 = Date.parse('2026-12-16T00:00:00Z');

const ship = (over: Partial<TwinOrigin> = {}): TwinOrigin => ({
  mmsi: '271000001',
  lat: 36.0,
  lon: -5.6,
  sogKn: 12,
  cogDeg: 90,
  navStatus: 0,
  destination: null,
  tMs: T0,
  ...over,
});

describe('Sea twin daily error history (Task 13, Track A)', () => {
  it('puts each error in the bin whose edges hold it', () => {
    for (const x of [0, 0.004, 0.01, 0.0133, 0.5, 1, 7.3, 99.9, 999, 5000]) {
      const [lo, hi] = histBinEdges(histBin(x));
      expect(x >= lo || (lo === 0 && x >= 0)).toBe(true);
      expect(x < hi || !Number.isFinite(hi)).toBe(true);
    }
    expect(histBin(Number.NaN)).toBe(0);
    expect(histBin(1e9)).toBe(HIST_BINS - 1);
  });

  it('reads a quantile within about 15 % of the exact one', () => {
    const hist = new Array<number>(HIST_BINS).fill(0);
    const values = Array.from({ length: 1000 }, (_, i) => 0.05 + i * 0.02);
    for (const v of values) hist[histBin(v)] += 1;
    const exactP50 = values[499];
    const exactP90 = values[899];
    expect(Math.abs((histQuantile(hist, 0.5) ?? 0) - exactP50) / exactP50).toBeLessThan(0.16);
    expect(Math.abs((histQuantile(hist, 0.9) ?? 0) - exactP90) / exactP90).toBeLessThan(0.16);
    expect(histQuantile(new Array<number>(HIST_BINS).fill(0), 0.5)).toBeNull();
  });

  it('counts every scored sample into its UTC day, past the per-bucket sample cap', () => {
    const state = emptySeaTwinState();
    const o = ship();
    addOrigins(state, [o]);
    const obs = { ...o, ...destinationPoint(36, -5.6, 90, 12), tMs: T0 + H };
    scoreOrigins(state, new Map([[obs.mmsi, obs]]), T0 + H, {});
    const day = state.daily?.['gibraltar|1|dead_reckoning']?.['2026-12-16'];
    expect(day?.n).toBe(1);
    const acc = buildAccuracy(state, T0 + H);
    expect(acc.daysScored).toBe(1);
    const row = acc.daily?.find((d) => d.area === 'gibraltar' && d.horizonH === 1);
    expect(row).toMatchObject({ day: '2026-12-16', n: 1, p50Nm: 0 });
    expect(row?.baselineP50Nm).toBeGreaterThan(10);
    expect(row?.baselineP50Nm).toBeLessThan(14);
    expect(JSON.stringify(acc.daily)).not.toContain('271000001');
  });

  it('merges a published history back after the private state was lost, without double counting', () => {
    const published: DailyHistory = {};
    for (let i = 0; i < 40; i++) addToDaily(published, 'bosphorus_approaches|6|route', T0 + i * 60_000, 2, 5);
    addToDaily(published, 'bosphorus_approaches|6|route', T0 + 86_400_000, 3, 5);

    const lost = emptySeaTwinState();
    addToDaily(lost.daily!, 'bosphorus_approaches|6|route', T0 + 86_400_000 + 3 * H, 1, 1);
    addToDaily(lost.daily!, 'bosphorus_approaches|6|route', T0 + 86_400_000 + 4 * H, 1, 1);
    expect(mergeDaily(lost.daily!, published)).toBe(1);
    const days = lost.daily!['bosphorus_approaches|6|route'];
    expect(days['2026-12-16'].n).toBe(40);
    // The day both hold keeps the fuller one, never the sum.
    expect(days['2026-12-17'].n).toBe(2);
    // Merging the same history again changes nothing.
    expect(mergeDaily(lost.daily!, published)).toBe(0);
  });

  it('skips malformed published entries', () => {
    const into: DailyHistory = {};
    expect(mergeDaily(into, null)).toBe(0);
    expect(mergeDaily(into, { 'bad key': { '2026-12-16': { n: 1, err: [], base: [] } } })).toBe(0);
    expect(mergeDaily(into, { 'gibraltar|1|route': { '2026-12-16': { n: -1, err: [], base: [] } } })).toBe(0);
    expect(mergeDaily(into, { 'gibraltar|1|route': { yesterday: { n: 1 } } })).toBe(0);
    expect(into).toEqual({});
  });

  it('sums methods per area and horizon, sorts by day and drops days past retention', () => {
    const state = emptySeaTwinState();
    addToDaily(state.daily!, 'gibraltar|24|route', T0 + 86_400_000, 4, 8);
    addToDaily(state.daily!, 'gibraltar|24|dead_reckoning', T0 + 86_400_000, 4, 8);
    addToDaily(state.daily!, 'gibraltar|24|route', T0, 4, 8);
    const rows = buildDailyAccuracy(state.daily!).filter((r) => r.area === 'gibraltar' && r.horizonH === 24);
    expect(rows.map((r) => [r.day, r.n])).toEqual([
      ['2026-12-16', 1],
      ['2026-12-17', 2],
    ]);
    pruneState(state, T0 + 36 * 86_400_000);
    expect(state.daily!['gibraltar|24|route']?.['2026-12-16']).toBeUndefined();
    expect(state.daily!['gibraltar|24|route']?.['2026-12-17']).toBeDefined();
  });
});
