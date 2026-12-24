/**
 * Takes the ship out of its photo. The user's line runs along the water from bow to stern; no ship
 * stands in the columns beyond its two ends, so each row's sky, shore and water colours are learned
 * there. The ship is what does not fit the background of its own row.
 */
import { boxBlur, colourGroups, dominantColours, erode, guidedFilter, nearestDistance, squaredDistance, type Rgb } from './filters';
import { minCut } from './minCut';
import type { PhotoPixels, SegmentFailure, Waterline } from './types';

export type SegmentResult =
  | { readonly ok: true; /** 1 where the ship is, 0 elsewhere. */ readonly mask: Uint8Array; readonly area: number }
  | { readonly ok: false; readonly reason: SegmentFailure };

interface RowColours {
  readonly colours: { readonly q: Rgb; readonly v: number }[];
  /** Texture that is still ordinary for this row's background. */
  readonly texture: number;
}

export function segmentShip({ rgba, width: w, height: h }: PhotoPixels, line: Waterline): SegmentResult {
  const n = w * h;
  const left = line.bowX < line.sternX ? [line.bowX, line.bowY] : [line.sternX, line.sternY];
  const right = line.bowX < line.sternX ? [line.sternX, line.sternY] : [line.bowX, line.bowY];
  const span = right[0] - left[0];
  const slope = (right[1] - left[1]) / span;
  const waterY = (x: number) => left[1] + (x - left[0]) * slope;
  const margin = Math.max(6, span * 0.115);
  const x0 = Math.floor(left[0] - margin);
  const x1 = Math.ceil(right[0] + margin);
  if ((x0 < w * 0.012 || x1 > w * 0.988) && (left[0] < w * 0.02 || right[0] > w * 0.98)) {
    return { ok: false, reason: 'end-out-of-frame' };
  }

  // Perceptual colour on opposed axes, with little weight on brightness.
  const colour = new Float32Array(n * 3);
  const grey = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4] / 255;
    const g = rgba[i * 4 + 1] / 255;
    const b = rgba[i * 4 + 2] / 255;
    const l = (r + g + b) / 3;
    colour[i * 3] = l * 1.2;
    colour[i * 3 + 1] = (r - b) * 1.6;
    colour[i * 3 + 2] = (g - (r + b) / 2) * 2;
    grey[i] = l;
  }
  const at = (i: number): Rgb => [colour[i * 3], colour[i * 3 + 1], colour[i * 3 + 2]];

  const edges = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      edges[i] = Math.abs(grey[i + 1] - grey[i - 1]) + Math.abs(grey[i + w] - grey[i - w]);
    }
  }
  const blurR = Math.max(2, Math.round(w / 240));
  const texture = erode(boxBlur(edges, w, h, blurR), w, h, blurR + 1);

  // How badly each pixel fits the background of its own row.
  const misfit = new Float32Array(n);
  const A = Math.max(0, x0);
  const B = Math.min(w, x1);
  const strip = Math.max(24, Math.round(span * 0.18));
  const rowColours = (y: number, from: number, to: number): RowColours | null => {
    const points: Rgb[] = [];
    const textures: number[] = [];
    for (let k = -2; k <= 2; k++) {
      for (let x = Math.max(0, from); x < Math.min(w, to); x += 3) {
        const row = Math.round(y + k + (x - w / 2) * slope);
        if (row < 0 || row >= h) continue;
        const i = row * w + x;
        points.push(at(i));
        textures.push(texture[i]);
      }
    }
    if (points.length < 15) return null;
    const centres = dominantColours(points, 3);
    const { spread, count } = colourGroups(points, centres);
    textures.sort((a, b) => a - b);
    return {
      colours: centres
        .map((q, j) => ({ q, v: Math.min(0.004, Math.max(0.0009, (spread[j] / Math.max(1, count[j])) * 1.3)), c: count[j] }))
        .filter((g) => g.c > points.length * 0.06),
      texture: textures[(textures.length * 0.9) | 0] + 0.012,
    };
  };
  for (let y = -Math.ceil(Math.abs(slope) * w); y < h + Math.abs(slope) * w; y++) {
    const l = rowColours(y, A - strip, A) ?? rowColours(y, B, B + strip);
    const r = rowColours(y, B, B + strip) ?? l;
    if (!l || !r) continue;
    for (let x = A; x < B; x++) {
      const row = Math.round(y + (x - w / 2) * slope);
      if (row < 0 || row >= h) continue;
      const t = (x - A) / (B - A);
      const i = row * w + x;
      const p = colour.subarray(i * 3, i * 3 + 3);
      let d = 1e9;
      for (const side of [l.colours, r.colours]) {
        for (const c of side) {
          const e = squaredDistance(p, c.q) / c.v;
          if (e < d) d = e;
        }
      }
      if (l.colours.length && r.colours.length) {
        // A sky that changes gently from one side to the other.
        const between = l.colours[0].q.map((v, j) => v * (1 - t) + r.colours[0].q[j] * t);
        const e = squaredDistance(p, between) / Math.max(l.colours[0].v, r.colours[0].v);
        if (e < d) d = e;
      }
      const rough = Math.max(0, texture[i] / Math.max(l.texture, r.texture) - 1);
      misfit[i] = Math.sqrt(d / 2) + Math.min(3, rough * 1.3);
    }
  }

  // Each cell votes together with its neighbours, at half resolution or coarser.
  const st = Math.max(1, Math.round(w / 480));
  const W = Math.floor((B - A) / st);
  const H = Math.floor(h / st);
  const N = W * H;
  const cell = new Float32Array(N * 3);
  const cellMisfit = new Float32Array(N);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let m = 0;
      let c = 0;
      const o = y * W + x;
      for (let j = 0; j < st; j++) {
        for (let k = 0; k < st; k++) {
          const i = (y * st + j) * w + A + x * st + k;
          for (let q = 0; q < 3; q++) cell[o * 3 + q] += colour[i * 3 + q];
          m = Math.max(m, misfit[i]);
          c++;
        }
      }
      for (let q = 0; q < 3; q++) cell[o * 3 + q] /= c;
      cellMisfit[o] = m;
    }
  }
  const cellAt = (o: number): Rgb => [cell[o * 3], cell[o * 3 + 1], cell[o * 3 + 2]];
  const cellX = (x: number) => A + (x + 0.5) * st;
  const cellY = (y: number) => (y + 0.5) * st;
  const above = (o: number) => waterY(cellX(o % W)) - cellY((o / W) | 0);

  // 1: certainly ship (just above the line). -1: certainly not (below it, at the rim, far too high).
  const fixed = new Int8Array(N);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const o = y * W + x;
      const up = waterY(cellX(x)) - cellY(y);
      if (up < 0 || x < 2 || x > W - 3 || y < 2 || up > span * 0.55) fixed[o] = -1;
      else if (cellX(x) > left[0] + span * 0.03 && cellX(x) < right[0] - span * 0.03 && up > st && up < span * 0.02) fixed[o] = 1;
    }
  }
  for (const [dots, value] of [[line.add ?? [], 1], [line.remove ?? [], -1]] as const) {
    for (const p of dots) {
      const px = ((p[0] - A) / st) | 0;
      const py = (p[1] / st) | 0;
      const R = Math.max(1, Math.round((p[2] || 6) / st));
      for (let y = -R; y <= R; y++) {
        for (let x = -R; x <= R; x++) {
          if (x * x + y * y <= R * R && px + x >= 0 && px + x < W && py + y >= 0 && py + y < H) fixed[(py + y) * W + px + x] = value;
        }
      }
    }
  }

  let contrast = 0;
  let pairs = 0;
  for (let o = 0; o < N - W; o++) {
    if ((o + 1) % W) {
      for (let q = 0; q < 3; q++) {
        contrast += (cell[o * 3 + q] - cell[o * 3 + 3 + q]) ** 2 + (cell[o * 3 + q] - cell[(o + W) * 3 + q]) ** 2;
      }
      pairs += 2;
    }
  }
  const beta = 1 / ((2 * contrast) / pairs + 1e-6);
  const step = [1, W, W + 1, W - 1];
  const weight = new Float32Array(N * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const o = y * W + x;
      for (let k = 0; k < 4; k++) {
        if ((k !== 1 && (k === 3 ? x === 0 : x === W - 1)) || (k && y === H - 1)) continue;
        const j = o + step[k];
        let d = 0;
        for (let q = 0; q < 3; q++) d += (cell[o * 3 + q] - cell[j * 3 + q]) ** 2;
        weight[o * 4 + k] = (1.1 + 5.5 * Math.exp(-beta * d)) / (k > 1 ? Math.SQRT2 : 1);
      }
    }
  }

  let shipColours: Rgb[] = [];
  const nearWater: Rgb[] = [];
  for (let o = 0; o < N; o++) {
    if (fixed[o] > 0 || (fixed[o] === 0 && cellMisfit[o] > 5 && above(o) < span * 0.2)) shipColours.push(cellAt(o));
    if (fixed[o] > 0) nearWater.push(cellAt(o));
  }
  if (nearWater.length < 3) return { ok: false, reason: 'no-edge' };
  const sidePaint = dominantColours(nearWater, 3);
  let cut = new Uint8Array(N);
  for (let round = 0; round < 4; round++) {
    if (shipColours.length < 60) return { ok: false, reason: 'no-edge' };
    const every = Math.ceil(shipColours.length / 3000);
    const paint = dominantColours(shipColours.filter((_, i) => i % every === 0), 7);
    const terminal = new Float32Array(N);
    for (let o = 0; o < N; o++) {
      if (fixed[o]) {
        terminal[o] = fixed[o] * 1e3;
        continue;
      }
      const c = cellAt(o);
      terminal[o] =
        Math.min(9, 0.5 * cellMisfit[o] * cellMisfit[o] * 0.55) - Math.min(6, nearestDistance(c, paint) / 0.0035) - 1.15;
      // The side's own paint counts for more at the height of the side.
      if (above(o) < span * 0.13) terminal[o] += 2.6 * Math.exp(-nearestDistance(c, sidePaint) / 0.004);
    }
    cut = new Uint8Array(minCut(N, step, weight, terminal));
    shipColours = [];
    for (let o = 0; o < N; o++) if (cut[o] && fixed[o] >= 0) shipColours.push(cellAt(o));
  }

  // Only what hangs together with the line stays; then it is seated on the photo's own edges.
  const joined = new Uint8Array(N);
  const stack: number[] = [];
  for (let o = 0; o < N; o++) {
    if (fixed[o] > 0) {
      joined[o] = 1;
      stack.push(o);
    }
  }
  while (stack.length) {
    const o = stack.pop()!;
    for (const d of [1, -1, W, -W, W + 1, W - 1, -W - 1, -W + 1, 2 * W, -2 * W]) {
      const j = o + d;
      if (j >= 0 && j < N && cut[j] && !joined[j]) {
        joined[j] = 1;
        stack.push(j);
      }
    }
  }
  let soft: Float32Array = new Float32Array(n);
  for (let y = 0; y < H * st; y++) {
    for (let x = 0; x < W * st; x++) soft[y * w + A + x] = joined[((y / st) | 0) * W + ((x / st) | 0)];
  }
  soft = guidedFilter(grey, soft, w, h, Math.max(2, st * 2), 8e-5);
  const solid = new Uint8Array(n);
  for (let i = 0; i < n; i++) solid[i] = soft[i] > 0.5 ? 1 : 0;

  // Holes: what cannot be reached from outside is ship. The line closes the ship from below.
  const outside = new Uint8Array(n);
  const visit = (i: number) => {
    if (!solid[i] && !outside[i]) {
      outside[i] = 1;
      stack.push(i);
    }
  };
  for (let x = 0; x < w; x++) visit(x);
  for (let y = 0; y < h; y++) {
    visit(y * w);
    visit(y * w + w - 1);
  }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w;
    const y = (i / w) | 0;
    if (x > 0) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (y > 0) visit(i - w);
    if (y < h - 1 && !(y + 1 > waterY(x) - 1 && x > left[0] + 2 && x < right[0] - 2)) visit(i + w);
  }
  // A ship does not float in the air: a gap under a thick part is ship too.
  for (let x = A; x < B; x++) {
    let thick = 0;
    for (let y = 0; y < waterY(x) - 1; y++) {
      const i = y * w + x;
      if (solid[i] || !outside[i]) thick++;
      else if (thick > span * 0.03 && x > left[0] && x < right[0]) solid[i] = 1;
      else thick = 0;
    }
  }
  const mask = new Uint8Array(n);
  let area = 0;
  for (let y = 0; y < h; y++) {
    for (let x = A; x < B; x++) {
      const i = y * w + x;
      if (y > waterY(x)) continue;
      if (solid[i] || !outside[i]) {
        mask[i] = 1;
        area++;
      }
    }
  }
  return { ok: true, mask, area };
}
