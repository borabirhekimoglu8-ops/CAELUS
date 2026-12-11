/**
 * Vessel mask refined with the depth map. In any image row, the ship stands nearer than the water,
 * shore and sky seen behind it in that same row. So:
 *  - mask pixels at background depth (reflections, wake, shore that U²-Net-p took for ship) are dropped;
 *  - pixels clearly nearer than their row's background and touching the ship (a dark hull U²-Net-p lost
 *    against dark water) are added, but only where the depth map shows an upright surface: going down
 *    a column the water plane comes steadily nearer, while a ship's side keeps nearly the same depth.
 */
export function refineMaskWithDepth(mask: Float32Array, depth: Float32Array, width: number, height: number): Float32Array {
  const N = width * height;
  if (mask.length !== N || depth.length !== N) return mask;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < N; i++) { const v = depth[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
  const span = hi - lo;
  if (!(span > 1e-6)) return mask;
  // the ship's horizontal span in the photo
  let sx0 = width, sx1 = -1;
  for (let i = 0; i < N; i++) if (mask[i] >= 0.5) { const x = i % width; if (x < sx0) sx0 = x; if (x > sx1) sx1 = x; }
  if (sx1 < 0) return mask;
  // background disparity per row: what is seen beside the ship in that row (or, when the ship fills the
  // row, the farther pixels outside the mask)
  const bg = new Float32Array(height).fill(Number.NaN);
  const row: number[] = [];
  const minBeside = Math.max(8, width * 0.05);
  for (let y = 0; y < height; y++) {
    row.length = 0;
    for (let x = 0; x < width; x++) if ((x < sx0 || x > sx1) && mask[y * width + x] < 0.2) row.push(depth[y * width + x]);
    if (row.length < minBeside) {
      row.length = 0;
      for (let x = 0; x < width; x++) if (mask[y * width + x] < 0.2) row.push(depth[y * width + x]);
    }
    if (row.length >= Math.max(8, width * 0.05)) {
      row.sort((a, b) => a - b);
      bg[y] = row[Math.floor(row.length * 0.35)];
    }
  }
  // rows without enough background: nearest row that has it
  for (let y = 0; y < height; y++) {
    if (!Number.isNaN(bg[y])) continue;
    for (let d = 1; d < height; d++) {
      if (y - d >= 0 && !Number.isNaN(bg[y - d])) { bg[y] = bg[y - d]; break; }
      if (y + d < height && !Number.isNaN(bg[y + d])) { bg[y] = bg[y + d]; break; }
    }
    if (Number.isNaN(bg[y])) bg[y] = lo;
  }
  const tau = 0.08 * span;
  const fg = (i: number) => depth[i] - bg[Math.floor(i / width)];
  // vertical depth gradient; the water's own is measured outside the mask in the lower half of the ship
  const k = Math.max(2, Math.round(height / 100));
  const gy = new Float32Array(N);
  for (let y = k; y < height - k; y++) for (let x = 0; x < width; x++) gy[y * width + x] = (depth[(y + k) * width + x] - depth[(y - k) * width + x]) / (2 * k);
  let my0 = height, my1 = -1;
  for (let i = 0; i < N; i++) if (mask[i] >= 0.5) { const y = Math.floor(i / width); if (y < my0) my0 = y; if (y > my1) my1 = y; }
  const waterG: number[] = [];
  for (let y = Math.max(k, Math.floor((my0 + my1) / 2)); y < height - k; y++) for (let x = 0; x < width; x += 2) if (mask[y * width + x] < 0.2) waterG.push(gy[y * width + x]);
  waterG.sort((a, b) => a - b);
  const waterSlope = waterG.length >= 50 ? waterG[Math.floor(waterG.length / 2)] : 0;
  const upright = (i: number) => !(waterSlope > 0) || gy[i] < 0.45 * waterSlope;
  const out = new Float32Array(N);
  // keep: U²-Net pixels not at background depth
  const keep = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (mask[i] >= 0.5 && fg(i) > -tau) { keep[i] = 1; out[i] = mask[i]; }
  // grow: nearer-than-background pixels connected to what was kept, within the ship's own span
  // (a neighbouring vessel or pier can be nearer too)
  let x0 = width, x1 = -1, y0 = height, y1 = -1;
  for (let i = 0; i < N; i++) if (keep[i]) { const x = i % width, y = (i - x) / width; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return mask;
  const gx0 = Math.max(0, x0 - Math.round(0.02 * width)), gx1 = Math.min(width - 1, x1 + Math.round(0.02 * width));
  const gy0 = Math.max(0, y0 - Math.round(0.02 * height)), gy1 = Math.min(height - 1, y1 + Math.round(0.3 * (y1 - y0)));
  const stack: number[] = [];
  for (let i = 0; i < N; i++) if (keep[i]) stack.push(i);
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % width;
    for (const j of [i - 1, i + 1, i - width, i + width]) {
      if (j < 0 || j >= N || keep[j]) continue;
      if ((j === i - 1 && x === 0) || (j === i + 1 && x === width - 1)) continue;
      const jx = j % width, jy = (j - jx) / width;
      if (jx < gx0 || jx > gx1 || jy < gy0 || jy > gy1) continue;
      if (fg(j) > tau && upright(j)) { keep[j] = 1; out[j] = 1; stack.push(j); }
    }
  }
  return out;
}

/**
 * The mask to build from: U²-Net-p's own, unless the depth map shows it missed a large part of the
 * ship (three tenths or more of its area standing nearer than the background and touching it, typically a
 * dark hull on dark water), or the caller already knows the hull outline was lost.
 */
export function depthCheckedMask(
  mask: Float32Array,
  depth: Float32Array,
  width: number,
  height: number,
  outlineLost = false
): { mask: Float32Array; refined: boolean; addedFraction: number } {
  const refined = refineMaskWithDepth(mask, depth, width, height);
  let base = 0, added = 0;
  for (let i = 0; i < mask.length; i++) {
    const a = mask[i] >= 0.5;
    if (a) base++;
    else if (refined[i] >= 0.5) added++;
  }
  const addedFraction = base ? added / base : 0;
  return addedFraction >= 0.3 || outlineLost ? { mask: refined, refined: true, addedFraction } : { mask, refined: false, addedFraction };
}
