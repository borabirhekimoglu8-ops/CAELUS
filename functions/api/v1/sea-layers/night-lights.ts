/**
 * Prompt 27 (Part A.4): same-origin tile proxy for NASA GIBS WMTS VIIRS Black Marble night city lights.
 *
 * Route: GET /api/v1/sea-layers/night-lights/:z/:y/:x
 * Upstream: https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png
 * Licence: U.S. Government / public domain (NASA Earth Science Open Data Policy), attribution required.
 *
 * Proxying same-origin keeps `public/_headers` CSP (`img-src 'self'`) and COEP (`require-corp`) intact.
 */
import { jsonResponse } from '../../_shared';

export const NASA_GIBS_BLACK_MARBLE_MAX_ZOOM = 8;
export const NASA_GIBS_BLACK_MARBLE_LAYER = 'VIIRS_Black_Marble';
export const NASA_GIBS_BLACK_MARBLE_DATE = '2016-01-01';
export const NASA_GIBS_BLACK_MARBLE_ATTRIBUTION =
  "Imagery provided by NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS).";

export interface TileCoords {
  readonly z: number;
  readonly y: number;
  readonly x: number;
}

export function validateTileCoords(zRaw: string, yRaw: string, xRaw: string): TileCoords | null {
  if (!/^\d+$/.test(zRaw) || !/^\d+$/.test(yRaw) || !/^\d+$/.test(xRaw)) return null;
  const z = Number(zRaw);
  const y = Number(yRaw);
  const x = Number(xRaw);
  if (
    !Number.isInteger(z) ||
    !Number.isInteger(y) ||
    !Number.isInteger(x) ||
    z < 0 ||
    z > NASA_GIBS_BLACK_MARBLE_MAX_ZOOM
  ) {
    return null;
  }
  const limit = 1 << z;
  if (x < 0 || x >= limit || y < 0 || y >= limit) return null;
  return { z, y, x };
}

export function buildNasaGibsBlackMarbleUrl(coords: TileCoords): string {
  return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${NASA_GIBS_BLACK_MARBLE_LAYER}/default/${NASA_GIBS_BLACK_MARBLE_DATE}/GoogleMapsCompatible_Level8/${coords.z}/${coords.y}/${coords.x}.png`;
}

function defaultCache(): Cache | null {
  try {
    const c = (globalThis as { caches?: { default?: Cache } }).caches;
    return c?.default ?? null;
  } catch {
    return null;
  }
}

export async function handleNightLightsTile(
  request: Request,
  zRaw: string,
  yRaw: string,
  xRaw: string,
  fetchFn: typeof fetch = fetch,
  waitUntil?: (promise: Promise<unknown>) => void
): Promise<Response> {
  const coords = validateTileCoords(zRaw, yRaw, xRaw);
  if (!coords) {
    return jsonResponse(
      {
        ok: false,
        error: 'INVALID_TILE_COORDS',
        maxZoom: NASA_GIBS_BLACK_MARBLE_MAX_ZOOM,
      },
      400
    );
  }

  const cache = defaultCache();
  const cacheKey = new Request(new URL(request.url).toString(), { method: 'GET' });
  if (cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) return hit;
    } catch {
      // ignore cache lookup failure
    }
  }

  const upstreamUrl = buildNasaGibsBlackMarbleUrl(coords);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const upstream = await fetchFn(upstreamUrl, {
      method: 'GET',
      headers: {
        Accept: 'image/png,image/*;q=0.8',
        'User-Agent': 'CAELUS-Maritime/1.0 (https://caelusmaritime.dev)',
      },
      signal: ctrl.signal,
    });
    if (!upstream.ok) {
      return jsonResponse(
        {
          ok: false,
          error: 'NIGHT_LIGHTS_UPSTREAM_UNAVAILABLE',
          upstreamStatus: upstream.status,
          attribution: NASA_GIBS_BLACK_MARBLE_ATTRIBUTION,
        },
        502
      );
    }

    const bytes = await upstream.arrayBuffer();
    const contentType = upstream.headers.get('Content-Type') ?? 'image/png';
    const response = new Response(bytes, {
      status: 200,
      headers: {
        'Content-Type': contentType.startsWith('image/') ? contentType : 'image/png',
        'Cache-Control': 'public, max-age=86400, s-maxage=86400',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'X-Tile-Attribution': NASA_GIBS_BLACK_MARBLE_ATTRIBUTION,
      },
    });

    if (cache) {
      const putPromise = cache.put(cacheKey, response.clone()).catch(() => {});
      if (waitUntil) waitUntil(putPromise);
      else await putPromise;
    }
    return response;
  } catch {
    return jsonResponse(
      {
        ok: false,
        error: 'NIGHT_LIGHTS_UPSTREAM_UNAVAILABLE',
        attribution: NASA_GIBS_BLACK_MARBLE_ATTRIBUTION,
      },
      502
    );
  } finally {
    clearTimeout(timer);
  }
}
