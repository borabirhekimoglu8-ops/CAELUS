/** The superstructure: which decks there are, how far each reaches, and its walls, roofs and rails. */
import { BULWARK_M, DECK_GREEN, PAINT, type HullShape } from './hull';
import { mix, type Vec3 } from './maths';
import type { Measurement } from './measure';
import { SOURCE, SURFACE, type MeshBuilder } from './mesh';
import type { KindRules } from './rules';
import type { ShipyardInput } from './types';
import type { ResolvedViews } from './views';

/** Rounded rectangle seen from above. */
interface Outline {
  readonly x0: number;
  readonly x1: number;
  readonly half: number;
  readonly radius: number;
}

export interface Block {
  readonly y0: number;
  readonly y1: number;
  /** X of the front and back walls, bottom and top. */
  front: [number, number];
  back: [number, number];
  readonly half: number;
  readonly funnel: boolean;
  bridgeWings: boolean;
  /** Roof outlines, set once the block is built. */
  roofs: Outline[];
}

/** A lifeboat's place, in metres. */
export interface BoatPlace {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

/** Neighbouring edges closer than this become one wall. */
const SAME_WALL_M = 1.5;
/** Within one deck no wall leans further than this: a crane or rigging has merged with the outline. */
const MAX_RAKE_M = 4.2;

export function planBlocks(input: ShipyardInput, o: Measurement, hull: HullShape, rules: KindRules, houseWidth: number): Block[] {
  const { lengthM: L, beamM: B } = input.particulars;
  const pitch = rules.deckHeightM;
  const lower = (B / 2) * houseWidth;
  const blocks: Block[] = [];
  for (const deck of o.decks) {
    const y = deck.y0;
    for (const p of deck.parts) {
      const long = (p.back[0] - p.front[0]) / o.scale / o.cos;
      const funnel = y > o.bowHeight + pitch * 1.2 && long < L * 0.17 && y >= o.bowHeight + pitch * 2.4;
      let half = funnel ? Math.min(B * 0.17, Math.max(1.4, long * 0.42)) : lower;
      if (!funnel && y > o.bowHeight + pitch * 3.3) half = lower * rules.upperWidth;
      const place = (edge: readonly [number, number], z: number): [number, number] => [o.along(edge[0], z), o.along(edge[1], z)];
      let front = place(p.front, -half);
      let back = place(p.back, half);
      if (y < o.bowHeight - 0.4) front = [hull.forecastleEnd + 1, hull.forecastleEnd + 1];
      front = [Math.min(front[0], L / 2 - L * 0.04), Math.min(front[1], L / 2 - L * 0.04)];
      const aft = hull.sternX(o.sternHeight) + 0.6;
      back = [Math.max(back[0], aft), Math.max(back[1], aft)];
      if (Math.abs(front[0] - front[1]) > MAX_RAKE_M) front = [Math.min(...front), Math.min(...front)];
      if (Math.abs(back[0] - back[1]) > MAX_RAKE_M) back = [Math.max(...back), Math.max(...back)];
      if (front[0] - back[0] < 3 || front[1] - back[1] < 1.6) continue;
      blocks.push({ y0: y, y1: deck.y1, front, back, half, funnel, bridgeWings: false, roofs: [] });
    }
  }

  const touches = (below: Block, q: Block) =>
    Math.abs(below.y1 - q.y0) < 0.1 && below.back[1] < q.front[0] && below.front[1] > q.back[0];
  for (const q of blocks) {
    for (const e of ['front', 'back'] as const) {
      if (Math.abs(q[e][0] - q[e][1]) < 0.9) {
        const m = (q[e][0] + q[e][1]) / 2;
        q[e] = [m, m];
      }
      const below = blocks
        .filter((p) => touches(p, q) && p.funnel === q.funnel)
        .sort((a, b) => Math.abs(a[e][1] - q[e][0]) - Math.abs(b[e][1] - q[e][0]))[0];
      if (below && Math.abs(below[e][1] - q[e][0]) < SAME_WALL_M) {
        const d = below[e][1] - q[e][0];
        q[e][0] += d;
        if (Math.abs(q[e][1] - q[e][0]) < SAME_WALL_M) q[e][1] = q[e][0];
      }
    }
  }
  // A crane on the foredeck is not a house; it stays as a thin part of the photo.
  for (let i = blocks.length - 1; i >= 0; i--) {
    const q = blocks[i];
    const carries = blocks.some(
      (p) => p !== q && Math.abs(p.y0 - q.y1) < 0.1 && p.back[0] < q.front[1] && p.front[0] > q.back[1],
    );
    if ((q.front[0] + q.back[0]) / 2 > L * 0.25 && q.front[0] - q.back[0] < L * 0.14 && !carries) blocks.splice(i, 1);
  }
  // The deck that stands out ahead of the one below it is the bridge: it opens wings to the full beam.
  for (const q of blocks) {
    const below = blocks.find((p) => touches(p, q) && !p.funnel);
    if (below && !q.funnel && rules.houseWidth !== 1 && q.front[0] - below.front[1] > 0.8) q.bridgeWings = true;
  }
  return blocks;
}

/** Points around an outline with their outward directions: [x, z, nx, nz]. */
function outlinePoints({ x0, x1, half: b, radius: r }: Outline): [number, number, number, number][] {
  const n = 4;
  const corners = [
    [x1 - r, b - r, 0],
    [x0 + r, b - r, 90],
    [x0 + r, -b + r, 180],
    [x1 - r, -b + r, 270],
  ];
  const l: [number, number, number, number][] = [];
  for (const [cx, cz, start] of corners) {
    for (let i = 0; i <= n; i++) {
      const a = ((start + (90 * i) / n) * Math.PI) / 180;
      l.push([cx + r * Math.cos(a), cz + r * Math.sin(a), Math.cos(a), Math.sin(a)]);
    }
  }
  return l;
}

/** Estimated windows on walls out of sight stand this far apart. */
const WINDOW_PITCH_M = 2.1;

interface BoxLook {
  readonly plain?: boolean;
  readonly roof?: Vec3;
  /** Take the photo's pixels on every wall, seen or not. */
  readonly asSeen?: boolean;
}

/** Adds the blocks to the mesh and returns the volume they enclose. */
export function buildHouse(
  mesh: MeshBuilder,
  lines: number[],
  input: ShipyardInput,
  o: Measurement,
  blocks: readonly Block[],
  boats: readonly BoatPlace[],
  photoUv: (p: readonly number[]) => [number, number],
  farSide: (z: number) => number,
  views?: ResolvedViews | null,
): number {
  const { beamM: B } = input.particulars;
  const primarySource = views?.primarySource ?? SOURCE.photo;
  const mirroredSource = primarySource === SOURCE.sister ? SOURCE.sister : SOURCE.rule;
  const nearSide = input.bowTo === 'left' ? -1 : 1;
  let volume = 0;
  /** How squarely the photo sees a surface. */
  const seen = (n: readonly number[]) => n[0] * o.sin + Math.abs(n[2]) * o.cos;
  const wallVertex = (p: Vec3, n: readonly number[]) => {
    const isFar = farSide(p[2]) > 0.25;
    if (seen(n) > 0.16 && p[1] > -0.01) {
      return mesh.vertex(p, n, photoUv(p), [1, 1, 1], SURFACE.photo + farSide(p[2]), isFar ? mirroredSource : primarySource);
    }
    return mesh.vertex(p, n, [p[0] * 0.1, p[1] * 0.1], PAINT, SURFACE.paint, SOURCE.rule);
  };

  const box = (y0: number, y1: number, low: Outline, high: Outline, look: BoxLook) => {
    const a = outlinePoints(low);
    const b = outlinePoints(high);
    const n = a.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const p = [a[i], a[j], b[j], b[i]];
      const u = Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]);
      if (u < 0.02 && Math.hypot(p[2][0] - p[3][0], p[2][1] - p[3][1]) < 0.02) continue;
      const e = [b[i][0] - a[i][0] + b[j][0] - a[j][0], 2 * (y1 - y0), b[i][1] - a[i][1] + b[j][1] - a[j][1]];
      const normalAt = (k: number) => {
        const q = [p[k][2], 0, p[k][3]];
        const d = (q[0] * e[0] + q[2] * e[2]) / (e[0] * e[0] + e[1] * e[1] + e[2] * e[2]);
        const v = [q[0] - d * e[0], -d * e[1], q[2] - d * e[2]];
        const l = Math.hypot(...v);
        return v.map((x) => x / l);
      };
      const n0 = normalAt(0);
      const n1 = normalAt(1);
      const midNormal = [(n0[0] + n1[0]) / 2, (n0[1] + n1[1]) / 2, (n0[2] + n1[2]) / 2];
      const endMatched = Boolean((midNormal[0] > 0.55 && views?.bow) || (midNormal[0] < -0.55 && views?.stern));
      const hidden = seen(n0) < 0.16 && !look.asSeen;
      const m = hidden || endMatched ? Math.max(1, Math.round(u / WINDOW_PITCH_M)) : Math.max(1, Math.ceil(u / 6));
      const blend = (t: number) => {
        const v = n0.map((x, c) => mix(x, n1[c], t));
        const l = Math.hypot(...v);
        return v.map((x) => x / l);
      };
      for (let k = 0; k < m; k++) {
        const t0 = k / m;
        const t1 = (k + 1) / m;
        const on = (P: readonly number[], Q: readonly number[], t: number, y: number): Vec3 => [mix(P[0], Q[0], t), y, mix(P[1], Q[1], t)];
        const quad = [on(p[0], p[1], t0, y0), on(p[0], p[1], t1, y0), on(p[3], p[2], t1, y1), on(p[3], p[2], t0, y1)];
        const uv = [[0, 1], [1, 1], [1, 0], [0, 0]];
        const v = quad.map((P, c) => {
          const N = blend(c === 1 || c === 2 ? t1 : t0);
          if (N[0] > 0.55 && views?.bow && P[1] > -0.01) {
            const s = views.bow.sample(P[1], P[2]);
            return s.glazed && !look.plain
              ? mesh.vertex(P, N, uv[c], s.colour, SURFACE.glazed, s.source)
              : mesh.vertex(P, N, [0, 0], s.colour, SURFACE.paint, s.source);
          }
          if (N[0] < -0.55 && views?.stern && P[1] > -0.01) {
            const s = views.stern.sample(P[1], P[2]);
            return s.glazed && !look.plain
              ? mesh.vertex(P, N, uv[c], s.colour, SURFACE.glazed, s.source)
              : mesh.vertex(P, N, [0, 0], s.colour, SURFACE.paint, s.source);
          }
          if (N[2] * nearSide < -0.5 && views?.otherSide && P[1] > -0.01) {
            return mesh.vertex(P, N, views.otherSide.photoUv(P), [1, 1, 1], SURFACE.photo + 0.5, views.otherSide.source);
          }
          if (hidden && u / m > 1.2 && !look.plain && input.kind === 'passenger') {
            return mesh.vertex(P, N, uv[c], PAINT, SURFACE.glazed, SOURCE.rule);
          }
          return hidden ? mesh.vertex(P, N, [0, 0], PAINT, SURFACE.paint, SOURCE.rule) : wallVertex(P, N);
        });
        mesh.quad(v[0], v[3], v[2], v[1]);
        lines.push(v[0], v[1], v[3], v[2]);
        if (k || i % 5 === 2) lines.push(v[0], v[3]);
      }
    }
    const roof = look.roof ?? DECK_GREEN;
    const centre = mesh.vertex([(high.x0 + high.x1) / 2, y1, 0], [0, 1, 0], [0, 0], roof, SURFACE.deck, SOURCE.rule);
    const rim = b.map((p) => mesh.vertex([p[0], y1, p[1]], [0, 1, 0], [p[0] * 0.1, p[1] * 0.1], roof, SURFACE.deck, SOURCE.rule));
    rim.forEach((x, i) => mesh.triangle(centre, rim[(i + 1) % n], x));
    const under = mesh.vertex([(low.x0 + low.x1) / 2, y0, 0], [0, -1, 0], [0, 0], PAINT, SURFACE.paint, SOURCE.rule);
    const rim2 = a.map((p) => mesh.vertex([p[0], y0, p[1]], [0, -1, 0], [0, 0], PAINT, SURFACE.paint, SOURCE.rule));
    rim2.forEach((x, i) => mesh.triangle(under, x, rim2[(i + 1) % n]));
    volume += ((y1 - y0) * ((low.x1 - low.x0) * 2 * low.half + (high.x1 - high.x0) * 2 * high.half)) / 2;
  };

  for (const q of blocks) {
    const recess = boats.filter((b) => b.y1 > q.y0 + 0.4 && b.y0 < q.y1 - 0.4 && q.front[0] > b.x0 && q.back[0] < b.x1);
    const radius = q.funnel ? Math.min(q.half * 0.9, 2.2) : Math.min(1.1, q.half * 0.3);
    // Where lifeboats hang, the wall behind them steps in.
    const slices: { back: readonly [number, number]; front: readonly [number, number]; half: number }[] = [];
    if (recess.length && !q.funnel) {
      const x0 = Math.min(...recess.map((b) => b.x0)) - 1.2;
      const x1 = Math.max(...recess.map((b) => b.x1)) + 1.2;
      if (x0 - q.back[0] > 3) slices.push({ back: q.back, front: [x0, x0], half: q.half });
      const s0 = Math.max(x0, q.back[0]);
      const s1 = Math.min(x1, q.front[0]);
      slices.push({ back: [s0, s0], front: [s1, s1], half: q.half - 3.4 });
      if (q.front[0] - x1 > 3) slices.push({ back: [x1, x1], front: q.front, half: q.half });
    } else {
      slices.push({ back: q.back, front: q.front, half: q.half });
    }
    for (const { back, front, half } of slices) {
      const r = Math.min(radius, (front[0] - back[0]) * 0.3, (front[1] - back[1]) * 0.45);
      const low = { x0: back[0], x1: front[0], half, radius: r };
      const high = { x0: back[1], x1: front[1], half: q.funnel ? half * 0.92 : half, radius: r };
      box(q.y0, q.y1, low, high, { plain: q.funnel, asSeen: q.funnel, roof: q.funnel ? [0.03, 0.03, 0.03] : DECK_GREEN });
      q.roofs.push(high);
      if (q.bridgeWings) {
        const x1 = front[0] - 0.4;
        const x0 = Math.max(back[0], x1 - 4.2);
        const wing = { x0, half: B / 2 + 0.35, radius: 0.4 };
        box(q.y0, q.y1 - 0.9, { ...wing, x1 }, { ...wing, x1: x1 + 0.2 }, { plain: true });
      }
    }
  }

  // Rails along every deck edge that is open above.
  const houses = blocks.filter((q) => !q.funnel);
  const under = (roofs: readonly Outline[], x: number, z: number) =>
    roofs.some((c) => x > c.x0 - 0.5 && x < c.x1 + 0.5 && Math.abs(z) < c.half + 0.5);
  for (const q of houses) {
    for (const c of q.roofs) {
      const l = outlinePoints({ ...c, x0: c.x0 + 0.1, x1: c.x1 - 0.1, half: c.half - 0.1 });
      const n = l.length;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const u = Math.hypot(l[j][0] - l[i][0], l[j][1] - l[i][1]);
        const m = Math.max(1, Math.round(u / 2));
        if (u < 0.05) continue;
        for (let k = 0; k < m; k++) {
          const a = k / m;
          const b = (k + 1) / m;
          const x0 = mix(l[i][0], l[j][0], a);
          const z0 = mix(l[i][1], l[j][1], a);
          const x1 = mix(l[i][0], l[j][0], b);
          const z1 = mix(l[i][1], l[j][1], b);
          const xm = (x0 + x1) / 2;
          const zm = (z0 + z1) / 2;
          const covered = houses.some((p) => p !== q && Math.abs(p.y0 - q.y1) < 0.1 && under(p.roofs, xm, zm));
          if (covered || q.roofs.some((p) => p !== c && under([p], xm, zm))) continue;
          const y = q.y1;
          const w = u / m / 2;
          const rail = (x: number, yy: number, z: number, s: number, t: number) =>
            mesh.vertex([x, yy, z], [l[i][2], 0, l[i][3]], [s, t], [0.86, 0.86, 0.84], SURFACE.railing, SOURCE.rule);
          mesh.quad(rail(x0, y, z0, 0, 1), rail(x1, y, z1, w, 1), rail(x1, y + BULWARK_M, z1, w, 0), rail(x0, y + BULWARK_M, z0, 0, 0));
        }
      }
    }
  }
  return volume;
}
