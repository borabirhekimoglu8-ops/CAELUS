// ---------------------------------------------------------------------------
// Shared upstream cache and per-source call budget (Prompt 18.5).
//
// Every JSON fetch to an outside source goes through here (fetchJsonWithTimeout in
// v1/_live_maritime_edge.ts uses it), so the same rules hold for AIS, weather, port and
// registry data:
//
// 1. Cache: answers are kept in the Workers Cache API under the request URL, stamped with the
//    time they were fetched. A fresh copy is served without touching the source.
// 2. Stale-while-revalidate (opt-in, `staleSec`): an older copy may be served while a new one is
//    fetched in the background, but only to callers that show its fetch time to the user
//    (`fetchedAt` / `state: 'stale'`). fetchJsonWithTimeout never serves stale data.
// 3. Budget: each source has a per-minute call budget. Calls that missed the cache are counted in
//    D1 (`upstream_calls`, db/d1/0012_upstream_calls.sql) across all isolates; without D1 the
//    count is kept per isolate. Over budget, no call is made: the caller gets the stale copy if
//    one exists (labelled), otherwise nothing, and shows "no data" as it already does today.
// ---------------------------------------------------------------------------
import { ensureD1Schema } from './_d1_migrate';
import type { D1DatabaseLike } from './_shared';

export interface SourcePolicy {
  /** Short name used for the budget counter and logs. */
  source: string;
  /** Calls per UTC minute across the whole site. */
  maxPerMinute: number;
  /** Where the number comes from. */
  basis: string;
}

const DEFAULT_POLICY: Omit<SourcePolicy, 'source'> = {
  maxPerMinute: 30,
  basis: 'No published limit; conservative default so a busy minute cannot flood the source.',
};

/** Budgets by host. Hosts not listed get DEFAULT_POLICY under their own host name. */
export const SOURCE_POLICIES: Readonly<Record<string, SourcePolicy>> = {
  'api.met.no': {
    source: 'met-no',
    maxPerMinute: 300,
    basis: 'api.met.no terms: under 20 requests/second per application; kept well below it.',
  },
  'meri.digitraffic.fi': {
    source: 'digitraffic',
    maxPerMinute: 60,
    basis: 'Digitraffic throttles clients and answers 429 over its limit (no number published); conservative.',
  },
  'overpass-api.de': {
    source: 'overpass',
    maxPerMinute: 4,
    basis: 'Public Overpass instance is shared by the OSM community and often overloaded; very few calls.',
  },
  'query.wikidata.org': {
    source: 'wikidata',
    maxPerMinute: 20,
    basis: 'Wikidata Query Service limits query time per client per minute; conservative.',
  },
  'api.gleif.org': {
    source: 'gleif',
    maxPerMinute: 30,
    basis: 'No published number found; conservative.',
  },
  'services9.arcgis.com': {
    source: 'portwatch',
    maxPerMinute: 30,
    basis: 'IMF PortWatch (ArcGIS) answers 429 when busy; conservative.',
  },
  'ais.openwaters.io': {
    source: 'openwaters',
    maxPerMinute: 60,
    basis: 'Open Waters publishes 120 requests per minute for /v1/vessels (aiscast docs/limits.md); half of it.',
  },
};

export function policyForUrl(url: string): SourcePolicy {
  let host = 'unknown';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    /* keep 'unknown' */
  }
  return SOURCE_POLICIES[host] ?? { source: host, ...DEFAULT_POLICY };
}

// --- budget -----------------------------------------------------------------

export interface CallCounter {
  /** Adds one call for `source` in `minute` (YYYY-MM-DDTHH:MM) and returns the new total. */
  add(source: string, minute: string): Promise<number>;
}

export function minuteKey(now: Date): string {
  return now.toISOString().slice(0, 16);
}

/** Per-isolate counter: used when D1 is not bound or fails. */
export function createIsolateCounter(): CallCounter {
  const counts = new Map<string, number>();
  return {
    async add(source, minute) {
      for (const key of counts.keys()) {
        if (!key.endsWith(`|${minute}`)) counts.delete(key);
      }
      const key = `${source}|${minute}`;
      const next = (counts.get(key) ?? 0) + 1;
      counts.set(key, next);
      return next;
    },
  };
}

/** Site-wide counter in D1. */
export function createD1Counter(db: D1DatabaseLike): CallCounter {
  return {
    async add(source, minute) {
      await ensureD1Schema(db);
      const row = await db
        .prepare(
          'INSERT INTO upstream_calls (source, minute, calls) VALUES (?, ?, 1) ON CONFLICT(source, minute) DO UPDATE SET calls = calls + 1 RETURNING calls'
        )
        .bind(source, minute)
        .first<{ calls: number }>();
      const calls = Number(row?.calls ?? 1);
      if (calls === 1) {
        // First call of this source in this minute: drop rows older than a day.
        const cutoff = minuteKey(new Date(Date.parse(`${minute}:00Z`) - 86_400_000));
        await db.prepare('DELETE FROM upstream_calls WHERE source = ? AND minute < ?').bind(source, cutoff).run();
      }
      return calls;
    },
  };
}

// --- cache ------------------------------------------------------------------

export interface CacheLike {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

const CACHE_KEY_ORIGIN = 'https://upstream-cache.caelus.internal';
const FETCHED_AT_HEADER = 'x-caelus-fetched-at';

export function cacheKeyFor(url: string, variant = ''): Request {
  return new Request(`${CACHE_KEY_ORIGIN}/v1?u=${encodeURIComponent(url)}&h=${encodeURIComponent(variant)}`);
}

function defaultCache(): CacheLike | null {
  const c = (globalThis as { caches?: { default?: CacheLike } }).caches;
  return c?.default ?? null;
}

// --- request-scoped wiring ----------------------------------------------------

export interface UpstreamGuardDeps {
  counter: CallCounter;
  cache: CacheLike | null;
  waitUntil?: (p: Promise<unknown>) => void;
  now: () => Date;
}

const isolateCounter = createIsolateCounter();
let configured: Partial<UpstreamGuardDeps> = {};

/**
 * Called once per API request by the Worker entry (deploy/cloudflare/worker-app.ts) so fetches
 * made deep inside handlers count against the site-wide D1 budget and refresh in the background.
 */
export function configureUpstreamGuard(options: {
  db?: D1DatabaseLike;
  waitUntil?: (p: Promise<unknown>) => void;
}): void {
  const d1 = options.db ? createD1Counter(options.db) : null;
  configured = {
    counter: d1
      ? {
          async add(source, minute) {
            try {
              return await d1.add(source, minute);
            } catch {
              return isolateCounter.add(source, minute);
            }
          },
        }
      : isolateCounter,
    waitUntil: options.waitUntil,
  };
}

function resolveDeps(overrides: Partial<UpstreamGuardDeps> = {}): UpstreamGuardDeps {
  return {
    counter: overrides.counter ?? configured.counter ?? isolateCounter,
    cache: overrides.cache !== undefined ? overrides.cache : defaultCache(),
    waitUntil: overrides.waitUntil ?? configured.waitUntil,
    now: overrides.now ?? (() => new Date()),
  };
}

export type UpstreamState = 'fresh' | 'stale' | 'rate_limited' | 'unavailable';

export interface UpstreamResult<T> {
  data: T | null;
  /** When the data was fetched from the source (ISO), or null when there is none. */
  fetchedAt: string | null;
  state: UpstreamState;
  source: string;
}

export interface GuardedFetchOptions {
  /** How long a copy counts as fresh. */
  freshSec: number;
  /** How much longer an older copy may be served while a new one is fetched (0 = never). */
  staleSec?: number;
  /** Separates cache entries for the same URL fetched with different headers. */
  variant?: string;
  deps?: Partial<UpstreamGuardDeps>;
}

/**
 * Fetches JSON from an outside source through the shared cache and budget. `fetcher` makes the
 * real call and returns null on any failure.
 */
export async function guardedFetchJson<T>(
  url: string,
  fetcher: () => Promise<T | null>,
  options: GuardedFetchOptions
): Promise<UpstreamResult<T>> {
  const deps = resolveDeps(options.deps);
  const policy = policyForUrl(url);
  const freshMs = Math.max(0, options.freshSec) * 1000;
  const staleMs = Math.max(0, options.staleSec ?? 0) * 1000;
  const key = cacheKeyFor(url, options.variant);
  const now = deps.now();

  let cached: { data: T; fetchedAt: string; ageMs: number } | null = null;
  if (deps.cache && freshMs > 0) {
    try {
      const hit = await deps.cache.match(key);
      const fetchedAt = hit?.headers.get(FETCHED_AT_HEADER);
      if (hit && fetchedAt) {
        cached = { data: (await hit.json()) as T, fetchedAt, ageMs: now.getTime() - Date.parse(fetchedAt) };
      }
    } catch {
      cached = null;
    }
  }

  if (cached && cached.ageMs <= freshMs) {
    return { data: cached.data, fetchedAt: cached.fetchedAt, state: 'fresh', source: policy.source };
  }
  const usableStale = cached && staleMs > 0 && cached.ageMs <= freshMs + staleMs ? cached : null;

  type CallOutcome = { kind: 'ok'; data: T; fetchedAt: string } | { kind: 'rate_limited' } | { kind: 'unavailable' };
  const callAndStore = async (): Promise<CallOutcome> => {
    const calls = await deps.counter.add(policy.source, minuteKey(deps.now()));
    if (calls > policy.maxPerMinute) {
      console.warn(
        JSON.stringify({ level: 'warn', event: 'caelus_upstream_budget_spent', source: policy.source, calls })
      );
      return { kind: 'rate_limited' };
    }
    const data = await fetcher();
    if (data === null) return { kind: 'unavailable' };
    const fetchedAt = deps.now().toISOString();
    if (deps.cache && freshMs > 0) {
      const ttl = Math.ceil((freshMs + staleMs) / 1000);
      const stored = new Response(JSON.stringify(data), {
        headers: {
          'content-type': 'application/json',
          'cache-control': `public, max-age=${ttl}`,
          [FETCHED_AT_HEADER]: fetchedAt,
        },
      });
      const put = deps.cache.put(key, stored).catch(() => undefined);
      if (deps.waitUntil) deps.waitUntil(put);
      else await put;
    }
    return { kind: 'ok', data, fetchedAt };
  };

  if (usableStale) {
    const refresh = callAndStore().catch(() => null);
    if (deps.waitUntil) deps.waitUntil(refresh);
    return { data: usableStale.data, fetchedAt: usableStale.fetchedAt, state: 'stale', source: policy.source };
  }

  const outcome = await callAndStore();
  if (outcome.kind === 'ok') {
    return { data: outcome.data, fetchedAt: outcome.fetchedAt, state: 'fresh', source: policy.source };
  }
  return { data: null, fetchedAt: null, state: outcome.kind, source: policy.source };
}
