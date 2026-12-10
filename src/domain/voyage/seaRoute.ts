/**
 * Sea-lane routing for ETA estimates.
 *
 * Routes over the marnet sea-lane network (Eurostat SeaRoute, via searoute-js, MIT; see
 * scripts/build-marnet-graph.mjs) with Dijkstra, so a voyage goes round land, through straits and
 * canals instead of across a continent. The start and end points join the network at its nearest
 * node; that leg is added as a straight line and reported, so a caller can tell how much of the
 * distance is off the network. The network is for planning estimates, not for navigation.
 */

export interface MarnetGraphData {
  nodes: number[]; // flat lon, lat
  edges: number[]; // flat node index pairs
  /** Named passages (suez, panama, gibraltar, ...): edge indices that belong to each. */
  passes?: Record<string, number[]>;
}

export interface SeaRoute {
  distanceNm: number;
  /** Straight legs from the start point and to the end point onto the network. */
  joinStartNm: number;
  joinEndNm: number;
  /** [lon, lat] points, start and end included. */
  coordinates: Array<[number, number]>;
  method: 'sea-network' | 'great-circle';
  /** Named passages the route goes through, in order (e.g. ['gibraltar', 'suez', 'malacca']). */
  passages: string[];
}

const EARTH_RADIUS_NM = 3440.065;
export const DEFAULT_AVOID: readonly string[] = ['corinth'];

export function greatCircleNm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_NM * Math.asin(Math.min(1, Math.sqrt(a)));
}

export class SeaRouter {
  private readonly lon: Float64Array;
  private readonly lat: Float64Array;
  private readonly adjStart: Int32Array;
  private readonly adjTo: Int32Array;
  private readonly adjW: Float64Array;
  private readonly adjPass: Int16Array;
  private readonly passNames: string[];

  constructor(data: MarnetGraphData) {
    const n = data.nodes.length / 2;
    this.lon = new Float64Array(n);
    this.lat = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      this.lon[i] = data.nodes[2 * i];
      this.lat[i] = data.nodes[2 * i + 1];
    }
    const m = data.edges.length / 2;
    const deg = new Int32Array(n + 1);
    for (let k = 0; k < m; k++) {
      deg[data.edges[2 * k] + 1]++;
      deg[data.edges[2 * k + 1] + 1]++;
    }
    for (let i = 0; i < n; i++) deg[i + 1] += deg[i];
    this.adjStart = deg;
    this.adjTo = new Int32Array(2 * m);
    this.adjW = new Float64Array(2 * m);
    this.adjPass = new Int16Array(2 * m).fill(-1);
    this.passNames = Object.keys(data.passes ?? {});
    const edgePass = new Int16Array(m).fill(-1);
    this.passNames.forEach((name, pi) => {
      for (const e of data.passes![name]) if (e >= 0 && e < m) edgePass[e] = pi;
    });
    const fill = deg.slice(0, n);
    for (let k = 0; k < m; k++) {
      const a = data.edges[2 * k];
      const b = data.edges[2 * k + 1];
      const w = greatCircleNm(this.lat[a], this.lon[a], this.lat[b], this.lon[b]);
      this.adjTo[fill[a]] = b;
      this.adjPass[fill[a]] = edgePass[k];
      this.adjW[fill[a]++] = w;
      this.adjTo[fill[b]] = a;
      this.adjPass[fill[b]] = edgePass[k];
      this.adjW[fill[b]++] = w;
    }
  }

  get nodeCount(): number {
    return this.lon.length;
  }

  nearestNode(lat: number, lon: number): { index: number; distanceNm: number } {
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < this.lon.length; i++) {
      // Cheap equirectangular pre-filter, exact distance only for candidates.
      const dLat = this.lat[i] - lat;
      let dLon = Math.abs(this.lon[i] - lon);
      if (dLon > 180) dLon = 360 - dLon;
      const approx = dLat * dLat + (dLon * Math.cos((lat * Math.PI) / 180)) ** 2;
      if (approx * 3600 > bestD * bestD * 1.2 + 1) continue;
      const d = greatCircleNm(lat, lon, this.lat[i], this.lon[i]);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return { index: best, distanceNm: bestD };
  }

  /**
   * `avoid` lists passages the ship cannot use. The default leaves out the Corinth Canal (21 m wide,
   * 7 m deep: small craft only).
   */
  route(
    from: { lat: number; lon: number },
    to: { lat: number; lon: number },
    avoid: readonly string[] = DEFAULT_AVOID
  ): SeaRoute | null {
    const direct = greatCircleNm(from.lat, from.lon, to.lat, to.lon);
    const s = this.nearestNode(from.lat, from.lon);
    const t = this.nearestNode(to.lat, to.lon);
    if (s.index < 0 || t.index < 0) return null;
    // Both points closer to each other than to the network (inside one harbour or bay): straight line.
    if (direct <= s.distanceNm + t.distanceNm) {
      return {
        distanceNm: direct,
        joinStartNm: 0,
        joinEndNm: 0,
        coordinates: [
          [from.lon, from.lat],
          [to.lon, to.lat],
        ],
        method: 'great-circle',
        passages: [],
      };
    }
    const found = this.shortestPath(s.index, t.index, avoid);
    if (!found) return null;
    const { path, passages } = found;
    let net = 0;
    for (let k = 1; k < path.length; k++) {
      net += greatCircleNm(this.lat[path[k - 1]], this.lon[path[k - 1]], this.lat[path[k]], this.lon[path[k]]);
    }
    return {
      distanceNm: net + s.distanceNm + t.distanceNm,
      joinStartNm: s.distanceNm,
      joinEndNm: t.distanceNm,
      coordinates: [
        [from.lon, from.lat],
        ...path.map((i) => [this.lon[i], this.lat[i]] as [number, number]),
        [to.lon, to.lat],
      ],
      method: 'sea-network',
      passages,
    };
  }

  private shortestPath(source: number, target: number, avoid: readonly string[]): { path: number[]; passages: string[] } | null {
    const n = this.lon.length;
    const blocked = new Set(avoid.map((a) => this.passNames.indexOf(a)).filter((i) => i >= 0));
    const dist = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const prevSlot = new Int32Array(n).fill(-1);
    const done = new Uint8Array(n);
    const heapNode: number[] = [];
    const heapDist: number[] = [];
    const push = (node: number, d: number) => {
      let i = heapNode.length;
      heapNode.push(node);
      heapDist.push(d);
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heapDist[p] <= heapDist[i]) break;
        [heapNode[p], heapNode[i]] = [heapNode[i], heapNode[p]];
        [heapDist[p], heapDist[i]] = [heapDist[i], heapDist[p]];
        i = p;
      }
    };
    const pop = (): number => {
      const top = heapNode[0];
      const lastN = heapNode.pop()!;
      const lastD = heapDist.pop()!;
      if (heapNode.length > 0) {
        heapNode[0] = lastN;
        heapDist[0] = lastD;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1;
          const r = l + 1;
          let s = i;
          if (l < heapNode.length && heapDist[l] < heapDist[s]) s = l;
          if (r < heapNode.length && heapDist[r] < heapDist[s]) s = r;
          if (s === i) break;
          [heapNode[s], heapNode[i]] = [heapNode[i], heapNode[s]];
          [heapDist[s], heapDist[i]] = [heapDist[i], heapDist[s]];
          i = s;
        }
      }
      return top;
    };
    dist[source] = 0;
    push(source, 0);
    while (heapNode.length > 0) {
      const u = pop();
      if (done[u]) continue;
      done[u] = 1;
      if (u === target) break;
      for (let k = this.adjStart[u]; k < this.adjStart[u + 1]; k++) {
        if (blocked.size > 0 && blocked.has(this.adjPass[k])) continue;
        const v = this.adjTo[k];
        const nd = dist[u] + this.adjW[k];
        if (nd < dist[v]) {
          dist[v] = nd;
          prev[v] = u;
          prevSlot[v] = k;
          push(v, nd);
        }
      }
    }
    if (!Number.isFinite(dist[target])) return null;
    const path: number[] = [];
    const passes: string[] = [];
    for (let v = target; v !== -1; v = prev[v]) {
      path.push(v);
      const slot = prevSlot[v];
      const pi = slot >= 0 ? this.adjPass[slot] : -1;
      if (pi >= 0 && passes[passes.length - 1] !== this.passNames[pi]) passes.push(this.passNames[pi]);
    }
    const flip = <T,>(a: T[]): T[] => a.map((_, i) => a[a.length - 1 - i]);
    return { path: flip(path), passages: flip(passes) };
  }
}
