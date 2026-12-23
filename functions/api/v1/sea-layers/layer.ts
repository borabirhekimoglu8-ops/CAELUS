/**
 * `GET /api/v1/sea-layers/:layer` (prompt 13, Track D), behind the `sea_layers` flag.
 *
 * Layers: waves, wind, cyclones, wrecks (needs `bbox`), sentinel2 (needs `bbox`), stations.
 * Every answer is a SeaLayerEnvelope with source, licence, credit line, observed time, expected
 * cadence and a stale flag. When a feed fails the answer is still 200 with
 * `status: "bilinmiyor"` and `data: null`, so the map shows "bilinmiyor" instead of guessing.
 *
 * waves/wind/cyclones come from the GitHub Release `sea-layers-latest` built every 3 h by
 * .github/workflows/sea-layers-build.yml (GDACS takes minutes to answer; the grid needs the
 * Open-Meteo container). The large grid files are streamed through without parsing.
 */
import { jsonResponse, type PagesContext } from '../../_shared';
import { loadRuntimeFeatureFlags } from '../flags';
import * as coverage from '../network/coverage';
import {
  okEnvelope,
  parseBbox,
  SEA_LAYER_IDS,
  unknownEnvelope,
  type SeaLayerEnvelope,
  type SeaLayerId,
} from '../../../../src/domain/seaLayers/layerMeta';
import { isSeaGridMeta } from '../../../../src/domain/seaLayers/grid';
import { packObservedUtc, type CyclonePack } from '../../../../src/domain/seaLayers/cyclones';
import { parseWrecksGeoJson, wrecksWfsUrl } from '../../../../src/domain/seaLayers/wrecks';
import { earthSearchUrl, isSentinelPreviewUrl, parseEarthSearchLatest, SENTINEL2_MAX_SPAN_DEG } from '../../../../src/domain/seaLayers/sentinel2';
import { stationsFromCoverage } from '../../../../src/domain/seaLayers/stations';
import { withReleaseMirror } from '../_release_mirror';

export const SEA_LAYERS_RELEASE = 'https://github.com/borabirhekimoglu8-ops/CAELUS/releases/download/sea-layers-latest';
export const WRECKS_MAX_SPAN_DEG = 6;
const UA = 'CAELUS-Maritime sea-layers (+https://github.com/borabirhekimoglu8-ops/CAELUS)';
const FEED_TIMEOUT_MS = 8000;

export interface SeaLayerDeps {
  readonly fetchFn?: typeof fetch;
  readonly nowMs?: number;
  /** Coverage handler, injectable for tests. */
  readonly coverageFn?: (context: PagesContext) => Promise<Response>;
}

function isLayer(v: string): v is SeaLayerId {
  return (SEA_LAYER_IDS as readonly string[]).includes(v);
}

async function fetchWithTimeout(fetchFn: typeof fetch, url: string, init: RequestInit, timeoutMs = FEED_TIMEOUT_MS): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetchFn(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

const CACHE_HEADERS = { 'Cache-Control': 'public, max-age=300' };

function answer<T>(env: SeaLayerEnvelope<T>): Response {
  return jsonResponse(env, 200, env.status === 'ok' ? CACHE_HEADERS : { 'Cache-Control': 'no-store' });
}

/** Streams `{...envelope without data, "data": <body>}` without parsing the body. */
function passThrough(env: SeaLayerEnvelope<unknown>, body: ReadableStream<Uint8Array>): Response {
  const { data: _omit, ...head } = env;
  const prefix = new TextEncoder().encode(`${JSON.stringify(head).slice(0, -1)},"data":`);
  const suffix = new TextEncoder().encode('}');
  const reader = body.getReader();
  let started = false;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (!started) {
        started = true;
        controller.enqueue(prefix);
        return;
      }
      const { done, value } = await reader.read();
      if (done) {
        controller.enqueue(suffix);
        controller.close();
        return;
      }
      controller.enqueue(value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CACHE_HEADERS },
  });
}

async function gridLayer(layer: 'waves' | 'wind', fetchFn: typeof fetch, nowMs: number): Promise<Response> {
  const cf = { cf: { cacheTtl: 600, cacheEverything: true } } as RequestInit;
  let meta: unknown;
  try {
    const r = await fetchWithTimeout(fetchFn, `${SEA_LAYERS_RELEASE}/sea_layers_grid_meta.json`, cf);
    if (!r.ok) {
      return answer(unknownEnvelope(layer, r.status === 404 ? 'Izgara henüz hiç üretilmedi.' : `Izgara kaynağı ${r.status} döndü.`, nowMs));
    }
    meta = await r.json();
  } catch {
    return answer(unknownEnvelope(layer, 'Izgara kaynağına ulaşılamadı.', nowMs));
  }
  if (!isSeaGridMeta(meta)) return answer(unknownEnvelope(layer, 'Izgara özeti okunamadı.', nowMs));
  const cells = layer === 'waves' ? meta.wave_cells : meta.wind_cells;
  if (!cells.some((c) => c > 0)) return answer(unknownEnvelope(layer, 'Izgarada değer yok.', nowMs));
  try {
    const r = await fetchWithTimeout(fetchFn, `${SEA_LAYERS_RELEASE}/sea_layers_${layer}.json`, cf);
    if (!r.ok || !r.body) return answer(unknownEnvelope(layer, `Izgara dosyası ${r.status} döndü.`, nowMs));
    return passThrough(okEnvelope(layer, null, meta.generated_utc, nowMs), r.body);
  } catch {
    return answer(unknownEnvelope(layer, 'Izgara dosyasına ulaşılamadı.', nowMs));
  }
}

async function cyclonesLayer(fetchFn: typeof fetch, nowMs: number): Promise<Response> {
  try {
    const r = await fetchWithTimeout(fetchFn, `${SEA_LAYERS_RELEASE}/sea_layers_cyclones.json`, {
      cf: { cacheTtl: 600, cacheEverything: true },
    } as RequestInit);
    if (!r.ok) {
      return answer(unknownEnvelope('cyclones', r.status === 404 ? 'Fırtına paketi henüz hiç üretilmedi.' : `Fırtına paketi ${r.status} döndü.`, nowMs));
    }
    const pack = (await r.json()) as CyclonePack;
    if (pack?.version !== 1 || !Array.isArray(pack.cyclones) || typeof pack.generated_utc !== 'string') {
      return answer(unknownEnvelope('cyclones', 'Fırtına paketi okunamadı.', nowMs));
    }
    return answer(okEnvelope('cyclones', pack, packObservedUtc(pack), nowMs));
  } catch {
    return answer(unknownEnvelope('cyclones', 'Fırtına paketine ulaşılamadı.', nowMs));
  }
}

/**
 * The world stage (`world_stage`) reads the model grids and the storm pack while the old map's
 * layers stay off. All three are public model data from the release above.
 */
function isWorldGridRequest(requestUrl: string, layer: string): boolean {
  return (layer === 'waves' || layer === 'wind' || layer === 'cyclones') && new URL(requestUrl).searchParams.get('view') === 'world';
}

export async function onRequestGet(context: PagesContext, layerRaw: string, deps: SeaLayerDeps = {}): Promise<Response> {
  const { flags } = await loadRuntimeFeatureFlags(context);
  if (!flags.sea_layers && !isWorldGridRequest(context.request.url, layerRaw)) {
    return jsonResponse({ ok: false, error: 'FEATURE_OFF', flag: 'sea_layers' }, 404);
  }
  if (!isLayer(layerRaw)) {
    return jsonResponse({ ok: false, error: 'UNKNOWN_LAYER', layers: SEA_LAYER_IDS }, 400);
  }
  const layer = layerRaw;
  const fetchFn = deps.fetchFn ?? fetch;
  const nowMs = deps.nowMs ?? Date.now();
  const url = new URL(context.request.url);

  // Release packs are read from the KV mirror first (see _release_mirror.ts).
  const packFetch = withReleaseMirror(context.env, fetchFn);
  if (layer === 'waves' || layer === 'wind') return gridLayer(layer, packFetch, nowMs);
  if (layer === 'cyclones') return cyclonesLayer(packFetch, nowMs);

  if (layer === 'wrecks') {
    const bbox = parseBbox(url.searchParams.get('bbox'), WRECKS_MAX_SPAN_DEG);
    if (!bbox) {
      return jsonResponse({ ok: false, error: 'BBOX_REQUIRED', format: 'south,west,north,east', max_span_deg: WRECKS_MAX_SPAN_DEG }, 400);
    }
    try {
      const r = await fetchWithTimeout(fetchFn, wrecksWfsUrl(bbox), {
        headers: { Accept: 'application/json', 'User-Agent': UA },
        cf: { cacheTtl: 86_400, cacheEverything: true },
      } as RequestInit);
      if (!r.ok) return answer(unknownEnvelope('wrecks', `EMODnet ${r.status} döndü.`, nowMs));
      const page = parseWrecksGeoJson(await r.json());
      if (!page) return answer(unknownEnvelope('wrecks', 'EMODnet cevabı okunamadı.', nowMs));
      // The UKHO source is refreshed quarterly and the WFS gives no dataset date, so the observed
      // time is the newest record amendment in this box (older boxes will honestly show stale).
      return answer(okEnvelope('wrecks', page, page.newestAmendmentUtc, nowMs));
    } catch {
      return answer(unknownEnvelope('wrecks', 'EMODnet’e ulaşılamadı.', nowMs));
    }
  }

  if (layer === 'sentinel2') {
    const bbox = parseBbox(url.searchParams.get('bbox'), SENTINEL2_MAX_SPAN_DEG);
    if (!bbox) {
      return jsonResponse({ ok: false, error: 'BBOX_REQUIRED', format: 'south,west,north,east', max_span_deg: SENTINEL2_MAX_SPAN_DEG }, 400);
    }
    try {
      const r = await fetchWithTimeout(fetchFn, earthSearchUrl(bbox, nowMs), {
        headers: { Accept: 'application/geo+json', 'User-Agent': UA },
        cf: { cacheTtl: 3600, cacheEverything: true },
      } as RequestInit);
      if (!r.ok) return answer(unknownEnvelope('sentinel2', `Earth Search ${r.status} döndü.`, nowMs));
      const scene = parseEarthSearchLatest(await r.json());
      if (scene === undefined) return answer(unknownEnvelope('sentinel2', 'Earth Search cevabı okunamadı.', nowMs));
      if (scene === null) return answer(unknownEnvelope('sentinel2', 'Son 30 günde bu alanda bulutsuz sahne yok.', nowMs));
      return answer(okEnvelope('sentinel2', scene, scene.datetimeUtc, nowMs));
    } catch {
      return answer(unknownEnvelope('sentinel2', 'Earth Search’e ulaşılamadı.', nowMs));
    }
  }

  // stations
  try {
    const r = await (deps.coverageFn ?? ((c: PagesContext) => coverage.onRequestGet(c)))(context);
    const parsed = r.ok ? stationsFromCoverage(await r.json()) : null;
    if (!parsed) return answer(unknownEnvelope('stations', 'İstasyon kapsama verisi okunamadı.', nowMs));
    return answer(okEnvelope('stations', parsed.stations, parsed.newestUtc, nowMs));
  } catch {
    return answer(unknownEnvelope('stations', 'İstasyon kapsama verisine ulaşılamadı.', nowMs));
  }
}

/** Path of a Sentinel-2 L2A preview on the public COG bucket (nothing else is proxied). */
const PREVIEW_PATH = /^\/sentinel-s2-l2a-cogs\/\d{1,2}\/[A-Z]\/[A-Z]{2}\/\d{4}\/\d{1,2}\/S2[A-D]_[0-9A-Z]{5}_\d{8}_\d+_L2A\/preview\.jpg$/;

/**
 * `GET /api/v1/sea-layers/sentinel2/preview?u=<preview url>`: passes one Sentinel-2 preview JPEG
 * through the Worker so the app's CSP (`img-src 'self'`) does not need another host.
 */
export async function onPreviewGet(context: PagesContext, deps: SeaLayerDeps = {}): Promise<Response> {
  const { flags } = await loadRuntimeFeatureFlags(context);
  if (!flags.sea_layers) return jsonResponse({ ok: false, error: 'FEATURE_OFF', flag: 'sea_layers' }, 404);
  const raw = new URL(context.request.url).searchParams.get('u');
  let target: URL | null = null;
  try {
    target = raw ? new URL(raw) : null;
  } catch {
    target = null;
  }
  if (!target || !isSentinelPreviewUrl(raw) || target.search || target.hash || !PREVIEW_PATH.test(target.pathname)) {
    return jsonResponse({ ok: false, error: 'NOT_A_SENTINEL2_PREVIEW' }, 400);
  }
  try {
    const r = await fetchWithTimeout(deps.fetchFn ?? fetch, target.toString(), {
      headers: { 'User-Agent': UA },
      cf: { cacheTtl: 86_400, cacheEverything: true },
    } as RequestInit);
    if (!r.ok || !r.body) return jsonResponse({ ok: false, error: 'PREVIEW_UNAVAILABLE', upstream_status: r.status }, 502);
    return new Response(r.body, {
      status: 200,
      headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' },
    });
  } catch {
    return jsonResponse({ ok: false, error: 'PREVIEW_UNAVAILABLE' }, 502);
  }
}
