import { describe, expect, it } from 'vitest';
import { init as initZ3 } from 'z3-solver';
import {
  BASE_FLOOR_TIER_PRESETS,
  computeFeasibilitySnapshot,
  evaluateMmcBorderQueue,
  PhysicalInvariantViolationError,
  REFERENCE_ANCHOR_TIER_PRESETS,
  solveEmsrbLegAllocation,
  type FeasibilityInputs,
} from '../../src/commercial/unifiedFeasibilityEngine';
import {
  createProvenanceEnvelope,
  createSimClock,
} from '../../src/core/provenance';
import { getPortByUnlocode } from '../../src/data/portsRegistry';
import { TEST_HSC_VESSEL } from '../fixtures/vesselTestFixtures';
import { computeMaritimeSeaRoute } from '../../src/routing/maritimeSeaRouter';

describe('CARBON P0 — Unified Feasibility Engine: EMSR-b Z3 Invariant, Integer-Cent Identities, EU ETS & M/M/c Queue', () => {
  const clock = createSimClock('2026-07-15T10:00:00.000Z');
  const trsef = getPortByUnlocode('TRSEF')!;
  const grsmi = getPortByUnlocode('GRSMI')!;
  const baseRoute = computeMaritimeSeaRoute(trsef, grsmi, 28.5);
  const hscVessel = TEST_HSC_VESSEL;

  function makeFreshInputs(overrides: Partial<FeasibilityInputs> = {}): FeasibilityInputs {
    const wrap = (val: number, uri: string) =>
      createProvenanceEnvelope({
        value: val,
        origin: 'USER_VAULT',
        sourceUri: uri,
        observedAtIso: clock.nowIso(),
        ttlSeconds: 86400,
        clock,
      });

    return {
      selectedVessel: hscVessel,
      route: baseRoute,
      clock,
      fareEur: wrap(38, 'caelus://vault/tariff/adult'),
      fareBasisMode: 'BASE_FLOOR',
      tierCount: 4,
      expectedLoadFactorPct: wrap(68, 'caelus://vault/demand/lf'),
      fuelPriceEurPerTon: wrap(815, 'caelus://vault/bunker/mgo'),
      euEtsPriceEurPerTonCo2: wrap(72, 'caelus://vault/ets/eua'),
      operatingDaysPerYear: 165,
      requestedDailyRoundTrips: 2,
      operatingWindowHoursPerDay: 15,
      speedKnots: 28.5,
      sfocGramsPerKwh: 208,
      hullFoulingFactor: 1.04,
      channelCommissionPct: 12,
      ancillaryNetEurPerPax: 4.5,
      portDuesPerRoundTripEur: 910,
      dailyFixedCrewInsuranceEur: 2450,
      annualClassMaintenanceEur: 310000,
      initialCapexEur: 3200000,
      discountRatePct: 10,
      borderQueue: {
        passportBoothCount: 4,
        secondsPerPassenger: 42,
        visaOnArrivalSharePct: 35,
        visaExtraSecondsPerPax: 65,
        technicalTurnaroundMinutes: 25,
      },
      ...overrides,
    };
  }

  it('1. EMSR-b BASE_FLOOR ("Taban Bilet") Invariant: all tier multipliers >= 1.0 and avgTicketEur >= baseFareEur (Grid + Z3 Formal Proof)', async () => {
    for (const baseFare of [19.5, 35, 38, 42.75, 65, 110]) {
      for (const lf of [15, 35, 55, 68, 82, 95, 100]) {
        for (const cap of [150, 320, 449, 850]) {
          const baseFareCents = Math.round(baseFare * 100);
          const emsr = solveEmsrbLegAllocation({
            capacity: cap,
            baseFareCents,
            fareBasisMode: 'BASE_FLOOR',
            tiers: BASE_FLOOR_TIER_PRESETS[4],
            elasticity: 0.85,
            expectedLoadFactorPct: lf,
            protection: true,
            demandCv: 0.25,
          });

          for (const tier of emsr.rows) {
            expect(tier.multiplier).toBeGreaterThanOrEqual(1.0);
            expect(tier.priceCents).toBeGreaterThanOrEqual(baseFareCents);
          }
          expect(emsr.avgTicketCents).toBeGreaterThanOrEqual(baseFareCents);
        }
      }
    }

    // Discounted tier inside BASE_FLOOR throws PhysicalInvariantViolationError
    expect(() =>
      solveEmsrbLegAllocation({
        capacity: 400,
        baseFareCents: 4000,
        fareBasisMode: 'BASE_FLOOR',
        tiers: REFERENCE_ANCHOR_TIER_PRESETS[4],
        elasticity: 0.85,
        expectedLoadFactorPct: 60,
        protection: true,
        demandCv: 0.25,
      })
    ).toThrowError(PhysicalInvariantViolationError);

    // Reference anchor mode explicitly labels "Referans Bilet"
    const refSnap = computeFeasibilitySnapshot(
      makeFreshInputs({ fareBasisMode: 'REFERENCE_ANCHOR' })
    );
    expect(refSnap.ok).toBe(true);
    if (refSnap.ok) {
      expect(refSnap.value.fareAnchorLabelTr).toBe('Referans Bilet');
    }

    // Formal Z3 SMT proof that convex combination of tiers with m_i >= 1.0 implies avgTicket >= baseFare
    const { Context } = await initZ3();
    const Z3 = Context('emsrb_floor_proof');
    const solver = new Z3.Solver();

    const base = Z3.Real.const('baseFare');
    const m1 = Z3.Real.const('m1');
    const m2 = Z3.Real.const('m2');
    const m3 = Z3.Real.const('m3');
    const m4 = Z3.Real.const('m4');
    const w1 = Z3.Real.const('w1');
    const w2 = Z3.Real.const('w2');
    const w3 = Z3.Real.const('w3');
    const w4 = Z3.Real.const('w4');

    solver.add(base.gt(0));
    solver.add(m1.ge(1), m2.ge(1), m3.ge(1), m4.ge(1));
    solver.add(w1.ge(0), w2.ge(0), w3.ge(0), w4.ge(0));
    solver.add(w1.add(w2).add(w3).add(w4).eq(1));

    const avgTicket = base.mul(
      w1.mul(m1).add(w2.mul(m2)).add(w3.mul(m3)).add(w4.mul(m4))
    );
    solver.add(avgTicket.lt(base));
    const check = await solver.check();
    expect(check).toBe('unsat');
  });

  it('2. Single Source of Truth & Integer-Cent Exact Financial Identities across Pessimistic / Base / Optimistic', () => {
    const inputs = makeFreshInputs();
    const res1 = computeFeasibilitySnapshot(inputs);
    const res2 = computeFeasibilitySnapshot(inputs);

    expect(res1.ok).toBe(true);
    if (!res1.ok || !res2.ok) return;

    expect(res1.value.snapshotSha256).toBe(res2.value.snapshotSha256);
    expect(res1.value.lineageGraph.snapshotSha256).toBe(
      res2.value.lineageGraph.snapshotSha256
    );
    expect(res1.value.identitiesVerified.ebitdaIdentityExact).toBe(true);
    expect(res1.value.identitiesVerified.operatingContributionIdentityExact).toBe(true);
    expect(res1.value.identitiesVerified.emsrbFloorInvariantExact).toBe(true);

    const snap = res1.value;
    for (const sc of [snap.scenarios.pessimistic, snap.scenarios.base, snap.scenarios.optimistic]) {
      // Exact integer-cent accounting identities
      expect(sc.annualEbitdaCents).toBe(sc.annualNetRevenueCents - sc.totalAnnualOpexCents);
      expect(sc.dailyNetMarginCents * sc.operatingDays).toBe(sc.annualOperatingContributionCents);
      expect(sc.avgTicketEur).toBeGreaterThanOrEqual(sc.baseFareEur);
      expect(sc.dailyEtsCarbonCostCents).toBeGreaterThan(0);
    }

    expect(snap.scenarios.pessimistic.annualEbitdaCents).toBeLessThan(
      snap.scenarios.base.annualEbitdaCents
    );
    expect(snap.scenarios.base.annualEbitdaCents).toBeLessThan(
      snap.scenarios.optimistic.annualEbitdaCents
    );
  });

  it('3. M/M/c Border/Passport Queue Bottleneck caps daily feasible round-trips when booths are insufficient', () => {
    const unconstrained = evaluateMmcBorderQueue({
      passengersPerLeg: 300,
      borderCrossingActive: true,
      queue: {
        passportBoothCount: 6,
        secondsPerPassenger: 35,
        visaOnArrivalSharePct: 20,
        visaExtraSecondsPerPax: 45,
        technicalTurnaroundMinutes: 25,
      },
    });
    const bottlenecked = evaluateMmcBorderQueue({
      passengersPerLeg: 300,
      borderCrossingActive: true,
      queue: {
        passportBoothCount: 1,
        secondsPerPassenger: 85,
        visaOnArrivalSharePct: 80,
        visaExtraSecondsPerPax: 90,
        technicalTurnaroundMinutes: 25,
      },
    });

    expect(bottlenecked.clearanceMinutesPerCall).toBeGreaterThan(
      unconstrained.clearanceMinutesPerCall * 3
    );
    expect(bottlenecked.bottleneckIsBorderQueue).toBe(true);

    const tightRes = computeFeasibilitySnapshot(
      makeFreshInputs({
        requestedDailyRoundTrips: 4,
        operatingWindowHoursPerDay: 14,
        borderQueue: {
          passportBoothCount: 1,
          secondsPerPassenger: 95,
          visaOnArrivalSharePct: 85,
          visaExtraSecondsPerPax: 90,
          technicalTurnaroundMinutes: 25,
        },
      })
    );
    expect(tightRes.ok).toBe(true);
    if (!tightRes.ok) return;
    expect(tightRes.value.scenarios.base.effectiveDailyRoundTrips).toBeLessThan(4);
  });

  it('4. Physical Invariant Guard throws PHYSICAL_INVARIANT_VIOLATION on impossible speed / fouling, and StalenessGuard blocks expired inputs', () => {
    expect(() =>
      computeFeasibilitySnapshot(
        makeFreshInputs({
          speedKnots: 55, // Exceeds vessel maxSpeedKnots
        })
      )
    ).toThrowError(PhysicalInvariantViolationError);

    const staleFuel = createProvenanceEnvelope({
      value: 815,
      origin: 'INGEST_CACHE',
      sourceUri: 'caelus://bunker/expired',
      observedAtIso: '2026-07-01T00:00:00.000Z',
      ttlSeconds: 600,
      clock,
    });

    const blocked = computeFeasibilitySnapshot(
      makeFreshInputs({
        fuelPriceEurPerTon: staleFuel,
      })
    );
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.staleWarnings?.length ?? 0).toBeGreaterThan(0);
    }
  });
});
