// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { creaseEdges } from '../src/naval/shipyard/edges';
import { bridgeDeck, navigationLights, showsTowards } from '../src/naval/shipyard/lights';
import type { BuiltShip } from '../src/naval/shipyard/build';
import { VERTEX_STRIDE } from '../src/naval/shipyard/mesh';
import { SFS } from '../src/sea/shaders';
import { distanceFor, inShipAxes, shipPlace, verticalField } from '../src/sea/ship/pose';
import { skyRays, straightView } from '../src/sea/ship/shadowRays';
import { seaWithShip, shipFragment } from '../src/sea/ship/shipShaders';

const block = (y0: number, front: number, funnel = false) => ({
  y0, y1: y0 + 2.75, front: [front, front], back: [front - 30, front - 30], half: 10, funnel, bridgeWings: false, roofs: [],
});
const ship = {
  blocks: [block(11, 30), block(13.75, 28), block(16.5, 5, true)],
  masts: [{ x: 25, y0: 17, y1: 30, halfWidth: 1, tipX: 25.5 }, { x: -20, y0: 15, y1: 26, halfWidth: 1, tipX: -20 }],
  hull: { sternX: () => -60 },
  measured: { bowHeight: 11, sternHeight: 9 },
} as unknown as BuiltShip;

describe('navigation lights', () => {
  const lights = navigationLights(ship, 121, 24);
  const seenAt = (bearing: number) => lights.filter((l) => showsTowards(l, bearing)).map((l) => l.kind).sort();

  it('show only over their arcs (COLREG 21)', () => {
    expect(seenAt(45)).toEqual(['masthead', 'masthead', 'starboard']);
    expect(seenAt(-45)).toEqual(['masthead', 'masthead', 'port']);
    expect(seenAt(180)).toEqual(['stern']);
    expect(seenAt(-150)).toEqual(['stern']);
  });

  it('carry a second masthead light from 50 m on (COLREG 23)', () => {
    expect(navigationLights(ship, 49, 10).filter((l) => l.kind === 'masthead')).toHaveLength(1);
    expect(lights.filter((l) => l.kind === 'masthead')).toHaveLength(2);
  });

  it('stand green to starboard and red to port, on the bridge deck', () => {
    expect(bridgeDeck(ship)).toEqual({ y0: 13.75, y1: 16.5, front: 28 });
    expect(lights.find((l) => l.kind === 'starboard')!.position[2]).toBeGreaterThan(0);
    expect(lights.find((l) => l.kind === 'port')!.position[2]).toBeLessThan(0);
  });
});

describe('the ship on the sea', () => {
  it('fills the asked share of the width', () => {
    const aspect = 1.6;
    const d = distanceFor(120, 0.54, aspect);
    const width = 2 * d * Math.tan(verticalField(aspect)) * aspect;
    expect(120 / width).toBeCloseTo(0.54, 5);
  });

  it('points its bow by the compass and lies where the camera looks', () => {
    const { basis, at } = shipPlace({ azimuth: 90, heading: 0, distanceM: 200 }, 120, 0, 0);
    expect(basis.slice(0, 3).map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0, 0, 1]);
    expect(basis[6]).toBeCloseTo(1); // starboard is east of a ship heading north
    expect(at[0]).toBeCloseTo(200);
    expect(inShipAxes([1, 0, 0], 0)[2]).toBeCloseTo(1);
    expect(inShipAxes([1, 0, 0], 90)[0]).toBeCloseTo(1);
  });

  it('keeps the whole ship inside every shadow map', () => {
    for (const n of [6, 12] as const) {
      const rays = skyRays(n);
      expect(rays).toHaveLength(n);
      for (const d of rays) {
        expect(Math.hypot(...d)).toBeCloseTo(1);
        const m = straightView(d, 120, 24, 30);
        for (const p of [[60, 0, 12], [-60, 30, -12], [0, 30, 12]]) {
          for (let r = 0; r < 3; r++) {
            const v = m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r];
            expect(Math.abs(v)).toBeLessThanOrEqual(1);
          }
        }
      }
    }
  });

  it('patches the sea at exact places, and says so when they are gone', () => {
    const patched = seaWithShip(SFS);
    for (const name of ['yT', 'yG', 'gP', 'gD']) expect(patched).toMatch(new RegExp(`uniform [^;]*\\b${name}\\b`));
    expect(SFS).not.toMatch(/\byT\b/);
    expect(() => seaWithShip(SFS.replace('uniform vec3 vc', 'uniform vec3 vd'))).toThrow(/shader changed/);
    expect(shipFragment(6)).toContain('i<6');
  });
});

describe('the wireframe', () => {
  it('leaves out the diagonal of a flat face and keeps a real corner', () => {
    // Two squares that meet at a right angle along x = 1.
    const points = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [1, 0, 1], [1, 1, 1]];
    const vertices = new Float32Array(points.flatMap((p) => [...p, ...Array(VERTEX_STRIDE - 3).fill(0)]));
    const indices = new Uint32Array([0, 1, 2, 0, 2, 3, 1, 4, 5, 1, 5, 2]);
    const edges = creaseEdges(vertices, indices, new Uint32Array());
    const pairs = Array.from({ length: edges.length / 2 }, (_, i) => [edges[i * 2], edges[i * 2 + 1]].sort().join('-'));
    expect(pairs).toHaveLength(7);
    expect(pairs).toContain('1-2');
    expect(pairs).not.toContain('0-2');
    expect(pairs).not.toContain('1-5');
  });
});
