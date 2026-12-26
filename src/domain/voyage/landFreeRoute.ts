/**
 * Turns a sea route into one that stays on the water.
 *
 * Every leg is checked against the coastline (src/domain/coast/landIndex.ts). Where a leg would cross
 * land, or near a port, where the sea-lane network is too coarse, the way is searched again on a fine
 * grid of the water itself (A*), keeping off the coast where there is room. The result is then pulled
 * straight. When no way over water is found the answer is null: a caller must say so and must not
 * show a distance.
 *
 * Canals and the straits the coastline is too coarse to show open are listed in `waterways`: only
 * along them may a leg touch what the coastline calls land.
 */
import { shortLon, type LandIndex, type LonLat } from '../coast/landIndex';

export interface Waterway {
  name: string;
  coordinates: LonLat[];
}

/** The sea-lane network a long route follows. */
export interface SeaLanes {
  /** Its points, to join it at. */
  points: ReadonlyArray<LonLat>;
  /** Its way between two of them, both included; null when it has none. */
  between(from: LonLat, to: LonLat): LonLat[] | null;
}

export interface LandFreeRoute {
  /**
   * From the water at the start to the water at the end; the given points themselves when they lie on
   * the water. Longitudes run on past 180 where the route does.
   */
  coordinates: LonLat[];
  distanceNm: number;
  /**
   * Miles from the given point to where the line begins, when land lies between them: a town's
   * position, or a port up a river the coastline does not follow. Not part of the distance.
   */
  startAshoreNm: number;
  endAshoreNm: number;
  /** True when the sea-lane network decided the way, false when the water was searched directly. */
  followedLanes: boolean;
}

const EARTH_RADIUS_NM = 6371008.8 / 1852;
const RAD = Math.PI / 180;

/** Up to this far the water between two points is searched directly, without the sea-lane network. */
const LOCAL_NM = 320;
/** On longer routes this much at each end is searched again, so a port joins the lanes the short way. */
const END_NM = 150;
/** How far off a point of the network may lie for a port to join there. */
const JOIN_NM = 300;
/** A port's published position is often its town: water this near is tried first. */
const PORT_REACH_NM = 5;
/** Farther than this from any reachable water a place has no sea route. */
const MAX_ASHORE_NM = 25;
/**
 * Tried in turn: how far off the water may be, and whether it must be the shore the port stands on.
 * Without the last, two harbours on opposite sides of an island would be joined straight over it.
 */
const PORT_REACHES: ReadonlyArray<readonly [number, boolean]> = [[PORT_REACH_NM, true], [PORT_REACH_NM, false], [MAX_ASHORE_NM, false]];
/** Distance kept from the coast where there is room for it. */
const CLEAR_NM = 1;
const ROOM_STEPS_NM = [CLEAR_NM, 0.75, 0.5, 0.25];
/** The grid search asks for a little more, so its steps do not run along the edge of CLEAR_NM. */
const GRID_CLEAR_NM = 1.4;
/** How much dearer a mile right at the coast is than one with CLEAR_NM of water beside it. */
const SHORE_COST = 1;
/** Longest single straight leg made while pulling the line straight. */
const MAX_LEG_NM = 400;
const WATERWAY_NM = 1.5;

export function distanceNm(a: LonLat, b: LonLat): number {
  const dLat = (b[1] - a[1]) * RAD;
  const dLon = (b[0] - a[0]) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_NM * Math.asin(Math.min(1, Math.sqrt(h)));
}

function lengthNm(path: ReadonlyArray<LonLat>): number {
  let sum = 0;
  for (let i = 1; i < path.length; i++) sum += distanceNm(path[i - 1], path[i]);
  return sum;
}

/** `p` written with the longitude that follows on from `from` without a jump at 180. */
function follow(from: LonLat, p: LonLat): LonLat {
  return [from[0] + shortLon(p[0] - from[0]), p[1]];
}

export class LandFreeRouter {
  private readonly land: LandIndex;
  private readonly waterways: readonly Waterway[];
  private reachNm = PORT_REACH_NM;
  private ownShore = true;

  constructor(land: LandIndex, waterways: readonly Waterway[] = []) {
    this.land = land;
    this.waterways = waterways;
  }

  /**
   * The way over water from `a` to `b`. `lanes` gives the sea-lane network's own way between two
   * points on the water; it decides which ocean way a long route takes. `keepToLanes` follows it on
   * short routes too (closed passages).
   */
  route(a: LonLat, b: LonLat, lanes: SeaLanes, keepToLanes = false): LandFreeRoute | null {
    const end = follow(a, b);
    let found: { path: LonLat[]; followedLanes: boolean } | null = null;
    for (const [reachNm, ownShore] of PORT_REACHES) found ??= this.solve(a, end, lanes, keepToLanes, reachNm, ownShore);
    if (!found) return null;
    const { path, followedLanes } = found;
    const startAshoreNm = this.ashoreNm(path[0], path[1]);
    const endAshoreNm = this.ashoreNm(path[path.length - 1], path[path.length - 2]);
    const coordinates = path.slice(startAshoreNm > 0 ? 1 : 0, endAshoreNm > 0 ? -1 : undefined);
    if (coordinates.length < 2) return null;
    return { coordinates, distanceNm: lengthNm(coordinates), startAshoreNm, endAshoreNm, followedLanes };
  }

  private solve(a: LonLat, b: LonLat, lanes: SeaLanes, keepToLanes: boolean, reachNm: number, ownShore: boolean): { path: LonLat[]; followedLanes: boolean } | null {
    this.reachNm = reachNm;
    this.ownShore = ownShore;
    const direct = !keepToLanes && distanceNm(a, b) <= LOCAL_NM ? this.search(a, b) : null;
    // A long way round can mean that a canal or a strait is the real way: ask the network as well.
    if (direct && lengthNm(direct) <= 1.5 * distanceNm(a, b) + 20) return { path: direct, followedLanes: false };
    const from = this.joinPoint(a, lanes.points);
    const to = from && this.joinPoint(b, lanes.points);
    const guide = from && to ? lanes.between(from, to) : null;
    const along = guide && this.alongGuide(a, b, guide, keepToLanes);
    if (along && (!direct || lengthNm(along) < lengthNm(direct))) return { path: along, followedLanes: true };
    return direct && { path: direct, followedLanes: false };
  }

  /**
   * The network's point nearest to a place by water. The nearest one on the map can lie behind an
   * isthmus or an island, and a route that starts there goes the wrong way round.
   */
  private joinPoint(p: LonLat, points: ReadonlyArray<LonLat>): LonLat | null {
    const near = points
      .map((q) => ({ q, d: distanceNm(p, q) }))
      .filter((c) => c.d <= JOIN_NM && !this.land.onLand(c.q))
      .sort((x, y) => x.d - y.d)
      .slice(0, 12);
    let best: LonLat | null = null;
    let bestNm = Infinity;
    for (const { q, d } of near) {
      if (d >= bestNm) break;
      const way = this.search(p, follow(p, q));
      const nm = way ? lengthNm(way) : Infinity;
      if (nm < bestNm) [best, bestNm] = [q, nm];
    }
    return best;
  }

  /** True when the leg touches land and is not in a listed canal or strait. */
  legOnLand(a: LonLat, b: LonLat): boolean {
    return this.land.crosses(a, b) && !this.inWaterway(a, b);
  }

  private ashoreNm(port: LonLat, water: LonLat | undefined): number {
    return water && this.land.crosses(port, water) ? distanceNm(port, water) : 0;
  }

  private inWaterway(a: LonLat, b: LonLat): boolean {
    const near = (p: LonLat, w: Waterway): boolean => {
      const c = w.coordinates;
      const k = Math.cos(p[1] * RAD);
      for (let i = 1; i < c.length; i++) {
        const x0 = shortLon(c[i - 1][0] - p[0]) * k;
        const y0 = c[i - 1][1] - p[1];
        const dx = shortLon(c[i][0] - c[i - 1][0]) * k;
        const dy = c[i][1] - c[i - 1][1];
        const len2 = dx * dx + dy * dy;
        const t = len2 > 0 ? Math.max(0, Math.min(1, -(x0 * dx + y0 * dy) / len2)) : 0;
        if (Math.hypot(x0 + t * dx, y0 + t * dy) * 60 <= WATERWAY_NM) return true;
      }
      return false;
    };
    const mid: LonLat = [a[0] + shortLon(b[0] - a[0]) / 2, (a[1] + b[1]) / 2];
    return this.waterways.some((w) => near(a, w) && near(mid, w) && near(b, w));
  }

  private alongGuide(a: LonLat, b: LonLat, guide: ReadonlyArray<LonLat>, keepToLanes: boolean): LonLat[] | null {
    const g: LonLat[] = [];
    for (const p of guide) g.push(follow(g.length > 0 ? g[g.length - 1] : a, p));
    const goal = follow(g[g.length - 1], b);
    // Canals and closed straits stay as they are; the water between them is worked out piece by piece.
    const out: LonLat[] = [a];
    let from = a;
    let open: LonLat[] = [];
    for (let i = 0; i < g.length; i++) {
      const canal = i + 1 < g.length && this.land.crosses(g[i], g[i + 1]) && this.inWaterway(g[i], g[i + 1]);
      if (!canal) {
        open.push(g[i]);
        continue;
      }
      const piece = this.piece(from, g[i], open, keepToLanes);
      if (!piece) return null;
      out.push(...piece.slice(1), g[i + 1]);
      from = g[i + 1];
      open = [];
    }
    const last = this.piece(from, goal, open, keepToLanes);
    if (!last) return null;
    out.push(...last.slice(1));
    return out;
  }

  /** One stretch of open water between two fixed points, along the network's points between them. */
  private piece(a: LonLat, b: LonLat, between: ReadonlyArray<LonLat>, keepToLanes: boolean): LonLat[] | null {
    if (distanceNm(a, b) < 0.05) return [a, b];
    const sea = between.filter((p) => !this.land.onLand(p));
    if (distanceNm(a, b) <= LOCAL_NM && !(keepToLanes && sea.length > 0)) {
      const direct = this.search(a, b);
      if (direct) return direct;
    }
    let i0 = sea.findIndex((p) => distanceNm(a, p) >= END_NM);
    let i1 = -1;
    for (let i = sea.length - 1; i >= 0 && i1 < 0; i--) if (distanceNm(b, sea[i]) >= END_NM) i1 = i;
    if (i0 < 0 || i1 < 0 || i0 > i1) i0 = i1 = Math.floor(sea.length / 2);
    if (sea.length === 0) return null;
    const path: LonLat[] = [];
    const first = this.search(a, sea[i0]);
    if (!first) return null;
    path.push(...first);
    for (let i = i0; i < i1; ) {
      if (!this.land.crosses(sea[i], sea[i + 1])) {
        path.push(sea[++i]);
        continue;
      }
      // Skip a point or two when the next one is in a bay that has no other way out.
      let step: LonLat[] | null = null;
      let j = i + 1;
      for (; j <= Math.min(i1, i + 4) && !step; j++) step = this.search(sea[i], sea[j]);
      if (!step) return null;
      path.push(...step.slice(1));
      i = j - 1;
    }
    const end = this.search(sea[i1], b);
    if (!end) return null;
    path.push(...end.slice(1));
    return this.straighten(path);
  }

  /** A* over the water between two points no more than a few hundred miles apart. */
  private search(a: LonLat, b: LonLat): LonLat[] | null {
    const direct = distanceNm(a, b);
    if (this.room(a, b) >= CLEAR_NM) return [a, b];
    for (const margin of [Math.max(0.5, direct / 200), Math.max(1.5, direct / 70)]) {
      const path = this.searchWindow(a, b, margin);
      if (path) return this.straighten(path);
    }
    return null;
  }

  private searchWindow(a: LonLat, b: LonLat, marginDeg: number): LonLat[] | null {
    const south = Math.max(-85, Math.min(a[1], b[1]) - marginDeg);
    const north = Math.min(85, Math.max(a[1], b[1]) + marginDeg);
    const k = Math.max(0.1, Math.cos(((south + north) / 2) * RAD));
    const west = Math.min(a[0], b[0]) - marginDeg / k;
    const east = Math.max(a[0], b[0]) + marginDeg / k;
    const span = Math.max(north - south, (east - west) * k);
    const dLat = Math.max(0.0075, span / 640);
    const dLon = dLat / k;
    const cols = Math.ceil((east - west) / dLon);
    const rows = Math.ceil((north - south) / dLat);
    const n = cols * rows;
    const { land, coast } = this.land.raster(west, south, dLon, dLat, cols, rows);
    const cellNm = dLat * 60;
    const lonOf = (i: number): number => west + ((i % cols) + 0.5) * dLon;
    const latOf = (i: number): number => south + (Math.floor(i / cols) + 0.5) * dLat;

    // Miles from the nearest coast, up to GRID_CLEAR_NM, by two sweeps.
    const off = new Float32Array(n).fill(GRID_CLEAR_NM);
    for (let i = 0; i < n; i++) if (land[i] === 1 || coast[i] === 1) off[i] = 0;
    const diag = cellNm * Math.SQRT2;
    for (let r = 1; r < rows; r++) {
      for (let c = 1; c < cols - 1; c++) {
        const i = r * cols + c;
        off[i] = Math.min(off[i], off[i - 1] + cellNm, off[i - cols] + cellNm, off[i - cols - 1] + diag, off[i - cols + 1] + diag);
      }
    }
    for (let r = rows - 2; r >= 0; r--) {
      for (let c = cols - 2; c > 0; c--) {
        const i = r * cols + c;
        off[i] = Math.min(off[i], off[i + 1] + cellNm, off[i + cols] + cellNm, off[i + cols + 1] + diag, off[i + cols - 1] + diag);
      }
    }

    // The cells a port may start from: the water around it, land in between counted dearly.
    const ends = (p: LonLat): Map<number, number> => {
      const open = new Map<number, number>();
      const overLand = new Map<number, number>();
      let nearest = Infinity;
      const pc = Math.floor((p[0] - west) / dLon);
      const pr = Math.floor((p[1] - south) / dLat);
      const reach = Math.ceil(this.reachNm / cellNm);
      for (let r = Math.max(0, pr - reach); r <= Math.min(rows - 1, pr + reach); r++) {
        for (let c = Math.max(0, pc - reach); c <= Math.min(cols - 1, pc + reach); c++) {
          const i = r * cols + c;
          if (land[i] === 1) continue;
          const q: LonLat = [lonOf(i), latOf(i)];
          const d = distanceNm(p, q);
          if (d > this.reachNm) continue;
          if (!this.land.crosses(p, q)) {
            open.set(i, d);
          } else {
            overLand.set(i, d);
            nearest = Math.min(nearest, d);
          }
        }
      }
      if (this.ownShore && open.size > 0) return open;
      for (const [i, d] of overLand) if (!this.ownShore || d <= 2 * nearest + 0.5) open.set(i, 4 * d + 2);
      return open;
    };
    const starts = ends(a);
    const goals = ends(b);
    if (starts.size === 0 || goals.size === 0) return null;

    const cost = new Float32Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const done = new Uint8Array(n);
    const heap = new Heap();
    const toGoal = (i: number): number => distanceNm([lonOf(i), latOf(i)], b);
    for (const [i, d] of starts) {
      cost[i] = d;
      heap.push(i, d + toGoal(i));
    }
    let bestEnd = -1;
    let bestCost = Infinity;
    // Sixteen ways to go: with eight, a line at 22 degrees looks 8 % longer than it is and the way
    // on the wrong side of an island can win.
    const stepsC = [1, -1, 0, 0, 1, 1, -1, -1, 2, 2, -2, -2, 1, 1, -1, -1];
    const stepsR = [0, 0, 1, -1, 1, -1, 1, -1, 1, -1, 1, -1, 2, -2, 2, -2];
    while (heap.size > 0) {
      if (heap.topKey >= bestCost) break;
      const u = heap.pop();
      if (done[u] === 1) continue;
      done[u] = 1;
      const last = goals.get(u);
      if (last !== undefined && cost[u] + last < bestCost) {
        bestCost = cost[u] + last;
        bestEnd = u;
      }
      const uc = u % cols;
      const ur = (u - uc) / cols;
      const pu: LonLat = [lonOf(u), latOf(u)];
      for (let s = 0; s < 16; s++) {
        const c = uc + stepsC[s];
        const r = ur + stepsR[s];
        if (c < 0 || c >= cols || r < 0 || r >= rows) continue;
        const v = r * cols + c;
        if (land[v] === 1 || done[v] === 1) continue;
        const pv: LonLat = [lonOf(v), latOf(v)];
        const nearShore = 1 - (off[u] + off[v]) / 2 / GRID_CLEAR_NM;
        const nd = cost[u] + distanceNm(pu, pv) * (1 + SHORE_COST * nearShore);
        if (nd >= cost[v]) continue;
        const nearCoast = off[u] <= 2 * diag || off[v] <= 2 * diag;
        if (nearCoast && this.land.crosses(pu, pv)) continue;
        cost[v] = nd;
        prev[v] = u;
        heap.push(v, nd + toGoal(v));
      }
    }
    if (bestEnd < 0) return null;
    const back: number[] = [];
    for (let i = bestEnd; i >= 0; i = prev[i]) back.push(i);
    const path: LonLat[] = [a];
    for (let step = back.length - 1; step >= 0; step--) path.push([lonOf(back[step]), latOf(back[step])]);
    path.push(b);
    return path;
  }

  /** Miles of water beside a leg on both sides, up to CLEAR_NM; -1 when the leg meets land. */
  private room(a: LonLat, b: LonLat): number {
    if (this.land.crosses(a, b)) return -1;
    const k = Math.max(0.1, Math.cos(((a[1] + b[1]) / 2) * RAD));
    const dx = shortLon(b[0] - a[0]) * k;
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    for (const side of ROOM_STEPS_NM) {
      const ox = ((-dy / len) * side) / 60 / k;
      const oy = ((dx / len) * side) / 60;
      if (
        !this.land.crosses([a[0] + ox, a[1] + oy], [b[0] + ox, b[1] + oy]) &&
        !this.land.crosses([a[0] - ox, a[1] - oy], [b[0] - ox, b[1] - oy])
      ) {
        return side;
      }
    }
    return 0;
  }

  /** Miles of a straight leg, those near the coast counted dearer; Infinity over land or past `limit`. */
  private legCost(a: LonLat, b: LonLat, limit: number): number {
    const d = distanceNm(a, b);
    if (d > limit) return Infinity;
    const room = this.room(a, b);
    if (room < 0) return Infinity;
    if (room >= CLEAR_NM) return d;
    if (d <= 2) return d * (1 + SHORE_COST * (1 - room / CLEAR_NM));
    const mid: LonLat = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const first = this.legCost(a, mid, limit - d / 2);
    return first === Infinity ? Infinity : first + this.legCost(mid, b, limit - first);
  }

  /** Drops the points a straight leg can do without, as long as it does not hug the coast for it. */
  private straighten(path: LonLat[]): LonLat[] {
    let line = path;
    for (let pass = 0; pass < 3; pass++) {
      const cost: number[] = [];
      for (let i = 1; i < line.length; i++) cost.push(this.legCost(line[i - 1], line[i], Infinity));
      const out: LonLat[] = [line[0]];
      for (let i = 0; i < line.length - 1; ) {
        let next = i + 1;
        let sum = cost[i];
        let misses = 0;
        // A leg ashore, from a port's own position to the water, has no cost and is kept as it is.
        for (let j = i + 2; j < line.length && misses < 30 && Number.isFinite(sum + cost[j - 1]); j++) {
          sum += cost[j - 1];
          if (distanceNm(line[i], line[j]) > MAX_LEG_NM) break;
          if (this.legCost(line[i], line[j], sum + 1e-9) <= sum + 1e-9) {
            next = j;
            misses = 0;
          } else {
            misses++;
          }
        }
        out.push(line[next]);
        i = next;
      }
      if (out.length === line.length) return out;
      line = out;
    }
    return line;
  }
}

/** A small binary heap: smallest key first. */
class Heap {
  private readonly items: number[] = [];
  private readonly keys: number[] = [];

  get size(): number {
    return this.items.length;
  }

  get topKey(): number {
    return this.keys[0];
  }

  push(item: number, key: number): void {
    const { items, keys } = this;
    let i = items.length;
    items.push(item);
    keys.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      items[i] = items[p];
      keys[i] = keys[p];
      i = p;
    }
    items[i] = item;
    keys[i] = key;
  }

  pop(): number {
    const { items, keys } = this;
    const top = items[0];
    const item = items.pop() as number;
    const key = keys.pop() as number;
    const n = items.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && keys[c + 1] < keys[c]) c++;
        if (keys[c] >= key) break;
        items[i] = items[c];
        keys[i] = keys[c];
        i = c;
      }
      items[i] = item;
      keys[i] = key;
    }
    return top;
  }
}
