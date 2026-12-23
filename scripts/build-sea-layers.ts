/**
 * Track D pack builder, run by .github/workflows/sea-layers-build.yml every 3 hours.
 *
 *   npx tsx scripts/build-sea-layers.ts grid --origin http://127.0.0.1:8080 --out DIR
 *     (writes sea_layers_waves.json, sea_layers_wind.json and sea_layers_grid_meta.json in DIR)
 *   npx tsx scripts/build-sea-layers.ts cyclones --out sea_layers_cyclones.json
 *
 * `grid` queries an unmodified Open-Meteo container (synced from the keyless AWS bucket) on the
 * runner for a 2.5° global grid; `cyclones` reads GDACS, which can take minutes per request.
 * Each command prints a Markdown summary with the real counts and timings to stdout.
 * A failed source exits non-zero and writes nothing, so the previous published pack stays and
 * the Worker marks it stale once it is older than the source cadence.
 */
import fs from 'node:fs';
import path from 'node:path';
import { gridAxes, SEA_GRID_OFFSETS_H, SEA_GRID_STEP_DEG, type SeaGridMeta, type WaveGridFile, type WindGridFile } from '../src/domain/seaLayers/grid';
import {
  GDACS_TC_EVENT_LIST,
  parseGdacsEventList,
  parseGdacsTcGeometry,
  type CyclonePack,
  type CyclonePackEntry,
} from '../src/domain/seaLayers/cyclones';

const UA = 'CAELUS-Maritime sea-layers build (+https://github.com/borabirhekimoglu8-ops/CAELUS)';
const WAVE_MODEL = 'ncep_gfswave025';
const WIND_MODEL = 'ecmwf_ifs025';
const BATCH = 250;

function arg(name: string): string | null {
  const i = process.argv.indexOf(name);
  return i > 0 ? (process.argv[i + 1] ?? null) : null;
}

async function getJson(url: string, timeoutMs: number): Promise<{ json: unknown; ms: number; status: number }> {
  const t0 = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: ctrl.signal });
    const status = r.status;
    const json = r.ok ? await r.json() : null;
    return { json, ms: Date.now() - t0, status };
  } finally {
    clearTimeout(timer);
  }
}

const r1 = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x * 10) / 10 : null);

function hourIso(ms: number): string {
  return new Date(Math.floor(ms / 3_600_000) * 3_600_000).toISOString().slice(0, 16);
}

async function buildGrid(origin: string, out: string): Promise<void> {
  const { lats, lons } = gridAxes();
  const points: { lat: number; lon: number }[] = [];
  for (const lat of lats) for (const lon of lons) points.push({ lat, lon });
  const n = points.length;
  const nowMs = Date.now();
  const validHours = SEA_GRID_OFFSETS_H.map((h) => hourIso(nowMs + h * 3_600_000));
  const wanted: { valid_utc: string; wave: (number | null)[]; u: (number | null)[]; v: (number | null)[] }[] = validHours.map((h) => ({
    valid_utc: `${h}:00Z`,
    wave: new Array<number | null>(n).fill(null),
    u: new Array<number | null>(n).fill(null),
    v: new Array<number | null>(n).fill(null),
  }));
  const t0 = Date.now();
  let requests = 0;
  for (let i = 0; i < n; i += BATCH) {
    const chunk = points.slice(i, i + BATCH);
    const ll = `latitude=${chunk.map((p) => p.lat).join(',')}&longitude=${chunk.map((p) => p.lon).join(',')}`;
    const range = `start_hour=${validHours[0]}&end_hour=${validHours[validHours.length - 1]}&timezone=GMT`;
    // cell_selection=nearest keeps land cells empty instead of snapping them to the nearest sea cell.
    const marineUrl = `${origin}/v1/marine?${ll}&hourly=wave_height&models=${WAVE_MODEL}&cell_selection=nearest&${range}`;
    const windUrl = `${origin}/v1/forecast?${ll}&hourly=wind_u_component_10m,wind_v_component_10m&wind_speed_unit=ms&models=${WIND_MODEL}&${range}`;
    const [marine, wind] = await Promise.all([getJson(marineUrl, 60_000), getJson(windUrl, 60_000)]);
    requests += 2;
    if (marine.status !== 200 || wind.status !== 200) {
      throw new Error(`self-host answered ${marine.status}/${wind.status} for batch at ${i}`);
    }
    const mArr = (Array.isArray(marine.json) ? marine.json : [marine.json]) as Array<{ hourly?: Record<string, unknown[]> }>;
    const wArr = (Array.isArray(wind.json) ? wind.json : [wind.json]) as Array<{ hourly?: Record<string, unknown[]> }>;
    chunk.forEach((_, k) => {
      const mh = mArr[k]?.hourly ?? {};
      const wh = wArr[k]?.hourly ?? {};
      const mt = (mh.time ?? []) as string[];
      const wt = (wh.time ?? []) as string[];
      wanted.forEach((s, si) => {
        const mi = mt.indexOf(validHours[si]!);
        const wi = wt.indexOf(validHours[si]!);
        if (mi >= 0) s.wave[i + k] = r1(mh.wave_height?.[mi]);
        if (wi >= 0) {
          s.u[i + k] = r1(wh.wind_u_component_10m?.[wi]);
          s.v[i + k] = r1(wh.wind_v_component_10m?.[wi]);
        }
      });
    });
  }
  const seconds = ((Date.now() - t0) / 1000).toFixed(1);
  // An hour that a model run does not reach is left out, not published as an empty sea.
  const steps = wanted.filter((s) => s.wave.some((x) => x !== null) && s.u.some((x) => x !== null));
  const waveCells = steps.map((s) => s.wave.filter((x) => x !== null).length);
  const windCells = steps.map((s) => s.u.filter((x) => x !== null).length);
  if (steps.length === 0) throw new Error('grid came back empty: no hour has both wave and wind values');
  const generated = new Date().toISOString();
  const header = { version: 1 as const, generated_utc: generated, step_deg: SEA_GRID_STEP_DEG, lat_min: lats[0]!, lon_min: lons[0]!, nlat: lats.length, nlon: lons.length };
  const waves: WaveGridFile = { ...header, model: WAVE_MODEL, steps: steps.map((s) => ({ valid_utc: s.valid_utc, wave_height_m: s.wave })) };
  const wind: WindGridFile = { ...header, model: WIND_MODEL, steps: steps.map((s) => ({ valid_utc: s.valid_utc, u_ms: s.u, v_ms: s.v })) };
  const meta: SeaGridMeta = {
    version: 1,
    generated_utc: generated,
    wave_model: WAVE_MODEL,
    wind_model: WIND_MODEL,
    valid_utc: steps.map((s) => s.valid_utc),
    wave_cells: waveCells,
    wind_cells: windCells,
  };
  fs.mkdirSync(out, { recursive: true });
  const wavesBody = JSON.stringify(waves);
  const windBody = JSON.stringify(wind);
  fs.writeFileSync(path.join(out, 'sea_layers_waves.json'), wavesBody);
  fs.writeFileSync(path.join(out, 'sea_layers_wind.json'), windBody);
  // Meta last: it is what tells the Worker the grid files are new.
  fs.writeFileSync(path.join(out, 'sea_layers_grid_meta.json'), JSON.stringify(meta));
  console.log(`### Sea layer grid (${SEA_GRID_STEP_DEG}°, ${lats.length}×${lons.length} = ${n} cells)`);
  console.log(`- Built in ${seconds} s with ${requests} local requests; waves ${(wavesBody.length / 1024).toFixed(0)} KB, wind ${(windBody.length / 1024).toFixed(0)} KB`);
  steps.forEach((s, si) => {
    const waveVals = s.wave.filter((x): x is number => x !== null);
    const speeds = s.u.map((u, k) => (u !== null && s.v[k] !== null ? Math.hypot(u, s.v[k]!) : null)).filter((x): x is number => x !== null);
    const max = (a: number[]) => (a.length ? Math.max(...a).toFixed(1) : 'n/a');
    console.log(
      `- ${s.valid_utc}: wave cells ${waveCells[si]} (max ${max(waveVals)} m), wind cells ${windCells[si]} (max ${max(speeds)} m/s)`
    );
  });
}

async function buildCyclones(out: string): Promise<void> {
  const list = await getJson(GDACS_TC_EVENT_LIST, 240_000);
  if (list.status !== 200) throw new Error(`GDACS event list HTTP ${list.status} after ${list.ms} ms`);
  const events = parseGdacsEventList(list.json);
  if (!events) throw new Error('GDACS event list was not a FeatureCollection');
  const current = events.filter((e) => e.isCurrent);
  console.log(`### Cyclones (GDACS)`);
  console.log(`- Event list: ${events.length} TC events, ${current.length} current, ${list.ms} ms`);
  const cyclones: CyclonePackEntry[] = [];
  for (const e of current) {
    let geometry = null;
    if (e.geometryUrl) {
      try {
        const g = await getJson(e.geometryUrl, 240_000);
        geometry = g.status === 200 ? parseGdacsTcGeometry(g.json) : null;
        console.log(`- ${e.name}: geometry HTTP ${g.status} in ${g.ms} ms, track ${geometry?.track.length ?? 0} points, cone ${geometry?.cone.length ?? 0}`);
      } catch (err) {
        console.log(`- ${e.name}: geometry failed (${String(err).slice(0, 80)}); position only`);
      }
    }
    cyclones.push({ ...e, geometry });
  }
  const pack: CyclonePack = {
    version: 1,
    generated_utc: new Date().toISOString(),
    source_url: GDACS_TC_EVENT_LIST,
    cyclones,
    listed_events: events.length,
  };
  fs.writeFileSync(out, JSON.stringify(pack));
}

const cmd = process.argv[2];
const out = arg('--out');
if (!out) throw new Error('--out is required');
if (cmd === 'grid') {
  const origin = arg('--origin');
  if (!origin) throw new Error('--origin is required for grid');
  await buildGrid(origin.replace(/\/+$/, ''), out);
} else if (cmd === 'cyclones') {
  await buildCyclones(out);
} else {
  throw new Error('usage: build-sea-layers.ts grid|cyclones --out FILE');
}
