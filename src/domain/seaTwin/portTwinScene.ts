/**
 * Geometry for the 3D port twin (Task 13, Track A4), kept apart from three.js so it can be tested.
 *
 * Everything is laid out in metres on a flat local frame centred on the port box (east = +x,
 * north = -z, up = +y), which is accurate to well under a metre across a 75 km box.
 *
 * The time control reuses the future view: a ship moves to +h only with the error band that the
 * hourly accuracy loop measured for the port's area, that horizon and the ship's projection
 * method. Without a measured band it stays where it was seen, faded. The clock starts at the
 * snapshot's publish time, so each fix is projected by h plus its age at publish.
 */

import type { LatLonBox } from './areas';
import { horizonToleranceH, SEA_TWIN_HORIZONS_H, type SeaTwinAccuracy, type SeaTwinHorizon } from './accuracy';
import { bandFor, type ErrorBand } from './futureView';
import { projectPosition, type ProjectionMethod } from './project';
import type { PortTwinCategory, PortTwinShip, PortTwinSnapshot } from './portTwin';

export interface LocalFrame {
  lat0: number;
  lon0: number;
  mPerDegLat: number;
  mPerDegLon: number;
}

export function frameForBox(box: LatLonBox): LocalFrame {
  const lat0 = (box[0] + box[2]) / 2;
  const lon0 = (box[1] + box[3]) / 2;
  const phi = (lat0 * Math.PI) / 180;
  // WGS84 metres per degree at lat0.
  const mPerDegLat = 111_132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
  const mPerDegLon = 111_412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
  return { lat0, lon0, mPerDegLat, mPerDegLon };
}

/** [x east, z] in metres, with z = -north so that three.js's default camera looks north. */
export function toLocal(f: LocalFrame, lat: number, lon: number): [number, number] {
  return [(lon - f.lon0) * f.mPerDegLon, -(lat - f.lat0) * f.mPerDegLat];
}

export function boxSizeM(box: LatLonBox): { widthM: number; depthM: number } {
  const f = frameForBox(box);
  return { widthM: (box[3] - box[1]) * f.mPerDegLon, depthM: (box[2] - box[0]) * f.mPerDegLat };
}

export const CATEGORY_COLOR: Record<PortTwinCategory, string> = {
  tug: '#F97316',
  pilot: '#E11D48',
  tanker: '#A16207',
  cargo: '#2563EB',
  passenger: '#16A34A',
  service: '#0D9488',
  other: '#78716C',
};

/** Tugs and pilots are small, so the view marks them with a beacon. */
export const HIGHLIGHTED: ReadonlySet<PortTwinCategory> = new Set(['tug', 'pilot']);

export type ScrubbedShip =
  | {
      state: 'now' | 'projected';
      x: number;
      z: number;
      lengthM: number;
      beamM: number;
      /** Radians clockwise from north, or null to draw without direction. */
      headingRad: number | null;
      category: PortTwinCategory;
      lengthFromType: boolean;
      method: ProjectionMethod | null;
      band: ErrorBand | null;
      imo?: string | null;
    }
  | {
      state: 'faded';
      x: number;
      z: number;
      lengthM: number;
      beamM: number;
      headingRad: number | null;
      category: PortTwinCategory;
      lengthFromType: boolean;
      reason: 'not_measured' | 'fix_too_old';
      method: ProjectionMethod | null;
      imo?: string | null;
    };

export function beamFor(lengthM: number): number {
  return Math.min(64, Math.max(4, lengthM / 6.5));
}

const rad = (deg: number | null) => (deg === null ? null : (deg * Math.PI) / 180);

/** Horizons the port's area has measured; the twin's time control offers only these. */
export function twinHorizons(accuracy: Pick<SeaTwinAccuracy, 'measuredHorizons'> | null, area: string): SeaTwinHorizon[] {
  if (!accuracy) return [];
  const measured = accuracy.measuredHorizons[area] ?? [];
  return SEA_TWIN_HORIZONS_H.filter((h) => measured.includes(h));
}

/** Ships at the snapshot (horizonH 0) or moved to +horizonH with their measured band. */
export function scrubShips(
  snap: Pick<PortTwinSnapshot, 'box' | 'area' | 'ships'>,
  horizonH: 0 | SeaTwinHorizon,
  accuracy: Pick<SeaTwinAccuracy, 'buckets' | 'minSamplesToShow'> | null
): ScrubbedShip[] {
  const frame = frameForBox(snap.box);
  return snap.ships.map((s: PortTwinShip): ScrubbedShip => {
    const [x, z] = toLocal(frame, s.lat, s.lon);
    const base = {
      x,
      z,
      lengthM: s.lengthM,
      beamM: beamFor(s.lengthM),
      headingRad: rad(s.headingDeg),
      category: s.category,
      lengthFromType: s.lengthFromType,
      imo: s.imo ?? null,
    };
    if (horizonH === 0) return { state: 'now', ...base, method: null, band: null };
    const ageH = s.ageMin / 60;
    if (ageH > horizonToleranceH(horizonH)) return { state: 'faded', ...base, reason: 'fix_too_old', method: null };
    const p = projectPosition(
      { mmsi: '', lat: s.lat, lon: s.lon, sogKn: s.sogKn, cogDeg: s.cogDeg ?? null, navStatus: s.navStatus, destination: null, tMs: 0 },
      horizonH + ageH
    );
    const band = accuracy ? bandFor(accuracy, snap.area, horizonH, p.method) : null;
    if (!band) return { state: 'faded', ...base, reason: 'not_measured', method: p.method };
    const [px, pz] = toLocal(frame, p.lat, p.lon);
    const heading = p.method === 'dead_reckoning' && s.cogDeg !== null && s.cogDeg !== undefined ? rad(s.cogDeg) : base.headingRad;
    return { state: 'projected', ...base, x: px, z: pz, headingRad: heading, method: p.method, band };
  });
}

/** Corners of a ship's footprint, bow first, in local metres (for tests and outlines). */
export function footprint(s: Pick<ScrubbedShip, 'x' | 'z' | 'lengthM' | 'beamM' | 'headingRad'>): Array<[number, number]> {
  const h = s.headingRad ?? 0;
  // Unit vectors in local x/z for "ahead" (north-referenced, clockwise) and "starboard".
  const ax = Math.sin(h);
  const az = -Math.cos(h);
  const sx = Math.cos(h);
  const sz = Math.sin(h);
  const L = s.lengthM / 2;
  const B = s.beamM / 2;
  const pt = (a: number, b: number): [number, number] => [s.x + ax * a + sx * b, s.z + az * a + sz * b];
  return [pt(L, 0), pt(L * 0.7, B), pt(-L, B), pt(-L, -B), pt(L * 0.7, -B)];
}

export type OsmKind = 'quay' | 'pier' | 'breakwater' | 'berth' | 'anchorage' | 'basin' | 'coast';

/** Wall height per structure kind, metres (drawn, not measured). */
export const WALL_HEIGHT_M: Partial<Record<OsmKind, number>> = { quay: 8, pier: 5, breakwater: 10, coast: 3 };

export interface TwinGeometry {
  /** Vertical quads along quays, piers, breakwaters and coast: 4 corners each as [x, y, z]. */
  walls: Array<{ kind: OsmKind; quad: [number, number, number][] }>;
  /** Flat areas (anchorages, basins) as local rings. */
  areas: Array<{ kind: 'anchorage' | 'basin'; ring: Array<[number, number]>; name?: string }>;
  /** Berth markers: points or the midpoint of a berth line. */
  berths: Array<{ x: number; z: number; ref?: string }>;
  counts: Partial<Record<OsmKind, number>>;
}

interface GeoFeature {
  properties?: { kind?: string; name?: string; ref?: string } | null;
  geometry?: { type: string; coordinates: unknown } | null;
}

const KINDS: ReadonlySet<string> = new Set(['quay', 'pier', 'breakwater', 'berth', 'anchorage', 'basin', 'coast']);

/** The weekly OpenStreetMap file to drawable pieces. Unknown kinds and broken geometry are skipped. */
export function osmToTwinGeometry(box: LatLonBox, features: readonly GeoFeature[]): TwinGeometry {
  const frame = frameForBox(box);
  const out: TwinGeometry = { walls: [], areas: [], berths: [], counts: {} };
  const loc = (c: unknown): [number, number] | null =>
    Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number' ? toLocal(frame, c[1], c[0]) : null;
  const line = (cs: unknown): Array<[number, number]> => (Array.isArray(cs) ? cs.map(loc).filter((p): p is [number, number] => p !== null) : []);
  for (const f of features) {
    const kind = f.properties?.kind;
    if (!kind || !KINDS.has(kind) || !f.geometry) continue;
    const k = kind as OsmKind;
    const g = f.geometry;
    let used = false;
    if (k === 'berth') {
      let pts: Array<[number, number]> = [];
      if (g.type === 'Point') pts = line([g.coordinates]);
      else if (g.type === 'LineString') pts = line(g.coordinates);
      else if (g.type === 'Polygon' && Array.isArray(g.coordinates)) pts = line(g.coordinates[0]);
      if (pts.length) {
        const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
        const mz = pts.reduce((a, p) => a + p[1], 0) / pts.length;
        out.berths.push({ x: mx, z: mz, ref: f.properties?.ref });
        used = true;
      }
    } else if (k === 'anchorage' || k === 'basin') {
      const ring = g.type === 'Polygon' && Array.isArray(g.coordinates) ? line(g.coordinates[0]) : [];
      if (ring.length >= 4) {
        out.areas.push({ kind: k, ring, name: f.properties?.name });
        used = true;
      } else if (g.type === 'LineString' || g.type === 'Point') {
        // An anchorage mapped as a point or an open line still marks where ships wait.
        const pts = g.type === 'Point' ? line([g.coordinates]) : line(g.coordinates);
        if (pts.length && k === 'anchorage') {
          const [x, z] = pts[0];
          const r = 400;
          out.areas.push({ kind: k, ring: Array.from({ length: 17 }, (_, i) => [x + r * Math.cos((i * Math.PI) / 8), z + r * Math.sin((i * Math.PI) / 8)] as [number, number]), name: f.properties?.name });
          used = true;
        }
      }
    } else {
      const h = WALL_HEIGHT_M[k] ?? 4;
      const pts = g.type === 'LineString' ? line(g.coordinates) : g.type === 'Polygon' && Array.isArray(g.coordinates) ? line(g.coordinates[0]) : [];
      for (let i = 1; i < pts.length; i++) {
        const [x0, z0] = pts[i - 1];
        const [x1, z1] = pts[i];
        if (x0 === x1 && z0 === z1) continue;
        out.walls.push({ kind: k, quad: [[x0, 0, z0], [x1, 0, z1], [x1, h, z1], [x0, h, z0]] });
        used = true;
      }
    }
    if (used) out.counts[k] = (out.counts[k] ?? 0) + 1;
  }
  return out;
}

/** Class model in public/assets/models for a category, or null to keep the drawn hull. */
export type TwinClassModel = 'tanker' | 'cargo_general' | 'ropax' | 'hsc_catamaran' | 'offshore_tug';

export function classModelFor(category: PortTwinCategory, lengthM: number): TwinClassModel | null {
  switch (category) {
    case 'tanker':
      return 'tanker';
    case 'cargo':
      return 'cargo_general';
    case 'passenger':
      return lengthM < 60 ? 'hsc_catamaran' : 'ropax';
    case 'tug':
    case 'pilot':
    case 'service':
      return 'offshore_tug';
    default:
      // "Other" covers fishing boats, yachts, dredgers and more: no model fits, so it keeps its hull.
      return null;
  }
}

/** Yaw that turns a model whose bow points along +X to the ship's heading (clockwise from north). */
export function modelYaw(headingRad: number | null): number {
  return Math.PI / 2 - (headingRad ?? 0);
}

/** Up to `k` shown ships nearest to (x, z) within `maxM` metres: these get 3D models. */
export function nearestForModels(ships: readonly ScrubbedShip[], x: number, z: number, k: number, maxM: number): number[] {
  return ships
    .map((s, i) => ({ i, d: Math.hypot(s.x - x, s.z - z), faded: s.state === 'faded' }))
    .filter((e) => !e.faded && e.d <= maxM)
    .sort((a, b) => a.d - b.d)
    .slice(0, k)
    .map((e) => e.i);
}
