import { afterEach, describe, expect, it } from 'vitest';
import { getPortByUnlocode } from '../src/data/portsRegistry';
import { computeMaritimeSeaRoute } from '../src/routing/maritimeSeaRouter';
import { proveMaritimeSafetyRules } from '../src/core/deterministicQuadEngine';
import {
  __setZ3SolverOverrideForTests,
  buildRouteSafetySmt2,
  solveRouteSafetyWithZ3,
  toSmtReal,
} from '../src/core/z3RouteSolver';
import { buildInvariantsEdgePayload } from '../functions/api/v1/invariants';
import type { VerifiedImoVessel } from '../src/data/imoVesselsRegistry';
import { TEST_HSC_VESSEL } from './fixtures/vesselTestFixtures';

const TEST_VESSEL: VerifiedImoVessel = {
  ...TEST_HSC_VESSEL,
  loaMeters: 52,
  beamMeters: 14,
  draftMeters: 2.1,
  serviceSpeedKnots: 28,
  paxCapacity: 420,
  carCapacity: 0,
  fuelBurnKgPerHourAtService: 680,
};

function makeInput(overrides?: Partial<{
  waveHeightMeters: number;
  speedOverrideKnots: number;
  draftMeters: number;
  loaMeters: number;
  minChannelDepthMeters: number;
}>) {
  const origin = getPortByUnlocode('TRSEF')!;
  const dest = getPortByUnlocode('GRSMI')!;
  const baseRoute = computeMaritimeSeaRoute(origin, dest, 28);
  const route =
    overrides?.minChannelDepthMeters !== undefined
      ? { ...baseRoute, minChannelDepthMeters: overrides.minChannelDepthMeters }
      : baseRoute;
  const vessel: VerifiedImoVessel = {
    ...TEST_VESSEL,
    draftMeters: overrides?.draftMeters ?? TEST_VESSEL.draftMeters,
    loaMeters: overrides?.loaMeters ?? TEST_VESSEL.loaMeters,
  };
  return {
    route,
    vessel,
    waveHeightMeters: overrides?.waveHeightMeters ?? 0.6,
    windSpeedKnots: 12,
    fuelPriceEurPerTon: 740,
    avgTicketFareEur: 45,
    expectedLoadFactorPct: 68,
    shockScenario: 'nominal' as const,
    speedOverrideKnots: overrides?.speedOverrideKnots ?? null,
  };
}

afterEach(() => {
  __setZ3SolverOverrideForTests(null);
});

describe('Real Z3 Route Feasibility & Fail-Closed Gate', () => {
  it('encodes exact rationals and produces SAT from real Z3 5.5.0 for a feasible corridor', async () => {
    expect(toSmtReal(Number.NaN)).toBeNull();
    expect(toSmtReal(Number.POSITIVE_INFINITY)).toBeNull();
    expect(toSmtReal(0.5)).toBe('(/ 1.0 2.0)');

    const report = await proveMaritimeSafetyRules(makeInput({ waveHeightMeters: 0.6 }));
    expect(report.status).toBe('OK');
    expect(report.overallSafe).toBe(true);
    expect(report.z3Verdict).toBe('SAT');
    expect(report.z3SolverVersion).toMatch(/^5\.5\./);
    expect(report.z3UnsatCore).toEqual([]);
    expect(report.z3Smt2Sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(report.clauses.find((c) => c.id === 'ukc_clearance')?.passed).toBe(true);
    expect(report.clauses.find((c) => c.id === 'berth_loa')?.passed).toBe(true);
    expect(report.clauses.find((c) => c.id === 'solas_wave_envelope')?.passed).toBe(true);
  });

  it('produces UNSAT with exact Z3 unsat core when UKC, berth LOA, or wave height is violated', async () => {
    const storm = await proveMaritimeSafetyRules(makeInput({ waveHeightMeters: 4.5 }));
    expect(storm.overallSafe).toBe(false);
    expect(storm.z3Verdict).toBe('UNSAT');
    expect(storm.z3UnsatCore).toContain('solas_wave_envelope');
    expect(storm.clauses.find((c) => c.id === 'solas_wave_envelope')?.passed).toBe(false);

    const shallow = await proveMaritimeSafetyRules(
      makeInput({ minChannelDepthMeters: 2.8, draftMeters: 2.5, waveHeightMeters: 1.0 })
    );
    expect(shallow.overallSafe).toBe(false);
    expect(shallow.z3Verdict).toBe('UNSAT');
    expect(shallow.z3UnsatCore).toContain('ukc_clearance');
    expect(shallow.clauses.find((c) => c.id === 'ukc_clearance')?.passed).toBe(false);

    const oversize = await proveMaritimeSafetyRules(makeInput({ loaMeters: 450 }));
    expect(oversize.overallSafe).toBe(false);
    expect(oversize.z3Verdict).toBe('UNSAT');
    expect(oversize.z3UnsatCore).toContain('berth_loa');
    expect(oversize.clauses.find((c) => c.id === 'berth_loa')?.passed).toBe(false);
  });

  it('fails closed (never passes and never falls back to hand-written checks) if Z3 fails to load', async () => {
    __setZ3SolverOverrideForTests(async () => {
      throw new Error('WASM_FETCH_404');
    });

    // Completely safe numbers MUST still be rejected when Z3 cannot load!
    const report = await proveMaritimeSafetyRules(makeInput({ waveHeightMeters: 0.3 }));
    expect(report.overallSafe).toBe(false);
    expect(report.status).toBe('Z3_SOLVER_FAILED');
    expect(report.z3Verdict).toBe('UNKNOWN_REJECTED');
    expect(report.clauses.some((c) => c.id === 'z3_solver_gate' && c.passed === false)).toBe(true);
  });

  it('fails closed if Z3 times out or returns UNKNOWN', async () => {
    __setZ3SolverOverrideForTests(async (_input, smt2) => ({
      verdict: 'UNKNOWN_REJECTED',
      hardSafe: false,
      solverVersion: '5.5.0.0',
      backend: 'z3_test_override',
      unsatCore: ['Z3_UNKNOWN_FAIL_CLOSED:timeout'],
      advisoryUnsatCore: [],
      smt2Script: smt2,
      smt2Sha256: '0'.repeat(64),
      elapsedMs: 2501,
      reason: 'Z3_TIMEOUT_FAIL_CLOSED',
    }));

    const report = await proveMaritimeSafetyRules(makeInput({ waveHeightMeters: 0.3 }));
    expect(report.overallSafe).toBe(false);
    expect(report.status).toBe('Z3_SOLVER_FAILED');
    expect(report.z3Verdict).toBe('UNKNOWN_REJECTED');

    // Also test hard JS timeout rejection in solveRouteSafetyWithZ3
    __setZ3SolverOverrideForTests(
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolve({
              verdict: 'SAT',
              hardSafe: true,
              solverVersion: '5.5.0.0',
              backend: 'z3_test_override',
              unsatCore: [],
              advisoryUnsatCore: [],
              smt2Script: '',
              smt2Sha256: '',
              elapsedMs: 500,
            });
          }, 500);
        })
    );
    const built = buildRouteSafetySmt2({
      minChannelDepthMeters: 15,
      draftMeters: 2,
      blockCoeff: 0.44,
      speedKnots: 20,
      waveHeightMeters: 0.5,
      requiredMinUkcMeters: 1.2,
      loaMeters: 50,
      originMaxLoaMeters: 120,
      destMaxLoaMeters: 120,
      maxWaveLimitMeters: 2.5,
      originCustoms24h: true,
      destCustoms24h: true,
    });
    expect(built).not.toBeNull();
    const timedOut = await solveRouteSafetyWithZ3(
      {
        minChannelDepthMeters: 15,
        draftMeters: 2,
        blockCoeff: 0.44,
        speedKnots: 20,
        waveHeightMeters: 0.5,
        requiredMinUkcMeters: 1.2,
        loaMeters: 50,
        originMaxLoaMeters: 120,
        destMaxLoaMeters: 120,
        maxWaveLimitMeters: 2.5,
        originCustoms24h: true,
        destCustoms24h: true,
      },
      25
    );
    expect(timedOut.verdict).toBe('UNKNOWN_REJECTED');
    expect(timedOut.hardSafe).toBe(false);
    expect(timedOut.reason).toContain('Z3_TIMEOUT_FAIL_CLOSED');
  });

  it('edge /api/v1/invariants fails closed on missing, empty, or mismatched Z3 evidence', () => {
    const emptyRes = buildInvariantsEdgePayload(null);
    expect(emptyRes.ok).toBe(false);
    expect(emptyRes.all_passed).toBe(false);
    expect(emptyRes.z3_verified).toBe(false);

    const mismatched = buildInvariantsEdgePayload({
      z3_version: '5.5.0.0',
      all_as_expected: false,
      cases: [
        {
          id: 'route_reference_sat',
          kind: 'route_feasibility',
          expected: 'SAT',
          verdict: 'UNKNOWN_REJECTED',
          unsat_core: ['Z3_TIMEOUT_FAIL_CLOSED'],
          smt2_sha256: 'a'.repeat(64),
        },
      ],
    });
    expect(mismatched.ok).toBe(false);
    expect(mismatched.all_passed).toBe(false);
    expect(mismatched.z3_verified).toBe(false);
  });
});
