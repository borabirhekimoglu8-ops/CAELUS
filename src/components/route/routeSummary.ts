import type { ComputedSeaRoute } from '../../routing/maritimeSeaRouter';
import type { BathymetrySample } from '../../contracts';

export interface RouteSummary {
  distanceNm: number;
  directNm: number;
  estimatedHours: number;
  straits: string[];
  /** Lowest net water margin on the route, or null when no sample exists. */
  lowestMargin: { meters: number; distanceNm: number; progressRatio: number } | null;
  criticalZones: number;
  cautionZones: number;
}

/** Counts separate stretches of the route where the risk level is the given one (or worse, for caution). */
function countZones(samples: BathymetrySample[], match: (s: BathymetrySample) => boolean): number {
  let zones = 0;
  let inside = false;
  for (const s of samples) {
    const hit = match(s);
    if (hit && !inside) zones += 1;
    inside = hit;
  }
  return zones;
}

/**
 * Pure summary of a computed route, shared by the route screen's result panel and the assistant.
 * Depth figures come from the router's modelled seabed curve, not from a surveyed chart, so every
 * place that shows them labels them as an estimate.
 */
export function summarizeRoute(route: ComputedSeaRoute): RouteSummary {
  const samples = route.bathymetryProfile ?? [];
  let lowest: RouteSummary['lowestMargin'] = null;
  for (const s of samples) {
    if (!lowest || s.netUkcMeters < lowest.meters) {
      lowest = { meters: s.netUkcMeters, distanceNm: s.distanceNmFromOrigin, progressRatio: s.progressRatio };
    }
  }
  return {
    distanceNm: route.totalDistanceNm,
    directNm: route.haversineDistanceNm,
    estimatedHours: route.estimatedHours,
    straits: route.chokepointsTransited ?? [],
    lowestMargin: lowest,
    criticalZones: countZones(samples, (s) => s.shoalingRisk === 'critical'),
    cautionZones: countZones(samples, (s) => s.shoalingRisk === 'caution'),
  };
}
