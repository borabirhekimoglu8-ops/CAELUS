// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { onRequestGet as flagsGet } from '../../functions/api/v1/flags';
import { onRequestGet as seaStateGet } from '../../functions/api/v1/sea-state';
import {
  clearWeatherRouterCachesForTests,
  fetchRoutedWeatherAndMarine,
  isSameSeaFallbackTile,
  SEA_LAYERS_WAVE_GRID_URL,
} from '../../functions/api/v1/_weather_router';
import {
  TWENTY_GLOBAL_VALIDATION_POINTS,
  lookupFallbackTileNode,
  type WeatherFallbackTilePack,
} from '../../src/domain/seaState/fallbackTiles';
import { WEATHER_ATTRIBUTION } from '../../src/domain/seaState/seaState';
import { gridAxes, type WaveGridFile } from '../../src/domain/seaLayers/grid';
import { sampleWaveGridAsOpenMeteoMarine } from '../../src/domain/seaState/waveGridMarine';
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

  function buildTestWaveGrid(
    baseIso: string,
    cells: Array<{ lat: number; lon: number; heights: (number | null)[] }>
  ): WaveGridFile {
    const { lats, lons } = gridAxes();
    const nlat = lats.length;
    const nlon = lons.length;
    const baseMs = Date.parse(baseIso);
    const offsetsH = [0, 3, 6, 12];
    const steps = offsetsH.map((h, si) => {
      const wave_height_m = new Array<number | null>(nlat * nlon).fill(null);
      for (const cell of cells) {
        const r = Math.round((cell.lat - lats[0]!) / 2.5);
        const c = Math.round(((((cell.lon - lons[0]!) % 360) + 360) % 360) / 2.5) % nlon;
        if (r >= 0 && r < nlat && c >= 0 && c < nlon) {
          wave_height_m[r * nlon + c] = cell.heights[si] ?? null;
        }
      }
      return { valid_utc: new Date(baseMs + h * 3_600_000).toISOString(), wave_height_m };
    });
    return {
      version: 1,
      generated_utc: baseIso,
      model: 'ncep_gfswave025',
      step_deg: 2.5,
      lat_min: lats[0]!,
      lon_min: lons[0]!,
      nlat,
      nlon,
      steps,
    };
  }

  function makeMetNoLocation(baseIso: string, windMs: number, windDirDeg: number, airTempC: number) {
    const startMs = Date.parse(baseIso);
    return {
      properties: {
        meta: { updated_at: baseIso },
        timeseries: Array.from({ length: 12 }, (_, h) => ({
          time: new Date(startMs + h * 3_600_000).toISOString(),
          data: {
            instant: {
              details: {
                wind_speed: windMs,
                wind_from_direction: windDirDeg,
                air_temperature: airTempC,
              },
            },
          },
        })),
      },
    };
  }

  it('N2b: /api/v1/sea-state fills global wave height outside Northern Europe from CAELUS GFS-Wave KV mirror while keeping unknown fields null', async () => {
    const nowIso = '2026-12-23T15:00:00.000Z';
    const nowMs = Date.parse(nowIso);
    const waveGrid = buildTestWaveGrid(nowIso, [
      // Piraeus (37.9, 23.62): nearest sea cell is (37.5, 25.0) ~70 nm
      { lat: 37.5, lon: 25.0, heights: [0.5, 0.6, 0.7, 0.8] },
      // Singapore (1.18, 103.85): nearest sea cell (0.0, 105.0)
      { lat: 0.0, lon: 105.0, heights: [0.6, 0.5, 0.5, 0.4] },
      // Mombasa (-4.1, 39.72): nearest cell (-5.0, 40.0)
      { lat: -5.0, lon: 40.0, heights: [1.5, 1.6, 1.4, 1.3] },
      // Santos (-24.05, -46.32): nearest cell (-25.0, -45.0)
      { lat: -25.0, lon: -45.0, heights: [0.8, 0.9, 1.0, 1.1] },
      // Sydney (-33.85, 151.35): nearest cell (-35.0, 152.5)
      { lat: -35.0, lon: 152.5, heights: [2.3, 2.4, 2.2, 2.0] },
      // Antimeridian Pacific (-17.5, 179.4 -> wraps to -180.0)
      { lat: -17.5, lon: -180.0, heights: [1.9, 1.8, 1.7, 1.6] },
      // Black Sea enclosed water: GFS-Wave writes 0 (unmodeled, NOT calm sea)
      { lat: 42.5, lon: 30.0, heights: [0, 0, 0, 0] },
      { lat: 42.5, lon: 32.5, heights: [0, 0, 0, 0] },
    ]);

    const kv = createKv();
    await kv.put(
      'files:sea-layers-latest/sea_layers_waves.json',
      new TextEncoder().encode(JSON.stringify(waveGrid)).buffer
    );
    const env = { CAELUS_FLAGS: kv, SHIP_PHOTOS: kv };

    const seenUrls: string[] = [];
    const fetchFn: typeof fetch = vi.fn(async (input) => {
      const url = String(input);
      seenUrls.push(url);
      if (url.includes('wx.caelusmaritime.dev')) return new Response('down', { status: 502 });
      if (url.includes('api.met.no/weatherapi/locationforecast')) {
        return Response.json(makeMetNoLocation(nowIso, 6.0, 185, 27.4));
      }
      if (url.includes('api.met.no/weatherapi/oceanforecast')) {
        // Outside Northern Europe: MET Norway Oceanforecast returns empty/422
        return new Response('outside coverage', { status: 422 });
      }
      return new Response('unexpected', { status: 404 });
    });

    const globalCases = [
      { name: 'Piraeus', lat: 37.9, lon: 23.62, expectedWave: 0.5 },
      { name: 'Singapore', lat: 1.18, lon: 103.85, expectedWave: 0.6 },
      { name: 'Mombasa', lat: -4.1, lon: 39.72, expectedWave: 1.5 },
      { name: 'Santos', lat: -24.05, lon: -46.32, expectedWave: 0.8 },
      { name: 'Sydney', lat: -33.85, lon: 151.35, expectedWave: 2.3 },
      { name: 'Fiji (antimeridian)', lat: -17.5, lon: 179.4, expectedWave: 1.9 },
    ];

    const globalResponses = await Promise.all(
      globalCases.map(async (tc) => {
        const resp = await seaStateGet(
          {
            request: new Request(`https://app.caelusmaritime.dev/api/v1/sea-state?lat=${tc.lat}&lon=${tc.lon}&hours=24`),
            env,
            params: {},
          },
          { fetchFn, nowMs, fallbackPack: null }
        );
        return { tc, status: resp.status, body: (await resp.json()) as any };
      })
    );

    for (const { tc, status, body } of globalResponses) {
      expect(status, tc.name).toBe(200);
      expect(body.ok, tc.name).toBe(true);
      expect(body.current.waveHeightM, tc.name).toBe(tc.expectedWave);
      expect(body.current.windKn, tc.name).toBeCloseTo(11.7, 1);
      // Unknown fields not present in GFS-Wave grid must stay null, never invented
      expect(body.current.swellHeightM, tc.name).toBeNull();
      expect(body.current.wavePeriodS, tc.name).toBeNull();
      expect(body.current.waveFromDeg, tc.name).toBeNull();
      expect(body.current.seaTempC, tc.name).toBeNull();
      expect(body.current.currentKn, tc.name).toBeNull();
      expect(body.evidence.source_path, tc.name).toBe('fallback');
      expect(body.evidence.trust_dot, tc.name).toBe('amber');
      expect(body.evidence.model_name, tc.name).toContain('ncep_gfswave025');
      expect(body.evidence.wave_cell.distance_nm, tc.name).toBeGreaterThan(0);
      expect(body.evidence.wave_cell.distance_nm, tc.name).toBeLessThanOrEqual(180);
      expect(body.sources.some((s: string) => s.startsWith(SEA_LAYERS_WAVE_GRID_URL)), tc.name).toBe(true);
      expect(body.hourly.some((h: any) => h.waveHeightM === tc.expectedWave), tc.name).toBe(true);
    }

    // KV mirror answered sea_layers_waves.json directly without hitting GitHub Releases
    expect(seenUrls.some((u) => u.includes('github.com'))).toBe(false);

    // Unknown stays unknown: enclosed Black Sea (GFS-Wave 0) and inland Sahara (null)
    const unknownCases = [
      { name: 'Istanbul/Bosphorus (enclosed 0)', lat: 41.24, lon: 29.12 },
      { name: 'Mid-Sahara (inland null)', lat: 23.0, lon: 12.0 },
      { name: 'Tekirdag (Marmara; the nearest cell is Aegean)', lat: 40.97, lon: 27.5 },
    ];
    const unknownResponses = await Promise.all(
      unknownCases.map(async (unknownCase) => {
        const resp = await seaStateGet(
          {
            request: new Request(
              `https://app.caelusmaritime.dev/api/v1/sea-state?lat=${unknownCase.lat}&lon=${unknownCase.lon}&hours=24`
            ),
            env,
            params: {},
          },
          { fetchFn, nowMs, fallbackPack: null }
        );
        return { unknownCase, status: resp.status, body: (await resp.json()) as any };
      })
    );
    for (const { unknownCase, status, body } of unknownResponses) {
      expect(status, unknownCase.name).toBe(200);
      expect(body.current.windKn, unknownCase.name).toBeCloseTo(11.7, 1);
      expect(body.current.waveHeightM, unknownCase.name).toBeNull();
      expect(body.evidence.wave_cell, unknownCase.name).toBeUndefined();
    }
  });

  it('N2b: Northern Europe keeps MET Norway Oceanforecast coastal marine, expired grids stay null, and bound env.ASSETS skips stale snapshots', async () => {
    const nowIso = '2026-12-23T15:00:00.000Z';
    const nowMs = Date.parse(nowIso);
    const waveGrid = buildTestWaveGrid(nowIso, [
      { lat: 52.5, lon: 2.5, heights: [1.4, 1.4, 1.5, 1.5] },
      { lat: -5.0, lon: 40.0, heights: [1.5, 1.6, 1.4, 1.3] },
    ]);

    // Expired wave grid (> 3 h past last step) must return null rather than stale wave heights
    expect(sampleWaveGridAsOpenMeteoMarine(waveGrid, -4.1, 39.72, nowMs + 20 * 3_600_000)).toBeNull();

    // Northern Europe: MET Norway Oceanforecast provides coastal wave height + SST -> keep it over 2.5° grid
    const northEuropeFetch: typeof fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.includes('wx.caelusmaritime.dev')) return new Response('down', { status: 502 });
      if (url.includes('locationforecast')) return Response.json(makeMetNoLocation(nowIso, 10.0, 220, 9.2));
      if (url.includes('oceanforecast')) {
        return Response.json({
          properties: {
            meta: { updated_at: nowIso },
            timeseries: [
              {
                time: nowIso,
                data: {
                  instant: {
                    details: {
                      sea_surface_wave_height: 2.1,
                      sea_surface_wave_from_direction: 245,
                      sea_water_temperature: 8.7,
                      sea_water_speed: 0.5,
                      sea_water_to_direction: 90,
                    },
                  },
                },
              },
            ],
          },
        });
      }
      return new Response('unexpected', { status: 404 });
    });

    const rotterdam = await fetchRoutedWeatherAndMarine(51.985, 3.92, {
      fetchFn: northEuropeFetch,
      nowMs,
      fallbackPack: null,
      waveGrid,
    });
    expect(rotterdam?.marine?.current?.wave_height).toBe(2.1);
    expect(rotterdam?.marine?.current?.sea_surface_temperature).toBe(8.7);
    expect(rotterdam?.sources.some((s) => s.includes('sea_layers_waves.json'))).toBe(false);

    // Simulate Cloudflare Workers Fetcher (throws TypeError: Illegal invocation if detached from `this`)
    // serving an 8-day-old static snapshot -> must invoke safely without throwing and skip the stale pack
    const stalePack: WeatherFallbackTilePack = {
      version: 1,
      generated_utc: '2026-12-15T18:21:13.755Z',
      model_run_utc: '2026-12-15T18:00:00.000Z',
      model_name: 'MET Norway Locationforecast + Oceanforecast 2.0',
      attribution: WEATHER_ATTRIBUTION,
      source_url: 'https://api.met.no/weatherapi/locationforecast/2.0/compact',
      nodes: [
        {
          id: 'KEMBA',
          label: 'Mombasa (Indian Ocean)',
          continent: 'Africa',
          lat: -4.1,
          lon: 39.72,
          marine: null,
          weather: makeHourlySeries('2026-12-15T18:00:00.000Z', 0.1, 4.0).weather,
        },
      ],
    };
    const assetsObj = {
      marker: 'bound-fetcher',
      async fetch(this: { marker?: string }) {
        if (this?.marker !== 'bound-fetcher') throw new TypeError('Illegal invocation');
        return Response.json(stalePack);
      },
    };
    const mombasaFetch: typeof fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.includes('wx.caelusmaritime.dev')) return new Response('down', { status: 502 });
      if (url.includes('locationforecast')) return Response.json(makeMetNoLocation(nowIso, 7.5, 95, 29.1));
      if (url.includes('oceanforecast')) return new Response('outside', { status: 422 });
      return new Response('unexpected', { status: 404 });
    });

    const mombasa = await seaStateGet(
      {
        request: new Request('https://app.caelusmaritime.dev/api/v1/sea-state?lat=-4.1&lon=39.72&hours=12'),
        env: { ASSETS: assetsObj },
        params: {},
      },
      { fetchFn: mombasaFetch, nowMs, waveGrid }
    );
    expect(mombasa.status).toBe(200);
    const mombasaBody = (await mombasa.json()) as any;
    expect(mombasaBody.current.waveHeightM).toBe(1.5);
    expect(mombasaBody.current.windKn).toBeCloseTo(14.6, 1);
    expect(mombasaBody.evidence.fetched_utc).toBe(nowIso);

    // MET Norway down (503) on open ocean -> GFS-Wave grid still answers waveHeightM while windKn stays null
    clearWeatherRouterCachesForTests();
    const downFetch: typeof fetch = vi.fn(async () => new Response('down', { status: 503 }));
    const waveOnly = await seaStateGet(
      {
        request: new Request('https://app.caelusmaritime.dev/api/v1/sea-state?lat=-4.1&lon=39.72&hours=12'),
        env: {},
        params: {},
      },
      { fetchFn: downFetch, nowMs, fallbackPack: null, waveGrid }
    );
    expect(waveOnly.status).toBe(200);
    const waveOnlyBody = (await waveOnly.json()) as any;
    expect(waveOnlyBody.current.waveHeightM).toBe(1.5);
    expect(waveOnlyBody.current.windKn).toBeNull();
    expect(waveOnlyBody.evidence.source_path).toBe('fallback');
    expect(waveOnlyBody.evidence.trust_dot).toBe('amber');
  });

  it('N4-guard: fallback tiles up to 650 nm away NEVER supply a wave height from another sea (Aegean->Marmara, Med->Suez, Caribbean->Pacific) while same-sea tiles pass', async () => {
    const nowIso = '2026-12-24T12:00:00.000Z';
    const nowMs = Date.parse(nowIso);
    const aegeanSeries = makeHourlySeries(nowIso, 1.8, 18.0);
    const medSeries = makeHourlySeries(nowIso, 1.35, 14.0);
    const caribSeries = makeHourlySeries(nowIso, 1.6, 15.0);
    const northSeaSeries = makeHourlySeries(nowIso, 2.1, 20.0);

    const freshPack: WeatherFallbackTilePack = {
      version: 1,
      generated_utc: nowIso,
      model_run_utc: nowIso,
      model_name: 'NOAA GFS 0.25° + WaveWatch III (Hourly Tile Fallback)',
      attribution: WEATHER_ATTRIBUTION,
      source_url: 'https://github.com/borabirhekimoglu8-ops/CAELUS/releases/download/weather-tiles-latest/weather_fallback_tiles.json',
      nodes: [
        {
          id: 'GRPIR',
          label: 'Piraeus (Aegean Sea)',
          continent: 'Europe',
          lat: 37.9,
          lon: 23.62,
          marine: aegeanSeries.marine,
          weather: aegeanSeries.weather,
        },
        {
          id: 'EGPSD',
          label: 'Port Said / Suez North (Mediterranean)',
          continent: 'Africa',
          lat: 31.34,
          lon: 32.35,
          marine: medSeries.marine,
          weather: medSeries.weather,
        },
        {
          id: 'PACOL',
          label: 'Colon (Caribbean)',
          continent: 'Americas',
          lat: 9.36,
          lon: -79.9,
          marine: caribSeries.marine,
          weather: caribSeries.weather,
        },
        {
          id: 'NLRTM',
          label: 'Rotterdam (North Sea)',
          continent: 'Europe',
          lat: 51.985,
          lon: 3.92,
          marine: northSeaSeries.marine,
          weather: northSeaSeries.weather,
        },
      ],
    };

    const downFetch: typeof fetch = vi.fn(async () => new Response('tunnel down', { status: 502 }));

    // Direct helper checks: cross-sea pairs must be rejected, same-sea pairs accepted.
    expect(isSameSeaFallbackTile(40.97, 27.5, 37.9, 23.62, 258)).toBe(false); // Marmara vs Aegean
    expect(isSameSeaFallbackTile(29.95, 32.55, 31.34, 32.35, 84)).toBe(false); // Suez vs Med
    expect(isSameSeaFallbackTile(8.95, -79.57, 9.36, -79.9, 31)).toBe(false); // Pacific Balboa vs Caribbean Colon
    expect(isSameSeaFallbackTile(38.44, 27.14, 37.9, 23.62, 169)).toBe(true); // Izmir vs Piraeus (both Aegean)
    expect(isSameSeaFallbackTile(52.1, 3.5, 51.985, 3.92, 17)).toBe(true); // Off Rotterdam vs Rotterdam (both North Sea)

    // 1. Tekirdag (Marmara) -> nearest tile is GRPIR (Aegean, ~258 nm < 650 nm): wave MUST stay null!
    const marmara = await seaStateGet(
      { request: new Request('https://app.caelusmaritime.dev/api/v1/sea-state?lat=40.97&lon=27.5&hours=12'), env: {}, params: {} },
      { fetchFn: downFetch, nowMs, fallbackPack: freshPack, disableWaveGridFallback: true }
    );
    expect(marmara.status).toBe(200);
    const marmaraBody = (await marmara.json()) as any;
    expect(marmaraBody.current.waveHeightM).toBeNull();
    expect(marmaraBody.current.windKn).toBe(18.0);

    // 2. Suez (Red Sea) -> nearest tile is EGPSD (Mediterranean, ~84 nm < 650 nm): wave MUST stay null!
    const suez = await seaStateGet(
      { request: new Request('https://app.caelusmaritime.dev/api/v1/sea-state?lat=29.95&lon=32.55&hours=12'), env: {}, params: {} },
      { fetchFn: downFetch, nowMs, fallbackPack: freshPack, disableWaveGridFallback: true }
    );
    expect(suez.status).toBe(200);
    const suezBody = (await suez.json()) as any;
    expect(suezBody.current.waveHeightM).toBeNull();
    expect(suezBody.current.windKn).toBe(14.0);

    // 3. Balboa (Pacific) -> nearest tile is PACOL (Caribbean, ~31 nm < 650 nm): wave MUST stay null!
    const balboa = await seaStateGet(
      { request: new Request('https://app.caelusmaritime.dev/api/v1/sea-state?lat=8.95&lon=-79.57&hours=12'), env: {}, params: {} },
      { fetchFn: downFetch, nowMs, fallbackPack: freshPack, disableWaveGridFallback: true }
    );
    expect(balboa.status).toBe(200);
    const balboaBody = (await balboa.json()) as any;
    expect(balboaBody.current.waveHeightM).toBeNull();

    // 4. Same-sea tiles PASS: Izmir (Aegean -> GRPIR) and off-Rotterdam (North Sea -> NLRTM)
    const izmir = await seaStateGet(
      { request: new Request('https://app.caelusmaritime.dev/api/v1/sea-state?lat=38.44&lon=27.14&hours=12'), env: {}, params: {} },
      { fetchFn: downFetch, nowMs, fallbackPack: freshPack, disableWaveGridFallback: true }
    );
    expect(izmir.status).toBe(200);
    const izmirBody = (await izmir.json()) as any;
    expect(izmirBody.current.waveHeightM).toBe(1.8);

    const northSea = await seaStateGet(
      { request: new Request('https://app.caelusmaritime.dev/api/v1/sea-state?lat=52.1&lon=3.5&hours=12'), env: {}, params: {} },
      { fetchFn: downFetch, nowMs, fallbackPack: freshPack, disableWaveGridFallback: true }
    );
    expect(northSea.status).toBe(200);
    const northSeaBody = (await northSea.json()) as any;
    expect(northSeaBody.current.waveHeightM).toBe(2.1);
  });
});
