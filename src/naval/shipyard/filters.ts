/** Small image filters on one-channel float images. */

/** Mean over a (2r+1) square, counting only pixels inside the image. */
export function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const rows = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    let sum = 0;
    let n = 0;
    for (let x = -r; x < w; x++) {
      if (x + r < w) {
        sum += src[y * w + x + r];
        n++;
      }
      if (x - r - 1 >= 0) {
        sum -= src[y * w + x - r - 1];
        n--;
      }
      if (x >= 0) rows[y * w + x] = sum / n;
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    let n = 0;
    for (let y = -r; y < h; y++) {
      if (y + r < h) {
        sum += rows[(y + r) * w + x];
        n++;
      }
      if (y - r - 1 >= 0) {
        sum -= rows[(y - r - 1) * w + x];
        n--;
      }
      if (y >= 0) out[y * w + x] = sum / n;
    }
  }
  return out;
}

/** Edge-keeping smoothing that seats a mask on the photo's own edges (He et al. 2010, grey guide). */
export function guidedFilter(guide: Float32Array, src: Float32Array, w: number, h: number, r: number, eps: number): Float32Array {
  const n = w * h;
  const meanG = boxBlur(guide, w, h, r);
  const meanS = boxBlur(src, w, h, r);
  const gs = new Float32Array(n);
  const gg = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    gs[i] = guide[i] * src[i];
    gg[i] = guide[i] * guide[i];
  }
  const corr = boxBlur(gs, w, h, r);
  const vari = boxBlur(gg, w, h, r);
  const a = new Float32Array(n);
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    a[i] = (corr[i] - meanG[i] * meanS[i]) / (vari[i] - meanG[i] * meanG[i] + eps);
    b[i] = meanS[i] - a[i] * meanG[i];
  }
  const meanA = boxBlur(a, w, h, r);
  const meanB = boxBlur(b, w, h, r);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = meanA[i] * guide[i] + meanB[i];
  return out;
}

/** Smallest neighbour within r. Keeps the ship's texture from spilling over its edge. */
export function erode(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const rows = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let m = 1e9;
      for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) m = Math.min(m, src[y * w + k]);
      rows[y * w + x] = m;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let m = 1e9;
      for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) m = Math.min(m, rows[k * w + x]);
      out[y * w + x] = m;
    }
  }
  return out;
}

export type Rgb = [number, number, number];

export const squaredDistance = (p: ArrayLike<number>, q: ArrayLike<number>): number =>
  (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;

/** Index of the nearest centre and how far it is. */
function nearest(p: ArrayLike<number>, centres: readonly Rgb[]): [index: number, distance: number] {
  let best = 0;
  let min = 1e9;
  for (let i = 0; i < centres.length; i++) {
    const d = squaredDistance(p, centres[i]);
    if (d < min) {
      min = d;
      best = i;
    }
  }
  return [best, min];
}

export const nearestDistance = (p: ArrayLike<number>, centres: readonly Rgb[]): number => nearest(p, centres)[1];

/** k-means with evenly spread seeds, so the same input always gives the same colours. */
export function dominantColours(points: readonly Rgb[], k: number): Rgb[] {
  const centres: Rgb[] = [];
  for (let i = 0; i < k; i++) centres.push([...points[Math.floor(((i + 0.5) * points.length) / k)]]);
  for (let round = 0; round < 12; round++) {
    const sums = centres.map(() => [0, 0, 0, 0]);
    for (const p of points) {
      const s = sums[nearest(p, centres)[0]];
      s[0] += p[0];
      s[1] += p[1];
      s[2] += p[2];
      s[3]++;
    }
    sums.forEach((s, i) => {
      if (s[3]) centres[i] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]];
    });
  }
  return centres;
}

/** Points grouped by nearest colour: spread and count of each group. */
export function colourGroups(points: readonly Rgb[], centres: readonly Rgb[]): { readonly spread: number[]; readonly count: number[] } {
  const spread = centres.map(() => 0);
  const count = centres.map(() => 0);
  for (const p of points) {
    const [i, d] = nearest(p, centres);
    spread[i] += d;
    count[i]++;
  }
  return { spread, count };
}
