/**
 * Kâhin's face, drawn as an engraver would: one line per level of the head, thicker where the light
 * falls. The lines run on flat to both edges, so the face rises out of a calm sea of lines.
 *
 * `face.json` is Google MediaPipe's canonical face (Apache-2.0): a generic face, nobody's portrait, in
 * hundredths of a centimetre. Everything that moves is worked out here: breath, glance, lids, brows, lips.
 */
import mesh from './face.json';

export interface Pose {
  /** Turn and nod, in radians. */
  yaw: number;
  pitch: number;
  roll: number;
  /** 0 open, 1 closed. */
  lids: number;
  /** 0 closed, 1 wide open. */
  jaw: number;
  /** -1 spread ("e"), 1 rounded ("o"). */
  round: number;
  /** -1 drawn together, 1 raised. */
  brow: number;
  smile: number;
  /** Where the eyes look, -1 to 1. */
  lookX: number;
  lookY: number;
}

export const REST: Pose = { yaw: 0, pitch: 0, roll: 0, lids: 0, jaw: 0, round: 0, brow: 0, smile: 0, lookX: 0, lookY: 0 };

type V3 = [number, number, number];

const backwards = (points: number[]) => points.map((_, i) => points[points.length - 1 - i]);

const RIGHT_UPPER = [246, 161, 160, 159, 158, 157, 173];
const RIGHT_LOWER = [7, 163, 144, 145, 153, 154, 155];
const RIGHT_FOLD = [247, 30, 29, 27, 28, 56, 190];
const RIGHT_RING = [33, ...RIGHT_LOWER, 133, ...backwards(RIGHT_UPPER)];
const LEFT_UPPER = [466, 388, 387, 386, 385, 384, 398];
const LEFT_LOWER = [249, 390, 373, 374, 380, 381, 382];
const LEFT_FOLD = [467, 260, 259, 257, 258, 286, 414];
const LEFT_RING = [263, ...LEFT_LOWER, 362, ...backwards(LEFT_UPPER)];
const LIP_UPPER = [191, 80, 81, 82, 13, 312, 311, 310, 415];
const LIP_LOWER = [95, 88, 178, 87, 14, 317, 402, 318, 324];
const LIPS = [78, ...LIP_LOWER, 308, ...backwards(LIP_UPPER)];
const BROW_ROWS = [
  [[70, 63, 105, 66, 107], [46, 53, 52, 65, 55]],
  [[300, 293, 334, 296, 336], [276, 283, 282, 295, 285]],
];
const BROWS = [70, 63, 105, 66, 107, 46, 53, 52, 65, 55, 300, 293, 334, 296, 336, 276, 283, 282, 295, 285];
const MOUTH_Y = -4.27;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const base: V3[] = [];
for (let i = 0; i < mesh.p.length; i += 3) base.push([mesh.p[i] / 100, mesh.p[i + 1] / 100, mesh.p[i + 2] / 100]);

/** The triangles, without the ones that fill the eyes and the mouth. */
const holes = [RIGHT_RING, LEFT_RING, LIPS].map((ring) => new Set(ring));
const coarse: V3[] = [];
for (let i = 0; i < mesh.t.length; i += 3) {
  const t: V3 = [mesh.t[i], mesh.t[i + 1], mesh.t[i + 2]];
  if (!holes.some((h) => t.every((v) => h.has(v)))) coarse.push(t);
}

/** One round of Loop subdivision, kept as weights, so that each frame only adds up. */
function subdivide(count: number, triangles: V3[]) {
  const edges = new Map<string, { ends: [number, number]; far: number[]; at: number }>();
  const key = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
  let next = count;
  for (const t of triangles)
    for (let i = 0; i < 3; i += 1) {
      const [a, b, c] = [t[i], t[(i + 1) % 3], t[(i + 2) % 3]];
      const e = edges.get(key(a, b));
      if (e) e.far.push(c);
      else {
        edges.set(key(a, b), { ends: [a, b], far: [c], at: next });
        next += 1;
      }
    }
  const near: Array<Set<number>> = Array.from({ length: count }, () => new Set());
  const rim: number[][] = Array.from({ length: count }, () => []);
  for (const { ends: [a, b], far } of edges.values()) {
    near[a].add(b);
    near[b].add(a);
    if (far.length === 1) {
      rim[a].push(b);
      rim[b].push(a);
    }
  }
  const weights: Array<Array<[number, number]>> = near.map((ring, v) => {
    if (rim[v].length === 2) return [[v, 0.75], [rim[v][0], 0.125], [rim[v][1], 0.125]];
    if (ring.size === 0 || rim[v].length > 0) return [[v, 1]];
    const n = ring.size;
    const w = n === 3 ? 3 / 16 : 3 / (8 * n);
    return [[v, 1 - n * w], ...[...ring].map((u): [number, number] => [u, w])];
  });
  for (const { ends: [a, b], far } of edges.values())
    weights.push(far.length === 2 ? [[a, 0.375], [b, 0.375], [far[0], 0.125], [far[1], 0.125]] : [[a, 0.5], [b, 0.5]]);
  const fine: V3[] = [];
  for (const [a, b, c] of triangles) {
    const ab = edges.get(key(a, b))!.at;
    const bc = edges.get(key(b, c))!.at;
    const ca = edges.get(key(c, a))!.at;
    fine.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]);
  }
  return { weights, fine };
}
const { weights, fine } = subdivide(base.length, coarse);

/** 0 at the outer rim of the mask and 1 inside, so that the face has no cut edge. */
const inside = weights.map((ws) => {
  let x = 0;
  let y = 0;
  for (const [i, w] of ws) {
    x += base[i][0] * w;
    y += base[i][1] * w;
  }
  const r = Math.hypot(x / 7.75, (y + 0.45) / (y > -0.45 ? 8.9 : 9.1));
  return 1 - smooth(0.8, 1, r);
});

function pose(p: Pose): V3[] {
  const out = base.map(([x, y, z]): V3 => {
    const low = smooth(MOUTH_Y + 0.12, MOUTH_Y - 0.32, y) * smooth(8.2, 4.5, Math.abs(x));
    const mouth = Math.exp(-((x / 3.4) ** 2) - ((y - MOUTH_Y) / 1.9) ** 2);
    const corner = Math.exp(-(((Math.abs(x) - 2.5) / 1.3) ** 2) - ((y - MOUTH_Y) / 1.3) ** 2);
    const cheek = Math.exp(-(((Math.abs(x) - 4) / 2) ** 2) - ((y + 0.6) / 2) ** 2);
    return [
      x * (1 - 0.2 * p.round * mouth) + Math.sign(x) * 0.28 * p.smile * corner,
      y - 1.25 * p.jaw * low + 0.42 * p.smile * corner + 0.18 * p.smile * cheek,
      z - 0.45 * p.jaw * low + 0.5 * Math.max(0, p.round) * mouth + 0.12 * p.smile * cheek,
    ];
  });
  // The model's lips stand a little apart; at rest they meet.
  LIP_UPPER.forEach((u, i) => {
    const l = LIP_LOWER[i];
    const gap = (base[u][1] - base[l][1]) / 2 - 0.02;
    out[u][1] -= gap;
    out[l][1] += gap;
  });
  for (const [upper, lower, fold] of [[RIGHT_UPPER, RIGHT_LOWER, RIGHT_FOLD], [LEFT_UPPER, LEFT_LOWER, LEFT_FOLD]])
    upper.forEach((u, i) => {
      const drop = Math.min(1, Math.max(-0.6, p.lids * 1.28 - 0.28 + 0.12 * p.smile - 0.15 * p.brow));
      const by = (out[lower[i]][1] - out[u][1]) * drop;
      out[u][1] += by;
      out[u][2] += 0.12 * Math.max(0, drop);
      out[fold[i]][1] += by * 0.45;
    });
  for (const i of BROWS) {
    const inner = Math.exp(-((Math.abs(base[i][0]) / 2.6) ** 2));
    out[i][1] += p.brow > 0 ? 0.5 * p.brow : p.brow * (0.12 + 0.4 * inner);
    if (p.brow < 0) out[i][0] += Math.sign(base[i][0]) * 0.35 * p.brow * inner;
  }
  return out;
}

/** Colours as `rgb()` or `#rrggbb`. */
export interface Ink {
  line: string;
  /** Whether the ink is lighter than the paper: it then draws the light, and otherwise the shade. */
  light: boolean;
  iris: string;
  paper: string;
}

const LEVELS = 18;

function channels(colour: string): number[] {
  if (colour.startsWith('#')) return [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16));
  return (colour.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
}

/** The ink thinned with the paper's colour. Strokes stay opaque, since see-through ones show their joints. */
function thin(ink: Ink, t: number): string {
  const [a, b] = [channels(ink.line), channels(ink.paper)];
  return `rgb(${[0, 1, 2].map((i) => Math.round(b[i] + (a[i] - b[i]) * t)).join(' ')})`;
}

/** Draws one frame on a canvas of `width` by `height` CSS pixels. */
export function drawFace(ctx: CanvasRenderingContext2D, width: number, height: number, p: Pose, ink: Ink): void {
  ctx.clearRect(0, 0, width, height);
  const scale = height / 20.5;
  const cx = width / 2;
  const cy = height * 0.485;
  const [sy, cyaw, sp, cp, sr, cr] = [Math.sin(p.yaw), Math.cos(p.yaw), Math.sin(p.pitch), Math.cos(p.pitch), Math.sin(p.roll), Math.cos(p.roll)];
  const turn = ([x, y, z]: V3): V3 => {
    const x1 = x * cyaw + z * sy;
    const z1 = z * cyaw - x * sy;
    const y1 = y * cp - z1 * sp;
    const z2 = z1 * cp + y * sp;
    return [x1 * cr - y1 * sr, y1 * cr + x1 * sr, z2];
  };
  const screen = ([x, y, z]: V3): [number, number] => {
    const near = 60 / (60 - z);
    return [cx + x * near * scale, cy - (y + 0.4) * near * scale];
  };

  const posed = pose(p);
  const flat = weights.map((ws): V3 => {
    let x = 0;
    let y = 0;
    let z = 0;
    for (const [i, w] of ws) {
      x += posed[i][0] * w;
      y += posed[i][1] * w;
      z += posed[i][2] * w;
    }
    return [x, y, z];
  });
  const at = flat.map(turn);
  const normal: V3[] = at.map(() => [0, 0, 0]);
  for (const [a, b, c] of fine) {
    const [A, B, C] = [at[a], at[b], at[c]];
    const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
    const v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const i of [a, b, c]) for (let k = 0; k < 3; k += 1) normal[i][k] += n[k];
  }
  // A key light from the upper left, a weak fill from the right.
  const lit = normal.map(([x, y, z]) => {
    const n = Math.hypot(x, y, z) || 1;
    const key = Math.max(0, (-0.52 * x + 0.5 * y + 0.69 * z) / n);
    const fill = Math.max(0, (0.8 * x - 0.05 * y + 0.6 * z) / n);
    return Math.min(1, 0.95 * key ** 1.7 + 0.16 * fill);
  });
  const points = at.map(screen);

  // Lines of equal height on the head; the slant makes them bend with the form.
  const step = 0.262;
  const level = flat.map(([, y, z]) => (y - 0.2 * z) / step);
  const strokes: Path2D[] = Array.from({ length: LEVELS }, () => new Path2D());
  const ends = new Map<number, { l: [number, number]; r: [number, number] }>();
  for (const [a, b, c] of fine) {
    if ((points[b][0] - points[a][0]) * (points[c][1] - points[a][1]) - (points[b][1] - points[a][1]) * (points[c][0] - points[a][0]) >= 0) continue;
    const lo = Math.ceil(Math.min(level[a], level[b], level[c]));
    const hi = Math.floor(Math.max(level[a], level[b], level[c]));
    for (let n = lo; n <= hi; n += 1) {
      const cut: Array<[number, number, number, number]> = [];
      for (const [i, j] of [[a, b], [b, c], [c, a]]) {
        if (level[i] <= n === level[j] <= n) continue;
        const t = (n - level[i]) / (level[j] - level[i]);
        const mix = (u: number, v: number) => u + (v - u) * t;
        cut.push([mix(points[i][0], points[j][0]), mix(points[i][1], points[j][1]), mix(lit[i], lit[j]), mix(inside[i], inside[j])]);
      }
      if (cut.length !== 2) continue;
      const [q, r] = cut;
      const shade = (q[2] + r[2]) / 2;
      const tone = (ink.light ? shade : 0.92 - shade) * ((q[3] + r[3]) / 2);
      const s = Math.min(LEVELS - 1, Math.round(tone * (LEVELS - 1)));
      if (s > 0) {
        strokes[s].moveTo(q[0], q[1]);
        strokes[s].lineTo(r[0], r[1]);
      }
      for (const e of cut) {
        const row = ends.get(n) ?? { l: [Infinity, 0], r: [-Infinity, 0] };
        if (e[0] < row.l[0]) row.l = [e[0], e[1]];
        if (e[0] > row.r[0]) row.r = [e[0], e[1]];
        ends.set(n, row);
      }
    }
  }

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = ink.line;
  const pitch = step * scale;

  // The calm lines. Beside the face they lead into its own lines.
  ctx.globalAlpha = 0.24;
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  const rowOf = (y: number) => (cy - y) / scale / step - 0.4 / step;
  for (let n = Math.floor(rowOf(height)); n <= Math.ceil(rowOf(0)); n += 1) {
    const y = cy - (n * step + 0.4) * scale;
    const row = ends.get(n);
    if (!row || Math.min(cx - row.l[0], row.r[0] - cx) < 4.6 * scale) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      continue;
    }
    const reach = 1.6 * scale;
    for (const [edge, [ex, ey], out] of [[0, row.l, -1], [width, row.r, 1]] as Array<[number, [number, number], number]>) {
      ctx.moveTo(edge, y);
      ctx.lineTo(ex + out * reach, y);
      ctx.quadraticCurveTo(ex + out * reach * 0.35, y, ex, ey);
    }
  }
  ctx.stroke();

  ctx.globalAlpha = 1;
  strokes.forEach((path, s) => {
    if (s === 0) return;
    const t = s / (LEVELS - 1);
    ctx.strokeStyle = thin(ink, 0.3 + 0.7 * t);
    ctx.lineWidth = pitch * (0.1 + 0.64 * t);
    ctx.stroke(path);
  });
  ctx.globalAlpha = 1;

  const outline = (ring: number[]) => {
    const path = new Path2D();
    const pts = ring.map((i) => screen(turn(posed[i])));
    pts.forEach(([x, y], i) => {
      const [nx, ny] = pts[(i + 1) % pts.length];
      if (i === 0) path.moveTo((x + nx) / 2, (y + ny) / 2);
      else path.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
    });
    const [x, y] = pts[0];
    path.quadraticCurveTo(x, y, (pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2);
    path.closePath();
    return path;
  };

  for (const [ring, side, upper] of [[RIGHT_RING, -1, [33, ...RIGHT_UPPER, 133]], [LEFT_RING, 1, [263, ...LEFT_UPPER, 362]]] as Array<[number[], number, number[]]>) {
    const eye = outline(ring);
    const r = 0.6 * scale;
    const [ex, ey] = screen(turn([side * 3.18 + p.lookX * 0.42, 2.72 + p.lookY * 0.24, 3.9]));
    ctx.save();
    ctx.clip(eye);
    ctx.fillStyle = ink.paper;
    ctx.fill(eye);
    // The white, in fine lines, darker under the lid.
    ctx.globalAlpha = ink.light ? 0.7 : 0.22;
    ctx.lineWidth = pitch * 0.34;
    ctx.beginPath();
    for (let y = -4; y <= 4; y += 1) {
      ctx.moveTo(ex - 3 * scale, ey + y * pitch * 0.5);
      ctx.lineTo(ex + 3 * scale, ey + y * pitch * 0.5);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = ink.paper;
    ctx.beginPath();
    ctx.arc(ex, ey, r * 1.08, 0, 7);
    ctx.fill();
    ctx.strokeStyle = ink.iris;
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = Math.max(0.4, r * 0.075);
    ctx.beginPath();
    for (let i = 0; i < 34; i += 1) {
      const a = (i / 34) * Math.PI * 2;
      ctx.moveTo(ex + Math.cos(a) * r * 0.44, ey + Math.sin(a) * r * 0.44);
      ctx.lineTo(ex + Math.cos(a) * r * 0.94, ey + Math.sin(a) * r * 0.94);
    }
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ex, ey, r, 0, 7);
    ctx.stroke();
    ctx.globalAlpha = 1;
    if (!ink.light) {
      ctx.fillStyle = ink.line;
      ctx.beginPath();
      ctx.arc(ex, ey, r * 0.42, 0, 7);
      ctx.fill();
    }
    ctx.fillStyle = ink.light ? ink.line : ink.paper;
    ctx.beginPath();
    ctx.arc(ex - r * 0.3, ey - r * 0.34, r * 0.19, 0, 7);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = ink.line;
    // The upper lid's edge.
    const lid = upper.map((i) => screen(turn(posed[i])));
    ctx.lineWidth = pitch * 0.42;
    ctx.beginPath();
    lid.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
  }

  // Brows, hair by hair.
  ctx.lineWidth = Math.max(0.6, pitch * 0.3);
  ctx.strokeStyle = thin(ink, ink.light ? 0.62 : 0.85);
  ctx.beginPath();
  for (const [top, bottom] of BROW_ROWS) {
    const along = (row: number[], t: number): V3 => {
      const f = Math.min(3.999, Math.max(0, t * 4));
      const i = Math.floor(f);
      const [a, b] = [posed[row[i]], posed[row[i + 1]]];
      return [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * (f - i)) as V3;
    };
    for (let i = 0; i <= 26; i += 1) {
      const t = i / 26;
      const thick = 0.35 + 0.65 * t;
      const [low, high] = [along(bottom, t), along(top, Math.max(0, t - 0.16))];
      const mid = 0.5 + 0.12 * Math.sin(i * 2.4);
      const from = screen(turn([0, 1, 2].map((k) => low[k] + (high[k] - low[k]) * (mid - 0.42 * thick)) as V3));
      const to = screen(turn([0, 1, 2].map((k) => low[k] + (high[k] - low[k]) * (mid + 0.42 * thick)) as V3));
      ctx.moveTo(from[0], from[1]);
      ctx.lineTo(to[0], to[1]);
    }
  }
  ctx.stroke();

  const lips = outline(LIPS);
  ctx.fillStyle = ink.light ? ink.paper : ink.line;
  ctx.fill(lips);
}
