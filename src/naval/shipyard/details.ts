/** Finds the things in the photo that need care: lifeboats, and writing that must not read backwards on the far side. */
import type { BuiltShip } from './build';
import type { Measurement } from './measure';
import type { PixelBox, PhotoPixels, ShipyardInput } from './types';

/** Flood fill from `start`; returns the box and the number of cells. */
function fill(start: number, seen: Uint8Array, width: number, next: (k: number) => Iterable<number>) {
  const stack = [start];
  seen[start] = 1;
  let x0 = width;
  let x1 = 0;
  let y0 = Infinity;
  let y1 = 0;
  let count = 0;
  while (stack.length) {
    const k = stack.pop()!;
    const x = k % width;
    const y = (k / width) | 0;
    count++;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
    for (const j of next(k)) {
      if (!seen[j]) {
        seen[j] = 1;
        stack.push(j);
      }
    }
  }
  return { x0, x1, y0, y1, count };
}

/** Orange canopies 7 to 15 m long above the side: lifeboats. The box reaches down to the white hull under them. */
export function findLifeboats({ rgba, width: w, height: h }: PhotoPixels, mask: Uint8Array, o: Measurement): PixelBox[] {
  const orange = (i: number) =>
    mask[i] === 1 && rgba[i * 4] > 150 && rgba[i * 4] - rgba[i * 4 + 2] > 70 && rgba[i * 4] - rgba[i * 4 + 1] > 45;
  const seen = new Uint8Array(w * h);
  const boats: PixelBox[] = [];
  const next = (k: number) => [1, -1, w, -w, 2, -2].map((e) => k + e).filter((j) => j >= 0 && j < w * h && orange(j));
  for (let i = 0; i < w * h; i++) {
    if (seen[i] || !orange(i)) continue;
    const { x0, x1, y0, y1, count } = fill(i, seen, w, next);
    const long = (x1 - x0) / o.scale / o.cos;
    const height = (o.waterRow(x0) - y1) / o.scale;
    if (long > 7 && long < 15 && height > o.sternHeight && count > (x1 - x0) * (y1 - y0) * 0.35) {
      boats.push([x0 - 1, y0 - 1, x1 + 1, y0 + Math.round((x1 - x0) * 0.37)]);
    }
  }
  return boats;
}

/** Places with writing or a funnel mark; they are turned in place on the far side's texture. */
export function findLettering(input: ShipyardInput, mask: Uint8Array, ship: BuiltShip): PixelBox[] {
  const { rgba, width: w, height: h } = input;
  const o = ship.measured;
  const CELL = 4;
  const W = Math.ceil(w / CELL);
  const H = Math.ceil(h / CELL);
  const grey = (i: number) => rgba[i * 4] * 0.3 + rgba[i * 4 + 1] * 0.59 + rgba[i * 4 + 2] * 0.11;
  const busy = new Uint8Array(W * H);
  for (let Y = 0; Y < H; Y++) {
    for (let X = 0; X < W; X++) {
      let n = 0;
      for (let y = Y * CELL; y < Math.min(h, Y * CELL + CELL); y++) {
        for (let x = Math.max(1, X * CELL); x < Math.min(w - 1, X * CELL + CELL); x++) {
          const i = y * w + x;
          if (mask[i] && mask[i - 1] && mask[i + 1] && Math.abs(grey(i + 1) - grey(i - 1)) > 38) n++;
        }
      }
      const u = X * CELL;
      const up = (o.waterRow(u) - Y * CELL) / o.scale;
      const px = o.right - o.left;
      busy[Y * W + X] =
        n >= 4 &&
        up > 1 &&
        up < ship.hull.sideHeight(o.along(u, input.particulars.beamM / 2)) - 0.6 &&
        u > o.left + px * 0.1 &&
        u < o.right - px * 0.04
          ? 1
          : 0;
    }
  }
  const seen = new Uint8Array(W * H);
  const boxes: { box: [number, number, number, number]; funnel: boolean }[] = [];
  const next = (k: number) => {
    const l: number[] = [];
    for (let q = -1; q <= 1; q++) {
      for (let e = -3; e <= 3; e++) {
        const j = k + q * W + e;
        if (j >= 0 && j < W * H && busy[j] && Math.abs((j % W) - (k % W)) <= 3) l.push(j);
      }
    }
    return l;
  };
  for (let i = 0; i < W * H; i++) {
    if (!busy[i] || seen[i]) continue;
    const { x0, x1, y0, y1, count } = fill(i, seen, W, next);
    if (((x1 - x0) * CELL) / o.scale > 3 && count >= 6 && x1 - x0 > (y1 - y0) * 1.4) {
      boxes.push({ box: [x0 * CELL - 3, y0 * CELL - 3, x1 * CELL + CELL + 3, y1 * CELL + CELL + 3], funnel: false });
    }
  }
  for (const p of ship.blocks) {
    if (!p.funnel || (p.front[0] - p.back[0]) * o.scale <= 18) continue;
    const base = o.waterRow(o.left);
    const q: [number, number, number, number] = [
      Math.round(o.column(p.front[0], p.half)),
      Math.round(base - p.y1 * o.scale),
      Math.round(o.column(p.back[0], p.half)),
      Math.round(base - p.y0 * o.scale) - 1,
    ];
    const same = boxes.find((z) => z.funnel && z.box[0] < q[2] && z.box[2] > q[0]);
    if (same) {
      const b = same.box;
      same.box = [Math.max(b[0], q[0]), Math.min(b[1], q[1]), Math.min(b[2], q[2]), Math.max(b[3], q[3])];
    } else {
      boxes.push({ box: q, funnel: true });
    }
  }
  return boxes.map(({ box: b }) => [Math.max(0, b[0]), Math.max(0, b[1]), Math.min(w - 1, b[2]), Math.min(h - 1, b[3])]);
}
