import { describe, expect, it } from 'vitest';
import type { Passage } from 'searoute-ts';
import { getPortByUnlocode } from '../../src/data/portsRegistry';
import { computeMaritimeSeaRoute, segmentCrossesAnyLand, type ComputedSeaRoute } from '../../src/routing/maritimeSeaRouter';
import { buildRouteAlternatives, MAX_ROUTE_ALTERNATIVES } from '../../src/domain/routing/routeAlternatives';

function realRouter(from: string, to: string, speed: number) {
  const origin = getPortByUnlocode(from)!;
  const dest = getPortByUnlocode(to)!;
  return async (blocked: Passage[]) => computeMaritimeSeaRoute(origin, dest, speed, blocked.length ? { blockedPassages: blocked } : undefined);
}

describe('Prompt 27 A.7: route alternatives from the real sea router', () => {
  it('Rotterdam to Singapore: the primary goes through Suez, an alternative avoids it and is longer', async () => {
    const alts = await buildRouteAlternatives(realRouter('NLRTM', 'SGSIN', 15), 15);
    expect(alts.length).toBeGreaterThanOrEqual(2);
    expect(alts.length).toBeLessThanOrEqual(MAX_ROUTE_ALTERNATIVES);
    expect(alts[0].id).toBe('primary');
    expect(alts[0].route.searoutePassages).toContain('suez');
    const noSuez = alts.find((a) => a.avoidedPassage === 'suez');
    expect(noSuez).toBeDefined();
    expect(noSuez!.route.searoutePassages).not.toContain('suez');
    expect(noSuez!.extraNmVsPrimary).toBeGreaterThan(2000);
    expect(noSuez!.hoursAtUserSpeed).toBeCloseTo(Math.round((noSuez!.distanceNm / 15) * 10) / 10, 5);
    for (const a of alts.slice(1)) {
      expect(a.route.routingEngine).toBe('eurostat-marnet');
      expect(a.route.crossesLand).toBe(false);
    }
  }, 60_000);

  it('gives no time when the speed is not set', async () => {
    const alts = await buildRouteAlternatives(realRouter('NLRTM', 'SGSIN', 15), null);
    expect(alts.every((a) => a.hoursAtUserSpeed === null)).toBe(true);
  }, 60_000);

  it('drops alternatives that are not real Marnet routes, cross land or repeat a route', async () => {
    const base = { totalDistanceNm: 1000, routingEngine: 'eurostat-marnet', crossesLand: false, searoutePassages: ['suez', 'gibraltar', 'dover'] } as unknown as ComputedSeaRoute;
    const calls: string[] = [];
    const compute = async (blocked: Passage[]) => {
      calls.push(blocked.join(','));
      if (blocked.length === 0) return base;
      if (blocked[0] === 'suez') return { ...base, routingEngine: 'marnet-coastal-hybrid', searoutePassages: [] } as ComputedSeaRoute;
      if (blocked[0] === 'gibraltar') return { ...base, crossesLand: true, searoutePassages: ['suez'] } as unknown as ComputedSeaRoute;
      return { ...base } as ComputedSeaRoute;
    };
    const alts = await buildRouteAlternatives(compute, 12);
    expect(calls).toEqual(['', 'suez', 'gibraltar', 'dover']);
    expect(alts.map((a) => a.id)).toEqual(['primary']);
  });

  it('a short coastal route with no passage has no alternatives', async () => {
    const alts = await buildRouteAlternatives(realRouter('TRSEF', 'GRSMI', 28), 28);
    expect(alts).toHaveLength(1);
    expect(segmentCrossesAnyLand).toBeTypeOf('function');
  }, 60_000);
});
