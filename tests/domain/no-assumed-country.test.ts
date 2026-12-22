import { describe, expect, it } from 'vitest';
import { extractIso2FromParams, onRequestGet } from '../../functions/api/v1/regulations/country';
import { handleMarketplaceApi } from '../../functions/api/v1/marketplace/router';
import { evaluateDeterministicQuadCore } from '../../src/core/deterministicQuadEngine';
import { getPortByUnlocode } from '../../src/data/portsRegistry';
import type { ComputedSeaRoute } from '../../src/routing/maritimeSeaRouter';
import { TEST_HSC_VESSEL } from '../fixtures/vesselTestFixtures';

/** Nothing may fall back to Turkey, Greece or any other country when the user gave none. */
describe('no assumed country', () => {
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
      });
      return res.optimization.dailyEtsCarbonCostEur;
    };
    const outside = await cost('SGSIN', 'CNSHA');
    const oneEnd = await cost('NLRTM', 'SGSIN');
    const bothEnds = await cost('NLRTM', 'DEHAM');
    expect(outside).toBe(0);
    expect(oneEnd).toBeGreaterThan(0);
    expect(bothEnds / oneEnd).toBeCloseTo(2, 1);
  });
});
