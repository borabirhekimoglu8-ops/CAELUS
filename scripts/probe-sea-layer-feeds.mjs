/**
 * Track D feed probe: fetches each keyless layer source once and prints its real shape, so the
 * parsers are written against what the feeds return, not against documentation alone.
 * Run by .github/workflows/sea-layers-feed-probe.yml. Prints only structure and counts.
 */
const UA = 'CAELUS-Maritime sea-layers probe (+https://github.com/borabirhekimoglu8-ops/CAELUS)';

async function get(url, accept = 'application/json') {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: accept } });
    const text = await r.text();
    return { status: r.status, ms: Date.now() - t0, type: r.headers.get('content-type'), text };
  } catch (e) {
    return { status: 0, ms: Date.now() - t0, type: null, text: String(e) };
  }
}

function shape(v, depth = 0) {
  if (depth > 3) return '…';
  if (Array.isArray(v)) return v.length ? [`len=${v.length}`, shape(v[0], depth + 1)] : [];
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).slice(0, 40).map(([k, x]) => [k, shape(x, depth + 1)]));
  return typeof v === 'string' ? `str(${v.slice(0, 60)})` : typeof v;
}

function section(name, res, json = true) {
  console.log(`\n### ${name}\nHTTP ${res.status} in ${res.ms} ms, ${res.type}, ${res.text.length} bytes`);
  if (json) {
    try {
      console.log(JSON.stringify(shape(JSON.parse(res.text)), null, 1).slice(0, 4000));
    } catch {
      console.log(res.text.slice(0, 600));
    }
  }
}

const gdacs = await get('https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC');
section('GDACS TC event list', gdacs);
try {
  const fc = JSON.parse(gdacs.text);
  const tc = (fc.features ?? []).find((f) => f.properties?.url?.geometry);
  if (tc) {
    console.log('geometry url:', tc.properties.url.geometry);
    const geo = await get(tc.properties.url.geometry);
    section('GDACS TC geometry (first event)', geo);
    const g = JSON.parse(geo.text);
    const classes = {};
    for (const f of g.features ?? []) {
      const k = `${f.geometry?.type}|${f.properties?.Class ?? f.properties?.class ?? f.properties?.polygonlabel ?? '?'}`;
      classes[k] = (classes[k] ?? 0) + 1;
    }
    console.log('geometry type|class counts:', classes);
    const seen = new Set();
    for (const f of g.features ?? []) {
      const k = String(f.properties?.Class ?? '').replace(/_\d+$/, '');
      if (seen.has(k)) continue;
      seen.add(k);
      const { htmldescription: _html, description: _desc, ...rest } = f.properties ?? {};
      const c = f.geometry?.coordinates;
      console.log(`sample ${k}:`, JSON.stringify(rest).slice(0, 900), '| coords head:', JSON.stringify(c).slice(0, 160));
    }
  }
  const first = (fc.features ?? [])[0];
  if (first) {
    const { htmldescription: _html, ...rest } = first.properties;
    console.log('first event properties:', JSON.stringify(rest).slice(0, 2500), '| geometry:', JSON.stringify(first.geometry));
  }
} catch (e) {
  console.log('gdacs parse error', String(e));
}

section('NOAA NHC CurrentStorms.json', await get('https://www.nhc.noaa.gov/CurrentStorms.json'));

const caps = await get('https://ows.emodnet-bathymetry.eu/wfs?service=WFS&request=GetCapabilities', 'application/xml');
section('EMODnet Bathymetry WFS capabilities', caps, false);
const names = [...caps.text.matchAll(/<(?:wfs:)?Name>([^<]+)<\/(?:wfs:)?Name>/g)].map((m) => m[1]);
console.log('feature types:', names.join(', '));
const wreckType = names.find((n) => /wreck/i.test(n));
if (wreckType) {
  const sample = await get(
    `https://ows.emodnet-bathymetry.eu/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=${encodeURIComponent(wreckType)}&count=3&outputFormat=application/json&bbox=51,2,53,5,EPSG:4326`
  );
  section(`EMODnet ${wreckType} sample`, sample);
}

const hacaps = await get('https://ows.emodnet-humanactivities.eu/wfs?service=WFS&request=GetCapabilities', 'application/xml');
section('EMODnet Human Activities WFS capabilities', hacaps, false);
const haNames = [...hacaps.text.matchAll(/<(?:wfs:)?Name>([^<]+)<\/(?:wfs:)?Name>/g)].map((m) => m[1]);
console.log('wreck-like feature types:', haNames.filter((n) => /wreck/i.test(n)).join(', ') || '(none)');
for (const bbox of ['51,2,53,5', '40.7,28.4,41.6,29.6', '1.0,103.5,1.5,104.2']) {
  const w = await get(
    `https://ows.emodnet-humanactivities.eu/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=emodnet:wwshipwrecks&count=3&outputFormat=application/json&bbox=${bbox},urn:ogc:def:crs:EPSG::4326`
  );
  section(`EMODnet wwshipwrecks sample bbox ${bbox}`, w);
  try {
    const j = JSON.parse(w.text);
    console.log('numberMatched', j.numberMatched, 'numberReturned', j.numberReturned, 'first:', JSON.stringify(j.features?.[0]).slice(0, 1200));
  } catch {}
}
const hits = await get(
  'https://ows.emodnet-humanactivities.eu/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=emodnet:wwshipwrecks&resultType=hits',
  'application/xml'
);
console.log('wwshipwrecks total hits:', hits.status, hits.text.match(/numberMatched="(\d+)"/)?.[1]);

const stac = await get(
  'https://earth-search.aws.element84.com/v1/search?collections=sentinel-2-l2a&bbox=3.9,51.8,4.4,52.1&limit=1&sortby=-properties.datetime'
);
section('Earth Search Sentinel-2 L2A latest item (Rotterdam)', stac);
try {
  const it = JSON.parse(stac.text).features?.[0];
  if (it) console.log('assets:', Object.keys(it.assets).join(', '), '| thumbnail:', it.assets.thumbnail?.href, '| datetime:', it.properties.datetime, '| cloud:', it.properties['eo:cloud_cover']);
} catch {}
