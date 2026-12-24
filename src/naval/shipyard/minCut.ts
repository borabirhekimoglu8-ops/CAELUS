/**
 * Smallest cut on a pixel grid (Boykov and Kolmogorov, 2004): two trees grow from the certain ship
 * and the certain background, meet, and the narrowest edge between them is where the picture is cut.
 */

/** `step[k]` is the index offset of neighbour k (four forward directions), `weight[o*4+k]` its edge. */
export function minCut(cells: number, step: readonly number[], weight: Float32Array, terminal: Float32Array): Uint8Array {
  const FREE = 0;
  const SHIP = 1;
  const BACK = 2;
  const ROOT = 8;
  const ORPHAN = 9;

  const res = new Float32Array(cells * 8);
  const dir = [...step, ...step.map((v) => -v)];
  const flow = new Float32Array(terminal);
  const tree = new Uint8Array(cells);
  const parent = new Int8Array(cells).fill(-1);
  const dist = new Int32Array(cells);
  const stamp = new Int32Array(cells);
  const back = (k: number) => k ^ 4;

  for (let o = 0; o < cells; o++) {
    for (let k = 0; k < 4; k++) {
      const c = weight[o * 4 + k];
      if (c) {
        res[o * 8 + k] = c;
        res[(o + step[k]) * 8 + k + 4] = c;
      }
    }
  }
  let active: number[] = [];
  let head = 0;
  let clock = 0;
  const orphans: number[] = [];
  for (let o = 0; o < cells; o++) {
    if (flow[o]) {
      tree[o] = flow[o] > 0 ? SHIP : BACK;
      parent[o] = ROOT;
      dist[o] = 1;
      active.push(o);
    }
  }

  for (;;) {
    // Grow both trees until they touch along edge p -> q.
    let p = -1;
    let q = -1;
    let via = 0;
    while (head < active.length) {
      const o = active[head];
      if (!tree[o]) {
        head++;
        continue;
      }
      let met = false;
      for (let k = 0; k < 8; k++) {
        const j = o + dir[k];
        if (j < 0 || j >= cells) continue;
        const c = tree[o] === SHIP ? res[o * 8 + k] : res[j * 8 + back(k)];
        if (c <= 0) continue;
        if (!tree[j]) {
          tree[j] = tree[o];
          parent[j] = back(k);
          stamp[j] = stamp[o];
          dist[j] = dist[o] + 1;
          active.push(j);
        } else if (tree[j] !== tree[o]) {
          if (tree[o] === SHIP) {
            p = o;
            q = j;
            via = k;
          } else {
            p = j;
            q = o;
            via = back(k);
          }
          met = true;
          break;
        } else if (stamp[j] <= stamp[o] && dist[j] > dist[o] && parent[j] < 8) {
          parent[j] = back(k);
          stamp[j] = stamp[o];
          dist[j] = dist[o] + 1;
        }
      }
      if (met) break;
      head++;
    }
    if (p < 0) break;
    if (head > 4e5) {
      active = active.slice(head);
      head = 0;
    }
    clock++;

    // The narrowest edge of the path decides how much flows.
    let e = res[p * 8 + via];
    for (let o = p; ; ) {
      const a = parent[o];
      if (a === ROOT) {
        e = Math.min(e, flow[o]);
        break;
      }
      const j = o + dir[a];
      e = Math.min(e, res[j * 8 + back(a)]);
      o = j;
    }
    for (let o = q; ; ) {
      const a = parent[o];
      if (a === ROOT) {
        e = Math.min(e, -flow[o]);
        break;
      }
      e = Math.min(e, res[o * 8 + a]);
      o += dir[a];
    }

    res[p * 8 + via] -= e;
    res[q * 8 + back(via)] += e;
    for (let o = p; ; ) {
      const a = parent[o];
      if (a === ROOT) {
        flow[o] -= e;
        if (flow[o] <= 1e-6) {
          flow[o] = 0;
          parent[o] = ORPHAN;
          orphans.push(o);
        }
        break;
      }
      const j = o + dir[a];
      res[o * 8 + a] += e;
      res[j * 8 + back(a)] -= e;
      if (res[j * 8 + back(a)] <= 1e-6) {
        res[j * 8 + back(a)] = 0;
        parent[o] = ORPHAN;
        orphans.push(o);
      }
      o = j;
    }
    for (let o = q; ; ) {
      const a = parent[o];
      if (a === ROOT) {
        flow[o] += e;
        if (flow[o] >= -1e-6) {
          flow[o] = 0;
          parent[o] = ORPHAN;
          orphans.push(o);
        }
        break;
      }
      const j = o + dir[a];
      res[j * 8 + back(a)] += e;
      res[o * 8 + a] -= e;
      if (res[o * 8 + a] <= 1e-6) {
        res[o * 8 + a] = 0;
        parent[o] = ORPHAN;
        orphans.push(o);
      }
      o = j;
    }

    // Cells cut off from their root look for the nearest new parent, or become free again.
    while (orphans.length) {
      const o = orphans.pop()!;
      let best = 1e9;
      let bestK = -1;
      for (let k = 0; k < 8; k++) {
        const j = o + dir[k];
        if (j < 0 || j >= cells || tree[j] !== tree[o]) continue;
        const c = tree[o] === SHIP ? res[j * 8 + back(k)] : res[o * 8 + k];
        if (c <= 0) continue;
        let d = 0;
        let x = j;
        for (;;) {
          if (stamp[x] === clock) {
            d += dist[x];
            break;
          }
          const a = parent[x];
          d++;
          if (a === ROOT) {
            stamp[x] = clock;
            dist[x] = 1;
            break;
          }
          if (a === ORPHAN || a < 0) {
            d = 1e9;
            break;
          }
          x += dir[a];
        }
        if (d < 1e9) {
          if (d < best) {
            best = d;
            bestK = k;
          }
          for (x = j; stamp[x] !== clock; x += dir[parent[x]]) {
            stamp[x] = clock;
            dist[x] = d--;
          }
        }
      }
      if (bestK >= 0) {
        parent[o] = bestK;
        stamp[o] = clock;
        dist[o] = best + 1;
      } else {
        stamp[o] = 0;
        for (let k = 0; k < 8; k++) {
          const j = o + dir[k];
          if (j < 0 || j >= cells || tree[j] !== tree[o]) continue;
          const c = tree[o] === SHIP ? res[j * 8 + back(k)] : res[o * 8 + k];
          if (c > 0) active.push(j);
          if (parent[j] === back(k)) {
            parent[j] = ORPHAN;
            orphans.push(j);
          }
        }
        tree[o] = FREE;
        parent[o] = -1;
      }
    }
  }
  const out = new Uint8Array(cells);
  for (let o = 0; o < cells; o++) out[o] = tree[o] === SHIP ? 1 : 0;
  return out;
}
