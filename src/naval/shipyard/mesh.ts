/** Collects vertices and triangles. Every vertex knows what its surface is and where its shape came from. */
import type { Vec3 } from './maths';

/** x y z, normal, uv, colour, surface, source. */
export const VERTEX_STRIDE = 13;

export const SURFACE = {
  /** Painted with the photo; +0.5 on the far side, which uses the mirrored texture. */
  photo: 0,
  paint: 1,
  /** A wall the photo cannot see, with estimated windows. */
  glazed: 2,
  deck: 3,
  railing: 4,
  underwater: 5,
  /** Masts and aerials: a cut-out of the photo on a flat card. */
  card: 6,
} as const;

export const SOURCE = { official: 0, photo: 1, rule: 2, sister: 3 } as const;
export type Source = (typeof SOURCE)[keyof typeof SOURCE];

export class MeshBuilder {
  readonly vertices: number[] = [];
  readonly indices: number[] = [];

  vertex(p: readonly number[], n: readonly number[], uv: readonly number[], colour: readonly number[], surface: number, source: Source): number {
    this.vertices.push(p[0], p[1], p[2], n[0], n[1], n[2], uv[0], uv[1], colour[0], colour[1], colour[2], surface, source);
    return this.vertices.length / VERTEX_STRIDE - 1;
  }
  triangle(a: number, b: number, c: number): void {
    this.indices.push(a, b, c);
  }
  quad(a: number, b: number, c: number, d: number): void {
    this.indices.push(a, b, c, a, c, d);
  }
  /** A round bar between two points. */
  bar(a: Vec3, b: Vec3, radius: number, colour: Vec3, sides = 6): void {
    const d = b.map((v, i) => v - a[i]);
    const l = Math.hypot(d[0], d[1], d[2]);
    const k = d.map((v) => v / l);
    const up = Math.abs(k[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const c = [k[1] * up[2] - k[2] * up[1], k[2] * up[0] - k[0] * up[2], k[0] * up[1] - k[1] * up[0]];
    const cl = Math.hypot(c[0], c[1], c[2]);
    const u = c.map((v) => v / cl);
    const w = [k[1] * u[2] - k[2] * u[1], k[2] * u[0] - k[0] * u[2], k[0] * u[1] - k[1] * u[0]];
    const ring: [number, number][] = [];
    for (let i = 0; i <= sides; i++) {
      const t = (i / sides) * 2 * Math.PI;
      const n = u.map((v, j) => v * Math.cos(t) + w[j] * Math.sin(t));
      ring.push([
        this.vertex(a.map((v, j) => v + n[j] * radius), n, [0, 0], colour, SURFACE.paint, SOURCE.rule),
        this.vertex(b.map((v, j) => v + n[j] * radius), n, [0, 0], colour, SURFACE.paint, SOURCE.rule),
      ]);
    }
    for (let i = 0; i < sides; i++) this.quad(ring[i][0], ring[i][1], ring[i + 1][1], ring[i + 1][0]);
  }
}
