import { render, screen } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BathymetryUkcProfileStrip } from '../src/components/BathymetryUkcProfileStrip';
import { RouteResultPanel } from '../src/components/route/RouteResultPanel';
import { GlobalPortSchema } from '../src/contracts/port';
import { SeaRouteResultSchema } from '../src/contracts/route';
import { proveMaritimeSafetyRules } from '../src/core/deterministicQuadEngine';
import { getPortByUnlocode, searchMaritimePortsDynamic, type MaritimePort } from '../src/data/portsRegistry';
import { metresOrUnknown, tightestLimit } from '../src/domain/ports/portLimits';
import { evaluatePortFit } from '../src/engines/classFleet/fit';
import { evaluateDiversion } from '../src/engines/operations/diversion';
import { I18nProvider } from '../src/i18n';
import { setActiveLocale } from '../src/i18n/activeLocale';
import { evaluateBathymetryUkcCrossSection } from '../src/map/BathymetryUKCLayer';
import { computeMaritimeSeaRoute, type ComputedSeaRoute } from '../src/routing/maritimeSeaRouter';
import { computeRouteSafetySnapshot } from '../src/routing/routeSafetySnapshot';
import { buildPreliminaryRouteSnapshot } from '../src/routing/seaRouteWorkerBridge';
import { TEST_HSC_VESSEL } from './fixtures/vesselTestFixtures';

/** The world directory gives a port's name and place only; its depth and length limit must read as unknown. */
describe('a port whose depth and length limit no source gives', () => {
  const known = getPortByUnlocode('GRSMI')!;
  let found: MaritimePort;
  let route: ComputedSeaRoute;
  const ship = { ...TEST_HSC_VESSEL, loaMeters: 52, draftMeters: 2.1, serviceSpeedKnots: 28 };

  beforeAll(async () => {
    setActiveLocale('tr');
    found = (await searchMaritimePortsDynamic('Volos')).find((p) => p.name.toLowerCase().includes('volos'))!;
    route = computeMaritimeSeaRoute(known, found, 20, { vesselLoaMeters: 60, vesselDraftMeters: 2 });
  });
  afterAll(() => setActiveLocale('en'));

  it('carries no figure of its own', () => {
    expect(found).toMatchObject({ maxDepthMeters: null, maxLoaMeters: null, customs24h: null, ecaZone: null, schengenGate: true });
    expect(GlobalPortSchema.safeParse(found).success).toBe(true);
    expect(metresOrUnknown(found.maxDepthMeters, 'm', 'tr')).toBe('bilinmiyor');
    expect(tightestLimit(known.maxDepthMeters, found.maxDepthMeters)).toBeNull();
  });

  it('gives a route with a distance but no depth, in the first sketch and in the final one', () => {
    for (const r of [route, buildPreliminaryRouteSnapshot(known, found, 20)]) {
      expect(r.totalDistanceNm).toBeGreaterThan(50);
      expect(r.minChannelDepthMeters).toBeNull();
      expect(r.bathymetryProfile).toEqual([]);
      expect(SeaRouteResultSchema.safeParse(r).success).toBe(true);
    }
  });

  it('is never called safe', async () => {
    const report = await proveMaritimeSafetyRules({
      route, vessel: ship, waveHeightMeters: 0.2, windSpeedKnots: 5, fuelPriceEurPerTon: 800,
      avgTicketFareEur: 40, expectedLoadFactorPct: 60, shockScenario: 'nominal',
    });
    expect(report).toMatchObject({ status: 'BLOCKED_MISSING_DATA', overallSafe: false, verdictBadgeTr: 'Liman Verisi Eksik' });
    expect(report.executiveSummaryTr).toContain(found.name);
    expect(report.executiveSummaryTr).not.toContain(known.name);
    expect(computeRouteSafetySnapshot({ route, selectedVessel: ship }).status).toBe('BLOCKED_MISSING_DATA');
    expect(evaluateBathymetryUkcCrossSection({ route, vesselDraftMeters: 2, speedKnots: 20 })).toMatchObject({
      overallStatus: 'unknown',
      minNetUkcMeters: null,
    });
  });

  it('is neither a fit nor a refuge', () => {
    expect(evaluatePortFit({ loaMeters: 60, draftMeters: 2, requiredUkcMeters: 1 }, found).verdict).toBe('unverified');
    const res = evaluateDiversion({
      crisis: 'strike', affectedUnlocode: null, position: { lat: found.lat, lon: found.lon },
      plannedDestination: known, vessel: { loaMeters: 60, draftMeters: 2, fuelBurnKgPerHourAtService: 500 },
      ukcMeters: 1, speedKnots: 20, stormSpeedFactor: 1, fuelPriceEurPerTon: 800, requireCustoms24h: true,
      requireSchengenGate: false, maxRangeNm: 500, remainingFuelTon: 10, fuelReservePct: 10, ports: [found],
    });
    expect(res.ranked).toEqual([]);
    expect(res.eliminated[0].reasonsTr).toEqual([
      'Liman derinliği bilinmiyor', 'Liman boy sınırı bilinmiyor', 'Gümrük saatleri bilinmiyor',
    ]);
  });

  it('shows "bilinmiyor" on the route panels', () => {
    render(
      <I18nProvider initialLocale="tr">
        <RouteResultPanel route={route} vesselSelected draftKnown onJumpToProgress={() => {}} />
        <BathymetryUkcProfileStrip
          route={route} voyageProgress={0.5} playing4d={false} vesselSelected draftKnown
          onChangeProgress={() => {}} onTogglePlay={() => {}}
        />
      </I18nProvider>
    );
    expect(screen.getByTestId('route-result-margin').textContent).toContain('bilinmiyor');
    expect(screen.getByTestId('route-result-warnings').textContent).toContain('bilinmiyor');
    expect(screen.getByTestId('voyage-4d-ukc-strip').textContent).toContain('bilinmiyor');
    expect(screen.queryByTestId('route-shoal-warning')).toBeNull();
  });
});
