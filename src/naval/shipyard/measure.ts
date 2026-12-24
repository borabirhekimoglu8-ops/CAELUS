/** Reads the ship off its mask: the angle the photo was taken from, the side's height, its ends and its decks. */
import { median } from './maths';
import { KIND_RULES } from './rules';
import type { ShipyardInput } from './types';

type Span = [from: number, to: number];

/** One part of one deck level, in photo columns; each edge has a bottom and a top column, so raked walls stay raked. */
interface DeckPart {
  readonly front: [bottom: number, top: number];
  readonly back: [bottom: number, top: number];
}

export interface DeckLevel {
  readonly y0: number;
  readonly y1: number;
  readonly parts: readonly DeckPart[];
}

export interface Measurement {
  /** Angle off a true side view, radians. */
  readonly angle: number;
  /** Photo pixels per metre. */
  readonly scale: number;
  readonly cos: number;
  readonly sin: number;
  /** First and last photo column of the ship. */
  readonly left: number;
  readonly right: number;
  /** The near front corner: end of the front wall and start of the side, in columns. */
  readonly corner: Span | null;
  /** Height of the ship above the water in each column, in pixels; -1 where there is none. */
  readonly top: Float32Array;
  readonly bowHeight: number;
  readonly sternHeight: number;
  /** [height, X] of the stem and of the stern. */
  readonly stem: readonly (readonly [number, number])[];
  readonly stern: readonly (readonly [number, number])[];
  readonly decks: readonly DeckLevel[];
  readonly waterRow: (column: number) => number;
  /** Photo column of a point at X along and Z across the ship, and back. */
  readonly column: (x: number, z: number) => number;
  readonly along: (column: number, z: number) => number;
}

/** With the official length and beam, the front corner's place in the photo fixes one camera angle. */
function cameraAngle(input: ShipyardInput, houseWidth: number, left: number, right: number, corner: Span | null) {
  const { lengthM: L, beamM: B } = input.particulars;
  const px = right - left;
  if (!corner) return { angle: 0, scale: px / L };
  const front = B * houseWidth;
  const share = (corner[1] - corner[0]) / px;
  let a = 0;
  let b = 1.35;
  for (let i = 0; i < 40; i++) {
    const t = (a + b) / 2;
    if ((front * Math.sin(t)) / (L * Math.cos(t) + B * 0.45 * Math.sin(t)) < share) a = t;
    else b = t;
  }
  return { angle: a, scale: px / (L * Math.cos(a) + B * 0.45 * Math.sin(a)) };
}

export function measureShip(input: ShipyardInput, mask: Uint8Array, houseWidth: number): Measurement {
  const { width: w, height: h, waterline: line } = input;
  const { lengthM: L, beamM: B } = input.particulars;
  const slope = (line.sternY - line.bowY) / (line.sternX - line.bowX);
  const waterRow = (u: number) => line.bowY + (u - line.bowX) * slope;

  let left = w;
  let right = 0;
  const top = new Float32Array(w).fill(-1);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      if (mask[y * w + x] && y < waterRow(x)) {
        top[x] = waterRow(x) - y;
        if (top[x] > 3) {
          left = Math.min(left, x);
          right = Math.max(right, x);
        }
        break;
      }
    }
  }

  let corner: Span | null = null;
  if (input.corner) {
    const { x: cx, y: cy } = input.corner;
    const row = Math.round(cy);
    let from = -1;
    let gap = 0;
    for (let x = Math.round(cx) - 2; x >= left; x--) {
      if (mask[row * w + x]) {
        from = x;
        gap = 0;
      } else if (++gap > 5) break;
    }
    corner = from < 0 || cx - from < 4 ? null : [from, cx];
  }

  const { angle, scale } = cameraAngle(input, houseWidth, left, right, corner);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const column = (x: number, z: number) => left + scale * ((L / 2 - x) * cos + z * sin);
  const along = (u: number, z: number) => L / 2 - ((u - left) / scale - z * sin) / cos;

  const filled = (u: number, y: number) => {
    const x = Math.round(u);
    const row = Math.round(waterRow(u) - y * scale);
    return x >= 0 && x < w && row >= 0 && row < h && mask[row * w + x] === 1;
  };
  /** Thick parts of one height: masts and aerials fall out, small gaps close. */
  const thickSpans = (y: number, minM: number, gapM: number): Span[] => {
    const runs: Span[] = [];
    let a = -1;
    for (let u = left; u <= right + 1; u++) {
      const d = u <= right && filled(u, y);
      if (d && a < 0) a = u;
      if (!d && a >= 0) {
        runs.push([a, u - 1]);
        a = -1;
      }
    }
    const merged: Span[] = [];
    for (const p of runs) {
      const last = merged[merged.length - 1];
      if (last && p[0] - last[1] < gapM * scale) last[1] = p[1];
      else merged.push([...p]);
    }
    return merged.filter((p) => p[1] - p[0] > minM * scale);
  };
  const heightBetween = (a: number, b: number) => {
    const l: number[] = [];
    for (let u = Math.round(a); u <= b; u++) if (top[u] > 0) l.push(top[u] / scale);
    return median(l);
  };

  const px = right - left;
  const bowHeight = heightBetween(left + px * 0.012, left + px * 0.05);
  const sternEnd = Math.min(heightBetween(right - px * 0.035, right - px * 0.012), bowHeight * 1.15);
  const sternHeight =
    sternEnd < bowHeight * 0.6
      ? Math.max(sternEnd, Math.min(bowHeight * 0.6, heightBetween(right - px * 0.12, right - px * 0.04)))
      : sternEnd;

  const stem: [number, number][] = [];
  const stern: [number, number][] = [];
  for (let i = 0; i <= 16; i++) {
    const y = 0.3 + (i / 16) * (bowHeight * 0.96 - 0.3);
    const r = thickSpans(y, L * 0.3, L * 0.2)[0];
    if (r) stem.push([y, along(r[0], 0)]);
    const ys = 0.3 + (i / 16) * (sternHeight * 0.94 - 0.3);
    const k = thickSpans(ys, L * 0.3, L * 0.2)[0];
    if (k) stern.push([ys, along(k[1], B * 0.45)]);
  }

  const decks: DeckLevel[] = [];
  const pitch = KIND_RULES[input.kind].deckHeightM;
  for (let y = Math.min(bowHeight, sternHeight); y < bowHeight + 60; y += pitch) {
    const low: Span[][] = [];
    const high: Span[][] = [];
    for (let i = 0; i < 5; i++) (i < 2.5 ? low : high).push(thickSpans(y + pitch * (0.1 + (0.8 * i) / 4), 3.4, 3.2));
    const middle = thickSpans(y + pitch * 0.5, 3.4, 3.2);
    if (!middle.length) break;
    decks.push({
      y0: y,
      y1: y + pitch,
      parts: middle.map((x) => {
        const edge = (rows: Span[][], j: 0 | 1) => {
          const v = rows
            .map((row) => row.find((z) => z[0] < x[1] && z[1] > x[0]))
            .filter((z) => z !== undefined)
            .map((z) => z[j]);
          return v.length ? median(v) : x[j];
        };
        const a0 = edge(low, 0);
        const a1 = edge(high, 0);
        const b0 = edge(low, 1);
        const b1 = edge(high, 1);
        return {
          front: [a0 - (a1 - a0) * 0.35, a1 + (a1 - a0) * 0.35],
          back: [b0 - (b1 - b0) * 0.35, b1 + (b1 - b0) * 0.35],
        };
      }),
    });
  }
  return { angle, scale, cos, sin, left, right, corner, top, bowHeight, sternHeight, stem, stern, decks, waterRow, column, along };
}

