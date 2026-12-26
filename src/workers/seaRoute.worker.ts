import { computeMaritimeSeaRoute, seaDistanceNm, type ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import { parseCoastPack, provideCoastPack } from '../domain/coast/coastline';
import { isNoSeaRoute } from '../routing/noSeaRoute';
import { setActiveLocale, type ActiveLocaleCode } from '../i18n/activeLocale';
import type { Passage } from 'searoute-ts';
import type { GlobalPort } from '../contracts';

interface SeaRouteWorkerRequest {
  id: string;
  origin: GlobalPort;
  destination: GlobalPort;
  serviceSpeedKnots: number;
  options?: {
    viaPoints?: [number, number][];
    vesselLoaMeters?: number;
    vesselDraftMeters?: number;
    windSpeedKnots?: number;
    windDirectionDeg?: number;
    blockedPassages?: Passage[];
  };
  locale?: ActiveLocaleCode;
}

/** Only the miles between two positions, for an arrival estimate. */
interface SeaDistanceWorkerRequest {
  id: string;
  between: [[number, number], [number, number]];
}

/** The world coastline, sent once before the first question. */
interface CoastlineMessage {
  coast: ArrayBuffer;
}

self.onmessage = (ev: MessageEvent<SeaRouteWorkerRequest | SeaDistanceWorkerRequest | CoastlineMessage>) => {
  if ('coast' in ev.data) {
    const { coast } = ev.data;
    provideCoastPack(() => parseCoastPack(coast));
    return;
  }
  if ('between' in ev.data) {
    const { id, between } = ev.data;
    try {
      (self as unknown as Worker).postMessage({ id, ok: true, result: seaDistanceNm(between[0], between[1]) });
    } catch (err) {
      (self as unknown as Worker).postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }
  const { id, origin, destination, serviceSpeedKnots, options, locale } = ev.data || {};
  if (!id || !origin || !destination) return;
  try {
    if (locale) setActiveLocale(locale);
    const route: ComputedSeaRoute = computeMaritimeSeaRoute(
      origin,
      destination,
      serviceSpeedKnots,
      options
    );
    (self as unknown as Worker).postMessage({ id, ok: true, result: route });
  } catch (err) {
    (self as unknown as Worker).postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      noSeaRoute: isNoSeaRoute(err),
    });
  }
};
