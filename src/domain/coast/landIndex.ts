/**
 * The world's coastline in memory: is this point on land, and does this line cross land?
 *
 * Reads public/geo/coast-pack.json (OpenStreetMap coastline, © OpenStreetMap contributors, ODbL 1.0; see
 * scripts/build-coast-pack.mjs). Near the lanes and the ports it is some 200 m off at most and islets
 * under about a kilometre are missing; elsewhere it is coarser. For planning distances, not for navigation.
 */

export interface CoastPack {
  source: string;
  sourceUrl: string;
  licence: string;
  unitDeg: number;
  rings: number;
  points: number;
  data: string;
}

export type LonLat = [number, number];

/** Buckets of half a degree, each listing the coast lines that touch it. */
const CELL = 0.5;
const COLS = 360 / CELL;
const ROWS = 180 / CELL;

function decodeBase64(text: string): Uint8Array {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export class LandIndex {
  /** Coast lines as flat x0, y0, x1, y1 in degrees. */
  readonly seg: Float64Array;
  private readonly start: Int32Array;
  private readonly items: Int32Array;

  constructor(pack: CoastPack) {
    const bytes = decodeBase64(pack.data);
    const seg = new Float64Array(pack.points * 4);
    let at = 0;
    const varint = (): number => {
      let n = 0;
      let scale = 1;
      for (;;) {
        const b = bytes[at++];
        n += (b & 127) * scale;
        if (b < 128) break;
        scale *= 128;
      }
      return n % 2 === 1 ? -(n + 1) / 2 : n / 2;
    };
    let x = 0;
    let y = 0;
    let s = 0;
    const u = pack.unitDeg;
    for (let r = 0; r < pack.rings; r++) {
      const n = varint();
      let x0 = 0;
      let y0 = 0;
      for (let i = 0; i < n; i++) {
        const px = x;
        const py = y;
        x += varint();
        y += varint();
        if (i === 0) {
          x0 = x;
          y0 = y;
        } else {
          seg[s++] = px * u;
          seg[s++] = py * u;
          seg[s++] = x * u;
          seg[s++] = y * u;
        }
      }
      seg[s++] = x * u;
      seg[s++] = y * u;
      seg[s++] = x0 * u;
      seg[s++] = y0 * u;
    }
    this.seg = seg;

    const count = new Int32Array(COLS * ROWS + 1);
    const each = (put: (cell: number, item: number) => void): void => {
      for (let i = 0; i < seg.length; i += 4) {
        const c0 = col(Math.min(seg[i], seg[i + 2]));
        const c1 = col(Math.max(seg[i], seg[i + 2]));
        const r0 = row(Math.min(seg[i + 1], seg[i + 3]));
        const r1 = row(Math.max(seg[i + 1], seg[i + 3]));
        for (let rr = r0; rr <= r1; rr++) for (let cc = c0; cc <= c1; cc++) put(rr * COLS + cc, i);
      }
    };
    each((cell) => count[cell + 1]++);
    for (let i = 0; i < COLS * ROWS; i++) count[i + 1] += count[i];
    this.start = count;
    this.items = new Int32Array(count[COLS * ROWS]);
    const fill = count.slice(0, COLS * ROWS);
    each((cell, item) => {
      this.items[fill[cell]++] = item;
    });
  }

  /** True when the straight line (on the chart, the short way round the globe) touches a coast. */
  crosses(a: LonLat, b: LonLat): boolean {
    let ax = wrapLon(a[0]);
    const ay = a[1];
    let bx = ax + shortLon(b[0] - a[0]);
    const by = b[1];
    if (bx > 180 || bx < -180) {
      // Over the 180th meridian: both halves.
      const edge = bx > 180 ? 180 : -180;
      const my = ay + ((edge - ax) / (bx - ax)) * (by - ay);
      if (this.crossesFlat(ax, ay, edge, my)) return true;
      ax = -edge;
      bx -= 2 * edge;
      return this.crossesFlat(ax, my, bx, by);
    }
    return this.crossesFlat(ax, ay, bx, by);
  }

  private crossesFlat(ax: number, ay: number, bx: number, by: number): boolean {
    const r0 = row(Math.min(ay, by));
    const r1 = row(Math.max(ay, by));
    const dy = by - ay;
    for (let r = r0; r <= r1; r++) {
      // The stretch of the line inside this row of buckets.
      let xa = ax;
      let xb = bx;
      if (dy !== 0 && r0 !== r1) {
        const lo = r * CELL - 90;
        const ta = clamp01((lo - ay) / dy);
        const tb = clamp01((lo + CELL - ay) / dy);
        xa = ax + ta * (bx - ax);
        xb = ax + tb * (bx - ax);
      }
      const c0 = col(Math.min(xa, xb) - 1e-9);
      const c1 = col(Math.max(xa, xb) + 1e-9);
      for (let c = c0; c <= c1; c++) {
        const cell = r * COLS + c;
        for (let k = this.start[cell]; k < this.start[cell + 1]; k++) {
          if (this.meets(this.items[k], ax, ay, bx, by)) return true;
        }
      }
    }
    return false;
  }

  private meets(i: number, ax: number, ay: number, bx: number, by: number): boolean {
    const s = this.seg;
    const cx = s[i];
    const cy = s[i + 1];
    const dx = s[i + 2];
    // The cut along the 180th meridian is where the map is split, not a coast.
    if (cx === dx && (cx === 180 || cx === -180)) return false;
    const dy = s[i + 3];
    if (Math.max(cx, dx) < Math.min(ax, bx) || Math.min(cx, dx) > Math.max(ax, bx)) return false;
    if (Math.max(cy, dy) < Math.min(ay, by) || Math.min(cy, dy) > Math.max(ay, by)) return false;
    const d1 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    const d2 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
    if (d1 > 0 === d2 > 0 && d1 !== 0 && d2 !== 0) return false;
    const d3 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx);
    const d4 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
    return !(d3 > 0 === d4 > 0 && d3 !== 0 && d4 !== 0);
  }

  /** True when the point is on land (lakes and inland seas count as water, islands in them as land). */
  onLand(p: LonLat): boolean {
    const x = wrapLon(p[0]);
    const y = p[1];
    const r = row(y);
    const s = this.seg;
    let inside = false;
    // Even-odd rule along the parallel to the east; a line is counted in the bucket where it is met.
    for (let c = col(x); c < COLS; c++) {
      const cell = r * COLS + c;
      for (let k = this.start[cell]; k < this.start[cell + 1]; k++) {
        const i = this.items[k];
        const y0 = s[i + 1];
        const y1 = s[i + 3];
        if (y0 > y === y1 > y) continue;
        const at = s[i] + ((y - y0) / (y1 - y0)) * (s[i + 2] - s[i]);
        if (at > x && col(at) === c) inside = !inside;
      }
    }
    return inside;
  }

  /**
   * Land and coast of a window as cells: `land[i]` = 1 when the centre of the cell is on land,
   * `coast[i]` = 1 when a coast line runs through the cell. Row 0 is the south edge. `west` may lie
   * outside -180..180 for windows across the 180th meridian.
   */
  raster(west: number, south: number, dLon: number, dLat: number, cols: number, rows: number): { land: Uint8Array; coast: Uint8Array } {
    const land = new Uint8Array(cols * rows);
    const coast = new Uint8Array(cols * rows);
    const north = south + rows * dLat;
    const east = west + cols * dLon;
    const s = this.seg;
    for (const shift of [-360, 0, 360]) {
      if (180 + shift < west || -180 + shift > east) continue;
      for (let i = 0; i < s.length; i += 4) {
        const y0 = s[i + 1];
        const y1 = s[i + 3];
        if ((y0 < south && y1 < south) || (y0 > north && y1 > north)) continue;
        const x0 = s[i] + shift;
        const x1 = s[i + 2] + shift;
        if (x0 > east && x1 > east) continue;
        // Even-odd fill: each coast line flips every cell to its east on the rows it spans.
        if (y0 !== y1) {
          const lo = Math.max(0, Math.ceil((Math.min(y0, y1) - south) / dLat - 0.5));
          const hi = Math.min(rows - 1, Math.ceil((Math.max(y0, y1) - south) / dLat - 0.5) - 1);
          for (let r = lo; r <= hi; r++) {
            const x = x0 + ((south + (r + 0.5) * dLat - y0) / (y1 - y0)) * (x1 - x0);
            const c = Math.max(0, Math.ceil((x - west) / dLon - 0.5));
            if (c < cols) land[r * cols + c] ^= 1;
          }
        }
        if ((x0 < west && x1 < west) || (Math.abs(s[i]) === 180 && s[i] === s[i + 2])) continue;
        const steps = Math.max(1, Math.ceil(2 * Math.max(Math.abs(x1 - x0) / dLon, Math.abs(y1 - y0) / dLat)));
        for (let k = 0; k <= steps; k++) {
          const c = Math.floor((x0 + ((x1 - x0) * k) / steps - west) / dLon);
          const r = Math.floor((y0 + ((y1 - y0) * k) / steps - south) / dLat);
          if (c >= 0 && c < cols && r >= 0 && r < rows) coast[r * cols + c] = 1;
        }
      }
    }
    for (let r = 0; r < rows; r++) {
      for (let c = 1; c < cols; c++) land[r * cols + c] ^= land[r * cols + c - 1];
    }
    return { land, coast };
  }
}

export function wrapLon(lon: number): number {
  return lon >= -180 && lon <= 180 ? lon : ((((lon + 180) % 360) + 360) % 360) - 180;
}

/** The short way round: a difference of longitudes in -180..180. */
export function shortLon(d: number): number {
  return d > 180 || d < -180 ? ((((d + 180) % 360) + 360) % 360) - 180 : d;
}

function clamp01(t: number): number {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

function col(lon: number): number {
  const c = Math.floor((lon + 180) / CELL);
  return c < 0 ? 0 : c >= COLS ? COLS - 1 : c;
}

function row(lat: number): number {
  const r = Math.floor((lat + 90) / CELL);
  return r < 0 ? 0 : r >= ROWS ? ROWS - 1 : r;
}
