/**
 * The ships of the stage (tek dünya Phase 1.6): the live Aegean and Marmara AIS endpoint. The
 * worldwide `/world/ships` contract is prompt 32's; this client is replaced by it when it lands.
 */

export interface StageShip {
  readonly mmsi: string;
  readonly name: string;
  readonly lat: number;
  readonly lon: number;
  /** `null` when the feed gives no speed above zero: it does not tell "stopped" from "not sent". */
  readonly sogKn: number | null;
  /** Where the bow points; `null` when neither heading nor course was sent. */
  readonly headingDeg: number | null;
  /** When the ship reported this position, ISO 8601. */
  readonly reportedAt: string;
  readonly source: string;
}

export type StageShips =
  | { readonly status: 'ok'; readonly ships: readonly StageShip[]; readonly fetchedAt: string }
  | { readonly status: 'unknown' };

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const text = (v: unknown) => (typeof v === 'string' ? v : '');

export function parseStageShips(body: unknown): StageShips {
  const reply = body as { ok?: unknown; fetched_at?: unknown; vessels?: unknown } | null;
  if (!reply || reply.ok !== true || !Array.isArray(reply.vessels)) return { status: 'unknown' };
  const ships: StageShip[] = [];
  for (const v of reply.vessels as Array<Record<string, unknown>>) {
    const { lat, lon } = v;
    if (!text(v.mmsi) || !num(lat) || !num(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    ships.push({
      mmsi: text(v.mmsi),
      name: text(v.name) || `MMSI ${text(v.mmsi)}`,
      lat,
      lon,
      sogKn: num(v.sog_knots) && v.sog_knots > 0 ? v.sog_knots : null,
      headingDeg: v.heading_source !== 'unknown' && num(v.heading_deg) ? v.heading_deg : null,
      reportedAt: text(v.reported_at_utc),
      source: text(v.source_name),
    });
  }
  return { status: 'ok', ships, fetchedAt: text(reply.fetched_at) };
}

export async function fetchStageShips(signal?: AbortSignal): Promise<StageShips> {
  try {
    const r = await fetch('/api/v1/ais/aegean-marmara', { headers: { Accept: 'application/json' }, signal });
    return r.ok ? parseStageShips(await r.json()) : { status: 'unknown' };
  } catch {
    return { status: 'unknown' };
  }
}
