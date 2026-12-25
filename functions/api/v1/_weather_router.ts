/**
 * CAELUS Task 13 (Track 0) — Single Production Weather & Sea-State Router (`weather_selfhost`).
 *
 * Routing order (strictly zero public hosted Open-Meteo endpoints in production):
 *   1. Self-hosted unmodified Open-Meteo over Cloudflare Tunnel (`CAELUS_WEATHER_TUNNEL_URL`,
 *      default `https://wx.caelusmaritime.dev`) -> `source_path: 'self-host'`, `trust_dot: 'green'`
 *      when within one model cycle (<= 6 h), `'amber'` if older.
 *   2. Fallback:
 *      (a) Fresh hourly compact tile pack (`public/data/weather_fallback_tiles.json` or
 *          `CAELUS_WEATHER_FALLBACK_URL`, built from keyless AWS Open Data `s3://openmeteo` CC BY 4.0)
 *      (b) Live commercially usable keyless MET Norway (`api.met.no`, CC BY 4.0) for global wind/air
 *          temp + Northern European coastal marine, combined with CAELUS's own 3-hourly global NOAA
 *          GFS-Wave 2.5° grid (`sea_layers_waves.json` via KV mirror / GitHub Release `sea-layers-latest`)
 *          for global open-sea wave height outside Northern Europe
 *      -> `source_path: 'fallback'`, `trust_dot: 'amber'`.
 *   3. Last real cached value (isolate LRU + Workers KV SWR when bound) -> returned with original
 *      timestamp and `source_path: 'cache'`, `trust_dot: 'grey'`.
 *   4. If all three tiers have no real data, returns `null` (fail-closed; nothing invented).
 */
import type { PagesAssetsFetcher, PagesEnv } from '../_shared';
import {
  DEFAULT_SELFHOST_WEATHER_ORIGIN,
  WEATHER_ATTRIBUTION,
  hasHourlyValues,
  selfHostOpenMeteoUrls,
  type OpenMeteoForecastJson,
  type OpenMeteoMarineJson,
  type WeatherEvidenceMeta,
} from '../../../src/domain/seaState/seaState';
import {
  lookupFallbackTileNode,
  type WeatherFallbackTilePack,
} from '../../../src/domain/seaState/fallbackTiles';
import type { WaveGridFile } from '../../../src/domain/seaLayers/grid';
import {
  isWaveGridFile,
  sampleWaveGridAsOpenMeteoMarine,
  WAVE_GRID_REACH_NM,
  type WaveGridMarineSample,
} from '../../../src/domain/seaState/waveGridMarine';
import { haversineNm } from '../../../src/domain/math/geo';
import { isSameSea } from '../../../src/domain/seaState/sameSea';
import { withReleaseMirror } from './_release_mirror';

const ONE_MODEL_CYCLE_MS = 6 * 3_600_000;
const FALLBACK_TILE_MAX_AGE_MS = 36 * 3_600_000;
const WAVE_GRID_CACHE_OK_MS = 15 * 60_000;
const WAVE_GRID_CACHE_MISS_MS = 60_000;
const DEFAULT_MODEL_NAME = 'NOAA GFS 0.25° + WaveWatch III / ECMWF IFS (Open-Meteo Open Data)';
const MET_NO_USER_AGENT = 'CAELUS-Maritime/25.0 (https://caelusmaritime.dev; ops@caelusmaritime.dev)';
export const SEA_LAYERS_WAVE_GRID_URL =
  'https://github.com/borabirhekimoglu8-ops/CAELUS/releases/download/sea-layers-latest/sea_layers_waves.json';

export interface RoutedWeatherResult {
  marine: OpenMeteoMarineJson | null;
  weather: OpenMeteoForecastJson | null;
  sources: string[];
  evidence: WeatherEvidenceMeta;
}

export interface WeatherRouterOptions {
  env?: PagesEnv;
  assetsFetch?: PagesAssetsFetcher['fetch'];
  fetchFn?: typeof fetch;
  forecastDays?: number;
  nowMs?: number;
  tunnelTimeoutMs?: number;
  /** Optional preloaded tile pack (for deterministic tests or pre-fetched isolates). */
  fallbackPack?: WeatherFallbackTilePack | null;
  /** Optional preloaded global GFS-Wave grid (for deterministic tests). */
  waveGrid?: WaveGridFile | null;
  /** Explicitly disable fallback tiles, MET Norway, and global wave grid (e.g. kill-both resilience tests). */
  disableFallback?: boolean;
  /** Explicitly skip live MET Norway secondary fallback (tile pack still checked unless disableFallback=true). */
  disableMetNoFallback?: boolean;
  /** Explicitly skip global sea-layers GFS-Wave grid fallback. */
  disableWaveGridFallback?: boolean;
}

interface CachedWeatherEntry {
  marine: OpenMeteoMarineJson | null;
  weather: OpenMeteoForecastJson | null;
  sources: string[];
  model_name: string;
  model_run_utc: string;
  valid_utc: string;
  fetched_utc: string;
  source_url: string;
  wave_cell?: WeatherEvidenceMeta['wave_cell'];
}

const memoryWeatherCache = new Map<string, CachedWeatherEntry>();
let cachedTilePack: { loadedAtMs: number; pack: WeatherFallbackTilePack | null } | null = null;
let cachedWaveGrid: { loadedAtMs: number; grid: WaveGridFile | null } | null = null;

export function clearWeatherRouterCachesForTests(): void {
  memoryWeatherCache.clear();
  cachedTilePack = null;
  cachedWaveGrid = null;
}

function coordCacheKey(lat: number, lon: number): string {
  // v2: entries written before the same-sea rule may hold the wave of another sea.
  return `wx-cache:v2:${(Math.round(lat * 4) / 4).toFixed(2)},${(Math.round(lon * 4) / 4).toFixed(2)}`;
}

function deriveModelRunUtc(nowMs: number, fallbackTimeIso?: string | null): string {
  const baseMs = fallbackTimeIso && Number.isFinite(Date.parse(fallbackTimeIso)) ? Date.parse(fallbackTimeIso) : nowMs;
  // Standard GFS / ECMWF synoptic 6-hour run cycles (00Z, 06Z, 12Z, 18Z)
  const d = new Date(baseMs);
  const runHour = Math.floor(d.getUTCHours() / 6) * 6;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), runHour, 0, 0)).toISOString();
}

function extractValidUtc(marine: OpenMeteoMarineJson | null, weather: OpenMeteoForecastJson | null, nowIso: string): string {
  const raw =
    (typeof marine?.current?.time === 'string' && marine.current.time) ||
    (typeof weather?.current?.time === 'string' && weather.current.time) ||
    null;
  if (!raw) return nowIso;
  const iso = /Z$|[+-]\d\d:\d\d$/.test(raw) ? raw : `${raw}:00Z`;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : nowIso;
}

async function fetchJsonAbortable<T>(
  url: string,
  fetchFn: typeof fetch,
  headers: Record<string, string>,
  timeoutMs: number
): Promise<T | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetchFn(url, { method: 'GET', headers, signal: ctrl.signal });
    if (!resp.ok) return null;
    const data = (await resp.json()) as T;
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function readLastCache(key: string, env?: PagesEnv): Promise<CachedWeatherEntry | null> {
  const mem = memoryWeatherCache.get(key);
  if (mem) return mem;
  if (env?.SHIP_PHOTOS) {
    try {
      const buf = await env.SHIP_PHOTOS.get(key, 'arrayBuffer');
      if (buf) {
        const parsed = JSON.parse(new TextDecoder().decode(buf)) as CachedWeatherEntry;
        if (parsed && (parsed.marine || parsed.weather)) {
          memoryWeatherCache.set(key, parsed);
          return parsed;
        }
      }
    } catch {
      // ignore KV error
    }
  }
  return null;
}

async function writeLastCache(key: string, entry: CachedWeatherEntry, env?: PagesEnv): Promise<void> {
  memoryWeatherCache.set(key, entry);
  if (memoryWeatherCache.size > 400) {
    const oldestKey = memoryWeatherCache.keys().next().value;
    if (oldestKey) memoryWeatherCache.delete(oldestKey);
  }
  if (env?.SHIP_PHOTOS) {
    try {
      const bytes = new TextEncoder().encode(JSON.stringify(entry));
      await env.SHIP_PHOTOS.put(key, bytes);
    } catch {
      // non-fatal KV write error
    }
  }
}

async function loadFallbackTilePack(opts: WeatherRouterOptions, nowMs: number): Promise<WeatherFallbackTilePack | null> {
  if (opts.fallbackPack !== undefined) return opts.fallbackPack;
  if (cachedTilePack && nowMs >= cachedTilePack.loadedAtMs && nowMs - cachedTilePack.loadedAtMs < 15 * 60_000) {
    return cachedTilePack.pack;
  }

  const fetchFn = opts.fetchFn ?? fetch;
  let pack: WeatherFallbackTilePack | null = null;

  // 1. Optional remote hourly GitHub Actions Release tile JSON (no card / no R2)
  const remoteUrl = opts.env?.CAELUS_WEATHER_FALLBACK_URL?.trim();
  if (remoteUrl && /^https:\/\//i.test(remoteUrl)) {
    pack = await fetchJsonAbortable<WeatherFallbackTilePack>(
      remoteUrl,
      fetchFn,
      { Accept: 'application/json', 'User-Agent': MET_NO_USER_AGENT },
      3500
    );
  }

  // 2. Workers static ASSETS `/data/weather_fallback_tiles.json`
  // Keep `env.ASSETS.fetch` bound to `env.ASSETS` so Cloudflare Workers does not throw Illegal invocation.
  if (!pack && (opts.assetsFetch || opts.env?.ASSETS?.fetch)) {
    try {
      const req = new Request('https://app.caelusmaritime.dev/data/weather_fallback_tiles.json');
      const resp =
        opts.env?.ASSETS && (!opts.assetsFetch || opts.assetsFetch === opts.env.ASSETS.fetch)
          ? await opts.env.ASSETS.fetch(req)
          : await opts.assetsFetch!(req);
      if (resp.ok) {
        pack = (await resp.json()) as WeatherFallbackTilePack;
      }
    } catch {
      // fall through
    }
  }

  cachedTilePack = { loadedAtMs: nowMs, pack };
  return pack;
}

function isFallbackPackFresh(pack: WeatherFallbackTilePack, nowMs: number): boolean {
  const genMs = Date.parse(pack.generated_utc);
  return Number.isFinite(genMs) && Math.abs(nowMs - genMs) <= FALLBACK_TILE_MAX_AGE_MS;
}

function waveCellOf(sample: WaveGridMarineSample | null): Pick<WeatherEvidenceMeta, 'wave_cell'> {
  return sample ? { wave_cell: { lat: sample.cellLat, lon: sample.cellLon, distance_nm: sample.distanceNm } } : {};
}

function hasMarineWaveHeight(marine: OpenMeteoMarineJson | null | undefined): boolean {
  const cur = marine?.current?.wave_height;
  return (typeof cur === 'number' && Number.isFinite(cur)) || hasHourlyValues(marine, 'wave_height');
}

const SAME_SEA_CELL_STEP_DEG = 2.5;
const SAME_SEA_CELL_LAT_MIN = -77.5;
const SAME_SEA_CELL_LON_MIN = -180;
const SAME_SEA_LON_CELLS = Math.round(360 / SAME_SEA_CELL_STEP_DEG);

function normalizeLon180(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

/**
 * Checks whether a fallback tile node lies in the same sea as `(lat, lon)` using the shared
 * `sameSea.ts` water-connectivity table. Prevents a tile up to 650 nm away from supplying a wave
 * height across land or a closed strait (e.g. Aegean -> Marmara, Mediterranean -> Suez).
 */
export function isSameSeaFallbackTile(
  lat: number,
  lon: number,
  nodeLat: number,
  nodeLon: number,
  distanceNm: number
): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(nodeLat) || !Number.isFinite(nodeLon)) {
    return false;
  }
  // Exact station/port hit (< 2 nm): same point.
  if (distanceNm <= 2) return true;
  const point = { lat, lon };
  const node = { lat: nodeLat, lon: nodeLon };
  // `sameSea.json` only guarantees water connectivity within `WAVE_GRID_REACH_NM` (180 nm) for sea cells;
  // bits for land cells or cells beyond 180 nm are RLE "don't care" bits and must never be trusted.
  if (distanceNm <= WAVE_GRID_REACH_NM && isSameSea(point, node) && isSameSea(node, point)) {
    return true;
  }

  // Coastal nodes may sit on a 2.5° cell center that falls on land; check whether both the
  // queried point and the tile node open onto at least one common 2.5° sea cell (`isSameSea(cell, cell)`)
  // within `WAVE_GRID_REACH_NM`.
  const r0 = Math.round((lat - SAME_SEA_CELL_LAT_MIN) / SAME_SEA_CELL_STEP_DEG);
  const c0 = Math.round(((((lon - SAME_SEA_CELL_LON_MIN) % 360) + 360) % 360) / SAME_SEA_CELL_STEP_DEG) % SAME_SEA_LON_CELLS;
  for (let dr = -1; dr <= 1; dr += 1) {
    const cellLat = SAME_SEA_CELL_LAT_MIN + (r0 + dr) * SAME_SEA_CELL_STEP_DEG;
    if (cellLat < -77.5 || cellLat > 77.5) continue;
    for (let dc = -1; dc <= 1; dc += 1) {
      const col = (((c0 + dc) % SAME_SEA_LON_CELLS) + SAME_SEA_LON_CELLS) % SAME_SEA_LON_CELLS;
      const cellLon = normalizeLon180(SAME_SEA_CELL_LON_MIN + col * SAME_SEA_CELL_STEP_DEG);
      const cell = { lat: cellLat, lon: cellLon };
      if (
        haversineNm(lat, lon, cellLat, cellLon) <= WAVE_GRID_REACH_NM &&
        haversineNm(nodeLat, nodeLon, cellLat, cellLon) <= WAVE_GRID_REACH_NM &&
        isSameSea(cell, cell) &&
        isSameSea(point, cell) &&
        isSameSea(node, cell)
      ) {
        return true;
      }
    }
  }
  return false;
}

async function loadSeaLayersWaveGrid(opts: WeatherRouterOptions, nowMs: number, timeoutMs: number): Promise<WaveGridFile | null> {
  if (opts.waveGrid !== undefined) return opts.waveGrid;
  if (cachedWaveGrid && nowMs >= cachedWaveGrid.loadedAtMs) {
    const ttl = cachedWaveGrid.grid ? WAVE_GRID_CACHE_OK_MS : WAVE_GRID_CACHE_MISS_MS;
    if (nowMs - cachedWaveGrid.loadedAtMs < ttl) return cachedWaveGrid.grid;
  }

  const baseFetch = opts.fetchFn ?? fetch;
  const mirroredFetch = withReleaseMirror(opts.env, baseFetch);
  const raw = await fetchJsonAbortable<unknown>(
    SEA_LAYERS_WAVE_GRID_URL,
    mirroredFetch,
    { Accept: 'application/json', 'User-Agent': MET_NO_USER_AGENT },
    timeoutMs
  );
  const grid = isWaveGridFile(raw) ? raw : null;
  cachedWaveGrid = { loadedAtMs: nowMs, grid };
  return grid;
}

interface MetNoForecastJson {
  properties?: {
    meta?: { updated_at?: string };
    timeseries?: Array<{
      time?: string;
      data?: { instant?: { details?: Record<string, number> } };
    }>;
  };
}

/**
 * Secondary live commercial-safe fallback: MET Norway Locationforecast & Oceanforecast 2.0 (CC BY 4.0).
 */
async function fetchMetNoAsOpenMeteoShape(
  lat: number,
  lon: number,
  fetchFn: typeof fetch,
  timeoutMs: number
): Promise<{
  marine: OpenMeteoMarineJson | null;
  weather: OpenMeteoForecastJson | null;
  sources: string[];
  modelRunUtc: string | null;
} | null> {
  const latStr = lat.toFixed(4);
  const lonStr = lon.toFixed(4);
  const locUrl = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${latStr}&lon=${lonStr}`;
  const oceanUrl = `https://api.met.no/weatherapi/oceanforecast/2.0/complete?lat=${latStr}&lon=${lonStr}`;
  const headers = { 'User-Agent': MET_NO_USER_AGENT, Accept: 'application/json' };

  const [loc, ocean] = await Promise.all([
    fetchJsonAbortable<MetNoForecastJson>(locUrl, fetchFn, headers, timeoutMs),
    fetchJsonAbortable<MetNoForecastJson>(oceanUrl, fetchFn, headers, timeoutMs),
  ]);
  if (!loc && !ocean) return null;

  const locSeries = loc?.properties?.timeseries ?? [];
  const oceanSeries = ocean?.properties?.timeseries ?? [];
  const loc0 = locSeries[0];
  const ocean0 = oceanSeries[0];
  const ld0 = loc0?.data?.instant?.details;
  const od0 = ocean0?.data?.instant?.details;

  const weather: OpenMeteoForecastJson | null = ld0
    ? {
        latitude: lat,
        longitude: lon,
        current: {
          time: (loc0?.time ?? new Date().toISOString()).slice(0, 16),
          wind_speed_10m: typeof ld0.wind_speed === 'number' ? Number((ld0.wind_speed * 1.943844).toFixed(1)) : undefined,
          wind_direction_10m: typeof ld0.wind_from_direction === 'number' ? Math.round(ld0.wind_from_direction) : undefined,
          temperature_2m: typeof ld0.air_temperature === 'number' ? Number(ld0.air_temperature.toFixed(1)) : undefined,
        },
        hourly: {
          time: locSeries.slice(0, 48).map((s) => (s.time ?? '').slice(0, 16)),
          wind_speed_10m: locSeries.slice(0, 48).map((s) => {
            const ws = s.data?.instant?.details?.wind_speed;
            return typeof ws === 'number' ? Number((ws * 1.943844).toFixed(1)) : null;
          }),
          wind_direction_10m: locSeries.slice(0, 48).map((s) => {
            const wd = s.data?.instant?.details?.wind_from_direction;
            return typeof wd === 'number' ? Math.round(wd) : null;
          }),
          temperature_2m: locSeries.slice(0, 48).map((s) => {
            const t = s.data?.instant?.details?.air_temperature;
            return typeof t === 'number' ? Number(t.toFixed(1)) : null;
          }),
        },
      }
    : null;

  const marine: OpenMeteoMarineJson | null = od0
    ? {
        latitude: lat,
        longitude: lon,
        current: {
          time: (ocean0?.time ?? new Date().toISOString()).slice(0, 16),
          wave_height: typeof od0.sea_surface_wave_height === 'number' ? Number(od0.sea_surface_wave_height.toFixed(2)) : undefined,
          wave_direction: typeof od0.sea_surface_wave_from_direction === 'number' ? Math.round(od0.sea_surface_wave_from_direction) : undefined,
          sea_surface_temperature: typeof od0.sea_water_temperature === 'number' ? Number(od0.sea_water_temperature.toFixed(1)) : undefined,
          ocean_current_velocity: typeof od0.sea_water_speed === 'number' ? Number((od0.sea_water_speed * 3.6).toFixed(2)) : undefined,
          ocean_current_direction: typeof od0.sea_water_to_direction === 'number' ? Math.round(od0.sea_water_to_direction) : undefined,
        },
        hourly: {
          time: oceanSeries.slice(0, 48).map((s) => (s.time ?? '').slice(0, 16)),
          wave_height: oceanSeries.slice(0, 48).map((s) => {
            const wh = s.data?.instant?.details?.sea_surface_wave_height;
            return typeof wh === 'number' ? Number(wh.toFixed(2)) : null;
          }),
        },
      }
    : null;

  if (!weather && !marine) return null;
  const sources: string[] = [];
  if (marine) sources.push(oceanUrl);
  if (weather) sources.push(locUrl);
  return {
    marine,
    weather,
    sources,
    modelRunUtc: ocean?.properties?.meta?.updated_at ?? loc?.properties?.meta?.updated_at ?? null,
  };
}

/**
 * Primary routed weather & sea-state fetcher:
 *   Tunnel (`self-host`, green) -> Fallback tiles / MET Norway (`fallback`, amber) -> Last cache (`cache`, grey).
 */
export async function fetchRoutedWeatherAndMarine(
  lat: number,
  lon: number,
  opts: WeatherRouterOptions = {}
): Promise<RoutedWeatherResult | null> {
  const nowMs = opts.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const fetchFn = opts.fetchFn ?? fetch;
  const forecastDays = opts.forecastDays ?? 8;
  const timeoutMs = opts.tunnelTimeoutMs ?? 4000;
  const cacheKey = coordCacheKey(lat, lon);

  // ── Tier 1: Self-hosted Open-Meteo via Cloudflare Tunnel ──
  const tunnelOrigin = (opts.env?.CAELUS_WEATHER_TUNNEL_URL || DEFAULT_SELFHOST_WEATHER_ORIGIN).replace(/\/+$/, '');
  const urls = selfHostOpenMeteoUrls(lat, lon, forecastDays, tunnelOrigin);
  const tunnelHeaders: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': MET_NO_USER_AGENT,
  };
  if (opts.env?.CAELUS_WEATHER_TUNNEL_TOKEN) {
    tunnelHeaders['X-Caelus-Weather-Token'] = opts.env.CAELUS_WEATHER_TUNNEL_TOKEN;
  }
  if (opts.env?.CAELUS_WEATHER_CF_ACCESS_ID && opts.env?.CAELUS_WEATHER_CF_ACCESS_SECRET) {
    tunnelHeaders['CF-Access-Client-Id'] = opts.env.CAELUS_WEATHER_CF_ACCESS_ID;
    tunnelHeaders['CF-Access-Client-Secret'] = opts.env.CAELUS_WEATHER_CF_ACCESS_SECRET;
  }

  const [rawTunnelMarine, rawTunnelWeather] = await Promise.all([
    fetchJsonAbortable<OpenMeteoMarineJson>(urls.marine, fetchFn, tunnelHeaders, timeoutMs),
    fetchJsonAbortable<OpenMeteoForecastJson>(urls.weather, fetchFn, tunnelHeaders, timeoutMs),
  ]);
  // A 200 with empty series (model not synced) is not a reading: treat it like a dead tunnel.
  const tunnelMarine = hasHourlyValues(rawTunnelMarine, 'wave_height') ? rawTunnelMarine : null;
  const tunnelWeather = hasHourlyValues(rawTunnelWeather, 'wind_speed_10m') ? rawTunnelWeather : null;

  if (tunnelMarine || tunnelWeather) {
    const validUtc = extractValidUtc(tunnelMarine, tunnelWeather, nowIso);
    const modelRunUtc = deriveModelRunUtc(nowMs, validUtc);
    const ageMs = Math.max(0, nowMs - Date.parse(modelRunUtc));
    const sources: string[] = [];
    if (tunnelMarine) sources.push(urls.marine);
    if (tunnelWeather) sources.push(urls.weather);
    const sourceUrl = sources[0] ?? urls.marine;

    const entry: CachedWeatherEntry = {
      marine: tunnelMarine,
      weather: tunnelWeather,
      sources,
      model_name: DEFAULT_MODEL_NAME,
      model_run_utc: modelRunUtc,
      valid_utc: validUtc,
      fetched_utc: nowIso,
      source_url: sourceUrl,
    };
    await writeLastCache(cacheKey, entry, opts.env);

    return {
      marine: tunnelMarine,
      weather: tunnelWeather,
      sources,
      evidence: {
        model_name: DEFAULT_MODEL_NAME,
        model_run_utc: modelRunUtc,
        valid_utc: validUtc,
        fetched_utc: nowIso,
        source_path: 'self-host',
        trust_dot: ageMs <= ONE_MODEL_CYCLE_MS ? 'green' : 'amber',
        attribution: WEATHER_ATTRIBUTION,
        source_url: sourceUrl,
      },
    };
  }

  // ── Tier 2: Fresh Fallback Tiles -> Live MET Norway + Global CAELUS GFS-Wave Grid ──
  if (!opts.disableFallback) {
    const waveGridEnabled =
      !opts.disableWaveGridFallback && !(opts.disableMetNoFallback && opts.waveGrid === undefined);

    const pack = await loadFallbackTilePack(opts, nowMs);
    const tileHit = pack && isFallbackPackFresh(pack, nowMs) ? lookupFallbackTileNode(pack, lat, lon, 650) : null;
    if (tileHit && pack) {
      const sameSeaTile = isSameSeaFallbackTile(lat, lon, tileHit.node.lat, tileHit.node.lon, tileHit.distanceNm);
      let marine = sameSeaTile ? tileHit.node.marine : null;
      const sources = [`${pack.source_url}#node=${tileHit.node.id}`];
      let modelName = pack.model_name || DEFAULT_MODEL_NAME;
      let attribution = pack.attribution || WEATHER_ATTRIBUTION;
      let gridSample: WaveGridMarineSample | null = null;
      if (!hasMarineWaveHeight(marine) && waveGridEnabled) {
        const grid = await loadSeaLayersWaveGrid(opts, nowMs, timeoutMs);
        gridSample = sampleWaveGridAsOpenMeteoMarine(grid, lat, lon, nowMs);
        if (gridSample) {
          marine = gridSample.marine;
          sources.push(`${SEA_LAYERS_WAVE_GRID_URL}#cell=${gridSample.cellLat},${gridSample.cellLon}`);
          if (!/gfswave|wavewatch/i.test(modelName)) {
            modelName = `${modelName} + NOAA GFS-Wave 2.5° (${gridSample.model})`;
          }
          if (!/noaa/i.test(attribution)) {
            attribution = `${attribution} · NOAA NCEP GFS-Wave (Public Domain)`;
          }
        }
      }
      const validUtc = extractValidUtc(marine, tileHit.node.weather, pack.generated_utc);
      const sourceUrl = sources[0]!;
      const entry: CachedWeatherEntry = {
        marine,
        weather: tileHit.node.weather,
        sources,
        model_name: modelName,
        model_run_utc: pack.model_run_utc,
        valid_utc: validUtc,
        fetched_utc: pack.generated_utc,
        source_url: sourceUrl,
        ...waveCellOf(gridSample),
      };
      await writeLastCache(cacheKey, entry, opts.env);
      return {
        marine,
        weather: tileHit.node.weather,
        sources,
        evidence: {
          model_name: modelName,
          model_run_utc: pack.model_run_utc,
          valid_utc: validUtc,
          fetched_utc: pack.generated_utc,
          source_path: 'fallback',
          trust_dot: 'amber',
          attribution,
          source_url: sourceUrl,
          ...waveCellOf(gridSample),
        },
      };
    }

    const metNo = !opts.disableMetNoFallback ? await fetchMetNoAsOpenMeteoShape(lat, lon, fetchFn, timeoutMs) : null;
    let gridSample: WaveGridMarineSample | null = null;
    if (!hasMarineWaveHeight(metNo?.marine) && waveGridEnabled) {
      const grid = await loadSeaLayersWaveGrid(opts, nowMs, timeoutMs);
      gridSample = sampleWaveGridAsOpenMeteoMarine(grid, lat, lon, nowMs);
    }

    if (metNo || gridSample) {
      const marine = hasMarineWaveHeight(metNo?.marine) ? metNo!.marine : (gridSample?.marine ?? metNo?.marine ?? null);
      const weather = metNo?.weather ?? null;
      const sources = [...(metNo?.sources ?? [])];
      if (gridSample) {
        sources.push(`${SEA_LAYERS_WAVE_GRID_URL}#cell=${gridSample.cellLat},${gridSample.cellLon}`);
      }
      const validUtc = extractValidUtc(marine, weather, gridSample?.validUtc ?? nowIso);
      const modelRunUtc = metNo?.modelRunUtc ?? deriveModelRunUtc(nowMs, gridSample?.generatedUtc ?? validUtc);
      const sourceUrl = sources[0] ?? SEA_LAYERS_WAVE_GRID_URL;
      const modelName =
        metNo && gridSample
          ? `MET Norway Locationforecast 2.0 + NOAA GFS-Wave 2.5° (${gridSample.model})`
          : metNo
            ? 'MET Norway Locationforecast + Oceanforecast 2.0 (ECMWF/Barents)'
            : `NOAA GFS-Wave 2.5° (${gridSample!.model}, Open-Meteo Open Data)`;
      const attribution =
        metNo && gridSample
          ? `MET Norway Locationforecast (CC BY 4.0) · NOAA NCEP GFS-Wave (Public Domain) · ${WEATHER_ATTRIBUTION}`
          : metNo
            ? `MET Norway Location/Oceanforecast (CC BY 4.0) · ${WEATHER_ATTRIBUTION}`
            : `NOAA NCEP GFS-Wave (Public Domain) · ${WEATHER_ATTRIBUTION}`;
      const entry: CachedWeatherEntry = {
        marine,
        weather,
        sources,
        model_name: modelName,
        model_run_utc: modelRunUtc,
        valid_utc: validUtc,
        fetched_utc: nowIso,
        source_url: sourceUrl,
        ...waveCellOf(gridSample),
      };
      await writeLastCache(cacheKey, entry, opts.env);
      return {
        marine,
        weather,
        sources,
        evidence: {
          model_name: modelName,
          model_run_utc: modelRunUtc,
          valid_utc: validUtc,
          fetched_utc: nowIso,
          source_path: 'fallback',
          trust_dot: 'amber',
          attribution,
          source_url: sourceUrl,
          ...waveCellOf(gridSample),
        },
      };
    }
  }

  // ── Tier 3: Last Real Cached Value (`grey` trust dot, original timestamp, zero fabrication) ──
  const cached = await readLastCache(cacheKey, opts.env);
  if (cached) {
    return {
      marine: cached.marine,
      weather: cached.weather,
      sources: cached.sources,
      evidence: {
        model_name: cached.model_name,
        model_run_utc: cached.model_run_utc,
        valid_utc: cached.valid_utc,
        fetched_utc: cached.fetched_utc,
        source_path: 'cache',
        trust_dot: 'grey',
        attribution: WEATHER_ATTRIBUTION,
        source_url: cached.source_url,
        ...(cached.wave_cell ? { wave_cell: cached.wave_cell } : {}),
      },
    };
  }

  return null;
}
