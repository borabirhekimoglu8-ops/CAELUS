/**
 * CAELUS Track 0 — real self-host vs hosted Open-Meteo parity measurement (dev/CI only).
 *
 * Runs against two live origins: a self-hosted, unmodified Open-Meteo server (`--selfhost-origin`)
 * and the hosted reference API. For each of the 20 global validation points it requests the same
 * model explicitly from both and reports per-variable mean and max absolute difference over the
 * first 48 hours. Nothing is estimated: a point/variable that either side does not return is
 * reported as "n/a" with the reason.
 *
 * The hosted Open-Meteo API is used only here (a dev/compare script, never `functions/` or `src/`),
 * as Track 0 allows.
 */
import fs from 'node:fs';
import { TWENTY_GLOBAL_VALIDATION_POINTS } from '../src/domain/seaState/fallbackTiles';
import { selfHostOpenMeteoUrls } from '../src/domain/seaState/seaState';

interface Args {
  selfhost: string;
  forecastRef: string;
  marineRef: string;
  out: string | null;
  hours: number;
}

function parseArgs(argv: string[]): Args {
  const a: Args = {
    selfhost: 'http://127.0.0.1:8080',
    forecastRef: 'https://api.open-meteo.com',
    marineRef: 'https://marine-api.open-meteo.com',
    out: null,
    hours: 48,
  };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i + 1];
    if (argv[i] === '--selfhost-origin' && v) { a.selfhost = v.replace(/\/+$/, ''); i++; }
    else if (argv[i] === '--forecast-ref' && v) { a.forecastRef = v.replace(/\/+$/, ''); i++; }
    else if (argv[i] === '--marine-ref' && v) { a.marineRef = v.replace(/\/+$/, ''); i++; }
    else if (argv[i] === '--out' && v) { a.out = v; i++; }
    else if (argv[i] === '--hours' && v) { a.hours = Number(v); i++; }
  }
  return a;
}

/** One comparison: an API path, the explicit model on both sides and the hourly variables. */
interface Probe {
  api: 'forecast' | 'marine';
  model: string;
  vars: string[];
}

export const PROBES: Probe[] = [
  { api: 'forecast', model: 'gfs_global', vars: ['wind_speed_10m', 'temperature_2m', 'pressure_msl'] },
  { api: 'forecast', model: 'ecmwf_ifs025', vars: ['wind_speed_10m', 'temperature_2m', 'pressure_msl'] },
  { api: 'marine', model: 'ncep_gfswave025', vars: ['wave_height', 'wave_period'] },
  { api: 'marine', model: 'ecmwf_wam025', vars: ['wave_height', 'wave_period'] },
];

interface HourlyJson {
  hourly?: Record<string, unknown> & { time?: string[] };
  error?: boolean;
  reason?: string;
}

async function getJson(url: string): Promise<{ ok: boolean; status: number; body: HourlyJson | null; text: string }> {
  try {
    const r = await fetch(url, { headers: { Accept: 'application/json' } });
    const text = await r.text();
    let body: HourlyJson | null = null;
    try { body = JSON.parse(text) as HourlyJson; } catch { body = null; }
    return { ok: r.ok, status: r.status, body, text: text.slice(0, 200) };
  } catch (e) {
    return { ok: false, status: 0, body: null, text: String((e as Error)?.message ?? e) };
  }
}

export function compareSeries(
  aTimes: unknown, aVals: unknown, bTimes: unknown, bVals: unknown, hours: number
): { n: number; mae: number | null; max: number | null } {
  if (!Array.isArray(aTimes) || !Array.isArray(aVals) || !Array.isArray(bTimes) || !Array.isArray(bVals)) {
    return { n: 0, mae: null, max: null };
  }
  const ref = new Map<string, number>();
  bTimes.forEach((t, i) => {
    const v = bVals[i];
    if (typeof v === 'number' && Number.isFinite(v)) ref.set(String(t).slice(0, 13), v);
  });
  let n = 0;
  let sum = 0;
  let max = 0;
  for (let i = 0; i < aTimes.length && n < hours; i++) {
    const v = aVals[i];
    const r = ref.get(String(aTimes[i]).slice(0, 13));
    if (typeof v !== 'number' || !Number.isFinite(v) || r === undefined) continue;
    const d = Math.abs(v - r);
    sum += d;
    if (d > max) max = d;
    n++;
  }
  return n ? { n, mae: Number((sum / n).toFixed(3)), max: Number(max.toFixed(3)) } : { n: 0, mae: null, max: null };
}

/** Numeric, finite values in an hourly series (null when the model holds no data there). */
export function nonNull(series: unknown): number {
  return Array.isArray(series) ? series.filter((v) => typeof v === 'number' && Number.isFinite(v)).length : 0;
}

/**
 * The exact URLs the production router sends to the self-host tier (selfHostOpenMeteoUrls), so a
 * variable the selective sync does not hold shows up as missing here.
 */
async function measureProductionCoverage(args: Args): Promise<string[]> {
  const counts = new Map<string, { pts: number; values: number; slots: number }>();
  for (const pt of TWENTY_GLOBAL_VALIDATION_POINTS) {
    const urls = selfHostOpenMeteoUrls(pt.lat, pt.lon, 3, args.selfhost);
    for (const [api, url] of [['marine', urls.marine], ['forecast', urls.weather]] as const) {
      const r = await getJson(url);
      const hourly = r.body?.hourly ?? {};
      for (const [k, v] of Object.entries(hourly)) {
        if (k === 'time') continue;
        const key = `${api} ${k}`;
        const c = counts.get(key) ?? { pts: 0, values: 0, slots: 0 };
        const n = nonNull(Array.isArray(v) ? v.slice(0, 48) : v);
        c.values += n;
        c.slots += Array.isArray(v) ? Math.min(48, v.length) : 0;
        if (n > 0) c.pts += 1;
        counts.set(key, c);
      }
      if (!r.ok) counts.set(`${api} (HTTP ${r.status})`, { pts: 0, values: 0, slots: 0 });
    }
  }
  const lines = ['', '### Production router URLs on the self-host tier (first 48 h)', '', '| API + variable | Points with any value | Values / hour slots |', '|---|---:|---:|'];
  for (const [k, c] of counts) lines.push(`| ${k} | ${c.pts} / 20 | ${c.values} / ${c.slots} |`);
  return lines;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const rows: Array<Record<string, unknown>> = [];
  for (const pt of TWENTY_GLOBAL_VALIDATION_POINTS) {
    for (const probe of PROBES) {
      const qs =
        `latitude=${pt.lat}&longitude=${pt.lon}&hourly=${probe.vars.join(',')}` +
        `&models=${probe.model}&forecast_days=3&timezone=GMT` +
        (probe.api === 'marine' ? '&cell_selection=sea' : '');
      const path = probe.api === 'marine' ? '/v1/marine' : '/v1/forecast';
      const refOrigin = probe.api === 'marine' ? args.marineRef : args.forecastRef;
      const [self, ref] = await Promise.all([
        getJson(`${args.selfhost}${path}?${qs}`),
        getJson(`${refOrigin}${path}?${qs}`),
      ]);
      for (const v of probe.vars) {
        const c = compareSeries(self.body?.hourly?.time, self.body?.hourly?.[v], ref.body?.hourly?.time, ref.body?.hourly?.[v], args.hours);
        rows.push({
          point: pt.id,
          continent: pt.continent,
          model: probe.model,
          variable: v,
          hours: c.n,
          mae: c.mae,
          max_abs_diff: c.max,
          note: c.n
            ? ''
            : `self=${self.status}${self.body?.reason ? ` ${self.body.reason}` : ''} (${nonNull(self.body?.hourly?.[v])} values) ` +
              `ref=${ref.status}${ref.body?.reason ? ` ${ref.body.reason}` : ''} (${nonNull(ref.body?.hourly?.[v])} values)`,
        });
      }
      // Stay polite to the hosted reference API.
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  const lines: string[] = [];
  lines.push('| Point | Continent | Model | Variable | Hours | MAE | Max abs diff | Note |');
  lines.push('|---|---|---|---|---:|---:|---:|---|');
  for (const r of rows) {
    lines.push(`| ${r.point} | ${r.continent} | ${r.model} | ${r.variable} | ${r.hours} | ${r.mae ?? 'n/a'} | ${r.max_abs_diff ?? 'n/a'} | ${r.note} |`);
  }
  // Per model/variable summary across points.
  const groups = new Map<string, { pts: number; sum: number; n: number; max: number }>();
  for (const r of rows) {
    if (typeof r.mae !== 'number') continue;
    const k = `${r.model} ${r.variable}`;
    const g = groups.get(k) ?? { pts: 0, sum: 0, n: 0, max: 0 };
    g.pts++;
    g.sum += (r.mae as number) * (r.hours as number);
    g.n += r.hours as number;
    g.max = Math.max(g.max, r.max_abs_diff as number);
    groups.set(k, g);
  }
  lines.push('');
  lines.push('| Model + variable | Points with data | Hour pairs | Mean abs diff | Max abs diff |');
  lines.push('|---|---:|---:|---:|---:|');
  for (const [k, g] of groups) {
    lines.push(`| ${k} | ${g.pts} / 20 | ${g.n} | ${(g.sum / g.n).toFixed(3)} | ${g.max.toFixed(3)} |`);
  }
  lines.push(...(await measureProductionCoverage(args)));
  const md = lines.join('\n') + '\n';
  process.stdout.write(md);
  if (args.out) fs.writeFileSync(args.out, JSON.stringify({ measured_utc: new Date().toISOString(), rows }, null, 2));
}

main().catch((err) => {
  process.stderr.write(`[measure-weather-selfhost-parity] ERROR: ${(err as Error)?.message ?? err}\n`);
  process.exit(1);
});
