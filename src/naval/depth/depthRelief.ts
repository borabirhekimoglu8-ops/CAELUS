/**
 * Depth twin: a ship rebuilt from ONE photo with per-pixel depth.
 *
 *   photo ─► BiRefNet vessel mask + Depth Anything V2 relative depth (both run in the browser)
 *         ─► camera angle (which end is nearer comes from the depth itself)
 *         ─► photographed side unfolded to a true side elevation (src/naval/inapp3d/photoView.ts)
 *         ─► for every point of the ship: how far inboard of the side shell it stands, from its depth
 *         ─► solid ship: half-breadth map mirrored about the centreline, at the official LOA / beam / draft
 *
 * Nothing is drawn from a template: the outline comes from the mask, the setbacks of decks, the
 * superstructure, funnel, masts and bow flare from the depth, the skin from the photo. Only what no
 * photo can show (the far side's livery, the hull under water) follows naval rules, and is labelled so.
 */
import type { RawRgbaImage } from '../silhouetteExtractor';
import { isCatamaranType, prepareProfile, type PreparedProfile } from '../inapp3d/profileReconstruction';
import { deckBreadthFraction, estimatePhotoView, rectifyProfile, type PhotoView } from '../inapp3d/photoView';
import type { GlbMaterialSpec, GlbPartSpec } from '../twin/multiPartGlbWriter';
import type { TwinPartProvenance } from '../twin/twinBuilder';

export interface DepthReliefInput {
  image: RawRgbaImage;
  /** Vessel mask, 0..1 per pixel. */
  mask: Float32Array;
  /** Relative inverse depth per pixel (larger = nearer), as Depth Anything returns it. */
  depth: Float32Array;
  loaMeters: number;
  beamMeters: number;
  draftMeters: number;
  vesselType?: string | null;
  bowSide?: 'auto' | 'left' | 'right';
  /** CAELUS Core vision agent's reading of the camera, when it ran. */
  viewHint?: { yawDeg: number; confidence: number } | null;
}

export interface DepthRelief {
  parts: GlbPartSpec[];
  materials: GlbMaterialSpec[];
  /** Textures: the unfolded photo (near side) and a softened copy for the far side. */
  images: RawRgbaImage[];
  provenance: TwinPartProvenance[];
  view: PhotoView;
  bowSide: 'left' | 'right';
  stats: { triangleCount: number; topHeight: number; deckHeight: number; metresPerDisparity: number; scaleFrom: 'hull-slope' | 'centreline-structures' };
}

const MIN_HALF_BREADTH = 0.2;

function quantile(values: number[], q: number): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))];
}

/** Depth → an 8-bit grey image over the ship's own depth range, so it goes through the same un-skew / mirror as the photo. */
function depthAsImage(depth: Float32Array, mask: Float32Array, width: number, height: number): { img: RawRgbaImage; lo: number; hi: number } {
  const inside: number[] = [];
  for (let i = 0; i < depth.length; i += 3) if (mask[i] >= 0.5) inside.push(depth[i]);
  const lo = quantile(inside, 0.005), hi = quantile(inside, 0.995);
  const span = Math.max(1e-6, hi - lo);
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < depth.length; i++) {
    const v = Math.max(0, Math.min(255, Math.round(((depth[i] - lo) / span) * 255)));
    rgba[i * 4] = v; rgba[i * 4 + 1] = v; rgba[i * 4 + 2] = v; rgba[i * 4 + 3] = 255;
  }
  return { img: { width, height, rgba }, lo, hi };
}

/** Least-squares line through (x, y), refit once without the worst quarter. */
function robustLine(xs: number[], ys: number[]): { a: number; b: number } {
  const fit = (idx: number[]) => {
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (const i of idx) { sx += xs[i]; sy += ys[i]; sxx += xs[i] * xs[i]; sxy += xs[i] * ys[i]; }
    const n = idx.length;
    const den = n * sxx - sx * sx;
    const b = Math.abs(den) < 1e-9 ? 0 : (n * sxy - sx * sy) / den;
    return { a: (sy - b * sx) / Math.max(1, n), b };
  };
  const all = xs.map((_, i) => i);
  if (all.length < 4) return { a: ys.length ? quantile(ys, 0.5) : 0, b: 0 };
  const first = fit(all);
  const res = all.map((i) => Math.abs(ys[i] - (first.a + first.b * xs[i])));
  const cut = quantile(res, 0.75);
  return fit(all.filter((i) => res[i] <= cut));
}

function boxBlur(img: RawRgbaImage, r: number): RawRgbaImage {
  const { width: W, height: H } = img;
  const tmp = new Float32Array(W * H * 4);
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let c = 0; c < 4; c++) {
      let acc = 0;
      for (let x = -r; x <= r; x++) acc += img.rgba[(y * W + Math.max(0, Math.min(W - 1, x))) * 4 + c];
      for (let x = 0; x < W; x++) {
        tmp[(y * W + x) * 4 + c] = acc / (2 * r + 1);
        acc += img.rgba[(y * W + Math.min(W - 1, x + r + 1)) * 4 + c] - img.rgba[(y * W + Math.max(0, x - r)) * 4 + c];
      }
    }
  }
  const rv = Math.max(1, r >> 2);
  for (let x = 0; x < W; x++) {
    for (let c = 0; c < 4; c++) {
      let acc = 0;
      for (let y = -rv; y <= rv; y++) acc += tmp[(Math.max(0, Math.min(H - 1, y)) * W + x) * 4 + c];
      for (let y = 0; y < H; y++) {
        out[(y * W + x) * 4 + c] = acc / (2 * rv + 1);
        acc += tmp[(Math.min(H - 1, y + rv + 1) * W + x) * 4 + c] - tmp[(Math.max(0, y - rv) * W + x) * 4 + c];
      }
    }
  }
  return { width: W, height: H, rgba: out };
}

const srgbToLinear = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

export function buildDepthRelief(input: DepthReliefInput): DepthRelief {
  const L = Math.max(5, input.loaMeters);
  const B = Math.max(1, input.beamMeters);
  const T = Math.max(0.3, input.draftMeters);
  const catamaran = isCatamaranType(input.vesselType);
  const { width: W0, height: H0 } = input.image;
  if (input.depth.length !== W0 * H0) throw new Error('DEPTH_SIZE_MISMATCH');

  // 1. the photo and its depth through the same un-skew / bow-right mirror
  const dImg = depthAsImage(input.depth, input.mask, W0, H0);
  const prepare = (side: 'auto' | 'left' | 'right') => {
    const p = prepareProfile(input.image, input.mask, side, 'right', L, { catamaran });
    return { p, d: prepareProfile(dImg.img, input.mask, p.bowSide, 'right', L, { catamaran }) };
  };
  const dAt = (p: PreparedProfile, x: number, y: number) =>
    dImg.lo + (p.plane.rgba[(y * p.plane.width + x) * 4] / 255) * (dImg.hi - dImg.lo);
  // which end is nearer: the hull band's depth along the ship (bow on the right)
  const endSlope = (prof: PreparedProfile, dprof: PreparedProfile) => {
    const xsS: number[] = [], dsS: number[] = [];
    for (let x = prof.xMin; x <= prof.xMax; x++) {
      const s = (x - prof.xMin) / prof.lengthPx;
      if (s < 0.12 || s > 0.88) continue;
      let best = -Infinity;
      for (let y = prof.yWL - 2; y > prof.yWL - 2 - Math.max(3, prof.heightPx * 0.2) && y > 0; y--) {
        if (prof.bin[y * prof.plane.width + x]) best = Math.max(best, dAt(dprof, x, y));
      }
      if (best > -Infinity) { xsS.push(s); dsS.push(best); }
    }
    const b = robustLine(xsS, dsS).b; // disparity change from stern to bow
    return Math.abs(b) > 0.06 * (dImg.hi - dImg.lo) ? Math.sign(b) : 0;
  };
  let { p: prof0, d: dprof0 } = prepare(input.bowSide ?? 'auto');
  let nearerEndSign = endSlope(prof0, dprof0);
  let bowFromDepth = false;
  const steep = (pp: PreparedProfile) =>
    Math.abs(estimatePhotoView({ prof: pp, L, B, vesselType: input.vesselType, hint: input.viewHint ?? null }).yawRad) >= (35 * Math.PI) / 180;
  if ((input.bowSide ?? 'auto') === 'auto' && nearerEndSign < 0 && !(input.viewHint && input.viewHint.yawDeg < 0) && steep(prof0)) {
    // A steep shot with the far end of the silhouette nearer: ship photos are taken of the bow
    // coming on, so the nearer end is the bow (the CAELUS Core reading or the user can say otherwise).
    ({ p: prof0, d: dprof0 } = prepare(prof0.bowSide === 'right' ? 'left' : 'right'));
    nearerEndSign = endSlope(prof0, dprof0);
    bowFromDepth = true;
  }
  const hint = input.viewHint ?? (nearerEndSign !== 0 ? { yawDeg: 30 * nearerEndSign, confidence: 0.3 } : null);
  let view = estimatePhotoView({ prof: prof0, L, B, vesselType: input.vesselType, hint });
  if (view.yawRad !== 0 && nearerEndSign !== 0 && Math.sign(view.yawRad) !== nearerEndSign) {
    // the depth says which end is nearer; it outranks a default
    view = { ...view, yawRad: -view.yawRad, detail: view.detail.replace(/from the (bow|stern) quarter/, `from the ${nearerEndSign > 0 ? 'bow' : 'stern'} quarter`) };
  }
  view = { ...view, detail: `${view.detail}; nearer end read from the depth map${bowFromDepth ? ', bow taken as the nearer end' : ''}` };

  // 3. unfold to a true side elevation
  const prof = view.yawRad !== 0 ? rectifyProfile(prof0, view.yawRad, L, B, view.heightScale ?? 1) : prof0;
  const dprof = view.yawRad !== 0 ? rectifyProfile(dprof0, view.yawRad, L, B, view.heightScale ?? 1) : dprof0;
  const { plane, xMin, yWL, mppX, mppY } = prof;
  const PW = plane.width;
  const topHeight = (yWL - prof.yTop) * mppY;

  // 4. grid over the ship: x from the stern (0) to the bow (L), y from the waterline up
  const nx = Math.max(60, Math.min(360, prof.lengthPx));
  const cx = L / nx;
  const cy = Math.max(cx * 0.75, mppY);
  const ny = Math.max(4, Math.ceil(topHeight / cy));
  const pxOf = (xm: number) => Math.max(0, Math.min(PW - 1, Math.round(xMin + xm / mppX)));
  const pyOf = (ym: number) => Math.max(0, Math.min(plane.height - 1, Math.round(yWL - ym / mppY)));
  const occ = new Uint8Array(nx * ny);
  const disp = new Float32Array(nx * ny);
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      const px = pxOf((i + 0.5) * cx), py = pyOf((j + 0.5) * cy);
      const k = py * PW + px;
      if (plane.soft[k] >= 0.5) {
        occ[j * nx + i] = 1;
        disp[j * nx + i] = dAt(dprof, px, py);
      }
    }
  }

  // 5. the side shell's depth per station (nearest surface in the hull band), smoothed along the ship
  const hullRows = Math.max(2, Math.round((0.22 * topHeight) / cy));
  const shellX: number[] = [], shellD: number[] = [];
  const shellRaw = new Float32Array(nx).fill(Number.NaN);
  for (let i = 0; i < nx; i++) {
    let best = -Infinity;
    for (let j = 0; j < Math.min(ny, hullRows); j++) if (occ[j * nx + i]) best = Math.max(best, disp[j * nx + i]);
    if (best > -Infinity) {
      shellRaw[i] = best;
      const s = (i + 0.5) / nx;
      if (s > 0.15 && s < 0.75) { shellX.push(s * L); shellD.push(best); }
    }
  }
  const shellLine = robustLine(shellX, shellD);
  const shellAt = (i: number) => shellLine.a + shellLine.b * (i + 0.5) * cx;

  // 6. metres per disparity unit: from the hull's slope along the ship when the photo is angled,
  // otherwise from the centreline structures (masts, funnel, bridge top stand about half a beam in)
  const yawAbs = Math.abs(view.yawRad);
  const inboardRaw: number[] = [];
  for (let j = hullRows; j < ny; j++) for (let i = 0; i < nx; i++) if (occ[j * nx + i]) inboardRaw.push(shellAt(i) - disp[j * nx + i]);
  const p90 = Math.max(1e-6, quantile(inboardRaw, 0.9));
  let alpha = (0.42 * B) / p90;
  let scaleFrom: 'hull-slope' | 'centreline-structures' = 'centreline-structures';
  if (yawAbs >= (12 * Math.PI) / 180 && Math.abs(shellLine.b) > 1e-9) {
    const a2 = Math.sin(yawAbs) / Math.abs(shellLine.b);
    if (a2 * p90 <= 0.75 * B && a2 * p90 >= 0.15 * B) { alpha = a2; scaleFrom = 'hull-slope'; }
  }
  const cosYaw = Math.max(0.35, Math.cos(yawAbs));

  // 7. half-breadth of every cell: the hull's half-breadth at that station less how far inboard it stands
  const hb = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (!occ[j * nx + i]) continue;
      const s = (i + 0.5) / nx;
      const shellHalf = (B / 2) * deckBreadthFraction(s);
      const inboard = Math.max(0, (alpha * (shellAt(i) - disp[j * nx + i])) / cosYaw);
      // bridge wings may reach the full beam above the hull; nothing stands outside it
      const limit = j >= hullRows ? B / 2 : shellHalf;
      hb[j * nx + i] = Math.max(MIN_HALF_BREADTH, Math.min(limit, shellHalf - inboard));
    }
  }
  // 3×3 median: depth noise, not structure
  const hbs = new Float32Array(hb);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (!occ[j * nx + i]) continue;
      const v: number[] = [];
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ii = i + di, jj = j + dj;
        if (ii >= 0 && ii < nx && jj >= 0 && jj < ny && occ[jj * nx + ii]) v.push(hb[jj * nx + ii]);
      }
      hbs[j * nx + i] = quantile(v, 0.5);
    }
  }
  // deck: first row amidships where the half-breadth steps in from the hull
  let deckRows = hullRows;
  for (let j = 1; j < ny; j++) {
    const mids: number[] = [];
    for (let i = Math.round(nx * 0.3); i < Math.round(nx * 0.7); i++) if (occ[j * nx + i]) mids.push(hbs[j * nx + i]);
    if (mids.length < nx * 0.2 || quantile(mids, 0.5) < 0.8 * (B / 2)) { deckRows = j; break; }
  }
  const deckHeight = deckRows * cy;

  // 8. under water (naval rule): the waterline row carried down to the draft, finer towards the keel
  const nu = Math.max(2, Math.ceil(T / cy));
  const occU = new Uint8Array(nx * nu);
  const hbU = new Float32Array(nx * nu);
  for (let i = 0; i < nx; i++) {
    // the hull at the waterline: the lowest occupied cell in the bottom rows (the mask edge is ragged at the water)
    let j0 = -1;
    for (let j = 0; j < Math.min(ny, 3); j++) if (occ[j * nx + i]) { j0 = j; break; }
    if (j0 < 0) continue;
    const s = (i + 0.5) / nx;
    for (let u = 0; u < nu; u++) {
      const depthFrac = (u + 0.5) / nu;
      if (s < 0.03 + 0.04 * depthFrac || s > 0.995 - 0.05 * depthFrac * depthFrac) continue; // stern cut-up, forefoot
      occU[u * nx + i] = 1;
      hbU[u * nx + i] = Math.max(MIN_HALF_BREADTH, hbs[j0 * nx + i] * (1 - 0.35 * depthFrac * depthFrac));
    }
  }

  // 9. mesh: near skin, far skin (mirrored), and walls where the ship ends
  const zSign = prof0.bowSide === 'left' ? -1 : 1; // the photographed side: starboard when the bow points right
  const texW = PW, texH = plane.height;
  const parts: GlbPartSpec[] = [];
  const buildSolid = (
    name: string,
    cols: number,
    rows: number,
    occA: Uint8Array,
    hbA: Float32Array,
    yOf: (j: number) => number,
    nearMat: number,
    farMat: number,
    wallMat: number,
    textured: boolean,
    color: [number, number, number]
  ) => {
    const vz = new Float32Array((cols + 1) * (rows + 1));
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        let s = 0, n = 0;
        for (const [di, dj] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) {
          const ii = i + di, jj = j + dj;
          if (ii >= 0 && ii < cols && jj >= 0 && jj < rows && occA[jj * cols + ii]) { s += hbA[jj * cols + ii]; n++; }
        }
        vz[j * (cols + 1) + i] = n ? s / n : 0;
      }
    }
    const lin = color.map(srgbToLinear) as [number, number, number];
    const mk = () => ({ pos: [] as number[], uv: [] as number[], idx: [] as number[] });
    const near = mk(), far = mk(), wall = mk();
    const uvAt = (fi: number, fj: number) => {
      const y = yOf(fj);
      return [Math.max(0, Math.min(1, (xMin + (fi * cx) / mppX) / texW)), Math.max(0, Math.min(1, (yWL - Math.max(0, y) / mppY) / texH))];
    };
    /** `cell`: walls take the colour of the cell they close (the silhouette edge itself is sky or water). */
    const vert = (g: ReturnType<typeof mk>, i: number, j: number, side: 1 | -1, cell?: [number, number]) => {
      const x = i * cx - L / 2;
      const y = yOf(j);
      const z = vz[j * (cols + 1) + i] * side * zSign;
      g.pos.push(x, y, z);
      g.uv.push(...(cell ? uvAt(cell[0] + 0.5, cell[1] + 0.5) : uvAt(i, j)));
      return g.pos.length / 3 - 1;
    };
    const quad = (g: ReturnType<typeof mk>, a: number, b: number, c: number, d: number, flip: boolean) => {
      if (flip) g.idx.push(a, c, b, a, d, c);
      else g.idx.push(a, b, c, a, c, d);
    };
    const mirror = zSign < 0;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        if (!occA[j * cols + i]) continue;
        // near skin faces +z·zSign
        const n0 = vert(near, i, j, 1), n1 = vert(near, i + 1, j, 1), n2 = vert(near, i + 1, j + 1, 1), n3 = vert(near, i, j + 1, 1);
        quad(near, n0, n1, n2, n3, mirror);
        const f0 = vert(far, i, j, -1), f1 = vert(far, i + 1, j, -1), f2 = vert(far, i + 1, j + 1, -1), f3 = vert(far, i, j + 1, -1);
        quad(far, f0, f1, f2, f3, !mirror);
        // walls where a neighbour is empty: from the near skin to the far skin
        const edges: [number, number, number, number, boolean][] = [];
        if (j === 0 || !occA[(j - 1) * cols + i]) edges.push([i, j, i + 1, j, true]);
        if (j === rows - 1 || !occA[(j + 1) * cols + i]) edges.push([i, j + 1, i + 1, j + 1, false]);
        if (i === 0 || !occA[j * cols + i - 1]) edges.push([i, j, i, j + 1, false]);
        if (i === cols - 1 || !occA[j * cols + i + 1]) edges.push([i + 1, j, i + 1, j + 1, true]);
        for (const [ia, ja, ib, jb, f] of edges) {
          const cell: [number, number] = [i, j];
          const a = vert(wall, ia, ja, 1, cell), b = vert(wall, ib, jb, 1, cell), c = vert(wall, ib, jb, -1, cell), d = vert(wall, ia, ja, -1, cell);
          quad(wall, a, b, c, d, f !== mirror);
        }
      }
    }
    const toPart = (g: ReturnType<typeof mk>, partName: string, material: number): GlbPartSpec => {
      const positions = new Float32Array(g.pos);
      const indices = new Uint32Array(g.idx);
      const normals = new Float32Array(positions.length);
      for (let t = 0; t < indices.length; t += 3) {
        const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3];
        const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
        const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz2 = positions[c + 2] - positions[a + 2];
        const nx2 = uy * vz2 - uz * vy, ny2 = uz * vx - ux * vz2, nz2 = ux * vy - uy * vx;
        for (const v of [a, b, c]) { normals[v] += nx2; normals[v + 1] += ny2; normals[v + 2] += nz2; }
      }
      for (let v = 0; v < normals.length; v += 3) {
        const l = Math.hypot(normals[v], normals[v + 1], normals[v + 2]) || 1;
        normals[v] /= l; normals[v + 1] /= l; normals[v + 2] /= l;
      }
      const colors = new Float32Array(positions.length);
      for (let v = 0; v < colors.length; v += 3) { colors[v] = lin[0]; colors[v + 1] = lin[1]; colors[v + 2] = lin[2]; }
      return { name: partName, positions, normals, colors, indices, ...(textured ? { uvs: new Float32Array(g.uv) } : {}), material };
    };
    parts.push(toPart(near, `${name}_NEAR`, nearMat), toPart(far, `${name}_FAR`, farMat), toPart(wall, `${name}_EDGES`, wallMat));
  };

  const materials: GlbMaterialSpec[] = [
    { name: 'twin-livery-depth', baseColor: [1, 1, 1, 1], metallic: 0.05, roughness: 0.62, texture: 0 },
    { name: 'depth-far-side', baseColor: [1, 1, 1, 1], metallic: 0.05, roughness: 0.7, texture: 1 },
    { name: 'depth-edges', baseColor: [1, 1, 1, 1], metallic: 0.05, roughness: 0.7, texture: 0 },
    { name: 'depth-underwater', baseColor: [1, 1, 1, 1], metallic: 0.02, roughness: 0.85 },
  ];
  buildSolid('DEPTH_SHIP', nx, ny, occ, hbs, (j) => j * cy, 0, 1, 2, true, [255, 255, 255]);
  buildSolid('DEPTH_UNDERWATER', nx, nu, occU, hbU, (u) => -u * (T / nu), 3, 3, 3, false, [122, 42, 36]);

  const near = { width: PW, height: plane.height, rgba: plane.rgba };
  const far = boxBlur(near, Math.max(4, Math.round(PW / 120)));
  const triangleCount = parts.reduce((n, p) => n + p.indices.length / 3, 0);
  const provenance: TwinPartProvenance[] = [
    { part: 'hull', source: 'official-record', detail: 'length, beam and draft' },
    { part: 'hull', source: 'photo-measured', detail: `outline from the vessel mask (U²-Net-p, checked against the depth map); side shell and bow flare from the Depth Anything depth map (${scaleFrom === 'hull-slope' ? 'scale from the hull’s slope along the ship' : 'scale from the centreline structures'})` },
    { part: 'superstructure', source: 'photo-measured', detail: 'every deck, house, funnel and mast at its own distance inboard, read from the depth map' },
    { part: 'livery', source: 'photo-measured', detail: 'the photo itself on the photographed side' },
    { part: 'livery', source: 'naval-rule', detail: 'far side: the photographed side mirrored (ships are symmetric), lettering softened' },
    { part: 'hull', source: 'naval-rule', detail: 'underwater body: waterline breadth carried to the draft, forefoot and stern cut-up, antifouling colour' },
    { part: 'camera', source: view.source === 'ship-proportions' ? 'naval-rule' : 'photo-measured', detail: view.detail },
  ];
  return {
    parts,
    materials,
    images: [near, far],
    provenance,
    view,
    bowSide: prof0.bowSide,
    stats: { triangleCount, topHeight, deckHeight, metresPerDisparity: alpha, scaleFrom },
  };
}
