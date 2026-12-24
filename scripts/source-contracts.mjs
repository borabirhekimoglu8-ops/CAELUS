#!/usr/bin/env node
/**
 * Prompt 18.8: contract tests for the external sources CAELUS reads. Each check asks the source for
 * one small, cheap answer and asserts the shape the app's code relies on (field names and types,
 * never values). Runs daily from .github/workflows/source-contracts.yml; exit 1 and a summary
 * table when a source changed shape or stopped answering.
 *
 *   node scripts/source-contracts.mjs [--only openwaters,wikidata] [--summary out.md]
 *
 * A source that is unreachable or busy (no answer, HTTP 429 or 5xx) is asked again after a pause, up
 * to RETRY_WAITS_MS.length more times; the table says when it needed that. An outage that lasts longer
 * fails, and an answer with a changed shape fails at once.
 *
 * Keyless sources only. The CAELUS weather service is checked when CAELUS_WEATHER_TUNNEL_TOKEN is
 * set; without it a 401/403 is reported as skipped, not as a change. The weather machine is not set
 * up (owner's decision, 21 December 2026): while there is no token and its host name does not exist,
 * it is reported as skipped. With a token, the same error fails.
 */
import fs from 'node:fs';

const args = process.argv.slice(2);
const arg = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const ONLY = (arg('--only') || '').split(',').map((s) => s.trim()).filter(Boolean);
const SUMMARY = arg('--summary') || process.env.GITHUB_STEP_SUMMARY || '';
const UA = 'CAELUS-source-contracts/1.0 (https://caelusmaritime.dev)';
const TIMEOUT_MS = 20_000;
/** Pauses before asking an unreachable source again. Fits the 10 min limit of the workflow job. */
export const RETRY_WAITS_MS = [60_000, 120_000];

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isStr = (v) => typeof v === 'string' && v.length > 0;

/** @typedef {{ id: string, name: string, url: string | (() => string), init?: RequestInit, kind?: 'json'|'text', optionalAuth?: boolean, optionalHost?: boolean, timeoutMs?: number, check: (body: any) => string[] }} Contract */

/** @type {Contract[]} */
export const CONTRACTS = [
  {
    id: 'openwaters',
    name: 'Open Waters AIS (keyless GeoJSON)',
    url: 'https://ais.openwaters.io/v1/vessels?bbox=37.0,26.0,38.5,27.5',
    check: (b) => {
      const p = [];
      if (!Array.isArray(b?.features)) return ['features is not an array'];
      for (const f of b.features.slice(0, 20)) {
        if (!Array.isArray(f?.geometry?.coordinates) || f.geometry.coordinates.length < 2) p.push('feature.geometry.coordinates missing');
        if (f?.properties?.mmsi == null && f?.id == null) p.push('feature has neither properties.mmsi nor id');
        if (p.length) break;
      }
      return p;
    },
  },
  {
    id: 'caelus-weather',
    name: 'CAELUS weather service (self-hosted Open-Meteo, Track 0)',
    url: 'https://wx.caelusmaritime.dev/v1/marine?latitude=38.32&longitude=26.30&hourly=wave_height&forecast_days=1',
    init: process.env.CAELUS_WEATHER_TUNNEL_TOKEN ? { headers: { 'X-Caelus-Weather-Token': process.env.CAELUS_WEATHER_TUNNEL_TOKEN } } : undefined,
    optionalAuth: !process.env.CAELUS_WEATHER_TUNNEL_TOKEN,
    optionalHost: !process.env.CAELUS_WEATHER_TUNNEL_TOKEN,
    check: (b) => {
      if (!Array.isArray(b?.hourly?.time)) return ['hourly.time is not an array'];
      if (!Array.isArray(b?.hourly?.wave_height)) return ['hourly.wave_height is not an array'];
      return [];
    },
  },
  {
    id: 'aws-openmeteo',
    name: 'AWS Open Data s3://openmeteo (weather fallback source)',
    url: 'https://openmeteo.s3.amazonaws.com/?list-type=2&delimiter=/&max-keys=5',
    kind: 'text',
    check: (t) => {
      if (!String(t).includes('<ListBucketResult')) return ['not an S3 ListBucketResult'];
      if (!/<(CommonPrefixes|Contents)>/.test(String(t))) return ['bucket listing has no entries'];
      return [];
    },
  },
  {
    id: 'overpass',
    name: 'OpenStreetMap Overpass API',
    // Same GET form the app uses (functions/api/v1/entities/_sources); Overpass is often busy, so it gets more time.
    url: () => 'https://overpass-api.de/api/interpreter?data=' + encodeURIComponent('[out:json][timeout:25];node(1);out;'),
    timeoutMs: 45_000,
    check: (b) => {
      if (!Array.isArray(b?.elements)) return ['elements is not an array'];
      if (!isStr(b?.osm3s?.timestamp_osm_base)) return ['osm3s.timestamp_osm_base missing'];
      return [];
    },
  },
  {
    id: 'wikidata',
    name: 'Wikidata SPARQL',
    url: () =>
      'https://query.wikidata.org/sparql?format=json&query=' +
      encodeURIComponent('SELECT ?item ?itemLabel WHERE { BIND(wd:Q1489 AS ?item) SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } }'),
    init: { headers: { Accept: 'application/sparql-results+json' } },
    check: (b) => {
      const rows = b?.results?.bindings;
      if (!Array.isArray(rows) || rows.length === 0) return ['results.bindings empty'];
      if (!isStr(rows[0]?.itemLabel?.value)) return ['itemLabel.value missing'];
      return [];
    },
  },
  {
    id: 'met-location',
    name: 'MET Norway locationforecast 2.0',
    url: 'https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=38.32&lon=26.3',
    check: (b) => {
      const d = b?.properties?.timeseries?.[0]?.data?.instant?.details;
      if (!d) return ['properties.timeseries[0].data.instant.details missing'];
      const p = [];
      if (!isNum(d.wind_speed)) p.push('details.wind_speed missing');
      if (!isNum(d.wind_from_direction)) p.push('details.wind_from_direction missing');
      return p;
    },
  },
  {
    id: 'met-ocean',
    name: 'MET Norway oceanforecast 2.0',
    url: 'https://api.met.no/weatherapi/oceanforecast/2.0/complete?lat=60.10&lon=5.0',
    check: (b) => {
      const d = b?.properties?.timeseries?.[0]?.data?.instant?.details;
      if (!d) return ['properties.timeseries[0].data.instant.details missing'];
      return isNum(d.sea_surface_wave_height) ? [] : ['details.sea_surface_wave_height missing'];
    },
  },
  {
    id: 'digitraffic',
    name: 'Digitraffic Marine AIS (Fintraffic)',
    url: () => `https://meri.digitraffic.fi/api/ais/v1/locations?from=${Date.now() - 5 * 60_000}`,
    init: { headers: { 'Digitraffic-User': 'CAELUS/source-contracts', 'Accept-Encoding': 'gzip' } },
    check: (b) => {
      if (!Array.isArray(b?.features)) return ['features is not an array'];
      const f = b.features[0];
      if (f && (f.mmsi == null || !Array.isArray(f.geometry?.coordinates))) return ['feature.mmsi or geometry.coordinates missing'];
      return [];
    },
  },
  {
    id: 'barcelona-calls',
    name: 'Port de Barcelona open data, arrivals of the next 7 days (CC BY-SA 4.0)',
    url: 'https://opendata.portdebarcelona.cat/en/dataset/21315800-f5c7-40b1-9154-716272108775/resource/d7a6cc76-0795-48a3-90ea-b5fa8e6ee599/download/arribadessetdies.csv',
    // The same request as the app: the port answers HTTP 500 to one that asks for JSON.
    init: { headers: { Accept: 'text/csv' } },
    kind: 'text',
    check: (b) => {
      const columns = String(b).replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0].split(',').map((c) => c.replace(/"/g, '').trim());
      return ['VAIXELLNOM', 'CONSIGNATARI', 'NAVIERA', 'ETAUTC', 'TERMINALNOM', 'IMO', 'MMSI'].filter((c) => !columns.includes(c)).map((c) => `column ${c} missing`);
    },
  },
  {
    id: 'gleif',
    name: 'GLEIF LEI records',
    url: 'https://api.gleif.org/api/v1/lei-records?filter%5Bentity.legalAddress.country%5D=GR&page%5Bsize%5D=1',
    check: (b) => {
      const r = b?.data?.[0];
      if (!r) return ['data[0] missing'];
      if (!isStr(r?.attributes?.lei)) return ['attributes.lei missing'];
      if (!isStr(r?.attributes?.entity?.legalName?.name)) return ['attributes.entity.legalName.name missing'];
      return [];
    },
  },
  {
    id: 'frankfurter',
    name: 'Frankfurter FX (ECB rates)',
    url: 'https://api.frankfurter.app/latest?from=EUR&to=USD,TRY',
    check: (b) => (isNum(b?.rates?.USD) && isStr(b?.date) ? [] : ['rates.USD or date missing']),
  },
];

export async function runOne(c) {
  const url = typeof c.url === 'function' ? c.url() : c.url;
  const started = Date.now();
  const ctrl = new AbortController();
  const limit = c.timeoutMs ?? TIMEOUT_MS;
  const timer = setTimeout(() => ctrl.abort(), limit);
  try {
    const headers = { 'User-Agent': UA, Accept: 'application/json', ...c.init?.headers };
    const res = await fetch(url, { ...c.init, headers, signal: ctrl.signal });
    const ms = Date.now() - started;
    if ((res.status === 401 || res.status === 403) && c.optionalAuth) {
      return { ...c, status: 'skipped', ms, problems: [`HTTP ${res.status}: needs a token this run does not have`] };
    }
    if (!res.ok) return { ...c, status: 'failed', ms, unreachable: res.status === 429 || res.status >= 500, problems: [`HTTP ${res.status}`] };
    const body = c.kind === 'text' ? await res.text() : await res.json();
    const problems = c.check(body);
    return { ...c, status: problems.length ? 'failed' : 'ok', ms, problems };
  } catch (err) {
    if (c.optionalHost && err?.cause?.code === 'ENOTFOUND') {
      return { ...c, status: 'skipped', ms: Date.now() - started, problems: ['not set up: host name does not exist'] };
    }
    // A reply that is not JSON (SyntaxError) is a changed answer, not an unreachable source.
    const unreachable = !(err instanceof SyntaxError);
    return { ...c, status: 'failed', ms: Date.now() - started, unreachable, problems: [err?.name === 'AbortError' ? `no answer in ${limit / 1000} s` : [err?.message, err?.cause?.code || err?.cause?.message].filter(Boolean).join(': ') || String(err)] };
  } finally {
    clearTimeout(timer);
  }
}

/** Runs every check, then asks the unreachable sources again after each pause. */
export async function runAll(list, { waits = RETRY_WAITS_MS, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const results = [];
  for (const c of list) results.push(await runOne(c));
  for (const [i, wait] of waits.entries()) {
    const again = results.flatMap((r, n) => (r.status === 'failed' && r.unreachable ? [n] : []));
    if (again.length === 0) break;
    console.log(`No answer from ${again.map((n) => list[n].id).join(', ')} (${again.map((n) => results[n].problems.join('; ')).join(' | ')}); asking again in ${wait / 1000} s`);
    await sleep(wait);
    for (const n of again) {
      const first = results[n].firstProblem ?? results[n].problems.join('; ');
      const next = await runOne(list[n]);
      const note = next.status === 'ok' ? `answered on try ${i + 2}, first try: ${first}` : next.unreachable ? `${i + 2} tries` : null;
      results[n] = { ...next, firstProblem: first, problems: note ? [...next.problems, note] : next.problems };
    }
  }
  return results;
}

async function main() {
  const list = ONLY.length ? CONTRACTS.filter((c) => ONLY.includes(c.id)) : CONTRACTS;
  const results = await runAll(list);
  const icon = { ok: 'OK', failed: 'CHANGED / DOWN', skipped: 'skipped' };
  for (const r of results) console.log(`${icon[r.status].padEnd(15)} ${String(r.ms).padStart(6)} ms  ${r.name}${r.problems.length ? ' — ' + r.problems.join('; ') : ''}`);
  if (SUMMARY) {
    const lines = ['### External source contracts', '', '| Source | Result | Time | Detail |', '|---|---|---|---|'];
    for (const r of results) lines.push(`| ${r.name} | ${icon[r.status]} | ${r.ms} ms | ${r.problems.join('; ') || '—'} |`);
    fs.appendFileSync(SUMMARY, lines.join('\n') + '\n');
  }
  const failed = results.filter((r) => r.status === 'failed');
  if (failed.length) {
    console.error(`${failed.length} source(s) changed shape or did not answer: ${failed.map((f) => f.id).join(', ')}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  await main();
}
