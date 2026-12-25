/** Lifeboats and masts at the places the photo shows them; mooring gear where every ship has it. */
import { BULWARK_M, type HullShape } from './hull';
import type { BoatPlace, Block } from './house';
import { clamp, mix, type Vec3 } from './maths';
import type { Measurement } from './measure';
import { MeshBuilder, SOURCE, SURFACE } from './mesh';
import type { ShipyardInput } from './types';
import type { ResolvedViews } from './views';

export function buildLifeboats(
  mesh: MeshBuilder,
  beamM: number,
  boats: readonly BoatPlace[],
  photoUv: (p: readonly number[]) => [number, number],
  farSide: (z: number) => number,
  views?: ResolvedViews | null,
): void {
  const B = beamM;
  const primarySource = views?.primarySource ?? SOURCE.photo;
  const mirroredSource = primarySource === SOURCE.sister ? SOURCE.sister : SOURCE.rule;
  for (const b of boats) {
    for (const z of [-1, 1]) {
      const isFar = farSide(z) > 0.25;
      const cx = (b.x0 + b.x1) / 2;
      const l = (b.x1 - b.x0) / 2;
      const h = (b.y1 - b.y0) / 2;
      const cy = (b.y0 + b.y1) / 2;
      const half = Math.min(1.75, l * 0.42);
      const zc = (B / 2 - 1.2) * z;
      const grid: number[][] = [];
      for (let i = 0; i <= 18; i++) {
        grid.push([]);
        const t = (i / 18) * 2 - 1;
        const k = Math.pow(1 - Math.pow(Math.abs(t), 3.2), 0.5);
        for (let j = 0; j <= 14; j++) {
          const a = (j / 14) * 2 * Math.PI;
          const cs = Math.cos(a);
          const sn = Math.sin(a);
          const round = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), 0.75);
          const p = [cx + t * l, cy + h * round(sn) * (sn < 0 ? mix(0.55, 1, k) : mix(0.6, 1, k)), zc + half * k * round(cs)];
          const N = [t * Math.abs(t) * 0.8, sn, cs];
          const nl = Math.hypot(...N);
          const n = N.map((v) => v / nl);
          const uv = isFar && views?.otherSide ? views.otherSide.photoUv([p[0], p[1], B / 2]) : photoUv([p[0], p[1], B / 2]);
          const outerSource = isFar ? (views?.otherSide ? views.otherSide.source : mirroredSource) : primarySource;
          grid[i].push(
            mesh.vertex(p, n, uv, [1, 1, 1], SURFACE.photo + farSide(z), n[2] * z > 0 ? outerSource : SOURCE.rule),
          );
        }
      }
      for (let i = 0; i < 18; i++) for (let j = 0; j < 14; j++) mesh.quad(grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]);
      // Davits.
      for (const x of [b.x0 + l * 0.35, b.x1 - l * 0.35]) {
        const y0 = b.y0 - 1.2;
        const y1 = b.y1 + 0.5;
        const grey: Vec3 = [0.75, 0.75, 0.73];
        mesh.bar([x, y0, (B / 2 - 3.3) * z], [x, y1, (B / 2 - 2.6) * z], 0.16, grey);
        mesh.bar([x, y1, (B / 2 - 2.6) * z], [x, y1 - 0.1, (B / 2 - 0.4) * z], 0.16, grey);
      }
    }
  }
}

/** Windlass, bollards: a rule, not something the photo shows. */
export function buildMooringGear(mesh: MeshBuilder, input: ShipyardInput, o: Measurement, hull: HullShape): void {
  const { lengthM: L, beamM: B } = input.particulars;
  const black: Vec3 = [0.05, 0.05, 0.05];
  const bollard = (x: number, y: number, z: number) => {
    for (const d of [-0.35, 0.35]) mesh.bar([x + d, y, z], [x + d, y + 0.75, z], 0.17, black, 8);
  };
  const y = o.bowHeight - BULWARK_M;
  for (const z of [-1, 1]) {
    const x = L / 2 - L * 0.1;
    const w = Math.min(1.9, hull.halfBeam(x, y) * 0.45);
    mesh.bar([x, y + 0.7, (w - 0.7) * z], [x, y + 0.7, (w + 0.7) * z], 0.55, [0.1, 0.14, 0.13], 12);
    mesh.bar([x - 0.9, y + 0.45, (w - 0.5) * z], [x - 0.9, y + 0.45, (w + 0.5) * z], 0.4, [0.62, 0.62, 0.6], 8);
    for (const k of [0.045, 0.075, 0.14]) {
      const at = L / 2 - L * k;
      bollard(at, y, Math.max(0.5, hull.halfBeam(at, y) - 1.1) * z);
    }
  }
  for (const z of [-1, 1]) for (const k of [0.03, 0.06]) bollard(-L / 2 + L * k, o.sternHeight - BULWARK_M, B * 0.4 * z);
}

export interface Mast {
  readonly x: number;
  readonly y0: number;
  readonly y1: number;
  readonly halfWidth: number;
  /** X of the very top, where a light would stand. */
  readonly tipX: number;
}

/** Thin parts above the roofs keep their own photo pixels on two crossed cards. */
export function buildMasts(
  cards: MeshBuilder,
  input: ShipyardInput,
  mask: Uint8Array,
  o: Measurement,
  hull: HullShape,
  blocks: readonly Block[],
  views?: ResolvedViews | null,
): Mast[] {
  const { width: W, height: H } = input;
  const { lengthM: L } = input.particulars;
  const primarySource = views?.primarySource ?? SOURCE.photo;
  const crossSource = primarySource === SOURCE.sister ? SOURCE.sister : SOURCE.rule;
  const roofAt = (u: number) => {
    let y = 0;
    for (const q of blocks) {
      if (o.column(Math.max(...q.front), -q.half) - 2 <= u && o.column(Math.min(...q.back), q.half) + 2 >= u) y = Math.max(y, q.y1);
    }
    return Math.max(y, hull.sideHeight(o.along(u, 0)));
  };
  const groups: [number, number][] = [];
  let a = -1;
  let last = 0;
  for (let u = o.left; u <= o.right; u++) {
    if (o.top[u] / o.scale - roofAt(u) > 0.7) {
      if (a < 0) a = u;
      last = u;
    } else if (a >= 0 && u - last > 0.8 * o.scale) {
      groups.push([a, last]);
      a = -1;
    }
  }
  if (a >= 0) groups.push([a, last]);

  const masts: Mast[] = [];
  for (const [p, q] of groups) {
    let y1 = 0;
    for (let u = p; u <= q; u++) y1 = Math.max(y1, o.top[u] / o.scale);
    const y0 = Math.min(roofAt(p), roofAt(q), roofAt((p + q) >> 1));
    if (y1 - y0 < 1.2) continue;
    let x0 = o.along(p - 2, 0);
    let x1 = o.along(q + 2, 0);
    // A mast does not hang in the air: with no roof below it moves to the nearest roof of its height.
    let shift = 0;
    const centre = (x0 + x1) / 2;
    const near = blocks
      .filter((b) => Math.abs(b.y1 - y0) < 1.6)
      .map((b) => clamp(centre, b.back[1] + 0.8, Math.max(b.back[1] + 0.8, b.front[1] - 0.8)) - centre)
      .sort((m, n) => Math.abs(m) - Math.abs(n));
    if (near.length && Math.abs(near[0]) < L * 0.12) {
      shift = near[0];
      x0 += shift;
      x1 += shift;
    }
    const cx = (x0 + x1) / 2;
    const halfWidth = Math.abs(x0 - x1) / 2;
    let tip = (p + q) / 2;
    for (let u = p; u <= q; u++) {
      if (o.top[u] / o.scale > y1 - 0.4) {
        tip = u;
        break;
      }
    }
    masts.push({ x: cx, y0, y1, halfWidth, tipX: o.along(tip, 0) + shift });

    const steps = 10;
    const mid = (p + q) / 2;
    const spine: [y: number, column: number][] = [];
    for (let k = 0; k <= steps; k++) {
      const y = mix(y0 - 0.2, y1 + 0.4, k / steps);
      const row = Math.round(o.waterRow(mid) - y * o.scale);
      let t = 0;
      let n = 0;
      for (let u = p - 1; u <= q + 1; u++) {
        if (row >= 0 && mask[row * W + u]) {
          t += u;
          n++;
        }
      }
      spine.push([y, n ? t / n : spine.length ? spine[spine.length - 1][1] : mid]);
    }
    const row = (y: number) => (o.waterRow(mid) - y * o.scale) / H;
    for (const crossed of halfWidth > 7 ? [false] : [false, true]) {
      for (let k = 0; k < steps; k++) {
        const corner = (j: number, s: number) => {
          const [y, um] = spine[j];
          if (!crossed) {
            return cards.vertex([s < 0 ? x0 : x1, y, 0], [0, 0, 1], [(s < 0 ? p - 2 : q + 3) / W, row(y)], [1, 1, 1], SURFACE.card, primarySource);
          }
          const w = Math.min(halfWidth, 1.6);
          return cards.vertex(
            [mix(cx, o.along(um, 0) + shift, 0.6), y, w * s],
            [1, 0, 0],
            [(um + s * w * o.scale * o.cos) / W, row(y)],
            [1, 1, 1],
            SURFACE.card,
            crossSource,
          );
        };
        cards.quad(corner(k, -1), corner(k, 1), corner(k + 1, 1), corner(k + 1, -1));
      }
    }
  }
  return masts;
}
