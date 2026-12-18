/**
 * Future view for the sea twin (Task 13, Track A2), behind `sea_twin_beta`.
 *
 * Turns live AIS targets into projected positions at a horizon, each with the error band that the
 * hourly accuracy loop measured for that area, horizon and projection method. A ship whose band is
 * not measured yet (fewer than `minSamplesToShow` scored samples) is not projected: it is returned
 * as faded at its last known position. No projection is ever shown without its band.
 */

import { SEA_TWIN_AREAS, isInBox, type SeaTwinAreaId } from './areas';
import type { AccuracyBucket, SeaTwinAccuracy } from './accuracy';
import { horizonToleranceH, SEA_TWIN_HORIZONS_H, type SeaTwinHorizon } from './accuracy';
import { projectPosition, type ProjectionContext, type ProjectionMethod } from './project';

export interface FutureViewVessel {
  mmsi: string;
  name: string;
  lat: number;
  lon: number;
  sogKn: number | null;
  cogDeg: number | null;
  destination: string | null;
  /** When the AIS fix was reported, epoch ms. */
  reportedAtMs: number;
  /** AIS navigation status (0=underway, 1=anchored, etc.) */
  navStatus: number;
}

export interface ErrorBand {
  n: number;
  p50Nm: number;
  p90Nm: number;
  baselineP50Nm: number | null;
  baselineP90Nm: number | null;
}

export type FutureViewItem =
  | {
      kind: 'projected';
      mmsi: string;
      name: string;
      area: SeaTwinAreaId;
      method: ProjectionMethod;
      fromLat: number;
      fromLon: number;
      lat: number;
      lon: number;
      band: ErrorBand;
    }
  | {
      kind: 'faded';
      mmsi: string;
      name: string;
      lat: number;
      lon: number;
      /** Why this ship is not projected. */
      reason: 'outside_areas' | 'not_measured' | 'fix_too_old';
      area: SeaTwinAreaId | null;
      method: ProjectionMethod | null;
    };

export function areaForPoint(lat: number, lon: number): SeaTwinAreaId | null {
  const a = SEA_TWIN_AREAS.find((x) => isInBox(lat, lon, x.predictBox));
  return a ? a.id : null;
}

/** The measured band for one bucket, or null if the bucket is below the show threshold. */
export function bandFor(
  accuracy: Pick<SeaTwinAccuracy, 'buckets' | 'minSamplesToShow'>,
  area: SeaTwinAreaId,
  horizonH: number,
  method: AccuracyBucket['method']
): ErrorBand | null {
  const b = accuracy.buckets.find((x) => x.area === area && x.horizonH === horizonH && x.method === method);
  if (!b || b.n < accuracy.minSamplesToShow || b.p50Nm === null || b.p90Nm === null) return null;
  return { n: b.n, p50Nm: b.p50Nm, p90Nm: b.p90Nm, baselineP50Nm: b.baselineP50Nm, baselineP90Nm: b.baselineP90Nm };
}

/** Horizons that at least one area has measured; the time control offers only these. */
export function offeredHorizons(accuracy: Pick<SeaTwinAccuracy, 'measuredHorizons'>): SeaTwinHorizon[] {
  const all = new Set<number>();
  for (const hs of Object.values(accuracy.measuredHorizons)) for (const h of hs) all.add(h);
  return SEA_TWIN_HORIZONS_H.filter((h) => all.has(h));
}

/**
 * Projects every vessel `horizonH` hours from now. The projection runs from the ship's own AIS fix,
 * so the elapsed time is `horizonH` plus the age of the fix; a fix older than the horizon's
 * tolerance is not projected, since its band was measured for fresher fixes.
 */
export function projectFleet(
  vessels: readonly FutureViewVessel[],
  horizonH: SeaTwinHorizon,
  accuracy: Pick<SeaTwinAccuracy, 'buckets' | 'minSamplesToShow'>,
  nowMs: number,
  ctx: ProjectionContext = {}
): FutureViewItem[] {
  const out: FutureViewItem[] = [];
  for (const v of vessels) {
    const area = areaForPoint(v.lat, v.lon);
    if (!area) {
      out.push({ kind: 'faded', mmsi: v.mmsi, name: v.name, lat: v.lat, lon: v.lon, reason: 'outside_areas', area: null, method: null });
      continue;
    }
    const ageH = Math.max(0, (nowMs - v.reportedAtMs) / 3_600_000);
    if (!Number.isFinite(ageH) || ageH > horizonToleranceH(horizonH)) {
      out.push({ kind: 'faded', mmsi: v.mmsi, name: v.name, lat: v.lat, lon: v.lon, reason: 'fix_too_old', area, method: null });
      continue;
    }
    const p = projectPosition(
      { mmsi: v.mmsi, lat: v.lat, lon: v.lon, sogKn: v.sogKn, cogDeg: v.cogDeg, navStatus: null, destination: v.destination, tMs: v.reportedAtMs },
      horizonH + ageH,
      ctx
    );
    const band = bandFor(accuracy, area, horizonH, p.method);
    if (!band) {
      out.push({ kind: 'faded', mmsi: v.mmsi, name: v.name, lat: v.lat, lon: v.lon, reason: 'not_measured', area, method: p.method });
      continue;
    }
    out.push({ kind: 'projected', mmsi: v.mmsi, name: v.name, area, method: p.method, fromLat: v.lat, fromLon: v.lon, lat: p.lat, lon: p.lon, band });
  }
  return out;
}

/** A circle of `radiusNm` around a point as a closed [lon, lat] ring (equirectangular, fine below ~60 nm). */
export function bandRing(lat: number, lon: number, radiusNm: number, steps = 32): Array<[number, number]> {
  const dLat = radiusNm / 60;
  const dLon = radiusNm / (60 * Math.max(0.05, Math.cos((lat * Math.PI) / 180)));
  const ring: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const a = (2 * Math.PI * i) / steps;
    ring.push([lon + dLon * Math.cos(a), lat + dLat * Math.sin(a)]);
  }
  return ring;
}

export function futureViewToGeoJson(items: readonly FutureViewItem[]): {
  bands: GeoJSON.FeatureCollection;
  tracks: GeoJSON.FeatureCollection;
  points: GeoJSON.FeatureCollection;
  faded: GeoJSON.FeatureCollection;
} {
  const bands: GeoJSON.Feature[] = [];
  const tracks: GeoJSON.Feature[] = [];
  const points: GeoJSON.Feature[] = [];
  const faded: GeoJSON.Feature[] = [];
  for (const it of items) {
    if (it.kind === 'faded') {
      faded.push({ type: 'Feature', properties: { mmsi: it.mmsi, reason: it.reason }, geometry: { type: 'Point', coordinates: [it.lon, it.lat] } });
      continue;
    }
    const props = { mmsi: it.mmsi, name: it.name, method: it.method, p50: it.band.p50Nm, p90: it.band.p90Nm };
    if (it.band.p90Nm > 0) bands.push({ type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: [bandRing(it.lat, it.lon, it.band.p90Nm)] } });
    if (it.lat !== it.fromLat || it.lon !== it.fromLon) {
      tracks.push({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: [[it.fromLon, it.fromLat], [it.lon, it.lat]] } });
    }
    points.push({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: [it.lon, it.lat] } });
  }
  const fc = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features });
  return { bands: fc(bands), tracks: fc(tracks), points: fc(points), faded: fc(faded) };
}

export interface AccuracyRow {
  area: SeaTwinAreaId;
  areaName: string;
  horizonH: SeaTwinHorizon;
  measured: boolean;
  n: number;
  p50Nm: number | null;
  p90Nm: number | null;
  baselineP50Nm: number | null;
  baselineP90Nm: number | null;
  /** Per-method rows for the same area and horizon, only methods with samples. */
  methods: Array<{ method: ProjectionMethod; n: number; p50Nm: number | null; p90Nm: number | null; baselineP50Nm: number | null; baselineP90Nm: number | null }>;
}

/** Rows of the accuracy page: every area x horizon, measured or not, in a fixed order. */
export function accuracyRows(accuracy: Pick<SeaTwinAccuracy, 'buckets' | 'measuredHorizons'>): AccuracyRow[] {
  const rows: AccuracyRow[] = [];
  for (const area of SEA_TWIN_AREAS) {
    for (const h of SEA_TWIN_HORIZONS_H) {
      const all = accuracy.buckets.find((b) => b.area === area.id && b.horizonH === h && b.method === 'all');
      const methods = accuracy.buckets
        .filter((b) => b.area === area.id && b.horizonH === h && b.method !== 'all' && b.n > 0)
        .map((b) => ({ method: b.method as ProjectionMethod, n: b.n, p50Nm: b.p50Nm, p90Nm: b.p90Nm, baselineP50Nm: b.baselineP50Nm, baselineP90Nm: b.baselineP90Nm }));
      rows.push({
        area: area.id,
        areaName: area.name,
        horizonH: h,
        measured: (accuracy.measuredHorizons[area.id] ?? []).includes(h),
        n: all?.n ?? 0,
        p50Nm: all?.p50Nm ?? null,
        p90Nm: all?.p90Nm ?? null,
        baselineP50Nm: all?.baselineP50Nm ?? null,
        baselineP90Nm: all?.baselineP90Nm ?? null,
        methods,
      });
    }
  }
  return rows;
}

/** Whole days between the first hourly run and `nowMs` (acceptance asks for at least 7). */
export function scoredDays(firstRunAtUtc: string | null, nowMs: number): number {
  if (!firstRunAtUtc) return 0;
  const t = Date.parse(firstRunAtUtc);
  return Number.isFinite(t) ? Math.max(0, Math.floor((nowMs - t) / 86_400_000)) : 0;
}
