/**
 * "Which ship is yours?" (tek dünya Phase 5.2): a name, IMO or MMSI to one real ship, and where
 * it was last heard. Nothing is guessed: no position means the ship's position is unknown.
 */
import { AisVesselTrackReplySchema } from '../../contracts/aisHistory';
import { fold } from './ports';
import type { StageShip } from './ships';

/** A record from the shipped ship index; `mmsi` may be a dash when the index has none. */
export interface IndexedShip {
  readonly name: string;
  readonly imo: string;
  readonly mmsi?: string | null;
}

export interface ShipCandidate {
  readonly name: string;
  readonly imo: string | null;
  readonly mmsi: string | null;
  /** Set when the ship is reporting in the sea on screen now. */
  readonly live: StageShip | null;
}

const mmsiOf = (v: string | null | undefined) => (v && /^\d{9}$/.test(v) ? v : null);

/** Ships reporting now come first; the index adds those that are not in view, once each. */
export function shipCandidates(query: string, live: readonly StageShip[], index: readonly IndexedShip[], limit = 8): ShipCandidate[] {
  const q = fold(query).replace(/^imo\s*/, '');
  if (q.length < 2) return [];
  const seen: ShipCandidate[] = live
    .filter((s) => fold(s.name).includes(q) || s.mmsi.startsWith(q) || s.imo === q)
    .map((s) => ({ name: s.name, imo: s.imo, mmsi: s.mmsi, live: s }));
  for (const record of index) {
    const mmsi = mmsiOf(record.mmsi);
    if (seen.some((c) => (mmsi !== null && c.mmsi === mmsi) || c.imo === record.imo)) continue;
    const now = mmsi === null ? undefined : live.find((s) => s.mmsi === mmsi);
    seen.push({ name: record.name, imo: record.imo, mmsi, live: now ?? null });
  }
  return seen.slice(0, limit);
}

export type LastFix =
  | { readonly status: 'ok'; readonly lat: number; readonly lon: number; readonly observedUtc: string; readonly source: string }
  /** The record was read and holds nothing for this ship. */
  | { readonly status: 'none' }
  /** The record could not be read, which is not the same as holding nothing. */
  | { readonly status: 'unknown' };

/** The newest position CAELUS has recorded for this ship, up to eight days back. */
export async function fetchLastFix(mmsi: string, signal?: AbortSignal): Promise<LastFix> {
  try {
    const r = await fetch(`/api/v1/ais/track/${mmsi}?hours=192`, { signal });
    const reply = r.ok ? AisVesselTrackReplySchema.safeParse(await r.json()) : null;
    if (!reply?.success) return { status: 'unknown' };
    const last = reply.data.points.reduce<(typeof reply.data.points)[number] | null>((best, p) => (!best || p.observedUtc > best.observedUtc ? p : best), null);
    return last ? { status: 'ok', lat: last.lat, lon: last.lon, observedUtc: last.observedUtc, source: last.source } : { status: 'none' };
  } catch {
    return { status: 'unknown' };
  }
}

const ASKED_KEY = 'caelus.world.asked.v1';

export function wasAsked(): boolean {
  try {
    return window.localStorage.getItem(ASKED_KEY) === '1';
  } catch {
    return false;
  }
}

export function keepAsked(): void {
  try {
    window.localStorage.setItem(ASKED_KEY, '1');
  } catch {
    // The question is asked again next time.
  }
}
