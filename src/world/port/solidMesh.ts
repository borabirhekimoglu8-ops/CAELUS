/** Turns the solids of one square into triangles: the flat top, then each upright side. */
import { KIND, SQUARE_M, rgb565, type Solid } from './pack';

/** What the shader paints on a face. */
export const FACE = { photo: 0, wall: 1, side: 2, blockSide: 3, blockEnd: 4, end: 5 } as const;

export interface SolidMesh {
  readonly position: Float32Array;
  /** Along the side and up it (metres; a container tier runs 0 to 1), the face, the side's length. */
  readonly face: Float32Array;
  readonly colour: Uint8Array;
  readonly index: Uint32Array;
  /** How much of `index` the big solids take. */
  readonly farCount: number;
}

type Triangulate = (ring: readonly (readonly [number, number])[]) => readonly (readonly number[])[];

/** Yard rows and quays run this way, so a side along it shows a container's long face. */
const ROW: readonly [number, number] = [0.178, -0.984];

/** Where a solid was cut along the square's edge there is no wall. */
function isCut(a: number, b: number, edge: number): boolean {
  return Math.abs(a - b) < 0.02 && (Math.abs(a - edge) < 0.03 || Math.abs(a - edge - SQUARE_M) < 0.03);
}

export function buildSolids(
  solids: readonly Solid[],
  far: number,
  square: { readonly i: number; readonly j: number },
  centre: { readonly x: number; readonly z: number },
  triangulate: Triangulate
): SolidMesh {
  const position: number[] = [];
  const face: number[] = [];
  const colour: number[] = [];
  const index: number[] = [];
  let farCount = 0;
  let next = 0;
  const vertex = (x: number, y: number, z: number, f: readonly [number, number, number, number], c: readonly [number, number, number], shade: number) => {
    position.push(x - centre.x, y, z - centre.z);
    face.push(...f);
    colour.push(c[0], c[1], c[2], shade);
    return next++;
  };

  solids.forEach((solid, order) => {
    if (order === far) farCount = index.length;
    const { x, y, z, base, kind } = solid;
    const n = x.length;
    let area = 0;
    for (let a = 0; a < n; a++) {
      const b = (a + 1) % n;
      area += x[a]! * z[b]! - x[b]! * z[a]!;
    }
    const top = x.map((px, k) => vertex(px, y[k]!, z[k]!, [0, 0, FACE.photo, 0], [255, 255, 255], 255));
    for (const [a, b, c] of triangulate(x.map((px, k) => [px, z[k]!] as const))) {
      index.push(top[a!]!, ...(area > 0 ? [top[c!]!, top[b!]!] : [top[b!]!, top[c!]!]));
    }

    const tiers = kind > KIND.stack ? kind - KIND.stack : 1;
    for (let a = 0; a < n; a++) {
      const b = (a + 1) % n;
      const dx = x[b]! - x[a]!;
      const dz = z[b]! - z[a]!;
      const length = Math.hypot(dx, dz);
      if (tiers === 1 && kind < KIND.stack && (isCut(x[a]!, x[b]!, square.i * SQUARE_M) || isCut(z[a]!, z[b]!, square.j * SQUARE_M))) continue;
      const alongRow = Math.abs(dx * ROW[0] + dz * ROW[1]) > 0.7 * length;
      const stacked = kind > KIND.stack;
      const paint = stacked ? (length < 3 ? FACE.end : FACE.side) : kind === KIND.block ? (alongRow ? FACE.blockSide : FACE.blockEnd) : FACE.wall;
      for (let t = 0; t < tiers; t++) {
        const low = base + ((y[a]! - base) * t) / tiers;
        const highA = base + ((y[a]! - base) * (t + 1)) / tiers;
        const highB = base + ((y[b]! - base) * (t + 1)) / tiers;
        const c = rgb565(solid.colours[tiers - 1 - t]!);
        // Lower tiers stand in the shade of the rows beside them.
        const shade = stacked && t < tiers - 1 ? (t === 0 ? 160 : 200) : 255;
        const last = (h: number) => (paint === FACE.wall ? h - base : length);
        const up = (h: number) => (stacked ? 1 : h - base);
        const p = vertex(x[a]!, low, z[a]!, [0, 0, paint, last(highA)], c, shade);
        const q = vertex(x[b]!, low, z[b]!, [length, 0, paint, last(highB)], c, shade);
        const r = vertex(x[b]!, highB, z[b]!, [length, up(highB), paint, last(highB)], c, shade);
        const s = vertex(x[a]!, highA, z[a]!, [0, up(highA), paint, last(highA)], c, shade);
        index.push(p, r, q, p, s, r);
      }
    }
  });
  if (far >= solids.length) farCount = index.length;
  return { position: new Float32Array(position), face: new Float32Array(face), colour: new Uint8Array(colour), index: new Uint32Array(index), farCount };
}
