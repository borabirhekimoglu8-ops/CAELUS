import { jsonResponse, type PagesContext } from '../../_shared';
import { buildGazettePayload, type GazettePayload } from '../_gazette_edge';

/** Taze önbellek ömrü: 5 dakika. */
export const GAZETTE_FRESH_TTL_SEC = 300;
/** Bayat önbellek SWR penceresi: 60 dakika (hemen dön + ctx.waitUntil ile yenile). */
export const GAZETTE_STALE_MAX_AGE_SEC = 3600;

const GAZETTE_CACHE_KEY = 'https://caelus-cache.internal/api/v1/market/gazette/v2';

export interface GazetteCacheLike {
  match(request: Request | string): Promise<Response | undefined>;
  put(request: Request | string, response: Response): Promise<void>;
}

export interface GazetteRequestDeps {
  cache?: GazetteCacheLike | null;
  fetchImpl?: typeof fetch;
  nowMs?: () => number;
  coldDeadlineMs?: number;
  refreshTimeoutMs?: number;
}

let isolateCacheEntry: GazettePayload | null = null;
let coldInFlight: Promise<GazettePayload> | null = null;
let refreshInFlight: Promise<GazettePayload | null> | null = null;

/** Yalnızca testlerde izole önbellek ve tek-uçuş durumunu sıfırlar. */
export function resetGazetteSwrStateForTests(): void {
  isolateCacheEntry = null;
  coldInFlight = null;
  refreshInFlight = null;
}

function resolveDefaultCache(): GazetteCacheLike | null {
  const g = globalThis as unknown as { caches?: { default?: GazetteCacheLike } };
  return g.caches?.default ?? null;
}

async function readCachedGazette(cache: GazetteCacheLike | null): Promise<GazettePayload | null> {
  if (cache) {
    try {
      const hit = await cache.match(new Request(GAZETTE_CACHE_KEY, { method: 'GET' }));
      if (hit && hit.ok) {
        const parsed = (await hit.json()) as GazettePayload;
        if (parsed && Array.isArray(parsed.items)) {
          isolateCacheEntry = parsed;
          return parsed;
        }
      }
    } catch {
      // Cache API hata verirse izole bellek önbelleğine düşülür.
    }
  }
  return isolateCacheEntry;
}

async function writeCachedGazette(cache: GazetteCacheLike | null, payload: GazettePayload): Promise<void> {
  isolateCacheEntry = payload;
  if (!cache) return;
  try {
    const resp = new Response(JSON.stringify(payload), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': `public, max-age=${GAZETTE_STALE_MAX_AGE_SEC}`,
      },
    });
    await cache.put(new Request(GAZETTE_CACHE_KEY, { method: 'GET' }), resp);
  } catch {
    // Önbellek yazma hatası canlı yanıtı düşürmez.
  }
}

function withAgeMetadata(
  payload: GazettePayload,
  nowMs: number,
  stale: boolean,
  lastLiveCache: string | null = null
): GazettePayload {
  const generatedIso = payload.generated_at || payload.fetched_at;
  const generatedMs = Date.parse(generatedIso);
  const ageSeconds = Number.isFinite(generatedMs)
    ? Math.max(0, Math.floor((nowMs - generatedMs) / 1000))
    : 0;
  return {
    ...payload,
    generated_at: generatedIso,
    stale,
    age_seconds: ageSeconds,
    sources_pending: Array.isArray(payload.sources_pending) ? payload.sources_pending : [],
    data_status: payload.items.length > 0 ? 'CANLI' : 'VERİ YOK',
    last_live_cache: stale ? (lastLiveCache ?? generatedIso) : null,
  };
}

function triggerSingleFlightBackgroundRefresh(
  cache: GazetteCacheLike | null,
  deps: GazetteRequestDeps
): Promise<GazettePayload | null> {
  if (refreshInFlight) return refreshInFlight;
  const timeoutMs = deps.refreshTimeoutMs ?? 5000;
  const nowFn = deps.nowMs ?? Date.now;
  refreshInFlight = (async () => {
    try {
      const fresh = await buildGazettePayload({
        perSourceTimeoutMs: timeoutMs,
        deadlineMs: timeoutMs,
        fetchImpl: deps.fetchImpl,
        nowMs: nowFn(),
      });
      if (fresh.items.length > 0) {
        await writeCachedGazette(cache, fresh);
        return fresh;
      }
      return null;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

function triggerSingleFlightColdFetch(
  cache: GazetteCacheLike | null,
  deps: GazetteRequestDeps
): Promise<GazettePayload> {
  if (coldInFlight) return coldInFlight;
  const coldDeadlineMs = deps.coldDeadlineMs ?? 2200;
  const perSourceTimeoutMs = deps.refreshTimeoutMs ?? 4500;
  const nowFn = deps.nowMs ?? Date.now;
  coldInFlight = (async () => {
    try {
      const payload = await buildGazettePayload({
        perSourceTimeoutMs,
        deadlineMs: coldDeadlineMs,
        fetchImpl: deps.fetchImpl,
        nowMs: nowFn(),
      });
      if (payload.items.length > 0) {
        await writeCachedGazette(cache, payload);
      }
      return payload;
    } finally {
      coldInFlight = null;
    }
  })();
  return coldInFlight;
}

export async function handleGazetteRequest(
  context: PagesContext,
  deps: GazetteRequestDeps = {}
): Promise<Response> {
  const cache = deps.cache === undefined ? resolveDefaultCache() : deps.cache;
  const nowFn = deps.nowMs ?? Date.now;
  const now = nowFn();

  const cached = await readCachedGazette(cache);
  if (cached && cached.items.length > 0) {
    const generatedIso = cached.generated_at || cached.fetched_at;
    const generatedMs = Date.parse(generatedIso);
    const ageSec = Number.isFinite(generatedMs)
      ? Math.max(0, Math.floor((now - generatedMs) / 1000))
      : Number.POSITIVE_INFINITY;

    // 1. Taze (≤ 5 dk): anında dön
    if (ageSec <= GAZETTE_FRESH_TTL_SEC) {
      return jsonResponse(withAgeMetadata(cached, now, false), 200, {
        'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=3300',
        'X-Caelus-Gazette-Cache': 'HIT',
      });
    }

    // 2. Bayat (≤ 60 dk): bayatı hemen dön, tek-uçuş yenilemeyi ctx.waitUntil ile arkada yap
    if (ageSec <= GAZETTE_STALE_MAX_AGE_SEC) {
      const bg = triggerSingleFlightBackgroundRefresh(cache, deps);
      if (context.waitUntil) {
        context.waitUntil(bg);
      } else {
        void bg;
      }
      return jsonResponse(withAgeMetadata(cached, now, true, generatedIso), 200, {
        'Cache-Control': 'public, max-age=30, s-maxage=60, stale-while-revalidate=3300',
        'X-Caelus-Gazette-Cache': 'STALE',
      });
    }
  }

  // 3. Soğuk çağrı (önbellek yok veya > 60 dk): tek-uçuş + paralel zaman tavanlı toplama (< 3 sn)
  const fresh = await triggerSingleFlightColdFetch(cache, deps);
  const finishedAt = nowFn();
  if (fresh.items.length > 0) {
    // Yavaş kaynaklar zaman tavanında kaldıysa tam sürümü arkada tamamlayıp önbelleği zenginleştir
    if (fresh.sources_pending.length > 0) {
      const bgFull = triggerSingleFlightBackgroundRefresh(cache, deps);
      if (context.waitUntil) {
        context.waitUntil(bgFull);
      } else {
        void bgFull;
      }
    }
    return jsonResponse(withAgeMetadata(fresh, finishedAt, false), 200, {
      'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=3300',
      'X-Caelus-Gazette-Cache': 'MISS',
    });
  }

  // Tüm kaynaklar düştüyse ama 60 dk'dan eski gerçek bir önbellek varsa açıkça bayat olarak dön
  if (cached && cached.items.length > 0) {
    const generatedIso = cached.generated_at || cached.fetched_at;
    return jsonResponse(withAgeMetadata(cached, finishedAt, true, generatedIso), 200, {
      'Cache-Control': 'no-store',
      'X-Caelus-Gazette-Cache': 'STALE-OFFLINE',
    });
  }

  // Hiç gerçek veri yok: uydurma içerik üretmeden VERİ YOK dön
  return jsonResponse(withAgeMetadata(fresh, finishedAt, false, null), 200, {
    'Cache-Control': 'no-store',
    'X-Caelus-Gazette-Cache': 'EMPTY',
  });
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  return handleGazetteRequest(context);
}
