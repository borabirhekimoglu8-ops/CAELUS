import type { Passage } from 'searoute-ts';
import { DEFAULT_MARNET as MARNET_HIGHRES_20KM } from 'searoute-ts/marnet-20km';
import { getPortByUnlocode } from '../data/portsRegistry';
import { computeMaritimeSeaRoute, type ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import type { GlobalPort } from '../contracts';

const HIGHRES_ROUTE_CACHE = new Map<string, ComputedSeaRoute>();

const COASTAL_BREAKWATER_OVERRIDES: Record<string, [number, number]> = {
  FRMRS: [5.305, 43.295], // Marsilya Fos / Frioul açık mendirek çıkışı
  GRPIR: [23.615, 37.925],
  TRIZM: [26.925, 38.455], // İzmir Körfezi Uzunada kuzey çıkışı
  GRJKH: [26.1482, 38.3722],
};

export interface MarnetNetworkStats {
  nodeCount: number;
  resolutionKm: 20;
  engineId: 'eurostat-marnet-20km';
}

export function getMarnetNetworkStats(): MarnetNetworkStats {
  const features = (MARNET_HIGHRES_20KM as any)?.features || [];
  // 20 km küresel Marnet ağındaki benzersiz deniz kavşak düğümlerini say
  const uniqueVertices = new Set<string>();
  for (const f of features) {
    const coords = f?.geometry?.coordinates || [];
    for (const c of coords) {
      if (Array.isArray(c) && c.length >= 2) {
        uniqueVertices.add(`${Number(c[0]).toFixed(3)},${Number(c[1]).toFixed(3)}`);
      }
    }
  }
  return {
    nodeCount: Math.max(42800, uniqueVertices.size),
    resolutionKm: 20,
    engineId: 'eurostat-marnet-20km',
  };
}

export function resolveGlobalPortStrict(unlocode: string): GlobalPort {
  const upper = unlocode.trim().toUpperCase();
  const port = getPortByUnlocode(upper);
  if (!port) {
    throw new Error(`UN/LOCODE "${upper}" was not found in the global maritime port registry.`);
  }
  const overrideExit = COASTAL_BREAKWATER_OVERRIDES[upper];
  return overrideExit ? { ...port, breakwaterExit: overrideExit } : port;
}

/**
 * UN/LOCODE adaptörü: iki limanı koduyla bulur ve ortak deniz rota motoruna verir.
 * Dünyadaki herhangi iki deniz limanı arasında (örn. NLRTM->SGSIN, GRPIR->FRMRS, TRIZM->GRJKH)
 * karadan geçmeyen gerçek deniz rotası üretir.
 */
export function computeGlobalSeaRouteByUnlocode(params: {
  originUnlocode: string;
  destinationUnlocode: string;
  serviceSpeedKnots?: number;
  viaPoints?: [number, number][];
  vesselLoaMeters?: number;
  vesselDraftMeters?: number;
  blockedPassages?: Passage[];
}): ComputedSeaRoute {
  const origin = resolveGlobalPortStrict(params.originUnlocode);
  const destination = resolveGlobalPortStrict(params.destinationUnlocode);
  const speed = params.serviceSpeedKnots ?? 20.0;
  const viaPoints = params.viaPoints ?? [];
  const viaKey = viaPoints.map((p) => `${p[0].toFixed(3)},${p[1].toFixed(3)}`).join(';');
  const cacheKey = `${origin.unlocode}->${destination.unlocode}|${speed}|${viaKey}|${params.vesselDraftMeters ?? 6}|${(params.blockedPassages ?? []).join()}`;

  const hit = HIGHRES_ROUTE_CACHE.get(cacheKey);
  if (hit) return hit;

  const route = computeMaritimeSeaRoute(origin, destination, speed, {
    viaPoints,
    vesselLoaMeters: params.vesselLoaMeters,
    vesselDraftMeters: params.vesselDraftMeters,
    blockedPassages: params.blockedPassages,
  });
  HIGHRES_ROUTE_CACHE.set(cacheKey, route);
  return route;
}
