import type { BaseContext } from '../../platform/types';
import { seasonProfileForLatitudes, type SeasonProfile } from './seasonCurve';

/** Countries and season of the open route. Without a route both stay empty: no region is assumed. */
export function routeScope(ctx: Pick<BaseContext, 'originPort' | 'destinationPort'>): {
  countries: string[];
  seasonProfile: SeasonProfile;
} {
  const ports = [ctx.originPort, ctx.destinationPort].filter((p) => p !== null);
  return {
    countries: [...new Set(ports.map((p) => p.country))],
    seasonProfile: seasonProfileForLatitudes(ports.map((p) => p.lat)),
  };
}
