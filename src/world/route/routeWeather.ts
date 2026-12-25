/**
 * Live route & engine weather resolution (PR #353 follow-up).
 *
 * Replaces `computeDeterministicWeatherFallback` (sine-of-position synthetic weather) with:
 *   1) Explicit user-named assumptions (`windOverrideKnots`, `waveOverrideMeters`, `meltem_surge`),
 *   2) Live point forecast (`/api/v1/sea-state`) or lazy-loaded global wave/wind grids (`/api/v1/sea-layers/{waves,wind}`),
 *   3) Honest `null` ("Hava verisi yok" / "No weather data") when neither observation nor assumption exists.
 */
import { useEffect, useMemo, useState } from 'react';
import type { QuadCoreEvaluationBundle, QuadCoreEvaluationInput } from '../../core/deterministicQuadEngine';
import type { MaritimePort } from '../../data/portsRegistry';
import { fetchSeaState } from '../../data/voyageClient';
import type { CaelusLocale } from '../../i18n';

export type WeatherOriginKind = 'live' | 'assumed' | 'unknown';

export interface RouteWeatherReading {
  readonly kind: WeatherOriginKind;
  readonly windSpeedKnots: number | null;
  readonly windDirectionDeg: number | null;
  readonly waveHeightMeters: number | null;
  /** Alert threshold input (`null` unless live or user-assumed). */
  readonly watchlistWaveMeters: number | null;
  readonly sourceLabel: string | null;
  readonly statusText: string;
}

const NO_WEATHER_TEXT: Record<CaelusLocale, string> = {
  tr: 'Hava verisi yok',
  en: 'No weather data',
  el: 'Χωρίς δεδομένα καιρού',
  fr: 'Pas de données météo',
};

const CALM_ASSUMED_WAVE_TEXT: Record<CaelusLocale, string> = {
  tr: 'Hava verisi yok (sakin su varsayımı)',
  en: 'No weather data (calm-water assumption)',
  el: 'Χωρίς δεδομένα καιρού (παραδοχή ήρεμης θάλασσας)',
  fr: 'Pas de données météo (hypothèse mer calme)',
};

const NAMED_ASSUMPTION_TEXT: Record<
  CaelusLocale,
  {
    meltem: string;
    user: (windKn: number | null, waveM: number | null) => string;
    live: (windKn: number | null, waveM: number | null) => string;
    assumedWave: (waveM: number) => string;
  }
> = {
  tr: {
    meltem: 'Varsayım: Sert Meltem (24 kn rüzgâr, 1,95 m dalga)',
    user: (w, h) =>
      `Kullanıcı varsayımı: ${[w !== null ? `${w.toFixed(1)} kn rüzgâr` : null, h !== null ? `${h.toFixed(2)} m dalga` : null].filter(Boolean).join(', ')}`,
    live: (w, h) =>
      `Canlı tahmin: ${[w !== null ? `${w.toFixed(1)} kn rüzgâr` : null, h !== null ? `${h.toFixed(2)} m dalga` : null].filter(Boolean).join(', ')}`,
    assumedWave: (h) => `Varsayım: ${h.toFixed(2)} m dalga`,
  },
  en: {
    meltem: 'Assumed: Strong Meltemi (24 kn wind, 1.95 m wave)',
    user: (w, h) =>
      `User assumption: ${[w !== null ? `${w.toFixed(1)} kn wind` : null, h !== null ? `${h.toFixed(2)} m wave` : null].filter(Boolean).join(', ')}`,
    live: (w, h) =>
      `Live forecast: ${[w !== null ? `${w.toFixed(1)} kn wind` : null, h !== null ? `${h.toFixed(2)} m wave` : null].filter(Boolean).join(', ')}`,
    assumedWave: (h) => `Assumed: ${h.toFixed(2)} m wave`,
  },
  el: {
    meltem: 'Παραδοχή: Ισχυρό Μελτέμι (24 kn άνεμος, 1,95 m κύμα)',
    user: (w, h) =>
      `Παραδοχή χρήστη: ${[w !== null ? `${w.toFixed(1)} kn άνεμος` : null, h !== null ? `${h.toFixed(2)} m κύμα` : null].filter(Boolean).join(', ')}`,
    live: (w, h) =>
      `Ζωντανή πρόγνωση: ${[w !== null ? `${w.toFixed(1)} kn άνεμος` : null, h !== null ? `${h.toFixed(2)} m κύμα` : null].filter(Boolean).join(', ')}`,
    assumedWave: (h) => `Παραδοχή: ${h.toFixed(2)} m κύμα`,
  },
  fr: {
    meltem: 'Hypothèse : Fort Meltem (vent 24 nd, houle 1,95 m)',
    user: (w, h) =>
      `Hypothèse utilisateur : ${[w !== null ? `vent ${w.toFixed(1)} nd` : null, h !== null ? `houle ${h.toFixed(2)} m` : null].filter(Boolean).join(', ')}`,
    live: (w, h) =>
      `Prévision directe : ${[w !== null ? `vent ${w.toFixed(1)} nd` : null, h !== null ? `houle ${h.toFixed(2)} m` : null].filter(Boolean).join(', ')}`,
    assumedWave: (h) => `Hypothèse : houle ${h.toFixed(2)} m`,
  },
};

function noWeatherLabel(locale: CaelusLocale): string {
  return NO_WEATHER_TEXT[locale] ?? NO_WEATHER_TEXT.en;
}

interface LiveObservation {
  readonly windKn: number | null;
  readonly windFromDeg: number | null;
  readonly waveM: number | null;
  readonly source: string | null;
}

const positiveFinite = (v: number | null | undefined): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Number(v.toFixed(2)) : null;

const nonNegativeFinite = (v: number | null | undefined): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Number(v.toFixed(1)) : null;

const validDeg = (v: number | null | undefined): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(((v % 360) + 360) % 360) : null;

export function resolveRouteWeatherReading(params: {
  readonly live: LiveObservation | null;
  readonly windOverrideKnots: number | null;
  readonly waveOverrideMeters?: number | null;
  readonly shockScenario: QuadCoreEvaluationInput['shockScenario'];
  readonly locale: CaelusLocale;
}): RouteWeatherReading {
  const { live, windOverrideKnots, waveOverrideMeters = null, shockScenario, locale } = params;
  const copy = NAMED_ASSUMPTION_TEXT[locale] ?? NAMED_ASSUMPTION_TEXT.en;
  const emptyLabel = noWeatherLabel(locale);

  const hasUserWind = nonNegativeFinite(windOverrideKnots);
  const hasUserWave = positiveFinite(waveOverrideMeters);
  const isMeltem = shockScenario === 'meltem_surge';

  if (hasUserWind !== null || hasUserWave !== null) {
    const windKn = hasUserWind ?? (isMeltem ? 24 : live?.windKn ?? null);
    const waveM = hasUserWave ?? (isMeltem ? 1.95 : live?.waveM ?? null);
    const windDir = live?.windFromDeg ?? (isMeltem ? 25 : hasUserWind !== null ? 0 : null);
    const label = copy.user(hasUserWind, hasUserWave);
    return {
      kind: 'assumed',
      windSpeedKnots: windKn,
      windDirectionDeg: windDir,
      waveHeightMeters: waveM,
      watchlistWaveMeters: hasUserWave ?? (isMeltem ? 2.2 : live?.waveM ?? null),
      sourceLabel: label,
      statusText: label,
    };
  }

  if (isMeltem) {
    return {
      kind: 'assumed',
      windSpeedKnots: 24,
      windDirectionDeg: live?.windFromDeg ?? 25,
      waveHeightMeters: 1.95,
      watchlistWaveMeters: 2.2,
      sourceLabel: copy.meltem,
      statusText: copy.meltem,
    };
  }

  const liveWind = nonNegativeFinite(live?.windKn);
  const liveWave = positiveFinite(live?.waveM);
  const liveDir = validDeg(live?.windFromDeg);
  if (liveWind !== null || liveWave !== null) {
    const src = live?.source?.trim() || 'Open-Meteo / NOAA GFS';
    return {
      kind: 'live',
      windSpeedKnots: liveWind,
      windDirectionDeg: liveDir,
      waveHeightMeters: liveWave,
      watchlistWaveMeters: liveWave,
      sourceLabel: src,
      statusText: copy.live(liveWind, liveWave),
    };
  }

  return {
    kind: 'unknown',
    windSpeedKnots: null,
    windDirectionDeg: null,
    waveHeightMeters: null,
    watchlistWaveMeters: null,
    sourceLabel: null,
    statusText: emptyLabel,
  };
}

/**
 * Rewrites `solas_wave_envelope` on `QuadCoreEvaluationBundle` when wave height was not measured,
 * so the UI never displays `"Anlık dalga 0.00 m"` / `"Current wave 0.00 m"` for unknown weather.
 */
export function applyHonestWaveClause(
  bundle: QuadCoreEvaluationBundle | null,
  weather: RouteWeatherReading,
  locale: CaelusLocale
): QuadCoreEvaluationBundle | null {
  if (!bundle) return null;
  if (weather.kind === 'live' && weather.waveHeightMeters !== null) return bundle;
  const copy = NAMED_ASSUMPTION_TEXT[locale] ?? NAMED_ASSUMPTION_TEXT.en;
  const text =
    weather.waveHeightMeters !== null
      ? copy.assumedWave(weather.waveHeightMeters)
      : (CALM_ASSUMED_WAVE_TEXT[locale] ?? CALM_ASSUMED_WAVE_TEXT.en);
  const clauses = bundle.safety.clauses.map((cl) =>
    cl.id === 'solas_wave_envelope' ? { ...cl, measuredTextTr: text } : cl
  );
  return {
    ...bundle,
    safety: {
      ...bundle.safety,
      clauses,
    },
  };
}

export function useRouteWeather(params: {
  readonly origin: MaritimePort | null;
  readonly destination: MaritimePort | null;
  readonly offlineMode: boolean;
  readonly windOverrideKnots: number | null;
  readonly waveOverrideMeters?: number | null;
  readonly shockScenario: QuadCoreEvaluationInput['shockScenario'];
  readonly locale: CaelusLocale;
}): RouteWeatherReading {
  const { origin, destination, offlineMode, windOverrideKnots, waveOverrideMeters = null, shockScenario, locale } = params;
  const targetLat = origin && destination ? Number(((origin.lat + destination.lat) / 2).toFixed(3)) : (origin?.lat ?? destination?.lat ?? null);
  const targetLon = origin && destination ? Number(((origin.lon + destination.lon) / 2).toFixed(3)) : (origin?.lon ?? destination?.lon ?? null);

  const [live, setLive] = useState<LiveObservation | null>(null);

  useEffect(() => {
    if (offlineMode || targetLat === null || targetLon === null) {
      setLive(null);
      return;
    }
    const ctrl = new AbortController();
    const nowMs = Date.now();

    void (async () => {
      const seaRes = await fetchSeaState(targetLat, targetLon, ctrl.signal);
      if (ctrl.signal.aborted) return;
      const cur = seaRes?.current ?? null;
      const seaWind = nonNegativeFinite(cur?.windKn);
      const seaDir = validDeg(cur?.windFromDeg);
      const seaWave = positiveFinite(cur?.waveHeightM);
      if (seaWind !== null || seaWave !== null) {
        setLive({
          windKn: seaWind,
          windFromDeg: seaDir,
          waveM: seaWave,
          source: seaRes?.evidence?.attribution || seaRes?.attribution || seaRes?.sources?.[0] || 'Open-Meteo Marine',
        });
        return;
      }

      const { fetchGridPointObservation } = await import('./routeForecastProfile');
      if (ctrl.signal.aborted) return;
      const gridObs = await fetchGridPointObservation(targetLat, targetLon, nowMs, ctrl.signal);
      if (ctrl.signal.aborted) return;
      setLive(gridObs);
    })();

    return () => ctrl.abort();
  }, [targetLat, targetLon, offlineMode]);

  return useMemo(
    () =>
      resolveRouteWeatherReading({
        live,
        windOverrideKnots,
        waveOverrideMeters,
        shockScenario,
        locale,
      }),
    [live, windOverrideKnots, waveOverrideMeters, shockScenario, locale]
  );
}
