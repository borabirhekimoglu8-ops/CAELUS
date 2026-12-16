/**
 * GDACS tropical cyclone events and their geometry.
 *
 * Measured on 2026-12-16 from a GitHub runner: the event list took 3.8–61 s and one geometry
 * document 4.5–168 s (152 KB), so the Worker never calls GDACS directly. A scheduled workflow
 * builds a compact pack with this module and the Worker serves that pack.
 *
 * Event list: GeoJSON FeatureCollection of Points with `properties.eventid`, `episodeid`,
 * `eventname`, `name`, `alertlevel` (Green/Orange/Red), `iscurrent` ("true"/"false"),
 * `fromdate`, `todate`, `datemodified`, `source` (e.g. JTWC, NHC), `severitydata`, `url.geometry`.
 * Geometry: features classed by `properties.Class`: `Point_Centroid`, `Line_Line_<n>` (track
 * segments), `Poly_Cones` (forecast cone), `Poly_Green|Orange|Red` (wind buffers) and
 * `Point_Polygon_Point_<n>` (small circles around track points).
 */

export const GDACS_TC_EVENT_LIST = 'https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC';

export type Lonlat = [number, number];

export interface CycloneEvent {
  readonly eventId: number;
  readonly episodeId: number;
  readonly name: string;
  readonly alertLevel: 'Green' | 'Orange' | 'Red' | null;
  readonly isCurrent: boolean;
  readonly fromUtc: string | null;
  readonly toUtc: string | null;
  readonly modifiedUtc: string | null;
  /** Agency GDACS took the track from (e.g. JTWC, NHC). */
  readonly agency: string | null;
  readonly maxWindKmh: number | null;
  readonly severityText: string | null;
  readonly position: Lonlat | null;
  readonly geometryUrl: string | null;
  readonly reportUrl: string | null;
}

export interface CycloneGeometry {
  /** Track points in time order (the track segments joined). */
  readonly track: Lonlat[];
  /** Forecast cone outer rings. */
  readonly cone: Lonlat[][];
  /** Wind buffer outer rings by GDACS alert colour. */
  readonly windBuffers: { readonly level: 'Green' | 'Orange' | 'Red'; readonly ring: Lonlat[] }[];
}

export interface CyclonePackEntry extends CycloneEvent {
  readonly geometry: CycloneGeometry | null;
}

export interface CyclonePack {
  readonly version: 1;
  readonly generated_utc: string;
  readonly source_url: string;
  /** Events listed by GDACS with iscurrent=true when the pack was built. */
  readonly cyclones: CyclonePackEntry[];
  /** Total TC events in the GDACS list (current or not), for the record. */
  readonly listed_events: number;
}

/** GDACS dates come without a zone; GDACS publishes them in UTC. */
export function gdacsUtc(v: unknown): string | null {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(v)) return null;
  const iso = /[zZ]|[+-]\d{2}:?\d{2}$/.test(v) ? v : `${v}Z`;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

function isLonlat(v: unknown): v is Lonlat {
  return (
    Array.isArray(v) &&
    v.length >= 2 &&
    typeof v[0] === 'number' &&
    typeof v[1] === 'number' &&
    Math.abs(v[0]) <= 180 &&
    Math.abs(v[1]) <= 90
  );
}

/** Only GDACS's own https host is followed for geometry. */
export function isGdacsUrl(u: unknown): u is string {
  if (typeof u !== 'string') return false;
  try {
    const url = new URL(u);
    return url.protocol === 'https:' && (url.hostname === 'www.gdacs.org' || url.hostname === 'gdacs.org');
  } catch {
    return false;
  }
}

function alert(v: unknown): CycloneEvent['alertLevel'] {
  return v === 'Green' || v === 'Orange' || v === 'Red' ? v : null;
}

export function parseGdacsEventList(json: unknown): CycloneEvent[] | null {
  if (!json || typeof json !== 'object' || !Array.isArray((json as { features?: unknown }).features)) return null;
  const out: CycloneEvent[] = [];
  for (const f of (json as { features: Array<Record<string, unknown>> }).features) {
    const p = (f?.properties ?? {}) as Record<string, unknown>;
    if (p.eventtype !== 'TC') continue;
    const eventId = Number(p.eventid);
    const episodeId = Number(p.episodeid);
    if (!Number.isFinite(eventId) || !Number.isFinite(episodeId)) continue;
    const g = f.geometry as { type?: string; coordinates?: unknown } | undefined;
    const sev = (p.severitydata ?? {}) as Record<string, unknown>;
    const url = (p.url ?? {}) as Record<string, unknown>;
    const kmh = sev.severityunit === 'km/h' && typeof sev.severity === 'number' ? Math.round(sev.severity) : null;
    out.push({
      eventId,
      episodeId,
      name: typeof p.eventname === 'string' && p.eventname ? p.eventname : String(p.name ?? eventId),
      alertLevel: alert(p.alertlevel),
      isCurrent: p.iscurrent === true || p.iscurrent === 'true',
      fromUtc: gdacsUtc(p.fromdate),
      toUtc: gdacsUtc(p.todate),
      modifiedUtc: gdacsUtc(p.datemodified),
      agency: typeof p.source === 'string' && p.source ? p.source : null,
      maxWindKmh: kmh,
      severityText: typeof sev.severitytext === 'string' ? sev.severitytext : null,
      position: g?.type === 'Point' && isLonlat(g.coordinates) ? [g.coordinates[0], g.coordinates[1]] : null,
      geometryUrl: isGdacsUrl(url.geometry) ? url.geometry : null,
      reportUrl: isGdacsUrl(url.report) ? url.report : null,
    });
  }
  return out;
}

function outerRing(coords: unknown): Lonlat[] | null {
  if (!Array.isArray(coords) || !Array.isArray(coords[0])) return null;
  const ring = (coords[0] as unknown[]).filter(isLonlat).map((c) => [c[0], c[1]] as Lonlat);
  return ring.length >= 3 ? ring : null;
}

/** Keeps every `step`-th vertex (and the last) so a pack stays small; GDACS rings have hundreds. */
export function thinRing(ring: Lonlat[], maxPoints = 120): Lonlat[] {
  if (ring.length <= maxPoints) return ring;
  const step = Math.ceil(ring.length / maxPoints);
  const out = ring.filter((_, i) => i % step === 0);
  const last = ring[ring.length - 1]!;
  if (out[out.length - 1] !== last) out.push(last);
  return out;
}

export function parseGdacsTcGeometry(json: unknown): CycloneGeometry | null {
  if (!json || typeof json !== 'object' || !Array.isArray((json as { features?: unknown }).features)) return null;
  const segments: { n: number; coords: Lonlat[] }[] = [];
  const cone: Lonlat[][] = [];
  const windBuffers: CycloneGeometry['windBuffers'][number][] = [];
  for (const f of (json as { features: Array<Record<string, unknown>> }).features) {
    const cls = String(((f?.properties ?? {}) as Record<string, unknown>).Class ?? '');
    const g = f.geometry as { type?: string; coordinates?: unknown } | undefined;
    if (!g) continue;
    const line = /^Line_Line_(\d+)$/.exec(cls);
    if (line && g.type === 'LineString' && Array.isArray(g.coordinates)) {
      segments.push({ n: Number(line[1]), coords: (g.coordinates as unknown[]).filter(isLonlat).map((c) => [c[0], c[1]] as Lonlat) });
      continue;
    }
    if (cls === 'Poly_Cones' && g.type === 'Polygon') {
      const r = outerRing(g.coordinates);
      if (r) cone.push(thinRing(r));
      continue;
    }
    const buf = /^Poly_(Green|Orange|Red)$/.exec(cls);
    if (buf && g.type === 'Polygon') {
      const r = outerRing(g.coordinates);
      if (r) windBuffers.push({ level: buf[1] as 'Green' | 'Orange' | 'Red', ring: thinRing(r) });
    }
  }
  segments.sort((a, b) => a.n - b.n);
  const track: Lonlat[] = [];
  for (const s of segments) {
    for (const c of s.coords) {
      const prev = track[track.length - 1];
      if (!prev || prev[0] !== c[0] || prev[1] !== c[1]) track.push(c);
    }
  }
  if (!track.length && !cone.length && !windBuffers.length) return null;
  return { track, cone, windBuffers };
}

/** Newest time GDACS says it touched a current cyclone, or the pack build time when none is current. */
export function packObservedUtc(pack: CyclonePack): string {
  // For an empty pack the observation is the build itself: "no current cyclones" was true then.
  let newest: string | null = null;
  for (const c of pack.cyclones) if (c.modifiedUtc && (!newest || c.modifiedUtc > newest)) newest = c.modifiedUtc;
  return newest ?? pack.generated_utc;
}
