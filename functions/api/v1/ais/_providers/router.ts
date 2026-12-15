/**
 * CAELUS Multi-Provider AIS Router.
 *
 * - Selects providers in priority order filtered by static bbox coverage (`covers(bbox)`).
 * - Executes providers concurrently with an isolated per-provider timeout (default 4 s) so a slow
 *   or failing upstream never fails the entire response.
 * - Enforces strict freshness: <= 15 min live, 15 min..6 h stale (kept & flagged), > 6 h dropped.
 * - Merges by MMSI keeping the newest report (breaking equal-timestamp ties by provider priority).
 * - Emits honest per-source counts and newest timestamps (`sources: [{ id, url, count, newestUtc }]`).
 */

import type { D1DatabaseLike } from '../../../_shared';
import { createAisStreamProvider } from './aisstream';
import { createCaelusNetworkProvider } from './caelusNetwork';
import { createDigitrafficProvider } from './digitraffic';
import { createKystverketProvider } from './kystverket';
import { createOpenWatersProvider } from './openwaters';
import {
  classifyPositionFreshness,
  type AisPosition,
  type AisPositionWithFreshness,
  type AisProvider,
  type AisProviderId,
  type AisQuery,
  type AisRouterResult,
  type AisSourceSummary,
} from './types';

export const DEFAULT_PROVIDER_PRIORITY: readonly AisProviderId[] = [
  'caelus-network',
  'openwaters',
  'digitraffic',
  'kystverket',
  'aisstream',
];

export interface AisRouterOptions {
  providers?: AisProvider[];
  timeoutMs?: number;
  nowFn?: () => number;
  aisstreamApiKey?: string;
  fetchFn?: typeof fetch;
  db?: D1DatabaseLike;
}

export function createDefaultAisProviders(options: {
  aisstreamApiKey?: string;
  fetchFn?: typeof fetch;
  nowFn?: () => number;
  db?: D1DatabaseLike;
} = {}): AisProvider[] {
  return [
    createCaelusNetworkProvider({ db: options.db, nowFn: options.nowFn }),
    createOpenWatersProvider({ fetchFn: options.fetchFn }),
    createDigitrafficProvider({ fetchFn: options.fetchFn, nowFn: options.nowFn }),
    createKystverketProvider({ fetchFn: options.fetchFn }),
    createAisStreamProvider({ apiKey: options.aisstreamApiKey, nowFn: options.nowFn }),
  ];
}

async function runProviderWithTimeout(
  provider: AisProvider,
  query: AisQuery,
  timeoutMs: number
): Promise<AisPosition[]> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const result = await provider.fetchPositions(query, ctrl.signal);
    return Array.isArray(result) ? result : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function routeAisPositions(
  query: AisQuery,
  options: AisRouterOptions = {}
): Promise<AisRouterResult> {
  const nowFn = options.nowFn ?? (() => Date.now());
  const nowMs = nowFn();
  const timeoutMs = options.timeoutMs ?? 4000;
  const providers =
    options.providers ??
    createDefaultAisProviders({
      aisstreamApiKey: options.aisstreamApiKey,
      fetchFn: options.fetchFn,
      nowFn,
      db: options.db,
    });

  // Sort by explicit priority table (unknown providers preserve relative order after known ones)
  const priorityIndex = (id: AisProviderId): number => {
    const idx = DEFAULT_PROVIDER_PRIORITY.indexOf(id);
    return idx === -1 ? DEFAULT_PROVIDER_PRIORITY.length : idx;
  };

  const ordered = [...providers]
    .sort((a, b) => priorityIndex(a.id) - priorityIndex(b.id))
    .filter((p) => (query.bbox ? p.covers(query.bbox) : true));

  const settled = await Promise.all(
    ordered.map(async (provider, rank) => ({
      provider,
      rank,
      positions: await runProviderWithTimeout(provider, query, timeoutMs),
    }))
  );

  let droppedExpiredCount = 0;
  const sourceStats = new Map<string, { url: string; count: number; newestMs: number; newestUtc: string | null }>();
  const merged = new Map<string, { pos: AisPositionWithFreshness; tsMs: number; rank: number }>();

  for (const { provider, rank, positions } of settled) {
    for (const raw of positions) {
      const cls = classifyPositionFreshness(raw.reportedAtUtc, nowMs);
      if (cls.freshness === 'expired') {
        droppedExpiredCount += 1;
        continue;
      }

      const tsMs = Date.parse(raw.reportedAtUtc);
      const sourceId = raw.source || provider.id;
      const enriched: AisPositionWithFreshness = {
        ...raw,
        source: sourceId,
        freshness: cls.freshness,
        stale: cls.freshness === 'stale',
        ageSeconds: cls.ageSeconds,
        estimated: Boolean(raw.estimated),
      };

      const existing = merged.get(enriched.mmsi);
      if (!existing || tsMs > existing.tsMs || (tsMs === existing.tsMs && rank < existing.rank)) {
        merged.set(enriched.mmsi, { pos: enriched, tsMs, rank });
      }
    }
  }

  // Compute per-source summary from the final merged set (matches returned vessels 1-to-1)
  const finalPositions: AisPositionWithFreshness[] = [];
  for (const entry of merged.values()) {
    const p = entry.pos;
    finalPositions.push(p);
    const stat = sourceStats.get(p.source) ?? {
      url: p.sourceUrl,
      count: 0,
      newestMs: -1,
      newestUtc: null,
    };
    stat.count += 1;
    if (entry.tsMs > stat.newestMs) {
      stat.newestMs = entry.tsMs;
      stat.newestUtc = p.reportedAtUtc;
      if (p.sourceUrl) stat.url = p.sourceUrl;
    }
    sourceStats.set(p.source, stat);
  }

  // Sort merged positions: live first, then newest first, then MMSI for determinism
  finalPositions.sort((a, b) => {
    if (a.stale !== b.stale) return a.stale ? 1 : -1;
    const diff = Date.parse(b.reportedAtUtc) - Date.parse(a.reportedAtUtc);
    if (diff !== 0) return diff;
    return a.mmsi.localeCompare(b.mmsi);
  });

  const sources: AisSourceSummary[] = Array.from(sourceStats.entries())
    .map(([id, s]) => ({
      id,
      url: s.url,
      count: s.count,
      newestUtc: s.newestUtc,
    }))
    .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));

  return {
    positions: finalPositions,
    sources,
    droppedExpiredCount,
    fetchedAtUtc: new Date(nowMs).toISOString(),
  };
}
