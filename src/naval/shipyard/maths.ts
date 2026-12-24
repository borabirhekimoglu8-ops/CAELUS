export type Vec3 = [number, number, number];

export const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (t: number): number => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};
export const median = (values: readonly number[]): number => {
  const l = [...values].sort((a, b) => a - b);
  return l.length ? l[l.length >> 1] : 0;
};
export const normalised = (v: readonly number[]): Vec3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
export const cross = (a: readonly number[], b: readonly number[]): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** Least-squares parabola through [y, x] points, or a constant when there are too few. */
export function parabola(points: readonly (readonly [number, number])[], otherwise: number): (y: number) => number {
  if (points.length < 4) return () => otherwise;
  const s = [0, 0, 0, 0, 0];
  const q = [0, 0, 0];
  for (const [y, x] of points) {
    let p = 1;
    for (let i = 0; i < 5; i++) {
      s[i] += p;
      if (i < 3) q[i] += p * x;
      p *= y;
    }
  }
  const m = [
    [s[0], s[1], s[2], q[0]],
    [s[1], s[2], s[3], q[1]],
    [s[2], s[3], s[4], q[2]],
  ];
  for (let i = 0; i < 3; i++) {
    let k = i;
    for (let j = i; j < 3; j++) if (Math.abs(m[j][i]) > Math.abs(m[k][i])) k = j;
    [m[i], m[k]] = [m[k], m[i]];
    for (let j = 0; j < 3; j++) {
      if (j === i) continue;
      const r = m[j][i] / m[i][i];
      for (let c = i; c < 4; c++) m[j][c] -= r * m[i][c];
    }
  }
  const [a, b, c] = m.map((r, i) => r[3] / r[i]);
  return (y) => a + b * y + c * y * y;
}
