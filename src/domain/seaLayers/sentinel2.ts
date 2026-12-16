/**
 * Latest Sentinel-2 L2A scene over a small box from the keyless Earth Search STAC API
 * (Element 84, AWS open data). We use the scene's own `thumbnail` asset (a true-colour JPEG
 * preview on the public `sentinel-cogs` bucket), so no tile server or key is needed.
 */
import type { Bbox } from './layerMeta';

export const EARTH_SEARCH_URL = 'https://earth-search.aws.element84.com/v1/search';
export const SENTINEL2_MAX_SPAN_DEG = 2;
export const SENTINEL2_MAX_CLOUD_PCT = 60;
export const SENTINEL2_LOOKBACK_DAYS = 30;

export interface Sentinel2Scene {
  readonly id: string;
  readonly datetimeUtc: string;
  readonly cloudPct: number | null;
  readonly platform: string | null;
  /** [west, south, east, north] of the whole tile the preview shows. */
  readonly bbox: [number, number, number, number];
  readonly previewUrl: string;
}

export function earthSearchUrl(b: Bbox, nowMs: number): string {
  const from = new Date(nowMs - SENTINEL2_LOOKBACK_DAYS * 86_400_000).toISOString();
  const to = new Date(nowMs).toISOString();
  const q = new URLSearchParams({
    collections: 'sentinel-2-l2a',
    bbox: `${b.west},${b.south},${b.east},${b.north}`,
    datetime: `${from}/${to}`,
    limit: '1',
    sortby: '-properties.datetime',
    // stac-server's Query extension; `filter` (CQL2) is not relied on.
    query: JSON.stringify({ 'eo:cloud_cover': { lt: SENTINEL2_MAX_CLOUD_PCT } }),
  });
  return `${EARTH_SEARCH_URL}?${q.toString()}`;
}

/** Previews are accepted only from the public Sentinel COG bucket over https. */
export function isSentinelPreviewUrl(u: unknown): u is string {
  if (typeof u !== 'string') return false;
  try {
    const url = new URL(u);
    return url.protocol === 'https:' && url.hostname === 'sentinel-cogs.s3.us-west-2.amazonaws.com';
  } catch {
    return false;
  }
}

export function parseEarthSearchLatest(json: unknown): Sentinel2Scene | null | undefined {
  // undefined = the answer is not a STAC search result; null = valid answer with no scene.
  if (!json || typeof json !== 'object' || !Array.isArray((json as { features?: unknown }).features)) return undefined;
  const it = (json as { features: Array<Record<string, unknown>> }).features[0];
  if (!it) return null;
  const props = (it.properties ?? {}) as Record<string, unknown>;
  const assets = (it.assets ?? {}) as Record<string, { href?: unknown }>;
  const href = assets.thumbnail?.href;
  const bbox = it.bbox as unknown;
  const dt = typeof props.datetime === 'string' && Number.isFinite(Date.parse(props.datetime)) ? new Date(props.datetime).toISOString() : null;
  if (!dt || !isSentinelPreviewUrl(href) || !Array.isArray(bbox) || bbox.length !== 4 || bbox.some((x) => typeof x !== 'number')) {
    return undefined;
  }
  const cloud = props['eo:cloud_cover'];
  return {
    id: String(it.id ?? ''),
    datetimeUtc: dt,
    cloudPct: typeof cloud === 'number' ? Math.round(cloud * 10) / 10 : null,
    platform: typeof props.platform === 'string' ? props.platform : null,
    bbox: bbox as [number, number, number, number],
    previewUrl: href,
  };
}
