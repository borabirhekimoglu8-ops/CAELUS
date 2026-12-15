import { jsonResponse, type PagesContext } from '../_shared';
import { fetchLivePortWeather, resolvePortCoordinate, sha256Hex } from './_live_maritime_edge';

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const url = new URL(context.request.url);
  const unlocode = (url.searchParams.get('unlocode') || '').trim().toUpperCase() || null;
  const coords = resolvePortCoordinate(
    url.searchParams.get('lat'),
    url.searchParams.get('lon'),
    unlocode
  );

  if (!coords) {
    return jsonResponse(
      {
        ok: false,
        error: 'INVALID_OR_MISSING_PORT_COORDINATES',
        message: 'Provide valid lat/lon or a 5-character UN/LOCODE.',
      },
      400
    );
  }

  const offlineFlag =
    url.searchParams.get('offline') === '1' ||
    url.searchParams.get('offline') === 'true' ||
    context.request.headers.get('x-caelus-offline') === '1';

  if (offlineFlag) {
    const cachedTs = '2026-12-01T00:00:00Z';
    const sha = await sha256Hex(`OFFLINE_WEATHER|${coords.lat}|${coords.lon}|${cachedTs}`);
    return jsonResponse({
      ok: true,
      unlocode,
      lat: coords.lat,
      lon: coords.lon,
      windSpeedKnots: null,
      windDirectionDeg: null,
      beaufortScale: null,
      waveHeightMeters: null,
      waveDirectionDeg: null,
      wavePeriodSec: null,
      seaTempCelsius: null,
      airTempCelsius: null,
      visibilityNm: null,
      oceanCurrentKnots: null,
      weatherCode: null,
      source_mode: `ÇEVRİMDIŞI ÖNBELLEK (Son Canlı: ${cachedTs})`,
      freshness: 'cached_offline',
      airgap_strict: true,
      source_url: 'CAELUS_OFFLINE_CACHE://weather',
      fetched_at: cachedTs,
      sha256: sha,
    });
  }

  const payload = await fetchLivePortWeather(coords.lat, coords.lon, unlocode, context.env);
  if (!payload) {
    return jsonResponse(
      {
        ok: false,
        unlocode,
        lat: coords.lat,
        lon: coords.lon,
        error: 'LIVE_WEATHER_UPSTREAM_UNAVAILABLE',
      },
      503
    );
  }

  return jsonResponse(payload, 200, {
    'Cache-Control': 'public, max-age=120, s-maxage=120',
  });
}
