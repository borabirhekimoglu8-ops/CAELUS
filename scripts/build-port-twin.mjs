#!/usr/bin/env node
/**
 * Port twin geometry (Task 13, Track A4): quays, piers, breakwaters, berths, anchorages, harbour
 * basins and the coastline of each port twin box, from OpenStreetMap through the Overpass API
 * (ODbL, © OpenStreetMap contributors). Run weekly by .github/workflows/port-twin-osm.yml, which
 * publishes the result as the Release asset `sea-twin-latest/port_twin_<unlocode>_osm.geojson`.
 *
 * It is base geometry for the 3D view, not a live metric; ships come from the hourly AIS run.
 *
 * Usage: node scripts/build-port-twin.mjs --out-dir /tmp/port-twin [--input overpass.json]
 */
import fs from 'node:fs';
import path from 'node:path';

// Keep in step with PORT_TWINS in src/domain/seaTwin/portTwin.ts.
const PORTS = [
  { unlocode: 'NLRTM', box: [51.86, 3.3, 52.12, 4.4] },
  { unlocode: 'SGSIN', box: [1.15, 103.6, 1.36, 104.1] },
  { unlocode: 'USHOU', box: [29.25, -95.3, 29.78, -94.6] },
];
const ENDPOINT = 'https://overpass-api.de/api/interpreter';
const UA = 'CAELUS-Maritime port-twin builder (+https://github.com/borabirhekimoglu8-ops/CAELUS)';

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

export function overpassQuery(box) {
  const b = box.join(',');
  return `[out:json][timeout:120];(
way["man_made"~"^(quay|pier|breakwater|groyne)$"](${b});
way["seamark:type"~"^(berth|anchorage|harbour_basin)$"](${b});
node["seamark:type"~"^(berth|anchorage)$"](${b});
relation["seamark:type"="anchorage"](${b});
way["waterway"="dock"](${b});
way["natural"="water"]["water"~"^(harbour|basin|dock)$"](${b});
way["natural"="coastline"](${b});
);out geom;`;
}

async function fetchOverpass(query) {
  for (let attempt = 1; attempt <= 8; attempt++) {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(query)}`,
    });
    const text = await res.text();
    if (res.ok && text.trimStart().startsWith('{')) return JSON.parse(text);
    const wait = Math.min(60_000, 10_000 * attempt);
    console.warn(`Overpass attempt ${attempt} failed (HTTP ${res.status}); waiting ${wait / 1000} s`);
    await new Promise((r) => setTimeout(r, wait));
  }
  throw new Error('Overpass did not answer');
}

/** What an OSM element is in the twin, or null to leave it out. */
export function kindOf(tags = {}) {
  const st = tags['seamark:type'];
  if (st === 'anchorage') return 'anchorage';
  if (st === 'berth' || tags.mooring) return 'berth';
  if (st === 'harbour_basin' || tags.waterway === 'dock' || (tags.natural === 'water' && /^(harbour|basin|dock)$/.test(tags.water ?? ''))) return 'basin';
  if (tags.man_made === 'quay') return 'quay';
  if (tags.man_made === 'pier') return 'pier';
  if (tags.man_made === 'breakwater' || tags.man_made === 'groyne') return 'breakwater';
  if (tags.natural === 'coastline') return 'coast';
  return null;
}

const r5 = (x) => Math.round(x * 1e5) / 1e5;

function lineOf(geom) {
  const out = [];
  for (const g of geom ?? []) {
    const p = [r5(g.lon), r5(g.lat)];
    const last = out[out.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p);
  }
  return out;
}

const AREA_KINDS = new Set(['anchorage', 'basin']);

/** Overpass JSON to a GeoJSON FeatureCollection with `kind`, `name` and `ref` only. */
export function toFeatures(overpass) {
  const features = [];
  for (const el of overpass.elements ?? []) {
    const kind = kindOf(el.tags);
    if (!kind) continue;
    const props = { kind, osm: `${el.type}/${el.id}` };
    if (el.tags?.name) props.name = String(el.tags.name).slice(0, 80);
    const ref = el.tags?.['seamark:berth:ref'] ?? el.tags?.ref;
    if (ref) props.ref = String(ref).slice(0, 20);
    if (el.type === 'node' && Number.isFinite(el.lat)) {
      features.push({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: [r5(el.lon), r5(el.lat)] } });
    } else if (el.type === 'way') {
      const line = lineOf(el.geometry);
      if (line.length < 2) continue;
      const closed = line.length >= 4 && line[0][0] === line[line.length - 1][0] && line[0][1] === line[line.length - 1][1];
      features.push({
        type: 'Feature',
        properties: props,
        geometry: AREA_KINDS.has(kind) && closed ? { type: 'Polygon', coordinates: [line] } : { type: 'LineString', coordinates: line },
      });
    } else if (el.type === 'relation') {
      const rings = (el.members ?? []).filter((m) => m.type === 'way' && m.role !== 'inner').map((m) => lineOf(m.geometry)).filter((l) => l.length >= 4);
      for (const ring of rings) {
        const closed = ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1];
        features.push({ type: 'Feature', properties: props, geometry: closed ? { type: 'Polygon', coordinates: [ring] } : { type: 'LineString', coordinates: ring } });
      }
    }
  }
  return features;
}

async function main() {
  const outDir = arg('out-dir', '/tmp/port-twin');
  const input = arg('input', '');
  fs.mkdirSync(outDir, { recursive: true });
  let first = true;
  const failed = [];
  for (const port of PORTS) {
    // One query at a time, with a pause, to stay polite to the public Overpass server.
    if (!first && !input) await new Promise((r) => setTimeout(r, 10_000));
    first = false;
    let overpass;
    try {
      overpass = input ? JSON.parse(fs.readFileSync(input, 'utf8')) : await fetchOverpass(overpassQuery(port.box));
    } catch (e) {
      // One port's failure leaves the other ports' files to publish; last week's file stays live.
      failed.push(port.unlocode);
      console.warn(`::warning::${port.unlocode}: ${String(e).slice(0, 200)}; its geometry is not rebuilt this run.`);
      continue;
    }
    const features = toFeatures(overpass);
    const counts = {};
    for (const f of features) counts[f.properties.kind] = (counts[f.properties.kind] ?? 0) + 1;
    const fc = {
      type: 'FeatureCollection',
      unlocode: port.unlocode,
      box: port.box,
      generatedAtUtc: new Date().toISOString(),
      attribution: '© OpenStreetMap contributors (ODbL)',
      source_url: 'https://www.openstreetmap.org/copyright',
      counts,
      features,
    };
    const file = path.join(outDir, `port_twin_${port.unlocode.toLowerCase()}_osm.geojson`);
    fs.writeFileSync(file, JSON.stringify(fc));
    console.log(`${port.unlocode}: ${features.length} features ${JSON.stringify(counts)} -> ${file} (${fs.statSync(file).size} bytes)`);
    if (features.length === 0) {
      failed.push(port.unlocode);
      fs.unlinkSync(file);
    }
  }
  if (failed.length) console.log(`Not rebuilt this run: ${failed.join(', ')}.`);
  // Fail only when no port at all could be rebuilt.
  if (failed.length === PORTS.length) process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
