#!/usr/bin/env node
/**
 * İstanbul ve Çanakkale boğazları için yüksek çözünürlüklü kıyı geometrisini OpenStreetMap'ten
 * (Overpass API, ODbL) çeker ve `public/geo/straits-coast.geojson` olarak yazar.
 *
 * Neden: yerel `basemap.pmtiles` ve Natural Earth 50m kıyı çizgisi Boğaz'ı (0,4–1 NM genişlik)
 * çözemez. Bu dosya taban harita geometrisidir, canlı metrik değildir; gemi ve trafik verisi canlı akar.
 *
 * Çıktı: `kind: "coast"` LineString'ler + `kind: "land"` Polygon'lar. OSM kıyı yönergesi gereği kara,
 * yolun SOLUNDADIR; açık zincirler bbox sınırı boyunca saat yönünün tersine kapatılarak kara poligonu üretilir.
 *
 * Kullanım: `node scripts/build-straits-coast.mjs [--input overpass.json]`
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public', 'geo', 'straits-coast.geojson');
// [lat_min, lon_min, lat_max, lon_max]
const BBOXES = [
  [40.85, 28.7, 41.5, 29.5],
  [39.8, 25.9, 40.6, 27.2],
];
const QUERY = `[out:json][timeout:90];(${BBOXES.map((b) => `way["natural"="coastline"](${b.join(',')});`).join('')});out geom;`;
const ENDPOINT = 'https://overpass-api.de/api/interpreter';

async function fetchOverpass() {
  for (let attempt = 1; attempt <= 6; attempt++) {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'User-Agent': 'CAELUS-Maritime-OS/6.5 (+https://caelusmaritime.dev)', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(QUERY)}`,
    });
    const text = await res.text();
    if (res.ok && text.trimStart().startsWith('{')) return JSON.parse(text);
    const wait = 4000 * attempt;
    console.warn(`Overpass denemesi ${attempt} başarısız (HTTP ${res.status}); ${wait / 1000} sn bekleniyor`);
    await new Promise((r) => setTimeout(r, wait));
  }
  throw new Error('Overpass yanıt vermedi');
}

const key = (p) => `${p[0].toFixed(7)},${p[1].toFixed(7)}`;

/** Aynı yönlü OSM yollarını uç uca ekleyip maksimal zincirlere birleştirir. */
function joinWays(ways) {
  const byStart = new Map();
  const endKeys = new Set();
  ways.forEach((w, i) => {
    byStart.set(key(w[0]), i);
    endKeys.add(key(w[w.length - 1]));
  });
  const used = new Set();
  const chains = [];
  const follow = (startIdx) => {
    const pts = [];
    let idx = startIdx;
    while (idx !== undefined && !used.has(idx)) {
      used.add(idx);
      const w = ways[idx];
      for (let i = pts.length ? 1 : 0; i < w.length; i++) pts.push(w[i]);
      idx = byStart.get(key(w[w.length - 1]));
    }
    return pts;
  };
  ways.forEach((w, i) => {
    if (!endKeys.has(key(w[0])) && !used.has(i)) chains.push(follow(i));
  });
  ways.forEach((_, i) => {
    if (!used.has(i)) chains.push(follow(i));
  });
  return chains;
}

function clipSegment(a, b, box) {
  let t0 = 0;
  let t1 = 1;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const p = [-dx, dx, -dy, dy];
  const q = [a[0] - box.x0, box.x1 - a[0], a[1] - box.y0, box.y1 - a[1]];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return null;
    } else {
      const r = q[i] / p[i];
      if (p[i] < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }
  return { a: [a[0] + t0 * dx, a[1] + t0 * dy], b: [a[0] + t1 * dx, a[1] + t1 * dy], t0, t1 };
}

function clipPolyline(pts, box) {
  const out = [];
  let cur = null;
  for (let i = 0; i < pts.length - 1; i++) {
    const c = clipSegment(pts[i], pts[i + 1], box);
    if (!c) {
      if (cur && cur.length > 1) out.push(cur);
      cur = null;
      continue;
    }
    if (!cur) cur = [c.a];
    else if (c.t0 > 0) {
      out.push(cur);
      cur = [c.a];
    }
    cur.push(c.b);
    if (c.t1 < 1) {
      out.push(cur);
      cur = null;
    }
  }
  if (cur && cur.length > 1) out.push(cur);
  return out;
}

const signedArea = (ring) => {
  let s = 0;
  for (let i = 0; i < ring.length - 1; i++) s += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return s / 2;
};

function buildLandPolygons(chains, bbox) {
  const [lat0, lon0, lat1, lon1] = bbox;
  const box = { x0: lon0, y0: lat0, x1: lon1, y1: lat1 };
  const W = lon1 - lon0;
  const H = lat1 - lat0;
  const P = 2 * W + 2 * H;
  const EPS = 1e-9;
  const perim = (p) => {
    if (Math.abs(p[1] - box.y0) < EPS) return p[0] - box.x0;
    if (Math.abs(p[0] - box.x1) < EPS) return W + (p[1] - box.y0);
    if (Math.abs(p[1] - box.y1) < EPS) return W + H + (box.x1 - p[0]);
    return 2 * W + H + (box.y1 - p[1]);
  };
  const corners = [
    { s: 0, p: [box.x0, box.y0] },
    { s: W, p: [box.x1, box.y0] },
    { s: W + H, p: [box.x1, box.y1] },
    { s: 2 * W + H, p: [box.x0, box.y1] },
  ];

  const polys = [];
  const open = [];
  for (const chain of chains) {
    const closed = key(chain[0]) === key(chain[chain.length - 1]);
    if (closed) {
      const inside = chain.every((p) => p[0] >= box.x0 && p[0] <= box.x1 && p[1] >= box.y0 && p[1] <= box.y1);
      if (inside && signedArea(chain) > 0) polys.push([chain]);
      continue;
    }
    for (const sub of clipPolyline(chain, box)) {
      const a = sub[0];
      const b = sub[sub.length - 1];
      const onEdge = (p) =>
        Math.abs(p[0] - box.x0) < EPS || Math.abs(p[0] - box.x1) < EPS || Math.abs(p[1] - box.y0) < EPS || Math.abs(p[1] - box.y1) < EPS;
      if (onEdge(a) && onEdge(b)) open.push({ pts: sub, sIn: perim(a), sOut: perim(b), used: false });
    }
  }

  for (const start of open) {
    if (start.used) continue;
    const ring = [...start.pts];
    start.used = true;
    let curEnd = start.sOut;
    let guard = 0;
    while (guard++ < 200) {
      let best = null;
      let bestD = Infinity;
      for (const c of open) {
        if (c.used && c !== start) continue;
        const d = (c.sIn - curEnd + P) % P;
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      if (!best) break;
      for (const k of corners
        .map((corner) => ({ k: corner, d: (corner.s - curEnd + P) % P }))
        .filter((x) => x.d > EPS && x.d < bestD - EPS)
        .sort((x, y) => x.d - y.d)) {
        ring.push(k.k.p);
      }
      if (best === start) {
        ring.push(ring[0]);
        break;
      }
      best.used = true;
      ring.push(...best.pts);
      curEnd = best.sOut;
    }
    if (ring.length > 3 && key(ring[0]) === key(ring[ring.length - 1])) polys.push([ring]);
  }
  return polys;
}

const inputIdx = process.argv.indexOf('--input');
const data = inputIdx > 0 ? JSON.parse(fs.readFileSync(process.argv[inputIdx + 1], 'utf8')) : await fetchOverpass();

const round = (n) => Math.round(n * 1e5) / 1e5;
const rawWays = data.elements
  .filter((e) => e.type === 'way' && Array.isArray(e.geometry) && e.geometry.length >= 2)
  .map((e) => e.geometry.map((p) => [p.lon, p.lat]));
const chains = joinWays(rawWays);

const features = [];
for (const w of rawWays) {
  features.push({ type: 'Feature', properties: { kind: 'coast' }, geometry: { type: 'LineString', coordinates: w.map((p) => [round(p[0]), round(p[1])]) } });
}
let landCount = 0;
for (const bb of BBOXES) {
  const [lat0, lon0, lat1, lon1] = bb;
  const inBox = chains.filter((c) => c.some((p) => p[0] >= lon0 && p[0] <= lon1 && p[1] >= lat0 && p[1] <= lat1));
  for (const poly of buildLandPolygons(inBox, bb)) {
    landCount += 1;
    features.push({
      type: 'Feature',
      properties: { kind: 'land' },
      geometry: { type: 'Polygon', coordinates: poly.map((ring) => ring.map((p) => [round(p[0]), round(p[1])])) },
    });
  }
}

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(
  OUT,
  JSON.stringify({
    type: 'FeatureCollection',
    name: 'straits-coast',
    attribution: '© OpenStreetMap contributors (ODbL)',
    generated_at: new Date().toISOString(),
    features,
  })
);
console.log(`${rawWays.length} kıyı yolu, ${landCount} kara poligonu → ${path.relative(ROOT, OUT)} (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB)`);
