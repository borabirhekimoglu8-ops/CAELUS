/**
 * CAELUS Receiver Network AIS Provider (`caelus-network`, Task 08).
 *
 * Serves decoded positions from community shore receivers and customer ship receivers
 * stored in D1 (`network_vessel_positions`) merged with a fast per-isolate hot cache.
 * Priority #1 in the Task 02 AIS router (`DEFAULT_PROVIDER_PRIORITY`).
 * Global coverage (`covers() => true`), strictly returning `[]` when no stations have reported.
 */

import type { D1DatabaseLike } from '../../../_shared';
import {
  AIS_EXPIRED_MS,
  isPointInBBox,
  type AisPosition,
  type AisProvider,
  type AisQuery,
  type BBox,
} from './types';

export const CAELUS_NETWORK_SOURCE_URL = 'https://app.caelusmaritime.dev/api/v1/network/coverage';

interface HotEntry {
  position: AisPosition;
  storedMs: number;
}

const hotPositionsCache = new Map<string, HotEntry>();

export function upsertHotCaelusNetworkPositions(
  positions: readonly AisPosition[],
  nowMs: number = Date.now()
): void {
  for (const pos of positions) {
    hotPositionsCache.set(pos.mmsi, { position: pos, storedMs: nowMs });
  }
  // Opportunistic prune of expired entries (> 6h)
  if (hotPositionsCache.size > 2000) {
    for (const [mmsi, entry] of hotPositionsCache.entries()) {
      if (nowMs - entry.storedMs > AIS_EXPIRED_MS) {
        hotPositionsCache.delete(mmsi);
      }
    }
  }
}

export function clearHotCaelusNetworkCacheForTests(): void {
  hotPositionsCache.clear();
}

interface NetworkVesselDbRow {
  mmsi: string;
  imo: string | null;
  name: string | null;
  ship_type: number | null;
  nav_status: number | null;
  lat: number;
  lon: number;
  sog_kn: number | null;
  cog_deg: number | null;
  heading_deg: number | null;
  draught_m: number | null;
  destination: string | null;
  eta: string | null;
  length_m: number | null;
  beam_m: number | null;
  reported_utc: string;
}

export function createCaelusNetworkProvider(
  options: { db?: D1DatabaseLike; nowFn?: () => number } = {}
): AisProvider {
  const db = options.db;
  const nowFn = options.nowFn ?? (() => Date.now());

  return {
    id: 'caelus-network',
    covers(_bbox: BBox): boolean {
      return true;
    },
    async fetchPositions(q: AisQuery, _signal: AbortSignal): Promise<AisPosition[]> {
      const nowMs = nowFn();
      const cutoffIso = new Date(nowMs - AIS_EXPIRED_MS).toISOString();
      const merged = new Map<string, AisPosition>();

      // 1. Read persisted vessels from D1 when bound
      if (db) {
        try {
          let sql =
            'SELECT mmsi, imo, name, ship_type, nav_status, lat, lon, sog_kn, cog_deg, heading_deg, draught_m, destination, eta, length_m, beam_m, reported_utc FROM network_vessel_positions WHERE reported_utc >= ?';
          const binds: unknown[] = [cutoffIso];
          if (q.bbox) {
            sql += ' AND lat >= ? AND lat <= ? AND lon >= ? AND lon <= ?';
            binds.push(q.bbox.minLat, q.bbox.maxLat, q.bbox.minLon, q.bbox.maxLon);
          }
          if (q.mmsi && q.mmsi.length > 0) {
            const cleanMmsis = q.mmsi.slice(0, 40);
            sql += ` AND mmsi IN (${cleanMmsis.map(() => '?').join(',')})`;
            binds.push(...cleanMmsis);
          }
          sql += ' ORDER BY reported_utc DESC LIMIT 400';

          const res = await db.prepare(sql).bind(...binds).all<NetworkVesselDbRow>();
          for (const r of res.results ?? []) {
            merged.set(r.mmsi, {
              mmsi: r.mmsi,
              imo: r.imo ?? null,
              name: r.name ?? null,
              lat: r.lat,
              lon: r.lon,
              sogKn: r.sog_kn ?? null,
              cogDeg: r.cog_deg ?? null,
              headingDeg: r.heading_deg ?? null,
              navStatus: r.nav_status ?? null,
              shipType: r.ship_type ?? null,
              reportedAtUtc: r.reported_utc,
              source: 'caelus-network',
              sourceUrl: CAELUS_NETWORK_SOURCE_URL,
              destination: r.destination ?? null,
              eta: r.eta ?? null,
              lengthM: r.length_m ?? null,
              beamM: r.beam_m ?? null,
              draughtM: r.draught_m ?? null,
              estimated: false,
            });
          }
        } catch {
          // Table may not exist yet on fresh DB before first station registers/ingests.
        }
      }

      // 2. Merge per-isolate hot cache (keeps freshest position if DB read was absent or older)
      const mmsiFilter = q.mmsi && q.mmsi.length > 0 ? new Set(q.mmsi) : null;
      for (const entry of hotPositionsCache.values()) {
        const pos = entry.position;
        const tsMs = Date.parse(pos.reportedAtUtc);
        if (!Number.isFinite(tsMs) || nowMs - tsMs > AIS_EXPIRED_MS) continue;
        if (q.bbox && !isPointInBBox(pos.lat, pos.lon, q.bbox)) continue;
        if (mmsiFilter && !mmsiFilter.has(pos.mmsi)) continue;
        const existing = merged.get(pos.mmsi);
        if (!existing || tsMs > Date.parse(existing.reportedAtUtc)) {
          merged.set(pos.mmsi, pos);
        }
      }

      return Array.from(merged.values());
    },
  };
}
