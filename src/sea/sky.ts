// Where the sun and the moon stand, and the colour of the air under them (the CPU twin of the shaders' atmosphere).

export type Vec3 = [number, number, number];

const RAD = Math.PI / 180;
export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export interface Sky {
  /** Towards the sun: x east, y up, z north. */
  sun: Vec3;
  moon: Vec3;
  /** Lit share of the moon, 0 to 1. */
  moonLit: number;
}

/** Low precision formulas, off by less than 0.3 degrees. */
export function skyAt(ms: number, lat: number, lon: number): Sky {
  const d = ms / 864e5 - 10957.5;
  const sidereal = RAD * ((280.46062 + 360.98564737 * d + lon) % 360);
  const e = RAD * (23.439 - 4e-7 * d);
  const anomaly = RAD * (357.529 + 0.98560028 * d);
  const sunLon = RAD * (280.459 + 0.98564736 * d) + RAD * (1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly));
  const ecliptic = (l: number, b: number): Vec3 => [
    Math.cos(b) * Math.cos(l),
    Math.cos(b) * Math.sin(l) * Math.cos(e) - Math.sin(b) * Math.sin(e),
    Math.cos(b) * Math.sin(l) * Math.sin(e) + Math.sin(b) * Math.cos(e),
  ];
  const L = RAD * (218.316 + 13.176396 * d);
  const Mm = RAD * (134.963 + 13.064993 * d);
  const F = RAD * (93.272 + 13.22935 * d);
  const D = RAD * (297.85 + 12.190749 * d);
  const moonLon =
    L +
    RAD *
      (6.289 * Math.sin(Mm) + 1.274 * Math.sin(2 * D - Mm) + 0.658 * Math.sin(2 * D) + 0.214 * Math.sin(2 * Mm) -
        0.186 * Math.sin(anomaly) - 0.114 * Math.sin(2 * F));
  const moonLat =
    RAD * (5.128 * Math.sin(F) + 0.281 * Math.sin(Mm + F) + 0.278 * Math.sin(Mm - F) + 0.173 * Math.sin(2 * D - F));
  const f = lat * RAD;
  const [sL, cL, sf, cf] = [Math.sin(sidereal), Math.cos(sidereal), Math.sin(f), Math.cos(f)];
  const local = [-sL, cL, 0, cf * cL, cf * sL, sf, -sf * cL, -sf * sL, cf];
  const here = (v: Vec3) => [0, 1, 2].map((i) => local[i * 3] * v[0] + local[i * 3 + 1] * v[1] + local[i * 3 + 2] * v[2]) as Vec3;
  const moon = here(ecliptic(moonLon, moonLat));
  moon[1] -= 0.0166; // parallax: the moon is near enough to stand lower than seen from the centre of the earth
  const n = Math.hypot(...moon);
  return {
    sun: here(ecliptic(sunLon, 0)),
    moon: [moon[0] / n, moon[1] / n, moon[2] / n],
    moonLit: (1 - Math.cos(moonLon - sunLon)) / 2,
  };
}

const EARTH = 6371e3;
const AIR_TOP = 6451e3;
const RAYLEIGH: Vec3 = [5.8e-6, 13.5e-6, 33.1e-6];
const MIE = 5e-6;
const OZONE: Vec3 = [0.65e-6 * 1.3, 1.88e-6 * 1.3, 0.085e-6 * 1.3];

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const along = (o: Vec3, d: Vec3, t: number): Vec3 => [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
};
const reach = (o: Vec3, d: Vec3, r: number) => {
  const b = dot(o, d);
  const q = b * b - dot(o, o) + r * r;
  return q < 0 ? -1 : -b + Math.sqrt(q);
};
const hitsGround = (o: Vec3, d: Vec3) => {
  const b = dot(o, d);
  return b < 0 && b * b - dot(o, o) + EARTH * EARTH > 0;
};
const density = (h: number): Vec3 => [Math.exp(-h / 8000), Math.exp(-h / 1200), Math.max(0, 1 - Math.abs(h - 25e3) / 15e3)];

/** The share of each colour that gets through the air from `o` towards `d`. */
function through(o: Vec3, d: Vec3): Vec3 {
  const step = reach(o, d, AIR_TOP) / 8;
  const sum: Vec3 = [0, 0, 0];
  for (let i = 0; i < 8; i += 1) density(Math.hypot(...along(o, d, step * (i + 0.5))) - EARTH).forEach((x, k) => (sum[k] += x * step));
  return RAYLEIGH.map((r, k) => Math.exp(-(r * sum[0] + MIE * 1.1 * sum[1] + OZONE[k] * sum[2]))) as Vec3;
}

/** The colour of direct sunlight at sea level. */
export function sunLight(s: Vec3): Vec3 {
  if (s[1] < -0.02) return [0, 0, 0];
  const t = through([0, EARTH + 30, 0], unit([s[0], Math.max(s[1], 0.002), s[2]]));
  return t.map((x) => x * 20 * smooth(-0.012, 0.012, s[1])) as Vec3;
}

/** The light that comes from the sky in direction `dir`. */
export function skyLight(dir: Vec3, s: Vec3): Vec3 {
  const d = unit([dir[0], Math.max(dir[1], 0.0005), dir[2]]);
  const o: Vec3 = [0, EARTH + 60, 0];
  const far = reach(o, d, AIR_TOP);
  const m = dot(d, s);
  const g = 0.78;
  const pr = 0.0597 * (1 + m * m);
  const pm = (0.1194 * ((1 - g * g) * (1 + m * m))) / ((2 + g * g) * Math.pow(1 + g * g - 2 * g * m, 1.5));
  const depth: Vec3 = [0, 0, 0];
  const c: Vec3 = [0, 0, 0];
  let from = 0;
  for (let i = 0; i < 22; i += 1) {
    const to = Math.pow((i + 1) / 22, 2.2) * far;
    const step = to - from;
    const p = along(o, d, (from + to) / 2);
    from = to;
    const q = density(Math.hypot(...p) - EARTH).map((x) => x * step);
    q.forEach((x, k) => (depth[k] += x));
    if (hitsGround(p, s)) continue;
    const l = through(p, s);
    const high = smooth(0.1, 0.42, s[1]);
    for (let k = 0; k < 3; k += 1) {
      const e = Math.exp(-(RAYLEIGH[k] * depth[0] + MIE * 1.1 * depth[1] + OZONE[k] * depth[2]));
      c[k] +=
        20 *
        (e * l[k] * (q[0] * RAYLEIGH[k] * pr + q[1] * MIE * pm) +
          mix(e, Math.pow(e, 0.3), high) * mix(l[k], 1, high * 0.6) * (q[0] * RAYLEIGH[k] + q[1] * MIE) * 0.045);
    }
  }
  const luma = 0.3 * c[0] + 0.55 * c[1] + 0.15 * c[2];
  const w = smooth(0.05, 0.22, s[1]) * 0.85 * (1 - smooth(0.85, 1.7, c[2] / Math.max(c[0], 1e-9))) * (1 - 0.6 * smooth(0.75, 1, m));
  const tint: Vec3 = [0.78, 1, 1.5];
  return c.map((x, k) => mix(x, luma * tint[k], w)) as Vec3;
}

/** True when the sky is bright enough that words standing in it must be dark. */
export const isDay = (sun: Vec3) => sun[1] > 0.035;

/** How bright the picture is developed, from the height of the sun. */
export function exposure(sunY: number): number {
  const points = [[-0.42, 78], [-0.26, 56], [-0.18, 24], [-0.105, 8.5], [-0.05, 3.4], [0, 1.75], [0.08, 1.12], [0.25, 0.78], [1, 0.62]];
  let i = 1;
  while (i < points.length - 1 && sunY > points[i][0]) i += 1;
  const k = clamp((sunY - points[i - 1][0]) / (points[i][0] - points[i - 1][0]), 0, 1);
  return Math.exp(mix(Math.log(points[i - 1][1]), Math.log(points[i][1]), k));
}
