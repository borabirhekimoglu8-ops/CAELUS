/**
 * CAELUS OS — Naval Architecture Stage 2: High-Detail Parametric 3D Hull & Superstructure Engine
 *
 * Synthesizes smooth-normal, watertight `THREE.BufferGeometry` vessels across every maritime class:
 *   - `CONTAINER`     : Flared bulbous bow, bilge keels, 3-zone hull paint, multi-tier TEU container bays,
 *                       hatch coamings, aft accommodation tower, bridge wings, funnel, radar mast + radomes, lifeboats
 *   - `RO_PAX`/`RO_RO`: Bulbous bow, enclosed vehicle garage, conditional stern Ro-Ro ramp (only when hasVehicleRamp),
 *                       panoramic saloon window bands, bridge wings, raked funnel, lifeboats, sun-deck railings
 *   - `HSC_CATAMARAN` : Twin wave-piercing demi-hulls, elevated wet-deck tunnel, aft waterjet thrusters,
 *                       aerodynamic cabin, curved panoramic bridge visor, swept radar arch + radomes
 *   - `TANKER`        : Full-bodied bulbous hull, longitudinal cargo pipelines, central manifold, hose crane,
 *                       aft accommodation + bridge wings, funnel, radar mast, free-fall lifeboat
 *   - `LNG_CARRIER`   : Spherical Moss cargo domes, pipe-rack catwalk, aft bridge tower, funnel, lifeboats
 *   - `BULK_CARRIER`  : Full-bodied hull, 5 corrugated hatch covers, 4 pedestal deck cranes with angled jibs,
 *                       aft accommodation + bridge wings, funnel, radar mast + radomes, lifeboats
 *   - `MONOHULL_FERRY`/`CARGO`: V-bottom coastal ferry / general cargo monohull with full superstructure details
 *
 * Coordinate Convention (locked to CAELUS 360° Studio & MapLibre 3D):
 *   - X: Longitudinal (`-LOA/2` stern -> `+LOA/2` bow)
 *   - Y: Vertical (`-Draft` keel -> `0.00 m` exact waterline -> `+AirDraft` mast/superstructure)
 *   - Z: Transverse (`-Beam/2` port -> `+Beam/2` starboard)
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { NavalSilhouetteResult } from './silhouetteExtractor';

export type NavalHullClass =
  | 'HSC_CATAMARAN'
  | 'RO_PAX'
  | 'RO_RO'
  | 'MONOHULL_FERRY'
  | 'CARGO'
  | 'CONTAINER'
  | 'TANKER'
  | 'BULK_CARRIER'
  | 'LNG_CARRIER';

export interface ParametricHullSpec {
  readonly vesselClass: NavalHullClass;
  readonly loaMeters: number;
  readonly beamMeters: number;
  readonly draftMeters: number;
  readonly airDraftMeters?: number;
  readonly silhouette: NavalSilhouetteResult;
  /** Explicitly controls stern Ro-Ro ramp geometry; defaults to true only for RO_PAX / RO_RO */
  readonly hasVehicleRamp?: boolean;
}

export type NavalSubmeshPart =
  | 'HULL_ANTIFOULING'
  | 'HULL_BOOTTOP'
  | 'HULL'
  | 'DECK'
  | 'SUPERSTRUCTURE'
  | 'BRIDGE_GLASS'
  | 'FUNNEL'
  | 'CONTAINERS_A'
  | 'CONTAINERS_B'
  | 'CONTAINERS_C'
  | 'LIFEBOATS'
  | 'RADOME'
  | 'HARDWARE';

export interface NavalSubmeshEntry {
  readonly part: NavalSubmeshPart;
  readonly name: string;
  readonly geometry: THREE.BufferGeometry;
}

export interface MeasuredHullBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly loaMeters: number;
  readonly beamMeters: number;
  readonly draftMeters: number;
  readonly waterlineY: 0;
}

export interface BuiltNavalHullGeometrySet {
  readonly vesselClass: NavalHullClass;
  readonly lod0Parts: readonly NavalSubmeshEntry[];
  readonly lod2Geometry: THREE.BufferGeometry;
  readonly lod0Triangles: number;
  readonly lod2Triangles: number;
  readonly lod0VertexCount: number;
  readonly lod2VertexCount: number;
  readonly measuredBoundsLod0: MeasuredHullBounds;
  readonly measuredBoundsLod2: MeasuredHullBounds;
  readonly hasRoRoRamp: boolean;
}

interface Vec2YZ {
  y: number;
  z: number;
}

interface LoftStation {
  x: number;
  ring: Vec2YZ[];
}

function evalCubicBezier(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
}

function evalCubicBezierYZ(p0: Vec2YZ, p1: Vec2YZ, p2: Vec2YZ, p3: Vec2YZ, t: number): Vec2YZ {
  return {
    y: evalCubicBezier(p0.y, p1.y, p2.y, p3.y, t),
    z: evalCubicBezier(p0.z, p1.z, p2.z, p3.z, t),
  };
}

function sampleProfileAt(profile: readonly number[], sNorm: number): number {
  if (profile.length === 0) return 0.7;
  const clamped = Math.max(0, Math.min(1, sNorm));
  const f = clamped * (profile.length - 1);
  const i0 = Math.floor(f);
  const i1 = Math.min(profile.length - 1, i0 + 1);
  const alpha = f - i0;
  return profile[i0] * (1 - alpha) + profile[i1] * alpha;
}

/**
 * Normalizes any `THREE.BufferGeometry` to non-indexed with guaranteed `position`, `normal`, and `uv`
 * attributes so `mergeGeometries` always succeeds cleanly with smooth normals.
 */
function normalizeForMerge(raw: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  const pos = g.getAttribute('position');
  if (!g.getAttribute('normal')) {
    g.computeVertexNormals();
  }
  if (!g.getAttribute('uv')) {
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.count * 2), 2));
  }
  for (const attrName of Object.keys(g.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
      g.deleteAttribute(attrName);
    }
  }
  g.clearGroups();
  return g;
}

/**
 * Watertight 6-face naval structural block (`BufferGeometry` directly)
 * with exact outward-facing normals and planar UVs for containers, coamings, masts, and deck fittings.
 */
function buildStructuralBlockGeometry(sx: number, sy: number, sz: number): THREE.BufferGeometry {
  const hx = Math.max(0.01, sx) * 0.5;
  const hy = Math.max(0.01, sy) * 0.5;
  const hz = Math.max(0.01, sz) * 0.5;

  const positions = new Float32Array([
    // +X (bow)
     hx, -hy,  hz,   hx, -hy, -hz,   hx,  hy, -hz,   hx,  hy,  hz,
    // -X (stern)
    -hx, -hy, -hz,  -hx, -hy,  hz,  -hx,  hy,  hz,  -hx,  hy, -hz,
    // +Y (deck top)
    -hx,  hy,  hz,   hx,  hy,  hz,   hx,  hy, -hz,  -hx,  hy, -hz,
    // -Y (bottom)
    -hx, -hy, -hz,   hx, -hy, -hz,   hx, -hy,  hz,  -hx, -hy,  hz,
    // +Z (starboard)
    -hx, -hy,  hz,   hx, -hy,  hz,   hx,  hy,  hz,  -hx,  hy,  hz,
    // -Z (port)
     hx, -hy, -hz,  -hx, -hy, -hz,  -hx,  hy, -hz,   hx,  hy, -hz,
  ]);

  const normals = new Float32Array([
     1,  0,  0,   1,  0,  0,   1,  0,  0,   1,  0,  0,
    -1,  0,  0,  -1,  0,  0,  -1,  0,  0,  -1,  0,  0,
     0,  1,  0,   0,  1,  0,   0,  1,  0,   0,  1,  0,
     0, -1,  0,   0, -1,  0,   0, -1,  0,   0, -1,  0,
     0,  0,  1,   0,  0,  1,   0,  0,  1,   0,  0,  1,
     0,  0, -1,   0,  0, -1,   0,  0, -1,   0,  0, -1,
  ]);

  const uvs = new Float32Array([
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
  ]);

  const indices = new Uint16Array([
     0,  1,  2,   0,  2,  3,
     4,  5,  6,   4,  6,  7,
     8,  9, 10,   8, 10, 11,
    12, 13, 14,  12, 14, 15,
    16, 17, 18,  16, 18, 19,
    20, 21, 22,  20, 22, 23,
  ]);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex(new THREE.BufferAttribute(indices, 1));
  return g;
}

function safeMerge(geoms: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  const valid = geoms.filter((g) => {
    const p = g.getAttribute('position');
    return Boolean(p && p.count >= 3);
  });
  if (valid.length === 0) {
    return normalizeForMerge(buildStructuralBlockGeometry(0.02, 0.02, 0.02));
  }
  const normalized = valid.map(normalizeForMerge);
  if (normalized.length === 1) return normalized[0];
  const merged = mergeGeometries(normalized, false);
  if (!merged) {
    return normalized[0];
  }
  return merged;
}

function makeBox(
  sx: number,
  sy: number,
  sz: number,
  cx: number,
  cy: number,
  cz: number,
  rotZ = 0,
  rotY = 0,
  rotX = 0
): THREE.BufferGeometry {
  const g = buildStructuralBlockGeometry(
    Math.max(0.02, sx),
    Math.max(0.02, sy),
    Math.max(0.02, sz)
  );
  if (rotX !== 0) g.rotateX(rotX);
  if (rotY !== 0) g.rotateY(rotY);
  if (rotZ !== 0) g.rotateZ(rotZ);
  g.translate(cx, cy, cz);
  return normalizeForMerge(g);
}

function buildRevolvedFrustumGeometry(
  rTop: number,
  rBot: number,
  height: number,
  radialSegs: number
): THREE.BufferGeometry {
  const segs = Math.max(6, Math.round(radialSegs));
  const rt = Math.max(0.01, rTop);
  const rb = Math.max(0.01, rBot);
  const hh = Math.max(0.02, height) * 0.5;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const a = u * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    positions.push(c * rb, -hh, s * rb);
    uvs.push(u, 0);
    positions.push(c * rt, hh, s * rt);
    uvs.push(u, 1);
  }
  for (let i = 0; i < segs; i++) {
    const b0 = i * 2;
    const t0 = b0 + 1;
    const b1 = b0 + 2;
    const t1 = b0 + 3;
    indices.push(b0, t0, b1, t0, t1, b1);
  }

  // Top cap
  const topCenterIdx = positions.length / 3;
  positions.push(0, hh, 0);
  uvs.push(0.5, 0.5);
  for (let i = 0; i < segs; i++) {
    const t0 = i * 2 + 1;
    const t1 = (i + 1) * 2 + 1;
    indices.push(topCenterIdx, t1, t0);
  }

  // Bottom cap
  const botCenterIdx = positions.length / 3;
  positions.push(0, -hh, 0);
  uvs.push(0.5, 0.5);
  for (let i = 0; i < segs; i++) {
    const b0 = i * 2;
    const b1 = (i + 1) * 2;
    indices.push(botCenterIdx, b0, b1);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function buildEllipsoidSurfaceGeometry(
  radius: number,
  widthSegs: number,
  heightSegs: number
): THREE.BufferGeometry {
  const r = Math.max(0.02, radius);
  const wSegs = Math.max(6, Math.round(widthSegs));
  const hSegs = Math.max(4, Math.round(heightSegs));
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= hSegs; iy++) {
    const v = iy / hSegs;
    const phi = v * Math.PI;
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);
    for (let ix = 0; ix <= wSegs; ix++) {
      const u = ix / wSegs;
      const theta = u * Math.PI * 2;
      positions.push(
        -r * Math.cos(theta) * sinPhi,
        r * cosPhi,
        r * Math.sin(theta) * sinPhi
      );
      uvs.push(u, 1 - v);
    }
  }
  const stride = wSegs + 1;
  for (let iy = 0; iy < hSegs; iy++) {
    for (let ix = 0; ix < wSegs; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      if (iy !== 0) indices.push(a, c, b);
      if (iy !== hSegs - 1) indices.push(b, c, d);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function makeCylinder(
  rTop: number,
  rBot: number,
  height: number,
  cx: number,
  cy: number,
  cz: number,
  radialSegs = 12,
  rotZ = 0,
  rotX = 0
): THREE.BufferGeometry {
  const g = buildRevolvedFrustumGeometry(rTop, rBot, height, radialSegs);
  if (rotX !== 0) g.rotateX(rotX);
  if (rotZ !== 0) g.rotateZ(rotZ);
  g.translate(cx, cy, cz);
  return normalizeForMerge(g);
}

function makeSphere(
  radius: number,
  cx: number,
  cy: number,
  cz: number,
  widthSegs = 14,
  heightSegs = 10,
  scaleX = 1,
  scaleY = 1,
  scaleZ = 1
): THREE.BufferGeometry {
  const g = buildEllipsoidSurfaceGeometry(radius, widthSegs, heightSegs);
  if (scaleX !== 1 || scaleY !== 1 || scaleZ !== 1) {
    g.scale(scaleX, scaleY, scaleZ);
  }
  g.translate(cx, cy, cz);
  return normalizeForMerge(g);
}

/**
 * Tessellates an ordered sequence of longitudinal stations into a watertight,
 * smooth-normal, UV-mapped `THREE.BufferGeometry`.
 */
function buildLoftedSurfaceGeometry(
  stations: readonly LoftStation[],
  loaRef: number,
  yMinUv: number,
  yMaxUv: number,
  closeCaps = true
): THREE.BufferGeometry {
  if (stations.length < 2) {
    throw new Error('LOFT_INVALID: At least 2 longitudinal stations are required.');
  }
  const ringLen = stations[0].ring.length;
  if (ringLen < 3) {
    throw new Error('LOFT_INVALID: Station ring must have >= 3 perimeter points.');
  }

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const ySpanUv = Math.max(0.25, yMaxUv - yMinUv);
  const calcU = (x: number) => Math.max(0, Math.min(1, (x + loaRef * 0.5) / Math.max(0.1, loaRef)));
  const calcV = (y: number) => Math.max(0, Math.min(1, (y - yMinUv) / ySpanUv));

  const cols = ringLen + 1;
  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    const u = calcU(st.x);
    for (let j = 0; j <= ringLen; j++) {
      const pt = st.ring[j % ringLen];
      positions.push(st.x, pt.y, pt.z);
      uvs.push(u, calcV(pt.y));
    }
  }

  for (let i = 0; i < stations.length - 1; i++) {
    const row0 = i * cols;
    const row1 = (i + 1) * cols;
    for (let j = 0; j < ringLen; j++) {
      const v00 = row0 + j;
      const v01 = row0 + j + 1;
      const v10 = row1 + j;
      const v11 = row1 + j + 1;
      indices.push(v00, v01, v11);
      indices.push(v00, v11, v10);
    }
  }

  if (closeCaps) {
    const aftSt = stations[0];
    let cy0 = 0;
    let cz0 = 0;
    for (const p of aftSt.ring) {
      cy0 += p.y;
      cz0 += p.z;
    }
    cy0 /= ringLen;
    cz0 /= ringLen;
    const aftCenterIdx = positions.length / 3;
    positions.push(aftSt.x, cy0, cz0);
    uvs.push(calcU(aftSt.x), calcV(cy0));
    const aftRingStart = positions.length / 3;
    for (let j = 0; j < ringLen; j++) {
      const p = aftSt.ring[j];
      positions.push(aftSt.x, p.y, p.z);
      uvs.push(calcU(aftSt.x), calcV(p.y));
    }
    for (let j = 0; j < ringLen; j++) {
      const jNext = (j + 1) % ringLen;
      indices.push(aftCenterIdx, aftRingStart + jNext, aftRingStart + j);
    }

    const fwdSt = stations[stations.length - 1];
    let cyM = 0;
    let czM = 0;
    for (const p of fwdSt.ring) {
      cyM += p.y;
      czM += p.z;
    }
    cyM /= ringLen;
    czM /= ringLen;
    const fwdCenterIdx = positions.length / 3;
    positions.push(fwdSt.x, cyM, czM);
    uvs.push(calcU(fwdSt.x), calcV(cyM));
    const fwdRingStart = positions.length / 3;
    for (let j = 0; j < ringLen; j++) {
      const p = fwdSt.ring[j];
      positions.push(fwdSt.x, p.y, p.z);
      uvs.push(calcU(fwdSt.x), calcV(p.y));
    }
    for (let j = 0; j < ringLen; j++) {
      const jNext = (j + 1) % ringLen;
      indices.push(fwdCenterIdx, fwdRingStart + j, fwdRingStart + jNext);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.normalizeNormals();
  return geom;
}

/**
 * Generates a symmetrical closed Bezier hull cross-section around centerline `zCenter`
 * spanning `[yBottom, yTop]` so we can cleanly separate Anti-Fouling, Boot-Top, and Freeboard zones.
 */
function buildSymmetricBezierBandSection(params: {
  zCenter: number;
  halfWidthBottom: number;
  halfWidthMid: number;
  halfWidthTop: number;
  yBottom: number;
  yTop: number;
  bilgeFullness: number;
  halfSideSamples: number;
  flatBottom?: boolean;
}): Vec2YZ[] {
  const {
    zCenter,
    halfWidthBottom,
    halfWidthMid,
    halfWidthTop,
    yBottom,
    yTop,
    bilgeFullness,
    halfSideSamples,
    flatBottom = false,
  } = params;

  const hwt = Math.max(0.012, halfWidthTop);
  const hwm = Math.max(0.012, halfWidthMid);
  const hwb = Math.max(0.012, halfWidthBottom);
  const yMid = (yBottom + yTop) * 0.5;

  const stbd: Vec2YZ[] = [];
  stbd.push({ y: yTop, z: zCenter });
  stbd.push({ y: yTop, z: zCenter + hwt * 0.88 });
  stbd.push({ y: yTop, z: zCenter + hwt });

  const sideSamples = Math.max(3, halfSideSamples);
  const p0: Vec2YZ = { y: yTop, z: zCenter + hwt };
  const p1: Vec2YZ = { y: yMid + (yTop - yMid) * 0.35, z: zCenter + hwm * (0.94 + bilgeFullness * 0.08) };
  const p2: Vec2YZ = { y: yBottom + (yMid - yBottom) * 0.35, z: zCenter + Math.max(hwb, hwm * bilgeFullness) };
  const p3: Vec2YZ = flatBottom
    ? { y: yBottom, z: zCenter + hwb }
    : { y: yBottom, z: zCenter };

  for (let k = 1; k <= sideSamples; k++) {
    const t = k / sideSamples;
    stbd.push(evalCubicBezierYZ(p0, p1, p2, p3, t));
  }
  if (flatBottom) {
    stbd.push({ y: yBottom, z: zCenter });
  }

  const ring: Vec2YZ[] = [...stbd];
  for (let i = stbd.length - 2; i >= 1; i--) {
    const pt = stbd[i];
    const dz = pt.z - zCenter;
    ring.push({ y: pt.y, z: zCenter - dz });
  }
  return ring;
}

function buildSymmetricBezierSection(params: {
  zCenter: number;
  halfWidth: number;
  yDeck: number;
  yWaterline: number;
  yKeel: number;
  bilgeFullness: number;
  flareFactor: number;
  halfSideSamples: number;
}): Vec2YZ[] {
  const { zCenter, halfWidth, yDeck, yWaterline, yKeel, bilgeFullness, flareFactor, halfSideSamples } =
    params;
  const hw = Math.max(0.015, halfWidth);
  const hwDeck = hw * flareFactor;

  const topStbd: Vec2YZ[] = [];
  const pDeckCenter: Vec2YZ = { y: yDeck, z: zCenter };
  const pWaterline: Vec2YZ = { y: yWaterline, z: zCenter + hw };
  const pKeel: Vec2YZ = { y: yKeel, z: zCenter };

  const upperSamples = Math.max(2, Math.floor(halfSideSamples * 0.45));
  const lowerSamples = Math.max(3, halfSideSamples - upperSamples);

  const u1: Vec2YZ = { y: yDeck, z: zCenter + hwDeck * 0.85 };
  const u2: Vec2YZ = { y: yWaterline + (yDeck - yWaterline) * 0.65, z: zCenter + hwDeck };
  for (let k = 0; k < upperSamples; k++) {
    const t = k / upperSamples;
    topStbd.push(evalCubicBezierYZ(pDeckCenter, u1, u2, pWaterline, t));
  }

  const b1: Vec2YZ = {
    y: yWaterline + (yKeel - yWaterline) * (0.35 + bilgeFullness * 0.45),
    z: zCenter + hw * (0.65 + bilgeFullness * 0.35),
  };
  const b2: Vec2YZ = {
    y: yKeel,
    z: zCenter + hw * bilgeFullness * 0.72,
  };
  for (let k = 0; k <= lowerSamples; k++) {
    const t = k / lowerSamples;
    topStbd.push(evalCubicBezierYZ(pWaterline, b1, b2, pKeel, t));
  }

  const ring: Vec2YZ[] = [...topStbd];
  for (let idx = topStbd.length - 2; idx >= 1; idx--) {
    const pt = topStbd[idx];
    const dz = pt.z - zCenter;
    ring.push({ y: pt.y, z: zCenter - dz });
  }
  return ring;
}

function buildSuperstructureRing(params: {
  zCenter: number;
  halfWidthBottom: number;
  halfWidthTop: number;
  yBottom: number;
  yTop: number;
  crownCamberM?: number;
}): Vec2YZ[] {
  const { zCenter, halfWidthBottom, halfWidthTop, yBottom, yTop, crownCamberM = 0.1 } = params;
  const hwb = Math.max(0.02, halfWidthBottom);
  const hwt = Math.max(0.02, halfWidthTop);
  const yMid = (yBottom + yTop) * 0.5;
  const hwm = (hwb + hwt) * 0.5;

  return [
    { y: yTop + crownCamberM, z: zCenter },
    { y: yTop, z: zCenter + hwt * 0.72 },
    { y: yTop - (yTop - yBottom) * 0.06, z: zCenter + hwt },
    { y: yMid, z: zCenter + hwm },
    { y: yBottom + (yTop - yBottom) * 0.05, z: zCenter + hwb },
    { y: yBottom, z: zCenter },
    { y: yBottom + (yTop - yBottom) * 0.05, z: zCenter - hwb },
    { y: yMid, z: zCenter - hwm },
    { y: yTop - (yTop - yBottom) * 0.06, z: zCenter - hwt },
    { y: yTop, z: zCenter - hwt * 0.72 },
  ];
}

function buildCircularDuctRing(zCenter: number, yCenter: number, radius: number, segments = 10): Vec2YZ[] {
  const ring: Vec2YZ[] = [];
  const r = Math.max(0.02, radius);
  for (let i = 0; i < segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    ring.push({
      y: yCenter + Math.cos(theta) * r,
      z: zCenter + Math.sin(theta) * r,
    });
  }
  return ring;
}

function computeTotalAboveWaterHeight(spec: ParametricHullSpec): number {
  if (spec.airDraftMeters && spec.airDraftMeters > 2.5) {
    return spec.airDraftMeters;
  }
  switch (spec.vesselClass) {
    case 'HSC_CATAMARAN':
      return Math.max(6.2, spec.loaMeters * 0.23);
    case 'RO_PAX':
    case 'RO_RO':
      return Math.max(11.0, spec.loaMeters * 0.24);
    case 'CONTAINER':
      return Math.max(18.0, spec.loaMeters * 0.21);
    case 'TANKER':
    case 'BULK_CARRIER':
    case 'LNG_CARRIER':
      return Math.max(15.0, spec.loaMeters * 0.19);
    default:
      return Math.max(8.5, spec.loaMeters * 0.22);
  }
}

/**
 * Shared Naval Architecture 3-Zone Sculpted Monohull:
 * - Anti-fouling oxide-red lower hull + bulbous bow + port/starboard bilge keels + stern skeg
 * - Dark boot-top waterline band straddling y = 0
 * - Flared upper topside hull with forecastle sheer + cruiser/transom stern + flush weather deck
 */
function buildThreeZoneMonohull(params: {
  L: number;
  B: number;
  D: number;
  H: number;
  mainDeckY: number;
  bilgeFullness: number;
  bowBulbRatio: number; // 0 = no bulb, 0.045 = prominent ocean bulbous bow
  forecastleSheerBoost: number;
  parallelMidStart: number;
  parallelMidEnd: number;
  sternBeamRatio: number;
}): {
  antifouling: THREE.BufferGeometry;
  boottop: THREE.BufferGeometry;
  topside: THREE.BufferGeometry;
  deck: THREE.BufferGeometry;
  halfWidthAt: (s: number) => number;
  deckYAt: (s: number) => number;
} {
  const {
    L,
    B,
    D,
    H,
    mainDeckY,
    bilgeFullness,
    bowBulbRatio,
    forecastleSheerBoost,
    parallelMidStart,
    parallelMidEnd,
    sternBeamRatio,
  } = params;

  const yBootLow = -D * 0.14;
  const yBootHigh = Math.min(mainDeckY * 0.28, Math.max(0.35, D * 0.18));
  const numStations = 26;

  const halfWidthAt = (s: number): number => {
    if (s < parallelMidStart) {
      const t = s / Math.max(0.01, parallelMidStart);
      return B * 0.5 * (sternBeamRatio + (1 - sternBeamRatio) * Math.sin(t * Math.PI * 0.5));
    }
    if (s <= parallelMidEnd) {
      return B * 0.5;
    }
    const t = Math.max(0, Math.min(1, (s - parallelMidEnd) / Math.max(0.01, 1 - parallelMidEnd)));
    return B * 0.5 * Math.max(0.012, Math.pow(Math.max(0, 1 - t), 1.42));
  };

  const draftAt = (s: number): number => {
    if (s < 0.12) {
      return D * (0.42 + 0.58 * (s / 0.12));
    }
    if (s <= 0.88) return D;
    const t = (s - 0.88) / 0.12;
    return D * Math.max(0.22, 1 - t * 0.78);
  };

  const deckYAt = (s: number): number => {
    const fwdSheer =
      s > 0.72 ? Math.pow((s - 0.72) / 0.28, 1.35) * forecastleSheerBoost : 0;
    const aftSheer = s < 0.12 ? Math.pow((0.12 - s) / 0.12, 1.2) * (forecastleSheerBoost * 0.25) : 0;
    return mainDeckY + fwdSheer + aftSheer;
  };

  const antiStations: LoftStation[] = [];
  const bootStations: LoftStation[] = [];
  const topStations: LoftStation[] = [];
  const deckStations: LoftStation[] = [];

  for (let i = 0; i < numStations; i++) {
    const s = i / (numStations - 1);
    const xBase = -L * 0.5 + s * L;
    // Slight raked bow overhang at top deck vs waterline
    const xWaterline = s > 0.9 ? xBase - L * 0.018 * ((s - 0.9) / 0.1) : xBase;
    const xTop = xBase;
    const hw = halfWidthAt(s);
    const keelY = -draftAt(s);
    const dY = deckYAt(s);
    const flare = s > 0.7 ? 1.0 + 0.14 * ((s - 0.7) / 0.3) : 1.015;
    // Clamp deck flare strictly to B/2 so calibrated Beam === exact IMO Beam
    const hwDeck = Math.min(B * 0.5, hw * flare);
    const hwBootLow = hw * (0.86 + bilgeFullness * 0.11);

    antiStations.push({
      x: xWaterline,
      ring: buildSymmetricBezierBandSection({
        zCenter: 0,
        halfWidthBottom: hw * bilgeFullness * 0.58,
        halfWidthMid: hw * (0.78 + bilgeFullness * 0.14),
        halfWidthTop: hwBootLow,
        yBottom: Math.min(yBootLow - 0.08, keelY),
        yTop: yBootLow,
        bilgeFullness,
        halfSideSamples: 5,
        flatBottom: s > 0.15 && s < 0.82,
      }),
    });

    bootStations.push({
      x: xWaterline,
      ring: buildSymmetricBezierBandSection({
        zCenter: 0,
        halfWidthBottom: hwBootLow,
        halfWidthMid: hw,
        halfWidthTop: Math.min(B * 0.5, hw * (1 + (flare - 1) * 0.25)),
        yBottom: yBootLow,
        yTop: yBootHigh,
        bilgeFullness: 0.9,
        halfSideSamples: 3,
        flatBottom: true,
      }),
    });

    topStations.push({
      x: xTop,
      ring: buildSymmetricBezierBandSection({
        zCenter: 0,
        halfWidthBottom: Math.min(B * 0.5, hw * (1 + (flare - 1) * 0.25)),
        halfWidthMid: Math.min(B * 0.5, (hw + hwDeck) * 0.5),
        halfWidthTop: hwDeck,
        yBottom: yBootHigh,
        yTop: dY,
        bilgeFullness: 0.92,
        halfSideSamples: 4,
        flatBottom: true,
      }),
    });

    deckStations.push({
      x: xTop,
      ring: buildSuperstructureRing({
        zCenter: 0,
        halfWidthBottom: Math.max(0.05, hwDeck * 0.95),
        halfWidthTop: Math.max(0.05, hwDeck * 0.93),
        yBottom: dY - Math.max(0.12, mainDeckY * 0.04),
        yTop: dY + 0.04,
        crownCamberM: Math.min(0.18, B * 0.008),
      }),
    });
  }

  const antiParts: THREE.BufferGeometry[] = [buildLoftedSurfaceGeometry(antiStations, L, -D, H, true)];

  // Sculpted Bulbous Bow (stays strictly within x <= +L * 0.498 & y >= -D * 0.92)
  if (bowBulbRatio > 0.005) {
    const bulbLen = L * bowBulbRatio;
    const bulbRadius = Math.min(B * 0.115, D * 0.31);
    const bulbY = -D * 0.54;
    const bulbStations: LoftStation[] = [];
    const bulbCount = 9;
    for (let i = 0; i < bulbCount; i++) {
      const t = i / (bulbCount - 1);
      const x = L * 0.445 - bulbLen * 0.25 + t * (bulbLen * 1.15);
      const env = Math.sin(Math.pow(t, 0.72) * Math.PI);
      const r = Math.max(0.05, bulbRadius * (0.18 + 0.82 * env));
      bulbStations.push({
        x: Math.min(L * 0.498, x),
        ring: buildCircularDuctRing(0, bulbY, r, 10),
      });
    }
    antiParts.push(buildLoftedSurfaceGeometry(bulbStations, L, -D, H, true));
  }

  // Port & Starboard Bilge Keels welded flush into midship bilge turn
  const bkLen = L * 0.34;
  const bkDepth = Math.max(0.28, Math.min(B * 0.036, D * 0.14));
  const bkThick = Math.max(0.09, bkDepth * 0.28);
  const bkY = -D * 0.66;
  const bkZ = B * 0.375;
  for (const sign of [-1, 1] as const) {
    antiParts.push(makeBox(bkLen, bkDepth, bkThick, -L * 0.02, bkY, sign * bkZ, 0, 0, sign * 0.68));
  }

  // Stern Propeller Skeg & Rudder Blade
  antiParts.push(makeBox(L * 0.065, D * 0.55, Math.max(0.22, B * 0.025), -L * 0.44, -D * 0.62, 0));

  return {
    antifouling: safeMerge(antiParts),
    boottop: buildLoftedSurfaceGeometry(bootStations, L, -D, H, true),
    topside: buildLoftedSurfaceGeometry(topStations, L, -D, H, true),
    deck: buildLoftedSurfaceGeometry(deckStations, L, -D, H, true),
    halfWidthAt,
    deckYAt,
  };
}

/**
 * Shared Naval Detail Helpers: Radar Mast + Twin Radomes, SOLAS Lifeboats, Funnel, Perimeter Railings
 */
function buildRadarMastAndRadomes(params: {
  xCenter: number;
  yBase: number;
  mastHeight: number;
  beamRef: number;
}): { hardware: THREE.BufferGeometry[]; radomes: THREE.BufferGeometry[] } {
  const { xCenter, yBase, mastHeight, beamRef } = params;
  const h = Math.max(2.2, mastHeight);
  const rBase = Math.max(0.18, beamRef * 0.016);
  const hardware: THREE.BufferGeometry[] = [];
  const radomes: THREE.BufferGeometry[] = [];

  // Tapered main radar mast column + aft raked strut
  hardware.push(makeCylinder(rBase * 0.45, rBase, h, xCenter, yBase + h * 0.5, 0, 10, -0.08));
  hardware.push(
    makeCylinder(
      rBase * 0.28,
      rBase * 0.42,
      h * 0.78,
      xCenter - h * 0.18,
      yBase + h * 0.36,
      0,
      8,
      0.34
    )
  );
  // Lower & upper radar scanner cross-trees + X-band / S-band rotating scanner bars
  const yardW1 = Math.max(1.8, beamRef * 0.22);
  const yardW2 = Math.max(1.2, beamRef * 0.14);
  hardware.push(makeBox(rBase * 0.9, rBase * 0.7, yardW1, xCenter, yBase + h * 0.52, 0));
  hardware.push(makeBox(rBase * 0.7, rBase * 0.55, yardW2, xCenter, yBase + h * 0.82, 0));
  hardware.push(makeBox(rBase * 0.55, rBase * 0.4, yardW1 * 0.52, xCenter + rBase, yBase + h * 0.59, 0));
  hardware.push(makeBox(rBase * 0.45, rBase * 0.35, yardW2 * 0.65, xCenter + rBase, yBase + h * 0.88, 0));

  // Twin VSAT / FleetBroadband Spherical Radomes on mast deck pedestals
  const domeR = Math.max(0.45, Math.min(1.5, beamRef * 0.042));
  const domeZ = Math.min(beamRef * 0.22, Math.max(domeR * 2.1, beamRef * 0.12));
  for (const sign of [-1, 1] as const) {
    hardware.push(makeCylinder(domeR * 0.38, domeR * 0.48, domeR * 0.9, xCenter - domeR * 1.1, yBase + domeR * 0.45, sign * domeZ, 8));
    radomes.push(makeSphere(domeR, xCenter - domeR * 1.1, yBase + domeR * 1.35, sign * domeZ, 12, 10));
  }

  return { hardware, radomes };
}

function buildSolasLifeboat(cx: number, cy: number, cz: number, lengthM: number): THREE.BufferGeometry {
  const len = Math.max(3.6, lengthM);
  const radius = len * 0.18;
  return makeSphere(radius, cx, cy, cz, 12, 8, 2.75, 0.85, 1.0);
}

function buildPerimeterRailings(params: {
  xStart: number;
  xEnd: number;
  yDeck: number;
  halfWidthAtX: (x: number) => number;
  railHeight: number;
  segments?: number;
}): THREE.BufferGeometry[] {
  const { xStart, xEnd, yDeck, halfWidthAtX, railHeight, segments = 10 } = params;
  const parts: THREE.BufferGeometry[] = [];
  const barThick = Math.max(0.06, railHeight * 0.11);
  const dx = (xEnd - xStart) / segments;
  for (let i = 0; i < segments; i++) {
    const x0 = xStart + i * dx;
    const x1 = x0 + dx;
    const xm = (x0 + x1) * 0.5;
    const z0 = halfWidthAtX(x0) * 0.94;
    const z1 = halfWidthAtX(x1) * 0.94;
    const zm = (z0 + z1) * 0.5;
    const segLen = Math.hypot(dx, z1 - z0);
    const yaw = Math.atan2(z1 - z0, dx);
    for (const sign of [-1, 1] as const) {
      // Top handrail + mid rail
      parts.push(makeBox(segLen, barThick, barThick, xm, yDeck + railHeight, sign * zm, 0, -sign * yaw));
      // Vertical stanchion post
      parts.push(makeBox(barThick, railHeight, barThick, x0, yDeck + railHeight * 0.5, sign * z0));
    }
  }
  return parts;
}

/**
 * 1. CONTAINER SHIP (ULCV / Feedermax):
 *    Flared bulbous bow, bilge keels, 3-zone hull, forecastle breakwater, multi-tier TEU container bays
 *    in 3 marine container colors, tall aft accommodation tower with cantilevered bridge wings,
 *    funnel, radar mast + radomes, SOLAS orange lifeboats, railings.
 */
function buildContainerShipParts(spec: ParametricHullSpec, detail: 'LOD0' | 'LOD2'): NavalSubmeshEntry[] {
  const L = spec.loaMeters;
  const B = spec.beamMeters;
  const D = spec.draftMeters;
  const H = computeTotalAboveWaterHeight(spec);

  const mainDeckY = Math.max(3.6, Math.min(H * 0.36, D * 0.85 + 2.4));

  if (detail === 'LOD2') {
    return buildSimpleMonohullLod2(L, B, D, H, mainDeckY, 0.8);
  }

  const hull = buildThreeZoneMonohull({
    L,
    B,
    D,
    H,
    mainDeckY,
    bilgeFullness: 0.8,
    bowBulbRatio: 0.044,
    forecastleSheerBoost: Math.max(1.8, mainDeckY * 0.32),
    parallelMidStart: 0.16,
    parallelMidEnd: 0.72,
    sternBeamRatio: 0.74,
  });

  const superParts: THREE.BufferGeometry[] = [];
  const glassParts: THREE.BufferGeometry[] = [];
  const funnelParts: THREE.BufferGeometry[] = [];
  const deckParts: THREE.BufferGeometry[] = [hull.deck];
  const containerA: THREE.BufferGeometry[] = [];
  const containerB: THREE.BufferGeometry[] = [];
  const containerC: THREE.BufferGeometry[] = [];
  const lifeboatParts: THREE.BufferGeometry[] = [];
  const hardwareParts: THREE.BufferGeometry[] = [];
  const radomeParts: THREE.BufferGeometry[] = [];

  // Forecastle Breakwater Wave Shield & Bow Mast
  const bowY = hull.deckYAt(0.92);
  hardwareParts.push(makeBox(L * 0.015, mainDeckY * 0.28, B * 0.32, L * 0.405, bowY + mainDeckY * 0.12, 0, -0.35));
  hardwareParts.push(makeCylinder(0.12, 0.22, mainDeckY * 0.75, L * 0.455, bowY + mainDeckY * 0.36, 0, 8));

  // Accommodation Tower at 3/4 Aft (`xAccom = -L * 0.24`)
  const xAccom = -L * 0.24;
  const accomLen = L * 0.115;
  const accomWidth = B * 0.82;
  const bridgeTopY = H * 0.8;
  const accomHeight = Math.max(6.0, bridgeTopY - mainDeckY);
  const tiers = 5;
  const tierH = accomHeight / tiers;

  for (let t = 0; t < tiers; t++) {
    const shrink = 1 - t * 0.055;
    const ty = mainDeckY + t * tierH + tierH * 0.5;
    const tLen = accomLen * shrink;
    const tW = accomWidth * (t === tiers - 1 ? 0.9 : 1 - t * 0.03);
    superParts.push(makeBox(tLen, tierH * 0.94, tW, xAccom, ty, 0));
    // Porthole / cabin window strips on forward & aft faces
    if (t < tiers - 1) {
      glassParts.push(makeBox(tLen * 1.015, tierH * 0.28, tW * 0.84, xAccom, ty + tierH * 0.08, 0));
    }
  }

  // Wide Cantilevered Navigation Bridge Wings (span up to +-0.49*B)
  const bridgeY = mainDeckY + accomHeight - tierH * 0.38;
  const bridgeWingW = B * 0.98;
  const bridgeLen = accomLen * 0.52;
  superParts.push(makeBox(bridgeLen, tierH * 0.85, bridgeWingW, xAccom + accomLen * 0.14, bridgeY, 0));
  // Bridge wing support struts
  for (const sign of [-1, 1] as const) {
    superParts.push(
      makeBox(bridgeLen * 0.35, tierH * 0.7, B * 0.14, xAccom + accomLen * 0.14, bridgeY - tierH * 0.62, sign * B * 0.42, 0, 0, sign * 0.35)
    );
  }
  // Dark Wrap-Around Panoramic Bridge Windows
  glassParts.push(
    makeBox(bridgeLen * 1.04, tierH * 0.44, bridgeWingW * 0.96, xAccom + accomLen * 0.15, bridgeY + tierH * 0.06, 0)
  );

  // Sculpted Exhaust Funnel aft of Accommodation Tower
  const xFunnel = xAccom - accomLen * 0.62;
  const funnelH = Math.max(4.0, (H - mainDeckY) * 0.52);
  funnelParts.push(
    buildLoftedSurfaceGeometry(
      [
        {
          x: xFunnel - L * 0.032,
          ring: buildSuperstructureRing({
            zCenter: 0,
            halfWidthBottom: B * 0.14,
            halfWidthTop: B * 0.1,
            yBottom: mainDeckY + tierH * 1.6,
            yTop: mainDeckY + tierH * 1.6 + funnelH,
            crownCamberM: 0.06,
          }),
        },
        {
          x: xFunnel + L * 0.025,
          ring: buildSuperstructureRing({
            zCenter: 0,
            halfWidthBottom: B * 0.15,
            halfWidthTop: B * 0.11,
            yBottom: mainDeckY + tierH * 1.6,
            yTop: mainDeckY + tierH * 1.6 + funnelH * 0.96,
            crownCamberM: 0.06,
          }),
        },
      ],
      L,
      -D,
      H,
      true
    )
  );
  // Dark Funnel Top Cowl & Twin Exhaust Pipes
  const funnelTopY = mainDeckY + tierH * 1.6 + funnelH;
  hardwareParts.push(makeBox(L * 0.048, funnelH * 0.14, B * 0.21, xFunnel - L * 0.004, funnelTopY + funnelH * 0.06, 0));
  for (const sign of [-1, 1] as const) {
    hardwareParts.push(makeCylinder(B * 0.022, B * 0.025, funnelH * 0.22, xFunnel - L * 0.008, funnelTopY + funnelH * 0.18, sign * B * 0.045, 8));
  }

  // Radar Mast & Twin Radomes atop Bridge Roof
  const mast = buildRadarMastAndRadomes({
    xCenter: xAccom + accomLen * 0.12,
    yBase: bridgeTopY,
    mastHeight: Math.max(3.5, H - bridgeTopY),
    beamRef: B,
  });
  hardwareParts.push(...mast.hardware);
  radomeParts.push(...mast.radomes);

  // Port & Starboard SOLAS Rescue-Orange Enclosed Lifeboats + Davits
  const boatLen = Math.max(5.5, Math.min(11.5, L * 0.042));
  const boatY = mainDeckY + tierH * 1.45;
  for (const sign of [-1, 1] as const) {
    lifeboatParts.push(buildSolasLifeboat(xAccom - accomLen * 0.1, boatY, sign * (accomWidth * 0.52), boatLen));
    hardwareParts.push(makeBox(boatLen * 0.9, tierH * 0.35, 0.45, xAccom - accomLen * 0.1, boatY - tierH * 0.25, sign * (accomWidth * 0.51)));
  }

  // Multi-Tier Stacked TEU Container Bays (Forward & Aft of Accommodation Tower)
  const baySpecs = [
    // Forward bays (from bow back toward accommodation)
    { xStart: -0.14, xEnd: -0.05, tiers: 5 },
    { xStart: -0.035, xEnd: 0.055, tiers: 6 },
    { xStart: 0.07, xEnd: 0.16, tiers: 5 },
    { xStart: 0.175, xEnd: 0.265, tiers: 4 },
    { xStart: 0.28, xEnd: 0.36, tiers: 3 },
    // Aft bay behind funnel
    { xStart: -0.44, xEnd: -0.35, tiers: 4 },
  ];

  const containerH = Math.max(1.3, Math.min(2.6, (bridgeTopY - mainDeckY) * 0.125));
  const colsPerBay = 5;

  baySpecs.forEach((bay, bayIdx) => {
    const bayLen = (bay.xEnd - bay.xStart) * L;
    const bayCx = ((bay.xStart + bay.xEnd) * 0.5) * L;
    const sMid = (bay.xStart + bay.xEnd) * 0.5 + 0.5;
    const bayMaxHalfW = hull.halfWidthAt(sMid) * 0.87;
    const deckBase = hull.deckYAt(sMid);

    // Raised Hatch Coaming underneath containers
    deckParts.push(makeBox(bayLen * 0.96, containerH * 0.48, bayMaxHalfW * 1.94, bayCx, deckBase + containerH * 0.24, 0));

    // Lashing bridge gantry between bays
    hardwareParts.push(makeBox(Math.max(0.35, bayLen * 0.06), containerH * 1.4, bayMaxHalfW * 1.88, bay.xStart * L - bayLen * 0.05, deckBase + containerH * 0.7, 0));

    const colW = (bayMaxHalfW * 1.9) / colsPerBay;
    for (let col = 0; col < colsPerBay; col++) {
      const cz = -bayMaxHalfW * 0.95 + (col + 0.5) * colW;
      // Realistic stepped container stack profile (outer rows slightly lower near bow)
      const edgePenalty = (col === 0 || col === colsPerBay - 1) && bayIdx >= 3 ? 1 : 0;
      const stackTiers = Math.max(1, bay.tiers - edgePenalty - ((bayIdx + col) % 2 === 0 ? 0 : 1));
      for (let tier = 0; tier < stackTiers; tier++) {
        const cy = deckBase + containerH * 0.48 + (tier + 0.5) * containerH;
        const box = makeBox(bayLen * 0.9, containerH * 0.92, colW * 0.9, bayCx, cy, cz);
        const paletteIdx = (bayIdx * 3 + col * 2 + tier) % 3;
        if (paletteIdx === 0) containerA.push(box);
        else if (paletteIdx === 1) containerB.push(box);
        else containerC.push(box);
      }
    }
  });

  // Perimeter Deck Railings
  hardwareParts.push(
    ...buildPerimeterRailings({
      xStart: -L * 0.46,
      xEnd: L * 0.42,
      yDeck: mainDeckY + 0.05,
      halfWidthAtX: (x) => hull.halfWidthAt(Math.max(0, Math.min(1, x / L + 0.5))),
      railHeight: Math.max(0.85, B * 0.03),
      segments: 12,
    })
  );

  return [
    { part: 'HULL_ANTIFOULING', name: 'Container_AntiFoulingBulbousHull', geometry: hull.antifouling },
    { part: 'HULL_BOOTTOP', name: 'Container_BootTopWaterline', geometry: hull.boottop },
    { part: 'HULL', name: 'Container_FlaredTopsides', geometry: hull.topside },
    { part: 'DECK', name: 'Container_DeckAndCoamings', geometry: safeMerge(deckParts) },
    { part: 'CONTAINERS_A', name: 'Container_TeuStacks_Navy', geometry: safeMerge(containerA) },
    { part: 'CONTAINERS_B', name: 'Container_TeuStacks_Oxide', geometry: safeMerge(containerB) },
    { part: 'CONTAINERS_C', name: 'Container_TeuStacks_Teal', geometry: safeMerge(containerC) },
    { part: 'SUPERSTRUCTURE', name: 'Container_AccomAndBridgeWings', geometry: safeMerge(superParts) },
    { part: 'BRIDGE_GLASS', name: 'Container_BridgeWindows', geometry: safeMerge(glassParts) },
    { part: 'FUNNEL', name: 'Container_ExhaustFunnel', geometry: safeMerge(funnelParts) },
    { part: 'LIFEBOATS', name: 'Container_SolasLifeboats', geometry: safeMerge(lifeboatParts) },
    { part: 'RADOME', name: 'Container_VsatRadomes', geometry: safeMerge(radomeParts) },
    { part: 'HARDWARE', name: 'Container_MastsAndRailings', geometry: safeMerge(hardwareParts) },
  ];
}

/**
 * 2. RO-PAX / RO-RO FERRY:
 *    Bulbous-bow hull, long enclosed vehicle garage, conditional stern Ro-Ro ramp,
 *    multi-tier passenger deckhouse with wrap-around panoramic saloon windows, forward bridge wings,
 *    raked funnel, twin radomes, 4 SOLAS orange lifeboats, sun-deck railings.
 */
function buildRoPaxHullParts(spec: ParametricHullSpec, detail: 'LOD0' | 'LOD2'): NavalSubmeshEntry[] {
  const L = spec.loaMeters;
  const B = spec.beamMeters;
  const D = spec.draftMeters;
  const H = computeTotalAboveWaterHeight(spec);
  const { silhouette } = spec;
  const includeRamp = spec.hasVehicleRamp ?? (spec.vesselClass === 'RO_PAX' || spec.vesselClass === 'RO_RO');

  const mainDeckY = Math.max(3.2, H * 0.4);

  if (detail === 'LOD2') {
    return buildSimpleMonohullLod2(L, B, D, H, mainDeckY, 0.72);
  }

  const hull = buildThreeZoneMonohull({
    L,
    B,
    D,
    H,
    mainDeckY,
    bilgeFullness: 0.72,
    bowBulbRatio: 0.04,
    forecastleSheerBoost: Math.max(1.4, mainDeckY * 0.22),
    parallelMidStart: 0.14,
    parallelMidEnd: 0.7,
    sternBeamRatio: 0.86,
  });

  const superParts: THREE.BufferGeometry[] = [];
  const glassParts: THREE.BufferGeometry[] = [];
  const funnelParts: THREE.BufferGeometry[] = [];
  const deckParts: THREE.BufferGeometry[] = [hull.deck];
  const lifeboatParts: THREE.BufferGeometry[] = [];
  const hardwareParts: THREE.BufferGeometry[] = [];
  const radomeParts: THREE.BufferGeometry[] = [];

  // Long Stepped Passenger Deckhouse (2 main passenger decks + upper sun deck)
  const deck1H = (H - mainDeckY) * 0.28;
  const deck2H = (H - mainDeckY) * 0.25;
  const bridgeH = (H - mainDeckY) * 0.2;

  const d1Y = mainDeckY + deck1H * 0.5;
  const d2Y = mainDeckY + deck1H + deck2H * 0.5;
  const bridgeY = mainDeckY + deck1H + deck2H + bridgeH * 0.5;
  const bridgeTopY = mainDeckY + deck1H + deck2H + bridgeH;

  // Deck 1 (full-length enclosed passenger saloon + promenade recesses)
  superParts.push(makeBox(L * 0.74, deck1H, B * 0.9, -L * 0.03, d1Y, 0));
  // Panoramic Deck 1 Saloon Window Band
  glassParts.push(makeBox(L * 0.72, deck1H * 0.36, B * 0.912, -L * 0.025, d1Y + deck1H * 0.08, 0));

  // Deck 2 (stepped aft open sun deck, raked forward saloon front)
  superParts.push(
    buildLoftedSurfaceGeometry(
      [
        {
          x: -L * 0.34,
          ring: buildSuperstructureRing({
            zCenter: 0,
            halfWidthBottom: B * 0.42,
            halfWidthTop: B * 0.4,
            yBottom: mainDeckY + deck1H,
            yTop: mainDeckY + deck1H + deck2H,
            crownCamberM: 0.08,
          }),
        },
        {
          x: L * 0.24,
          ring: buildSuperstructureRing({
            zCenter: 0,
            halfWidthBottom: B * 0.43,
            halfWidthTop: B * 0.4,
            yBottom: mainDeckY + deck1H,
            yTop: mainDeckY + deck1H + deck2H,
            crownCamberM: 0.08,
          }),
        },
        {
          x: L * 0.31,
          ring: buildSuperstructureRing({
            zCenter: 0,
            halfWidthBottom: B * 0.38,
            halfWidthTop: B * 0.3,
            yBottom: mainDeckY + deck1H,
            yTop: mainDeckY + deck1H + deck2H * 0.88,
            crownCamberM: 0.06,
          }),
        },
      ],
      L,
      -D,
      H,
      true
    )
  );
  // Panoramic Deck 2 Saloon Windows
  glassParts.push(makeBox(L * 0.56, deck2H * 0.36, B * 0.86, -L * 0.05, d2Y + deck2H * 0.06, 0));
  // Sun Deck Flooring aft
  deckParts.push(makeBox(L * 0.14, 0.18, B * 0.84, -L * 0.41, mainDeckY + deck1H + 0.05, 0));

  // Forward Navigation Bridge & Wide Bridge Wings (`±0.49*B`)
  const bridgeS = Math.max(0.66, Math.min(0.8, silhouette.bridgePositionRatio));
  const xBridge = -L * 0.5 + bridgeS * L;
  const bridgeLen = L * 0.11;
  superParts.push(makeBox(bridgeLen, bridgeH, B * 0.98, xBridge, bridgeY, 0));
  glassParts.push(makeBox(bridgeLen * 1.03, bridgeH * 0.46, B * 0.99, xBridge + bridgeLen * 0.04, bridgeY + bridgeH * 0.08, 0));
  // Bridge wing support brackets
  for (const sign of [-1, 1] as const) {
    superParts.push(makeBox(bridgeLen * 0.45, bridgeH * 0.65, B * 0.1, xBridge, bridgeY - bridgeH * 0.65, sign * B * 0.44, 0, 0, sign * 0.3));
  }

  // Iconic Swept Marine Funnel Casing aft of Midships
  const xFunnel = -L * 0.14;
  const funnelBaseY = mainDeckY + deck1H + deck2H - 0.1;
  const funnelTopY = H * 0.97;
  funnelParts.push(
    buildLoftedSurfaceGeometry(
      [
        {
          x: xFunnel - L * 0.065,
          ring: buildSuperstructureRing({
            zCenter: 0,
            halfWidthBottom: B * 0.15,
            halfWidthTop: B * 0.1,
            yBottom: funnelBaseY,
            yTop: funnelTopY,
            crownCamberM: 0.08,
          }),
        },
        {
          x: xFunnel + L * 0.045,
          ring: buildSuperstructureRing({
            zCenter: 0,
            halfWidthBottom: B * 0.17,
            halfWidthTop: B * 0.11,
            yBottom: funnelBaseY,
            yTop: funnelTopY * 0.95,
            crownCamberM: 0.08,
          }),
        },
      ],
      L,
      -D,
      H,
      true
    )
  );
  // Funnel exhaust cap & twin stacks
  hardwareParts.push(makeBox(L * 0.095, (funnelTopY - funnelBaseY) * 0.15, B * 0.21, xFunnel - L * 0.01, funnelTopY + 0.15, 0));
  for (const sign of [-1, 1] as const) {
    hardwareParts.push(makeCylinder(B * 0.024, B * 0.028, (funnelTopY - funnelBaseY) * 0.25, xFunnel - L * 0.02, funnelTopY + (funnelTopY - funnelBaseY) * 0.18, sign * B * 0.048, 8));
  }

  // Radar Mast & Twin Radomes atop Navigation Bridge
  const mast = buildRadarMastAndRadomes({
    xCenter: xBridge - bridgeLen * 0.1,
    yBase: bridgeTopY,
    mastHeight: Math.max(3.2, H - bridgeTopY),
    beamRef: B,
  });
  hardwareParts.push(...mast.hardware);
  radomeParts.push(...mast.radomes);

  // 4 SOLAS Rescue-Orange Enclosed Lifeboats (2 Port, 2 Starboard)
  const boatLen = Math.max(5.5, Math.min(10.5, L * 0.065));
  const boatY = mainDeckY + deck1H * 0.72;
  for (const sign of [-1, 1] as const) {
    for (const xOff of [-L * 0.18, L * 0.05]) {
      lifeboatParts.push(buildSolasLifeboat(xOff, boatY, sign * (B * 0.455), boatLen));
      hardwareParts.push(makeBox(boatLen * 0.85, 0.35, 0.45, xOff, boatY - 0.6, sign * (B * 0.44)));
    }
  }

  // Conditional Stern Hinged Ro-Ro Vehicle Ramp (strictly when includeRamp === true!)
  if (includeRamp) {
    hardwareParts.push(makeBox(L * 0.022, mainDeckY * 0.78, B * 0.54, -L * 0.488, mainDeckY * 0.56, 0, 0.12));
    for (const sign of [-1, 1] as const) {
      hardwareParts.push(makeCylinder(0.18, 0.22, mainDeckY * 0.85, -L * 0.485, mainDeckY * 0.58, sign * B * 0.28, 8));
    }
  }

  // Perimeter Sun-Deck & Promenade Railings (strictly hugging superstructure footprint)
  hardwareParts.push(
    ...buildPerimeterRailings({
      xStart: -L * 0.44,
      xEnd: L * 0.23,
      yDeck: mainDeckY + deck1H + 0.05,
      halfWidthAtX: (x) => Math.min(B * 0.43, hull.halfWidthAt(Math.max(0, Math.min(1, x / L + 0.5)))),
      railHeight: Math.max(0.85, B * 0.04),
      segments: 9,
    })
  );

  return [
    { part: 'HULL_ANTIFOULING', name: 'RoPax_AntiFoulingBulbousHull', geometry: hull.antifouling },
    { part: 'HULL_BOOTTOP', name: 'RoPax_BootTopWaterline', geometry: hull.boottop },
    { part: 'HULL', name: 'RoPax_EnclosedGarageHull', geometry: hull.topside },
    { part: 'DECK', name: 'RoPax_WeatherAndSunDecks', geometry: safeMerge(deckParts) },
    { part: 'SUPERSTRUCTURE', name: 'RoPax_MultiTierSuperstructure', geometry: safeMerge(superParts) },
    { part: 'BRIDGE_GLASS', name: 'RoPax_PanoramicSaloonAndBridge', geometry: safeMerge(glassParts) },
    { part: 'FUNNEL', name: 'RoPax_SweptFunnel', geometry: safeMerge(funnelParts) },
    { part: 'LIFEBOATS', name: 'RoPax_SolasLifeboats', geometry: safeMerge(lifeboatParts) },
    { part: 'RADOME', name: 'RoPax_VsatRadomes', geometry: safeMerge(radomeParts) },
    { part: 'HARDWARE', name: 'RoPax_MastRailingsAndRamp', geometry: safeMerge(hardwareParts) },
  ];
}

/**
 * 3. HIGH-SPEED CATAMARAN (HSC):
 *    Twin slender wave-piercing demi-hulls (3-zone marine paint), elevated arched wet-deck tunnel,
 *    aft waterjet thruster nozzles, aerodynamic forward-raked passenger cabin with panoramic glazing,
 *    swept radar arch + radomes, liferaft racks, handrails.
 */
function buildHscCatamaranParts(spec: ParametricHullSpec, detail: 'LOD0' | 'LOD2'): NavalSubmeshEntry[] {
  const L = spec.loaMeters;
  const B = spec.beamMeters;
  const D = spec.draftMeters;
  const H = computeTotalAboveWaterHeight(spec);
  const { silhouette } = spec;

  const hullDeckY = Math.max(1.8, H * 0.34);
  const wetDeckClearanceY = Math.max(0.75, hullDeckY * 0.42);
  const demihullHalfBeam = B * 0.145;
  const demihullCenterZ = B * 0.5 - demihullHalfBeam;

  const numHullStations = detail === 'LOD0' ? 22 : 9;
  const halfSideSamples = detail === 'LOD0' ? 6 : 4;

  if (detail === 'LOD2') {
    const buildSimpleDemi = (sign: -1 | 1): THREE.BufferGeometry => {
      const zBase = sign * demihullCenterZ;
      const stations: LoftStation[] = [];
      for (let i = 0; i < numHullStations; i++) {
        const s = i / (numHullStations - 1);
        const wEnv = s < 0.65 ? 1.0 : Math.max(0.06, Math.pow(Math.max(0, 1 - (s - 0.65) / 0.35), 1.35));
        const dEnv = s < 0.78 ? 1.0 : Math.max(0.14, 1 - Math.pow(Math.max(0, (s - 0.78) / 0.22), 1.5));
        stations.push({
          x: -L * 0.5 + s * L,
          ring: buildSymmetricBezierSection({
            zCenter: zBase,
            halfWidth: demihullHalfBeam * wEnv,
            yDeck: hullDeckY,
            yWaterline: 0,
            yKeel: -D * dEnv,
            bilgeFullness: 0.4,
            flareFactor: 1.04,
            halfSideSamples,
          }),
        });
      }
      return buildLoftedSurfaceGeometry(stations, L, -D, H, true);
    };
    const bridgeDeck = makeBox(L * 0.86, hullDeckY - wetDeckClearanceY, B * 0.9, -L * 0.03, (hullDeckY + wetDeckClearanceY) * 0.5, 0);
    const cabin = makeBox(L * 0.68, H * 0.48, B * 0.84, -L * 0.02, hullDeckY + H * 0.24, 0);
    return [
      { part: 'HULL', name: 'HSC_LOD2_Hull', geometry: safeMerge([buildSimpleDemi(-1), buildSimpleDemi(1), bridgeDeck]) },
      { part: 'SUPERSTRUCTURE', name: 'HSC_LOD2_Cabin', geometry: cabin },
    ];
  }

  const yBootLow = -D * 0.14;
  const yBootHigh = Math.min(hullDeckY * 0.3, Math.max(0.28, D * 0.18));
  const antiParts: THREE.BufferGeometry[] = [];
  const bootParts: THREE.BufferGeometry[] = [];
  const topParts: THREE.BufferGeometry[] = [];

  for (const sign of [-1, 1] as const) {
    const zBase = sign * demihullCenterZ;
    const antiSt: LoftStation[] = [];
    const bootSt: LoftStation[] = [];
    const topSt: LoftStation[] = [];

    for (let i = 0; i < numHullStations; i++) {
      const s = i / (numHullStations - 1);
      const x = -L * 0.5 + s * L;
      const wEnv =
        s < 0.14
          ? 0.88 + (s / 0.14) * 0.12
          : s < 0.64
            ? 1.0
            : Math.max(0.05, Math.pow(Math.max(0, 1 - (s - 0.64) / 0.36), 1.38));
      const dEnv = s < 0.78 ? 1.0 : Math.max(0.12, 1 - Math.pow(Math.max(0, (s - 0.78) / 0.22), 1.55));
      const sheer = s > 0.72 ? Math.pow((s - 0.72) / 0.28, 1.35) * hullDeckY * 0.2 : 0;
      const hw = demihullHalfBeam * wEnv;

      antiSt.push({
        x,
        ring: buildSymmetricBezierBandSection({
          zCenter: zBase,
          halfWidthBottom: hw * 0.22,
          halfWidthMid: hw * 0.72,
          halfWidthTop: hw * 0.94,
          yBottom: Math.min(yBootLow - 0.08, -D * dEnv),
          yTop: yBootLow,
          bilgeFullness: 0.38,
          halfSideSamples: 5,
          flatBottom: false,
        }),
      });
      bootSt.push({
        x,
        ring: buildSymmetricBezierBandSection({
          zCenter: zBase,
          halfWidthBottom: hw * 0.94,
          halfWidthMid: hw,
          halfWidthTop: hw * 1.02,
          yBottom: yBootLow,
          yTop: yBootHigh,
          bilgeFullness: 0.9,
          halfSideSamples: 3,
          flatBottom: true,
        }),
      });
      topSt.push({
        x,
        ring: buildSymmetricBezierBandSection({
          zCenter: zBase,
          halfWidthBottom: hw * 1.02,
          halfWidthMid: hw * 1.04,
          halfWidthTop: Math.min(demihullHalfBeam, hw * 1.05),
          yBottom: yBootHigh,
          yTop: hullDeckY + sheer,
          bilgeFullness: 0.9,
          halfSideSamples: 3,
          flatBottom: true,
        }),
      });
    }

    antiParts.push(buildLoftedSurfaceGeometry(antiSt, L, -D, H, true));
    bootParts.push(buildLoftedSurfaceGeometry(bootSt, L, -D, H, true));
    topParts.push(buildLoftedSurfaceGeometry(topSt, L, -D, H, true));
  }

  // Elevated Cross-Deck Wet-Deck Structure + Wave-Piercing Center Bow
  const bridgeDeckStations: LoftStation[] = [
    {
      x: -L * 0.48,
      ring: buildSuperstructureRing({
        zCenter: 0,
        halfWidthBottom: B * 0.45,
        halfWidthTop: B * 0.47,
        yBottom: wetDeckClearanceY,
        yTop: hullDeckY,
        crownCamberM: 0.08,
      }),
    },
    {
      x: L * 0.26,
      ring: buildSuperstructureRing({
        zCenter: 0,
        halfWidthBottom: B * 0.44,
        halfWidthTop: B * 0.46,
        yBottom: wetDeckClearanceY,
        yTop: hullDeckY + hullDeckY * 0.06,
        crownCamberM: 0.1,
      }),
    },
    {
      x: L * 0.42,
      ring: buildSuperstructureRing({
        zCenter: 0,
        halfWidthBottom: B * 0.14,
        halfWidthTop: B * 0.2,
        yBottom: wetDeckClearanceY * 1.2,
        yTop: hullDeckY + hullDeckY * 0.14,
        crownCamberM: 0.06,
      }),
    },
  ];
  topParts.push(buildLoftedSurfaceGeometry(bridgeDeckStations, L, -D, H, true));

  const deckParts: THREE.BufferGeometry[] = [
    makeBox(L * 0.84, 0.12, B * 0.88, -L * 0.05, hullDeckY + 0.04, 0),
  ];

  // Aerodynamic 2-Tier Passenger Cabin + Forward Sloped Wheelhouse
  const cabinH = (H - hullDeckY) * 0.45;
  const bridgeH = (H - hullDeckY) * 0.27;
  const superParts: THREE.BufferGeometry[] = [];
  const glassParts: THREE.BufferGeometry[] = [];
  const hardwareParts: THREE.BufferGeometry[] = [];
  const radomeParts: THREE.BufferGeometry[] = [];
  const lifeboatParts: THREE.BufferGeometry[] = [];

  const superStations: LoftStation[] = [];
  const superCount = 14;
  for (let i = 0; i < superCount; i++) {
    const s = i / (superCount - 1);
    const x = -L * 0.4 + s * (L * 0.74);
    const profNorm = sampleProfileAt(silhouette.superstructureProfile, 0.12 + s * 0.72);
    const bowSlope = s > 0.78 ? 1 - ((s - 0.78) / 0.22) * 0.45 : 1;
    const yTop = hullDeckY + Math.max(cabinH * 0.55, Math.min(cabinH * 1.15, profNorm * cabinH * 1.1)) * bowSlope;
    const wTaper = s > 0.76 ? 1 - ((s - 0.76) / 0.24) * 0.24 : 1;
    superStations.push({
      x,
      ring: buildSuperstructureRing({
        zCenter: 0,
        halfWidthBottom: B * 0.43 * wTaper,
        halfWidthTop: B * 0.37 * wTaper,
        yBottom: hullDeckY,
        yTop,
        crownCamberM: 0.14,
      }),
    });
  }
  superParts.push(buildLoftedSurfaceGeometry(superStations, L, -D, H, true));

  // Panoramic Main Cabin Glazing Band
  glassParts.push(makeBox(L * 0.64, cabinH * 0.34, B * 0.83, -L * 0.04, hullDeckY + cabinH * 0.52, 0));

  // Elevated Forward Aerodynamic Bridge Pod + Wrap-Around Dark Visor
  const xBridge = L * 0.14;
  const bridgeBaseY = hullDeckY + cabinH * 0.92;
  const bridgeTopY = bridgeBaseY + bridgeH;
  superParts.push(
    buildLoftedSurfaceGeometry(
      [
        {
          x: xBridge - L * 0.12,
          ring: buildSuperstructureRing({
            zCenter: 0,
            halfWidthBottom: B * 0.34,
            halfWidthTop: B * 0.29,
            yBottom: bridgeBaseY,
            yTop: bridgeTopY,
            crownCamberM: 0.1,
          }),
        },
        {
          x: xBridge + L * 0.08,
          ring: buildSuperstructureRing({
            zCenter: 0,
            halfWidthBottom: B * 0.35,
            halfWidthTop: B * 0.28,
            yBottom: bridgeBaseY,
            yTop: bridgeTopY * 0.97,
            crownCamberM: 0.08,
          }),
        },
        {
          x: xBridge + L * 0.14,
          ring: buildSuperstructureRing({
            zCenter: 0,
            halfWidthBottom: B * 0.29,
            halfWidthTop: B * 0.2,
            yBottom: bridgeBaseY,
            yTop: bridgeBaseY + bridgeH * 0.55,
            crownCamberM: 0.06,
          }),
        },
      ],
      L,
      -D,
      H,
      true
    )
  );
  glassParts.push(
    makeBox(L * 0.17, bridgeH * 0.44, B * 0.66, xBridge + L * 0.01, bridgeBaseY + bridgeH * 0.54, 0)
  );

  // Twin Transom Waterjet Nozzles + Steering Buckets
  for (const sign of [-1, 1] as const) {
    const zJ = sign * demihullCenterZ;
    hardwareParts.push(makeCylinder(demihullHalfBeam * 0.34, demihullHalfBeam * 0.42, L * 0.055, -L * 0.49, -D * 0.28, zJ, 10, Math.PI / 2));
    hardwareParts.push(makeBox(L * 0.024, D * 0.32, demihullHalfBeam * 0.78, -L * 0.495, -D * 0.24, zJ));
  }

  // Swept Radar Arch + Twin Radomes
  const mast = buildRadarMastAndRadomes({
    xCenter: xBridge - L * 0.05,
    yBase: bridgeTopY,
    mastHeight: Math.max(2.0, H - bridgeTopY),
    beamRef: B,
  });
  hardwareParts.push(...mast.hardware);
  radomeParts.push(...mast.radomes);

  // Rescue / Liferaft Canisters & Aft Deck Handrails
  for (const sign of [-1, 1] as const) {
    lifeboatParts.push(makeCylinder(0.32, 0.32, 1.35, -L * 0.24, hullDeckY + cabinH + 0.35, sign * B * 0.32, 10, Math.PI / 2));
    lifeboatParts.push(makeCylinder(0.32, 0.32, 1.35, -L * 0.16, hullDeckY + cabinH + 0.35, sign * B * 0.32, 10, Math.PI / 2));
  }
  hardwareParts.push(
    ...buildPerimeterRailings({
      xStart: -L * 0.46,
      xEnd: -L * 0.34,
      yDeck: hullDeckY + 0.08,
      halfWidthAtX: () => B * 0.44,
      railHeight: Math.max(0.85, B * 0.08),
      segments: 4,
    })
  );

  return [
    { part: 'HULL_ANTIFOULING', name: 'HSC_AntiFoulingDemiHulls', geometry: safeMerge(antiParts) },
    { part: 'HULL_BOOTTOP', name: 'HSC_BootTopDemiHulls', geometry: safeMerge(bootParts) },
    { part: 'HULL', name: 'HSC_TwinDemiHullsAndTunnel', geometry: safeMerge(topParts) },
    { part: 'DECK', name: 'HSC_AftAndBowDeck', geometry: safeMerge(deckParts) },
    { part: 'SUPERSTRUCTURE', name: 'HSC_AerodynamicCabinAndBridge', geometry: safeMerge(superParts) },
    { part: 'BRIDGE_GLASS', name: 'HSC_PanoramicBridgeVisor', geometry: safeMerge(glassParts) },
    { part: 'LIFEBOATS', name: 'HSC_SolasLiferafts', geometry: safeMerge(lifeboatParts) },
    { part: 'RADOME', name: 'HSC_VsatRadomes', geometry: safeMerge(radomeParts) },
    { part: 'HARDWARE', name: 'HSC_WaterjetsAndRadarArch', geometry: safeMerge(hardwareParts) },
  ];
}

/**
 * 4. TANKER & LNG CARRIER:
 *    Full-bodied bulbous hull, bilge keels, 3-zone paint, forecastle,
 *    Tanker: longitudinal deck pipelines + central manifold + hose crane;
 *    LNG: 4 spherical Moss containment domes + central pipe rack;
 *    Aft multi-tier accommodation + wide bridge wings + funnel + radar mast + free-fall lifeboat.
 */
function buildTankerOrLngParts(spec: ParametricHullSpec, detail: 'LOD0' | 'LOD2'): NavalSubmeshEntry[] {
  const L = spec.loaMeters;
  const B = spec.beamMeters;
  const D = spec.draftMeters;
  const H = computeTotalAboveWaterHeight(spec);
  const isLng = spec.vesselClass === 'LNG_CARRIER';

  const mainDeckY = Math.max(3.4, Math.min(H * 0.34, D * 0.72 + 2.2));

  if (detail === 'LOD2') {
    return buildSimpleMonohullLod2(L, B, D, H, mainDeckY, 0.84);
  }

  const hull = buildThreeZoneMonohull({
    L,
    B,
    D,
    H,
    mainDeckY,
    bilgeFullness: 0.84,
    bowBulbRatio: 0.045,
    forecastleSheerBoost: Math.max(1.6, mainDeckY * 0.28),
    parallelMidStart: 0.16,
    parallelMidEnd: 0.76,
    sternBeamRatio: 0.72,
  });

  const superParts: THREE.BufferGeometry[] = [];
  const glassParts: THREE.BufferGeometry[] = [];
  const funnelParts: THREE.BufferGeometry[] = [];
  const deckParts: THREE.BufferGeometry[] = [hull.deck];
  const lifeboatParts: THREE.BufferGeometry[] = [];
  const hardwareParts: THREE.BufferGeometry[] = [];
  const radomeParts: THREE.BufferGeometry[] = [];

  // Aft Accommodation Block (`xAccom = -L * 0.34`)
  const xAccom = -L * 0.34;
  const accomLen = L * 0.14;
  const accomW = B * 0.78;
  const bridgeTopY = H * 0.78;
  const accomH = Math.max(6.0, bridgeTopY - mainDeckY);
  const tiers = 5;
  const tierH = accomH / tiers;

  for (let t = 0; t < tiers; t++) {
    const shrink = 1 - t * 0.06;
    const ty = mainDeckY + t * tierH + tierH * 0.5;
    superParts.push(makeBox(accomLen * shrink, tierH * 0.94, accomW * (1 - t * 0.03), xAccom, ty, 0));
    if (t < tiers - 1) {
      glassParts.push(makeBox(accomLen * shrink * 1.015, tierH * 0.26, accomW * 0.82, xAccom, ty + tierH * 0.08, 0));
    }
  }

  // Cantilevered Bridge Wings
  const bridgeY = mainDeckY + accomH - tierH * 0.38;
  superParts.push(makeBox(accomLen * 0.48, tierH * 0.85, B * 0.97, xAccom + accomLen * 0.16, bridgeY, 0));
  glassParts.push(makeBox(accomLen * 0.51, tierH * 0.45, B * 0.95, xAccom + accomLen * 0.17, bridgeY + tierH * 0.06, 0));

  // Funnel aft of Bridge
  const xFunnel = xAccom - accomLen * 0.54;
  const funnelBaseY = mainDeckY + tierH * 2;
  const funnelH = Math.max(3.8, (H - mainDeckY) * 0.45);
  funnelParts.push(makeBox(L * 0.055, funnelH, B * 0.22, xFunnel, funnelBaseY + funnelH * 0.5, 0));
  hardwareParts.push(makeBox(L * 0.058, funnelH * 0.16, B * 0.23, xFunnel, funnelBaseY + funnelH + funnelH * 0.06, 0));

  // Radar Mast & Radomes
  const mast = buildRadarMastAndRadomes({
    xCenter: xAccom + accomLen * 0.12,
    yBase: bridgeTopY,
    mastHeight: Math.max(3.0, H - bridgeTopY),
    beamRef: B,
  });
  hardwareParts.push(...mast.hardware);
  radomeParts.push(...mast.radomes);

  // Stern Free-Fall SOLAS Lifeboat + Side Davit Rescue Boat
  const boatLen = Math.max(5.2, Math.min(10.0, L * 0.048));
  lifeboatParts.push(buildSolasLifeboat(xAccom - accomLen * 0.72, mainDeckY + tierH * 1.15, 0, boatLen));
  lifeboatParts.push(buildSolasLifeboat(xAccom, mainDeckY + tierH * 1.4, B * 0.43, boatLen * 0.85));

  if (isLng) {
    // 4 Spherical Moss Cargo Containment Domes + Central Pipe Rack
    const domeR = Math.min(B * 0.34, L * 0.068);
    for (const sPos of [-0.15, 0.01, 0.17, 0.31]) {
      const dx = sPos * L;
      superParts.push(makeSphere(domeR, dx, mainDeckY + domeR * 0.42, 0, 18, 12));
      hardwareParts.push(makeCylinder(domeR * 0.92, domeR * 0.98, domeR * 0.42, dx, mainDeckY + domeR * 0.2, 0, 18));
    }
    hardwareParts.push(makeBox(L * 0.62, 0.45, B * 0.1, L * 0.08, mainDeckY + domeR * 1.45, 0));
  } else {
    // Tanker Longitudinal Deck Cargo Pipelines + Elevated Catwalk + Central Manifold + Hose Crane
    const pipeStart = -L * 0.22;
    const pipeEnd = L * 0.39;
    const pipeLen = pipeEnd - pipeStart;
    const pipeCx = (pipeStart + pipeEnd) * 0.5;
    const pipeR = Math.max(0.22, B * 0.011);

    // 4 Parallel Cargo Pipelines along Deck
    for (const zOff of [-B * 0.09, -B * 0.03, B * 0.03, B * 0.09]) {
      hardwareParts.push(makeCylinder(pipeR, pipeR, pipeLen, pipeCx, mainDeckY + pipeR * 1.6, zOff, 8, Math.PI / 2));
    }
    // Raised Centerline Catwalk Bridge
    deckParts.push(makeBox(pipeLen * 0.96, 0.22, B * 0.08, pipeCx, mainDeckY + pipeR * 4.2, 0));
    for (let i = 0; i < 9; i++) {
      const sx = pipeStart + (i / 8) * pipeLen;
      hardwareParts.push(makeBox(0.35, pipeR * 4.0, B * 0.24, sx, mainDeckY + pipeR * 2.0, 0));
    }
    // Central Transverse Cargo Manifold Station & Drip Trays
    const manifoldX = L * 0.04;
    hardwareParts.push(makeBox(L * 0.045, pipeR * 4.5, B * 0.78, manifoldX, mainDeckY + pipeR * 2.25, 0));
    deckParts.push(makeBox(L * 0.06, 0.25, B * 0.84, manifoldX, mainDeckY + 0.14, 0));
    // Midship Hose-Handling Crane Pedestal & Jib
    const craneH = Math.max(5.0, mainDeckY * 1.05);
    hardwareParts.push(makeCylinder(B * 0.03, B * 0.042, craneH, manifoldX - L * 0.035, mainDeckY + craneH * 0.5, B * 0.22, 10));
    hardwareParts.push(makeBox(L * 0.095, B * 0.035, B * 0.035, manifoldX + L * 0.005, mainDeckY + craneH * 0.92, B * 0.22, 0.34));
  }

  // Forecastle Bow Mast & Perimeter Railings
  const bowY = hull.deckYAt(0.92);
  hardwareParts.push(makeCylinder(0.12, 0.2, mainDeckY * 0.7, L * 0.45, bowY + mainDeckY * 0.34, 0, 8));
  hardwareParts.push(
    ...buildPerimeterRailings({
      xStart: -L * 0.45,
      xEnd: L * 0.41,
      yDeck: mainDeckY + 0.05,
      halfWidthAtX: (x) => hull.halfWidthAt(Math.max(0, Math.min(1, x / L + 0.5))),
      railHeight: Math.max(0.85, B * 0.032),
      segments: 12,
    })
  );

  return [
    { part: 'HULL_ANTIFOULING', name: 'Tanker_AntiFoulingBulbousHull', geometry: hull.antifouling },
    { part: 'HULL_BOOTTOP', name: 'Tanker_BootTopWaterline', geometry: hull.boottop },
    { part: 'HULL', name: 'Tanker_FlaredTopsides', geometry: hull.topside },
    { part: 'DECK', name: 'Tanker_WeatherDeckAndCatwalk', geometry: safeMerge(deckParts) },
    { part: 'SUPERSTRUCTURE', name: isLng ? 'LNG_DomesAndAccom' : 'Tanker_AccomAndBridgeWings', geometry: safeMerge(superParts) },
    { part: 'BRIDGE_GLASS', name: 'Tanker_BridgeWindows', geometry: safeMerge(glassParts) },
    { part: 'FUNNEL', name: 'Tanker_Funnel', geometry: safeMerge(funnelParts) },
    { part: 'LIFEBOATS', name: 'Tanker_SolasLifeboats', geometry: safeMerge(lifeboatParts) },
    { part: 'RADOME', name: 'Tanker_VsatRadomes', geometry: safeMerge(radomeParts) },
    { part: 'HARDWARE', name: isLng ? 'LNG_PipeRackAndMasts' : 'Tanker_PipelinesManifoldCrane', geometry: safeMerge(hardwareParts) },
  ];
}

/**
 * 5. BULK CARRIER / GENERAL CARGO:
 *    Full-bodied bulbous hull, 5 raised corrugated cargo hatch covers, 4 tall pedestal deck cranes
 *    with angled derrick jibs, aft accommodation block + cantilevered bridge wings, funnel, radomes, lifeboats.
 */
function buildBulkCarrierParts(spec: ParametricHullSpec, detail: 'LOD0' | 'LOD2'): NavalSubmeshEntry[] {
  const L = spec.loaMeters;
  const B = spec.beamMeters;
  const D = spec.draftMeters;
  const H = computeTotalAboveWaterHeight(spec);

  const mainDeckY = Math.max(3.4, Math.min(H * 0.35, D * 0.78 + 2.2));

  if (detail === 'LOD2') {
    return buildSimpleMonohullLod2(L, B, D, H, mainDeckY, 0.82);
  }

  const hull = buildThreeZoneMonohull({
    L,
    B,
    D,
    H,
    mainDeckY,
    bilgeFullness: 0.82,
    bowBulbRatio: 0.042,
    forecastleSheerBoost: Math.max(1.6, mainDeckY * 0.28),
    parallelMidStart: 0.16,
    parallelMidEnd: 0.74,
    sternBeamRatio: 0.72,
  });

  const superParts: THREE.BufferGeometry[] = [];
  const glassParts: THREE.BufferGeometry[] = [];
  const funnelParts: THREE.BufferGeometry[] = [];
  const deckParts: THREE.BufferGeometry[] = [hull.deck];
  const hatchParts: THREE.BufferGeometry[] = [];
  const lifeboatParts: THREE.BufferGeometry[] = [];
  const hardwareParts: THREE.BufferGeometry[] = [];
  const radomeParts: THREE.BufferGeometry[] = [];

  // 5 Corrugated Cargo Hatch Covers + 4 Tall Pedestal Deck Cranes between holds
  const holdPositions = [-0.15, -0.02, 0.11, 0.24, 0.36];
  const hatchLen = L * 0.095;
  const hatchH = Math.max(1.2, mainDeckY * 0.26);

  holdPositions.forEach((hp) => {
    const cx = hp * L;
    const hw = hull.halfWidthAt(hp + 0.5) * 0.76;
    const dY = hull.deckYAt(hp + 0.5);
    deckParts.push(makeBox(hatchLen * 1.04, hatchH * 0.55, hw * 2.02, cx, dY + hatchH * 0.28, 0));
    hatchParts.push(makeBox(hatchLen, hatchH * 0.5, hw * 1.94, cx, dY + hatchH * 0.78, 0));
  });

  // 4 Deck Cranes / Derricks mounted on centerline pedestals between cargo holds
  const cranePositions = [-0.085, 0.045, 0.175, 0.3];
  const cranePedH = Math.max(5.5, (H - mainDeckY) * 0.48);
  const jibLen = L * 0.095;
  cranePositions.forEach((cp) => {
    const cx = cp * L;
    const dY = hull.deckYAt(cp + 0.5);
    const pedR = Math.max(0.7, B * 0.042);
    // Cylindrical crane pedestal + cab housing
    hardwareParts.push(makeCylinder(pedR * 0.85, pedR, cranePedH, cx, dY + cranePedH * 0.5, 0, 10));
    superParts.push(makeBox(pedR * 2.6, pedR * 2.2, pedR * 2.1, cx, dY + cranePedH + pedR * 0.9, 0));
    // Angled crane boom resting toward forward cradle
    hardwareParts.push(
      makeBox(jibLen, pedR * 0.62, pedR * 0.62, cx + jibLen * 0.44, dY + cranePedH + jibLen * 0.2, 0, 0.38)
    );
  });

  // Aft Accommodation Block + Wide Bridge Wings
  const xAccom = -L * 0.34;
  const accomLen = L * 0.135;
  const accomW = B * 0.76;
  const bridgeTopY = H * 0.78;
  const accomH = Math.max(6.0, bridgeTopY - mainDeckY);
  const tiers = 5;
  const tierH = accomH / tiers;

  for (let t = 0; t < tiers; t++) {
    const shrink = 1 - t * 0.055;
    const ty = mainDeckY + t * tierH + tierH * 0.5;
    superParts.push(makeBox(accomLen * shrink, tierH * 0.94, accomW * (1 - t * 0.03), xAccom, ty, 0));
    if (t < tiers - 1) {
      glassParts.push(makeBox(accomLen * shrink * 1.015, tierH * 0.26, accomW * 0.82, xAccom, ty + tierH * 0.08, 0));
    }
  }
  const bridgeY = mainDeckY + accomH - tierH * 0.38;
  superParts.push(makeBox(accomLen * 0.48, tierH * 0.85, B * 0.96, xAccom + accomLen * 0.16, bridgeY, 0));
  glassParts.push(makeBox(accomLen * 0.51, tierH * 0.45, B * 0.94, xAccom + accomLen * 0.17, bridgeY + tierH * 0.06, 0));

  // Funnel
  const xFunnel = xAccom - accomLen * 0.54;
  const funnelBaseY = mainDeckY + tierH * 2;
  const funnelH = Math.max(3.8, (H - mainDeckY) * 0.46);
  funnelParts.push(makeBox(L * 0.055, funnelH, B * 0.22, xFunnel, funnelBaseY + funnelH * 0.5, 0));
  hardwareParts.push(makeBox(L * 0.058, funnelH * 0.15, B * 0.23, xFunnel, funnelBaseY + funnelH + funnelH * 0.06, 0));

  // Radar Mast & Radomes + SOLAS Lifeboats + Railings
  const mast = buildRadarMastAndRadomes({
    xCenter: xAccom + accomLen * 0.12,
    yBase: bridgeTopY,
    mastHeight: Math.max(3.0, H - bridgeTopY),
    beamRef: B,
  });
  hardwareParts.push(...mast.hardware);
  radomeParts.push(...mast.radomes);

  const boatLen = Math.max(5.2, Math.min(9.5, L * 0.048));
  for (const sign of [-1, 1] as const) {
    lifeboatParts.push(buildSolasLifeboat(xAccom - accomLen * 0.1, mainDeckY + tierH * 1.4, sign * (accomW * 0.52), boatLen));
  }
  hardwareParts.push(
    ...buildPerimeterRailings({
      xStart: -L * 0.45,
      xEnd: L * 0.41,
      yDeck: mainDeckY + 0.05,
      halfWidthAtX: (x) => hull.halfWidthAt(Math.max(0, Math.min(1, x / L + 0.5))),
      railHeight: Math.max(0.85, B * 0.032),
      segments: 12,
    })
  );

  return [
    { part: 'HULL_ANTIFOULING', name: 'Bulk_AntiFoulingBulbousHull', geometry: hull.antifouling },
    { part: 'HULL_BOOTTOP', name: 'Bulk_BootTopWaterline', geometry: hull.boottop },
    { part: 'HULL', name: 'Bulk_FlaredTopsides', geometry: hull.topside },
    { part: 'DECK', name: 'Bulk_WeatherDeckAndCoamings', geometry: safeMerge(deckParts) },
    { part: 'CONTAINERS_B', name: 'Bulk_CorrugatedHatchCovers', geometry: safeMerge(hatchParts) },
    { part: 'SUPERSTRUCTURE', name: 'Bulk_AccomCranesAndBridge', geometry: safeMerge(superParts) },
    { part: 'BRIDGE_GLASS', name: 'Bulk_BridgeWindows', geometry: safeMerge(glassParts) },
    { part: 'FUNNEL', name: 'Bulk_Funnel', geometry: safeMerge(funnelParts) },
    { part: 'LIFEBOATS', name: 'Bulk_SolasLifeboats', geometry: safeMerge(lifeboatParts) },
    { part: 'RADOME', name: 'Bulk_VsatRadomes', geometry: safeMerge(radomeParts) },
    { part: 'HARDWARE', name: 'Bulk_PedestalCranesAndMasts', geometry: safeMerge(hardwareParts) },
  ];
}

/**
 * 6. MONOHULL FERRY (Coastal Passenger Vessel without Ro-Ro ramp):
 */
function buildMonohullFerryParts(spec: ParametricHullSpec, detail: 'LOD0' | 'LOD2'): NavalSubmeshEntry[] {
  return buildRoPaxHullParts({ ...spec, hasVehicleRamp: false }, detail);
}

/**
 * Compact low-poly LOD2 generator (< 1500 triangles guaranteed for MapLibre 3D zoom-out)
 */
function buildSimpleMonohullLod2(
  L: number,
  B: number,
  D: number,
  H: number,
  mainDeckY: number,
  bilgeFullness: number
): NavalSubmeshEntry[] {
  const numStations = 9;
  const hullStations: LoftStation[] = [];
  for (let i = 0; i < numStations; i++) {
    const s = i / (numStations - 1);
    const x = -L * 0.5 + s * L;
    const widthEnv =
      s < 0.14
        ? 0.78 + (s / 0.14) * 0.22
        : s < 0.7
          ? 1.0
          : Math.max(0.05, Math.pow(Math.max(0, 1 - (s - 0.7) / 0.3), 1.3));
    const draftEnv = s < 0.85 ? 1.0 : Math.max(0.2, 1 - ((s - 0.85) / 0.15) * 0.8);
    hullStations.push({
      x,
      ring: buildSymmetricBezierSection({
        zCenter: 0,
        halfWidth: B * 0.5 * widthEnv,
        yDeck: mainDeckY,
        yWaterline: 0,
        yKeel: -D * draftEnv,
        bilgeFullness,
        flareFactor: 1.02,
        halfSideSamples: 4,
      }),
    });
  }
  const hullGeom = buildLoftedSurfaceGeometry(hullStations, L, -D, H, true);
  const superGeom = makeBox(L * 0.52, (H - mainDeckY) * 0.65, B * 0.76, -L * 0.08, mainDeckY + (H - mainDeckY) * 0.32, 0);
  return [
    { part: 'HULL', name: 'Monohull_LOD2', geometry: hullGeom },
    { part: 'SUPERSTRUCTURE', name: 'Monohull_Super_LOD2', geometry: superGeom },
  ];
}

/**
 * Calibrates a collection of BufferGeometries so their combined bounding box matches
 * exact IMO `LOA × Beam × Draft` (`0.00 m` error) while locking waterline strictly at `y = 0`.
 */
function calibrateGeometriesToExactImoDimensions(
  geometries: readonly THREE.BufferGeometry[],
  targetLoaM: number,
  targetBeamM: number,
  targetDraftM: number
): MeasuredHullBounds {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const g of geometries) {
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
  }

  const rawLoa = Math.max(1e-6, maxX - minX);
  const rawBeam = Math.max(1e-6, maxZ - minZ);
  const rawDraft = Math.max(1e-6, -minY);

  const centerX = (minX + maxX) * 0.5;
  const centerZ = (minZ + maxZ) * 0.5;
  const scaleX = targetLoaM / rawLoa;
  const scaleZ = targetBeamM / rawBeam;
  const scaleUnderwaterY = targetDraftM / rawDraft;

  let postMinX = Infinity;
  let postMaxX = -Infinity;
  let postMinY = Infinity;
  let postMaxY = -Infinity;
  let postMinZ = Infinity;
  let postMaxZ = -Infinity;

  for (const g of geometries) {
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const nx = (pos.getX(i) - centerX) * scaleX;
      const rawY = pos.getY(i);
      const ny = Math.abs(rawY) < 1e-7 ? 0 : rawY < 0 ? rawY * scaleUnderwaterY : rawY;
      const nz = (pos.getZ(i) - centerZ) * scaleZ;

      pos.setXYZ(i, nx, ny, nz);
      if (nx < postMinX) postMinX = nx;
      if (nx > postMaxX) postMaxX = nx;
      if (ny < postMinY) postMinY = ny;
      if (ny > postMaxY) postMaxY = ny;
      if (nz < postMinZ) postMinZ = nz;
      if (nz > postMaxZ) postMaxZ = nz;
    }
    pos.needsUpdate = true;
    g.computeVertexNormals();
    g.normalizeNormals();
    g.computeBoundingBox();
    g.computeBoundingSphere();
  }

  return {
    minX: Number(postMinX.toFixed(4)),
    maxX: Number(postMaxX.toFixed(4)),
    minY: Number(postMinY.toFixed(4)),
    maxY: Number(postMaxY.toFixed(4)),
    minZ: Number(postMinZ.toFixed(4)),
    maxZ: Number(postMaxZ.toFixed(4)),
    loaMeters: Number((postMaxX - postMinX).toFixed(4)),
    beamMeters: Number((postMaxZ - postMinZ).toFixed(4)),
    draftMeters: Number((-postMinY).toFixed(4)),
    waterlineY: 0,
  };
}

function countGeometryMetrics(geometries: readonly THREE.BufferGeometry[]): {
  triangles: number;
  vertices: number;
} {
  let triangles = 0;
  let vertices = 0;
  for (const g of geometries) {
    const pos = g.getAttribute('position');
    vertices += pos ? pos.count : 0;
    const idx = g.getIndex();
    triangles += idx ? Math.floor(idx.count / 3) : pos ? Math.floor(pos.count / 3) : 0;
  }
  return { triangles, vertices };
}

/**
 * Synthesizes IMO-exact `LOD0` (high-detail multi-material naval architecture) and
 * `LOD2` (`< 1500` triangles map mesh) parametric vessel geometries.
 */
export function buildParametricVesselHull(spec: ParametricHullSpec): BuiltNavalHullGeometrySet {
  if (
    !Number.isFinite(spec.loaMeters) ||
    spec.loaMeters <= 2 ||
    !Number.isFinite(spec.beamMeters) ||
    spec.beamMeters <= 0.8 ||
    !Number.isFinite(spec.draftMeters) ||
    spec.draftMeters <= 0.2
  ) {
    throw new Error(
      `INVALID_IMO_DIMENSIONS: LOA=${spec.loaMeters}, Beam=${spec.beamMeters}, Draft=${spec.draftMeters}`
    );
  }

  const buildForDetail = (detail: 'LOD0' | 'LOD2'): NavalSubmeshEntry[] => {
    switch (spec.vesselClass) {
      case 'HSC_CATAMARAN':
        return buildHscCatamaranParts(spec, detail);
      case 'RO_PAX':
      case 'RO_RO':
        return buildRoPaxHullParts(spec, detail);
      case 'MONOHULL_FERRY':
        return buildMonohullFerryParts(spec, detail);
      case 'CONTAINER':
        return buildContainerShipParts(spec, detail);
      case 'TANKER':
      case 'LNG_CARRIER':
        return buildTankerOrLngParts(spec, detail);
      case 'BULK_CARRIER':
      case 'CARGO':
      default:
        return buildBulkCarrierParts(spec, detail);
    }
  };

  const lod0Parts = buildForDetail('LOD0');
  const lod2Parts = buildForDetail('LOD2');
  const lod2Merged = safeMerge(lod2Parts.map((p) => p.geometry));

  const measuredBoundsLod0 = calibrateGeometriesToExactImoDimensions(
    lod0Parts.map((p) => p.geometry),
    spec.loaMeters,
    spec.beamMeters,
    spec.draftMeters
  );
  const measuredBoundsLod2 = calibrateGeometriesToExactImoDimensions(
    [lod2Merged],
    spec.loaMeters,
    spec.beamMeters,
    spec.draftMeters
  );

  const m0 = countGeometryMetrics(lod0Parts.map((p) => p.geometry));
  const m2 = countGeometryMetrics([lod2Merged]);

  if (m2.triangles >= 1500) {
    throw new Error(
      `LOD2_TRIANGLE_BUDGET_EXCEEDED: Expected < 1500 triangles for map LOD2, got ${m2.triangles}.`
    );
  }

  const hasRoRoRamp =
    spec.hasVehicleRamp !== undefined
      ? spec.hasVehicleRamp
      : spec.vesselClass === 'RO_PAX' || spec.vesselClass === 'RO_RO';

  return {
    vesselClass: spec.vesselClass,
    lod0Parts,
    lod2Geometry: lod2Merged,
    lod0Triangles: m0.triangles,
    lod2Triangles: m2.triangles,
    lod0VertexCount: m0.vertices,
    lod2VertexCount: m2.vertices,
    measuredBoundsLod0,
    measuredBoundsLod2,
    hasRoRoRamp,
  };
}
