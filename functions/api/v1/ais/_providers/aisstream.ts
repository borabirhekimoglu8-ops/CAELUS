/**
 * Legacy AISStream.io Provider — strictly date-gated for shutdown on 2026-12-31T00:00:00Z.
 *
 * After `2026-12-31T00:00:00Z` (or when `AISSTREAM_API_KEY` is empty), this provider returns `[]`
 * immediately without opening any WebSocket or making any network call.
 */

import {
  AISSTREAM_SHUTDOWN_MS,
  isPointInBBox,
  parseAisStreamFrame,
  type AisPosition,
  type AisProvider,
  type AisQuery,
  type BBox,
} from './types';

export const AISSTREAM_WS_URL = 'wss://stream.aisstream.io/v0/stream';
export const AISSTREAM_SOURCE_URL = 'https://aisstream.io';

export interface AisStreamSocketLike {
  addEventListener(type: string, listener: (ev: { data?: unknown }) => void): void;
  send(data: string): void;
  close(): void;
}

export interface AisStreamProviderOptions {
  apiKey?: string;
  nowFn?: () => number;
  windowMs?: number;
  createSocket?: (url: string) => AisStreamSocketLike;
}

export function isAisStreamRetired(nowMs = Date.now()): boolean {
  return nowMs >= AISSTREAM_SHUTDOWN_MS;
}

export function createAisStreamProvider(options: AisStreamProviderOptions = {}): AisProvider {
  const apiKey = (options.apiKey ?? '').trim();
  const nowFn = options.nowFn ?? (() => Date.now());
  const windowMs = options.windowMs ?? 2500;
  const createSocket =
    options.createSocket ??
    ((url: string) => new WebSocket(url) as unknown as AisStreamSocketLike);

  return {
    id: 'aisstream',
    covers(bbox: BBox): boolean {
      if (!apiKey || isAisStreamRetired(nowFn())) return false;
      return (
        Number.isFinite(bbox.minLat) &&
        Number.isFinite(bbox.maxLat) &&
        Number.isFinite(bbox.minLon) &&
        Number.isFinite(bbox.maxLon)
      );
    },
    async fetchPositions(q: AisQuery, signal: AbortSignal): Promise<AisPosition[]> {
      // Hard date gate: zero network calls on or after 2026-12-31T00:00:00Z.
      if (!apiKey || isAisStreamRetired(nowFn()) || signal.aborted) {
        return [];
      }
      if (!options.createSocket && typeof WebSocket === 'undefined') {
        return [];
      }

      const bbox = q.bbox ?? { minLat: 35.0, minLon: 23.0, maxLat: 41.6, maxLon: 30.0 };
      const mmsiFilter = q.mmsi && q.mmsi.length > 0 ? new Set(q.mmsi.map((m) => m.replace(/\D/g, ''))) : null;
      const collected = new Map<string, AisPosition>();

      await new Promise<void>((resolve) => {
        let settled = false;
        let ws: AisStreamSocketLike | null = null;
        const done = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          signal.removeEventListener('abort', done);
          try {
            ws?.close();
          } catch {
            // ignore close errors
          }
          resolve();
        };

        const timer = setTimeout(done, windowMs);
        signal.addEventListener('abort', done, { once: true });

        try {
          ws = createSocket(AISSTREAM_WS_URL);
          ws.addEventListener('open', () => {
            try {
              const payload: Record<string, unknown> = {
                APIKey: apiKey,
                BoundingBoxes: [
                  [
                    [bbox.minLat, bbox.minLon],
                    [bbox.maxLat, bbox.maxLon],
                  ],
                ],
                FilterMessageTypes: ['PositionReport'],
              };
              if (mmsiFilter && mmsiFilter.size > 0) {
                payload.FiltersShipMMSI = Array.from(mmsiFilter);
              }
              ws?.send(JSON.stringify(payload));
            } catch {
              done();
            }
          });

          ws.addEventListener('message', (ev) => {
            const raw = typeof ev.data === 'string' ? ev.data : '';
            const parsed = parseAisStreamFrame(raw, 'aisstream', AISSTREAM_SOURCE_URL);
            if (!parsed) return;
            if (q.bbox && !isPointInBBox(parsed.lat, parsed.lon, q.bbox)) return;
            if (mmsiFilter && !mmsiFilter.has(parsed.mmsi)) return;
            collected.set(parsed.mmsi, parsed);
            if (collected.size >= 120) {
              done();
            }
          });

          ws.addEventListener('error', done);
          ws.addEventListener('close', done);
        } catch {
          done();
        }
      });

      return Array.from(collected.values());
    },
  };
}
