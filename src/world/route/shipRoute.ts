/**
 * The way one ship has ahead of it: the sea route to the port it reports, and the wave height the
 * model gives at each point for the hour the ship would be there at its reported speed. The route
 * is a planning estimate, not for navigation. What is not known stays `null`.
 */
import type { WaveGridFile } from '../../domain/seaLayers/grid';
import { parseDestinationLocode, type PortPoint, type ProjectionContext } from '../../domain/seaTwin/project';
import { greatCircleNm } from '../../domain/voyage/seaRoute';
import { stepNear, waveHeightAt } from '../data/seaGrid';
import type { StageShip } from '../data/ships';
import { WAITING_BELOW_KN } from '../layers/hull';
import { windBracket } from '../layers/wind';

export interface RoutePoint {
  /** Unwrapped, so a route over the date line has no jump; may lie outside -180..180. */
  readonly lon: number;
  readonly lat: number;
  readonly nm: number;
  readonly atMs: number;
  /** `null` past the end of the forecast, or where the model has no value (close to land). */
  readonly waveM: number | null;
}

export interface ShipRoute {
  readonly unlocode: string;
  readonly distanceNm: number;
  readonly arrivalMs: number;
  readonly points: readonly RoutePoint[];
}

/** Why no route is drawn. */
export type NoRoute = 'no_destination' | 'port_not_read' | 'not_moving' | 'speed_unknown' | 'no_sea_way';

/** A sea network that ends further than this from the ship or the port does not lead there. */
export const JOIN_MAX_NM = 60;
/** Samples along the way, on top of the route's own corners. */
const SAMPLES = 96;
const HOUR_MS = 3_600_000;

/** Wave height at a place and time, mixed in metres between two model steps; `null` when not known. */
export function waveAt(file: WaveGridFile, lon: number, lat: number, atMs: number): number | null {
  const times = file.steps.map((s) => s.valid_utc);
  const between = windBracket(times, atMs);
  if (!between) {
    const near = stepNear(times, atMs);
    return near === null ? null : waveHeightAt(file, near, lon, lat);
  }
  const a = waveHeightAt(file, between.from, lon, lat);
  const b = waveHeightAt(file, between.to, lon, lat);
  return a === null || b === null ? null : a + (b - a) * between.part;
}

/** The port a ship says it is heading for. Of "TRGEM>TRAMB" only the last leg counts: the first is where it was. */
export function destinationCode(destination: string | null, known: (code: string) => boolean): string | null {
  const last = destination?.split('>').map((s) => s.trim()).filter(Boolean).at(-1) ?? null;
  return parseDestinationLocode(last, known);
}

/** How much of the way's beginning may be cut where the ship is already past it. */
const PAST_NM = 60;

/**
 * The network starts at its nearest corner, which may lie behind the ship. The ship joins at the
 * nearest point of the first stretch of the line instead, so the way never begins with a turn back.
 */
export function joinAhead(line: ReadonlyArray<readonly [number, number]>): Array<readonly [number, number]> {
  const [ship, ...lane] = line;
  if (!ship || lane.length < 2) return [...line];
  const east = Math.cos((ship[1] * Math.PI) / 180);
  const flat = ([lon, lat]: readonly [number, number]) => [(lon - ship[0] - 360 * Math.round((lon - ship[0]) / 360)) * east, lat - ship[1]] as const;
  let best = { away: Infinity, next: 1, at: lane[0]! };
  let gone = 0;
  for (let i = 1; i < lane.length && gone <= PAST_NM; i++) {
    const [ax, ay] = flat(lane[i - 1]!);
    const [bx, by] = flat(lane[i]!);
    const [dx, dy] = [bx - ax, by - ay];
    const k = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    const away = Math.hypot(ax + dx * k, ay + dy * k);
    if (away < best.away) best = { away, next: i, at: [ship[0] + (ax + dx * k) / east, ship[1] + ay + dy * k] };
    gone += Math.hypot(dx, dy) * 60;
  }
  return [ship, best.at, ...lane.slice(best.next)];
}

/** Corners and even steps of a line, each with its distance from the start. */
function along(line: ReadonlyArray<readonly [number, number]>): Array<{ lon: number; lat: number; nm: number }> {
  const corners: Array<{ lon: number; lat: number; nm: number }> = [];
  for (const [lon, lat] of line) {
    const before = corners.at(-1);
    if (!before) {
      corners.push({ lon, lat, nm: 0 });
      continue;
    }
    const near = lon - 360 * Math.round((lon - before.lon) / 360);
    corners.push({ lon: near, lat, nm: before.nm + greatCircleNm(before.lat, before.lon, lat, near) });
  }
  const gap = corners.at(-1)!.nm / SAMPLES;
  const points = [corners[0]!];
  for (let i = 1; i < corners.length; i++) {
    const [a, b] = [corners[i - 1]!, corners[i]!];
    const parts = gap > 0 ? Math.max(1, Math.ceil((b.nm - a.nm) / gap)) : 1;
    for (let p = 1; p <= parts; p++) {
      const k = p / parts;
      points.push({ lon: a.lon + (b.lon - a.lon) * k, lat: a.lat + (b.lat - a.lat) * k, nm: a.nm + (b.nm - a.nm) * k });
    }
  }
  return points;
}

/** The port a ship under way is heading for, or why no way to it can be drawn. */
export function portAhead(ship: Pick<StageShip, 'sogKn' | 'destination'>, sea: ProjectionContext): PortPoint | NoRoute {
  if (!ship.destination) return 'no_destination';
  if (ship.sogKn === null) return 'speed_unknown';
  if (ship.sogKn < WAITING_BELOW_KN) return 'not_moving';
  const code = destinationCode(ship.destination, (c) => sea.portByLocode?.(c) !== undefined);
  return (code && sea.portByLocode?.(code)) || 'port_not_read';
}

export function shipRoute(
  ship: Pick<StageShip, 'lat' | 'lon' | 'sogKn' | 'destination' | 'reportedAt'>,
  sea: ProjectionContext,
  waves: WaveGridFile | null
): ShipRoute | NoRoute {
  const port = portAhead(ship, sea);
  if (typeof port === 'string') return port;
  const startMs = Date.parse(ship.reportedAt);
  const way = sea.route?.({ lat: ship.lat, lon: ship.lon }, { lat: port.lat, lon: port.lon });
  if (!way || way.coordinates.length < 2 || way.joinStartNm > JOIN_MAX_NM || way.joinEndNm > JOIN_MAX_NM || !Number.isFinite(startMs)) return 'no_sea_way';
  const knots = ship.sogKn!;
  // A line that already starts at the ship is kept whole: a short cut to a later stretch could cross land.
  const points = along(way.joinStartNm > 0 ? joinAhead(way.coordinates) : way.coordinates).map((p): RoutePoint => {
    const atMs = startMs + (p.nm / knots) * HOUR_MS;
    return { ...p, atMs, waveM: waves ? waveAt(waves, p.lon, p.lat, atMs) : null };
  });
  const end = points.at(-1)!;
  return { unlocode: port.unlocode, distanceNm: end.nm, arrivalMs: end.atMs, points };
}

/** The highest wave the forecast gives on the way, `null` when it gives none. */
export const highestOn = (route: ShipRoute): (RoutePoint & { readonly waveM: number }) | null =>
  route.points.reduce<(RoutePoint & { waveM: number }) | null>((best, p) => (p.waveM !== null && (!best || p.waveM > best.waveM) ? { ...p, waveM: p.waveM } : best), null);
