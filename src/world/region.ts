/**
 * What one view of the sea holds (tek dünya Phase 3.1): ships by what they are doing, the newest
 * report, and whether the feed looks there at all. Outside the feed, a count is unknown, never zero.
 */
import { viewToAsk } from '../services/viewShips';
import { cellsForView } from '../domain/ais/worldGrid';
import type { WorldCell } from '../contracts/worldData';
import type { StageShip, StageShips } from './data/ships';
import { WAITING_BELOW_KN } from './layers/hull';

export interface Box {
  readonly west: number;
  readonly south: number;
  readonly east: number;
  readonly north: number;
}

/** The area of `/api/v1/ais/aegean-marmara`. */
export const REGION_FEED_BOX: Box = { west: 23, south: 35, east: 30, north: 41.6 };

export type ShipState = 'moving' | 'waiting' | 'unknown';

export const shipState = (ship: StageShip): ShipState =>
  ship.sogKn === null ? 'unknown' : ship.sogKn < WAITING_BELOW_KN ? 'waiting' : 'moving';

/** A view whose west edge is greater than its east edge crosses the date line. */
const spans = (box: Box): ReadonlyArray<readonly [number, number]> => {
  if (box.east - box.west >= 360) return [[-180, 180]];
  const wrap = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180;
  const west = wrap(box.west);
  const east = wrap(box.east);
  return west <= east ? [[west, east]] : [[west, 180], [-180, east]];
};

export const inside = (box: Box, lon: number, lat: number) =>
  lat >= box.south && lat <= box.north && spans(box).some(([w, e]) => lon >= w && lon <= e);

export type Seen = 'all' | 'part' | 'none';

/** How much of the view the feed looks at. The world feed says so cell by cell instead. */
export function seenBy(view: Box, coverage: 'world' | 'region', feed: Box = REGION_FEED_BOX): Seen {
  if (coverage === 'world') return 'all';
  const overlaps = view.south < feed.north && view.north > feed.south && spans(view).some(([w, e]) => w < feed.east && e > feed.west);
  if (!overlaps) return 'none';
  const contained = view.south >= feed.south && view.north <= feed.north && spans(view).every(([w, e]) => w >= feed.west && e <= feed.east);
  return contained ? 'all' : 'part';
}

/** How much of the view the world cells answered for: a cell not asked, cut or failed is not seen. */
function answeredBy(view: Box, cells: readonly WorldCell[]): Seen {
  const ask = viewToAsk(view);
  const wanted = ask ? cellsForView(ask).map((c) => c.id) : [];
  const got = cells.filter((c) => wanted.includes(c.cell) && (c.status === 'seen' || c.status === 'no_reports'));
  if (got.length === 0) return 'none';
  return got.filter((c) => !c.truncated).length === wanted.length ? 'all' : 'part';
}

const RANK: Record<Seen, number> = { none: 0, part: 1, all: 2 };

function feedSees(view: Box, feed: Extract<StageShips, { status: 'ok' }>): Seen {
  if (feed.coverage === 'region') return seenBy(view, 'region');
  const world = answeredBy(view, feed.cells);
  const region = feed.regional ? seenBy(view, 'region') : 'none';
  return RANK[region] > RANK[world] ? region : world;
}

export interface RegionCounts {
  readonly seen: Seen;
  readonly ships: readonly StageShip[];
  readonly moving: number;
  readonly waiting: number;
  readonly unknown: number;
  /** Newest report among the ships in view, or `null`. */
  readonly newest: string | null;
}

export function regionCounts(view: Box, feed: Extract<StageShips, { status: 'ok' }>): RegionCounts {
  const ships = feed.ships.filter((s) => inside(view, s.lon, s.lat));
  const count = (state: ShipState) => ships.filter((s) => shipState(s) === state).length;
  return {
    seen: feedSees(view, feed),
    ships,
    moving: count('moving'),
    waiting: count('waiting'),
    unknown: count('unknown'),
    newest: ships.reduce<string | null>((best, s) => (s.reportedAt && (!best || s.reportedAt > best) ? s.reportedAt : best), null),
  };
}

/** The world cells that touch the view, for their own one-line states. */
export const cellsInView = <T extends { readonly bbox: readonly [number, number, number, number] }>(view: Box, cells: readonly T[]): T[] =>
  cells.filter(({ bbox: [west, south, east, north] }) => south < view.north && north > view.south && spans(view).some(([w, e]) => west < e && east > w));
