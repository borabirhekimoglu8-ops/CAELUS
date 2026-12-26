import type { Passage } from 'searoute-ts';
import type { GlobalPort } from '../contracts';
import type { ComputedSeaRoute } from './maritimeSeaRouter';
import { getActiveLocale } from '../i18n/activeLocale';
import { NoSeaRouteError } from './noSeaRoute';

export interface SeaRouteComputeOptions {
  viaPoints?: [number, number][];
  vesselLoaMeters?: number;
  vesselDraftMeters?: number;
  windSpeedKnots?: number;
  windDirectionDeg?: number;
  /** searoute passages the route must avoid (route alternatives, prompt 27 A.7). */
  blockedPassages?: Passage[];
}

let seaRouteWorker: Worker | null = null;
/** Reading the coastline and the network comes on top of the first route, on a phone several seconds. */
const WORKER_TIMEOUT_MS = 30_000;
const pending = new Map<string, { resolve: (r: never) => void; reject: (e: unknown) => void }>();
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
        const { id, ok, result, error, noSeaRoute } = ev.data || {};
        const item = pending.get(id);
        if (!item) return;
        pending.delete(id);
        if (ok) item.resolve(result as never);
        else item.reject(noSeaRoute ? 'no-sea-route' : new Error(error || 'seaRoute worker error'));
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

/** Asks the worker; `here` does the same work on this thread when there is no worker or it fails. */
function ask<T>(message: Record<string, unknown>, here: () => Promise<T>, onNoSeaRoute?: () => Error): Promise<T> {
  const w = ensureSeaRouteWorker();
  if (!w) return here();
  return new Promise<T>((resolve, reject) => {
    const id = `sr-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const timer = window.setTimeout(() => {
      if (pending.delete(id)) here().then(resolve, reject);
    }, WORKER_TIMEOUT_MS);
    pending.set(id, {
      resolve: (result) => {
        window.clearTimeout(timer);
        resolve(result);
      },
      reject: (reason) => {
        window.clearTimeout(timer);
        if (reason === 'no-sea-route' && onNoSeaRoute) reject(onNoSeaRoute());
        else here().then(resolve, reject);
      },
    });
    w.postMessage({ id, ...message });
  });
}

/**
 * Computes the sea route off the main thread in a dedicated Web Worker, so that reading the network
 * and the coastline never blocks a React render.
 *
 * Rejects with NoSeaRouteError when there is no way over water between the ports.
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
  const route = await ask<ComputedSeaRoute>(
    { origin, destination, serviceSpeedKnots, options, locale: getActiveLocale() },
    async () => {
      const { computeMaritimeSeaRoute } = await import('./maritimeSeaRouter');
      return computeMaritimeSeaRoute(origin, destination, serviceSpeedKnots, options);
    },
    () => new NoSeaRouteError(origin.unlocode, destination.unlocode)
  );
  routeCache.set(key, route);
  return route;
}

/** Miles by sea between two positions and the line itself, or null when there is no way over water. */
export function seaDistanceNmAsync(
  from: [number, number],
  to: [number, number]
): Promise<{ distanceNm: number; coordinates: [number, number][] } | null> {
  return ask({ between: [from, to] }, async () => {
    const { seaDistanceNm } = await import('./maritimeSeaRouter');
    return seaDistanceNm(from, to);
  });
}
