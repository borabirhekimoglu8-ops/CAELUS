/** The ship's skin from its photo: filled beyond the edge in its own colours, glass set apart in the alpha channel. */
import type { BuiltShip } from './build';
import { clamp, smooth } from './maths';
import type { Measurement } from './measure';
import type { PhotoPixels, PixelBox, ShipyardInput } from './types';
import type { ResolvedViews } from './views';

export interface ShipTexture {
  readonly width: number;
  readonly height: number;
  /** RGBA; alpha below 255 is glass. */
  readonly near: Uint8ClampedArray;
  /** The same with every lettering box turned, so names read forwards on the mirrored side. */
  readonly far: Uint8ClampedArray;
  /** Exposure of the side and of the front wall, measured apart. */
  readonly gain: readonly [side: number, front: number];
}

interface Level {
  readonly p: Float32Array;
  readonly w: number;
  readonly h: number;
}

/** Fills what the mask leaves empty from coarser and coarser copies of the picture. */
function fillOutside(level: Float32Array, w: number, h: number): Float32Array {
  const levels: Level[] = [{ p: level, w, h }];
  for (let top = levels[0]; top.w > 2 && top.h > 2; top = levels[levels.length - 1]) {
    const W = top.w >> 1;
    const H = top.h >> 1;
    const q = new Float32Array(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        for (let j = 0; j < 4; j++) {
          const at = (yy: number, xx: number) => top.p[(yy * top.w + xx) * 4 + j];
          q[(y * W + x) * 4 + j] = at(2 * y, 2 * x) + at(2 * y, 2 * x + 1) + at(2 * y + 1, 2 * x) + at(2 * y + 1, 2 * x + 1);
        }
      }
    }
    levels.push({ p: q, w: W, h: H });
  }
  for (let k = levels.length - 2; k >= 0; k--) {
    const fine = levels[k];
    const coarse = levels[k + 1];
    for (let y = 0; y < fine.h; y++) {
      for (let x = 0; x < fine.w; x++) {
        const i = (y * fine.w + x) * 4;
        if (fine.p[i + 3] >= 0.5) continue;
        const fx = clamp(x / 2 - 0.25, 0, coarse.w - 1.001);
        const fy = clamp(y / 2 - 0.25, 0, coarse.h - 1.001);
        const x0 = fx | 0;
        const y0 = fy | 0;
        const a = fx - x0;
        const c = fy - y0;
        const s = [0, 0, 0, 0];
        for (const [X, Y, g] of [
          [x0, y0, (1 - a) * (1 - c)],
          [Math.min(coarse.w - 1, x0 + 1), y0, a * (1 - c)],
          [x0, Math.min(coarse.h - 1, y0 + 1), (1 - a) * c],
          [Math.min(coarse.w - 1, x0 + 1), Math.min(coarse.h - 1, y0 + 1), a * c],
        ]) {
          const m = (Y * coarse.w + X) * 4;
          if (coarse.p[m + 3] > 0) for (let j = 0; j < 4; j++) s[j] += (coarse.p[m + j] / coarse.p[m + 3]) * g;
        }
        if (s[3] > 0) for (let j = 0; j < 4; j++) fine.p[i + j] = s[j] / s[3];
      }
    }
  }
  return levels[0].p;
}

function sideSkin(photo: PhotoPixels, mask: Uint8Array, o: Measurement, blocks: BuiltShip['blocks']): Uint8ClampedArray {
  const { width: w, height: h, rgba } = photo;
  const n = w * h;
  const own = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const x = i % w;
    const y = (i / w) | 0;
    // A pixel on the edge carries some sky, so it does not feed the filling.
    const inner = mask[i] && x >= 1 && x <= w - 2 && y >= 1 && mask[i - 1] && mask[i + 1] && mask[i - w] ? 1 : 0;
    for (let j = 0; j < 3; j++) own[i * 4 + j] = rgba[i * 4 + j] * inner;
    own[i * 4 + 3] = inner;
  }
  const p = fillOutside(own, w, h);

  const skin = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    const d = p[i * 4 + 3] || 1;
    const r = p[i * 4] / d;
    const g = p[i * 4 + 1] / d;
    const b = p[i * 4 + 2] / d;
    skin[i * 4] = r;
    skin[i * 4 + 1] = g;
    skin[i * 4 + 2] = b;
    const light = (r + g + b) / 3;
    const spread = Math.max(r, g, b) - Math.min(r, g, b);
    const above = (o.waterRow(i % w) - ((i / w) | 0)) / o.scale > o.bowHeight - 2.4;
    const glass =
      mask[i] && above ? smooth((78 - light) / 38) * smooth((0.5 - spread / Math.max(40, r, g, b)) / 0.16) : 0;
    skin[i * 4 + 3] = 255 * (1 - glass);
  }
  // A funnel has no glass.
  const base = Math.round(o.waterRow(o.left));
  for (const q of blocks) {
    if (!q.funnel) continue;
    const x0 = Math.max(0, Math.round(o.column(Math.max(...q.front), q.half)) - 4);
    const x1 = Math.min(w - 1, Math.round(o.column(Math.min(...q.back), q.half)) + 4);
    const y0 = Math.max(0, Math.round(base - q.y1 * o.scale) - 6);
    const y1 = Math.min(h - 1, Math.round(base - q.y0 * o.scale));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) skin[(y * w + x) * 4 + 3] = 255;
    }
  }
  return skin;
}

function resizeRgba(src: Uint8ClampedArray, sw: number, sh: number, dw: number, dh: number): Uint8ClampedArray {
  if (sw === dw && sh === dh) return src;
  const out = new Uint8ClampedArray(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    const fy = clamp(((y + 0.5) * sh) / dh - 0.5, 0, sh - 1.001);
    const y0 = fy | 0;
    const wy = fy - y0;
    const y1 = Math.min(sh - 1, y0 + 1);
    for (let x = 0; x < dw; x++) {
      const fx = clamp(((x + 0.5) * sw) / dw - 0.5, 0, sw - 1.001);
      const x0 = fx | 0;
      const wx = fx - x0;
      const x1 = Math.min(sw - 1, x0 + 1);
      const o = (y * dw + x) * 4;
      for (let c = 0; c < 4; c++) {
        const v00 = src[(y0 * sw + x0) * 4 + c];
        const v10 = src[(y0 * sw + x1) * 4 + c];
        const v01 = src[(y1 * sw + x0) * 4 + c];
        const v11 = src[(y1 * sw + x1) * 4 + c];
        out[o + c] = Math.round((v00 * (1 - wx) + v10 * wx) * (1 - wy) + (v01 * (1 - wx) + v11 * wx) * wy);
      }
    }
  }
  return out;
}

export function shipTexture(
  input: ShipyardInput,
  mask: Uint8Array,
  ship: BuiltShip,
  lettering: readonly PixelBox[],
  views?: ResolvedViews | null,
): ShipTexture {
  const { width: w, height: h, waterline } = input;
  const o = ship.measured;
  const near = sideSkin(input, mask, o, ship.blocks);
  let far: Uint8ClampedArray;
  if (views?.otherSide) {
    const rawFar = sideSkin(views.otherSide.photo, views.otherSide.mask, views.otherSide.measured, ship.blocks);
    far = resizeRgba(rawFar, views.otherSide.photo.width, views.otherSide.photo.height, w, h);
  } else {
    far = new Uint8ClampedArray(near);
    for (const [x0, y0, x1, y1] of lettering) {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          for (let j = 0; j < 4; j++) far[(y * w + x) * 4 + j] = near[(y * w + x0 + x1 - x) * 4 + j];
        }
      }
    }
  }

  // White paint reflects the same in any exposure: the bright end of the ship sets the gain.
  const brightEnd = (from: number, to: number) => {
    const l: number[] = [];
    for (let y = 0; y < h; y += 2) {
      for (let x = Math.round(from); x < to; x += 2) {
        const i = y * w + x;
        if (mask[i]) {
          l.push(
            Math.pow(near[i * 4] / 255, 2.2) * 0.3 + Math.pow(near[i * 4 + 1] / 255, 2.2) * 0.59 + Math.pow(near[i * 4 + 2] / 255, 2.2) * 0.11,
          );
        }
      }
    }
    l.sort((a, b) => a - b);
    return l[(l.length * 0.9) | 0] || 0.7;
  };
  const x0 = Math.min(waterline.bowX, waterline.sternX);
  const x1 = Math.max(waterline.bowX, waterline.sternX);
  const c = o.corner;
  const side = 0.7 / brightEnd(c ? c[1] : x0, x1);
  const front = c ? side * clamp(brightEnd(c[1], x1) / brightEnd(c[0], c[1]), 0.7, 1.5) : side;
  return { width: w, height: h, near, far, gain: [Math.min(2.2, side), Math.min(2.4, front)] };
}
