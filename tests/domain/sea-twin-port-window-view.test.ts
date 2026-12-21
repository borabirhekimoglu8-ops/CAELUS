import { describe, expect, it } from 'vitest';
import { portRows, windowRows } from '../../src/domain/seaTwin/portWindowView';
import type { CongestionPortSummary } from '../../src/domain/seaTwin/congestion';
import type { WindowAreaSummary } from '../../src/domain/seaTwin/windows';

const port = (over: Partial<CongestionPortSummary>): CongestionPortSummary => ({
  unlocode: 'SGSIN',
  name: 'Singapore',
  area: 'singapore_malacca',
  forecastNext24h: 22,
  forecastAtUtc: '2026-12-21T15:00:00Z',
  arrivalsLast24h: 5,
  arrivalsPerDay: [],
  n: 3,
  p50Ships: 2,
  p90Ships: 6,
  baselineP50Ships: 4,
  baselineP90Ships: 9,
  measured: false,
  ...over,
});

describe('Sea twin port and window tab rows (Task 13, Track A3)', () => {
  it('hides an unmeasured port forecast but keeps the observed arrivals', () => {
    const [r] = portRows({ ports: [port({})] });
    expect(r).toMatchObject({ measured: false, forecastNext24h: null, p50Ships: null, arrivalsLast24h: 5, n: 3 });
    const [m] = portRows({ ports: [port({ measured: true, n: 30 })] });
    expect(m).toMatchObject({ measured: true, forecastNext24h: 22, p50Ships: 2, p90Ships: 6 });
  });

  it('shows window changes only within the longest horizon whose open/closed call is measured', () => {
    const area = (nState6: number, nState24: number): WindowAreaSummary => ({
      area: 'rotterdam_approaches',
      point: { lat: 52, lon: 3.9, label: 'Maas approach (pilot station)' },
      atUtc: '2026-12-21T15:00:00Z',
      provider: 'x',
      current: { timeUtc: '2026-12-21T15:00:00Z', waveHeightM: 1.1, windKn: 11.3 },
      currentState: 'open',
      changes: [
        { atUtc: '2026-12-21T15:00:00Z', state: 'open', hoursAhead: 0 },
        { atUtc: '2026-12-21T20:00:00Z', state: 'closed', hoursAhead: 5 },
        { atUtc: '2026-12-22T09:00:00Z', state: 'open', hoursAhead: 18 },
      ],
      horizons: [
        { horizonH: 6, n: nState6, nWave: nState6, nState: nState6, waveErrP50M: 0.2, waveErrP90M: 0.6, windErrP50Kn: 2, windErrP90Kn: 5, stateHitRate: 0.9, measured: nState6 >= 24 },
        { horizonH: 24, n: nState24, nWave: nState24, nState: nState24, waveErrP50M: 0.3, waveErrP90M: 0.9, windErrP50Kn: 3, windErrP90Kn: 7, stateHitRate: 0.8, measured: nState24 >= 24 },
        { horizonH: 48, n: 0, nWave: 0, nState: 0, waveErrP50M: null, waveErrP90M: null, windErrP50Kn: null, windErrP90Kn: null, stateHitRate: null, measured: false },
      ],
    });
    const none = windowRows({ minSamplesToShow: 24, areas: [area(10, 0)] }).find((r) => r.area === 'rotterdam_approaches')!;
    expect(none).toMatchObject({ measuredHorizonH: 0, changes: [], scored: 10, stateNow: 'open', waveHeightM: 1.1 });
    const six = windowRows({ minSamplesToShow: 24, areas: [area(30, 5)] }).find((r) => r.area === 'rotterdam_approaches')!;
    expect(six.measuredHorizonH).toBe(6);
    expect(six.changes.map((c) => c.hoursAhead)).toEqual([5]);
    const day = windowRows({ minSamplesToShow: 24, areas: [area(30, 30)] }).find((r) => r.area === 'rotterdam_approaches')!;
    expect(day.changes.map((c) => c.hoursAhead)).toEqual([5, 18]);
    expect(day.hitRate).toBe(0.8);
  });
});
