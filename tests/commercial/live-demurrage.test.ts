import { describe, expect, it } from 'vitest';
import { liveDemurrage, toLocalMinuteIso } from '../../src/engines/laytime/liveDemurrage';
import type { LaytimeInput } from '../../src/engines/laytime/laytime';

// Prompt 23.4: a waiting vessel's demurrage keeps running until operations end.
const base: LaytimeInput = {
  norIso: '2026-12-01T00:00',
  noticeHours: 0,
  startMode: 'nor_plus_notice',
  completionIso: '2026-12-01T00:00',
  allowance: { mode: 'fixed_hours', hours: 48 },
  basis: 'SHINC',
  weatherWorking: false,
  holidaysIso: [],
  events: [],
  onceOnDemurrage: true,
  demurrageRateUsdPerDay: 24_000,
  despatchMode: 'none',
  claim: null,
};

const at = (y: number, mo: number, d: number, h: number, mi = 0) => new Date(y, mo - 1, d, h, mi);

describe('live demurrage counter', () => {
  it('formats the current local minute the way the SOF fields do', () => {
    expect(toLocalMinuteIso(at(2026, 12, 3, 7, 5))).toBe('2026-12-03T07:05');
  });

  it('shows the laytime left while the vessel is still within laytime', () => {
    const live = liveDemurrage(base, at(2026, 12, 2, 0));
    expect(live.onDemurrage).toBe(false);
    expect(live.laytimeLeftMin).toBe(24 * 60);
    expect(live.result.demurrageAmountUsd).toBe(0);
  });

  it('counts demurrage up to the current minute once laytime has run out', () => {
    const live = liveDemurrage(base, at(2026, 12, 3, 6));
    expect(live.onDemurrage).toBe(true);
    expect(live.laytimeLeftMin).toBe(0);
    expect(live.result.demurrageMin).toBe(6 * 60);
    expect(live.result.demurrageAmountUsd).toBeCloseTo(6_000, 2);
    expect(live.usdPerHour).toBe(1_000);
  });

  it('grows with the clock and does not touch the saved completion time', () => {
    const a = liveDemurrage(base, at(2026, 12, 3, 6));
    const b = liveDemurrage(base, at(2026, 12, 3, 7));
    expect(b.result.demurrageAmountUsd - a.result.demurrageAmountUsd).toBeCloseTo(1_000, 2);
    expect(base.completionIso).toBe('2026-12-01T00:00');
  });
});
