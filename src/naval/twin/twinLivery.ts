/**
 * Livery: the ship's own photo, mapped onto the side it was taken from.
 *
 * The digital twin's geometry is measured from the photo; its paint was a colour per band. Names,
 * logos, stripes and window bands are lost that way. Here the photo itself (exposure-corrected the
 * same way as the measured paint) becomes a texture, projected side-on onto the hull and
 * superstructure faces that look towards the camera. Only faces whose corners all land on the ship in
 * the photo are textured; everything else keeps its measured colour. A side that was not photographed
 * gets no texture: its lettering would be a guess.
 */
import type { RawRgbaImage } from '../silhouetteExtractor';
import type { PreparedProfile } from '../inapp3d/profileReconstruction';

type Rgb = [number, number, number];

export interface LiveryPhoto {
  /** Exposure-corrected crop of the photo around the ship (RGBA), outside-ship pixels padded. */
  image: RawRgbaImage;
  /** Side of the model this photo shows: +1 = starboard (+Z), −1 = port (−Z). */
  zSign: 1 | -1;
  /** Texture coordinates (0…1) of a point on the side, in metres (x along the length, y above WL). */
  uv(x: number, y: number): [number, number];
  /** True when (x, y) lands on the ship in the photo, clear of its outline. */
  onShip(x: number, y: number): boolean;
}

const MAX_TEXTURE_WIDTH = 2048;

/**
 * Builds the livery source for one photo. `prof` is the prepared (deskewed, bow-right) photo; its
 * `bowSide` is the bow side in the original picture, which says which side of the ship it shows: bow
 * right is the starboard side, bow left the port side (seen from that side, the bow is on the left).
 */
export function liveryFromProfile(
  prof: PreparedProfile,
  L: number,
  paint: (c: Rgb) => Rgb,
  zSign?: 1 | -1
): LiveryPhoto | null {
  const { plane, bin, xMin, xMax, yTop, yWL, lengthPx, mppY } = prof;
  const W = plane.width;
  const pad = 4;
  const cx0 = Math.max(0, xMin - pad), cx1 = Math.min(W - 1, xMax + pad);
  const cy0 = Math.max(0, yTop - pad), cy1 = Math.min(plane.height - 1, yWL + pad);
  const srcW = cx1 - cx0 + 1, srcH = cy1 - cy0 + 1;
  if (srcW < 16 || srcH < 8) return null;
  const scale = Math.min(1, MAX_TEXTURE_WIDTH / srcW);
  const tw = Math.max(8, Math.round(srcW * scale)), th = Math.max(4, Math.round(srcH * scale));
  const rgba = new Uint8ClampedArray(tw * th * 4);
  const known = new Uint8Array(tw * th);
  for (let ty = 0; ty < th; ty++) {
    const sy = Math.min(cy1, cy0 + Math.floor(ty / scale));
    for (let tx = 0; tx < tw; tx++) {
      const sx = Math.min(cx1, cx0 + Math.floor(tx / scale));
      const k = sy * W + sx;
      if (!bin[k]) continue;
      const c = paint([plane.rgba[k * 4], plane.rgba[k * 4 + 1], plane.rgba[k * 4 + 2]]);
      const o = (ty * tw + tx) * 4;
      rgba[o] = c[0]; rgba[o + 1] = c[1]; rgba[o + 2] = c[2]; rgba[o + 3] = 255;
      known[ty * tw + tx] = 1;
    }
  }
  // Pad outside-ship pixels with their nearest ship colour, so filtering at a face edge never pulls
  // in sky or sea.
  for (let pass = 0; pass < 6; pass++) {
    const next = known.slice();
    for (let ty = 0; ty < th; ty++) {
      for (let tx = 0; tx < tw; tx++) {
        const i = ty * tw + tx;
        if (known[i]) continue;
        let r = 0, g = 0, b = 0, n = 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const x = tx + dx, y = ty + dy;
          if (x < 0 || y < 0 || x >= tw || y >= th || !known[y * tw + x]) continue;
          const o = (y * tw + x) * 4;
          r += rgba[o]; g += rgba[o + 1]; b += rgba[o + 2]; n++;
        }
        if (!n) continue;
        const o = i * 4;
        rgba[o] = r / n; rgba[o + 1] = g / n; rgba[o + 2] = b / n; rgba[o + 3] = 255;
        next[i] = 1;
      }
    }
    known.set(next);
  }
  for (let i = 0; i < tw * th; i++) if (!known[i]) rgba[i * 4 + 3] = 255;

  const PX = (x: number) => xMin + ((x + L / 2) / L) * lengthPx;
  const PY = (y: number) => yWL - 0.5 - y / mppY;
  const side: 1 | -1 = zSign ?? (prof.bowSide === 'right' ? 1 : -1);
  return {
    image: { width: tw, height: th, rgba },
    zSign: side,
    uv: (x, y) => [
      Math.min(1, Math.max(0, ((PX(x) - cx0 + 0.5) * scale) / tw)),
      Math.min(1, Math.max(0, ((PY(y) - cy0 + 0.5) * scale) / th)),
    ],
    onShip: (x, y) => {
      const px = Math.round(PX(x)), py = Math.round(PY(y));
      for (const [dx, dy] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]] as const) {
        const X = px + dx, Y = py + dy;
        if (X < 0 || Y < 0 || X >= W || Y >= plane.height || !bin[Y * W + X]) return false;
      }
      return true;
    },
  };
}

export interface SplitPart {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
}

/**
 * Splits a part's triangles: those facing the photographed side whose corners all land on the ship
 * go to a textured copy (white vertex colour, UVs from the photo); the rest stay as they are.
 */
/**
 * A face takes the photo only when it looks mostly out of the side the camera saw (normal z ≥ 0.6, about
 * 53° or less off the beam); flared bows and sterns seen edge-on would smear the photo into streaks.
 */
const MIN_SIDE_FACING = 0.6;

export function splitForLivery(
  part: SplitPart,
  liv: LiveryPhoto
): { rest: SplitPart; livery: SplitPart & { uvs: Float32Array } } {
  const { positions: P, normals: N, colors: C, indices: I } = part;
  const keep: number[] = [];
  const lp: number[] = [], ln: number[] = [], lc: number[] = [], lu: number[] = [], li: number[] = [];
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
    const bx = P[b * 3], by = P[b * 3 + 1], bz = P[b * 3 + 2];
    const cx = P[c * 3], cy = P[c * 3 + 1], cz = P[c * 3 + 2];
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    // the vertex normals give the outward direction (winding varies with side)
    const vn = N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2];
    if (Math.sign(vn) !== Math.sign(nz)) nz = -nz;
    const facing = nz * liv.zSign > MIN_SIDE_FACING && az * liv.zSign > 0 && bz * liv.zSign > 0 && cz * liv.zSign > 0;
    if (!facing || !liv.onShip(ax, ay) || !liv.onShip(bx, by) || !liv.onShip(cx, cy)) {
      keep.push(a, b, c);
      continue;
    }
    for (const v of [a, b, c]) {
      const x = P[v * 3], y = P[v * 3 + 1];
      lp.push(x, y, P[v * 3 + 2]);
      ln.push(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]);
      lc.push(1, 1, 1);
      const [u, w] = liv.uv(x, y);
      lu.push(u, w);
      li.push(li.length);
    }
  }
  return {
    rest: { positions: P, normals: N, colors: C, indices: new Uint32Array(keep) },
    livery: {
      positions: new Float32Array(lp),
      normals: new Float32Array(ln),
      colors: new Float32Array(lc),
      uvs: new Float32Array(lu),
      indices: new Uint32Array(li),
    },
  };
}
