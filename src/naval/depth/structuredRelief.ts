/**
 * Turns the depth twin's per-cell half-breadths into the shapes a ship is built from.
 *
 * Depth Anything's relative depth is noisy pixel to pixel, so a half-breadth read straight from it
 * gives wavy side shells and superstructure that looks melted. Ships are made of a few flat things:
 *
 *  - the hull below the deck: its side shell follows clean waterlines at the official beam
 *    (`deckBreadthFraction`), not the depth noise;
 *  - houses, the bridge and the funnel: a handful of flat-sided blocks, each standing at one distance
 *    inboard. The depth decides how many blocks there are and where they stand (1D k-means on the
 *    half-breadths, close levels merged), every cell is snapped to its block's level, and stray cells
 *    are voted back into the block around them;
 *  - masts and posts (a run of a few cells in a row): a post as wide as it is long, on the centreline,
 *    not a plate as wide as the house below it.
 *
 * Each cell also gets a group (hull, block level, post) so the mesh can keep a block's faces flat and
 * put a sharp step where two groups meet.
 */
import { deckBreadthFraction } from '../inapp3d/photoView';

export const GROUP_EMPTY = -1;
export const GROUP_HULL = 0;
export const GROUP_POST = 99;
/** Most superstructure levels kept (houses, bridge, funnel casing, funnel top). */
export const MAX_STRUCTURE_LEVELS = 4;

export interface StructuredHalfBreadths {
  hb: Float32Array;
  /** Per cell: GROUP_EMPTY, GROUP_HULL, 1..levels.length for a superstructure level, or GROUP_POST. */
  group: Int16Array;
  /** Half-breadth of each superstructure level, widest first (metres). */
  levels: number[];
  posts: number;
}

const MIN_HALF_BREADTH = 0.2;

/** 1D k-means with quantile seeds; returns the centres, sorted. */
function kMeans1d(values: number[], k: number): number[] {
  const s = [...values].sort((a, b) => a - b);
  let c = Array.from({ length: k }, (_, i) => s[Math.min(s.length - 1, Math.floor(((i + 0.5) / k) * s.length))]);
  for (let it = 0; it < 16; it++) {
    const sum = new Float64Array(k), n = new Float64Array(k);
    for (const v of s) {
      let best = 0;
      for (let q = 1; q < k; q++) if (Math.abs(v - c[q]) < Math.abs(v - c[best])) best = q;
      sum[best] += v; n[best]++;
    }
    const next = c.map((cv, q) => (n[q] ? sum[q] / n[q] : cv));
    if (next.every((v, q) => Math.abs(v - c[q]) < 1e-6)) break;
    c = next;
  }
  return c.sort((a, b) => a - b);
}

export function structureHalfBreadths(p: {
  occ: Uint8Array;
  hb: Float32Array;
  nx: number;
  ny: number;
  /** Cell length along the ship (metres). */
  cx: number;
  beam: number;
  /** Rows (from the waterline) that are hull side shell. */
  deckRows: number;
  maxLevels?: number;
}): StructuredHalfBreadths {
  const { occ, nx, ny, cx } = p;
  const B = p.beam;
  const deckRows = Math.max(1, Math.min(ny, p.deckRows));
  const hb = new Float32Array(p.hb);
  const group = new Int16Array(nx * ny).fill(GROUP_EMPTY);
  const shellHalf = (i: number) => Math.max(MIN_HALF_BREADTH, (B / 2) * deckBreadthFraction((i + 0.5) / nx));

  // 1. hull side shell, and cells above the deck that stand at the side shell (forecastle, bulwarks)
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (!occ[k]) continue;
      if (j < deckRows || p.hb[k] >= 0.9 * shellHalf(i)) { hb[k] = shellHalf(i); group[k] = GROUP_HULL; }
    }
  }

  // 2. posts: short runs of superstructure in a row
  const postMax = Math.max(3 * cx, 0.05 * B);
  let posts = 0;
  for (let j = deckRows; j < ny; j++) {
    let i = 0;
    while (i < nx) {
      const k = j * nx + i;
      if (!occ[k] || group[k] !== GROUP_EMPTY) { i++; continue; }
      let e = i;
      while (e + 1 < nx && occ[j * nx + e + 1] && group[j * nx + e + 1] === GROUP_EMPTY) e++;
      const len = (e - i + 1) * cx;
      if (len <= postMax) {
        for (let q = i; q <= e; q++) {
          const kq = j * nx + q;
          hb[kq] = Math.max(MIN_HALF_BREADTH, Math.min(p.hb[kq], len / 2));
          group[kq] = GROUP_POST;
        }
      }
      i = e + 1;
    }
  }

  // 3. superstructure levels: k-means on what is left, levels closer than minGap merged
  const rest: number[] = [];
  for (let k = 0; k < nx * ny; k++) if (occ[k] && group[k] === GROUP_EMPTY) rest.push(p.hb[k]);
  let levels: number[] = [];
  if (rest.length) {
    const minGap = Math.max(0.6, 0.07 * B);
    levels = kMeans1d(rest, Math.min(p.maxLevels ?? MAX_STRUCTURE_LEVELS, rest.length));
    const count = (lv: number[]) => {
      const n = new Array(lv.length).fill(0);
      for (const v of rest) {
        let best = 0;
        for (let q = 1; q < lv.length; q++) if (Math.abs(v - lv[q]) < Math.abs(v - lv[best])) best = q;
        n[best]++;
      }
      return n;
    };
    for (;;) {
      let gapAt = -1;
      for (let q = 0; q + 1 < levels.length; q++) if (levels[q + 1] - levels[q] < minGap && (gapAt < 0 || levels[q + 1] - levels[q] < levels[gapAt + 1] - levels[gapAt])) gapAt = q;
      if (gapAt < 0) break;
      const n = count(levels);
      const w = n[gapAt] + n[gapAt + 1] || 1;
      levels.splice(gapAt, 2, (levels[gapAt] * n[gapAt] + levels[gapAt + 1] * n[gapAt + 1]) / w);
    }
    levels.sort((a, b) => b - a); // widest first: group 1 is the widest house
    for (let k = 0; k < nx * ny; k++) {
      if (!occ[k] || group[k] !== GROUP_EMPTY) continue;
      let best = 0;
      for (let q = 1; q < levels.length; q++) if (Math.abs(p.hb[k] - levels[q]) < Math.abs(p.hb[k] - levels[best])) best = q;
      group[k] = best + 1;
    }
    // 4. stray cells voted into the block around them (5 along × 3 up), twice
    for (let pass = 0; pass < 2; pass++) {
      const next = new Int16Array(group);
      for (let j = deckRows; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
          const k = j * nx + i;
          if (group[k] < 1 || group[k] > levels.length) continue;
          const votes = new Array(levels.length + 1).fill(0);
          for (let dj = -1; dj <= 1; dj++) for (let di = -2; di <= 2; di++) {
            const ii = i + di, jj = j + dj;
            if (ii < 0 || ii >= nx || jj < 0 || jj >= ny) continue;
            const g = group[jj * nx + ii];
            if (g >= 1 && g <= levels.length) votes[g]++;
          }
          let win = group[k];
          for (let g = 1; g <= levels.length; g++) if (votes[g] > votes[win]) win = g;
          next[k] = win;
        }
      }
      group.set(next);
    }
    for (let k = 0; k < nx * ny; k++) if (group[k] >= 1 && group[k] <= levels.length) hb[k] = Math.max(MIN_HALF_BREADTH, levels[group[k] - 1]);
  }
  // posts counted as connected pieces (a mast is one post however many rows it spans)
  const seen = new Uint8Array(nx * ny);
  for (let k0 = 0; k0 < nx * ny; k0++) {
    if (group[k0] !== GROUP_POST || seen[k0]) continue;
    posts++;
    const stack = [k0];
    seen[k0] = 1;
    while (stack.length) {
      const k = stack.pop()!;
      const i = k % nx, j = (k - i) / nx;
      for (const [ii, jj] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) {
        if (ii < 0 || ii >= nx || jj < 0 || jj >= ny) continue;
        const kn = jj * nx + ii;
        if (!seen[kn] && group[kn] === GROUP_POST) { seen[kn] = 1; stack.push(kn); }
      }
    }
  }
  return { hb, group, levels, posts };
}
