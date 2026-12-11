/**
 * Where the camera stood: most ship photos are not taken side-on but from a bow or stern quarter. The
 * ship's length then shows foreshortened while its heights do not, and part of the photo is the bow (or
 * the transom) seen at an angle rather than the ship's side. Reading such a photo as a side elevation
 * makes the ship far too tall and smears the bow over the side.
 *
 * This module estimates the camera's yaw (angle between the line of sight and the ship's beam) and
 * unfolds the photographed side into a true side elevation at the official length and a single, honest
 * vertical scale. Weak perspective: the camera is far from the ship compared with the ship's size.
 *
 * Frame (bow-right profile plane): X along the ship (stern −L/2 … bow +L/2), the photographed side is
 * +Z (towards the camera). Yaw > 0: the camera stands towards the bow (bow quarter); < 0: stern quarter.
 */
import type { PreparedProfile } from './profileReconstruction';

/** Half-breadth fraction at main-deck level along the length (0 = stern, 1 = stem). */
export function deckBreadthFraction(s: number): number {
  if (s < 0.06) return 0.86 + 0.14 * (s / 0.06);
  if (s <= 0.68) return 1;
  const u = Math.min(1, (s - 0.68) / 0.32);
  return Math.max(0, 1 - Math.pow(u, 1.7));
}

/** Horizontal image coordinate (in metres of the image plane) of a hull point seen at `yaw`. */
function imageX(s: number, side: 1 | -1, yaw: number, L: number, B: number): number {
  return (s - 0.5) * L * Math.cos(yaw) - side * (B / 2) * deckBreadthFraction(s) * Math.sin(yaw);
}

/** Image-plane extent of the ship's deck outline seen at `yaw`, and the photographed side's mapping. */
export function projectedSpan(yaw: number, L: number, B: number): { min: number; max: number; near: (s: number) => number } {
  let min = Infinity, max = -Infinity;
  for (let i = 0; i <= 200; i++) {
    const s = i / 200;
    for (const side of [1, -1] as const) {
      const x = imageX(s, side, yaw, L, B);
      if (x < min) min = x;
      if (x > max) max = x;
    }
  }
  return { min, max, near: (s) => imageX(s, 1, yaw, L, B) };
}

/** Length the ship shows in the photo, as a fraction of its true length, at `yaw`. */
export function foreshortening(yaw: number, L: number, B: number): number {
  const p = projectedSpan(yaw, L, B);
  return (p.max - p.min) / L;
}

export type PhotoViewSource = 'side-on' | 'window-decks' | 'ship-proportions' | 'core-vision';

export interface PhotoView {
  /** Camera yaw in radians (0 = side-on; > 0 bow quarter, < 0 stern quarter). */
  yawRad: number;
  /** What fixed the yaw. */
  source: PhotoViewSource;
  /** Length shown in the photo ÷ true length. */
  foreshortening: number;
  /**
   * Below 1 when even the steepest angle leaves the ship far taller than any ship of its type: a
   * close-range photo with strong perspective. Heights are then scaled to the type's rule.
   */
  heightScale?: number;
  detail: string;
}

/** Typical height of a ship's superstructure top above the waterline (m), by type: a naval-architecture rule. */
export function typicalTopHeight(L: number, vesselType: string | null | undefined): { mean: number; sigma: number; kind: string } {
  const t = String(vesselType ?? '').toLowerCase();
  if (/catamaran|\bhsc\b|_hsc|high[\s_-]?speed|wave[\s_-]?pierc|fast[\s_-]?craft/.test(t)) return { mean: 0.12 * L + 6, sigma: 0.22, kind: 'high-speed craft' };
  if (/container|feeder|teu/.test(t)) return { mean: 0.105 * L + 12, sigma: 0.2, kind: 'container ship' };
  if (/ferry|ro-?pax|passenger|cruise|pax/.test(t)) return { mean: 0.17 * L + 12, sigma: 0.22, kind: 'passenger ship' };
  if (/offshore|supply|psv|ahts|construction|crane|dredg|research/.test(t)) return { mean: 0.2 * L + 12, sigma: 0.3, kind: 'offshore vessel' };
  if (/tug|pilot/.test(t)) return { mean: 0.25 * L + 6, sigma: 0.3, kind: 'tug' };
  if (/tanker|chemical|bulk|cargo|lng|lpg|gas|reefer|ro-?ro|car carrier/.test(t)) return { mean: 0.16 * L + 14, sigma: 0.25, kind: 'cargo ship' };
  return { mean: 0.16 * L + 12, sigma: 0.3, kind: 'ship' };
}

export interface PhotoViewInput {
  prof: PreparedProfile;
  L: number;
  B: number;
  vesselType?: string | null;
  /** Window-deck pitch measured as if side-on (m), when three or more regular window decks show. */
  windowPitchSideOnM?: number | null;
  /** CAELUS Core vision agent's reading of the photo, when it ran. */
  hint?: { yawDeg: number; confidence: number } | null;
}

export const STANDARD_DECK_PITCH = 3.0;
const MAX_YAW = (72 * Math.PI) / 180;
const SIDE_ON_BELOW = (7 * Math.PI) / 180;

/**
 * Estimates the camera yaw from what the photo shows at a known length: the window decks (≈ 3 m apart
 * on every ship), the ship's overall height for its type, and the vision agent's reading. Defaults to
 * side-on when nothing points elsewhere.
 */
export function estimatePhotoView(input: PhotoViewInput): PhotoView {
  const { prof, L, B } = input;
  const { plane, bin, xMin, xMax, yWL } = prof;
  const W = plane.width;
  // 92nd percentile of the column heights: the superstructure top without masts and aerials
  const heights: number[] = [];
  for (let x = xMin; x <= xMax; x++) {
    for (let y = 0; y < yWL; y++) {
      if (bin[y * W + x]) { heights.push(yWL - y); break; }
    }
  }
  heights.sort((a, b) => a - b);
  const h92 = heights.length ? heights[Math.floor(heights.length * 0.92)] : 0;
  const sideOnMpp = L / prof.lengthPx;
  const topSideOn = h92 * sideOnMpp;
  const prior = typicalTopHeight(L, input.vesselType);
  const hint = input.hint && input.hint.confidence >= 0.4 ? input.hint : null;

  let best = { yaw: 0, score: -Infinity, f: 1 };
  for (let deg = 0; deg <= 72; deg += 1) {
    const yaw = (deg * Math.PI) / 180;
    const f = foreshortening(yaw, L, B);
    // heights scale with the foreshortening: true vertical scale = shown length ÷ (true length × f)
    const top = topSideOn * f;
    let score = -0.5 * ((top - prior.mean) / (prior.sigma * prior.mean)) ** 2;
    // prefer side-on unless the photo says otherwise
    score += -0.5 * (deg / 45) ** 2;
    if (input.windowPitchSideOnM) {
      const pitch = input.windowPitchSideOnM * f;
      score += -0.5 * ((pitch - STANDARD_DECK_PITCH) / 0.35) ** 2;
    }
    if (hint) score += -0.5 * ((deg - Math.abs(hint.yawDeg)) / (12 / hint.confidence)) ** 2;
    if (score > best.score) best = { yaw, score, f };
  }
  if (best.yaw < SIDE_ON_BELOW) {
    return { yawRad: 0, source: 'side-on', foreshortening: 1, detail: 'side-on photo: length and heights at one scale' };
  }
  // bow or stern quarter: the vision agent's reading; otherwise the bow quarter, where most ship
  // photos are taken from (the ship approaching or passing the photographer)
  let sign = 1;
  if (hint && Math.abs(hint.yawDeg) >= 5) sign = Math.sign(hint.yawDeg);
  const yaw = Math.min(MAX_YAW, best.yaw) * sign;
  // Close-range shot: perspective, not just the angle, makes the near end tower over the rest. When the
  // best angle still leaves the top far above the type's range, the heights follow the type's rule.
  const topAtBest = topSideOn * best.f;
  const ceiling = prior.mean * (1 + 1.5 * prior.sigma);
  const heightScale = !input.windowPitchSideOnM && topAtBest > ceiling ? (prior.mean * (1 + 0.75 * prior.sigma)) / topAtBest : 1;
  const source: PhotoViewSource = input.windowPitchSideOnM ? 'window-decks' : hint ? 'core-vision' : 'ship-proportions';
  const why =
    source === 'window-decks'
      ? `window decks ${(input.windowPitchSideOnM! * best.f).toFixed(2)} m apart (standard ${STANDARD_DECK_PITCH} m)`
      : source === 'core-vision'
        ? `CAELUS Core vision agent read the camera ${Math.round(Math.abs(hint!.yawDeg))}° off the beam`
        : `height for a ${prior.kind} of ${Math.round(L)} m (≈ ${Math.round(prior.mean)} m)`;
  const close = heightScale < 1 ? `; close-range perspective, heights scaled ×${heightScale.toFixed(2)} to the ${prior.kind} rule` : '';
  return {
    yawRad: yaw,
    source: heightScale < 1 && source === 'core-vision' ? 'ship-proportions' : source,
    foreshortening: best.f,
    ...(heightScale < 1 ? { heightScale } : {}),
    detail: `photo taken ${Math.round(Math.abs(yaw) * 180 / Math.PI)}° off the beam from the ${sign > 0 ? 'bow' : 'stern'} quarter: ${why}${close}`,
  };
}

/**
 * Unfolds the photographed side of a bow-right profile into a true side elevation: every column of the
 * result is one station along the ship, taken from where that station of the near-side shell shows in
 * the photo. The far bow (or the transom face) drops out. Rows keep the photo's vertical scale, which is
 * now the true one for both length and height (`mppX` along, `mppY` up).
 */
export function rectifyProfile(prof: PreparedProfile, yawRad: number, L: number, B: number, heightScale = 1): PreparedProfile {
  if (Math.abs(yawRad) < 1e-3) return prof;
  const span = projectedSpan(yawRad, L, B);
  const pxPerM = prof.lengthPx / (span.max - span.min); // image pixels per metre (both axes)
  const x0 = prof.xMin - span.min * pxPerM;
  const { plane } = prof;
  const W = plane.width, H = plane.height;
  const outLen = prof.lengthPx;
  const pad = prof.xMin;
  const OW = outLen + 2 * pad;
  const rgba = new Uint8ClampedArray(OW * H * 4);
  const soft = new Float32Array(OW * H);
  for (let j = 0; j < outLen; j++) {
    const s = (j + 0.5) / outLen;
    const sx = x0 + span.near(s) * pxPerM - 0.5;
    const xa = Math.max(0, Math.min(W - 1, Math.floor(sx)));
    const xb = Math.min(W - 1, xa + 1);
    const t = Math.max(0, Math.min(1, sx - xa));
    const dx = pad + j;
    for (let y = 0; y < H; y++) {
      const ia = y * W + xa, ib = y * W + xb, o = y * OW + dx;
      soft[o] = plane.soft[ia] * (1 - t) + plane.soft[ib] * t;
      for (let c = 0; c < 4; c++) rgba[o * 4 + c] = plane.rgba[ia * 4 + c] * (1 - t) + plane.rgba[ib * 4 + c] * t;
    }
  }
  const bin = new Uint8Array(OW * H);
  for (let i = 0; i < bin.length; i++) bin[i] = soft[i] >= 0.6 ? 1 : 0;
  let yTop = H;
  for (let y = 0; y < prof.yWL && yTop === H; y++) {
    for (let x = pad; x < pad + outLen; x++) if (bin[y * OW + x]) { yTop = y; break; }
  }
  const heightPx = Math.max(1, prof.yWL - yTop);
  return {
    ...prof,
    plane: { width: OW, height: H, rgba, soft },
    bin,
    xMin: pad,
    xMax: pad + outLen - 1,
    yTop,
    heightPx,
    lengthPx: outLen,
    mppX: L / outLen,
    mppY: Math.min(1, Math.max(0.2, heightScale)) / pxPerM,
  };
}
