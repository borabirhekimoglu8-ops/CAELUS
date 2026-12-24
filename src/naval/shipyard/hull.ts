/** The hull: stem and stern measured in the photo, the shape between and below the water by naval rules. */
import { clamp, mix, normalised, cross, parabola, median, smooth, type Vec3 } from './maths';
import type { Measurement } from './measure';
import { SOURCE, SURFACE, type MeshBuilder } from './mesh';
import type { KindRules } from './rules';
import type { ShipyardInput } from './types';

export const PAINT: Vec3 = [0.8, 0.8, 0.78];
export const DECK_GREEN: Vec3 = [0.2, 0.27, 0.25];
const ANTIFOULING: Vec3 = [0.3, 0.07, 0.05];
/** The main deck lies this far below the top of the side. */
export const BULWARK_M = 1.1;

export interface HullShape {
  readonly bowX: (y: number) => number;
  readonly sternX: (y: number) => number;
  readonly halfBeam: (x: number, y: number) => number;
  /** Height of the side at X. */
  readonly sideHeight: (x: number) => number;
  /** Where a raised forecastle ends; far astern when there is none. */
  readonly forecastleEnd: number;
  readonly hasForecastle: boolean;
  /**
   * Length overall as the photo's stem and stern give it, before the hull is held inside the official
   * length: the foremost point of the stem to the aftmost point of the stern, at any height.
   */
  readonly measuredLengthM: number;
}

/** `fullness` 0..1 is the unknown the tonnage is solved for: how full the hull is above the water. */
export function hullShape(input: ShipyardInput, o: Measurement, rules: KindRules, fullness: number): HullShape {
  const { lengthM: L, beamM: B, draftM: T } = input.particulars;
  const cargo = input.kind === 'cargo';
  const trimmed = (points: Measurement['stem']) => {
    const m = median(points.map((q) => q[1]));
    return points.filter((q) => Math.abs(q[1] - m) < L * 0.07);
  };
  const stem = parabola(trimmed(o.stem), L / 2);
  const stern = parabola(trimmed(o.stern), -L / 2);
  const bowX = (y: number) =>
    y >= 0 ? Math.min(L / 2, stem(Math.min(y, o.bowHeight))) : Math.min(L / 2, stem(0)) - Math.pow(-y / T, 3) * L * 0.03;
  const sternX = (y: number) =>
    y >= 0
      ? clamp(stern(Math.min(y, o.sternHeight)), -L / 2, -L / 2 + L * 0.05)
      : mix(-L / 2 + L * 0.03, -L / 2 + L * 0.16, Math.pow(-y / T, 0.8));

  let fore = -Infinity;
  let aft = Infinity;
  for (let i = 0; i <= 16; i++) {
    fore = Math.max(fore, stem((i / 16) * o.bowHeight));
    aft = Math.min(aft, stern((i / 16) * o.sternHeight));
  }

  const hasForecastle = o.bowHeight - o.sternHeight > 2.5;
  const forecastleEnd = hasForecastle ? L / 2 - L * 0.44 : -1e9;
  const sideHeight = (x: number) =>
    hasForecastle
      ? mix(o.sternHeight, o.bowHeight, smooth((x - forecastleEnd + 2) / 4))
      : mix(o.sternHeight, o.bowHeight, smooth((x + L / 2) / L));

  const halfBeam = (x: number, y: number) => {
    const v = clamp(y / o.bowHeight, 0, 1);
    const fromBow = bowX(y) - x;
    const fromStern = x - sternX(y);
    const entrance = L * mix(rules.entrance, rules.entrance * mix(1.05, 0.62, fullness), Math.pow(v, 0.8));
    const t = clamp(fromBow / entrance, 0, 1);
    const bow = Math.pow(1 - Math.pow(1 - t, mix(1.9, 2.2, v)), mix(1.12, mix(1.12, 0.8, fullness), v));
    const tk = clamp(fromStern / (L * rules.run), 0, 1);
    const transom = mix(cargo ? 0.7 : 0.8, 0.95, Math.pow(v, 0.6));
    const run = transom + (1 - transom) * Math.sin((tk * Math.PI) / 2);
    let b = (B / 2) * bow * run;
    if (y < 0) {
      const m = clamp(1 + y / T, 0, 1);
      const middle = smooth(fromBow / (L * 0.4)) * smooth(fromStern / (L * 0.38));
      const n = mix(1.7, 7.5, middle);
      b *= Math.pow(1 - Math.pow(1 - m, n), (1 / n) * mix(1.5, 1, middle));
      b *= mix(1, clamp(tk * 1.15 + 0.12, 0, 1), 1 - m);
    }
    return Math.max(b, 0);
  };
  return { bowX, sternX, halfBeam, sideHeight, forecastleEnd, hasForecastle, measuredLengthM: fore - aft };
}

export interface HullVolumes {
  readonly under: number;
  readonly above: number;
}

const STATIONS = 112;

/** Adds the hull, the transom and the main deck to the mesh and returns the volume they enclose. */
export function buildHull(
  mesh: MeshBuilder,
  lines: number[],
  input: ShipyardInput,
  mask: Uint8Array,
  o: Measurement,
  hull: HullShape,
  photoUv: (p: readonly number[]) => [number, number],
  farSide: (z: number) => number,
): HullVolumes {
  const { lengthM: L, draftM: T } = input.particulars;
  const levels: number[] = [];
  for (let i = 0; i <= 9; i++) levels.push(-T * (1 - Math.pow(i / 9, 0.8)));
  // The upper levels are shares of the side's height there.
  for (let i = 1; i <= 18; i++) levels.push(i / 18);
  const last = levels.length - 1;
  const stationShare = (i: number) => {
    const t = i / STATIONS;
    return 0.5 - 0.5 * Math.cos(Math.PI * mix(t, 0.5 - 0.5 * Math.cos(Math.PI * t), 0.25));
  };
  const point = (i: number, j: number): Vec3 => {
    const t = stationShare(i);
    let y = levels[j];
    if (j > 9) y = levels[j] * hull.sideHeight(mix(L / 2, -L / 2, t));
    const x = mix(hull.bowX(y), hull.sternX(y), t);
    return [x, y, hull.halfBeam(x, y)];
  };
  const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

  const sides: number[][][] = [];
  for (const z of [-1, 1]) {
    const grid: number[][] = [];
    for (let i = 0; i <= STATIONS; i++) {
      grid.push([]);
      for (let j = 0; j < levels.length; j++) {
        const p = point(i, j);
        const along = sub(point(Math.min(STATIONS, i + 1), j), point(Math.max(0, i - 1), j));
        const up = sub(point(i, Math.min(last, j + 1)), point(i, Math.max(0, j - 1)));
        let n: number[] = cross(along, up);
        if (n[2] < 0) n = n.map((v) => -v);
        n = normalised(n);
        if (i === 0) n = [0.92, 0, 0.39];
        const P = [p[0], p[1], p[2] * z];
        const N = [n[0], n[1], n[2] * z];
        grid[i].push(
          p[1] < -0.001
            ? mesh.vertex(P, N, [0, 0], ANTIFOULING, SURFACE.underwater, SOURCE.rule)
            : mesh.vertex(P, N, photoUv(P), [1, 1, 1], SURFACE.photo + farSide(P[2]), SOURCE.photo),
        );
      }
    }
    for (let i = 0; i < STATIONS; i++) {
      for (let j = 0; j < last; j++) {
        if (z > 0) mesh.quad(grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]);
        else mesh.quad(grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]);
      }
    }
    sides.push(grid);
  }
  // Wireframe: the frames and waterlines of a lines plan.
  for (const g of sides) {
    for (let i = 0; i <= STATIONS; i += 4) for (let j = 0; j < last; j++) lines.push(g[i][j], g[i][j + 1]);
    for (let j = 0; j < levels.length; j += 3) for (let i = 0; i < STATIONS; i++) lines.push(g[i][j], g[i + 1][j]);
  }

  let under = 0;
  let above = 0;
  for (let i = 0; i < STATIONS; i++) {
    for (let j = 0; j < last; j++) {
      const a = point(i, j);
      const b = point(i + 1, j);
      const c = point(i, j + 1);
      const v = Math.abs(a[0] - b[0]) * Math.abs(c[1] - a[1]) * (a[2] + b[2]);
      if (j < 9) under += v;
      else above += v;
    }
  }

  // The transom is not in the photo: the side's own paint bands run on at the same heights, nothing more.
  const band = (y: number): Vec3 => {
    const l: [number[], number[], number[]] = [[], [], []];
    for (let u = o.right - (o.right - o.left) * 0.14; u < o.right - 6; u += 2) {
      const i = Math.round(o.waterRow(u) - Math.max(0.6, y) * o.scale) * input.width + Math.round(u);
      if (mask[i]) for (let j = 0; j < 3; j++) l[j].push(input.rgba[i * 4 + j]);
    }
    if (!l[0].length) return PAINT;
    const c = l.map((v) => Math.min(0.86, Math.pow(median(v) / 255, 2.2) * 1.05));
    return [c[0], c[1], c[2]];
  };
  for (let j = 0; j < last; j++) {
    const a = point(STATIONS, j);
    const b = point(STATIONS, j + 1);
    const wet = (a[1] + b[1]) / 2 < 0;
    const colour = wet ? ANTIFOULING : band((a[1] + b[1]) / 2);
    const [p, q, r, s] = [
      [a[0], a[1], -a[2]],
      [a[0], a[1], a[2]],
      [b[0], b[1], b[2]],
      [b[0], b[1], -b[2]],
    ].map((v) => mesh.vertex(v, [-1, 0, 0], [0, 0], colour, wet ? SURFACE.underwater : SURFACE.paint, SOURCE.rule));
    mesh.quad(p, q, r, s);
  }

  // Main deck, and the inside of the bulwark above it.
  const deck: { port: number; starboard: number; half: number; edge: Vec3 }[] = [];
  for (let i = 0; i <= STATIONS; i++) {
    const p = point(i, last);
    const y = p[1] - BULWARK_M;
    const b = Math.max(0, hull.halfBeam(p[0], y) - 0.18);
    const at = (z: number) => mesh.vertex([p[0], y, z], [0, 1, 0], [p[0] * 0.1, z * 0.1], DECK_GREEN, SURFACE.deck, SOURCE.rule);
    deck.push({ port: at(-b), starboard: at(b), half: b, edge: p });
  }
  for (let i = 0; i < STATIONS; i++) mesh.quad(deck[i].port, deck[i].starboard, deck[i + 1].starboard, deck[i + 1].port);
  for (const z of [-1, 1]) {
    for (let i = 0; i < STATIONS; i++) {
      const [a, b, c, d] = [deck[i], deck[i + 1]].flatMap(({ half, edge: p }) => [
        mesh.vertex([p[0], p[1] - BULWARK_M, half * z], [0, 0, -z], [0, 0], PAINT, SURFACE.paint, SOURCE.rule),
        mesh.vertex([p[0], p[1], p[2] * z], [0, 0, -z], [0, 0], PAINT, SURFACE.paint, SOURCE.rule),
      ]);
      mesh.quad(a, c, d, b);
    }
  }
  return { under, above };
}
