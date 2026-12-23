#!/usr/bin/env node
/**
 * CAELUS Track 0 — Hourly Compact Weather & Sea-State Fallback Tile Generator
 *
 * Extracts compact 48 h marine + atmospheric tiles for the 20 5-continent global validation points
 * plus major global maritime chokepoints from either:
 *   1. A local/self-hosted unmodified Open-Meteo instance synced from keyless AWS `s3://openmeteo`
 *      (`--source-origin http://127.0.0.1:8080`), OR
 *   2. Commercially usable keyless MET Norway Locationforecast + Oceanforecast 2.0 (CC BY 4.0)
 *
 * Writes `public/data/weather_fallback_tiles.json` (compact, < 250 KB, zero R2 / zero card).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_PATH = path.join(REPO_ROOT, 'public', 'data', 'weather_fallback_tiles.json');
const UA = 'CAELUS-Maritime/25.0 (https://caelusmaritime.dev; ops@caelusmaritime.dev)';

const GLOBAL_NODES = [
  // 20 5-continent validation points (ports + chokepoints + open ocean)
  { id: 'NLRTM', label: 'Rotterdam (North Sea)', continent: 'Europe', lat: 51.985, lon: 3.92 },
  { id: 'GRPIR', label: 'Piraeus (Aegean Sea)', continent: 'Europe', lat: 37.9, lon: 23.62 },
  { id: 'TRIST', label: 'Istanbul Bosphorus Approach', continent: 'Europe', lat: 41.24, lon: 29.12 },
  { id: 'ESALG', label: 'Strait of Gibraltar / Algeciras', continent: 'Europe', lat: 36.02, lon: -5.42 },
  { id: 'USHOU', label: 'Houston Ship Channel (Gulf)', continent: 'Americas', lat: 29.32, lon: -94.68 },
  { id: 'BRSSZ', label: 'Santos (South Atlantic)', continent: 'Americas', lat: -24.05, lon: -46.32 },
  { id: 'PABLB', label: 'Panama Canal Pacific Approach', continent: 'Americas', lat: 8.85, lon: -79.55 },
  { id: 'CAVAN', label: 'Vancouver / Juan de Fuca', continent: 'Americas', lat: 48.42, lon: -124.75 },
  { id: 'EGPSD', label: 'Port Said / Suez North', continent: 'Africa', lat: 31.34, lon: 32.35 },
  { id: 'ZACPT', label: 'Cape Town / Cape of Good Hope', continent: 'Africa', lat: -33.9, lon: 18.25 },
  { id: 'SNDKR', label: 'Dakar (West Africa)', continent: 'Africa', lat: 14.68, lon: -17.35 },
  { id: 'KEMBA', label: 'Mombasa (Indian Ocean)', continent: 'Africa', lat: -4.1, lon: 39.72 },
  { id: 'SGSIN', label: 'Singapore Strait', continent: 'Asia', lat: 1.18, lon: 103.85 },
  { id: 'AEFJR', label: 'Fujairah / Strait of Hormuz', continent: 'Asia', lat: 25.2, lon: 56.5 },
  { id: 'JPTOK', label: 'Tokyo Bay Entrance', continent: 'Asia', lat: 35.15, lon: 139.78 },
  { id: 'KRPUS', label: 'Busan (Korea Strait)', continent: 'Asia', lat: 35.02, lon: 129.1 },
  { id: 'AUSYD', label: 'Sydney / Tasman Sea', continent: 'Oceania', lat: -33.85, lon: 151.35 },
  { id: 'NZAKL', label: 'Auckland / Hauraki Gulf', continent: 'Oceania', lat: -36.68, lon: 175.05 },
  { id: 'NATL_MID', label: 'North Atlantic Mid-Ocean', continent: 'OpenOcean', lat: 42.5, lon: -35.0 },
  { id: 'IND_MID', label: 'Central Indian Ocean Route', continent: 'OpenOcean', lat: 6.0, lon: 76.5 },
  // Key additional chokepoints & beachhead ports
  { id: 'TRMER', label: 'Mersin Eastern Med', continent: 'Europe', lat: 36.75, lon: 34.65 },
  { id: 'TRCNK', label: 'Canakkale / Dardanelles', continent: 'Europe', lat: 40.15, lon: 26.4 },
  { id: 'YEADE', label: 'Bab el-Mandeb / Aden', continent: 'Africa', lat: 12.6, lon: 43.4 },
  { id: 'GBDOV', label: 'Dover Strait / English Channel', continent: 'Europe', lat: 51.05, lon: 1.5 },
];

const MARINE_VARS = 'wave_height,wave_direction,wave_period,swell_wave_height';
const WX_VARS = 'wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility,weather_code,temperature_2m';
const SELFHOST_MARINE_MODEL = 'ncep_gfswave025';
const SELFHOST_FORECAST_MODEL = 'ncep_gfs025';

function hasNumericSeries(json, key) {
  const arr = json?.hourly?.[key];
  return Array.isArray(arr) && arr.some((v) => typeof v === 'number' && Number.isFinite(v));
}

function parseArgs(argv) {
  let sourceOrigin = null;
  let outPath = OUT_PATH;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--source-origin' && argv[i + 1]) sourceOrigin = argv[++i].replace(/\/+$/, '');
    else if (argv[i] === '--out' && argv[i + 1]) outPath = path.resolve(argv[++i]);
  }
  return { sourceOrigin, outPath };
}

async function fetchJson(url, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: ctrl.signal });
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function fetchFromSelfHost(origin, node) {
  const ll = `latitude=${node.lat.toFixed(4)}&longitude=${node.lon.toFixed(4)}`;
  const [rawMarine, rawWeather] = await Promise.all([
    fetchJson(`${origin}/v1/marine?${ll}&current=${MARINE_VARS}&hourly=${MARINE_VARS}&forecast_days=2&timezone=GMT&cell_selection=sea&models=${SELFHOST_MARINE_MODEL}`),
    fetchJson(`${origin}/v1/forecast?${ll}&current=${WX_VARS}&hourly=${WX_VARS}&forecast_days=2&timezone=GMT&wind_speed_unit=kn&models=${SELFHOST_FORECAST_MODEL}`),
  ]);
  const marine = hasNumericSeries(rawMarine, 'wave_height') ? rawMarine : null;
  const weather = hasNumericSeries(rawWeather, 'wind_speed_10m') ? rawWeather : null;
  return { marine, weather };
}

async function fetchFromMetNo(node) {
  const ll = `lat=${node.lat.toFixed(4)}&lon=${node.lon.toFixed(4)}`;
  const [loc, ocean] = await Promise.all([
    fetchJson(`https://api.met.no/weatherapi/locationforecast/2.0/compact?${ll}`),
    fetchJson(`https://api.met.no/weatherapi/oceanforecast/2.0/complete?${ll}`),
  ]);
  const locTs = (loc?.properties?.timeseries ?? []).slice(0, 48);
  const oceanTs = (ocean?.properties?.timeseries ?? []).slice(0, 48);
  const l0 = locTs[0]?.data?.instant?.details;
  const o0 = oceanTs[0]?.data?.instant?.details;

  const weather = l0
    ? {
        latitude: node.lat,
        longitude: node.lon,
        current: {
          time: (locTs[0]?.time ?? new Date().toISOString()).slice(0, 16),
          wind_speed_10m: typeof l0.wind_speed === 'number' ? Number((l0.wind_speed * 1.943844).toFixed(1)) : undefined,
          wind_direction_10m: typeof l0.wind_from_direction === 'number' ? Math.round(l0.wind_from_direction) : undefined,
          temperature_2m: typeof l0.air_temperature === 'number' ? Number(l0.air_temperature.toFixed(1)) : undefined,
        },
        hourly: {
          time: locTs.map((s) => (s.time ?? '').slice(0, 16)),
          wind_speed_10m: locTs.map((s) =>
            typeof s.data?.instant?.details?.wind_speed === 'number'
              ? Number((s.data.instant.details.wind_speed * 1.943844).toFixed(1))
              : null
          ),
          wind_direction_10m: locTs.map((s) =>
            typeof s.data?.instant?.details?.wind_from_direction === 'number'
              ? Math.round(s.data.instant.details.wind_from_direction)
              : null
          ),
          temperature_2m: locTs.map((s) =>
            typeof s.data?.instant?.details?.air_temperature === 'number'
              ? Number(s.data.instant.details.air_temperature.toFixed(1))
              : null
          ),
        },
      }
    : null;

  const marine = o0
    ? {
        latitude: node.lat,
        longitude: node.lon,
        current: {
          time: (oceanTs[0]?.time ?? new Date().toISOString()).slice(0, 16),
          wave_height: typeof o0.sea_surface_wave_height === 'number' ? Number(o0.sea_surface_wave_height.toFixed(2)) : undefined,
          wave_direction: typeof o0.sea_surface_wave_from_direction === 'number' ? Math.round(o0.sea_surface_wave_from_direction) : undefined,
          sea_surface_temperature: typeof o0.sea_water_temperature === 'number' ? Number(o0.sea_water_temperature.toFixed(1)) : undefined,
          ocean_current_velocity: typeof o0.sea_water_speed === 'number' ? Number((o0.sea_water_speed * 3.6).toFixed(2)) : undefined,
        },
        hourly: {
          time: oceanTs.map((s) => (s.time ?? '').slice(0, 16)),
          wave_height: oceanTs.map((s) =>
            typeof s.data?.instant?.details?.sea_surface_wave_height === 'number'
              ? Number(s.data.instant.details.sea_surface_wave_height.toFixed(2))
              : null
          ),
        },
      }
    : null;

  return { marine, weather };
}

async function main() {
  const { sourceOrigin, outPath } = parseArgs(process.argv.slice(2));
  const now = new Date();
  const nowIso = now.toISOString();
  const runHour = Math.floor(now.getUTCHours() / 6) * 6;
  const modelRunUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), runHour, 0, 0)).toISOString();

  const nodes = await Promise.all(
    GLOBAL_NODES.map(async (node) => {
      const data = sourceOrigin ? await fetchFromSelfHost(sourceOrigin, node) : await fetchFromMetNo(node);
      return {
        id: node.id,
        label: node.label,
        continent: node.continent,
        lat: node.lat,
        lon: node.lon,
        marine: data.marine,
        weather: data.weather,
      };
    })
  );

  const validNodes = nodes.filter((n) => n.marine || n.weather);
  const marineCount = validNodes.filter((n) => n.marine).length;
  if (validNodes.length === 0 || (sourceOrigin && marineCount === 0)) {
    process.stderr.write(
      `[build-weather-fallback-tiles] Insufficient upstream data (valid=${validNodes.length}, marine=${marineCount}).\n`
    );
    process.exit(1);
  }

  const pack = {
    version: 1,
    generated_utc: nowIso,
    model_run_utc: modelRunUtc,
    model_name: sourceOrigin
      ? 'NOAA GFS 0.25° + WaveWatch III / ECMWF IFS (Open-Meteo AWS Open Data)'
      : 'MET Norway Locationforecast + Oceanforecast 2.0 (ECMWF/Barents CC BY 4.0)',
    attribution:
      'Weather data by Open-Meteo.com (CC BY 4.0), ECMWF (CC BY 4.0), MET Norway (CC BY 4.0) & NOAA NCEP (Public Domain)',
    source_url: sourceOrigin ? `${sourceOrigin}/v1/forecast` : 'https://api.met.no/weatherapi/locationforecast/2.0/compact',
    nodes: validNodes,
  };

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const raw = JSON.stringify(pack);
  fs.writeFileSync(outPath, raw, 'utf8');
  process.stdout.write(
    `[build-weather-fallback-tiles] Wrote ${validNodes.length}/${GLOBAL_NODES.length} global nodes (${(raw.length / 1024).toFixed(1)} KB) -> ${outPath}\n`
  );
}

main().catch((err) => {
  process.stderr.write(`[build-weather-fallback-tiles] ERROR: ${err?.message || err}\n`);
  process.exit(1);
});
