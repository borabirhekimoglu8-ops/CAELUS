// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { WebIO } from '@gltf-transform/core';
import type { RawRgbaImage } from '../../src/naval/silhouetteExtractor';
import { reconstructVesselFromProfile } from '../../src/naval/inapp3d/profileReconstruction';
import { buildVesselGlbFromMask } from '../../src/naval/inapp3d/photoTo3dEngine';
import { runU2netSession, u2netInputTensorData } from '../../src/naval/inapp3d/u2netSegmenter';

/** A side-on "photo": sky, sea, a hull with a raked stem on the right, accommodation aft and a mast. */
function drawShip(mirror = false): { image: RawRgbaImage; mask: Float32Array } {
  const W = 640, H = 360, WL = 250;
  const rgba = new Uint8ClampedArray(W * H * 4);
  const mask = new Float32Array(W * H);
  const inShip = (x: number, y: number): 0 | 1 | 2 | 3 => {
    // hull: stern transom at x=80, raked stem from (530,250) to (560,200)
    const stemX = 530 + ((250 - y) / 50) * 30;
    if (y >= 200 && y < WL && x >= 80 && x <= stemX) return 1;
    if (y >= 140 && y < 200 && x >= 110 && x <= 250) return 2; // accommodation block
    if (y >= 80 && y < 140 && x >= 200 && x <= 206) return 3; // mast
    return 0;
  };
  for (let y = 0; y < H; y++) {
    for (let xx = 0; xx < W; xx++) {
      const x = mirror ? W - 1 - xx : xx;
      const k = inShip(x, y);
      const o = (y * W + xx) * 4;
      let c: [number, number, number];
      if (k === 1) c = y > 238 ? [150, 30, 30] : [20, 40, 120];
      else if (k === 2) c = [235, 235, 235];
      else if (k === 3) c = [60, 60, 60];
      else if (y < WL) c = [150, 190, 230];
      else c = [30, 70, 100];
      rgba[o] = c[0]; rgba[o + 1] = c[1]; rgba[o + 2] = c[2]; rgba[o + 3] = 255;
      mask[y * W + xx] = k ? 1 : 0;
    }
  }
  return { image: { width: W, height: H, rgba }, mask };
}

function extents(pos: Float32Array) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let c = 0; c < 3; c++) {
    min[c] = Math.min(min[c], pos[i + c]); max[c] = Math.max(max[c], pos[i + c]);
  }
  return { min, max };
}

describe('in-app photo → 3D engine', () => {
  it('builds a model whose side view is the photo silhouette at the official dimensions', () => {
    const { image, mask } = drawShip();
    const m = reconstructVesselFromProfile({ image, mask, loaMeters: 200, beamMeters: 30, draftMeters: 8 });
    const { min, max } = extents(m.positions);
    expect(m.stats.bowSide).toBe('right');
    expect(min[0]).toBeCloseTo(-100, 0);
    expect(max[0]).toBeCloseTo(100, 0);
    expect(min[1]).toBeCloseTo(-8, 1); // official draft below the waterline
    const mpp = 200 / 481;
    expect(max[1]).toBeGreaterThan((250 - 80) * mpp - 2); // mast top
    expect(max[1]).toBeLessThan((250 - 80) * mpp + 2);
    expect(max[2]).toBeLessThanOrEqual(15.0001); // never wider than the official beam
    expect(max[2]).toBeGreaterThan(14); // full beam amidships
    expect(min[2]).toBeCloseTo(-max[2], 5);

    // the mast stays a thin spar, not a full-beam slab
    let mastHalfWidth = 0;
    for (let i = 0; i < m.positions.length; i += 3) {
      if (m.positions[i + 1] > (250 - 130) * mpp) mastHalfWidth = Math.max(mastHalfWidth, Math.abs(m.positions[i + 2]));
    }
    expect(mastHalfWidth).toBeLessThan(2.5);

    // the bow is fine, the stern full: compare widths near each end at deck height
    const widthNear = (x0: number) => {
      let w = 0;
      for (let i = 0; i < m.positions.length; i += 3) {
        if (Math.abs(m.positions[i] - x0) < 2 && m.positions[i + 1] > 2 && m.positions[i + 1] < 15) w = Math.max(w, m.positions[i + 2]);
      }
      return w;
    };
    expect(widthNear(-92)).toBeGreaterThan(10);
    expect(widthNear(92)).toBeLessThan(4);

    // every UV is inside the photo texture
    for (const v of m.uvs) expect(v >= 0 && v <= 1).toBe(true);
    expect(m.indices.length / 3).toBe(m.stats.triangleCount);
    for (const ix of m.indices) expect(ix).toBeLessThan(m.positions.length / 3);
  });

  it('puts the bow at +X whichever way the ship faces in the photo', () => {
    const a = drawShip(false);
    const b = drawShip(true);
    const ma = reconstructVesselFromProfile({ ...a, loaMeters: 200, beamMeters: 30, draftMeters: 8 });
    const mb = reconstructVesselFromProfile({ ...b, loaMeters: 200, beamMeters: 30, draftMeters: 8 });
    expect(mb.stats.bowSide).toBe('left');
    const mastX = (p: Float32Array) => {
      let s = 0, n = 0;
      for (let i = 0; i < p.length; i += 3) if (p[i + 1] > 50) { s += p[i]; n++; }
      return s / n;
    };
    expect(mastX(ma.positions)).toBeLessThan(0); // mast aft of midships, as in the photo
    expect(Math.abs(mastX(ma.positions) - mastX(mb.positions))).toBeLessThan(2);
    // a manual correction flips it back
    const mc = reconstructVesselFromProfile({ ...b, loaMeters: 200, beamMeters: 30, draftMeters: 8, bowSide: 'right' });
    expect(mastX(mc.positions)).toBeGreaterThan(0);
  });

  it("textures the far side from a photo of the ship's other side", () => {
    const side = drawShip(false);
    const other = drawShip(true); // the other side: bow on the left
    const m = reconstructVesselFromProfile({ ...side, loaMeters: 200, beamMeters: 30, draftMeters: 8, otherSide: other });
    expect(m.stats.otherSideUsed).toBe(true);
    const half = m.positions.length / 3 / 2;
    // the atlas holds both photos; far-side UVs land in the lower half
    let farInLower = 0;
    for (let k = half; k < half * 2; k++) if (m.uvs[k * 2 + 1] >= 0.5) farInLower++;
    expect(farInLower / half).toBeGreaterThan(0.95);
    // a far-side vertex samples the same ship point: compare colours of mast-top front vs back
    const tex = m.texture;
    const colourAt = (u: number, v: number) => {
      const x = Math.min(tex.width - 1, Math.floor(u * tex.width));
      const y = Math.min(tex.height - 1, Math.floor(v * tex.height));
      const o = (y * tex.width + x) * 4;
      return [tex.rgba[o], tex.rgba[o + 1], tex.rgba[o + 2]];
    };
    let checked = 0;
    for (let k = 0; k < half; k += 97) {
      const y = m.positions[k * 3 + 1];
      if (y < 1 || y > 60) continue;
      const a = colourAt(m.uvs[k * 2], m.uvs[k * 2 + 1]);
      const b = colourAt(m.uvs[(k + half) * 2], m.uvs[(k + half) * 2 + 1]);
      expect(Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])).toBeLessThan(120);
      checked++;
    }
    expect(checked).toBeGreaterThan(20);
  });

  it('refuses a photo with no vessel in it', () => {
    const { image } = drawShip();
    expect(() =>
      reconstructVesselFromProfile({ image, mask: new Float32Array(image.width * image.height), loaMeters: 100, beamMeters: 15, draftMeters: 5 })
    ).toThrow('NO_VESSEL_IN_PHOTO');
  });

  it('writes a valid textured GLB with the photo embedded', async () => {
    const { image, mask } = drawShip();
    const { glbBytes, stats } = await buildVesselGlbFromMask({
      image, mask, dims: { loaMeters: 200, beamMeters: 30, draftMeters: 8 }, vesselName: 'Test', imo: '9208679', segmentation: 'u2netp',
    });
    const doc = await new WebIO().readBinary(glbBytes);
    const root = doc.getRoot();
    const prim = root.listMeshes()[0].listPrimitives()[0];
    expect(prim.getAttribute('POSITION')!.getCount()).toBe(stats.vertexCount);
    expect(prim.getAttribute('TEXCOORD_0')).not.toBeNull();
    expect(prim.getIndices()!.getCount() / 3).toBe(stats.triangleCount);
    const tex = prim.getMaterial()!.getBaseColorTexture()!;
    expect(tex.getMimeType()).toBe('image/png');
    expect(tex.getImage()!.byteLength).toBeGreaterThan(1000);
    expect((root.getExtras() as { caelus?: { engine?: string } }).caelus?.engine).toBe('caelus-inapp-u2net-profile-v1');
  });

  it('segments the ship with the bundled U²-Net model', async () => {
    const ort = await import('onnxruntime-web');
    ort.env.wasm.numThreads = 1;
    const model = readFileSync(path.resolve(__dirname, '../../public/models/u2netp.onnx'));
    const session = await ort.InferenceSession.create(model);
    const { image, mask: truth } = drawShip();
    expect(u2netInputTensorData(image).length).toBe(3 * 320 * 320);
    const mask = await runU2netSession(ort as never, session as never, image);
    let inShip = 0, nShip = 0, inSky = 0, nSky = 0;
    for (let i = 0; i < mask.length; i++) {
      const y = Math.floor(i / image.width);
      if (truth[i]) { inShip += mask[i]; nShip++; } else if (y < 60) { inSky += mask[i]; nSky++; }
    }
    expect(inShip / nShip).toBeGreaterThan(0.6);
    expect(inSky / nSky).toBeLessThan(0.2);
  }, 60_000);
});
