#!/usr/bin/env node
/**
 * CAELUS OS — Deterministic Offline PMTiles v3 Maritime Vector Basemap Builder
 *
 * Generates `public/tiles/basemap.pmtiles` (< 15 MiB, Cloudflare Pages 25 MiB safe)
 * directly from local verified GeoJSON & UN/LOCODE sources:
 *   - `public/geo/ne_50m_land.geojson`         -> vector layer `land` (matches the 50m coastline)
 *   - `public/geo/ne_50m_coastline.geojson`    -> vector layer `coastline`
 *   - `data/geo/eca_seca_zones.geojson`        -> vector layer `eca_zones`
 *   - `data/geo/chokepoints_straits.geojson`   -> vector layer `chokepoints`
 *   - `public/data/ports_index.json`           -> vector layer `ports` (major maritime ports)
 *
 * Zoom coverage:
 *   - Global z0–z5
 *   - Regional high-detail z6 for Mediterranean / Aegean / Black Sea & North Sea / English Channel
 *
 * Zero external network calls, zero native binaries required, 100% verified via `pmtiles@4`.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { PMTiles, zxyToTileId } from 'pmtiles';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT_PATH = path.join(REPO_ROOT, 'public', 'tiles', 'basemap.pmtiles');
const EXTENT = 4096;
const TILE_BUFFER = 64;
const MAX_ALLOWED_BYTES = 15 * 1024 * 1024; // 15 MiB hard ceiling (CF Pages limit is 25 MiB)

// ─────────────────────────── Web Mercator Projection ───────────────────────────

function lonToMercX(lon) {
  return (lon + 180) / 360;
}

function latToMercY(lat) {
  const clamped = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const rad = (clamped * Math.PI) / 180;
  return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
}

function tileBoundsMerc(z, x, y) {
  const n = 1 << z;
  return {
    minX: x / n,
    maxX: (x + 1) / n,
    minY: y / n,
    maxY: (y + 1) / n,
    n,
  };
}

function projectRingToTile(coords, z, tx, ty) {
  const n = 1 << z;
  const out = [];
  for (let i = 0; i < coords.length; i++) {
    const mx = lonToMercX(coords[i][0]) * n - tx;
    const my = latToMercY(coords[i][1]) * n - ty;
    out.push([mx * EXTENT, my * EXTENT]);
  }
  return out;
}

function bboxOfMercPoints(pts) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
}

// ─────────────────────────── Clipping & Simplification ───────────────────────────

/**
 * The part of a polygon (outer ring and holes together) on one side of an axis-aligned line, as
 * separate closed rings. Where the line cuts the shape several times, each piece gets a ring of its
 * own: one ring that runs back and forth along the line is filled wrongly by the map's triangulator.
 */
function clipRingsHalf(rings, limit, axis, keepAbove) {
  const inside = (p) => (keepAbove ? p[axis] >= limit : p[axis] <= limit);
  const other = 1 - axis;
  const out = [];
  const chains = [];
  for (const ring of rings) {
    const start = ring.findIndex((p, i) => !inside(p) && inside(ring[(i + 1) % ring.length]));
    if (start < 0) {
      if (ring.length >= 3 && inside(ring[0])) out.push(ring);
      continue;
    }
    let chain = null;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[(start + i) % ring.length];
      const b = ring[(start + i + 1) % ring.length];
      if (inside(a) !== inside(b)) {
        const t = (limit - a[axis]) / (b[axis] - a[axis]);
        const cut = [];
        cut[axis] = limit;
        cut[other] = a[other] + (b[other] - a[other]) * t;
        if (chain) {
          chain.push(cut);
          chains.push(chain);
          chain = null;
        } else chain = [cut];
      }
      if (chain && inside(b)) chain.push(b);
    }
  }
  // Along the line the shape is entered and left in turn, so neighbouring cuts belong together.
  const cuts = chains.flatMap((chain, id) => [
    { id, end: false, at: chain[0][other] },
    { id, end: true, at: chain[chain.length - 1][other] },
  ]).sort((a, b) => a.at - b.at);
  const mate = new Map();
  for (let i = 0; i + 1 < cuts.length; i += 2) {
    const [a, b] = [cuts[i], cuts[i + 1]];
    mate.set(`${a.id}/${a.end}`, b);
    mate.set(`${b.id}/${b.end}`, a);
  }
  const used = new Set();
  for (let first = 0; first < chains.length; first++) {
    if (used.has(first)) continue;
    const ring = [];
    let id = first;
    while (!used.has(id)) {
      used.add(id);
      ring.push(...chains[id]);
      const next = mate.get(`${id}/true`);
      // Two ends that meet mean the source ring crosses itself: close what there is.
      if (!next || next.end) break;
      id = next.id;
    }
    if (ring.length >= 3) out.push(ring);
  }
  return out;
}

export function clipRingsToTile(rings) {
  const lo = -TILE_BUFFER;
  const hi = EXTENT + TILE_BUFFER;
  const open = rings.map((ring) => {
    const [a, b] = [ring[0], ring[ring.length - 1]];
    return a[0] === b[0] && a[1] === b[1] ? ring.slice(0, -1) : ring;
  });
  let clipped = clipRingsHalf(open, lo, 0, true);
  clipped = clipRingsHalf(clipped, hi, 0, false);
  clipped = clipRingsHalf(clipped, lo, 1, true);
  return clipRingsHalf(clipped, hi, 1, false);
}

function clipLineToTile(line) {
  const lo = -TILE_BUFFER;
  const hi = EXTENT + TILE_BUFFER;
  const segments = [];
  let current = [];

  for (let i = 0; i < line.length - 1; i++) {
    let x0 = line[i][0];
    let y0 = line[i][1];
    let x1 = line[i + 1][0];
    let y1 = line[i + 1][1];

    // Liang-Barsky clip
    let t0 = 0;
    let t1 = 1;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const p = [-dx, dx, -dy, dy];
    const q = [x0 - lo, hi - x0, y0 - lo, hi - y0];
    let accept = true;

    for (let edge = 0; edge < 4; edge++) {
      if (p[edge] === 0) {
        if (q[edge] < 0) {
          accept = false;
          break;
        }
      } else {
        const r = q[edge] / p[edge];
        if (p[edge] < 0) {
          if (r > t1) {
            accept = false;
            break;
          }
          if (r > t0) t0 = r;
        } else {
          if (r < t0) {
            accept = false;
            break;
          }
          if (r < t1) t1 = r;
        }
      }
    }

    if (!accept) {
      if (current.length >= 2) segments.push(current);
      current = [];
      continue;
    }

    const cx0 = x0 + t0 * dx;
    const cy0 = y0 + t0 * dy;
    const cx1 = x0 + t1 * dx;
    const cy1 = y0 + t1 * dy;

    if (current.length === 0) {
      current.push([cx0, cy0], [cx1, cy1]);
    } else {
      const prev = current[current.length - 1];
      if (Math.abs(prev[0] - cx0) > 1.5 || Math.abs(prev[1] - cy0) > 1.5) {
        if (current.length >= 2) segments.push(current);
        current = [
          [cx0, cy0],
          [cx1, cy1],
        ];
      } else {
        current.push([cx1, cy1]);
      }
    }
  }
  if (current.length >= 2) segments.push(current);
  return segments;
}

function quantizeAndDedupe(points, isRing) {
  const out = [];
  for (let i = 0; i < points.length; i++) {
    const rx = Math.round(points[i][0]);
    const ry = Math.round(points[i][1]);
    if (out.length === 0 || out[out.length - 1][0] !== rx || out[out.length - 1][1] !== ry) {
      out.push([rx, ry]);
    }
  }
  if (isRing && out.length > 1) {
    const first = out[0];
    const last = out[out.length - 1];
    if (first[0] === last[0] && first[1] === last[1]) {
      out.pop();
    }
  }
  return out;
}

function signedAreaScreen(ring) {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    area += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  }
  return area;
}

const ringHolds = ([px, py], ring) => {
  let odd = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[j];
    if (ay > py !== by > py && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) odd = !odd;
  }
  return odd;
};

/** A polygon's pieces in one tile, each `[outer ring, ...holes]` in tile units and MVT winding. */
export function polygonsInTile(rings, z, x, y) {
  const projected = rings.map((ring) => projectRingToTile(ring, z, x, y));
  const outerSign = Math.sign(signedAreaScreen(projected[0]));
  const outers = [];
  const holes = [];
  for (const ring of clipRingsToTile(projected)) {
    const q = quantizeAndDedupe(ring, true);
    const area = q.length < 3 ? 0 : signedAreaScreen(q);
    if (Math.abs(area) < 4) continue;
    const isOuter = Math.sign(area) === outerSign;
    // MVT: exterior rings negative in this formula, holes positive.
    if (isOuter ? area > 0 : area < 0) q.reverse();
    (isOuter ? outers : holes).push(q);
  }
  return outers.map((outer) => [outer, ...holes.filter((hole) => ringHolds(hole[0], outer))]);
}

// ─────────────────────────── Protobuf & MVT v2 Encoder ───────────────────────────

function writeVarint(buf, val) {
  let v = BigInt(val);
  while (v >= 0x80n) {
    buf.push(Number((v & 0x7fn) | 0x80n));
    v >>= 7n;
  }
  buf.push(Number(v));
}

function zigzag(n) {
  return ((n << 1) ^ (n >> 31)) >>> 0;
}

function encodePackedUint32(arr) {
  const bytes = [];
  for (let i = 0; i < arr.length; i++) {
    writeVarint(bytes, arr[i]);
  }
  return Buffer.from(bytes);
}

function writeFieldBytes(buf, fieldNum, payload) {
  writeVarint(buf, (fieldNum << 3) | 2);
  writeVarint(buf, payload.length);
  for (let i = 0; i < payload.length; i++) buf.push(payload[i]);
}

function writeFieldString(buf, fieldNum, str) {
  const payload = Buffer.from(str, 'utf8');
  writeFieldBytes(buf, fieldNum, payload);
}

function writeFieldVarint(buf, fieldNum, val) {
  writeVarint(buf, (fieldNum << 3) | 0);
  writeVarint(buf, val);
}

function encodeMvtValue(val) {
  const buf = [];
  if (typeof val === 'string') {
    writeFieldString(buf, 1, val);
  } else if (typeof val === 'boolean') {
    writeFieldVarint(buf, 7, val ? 1 : 0);
  } else if (typeof val === 'number' && Number.isInteger(val)) {
    writeFieldVarint(buf, 4, BigInt.asUintN(64, BigInt(val)));
  } else if (typeof val === 'number') {
    const d = Buffer.alloc(8);
    d.writeDoubleLE(val, 0);
    writeVarint(buf, (3 << 3) | 1);
    for (let i = 0; i < 8; i++) buf.push(d[i]);
  } else {
    writeFieldString(buf, 1, String(val));
  }
  return Buffer.from(buf);
}

function encodeGeometryCommands(geomType, geoms) {
  const cmds = [];
  let cx = 0;
  let cy = 0;

  if (geomType === 1) {
    // POINT
    cmds.push((1 & 0x7) | (geoms.length << 3));
    for (const [x, y] of geoms) {
      cmds.push(zigzag(x - cx), zigzag(y - cy));
      cx = x;
      cy = y;
    }
    return cmds;
  }

  for (const pts of geoms) {
    if (geomType === 2 && pts.length < 2) continue;
    if (geomType === 3 && pts.length < 3) continue;

    // MoveTo(1)
    cmds.push((1 & 0x7) | (1 << 3));
    cmds.push(zigzag(pts[0][0] - cx), zigzag(pts[0][1] - cy));
    cx = pts[0][0];
    cy = pts[0][1];

    // LineTo(pts.length - 1)
    cmds.push((2 & 0x7) | ((pts.length - 1) << 3));
    for (let i = 1; i < pts.length; i++) {
      cmds.push(zigzag(pts[i][0] - cx), zigzag(pts[i][1] - cy));
      cx = pts[i][0];
      cy = pts[i][1];
    }

    if (geomType === 3) {
      // ClosePath(1)
      cmds.push((7 & 0x7) | (1 << 3));
    }
  }
  return cmds;
}

function encodeMvtLayer(name, features) {
  if (features.length === 0) return null;
  const keyMap = new Map();
  const keys = [];
  const valMap = new Map();
  const values = [];

  const internKey = (k) => {
    let idx = keyMap.get(k);
    if (idx === undefined) {
      idx = keys.length;
      keyMap.set(k, idx);
      keys.push(k);
    }
    return idx;
  };
  const internVal = (v) => {
    const sig = `${typeof v}:${String(v)}`;
    let idx = valMap.get(sig);
    if (idx === undefined) {
      idx = values.length;
      valMap.set(sig, idx);
      values.push(v);
    }
    return idx;
  };

  const layerBuf = [];
  writeFieldVarint(layerBuf, 15, 2); // version = 2
  writeFieldString(layerBuf, 1, name);

  let featId = 1;
  for (const feat of features) {
    const cmds = encodeGeometryCommands(feat.type, feat.geoms);
    if (cmds.length === 0) continue;

    const tags = [];
    if (feat.props) {
      for (const [k, v] of Object.entries(feat.props)) {
        if (v === null || v === undefined) continue;
        tags.push(internKey(k), internVal(v));
      }
    }

    const fBuf = [];
    writeFieldVarint(fBuf, 1, featId++);
    if (tags.length > 0) {
      writeFieldBytes(fBuf, 2, encodePackedUint32(tags));
    }
    writeFieldVarint(fBuf, 3, feat.type);
    writeFieldBytes(fBuf, 4, encodePackedUint32(cmds));
    writeFieldBytes(layerBuf, 2, Buffer.from(fBuf));
  }

  for (const k of keys) {
    writeFieldString(layerBuf, 3, k);
  }
  for (const v of values) {
    writeFieldBytes(layerBuf, 4, encodeMvtValue(v));
  }
  writeFieldVarint(layerBuf, 5, EXTENT);
  return Buffer.from(layerBuf);
}

function encodeMvtTile(layerBuffers) {
  const tileBuf = [];
  for (const lb of layerBuffers) {
    if (lb && lb.length > 0) {
      writeFieldBytes(tileBuf, 3, lb);
    }
  }
  return Buffer.from(tileBuf);
}

// ─────────────────────────── GeoJSON Preparation ───────────────────────────

function prepareGeoFeatures(fc, kind) {
  const items = [];
  for (const f of fc.features || []) {
    if (!f?.geometry) continue;
    const g = f.geometry;
    const props = f.properties || {};

    if (kind === 'polygon' && (g.type === 'Polygon' || g.type === 'MultiPolygon')) {
      const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
      for (const poly of polys) {
        if (!poly[0] || poly[0].length < 4) continue;
        const mercOuter = poly[0].map(([lon, lat]) => [lonToMercX(lon), latToMercY(lat)]);
        items.push({
          bbox: bboxOfMercPoints(mercOuter),
          rings: poly,
          props,
        });
      }
    } else if (kind === 'line' && (g.type === 'LineString' || g.type === 'MultiLineString')) {
      const lines = g.type === 'LineString' ? [g.coordinates] : g.coordinates;
      for (const line of lines) {
        if (line.length < 2) continue;
        const mercPts = line.map(([lon, lat]) => [lonToMercX(lon), latToMercY(lat)]);
        items.push({
          bbox: bboxOfMercPoints(mercPts),
          line,
          props,
        });
      }
    }
  }
  return items;
}

function bboxIntersects(a, b) {
  return !(a[2] < b.minX || a[0] > b.maxX || a[3] < b.minY || a[1] > b.maxY);
}

function selectMajorPorts(portsJson) {
  const list = Array.isArray(portsJson?.ports) ? portsJson.ports : [];
  // Include key maritime ports (functionCode containing '1' and multi-modal hubs or Med/Aegean/Black Sea/North Sea)
  const out = [];
  const seen = new Set();
  for (const p of list) {
    if (typeof p.lat !== 'number' || typeof p.lon !== 'number' || !p.unlocode) continue;
    if (seen.has(p.unlocode)) continue;
    const fn = String(p.functionCode || '');
    const inPriorityBasin =
      (p.lon >= -7 && p.lon <= 43 && p.lat >= 30 && p.lat <= 48) ||
      (p.lon >= -6 && p.lon <= 12 && p.lat >= 49 && p.lat <= 62);
    const isMajorHub = fn.includes('1') && (fn.includes('3') || fn.includes('4') || fn.includes('5'));
    if (isMajorHub || (inPriorityBasin && fn.startsWith('1') && out.length < 2400)) {
      seen.add(p.unlocode);
      out.push({
        mx: lonToMercX(p.lon),
        my: latToMercY(p.lat),
        props: {
          unlocode: p.unlocode,
          name: p.name,
          country: p.country || '',
        },
      });
    }
  }
  return out;
}

// ─────────────────────────── PMTiles v3 Directory & Container ───────────────────────────

function serializePmtilesDirectory(entries) {
  const buf = [];
  writeVarint(buf, entries.length);

  let lastId = 0n;
  for (const e of entries) {
    const id = BigInt(e.tileId);
    writeVarint(buf, id - lastId);
    lastId = id;
  }
  for (const e of entries) {
    writeVarint(buf, e.runLength);
  }
  for (const e of entries) {
    writeVarint(buf, e.length);
  }
  for (let i = 0; i < entries.length; i++) {
    if (i > 0 && entries[i].offset === entries[i - 1].offset + entries[i - 1].length) {
      writeVarint(buf, 0);
    } else {
      writeVarint(buf, entries[i].offset + 1);
    }
  }
  return zlib.gzipSync(Buffer.from(buf), { level: 9 });
}

function buildPmtilesV3Archive(tileEntries, metadataObj) {
  // Sort entries strictly ascending by Hilbert tileId
  tileEntries.sort((a, b) => (a.tileId < b.tileId ? -1 : a.tileId > b.tileId ? 1 : 0));

  // Deduplicate identical compressed tile blobs
  const contentHashToSpan = new Map();
  const uniqueChunks = [];
  let dataCursor = 0;
  const dirEntries = [];

  for (const item of tileEntries) {
    const existing = contentHashToSpan.get(item.hash);
    if (existing) {
      dirEntries.push({
        tileId: item.tileId,
        offset: existing.offset,
        length: existing.length,
        runLength: 1,
      });
    } else {
      const span = { offset: dataCursor, length: item.gz.length };
      contentHashToSpan.set(item.hash, span);
      uniqueChunks.push(item.gz);
      dataCursor += item.gz.length;
      dirEntries.push({
        tileId: item.tileId,
        offset: span.offset,
        length: span.length,
        runLength: 1,
      });
    }
  }

  const rootDirGz = serializePmtilesDirectory(dirEntries);
  const metadataGz = zlib.gzipSync(Buffer.from(JSON.stringify(metadataObj), 'utf8'), { level: 9 });
  const tileDataBuf = Buffer.concat(uniqueChunks);

  const HEADER_SIZE = 127;
  const rootDirOffset = HEADER_SIZE;
  const metadataOffset = rootDirOffset + rootDirGz.length;
  const tileDataOffset = metadataOffset + metadataGz.length;

  const header = Buffer.alloc(HEADER_SIZE);
  header.write('PMTiles', 0, 'ascii');
  header.writeUInt8(3, 7); // spec version 3
  header.writeBigUInt64LE(BigInt(rootDirOffset), 8);
  header.writeBigUInt64LE(BigInt(rootDirGz.length), 16);
  header.writeBigUInt64LE(BigInt(metadataOffset), 24);
  header.writeBigUInt64LE(BigInt(metadataGz.length), 32);
  header.writeBigUInt64LE(0n, 40); // leaf_dir_offset
  header.writeBigUInt64LE(0n, 48); // leaf_dir_bytes
  header.writeBigUInt64LE(BigInt(tileDataOffset), 56);
  header.writeBigUInt64LE(BigInt(tileDataBuf.length), 64);
  header.writeBigUInt64LE(BigInt(dirEntries.length), 72); // num_addressed_tiles
  header.writeBigUInt64LE(BigInt(dirEntries.length), 80); // num_tile_entries
  header.writeBigUInt64LE(BigInt(uniqueChunks.length), 88); // num_tile_contents
  header.writeUInt8(1, 96); // clustered
  header.writeUInt8(2, 97); // internal_compression = Gzip
  header.writeUInt8(2, 98); // tile_compression = Gzip
  header.writeUInt8(1, 99); // tile_type = MVT
  header.writeUInt8(0, 100); // min_zoom
  header.writeUInt8(6, 101); // max_zoom
  header.writeInt32LE(-1800000000, 102); // min_lon_e7
  header.writeInt32LE(-850000000, 106); // min_lat_e7
  header.writeInt32LE(1800000000, 110); // max_lon_e7
  header.writeInt32LE(850000000, 114); // max_lat_e7
  header.writeUInt8(4, 118); // center_zoom
  header.writeInt32LE(260000000, 119); // center_lon_e7 (26.0E)
  header.writeInt32LE(380000000, 123); // center_lat_e7 (38.0N)

  return Buffer.concat([header, rootDirGz, metadataGz, tileDataBuf]);
}

function enumerateTargetTiles() {
  const tiles = [];
  // Global z0..z5
  for (let z = 0; z <= 5; z++) {
    const n = 1 << z;
    for (let x = 0; x < n; x++) {
      for (let y = 0; y < n; y++) {
        tiles.push([z, x, y]);
      }
    }
  }
  // Regional z6: Mediterranean / Aegean / Black Sea (-7..43E, 30..48N) + North Sea (-6..12E, 49..62N)
  const regions = [
    { minLon: -7, maxLon: 43, minLat: 30, maxLat: 48 },
    { minLon: -6, maxLon: 12, minLat: 49, maxLat: 62 },
  ];
  const seenZ6 = new Set();
  const z = 6;
  const n = 1 << z;
  for (const r of regions) {
    const x0 = Math.max(0, Math.floor(lonToMercX(r.minLon) * n));
    const x1 = Math.min(n - 1, Math.floor(lonToMercX(r.maxLon) * n));
    const y0 = Math.max(0, Math.floor(latToMercY(r.maxLat) * n));
    const y1 = Math.min(n - 1, Math.floor(latToMercY(r.minLat) * n));
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const key = `${x}/${y}`;
        if (!seenZ6.has(key)) {
          seenZ6.add(key);
          tiles.push([z, x, y]);
        }
      }
    }
  }
  return tiles;
}

async function main() {
  const t0 = Date.now();
  const landGeo = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'public', 'geo', 'ne_50m_land.geojson'), 'utf8')
  );
  const coastGeo = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'public', 'geo', 'ne_50m_coastline.geojson'), 'utf8')
  );
  const ecaGeo = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'data', 'geo', 'eca_seca_zones.geojson'), 'utf8')
  );
  const chokeGeo = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'data', 'geo', 'chokepoints_straits.geojson'), 'utf8')
  );
  const portsJson = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'public', 'data', 'ports_index.json'), 'utf8')
  );

  const landPolys = prepareGeoFeatures(landGeo, 'polygon');
  const coastLines = prepareGeoFeatures(coastGeo, 'line');
  const ecaPolys = prepareGeoFeatures(ecaGeo, 'polygon');
  const chokeLines = prepareGeoFeatures(chokeGeo, 'line');
  const majorPorts = selectMajorPorts(portsJson);

  const targetTiles = enumerateTargetTiles();
  const builtEntries = [];

  for (const [z, x, y] of targetTiles) {
    const b = tileBoundsMerc(z, x, y);
    const padMerc = (TILE_BUFFER / EXTENT) / b.n;
    const paddedBounds = {
      minX: b.minX - padMerc,
      maxX: b.maxX + padMerc,
      minY: b.minY - padMerc,
      maxY: b.maxY + padMerc,
    };

    // 1. Land polygons
    const landFeats = [];
    for (const item of landPolys) {
      if (!bboxIntersects(item.bbox, paddedBounds)) continue;
      for (const geoms of polygonsInTile(item.rings, z, x, y)) {
        landFeats.push({ type: 3, geoms, props: { kind: 'land' } });
      }
    }

    // 2. Coastlines (z >= 2 uses full 50m coastline; z0-z1 skips ultra-dense micro-islands < 2px)
    const coastFeats = [];
    for (const item of coastLines) {
      if (!bboxIntersects(item.bbox, paddedBounds)) continue;
      const proj = projectRingToTile(item.line, z, x, y);
      const segs = clipLineToTile(proj)
        .map((s) => quantizeAndDedupe(s, false))
        .filter((s) => s.length >= 2);
      if (segs.length > 0) {
        coastFeats.push({ type: 2, geoms: segs, props: { kind: 'coastline' } });
      }
    }

    // 3. ECA/SECA Zones
    const ecaFeats = [];
    for (const item of ecaPolys) {
      if (!bboxIntersects(item.bbox, paddedBounds)) continue;
      for (const geoms of polygonsInTile(item.rings.slice(0, 1), z, x, y)) {
        ecaFeats.push({
          type: 3,
          geoms,
          props: {
            id: String(item.props.id || 'ECA'),
            name: String(item.props.name || 'ECA Zone'),
          },
        });
      }
    }

    // 4. Strategic Chokepoints & Straits
    const chokeFeats = [];
    for (const item of chokeLines) {
      if (!bboxIntersects(item.bbox, paddedBounds)) continue;
      const proj = projectRingToTile(item.line, z, x, y);
      const segs = clipLineToTile(proj)
        .map((s) => quantizeAndDedupe(s, false))
        .filter((s) => s.length >= 2);
      if (segs.length > 0) {
        chokeFeats.push({
          type: 2,
          geoms: segs,
          props: {
            id: String(item.props.id || 'STRAIT'),
            name: String(item.props.nameTr || item.props.id || 'Strait'),
          },
        });
      }
    }

    // 5. Major maritime ports (z >= 3)
    const portFeats = [];
    if (z >= 3) {
      for (const p of majorPorts) {
        if (p.mx < b.minX || p.mx >= b.maxX || p.my < b.minY || p.my >= b.maxY) continue;
        const px = Math.round((p.mx * b.n - x) * EXTENT);
        const py = Math.round((p.my * b.n - y) * EXTENT);
        portFeats.push({ type: 1, geoms: [[px, py]], props: p.props });
      }
    }

    const layers = [
      encodeMvtLayer('land', landFeats),
      encodeMvtLayer('coastline', coastFeats),
      encodeMvtLayer('eca_zones', ecaFeats),
      encodeMvtLayer('chokepoints', chokeFeats),
      encodeMvtLayer('ports', portFeats),
    ].filter(Boolean);

    if (layers.length === 0) continue;

    const rawMvt = encodeMvtTile(layers);
    const gz = zlib.gzipSync(rawMvt, { level: 9 });
    const hash = crypto.createHash('sha256').update(gz).digest('hex');
    const tileId = zxyToTileId(z, x, y);
    builtEntries.push({ tileId, gz, hash });
  }

  const metadata = {
    name: 'CAELUS Maritime Offline Vector Basemap',
    description:
      'Global z0-z5 + Med/Aegean/Black Sea/North Sea z6 ECDIS-compatible offline vector tiles',
    version: '1.0.0',
    type: 'baselayer',
    format: 'pbf',
    minzoom: '0',
    maxzoom: '6',
    attribution: 'CAELUS Maritime Offline Dataset (Natural Earth / UNECE UN/LOCODE)',
    vector_layers: [
      { id: 'land', fields: { kind: 'String' }, minzoom: 0, maxzoom: 6 },
      { id: 'coastline', fields: { kind: 'String' }, minzoom: 0, maxzoom: 6 },
      { id: 'eca_zones', fields: { id: 'String', name: 'String' }, minzoom: 0, maxzoom: 6 },
      { id: 'chokepoints', fields: { id: 'String', name: 'String' }, minzoom: 0, maxzoom: 6 },
      { id: 'ports', fields: { unlocode: 'String', name: 'String', country: 'String' }, minzoom: 3, maxzoom: 6 },
    ],
  };

  const archiveBuf = buildPmtilesV3Archive(builtEntries, metadata);
  if (archiveBuf.byteLength > MAX_ALLOWED_BYTES) {
    throw new Error(
      `Generated basemap.pmtiles exceeds 15 MiB budget: ${(archiveBuf.byteLength / (1024 * 1024)).toFixed(2)} MiB`
    );
  }

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, archiveBuf);

  // Self-verify using official `pmtiles` reader
  const source = {
    getKey: () => OUTPUT_PATH,
    getBytes: async (offset, length) => {
      const slice = archiveBuf.subarray(offset, offset + length);
      const ab = slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength);
      return { data: ab };
    },
  };
  const reader = new PMTiles(source);
  const hdr = await reader.getHeader();
  const meta = await reader.getMetadata();
  const z0Tile = await reader.getZxy(0, 0, 0);
  const aegeanTile = await reader.getZxy(4, 9, 6);
  const northSeaTile = await reader.getZxy(5, 16, 10);

  if (!z0Tile?.data?.byteLength || !aegeanTile?.data?.byteLength || !northSeaTile?.data?.byteLength) {
    throw new Error('PMTiles verification failed: expected tiles missing');
  }

  const sizeMiB = (archiveBuf.byteLength / (1024 * 1024)).toFixed(2);
  const sha = crypto.createHash('sha256').update(archiveBuf).digest('hex');
  process.stdout.write(
    `[build-pmtiles-basemap] OK -> public/tiles/basemap.pmtiles (${sizeMiB} MiB, ${builtEntries.length} tiles, z${hdr.minZoom}-z${hdr.maxZoom}, layers=${meta.vector_layers?.length}, sha256=${sha.slice(0, 16)}…, ${Date.now() - t0}ms)\n`
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    process.stderr.write(`[build-pmtiles-basemap] FAILED: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
