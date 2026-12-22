/**
 * The 24 chokepoints of the world (tek dünya Phase 2.5): their fixed places, and the IMF
 * PortWatch daily transits when the feed has them. A transit count is an estimate from satellite
 * AIS; a strait without one is `null`, never zero.
 */
import { PORTWATCH_24_CHOKEPOINTS } from '../../domain/portwatch/portwatch';

export interface Strait {
  readonly id: string;
  readonly name: string;
  readonly lat: number;
  readonly lon: number;
  /** Mean daily transits over the last 7 days with data, `null` when not known. */
  readonly daily: number | null;
  /** The last day the feed covers, `YYYY-MM-DD`. */
  readonly date: string | null;
  readonly disruption: 'drop' | 'surge' | null;
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** Every strait is always listed; the reply only adds what it really knows. */
export function parseStraits(body: unknown): readonly Strait[] {
  const rows = (body as { chokepoints?: unknown } | null)?.chokepoints;
  const byId = new Map<unknown, Record<string, unknown>>(
    Array.isArray(rows) ? (rows as Record<string, unknown>[]).map((r) => [r?.portid, r]) : []
  );
  return PORTWATCH_24_CHOKEPOINTS.map((place) => {
    const row = byId.get(place.portid);
    const date = typeof row?.latestDate === 'string' ? row.latestDate : null;
    const daily = date && num(row?.avg7d) ? row.avg7d : null;
    const direction = row?.disruptionDirection;
    return {
      id: place.slug,
      name: place.name,
      lat: place.lat,
      lon: place.lon,
      daily,
      date: daily === null ? null : date,
      disruption: daily !== null && row?.disruption === true && (direction === 'drop' || direction === 'surge') ? direction : null,
    };
  });
}

export async function fetchStraits(signal?: AbortSignal): Promise<readonly Strait[]> {
  try {
    const r = await fetch('/api/v1/traffic/chokepoints', { headers: { Accept: 'application/json' }, signal });
    return parseStraits(r.ok ? await r.json() : null);
  } catch {
    return parseStraits(null);
  }
}
