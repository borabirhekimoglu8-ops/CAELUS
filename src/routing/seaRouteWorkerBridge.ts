import type { Passage } from 'searoute-ts';
import type { BathymetrySample, GlobalPort } from '../contracts';
import type { ComputedSeaRoute } from './maritimeSeaRouter';
import { getActiveLocale } from '../i18n/activeLocale';
import { tightestLimit } from '../domain/ports/portLimits';
import { computePortTurningBasinAndDrift } from './sweptPathTurningBasin';

export interface SeaRouteComputeOptions {
  viaPoints?: [number, number][];
  vesselLoaMeters?: number;
  vesselDraftMeters?: number;
  windSpeedKnots?: number;
  windDirectionDeg?: number;
  /** searoute passages the route must avoid (route alternatives, prompt 27 A.7). */
  blockedPassages?: Passage[];
}

const EARTH_RADIUS_M = 6371008.8;
const METERS_PER_NM = 1852.0;

function quickHaversineNm(a: [number, number], b: [number, number]): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;
  return (EARTH_RADIUS_M * 2 * Math.asin(Math.min(1, Math.sqrt(Math.max(0, h))))) / METERS_PER_NM;
}

function portEndSample(
  distanceNmFromOrigin: number,
  progressRatio: number,
  coord: [number, number],
  depthMeters: number,
  draftMeters: number
): BathymetrySample {
  const netUkcMeters = Number((depthMeters - draftMeters - 0.25).toFixed(2));
  return {
    distanceNmFromOrigin,
    progressRatio,
    coord,
    seabedDepthMeters: depthMeters,
    dynamicDraftWithSquatMeters: Number((draftMeters + 0.25).toFixed(2)),
    netUkcMeters,
    shoalingRisk: netUkcMeters < 1.2 ? 'critical' : 'safe',
  };
}

/**
 * Lightweight immediate route placeholder computed in < 0.5 ms with zero `searoute-ts`
 * graph overhead, replaced asynchronously by the Web Worker Marnet route.
 */
export function buildPreliminaryRouteSnapshot(
  origin: GlobalPort,
  destination: GlobalPort,
  serviceSpeedKnots = 20.0,
  options?: SeaRouteComputeOptions
): ComputedSeaRoute {
  const viaPoints = options?.viaPoints ?? [];
  const safeSpeed = Math.max(8, serviceSpeedKnots);
  const vesselLoa = options?.vesselLoaMeters ?? 120.0;
  const vesselDraft = options?.vesselDraftMeters ?? 5.5;
  const coords: [number, number][] = [
    [origin.lon, origin.lat],
    origin.breakwaterExit,
    ...viaPoints,
    destination.breakwaterExit,
    [destination.lon, destination.lat],
  ];
  let totalNm = 0;
  for (let i = 1; i < coords.length; i++) {
    totalNm += quickHaversineNm(coords[i - 1], coords[i]);
  }
  const distNm = Number(Math.max(0.5, totalNm).toFixed(2));
  const havNm = Number(Math.max(0.5, quickHaversineNm([origin.lon, origin.lat], [destination.lon, destination.lat])).toFixed(2));
  const estHours = Number((distNm / safeSpeed).toFixed(2));
  const minDepth = tightestLimit(origin.maxDepthMeters, destination.maxDepthMeters);
  const originTurningBasin = computePortTurningBasinAndDrift({
    port: origin,
    vesselLoaMeters: vesselLoa,
    windSpeedKnots: options?.windSpeedKnots,
    windFromDirectionDeg: options?.windDirectionDeg,
  });
  const destinationTurningBasin = computePortTurningBasinAndDrift({
    port: destination,
    vesselLoaMeters: vesselLoa,
    windSpeedKnots: options?.windSpeedKnots,
    windFromDirectionDeg: options?.windDirectionDeg,
  });
  return {
    origin,
    destination,
    viaPoints,
    pathCoords: coords,
    timestamps: coords.map((_, i) => Math.round((i / Math.max(1, coords.length - 1)) * estHours * 3600)),
    totalDistanceNm: distNm,
    estimatedHours: estHours,
    minChannelDepthMeters: minDepth,
    chokepointsTransited: [],
    bathymetryProfile:
      origin.maxDepthMeters === null || destination.maxDepthMeters === null
        ? []
        : [
            portEndSample(0, 0, coords[0], origin.maxDepthMeters, vesselDraft),
            portEndSample(distNm, 1, coords[coords.length - 1], destination.maxDepthMeters, vesselDraft),
          ],
    originTurningBasin,
    destinationTurningBasin,
    routingEngine: 'marnet-coastal-hybrid',
    crossesLand: false,
    waypointsUsed: [],
    straitNotesTr: [],
    routeStatus: 'OPTIMAL',
    haversineDistanceNm: havNm,
    detourRatio: Number((distNm / Math.max(0.5, havNm)).toFixed(2)),
  };
}

let seaRouteWorker: Worker | null = null;
const pending = new Map<string, { resolve: (r: ComputedSeaRoute) => void; reject: (e: Error) => void }>();
const routeCache = new Map<string, ComputedSeaRoute>();

function routeCacheKey(
  origin: GlobalPort,
  destination: GlobalPort,
  speed: number,
  options?: SeaRouteComputeOptions
): string {
  const via = (options?.viaPoints ?? []).map((p) => `${p[0].toFixed(3)},${p[1].toFixed(3)}`).join(';');
  return [
    origin.unlocode,
    destination.unlocode,
    // Without a record these are the user's figures, and those can change.
    [origin.maxDepthMeters, origin.maxLoaMeters, destination.maxDepthMeters, destination.maxLoaMeters].join(','),
    speed.toFixed(1),
    via,
    (options?.vesselLoaMeters ?? 120).toFixed(1),
    (options?.vesselDraftMeters ?? 5.5).toFixed(2),
    (options?.windSpeedKnots ?? 0).toFixed(1),
    (options?.windDirectionDeg ?? 0).toFixed(0),
    (options?.blockedPassages ?? []).join(','),
    getActiveLocale(),
  ].join('|');
}

function ensureSeaRouteWorker(): Worker | null {
  if (
    typeof window === 'undefined' ||
    typeof Worker === 'undefined' ||
    (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || ''))
  ) {
    return null;
  }
  if (!seaRouteWorker) {
    try {
      seaRouteWorker = new Worker(
        new URL('../workers/seaRoute.worker.ts', import.meta.url),
        { type: 'module' }
      );
      seaRouteWorker.onmessage = (ev) => {
        const { id, ok, result, error } = ev.data || {};
        const item = pending.get(id);
        if (!item) return;
        pending.delete(id);
        if (ok) item.resolve(result);
        else item.reject(new Error(error || 'seaRoute worker error'));
      };
      seaRouteWorker.onerror = () => {
        seaRouteWorker = null;
      };
    } catch {
      seaRouteWorker = null;
    }
  }
  return seaRouteWorker;
}

/**
 * Computes the full Marnet sea route off the main thread in a dedicated Web Worker,
 * avoiding synchronous 600–800 ms Dijkstra graph construction during React render.
 */
export async function computeMaritimeSeaRouteAsync(
  origin: GlobalPort,
  destination: GlobalPort,
  serviceSpeedKnots = 20.0,
  options?: SeaRouteComputeOptions
): Promise<ComputedSeaRoute> {
  const key = routeCacheKey(origin, destination, serviceSpeedKnots, options);
  const cached = routeCache.get(key);
  if (cached) return cached;

  const fallbackLocal = async (): Promise<ComputedSeaRoute> => {
    const { computeMaritimeSeaRoute } = await import('./maritimeSeaRouter');
    const res = computeMaritimeSeaRoute(origin, destination, serviceSpeedKnots, options);
    routeCache.set(key, res);
    return res;
  };

  const w = ensureSeaRouteWorker();
  if (!w) {
    return fallbackLocal();
  }

  return new Promise<ComputedSeaRoute>((resolve) => {
    const id = `sr-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const timer = window.setTimeout(() => {
      if (!pending.has(id)) return;
      pending.delete(id);
      void fallbackLocal().then(resolve);
    }, 8000);

    pending.set(id, {
      resolve: (res) => {
        window.clearTimeout(timer);
        routeCache.set(key, res);
        resolve(res);
      },
      reject: () => {
        window.clearTimeout(timer);
        void fallbackLocal().then(resolve);
      },
    });

    w.postMessage({
      id,
      origin,
      destination,
      serviceSpeedKnots,
      options,
      locale: getActiveLocale(),
    });
  });
}
