import { describe, expect, it } from 'vitest';
import { cameraBetween, normaliseStop, STOP_KINDS, stopFromHash, stopToHash, wrapLon, type WorldStop } from '../../src/world/camera/stops';
import { connectStopHistory, type HistoryHost } from '../../src/world/camera/history';

/** Seeded, so a failing case is the same case on every run. */
function random(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

function anyStop(r: () => number): WorldStop {
  const kind = STOP_KINDS[Math.floor(r() * STOP_KINDS.length)];
  return normaliseStop({
    kind,
    id: kind === 'planet' ? null : `id ${Math.floor(r() * 5)}/?#%`,
    camera: { lon: r() * 720 - 360, lat: r() * 180 - 90, zoom: r() * 22 - 1, pitch: r() * 90, bearing: r() * 720 - 360 },
  });
}

/** A browser history: a list of URLs and a position. */
function fakeHost() {
  const entries = [''];
  let at = 0;
  const listeners = new Set<() => void>();
  const host: HistoryHost = {
    get location() {
      return { hash: entries[at] };
    },
    history: {
      pushState: (_d, _u, url) => {
        entries.splice(++at, entries.length, url);
      },
      replaceState: (_d, _u, url) => {
        entries[at] = url;
      },
    },
    addEventListener: (_t, l) => void listeners.add(l),
    removeEventListener: (_t, l) => void listeners.delete(l),
  };
  return {
    host,
    size: () => entries.length,
    back: () => {
      if (at === 0) return false;
      at -= 1;
      listeners.forEach((l) => l());
      return true;
    },
  };
}

describe('camera stops', () => {
  it('reads back every link it writes', () => {
    const r = random(11);
    for (let i = 0; i < 2000; i++) {
      const stop = anyStop(r);
      expect(stopFromHash(stopToHash(stop))).toEqual(stop);
    }
  });

  it('refuses links that are not a complete stop', () => {
    for (const hash of ['', '#/passage', '#/world/', '#/world/ship/1', '#/world/ship?c=1,2,3,4,5', '#/world/planet/x?c=1,2,3,4,5', '#/world/moon/x?c=1,2,3,4,5', '#/world/port/NLRTM?c=1,2,,4,5', '#/world/port/%E0%A4%A?c=1,2,3,4,5']) {
      expect(stopFromHash(hash), hash).toBeNull();
    }
  });

  it('flies back the way it came, ending exactly on both stops', () => {
    const r = random(23);
    for (let i = 0; i < 2000; i++) {
      const a = anyStop(r).camera;
      const b = anyStop(r).camera;
      const t = r();
      const there = cameraBetween(a, b, t);
      const back = cameraBetween(b, a, 1 - t);
      for (const key of ['lon', 'lat', 'zoom', 'pitch', 'bearing'] as const) {
        const angle = key === 'lon' || key === 'bearing';
        const gap = (x: number, y: number) => Math.abs(angle ? wrapLon(x - y) : x - y);
        expect(gap(there[key], back[key]), `back ${key} ${JSON.stringify([a, b, t])}`).toBeLessThan(1e-6);

        expect(gap(cameraBetween(a, b, 0)[key], a[key])).toBeLessThan(1e-6);
        expect(gap(cameraBetween(a, b, 1)[key], b[key])).toBeLessThan(1e-6);
      }
    }
  });

  it('crosses the antimeridian the short way', () => {
    const at = (lon: number) => ({ lon, lat: 0, zoom: 5, pitch: 0, bearing: 0 });
    expect(Math.abs(cameraBetween(at(179), at(-179), 0.5).lon)).toBeCloseTo(180, 6);
  });
});

describe('stop history', () => {
  it('can undo any sequence of stops with the Back button', () => {
    const r = random(5);
    for (let run = 0; run < 200; run++) {
      const browser = fakeHost();
      const seen: WorldStop[] = [];
      const first = anyStop(r);
      const history = connectStopHistory(browser.host, first, (s) => seen.push(s));
      // What Back should show: one remembered view per change of subject.
      const trail: WorldStop[] = [first];
      for (let i = 0; i < 1 + Math.floor(r() * 12); i++) {
        const last = trail[trail.length - 1];
        const next = r() < 0.3 ? normaliseStop({ ...last, camera: anyStop(r).camera }) : anyStop(r);
        history.go(next);
        if (next.kind === last.kind && next.id === last.id) trail[trail.length - 1] = next;
        else trail.push(next);
      }
      expect(browser.size()).toBe(trail.length);
      while (browser.back()) {
        trail.pop();
        expect(seen.at(-1)).toEqual(trail.at(-1));
        expect(history.current()).toEqual(trail.at(-1));
      }
      expect(trail).toHaveLength(1);
      history.dispose();
    }
  });
});
