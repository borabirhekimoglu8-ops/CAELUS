/**
 * Depth twin: a ship rebuilt from its photos with per-pixel depth.
 *
 *   photo(s) ─► U²-Net-p vessel mask + Depth Anything V2 relative depth (both run in the browser)
 *         ─► camera angle (which end is nearer comes from the depth itself)
 *         ─► photographed side unfolded to a true side elevation (src/naval/inapp3d/photoView.ts)
 *         ─► for every point of the ship: how far inboard of the side shell it stands, from its depth
 *         ─► solid ship at the official LOA / beam / draft: each side from its own photo when one exists
 *            (starboard from a bow-right shot, port from a bow-left one), otherwise mirrored
 *
 * Nothing is drawn from a template: the outline comes from the mask, the setbacks of decks, the
 * superstructure, funnel and masts from the depth, the skin from the photo. By default the depth is
 * read as a ship is built (src/naval/depth/structuredRelief.ts): the side shell on clean waterlines at
 * the official beam, houses and funnel as a few flat-sided blocks with sharp steps between them, masts
 * as slim posts. Only what no photo shows (a side nobody photographed, the hull under water, the
 * shell's lines) follows naval rules, and is labelled so.
 */
import type { RawRgbaImage } from '../silhouetteExtractor';
import { isCatamaranType, prepareProfile, type PreparedProfile } from '../inapp3d/profileReconstruction';
import { deckBreadthFraction, estimatePhotoView, rectifyProfile, type PhotoView } from '../inapp3d/photoView';
import type { GlbMaterialSpec, GlbPartSpec } from '../twin/multiPartGlbWriter';
import type { TwinPartProvenance } from '../twin/twinBuilder';
import { structureHalfBreadths } from './structuredRelief';

export interface DepthPhoto {
  image: RawRgbaImage;
  /** Vessel mask, 0..1 per pixel. */
  mask: Float32Array;
  /** Relative inverse depth per pixel (larger = nearer), as Depth Anything returns it. */
  depth: Float32Array;
  bowSide?: 'auto' | 'left' | 'right';
  /** CAELUS Core vision agent's reading of the camera, when it ran. */
  viewHint?: { yawDeg: number; confidence: number } | null;
  /** Who took the photo and its licence, shown with the part it skins (photos found by the agent). */
  credit?: string;
}

export interface DepthReliefInput extends DepthPhoto {
  loaMeters: number;
  beamMeters: number;
  draftMeters: number;
  vesselType?: string | null;
  /** More photos of the SAME ship (other side, other angle): each side is skinned from its own photo. */
  extraPhotos?: DepthPhoto[];
  /** Build the ship from clean waterlines, flat-sided blocks and posts (default), or keep the raw
   * per-cell depth relief (`false`). */
  structured?: boolean;
}

export interface DepthRelief {
  parts: GlbPartSpec[];
  materials: GlbMaterialSpec[];
  /** Textures: per photo used, the unfolded photo and a softened copy (for a mirrored side). */
  images: RawRgbaImage[];
  provenance: TwinPartProvenance[];
  /** Camera of the lead photo (the one closest to a true side view). */
  view: PhotoView;
  bowSide: 'left' | 'right';
  stats: {
    triangleCount: number;
    topHeight: number;
    deckHeight: number;
    metresPerDisparity: number;
    scaleFrom: 'hull-slope' | 'centreline-structures';
    /** Photos that shaped or skinned the model. */
    photosUsed: number;
    /** Sides (starboard, port) skinned from a photo of that side; 1 means the other side is mirrored. */
    sidesPhotographed: number;
    /** Share of the far side's surface skinned from its own photo, 0..1. */
    farSideFromPhoto: number;
    /** Flat superstructure levels the near side was built from (0 for the raw relief). */
    structureLevels: number;
    /** Masts and posts found on the near side. */
    posts: number;
  };
}

const MIN_HALF_BREADTH = 0.2;
/** Another photo must match the main photo this well: superstructure overlap (cells in both / either) and
 * station-by-station height (MAX_PROFILE_ERROR of the ship's height brings it down to the threshold). On the
 * 13-photo corpus, other ships score at most 0.51; a simulated other-side view of the same ship 0.53 to 0.87. */
const MIN_OUTLINE_AGREEMENT = 0.55;
const MAX_PROFILE_ERROR = 0.08;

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

interface Grid { nx: number; ny: number; cx: number; cy: number }

/** One photo measured on the ship's own grid (x from the stern, y from the waterline, metres). */
interface SideMeasure {
  bowSide: 'left' | 'right';
  /** Sign of z the photographed side lies on: +1 starboard (bow right in the photo), -1 port. */
  zSign: 1 | -1;
  view: PhotoView;
  plane: RawRgbaImage;
  xMin: number;
  yWL: number;
  mppX: number;
  mppY: number;
  occ: Uint8Array;
  hb: Float32Array;
  topHeight: number;
  hullRows: number;
  alpha: number;
  scaleFrom: 'hull-slope' | 'centreline-structures';
  grid: Grid;
}

function measureSide(photo: DepthPhoto, L: number, B: number, vesselType: string | null | undefined, gridIn?: Grid): SideMeasure {
  const catamaran = isCatamaranType(vesselType);
  const { width: W0, height: H0 } = photo.image;
  if (photo.depth.length !== W0 * H0) throw new Error('DEPTH_SIZE_MISMATCH');

  // 1. the photo and its depth through the same un-skew / bow-right mirror
  const dImg = depthAsImage(photo.depth, photo.mask, W0, H0);
  const prepare = (side: 'auto' | 'left' | 'right') => {
    const p = prepareProfile(photo.image, photo.mask, side, 'right', L, { catamaran });
    return { p, d: prepareProfile(dImg.img, photo.mask, p.bowSide, 'right', L, { catamaran }) };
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
  let { p: prof0, d: dprof0 } = prepare(photo.bowSide ?? 'auto');
  let nearerEndSign = endSlope(prof0, dprof0);
  let bowFromDepth = false;
  const steep = (pp: PreparedProfile) =>
    Math.abs(estimatePhotoView({ prof: pp, L, B, vesselType, hint: photo.viewHint ?? null }).yawRad) >= (35 * Math.PI) / 180;
  if ((photo.bowSide ?? 'auto') === 'auto' && nearerEndSign < 0 && !(photo.viewHint && photo.viewHint.yawDeg < 0) && steep(prof0)) {
    // A steep shot with the far end of the silhouette nearer: ship photos are taken of the bow
    // coming on, so the nearer end is the bow (the CAELUS Core reading or the user can say otherwise).
    ({ p: prof0, d: dprof0 } = prepare(prof0.bowSide === 'right' ? 'left' : 'right'));
    nearerEndSign = endSlope(prof0, dprof0);
    bowFromDepth = true;
  }
  const hint = photo.viewHint ?? (nearerEndSign !== 0 ? { yawDeg: 30 * nearerEndSign, confidence: 0.3 } : null);
  let view = estimatePhotoView({ prof: prof0, L, B, vesselType, hint });
  if (view.yawRad !== 0 && nearerEndSign !== 0 && Math.sign(view.yawRad) !== nearerEndSign) {
    // the depth says which end is nearer; it outranks a default
    view = { ...view, yawRad: -view.yawRad, detail: view.detail.replace(/from the (bow|stern) quarter/, `from the ${nearerEndSign > 0 ? 'bow' : 'stern'} quarter`) };
  }
  view = { ...view, detail: `${view.detail}; nearer end read from the depth map${bowFromDepth ? ', bow taken as the nearer end' : ''}` };

  // 2. unfold to a true side elevation
  const prof = view.yawRad !== 0 ? rectifyProfile(prof0, view.yawRad, L, B, view.heightScale ?? 1) : prof0;
  const dprof = view.yawRad !== 0 ? rectifyProfile(dprof0, view.yawRad, L, B, view.heightScale ?? 1) : dprof0;
  const { plane, xMin, yWL, mppX, mppY } = prof;
  const PW = plane.width;
  const topHeight = (yWL - prof.yTop) * mppY;

  // 3. grid over the ship: x from the stern (0) to the bow (L), y from the waterline up
  const nxOwn = Math.max(60, Math.min(360, prof.lengthPx));
  const grid: Grid = gridIn ?? (() => {
    const cx = L / nxOwn;
    const cy = Math.max(cx * 0.75, mppY);
    return { nx: nxOwn, cx, cy, ny: Math.max(4, Math.ceil(topHeight / cy)) };
  })();
  const { nx, ny, cx, cy } = grid;
  const pxOf = (xm: number) => Math.max(0, Math.min(PW - 1, Math.round(xMin + xm / mppX)));
  const pyOf = (ym: number) => Math.round(yWL - ym / mppY);
  const occ = new Uint8Array(nx * ny);
  const disp = new Float32Array(nx * ny);
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      const px = pxOf((i + 0.5) * cx), py = pyOf((j + 0.5) * cy);
      if (py < 0 || py >= plane.height) continue;
      const k = py * PW + px;
      if (plane.soft[k] >= 0.5) {
        occ[j * nx + i] = 1;
        disp[j * nx + i] = dAt(dprof, px, py);
      }
    }
  }

  // 4. the side shell's depth per station (nearest surface in the hull band), as a line along the ship
  const hullRows = Math.max(2, Math.round((0.22 * topHeight) / cy));
  const shellX: number[] = [], shellD: number[] = [];
  for (let i = 0; i < nx; i++) {
    let best = -Infinity;
    for (let j = 0; j < Math.min(ny, hullRows); j++) if (occ[j * nx + i]) best = Math.max(best, disp[j * nx + i]);
    const s = (i + 0.5) / nx;
    if (best > -Infinity && s > 0.15 && s < 0.75) { shellX.push(s * L); shellD.push(best); }
  }
  const shellLine = robustLine(shellX, shellD);
  const shellAt = (i: number) => shellLine.a + shellLine.b * (i + 0.5) * cx;

  // 5. metres per disparity unit: from the hull's slope along the ship when the photo is angled,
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

  // 6. half-breadth of every cell: the hull's half-breadth at that station less how far inboard it stands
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
  return {
    bowSide: prof0.bowSide,
    zSign: prof0.bowSide === 'left' ? -1 : 1,
    view,
    plane: { width: PW, height: plane.height, rgba: plane.rgba },
    xMin,
    yWL,
    mppX,
    mppY,
    occ,
    hb: hbs,
    topHeight,
    hullRows,
    alpha,
    scaleFrom,
    grid,
  };
}

export function buildDepthRelief(input: DepthReliefInput): DepthRelief {
  const L = Math.max(5, input.loaMeters);
  const B = Math.max(1, input.beamMeters);
  const T = Math.max(0.3, input.draftMeters);

  // 1. the main photo leads (outline, grid, deck, its own side); more photos of the ship only skin and
  // shape the side the main photo cannot see, and only when their outline agrees with it
  const lead = measureSide(input, L, B, input.vesselType);
  const { nx, ny, cx, cy } = lead.grid;
  const occ = lead.occ;
  // agreement of two outlines: the superstructure above the hull band (the hull itself looks alike on
  // most ships) and the height of the ship station by station
  const agreement = (m: SideMeasure) => {
    let both = 0, either = 0, err = 0, n = 0;
    for (let i = 0; i < nx; i++) {
      let ta = 0, tb = 0;
      for (let j = 0; j < ny; j++) {
        const k = j * nx + i;
        if (occ[k]) ta = j + 1;
        if (m.occ[k]) tb = j + 1;
        if (j < lead.hullRows) continue;
        if (occ[k] && m.occ[k]) both++;
        if (occ[k] || m.occ[k]) either++;
      }
      if (ta || tb) { err += Math.abs(ta - tb); n++; }
    }
    const upperIoU = either ? both / either : 0;
    const profileErr = n ? (err / n) * cy / Math.max(1, lead.topHeight) : 1;
    return Math.min(upperIoU, 1 - profileErr / MAX_PROFILE_ERROR * (1 - MIN_OUTLINE_AGREEMENT));
  };
  let other: SideMeasure | null = null, otherAgreement = 0, otherCredit: string | undefined;
  for (const extra of input.extraPhotos ?? []) {
    let m: SideMeasure;
    try {
      m = measureSide(extra, L, B, input.vesselType, lead.grid);
    } catch {
      continue; // a photo that cannot be measured (no ship found, size mismatch) adds nothing
    }
    if (m.zSign === lead.zSign) continue; // the same side as the main photo: the main photo wins
    const a = agreement(m);
    if (a >= MIN_OUTLINE_AGREEMENT && a > otherAgreement) { other = m; otherAgreement = a; otherCredit = extra.credit; }
  }
  // 2. per side (z > 0 starboard, z < 0 port): the photo of that side, when there is one
  const src: Record<1 | -1, SideMeasure | null> = { 1: null, [-1]: null } as Record<1 | -1, SideMeasure | null>;
  src[lead.zSign] = lead;
  if (other) src[other.zSign] = other;
  const covers = (m: SideMeasure | null, k: number): m is SideMeasure => Boolean(m && m.occ[k]);
  // half-breadth per side: its own photo where it sees the cell, else the other side's (mirrored)
  const hbSide = (z: 1 | -1) => {
    const out = new Float32Array(nx * ny);
    for (let k = 0; k < nx * ny; k++) {
      if (!occ[k]) continue;
      const own = src[z], opp = src[(-z) as 1 | -1];
      out[k] = covers(own, k) ? own.hb[k] : covers(opp, k) ? opp.hb[k] : lead.hb[k];
    }
    return out;
  };
  const hbBySide: Record<1 | -1, Float32Array> = { 1: hbSide(1), [-1]: hbSide(-1) } as Record<1 | -1, Float32Array>;
  const topHeight = lead.topHeight;
  const hullRows = lead.hullRows;

  // deck: first row amidships where the half-breadth steps in from the hull
  let deckRows = hullRows;
  for (let j = 1; j < ny; j++) {
    const mids: number[] = [];
    for (let i = Math.round(nx * 0.3); i < Math.round(nx * 0.7); i++) if (occ[j * nx + i]) mids.push(lead.hb[j * nx + i]);
    if (mids.length < nx * 0.2 || quantile(mids, 0.5) < 0.8 * (B / 2)) { deckRows = j; break; }
  }
  const deckHeight = deckRows * cy;

  // clean waterlines, flat-sided blocks and posts in place of the raw per-cell depth
  const structured = input.structured !== false;
  const groupBySide: Record<1 | -1, Int16Array> | null = structured ? ({} as Record<1 | -1, Int16Array>) : null;
  let structureLevels = 0, posts = 0;
  if (groupBySide) {
    for (const z of [1, -1] as const) {
      const st = structureHalfBreadths({ occ, hb: hbBySide[z], nx, ny, cx, beam: B, deckRows });
      hbBySide[z] = st.hb;
      groupBySide[z] = st.group;
      if (z === lead.zSign) { structureLevels = st.levels.length; posts = st.posts; }
    }
  }

  // 3. under water (naval rule): each side's waterline breadth carried down to the draft, finer towards the keel
  const nu = Math.max(2, Math.ceil(T / cy));
  const occU = new Uint8Array(nx * nu);
  const hbU: Record<1 | -1, Float32Array> = { 1: new Float32Array(nx * nu), [-1]: new Float32Array(nx * nu) } as Record<1 | -1, Float32Array>;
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
      for (const z of [1, -1] as const) hbU[z][u * nx + i] = Math.max(MIN_HALF_BREADTH, hbBySide[z][j0 * nx + i] * (1 - 0.35 * depthFrac * depthFrac));
    }
  }

  // 4. textures and materials: per photo used, the photo and a softened copy for a mirrored side
  const used: SideMeasure[] = [lead];
  for (const z of [1, -1] as const) if (src[z] && !used.includes(src[z]!)) used.push(src[z]!);
  const images: RawRgbaImage[] = [];
  const materials: GlbMaterialSpec[] = [];
  const sharpMat = new Map<SideMeasure, number>(), softMat = new Map<SideMeasure, number>();
  used.forEach((m, u) => {
    images.push(m.plane, boxBlur(m.plane, Math.max(4, Math.round(m.plane.width / 120))));
    sharpMat.set(m, materials.length);
    materials.push({ name: u === 0 ? 'twin-livery-depth' : `twin-livery-depth-${u + 1}`, baseColor: [1, 1, 1, 1], metallic: 0.05, roughness: 0.62, texture: 2 * u });
    softMat.set(m, materials.length);
    materials.push({ name: u === 0 ? 'depth-far-side' : `depth-far-side-${u + 1}`, baseColor: [1, 1, 1, 1], metallic: 0.05, roughness: 0.7, texture: 2 * u + 1 });
  });
  const edgesMat = materials.length;
  materials.push({ name: 'depth-edges', baseColor: [1, 1, 1, 1], metallic: 0.05, roughness: 0.7, texture: 0, doubleSided: true });
  const underwaterMat = materials.length;
  materials.push({ name: 'depth-underwater', baseColor: [1, 1, 1, 1], metallic: 0.02, roughness: 0.85 });

  // 5. mesh: a skin on each side and walls where the ship ends
  const parts: GlbPartSpec[] = [];
  const nearZ = lead.zSign;
  const uvAt = (m: SideMeasure, fi: number, y: number) => [
    Math.max(0, Math.min(1, (m.xMin + (fi * cx) / m.mppX) / m.plane.width)),
    Math.max(0, Math.min(1, (m.yWL - Math.max(0, y) / m.mppY) / m.plane.height)),
  ];
  type Geo = { pos: number[]; uv: number[]; idx: number[] };
  let farCells = 0, farPhotoCells = 0;
  const buildSolid = (
    name: string,
    cols: number,
    rows: number,
    occA: Uint8Array,
    hbA: Record<1 | -1, Float32Array>,
    yOf: (j: number) => number,
    textured: boolean,
    color: [number, number, number],
    groups: Record<1 | -1, Int16Array> | null = null
  ) => {
    const vzOf = (z: 1 | -1) => {
      const vz = new Float32Array((cols + 1) * (rows + 1));
      for (let j = 0; j <= rows; j++) {
        for (let i = 0; i <= cols; i++) {
          let s = 0, n = 0;
          for (const [di, dj] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) {
            const ii = i + di, jj = j + dj;
            if (ii >= 0 && ii < cols && jj >= 0 && jj < rows && occA[jj * cols + ii]) { s += hbA[z][jj * cols + ii]; n++; }
          }
          vz[j * (cols + 1) + i] = n ? s / n : 0;
        }
      }
      return vz;
    };
    const vz: Record<1 | -1, Float32Array> = { 1: vzOf(1), [-1]: vzOf(-1) } as Record<1 | -1, Float32Array>;
    const lin = color.map(srgbToLinear) as [number, number, number];
    // one geometry bucket per (part name, material)
    const buckets = new Map<string, { geo: Geo; material: number }>();
    const bucket = (partName: string, material: number) => {
      let b = buckets.get(partName);
      if (!b) { b = { geo: { pos: [], uv: [], idx: [] }, material }; buckets.set(partName, b); }
      return b.geo;
    };
    // a corner's half-breadth for a cell of group gc: the mean over the cells at that corner in the same
    // group, so a block stays flat and two groups meet at a sharp step (raw relief: every cell at the corner)
    const cornerHb = (z: 1 | -1, i: number, j: number, gc: number) => {
      if (!groups) return vz[z][j * (cols + 1) + i];
      let s = 0, n = 0;
      for (const [di, dj] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) {
        const ii = i + di, jj = j + dj;
        if (ii >= 0 && ii < cols && jj >= 0 && jj < rows && occA[jj * cols + ii] && groups[z][jj * cols + ii] === gc) { s += hbA[z][jj * cols + ii]; n++; }
      }
      return n ? s / n : vz[z][j * (cols + 1) + i];
    };
    const groupOf = (z: 1 | -1, k: number) => (groups ? groups[z][k] : 0);
    const vertAt = (g: Geo, i: number, j: number, zv: number, uv: number[]) => {
      g.pos.push(i * cx - L / 2, yOf(j), zv);
      g.uv.push(uv[0], uv[1]);
      return g.pos.length / 3 - 1;
    };
    const vert = (g: Geo, i: number, j: number, z: 1 | -1, uv: number[], gc = 0) => vertAt(g, i, j, cornerHb(z, i, j, gc) * z, uv);
    const quad = (g: Geo, a: number, b: number, c: number, d: number, flip: boolean) => {
      if (flip) g.idx.push(a, c, b, a, d, c);
      else g.idx.push(a, b, c, a, c, d);
    };
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const k = j * cols + i;
        if (!occA[k]) continue;
        for (const z of [1, -1] as const) {
          // which photo skins this cell on this side: its own photo where it sees the cell, else the
          // other side's photo mirrored (softened), else the lead photo mirrored
          const own = src[z], opp = src[(-z) as 1 | -1];
          const fromOwn = textured && covers(own, k);
          const m: SideMeasure = fromOwn ? own! : textured && covers(opp, k) ? opp! : lead;
          const material = !textured ? underwaterMat : fromOwn ? sharpMat.get(m)! : softMat.get(m) ?? softMat.get(lead)!;
          const side = z === nearZ ? 'NEAR' : 'FAR';
          if (textured && z !== nearZ) { farCells++; if (fromOwn) farPhotoCells++; }
          const u = used.indexOf(m);
          // the lead photo on its own side, and mirrored on the other, keep the plain part names
          const plain = m === lead && fromOwn === (z === nearZ);
          const partName = !textured || plain ? `${name}_${side}` : `${name}_${side}_P${u + 1}${fromOwn ? '' : 'M'}`;
          const g = bucket(partName, material);
          const uv = (fi: number, fj: number) => uvAt(m, fi, yOf(fj));
          const gc = groupOf(z, k);
          const v0 = vert(g, i, j, z, uv(i, j), gc), v1 = vert(g, i + 1, j, z, uv(i + 1, j), gc);
          const v2 = vert(g, i + 1, j + 1, z, uv(i + 1, j + 1), gc), v3 = vert(g, i, j + 1, z, uv(i, j + 1), gc);
          quad(g, v0, v1, v2, v3, z < 0);
          // a sharp step where this cell's group meets its right or upper neighbour's (deck edges,
          // house fronts, the funnel's sides): a face from one group's surface to the other's
          if (groups) {
            const steps = bucket(`${name}_STEPS`, edgesMat);
            const stepUv = uvAt(lead, i + 0.5, yOf(j + 0.5));
            for (const [ni, nj, ea, eb] of [
              [i + 1, j, [i + 1, j], [i + 1, j + 1]],
              [i, j + 1, [i, j + 1], [i + 1, j + 1]],
            ] as [number, number, [number, number], [number, number]][]) {
              if (ni >= cols || nj >= rows) continue;
              const kn = nj * cols + ni;
              if (!occA[kn]) continue;
              const gn = groupOf(z, kn);
              if (gn === gc) continue;
              const a = vertAt(steps, ea[0], ea[1], cornerHb(z, ea[0], ea[1], gc) * z, stepUv);
              const b = vertAt(steps, eb[0], eb[1], cornerHb(z, eb[0], eb[1], gc) * z, stepUv);
              const c = vertAt(steps, eb[0], eb[1], cornerHb(z, eb[0], eb[1], gn) * z, stepUv);
              const d = vertAt(steps, ea[0], ea[1], cornerHb(z, ea[0], ea[1], gn) * z, stepUv);
              quad(steps, a, b, c, d, z < 0);
            }
          }
        }
        // walls where a neighbour is empty: from the starboard skin to the port skin
        const wall = bucket(`${name}_EDGES`, textured ? edgesMat : underwaterMat);
        const edges: [number, number, number, number, boolean][] = [];
        if (j === 0 || !occA[(j - 1) * cols + i]) edges.push([i, j, i + 1, j, true]);
        if (j === rows - 1 || !occA[(j + 1) * cols + i]) edges.push([i, j + 1, i + 1, j + 1, false]);
        if (i === 0 || !occA[j * cols + i - 1]) edges.push([i, j, i, j + 1, false]);
        if (i === cols - 1 || !occA[j * cols + i + 1]) edges.push([i + 1, j, i + 1, j + 1, true]);
        // walls take the colour of the cell they close (the silhouette edge itself is sky or water)
        const cellUv = uvAt(lead, i + 0.5, yOf(j + 0.5));
        for (const [ia, ja, ib, jb, f] of edges) {
          const a = vert(wall, ia, ja, 1, cellUv, groupOf(1, k)), b = vert(wall, ib, jb, 1, cellUv, groupOf(1, k));
          const c = vert(wall, ib, jb, -1, cellUv, groupOf(-1, k)), d = vert(wall, ia, ja, -1, cellUv, groupOf(-1, k));
          quad(wall, a, b, c, d, f);
        }
      }
    }
    const toPart = (g: Geo, partName: string, material: number): GlbPartSpec => {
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
    for (const [partName, b] of buckets) parts.push(toPart(b.geo, partName, b.material));
  };
  buildSolid('DEPTH_SHIP', nx, ny, occ, hbBySide, (j) => j * cy, true, [255, 255, 255], groupBySide);
  buildSolid('DEPTH_UNDERWATER', nx, nu, occU, hbU, (u) => -u * (T / nu), false, [122, 42, 36]);

  const triangleCount = parts.reduce((n, p) => n + p.indices.length / 3, 0);
  const farSideFromPhoto = farCells ? farPhotoCells / farCells : 0;
  const sidesPhotographed = 1 + (farSideFromPhoto > 0 ? 1 : 0);
  const sideName = (z: number) => (z > 0 ? 'starboard' : 'port');
  const provenance: TwinPartProvenance[] = [
    { part: 'hull', source: 'official-record', detail: 'length, beam and draft' },
    structured
      ? { part: 'hull', source: 'photo-measured', detail: 'outline from the vessel mask (U²-Net-p, checked against the depth map)' }
      : { part: 'hull', source: 'photo-measured', detail: `outline from the vessel mask (U²-Net-p, checked against the depth map); side shell and bow flare from the Depth Anything depth map (${lead.scaleFrom === 'hull-slope' ? 'scale from the hull’s slope along the ship' : 'scale from the centreline structures'})` },
    ...(structured
      ? [
          { part: 'hull', source: 'naval-rule', detail: 'side shell: clean waterlines at the official beam (the depth map is too noisy for the shell itself)' } as TwinPartProvenance,
          { part: 'superstructure', source: 'photo-measured', detail: `houses, bridge and funnel as ${structureLevels} flat-sided block level${structureLevels === 1 ? '' : 's'} at the distances inboard read from the depth map (${lead.scaleFrom === 'hull-slope' ? 'scale from the hull’s slope along the ship' : 'scale from the centreline structures'})${posts ? `; ${posts} mast${posts === 1 ? '' : 's'} or post${posts === 1 ? '' : 's'} as slim posts` : ''}` } as TwinPartProvenance,
        ]
      : [{ part: 'superstructure', source: 'photo-measured', detail: 'every deck, house, funnel and mast at its own distance inboard, read from the depth map' } as TwinPartProvenance]),
    { part: 'livery', source: 'photo-measured', detail: `${sideName(nearZ)} side: the photo itself` },
  ];
  if (farSideFromPhoto > 0) {
    provenance.push({ part: 'livery', source: 'photo-measured', detail: `${sideName(-nearZ)} side: its own photo and depth (${Math.round(farSideFromPhoto * 100)}% of that side${otherCredit ? `; ${otherCredit}` : ''})` });
  }
  if (farSideFromPhoto < 0.999) {
    provenance.push({ part: 'livery', source: 'naval-rule', detail: `${sideName(-nearZ)} side${farSideFromPhoto > 0 ? ', where no photo of it shows' : ''}: the photographed side mirrored (ships are symmetric), lettering softened` });
  }
  if (other) {
    provenance.push({ part: 'camera', source: 'photo-measured', detail: `${used.length} photos of the ship combined; the main photo sets the outline, the other photo's outline agrees with it (${Math.round(otherAgreement * 100)}%)` });
  }
  provenance.push(
    { part: 'hull', source: 'naval-rule', detail: 'underwater body: waterline breadth carried to the draft, forefoot and stern cut-up, antifouling colour' },
    { part: 'camera', source: lead.view.source === 'ship-proportions' ? 'naval-rule' : 'photo-measured', detail: lead.view.detail }
  );
  return {
    parts,
    materials,
    images,
    provenance,
    view: lead.view,
    bowSide: lead.bowSide,
    stats: {
      triangleCount,
      topHeight,
      deckHeight,
      metresPerDisparity: lead.alpha,
      scaleFrom: lead.scaleFrom,
      photosUsed: used.length,
      sidesPhotographed,
      farSideFromPhoto,
      structureLevels,
      posts,
    },
  };
}
