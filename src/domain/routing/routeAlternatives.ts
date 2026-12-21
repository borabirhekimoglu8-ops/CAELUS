/**
 * Prompt 27 (Part A.7): two or three real route alternatives from the existing sea router.
 *
 * The first route is the router's own shortest Marnet route. Each alternative is the same router
 * asked to avoid one passage the first route uses (Suez, Gibraltar, Bosphorus, ...). An alternative
 * is kept only when the router returns a Marnet path for it that does not cross land and that is
 * not the same route again. Nothing is drawn by hand.
 *
 * Time is distance divided by the speed the user set. Safety is not decided here: each route goes
 * through the existing Z3 rule check (`proveMaritimeSafetyRules`) and no route is called safe
 * without a SAT verdict from it.
 */
import type { Passage } from 'searoute-ts';
import type { ComputedSeaRoute } from '../../routing/maritimeSeaRouter';

/**
 * searoute passage ids that can be avoided, in the order they are tried (canals and the busiest
 * chokepoints first). `bering`, `northwest` and `northeast` are left out on purpose.
 */
export const AVOIDABLE_PASSAGES: readonly Passage[] = [
  'suez',
  'panama',
  'babelmandeb',
  'gibraltar',
  'bosporus',
  'ormuz',
  'malacca',
  'sunda',
  'dover',
  'kiel',
  'corinth',
  'magellan',
];

export const MAX_ROUTE_ALTERNATIVES = 3;

export interface RouteAlternative {
  /** `primary` for the router's own route, otherwise `avoid-<passage>`. */
  readonly id: string;
  readonly avoidedPassage: Passage | null;
  readonly route: ComputedSeaRoute;
  readonly distanceNm: number;
  /** Distance divided by the user's speed. Null when the speed is not a positive number. */
  readonly hoursAtUserSpeed: number | null;
  /** Extra distance compared with the primary route (0 for the primary). */
  readonly extraNmVsPrimary: number;
}

export type RouteComputeFn = (blockedPassages: Passage[]) => Promise<ComputedSeaRoute>;

function isAvoidable(p: string): p is Passage {
  return (AVOIDABLE_PASSAGES as readonly string[]).includes(p);
}

export function isUsableMarnetRoute(route: ComputedSeaRoute): boolean {
  return route.routingEngine === 'eurostat-marnet' && !route.crossesLand && Number.isFinite(route.totalDistanceNm) && route.totalDistanceNm > 0;
}

function samePath(a: ComputedSeaRoute, b: ComputedSeaRoute): boolean {
  const pa = [...(a.searoutePassages ?? [])].sort().join(',');
  const pb = [...(b.searoutePassages ?? [])].sort().join(',');
  const close = Math.abs(a.totalDistanceNm - b.totalDistanceNm) <= Math.max(1, a.totalDistanceNm * 0.005);
  return pa === pb && close;
}

function hoursFor(distanceNm: number, speedKnots: number | null | undefined): number | null {
  if (typeof speedKnots !== 'number' || !Number.isFinite(speedKnots) || speedKnots <= 0) return null;
  return Math.round((distanceNm / speedKnots) * 10) / 10;
}

/**
 * Builds up to three routes. The primary route is always first, even when it is not a Marnet
 * route (short coastal legs); alternatives exist only when the primary uses an avoidable passage.
 */
export async function buildRouteAlternatives(
  compute: RouteComputeFn,
  speedKnots: number | null | undefined
): Promise<RouteAlternative[]> {
  const primary = await compute([]);
  const out: RouteAlternative[] = [
    {
      id: 'primary',
      avoidedPassage: null,
      route: primary,
      distanceNm: primary.totalDistanceNm,
      hoursAtUserSpeed: hoursFor(primary.totalDistanceNm, speedKnots),
      extraNmVsPrimary: 0,
    },
  ];

  const used = new Set((primary.searoutePassages ?? []).filter(isAvoidable));
  const candidates = AVOIDABLE_PASSAGES.filter((p) => used.has(p));
  for (const passage of candidates) {
    if (out.length >= MAX_ROUTE_ALTERNATIVES) break;
    let alt: ComputedSeaRoute;
    try {
      alt = await compute([passage]);
    } catch {
      continue;
    }
    if (!isUsableMarnetRoute(alt)) continue;
    if ((alt.searoutePassages ?? []).includes(passage)) continue;
    if (out.some((o) => samePath(o.route, alt))) continue;
    out.push({
      id: `avoid-${passage}`,
      avoidedPassage: passage,
      route: alt,
      distanceNm: alt.totalDistanceNm,
      hoursAtUserSpeed: hoursFor(alt.totalDistanceNm, speedKnots),
      extraNmVsPrimary: Math.round((alt.totalDistanceNm - primary.totalDistanceNm) * 10) / 10,
    });
  }
  return out;
}
