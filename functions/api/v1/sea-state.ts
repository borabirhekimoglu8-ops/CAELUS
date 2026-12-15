/**
 * `GET /api/v1/sea-state?lat=&lon=[&at=ISO]`
 *
 * Live sea state (waves, swell, wind, gusts, visibility, current, sea temperature) at a position from
 * Open-Meteo Marine + Forecast (no key), with the hourly forecast for 8 days. With `at`, also the
 * forecast hour nearest to that time, or null when the forecast does not reach it.
 * Values the model does not give are null; nothing is estimated.
 */
import { jsonResponse, type PagesContext } from '../_shared';
import { sampleAt } from '../../../src/domain/seaState/seaState';
import { fetchSeaStateSeries } from './_sea_state_edge';
import type { WeatherRouterOptions } from './_weather_router';

export async function onRequestGet(
  context: PagesContext,
  routerOverrides: WeatherRouterOptions = {}
): Promise<Response> {
  const q = new URL(context.request.url).searchParams;
  const lat = Number(q.get('lat'));
  const lon = Number(q.get('lon'));
  if (!q.get('lat') || !q.get('lon') || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return jsonResponse({ ok: false, error: 'INVALID_POSITION' }, 400);
  }
  const res = await fetchSeaStateSeries(lat, lon, {
    env: context.env,
    assetsFetch: context.env?.ASSETS?.fetch,
    ...routerOverrides,
  });
  if (!res) return jsonResponse({ ok: false, error: 'SEA_STATE_UPSTREAM_UNAVAILABLE', lat, lon }, 503);
  const at = q.get('at');
  const hours = Math.max(0, Math.min(192, Number(q.get('hours') ?? 192) || 0));
  return jsonResponse(
    {
      ok: true,
      lat,
      lon,
      current: res.series.current,
      at: at ? sampleAt(res.series, at) : undefined,
      hourly: res.series.hourly.slice(0, hours),
      sources: res.sources,
      provider: 'CAELUS Weather Service (Open-Meteo CC BY 4.0 / ECMWF / NOAA)',
      attribution: res.evidence.attribution,
      evidence: res.evidence,
      fetchedAtUtc: res.fetchedAtUtc,
    },
    200,
    { 'Cache-Control': 'public, max-age=600, s-maxage=600' }
  );
}
