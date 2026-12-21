import { computeMaritimeSeaRoute, type ComputedSeaRoute } from '../routing/maritimeSeaRouter';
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

self.onmessage = (ev: MessageEvent<SeaRouteWorkerRequest>) => {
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
    });
  }
};
