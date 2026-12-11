/**
 * Photo-true vessel reconstruction from ONE photo, entirely in the app.
 *
 * Input: the photo, a soft vessel mask (U²-Net) and the ship's official LOA, beam and draft.
 * Output: a closed, textured triangle mesh whose side view IS the photographed silhouette, scaled to the
 * official dimensions, with the photo itself projected on both sides.
 *
 *  1. Mask cleanup: threshold, keep the hull's connected component and the structures attached to it.
 *  2. Waterline: robust line fit to the bottom edge of the hull, then the photo is de-skewed so the
 *     waterline is horizontal (handles slightly angled and 3/4 shots).
 *  3. Bow side: the end with the larger stem rake (and the lower freeboard) is the bow; the photo is
 *     mirrored so the bow is always at +X.
 *  4. Cross-section: every masked cell of a ~256-column grid gets a half-width. Hull cells follow a ship
 *     waterplane (transom aft, fine entry forward) at the official beam, down to the official draft;
 *     structures above the main deck (found from the forecastle freeboard) are inset from the shell;
 *     a structure much shorter than what it stands on (funnel, mast, radar post) keeps a cross-section
 *     in proportion to its length in the photo.
 *  5. Solid: photo-textured side sheets at ±half-width, crisp risers where a deck steps in, and walls along
 *     the sub-pixel silhouette (decks, roofs, stem, transom) coloured from just inside the outline.
 *     UVs map each vertex to its pixel in the photo (the far side uses the other-side photo when given).
 *
 * glTF frame: X = length (stern −LOA/2 … bow +LOA/2), Y = up (waterline y = 0), Z = beam.
 */
import type { RawRgbaImage } from '../silhouetteExtractor';

export interface ProfileReconstructionInput {
  image: RawRgbaImage;
  /** Soft vessel mask, `width * height` values in 0..1. */
  mask: Float32Array;
  loaMeters: number;
  beamMeters: number;
  draftMeters: number;
  /** Which side of the photo the bow is on; `auto` detects it from the stem rake. */
  bowSide?: 'auto' | 'left' | 'right';
  /** Grid columns along the length (mesh resolution). */
  gridColumns?: number;
  /** Optional photo of the ship's other side: textures the far (−Z) side instead of a mirror image. */
  otherSide?: { image: RawRgbaImage; mask: Float32Array };
}

export interface ProfileReconstructionStats {
  bowSide: 'left' | 'right';
  bowSideDetected: boolean;
  bowCues: BowCues;
  deskewDegrees: number;
  metersPerPixelX: number;
  metersPerPixelY: number;
  heightAboveWaterlineMeters: number;
  vertexCount: number;
  triangleCount: number;
  maskCoverage: number;
  gridColumns: number;
  gridRowsAboveWater: number;
  gridRowsBelowWater: number;
  /** True when a photo of the other side textured the far side. */
  otherSideUsed: boolean;
}

export interface ReconstructedVesselMesh {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  texture: RawRgbaImage;
  stats: ProfileReconstructionStats;
}

export class VesselReconstructionError extends Error {
  constructor(public readonly code: string) {
    super(code);
    this.name = 'VesselReconstructionError';
  }
}

const MAX_DESKEW_RAD = (20 * Math.PI) / 180;

// ---------------------------------------------------------------- mask helpers

function binarize(mask: Float32Array, threshold = 0.6): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) out[i] = mask[i] >= threshold ? 1 : 0;
  return out;
}

interface Component {
  label: number;
  area: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function labelComponents(bin: Uint8Array, w: number, h: number): { labels: Int32Array; comps: Component[] } {
  const labels = new Int32Array(w * h);
  const comps: Component[] = [];
  const stack = new Int32Array(w * h);
  let next = 1;
  for (let start = 0; start < bin.length; start++) {
    if (!bin[start] || labels[start]) continue;
    const c: Component = { label: next, area: 0, minX: w, maxX: -1, minY: h, maxY: -1 };
    let sp = 0;
    stack[sp++] = start;
    labels[start] = next;
    while (sp > 0) {
      const p = stack[--sp];
      const x = p % w;
      const y = (p - x) / w;
      c.area++;
      if (x < c.minX) c.minX = x;
      if (x > c.maxX) c.maxX = x;
      if (y < c.minY) c.minY = y;
      if (y > c.maxY) c.maxY = y;
      if (x > 0 && bin[p - 1] && !labels[p - 1]) { labels[p - 1] = next; stack[sp++] = p - 1; }
      if (x < w - 1 && bin[p + 1] && !labels[p + 1]) { labels[p + 1] = next; stack[sp++] = p + 1; }
      if (y > 0 && bin[p - w] && !labels[p - w]) { labels[p - w] = next; stack[sp++] = p - w; }
      if (y < h - 1 && bin[p + w] && !labels[p + w]) { labels[p + w] = next; stack[sp++] = p + w; }
    }
    comps.push(c);
    next++;
  }
  return { labels, comps };
}

/** Keeps the largest component (the hull) and sizeable pieces overlapping its bounding box. */
function keepVesselComponents(bin: Uint8Array, w: number, h: number): Uint8Array {
  const { labels, comps } = labelComponents(bin, w, h);
  if (comps.length === 0) return bin;
  const main = comps.reduce((a, b) => (b.area > a.area ? b : a));
  const keep = new Uint8Array(comps.length + 1);
  for (const c of comps) {
    const overlaps = c.maxX >= main.minX && c.minX <= main.maxX && c.maxY >= main.minY && c.minY <= main.maxY;
    if (c === main || (overlaps && c.area >= main.area * 0.004)) keep[c.label] = 1;
  }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = labels[i] && keep[labels[i]] ? 1 : 0;
  return out;
}

/** Soft mask restricted to the kept components (sub-threshold fringe is kept for sub-pixel edges). */
function softKept(soft: Float32Array, kept: Uint8Array, threshold = 0.6): Float32Array {
  const out = new Float32Array(soft.length);
  for (let i = 0; i < soft.length; i++) out[i] = kept[i] ? soft[i] : soft[i] >= threshold ? 0 : soft[i];
  return out;
}

function sampleSoft(plane: { width: number; height: number; soft: Float32Array }, x: number, y: number): number {
  const fx = Math.max(0, Math.min(plane.width - 1.001, x - 0.5));
  const fy = Math.max(0, Math.min(plane.height - 1.001, y - 0.5));
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const ax = fx - x0, ay = fy - y0;
  const w = plane.width;
  const s = plane.soft;
  return (
    (s[y0 * w + x0] * (1 - ax) + s[y0 * w + x0 + 1] * ax) * (1 - ay) +
    (s[(y0 + 1) * w + x0] * (1 - ax) + s[(y0 + 1) * w + x0 + 1] * ax) * ay
  );
}

function columnExtents(bin: Uint8Array, w: number, h: number): { top: Int32Array; bottom: Int32Array; count: Int32Array } {
  const top = new Int32Array(w).fill(-1);
  const bottom = new Int32Array(w).fill(-1);
  const count = new Int32Array(w);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (!bin[row + x]) continue;
      if (top[x] < 0) top[x] = y;
      bottom[x] = y;
      count[x]++;
    }
  }
  return { top, bottom, count };
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Robust line fit y = a + b·x (least squares with iterative outlier rejection). */
function robustLineFit(xs: number[], ys: number[]): { a: number; b: number } {
  let idx = xs.map((_, i) => i);
  let a = median(ys);
  let b = 0;
  for (let iter = 0; iter < 4 && idx.length >= 8; iter++) {
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (const i of idx) {
      sx += xs[i];
      sy += ys[i];
      sxx += xs[i] * xs[i];
      sxy += xs[i] * ys[i];
    }
    const n = idx.length;
    const den = n * sxx - sx * sx;
    if (Math.abs(den) < 1e-9) break;
    b = (n * sxy - sx * sy) / den;
    a = (sy - b * sx) / n;
    const res = idx.map((i) => Math.abs(ys[i] - (a + b * xs[i])));
    const mad = Math.max(1, median(res));
    idx = idx.filter((_, k) => res[k] <= 2.5 * mad);
  }
  return { a, b };
}

// ---------------------------------------------------------------- image transforms

export interface Plane {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  soft: Float32Array;
}

function rotatePlane(src: Plane, angle: number): Plane {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const W = Math.ceil(Math.abs(src.width * cos) + Math.abs(src.height * sin));
  const H = Math.ceil(Math.abs(src.width * sin) + Math.abs(src.height * cos));
  const rgba = new Uint8ClampedArray(W * H * 4);
  const soft = new Float32Array(W * H);
  const cx = src.width / 2, cy = src.height / 2, ncx = W / 2, ncy = H / 2;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // inverse map: rotate destination point back by -angle
      const dx = x + 0.5 - ncx, dy = y + 0.5 - ncy;
      const sxf = cos * dx + sin * dy + cx - 0.5;
      const syf = -sin * dx + cos * dy + cy - 0.5;
      if (sxf < 0 || syf < 0 || sxf > src.width - 1 || syf > src.height - 1) continue;
      const x0 = Math.floor(sxf), y0 = Math.floor(syf);
      const x1 = Math.min(src.width - 1, x0 + 1), y1 = Math.min(src.height - 1, y0 + 1);
      const ax = sxf - x0, ay = syf - y0;
      const w00 = (1 - ax) * (1 - ay), w10 = ax * (1 - ay), w01 = (1 - ax) * ay, w11 = ax * ay;
      const i00 = y0 * src.width + x0, i10 = y0 * src.width + x1, i01 = y1 * src.width + x0, i11 = y1 * src.width + x1;
      const o = y * W + x;
      soft[o] = src.soft[i00] * w00 + src.soft[i10] * w10 + src.soft[i01] * w01 + src.soft[i11] * w11;
      for (let c = 0; c < 4; c++) {
        rgba[o * 4 + c] =
          src.rgba[i00 * 4 + c] * w00 + src.rgba[i10 * 4 + c] * w10 + src.rgba[i01 * 4 + c] * w01 + src.rgba[i11 * 4 + c] * w11;
      }
    }
  }
  return { width: W, height: H, rgba, soft };
}

function mirrorPlane(src: Plane): Plane {
  const { width: W, height: H } = src;
  const rgba = new Uint8ClampedArray(src.rgba.length);
  const soft = new Float32Array(src.soft.length);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const s = y * W + x, d = y * W + (W - 1 - x);
      soft[d] = src.soft[s];
      rgba[d * 4] = src.rgba[s * 4];
      rgba[d * 4 + 1] = src.rgba[s * 4 + 1];
      rgba[d * 4 + 2] = src.rgba[s * 4 + 2];
      rgba[d * 4 + 3] = src.rgba[s * 4 + 3];
    }
  }
  return { width: W, height: H, rgba, soft };
}

// ---------------------------------------------------------------- hull form

/** Waterplane half-breadth fraction along the length (0 = stern, 1 = bow). */
export function waterplaneFraction(s: number): number {
  if (s < 0.1) return 0.8 + 0.2 * (s / 0.1);
  if (s <= 0.6) return 1;
  const u = Math.min(1, (s - 0.6) / 0.4);
  return Math.max(0.035, 1 - 0.965 * Math.pow(u, 1.9));
}

export interface BowCues {
  /** Stem rake difference (right minus left end lean, px per px of height). */
  rake: number;
  /** Superstructure mass offset (positive = mass on the left, i.e. aft is left). */
  mass: number;
  /** End bluntness difference (positive = the left end is the blunter one, i.e. the transom). */
  blunt: number;
  /**
   * Catamarans only: tunnel notch difference (left minus right, fraction of the length). Under a
   * catamaran's bow the far demi-hull and the sea under the wet-deck show as a recess in the end
   * contour, between the demi-hull bow below and the deck bow above; the stern has none.
   */
  tunnel?: number;
  score: number;
}

/**
 * Depth of the tunnel recess at one end of a catamaran: how far the contour at mid height (45–80 %
 * of the side) is set back from both the demi-hull bow below (15–40 %) and the deck bow above
 * (85–100 %). Zero when there is no recess.
 */
function tunnelRecess(
  bin: Uint8Array,
  width: number,
  xMin: number,
  xMax: number,
  yWL: number,
  sideH: number,
  fromLeft: boolean
): number {
  const extentAt = (f: number): number => {
    const y = Math.round(yWL - f * sideH);
    if (y < 0) return fromLeft ? xMax : xMin;
    const row = y * width;
    if (fromLeft) {
      for (let x = xMin; x <= xMax; x++) if (bin[row + x]) return xMax - x; // reach towards the left end
      return 0;
    }
    for (let x = xMax; x >= xMin; x--) if (bin[row + x]) return x - xMin;
    return 0;
  };
  const range = (a: number, b: number) => {
    const out: number[] = [];
    for (let f = a; f <= b + 1e-9; f += 0.05) out.push(extentAt(f));
    return out;
  };
  const low = Math.max(...range(0.15, 0.4));
  const mid = Math.min(...range(0.45, 0.8));
  const top = Math.max(...range(0.85, 1.0));
  return Math.max(0, Math.min(low - mid, top - mid));
}

/**
 * Which end is the bow. Two cues from the silhouette:
 *  - the stem leans forward with height much more than a transom does (rake);
 *  - accommodation, funnel and most superstructure mass sit aft of midships (mass).
 */
export function detectBowCues(
  bin: Uint8Array,
  width: number,
  ext: { top: Int32Array; bottom: Int32Array; count: Int32Array },
  xMin: number,
  xMax: number,
  yWL: number,
  opts: { catamaran?: boolean } = {}
): BowCues {
  const span = Math.max(1, xMax - xMin);
  const heights: number[] = [];
  for (let x = Math.round(xMin + span * 0.2); x <= Math.round(xMax - span * 0.2); x++) {
    if (ext.top[x] >= 0) heights.push(yWL - ext.top[x]);
  }
  heights.sort((a, b) => a - b);
  const hullH = Math.max(3, heights[Math.floor(heights.length * 0.15)] ?? 3);

  // Mass: centroid of the silhouette above the hull band.
  let m = 0, mx = 0;
  for (let x = xMin; x <= xMax; x++) {
    if (ext.top[x] < 0) continue;
    const sup = Math.max(0, yWL - ext.top[x] - hullH);
    m += sup;
    mx += sup * (x - xMin);
  }
  const mass = m > 0 ? 0.5 - mx / m / span : 0;

  // Rake: how far each end contour moves outward between 15% and 85% of the hull height.
  const endX = (y: number, fromLeft: boolean): number => {
    const row = y * width;
    if (fromLeft) {
      for (let x = xMin; x <= xMax; x++) if (bin[row + x]) return x;
      return xMax;
    }
    for (let x = xMax; x >= xMin; x--) if (bin[row + x]) return x;
    return xMin;
  };
  const lean = (fromLeft: boolean): number => {
    const ys: number[] = [];
    const xs: number[] = [];
    for (let f = 0.15; f <= 0.851; f += 0.05) {
      const y = Math.round(yWL - f * hullH);
      if (y < 0) continue;
      ys.push(f * hullH);
      xs.push(fromLeft ? xMin + span - endX(y, true) : endX(y, false));
    }
    if (ys.length < 3) return 0;
    const n = ys.length;
    const my = ys.reduce((a, b) => a + b, 0) / n;
    const mxx = xs.reduce((a, b) => a + b, 0) / n;
    let num = 0, den = 0;
    for (let i = 0; i < n; i++) {
      num += (ys[i] - my) * (xs[i] - mxx);
      den += (ys[i] - my) * (ys[i] - my);
    }
    return den > 0 ? num / den : 0;
  };
  const rake = lean(false) - lean(true);

  // Bluntness: a stem tapers to a point, a transom ends at (nearly) full height.
  const tip = Math.max(2, Math.round(span * 0.06));
  const meanCount = (a: number, b: number): number => {
    let s = 0, n = 0;
    for (let x = Math.max(xMin, a); x <= Math.min(xMax, b); x++) { s += ext.count[x]; n++; }
    return n ? s / n : 0;
  };
  const bluntness = (fromLeft: boolean): number => {
    const outer = fromLeft ? meanCount(xMin, xMin + tip) : meanCount(xMax - tip, xMax);
    const inner = fromLeft ? meanCount(xMin + tip, xMin + 2 * tip) : meanCount(xMax - 2 * tip, xMax - tip);
    return inner > 0 ? Math.min(1.5, outer / inner) : 0;
  };
  const blunt = bluntness(true) - bluntness(false);
  // Bluntness is reported but not scored: wave-piercers and wakes make it unreliable.
  if (opts.catamaran) {
    // The far demi-hull and the tunnel distort the low end contour, so the rake is unreliable; the
    // tunnel recess marks the bow instead.
    let yTop = yWL;
    for (let x = xMin; x <= xMax; x++) if (ext.top[x] >= 0 && ext.top[x] < yTop) yTop = ext.top[x];
    const sideH = 0.6 * (yWL - yTop);
    const tunnel = (tunnelRecess(bin, width, xMin, xMax, yWL, sideH, true) - tunnelRecess(bin, width, xMin, xMax, yWL, sideH, false)) / span;
    const score = -40 * tunnel + 2.2 * mass + 0.25 * Math.max(-1.5, Math.min(1.5, rake));
    return { rake, mass, blunt, tunnel, score };
  }
  const score = Math.max(-1.5, Math.min(1.5, rake)) + 2.2 * mass;
  return { rake, mass, blunt, score };
}

export interface PreparedProfile {
  plane: Plane;
  bin: Uint8Array;
  xMin: number;
  xMax: number;
  yTop: number;
  yWL: number;
  heightPx: number;
  lengthPx: number;
  mppX: number;
  mppY: number;
  shipPixels: number;
  angleRad: number;
  cues: BowCues;
  bowSide: 'left' | 'right';
}

/**
 * Photo + mask → de-skewed plane with the waterline horizontal and the bow on `wantBow`,
 * plus the vessel's pixel extents and the metres-per-pixel scale for the official LOA.
 */
/** Catamaran / high-speed craft from a ship type text or hull category (e.g. "catamaran_hsc"). */
export function isCatamaranType(vesselType: string | null | undefined): boolean {
  return /catamaran|\bhsc\b|_hsc|high[\s_-]?speed|wave[\s_-]?pierc|fast[\s_-]?craft/i.test(String(vesselType ?? ''));
}

export function prepareProfile(
  image: RawRgbaImage,
  mask: Float32Array,
  requested: 'auto' | 'left' | 'right',
  wantBow: 'left' | 'right',
  loa: number,
  opts: { catamaran?: boolean } = {}
): PreparedProfile {
  if (mask.length !== image.width * image.height) throw new VesselReconstructionError('MASK_SIZE_MISMATCH');
  let bin = keepVesselComponents(binarize(mask), image.width, image.height);
  let shipPixels = 0;
  for (let i = 0; i < bin.length; i++) shipPixels += bin[i];
  if (shipPixels < image.width * image.height * 0.004) throw new VesselReconstructionError('NO_VESSEL_IN_PHOTO');

  let plane: Plane = {
    width: image.width,
    height: image.height,
    rgba: new Uint8ClampedArray(image.rgba),
    soft: softKept(mask, bin),
  };

  // waterline fit and de-skew
  let ext = columnExtents(bin, plane.width, plane.height);
  let xMin = ext.top.findIndex((v) => v >= 0);
  let xMax = xMin;
  for (let x = plane.width - 1; x > xMin; x--) {
    if (ext.top[x] >= 0) { xMax = x; break; }
  }
  const fitXs: number[] = [];
  const fitYs: number[] = [];
  const span0 = xMax - xMin;
  for (let x = Math.round(xMin + span0 * 0.15); x <= Math.round(xMax - span0 * 0.15); x++) {
    if (ext.bottom[x] >= 0) {
      fitXs.push(x);
      fitYs.push(ext.bottom[x]);
    }
  }
  if (fitXs.length < 12) throw new VesselReconstructionError('HULL_TOO_SMALL');
  const line = robustLineFit(fitXs, fitYs);
  let angle = Math.atan(line.b);
  if (Math.abs(angle) > MAX_DESKEW_RAD) angle = 0;
  if (Math.abs(angle) > (0.3 * Math.PI) / 180) {
    plane = rotatePlane(plane, -angle);
    bin = keepVesselComponents(binarize(plane.soft), plane.width, plane.height);
    plane.soft = softKept(plane.soft, bin);
  } else {
    angle = 0;
  }
  ext = columnExtents(bin, plane.width, plane.height);

  // Ship columns: at least 2 vessel pixels (drops flag lines and stray pixels).
  xMin = -1;
  xMax = -1;
  for (let x = 0; x < plane.width; x++) {
    if (ext.count[x] >= 2) {
      if (xMin < 0) xMin = x;
      xMax = x;
    }
  }
  if (xMin < 0 || xMax - xMin < 16) throw new VesselReconstructionError('HULL_TOO_SMALL');
  const span = xMax - xMin;
  const bottoms: number[] = [];
  for (let x = Math.round(xMin + span * 0.15); x <= Math.round(xMax - span * 0.15); x++) {
    if (ext.bottom[x] >= 0) bottoms.push(ext.bottom[x]);
  }
  const yWL = Math.round(median(bottoms)) + 1; // first row below the hull = waterline

  // bow side
  const cues = detectBowCues(bin, plane.width, ext, xMin, xMax, yWL, opts);
  const autoSide: 'left' | 'right' = cues.score >= 0 ? 'right' : 'left';
  const bowSide = requested === 'auto' ? autoSide : requested;
  if (bowSide !== wantBow) {
    plane = mirrorPlane(plane);
    bin = binarize(plane.soft);
    ext = columnExtents(bin, plane.width, plane.height);
    const nMin = plane.width - 1 - xMax;
    xMax = plane.width - 1 - xMin;
    xMin = nMin;
  }

  let yTop = plane.height;
  for (let x = xMin; x <= xMax; x++) if (ext.top[x] >= 0 && ext.top[x] < yTop) yTop = ext.top[x];
  const heightPx = Math.max(1, yWL - yTop);
  const lengthPx = xMax + 1 - xMin;
  const mppX = loa / lengthPx;
  const mppY = Math.min(mppX, (0.5 * loa) / heightPx);
  return { plane, bin, xMin, xMax, yTop, yWL, heightPx, lengthPx, mppX, mppY, shipPixels, angleRad: angle, cues, bowSide };
}

interface SideTexture {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  cropX0: number;
  cropY0: number;
  aboveH: number;
  underH: number;
  /** Row of the deck strip: per-column colour just inside the top outline, smoothed along the length. */
  deckRow: number;
}

/** De-skewed crop of one side of the ship + an underwater strip derived from its boot-top colour. */
function buildSideTexture(prof: PreparedProfile, cropTopPx: number, draft: number): SideTexture {
  const { plane, bin, xMin, xMax, yWL, mppY } = prof;
  const pad = 2;
  const cropX0 = Math.max(0, Math.floor(xMin) - pad);
  const cropX1 = Math.min(plane.width, Math.ceil(xMax + 1) + pad);
  const cropY0 = Math.max(0, Math.floor(cropTopPx) - pad);
  const cropY1 = Math.min(plane.height, yWL);
  const texW = cropX1 - cropX0;
  const aboveH = Math.max(1, cropY1 - cropY0);
  const underH = Math.max(6, Math.min(256, Math.round(draft / mppY)));
  const deckH = 4;
  const texH = aboveH + underH + deckH;
  const tex = new Uint8ClampedArray(texW * texH * 4);
  const known = new Uint8Array(texW * texH);
  for (let y = 0; y < aboveH; y++) {
    for (let x = 0; x < texW; x++) {
      const s = (cropY0 + y) * plane.width + (cropX0 + x);
      const d = y * texW + x;
      tex[d * 4] = plane.rgba[s * 4];
      tex[d * 4 + 1] = plane.rgba[s * 4 + 1];
      tex[d * 4 + 2] = plane.rgba[s * 4 + 2];
      tex[d * 4 + 3] = 255;
      known[d] = bin[s];
    }
  }
  // Pull vessel colours outward over the background so the silhouette edge never shows sky or sea.
  for (let iter = 0; iter < 24; iter++) {
    const add: number[] = [];
    for (let y = 0; y < aboveH; y++) {
      for (let x = 0; x < texW; x++) {
        const d = y * texW + x;
        if (known[d]) continue;
        let r = 0, g = 0, b = 0, n = 0;
        for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
          const xx = x + ox, yy = y + oy;
          if (xx < 0 || yy < 0 || xx >= texW || yy >= aboveH) continue;
          const u = yy * texW + xx;
          if (known[u] !== 1) continue;
          r += tex[u * 4]; g += tex[u * 4 + 1]; b += tex[u * 4 + 2]; n++;
        }
        if (n) add.push(d, r / n, g / n, b / n);
      }
    }
    if (add.length === 0) break;
    for (let k = 0; k < add.length; k += 4) {
      const d = add[k];
      tex[d * 4] = add[k + 1]; tex[d * 4 + 1] = add[k + 2]; tex[d * 4 + 2] = add[k + 3];
      known[d] = 2;
    }
    for (let k = 0; k < add.length; k += 4) known[add[k]] = 1;
  }
  // Underwater: the hull colour just above the waterline, darkened with depth.
  for (let x = 0; x < texW; x++) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = Math.max(0, aboveH - 6); y < aboveH; y++) {
      const u = y * texW + x;
      r += tex[u * 4]; g += tex[u * 4 + 1]; b += tex[u * 4 + 2]; n++;
    }
    r /= Math.max(1, n); g /= Math.max(1, n); b /= Math.max(1, n);
    for (let y = 0; y < underH; y++) {
      const k = 0.5 - 0.22 * (y / underH);
      const d = (aboveH + y) * texW + x;
      tex[d * 4] = r * k; tex[d * 4 + 1] = g * k; tex[d * 4 + 2] = b * k; tex[d * 4 + 3] = 255;
    }
  }

  // Deck strip: what a deck or roof looks like from above is best guessed from the band just inside the
  // top outline of the photo (white superstructure, red tanker deck, container tiers), smoothed along x.
  const band = Math.max(3, Math.round(aboveH * 0.012));
  const deckRgb = new Float32Array(texW * 3);
  const have = new Uint8Array(texW);
  for (let x = 0; x < texW; x++) {
    let top = -1;
    for (let y = 0; y < aboveH; y++) {
      if (bin[(cropY0 + y) * plane.width + cropX0 + x]) { top = y; break; }
    }
    if (top < 0) continue;
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = top + 1; y < Math.min(aboveH, top + 1 + band); y++) {
      const u = y * texW + x;
      r += tex[u * 4]; g += tex[u * 4 + 1]; b += tex[u * 4 + 2]; n++;
    }
    if (!n) continue;
    deckRgb[x * 3] = r / n; deckRgb[x * 3 + 1] = g / n; deckRgb[x * 3 + 2] = b / n;
    have[x] = 1;
  }
  const rad = Math.max(2, Math.round(texW * 0.006));
  const deckRow = aboveH + underH + 1;
  for (let x = 0; x < texW; x++) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let k = -rad; k <= rad; k++) {
      const xx = x + k;
      if (xx < 0 || xx >= texW || !have[xx]) continue;
      r += deckRgb[xx * 3]; g += deckRgb[xx * 3 + 1]; b += deckRgb[xx * 3 + 2]; n++;
    }
    if (!n) { r = 200; g = 200; b = 200; n = 1; }
    for (let y = aboveH + underH; y < texH; y++) {
      const d = (y * texW + x) * 4;
      tex[d] = r / n; tex[d + 1] = g / n; tex[d + 2] = b / n; tex[d + 3] = 255;
    }
  }

  return { rgba: tex, width: texW, height: texH, cropX0, cropY0, aboveH, underH, deckRow };
}

// ---------------------------------------------------------------- main

export function reconstructVesselFromProfile(input: ProfileReconstructionInput): ReconstructedVesselMesh {
  const { image } = input;
  const loa = Math.max(5, input.loaMeters);
  const halfBeam = Math.max(1, input.beamMeters) / 2;
  const draft = Math.max(0.3, input.draftMeters);

  // 1–4. clean mask, waterline, de-skew, bow to the right, scale
  const prof = prepareProfile(image, input.mask, input.bowSide ?? 'auto', 'right', loa);
  const { plane, bin, xMin, yWL, heightPx, lengthPx, mppX, mppY, shipPixels, cues, bowSide } = prof;
  const angle = prof.angleRad;
  const requested = input.bowSide ?? 'auto';

  // 5. grid
  const cols = Math.max(24, Math.min(input.gridColumns ?? 256, Math.floor(lengthPx / 1.5)));
  const cellPx = lengthPx / cols;
  const rowsAbove = Math.max(2, Math.ceil(heightPx / cellPx));
  const cx = cellPx * mppX;
  const cyAbove = cellPx * mppY;
  const rowsBelow = Math.max(3, Math.min(48, Math.round(draft / cyAbove)));
  const cyBelow = draft / rowsBelow;
  const rows = rowsAbove + rowsBelow;
  const gridTopPx = yWL - rowsAbove * cellPx;

  const cell = new Uint8Array(cols * rows);
  for (let j = 0; j < rowsAbove; j++) {
    const py0 = gridTopPx + j * cellPx;
    const py1 = py0 + cellPx;
    for (let i = 0; i < cols; i++) {
      const px0 = xMin + i * cellPx;
      const px1 = px0 + cellPx;
      let hit = 0, tot = 0;
      for (let y = Math.max(0, Math.floor(py0)); y < Math.min(plane.height, Math.ceil(py1)); y++) {
        for (let x = Math.max(0, Math.floor(px0)); x < Math.min(plane.width, Math.ceil(px1)); x++) {
          tot++;
          hit += bin[y * plane.width + x];
        }
      }
      cell[j * cols + i] = tot > 0 && hit / tot >= 0.45 ? 1 : 0;
    }
  }
  // Waterline: hull extent in the lowest above-water rows.
  let iA = -1, iB = -1;
  for (let j = rowsAbove - 2; j < rowsAbove; j++) {
    for (let i = 0; i < cols; i++) {
      if (!cell[j * cols + i]) continue;
      if (iA < 0 || i < iA) iA = i;
      if (i > iB) iB = i;
    }
  }
  if (iA < 0) { iA = 0; iB = cols - 1; }
  // The waterline row itself is hull between the extents (bow wave and spray hide it in photos).
  for (let i = iA; i <= iB; i++) cell[(rowsAbove - 1) * cols + i] = 1;
  // Underwater body down to the official draft: stern cut-up for the propeller, fine forefoot.
  for (let j = rowsAbove; j < rows; j++) {
    const t = (j - rowsAbove + 0.5) / rowsBelow;
    const a = iA + Math.round(t * t * 0.07 * cols);
    const b = iB - Math.round(Math.pow(t, 4) * 0.03 * cols);
    for (let i = Math.max(0, a); i <= Math.min(cols - 1, b); i++) cell[j * cols + i] = 1;
  }
  // Fill small enclosed holes (windows, mis-segmented spots).
  {
    const inv = new Uint8Array(cell.length);
    for (let k = 0; k < cell.length; k++) inv[k] = cell[k] ? 0 : 1;
    const { labels, comps } = labelComponents(inv, cols, rows);
    let solid = 0;
    for (let k = 0; k < cell.length; k++) solid += cell[k];
    const fill = new Uint8Array(comps.length + 1);
    for (const c of comps) {
      const touchesBorder = c.minX === 0 || c.minY === 0 || c.maxX === cols - 1 || c.maxY === rows - 1;
      if (!touchesBorder && c.area < solid * 0.0015) fill[c.label] = 1;
    }
    for (let k = 0; k < cell.length; k++) if (labels[k] && fill[labels[k]]) cell[k] = 1;
  }

  // Horizontal and vertical run lengths of each solid cell (meters): thin structures stay thin.
  const runH = new Float32Array(cell.length);
  const runV = new Float32Array(cell.length);
  for (let j = 0; j < rows; j++) {
    let i = 0;
    while (i < cols) {
      if (!cell[j * cols + i]) { i++; continue; }
      let e = i;
      while (e + 1 < cols && cell[j * cols + e + 1]) e++;
      const len = (e - i + 1) * cx;
      for (let k = i; k <= e; k++) runH[j * cols + k] = len;
      i = e + 1;
    }
  }
  const rowHeight = (j: number) => (j < rowsAbove ? cyAbove : cyBelow);
  for (let i = 0; i < cols; i++) {
    let j = 0;
    while (j < rows) {
      if (!cell[j * cols + i]) { j++; continue; }
      let e = j;
      let len = rowHeight(j);
      while (e + 1 < rows && cell[(e + 1) * cols + i]) { e++; len += rowHeight(e); }
      for (let k = j; k <= e; k++) runV[k * cols + i] = len;
      j = e + 1;
    }
  }
  const vy = (j: number) => (j <= rowsAbove ? (rowsAbove - j) * cyAbove : -(j - rowsAbove) * cyBelow);

  // 6. hull depth: the freeboard at the forward shoulder (forecastle) is the main-deck height.
  const colTop: number[] = [];
  for (let i = Math.floor(cols * 0.84); i <= Math.floor(cols * 0.95); i++) {
    for (let j = 0; j < rowsAbove; j++) {
      if (cell[j * cols + i]) { colTop.push(vy(j)); break; }
    }
  }
  const maxHeight = rowsAbove * cyAbove;
  const deckY = Math.max(Math.min(1.2, 0.5 * maxHeight), Math.min(colTop.length ? median(colTop) : 0.3 * maxHeight, 0.6 * maxHeight));

  // 7. cross-section per cell: hull cells follow the waterplane at the official beam; structures above the
  // main deck are inset from the shell; a structure much shorter than what it stands on (funnel, mast,
  // radar post) gets a cross-section proportional to its length in the photo, never wider than its base.
  const SUPER_INSET = 0.93;
  const isHull = new Uint8Array(cell.length);
  const cap = new Float32Array(cell.length).fill(Infinity);
  for (let j = rows - 1; j >= 0; j--) {
    let i = 0;
    while (i < cols) {
      if (!cell[j * cols + i]) { i++; continue; }
      let e = i;
      while (e + 1 < cols && cell[j * cols + e + 1]) e++;
      const runLen = (e - i + 1) * cx;
      const yc = (vy(j) + vy(j + 1)) / 2;
      if (j >= rowsAbove || yc <= deckY) {
        for (let k = i; k <= e; k++) isHull[j * cols + k] = 1;
      } else {
        let parentCap = 0, parentRun = 0, parentHull = false, hasParent = false;
        if (j + 1 < rows) {
          for (let k = i; k <= e; k++) {
            const b = (j + 1) * cols + k;
            if (!cell[b]) continue;
            hasParent = true;
            parentCap = Math.max(parentCap, cap[b]);
            parentRun = Math.max(parentRun, runH[b]);
            if (isHull[b]) parentHull = true;
          }
        }
        if (!hasParent) { parentCap = Infinity; parentRun = runLen; }
        // A run about as long as its base continues the same structure (a tapering funnel, a deckhouse
        // tier): it keeps the base's cross-section, so sloped outlines stay smooth instead of terraced.
        const continues = !parentHull && hasParent && runLen >= 0.6 * parentRun;
        const runCap = continues ? parentCap : Math.min(parentCap, (parentHull ? 0.5 : 0.3) * runLen);
        for (let k = i; k <= e; k++) {
          cap[j * cols + k] = Math.max(0.25, Math.min(runCap, 1.5 * runV[j * cols + k]));
        }
      }
      i = e + 1;
    }
  }
  /** Half-width of cell `c` at grid vertex column `i`, height `y`. */
  const cellHalfWidth = (c: number, i: number, y: number): number => {
    const s = i / cols;
    if (isHull[c]) {
      const depthT = y < 0 ? Math.min(1, -y / draft) : 0;
      return halfBeam * waterplaneFraction(s) * (1 - 0.28 * Math.pow(depthT, 3));
    }
    return Math.min(cap[c], halfBeam * SUPER_INSET * waterplaneFraction(s));
  };

  // 8. texture atlas: this side's photo on top, the other side's photo (when given) below it.
  const t1 = buildSideTexture(prof, gridTopPx, draft);
  let prof2: PreparedProfile | null = null;
  let t2: SideTexture | null = null;
  if (input.otherSide) {
    try {
      // Seen from −Z the bow is on the left, so the other side's photo is used bow-left.
      prof2 = prepareProfile(input.otherSide.image, input.otherSide.mask, 'auto', 'left', loa);
      t2 = buildSideTexture(prof2, prof2.yTop, draft);
    } catch {
      prof2 = null;
      t2 = null;
    }
  }
  const atlasW = Math.max(t1.width, t2?.width ?? 0);
  const atlasH = t1.height + (t2?.height ?? 0);
  const tex = new Uint8ClampedArray(atlasW * atlasH * 4);
  const blit = (t: SideTexture, oy: number) => {
    for (let y = 0; y < t.height; y++) {
      tex.set(t.rgba.subarray(y * t.width * 4, (y + 1) * t.width * 4), ((oy + y) * atlasW) * 4);
      // pad the right edge with the last column so mip-mapping never pulls in black
      const last = t.rgba.subarray(((y + 1) * t.width - 1) * 4, (y + 1) * t.width * 4);
      for (let x = t.width; x < atlasW; x++) tex.set(last, ((oy + y) * atlasW + x) * 4);
    }
  };
  blit(t1, 0);
  if (t2) blit(t2, t1.height);
  const texW = atlasW;
  const texH = atlasH;
  const clamp01 = (v: number, hi: number) => Math.min(hi, Math.max(0, v));
  /** Near-side (+Z) UV of a hull point given in metres. */
  const uvNear = (x: number, y: number): [number, number] => {
    const px = xMin + ((x + loa / 2) / loa) * lengthPx;
    const tv = y >= 0
      ? (yWL - y / mppY - t1.cropY0) / texH
      : (t1.aboveH + Math.min(1, -y / draft) * (t1.underH - 1)) / texH;
    return [clamp01((px - t1.cropX0) / texW, t1.width / texW), clamp01(tv, t1.height / texH)];
  };
  /** Far-side (−Z) UV: the other side's photo when given, else the mirror of the near side. */
  const uvFar = (x: number, y: number): [number, number] => {
    if (!prof2 || !t2) return uvNear(x, y);
    const px2 = prof2.xMax + 1 - ((x + loa / 2) / loa) * prof2.lengthPx;
    const row2 = y >= 0
      ? Math.min(t2.aboveH - 1, Math.max(0, prof2.yWL - y / prof2.mppY - t2.cropY0))
      : t2.aboveH + Math.min(1, -y / draft) * (t2.underH - 1);
    return [Math.min(t2.width - 1, Math.max(0, px2 - t2.cropX0)) / texW, (t1.height + row2) / texH];
  };

  const deckUvNear = (x: number): [number, number] => {
    const px = xMin + ((x + loa / 2) / loa) * lengthPx;
    return [clamp01((px - t1.cropX0) / texW, t1.width / texW), (t1.deckRow + 0.5) / texH];
  };
  const deckUvFar = (x: number): [number, number] => {
    if (!prof2 || !t2) return deckUvNear(x);
    const px2 = prof2.xMax + 1 - ((x + loa / 2) / loa) * prof2.lengthPx;
    return [Math.min(t2.width - 1, Math.max(0, px2 - t2.cropX0)) / texW, (t1.height + t2.deckRow + 0.5) / texH];
  };

  // 9. grid vertex positions, silhouette vertices snapped onto the sub-pixel mask contour.
  const VW = cols + 1;
  const VH = rows + 1;
  const nv = VW * VH;
  const adj = new Uint8Array(nv);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      if (!cell[j * cols + i]) continue;
      adj[j * VW + i]++; adj[j * VW + i + 1]++; adj[(j + 1) * VW + i]++; adj[(j + 1) * VW + i + 1]++;
    }
  }
  const VX = new Float32Array(nv);
  const VY = new Float32Array(nv);
  for (let j = 0; j < VH; j++) {
    for (let i = 0; i < VW; i++) {
      VX[j * VW + i] = (i / cols) * loa - loa / 2;
      VY[j * VW + i] = vy(j);
    }
  }
  const solid = (i: number, j: number) => i >= 0 && j >= 0 && i < cols && j < rows && cell[j * cols + i] === 1;
  // Silhouette edges of the cell grid: (va, vb) with the solid on one side.
  const bEdges: number[] = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      if (!solid(i, j)) continue;
      const a = j * VW + i, b = a + 1, c = a + VW, d = c + 1;
      if (!solid(i, j - 1)) bEdges.push(a, b);
      if (!solid(i, j + 1)) bEdges.push(c, d);
      if (!solid(i - 1, j)) bEdges.push(a, c);
      if (!solid(i + 1, j)) bEdges.push(b, d);
    }
  }
  /** Outward contour normal per silhouette vertex, in metres, from the current positions, smoothed along the outline. */
  const contourNormals = (): Float32Array => {
    const raw = new Float32Array(nv * 2);
    for (let e = 0; e < bEdges.length; e += 2) {
      const va = bEdges[e], vb = bEdges[e + 1];
      // orient by the grid: the solid cell is left of a→b for top edges (a→b eastward), etc.
      const ia = va % VW, ja = Math.floor(va / VW), ib = vb % VW, jb = Math.floor(vb / VW);
      let gx = 0, gy = 0;
      if (ja === jb) {
        // horizontal edge: outward is up if the cell below it (row ja) is solid and the one above is not
        const below = solid(Math.min(ia, ib), ja);
        gy = below ? 1 : -1;
      } else {
        const right = solid(ia, Math.min(ja, jb));
        gx = right ? -1 : 1;
      }
      const ex = VX[vb] - VX[va], ey = VY[vb] - VY[va];
      let nx = -ey, ny = ex;
      if (nx * gx + ny * gy < 0) { nx = -nx; ny = -ny; }
      raw[va * 2] += nx; raw[va * 2 + 1] += ny; raw[vb * 2] += nx; raw[vb * 2 + 1] += ny;
    }
    const out = new Float32Array(raw);
    for (let e = 0; e < bEdges.length; e += 2) {
      const va = bEdges[e], vb = bEdges[e + 1];
      out[va * 2] += raw[vb * 2]; out[va * 2 + 1] += raw[vb * 2 + 1];
      out[vb * 2] += raw[va * 2]; out[vb * 2 + 1] += raw[va * 2 + 1];
    }
    for (let v = 0; v < nv; v++) {
      const l = Math.hypot(out[v * 2], out[v * 2 + 1]);
      if (l > 1e-9) { out[v * 2] /= l; out[v * 2 + 1] /= l; }
    }
    return out;
  };
  // Snap silhouette vertices onto the sub-pixel 0.6 contour of the soft mask: search along the smoothed
  // outline normal for the nearest crossing (removes grid stair-steps on raked stems, funnels, sheer).
  {
    const n0 = contourNormals();
    const lim = 0.8 * cellPx;
    for (let v = 0; v < nv; v++) {
      const j = Math.floor(v / VW);
      if (!adj[v] || adj[v] === 4 || j >= rowsAbove - 1) continue;
      const nx = n0[v * 2], ny = n0[v * 2 + 1];
      if (nx === 0 && ny === 0) continue;
      const i = v % VW;
      const px0 = xMin + i * cellPx, py0 = gridTopPx + j * cellPx;
      // photo y grows downward, so the outward normal is (nx, −ny) in photo pixels
      const f = (t: number) => sampleSoft(plane, px0 + nx * t, py0 - ny * t) - 0.6;
      let best = Infinity;
      const step = 0.25;
      let prevT = -lim, prevF = f(-lim);
      for (let t = -lim + step; t <= lim + 1e-6; t += step) {
        const ft = f(t);
        if ((prevF >= 0) !== (ft >= 0)) {
          const tc = prevT + (step * prevF) / (prevF - ft);
          if (Math.abs(tc) < Math.abs(best)) best = tc;
        }
        prevT = t;
        prevF = ft;
      }
      if (!Number.isFinite(best)) continue;
      const px = px0 + nx * best, py = py0 - ny * best;
      VX[v] = ((px - xMin) / lengthPx) * loa - loa / 2;
      VY[v] = (yWL - py) * mppY;
    }
  }
  // Outward contour normal per silhouette vertex: smooth deck, roof and end walls.
  const CN = contourNormals();

  // 10. mesh: the near (+Z) half is built, then mirrored to −Z with the far-side texture.
  // Side sheets carry the photo; risers (steps between a wider and a narrower cell) and the silhouette
  // walls (decks, roofs, stem, transom) close the solid with crisp edges.
  const P: number[] = [];
  const N: number[] = [];
  const UVn: number[] = [];
  const UVf: number[] = [];
  const T: number[] = [];
  const push = (x: number, y: number, z: number, nx: number, ny: number, nz: number, ux: number, uy: number, deck = false): number => {
    P.push(x, y, z);
    N.push(nx, ny, nz);
    const a = deck ? deckUvNear(ux) : uvNear(ux, uy);
    const b = deck ? deckUvFar(ux) : uvFar(ux, uy);
    UVn.push(a[0], a[1]);
    UVf.push(b[0], b[1]);
    return P.length / 3 - 1;
  };
  const sheetKey = new Map<number, number>();
  const sheetVertex = (v: number, w: number, dwdx: number, dwdy: number): number => {
    const key = v * 65536 + Math.round(w * 256);
    const hit = sheetKey.get(key);
    if (hit !== undefined) return hit;
    const l = Math.hypot(dwdx, dwdy, 1);
    const k = push(VX[v], VY[v], w, -dwdx / l, -dwdy / l, 1 / l, VX[v], VY[v]);
    sheetKey.set(key, k);
    return k;
  };
  const dS = 0.5 / cols;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const c = j * cols + i;
      if (!cell[c]) continue;
      const corner = (ii: number, jj: number) => {
        const v = jj * VW + ii;
        const y = vy(jj);
        const w = cellHalfWidth(c, ii, y);
        let dwdx = 0, dwdy = 0;
        if (isHull[c] || w < cap[c] - 1e-4) {
          dwdx = (cellHalfWidth(c, ii + dS * cols, y) - cellHalfWidth(c, ii - dS * cols, y)) / (2 * dS * loa);
          if (y < 0) dwdy = (cellHalfWidth(c, ii, y + 0.05) - cellHalfWidth(c, ii, y - 0.05)) / 0.1;
        }
        return sheetVertex(v, w, dwdx, dwdy);
      };
      const a = corner(i, j), b = corner(i + 1, j), cc = corner(i, j + 1), d = corner(i + 1, j + 1);
      T.push(a, cc, d, a, d, b);
    }
  }
  const inwardPx = Math.max(3, 0.6 * cellPx);
  const edgeQuad = (cA: number, va: number, ia: number, vb: number, ib: number, nbr: number, gx: number, gy: number) => {
    // Edge (va, vb) of solid cell cA, its neighbour cell nbr (−1 = empty), grid-outward direction (gx, gy).
    const ya = vy(Math.floor(va / VW)), yb = vy(Math.floor(vb / VW));
    const wa = cellHalfWidth(cA, ia, ya), wb = cellHalfWidth(cA, ib, yb);
    if (nbr < 0) {
      // silhouette wall from the centre plane out to the side sheet; coloured from just inside the outline
      const cn = (v: number) => (Math.abs(CN[v * 2]) + Math.abs(CN[v * 2 + 1]) > 1e-6 ? [CN[v * 2], CN[v * 2 + 1]] : [gx, gy]);
      const na = cn(va), nb = cn(vb);
      const ina = inwardPx * mppX, inb = inwardPx * mppX;
      const sa = [VX[va] - na[0] * ina, VY[va] - na[1] * ina], sb = [VX[vb] - nb[0] * inb, VY[vb] - nb[1] * inb];
      // a deck or roof (facing up, above the waterline) takes the smoothed deck strip
      const deck = na[1] > 0.55 && nb[1] > 0.55 && VY[va] > 0.3 && VY[vb] > 0.3;
      const p0 = push(VX[va], VY[va], 0, na[0], na[1], 0, sa[0], sa[1], deck);
      const p1 = push(VX[vb], VY[vb], 0, nb[0], nb[1], 0, sb[0], sb[1], deck);
      const p2 = push(VX[vb], VY[vb], wb, nb[0], nb[1], 0, sb[0], sb[1], deck);
      const p3 = push(VX[va], VY[va], wa, na[0], na[1], 0, sa[0], sa[1], deck);
      T.push(p0, p1, p2, p0, p2, p3);
      return;
    }
    const wna = cellHalfWidth(nbr, ia, ya), wnb = cellHalfWidth(nbr, ib, yb);
    if (wa <= wna + 1e-3 && wb <= wnb + 1e-3) return; // the neighbour is as wide: no step
    const p0 = push(VX[va], VY[va], Math.min(wa, wna), gx, gy, 0, VX[va], VY[va]);
    const p1 = push(VX[vb], VY[vb], Math.min(wb, wnb), gx, gy, 0, VX[vb], VY[vb]);
    const p2 = push(VX[vb], VY[vb], wb, gx, gy, 0, VX[vb], VY[vb]);
    const p3 = push(VX[va], VY[va], wa, gx, gy, 0, VX[va], VY[va]);
    T.push(p0, p1, p2, p0, p2, p3);
  };
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const c = j * cols + i;
      if (!cell[c]) continue;
      const a = j * VW + i, b = a + 1, cc = a + VW, d = cc + 1;
      const nb = (ii: number, jj: number) => (solid(ii, jj) ? jj * cols + ii : -1);
      // winding: each quad faces its outward direction when seen from outside
      edgeQuad(c, b, i + 1, a, i, nb(i, j - 1), 0, 1); // top
      edgeQuad(c, cc, i, d, i + 1, nb(i, j + 1), 0, -1); // bottom
      edgeQuad(c, a, i, cc, i, nb(i - 1, j), -1, 0); // stern-ward
      edgeQuad(c, d, i + 1, b, i + 1, nb(i + 1, j), 1, 0); // bow-ward
    }
  }

  // mirror to −Z: same vertices with z, normal z negated, far-side UVs and reversed winding
  const half = P.length / 3;
  const positions = new Float32Array(half * 6);
  const normals = new Float32Array(half * 6);
  const uvs = new Float32Array(half * 4);
  for (let k = 0; k < half; k++) {
    positions[k * 3] = P[k * 3]; positions[k * 3 + 1] = P[k * 3 + 1]; positions[k * 3 + 2] = P[k * 3 + 2];
    normals[k * 3] = N[k * 3]; normals[k * 3 + 1] = N[k * 3 + 1]; normals[k * 3 + 2] = N[k * 3 + 2];
    const kb = k + half;
    positions[kb * 3] = P[k * 3]; positions[kb * 3 + 1] = P[k * 3 + 1]; positions[kb * 3 + 2] = -P[k * 3 + 2];
    normals[kb * 3] = N[k * 3]; normals[kb * 3 + 1] = N[k * 3 + 1]; normals[kb * 3 + 2] = -N[k * 3 + 2];
    uvs[k * 2] = UVn[k * 2]; uvs[k * 2 + 1] = UVn[k * 2 + 1];
    uvs[kb * 2] = UVf[k * 2]; uvs[kb * 2 + 1] = UVf[k * 2 + 1];
  }
  const indices = new Uint32Array(T.length * 2);
  indices.set(T);
  for (let t = 0; t < T.length; t += 3) {
    indices[T.length + t] = T[t] + half;
    indices[T.length + t + 1] = T[t + 2] + half;
    indices[T.length + t + 2] = T[t + 1] + half;
  }
  const count = half;

  return {
    positions,
    normals,
    uvs,
    indices,
    texture: { width: texW, height: texH, rgba: tex },
    stats: {
      bowSide,
      bowSideDetected: requested === 'auto',
      bowCues: cues,
      deskewDegrees: (angle * 180) / Math.PI,
      metersPerPixelX: mppX,
      metersPerPixelY: mppY,
      heightAboveWaterlineMeters: heightPx * mppY,
      vertexCount: count * 2,
      triangleCount: indices.length / 3,
      maskCoverage: shipPixels / (image.width * image.height),
      gridColumns: cols,
      gridRowsAboveWater: rowsAbove,
      gridRowsBelowWater: rowsBelow,
      otherSideUsed: Boolean(t2),
    },
  };
}
