/**
 * Live ships in the part of the sea the map is showing, from `/api/v1/world/ships`.
 *
 * The state says what the source knows about this view, so an empty map is never read as an empty
 * sea: `none` = asked, no ship reported here (no traffic or no receiver); `part` = only some of the
 * view was asked or the list was cut; `too_wide` = zoom in first; `unknown` = no answer.
 */
import type { WorldShip, WorldShipsReply } from '../contracts/worldData';
import { MAX_CELLS_ASKED, cellsForView, clipToCell, parseView, type ViewBox } from '../domain/ais/worldGrid';
import type { LiveAisVesselTarget } from './liveMaritimeFeeds';

export type ViewCoverage = 'full' | 'part' | 'none' | 'too_wide' | 'unknown';

export interface ViewShips {
  readonly coverage: ViewCoverage;
  readonly vessels: readonly LiveAisVesselTarget[];
}

const wrapLon = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180;

/** The view to ask for, or `null` when it is too wide to list ships for. `b` may run past ±180. */
export function viewToAsk(b: ViewBox): ViewBox | null {
  const south = Math.max(-90, b.south);
  const north = Math.min(90, b.north);
  if (![b.west, b.east, south, north].every(Number.isFinite)) return null;
  if (b.east <= b.west || b.east - b.west >= 360) return null;
  // Rounded outwards to a tenth of a degree, so small pans reuse the browser's cached reply.
  const out = [wrapLon(Math.floor(b.west * 10) / 10), Math.max(-90, Math.floor(south * 10) / 10), wrapLon(Math.ceil(b.east * 10) / 10), Math.min(90, Math.ceil(north * 10) / 10)];
  const [w, s, e, n] = out.map((v) => Number(v.toFixed(1)));
  const parsed = parseView([w, s, e, n].join());
  return parsed.ok ? parsed.view : null;
}

/** AIS ship type (ITU-R M.1371) as the class names the map's 3D models use. */
export function shipTypeLabel(code: number | null): string {
  if (code === null) return 'UNKNOWN';
  if (code >= 40 && code <= 49) return 'HSC / FAST FERRY';
  if (code === 31 || code === 32 || code === 52) return 'TUG';
  if (code >= 60 && code <= 69) return 'PASSENGER / RO-PAX';
  if (code >= 70 && code <= 79) return 'CARGO';
  if (code >= 80 && code <= 89) return 'TANKER';
  return 'UNKNOWN';
}

function toTarget(s: WorldShip, source: { label: string; url: string }, fetchedAt: string): LiveAisVesselTarget {
  const heading = s.heading_deg ?? s.cog_deg;
  return {
    id: `${s.source_id}-${s.mmsi}`,
    imo: s.imo ?? '',
    mmsi: s.mmsi,
    name: s.name || `MMSI ${s.mmsi}`,
    vessel_type: shipTypeLabel(s.ship_type),
    lat: s.lat,
    lon: s.lon,
    sog_knots: s.sog_kn ?? 0,
    sog_known: s.sog_kn !== null,
    cog_deg: s.cog_deg ?? 0,
    heading_deg: heading ?? 0,
    heading_source: s.heading_deg !== null ? 'true_heading' : s.cog_deg !== null ? 'cog' : 'unknown',
    destination: s.destination ?? '',
    colreg_status: s.sog_kn === null ? '—' : s.sog_kn > 0.5 ? 'UNDERWAY_USING_ENGINE' : 'AT_ANCHOR_OR_MOORED',
    // 15 is AIS for "not defined".
    nav_status: s.nav_status ?? 15,
    source_mode: s.freshness === 'live' ? 'CANLI AIS' : 'STALE AIS',
    source_id: s.source_id,
    source_name: source.label,
    source_url: source.url,
    fetched_at: fetchedAt,
    reported_at_utc: s.reported_utc,
    freshness: s.freshness,
    stale: s.freshness === 'stale',
    estimated: false,
    sha256: '',
  };
}

export function readWorldReply(body: unknown): ViewShips {
  const reply = body as WorldShipsReply | null;
  if (!reply || reply.ok !== true || !Array.isArray(reply.ships) || !Array.isArray(reply.cells)) {
    return { coverage: 'unknown', vessels: [] };
  }
  const sources = new Map(reply.sources.map((s) => [s.id, s]));
  const vessels = reply.ships.map((s) =>
    toTarget(s, sources.get(s.source_id) ?? { label: s.source_id, url: '' }, reply.fetched_at_utc)
  );
  const whole = reply.cells.every((c) => (c.status === 'seen' || c.status === 'no_reports') && !c.truncated);
  return { coverage: !whole ? 'part' : vessels.length > 0 ? 'full' : 'none', vessels };
}

/** What several parts say together: anything short of everything is `part`. */
export function joinParts(parts: readonly ViewShips[], notAsked: number): ViewShips {
  const vessels = mergeVessels([], parts.flatMap((p) => p.vessels));
  if (parts.every((p) => p.coverage === 'unknown')) return { coverage: 'unknown', vessels: [] };
  const whole = notAsked === 0 && parts.every((p) => p.coverage === 'full' || p.coverage === 'none');
  return { coverage: !whole ? 'part' : vessels.length > 0 ? 'full' : 'none', vessels };
}

/** One request per 10° cell: a busy sea is a megabyte of reports, and the free plan limits each request. */
export async function fetchViewShips(bounds: ViewBox, signal?: AbortSignal): Promise<ViewShips> {
  const view = viewToAsk(bounds);
  if (!view) return { coverage: 'too_wide', vessels: [] };
  const cells = cellsForView(view);
  const asked = cells.slice(0, MAX_CELLS_ASKED);
  const parts = await Promise.all(asked.map((c) => fetchPart(clipToCell(view, c), signal)));
  return joinParts(parts, cells.length - asked.length);
}

async function fetchPart(v: ViewBox, signal?: AbortSignal): Promise<ViewShips> {
  const bbox = [v.west, v.south, v.east, v.north].join();
  try {
    const r = await fetch(`/api/v1/world/ships?bbox=${bbox}`, { headers: { Accept: 'application/json' }, signal });
    return r.ok ? readWorldReply(await r.json()) : { coverage: 'unknown', vessels: [] };
  } catch {
    return { coverage: 'unknown', vessels: [] };
  }
}

/** One ship per MMSI, the newest report winning. */
export function mergeVessels(
  base: readonly LiveAisVesselTarget[],
  view: readonly LiveAisVesselTarget[]
): LiveAisVesselTarget[] {
  const byMmsi = new Map(base.map((v) => [v.mmsi || v.id, v]));
  for (const v of view) {
    const known = byMmsi.get(v.mmsi);
    if (!known || (v.reported_at_utc ?? '') >= (known.reported_at_utc ?? '')) byMmsi.set(v.mmsi, v);
  }
  return [...byMmsi.values()];
}
