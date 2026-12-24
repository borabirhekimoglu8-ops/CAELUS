/** Where the sky's light comes from around the ship, and the straight-on views its shadow maps are drawn from. */
import type { Vec3 } from '../sky';

const RAD = Math.PI / 180;

/** Rings of the sky: height in degrees, how many, how far turned. */
const RINGS = {
  12: [[14, 5, 0], [40, 4, 0.4], [72, 3, 0.2]],
  6: [[18, 3, 0], [52, 3, 0.5]],
} as const;
export type RayCount = keyof typeof RINGS;

export function skyRays(count: RayCount): Vec3[] {
  return RINGS[count].flatMap(([height, n, turned]) =>
    Array.from({ length: n }, (_, i): Vec3 => {
      const a = ((i + turned) / n) * 2 * Math.PI;
      const c = Math.cos(height * RAD);
      return [Math.cos(a) * c, Math.sin(height * RAD), Math.sin(a) * c];
    })
  );
}

const cross = (p: Vec3, q: Vec3): Vec3 => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** An orthographic view of the whole ship along `d`, in the ship's own axes. */
export function straightView(d: Vec3, lengthM: number, beamM: number, heightM: number): number[] {
  const u = unit(cross(Math.abs(d[1]) > 0.98 ? [1, 0, 0] : [0, 1, 0], d));
  const w = cross(d, u);
  const axes = [u, w, d];
  const range = axes.map(() => [1e9, -1e9]);
  for (const x of [-lengthM / 2 - 1, lengthM / 2 + 1])
    for (const y of [-1, heightM + 1])
      for (const z of [-beamM / 2 - 2, beamM / 2 + 2])
        axes.forEach((e, i) => {
          const t = e[0] * x + e[1] * y + e[2] * z;
          range[i][0] = Math.min(range[i][0], t);
          range[i][1] = Math.max(range[i][1], t);
        });
  const s = range.map(([a, b]) => 2 / (b - a));
  const t = range.map(([a, b]) => -(b + a) / (b - a));
  return [
    u[0] * s[0], w[0] * s[1], -d[0] * s[2], 0,
    u[1] * s[0], w[1] * s[1], -d[1] * s[2], 0,
    u[2] * s[0], w[2] * s[1], -d[2] * s[2], 0,
    t[0], t[1], -t[2], 1,
  ];
}
