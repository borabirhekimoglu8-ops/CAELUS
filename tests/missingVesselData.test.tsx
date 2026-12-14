import { describe, expect, it } from 'vitest';
import { getPortByUnlocode } from '../src/data/portsRegistry';
import { computeMaritimeSeaRoute } from '../src/routing/maritimeSeaRouter';
import {
  evaluateDeterministicQuadCore,
  hasSpeedCostProfile,
  isOptimizationUnconfigured,
} from '../src/core/deterministicQuadEngine';
import { DEFAULT_CASH_ASSUMPTIONS } from '../src/engines/financeCrewSeason/cashflow';
import { usesSampleCashAssumptions, wave1BriefingItems } from '../src/screens/financeCrewSeason/board';
import { setActiveLocale } from '../src/i18n/activeLocale';
import { TEST_HSC_VESSEL } from './fixtures/vesselTestFixtures';
import { buildTestContext } from './helpers/caelusTestContext';

/** Canlı sicilden boş alanlarla gelen gemi: hız, kapasite, yakıt ve boy 0 (ekranda "—"). */
const LIVE_REGISTRY_VESSEL_NO_PARTICULARS = {
  ...TEST_HSC_VESSEL,
  serviceSpeedKnots: 0,
  paxCapacity: 0,
  fuelBurnKgPerHourAtService: 0,
  loaMeters: 0,
  draftMeters: 0,
};

function routeFixture() {
  const origin = getPortByUnlocode('TRSEF')!;
  const dest = getPortByUnlocode('GRSMI')!;
  return computeMaritimeSeaRoute(origin, dest, 28);
}

function collectNumbers(value: unknown, out: number[] = []): number[] {
  if (typeof value === 'number') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => collectNumbers(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => collectNumbers(v, out));
  return out;
}

describe('Gemi verisi eksikken hız, maliyet ve emniyet hesabı', () => {
  it('hız/kapasite/yakıt kaydı yoksa bölme yapmaz, rakamlar sonlu kalır ve durum "veri eksik" olur', async () => {
    setActiveLocale('en');
    expect(hasSpeedCostProfile(LIVE_REGISTRY_VESSEL_NO_PARTICULARS)).toBe(false);
    expect(hasSpeedCostProfile(TEST_HSC_VESSEL)).toBe(true);

    const bundle = await evaluateDeterministicQuadCore({
      route: routeFixture(),
      vessel: LIVE_REGISTRY_VESSEL_NO_PARTICULARS,
      waveHeightMeters: 0.9,
      windSpeedKnots: 15,
      fuelPriceEurPerTon: 815,
      avgTicketFareEur: 38,
      expectedLoadFactorPct: 68,
      shockScenario: 'nominal',
    });

    expect(bundle.optimization.solverStatus).toBe('UNCONFIGURED_NO_SPEED');
    expect(isOptimizationUnconfigured(bundle.optimization)).toBe(true);
    for (const n of collectNumbers(bundle)) expect(Number.isFinite(n)).toBe(true);

    const text = JSON.stringify(bundle);
    expect(text).not.toMatch(/Infinity|NaN/);

    expect(bundle.safety.status).toBe('BLOCKED_MISSING_DATA');
    expect(bundle.safety.verdictBadgeTr).toBe('Vessel Data Missing');
    expect(bundle.safety.clauses.map((c) => c.id)).toEqual(['vessel_data_missing']);
    expect(text).not.toContain('Vessel LOA 0.0 m');
  });

  it('şok senaryolarında da Infinity veya NaN yazmaz', async () => {
    setActiveLocale('tr');
    for (const shockScenario of ['nominal', 'meltem_surge', 'bunker_spike', 'border_queue'] as const) {
      const bundle = await evaluateDeterministicQuadCore({
        route: routeFixture(),
        vessel: LIVE_REGISTRY_VESSEL_NO_PARTICULARS,
        waveHeightMeters: 0.9,
        windSpeedKnots: 15,
        fuelPriceEurPerTon: 815,
        avgTicketFareEur: 38,
        expectedLoadFactorPct: 68,
        shockScenario,
      });
      expect(JSON.stringify(bundle.impactGraph)).not.toMatch(/Infinity|NaN/);
      expect(bundle.impactGraph.effects).toHaveLength(1);
    }
    setActiveLocale('en');
  });

  it('kaydı tam gemide hesap eskisi gibi çalışır', async () => {
    const bundle = await evaluateDeterministicQuadCore({
      route: routeFixture(),
      vessel: TEST_HSC_VESSEL,
      waveHeightMeters: 0.9,
      windSpeedKnots: 15,
      fuelPriceEurPerTon: 815,
      avgTicketFareEur: 38,
      expectedLoadFactorPct: 68,
      shockScenario: 'nominal',
    });
    expect(isOptimizationUnconfigured(bundle.optimization)).toBe(false);
    expect(bundle.optimization.recommendedSpeedKnots).toBeGreaterThan(0);
    expect(bundle.optimization.oneWayDurationMinutes).toBeGreaterThan(0);
    expect(bundle.safety.status).toBe('OK');
  });
});

describe('Sabah özetinde örnek nakit rakamı gösterilmez', () => {
  it('nakit girdileri örnek varsayımlarsa nakit uyarısı çıkmaz', () => {
    expect(usesSampleCashAssumptions(DEFAULT_CASH_ASSUMPTIONS)).toBe(true);
    expect(
      usesSampleCashAssumptions({ ...DEFAULT_CASH_ASSUMPTIONS, openingCashEur: DEFAULT_CASH_ASSUMPTIONS.openingCashEur + 1 })
    ).toBe(false);

    const items = wave1BriefingItems(buildTestContext());
    expect(items.map((i) => i.id)).not.toContain('finance-cash-crunch');
  });
});
