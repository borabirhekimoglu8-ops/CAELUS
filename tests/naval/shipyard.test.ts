// @vitest-environment node
import { createHash } from 'node:crypto';
import path from 'node:path';
import sharp from 'sharp';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { buildShip, type BuildResult, type ShipModel } from '../../src/naval/shipyard';
import { buildShipOffPage } from '../../src/naval/shipyard/client';
import { VERTEX_STRIDE } from '../../src/naval/shipyard/mesh';
import { segmentShip } from '../../src/naval/shipyard/segment';
import type { ShipyardInput } from '../../src/naval/shipyard/types';

/** Photos and authors: tests/fixtures/shipyard/CREDITS.md. Particulars: Wikidata and the ships' AIS messages. */
async function photo(name: string) {
  const file = path.resolve(process.cwd(), 'tests/fixtures/shipyard', name);
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, rgba: new Uint8ClampedArray(data) };
}

const ECKERO = {
  kind: 'passenger',
  bowTo: 'left',
  particulars: { lengthM: 121.1, beamM: 24.5, draftM: 5.25, grossTonnage: 12358 },
  waterline: { bowX: 213, bowY: 483, sternX: 884, sternY: 481 },
  corner: { x: 365, y: 372 },
} as const;

const OTSO = {
  kind: 'service',
  bowTo: 'left',
  particulars: { lengthM: 98.6, beamM: 24.2, draftM: 8, grossTonnage: 7066 },
  waterline: {
    bowX: 160,
    bowY: 504,
    sternX: 832,
    sternY: 499,
    add: [[790, 468, 5], [810, 468, 5], [830, 470, 5], [845, 478, 5], [770, 466, 4]],
  },
  corner: { x: 412, y: 400 },
} as const;

const built = (r: BuildResult): ShipModel => {
  if (!r.ok) throw new Error(r.reason);
  return r.ship;
};
const digest = (s: ShipModel) =>
  [s.vertices, s.indices, s.cardVertices, s.texture.near, s.texture.far]
    .map((a) => createHash('sha256').update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest('hex'))
    .join();

describe('CAELUS Shipyard', () => {
  let eckeroInput: ShipyardInput;
  let eckero: ShipModel;
  let otso: ShipModel;

  beforeAll(async () => {
    eckeroInput = { ...(await photo('foto-eckero.jpg')), ...ECKERO };
    eckero = built(buildShip(eckeroInput));
    otso = built(buildShip({ ...(await photo('foto-otso.jpg')), ...OTSO }));
  }, 60_000);

  it('cuts each ship out of its photo', () => {
    const area = (s: ShipModel) => s.mask.reduce((a, b) => a + b, 0);
    expect(area(eckero)).toBeGreaterThan(84_000);
    expect(area(eckero)).toBeLessThan(90_000);
    expect(area(otso)).toBeGreaterThan(115_000);
    expect(area(otso)).toBeLessThan(124_000);
    // Sky above, water below and the empty columns at the rim stay out.
    const at = (s: ShipModel, x: number, y: number) => s.mask[y * s.texture.width + x];
    expect(at(eckero, 500, 40)).toBe(0);
    expect(at(eckero, 500, 600)).toBe(0);
    expect(at(eckero, 20, 470)).toBe(0);
    expect(at(eckero, 500, 460)).toBe(1);
  });

  it('measures angle, side, decks and boats', () => {
    expect(eckero.measured.cameraAngleDeg).toBeCloseTo(26, 0);
    expect(eckero.measured.bowHeightM).toBeCloseTo(11.1, 1);
    expect(eckero.measured.deckCount).toBe(4);
    expect(eckero.measured.lifeboatCount).toBe(3);
    expect(otso.measured.cameraAngleDeg).toBeCloseTo(48, 0);
    // An icebreaker's high bow and low working deck.
    expect(otso.measured.bowHeightM).toBeGreaterThan(otso.measured.sternHeightM * 2);
    expect(otso.measured.lifeboatCount).toBe(0);
  });

  it('holds volume and tonnage against the record, and says how well', () => {
    expect(eckero.proof).toMatchObject({ length: 'holds', fullness: 'holds', tonnage: 'roughly', verdict: 'roughly' });
    expect(eckero.proof.tonnageGap).toBeCloseTo(0.16, 2);
    expect(eckero.proof.underwaterVolumeM3).toBeCloseTo(7931, -1);
    expect(otso.proof).toMatchObject({ length: 'holds', fullness: 'holds', tonnage: 'roughly', verdict: 'roughly' });
    expect(otso.proof.tonnageGap).toBeCloseTo(0.19, 2);
  });

  it('refuses a photo held against another ship’s record', () => {
    // JATULI, a 250 m cargo ship.
    const particulars = { lengthM: 250, beamM: 44, draftM: 14.9, grossTonnage: 63_000 };
    expect(built(buildShip({ ...eckeroInput, kind: 'cargo', particulars })).proof.verdict).toBe('fails');
  });

  it('calls a ship without an official tonnage unverified', () => {
    const particulars = { ...ECKERO.particulars, grossTonnage: null };
    expect(built(buildShip({ ...eckeroInput, particulars })).proof).toMatchObject({ verdict: 'unverified', tonnageGap: null });
  });

  it('gives a reason when the stern is outside the picture', async () => {
    const sisu = await photo('foto-sisu.jpg');
    expect(segmentShip(sisu, { bowX: 40, bowY: 466, sternX: 958, sternY: 474 })).toEqual({ ok: false, reason: 'end-out-of-frame' });
  });

  it('builds the same ship from the same photo every time', () => {
    expect(digest(built(buildShip(eckeroInput)))).toBe(digest(eckero));
  });

  it('makes a sound mesh: real numbers, indices in range, unit normals, inside the official box', () => {
    for (const [s, p] of [[eckero, ECKERO.particulars], [otso, OTSO.particulars]] as const) {
      const n = s.vertices.length / VERTEX_STRIDE;
      expect(s.vertices.every(Number.isFinite)).toBe(true);
      expect(s.cardVertices.every(Number.isFinite)).toBe(true);
      expect(s.indices.every((i) => i < n)).toBe(true);
      let widest = 0;
      let longest = 0;
      let worstNormal = 0;
      for (let v = 0; v < s.vertices.length; v += VERTEX_STRIDE) {
        longest = Math.max(longest, Math.abs(s.vertices[v]));
        widest = Math.max(widest, Math.abs(s.vertices[v + 2]));
        worstNormal = Math.max(worstNormal, Math.abs(Math.hypot(s.vertices[v + 3], s.vertices[v + 4], s.vertices[v + 5]) - 1));
      }
      expect(longest).toBeLessThanOrEqual(p.lengthM / 2 + 0.01);
      expect(widest).toBeLessThanOrEqual(p.beamM / 2 + 1);
      expect(worstNormal).toBeLessThan(0.02);
    }
  });

  it('works on the page when there is no worker or the worker breaks, and never calls the network', async () => {
    const net = vi.fn();
    vi.stubGlobal('fetch', net);
    const noWorker = await buildShipOffPage(eckeroInput, () => {
      throw new Error('no worker');
    });
    const terminate = vi.fn();
    const broken = await buildShipOffPage(eckeroInput, () => {
      const w = { onmessage: null, onerror: null as ((e: ErrorEvent) => void) | null, terminate, postMessage: () => setTimeout(() => w.onerror?.({} as ErrorEvent), 0) };
      return w as unknown as Worker;
    });
    vi.unstubAllGlobals();
    expect(digest(built(noWorker))).toBe(digest(eckero));
    expect(digest(built(broken))).toBe(digest(eckero));
    expect(terminate).toHaveBeenCalledOnce();
    expect(net).not.toHaveBeenCalled();
  }, 30_000);
});
