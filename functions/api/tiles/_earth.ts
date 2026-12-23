/**
 * The coast close up: Overture Maps' own vector tiles (coastline, sea depth, piers, buildings of the
 * whole world), read by byte range from its public bucket. The archives are some 190 GB each, so
 * nothing is copied: the Worker passes single ranges on and keeps the ones it has seen at the edge.
 *
 *   GET /api/tiles/earth                            the newest release
 *   GET /api/tiles/earth/<release>/<theme>.pmtiles  one byte range of it
 *
 * Licence: ODbL (OpenStreetMap and others); a release stays up for 60 days, so its name is asked for.
 */
import { jsonResponse } from '../_shared';

const BUCKET = 'https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/';
export const EARTH_ATTRIBUTION = '© OpenStreetMap contributors, Overture Maps Foundation';
const FILE = /^\/api\/tiles\/earth\/(\d{4}-\d{2}-\d{2}\.\d+)\/(base|buildings)\.pmtiles$/;
/** No tile or directory of the archives comes near this. */
const MOST_BYTES = 8 * 1024 * 1024;
const RELEASE_S = 6 * 3600;
const RANGE_S = 30 * 86_400;

type Wait = (promise: Promise<unknown>) => void;
const edge = (): Cache | null => (globalThis as { caches?: { default?: Cache } }).caches?.default ?? null;

async function remembered(key: string, make: () => Promise<Response>, wait?: Wait): Promise<Response> {
  const cache = edge();
  const hit = await cache?.match(key).catch(() => undefined);
  if (hit) return hit;
  const made = await make();
  if (cache && made.ok) {
    const put = cache.put(key, made.clone()).catch(() => {});
    if (wait) wait(put);
    else await put;
  }
  return made;
}

const ask = (fetchFn: typeof fetch, path: string, headers: Record<string, string> = {}) =>
  fetchFn(BUCKET + path, { headers: { 'User-Agent': 'CAELUS-Maritime/1.0', ...headers }, signal: AbortSignal.timeout(12_000) });

const silent = () => jsonResponse({ ok: false, error: 'EARTH_TILES_UNAVAILABLE', attribution: EARTH_ATTRIBUTION }, 502);

async function newestRelease(fetchFn: typeof fetch): Promise<Response> {
  const reply = await ask(fetchFn, '?list-type=2&prefix=tiles/&delimiter=/');
  if (!reply.ok) return silent();
  const release = [...(await reply.text()).matchAll(/<Prefix>tiles\/(\d{4}-\d{2}-\d{2}\.\d+)\/<\/Prefix>/g)].map((m) => m[1]!).sort().pop();
  if (!release) return silent();
  const found = jsonResponse({ ok: true, release, attribution: EARTH_ATTRIBUTION });
  found.headers.set('Cache-Control', `public, max-age=${RELEASE_S}`);
  return found;
}

export async function handleEarthTiles(request: Request, fetchFn: typeof fetch = fetch, wait?: Wait): Promise<Response> {
  const { origin, pathname } = new URL(request.url);
  try {
    if (pathname === '/api/tiles/earth') return await remembered(origin + pathname, () => newestRelease(fetchFn), wait);

    const file = FILE.exec(pathname);
    if (!file) return jsonResponse({ ok: false, error: 'EARTH_TILES_UNKNOWN' }, 404);
    const range = /^bytes=(\d+)-(\d+)$/.exec(request.headers.get('Range') ?? '');
    const length = range ? Number(range[2]) - Number(range[1]) + 1 : 0;
    if (!range || length < 1 || length > MOST_BYTES) return jsonResponse({ ok: false, error: 'EARTH_TILES_NEED_A_RANGE' }, 416);

    // The edge keeps no partial answers, so a range is kept as a small file of its own.
    const kept = await remembered(`${origin}${pathname}?bytes=${range[1]}-${range[2]}`, async () => {
      const reply = await ask(fetchFn, `tiles/${file[1]}/${file[2]}.pmtiles`, { Range: `bytes=${range[1]}-${range[2]}` });
      if (reply.status !== 206) return silent();
      return new Response(reply.body, { headers: { 'Cache-Control': `public, max-age=${RANGE_S}`, 'X-Range': reply.headers.get('Content-Range') ?? '', 'X-Etag': reply.headers.get('ETag') ?? '' } });
    }, wait);
    if (!kept.ok) return kept;
    return new Response(kept.body, {
      status: 206,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Range': kept.headers.get('X-Range') ?? '',
        ETag: kept.headers.get('X-Etag') ?? '',
        'Accept-Ranges': 'bytes',
        'Cache-Control': `public, max-age=${RANGE_S}`,
        'Cross-Origin-Resource-Policy': 'same-origin',
        'X-Tile-Attribution': EARTH_ATTRIBUTION,
      },
    });
  } catch {
    return silent();
  }
}
