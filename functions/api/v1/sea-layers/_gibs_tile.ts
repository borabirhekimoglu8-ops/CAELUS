/**
 * Same-origin tile proxy for one NASA GIBS WMTS layer (keyless, `best`, EPSG:3857, Level 8).
 * Proxying keeps `public/_headers` CSP (`img-src 'self'`) and COEP (`require-corp`) intact.
 */
import { jsonResponse } from '../../_shared';

export const GIBS_MAX_ZOOM = 8;
export const GIBS_ATTRIBUTION =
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
  if (z > GIBS_MAX_ZOOM) return null;
  const limit = 1 << z;
  if (x >= limit || y >= limit) return null;
  return { z, y, x };
}

export interface GibsLayer {
  readonly url: (coords: TileCoords) => string;
  readonly mime: 'image/png' | 'image/jpeg';
  /** Error code of a 502. */
  readonly unavailable: string;
  readonly maxAgeS: number;
}

function defaultCache(): Cache | null {
  try {
    const c = (globalThis as { caches?: { default?: Cache } }).caches;
    return c?.default ?? null;
  } catch {
    return null;
  }
}

export async function proxyGibsTile(
  layer: GibsLayer,
  request: Request,
  zRaw: string,
  yRaw: string,
  xRaw: string,
  fetchFn: typeof fetch = fetch,
  waitUntil?: (promise: Promise<unknown>) => void
): Promise<Response> {
  const coords = validateTileCoords(zRaw, yRaw, xRaw);
  if (!coords) return jsonResponse({ ok: false, error: 'INVALID_TILE_COORDS', maxZoom: GIBS_MAX_ZOOM }, 400);

  const cache = defaultCache();
  // Keyed without the query, so that no caller can fill the cache with copies of one tile.
  const { origin, pathname } = new URL(request.url);
  const cacheKey = new Request(origin + pathname, { method: 'GET' });
  if (cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) return hit;
    } catch {
      // ignore cache lookup failure
    }
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const upstream = await fetchFn(layer.url(coords), {
      method: 'GET',
      headers: {
        Accept: `${layer.mime},image/*;q=0.8`,
        'User-Agent': 'CAELUS-Maritime/1.0 (https://caelusmaritime.dev)',
      },
      signal: ctrl.signal,
    });
    const contentType = upstream.headers.get('Content-Type') ?? layer.mime;
    // GIBS words some errors as XML with a 200; that is no tile.
    if (!upstream.ok || !contentType.startsWith('image/')) {
      return jsonResponse({ ok: false, error: layer.unavailable, upstreamStatus: upstream.status, attribution: GIBS_ATTRIBUTION }, 502);
    }

    const response = new Response(await upstream.arrayBuffer(), {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': `public, max-age=${layer.maxAgeS}, s-maxage=${layer.maxAgeS}`,
        'Cross-Origin-Resource-Policy': 'same-origin',
        'X-Tile-Attribution': GIBS_ATTRIBUTION,
      },
    });
    if (cache) {
      const putPromise = cache.put(cacheKey, response.clone()).catch(() => {});
      if (waitUntil) waitUntil(putPromise);
      else await putPromise;
    }
    return response;
  } catch {
    return jsonResponse({ ok: false, error: layer.unavailable, attribution: GIBS_ATTRIBUTION }, 502);
  } finally {
    clearTimeout(timer);
  }
}
