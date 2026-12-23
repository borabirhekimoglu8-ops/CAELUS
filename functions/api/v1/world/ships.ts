/**
 * CAELUS: ships wherever the user looks (`GET /api/v1/world/ships?bbox=west,south,east,north`).
 *
 * - The view is cut into fixed 10° cells. At most four are asked, nearest the centre first; the rest
 *   come back as `not_asked`, never as empty sea.
 * - A cell's answer is cached for a minute under the cell, so people looking at the same sea share
 *   it. Outside calls count against the site-wide Open Waters budget.
 * - `no_reports` (the source answered with no ship: no traffic, or no receiver) and `error` (the
 *   source did not answer) are different states. Nothing is interpolated or estimated.
 *
 * Terms: Open Waters is free for CAELUS before revenue only (docs/ais-sources.md).
 */
import { jsonResponse, type D1DatabaseLike, type PagesContext } from '../../_shared';
import { guardedFetchJson, type UpstreamGuardDeps } from '../../_upstream_guard';
import type { WorldCell, WorldShip, WorldShipsReply, WorldSource } from '../../../../src/contracts/worldData';
import {
  OPENWATERS_BASE_URL,
  TokenBucket,
  classifyPositionFreshness,
  createCaelusNetworkProvider,
  createDigitrafficProvider,
  createKystverketProvider,
  createOpenWatersProvider,
  routeAisPositions,
  type AisProvider,
} from '../ais/_providers';
import { MAX_CELLS_ASKED, cellBBox, cellsForView, inView, parseView, type GridCell } from '../../../../src/domain/ais/worldGrid';

/** Kept per cell: the busiest 10° squares hold a few thousand ships. */
export const MAX_SHIPS_PER_CELL = 3000;
/** Sent per reply, so a phone is not handed several megabytes. */
export const MAX_SHIPS_PER_REPLY = 2000;
const FRESH_SEC = 60;
const STALE_SEC = 600;
const TIMEOUT_MS = 6000;

/** A ship as cached; its freshness is worked out when it is served. */
type CellShip = Omit<WorldShip, 'freshness'>;
interface CellAnswer {
  ships: CellShip[];
  truncated: boolean;
}

const SOURCES: Record<string, Pick<WorldSource, 'label' | 'url' | 'licence'>> = {
  openwaters: {
    label: 'Open Waters AIS',
    url: 'https://openwaters.io/ais/',
    licence: 'Free before revenue; each contributing source keeps its own terms',
  },
  'caelus-network': {
    label: 'CAELUS receiver network',
    url: 'https://app.caelusmaritime.dev/api/v1/network/coverage',
    licence: 'CAELUS',
  },
  digitraffic: { label: 'Fintraffic Digitraffic AIS', url: 'https://www.digitraffic.fi/en/marine-traffic/', licence: 'CC BY 4.0' },
  kystverket: { label: 'Kystverket AIS', url: 'https://kystdatahuset.kystverket.no', licence: 'NLOD 2.0' },
};

export interface WorldShipsDeps {
  fetchFn?: typeof fetch;
  nowFn?: () => number;
  db?: D1DatabaseLike;
  guard?: Partial<UpstreamGuardDeps>;
}

/** Asks the sources for one cell; `null` when none of them answered. */
async function askCell(cell: GridCell, deps: WorldShipsDeps): Promise<CellAnswer | null> {
  const bbox = cellBBox(cell);
  let answered = false;
  let truncated = false;
  const openWaters = createOpenWatersProvider({
    fetchFn: deps.fetchFn,
    maxVessels: MAX_SHIPS_PER_CELL,
    // The site-wide budget in `guardedFetchJson` already covers this call.
    tokenBucket: new TokenBucket(1, 1),
    onAnswer: (a) => {
      answered = true;
      truncated = a.truncated;
    },
  });
  const network = createCaelusNetworkProvider({ db: deps.db, nowFn: deps.nowFn });
  const route = (providers: AisProvider[]) =>
    routeAisPositions({ bbox }, { providers, timeoutMs: TIMEOUT_MS, nowFn: deps.nowFn });

  let routed = await route([network, openWaters]);
  if (!answered) {
    // Open Waters already carries both national feeds, so they are asked only when it is down.
    routed = await route([
      network,
      createDigitrafficProvider({ fetchFn: deps.fetchFn, nowFn: deps.nowFn, maxVessels: MAX_SHIPS_PER_CELL }),
      createKystverketProvider({ fetchFn: deps.fetchFn, maxVessels: MAX_SHIPS_PER_CELL }),
    ]);
    if (routed.positions.length === 0) return null;
    // Only part of the cell can be seen this way.
    truncated = true;
  }
  return {
    truncated,
    ships: routed.positions.map((p) => ({
      mmsi: p.mmsi,
      imo: p.imo,
      name: p.name,
      lat: p.lat,
      lon: p.lon,
      sog_kn: p.sogKn,
      cog_deg: p.cogDeg,
      heading_deg: p.headingDeg,
      nav_status: p.navStatus,
      ship_type: p.shipType,
      length_m: p.lengthM ?? null,
      beam_m: p.beamM ?? null,
      draught_m: p.draughtM ?? null,
      destination: p.destination ?? null,
      reported_utc: p.reportedAtUtc,
      source_id: p.source,
    })),
  };
}

type Built = { ok: true; reply: WorldShipsReply } | { ok: false; error: string };

export async function buildWorldShips(bboxRaw: string | null, deps: WorldShipsDeps = {}): Promise<Built> {
  const parsed = parseView(bboxRaw);
  if (!parsed.ok) return parsed;
  const { view } = parsed;
  const nowMs = (deps.nowFn ?? Date.now)();
  const grid = cellsForView(view);

  const asked = await Promise.all(
    grid.slice(0, MAX_CELLS_ASKED).map(async (cell) => ({
      cell,
      result: await guardedFetchJson<CellAnswer>(`${OPENWATERS_BASE_URL}?world-cell=${cell.id}`, () => askCell(cell, deps), {
        freshSec: FRESH_SEC,
        staleSec: STALE_SEC,
        deps: deps.guard,
      }),
    }))
  );

  const newest = new Map<string, WorldShip>();
  const answeredCells = new Map<string, WorldCell>();
  const place = (c: GridCell): Pick<WorldCell, 'cell' | 'bbox'> => {
    const b = cellBBox(c);
    return { cell: c.id, bbox: [b.minLon, b.minLat, b.maxLon, b.maxLat] };
  };
  for (const { cell, result } of asked) {
    if (!result.data) {
      const status = result.state === 'rate_limited' ? 'not_asked' : 'error';
      answeredCells.set(cell.id, { ...place(cell), status, ship_count: null, truncated: false });
      continue;
    }
    let count = 0;
    for (const ship of result.data.ships) {
      const { freshness } = classifyPositionFreshness(ship.reported_utc, nowMs);
      if (freshness === 'expired') continue;
      count += 1;
      if (!inView(ship.lat, ship.lon, view)) continue;
      const known = newest.get(ship.mmsi);
      if (!known || ship.reported_utc > known.reported_utc) newest.set(ship.mmsi, { ...ship, freshness });
    }
    answeredCells.set(cell.id, {
      ...place(cell),
      status: count > 0 ? 'seen' : 'no_reports',
      ship_count: count,
      truncated: result.data.truncated,
    });
  }

  let ships = [...newest.values()];
  if (ships.length > MAX_SHIPS_PER_REPLY) {
    // Ships with an IMO number first, then the moving ones: those are the ones a user can open.
    const rank = (s: WorldShip) => (s.imo ? 2 : 0) + ((s.sog_kn ?? 0) > 0.5 ? 1 : 0);
    ships = ships.sort((a, b) => rank(b) - rank(a) || (a.mmsi < b.mmsi ? -1 : 1)).slice(0, MAX_SHIPS_PER_REPLY);
    for (const c of answeredCells.values()) if (c.status === 'seen') c.truncated = true;
  }

  const answers = asked.filter((a) => a.result.data);
  const failed = asked.find((a) => !a.result.data);
  const stale = answers.some((a) => a.result.state === 'stale');
  // The oldest fetch in the reply: no part of it is older than this says.
  const fetchedAt = answers.map((a) => a.result.fetchedAt ?? '').sort()[0] || null;
  const reason = !failed ? null : failed.result.state === 'rate_limited' ? 'RATE_LIMITED' : 'UPSTREAM_DOWN';
  const ids = new Set(ships.map((s) => s.source_id));
  // Open Waters is the source asked first; it is listed even when it gave nothing.
  ids.add('openwaters');
  const sources: WorldSource[] = [...ids].map((id) => {
    const observed = ships.reduce<string | null>(
      (best, s) => (s.source_id === id && (!best || s.reported_utc > best) ? s.reported_utc : best),
      null
    );
    // Ships only from the stand-in feeds mean Open Waters itself did not answer.
    const reached = observed !== null || (answers.length > 0 && !ids.has('digitraffic') && !ids.has('kystverket'));
    const meta = SOURCES[id] ?? { label: id, url: 'https://openwaters.io/ais/', licence: 'unknown' };
    return {
      id,
      ...meta,
      observed_utc: observed,
      fetched_utc: reached ? fetchedAt : null,
      stale: reached && stale,
      status: !reached ? 'unknown' : stale ? 'stale' : 'ok',
      reason: !reached ? (reason ?? 'UPSTREAM_DOWN') : reason,
    };
  });

  return {
    ok: true,
    reply: {
      ok: answers.length > 0,
      ships,
      cells: grid.map((c) => answeredCells.get(c.id) ?? { ...place(c), status: 'not_asked', ship_count: null, truncated: false }),
      sources,
      fetched_at_utc: new Date(nowMs).toISOString(),
    },
  };
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const built = await buildWorldShips(new URL(context.request.url).searchParams.get('bbox'), { db: context.env?.DB });
  if (!built.ok) return jsonResponse({ ok: false, error: built.error }, 400);
  return jsonResponse(built.reply, 200, {
    'Cache-Control': built.reply.ok ? 'public, max-age=30' : 'no-store',
  });
}
