#!/usr/bin/env node
/**
 * Builds src/domain/coast/coastPack.json, the world coastline every sea route is checked against.
 *
 * Source: OpenStreetMap coastline as land polygons with a 100 m tolerance, "geo-maps earth-lands-100m"
 * 0.6.0 (https://github.com/simonepri/geo-maps, November 2017). Data © OpenStreetMap contributors,
 * Open Database License 1.0; coastPack.json is a database derived from it and is under the same
 * licence. The file is map.geo.json in
 * https://registry.npmjs.org/@geo-maps/earth-lands-100m/-/earth-lands-100m-0.6.0.tgz (nothing to install):
 *
 *   node scripts/build-coast-pack.mjs <path to map.geo.json>
 *
 * Near the sea lanes and the seaports the shape is kept to about 220 m and islets down to about 1 km
 * across; far from both, to about 1.7 km and 5 km. Coordinates are whole steps of UNIT degrees, written
 * as zigzag varint differences in base64. src/domain/coast/landIndex.ts reads the file.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const UNIT = 0.001;
/** In degrees of latitude: how far the thinned line may lie from the coast, and the smallest island kept. */
const NEAR = { tolerance: 0.002, islet: 0.01 };
const FAR = { tolerance: 0.015, islet: 0.05 };
const NEAR_NM = 4;

const src = process.argv[2];
if (!src) {
  console.error('usage: node scripts/build-coast-pack.mjs <earth-lands-100m map.geo.json>');
  process.exit(1);
}

/** Quarter-degree cells within NEAR_NM of a sea lane or a seaport. */
const nearCell = new Uint8Array(1440 * 720);
const cellOf = (lon, lat) => {
  const c = ((Math.floor((lon + 180) * 4) % 1440) + 1440) % 1440;
  return Math.max(0, Math.min(719, Math.floor((lat + 90) * 4))) * 1440 + c;
};
function markNear(lon, lat) {
  const dLat = NEAR_NM / 60;
  const dLon = dLat / Math.max(0.1, Math.cos((lat * Math.PI) / 180));
  for (let y = lat - dLat; y < lat + dLat + 0.25; y += 0.25) {
    for (let x = lon - dLon; x < lon + dLon + 0.25; x += 0.25) nearCell[cellOf(Math.min(x, lon + dLon), Math.min(y, lat + dLat))] = 1;
  }
}
const graph = JSON.parse(readFileSync('src/domain/voyage/marnetGraph.json', 'utf8'));
for (let e = 0; e < graph.edges.length; e += 2) {
  const [a, b] = [graph.edges[e], graph.edges[e + 1]];
  const [x0, y0, x1, y1] = [graph.nodes[2 * a], graph.nodes[2 * a + 1], graph.nodes[2 * b], graph.nodes[2 * b + 1]];
  if (Math.abs(x1 - x0) > 180) continue;
  const n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) / 0.1) + 1;
  for (let i = 0; i <= n; i++) markNear(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n);
}
const seaports = JSON.parse(readFileSync('public/data/wpi_pub150_by_unlocode.json', 'utf8')).ports;
for (const p of JSON.parse(readFileSync('public/data/ports_index.json', 'utf8')).ports) if (seaports[p.unlocode]) markNear(p.lon, p.lat);
const levelAt = ([lon, lat]) => (nearCell[cellOf(lon, lat)] === 1 ? NEAR : FAR);

function simplify(ring) {
  const keep = new Uint8Array(ring.length);
  keep[0] = keep[ring.length - 1] = 1;
  // A closed ring has no line between its ends: split it at the point farthest from the start.
  let far = 0;
  let farD = -1;
  for (let i = 1; i < ring.length - 1; i++) {
    const d = Math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]);
    if (d > farD) [farD, far] = [d, i];
  }
  keep[far] = 1;
  const stack = [[0, far], [far, ring.length - 1]];
  while (stack.length > 0) {
    const [a, b] = stack.pop();
    if (b - a < 2) continue;
    const [ax, ay] = ring[a];
    const k = Math.cos((ay * Math.PI) / 180);
    const dx = (ring[b][0] - ax) * k;
    const dy = ring[b][1] - ay;
    const len2 = dx * dx + dy * dy;
    let worst = -1;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const px = (ring[i][0] - ax) * k;
      const py = ring[i][1] - ay;
      const t = len2 > 0 ? Math.max(0, Math.min(1, (px * dx + py * dy) / len2)) : 0;
      // Measured against what the place asks for, so one long line can be fine here and coarse there.
      const d = Math.hypot(px - t * dx, py - t * dy) / levelAt(ring[i]).tolerance;
      if (d > worst) [worst, at] = [d, i];
    }
    if (worst > 1) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return ring.filter((_, i) => keep[i]);
}

function acrossDeg(ring) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of ring) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  return Math.max((x1 - x0) * Math.cos((y0 * Math.PI) / 180), y1 - y0);
}

const bytes = [];
const varint = (v) => {
  let n = v < 0 ? -2 * v - 1 : 2 * v;
  while (n >= 128) {
    bytes.push((n % 128) | 128);
    n = Math.floor(n / 128);
  }
  bytes.push(n);
};

const raw = readFileSync(src);
const world = JSON.parse(raw.toString('utf8'));
const geometries = world.type === 'FeatureCollection' ? world.features.map((f) => f.geometry)
  : world.type === 'GeometryCollection' ? world.geometries : [world.geometry ?? world];
let rings = 0;
let points = 0;
let px = 0;
let py = 0;
for (const geometry of geometries) {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  for (const ring of polygons.flat()) {
    if (acrossDeg(ring) < levelAt(ring[0]).islet) continue;
    const steps = simplify(ring).map(([lon, lat]) => [Math.round(lon / UNIT), Math.round(lat / UNIT)]);
    const clean = steps.filter((p, i) => i === 0 || p[0] !== steps[i - 1][0] || p[1] !== steps[i - 1][1]);
    if (clean.length < 4) continue;
    // The closing point repeats the first one, so it is not written.
    varint(clean.length - 1);
    for (const [x, y] of clean.slice(0, -1)) {
      varint(x - px);
      varint(y - py);
      [px, py] = [x, y];
    }
    rings++;
    points += clean.length - 1;
  }
}

const out = {
  source: 'OpenStreetMap coastline (geo-maps earth-lands-100m 0.6.0, November 2017), thinned out',
  sourceUrl: 'https://github.com/simonepri/geo-maps',
  attribution: '© OpenStreetMap contributors',
  licence: 'ODbL-1.0',
  sha256: createHash('sha256').update(raw).digest('hex'),
  unitDeg: UNIT,
  rings,
  points,
  data: Buffer.from(bytes).toString('base64'),
};
writeFileSync('src/domain/coast/coastPack.json', `${JSON.stringify(out)}\n`);
console.log(`rings ${rings}, points ${points}, ${(bytes.length / 1e6).toFixed(2)} MB packed`);
