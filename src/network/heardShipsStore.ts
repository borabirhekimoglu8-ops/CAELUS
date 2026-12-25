/**
 * CAELUS Ağı — Typed Locally-Heard AIS Ships Store (C1.3 cross-prompt publisher).
 *
 * Publishes locally decoded AIS vessels heard by the user's desktop station through a
 * single React `useSyncExternalStore`-compatible helper so both the "İstasyonum" screen
 * and the World screen can consume local station vessels without touching `src/world/`
 * or `src/map/`.
 *
 * Guarantees:
 *   - Merges static (Type 5, Type 24A/B) and dynamic (Type 1/2/3/18/19) messages per MMSI
 *   - Never invents names, coordinates, or speeds
 *   - Drops entries older than configurable TTL (default 15 minutes)
 *   - Caps at 500 vessels sorted by freshest `heardAtUtc`
 */

import { useSyncExternalStore } from 'react';
import { createAivdmStreamDecoder, type DecodedAisMessage } from './aivdm';
import {
  fetchDesktopStationHeard,
  type DesktopStationFetcher,
} from './stationDesktopBridge';

export const DEFAULT_HEARD_SHIPS_TTL_MS = 15 * 60 * 1000;
export const MAX_HEARD_SHIPS = 500;

export interface LocalHeardShip {
  mmsi: string;
  imo: string | null;
  name: string | null;
  lat: number | null;
  lon: number | null;
  sogKn: number | null;
  cogDeg: number | null;
  headingDeg: number | null;
  shipType: number | null;
  heardAtUtc: string;
  source: 'local_station';
  stationId: string | null;
}

export type HeardSentenceInput =
  | string
  | {
      raw?: string;
      sentence?: string;
      received_utc?: string | null;
      heardAtUtc?: string | null;
    };

export interface IngestHeardOptions {
  stationId?: string | null;
  nowMs?: number;
  ttlMs?: number;
  maxVessels?: number;
}

export interface IngestHeardResult {
  decodedCount: number;
  checksumFailedCount: number;
  malformedCount: number;
  unsupportedTypeCount: number;
  activeVesselCount: number;
}

interface StoredHeardEntry {
  ship: LocalHeardShip;
  heardAtMs: number;
}

const EMPTY_SNAPSHOT: readonly LocalHeardShip[] = Object.freeze([]);

const entriesByMmsi = new Map<string, StoredHeardEntry>();
const listeners = new Set<() => void>();
const streamDecoder = createAivdmStreamDecoder(128);

let cachedSnapshot: readonly LocalHeardShip[] = EMPTY_SNAPSHOT;

function rebuildSnapshot(): void {
  if (entriesByMmsi.size === 0) {
    cachedSnapshot = EMPTY_SNAPSHOT;
    return;
  }
  const sorted = Array.from(entriesByMmsi.values())
    .sort((a, b) => {
      if (b.heardAtMs !== a.heardAtMs) return b.heardAtMs - a.heardAtMs;
      return a.ship.mmsi.localeCompare(b.ship.mmsi);
    })
    .map((entry) => entry.ship);
  cachedSnapshot = Object.freeze(sorted);
}

function emitChange(): void {
  rebuildSnapshot();
  for (const listener of listeners) {
    listener();
  }
}

function parseTimestampMs(iso: string | null | undefined, fallbackMs: number): number {
  if (!iso) return fallbackMs;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : fallbackMs;
}

function isDynamicMessage(msg: DecodedAisMessage): boolean {
  return (
    msg.messageType === 1 ||
    msg.messageType === 2 ||
    msg.messageType === 3 ||
    msg.messageType === 18 ||
    msg.messageType === 19 ||
    msg.messageType === 21 ||
    msg.messageType === 27
  );
}

function mergeDecodedMessage(
  existing: StoredHeardEntry | undefined,
  msg: DecodedAisMessage,
  heardAtMs: number,
  stationId: string | null
): StoredHeardEntry {
  const prev = existing?.ship;
  const effectiveMs = existing ? Math.max(existing.heardAtMs, heardAtMs) : heardAtMs;
  const heardAtUtc = new Date(effectiveMs).toISOString();

  const hasValidPos =
    typeof msg.lat === 'number' &&
    Number.isFinite(msg.lat) &&
    typeof msg.lon === 'number' &&
    Number.isFinite(msg.lon) &&
    !(msg.lat === 0 && msg.lon === 0);

  const dynamic = isDynamicMessage(msg);

  const nextLat = hasValidPos ? msg.lat! : (prev?.lat ?? null);
  const nextLon = hasValidPos ? msg.lon! : (prev?.lon ?? null);

  const nextSog =
    dynamic && msg.sogKn !== undefined
      ? (msg.sogKn ?? prev?.sogKn ?? null)
      : (prev?.sogKn ?? null);
  const nextCog =
    dynamic && msg.cogDeg !== undefined
      ? (msg.cogDeg ?? prev?.cogDeg ?? null)
      : (prev?.cogDeg ?? null);
  const nextHeading =
    dynamic && msg.trueHeadingDeg !== undefined
      ? (msg.trueHeadingDeg ?? prev?.headingDeg ?? null)
      : (prev?.headingDeg ?? null);

  const nextShip: LocalHeardShip = {
    mmsi: msg.mmsi,
    imo: msg.imo ?? prev?.imo ?? null,
    name: msg.name ?? prev?.name ?? null,
    lat: nextLat,
    lon: nextLon,
    sogKn: nextSog,
    cogDeg: nextCog,
    headingDeg: nextHeading,
    shipType: msg.shipType ?? prev?.shipType ?? null,
    heardAtUtc,
    source: 'local_station',
    stationId: stationId ?? prev?.stationId ?? null,
  };

  return { ship: nextShip, heardAtMs: effectiveMs };
}

function pruneAndCap(nowMs: number, ttlMs: number, maxVessels: number): boolean {
  let changed = false;
  const cutoffMs = nowMs - Math.max(0, ttlMs);

  for (const [mmsi, entry] of entriesByMmsi.entries()) {
    if (entry.heardAtMs < cutoffMs) {
      entriesByMmsi.delete(mmsi);
      changed = true;
    }
  }

  const cap = Math.max(1, Math.trunc(maxVessels));
  if (entriesByMmsi.size > cap) {
    const ordered = Array.from(entriesByMmsi.entries()).sort((a, b) => {
      if (b[1].heardAtMs !== a[1].heardAtMs) return b[1].heardAtMs - a[1].heardAtMs;
      return a[0].localeCompare(b[0]);
    });
    for (let i = cap; i < ordered.length; i++) {
      entriesByMmsi.delete(ordered[i][0]);
      changed = true;
    }
  }

  return changed;
}

export function subscribeHeardShips(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getHeardShipsSnapshot(): readonly LocalHeardShip[] {
  return cachedSnapshot;
}

export function useLocalHeardShips(): readonly LocalHeardShip[] {
  return useSyncExternalStore(
    subscribeHeardShips,
    getHeardShipsSnapshot,
    getHeardShipsSnapshot
  );
}

export function ingestHeardNmeaSentences(
  sentences: readonly HeardSentenceInput[],
  opts: IngestHeardOptions = {}
): IngestHeardResult {
  const nowMs = opts.nowMs ?? Date.now();
  const ttlMs = opts.ttlMs ?? DEFAULT_HEARD_SHIPS_TTL_MS;
  const maxVessels = opts.maxVessels ?? MAX_HEARD_SHIPS;
  const stationId = opts.stationId ?? null;

  let decodedCount = 0;
  let checksumFailedCount = 0;
  let malformedCount = 0;
  let unsupportedTypeCount = 0;
  let mutated = false;

  for (const item of sentences) {
    const raw =
      typeof item === 'string' ? item : (item?.raw ?? item?.sentence ?? '');
    const itemIso =
      typeof item === 'string' ? null : (item?.received_utc ?? item?.heardAtUtc ?? null);
    const heardAtMs = parseTimestampMs(itemIso, nowMs);

    const out = streamDecoder.push(raw);
    if (out.status === 'decoded' && out.message) {
      decodedCount += 1;
      if (heardAtMs >= nowMs - Math.max(0, ttlMs)) {
        const merged = mergeDecodedMessage(
          entriesByMmsi.get(out.message.mmsi),
          out.message,
          heardAtMs,
          stationId
        );
        entriesByMmsi.set(out.message.mmsi, merged);
        mutated = true;
      }
    } else if (out.status === 'checksum_failed') {
      checksumFailedCount += 1;
    } else if (out.status === 'unsupported') {
      unsupportedTypeCount += 1;
    } else if (out.status === 'malformed') {
      malformedCount += 1;
    }
  }

  if (pruneAndCap(nowMs, ttlMs, maxVessels)) {
    mutated = true;
  }

  if (mutated) {
    emitChange();
  }

  return {
    decodedCount,
    checksumFailedCount,
    malformedCount,
    unsupportedTypeCount,
    activeVesselCount: entriesByMmsi.size,
  };
}

export function clearHeardShips(): void {
  const hadData = entriesByMmsi.size > 0;
  entriesByMmsi.clear();
  streamDecoder.reset();
  if (hadData) {
    emitChange();
  } else {
    cachedSnapshot = EMPTY_SNAPSHOT;
  }
}

export async function refreshHeardShipsFromDesktop(opts: {
  fetcher?: DesktopStationFetcher;
  nowMs?: number;
  ttlMs?: number;
  maxVessels?: number;
} = {}): Promise<readonly LocalHeardShip[]> {
  const res = await fetchDesktopStationHeard(opts.fetcher);
  if (!res.ok) {
    return getHeardShipsSnapshot();
  }
  const nowMs = opts.nowMs ?? (res.fetched_at_utc ? parseTimestampMs(res.fetched_at_utc, Date.now()) : Date.now());
  ingestHeardNmeaSentences(res.sentences, {
    stationId: res.station_id,
    nowMs,
    ttlMs: opts.ttlMs,
    maxVessels: opts.maxVessels,
  });
  return getHeardShipsSnapshot();
}
