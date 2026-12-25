/**
 * `GET /api/v1/sea-layers/sentinel1-ghost-lights`
 *
 * Serves the daily keyless Sentinel-1 IW GRD CA-CFAR "bright object at sea" pack
 * (`sea-layers-latest/sentinel1_ghost_lights.json`, via Cloudflare KV mirror `CAELUS_FLAGS`
 * first and GitHub Release fallback).
 *
 * Honesty & non-accusatory rules (Phase 10 / Paket N):
 * - Gated by `sentinel1_ghost_lights` runtime feature flag (`?flags=-sentinel1_ghost_lights` or
 *   KV `flags:v1` `"sentinel1_ghost_lights": false` returns HTTP 404 `FEATURE_OFF`).
 * - Every radar detection is labelled ONLY `"denizde parlak cisim"` / `"bright object at sea"`.
 * - Never invents detections when no pack is published or when upstream has no valid scenes:
 *   returns HTTP 200 `{ status: 'no_image', reason: 'NO_PUBLISHED_PACK', fetched_at_utc, ... }`.
 * - Never fabricates `hand_checked_false_alarm_pct` (stays `null` until formal human tally).
 */
import { jsonResponse, type PagesContext } from '../../_shared';
import { sha256Hex } from '../../../../src/exports/sha256';
import {
  COPERNICUS_SENTINEL_CREDIT,
  GHOST_LIGHT_LABEL,
  parseGhostLightPack,
} from '../../../../src/world/data/ghostLights';
import { loadRuntimeFeatureFlags } from '../flags';
import { GITHUB_RELEASE_BASE, withReleaseMirror } from '../_release_mirror';

export const SENTINEL1_GHOST_LIGHTS_PACK_URL = `${GITHUB_RELEASE_BASE}sea-layers-latest/sentinel1_ghost_lights.json`;
const FEED_TIMEOUT_MS = 8000;
const OK_CACHE_HEADERS = { 'Cache-Control': 'public, max-age=300' };
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

const BANNED_ACCUSATION_RE =
  /\b(dark\s*ship|dark\s*vessel|karanlık\s*gemi|illegal|yasa\s*dışı|smuggl|kaçak|suspect|şüpheli|asistan|assistant)\b/i;

export interface Sentinel1GhostLightsDeps {
  readonly fetchFn?: typeof fetch;
  readonly nowFn?: () => number;
  readonly timeoutMs?: number;
}

interface SanitizedFeature {
  readonly type: 'Feature';
  readonly geometry: {
    readonly type: 'Point';
    readonly coordinates: readonly [number, number];
  };
  readonly properties: {
    readonly label_tr: string;
    readonly label_en: string;
    readonly size_px_20m?: number;
    readonly peak_dn?: number;
    readonly ais_matched?: false;
  };
}

interface SanitizedArea {
  readonly area: string;
  readonly scene: string;
  readonly scene_utc: string;
  readonly credit: string;
  readonly ais_checked: boolean;
  readonly land_mask_source: string;
  readonly osm_feature_count: number;
  readonly azimuth_ambiguities_dropped: number;
  readonly features: readonly SanitizedFeature[];
}

export interface Sentinel1GhostLightsResponse {
  readonly schema_version: 1;
  readonly status: 'ok' | 'no_image';
  readonly reason?: string;
  readonly label_tr: string;
  readonly label_en: string;
  readonly not_live_tracking: true;
  readonly attribution: string;
  readonly fetched_at_utc: string;
  readonly land_mask_source: string;
  readonly osm_feature_count: number;
  readonly azimuth_ambiguities_dropped: number;
  readonly hand_checked_false_alarm_pct: null;
  readonly sha256: string;
  readonly data: {
    readonly areas: readonly SanitizedArea[];
  };
}

function safeAttribution(raw: unknown, fallback = COPERNICUS_SENTINEL_CREDIT): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed || BANNED_ACCUSATION_RE.test(trimmed)) return fallback;
  return trimmed;
}

function nonNegativeInt(raw: unknown): number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? Math.round(raw) : 0;
}

function safeLandMaskSource(raw: unknown): string {
  if (raw === 'osm_overpass+ne_10m' || raw === 'osm_overpass+ne_10m_partial' || raw === 'ne_10m_fallback') {
    return raw;
  }
  return 'ne_10m_fallback';
}

function noImagePayload(reason: string, fetchedAtUtc: string): Sentinel1GhostLightsResponse {
  const data = { areas: [] as readonly SanitizedArea[] };
  return {
    schema_version: 1,
    status: 'no_image',
    reason,
    label_tr: GHOST_LIGHT_LABEL.tr,
    label_en: GHOST_LIGHT_LABEL.en,
    not_live_tracking: true,
    attribution: COPERNICUS_SENTINEL_CREDIT,
    fetched_at_utc: fetchedAtUtc,
    land_mask_source: 'ne_10m_fallback',
    osm_feature_count: 0,
    azimuth_ambiguities_dropped: 0,
    hand_checked_false_alarm_pct: null,
    sha256: sha256Hex(new TextEncoder().encode(JSON.stringify(data))),
    data,
  };
}

function extractRawAreas(body: Record<string, unknown>): readonly Record<string, unknown>[] {
  if (body.type === 'FeatureCollection') return [body];
  if (body.data && typeof body.data === 'object') {
    const data = body.data as Record<string, unknown>;
    if (Array.isArray(data.areas)) {
      return data.areas.filter((a): a is Record<string, unknown> => Boolean(a) && typeof a === 'object');
    }
    if (Array.isArray(data.scenes)) {
      return data.scenes.filter((a): a is Record<string, unknown> => Boolean(a) && typeof a === 'object');
    }
    if (data.type === 'FeatureCollection') return [data];
  }
  return [];
}

function sanitizePublishedPack(raw: unknown, fetchedAtUtc: string): Sentinel1GhostLightsResponse | null {
  const parsed = parseGhostLightPack(raw, fetchedAtUtc);
  if (parsed.status !== 'ok' || parsed.scenes.length === 0) return null;

  const record = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawAreas = extractRawAreas(record);

  const byAreaKey = new Map<string, Record<string, unknown>>();
  rawAreas.forEach((a, idx) => {
    const props = (a.properties && typeof a.properties === 'object' ? a.properties : {}) as Record<string, unknown>;
    const areaName =
      typeof a.area === 'string' && a.area.trim()
        ? a.area.trim()
        : typeof props.area === 'string' && props.area.trim()
          ? props.area.trim()
          : `pass-${idx + 1}`;
    const sceneId =
      typeof a.scene === 'string' && a.scene.trim()
        ? a.scene.trim()
        : typeof a.scene_id === 'string' && a.scene_id.trim()
          ? a.scene_id.trim()
          : typeof props.scene === 'string' && props.scene.trim()
            ? props.scene.trim()
            : '';
    if (sceneId) byAreaKey.set(`${areaName}:${sceneId}`, a);
  });

  const detsByScene = new Map<string, SanitizedFeature[]>();
  for (const det of parsed.detections) {
    const key = `${det.area}:${det.sceneId}`;
    const list = detsByScene.get(key) ?? [];
    const props: {
      label_tr: string;
      label_en: string;
      size_px_20m?: number;
      peak_dn?: number;
      ais_matched?: false;
    } = {
      label_tr: GHOST_LIGHT_LABEL.tr,
      label_en: GHOST_LIGHT_LABEL.en,
    };
    if (det.sizePx20m !== null) props.size_px_20m = det.sizePx20m;
    if (det.peakDn !== null) props.peak_dn = det.peakDn;
    if (det.aisMatchState === 'unmatched') props.ais_matched = false;
    list.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [det.lon, det.lat] },
      properties: props,
    });
    detsByScene.set(key, list);
  }

  let osmFeatureTotal = 0;
  let azimuthDroppedTotal = 0;
  const maskSources = new Set<string>();

  const areas: SanitizedArea[] = parsed.scenes.map((scene) => {
    const key = `${scene.area}:${scene.sceneId}`;
    const meta = byAreaKey.get(key);
    const props = (meta?.properties && typeof meta.properties === 'object' ? meta.properties : {}) as Record<
      string,
      unknown
    >;
    const maskSource = safeLandMaskSource(meta?.land_mask_source ?? props.land_mask_source);
    const osmCount = nonNegativeInt(meta?.osm_feature_count ?? props.osm_feature_count);
    const azDropped = nonNegativeInt(meta?.azimuth_ambiguities_dropped ?? props.azimuth_ambiguities_dropped);
    maskSources.add(maskSource);
    osmFeatureTotal += osmCount;
    azimuthDroppedTotal += azDropped;

    return {
      area: scene.area,
      scene: scene.sceneId,
      scene_utc: scene.sceneUtc,
      credit: safeAttribution(scene.credit),
      ais_checked: scene.aisChecked,
      land_mask_source: maskSource,
      osm_feature_count: osmCount,
      azimuth_ambiguities_dropped: azDropped,
      features: detsByScene.get(key) ?? [],
    };
  });

  const topMaskSource =
    typeof record.land_mask_source === 'string' &&
    (record.land_mask_source === 'osm_overpass+ne_10m' ||
      record.land_mask_source === 'osm_overpass+ne_10m_partial' ||
      record.land_mask_source === 'ne_10m_fallback')
      ? record.land_mask_source
      : maskSources.size === 1
        ? Array.from(maskSources)[0]!
        : Array.from(maskSources).some((s) => s.startsWith('osm_overpass'))
          ? 'osm_overpass+ne_10m_partial'
          : 'ne_10m_fallback';

  const data = { areas };
  const rawSha = typeof record.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(record.sha256) ? record.sha256 : null;
  const sha256 = rawSha ?? sha256Hex(new TextEncoder().encode(JSON.stringify(data)));

  return {
    schema_version: 1,
    status: 'ok',
    label_tr: GHOST_LIGHT_LABEL.tr,
    label_en: GHOST_LIGHT_LABEL.en,
    not_live_tracking: true,
    attribution: safeAttribution(parsed.attribution),
    fetched_at_utc: parsed.fetchedAtUtc,
    land_mask_source: topMaskSource,
    osm_feature_count:
      typeof record.osm_feature_count === 'number' && Number.isFinite(record.osm_feature_count)
        ? Math.max(osmFeatureTotal, Math.round(record.osm_feature_count))
        : osmFeatureTotal,
    azimuth_ambiguities_dropped:
      typeof record.azimuth_ambiguities_dropped === 'number' && Number.isFinite(record.azimuth_ambiguities_dropped)
        ? Math.max(azimuthDroppedTotal, Math.round(record.azimuth_ambiguities_dropped))
        : azimuthDroppedTotal,
    hand_checked_false_alarm_pct: null,
    sha256,
    data,
  };
}

export async function onRequestGet(context: PagesContext, deps: Sentinel1GhostLightsDeps = {}): Promise<Response> {
  const { flags } = await loadRuntimeFeatureFlags(context);
  if (!flags.sentinel1_ghost_lights) {
    return jsonResponse({ ok: false, error: 'FEATURE_OFF', flag: 'sentinel1_ghost_lights' }, 404);
  }

  const nowMs = (deps.nowFn ?? Date.now)();
  const fetchedAtUtc = new Date(nowMs).toISOString();
  const baseFetch = deps.fetchFn ?? fetch;
  const mirroredFetch = withReleaseMirror(context.env, baseFetch);
  const timeoutMs = deps.timeoutMs ?? FEED_TIMEOUT_MS;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await mirroredFetch(SENTINEL1_GHOST_LIGHTS_PACK_URL, {
      headers: { Accept: 'application/json' },
      signal: ctrl.signal,
      cf: { cacheTtl: 600, cacheEverything: true },
    } as RequestInit);

    if (!res.ok) {
      return jsonResponse(
        noImagePayload(res.status === 404 ? 'NO_PUBLISHED_PACK' : 'PACK_UNAVAILABLE', fetchedAtUtc),
        200,
        NO_STORE_HEADERS
      );
    }

    const raw: unknown = await res.json();
    const sanitized = sanitizePublishedPack(raw, fetchedAtUtc);
    if (!sanitized) {
      return jsonResponse(noImagePayload('NO_PUBLISHED_PACK', fetchedAtUtc), 200, NO_STORE_HEADERS);
    }

    const extraHeaders: Record<string, string> = { ...OK_CACHE_HEADERS };
    const sourceTag = res.headers.get('X-Caelus-Source');
    if (sourceTag === 'kv-mirror') {
      extraHeaders['X-Caelus-Source'] = 'kv-mirror';
    }
    return jsonResponse(sanitized, 200, extraHeaders);
  } catch {
    return jsonResponse(noImagePayload('PACK_UNAVAILABLE', fetchedAtUtc), 200, NO_STORE_HEADERS);
  } finally {
    clearTimeout(timer);
  }
}
