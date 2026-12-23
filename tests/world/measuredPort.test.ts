import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { DROP_ZOOM, LOAD_ZOOM, MEASURED_PORTS, measuredPort, portDetail, portInView, portLight } from '../../src/world/layers/measuredPort';
import { QUALITY_STEPS } from '../../src/world/layers/quality';
import { KIND, SQUARE_M, cutSections, groundSquares, solidSquares, type PortManifest, type Solid } from '../../src/world/port/pack';
import { FACE, buildSolids } from '../../src/world/port/solidMesh';

const read = (unlocode: string) => {
  const folder = `public/ports/${unlocode}`;
  const manifest = JSON.parse(readFileSync(`${folder}/port.json`, 'utf8')) as PortManifest & { sha256: string };
  const packed = readFileSync(`${folder}/port.pack`);
  const raw = gunzipSync(packed);
  const numbers = cutSections(new Uint16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), manifest.sections);
  return { folder, manifest, packed, numbers };
};

describe.each(MEASURED_PORTS.map((p) => [p.unlocode, p] as const))('measured port %s', (unlocode, port) => {
  const { folder, manifest, packed, numbers } = read(unlocode);

  it('names its source, licence and survey days, and is the file it says it is', () => {
    expect(manifest.unlocode).toBe(unlocode);
    expect(manifest.source).not.toBe('');
    expect(manifest.licence).toBe('CC BY 4.0');
    expect(Date.parse(manifest.measured[0])).toBeLessThanOrEqual(Date.parse(manifest.measured[1]));
    expect(createHash('sha256').update(packed).digest('hex')).toBe(manifest.sha256);
    for (const [i, j] of manifest.photo.tiles) expect(existsSync(`${folder}/photo/${i}_${j}.webp`)).toBe(true);
    expect(existsSync(`${folder}/photo/overview.webp`)).toBe(true);
  });

  it('keeps every solid in its own square, standing up, with the point counts it declares', () => {
    let points = 0;
    solidSquares(manifest, numbers).forEach((square, k) => {
      const solids = square.read();
      expect(solids.length).toBe(manifest.solids[k]![2]);
      for (const solid of solids) {
        points += solid.x.length;
        expect(solid.x.length).toBeGreaterThanOrEqual(3);
        expect(solid.colours.length).toBe(solid.kind > KIND.stack ? solid.kind - KIND.stack : 1);
        expect(Math.max(...solid.y)).toBeGreaterThanOrEqual(solid.base);
        // Above its own foot: the survey also holds a 232 m hill.
        expect(Math.max(...solid.y) - solid.base).toBeLessThan(80);
      }
      const middle = solids[0]!.x.reduce((a, b) => a + b, 0) / solids[0]!.x.length;
      expect(Math.abs(middle - (square.i + 0.5) * SQUARE_M)).toBeLessThan(SQUARE_M);
    });
    expect(points).toBe(numbers.solidX.length);
  });

  it('has a ground whose triangles use only the points of their square', () => {
    for (const { points, index } of groundSquares(manifest, numbers)) {
      expect(index.length % 3).toBe(0);
      expect(index.reduce((a, b) => Math.max(a, b), 0)).toBeLessThan(points.length / 3);
    }
  });

  it('stands where the port is', () => {
    expect(manifest.origin.lat).toBeGreaterThan(port.south);
    expect(manifest.origin.lat).toBeLessThan(port.north);
    expect(manifest.origin.lon).toBeGreaterThan(port.west);
    expect(manifest.origin.lon).toBeLessThan(port.east);
    // The survey grid is turned a little, never stretched.
    const [e, s] = [manifest.east, manifest.south];
    expect(Math.hypot(e[0], s[0])).toBeCloseTo(1, 1);
    expect(e[0] * s[1] - e[1] * s[0]).toBeCloseTo(1, 1);
  });
});

describe('when a measured port is fetched', () => {
  const at = { lon: 176.1745, lat: -37.66 };

  it('waits for a close camera over the port', () => {
    expect(portInView({ ...at, zoom: LOAD_ZOOM - 0.1 }, null)).toBeNull();
    expect(portInView({ ...at, zoom: LOAD_ZOOM }, null)?.unlocode).toBe('NZTRG');
    expect(portInView({ lon: 26.4, lat: 40.2, zoom: 16 }, null)).toBeNull();
  });

  it('keeps it a little further out than it was fetched, then lets go', () => {
    expect(portInView({ ...at, zoom: DROP_ZOOM }, 'NZTRG')?.unlocode).toBe('NZTRG');
    expect(portInView({ ...at, zoom: DROP_ZOOM - 0.1 }, 'NZTRG')).toBeNull();
  });

  it('opens on its own view, close enough to be drawn', () => {
    for (const { unlocode, view } of MEASURED_PORTS) {
      expect(measuredPort(unlocode)?.view).toBe(view);
      expect(portInView(view, null)?.unlocode).toBe(unlocode);
    }
    expect(measuredPort('TRIST')).toBeNull();
  });
});

describe('measured port detail', () => {
  it('never asks more of a slower machine', () => {
    for (const narrow of [false, true]) {
      const steps = QUALITY_STEPS.map((step) => portDetail(step, narrow));
      steps.slice(1).forEach((next, k) => {
        expect(next.photos).toBeLessThanOrEqual(steps[k]!.photos);
        expect(next.smallFrom).toBeGreaterThanOrEqual(steps[k]!.smallFrom);
        expect(next.leavesFrom).toBeGreaterThanOrEqual(steps[k]!.leavesFrom);
      });
    }
    expect(portDetail(QUALITY_STEPS[0]!, true).photos).toBeLessThan(portDetail(QUALITY_STEPS[0]!, false).photos);
  });
});

describe('measured port light', () => {
  const noon = Date.parse('2026-12-23T00:15:00Z');
  const midnight = Date.parse('2026-12-23T12:15:00Z');
  const light = (atMs: number, look: 'day' | 'dusk' | 'night' | 'bridge') => portLight(atMs, -37.66, 176.17, look);

  it('has the real sun, high in the north over New Zealand at noon', () => {
    const { sun, day } = light(noon, 'day');
    expect(sun[1]).toBeGreaterThan(0.9);
    expect(sun[2]).toBeLessThan(0);
    expect(day).toBe(1);
  });

  it('is dark at night but can still be read, and follows a light the user asks for', () => {
    expect(light(midnight, 'night').sun[1]).toBeLessThan(0);
    expect(light(midnight, 'night').day).toBeCloseTo(0.3);
    expect(light(midnight, 'day').sun[1]).toBeGreaterThan(0.5);
    expect(light(noon, 'bridge').sun[1]).toBeLessThan(0);
  });
});

describe('building a solid', () => {
  const flat = (ring: readonly (readonly [number, number])[]) => THREE.ShapeUtils.triangulateShape(ring.map(([x, z]) => new THREE.Vector2(x, z)), []);
  const box = (x: number, kind: number, colours: number[]): Solid => ({ kind, base: 1, colours, x: [x, x + 12, x + 12, x], z: [10, 10, 16, 16], y: [9, 9, 9, 9] });
  const make = (solids: Solid[], far = solids.length) => buildSolids(solids, far, { i: 0, j: 0 }, { x: 0, z: 0 }, flat);

  it('gives a block a flat top and four upright sides', () => {
    const { position, face, index, farCount } = make([box(10, KIND.building, [0])]);
    expect(index.length).toBe(3 * (2 + 4 * 2));
    expect(farCount).toBe(index.length);
    const tops = [...face].filter((_, k) => k % 4 === 2 && face[k] === FACE.photo).length;
    expect(tops).toBe(4);
    for (let k = 1; k < position.length; k += 3) expect([1, 9]).toContain(position[k]);
  });

  it('draws every container of a stack', () => {
    expect(make([box(10, KIND.stack + 3, [0, 0, 0])]).index.length).toBe(3 * (2 + 3 * 4 * 2));
  });

  it('leaves out the wall where a building was cut at the edge of its square', () => {
    expect(make([box(0, KIND.building, [0])]).index.length).toBe(3 * (2 + 3 * 2));
  });

  it('can stop after the big ones', () => {
    const { index, farCount } = make([box(10, KIND.building, [0]), box(40, KIND.building, [0])], 1);
    expect(farCount).toBe(index.length / 2);
  });
});
