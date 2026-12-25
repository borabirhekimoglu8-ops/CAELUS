import React from 'react';
import { CaelusProvider } from '../../src/platform/CaelusContext';
import type { BaseContext, CaelusContextValue, RoleId } from '../../src/platform/types';
import { VERIFIED_MARITIME_PORTS } from '../../src/data/portsRegistry';
import { TEST_HSC_VESSEL } from '../fixtures/vesselTestFixtures';
import { computeMaritimeSeaRoute } from '../../src/routing/maritimeSeaRouter';
import {
  evaluateOntologyImpactGraph,
  type QuadCoreEvaluationBundle,
} from '../../src/core/deterministicQuadEngine';
import {
  evaluateClassAndMaintenanceCosts,
  evaluateSixChannelCommercialModel,
} from '../../src/commercial/salesAndClassMaintenance';

/** Tüm ekran testlerinde sabit saat: 1 Aralık 2026 03:34 (Europe/Istanbul). */
export const TEST_NOW = new Date('2026-12-01T03:34:13+03:00');

/**
 * Gerçek rota + gerçek IMO gemisi (İDO EGE) ve gerçek hesap çıktılarıyla tam bağlam kurar.
 * Ekran testleri App'e bağımlı olmadan bu yardımcıyla çalışır.
 */
export function buildTestContext(overrides: Partial<BaseContext> = {}): CaelusContextValue {
  const origin = VERIFIED_MARITIME_PORTS.find((p) => p.unlocode === 'TRSEF');
  const destination = VERIFIED_MARITIME_PORTS.find((p) => p.unlocode === 'GRSMI');
  const vessel = TEST_HSC_VESSEL;
  if (!origin || !destination) throw new Error('Test limanları bulunamadı (TRSEF / GRSMI).');
  const route = computeMaritimeSeaRoute(origin, destination, vessel?.serviceSpeedKnots ?? 28);

  const opt = {
    solverStatus: 'Deterministik Optimum',
    recommendedSpeedKnots: vessel?.serviceSpeedKnots ?? 28,
    recommendedDailyRoundTrips: 2,
    oneWayDurationMinutes: Math.max(20, Math.round((route.totalDistanceNm / 28) * 60)),
    turnaroundMinutes: 35,
    fuelPerRoundTripKg: 1120,
    dailyFuelCostEur: 1840,
    dailyEtsCarbonCostEur: 265,
    dailyPortDuesEur: 980,
    dailyGrossRevenueEur: 23200,
    dailyNetOperatingMarginEur: 18665,
    breakevenLoadFactorPct: 26.4,
    breakevenPassengersPerLeg: 119,
  };
  const params = {
    fuelPriceEurPerTon: 820,
    expectedLoadFactorPct: 68,
    avgTicketFareEur: 38,
    speedKnots: vessel?.serviceSpeedKnots ?? 28,
    windKnots: 12,
  };
  const evalBundle = {
    safety: {
      overallSafe: true,
      verdictBadgeTr: 'Tam Emniyetli',
      squatMeters: 0.34,
      effectiveUkcMeters: Number(((route.minChannelDepthMeters ?? 0) - 2.65).toFixed(2)),
      requiredMinUkcMeters: 1.2,
      maxWaveLimitMeters: 2.5,
      clauses: [],
      executiveSummaryTr: 'Test bağlamı',
    },
    optimization: opt,
    impactGraph: evaluateOntologyImpactGraph(
      {
        route,
        vessel,
        waveHeightMeters: 0.85,
        windSpeedKnots: 12,
        fuelPriceEurPerTon: params.fuelPriceEurPerTon,
        avgTicketFareEur: params.avgTicketFareEur,
        expectedLoadFactorPct: params.expectedLoadFactorPct,
        shockScenario: 'nominal',
      },
      opt
    ),
  } as unknown as QuadCoreEvaluationBundle;

  const commercial = evaluateSixChannelCommercialModel({
    baseOneWayFareEur: params.avgTicketFareEur,
    dailyRoundTrips: opt.recommendedDailyRoundTrips,
    vesselPaxCapacity: vessel?.paxCapacity ?? 449,
    expectedLoadFactorPct: params.expectedLoadFactorPct,
    operatingDaysPerYear: 215,
  });
  const maintenance = evaluateClassAndMaintenanceCosts({
    vessel,
    societyId: vessel?.classificationSociety ?? 'TURK_LOYDU',
    scenario: 'baseline',
  });

  return {
    now: () => TEST_NOW,
    route,
    originPort: origin,
    destinationPort: destination,
    vessel,
    evalBundle,
    commercial,
    maintenance,
    params,
    setParams: () => undefined,
    role: 'executive' as RoleId,
    setRole: () => undefined,
    ...overrides,
  } as CaelusContextValue;
}

export const WithCaelus: React.FC<{
  ctx?: CaelusContextValue;
  children: React.ReactNode;
}> = ({ ctx, children }) => (
  <CaelusProvider value={ctx ?? buildTestContext()}>{children}</CaelusProvider>
);
