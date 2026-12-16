// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { onRequestGet as flagsGet } from '../../functions/api/v1/flags';
import { onRequestGet as seaStateGet } from '../../functions/api/v1/sea-state';
import {
  clearWeatherRouterCachesForTests,
  fetchRoutedWeatherAndMarine,
} from '../../functions/api/v1/_weather_router';
import {
  TWENTY_GLOBAL_VALIDATION_POINTS,
  lookupFallbackTileNode,
  type WeatherFallbackTilePack,
} from '../../src/domain/seaState/fallbackTiles';
import { WEATHER_ATTRIBUTION } from '../../src/domain/seaState/seaState';
import { createKv } from '../helpers/d1Sqlite';

const REPO_ROOT = path.resolve(__dirname, '../..');

function makeHourlySeries(baseIso: string, waveBase: number, windBase: number) {
  const startMs = Date.parse(baseIso);
  const times = Array.from({ length: 48 }, (_, h) =>
    new Date(startMs + h * 3_600_000).toISOString().slice(0, 16)
  );
  return {
    marine: {
      current: {
        time: times[0],
        wave_height: waveBase,
        wave_direction: 235,
        wave_period: 6.4,
        swell_wave_height: Number((waveBase * 0.6).toFixed(2)),
        sea_surface_temperature: 18.2,
      },
      hourly: {
        time: times,
        wave_height: times.map((_, i) => Number((waveBase + (i % 6) * 0.05).toFixed(2))),
        wave_period: times.map(() => 6.4),
      },
    },
    weather: {
      current: {
        time: times[0],
        wind_speed_10m: windBase,
        wind_direction_10m: 240,
        wind_gusts_10m: Number((windBase + 4).toFixed(1)),
        visibility: 18520,
        weather_code: 1,
        temperature_2m: 16.5,
      },
      hourly: {
        time: times,
        wind_speed_10m: times.map((_, i) => Number((windBase + (i % 5) * 0.4).toFixed(1))),
        wind_direction_10m: times.map(() => 240),
        temperature_2m: times.map(() => 16.5),
      },
    },
  };
}

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...collectSourceFiles(full));
    else if (/\.(ts|tsx|js|mjs|cjs)$/.test(ent.name)) out.push(full);
  }
  return out;
}

describe('Task 13 Track 0 — Own Weather & Sea-State Service (`weather_selfhost`)', () => {
  afterEach(() => {
    clearWeatherRouterCachesForTests();
    vi.unstubAllGlobals();
  });

  it('AC 3: production code in functions/ and src/ makes ZERO calls to api.open-meteo.com or marine-api.open-meteo.com', () => {
    const dirs = [path.join(REPO_ROOT, 'functions'), path.join(REPO_ROOT, 'src')];
    const violations: string[] = [];
    for (const dir of dirs) {
      for (const file of collectSourceFiles(dir)) {
        const text = fs.readFileSync(file, 'utf8');
        if (/api\.open-meteo\.com|marine-api\.open-meteo\.com/i.test(text)) {
          violations.push(path.relative(REPO_ROOT, file));
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('AC 1 (router unit test, synthetic series): 20 global points across 5 continents + open ocean route through the self-host tier with 48h series and green evidence; real self-host vs hosted parity is measured by .github/workflows/weather-selfhost-measure.yml', async () => {
    expect(TWENTY_GLOBAL_VALIDATION_POINTS).toHaveLength(20);
    const continents = new Set(TWENTY_GLOBAL_VALIDATION_POINTS.map((p) => p.continent));
    expect(continents.has('Europe')).toBe(true);
    expect(continents.has('Americas')).toBe(true);
    expect(continents.has('Africa')).toBe(true);
    expect(continents.has('Asia')).toBe(true);
    expect(continents.has('Oceania')).toBe(true);

    const nowIso = '2026-12-15T12:00:00.000Z';
    const nowMs = Date.parse(nowIso);
    const syntheticPack: WeatherFallbackTilePack = {
      version: 1,
      generated_utc: nowIso,
      model_run_utc: '2026-12-15T12:00:00.000Z',
      model_name: 'NOAA GFS 0.25° + WaveWatch III (AWS Open Data)',
      attribution: WEATHER_ATTRIBUTION,
      source_url: 'https://wx.caelusmaritime.dev/v1/forecast',
      nodes: TWENTY_GLOBAL_VALIDATION_POINTS.map((pt, idx) => {
        const series = makeHourlySeries(nowIso, Number((0.8 + (idx % 5) * 0.3).toFixed(2)), 10 + (idx % 8));
        return {
          id: pt.id,
          label: pt.label,
          continent: pt.continent,
          lat: pt.lat,
          lon: pt.lon,
          marine: series.marine,
          weather: series.weather,
        };
      }),
    };

    for (const pt of TWENTY_GLOBAL_VALIDATION_POINTS) {
      const hit = lookupFallbackTileNode(syntheticPack, pt.lat, pt.lon, 50);
      expect(hit, `Missing tile for ${pt.id}`).not.toBeNull();
      const stubFetch: typeof fetch = vi.fn(async (input) => {
        const url = String(input);
        if (url.includes('/v1/marine')) return Response.json(hit!.node.marine);
        if (url.includes('/v1/forecast')) return Response.json(hit!.node.weather);
        return new Response('', { status: 404 });
      });

      const selfHost = await fetchRoutedWeatherAndMarine(pt.lat, pt.lon, {
        fetchFn: stubFetch,
        nowMs,
        fallbackPack: syntheticPack,
      });
      expect(selfHost).not.toBeNull();
      expect(selfHost!.evidence.source_path).toBe('self-host');
      expect(selfHost!.evidence.trust_dot).toBe('green');
      const waveArr = selfHost!.marine?.hourly?.wave_height;
      expect(Array.isArray(waveArr) ? waveArr.length : 0).toBe(48);
      expect(Math.abs((selfHost!.marine?.current?.wave_height as number) - (hit!.node.marine?.current?.wave_height as number))).toBeLessThanOrEqual(0.05);
    }
  });

  it('AC 2: kill tunnel -> fallback tiles (amber dot); kill both -> last cached value (grey dot); uncached fails closed (503, nothing invented)', async () => {
    const kv = createKv();
    const env = {
      SHIP_PHOTOS: kv,
      CAELUS_WEATHER_TUNNEL_URL: 'https://wx.caelusmaritime.dev',
      CAELUS_WEATHER_TUNNEL_TOKEN: 'test-tunnel-secret',
    };
    const t0Iso = '2026-12-15T12:15:00.000Z';
    const t0Ms = Date.parse(t0Iso);
    const liveData = makeHourlySeries('2026-12-15T12:00:00.000Z', 1.45, 16.2);
    const fallbackPack: WeatherFallbackTilePack = {
      version: 1,
      generated_utc: '2026-12-15T11:17:00.000Z',
      model_run_utc: '2026-12-15T06:00:00.000Z',
      model_name: 'NOAA GFS 0.25° + WaveWatch III (Hourly Tile Fallback)',
      attribution: WEATHER_ATTRIBUTION,
      source_url: 'https://github.com/borabirhekimoglu8-ops/CAELUS/releases/download/weather-tiles-latest/weather_fallback_tiles.json',
      nodes: [
        {
          id: 'NLRTM',
          label: 'Rotterdam (North Sea)',
          continent: 'Europe',
          lat: 51.985,
          lon: 3.92,
          marine: makeHourlySeries('2026-12-15T11:00:00.000Z', 1.5, 16.0).marine,
          weather: makeHourlySeries('2026-12-15T11:00:00.000Z', 1.5, 16.0).weather,
        },
      ],
    };

    // 1. Tunnel UP -> self-host + GREEN trust dot + auth header sent
    let sawAuthHeader = false;
    const okFetch: typeof fetch = vi.fn(async (input, init) => {
      const hdrs = (init?.headers as Record<string, string>) ?? {};
      if (hdrs['X-Caelus-Weather-Token'] === 'test-tunnel-secret') sawAuthHeader = true;
      const url = String(input);
      if (url.includes('/v1/marine')) return Response.json(liveData.marine);
      if (url.includes('/v1/forecast')) return Response.json(liveData.weather);
      return new Response('', { status: 404 });
    });

    const r1 = await seaStateGet(
      { request: new Request('https://app.caelusmaritime.dev/api/v1/sea-state?lat=51.985&lon=3.92&hours=48'), env, params: {} },
      { fetchFn: okFetch, nowMs: t0Ms, fallbackPack }
    );
    expect(r1.status).toBe(200);
    const b1 = (await r1.json()) as any;
    expect(sawAuthHeader).toBe(true);
    expect(b1.evidence.source_path).toBe('self-host');
    expect(b1.evidence.trust_dot).toBe('green');
    expect(b1.evidence.attribution).toContain('Open-Meteo.com (CC BY 4.0)');
    expect(b1.current.waveHeightM).toBe(1.45);

    // 2. Kill the tunnel -> fallback tiles respond with AMBER dot
    const deadFetch: typeof fetch = vi.fn(async () => new Response('tunnel down', { status: 502 }));
    const r2 = await seaStateGet(
      { request: new Request('https://app.caelusmaritime.dev/api/v1/sea-state?lat=51.985&lon=3.92&hours=48'), env, params: {} },
      { fetchFn: deadFetch, nowMs: t0Ms + 600_000, fallbackPack }
    );
    expect(r2.status).toBe(200);
    const b2 = (await r2.json()) as any;
    expect(b2.evidence.source_path).toBe('fallback');
    expect(b2.evidence.trust_dot).toBe('amber');
    expect(b2.current.waveHeightM).toBe(1.5);

    // 3. Kill BOTH tunnel AND fallback -> serves last real cached reading with GREY dot and original timestamp
    const r3 = await seaStateGet(
      { request: new Request('https://app.caelusmaritime.dev/api/v1/sea-state?lat=51.985&lon=3.92&hours=48'), env, params: {} },
      { fetchFn: deadFetch, nowMs: t0Ms + 3_600_000, disableFallback: true }
    );
    expect(r3.status).toBe(200);
    const b3 = (await r3.json()) as any;
    expect(b3.evidence.source_path).toBe('cache');
    expect(b3.evidence.trust_dot).toBe('grey');
    expect(b3.evidence.fetched_utc).toBe('2026-12-15T11:17:00.000Z');
    expect(b3.current.waveHeightM).toBe(1.5);

    // 4. Kill BOTH on an uncached coordinate -> 503 fail-closed, NEVER invents a value
    const r4 = await seaStateGet(
      { request: new Request('https://app.caelusmaritime.dev/api/v1/sea-state?lat=-55.0&lon=-120.0'), env, params: {} },
      { fetchFn: deadFetch, nowMs: t0Ms + 3_600_000, disableFallback: true }
    );
    expect(r4.status).toBe(503);
  });

  it('AC 2b: a self-host answer with empty series (model not synced) falls through to the fallback tiles instead of showing green with no values', async () => {
    const nowIso = '2026-12-15T12:15:00.000Z';
    const tile = makeHourlySeries('2026-12-15T11:00:00.000Z', 1.5, 16.0);
    const fallbackPack: WeatherFallbackTilePack = {
      version: 1,
      generated_utc: '2026-12-15T11:17:00.000Z',
      model_run_utc: '2026-12-15T06:00:00.000Z',
      model_name: 'NOAA GFS 0.25° + WaveWatch III (Hourly Tile Fallback)',
      attribution: WEATHER_ATTRIBUTION,
      source_url: 'https://github.com/borabirhekimoglu8-ops/CAELUS/releases/download/weather-tiles-latest/weather_fallback_tiles.json',
      nodes: [{ id: 'NLRTM', label: 'Rotterdam (North Sea)', continent: 'Europe', lat: 51.985, lon: 3.92, marine: tile.marine, weather: tile.weather }],
    };
    const asked: string[] = [];
    const empty = (keys: string[]) => ({
      hourly: Object.fromEntries([['time', ['2026-12-15T12:00']], ...keys.map((k) => [k, [null]])]),
    });
    const emptyFetch: typeof fetch = vi.fn(async (input) => {
      const url = String(input);
      asked.push(url);
      if (url.includes('/v1/marine')) return Response.json(empty(['wave_height']));
      return Response.json(empty(['wind_speed_10m']));
    });
    const r = await fetchRoutedWeatherAndMarine(51.985, 3.92, { fetchFn: emptyFetch, nowMs: Date.parse(nowIso), fallbackPack });
    expect(r?.evidence.source_path).toBe('fallback');
    expect(r?.evidence.trust_dot).toBe('amber');
    expect(asked.some((u) => u.includes('/v1/marine') && u.includes('models=ncep_gfswave025'))).toBe(true);
    expect(asked.some((u) => u.includes('/v1/forecast') && u.includes('models=ecmwf_ifs025'))).toBe(true);
  });

  it('AC 4: /api/v1/flags exposes weather_selfhost=true by default and honours env/query overrides', async () => {
    const r1 = await flagsGet({
      request: new Request('https://app.caelusmaritime.dev/api/v1/flags'),
      env: {},
      params: {},
    });
    expect(r1.status).toBe(200);
    const b1 = (await r1.json()) as any;
    expect(b1.ok).toBe(true);
    expect(b1.flags.weather_selfhost).toBe(true);
    expect(b1.flags.new_menu).toBe(true);

    const r2 = await flagsGet({
      request: new Request('https://app.caelusmaritime.dev/api/v1/flags?flags=new_menu=0,sea_layers'),
      env: { CAELUS_FEATURE_FLAGS: 'sea_twin_beta=1' },
      params: {},
    });
    const b2 = (await r2.json()) as any;
    expect(b2.flags.new_menu).toBe(false);
    expect(b2.flags.sea_layers).toBe(true);
    expect(b2.flags.sea_twin_beta).toBe(true);
  });
});
