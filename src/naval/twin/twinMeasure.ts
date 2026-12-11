/**
 * Digital twin — measurements taken from the ship's own photo.
 *
 * Everything here is measured in the photo after it has been de-skewed (waterline horizontal), oriented
 * bow-right and scaled to the official LOA: the stem and stern outlines, the main-deck height, the hull's
 * paint bands, every block of the superstructure with its raked fore/aft faces, funnel, masts, container
 * stacks, window rows and individual windows, and the lifeboats. Nothing is taken from a template; parts
 * the photo cannot show (underwater body, breadth of the superstructure) are left to the builder, which
 * labels them as rule-based estimates.
 *
 * Frame: x = metres along the length (stern −LOA/2 … bow +LOA/2), y = metres above the waterline.
 */
import type { RawRgbaImage } from '../silhouetteExtractor';
import { isCatamaranType, prepareProfile, type PreparedProfile } from '../inapp3d/profileReconstruction';
import { liveryFromProfile, type LiveryPhoto } from './twinLivery';
import { estimatePhotoView, rectifyProfile, type PhotoView } from '../inapp3d/photoView';

export type Rgb = [number, number, number];

export interface TwinBlockRow {
  /** Row centre height above the waterline (m). */
  y: number;
  x0: number;
  x1: number;
}

export type TwinBlockKind = 'superstructure' | 'funnel' | 'mast' | 'cargo';

export interface TwinContainerCell {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  color: Rgb;
}

export interface TwinBlock {
  kind: TwinBlockKind;
  /** Rows bottom → top, one per photo pixel row. */
  rows: TwinBlockRow[];
  y0: number;
  y1: number;
  x0: number;
  x1: number;
  /** Median length of the rows (m). */
  length: number;
  color: Rgb;
  /** Measured container cells (cargo blocks only). */
  containers?: TwinContainerCell[];
}

export interface TwinRect {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export interface TwinHullBand {
  y0: number;
  y1: number;
  color: Rgb;
}

export interface TwinSideMeasurements {
  windows: TwinRect[];
  lifeboats: (TwinRect & { color: Rgb })[];
}

export interface TwinMeasurements {
  loa: number;
  beam: number;
  draft: number;
  bowSide: 'left' | 'right';
  /** Catamaran / high-speed craft per the official ship type: two demi-hulls under a wet-deck. */
  catamaran: boolean;
  metersPerPixel: number;
  /** Main deck at the side, measured at the forecastle (m above WL). */
  deckHeight: number;
  /** Highest point of the ship in the photo (m above WL). */
  topHeight: number;
  /** Stem and stern outline at heights 0 … deckHeight (m), from the photo. */
  profileHeights: number[];
  stemX: number[];
  sternX: number[];
  hullBands: TwinHullBand[];
  deckColor: Rgb;
  blocks: TwinBlock[];
  /** Windows and lifeboats on the photographed side (starboard, +Z) and, when given, the other side. */
  sides: { near: TwinSideMeasurements; far: TwinSideMeasurements | null };
  /**
   * Set when the photo was taken at an angle: the ship's length is foreshortened but its heights are
   * not, so heights came out too tall. They are rescaled so the window decks sit a standard deck
   * pitch apart.
   */
  heightCalibration?: { factor: number; measuredPitchM: number; standardPitchM: number; decks: number };
  /** Where the camera stood (yaw off the beam) and what fixed it. */
  view?: PhotoView;
  /**
   * Set when the deck edge read from the photo stood above any freeboard a ship of this type and size
   * can have (moulded depth ≈ L/11 for cargo hulls): the deck is held at the rule's ceiling.
   */
  deckRule?: { measuredM: number; capM: number; kind: string };
  /**
   * Set when the outline just above the waterline covers clearly less of the ship's length than the
   * outline higher up: the hull, the longest part of any ship in profile, merged with the water in the
   * photo and the hull shape is uncertain.
   */
  outlineWarning?: { hullCover: number; upperCover: number };
  /** The photo(s) as livery textures, one per photographed side. */
  livery: LiveryPhoto[];
  /** Median colour of the photo inside a rectangle (m), on the near (+Z) or far (−Z) side. */
  sampleColor: (side: 'near' | 'far', r: TwinRect, excludeDark?: boolean) => Rgb | null;
}

const lum = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;
const dist = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function medianRgb(r: number[], g: number[], b: number[]): Rgb | null {
  if (r.length === 0) return null;
  return [medianOf(r), medianOf(g), medianOf(b)];
}

/**
 * Photo colour → paint colour. A photo records paint × light: a ship's shaded side reads blue-grey, not
 * white. Exposure and white balance are taken from the vessel's own brightest pixels; near-neutral colours
 * (white, grey, black paint tinted by sky light) are neutralised and scaled so the lightest neutral paint
 * measured on the ship reads as white; saturated paints (hull blue, funnel yellow, antifouling red) keep
 * their measured hue and saturation.
 */
function paintMapper(plane: { rgba: Uint8ClampedArray }, bin: Uint8Array) {
  const Ls: number[] = [];
  for (let k = 0; k < bin.length; k += 3) {
    if (!bin[k]) continue;
    Ls.push(lum(plane.rgba[k * 4], plane.rgba[k * 4 + 1], plane.rgba[k * 4 + 2]));
  }
  Ls.sort((a, b) => a - b);
  const p97 = Ls.length ? Ls[Math.floor(Ls.length * 0.97)] : 200;
  const p90 = Ls.length ? Ls[Math.floor(Ls.length * 0.9)] : 180;
  let r = 0, g = 0, b = 0, n = 0;
  for (let k = 0; k < bin.length; k += 3) {
    if (!bin[k]) continue;
    const R = plane.rgba[k * 4], G = plane.rgba[k * 4 + 1], Bv = plane.rgba[k * 4 + 2];
    if (lum(R, G, Bv) < p90) continue;
    r += R; g += G; b += Bv; n++;
  }
  const m = n ? (r + g + b) / (3 * n) : 1;
  const wb: Rgb = n ? [Math.min(1.25, Math.max(0.8, m / Math.max(1, r / n))), Math.min(1.25, Math.max(0.8, m / Math.max(1, g / n))), Math.min(1.25, Math.max(0.8, m / Math.max(1, b / n)))] : [1, 1, 1];
  const gain = Math.min(2.2, Math.max(1, 228 / Math.max(1, p97)));
  let neutralScale = 1;
  const base = (c: Rgb): { c: Rgb; neutral: boolean } => {
    const o: Rgb = [c[0] * wb[0] * gain, c[1] * wb[1] * gain, c[2] * wb[2] * gain];
    const mx = Math.max(...o), mn = Math.min(...o);
    const neutral = mx < 1 || (mx - mn) / mx < 0.3;
    if (neutral) {
      const l = lum(o[0], o[1], o[2]);
      return { c: [l, l, l], neutral };
    }
    return { c: o, neutral };
  };
  return {
    /** Sets the scale that makes the lightest measured neutral paint white. */
    calibrate(colors: Rgb[], weights?: number[]) {
      // area-weighted 80th percentile of the neutral paints: small sunlit fittings don't set the scale
      const ls: { l: number; w: number }[] = [];
      colors.forEach((c, i) => {
        const b2 = base(c);
        if (b2.neutral) ls.push({ l: b2.c[0], w: weights?.[i] ?? 1 });
      });
      ls.sort((p, q) => p.l - q.l);
      const tot = ls.reduce((sum, e) => sum + e.w, 0);
      let acc = 0, ref = 0;
      for (const e of ls) {
        acc += e.w;
        ref = e.l;
        if (acc >= tot * 0.8) break;
      }
      neutralScale = ref > 60 ? Math.min(2, 236 / ref) : 1;
    },
    map(c: Rgb): Rgb {
      const b2 = base(c);
      if (b2.neutral) return [Math.min(255, b2.c[0] * neutralScale), Math.min(255, b2.c[1] * neutralScale), Math.min(255, b2.c[2] * neutralScale)];
      // saturated paint: same exposure lift as the neutrals (capped), saturation restored by 25 %
      const k = Math.min(1.6, neutralScale);
      const l = lum(b2.c[0], b2.c[1], b2.c[2]);
      const o = b2.c.map((v) => Math.max(0, Math.min(255, (l + (v - l) * 1.25) * k))) as Rgb;
      return o;
    },
  };
}

interface Frame {
  prof: PreparedProfile;
  L: number;
  X: (px: number) => number;
  H: (py: number) => number;
  PX: (x: number) => number;
  PY: (y: number) => number;
}

function frameOf(prof: PreparedProfile, L: number): Frame {
  const { xMin, lengthPx, yWL, mppY } = prof;
  return {
    prof,
    L,
    X: (px) => ((px - xMin) / lengthPx) * L - L / 2,
    H: (py) => (yWL - py - 0.5) * mppY,
    PX: (x) => xMin + ((x + L / 2) / L) * lengthPx,
    PY: (y) => yWL - 0.5 - y / mppY,
  };
}

function rectSampler(f: Frame) {
  const { plane, bin } = f.prof;
  return (r: TwinRect, excludeDark = true): Rgb | null => {
    const px0 = Math.max(0, Math.floor(f.PX(r.x0)));
    const px1 = Math.min(plane.width - 1, Math.ceil(f.PX(r.x1)));
    const py0 = Math.max(0, Math.floor(f.PY(r.y1)));
    const py1 = Math.min(plane.height - 1, Math.ceil(f.PY(r.y0)));
    const R: number[] = [], G: number[] = [], B: number[] = [], Ls: number[] = [];
    const stepX = Math.max(1, Math.floor((px1 - px0 + 1) / 48));
    const stepY = Math.max(1, Math.floor((py1 - py0 + 1) / 24));
    for (let y = py0; y <= py1; y += stepY) {
      for (let x = px0; x <= px1; x += stepX) {
        const k = y * plane.width + x;
        if (!bin[k]) continue;
        R.push(plane.rgba[k * 4]); G.push(plane.rgba[k * 4 + 1]); B.push(plane.rgba[k * 4 + 2]);
        Ls.push(lum(plane.rgba[k * 4], plane.rgba[k * 4 + 1], plane.rgba[k * 4 + 2]));
      }
    }
    if (R.length === 0) return null;
    if (!excludeDark || R.length < 8) return medianRgb(R, G, B);
    // drop window glass and shadows: keep pixels at least 60 % as bright as the brighter half
    const mid = medianOf(Ls);
    const ref = medianOf(Ls.filter((v) => v >= mid));
    const r2: number[] = [], g2: number[] = [], b2: number[] = [];
    for (let i = 0; i < R.length; i++) {
      if (Ls[i] >= ref * 0.6) { r2.push(R[i]); g2.push(G[i]); b2.push(B[i]); }
    }
    return medianRgb(r2, g2, b2) ?? medianRgb(R, G, B);
  };
}

/** Rows of vessel pixels → runs, with gaps shorter than `gapPx` closed. */
function rowRuns(bin: Uint8Array, width: number, py: number, xa: number, xb: number, gapPx: number): [number, number][] {
  const runs: [number, number][] = [];
  let x = xa;
  while (x <= xb) {
    if (!bin[py * width + x]) { x++; continue; }
    let e = x;
    while (e + 1 <= xb && bin[py * width + e + 1]) e++;
    const last = runs[runs.length - 1];
    if (last && x - last[1] - 1 <= gapPx) last[1] = e;
    else runs.push([x, e]);
    x = e + 1;
  }
  return runs;
}

/** Window rows and windows: dark glass on light paint, measured per block / hull band. */
function measureWindows(f: Frame, regions: { rect: TwinRect; color: Rgb }[]): TwinRect[] {
  const { plane, bin } = f.prof;
  const out: TwinRect[] = [];
  const mpp = f.prof.mppX;
  for (const { rect, color } of regions) {
    const refL = lum(color[0], color[1], color[2]);
    if (refL < 70) continue; // dark paint: glass is not separable from it
    const px0 = Math.max(0, Math.ceil(f.PX(rect.x0)));
    const px1 = Math.min(plane.width - 1, Math.floor(f.PX(rect.x1)) - 1);
    const py0 = Math.max(0, Math.ceil(f.PY(rect.y1)));
    const py1 = Math.min(plane.height - 1, Math.floor(f.PY(rect.y0)));
    if (px1 - px0 < 3 || py1 - py0 < 2) continue;
    const W = px1 - px0 + 1;
    const dark = new Uint8Array(W * (py1 - py0 + 1));
    const rowFrac: number[] = [];
    for (let py = py0; py <= py1; py++) {
      let d = 0, n = 0;
      for (let px = px0; px <= px1; px++) {
        const k = py * plane.width + px;
        if (!bin[k]) continue;
        n++;
        const R = plane.rgba[k * 4], G = plane.rgba[k * 4 + 1], Bc = plane.rgba[k * 4 + 2];
        const l = lum(R, G, Bc);
        // glass reads dark and nearly neutral; livery lettering and stripes are saturated paint
        const chroma = Math.max(R, G, Bc) - Math.min(R, G, Bc);
        if (l < refL * 0.68 && chroma < 70) { d++; dark[(py - py0) * W + (px - px0)] = 1; }
      }
      rowFrac.push(n ? d / n : 0);
    }
    // bands of window rows
    let r = 0;
    while (r < rowFrac.length) {
      if (rowFrac[r] < 0.22) { r++; continue; }
      let e = r;
      while (e + 1 < rowFrac.length && rowFrac[e + 1] >= 0.22) e++;
      const hM = (e - r + 1) * f.prof.mppY;
      if (hM >= 0.35 && hM <= 3.6 && e - r + 1 >= 2) {
        // columns dark in at least half of the band's rows → windows
        const colDark: boolean[] = [];
        for (let c = 0; c < W; c++) {
          let d = 0;
          for (let rr = r; rr <= e; rr++) d += dark[rr * W + c];
          colDark.push(d >= (e - r + 1) * 0.5);
        }
        const gap = Math.max(1, Math.round(0.25 / mpp));
        let c = 0;
        const runs: [number, number][] = [];
        while (c < W) {
          if (!colDark[c]) { c++; continue; }
          let ce = c;
          while (ce + 1 < W && colDark[ce + 1]) ce++;
          const last = runs[runs.length - 1];
          if (last && c - last[1] - 1 <= gap) last[1] = ce;
          else runs.push([c, ce]);
          c = ce + 1;
        }
        for (const [a, b] of runs) {
          const wM = (b - a + 1) * mpp;
          if (wM < 0.3) continue;
          out.push({ x0: f.X(px0 + a), x1: f.X(px0 + b + 1), y0: f.H(py0 + e) - f.prof.mppY / 2, y1: f.H(py0 + r) + f.prof.mppY / 2 });
        }
      }
      r = e + 1;
    }
  }
  return out.slice(0, 3000);
}

/** Lifeboats and rescue boats: compact orange shapes on the superstructure. */
function measureLifeboats(f: Frame, deckHeight: number, blocks: TwinBlock[]): (TwinRect & { color: Rgb })[] {
  const { plane, bin } = f.prof;
  const W = plane.width;
  const yDeckPx = Math.floor(f.PY(deckHeight + 0.8));
  const orange = new Uint8Array(W * plane.height);
  for (let py = 0; py < Math.min(plane.height, yDeckPx); py++) {
    for (let px = 0; px < W; px++) {
      const k = py * W + px;
      if (!bin[k]) continue;
      const r = plane.rgba[k * 4], g = plane.rgba[k * 4 + 1], b = plane.rgba[k * 4 + 2];
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mx < 115 || mx - mn < 0.5 * mx) continue;
      let h = 0;
      if (mx === r) h = (60 * (g - b)) / (mx - mn);
      else continue;
      if (h >= 8 && h <= 45) orange[k] = 1;
    }
  }
  const seen = new Uint8Array(orange.length);
  const out: (TwinRect & { color: Rgb })[] = [];
  const mppX = f.prof.mppX, mppY = f.prof.mppY;
  const stack: number[] = [];
  for (let k0 = 0; k0 < orange.length; k0++) {
    if (!orange[k0] || seen[k0]) continue;
    let minX = W, maxX = 0, minY = plane.height, maxY = 0, area = 0;
    const R: number[] = [], G: number[] = [], B: number[] = [];
    stack.push(k0);
    seen[k0] = 1;
    while (stack.length) {
      const k = stack.pop()!;
      const x = k % W, y = (k - x) / W;
      area++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (R.length < 400) { R.push(plane.rgba[k * 4]); G.push(plane.rgba[k * 4 + 1]); B.push(plane.rgba[k * 4 + 2]); }
      for (const n of [k - 1, k + 1, k - W, k + W]) {
        if (n < 0 || n >= orange.length || seen[n] || !orange[n]) continue;
        if (Math.abs((n % W) - x) > 1) continue;
        seen[n] = 1;
        stack.push(n);
      }
    }
    const lenM = (maxX - minX + 1) * mppX, hM = (maxY - minY + 1) * mppY;
    const fill = area / ((maxX - minX + 1) * (maxY - minY + 1));
    if (lenM < 3 || lenM > 14 || hM < 0.9 || hM > 4.5 || lenM / hM < 1.6 || fill < 0.5) continue;
    const rect = { x0: f.X(minX), x1: f.X(maxX + 1), y0: f.H(maxY) - mppY / 2, y1: f.H(minY) + mppY / 2 };
    const cx = (rect.x0 + rect.x1) / 2;
    const onSuper = blocks.some((b) => b.kind === 'superstructure' && cx >= b.x0 - 2 && cx <= b.x1 + 2);
    if (!onSuper) continue;
    out.push({ ...rect, color: medianRgb(R, G, B) ?? [230, 110, 30] });
  }
  return out.slice(0, 24);
}

function measureSide(f: Frame, deckHeight: number, blocks: TwinBlock[], bands: TwinHullBand[], sample: (r: TwinRect, ex?: boolean) => Rgb | null): TwinSideMeasurements {
  const regions: { rect: TwinRect; color: Rgb }[] = [];
  for (const b of blocks) {
    if (b.kind !== 'superstructure') continue;
    const c = sample({ x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1 }) ?? b.color;
    regions.push({ rect: { x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1 }, color: c });
  }
  for (const band of bands) {
    if (band.y0 < 0.8) continue;
    regions.push({ rect: { x0: -f.L / 2 + 0.06 * f.L, x1: f.L / 2 - 0.08 * f.L, y0: band.y0, y1: band.y1 }, color: band.color });
  }
  return { windows: measureWindows(f, regions), lifeboats: measureLifeboats(f, deckHeight, blocks) };
}

export interface TwinMeasureInput {
  image: RawRgbaImage;
  mask: Float32Array;
  loaMeters: number;
  beamMeters: number;
  draftMeters: number;
  bowSide?: 'auto' | 'left' | 'right';
  otherSide?: { image: RawRgbaImage; mask: Float32Array };
  /** Ship type from the official record (e.g. "container ship"); used only to read the photo. */
  vesselType?: string | null;
  /** Camera yaw known beforehand (skips the estimate). */
  view?: PhotoView;
  /** CAELUS Core vision agent's reading of the camera yaw, when it ran. */
  viewHint?: { yawDeg: number; confidence: number } | null;
}

/** Deck-to-deck height of accommodation and passenger decks (naval architecture practice: 2.8–3.2 m). */
export const STANDARD_DECK_PITCH_M = 3.0;

/**
 * Spacing of the window decks on the photographed side: rows of at least three windows, stacked one
 * deck apart. Returns null unless at least three such rows stand at a regular spacing.
 */
export function windowDeckPitch(windows: TwinRect[]): { pitch: number; decks: number } | null {
  const rows: { y: number; n: number; x0: number; x1: number }[] = [];
  for (const w of [...windows].sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1))) {
    const y = (w.y0 + w.y1) / 2;
    const last = rows[rows.length - 1];
    if (last && Math.abs(y - last.y) < 0.6) {
      last.y = (last.y * last.n + y) / (last.n + 1);
      last.n++;
      last.x0 = Math.min(last.x0, w.x0);
      last.x1 = Math.max(last.x1, w.x1);
    } else rows.push({ y, n: 1, x0: w.x0, x1: w.x1 });
  }
  const decks = rows.filter((r) => r.n >= 3).sort((a, b) => a.y - b.y);
  if (decks.length < 3) return null;
  const diffs = decks.slice(1).map((r, i) => r.y - decks[i].y).filter((d) => d > 1.2);
  if (diffs.length < 2) return null;
  const minD = Math.min(...diffs);
  // a deck without windows shows up as a double gap: keep the single-deck gaps
  const single = diffs.filter((d) => d < 1.6 * minD);
  if (single.length < 2) return null;
  const pitch = medianOf(single);
  // regular stacking only: every single gap within 20 % of the median
  if (single.some((d) => Math.abs(d - pitch) > 0.2 * pitch)) return null;
  return { pitch, decks: single.length + 1 };
}

/**
 * Highest main deck (m above the waterline) a hull of this type and size has: moulded depth by the
 * usual length-to-depth ratios (cargo ≈ L/11, high-speed craft ≈ L/10), less the lightest draft (about
 * 45 % of the design draft), plus 1 m. Ships whose hull side runs up through vehicle or passenger
 * decks (ferries, cruise ships) and unknown types get no ceiling.
 */
export function maxFreeboard(L: number, T: number, vesselType: string | null | undefined): { capM: number; kind: string } | null {
  const t = String(vesselType ?? '').toLowerCase();
  if (!t || /ferry|ro-?pax|passenger|cruise|ro-?ro|car carrier/.test(t) && !/catamaran|hsc|high[\s_-]?speed/.test(t)) return null;
  if (/catamaran|\bhsc\b|high[\s_-]?speed|wave[\s_-]?pierc/.test(t)) return { capM: L / 10 + 1, kind: 'high-speed craft' };
  if (/tanker|chemical|bulk|container|feeder|cargo|lng|lpg|gas|reefer/.test(t)) return { capM: L / 11 - 0.45 * T + 1, kind: 'cargo hull' };
  if (/offshore|supply|psv|ahts|construction|tug/.test(t)) return { capM: L / 9 - 0.45 * T + 1, kind: 'offshore hull' };
  return null;
}

/** Share of the ship's length the outline covers at a height of `frac` × the photo height above the waterline. */
function outlineCover(prof: PreparedProfile, frac: number): number {
  const W = prof.plane.width;
  const y = Math.round(prof.yWL - frac * prof.heightPx);
  if (y < 0 || y >= prof.plane.height) return 0;
  let c = 0, t = 0;
  for (let x = prof.xMin; x <= prof.xMax; x++) { t++; if (prof.bin[y * W + x]) c++; }
  return t ? c / t : 0;
}

/** Hull lost against the water: the band just above the waterline is much shorter than the ship higher up. */
export function hullOutlineCheck(prof: PreparedProfile): { hullCover: number; upperCover: number } | null {
  const hullCover = Math.max(outlineCover(prof, 0.08), outlineCover(prof, 0.12));
  const upperCover = Math.max(outlineCover(prof, 0.25), outlineCover(prof, 0.3));
  return hullCover < 0.7 && upperCover - hullCover > 0.2 ? { hullCover, upperCover } : null;
}

export function measureVesselFromPhoto(input: TwinMeasureInput): TwinMeasurements {
  const first = measureOnce(input, null);
  const L = Math.max(5, input.loaMeters);
  const B = Math.max(1, input.beamMeters);
  const deck = windowDeckPitch(first.sides.near.windows);
  const prof = prepareProfile(input.image, input.mask, input.bowSide ?? 'auto', 'right', L, { catamaran: isCatamaranType(input.vesselType) });
  // Window decks read as if side-on: between a real deck pitch and what a ~60° angle would show.
  const pitchSideOn = deck && deck.pitch >= 2.4 && deck.pitch <= 6.5 ? deck.pitch : null;
  const view =
    input.view ??
    estimatePhotoView({
      prof,
      L,
      B,
      vesselType: input.vesselType,
      windowPitchSideOnM: pitchSideOn,
      hint: input.viewHint ?? null,
    });
  if (view.yawRad === 0) return { ...first, view };
  const second = measureOnce(input, view);
  return {
    ...second,
    view,
    ...(deck && pitchSideOn && view.source === 'window-decks'
      ? { heightCalibration: { factor: view.foreshortening, measuredPitchM: deck.pitch, standardPitchM: STANDARD_DECK_PITCH_M, decks: deck.decks } }
      : {}),
  };
}

function measureOnce(input: TwinMeasureInput, view: PhotoView | null): TwinMeasurements {
  const L = Math.max(5, input.loaMeters);
  const B = Math.max(1, input.beamMeters);
  const T = Math.max(0.3, input.draftMeters);
  const catamaran = isCatamaranType(input.vesselType);
  const prof0 = prepareProfile(input.image, input.mask, input.bowSide ?? 'auto', 'right', L, { catamaran });
  const outlineWarning = hullOutlineCheck(prof0);
  const prof = view && view.yawRad !== 0 ? rectifyProfile(prof0, view.yawRad, L, B, view.heightScale ?? 1) : prof0;
  const f = frameOf(prof, L);
  const { plane, bin, xMin, xMax, yWL, yTop, mppX, mppY } = prof;
  const W = plane.width;

  // --- outline: top of each column
  const topPy = new Int32Array(xMax + 1).fill(-1);
  for (let px = xMin; px <= xMax; px++) {
    for (let py = Math.max(0, yTop - 1); py < yWL; py++) {
      if (bin[py * W + px]) { topPy[px] = py; break; }
    }
  }
  // --- main deck: freeboard at the forward shoulder (forecastle)
  const fore: number[] = [];
  for (let px = Math.round(xMin + 0.86 * prof.lengthPx); px <= Math.round(xMin + 0.98 * prof.lengthPx); px++) {
    if (px <= xMax && topPy[px] >= 0) fore.push(f.H(topPy[px]) + mppY / 2);
  }
  const topHeight = (yWL - yTop) * mppY;
  // the forecastle is the low plateau of the forward outline (the superstructure front may reach into it)
  const foreSorted = [...fore].sort((a, b) => a - b);
  const foreDeck = foreSorted.length ? foreSorted[Math.floor(foreSorted.length * 0.3)] : 0.3 * topHeight;
  // The hull side is one continuous, evenly painted plate along the whole length; above the main deck the
  // outline breaks up (gaps between structures) or the colours scatter (containers, deck piping, cranes).
  // The first rows where that happens, scanning up from the waterline amidships, are the deck edge.
  let sideTop = Infinity;
  {
    const a = Math.round(xMin + 0.12 * prof.lengthPx), b = Math.round(xMin + 0.88 * prof.lengthPx);
    let bad = 0;
    let maxCover = 0;
    for (let py = yWL - 2; py > yTop; py--) {
      const cols: number[] = [];
      let cover = 0, tot = 0;
      const R: number[] = [], G: number[] = [], Bc: number[] = [];
      for (let px = a; px <= b; px += 2) {
        tot++;
        const k = py * W + px;
        if (!bin[k]) continue;
        cover++;
        cols.push(k);
        R.push(plane.rgba[k * 4]); G.push(plane.rgba[k * 4 + 1]); Bc.push(plane.rgba[k * 4 + 2]);
      }
      // uniformity within 8 stretches along the length (light falls off from bow to stern)
      let uniform = 0;
      const seg = Math.max(1, Math.ceil(cols.length / 8));
      for (let s0 = 0; s0 < cols.length; s0 += seg) {
        const part = cols.slice(s0, s0 + seg);
        const med = medianRgb(R.slice(s0, s0 + seg), G.slice(s0, s0 + seg), Bc.slice(s0, s0 + seg));
        if (med) for (const k of part) if (dist([plane.rgba[k * 4], plane.rgba[k * 4 + 1], plane.rgba[k * 4 + 2]], med) < 45) uniform++;
      }
      const cv = tot > 0 ? cover / tot : 0;
      maxCover = Math.max(maxCover, cv);
      const ok = cv >= 0.88 * maxCover && cols.length > 0 && uniform / cols.length >= 0.5;
      bad = ok ? 0 : bad + 1;
      if (bad >= 3 && f.H(py + 2) > 0.8) { sideTop = f.H(py + 2) + mppY / 2; break; }
    }
  }
  const deckRead = Math.max(Math.min(1.2, 0.5 * topHeight), Math.min(foreDeck, sideTop, 0.6 * topHeight));
  const fbCap = maxFreeboard(L, T, input.vesselType);
  const deckHeight = fbCap && deckRead > fbCap.capM ? fbCap.capM : deckRead;
  const deckRule = fbCap && deckRead > fbCap.capM ? { measuredM: deckRead, capM: fbCap.capM, kind: fbCap.kind } : undefined;
  const deckPy = Math.round(yWL - deckHeight / mppY);

  // --- stem and stern outline from the waterline to the deck
  const profileHeights: number[] = [];
  const stemX: number[] = [];
  const sternX: number[] = [];
  for (let py = yWL - 1; py >= deckPy; py--) {
    let a = -1, b = -1;
    for (let px = xMin; px <= xMax; px++) if (bin[py * W + px]) { if (a < 0) a = px; b = px; }
    if (a < 0) continue;
    profileHeights.push(f.H(py));
    sternX.push(f.X(a));
    stemX.push(f.X(b + 1));
  }
  const smooth = (arr: number[]) => arr.map((_, i) => medianOf(arr.slice(Math.max(0, i - 2), i + 3)));
  const stemS = smooth(stemX);
  const sternS = smooth(sternX);
  // The bow wave and spray blur the lowest rows: the stem at the waterline continues the rake above it.
  if (stemS.length > 6) {
    const k = Math.min(stemS.length - 1, Math.max(3, Math.round(stemS.length * 0.18)));
    for (let i = 0; i < k; i++) stemS[i] = Math.min(stemS[i], stemS[k] + (stemS[k] - stemS[Math.min(stemS.length - 1, 2 * k)]) * ((k - i) / k));
  }

  // --- hull paint bands from the waterline to the deck (median colour of each pixel row amidships)
  const rowColors: { y: number; c: Rgb }[] = [];
  const ax = Math.round(xMin + 0.15 * prof.lengthPx), bx = Math.round(xMin + 0.85 * prof.lengthPx);
  for (let py = yWL - 1; py >= deckPy; py--) {
    const R: number[] = [], G: number[] = [], Bc: number[] = [];
    for (let px = ax; px <= bx; px += 2) {
      const k = py * W + px;
      if (!bin[k]) continue;
      R.push(plane.rgba[k * 4]); G.push(plane.rgba[k * 4 + 1]); Bc.push(plane.rgba[k * 4 + 2]);
    }
    const c = medianRgb(R, G, Bc);
    if (c) rowColors.push({ y: f.H(py), c });
  }
  const hullBands: TwinHullBand[] = [];
  for (let i = 0; i < rowColors.length; i++) {
    const cur = hullBands[hullBands.length - 1];
    const { y, c } = rowColors[i];
    const next = rowColors[i + 1]?.c ?? c;
    if (cur && (dist(cur.color, c) < 48 || dist(cur.color, next) < 48)) {
      cur.y1 = y + mppY / 2;
      continue;
    }
    hullBands.push({ y0: Math.max(0, y - mppY / 2), y1: y + mppY / 2, color: c });
  }
  // merge slivers (< 0.3 m) into the band below, then re-take each band's colour as its median
  for (let i = hullBands.length - 1; i > 0; i--) {
    if (hullBands[i].y1 - hullBands[i].y0 < 0.3) {
      hullBands[i - 1].y1 = hullBands[i].y1;
      hullBands.splice(i, 1);
    }
  }
  if (hullBands.length === 0) hullBands.push({ y0: 0, y1: deckHeight, color: [60, 70, 80] });
  hullBands[0].y0 = 0;
  hullBands[hullBands.length - 1].y1 = deckHeight;
  const sampleNear = rectSampler(f);
  for (const band of hullBands) {
    band.color = sampleNear({ x0: -L * 0.35, x1: L * 0.35, y0: band.y0, y1: band.y1 }, false) ?? band.color;
  }

  // --- deck colour: just inside the top outline where the hull itself is the top
  const DR: number[] = [], DG: number[] = [], DB: number[] = [];
  for (let px = xMin; px <= xMax; px++) {
    const t = topPy[px];
    if (t < 0 || f.H(t) > deckHeight + 1.5) continue;
    for (let py = t + 1; py <= t + 3 && py < yWL; py++) {
      const k = py * W + px;
      if (bin[k]) { DR.push(plane.rgba[k * 4]); DG.push(plane.rgba[k * 4 + 1]); DB.push(plane.rgba[k * 4 + 2]); }
    }
  }
  const deckColor = medianRgb(DR, DG, DB) ?? [150, 150, 145];

  // --- blocks above the deck: pixel rows → runs → vertically continuous blocks
  const gapPx = Math.max(2, Math.round(1.2 / mppX));
  const tolPx = Math.max(3, Math.round(2.0 / mppX));
  interface Active { rows: { py: number; a: number; b: number }[]; open: boolean }
  const blocksPx: Active[] = [];
  let active: Active[] = [];
  for (let py = deckPy - 1; py >= Math.max(0, yTop); py--) {
    const runs = rowRuns(bin, W, py, xMin, xMax, gapPx);
    const used = new Array(runs.length).fill(false);
    const next: Active[] = [];
    for (const blk of active) {
      const last = blk.rows[blk.rows.length - 1];
      let best = -1, bestCost = Infinity;
      for (let i = 0; i < runs.length; i++) {
        if (used[i]) continue;
        const [a, b] = runs[i];
        if (b < last.a || a > last.b) continue;
        const cost = Math.abs(a - last.a) + Math.abs(b - last.b);
        if (Math.abs(a - last.a) <= tolPx && Math.abs(b - last.b) <= tolPx && cost < bestCost) { best = i; bestCost = cost; }
      }
      if (best >= 0) {
        used[best] = true;
        blk.rows.push({ py, a: runs[best][0], b: runs[best][1] });
        next.push(blk);
      }
    }
    for (let i = 0; i < runs.length; i++) {
      if (used[i]) continue;
      const blk: Active = { rows: [{ py, a: runs[i][0], b: runs[i][1] }], open: true };
      blocksPx.push(blk);
      next.push(blk);
    }
    active = next;
  }
  // merge fragments: a thin block sitting on top of another and within its length continues it
  // (funnel tops, railings and deck edges otherwise split one structure into slabs)
  {
    const rowH = 1;
    let merged = true;
    while (merged) {
      merged = false;
      for (const top of blocksPx) {
        if (!top.open || top.rows.length === 0) continue;
        const first = top.rows[0];
        const hgt = top.rows.length * mppY;
        if (hgt > 1.4) continue;
        let minA = Infinity, maxB = -Infinity;
        for (const r of top.rows) { minA = Math.min(minA, r.a); maxB = Math.max(maxB, r.b); }
        const host = blocksPx.find((b) => {
          if (b === top || !b.open || b.rows.length === 0) return false;
          const last = b.rows[b.rows.length - 1];
          if (last.py - first.py !== rowH) return false;
          if (minA >= last.a - tolPx && maxB <= last.b + tolPx) return true;
          // a thin cap whose centre stands on the block (funnel top, exhaust casing) belongs to it
          const c = (minA + maxB) / 2;
          return c >= last.a && c <= last.b && maxB - minA <= 2.5 * (last.b - last.a + 1);
        });
        if (!host) continue;
        host.rows.push(...top.rows);
        top.open = false;
        merged = true;
      }
    }
  }
  const blocks: TwinBlock[] = [];
  // Support: nothing overhangs the hull's deck ends, and each row may overhang the row beneath it by at
  // most a steep rake (railing rows and open-deck edges otherwise become floating slabs).
  const deckAft = sternS.length ? sternS[sternS.length - 1] : -L / 2;
  const deckFwd = stemS.length ? stemS[stemS.length - 1] : L / 2;
  const rake = 2.5 * mppY;
  for (const bp of blocksPx) {
    if (!bp.open) continue;
    const rows: TwinBlockRow[] = [];
    for (const r of bp.rows) {
      let x0 = Math.max(f.X(r.a), deckAft - 0.5);
      let x1 = Math.min(f.X(r.b + 1), deckFwd + 0.5);
      const prev = rows[rows.length - 1];
      if (prev) {
        x0 = Math.max(x0, prev.x0 - rake);
        x1 = Math.min(x1, prev.x1 + rake);
      }
      if (x1 - x0 < mppX) continue;
      rows.push({ y: f.H(r.py), x0, x1 });
    }
    if (rows.length === 0) continue;
    const y0 = rows[0].y - mppY / 2;
    const y1 = rows[rows.length - 1].y + mppY / 2;
    const length = medianOf(rows.map((r) => r.x1 - r.x0));
    if (y1 - y0 < 0.6 && length < 3) continue;
    if ((y1 - y0) * length < 1.2) continue;
    const x0 = Math.min(...rows.map((r) => r.x0));
    const x1 = Math.max(...rows.map((r) => r.x1));
    const color = sampleNear({ x0, x1, y0, y1 }) ?? [200, 200, 200];
    blocks.push({ kind: 'superstructure', rows, y0, y1, x0, x1, length, color });
  }

  // --- container stacks, column by column: above the deck, many saturated colours changing every tier
  const cargoCol = new Uint8Array(W);
  // Container stacks only on ships that carry containers: on any other type the same colourful
  // clutter is cranes, piping or deck cargo, which the photo shows as it is.
  const carriesContainers = !input.vesselType || /container|feeder|teu|multi-?purpose|general cargo/i.test(input.vesselType);
  if (carriesContainers) {
    const raw = new Uint8Array(W);
    for (let px = xMin; px <= xMax; px++) {
      const t = topPy[px];
      if (t < 0 || f.H(t) < deckHeight + 2.4) continue;
      let sat = 0, n = 0, changes = 0, prev = -1;
      for (let py = deckPy - 1; py >= t; py--) {
        const k = py * W + px;
        if (!bin[k]) continue;
        const r = plane.rgba[k * 4], g = plane.rgba[k * 4 + 1], bb = plane.rgba[k * 4 + 2];
        const mx = Math.max(r, g, bb), mn = Math.min(r, g, bb);
        n++;
        let q: number;
        if (mx > 50 && mx - mn > 0.45 * mx && mx - mn > 45) {
          sat++;
          let h: number;
          if (mx === r) h = ((g - bb) / (mx - mn) + 6) % 6;
          else if (mx === g) h = (bb - r) / (mx - mn) + 2;
          else h = (r - g) / (mx - mn) + 4;
          q = Math.floor(h);
        } else q = mx > 170 ? 7 : mx > 80 ? 8 : 9;
        if (prev >= 0 && q !== prev) changes++;
        prev = q;
      }
      const tiersSeen = (f.H(t) - deckHeight) / 2.59;
      const span = deckPy - t;
      if (n > 0 && n >= 0.85 * span && sat / n > 0.35 && changes >= Math.max(3, 0.8 * tiersSeen)) raw[px] = 1;
    }
    const rad = Math.max(2, Math.round(3 / mppX));
    const sm = new Uint8Array(W);
    for (let px = xMin; px <= xMax; px++) {
      let c = 0, tot = 0;
      for (let k = px - rad; k <= px + rad; k++) if (k >= xMin && k <= xMax) { tot++; c += raw[k]; }
      sm[px] = c * 2 > tot ? 1 : 0;
    }
    // The official record says container ship: everything standing on deck outside the accommodation
    // house (the tallest structure, bridge on top) is the container stack, whatever the box colours.
    if (input.vesselType && /contain/i.test(input.vesselType)) {
      const tops = new Float32Array(W);
      const rad3 = Math.max(2, Math.round(2 / mppX));
      for (let x = xMin; x <= xMax; x++) {
        const win: number[] = [];
        for (let k = x - rad3; k <= x + rad3; k++) if (k >= xMin && k <= xMax && topPy[k] >= 0) win.push(f.H(topPy[k]));
        tops[x] = win.length ? medianOf(win) : 0;
      }
      let peak = xMin;
      for (let x = xMin; x <= xMax; x++) if (tops[x] > tops[peak]) peak = x;
      const houseMin = deckHeight + 0.75 * (tops[peak] - deckHeight);
      let a = peak, b = peak;
      while (a - 1 >= xMin && tops[a - 1] >= houseMin) a--;
      while (b + 1 <= xMax && tops[b + 1] >= houseMin) b++;
      const pad = Math.round(1.5 / mppX);
      for (let x = xMin; x <= xMax; x++) {
        if (x >= a - pad && x <= b + pad) { sm[x] = 0; continue; }
        if (tops[x] >= deckHeight + 2.5) sm[x] = 1;
      }
    }
    // only long runs are container bays (a funnel logo or a coloured deckhouse is not)
    const minRun = Math.max(12, 0.08 * L) / mppX;
    let px = xMin;
    while (px <= xMax) {
      if (!sm[px]) { px++; continue; }
      let e = px;
      while (e + 1 <= xMax && sm[e + 1]) e++;
      if (e - px + 1 >= minRun) for (let k = px; k <= e; k++) cargoCol[k] = 1;
      px = e + 1;
    }
  }
  // split blocks where they run over container columns: the stacks become cargo blocks of their own
  {
    const out: TwinBlock[] = [];
    for (const b of blocks) {
      const segs: { x0: number; x1: number; cargo: boolean }[] = [];
      for (let px = Math.max(xMin, Math.floor(f.PX(b.x0))); px <= Math.min(xMax, Math.ceil(f.PX(b.x1))); px++) {
        const cg = cargoCol[px] === 1;
        const last = segs[segs.length - 1];
        if (last && last.cargo === cg) last.x1 = f.X(px + 1);
        else segs.push({ x0: f.X(px), x1: f.X(px + 1), cargo: cg });
      }
      const hasCargo = segs.some((sg) => sg.cargo && sg.x1 - sg.x0 > 6);
      if (!hasCargo) { out.push(b); continue; }
      for (const sg of segs) {
        if (sg.x1 - sg.x0 < 1) continue;
        const rows = b.rows
          .map((r) => ({ y: r.y, x0: Math.max(r.x0, sg.x0), x1: Math.min(r.x1, sg.x1) }))
          .filter((r) => r.x1 - r.x0 > mppX);
        if (rows.length === 0) continue;
        const y0 = rows[0].y - mppY / 2, y1 = rows[rows.length - 1].y + mppY / 2;
        const x0 = Math.min(...rows.map((r) => r.x0)), x1 = Math.max(...rows.map((r) => r.x1));
        const length = medianOf(rows.map((r) => r.x1 - r.x0));
        const nb: TwinBlock = { kind: sg.cargo ? 'cargo' : 'superstructure', rows, y0, y1, x0, x1, length, color: sampleNear({ x0, x1, y0, y1 }) ?? b.color };
        out.push(nb);
      }
    }
    blocks.length = 0;
    blocks.push(...out);
  }

  // --- classify: masts, container stacks, funnel
  const mastMax = Math.max(2.2, 0.018 * L);
  let biggest: TwinBlock | null = null;
  for (const b of blocks) {
    if (b.kind === 'cargo') continue;
    if (b.length < mastMax && b.y1 - b.y0 > 1.5) { b.kind = 'mast'; continue; }
    if (!biggest || b.length * (b.y1 - b.y0) > biggest.length * (biggest.y1 - biggest.y0)) biggest = b;
  }
  const superColor: Rgb = biggest?.color ?? [220, 220, 220];
  for (const b of blocks) {
    if (b.kind === 'mast' || b.kind === 'cargo') continue;
    // chroma spread: container stacks are many saturated colours side by side
    const px0 = Math.round(f.PX(b.x0)), px1 = Math.round(f.PX(b.x1)) - 1;
    const py0 = Math.round(f.PY(b.y1)), py1 = Math.round(f.PY(b.y0));
    const hues: number[] = [];
    let sat = 0, n = 0;
    for (let py = py0; py <= py1; py += 2) {
      for (let px = px0; px <= px1; px += 2) {
        const k = py * W + px;
        if (k < 0 || k >= bin.length || !bin[k]) continue;
        const r = plane.rgba[k * 4], g = plane.rgba[k * 4 + 1], bb = plane.rgba[k * 4 + 2];
        const mx = Math.max(r, g, bb), mn = Math.min(r, g, bb);
        n++;
        if (mx > 60 && mx - mn > 0.35 * mx) {
          sat++;
          let h: number;
          if (mx === r) h = ((g - bb) / (mx - mn) + 6) % 6;
          else if (mx === g) h = (bb - r) / (mx - mn) + 2;
          else h = (r - g) / (mx - mn) + 4;
          hues.push(Math.floor(h));
        }
      }
    }
    const distinctHues = new Set(hues).size;
    const satFrac = n ? sat / n : 0;
    if (carriesContainers && b.y0 <= deckHeight + 1.6 && b.length > 0.12 * L && satFrac > 0.3 && distinctHues >= 3) {
      b.kind = 'cargo';
      continue;
    }
    const cx = (b.x0 + b.x1) / 2;
    if (b !== biggest && dist(b.color, superColor) > 70 && b.length < 0.25 * L && b.y1 > deckHeight + 0.55 * (topHeight - deckHeight) && cx < L * 0.25) {
      b.kind = 'funnel';
    }
  }
  // anything standing on a funnel (exhaust casing, cap, pipes) is part of the funnel
  for (const b of [...blocks].sort((p, q) => p.y0 - q.y0)) {
    if (b.kind === 'funnel' || b.kind === 'cargo') continue;
    const cx = (b.x0 + b.x1) / 2;
    const base = blocks.find((fb) => fb.kind === 'funnel' && Math.abs(b.y0 - fb.y1) < 0.6 && cx >= fb.x0 - 1 && cx <= fb.x1 + 1);
    if (base && (b.kind !== 'mast' || b.length > 1.2)) b.kind = 'funnel';
  }
  // container cells: 20 ft bays × 8 ft 6 in tiers, colours measured cell by cell
  for (const b of blocks) {
    if (b.kind !== 'cargo') continue;
    const cells: TwinContainerCell[] = [];
    const bay = 6.1, tier = 2.59;
    for (let x = b.x0; x + bay * 0.6 <= b.x1; x += bay) {
      for (let y = Math.max(deckHeight, b.y0); y + tier * 0.6 <= b.y1; y += tier) {
        const r = { x0: x + 0.15, x1: Math.min(b.x1, x + bay) - 0.15, y0: y + 0.1, y1: Math.min(b.y1, y + tier) - 0.1 };
        let hit = 0, tot = 0;
        for (let py = Math.round(f.PY(r.y1)); py <= Math.round(f.PY(r.y0)); py++) {
          for (let px = Math.round(f.PX(r.x0)); px <= Math.round(f.PX(r.x1)); px++) {
            tot++;
            if (py >= 0 && px >= 0 && py < plane.height && px < W && bin[py * W + px]) hit++;
          }
        }
        if (tot === 0 || hit / tot < 0.55) continue;
        const color = sampleNear(r, false);
        if (color) cells.push({ x0: x, x1: Math.min(b.x1, x + bay), y0: y, y1: Math.min(b.y1, y + tier), color });
      }
    }
    b.containers = cells;
  }

  const near = measureSide(f, deckHeight, blocks, hullBands, sampleNear);

  // --- photo colours → paint colours (exposure, white balance, neutral paints)
  const paint = paintMapper(plane, bin);
  const calBlocks = blocks.filter((b) => b.kind === 'superstructure');
  paint.calibrate(
    [...hullBands.map((b) => b.color), ...calBlocks.map((b) => b.color)],
    [...hullBands.map((b) => (b.y1 - b.y0) * L * 0.7), ...calBlocks.map((b) => (b.y1 - b.y0) * b.length)]
  );
  for (const band of hullBands) band.color = paint.map(band.color);
  for (const b of blocks) {
    b.color = paint.map(b.color);
    if (b.containers) for (const c of b.containers) c.color = paint.map(c.color);
  }
  for (const lb of near.lifeboats) lb.color = paint.map(lb.color);
  const deckPaint = paint.map(deckColor);
  const livery: LiveryPhoto[] = [];
  const nearLivery = liveryFromProfile(prof, L, (c) => paint.map(c));
  if (nearLivery) livery.push(nearLivery);

  // --- the other side, when photographed: measured in the same bow-right frame
  let far: TwinSideMeasurements | null = null;
  let sampleFar: ((r: TwinRect, ex?: boolean) => Rgb | null) | null = null;
  if (input.otherSide) {
    try {
      const prof2raw = prepareProfile(input.otherSide.image, input.otherSide.mask, 'auto', 'right', L, { catamaran });
      const view2 = estimatePhotoView({ prof: prof2raw, L, B, vesselType: input.vesselType });
      const prof2 = view2.yawRad !== 0 ? rectifyProfile(prof2raw, view2.yawRad, L, B, view2.heightScale ?? 1) : prof2raw;
      const f2 = frameOf(prof2, L);
      const raw2 = rectSampler(f2);
      const paint2 = paintMapper(prof2.plane, prof2.bin);
      paint2.calibrate(hullBands.map((b) => raw2({ x0: -L * 0.35, x1: L * 0.35, y0: b.y0, y1: b.y1 }, false) ?? b.color));
      sampleFar = (r, ex) => {
        const c = raw2(r, ex);
        return c ? paint2.map(c) : null;
      };
      far = measureSide(f2, deckHeight, blocks, hullBands.map((b) => ({ ...b, color: raw2({ x0: -L * 0.35, x1: L * 0.35, y0: b.y0, y1: b.y1 }, false) ?? b.color })), raw2);
      for (const lb of far.lifeboats) lb.color = paint2.map(lb.color);
      // the second photo dresses the other side only if it really shows the other side
      const farSide: 1 | -1 = prof2.bowSide === 'right' ? 1 : -1;
      if (!nearLivery || farSide !== nearLivery.zSign) {
        const farLivery = liveryFromProfile(prof2, L, (c) => paint2.map(c));
        if (farLivery) livery.push(farLivery);
      }
    } catch {
      far = null;
      sampleFar = null;
    }
  }

  return {
    loa: L,
    beam: B,
    draft: T,
    bowSide: prof.bowSide,
    catamaran,
    metersPerPixel: mppX,
    deckHeight,
    topHeight,
    profileHeights,
    stemX: stemS,
    sternX: sternS,
    hullBands,
    deckColor: deckPaint,
    blocks,
    sides: { near, far },
    livery,
    ...(deckRule ? { deckRule } : {}),
    ...(outlineWarning ? { outlineWarning } : {}),
    sampleColor: (side, r, ex = true) => {
      if (side === 'far' && sampleFar) return sampleFar(r, ex);
      const c = sampleNear(r, ex);
      return c ? paint.map(c) : null;
    },
  };
}
