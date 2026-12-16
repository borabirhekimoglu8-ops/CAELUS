/**
 * Prompt 13 Tracks B and C feasibility probe. Measures, from a GitHub runner, whether each keyless
 * path really works and how big and slow it is. Prints numbers only; nothing is stored or published.
 * Run by .github/workflows/research-bc-probe.yml. The reports in docs/research quote its output.
 */
const UA = 'CAELUS-Maritime research probe (+https://github.com/borabirhekimoglu8-ops/CAELUS)';
const out = {};

async function req(url, init = {}) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { ...init, headers: { 'User-Agent': UA, ...init.headers } });
    const buf = init.method === 'HEAD' ? new ArrayBuffer(0) : await r.arrayBuffer();
    return { status: r.status, ms: Date.now() - t0, headers: r.headers, bytes: buf.byteLength, text: () => new TextDecoder().decode(buf) };
  } catch (e) {
    return { status: 0, ms: Date.now() - t0, headers: new Headers(), bytes: 0, text: () => String(e) };
  }
}
const json = (r) => {
  try {
    return JSON.parse(r.text());
  } catch {
    return null;
  }
};
const log = (k, v) => {
  out[k] = v;
  console.log(`${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
};

// ---------- Track B1: Sentinel-1 GRD keyless access ----------
const now = new Date();
const from = new Date(now.getTime() - 14 * 864e5).toISOString().slice(0, 10);
const range = `${from}T00:00:00Z/${now.toISOString().slice(0, 19)}Z`;
const AREAS = {
  dover: [1.0, 50.8, 2.0, 51.3],
  bosphorus_marmara: [28.6, 40.7, 29.4, 41.3],
  singapore: [103.5, 1.0, 104.3, 1.5],
};
const pcSearch = async (bbox) =>
  req('https://planetarycomputer.microsoft.com/api/stac/v1/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/geo+json' },
    body: JSON.stringify({ collections: ['sentinel-1-grd'], bbox, datetime: range, limit: 20 }),
  });
let firstVv = null;
for (const [name, bbox] of Object.entries(AREAS)) {
  const r = await pcSearch(bbox);
  const fc = json(r);
  const feats = fc?.features ?? [];
  log(`pc_s1_search_${name}`, {
    http: r.status,
    ms: r.ms,
    scenes_14d: feats.length,
    newest: feats[0]?.properties?.datetime ?? null,
    modes: [...new Set(feats.map((f) => f.properties?.['sar:instrument_mode']))],
    pols: [...new Set(feats.flatMap((f) => f.properties?.['sar:polarizations'] ?? []))],
  });
  if (!firstVv && feats[0]?.assets?.vv?.href) firstVv = { id: feats[0].id, href: feats[0].assets.vv.href };
}
const tok = await req('https://planetarycomputer.microsoft.com/api/sas/v1/token/sentinel-1-grd');
const tokJson = json(tok);
log('pc_s1_anonymous_token', { http: tok.status, ms: tok.ms, has_token: Boolean(tokJson?.token), expires: tokJson?.['msft:expiry'] ?? null });
if (firstVv && tokJson?.token) {
  const signed = `${firstVv.href}?${tokJson.token}`;
  const head = await req(signed, { method: 'HEAD' });
  const size = Number(head.headers.get('content-length') || 0);
  const part = await req(signed, { headers: { Range: 'bytes=0-1048575' } });
  log('pc_s1_vv_asset', {
    scene: firstVv.id,
    head_http: head.status,
    size_mb: Math.round(size / 1048576),
    first_mib_http: part.status,
    first_mib_ms: part.ms,
    mib_per_s: part.ms ? Math.round((part.bytes / 1048576 / (part.ms / 1000)) * 10) / 10 : null,
  });
  const unsigned = await req(firstVv.href, { method: 'HEAD' });
  log('pc_s1_vv_without_token', { http: unsigned.status });
}
const es = await req('https://earth-search.aws.element84.com/v1/collections/sentinel-1-grd');
const esJson = json(es);
log('earth_search_s1_collection', { http: es.status, requester_pays: JSON.stringify(esJson ?? {}).includes('requester') });
const cdse = await req('https://catalogue.dataspace.copernicus.eu/stac/collections/SENTINEL-1');
log('cdse_stac_s1_collection', { http: cdse.status, ms: cdse.ms });

// ---------- Track B3: GNSS interference candidates from AIS anomalies (Digitraffic, keyless) ----------
const DT = 'https://meri.digitraffic.fi/api/ais/v1/locations';
const dtHeaders = { 'Accept-Encoding': 'gzip', 'Digitraffic-User': 'CAELUS-Maritime/research-probe' };
const snapA = await req(DT, { headers: dtHeaders });
await new Promise((r) => setTimeout(r, 180_000));
const snapB = await req(DT, { headers: dtHeaders });
const fa = json(snapA)?.features ?? [];
const fb = json(snapB)?.features ?? [];
const pos = (f) => ({ mmsi: f.mmsi ?? f.properties?.mmsi, lon: f.geometry?.coordinates?.[0], lat: f.geometry?.coordinates?.[1], sog: f.properties?.sog, ts: f.properties?.timestampExternal });
const A = new Map(fa.map((f) => [pos(f).mmsi, pos(f)]));
const nm = (a, b) => {
  const R = 3440.065;
  const p1 = (a.lat * Math.PI) / 180;
  const p2 = (b.lat * Math.PI) / 180;
  const dp = p2 - p1;
  const dl = ((b.lon - a.lon) * Math.PI) / 180;
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
let impliedOver60 = 0;
let pairs = 0;
const jumpCells = new Map();
for (const f of fb) {
  const b = pos(f);
  const a = A.get(b.mmsi);
  if (!a || !Number.isFinite(a.lat) || !Number.isFinite(b.lat) || !a.ts || !b.ts || b.ts <= a.ts) continue;
  pairs++;
  const hours = (b.ts - a.ts) / 3.6e6;
  if (hours <= 0) continue;
  const kn = nm(a, b) / hours;
  if (kn > 60 && nm(a, b) > 0.5) {
    impliedOver60++;
    const key = `${Math.floor(b.lat)},${Math.floor(b.lon)}`;
    jumpCells.set(key, (jumpCells.get(key) ?? 0) + 1);
  }
}
const stack = new Map();
for (const f of fb) {
  const p = pos(f);
  if (!Number.isFinite(p.lat)) continue;
  const k = `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`;
  stack.set(k, (stack.get(k) ?? 0) + 1);
}
const stacked = [...stack.values()].filter((n) => n >= 3);
log('gnss_digitraffic', {
  snapshot_a: { http: snapA.status, ms: snapA.ms, vessels: fa.length, mb: Math.round((snapA.bytes / 1048576) * 10) / 10 },
  snapshot_b: { http: snapB.status, vessels: fb.length },
  matched_pairs: pairs,
  implied_speed_over_60kn: impliedOver60,
  reported_sog_over_60kn: fb.filter((f) => (pos(f).sog ?? 0) > 60 && pos(f).sog < 102.3).length,
  points_with_3plus_vessels: stacked.length,
  vessels_on_those_points: stacked.reduce((s, n) => s + n, 0),
  top_jump_cells_1deg: [...jumpCells.entries()].sort((x, y) => y[1] - x[1]).slice(0, 5),
});

// ---------- Track C: Aurora licences, checkpoint sizes, inputs and verification data ----------
for (const id of ['microsoft/aurora']) {
  const r = await req(`https://huggingface.co/api/models/${id}?blobs=true`);
  const m = json(r);
  const files = (m?.siblings ?? []).filter((s) => /\.ckpt$|\.safetensors$|\.pt$/.test(s.rfilename));
  log(`hf_${id.replace('/', '_')}`, {
    http: r.status,
    card_license: m?.cardData?.license ?? null,
    tags_license: (m?.tags ?? []).filter((t) => t.startsWith('license:')),
    checkpoints: files.map((s) => ({ file: s.rfilename, gb: s.size ? Math.round((s.size / 1073741824) * 100) / 100 : null })),
  });
}
const lic = await req('https://raw.githubusercontent.com/microsoft/aurora/main/LICENSE.txt');
log('github_aurora_license_first_line', lic.status === 200 ? lic.text().split('\n').find((l) => l.trim()) : `http ${lic.status}`);
const day = now.toISOString().slice(0, 10).replace(/-/g, '');
for (const run of ['00', '12']) {
  const idx = await req(`https://data.ecmwf.int/forecasts/${day}/${run}z/ifs/0p25/wave/${day}${run}0000-0h-wave-fc.index`);
  const t = idx.status === 200 ? idx.text() : '';
  log(`ecmwf_open_wave_${run}z`, { http: idx.status, has_swh: /"param":\s*"swh"/.test(t), has_mwd: /"param":\s*"mwd"/.test(t), has_mwp: /"param":\s*"mwp"/.test(t) });
}
const ndbc = await req('https://www.ndbc.noaa.gov/data/latest_obs/latest_obs.txt');
const rows = ndbc.status === 200 ? ndbc.text().split('\n').filter((l) => l && !l.startsWith('#')) : [];
const withWave = rows.filter((l) => {
  const c = l.trim().split(/\s+/);
  return c[11] && c[11] !== 'MM';
});
log('ndbc_latest_obs', { http: ndbc.status, stations: rows.length, with_wave_height: withWave.length });

console.log('\nJSON_SUMMARY ' + JSON.stringify(out));
