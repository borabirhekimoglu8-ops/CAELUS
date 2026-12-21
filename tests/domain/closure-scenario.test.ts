import { describe, expect, it } from 'vitest';
import { evaluateClosureScenario, parseScenarioNumber, type ClosureAssumptions } from '../../src/domain/scenario/closureScenario';
import { FUEL_CF } from '../../src/domain/regulations/cii-trajectory-2035';

const FULL: ClosureAssumptions = {
  closedPassage: 'suez',
  closureDays: 14,
  speedKnots: 12,
  dailyRunningCostUsd: 20_000,
  fuelTonsPerSeaDay: 30,
  fuelPriceUsdPerTon: 600,
  passageTollUsd: 400_000,
  fuel: 'HFO',
};

describe('closure scenario (Prompt 27 B.6 / 24.8)', () => {
  it('times and prices wait and reroute from the given distances and inputs only', () => {
    // 2880 nm at 12 kn is exactly 10 sea days; 5760 nm is 20.
    const r = evaluateClosureScenario(2880, 5760, FULL);
    expect(r.normal).toMatchObject({ seaDays: 10, waitDays: 0, totalDays: 10, fuelTons: 300, fuelCostUsd: 180_000, runningCostUsd: 200_000, tollUsd: 400_000, totalCostUsd: 780_000 });
    expect(r.wait).toMatchObject({ seaDays: 10, waitDays: 14, totalDays: 24, delayDaysVsNormal: 14, runningCostUsd: 480_000, tollUsd: 400_000, totalCostUsd: 1_060_000 });
    expect(r.reroute).toMatchObject({ distanceNm: 5760, seaDays: 20, totalDays: 20, delayDaysVsNormal: 10, fuelTons: 600, fuelCostUsd: 360_000, runningCostUsd: 400_000, tollUsd: 0, totalCostUsd: 760_000 });
    expect(r.reroute?.co2Tons).toBeCloseTo(600 * FUEL_CF.HFO, 1);
    expect(r.better).toEqual({ id: 'reroute', by: 'cost', marginUsd: 300_000, marginDays: 4 });
  });

  it('leaves money lines empty and names what is missing instead of filling in numbers', () => {
    const r = evaluateClosureScenario(2880, 5760, {
      ...FULL,
      dailyRunningCostUsd: null,
      fuelPriceUsdPerTon: null,
      passageTollUsd: null,
      fuel: null,
    });
    expect(r.wait?.totalCostUsd).toBeNull();
    expect(r.wait?.fuelCostUsd).toBeNull();
    expect(r.wait?.missing).toEqual(['dailyRunningCostUsd', 'fuelPriceUsdPerTon', 'passageTollUsd', 'fuel']);
    // The reroute pays no toll for the closed passage, so the toll is not asked for there.
    expect(r.reroute?.missing).toEqual(['dailyRunningCostUsd', 'fuelPriceUsdPerTon', 'fuel']);
    expect(r.reroute?.co2Tons).toBeNull();
    // Days are still known, so the faster answer is given.
    expect(r.better).toEqual({ id: 'reroute', by: 'time', marginUsd: null, marginDays: 4 });
  });

  it('gives no times without a speed and no wait option without a closure length', () => {
    const r = evaluateClosureScenario(2880, 5760, { ...FULL, speedKnots: null, closureDays: null });
    expect(r.wait).toBeNull();
    expect(r.normal.seaDays).toBeNull();
    expect(r.reroute?.totalDays).toBeNull();
    expect(r.reroute?.missing[0]).toBe('speedKnots');
    expect(r.better).toBeNull();
  });

  it('has no reroute when the router found none, and waiting wins only when it is cheaper', () => {
    expect(evaluateClosureScenario(2880, null, FULL).reroute).toBeNull();
    const shortClosure = evaluateClosureScenario(2880, 5760, { ...FULL, closureDays: 1, passageTollUsd: 100_000 });
    // wait: 11 d x 20,000 + 180,000 fuel + 100,000 toll = 500,000; reroute: 760,000.
    expect(shortClosure.better).toMatchObject({ id: 'wait', by: 'cost', marginUsd: 260_000 });
  });

  it('reads numbers typed in any app locale', () => {
    expect(parseScenarioNumber('14')).toBe(14);
    expect(parseScenarioNumber('1.250,5')).toBe(1250.5);
    expect(parseScenarioNumber('1,250.5')).toBe(1250.5);
    expect(parseScenarioNumber('12,5')).toBe(12.5);
    expect(parseScenarioNumber('')).toBeNull();
    expect(parseScenarioNumber('abc')).toBeNull();
  });
});
