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
import { fileURLToPath, pathToFileURL } from 'node:url';

function defaultPortTwinsPath() {
  if (import.meta.url.startsWith('file:')) {
    const scriptDir = path.dirname(fileURLToPath(import.meta.url));
    return path.resolve(scriptDir, '../src/domain/seaTwin/portTwin.ts');
  }
  return path.resolve(process.cwd(), 'src/domain/seaTwin/portTwin.ts');
}
export const OSM_ATTRIBUTION = '© OpenStreetMap contributors, ODbL';
const ENDPOINT = 'https://overpass-api.de/api/interpreter';
const UA = 'CAELUS-Maritime-OS/6.5 (+https://caelusmaritime.dev; compliant-maritime-telemetry)';

/**
 * Parses `PORT_TWINS` from `src/domain/seaTwin/portTwin.ts` so adding a port twin is a single
 * list entry shared across the Worker, AIS batch, UI, and this Overpass builder.
 */
export function parsePortTwinsSource(tsSource) {
  const startMatch = /export\s+const\s+PORT_TWINS\b[^=]*=\s*\[/.exec(tsSource);
  if (!startMatch) {
    throw new Error('PORT_TWINS array not found in src/domain/seaTwin/portTwin.ts');
  }
  const startIdx = startMatch.index + startMatch[0].length;
  let depth = 1;
  let i = startIdx;
  let quote = null;
  let inLineComment = false;
  let inBlockComment = false;
  while (i < tsSource.length && depth > 0) {
    const ch = tsSource[i];
    const next = tsSource[i + 1];
    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
    } else if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 1;
      }
    } else if (quote) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = null;
    } else if (ch === '/' && next === '/') {
      inLineComment = true;
      i += 1;
    } else if (ch === '/' && next === '*') {
      inBlockComment = true;
      i += 1;
    } else if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
    } else if (ch === '[') {
      depth += 1;
    } else if (ch === ']') {
      depth -= 1;
      if (depth === 0) break;
    }
    i += 1;
  }
  if (depth !== 0) {
    throw new Error('Unterminated PORT_TWINS array in src/domain/seaTwin/portTwin.ts');
  }
  const arrayBody = tsSource.slice(startIdx, i);
  const entryRe = /\{[\s\S]*?\}/g;
  const ports = [];
  let match;
  while ((match = entryRe.exec(arrayBody)) !== null) {
    const block = match[0];
    const unlocodeMatch = /unlocode\s*:\s*['"]([A-Za-z0-9]{5})['"]/.exec(block);
    const boxMatch = /box\s*:\s*\[\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,?\s*\]/.exec(block);
    if (!unlocodeMatch || !boxMatch) continue;
    const unlocode = unlocodeMatch[1].toUpperCase();
    const box = [Number(boxMatch[1]), Number(boxMatch[2]), Number(boxMatch[3]), Number(boxMatch[4])];
    const [minLat, minLon, maxLat, maxLon] = box;
    if (
      !box.every(Number.isFinite) ||
      minLat < -90 || maxLat > 90 || minLat >= maxLat ||
      minLon < -180 || maxLon > 180 || minLon >= maxLon
    ) {
      throw new Error(`Invalid PORT_TWINS box for ${unlocode}: ${JSON.stringify(box)}`);
    }
    ports.push({ unlocode, box });
  }
  if (ports.length === 0) {
    throw new Error('No valid PORT_TWINS entries parsed from src/domain/seaTwin/portTwin.ts');
  }
  return ports;
}

export function loadPortTwins(tsPath = defaultPortTwinsPath()) {
  return parsePortTwinsSource(fs.readFileSync(tsPath, 'utf8'));
}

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

function isValidLonLat(pos) {
  return (
    Array.isArray(pos) &&
    pos.length >= 2 &&
    Number.isFinite(pos[0]) &&
    Number.isFinite(pos[1]) &&
    pos[0] >= -180 &&
    pos[0] <= 180 &&
    pos[1] >= -90 &&
    pos[1] <= 90
  );
}

function distinctPointCount(ring) {
  const seen = new Set();
  for (const p of ring) seen.add(`${p[0]},${p[1]}`);
  return seen.size;
}

function isClosedValidRing(line) {
  return (
    line.length >= 4 &&
    line[0][0] === line[line.length - 1][0] &&
    line[0][1] === line[line.length - 1][1] &&
    distinctPointCount(line) >= 3
  );
}

function lineOf(geom) {
  const out = [];
  for (const g of geom ?? []) {
    if (!Number.isFinite(g?.lon) || !Number.isFinite(g?.lat)) continue;
    if (g.lon < -180 || g.lon > 180 || g.lat < -90 || g.lat > 90) continue;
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
    if (
      el.type === 'node' &&
      Number.isFinite(el.lat) &&
      Number.isFinite(el.lon) &&
      el.lat >= -90 &&
      el.lat <= 90 &&
      el.lon >= -180 &&
      el.lon <= 180
    ) {
      features.push({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: [r5(el.lon), r5(el.lat)] } });
    } else if (el.type === 'way') {
      const line = lineOf(el.geometry);
      if (line.length < 2) continue;
      const closed = isClosedValidRing(line);
      features.push({
        type: 'Feature',
        properties: props,
        geometry: AREA_KINDS.has(kind) && closed ? { type: 'Polygon', coordinates: [line] } : { type: 'LineString', coordinates: line },
      });
    } else if (el.type === 'relation') {
      const rings = (el.members ?? []).filter((m) => m.type === 'way' && m.role !== 'inner').map((m) => lineOf(m.geometry)).filter((l) => l.length >= 2);
      for (const ring of rings) {
        const closed = isClosedValidRing(ring);
        features.push({ type: 'Feature', properties: props, geometry: closed ? { type: 'Polygon', coordinates: [ring] } : { type: 'LineString', coordinates: ring } });
      }
    }
  }
  return features;
}

/** Validates GeoJSON structure, coordinate bounds, polygon closure, and OSM attribution. */
export function validatePortTwinGeoJson(fc) {
  const errors = [];
  if (!fc || typeof fc !== 'object' || fc.type !== 'FeatureCollection') {
    return { valid: false, errors: ['Not a GeoJSON FeatureCollection'] };
  }
  if (typeof fc.attribution !== 'string' || !fc.attribution.includes('© OpenStreetMap contributors')) {
    errors.push('Missing OpenStreetMap attribution');
  }
  if (!Array.isArray(fc.features)) {
    return { valid: false, errors: [...errors, 'features is not an array'] };
  }
  for (let i = 0; i < fc.features.length; i++) {
    const f = fc.features[i];
    const g = f?.geometry;
    if (!g || typeof g !== 'object') {
      errors.push(`feature[${i}] missing geometry`);
      continue;
    }
    if (g.type === 'Point') {
      if (!isValidLonLat(g.coordinates)) errors.push(`feature[${i}] invalid Point coordinates`);
    } else if (g.type === 'LineString') {
      if (!Array.isArray(g.coordinates) || g.coordinates.length < 2 || !g.coordinates.every(isValidLonLat)) {
        errors.push(`feature[${i}] invalid LineString coordinates`);
      }
    } else if (g.type === 'Polygon') {
      if (!Array.isArray(g.coordinates) || g.coordinates.length === 0) {
        errors.push(`feature[${i}] empty Polygon`);
        continue;
      }
      for (const ring of g.coordinates) {
        if (!Array.isArray(ring) || !ring.every(isValidLonLat) || !isClosedValidRing(ring)) {
          errors.push(`feature[${i}] invalid or unclosed Polygon ring`);
          break;
        }
      }
    } else {
      errors.push(`feature[${i}] unsupported geometry type ${String(g.type)}`);
    }
  }
  return { valid: errors.length === 0, errors };
}

async function main() {
  const outDir = arg('out-dir', '/tmp/port-twin');
  const input = arg('input', '');
  const ports = loadPortTwins();
  fs.mkdirSync(outDir, { recursive: true });
  let first = true;
  const failed = [];
  for (const port of ports) {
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
      attribution: OSM_ATTRIBUTION,
      source_url: 'https://www.openstreetmap.org/copyright',
      counts,
      features,
    };
    const check = validatePortTwinGeoJson(fc);
    if (!check.valid) {
      failed.push(port.unlocode);
      console.warn(`::warning::${port.unlocode}: invalid GeoJSON (${check.errors.slice(0, 3).join('; ')}); skipped.`);
      continue;
    }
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
  if (failed.length === ports.length) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
