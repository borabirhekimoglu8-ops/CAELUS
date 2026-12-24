// @vitest-environment node
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildShip, type ShipModel } from '../../src/naval/shipyard';
import { shipToGlb, type EncodeImage } from '../../src/naval/shipyard/glb';

const encode: EncodeImage = async ({ width, height, rgba }, solid) => {
  const raw = sharp(Buffer.from(rgba), { raw: { width, height, channels: 4 } });
  return solid
    ? { bytes: new Uint8Array(await raw.removeAlpha().jpeg({ quality: 92 }).toBuffer()), mimeType: 'image/jpeg' }
    : { bytes: new Uint8Array(await raw.png().toBuffer()), mimeType: 'image/png' };
};

describe('CAELUS Shipyard GLB', () => {
  let ship: ShipModel;
  let glb: Uint8Array;
  beforeAll(async () => {
    const { data, info } = await sharp(path.resolve('tests/fixtures/shipyard/foto-eckero.jpg')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const built = buildShip({
      width: info.width, height: info.height, rgba: new Uint8ClampedArray(data),
      kind: 'passenger', bowTo: 'left',
      particulars: { lengthM: 121.1, beamM: 24.5, draftM: 5.25, grossTonnage: 12358 },
      waterline: { bowX: 213, bowY: 483, sternX: 884, sternY: 481 }, corner: { x: 365, y: 372 },
    });
    if (!built.ok) throw new Error(built.reason);
    ship = built.ship;
    glb = await shipToGlb(ship, 'ECKERÖ', encode);
  }, 60_000);

  it('holds every triangle of the ship at its true size, with sound numbers', async () => {
    const doc = await new NodeIO().readBinary(glb);
    let triangles = 0;
    let [minX, maxX] = [Infinity, -Infinity];
    for (const mesh of doc.getRoot().listMeshes()) {
      for (const part of mesh.listPrimitives()) {
        const position = part.getAttribute('POSITION')!;
        const order = part.getIndices()!.getArray() as Uint32Array;
        triangles += order.length / 3;
        expect(order.reduce((a, b) => Math.max(a, b), 0)).toBe(position.getCount() - 1);
        const [low, high] = [position.getMin([]), position.getMax([])];
        minX = Math.min(minX, low[0]);
        maxX = Math.max(maxX, high[0]);
        for (const name of ['POSITION', 'NORMAL', 'COLOR_0', 'TEXCOORD_0']) {
          const attribute = part.getAttribute(name)!;
          expect(attribute.getCount()).toBe(position.getCount());
          expect(attribute.getArray()!.every(Number.isFinite)).toBe(true);
        }
        const n = part.getAttribute('NORMAL')!.getArray()!;
        for (let i = 0; i < n.length; i += 3) expect(Math.abs(Math.hypot(n[i], n[i + 1], n[i + 2]) - 1)).toBeLessThan(5e-4);
      }
    }
    expect(triangles).toBe((ship.indices.length + ship.cardIndices.length) / 3);
    expect(maxX - minX).toBeGreaterThan(115);
    expect(maxX - minX).toBeLessThan(127);
  });

  it('says in its material names what was measured and what was estimated', async () => {
    const { json } = await new NodeIO().binaryToJSON(glb);
    expect(json.materials!.map((m) => m.name)).toEqual([
      'Photo, near side', 'Photo, mirrored on the far side', 'Windows, estimated', 'Railings, estimated', 'Masts, photo', 'Paint',
    ]);
    expect(json.materials!.filter((m) => m.alphaMode === 'MASK').map((m) => m.name)).toEqual(['Railings, estimated', 'Masts, photo']);
    // The railing pattern has to repeat along the deck; the photo must not.
    expect(json.textures!.map((t) => json.samplers![t.sampler!].wrapS)).toEqual([33071, 33071, 10497, 10497, 33071]);
    expect(json.extras).toMatchObject({ lengthM: 121.1, beamM: 24.5, proof: ship.proof.verdict });
  });

  it('keeps to the rules of the format: aligned views, bounds that match, no stray bytes', async () => {
    const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
    expect(view.getUint32(0, true)).toBe(0x46546c67);
    expect(view.getUint32(8, true)).toBe(glb.byteLength);
    const { json } = await new NodeIO().binaryToJSON(glb);
    const size = json.buffers![0].byteLength;
    for (const v of json.bufferViews!) {
      expect((v.byteOffset ?? 0) % 4).toBe(0);
      expect((v.byteOffset ?? 0) + v.byteLength).toBeLessThanOrEqual(size);
    }
    const width = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 } as Record<string, number>;
    for (const a of json.accessors!) expect(json.bufferViews![a.bufferView!].byteLength).toBe(a.count * width[a.type] * 4);
  });
});
