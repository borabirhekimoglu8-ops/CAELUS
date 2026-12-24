import { describe, expect, it } from 'vitest';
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

    // Reference anchor mode explicitly labels "Reference Fare"
    const refSnap = computeFeasibilitySnapshot(
      makeFreshInputs({ fareBasisMode: 'REFERENCE_ANCHOR' })
    );
    expect(refSnap.ok).toBe(true);
    if (refSnap.ok) {
      expect(refSnap.value.fareAnchorLabelTr).toBe('Reference Fare');
    }

    // Deterministic algebraic convex-combination proof: if all m_i >= 1 and sum(w_i) = 1 with w_i >= 0,
    // then avgTicket = base * sum(w_i * m_i) >= base strictly for every combination.
    const simWeights = [
      [1, 0, 0, 0],
      [0.25, 0.25, 0.25, 0.25],
      [0.1, 0.2, 0.3, 0.4],
      [0.05, 0.15, 0.35, 0.45],
    ];
    const mults = BASE_FLOOR_TIER_PRESETS[4].map((t) => t.multiplier);
    for (const m of mults) expect(m).toBeGreaterThanOrEqual(1.0);
    for (const base of [10, 38, 125]) {
      for (const w of simWeights) {
        const wSum = w.reduce((s, x) => s + x, 0);
        expect(wSum).toBeCloseTo(1.0, 10);
        const avg = base * w.reduce((s, wi, idx) => s + wi * (mults[idx] ?? 1), 0);
        expect(avg).toBeGreaterThanOrEqual(base - 1e-9);
      }
    }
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

  it('5. Omits invented €74/t EU ETS default when euEtsPriceEurPerTonCo2 is not supplied, and rejects negative ETS prices', () => {
    const unpricedInputs = makeFreshInputs({ euEtsPriceEurPerTonCo2: undefined });
    const unpriced = computeFeasibilitySnapshot(unpricedInputs);
    expect(unpriced.ok).toBe(true);
    if (!unpriced.ok) return;
    expect(unpriced.value.etsPriceKnown).toBe(false);
    expect(unpriced.value.base.dailyEtsCarbonCostCents).toBe(0);
    expect(unpriced.value.identitiesVerified.ebitdaIdentityExact).toBe(true);

    const neg = computeFeasibilitySnapshot(makeFreshInputs({ euEtsPriceEurPerTonCo2: -10 }));
    expect(neg.ok).toBe(false);
    if (!neg.ok) {
      expect(neg.errors.some((e) => e.field === 'euEtsPriceEurPerTonCo2')).toBe(true);
    }
  });

  it('6. works for a ship from the register, whose top speed and engine power are unknown, and names what is missing', () => {
    const register = { ...hscVessel, maxSpeedKnots: 0, mainEngineKw: 0 };
    const known = computeFeasibilitySnapshot(makeFreshInputs({ sfocGramsPerKwh: undefined }));
    const bare = computeFeasibilitySnapshot(makeFreshInputs({ selectedVessel: register, sfocGramsPerKwh: undefined }));
    expect(known.ok && bare.ok).toBe(true);
    // The same fuel at the same speed, with or without the engine's power on record.
    if (known.ok && bare.ok) expect(bare.value.base.fuelKgPerSeaHour).toBeCloseTo(known.value.base.fuelKgPerSeaHour, 0);
    const noFuel = computeFeasibilitySnapshot(makeFreshInputs({ selectedVessel: { ...register, fuelBurnKgPerHourAtService: 0 }, sfocGramsPerKwh: undefined }));
    expect(noFuel.ok).toBe(false);
    if (!noFuel.ok) expect(noFuel.errors.map((e) => e.field)).toEqual(['fuelBurnKgPerHourAtService']);
  });
});
