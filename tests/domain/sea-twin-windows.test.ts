import { describe, expect, it } from 'vitest';
import {
  WINDOW_LIMITS,
  WINDOW_POINTS,
  buildWindowsSummary,
  emptyWindowsState,
  parseSeaStateResponse,
  runWindows,
  windowChanges,
  windowState,
  type WindowSample,
} from '../../src/domain/seaTwin/windows';
import { SEA_TWIN_AREAS, isInBox } from '../../src/domain/seaTwin/areas';

const H = 3_600_000;
const T0 = Date.parse('2026-12-21T00:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();
const s = (ms: number, waveHeightM: number | null, windKn: number | null): WindowSample => ({ timeUtc: iso(ms), waveHeightM, windKn });

describe('Sea twin weather windows (Task 13, Track A3)', () => {
  it('puts every approach point inside its area observe box', () => {
    for (const a of SEA_TWIN_AREAS) expect(isInBox(WINDOW_POINTS[a.id].lat, WINDOW_POINTS[a.id].lon, a.observeBox)).toBe(true);
  });

  it('opens only when both wave and wind are within the limits, closes on either, and is unknown otherwise', () => {
    expect(windowState({ waveHeightM: WINDOW_LIMITS.waveHeightM, windKn: WINDOW_LIMITS.windKn })).toBe('open');
    expect(windowState({ waveHeightM: 2.5, windKn: 10 })).toBe('closed');
    expect(windowState({ waveHeightM: 1, windKn: 30 })).toBe('closed');
    // Wind alone over its limit closes the window even with no wave data.
    expect(windowState({ waveHeightM: null, windKn: 30 })).toBe('closed');
    expect(windowState({ waveHeightM: null, windKn: 10 })).toBe('unknown');
    expect(windowState(null)).toBe('unknown');
  });

  it('folds hourly states into the changes over the next hours', () => {
    const hourly = [s(T0, 1, 10), s(T0 + H, 1.5, 12), s(T0 + 2 * H, 2.4, 20), s(T0 + 3 * H, 2.6, 22), s(T0 + 4 * H, 1.8, 18)];
    expect(windowChanges(hourly, T0).map((c) => [c.state, c.hoursAhead])).toEqual([
      ['open', 0],
      ['closed', 2],
      ['open', 4],
    ]);
  });

  it('scores a forecast when its hour comes, against the service value then', () => {
    const state = emptyWindowsState();
    const hourly = Array.from({ length: 50 }, (_, i) => s(T0 + i * H, 1.0, 10));
    hourly[6] = s(T0 + 6 * H, 1.8, 15);
    runWindows(state, [{ area: 'gibraltar', current: s(T0, 1.0, 10), hourly, provider: 'test' }], T0);
    expect(state.pending['gibraltar|6']).toHaveLength(1);
    // Six hours later the service says 2.3 m and 16 kn: wave off by 0.5 m, and the window call was wrong.
    const scored = runWindows(state, [{ area: 'gibraltar', current: s(T0 + 6 * H, 2.3, 16), hourly: [], provider: 'test' }], T0 + 6 * H);
    expect(scored).toBe(1);
    const sum = buildWindowsSummary(state, T0 + 6 * H);
    const g = sum.areas.find((a) => a.area === 'gibraltar')!;
    const h6 = g.horizons.find((h) => h.horizonH === 6)!;
    expect(h6).toMatchObject({ n: 1, nWave: 1, nState: 1, waveErrP50M: 0.5, windErrP50Kn: 1, stateHitRate: 0, measured: false });
    expect(g.currentState).toBe('closed');
    expect(state.daily['gibraltar|6|state']).toBeDefined();
  });

  it('scores wind alone where the service has no wave height, and keeps no forecast without wind', () => {
    const state = emptyWindowsState();
    runWindows(state, [{ area: 'gibraltar', current: s(T0, null, 10), hourly: [s(T0 + 6 * H, null, 10)], provider: null }], T0);
    expect(state.pending['gibraltar|6']).toHaveLength(1);
    runWindows(state, [{ area: 'gibraltar', current: s(T0 + 6 * H, null, 14), hourly: [], provider: null }], T0 + 6 * H);
    const h6 = buildWindowsSummary(state, T0 + 6 * H).areas.find((a) => a.area === 'gibraltar')!.horizons.find((h) => h.horizonH === 6)!;
    expect(h6).toMatchObject({ n: 1, nWave: 0, nState: 0, waveErrP50M: null, windErrP50Kn: 4, stateHitRate: null });
    const none = emptyWindowsState();
    runWindows(none, [{ area: 'gibraltar', current: null, hourly: [s(T0 + 6 * H, 1, null)], provider: null }], T0);
    expect(none.pending['gibraltar|6']).toBeUndefined();
  });

  it('reads the sea-state response and rejects an error body', () => {
    const p = parseSeaStateResponse({ ok: true, current: { timeUtc: iso(T0), waveHeightM: 1.1, windKn: 9 }, hourly: [{ timeUtc: iso(T0 + H), waveHeightM: 'x', windKn: 9 }, { foo: 1 }], provider: 'CAELUS' });
    expect(p?.current).toEqual({ timeUtc: iso(T0), waveHeightM: 1.1, windKn: 9 });
    expect(p?.hourly).toEqual([{ timeUtc: iso(T0 + H), waveHeightM: null, windKn: 9 }]);
    expect(parseSeaStateResponse({ ok: false, error: 'SEA_STATE_UPSTREAM_UNAVAILABLE' })).toBeNull();
  });
});
