/** The lines of a wireframe: only real corners, not the diagonals that cut a flat face into triangles. */
import { VERTEX_STRIDE } from './mesh';

/** Faces that turn by less than about 30 degrees count as one surface. */
const SAME_SURFACE = 0.86;

export function creaseEdges(vertices: Float32Array, indices: Uint32Array, extra: Uint32Array): Uint32Array {
  const open = new Map<string, { n: [number, number, number] | null; a: number; b: number }>();
  const out: number[] = [];
  const at = (i: number, k: number) => vertices[i * VERTEX_STRIDE + k];
  const key = (i: number) => `${Math.round(at(i, 0) * 50)},${Math.round(at(i, 1) * 50)},${Math.round(at(i, 2) * 50)}`;
  for (let i = 0; i < indices.length; i += 3) {
    const t = [indices[i], indices[i + 1], indices[i + 2]];
    const u = [0, 1, 2].map((k) => at(t[1], k) - at(t[0], k));
    const w = [0, 1, 2].map((k) => at(t[2], k) - at(t[0], k));
    const c = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const l = Math.hypot(c[0], c[1], c[2]);
    if (l < 1e-6) continue;
    const n: [number, number, number] = [c[0] / l, c[1] / l, c[2] / l];
    const keys = t.map(key);
    for (let j = 0; j < 3; j++) {
      const q = (j + 1) % 3;
      const id = keys[j] < keys[q] ? `${keys[j]}|${keys[q]}` : `${keys[q]}|${keys[j]}`;
      const seen = open.get(id);
      if (!seen) {
        open.set(id, { n, a: t[j], b: t[q] });
      } else {
        if (seen.n && Math.abs(seen.n[0] * n[0] + seen.n[1] * n[1] + seen.n[2] * n[2]) < SAME_SURFACE) out.push(t[j], t[q]);
        seen.n = null;
      }
    }
  }
  for (const e of open.values()) if (e.n) out.push(e.a, e.b);
  for (const i of extra) out.push(i);
  return new Uint32Array(out);
}
