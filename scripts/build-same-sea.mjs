#!/usr/bin/env node
/**
 * Builds src/domain/seaState/sameSea.json: for every quarter-degree square of the world, which of the
 * nine cells of the 2.5° wave grid around it lie in the same sea.
 *
 * Source: public/geo/ne_50m_land.geojson (Natural Earth 1:50m land, public domain), already in the
 * repository. Usage: node scripts/build-same-sea.mjs
 *
 * How: the land is drawn on a 0.05° raster (3 nm). From the middle of every wave cell the distance is
 * measured over water only, so a way round a headland counts and a way across land does not. A cell
 * belongs to a square when that way is at most WAY_NM long, a third more than the straight reach. The straits in CLOSED join two seas
 * whose waves have nothing to do with each other, so no way leads through them. A square that touches
 * two seas gets only the cells that belong to both: where the sea cannot be told, nothing is claimed.
 * A square without water takes the sea nearest to it within SHORE_NM (river ports), or none (inland).
 */
import { readFileSync, writeFileSync } from 'node:fs';

/** As WAVE_GRID_REACH_NM: cells further off in a straight line are never used, whatever the table says. */
const REACH_NM = 180;
const WAY_NM = 240;
const SHORE_NM = 25;
/** The middle of a wave cell may stand on land by this much and still be a cell of the sea next to it. */
const CELL_SHORE_NM = 20;
/** Lagoons and inlets cut off by the raster are smaller than this many pixels; Marmara has about 490. */
const SMALLEST_SEA_PX = 100;

const PX = 0.05;
const NX = 7200;
const NY = 3200; // 80°S to 80°N
const LAT0 = -80;
const SQ = 5; // pixels per quarter-degree square
const CELL = { step: 2.5, lat0: -77.5, lon0: -180, nlat: 63, nlon: 144 };

/** Straits that keep the waves of two seas apart: [name, lon, lat, lon, lat] from shore to shore. */
const CLOSED = [
  ['Dardanelles', 26.0, 40.12, 26.3, 39.95],
  ['Bosphorus', 28.95, 41.27, 29.3, 41.15],
  ['Gibraltar', -5.61, 36.05, -5.61, 35.8],
  ['Bab el Mandeb', 43.2, 12.85, 43.5, 12.6],
  ['Kerch', 36.4, 45.1, 36.8, 45.1],
  ['Rio-Antirrio', 21.77, 38.38, 21.77, 38.28],
  ['Messina', 15.55, 38.27, 15.75, 38.27],
  ['Oresund', 12.5, 56.04, 12.75, 56.04],
  ['Great Belt', 10.75, 55.35, 11.2, 55.35],
  ['Little Belt', 9.65, 55.52, 9.85, 55.5],
];

const RAD = Math.PI / 180;
const NM_PER_DEG = 60.04;
const lonOf = (x) => -180 + (x + 0.5) * PX;
const latOf = (y) => LAT0 + (y + 0.5) * PX;
const wrapX = (x) => ((x % NX) + NX) % NX;
const haversineNm = (la1, lo1, la2, lo2) => {
  const a = Math.sin(((la2 - la1) * RAD) / 2) ** 2 + Math.cos(la1 * RAD) * Math.cos(la2 * RAD) * Math.sin(((lo2 - lo1) * RAD) / 2) ** 2;
  return 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(a)));
};

/** 1 = water. Even-odd fill along each raster row; holes in the land (the Caspian) come out as water. */
function drawWater(land) {
  const crossings = Array.from({ length: NY }, () => []);
  for (const f of land.features) {
    const polygons = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const ring of polygons.flat()) {
      for (let i = 1; i < ring.length; i += 1) {
        const [lo1, la1] = ring[i - 1];
        const [lo2, la2] = ring[i];
        if (la1 === la2) continue;
        const from = Math.max(0, Math.ceil((Math.min(la1, la2) - LAT0) / PX - 0.5));
        const to = Math.min(NY - 1, Math.ceil((Math.max(la1, la2) - LAT0) / PX - 0.5) - 1);
        for (let y = from; y <= to; y += 1) crossings[y].push(lo1 + ((latOf(y) - la1) / (la2 - la1)) * (lo2 - lo1));
      }
    }
  }
  const water = new Uint8Array(NX * NY).fill(1);
  crossings.forEach((row, y) => {
    row.sort((a, b) => a - b);
    for (let i = 0; i + 1 < row.length; i += 2) {
      const from = Math.max(0, Math.ceil((row[i] + 180) / PX - 0.5));
      const to = Math.min(NX - 1, Math.ceil((row[i + 1] + 180) / PX - 0.5) - 1);
      water.fill(0, y * NX + from, y * NX + to + 1);
    }
  });
  for (const [, lo1, la1, lo2, la2] of CLOSED) {
    const steps = Math.ceil(Math.max(Math.abs(lo2 - lo1), Math.abs(la2 - la1)) / (PX / 5));
    for (let s = 0; s <= steps; s += 1) {
      const x = Math.floor((lo1 + ((lo2 - lo1) * s) / steps + 180) / PX);
      const y = Math.floor((la1 + ((la2 - la1) * s) / steps - LAT0) / PX);
      water[y * NX + x] = 0;
    }
  }
  return water;
}

/** Numbers the bodies of water; steps go along the four sides only, so nothing slips between two corners. */
function labelSeas(water) {
  const sea = new Int32Array(NX * NY);
  const size = [0];
  const stack = [];
  for (let start = 0; start < sea.length; start += 1) {
    if (!water[start] || sea[start]) continue;
    const id = size.length;
    let n = 0;
    sea[start] = id;
    stack.push(start);
    while (stack.length > 0) {
      const at = stack.pop();
      n += 1;
      const y = Math.floor(at / NX);
      const x = at - y * NX;
      const next = [y * NX + wrapX(x + 1), y * NX + wrapX(x - 1), y > 0 ? at - NX : -1, y < NY - 1 ? at + NX : -1];
      for (const k of next) {
        if (k >= 0 && water[k] && !sea[k]) {
          sea[k] = id;
          stack.push(k);
        }
      }
    }
    size.push(n);
  }
  return { sea, size };
}

function nearestWater(water, lat, lon, withinNm) {
  const cy = Math.floor((lat - LAT0) / PX);
  const cx = Math.floor((lon + 180) / PX);
  const ry = Math.ceil(withinNm / NM_PER_DEG / PX);
  const rx = Math.ceil(ry / Math.max(0.15, Math.cos(lat * RAD)));
  let best = -1;
  let bestNm = withinNm;
  for (let y = Math.max(0, cy - ry); y <= Math.min(NY - 1, cy + ry); y += 1) {
    for (let x = cx - rx; x <= cx + rx; x += 1) {
      const k = y * NX + wrapX(x);
      if (!water[k]) continue;
      const nm = haversineNm(lat, lon, latOf(y), lonOf(x));
      if (nm <= bestNm) {
        bestNm = nm;
        best = k;
      }
    }
  }
  return best < 0 ? null : { at: best, nm: bestNm };
}

/** Distance over water from one pixel to all pixels within `reachNm` (Dijkstra, one-tenth nm buckets). */
function waterDistances(water, start, startNm, reachNm) {
  const found = new Map();
  const buckets = Array.from({ length: Math.ceil(reachNm * 10) + 2 }, () => []);
  const best = new Map([[start, startNm]]);
  buckets[Math.floor(startNm * 10)].push([start, startNm]);
  for (const bucket of buckets) {
    for (let i = 0; i < bucket.length; i += 1) {
      const [at, nm] = bucket[i];
      if (found.has(at)) continue;
      found.set(at, nm);
      const y = Math.floor(at / NX);
      const x = at - y * NX;
      const ns = PX * NM_PER_DEG;
      const ew = ns * Math.cos(latOf(y) * RAD);
      const step = (dx, dy, cost) => {
        const ny = y + dy;
        if (ny < 0 || ny >= NY) return;
        const k = ny * NX + wrapX(x + dx);
        if (!water[k]) return;
        // A diagonal step needs water on both sides, or it would pass between two corners of land.
        if (dx !== 0 && dy !== 0 && (!water[y * NX + wrapX(x + dx)] || !water[ny * NX + x])) return;
        const d = nm + cost;
        if (d <= reachNm && d < (best.get(k) ?? Infinity)) {
          best.set(k, d);
          buckets[Math.floor(d * 10)].push([k, d]);
        }
      };
      const diagonal = Math.hypot(ns, ew);
      step(1, 0, ew);
      step(-1, 0, ew);
      step(0, 1, ns);
      step(0, -1, ns);
      step(1, 1, diagonal);
      step(1, -1, diagonal);
      step(-1, 1, diagonal);
      step(-1, -1, diagonal);
    }
  }
  return found;
}

/** True when no land lies within the way: every pixel around is then reachable and nothing need be measured. */
function openAllRound(water, lat, lon, nm) {
  const ry = Math.ceil(nm / NM_PER_DEG / PX);
  const cy = Math.floor((lat - LAT0) / PX);
  const cx = Math.floor((lon + 180) / PX);
  if (cy - ry < 0 || cy + ry >= NY) return false;
  const rx = Math.ceil(ry / Math.cos((Math.abs(lat) + nm / NM_PER_DEG) * RAD));
  for (let y = cy - ry; y <= cy + ry; y += 1) for (let x = cx - rx; x <= cx + rx; x += 1) if (!water[y * NX + wrapX(x)]) return false;
  return true;
}

const water = drawWater(JSON.parse(readFileSync('public/geo/ne_50m_land.geojson', 'utf8')));
const { sea, size } = labelSeas(water);
for (let k = 0; k < sea.length; k += 1) if (sea[k] && size[sea[k]] < SMALLEST_SEA_PX) water[k] = 0;

const rows = NY / SQ;
const cols = NX / SQ;
const cellOf = (row, col) => {
  const lat = LAT0 + (row + 0.5) * PX * SQ;
  const lon = -180 + (col + 0.5) * PX * SQ;
  return { lat, lon, r: Math.round((lat - CELL.lat0) / CELL.step), c: Math.round((lon - CELL.lon0) / CELL.step) % CELL.nlon };
};

/** The water pixels that stand for each square: its own, or the nearest one on shore. */
const pixelsOf = (row, col) => {
  const own = [];
  for (let y = row * SQ; y < (row + 1) * SQ; y += 1) for (let x = col * SQ; x < (col + 1) * SQ; x += 1) if (water[y * NX + x]) own.push(y * NX + x);
  if (own.length > 0) return own;
  const { lat, lon } = cellOf(row, col);
  const shore = nearestWater(water, lat, lon, SHORE_NM);
  return shore ? [shore.at] : [];
};

const squares = Array.from({ length: rows * cols }, (_, i) => pixelsOf(Math.floor(i / cols), i % cols));
const masks = new Uint16Array(rows * cols);
for (let r = 0; r < CELL.nlat; r += 1) {
  for (let c = 0; c < CELL.nlon; c += 1) {
    const lat = CELL.lat0 + r * CELL.step;
    const lon = CELL.lon0 + c * CELL.step;
    const start = nearestWater(water, lat, lon, CELL_SHORE_NM);
    // Null where there is nothing to measure: open sea all round, or no water at the cell and so no wave in the model.
    const near = start && !openAllRound(water, lat, lon, WAY_NM) ? waterDistances(water, start.at, start.nm, WAY_NM) : null;
    for (let dr = -1; dr <= 1; dr += 1) {
      for (let dc = -1; dc <= 1; dc += 1) {
        // Squares whose own cell is (r + dr, c + dc) see this cell at (-dr, -dc).
        const lat0 = lat + dr * CELL.step - CELL.step / 2;
        const lon0 = lon + dc * CELL.step - CELL.step / 2;
        const bit = 1 << ((1 - dr) * 3 + (1 - dc));
        for (let i = 0; i < 10; i += 1) {
          const row = Math.round((lat0 - LAT0) / (PX * SQ)) + i;
          if (row < 0 || row >= rows) continue;
          for (let j = 0; j < 10; j += 1) {
            const col = (((Math.round((lon0 + 180) / (PX * SQ)) + j) % cols) + cols) % cols;
            const px = squares[row * cols + col];
            if (px.length === 0) continue;
            // Out of reach anyway: written as open, so that the open sea is one long run.
            const middle = cellOf(row, col);
            const outOfReach = haversineNm(middle.lat, middle.lon, lat, lon) > REACH_NM + PX * SQ * NM_PER_DEG;
            if (!near || outOfReach || [...new Set(px.map((k) => sea[k]))].every((id) => px.some((k) => sea[k] === id && near.has(k)))) masks[row * cols + col] |= bit;
          }
        }
      }
    }
  }
}

// Runs of equal squares, row by row from the south-west: mask low byte, mask high bit + run length (base 128).
const bytes = [];
for (let i = 0; i < masks.length; ) {
  let run = 1;
  while (i + run < masks.length && masks[i + run] === masks[i]) run += 1;
  bytes.push(masks[i] & 0xff, (masks[i] >> 8) | ((run & 0x3f) << 1) | (run > 0x3f ? 0x80 : 0));
  for (let rest = run >> 6; rest > 0; rest >>= 7) bytes.push((rest & 0x7f) | (rest > 0x7f ? 0x80 : 0));
  i += run;
}
const out = {
  source: 'Natural Earth 1:50m land (public domain)',
  reach_nm: REACH_NM,
  way_nm: WAY_NM,
  step_deg: PX * SQ,
  lat_min: LAT0,
  lon_min: -180,
  rows,
  cols,
  closed_straits: CLOSED.map(([name]) => name),
  runs: Buffer.from(bytes).toString('base64'),
};
writeFileSync('src/domain/seaState/sameSea.json', `${JSON.stringify(out)}\n`);
console.log(`squares ${masks.length}, with a sea ${masks.reduce((n, m) => n + (m ? 1 : 0), 0)}, ${bytes.length} bytes of runs`);
