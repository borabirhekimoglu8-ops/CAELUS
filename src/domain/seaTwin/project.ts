/**
 * Position projection for the sea twin (Task 13, Track A).
 *
 * A projection is only a guess until it is scored: every method here is measured against later AIS
 * fixes by scripts/sea-twin-batch.ts, and a horizon is shown only once its error band is measured.
 *
 * Methods, picked in this order:
 * - `stationary`: at anchor or moored (AIS nav status 1 or 5) or slower than 0.5 kn. Stays put.
 * - `route`: the AIS destination names a known port (UN/LOCODE). Moves along the marnet sea-lane
 *   route to that port at the reported speed and stops at the port.
 * - A moving ship with no course over ground is held where it is and labelled `stationary`, since
 *   no direction can be guessed; its error is scored in the `stationary` bucket.
 * - `dead_reckoning`: anything else. Moves along the course over ground at the reported speed
 *   (great-circle). It ignores land, which is part of what the error band measures.
 */

import { greatCircleNm, type SeaRoute } from '../voyage/seaRoute';

export interface TwinOrigin {
  mmsi: string;
  lat: number;
  lon: number;
  sogKn: number | null;
  cogDeg: number | null;
  navStatus: number | null;
  destination: string | null;
  /** When the AIS fix was reported, epoch ms. */
  tMs: number;
}

export type ProjectionMethod = 'stationary' | 'route' | 'dead_reckoning';

export interface ProjectedPosition {
  lat: number;
  lon: number;
  method: ProjectionMethod;
  /** UN/LOCODE the `route` method steered to. */
  destinationUnlocode?: string;
}

export interface PortPoint {
  unlocode: string;
  lat: number;
  lon: number;
}

export interface ProjectionContext {
  /** Looks a UN/LOCODE up. */
  portByLocode?: (code: string) => PortPoint | undefined;
  /** Sea-lane route between two points (SeaRouter.route). */
  route?: (from: { lat: number; lon: number }, to: { lat: number; lon: number }) => SeaRoute | null;
}

const EARTH_RADIUS_NM = 3440.065;
const STATIONARY_SOG_KN = 0.5;

export function isStationary(o: Pick<TwinOrigin, 'navStatus' | 'sogKn'>): boolean {
  if (o.navStatus === 1 || o.navStatus === 5) return true;
  return o.sogKn === null || o.sogKn < STATIONARY_SOG_KN;
}

/**
 * Pulls a UN/LOCODE out of an AIS destination field ("NLRTM", "NL RTM", "TRIST>NLRTM",
 * "NL RTM > BE ANR"). The last code wins, since free-text destinations list the next port last.
 */
export function parseDestinationLocode(destination: string | null | undefined, known: (code: string) => boolean): string | null {
  if (!destination) return null;
  const text = destination.toUpperCase().replace(/[^A-Z0-9>\- ]/g, ' ');
  const parts = text.split(/>|\bTO\b|=>/).map((s) => s.trim()).filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i--) {
    const compact = parts[i].replace(/[\s-]+/g, '');
    if (/^[A-Z]{2}[A-Z2-9]{3}$/.test(compact) && known(compact)) return compact;
    const m = parts[i].match(/\b([A-Z]{2})\s?-?\s?([A-Z2-9]{3})\b/);
    if (m && known(m[1] + m[2])) return m[1] + m[2];
  }
  return null;
}

/** Great-circle destination point from (lat, lon) on initial bearing `bearingDeg` after `distanceNm`. */
export function destinationPoint(lat: number, lon: number, bearingDeg: number, distanceNm: number): { lat: number; lon: number } {
  const toRad = Math.PI / 180;
  const d = distanceNm / EARTH_RADIUS_NM;
  const b = bearingDeg * toRad;
  const lat1 = lat * toRad;
  const lon1 = lon * toRad;
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b));
  const lon2 = lon1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  let lonDeg = lon2 / toRad;
  lonDeg = ((((lonDeg + 180) % 360) + 360) % 360) - 180;
  return { lat: lat2 / toRad, lon: lonDeg };
}

/** Point `distanceNm` along a [lon, lat] polyline; the last point if the line is shorter. */
export function walkPolyline(coords: ReadonlyArray<readonly [number, number]>, distanceNm: number): { lat: number; lon: number } {
  let left = distanceNm;
  for (let i = 1; i < coords.length; i++) {
    const [lon1, lat1] = coords[i - 1];
    const [lon2, lat2] = coords[i];
    const seg = greatCircleNm(lat1, lon1, lat2, lon2);
    if (seg >= left && seg > 0) {
      const f = left / seg;
      return { lat: lat1 + (lat2 - lat1) * f, lon: lon1 + (lon2 - lon1) * f };
    }
    left -= seg;
  }
  const [lon, lat] = coords[coords.length - 1];
  return { lat, lon };
}

/** Where `origin` is projected to be `hours` after its AIS fix. */
export function projectPosition(origin: TwinOrigin, hours: number, ctx: ProjectionContext = {}): ProjectedPosition {
  if (isStationary(origin) || hours <= 0) {
    return { lat: origin.lat, lon: origin.lon, method: 'stationary' };
  }
  const distanceNm = (origin.sogKn ?? 0) * hours;
  if (ctx.portByLocode && ctx.route) {
    const portByLocode = ctx.portByLocode;
    const code = parseDestinationLocode(origin.destination, (c) => portByLocode(c) !== undefined);
    const port = code ? portByLocode(code) : undefined;
    if (port) {
      const r = ctx.route({ lat: origin.lat, lon: origin.lon }, { lat: port.lat, lon: port.lon });
      if (r && r.coordinates.length >= 2) {
        const p = walkPolyline(r.coordinates, distanceNm);
        return { ...p, method: 'route', destinationUnlocode: port.unlocode };
      }
    }
  }
  if (origin.cogDeg === null) {
    return { lat: origin.lat, lon: origin.lon, method: 'stationary' };
  }
  return { ...destinationPoint(origin.lat, origin.lon, origin.cogDeg, distanceNm), method: 'dead_reckoning' };
}
