/**
 * EMODnet Human Activities `emodnet:wwshipwrecks` (worldwide, from UKHO wrecks and obstructions).
 * The WFS returns GeoJSON Points whose attributes use the string "n/a" for missing values.
 */
import type { Bbox } from './layerMeta';

export const EMODNET_WRECKS_WFS = 'https://ows.emodnet-humanactivities.eu/wfs';
export const EMODNET_WRECKS_TYPE = 'emodnet:wwshipwrecks';
export const MAX_WRECKS_PER_REQUEST = 500;

export interface Wreck {
  readonly id: string;
  readonly lat: number;
  readonly lon: number;
  /** e.g. "Dangerous wreck", "Non-dangerous wreck". */
  readonly category: string | null;
  readonly name: string | null;
  readonly vesselType: string | null;
  /** Least depth over the wreck in metres, when known. */
  readonly depthM: number | null;
  readonly waterDepthM: number | null;
  readonly dateSunk: string | null;
  /** YYYYMMDD of the last amendment in the UKHO record. */
  readonly lastAmended: string | null;
}

export interface WrecksPage {
  readonly wrecks: Wreck[];
  readonly matched: number | null;
  readonly truncated: boolean;
  /** Newest `last_amend` in this page, as an ISO date; null when no record carries one. */
  readonly newestAmendmentUtc: string | null;
}

export function wrecksWfsUrl(bbox: Bbox, count = MAX_WRECKS_PER_REQUEST): string {
  const q = new URLSearchParams({
    service: 'WFS',
    version: '2.0.0',
    request: 'GetFeature',
    typeNames: EMODNET_WRECKS_TYPE,
    count: String(Math.min(count, MAX_WRECKS_PER_REQUEST)),
    outputFormat: 'application/json',
    // WFS 2.0 with the EPSG URN takes latitude first.
    bbox: `${bbox.south},${bbox.west},${bbox.north},${bbox.east},urn:ogc:def:crs:EPSG::4326`,
  });
  return `${EMODNET_WRECKS_WFS}?${q.toString()}`;
}

function text(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (!t || t.toLowerCase() === 'n/a' || t.toLowerCase() === 'none reported') return null;
  return t;
}

function num(v: unknown): number | null {
  const t = text(v);
  if (t === null) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function amendIso(v: string | null): string | null {
  if (!v || !/^\d{8}$/.test(v)) return null;
  return `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}T00:00:00Z`;
}

export function parseWrecksGeoJson(json: unknown): WrecksPage | null {
  if (!json || typeof json !== 'object') return null;
  const fc = json as { features?: unknown; numberMatched?: unknown; numberReturned?: unknown };
  if (!Array.isArray(fc.features)) return null;
  const wrecks: Wreck[] = [];
  let newest: string | null = null;
  for (const f of fc.features as Array<Record<string, unknown>>) {
    const g = f?.geometry as { type?: string; coordinates?: unknown } | undefined;
    if (g?.type !== 'Point' || !Array.isArray(g.coordinates)) continue;
    const [lon, lat] = g.coordinates as [unknown, unknown];
    if (typeof lat !== 'number' || typeof lon !== 'number' || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    const p = (f.properties ?? {}) as Record<string, unknown>;
    const lastAmended = text(p.last_amend);
    if (lastAmended && /^\d{8}$/.test(lastAmended) && (!newest || lastAmended > newest)) newest = lastAmended;
    wrecks.push({
      id: String(text(p.wreck_id) ?? f.id ?? `${lat},${lon}`),
      lat,
      lon,
      category: text(p.wreck_cate),
      name: text(p.name),
      vesselType: text(p.type),
      depthM: num(p.depth),
      waterDepthM: num(p.water_dept),
      dateSunk: text(p.date_sunk),
      lastAmended,
    });
  }
  const matched = typeof fc.numberMatched === 'number' ? fc.numberMatched : null;
  return {
    wrecks,
    matched,
    truncated: matched !== null && matched > wrecks.length,
    newestAmendmentUtc: amendIso(newest),
  };
}
