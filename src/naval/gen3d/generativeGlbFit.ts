/**
 * Puts a generated ship model (TRELLIS.2 GLB, arbitrary orientation and unit size) into the frame every
 * CAELUS ship model uses: length along x from stern (−L/2) to bow (+L/2), y up from the waterline, beam
 * along z, at the ship's official length and beam.
 *
 * Only a parent node with a matrix is added to the GLB; the generated mesh, its textures and materials
 * are kept byte for byte. Heights follow the generated shape at the length's scale, unless that puts the
 * top far above the naval-architecture rule for the ship's type (a perspective-inflated photo), in which
 * case the heights are scaled to the rule and labelled so.
 */
import { typicalTopHeight } from '../inapp3d/photoView';

export interface GenerativeFitDims {
  loaMeters: number;
  beamMeters: number;
}

export interface GenerativeFitResult {
  glb: Uint8Array<ArrayBuffer>;
  stats: {
    /** Bow end chosen from the hull's plan shape (the narrower end), or flipped by the user. */
    bowFrom: 'narrower-end' | 'user-flip';
    heightsFrom: 'generated-shape' | 'naval-rule';
    generatedProportions: { beamToLength: number; heightToLength: number };
    topHeightMeters: number;
    yawCorrectionDeg: number;
  };
}

type Mat4 = number[]; // column-major, as glTF

interface GltfNode {
  matrix?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
  children?: number[];
  mesh?: number;
  name?: string;
}

interface GltfJson {
  asset: { version: string; generator?: string; extras?: Record<string, unknown> };
  scene?: number;
  scenes?: Array<{ nodes?: number[]; name?: string }>;
  nodes?: GltfNode[];
  meshes?: Array<{ primitives: Array<{ attributes: Record<string, number> }> }>;
  accessors?: Array<{ bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string }>;
  bufferViews?: Array<{ buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }>;
  [k: string]: unknown;
}

const GLB_MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;
const MAX_SAMPLE = 200_000;

function identity(): Mat4 {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

function mul(a: Mat4, b: Mat4): Mat4 {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
    o[c * 4 + r] = s;
  }
  return o;
}

function nodeMatrix(n: GltfNode): Mat4 {
  if (n.matrix && n.matrix.length === 16) return n.matrix.slice();
  const [tx, ty, tz] = n.translation ?? [0, 0, 0];
  const [qx, qy, qz, qw] = n.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = n.scale ?? [1, 1, 1];
  const xx = qx * qx, yy = qy * qy, zz = qz * qz, xy = qx * qy, xz = qx * qz, yz = qy * qz, wx = qw * qx, wy = qw * qy, wz = qw * qz;
  return [
    (1 - 2 * (yy + zz)) * sx, 2 * (xy + wz) * sx, 2 * (xz - wy) * sx, 0,
    2 * (xy - wz) * sy, (1 - 2 * (xx + zz)) * sy, 2 * (yz + wx) * sy, 0,
    2 * (xz + wy) * sz, 2 * (yz - wx) * sz, (1 - 2 * (xx + yy)) * sz, 0,
    tx, ty, tz, 1,
  ];
}

export function parseGlb(glb: Uint8Array): { json: GltfJson; bin: Uint8Array | null } {
  const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  if (glb.byteLength < 20 || dv.getUint32(0, true) !== GLB_MAGIC || dv.getUint32(4, true) !== 2) throw new Error('NOT_GLB2');
  let o = 12;
  let json: GltfJson | null = null;
  let bin: Uint8Array | null = null;
  while (o + 8 <= glb.byteLength) {
    const len = dv.getUint32(o, true);
    const type = dv.getUint32(o + 4, true);
    const body = glb.subarray(o + 8, o + 8 + len);
    if (type === CHUNK_JSON) json = JSON.parse(new TextDecoder().decode(body)) as GltfJson;
    else if (type === CHUNK_BIN) bin = body;
    o += 8 + len;
  }
  if (!json) throw new Error('GLB_WITHOUT_JSON');
  return { json, bin };
}

export function writeGlb(json: GltfJson, bin: Uint8Array | null): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder().encode(JSON.stringify(json));
  const jsonLen = (enc.byteLength + 3) & ~3;
  const binLen = bin ? (bin.byteLength + 3) & ~3 : 0;
  const total = 12 + 8 + jsonLen + (bin ? 8 + binLen : 0);
  const out = new Uint8Array(new ArrayBuffer(total));
  const dv = new DataView(out.buffer);
  dv.setUint32(0, GLB_MAGIC, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonLen, true);
  dv.setUint32(16, CHUNK_JSON, true);
  out.set(enc, 20);
  out.fill(0x20, 20 + enc.byteLength, 20 + jsonLen);
  if (bin) {
    const b = 20 + jsonLen;
    dv.setUint32(b, binLen, true);
    dv.setUint32(b + 4, CHUNK_BIN, true);
    out.set(bin, b + 8);
  }
  return out;
}

/** World-space vertex positions of the default scene (sampled to at most MAX_SAMPLE points). */
export function scenePositions(json: GltfJson, bin: Uint8Array | null): Float32Array {
  if (!bin) throw new Error('GLB_WITHOUT_BIN');
  const nodes = json.nodes ?? [];
  const scene = json.scenes?.[json.scene ?? 0];
  const pts: number[][] = [];
  const visit = (idx: number, parent: Mat4) => {
    const n = nodes[idx];
    if (!n) return;
    const m = mul(parent, nodeMatrix(n));
    if (n.mesh !== undefined) pts.push(...meshPositions(json, bin, n.mesh, m));
    for (const c of n.children ?? []) visit(c, m);
  };
  for (const r of scene?.nodes ?? []) visit(r, identity());
  const total = pts.reduce((s, p) => s + p.length / 3, 0);
  const step = Math.max(1, Math.ceil(total / MAX_SAMPLE));
  const out: number[] = [];
  let k = 0;
  for (const p of pts) for (let i = 0; i < p.length; i += 3, k++) if (k % step === 0) out.push(p[i], p[i + 1], p[i + 2]);
  return Float32Array.from(out);
}

function meshPositions(json: GltfJson, bin: Uint8Array, meshIdx: number, m: Mat4): number[][] {
  const res: number[][] = [];
  for (const prim of json.meshes?.[meshIdx]?.primitives ?? []) {
    const acc = json.accessors?.[prim.attributes.POSITION];
    if (!acc || acc.componentType !== 5126 || acc.type !== 'VEC3' || acc.bufferView === undefined) continue;
    const bv = json.bufferViews?.[acc.bufferView];
    if (!bv) continue;
    const stride = bv.byteStride ?? 12;
    const base = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
    const p: number[] = [];
    for (let i = 0; i < acc.count; i++) {
      const o = base + i * stride;
      const x = dv.getFloat32(o, true), y = dv.getFloat32(o + 4, true), z = dv.getFloat32(o + 8, true);
      p.push(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]);
    }
    res.push(p);
  }
  return res;
}

function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))];
}

/** Fits a generated ship GLB to the official length and beam (see module comment). */
export function fitGenerativeShipGlb(
  glb: Uint8Array,
  dims: GenerativeFitDims,
  opts: { vesselType?: string | null; flipBow?: boolean } = {}
): GenerativeFitResult {
  const { json, bin } = parseGlb(glb);
  const pos = scenePositions(json, bin);
  const n = pos.length / 3;
  if (n < 50) throw new Error('GENERATED_MESH_EMPTY');

  // 1. long axis in plan (x–z) by principal components
  let mx = 0, mz = 0;
  for (let i = 0; i < n; i++) { mx += pos[i * 3]; mz += pos[i * 3 + 2]; }
  mx /= n; mz /= n;
  let sxx = 0, szz = 0, sxz = 0;
  for (let i = 0; i < n; i++) {
    const dx = pos[i * 3] - mx, dz = pos[i * 3 + 2] - mz;
    sxx += dx * dx; szz += dz * dz; sxz += dx * dz;
  }
  const theta = 0.5 * Math.atan2(2 * sxz, sxx - szz); // angle of the long axis from +x
  const c = Math.cos(theta), s = Math.sin(theta);
  const along = new Float32Array(n), across = new Float32Array(n), up = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const dx = pos[i * 3] - mx, dz = pos[i * 3 + 2] - mz;
    along[i] = c * dx + s * dz;
    across[i] = -s * dx + c * dz;
    up[i] = pos[i * 3 + 1];
  }
  const sa = Array.from(along).sort((a, b) => a - b);
  const sc = Array.from(across).sort((a, b) => a - b);
  const su = Array.from(up).sort((a, b) => a - b);
  const aMin = sa[0], aMax = sa[sa.length - 1];
  const cMin = quantile(sc, 0.002), cMax = quantile(sc, 0.998);
  const uMin = su[0], uMax = su[su.length - 1];
  const len = aMax - aMin, wid = Math.max(1e-6, cMax - cMin), hgt = Math.max(1e-6, uMax - uMin);
  if (len <= 1e-6) throw new Error('GENERATED_MESH_FLAT');

  // 2. bow = the narrower end in plan, measured in the upper hull band (8 % in from each end)
  const band = (from: number, to: number) => {
    const vals: number[] = [];
    for (let i = 0; i < n; i++) {
      const t = (along[i] - aMin) / len;
      if (t >= from && t <= to && up[i] - uMin < 0.5 * hgt) vals.push(across[i]);
    }
    vals.sort((a, b) => a - b);
    return vals.length > 10 ? quantile(vals, 0.98) - quantile(vals, 0.02) : wid;
  };
  const widthLowEnd = band(0.04, 0.12), widthHighEnd = band(0.88, 0.96);
  let bowAtHigh = widthHighEnd <= widthLowEnd;
  if (opts.flipBow) bowAtHigh = !bowAtHigh;
  const dir = bowAtHigh ? 1 : -1;

  // 3. scales: length and beam from the official record; heights at the length's scale unless far above the rule
  const L = Math.max(5, dims.loaMeters), B = Math.max(1, dims.beamMeters);
  const kx = L / len, kz = B / wid;
  let ky = kx;
  const rule = typicalTopHeight(L, opts.vesselType ?? null);
  let heightsFrom: GenerativeFitResult['stats']['heightsFrom'] = 'generated-shape';
  if (hgt * ky > rule.mean * (1 + 2 * rule.sigma)) {
    ky = rule.mean / hgt;
    heightsFrom = 'naval-rule';
  }

  // 4. world -> ship frame: x' = kx·dir·(along − aMid), y' = ky·(y − uMin), z' = kz·dir·(across − cMid)
  const aMid = (aMin + aMax) / 2, cMid = (cMin + cMax) / 2;
  const ax = kx * dir, az = kz * dir;
  // along = c·(x−mx) + s·(z−mz); across = −s·(x−mx) + c·(z−mz)
  const m: Mat4 = [
    ax * c, 0, az * -s, 0,
    0, ky, 0, 0,
    ax * s, 0, az * c, 0,
    ax * (-c * mx - s * mz - aMid), -ky * uMin, az * (s * mx - c * mz - cMid), 1,
  ];
  const sceneIdx = json.scene ?? 0;
  json.scenes = json.scenes ?? [{ nodes: [] }];
  const roots = json.scenes[sceneIdx]?.nodes ?? [];
  json.nodes = json.nodes ?? [];
  json.nodes.push({ name: 'CAELUS_GENERATED_SHIP', matrix: m, children: roots });
  json.scenes[sceneIdx] = { ...json.scenes[sceneIdx], nodes: [json.nodes.length - 1] };
  const stats: GenerativeFitResult['stats'] = {
    bowFrom: opts.flipBow ? 'user-flip' : 'narrower-end',
    heightsFrom,
    generatedProportions: { beamToLength: +(wid / len).toFixed(3), heightToLength: +(hgt / len).toFixed(3) },
    topHeightMeters: +(hgt * ky).toFixed(1),
    yawCorrectionDeg: +((theta * 180) / Math.PI).toFixed(1),
  };
  json.asset = { ...json.asset, extras: { ...json.asset?.extras, caelusGenerativeFit: stats } };
  return { glb: writeGlb(json, bin), stats };
}
