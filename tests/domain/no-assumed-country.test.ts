import { afterEach, describe, expect, it, vi } from 'vitest';
import { extractIso2FromParams, onRequestGet } from '../../functions/api/v1/regulations/country';
import { handleMarketplaceApi } from '../../functions/api/v1/marketplace/router';
import { handleV7CoreEdgeRoute } from '../../functions/api/v1/core/v7_edge';
import {
  emptySpeedCostReport,
  evaluateDeterministicQuadCore,
  isOptimizationUnconfigured,
} from '../../src/core/deterministicQuadEngine';
import { getPortByUnlocode } from '../../src/data/portsRegistry';
import type { ComputedSeaRoute } from '../../src/routing/maritimeSeaRouter';
import { TEST_HSC_VESSEL } from '../fixtures/vesselTestFixtures';

/** Nothing may fall back to Turkey, Greece or any other country when the user gave none. */
describe('no assumed country', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks for a country instead of answering with Turkish rules', async () => {
    expect(extractIso2FromParams(null, null)).toEqual({ iso2: '', unlocode: '' });
    const res = await onRequestGet({
      request: new Request('https://x.test/api/v1/regulations/country'),
      env: {},
      params: {},
    } as unknown as Parameters<typeof onRequestGet>[0]);
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ ok: false, error: 'COUNTRY_REQUIRED' });
  });

  it('states no date, filing or live check it does not have', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }));
    const res = await onRequestGet({
      request: new Request('https://x.test/api/v1/regulations/country?country=KE'),
      env: {},
      params: {},
    } as unknown as Parameters<typeof onRequestGet>[0]);
    const body = (await res.json()) as {
      source_mode: string;
      regulations: Array<{ regulation_id: string; effective_date: string | null; mandatory_filings: string[] }>;
    };
    expect(body.source_mode).toBe('KAYITLI');
    const national = body.regulations.find((r) => r.regulation_id === 'KE-NATIONAL-MARITIME-LAW');
    expect(national).toMatchObject({ effective_date: null, mandatory_filings: [] });
  });

  it('shows no money figures while the calculation is still running', () => {
    const report = emptySpeedCostReport('PENDING');
    expect(isOptimizationUnconfigured(report)).toBe(true);
    expect(report.dailyGrossRevenueEur).toBe(0);
  });

  it.each(['port-coverage', 'benchmarks'])('asks for a port on marketplace/%s', async (path) => {
    const url = `https://x.test/api/v1/marketplace/${path}`;
    const res = await handleMarketplaceApi(new Request(url), {}, `/api/v1/marketplace/${path}`);
    expect(res?.status).toBe(422);
    expect(await res?.json()).toMatchObject({ error: 'INVALID_UNLOCODE' });
  });

  it('counts every EU and EEA port in the EU carbon cost, not only Greek ones', async () => {
    const cost = async (from: string, to: string) => {
      const origin = getPortByUnlocode(from);
      const destination = getPortByUnlocode(to);
      if (!origin || !destination) throw new Error('port missing');
      const route = {
        origin, destination, totalDistanceNm: 300, waypointsUsed: [], coordinates: [[origin.lon, origin.lat], [destination.lon, destination.lat]],
      } as unknown as ComputedSeaRoute;
      const res = await evaluateDeterministicQuadCore({
        route, vessel: TEST_HSC_VESSEL, waveHeightMeters: 0.5, windSpeedKnots: 8, fuelPriceEurPerTon: 800,
        avgTicketFareEur: 38, expectedLoadFactorPct: 68, shockScenario: 'nominal',
        euEtsPriceEurPerTonCo2: 80,
      });
      return res.optimization.dailyEtsCarbonCostEur;
    };
    const outside = await cost('SGSIN', 'CNSHA');
    const oneEnd = await cost('NLRTM', 'SGSIN');
    const bothEnds = await cost('NLRTM', 'DEHAM');
    expect(outside).toBe(0);
    expect(oneEnd).toBeGreaterThan(0);
    expect(bothEnds / oneEnd).toBeCloseTo(2, 1);

    // Without an explicit EUA price, deterministicQuadEngine must not invent €74/t CO2
    const nlrtm = getPortByUnlocode('NLRTM')!;
    const deham = getPortByUnlocode('DEHAM')!;
    const unpriced = await evaluateDeterministicQuadCore({
      route: {
        origin: nlrtm,
        destination: deham,
        totalDistanceNm: 300,
        waypointsUsed: [],
        coordinates: [[nlrtm.lon, nlrtm.lat], [deham.lon, deham.lat]],
      } as unknown as ComputedSeaRoute,
      vessel: TEST_HSC_VESSEL,
      waveHeightMeters: 0.5,
      windSpeedKnots: 8,
      fuelPriceEurPerTon: 800,
      avgTicketFareEur: 38,
      expectedLoadFactorPct: 68,
      shockScenario: 'nominal',
    });
    expect(unpriced.optimization.dailyEtsCarbonCostEur).toBe(0);
    expect(unpriced.optimization.etsPriceKnown).toBe(false);
  });

  it('v7_edge rejects missing or invalid vessel_imo / port_unlocode instead of inventing IMO 9217254 or TRIST', async () => {
    const paths = ['/api/v1/core/v7/plans/issue', '/api/v1/core/v7/shield'];
    const checks = await Promise.all(
      paths.map(async (path) => {
        const [missingBoth, missingPort, invalidImo] = await Promise.all([
          handleV7CoreEdgeRoute(
            new Request(`https://x.test${path}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({}),
            }),
            path
          ),
          handleV7CoreEdgeRoute(
            new Request(`https://x.test${path}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ vessel_imo: 9321483 }),
            }),
            path
          ),
          handleV7CoreEdgeRoute(
            new Request(`https://x.test${path}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ vessel_imo: 42, port_unlocode: 'NLRTM' }),
            }),
            path
          ),
        ]);
        return {
          path,
          missingBothStatus: missingBoth?.status,
          missingBothBody: await missingBoth?.json(),
          missingPortStatus: missingPort?.status,
          invalidImoStatus: invalidImo?.status,
        };
      })
    );

    for (const c of checks) {
      expect(c.missingBothStatus, c.path).toBe(400);
      expect(c.missingBothBody).toMatchObject({ ok: false, error: 'VESSEL_AND_PORT_REQUIRED' });
      expect(c.missingPortStatus, `${c.path} missingPort`).toBe(400);
      expect(c.invalidImoStatus, `${c.path} invalidImo`).toBe(400);
    }

    // Explicit valid vessel_imo + port_unlocode succeeds with the exact supplied identity
    const okIssue = await handleV7CoreEdgeRoute(
      new Request('https://x.test/api/v1/core/v7/plans/issue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vessel_imo: 9321483, port_unlocode: 'nlrtm', commanded_speed_knots: 12.5 }),
      }),
      '/api/v1/core/v7/plans/issue'
    );
    expect(okIssue?.status).toBe(200);
    const issued = (await okIssue?.json()) as { ok: boolean; certified_plan: { payload: { vessel_imo: number; port_unlocode: string } } };
    expect(issued.ok).toBe(true);
    expect(issued.certified_plan.payload.vessel_imo).toBe(9321483);
    expect(issued.certified_plan.payload.port_unlocode).toBe('NLRTM');
  });
});
