/**
 * The ships of the world (tek dünya Phase 2.4): the sea being looked at from `/world/ships`, on top
 * of the live Aegean and Marmara AIS endpoint.
 */
import { isValidImo } from '../../domain/company/shipFields';
import { reportedSize } from '../../naval/realShip/shipLook';
import { WorldShipsReplySchema, type WorldCell } from '../../contracts/worldData';
import { MAX_CELLS_ASKED, cellBBox, cellsForView, clipToCell, type ViewBox } from '../../domain/ais/worldGrid';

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
  /** The ship's AIS dimensions in metres, `null` when not sent. */
  readonly lengthM: number | null;
  readonly beamM: number | null;
  readonly draughtM: number | null;
  /** The AIS ship type code, `null` when not sent. */
  readonly shipType: number | null;
  /** As the crew typed it into AIS; `null` when not sent. */
  readonly destination: string | null;
  readonly imo: string | null;
}

export type StageShips =
  | {
      readonly status: 'ok';
      readonly coverage: 'world' | 'region';
      readonly ships: readonly StageShip[];
      /** Cells of the world reply; empty for the regional feed. */
      readonly cells: readonly WorldCell[];
      /** The Aegean and Marmara feed is in `ships` too. */
      readonly regional?: boolean;
      readonly fetchedAt: string;
    }
  | { readonly status: 'unknown' };

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const text = (v: unknown) => (typeof v === 'string' ? v : '');

/** What the regional endpoint writes when a ship sent no destination: not a destination. */
const PLACEHOLDERS = new Set(['SEABORNE TRANSIT', 'AEGEAN / MARMARA']);
/** Crews type the IMO number into AIS by hand: one that fails its check digit is not an IMO number. */
const imoOf = (v: unknown) => (typeof v === 'string' && isValidImo(v) ? v : null);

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
      ...reportedSize(v.length_m, v.beam_m),
      draughtM: positive(num(v.draught_m) ? v.draught_m : null),
      shipType: positive(num(v.ship_type_code) ? v.ship_type_code : null),
      destination: PLACEHOLDERS.has(text(v.destination)) ? null : text(v.destination) || null,
      imo: imoOf(v.imo),
    });
  }
  return { status: 'ok', coverage: 'region', ships, cells: [], fetchedAt: text(reply.fetched_at) };
}

const positive = (v: number | null) => (v !== null && v > 0 ? v : null);

/** A reply that does not meet the shared contract is unknown as a whole. */
export function parseWorldShips(body: unknown): StageShips {
  const reply = WorldShipsReplySchema.safeParse(body);
  if (!reply.success || !reply.data.ok) return { status: 'unknown' };
  const sources = new Map(reply.data.sources.map((s) => [s.id, s.label]));
  return {
    status: 'ok',
    coverage: 'world',
    cells: reply.data.cells,
    fetchedAt: reply.data.fetched_at_utc,
    ships: reply.data.ships
      .filter((s) => Math.abs(s.lat) <= 90 && Math.abs(s.lon) <= 180)
      .map((s) => ({
        mmsi: s.mmsi,
        name: s.name || `MMSI ${s.mmsi}`,
        lat: s.lat,
        lon: s.lon,
        sogKn: s.sog_kn,
        headingDeg: s.heading_deg ?? s.cog_deg,
        reportedAt: s.reported_utc,
        source: sources.get(s.source_id) ?? s.source_id,
        ...reportedSize(s.length_m, s.beam_m),
        draughtM: positive(s.draught_m),
        shipType: positive(s.ship_type),
        destination: s.destination || null,
        imo: imoOf(s.imo),
      })),
  };
}

async function read(url: string, parse: (body: unknown) => StageShips, signal?: AbortSignal): Promise<StageShips> {
  try {
    const r = await fetch(url, { headers: { Accept: 'application/json' }, signal });
    return r.ok ? parse(await r.json()) : { status: 'unknown' };
  } catch {
    return { status: 'unknown' };
  }
}

export const fetchRegionShips = (signal?: AbortSignal) => read('/api/v1/ais/aegean-marmara', parseStageShips, signal);

/**
 * The ships of one view, one request per 10° cell (`viewToAsk` gives the view). A cell that was not
 * asked or did not answer is listed as such; when none answered, the whole view is unknown.
 */
export async function fetchCellShips(view: ViewBox, signal?: AbortSignal): Promise<StageShips> {
  const cells = cellsForView(view);
  const replies = await Promise.all(
    cells.slice(0, MAX_CELLS_ASKED).map((c) => {
      const v = clipToCell(view, c);
      return read(`/api/v1/world/ships?bbox=${[v.west, v.south, v.east, v.north].join()}`, parseWorldShips, signal);
    })
  );
  const answered = replies.flatMap((r) => (r.status === 'ok' ? [r] : []));
  if (answered.length === 0) return { status: 'unknown' };
  const missing = cells.flatMap((c, i): WorldCell[] => {
    if (replies[i]?.status === 'ok') return [];
    const b = cellBBox(c);
    return [{ cell: c.id, bbox: [b.minLon, b.minLat, b.maxLon, b.maxLat], status: i < MAX_CELLS_ASKED ? 'error' : 'not_asked', ship_count: null, truncated: false }];
  });
  return {
    status: 'ok',
    coverage: 'world',
    ships: newestPerShip(answered.flatMap((r) => r.ships)),
    cells: [...answered.flatMap((r) => r.cells), ...missing],
    fetchedAt: answered.map((r) => r.fetchedAt).sort()[0]!,
  };
}

/** One ship per MMSI, the newest report winning. */
function newestPerShip(ships: readonly StageShip[]): StageShip[] {
  const byMmsi = new Map<string, StageShip>();
  for (const s of ships) {
    const known = byMmsi.get(s.mmsi);
    if (!known || Date.parse(s.reportedAt) > Date.parse(known.reportedAt)) byMmsi.set(s.mmsi, s);
  }
  return [...byMmsi.values()];
}

/** The view's ships on top of the regional feed; without the view's, the regional feed as it is. */
export function joinShips(region: StageShips | null, view: StageShips | null): StageShips | null {
  if (view?.status !== 'ok') return region;
  if (region?.status !== 'ok') return view;
  return { ...view, regional: true, ships: newestPerShip([...view.ships, ...region.ships]) };
}
