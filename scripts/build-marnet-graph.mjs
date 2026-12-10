#!/usr/bin/env node
/**
 * Builds src/domain/voyage/marnetGraph.json, the sea-lane network the ETA engine routes over.
 *
 * Source: Eurostat SeaRoute "marnet_plus_20km" maritime network, 2025 edition (EUPL-1.2,
 * https://github.com/eurostat/searoute), as a GeoJSON FeatureCollection of LineStrings. A copy is
 * shipped in the searoute-ts npm package (dist/data/marnet-20km.cjs, a JSON string literal; extract
 * the JSON without running that file). Usage:
 *
 *   node scripts/build-marnet-graph.mjs marnet-20km.json
 *
 * The Northwest and Northeast (Arctic) passages are left out: they are seasonal and need ice class,
 * so an ETA through them would be wrong for almost every ship. Edges of named passages (Suez, Panama,
 * Gibraltar, Dover, Malacca, Bab-el-Mandeb, Kiel, Corinth, Magellan, Bering) keep their name so a
 * route can say which it uses.
 *
 * Output: nodes as a flat [lon, lat, ...] array (5 decimals, shared line ends merged) and edges as a
 * flat [a, b, ...] array of node indices. Edge weights are computed at load time (haversine).
 */
import { readFileSync, writeFileSync } from 'node:fs';

const src = process.argv[2];
if (!src) {
  console.error('usage: node scripts/build-marnet-graph.mjs <marnet_densified.json>');
  process.exit(1);
}
const fc = JSON.parse(readFileSync(src, 'utf8'));
const index = new Map();
const nodes = [];
const edges = [];
const seen = new Set();
const passes = {};
const ARCTIC = new Set(['northwest', 'northeast']);
const nodeOf = (c) => {
  const lon = Math.round(c[0] * 1e5) / 1e5;
  const lat = Math.round(c[1] * 1e5) / 1e5;
  const key = `${lon},${lat}`;
  let i = index.get(key);
  if (i === undefined) {
    i = nodes.length / 2;
    index.set(key, i);
    nodes.push(lon, lat);
  }
  return i;
};
for (const f of fc.features) {
  if (f.geometry?.type !== 'LineString') continue;
  const pass = f.properties?.pass ?? null;
  if (pass && ARCTIC.has(pass)) continue;
  const cs = f.geometry.coordinates;
  for (let k = 1; k < cs.length; k++) {
    const a = nodeOf(cs[k - 1]);
    const b = nodeOf(cs[k]);
    if (a === b) continue;
    const key = a < b ? `${a}-${b}` : `${b}-${a}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (pass) (passes[pass] ??= []).push(edges.length / 2);
    edges.push(a, b);
  }
}
const out = {
  source: 'Eurostat SeaRoute marnet_plus_20km (2025), EUPL-1.2; Arctic passages removed',
  sourceUrl: 'https://github.com/eurostat/searoute',
  nodes,
  edges,
  passes,
};
writeFileSync('src/domain/voyage/marnetGraph.json', JSON.stringify(out));
console.log(`nodes ${nodes.length / 2}, edges ${edges.length / 2}`);
