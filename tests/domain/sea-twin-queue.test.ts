import { describe, expect, it } from 'vitest';
import {
  QUEUE_MIN_SAMPLES_TO_SHOW,
  WAIT_MIN_COMPLETED,
  buildQueueSummary,
  emptyQueueState,
  isQueued,
  predictQueue,
  runQueue,
} from '../../src/domain/seaTwin/queue';
import type { TwinOrigin } from '../../src/domain/seaTwin/project';

const H = 3_600_000;
const T0 = Date.parse('2026-12-21T00:41:00Z');

// Inside the Strait of Gibraltar predict box [35.6, -6.2, 36.4, -4.9].
const fix = (mmsi: string, tMs: number, over: Partial<TwinOrigin> = {}): TwinOrigin => ({
  mmsi,
  lat: 36.1,
  lon: -5.4,
  sogKn: 0.1,
  cogDeg: null,
  navStatus: 1,
  destination: null,
  tMs,
  ...over,
});

describe('Sea twin strait queue (Task 13, Track A3)', () => {
  it('counts ships at anchor or nearly stopped, but not ships moored at a berth or with no speed', () => {
    expect(isQueued({ navStatus: 1, sogKn: null })).toBe(true);
    expect(isQueued({ navStatus: 0, sogKn: 0.2 })).toBe(true);
    expect(isQueued({ navStatus: 5, sogKn: 0 })).toBe(false);
    expect(isQueued({ navStatus: 0, sogKn: 11 })).toBe(false);
    expect(isQueued({ navStatus: null, sogKn: null })).toBe(false);
  });

  it('counts only fresh fixes inside the area', () => {
    const state = emptyQueueState();
    const res = runQueue(
      state,
      [fix('1', T0), fix('2', T0 - 30 * 60_000), fix('3', T0 - 3 * H), fix('4', T0, { lat: 10, lon: 10 }), fix('5', T0, { navStatus: 0, sogKn: 12 })],
      T0
    );
    expect(res.counts.gibraltar).toBe(2);
    expect(res.counts.bosphorus_approaches).toBe(0);
  });

  it('scores persistence and daily-cycle forecasts against the run nearest their target time', () => {
    const state = emptyQueueState();
    // 25 hourly runs with a queue that grows by one ship an hour.
    for (let i = 0; i <= 25; i++) {
      const t = T0 + i * H;
      runQueue(
        state,
        Array.from({ length: i }, (_, k) => fix(String(1000 + k), t)),
        t
      );
    }
    const s = buildQueueSummary(state, T0 + 25 * H);
    const g = s.areas.find((a) => a.area === 'gibraltar')!;
    expect(g.latestCount).toBe(25);
    const p1 = g.forecasts.find((f) => f.horizonH === 1 && f.method === 'persistence')!;
    // Every 1 h persistence forecast missed by exactly one ship.
    expect(p1.n).toBe(25);
    expect(p1.p50Ships).toBe(1);
    expect(p1.latestPredicted).toBe(25);
    const d1 = g.forecasts.find((f) => f.horizonH === 1 && f.method === 'daily_cycle')!;
    // Daily cycle needs the count 23 h ago; it first forecasts once that exists and misses by 24.
    expect(d1.latestPredicted).toBe(2);
    expect(QUEUE_MIN_SAMPLES_TO_SHOW).toBeLessThanOrEqual(25);
    expect(g.measured).toEqual([{ horizonH: 1, method: 'persistence' }]);
    expect(JSON.stringify(s)).not.toContain('1000');
  });

  it('does not forecast with the daily cycle when no run is close to 24 h before the target', () => {
    expect(predictQueue([[T0, 3]], T0, 6, 'daily_cycle')).toBeNull();
    expect(predictQueue([[T0 - 18 * H, 7], [T0, 3]], T0, 6, 'daily_cycle')).toBe(7);
    expect(predictQueue([[T0 - H, 3]], T0, 6, 'persistence')).toBeNull();
  });

  it('records a wait only when the ship was seen arriving and leaving, and forecasts from completed waits', () => {
    const state = emptyQueueState();
    let t = T0;
    // Ship A: seen under way, anchors for 5 h, leaves.
    runQueue(state, [fix('A', t, { navStatus: 0, sogKn: 9 })], t);
    for (let i = 1; i <= 5; i++) runQueue(state, [fix('A', T0 + i * H)], T0 + i * H);
    t = T0 + 6 * H;
    let res = runQueue(state, [fix('A', t, { navStatus: 0, sogKn: 8 })], t);
    expect(res.completedWaits).toBe(1);
    // Ship B: first seen already at anchor (arrival unknown), then leaves: not counted.
    runQueue(state, [fix('B', t + H)], t + H);
    res = runQueue(state, [fix('B', t + 2 * H, { navStatus: 0, sogKn: 8 })], t + 2 * H);
    expect(res.completedWaits).toBe(0);
    const g = buildQueueSummary(state, t + 2 * H).areas.find((a) => a.area === 'gibraltar')!;
    expect(g.waits.n7d).toBe(1);
    // From the first fix at anchor (T0 + 1 h) to the first fix under way again (T0 + 6 h).
    expect(g.waits.p50H).toBe(5);
    // Too few completed waits to forecast.
    expect(g.waits.forecastH).toBeNull();
  });

  it('scores a wait forecast when that ship leaves', () => {
    const state = emptyQueueState();
    let t = T0;
    for (let k = 0; k < WAIT_MIN_COMPLETED; k++) {
      const m = `W${k}`;
      runQueue(state, [fix(m, t, { navStatus: 0, sogKn: 9 })], t);
      runQueue(state, [fix(m, t + H)], t + H);
      runQueue(state, [fix(m, t + 4 * H, { navStatus: 0, sogKn: 9 })], t + 4 * H);
      t += 5 * H;
    }
    let g = buildQueueSummary(state, t).areas.find((a) => a.area === 'gibraltar')!;
    expect(g.waits.forecastH).toBe(3);
    runQueue(state, [fix('X', t, { navStatus: 0, sogKn: 9 })], t);
    runQueue(state, [fix('X', t + H)], t + H);
    const res = runQueue(state, [fix('X', t + 6 * H, { navStatus: 0, sogKn: 9 })], t + 6 * H);
    expect(res.scoredWaits).toBe(1);
    g = buildQueueSummary(state, t + 6 * H).areas.find((a) => a.area === 'gibraltar')!;
    expect(g.waits.forecastErrorN).toBe(1);
    // Forecast 3 h, actual 5 h (t + 1 h to t + 6 h).
    expect(g.waits.forecastErrorP50H).toBe(2);
    expect(Object.keys(buildQueueSummary(state, t + 6 * H).daily[0] ?? {})).toContain('key');
  });

  it('drops a waiting ship that is not seen again', () => {
    const state = emptyQueueState();
    runQueue(state, [fix('A', T0, { navStatus: 0, sogKn: 9 })], T0);
    runQueue(state, [fix('A', T0 + H)], T0 + H);
    runQueue(state, [], T0 + 14 * H);
    expect(state.waiting.gibraltar?.A).toBeUndefined();
  });
});

describe('Sea twin queue tab rows (Task 13, Track A3)', () => {
  it('shows a forecast only where its horizon is measured, and flags an area with no coverage', async () => {
    const { queueRows, QUEUE_WAIT_MIN_SCORED } = await import('../../src/domain/seaTwin/queueView');
    const state = emptyQueueState();
    for (let i = 0; i <= 25; i++) {
      const t = T0 + i * H;
      runQueue(state, Array.from({ length: 3 }, (_, k) => fix(String(2000 + k), t)), t);
    }
    const rows = queueRows(buildQueueSummary(state, T0 + 25 * H));
    const g = rows.find((r) => r.area === 'gibraltar')!;
    expect(g.count).toBe(3);
    expect(g.noCoverage).toBe(false);
    const h1 = g.forecasts.find((f) => f.horizonH === 1)!;
    expect(h1).toMatchObject({ measured: true, method: 'persistence', predicted: 3, p50Ships: 0 });
    const h24 = g.forecasts.find((f) => f.horizonH === 24)!;
    expect(h24.measured).toBe(false);
    expect(h24.predicted).toBeNull();
    const suez = rows.find((r) => r.area === 'suez_approaches')!;
    expect(suez.count).toBe(0);
    expect(suez.noCoverage).toBe(true);
    expect(g.waitForecastH).toBeNull();
    expect(QUEUE_WAIT_MIN_SCORED).toBeGreaterThan(0);
  });
});
