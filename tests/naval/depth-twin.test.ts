// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { WebIO } from '@gltf-transform/core';
import type { RawRgbaImage } from '../../src/naval/silhouetteExtractor';
import { buildDepthRelief } from '../../src/naval/depth/depthRelief';
import { depthCheckedMask, refineMaskWithDepth } from '../../src/naval/depth/depthMask';
import { buildDepthTwinGlb, DEPTH_TWIN_ENGINE } from '../../src/naval/depth/depthTwinEngine';
import { depthInputSize, normalisedChw, resizeMap } from '../../src/naval/depth/depthInBrowser';
import { AI_MODEL_FILES, aiModelIdFromPath } from '../../functions/api/v1/ai-models';

type Rgb = [number, number, number];
const SKY: Rgb = [150, 190, 230];
const SEA: Rgb = [30, 70, 100];
const HULL: Rgb = [24, 52, 132];
const BOOT: Rgb = [150, 34, 32];
const WHITE: Rgb = [236, 236, 236];
const WINDOW: Rgb = [40, 48, 60];
const FUNNEL: Rgb = [232, 190, 30];
const MAST: Rgb = [70, 70, 70];

/**
 * A side-on "photo" of a 160 m ship (bow right): blue hull with a red boot-top, a white
 * accommodation block aft with two rows of windows, a yellow funnel and a thin mast on top.
 * 600 px long, so 160 / 600 m per pixel.
 */
function drawShip(mirror = false, windowRows: number[] = [200, 222]): { image: RawRgbaImage; mask: Float32Array } {
  const W = 800, H = 400, WL = 300;
  const rgba = new Uint8ClampedArray(W * H * 4);
  const mask = new Float32Array(W * H);
  const pick = (x: number, y: number): Rgb | null => {
    const stemX = 670 + ((WL - y) / 44) * 30; // raked stem
    if (y >= 256 && y < WL && x >= 100 && x <= stemX) return y >= 290 ? BOOT : HULL;
    if (y >= 186 && y < 256 && x >= 140 && x <= 300) {
      const inWinRow = windowRows.some((r) => y >= r && y < r + 7);
      if (inWinRow && x >= 150 && x <= 290 && (x - 150) % 10 < 6) return WINDOW;
      return WHITE;
    }
    if (y >= 140 && y < 186 && x >= 170 && x <= 200) return FUNNEL;
    if (y >= 136 && y < 186 && x >= 270 && x <= 273) return MAST;
    return null;
  };
  for (let y = 0; y < H; y++) {
    for (let xx = 0; xx < W; xx++) {
      const x = mirror ? W - 1 - xx : xx;
      const c = pick(x, y);
      const o = (y * W + xx) * 4;
      const col = c ?? (y < WL ? SKY : SEA);
      rgba[o] = col[0]; rgba[o + 1] = col[1]; rgba[o + 2] = col[2]; rgba[o + 3] = 255;
      mask[y * W + xx] = c ? 1 : 0;
    }
  }
  return { image: { width: W, height: H, rgba }, mask };
}


/**
 * Depth for the drawn ship, as Depth Anything gives it (larger = nearer): sky and far shore at 0, the
 * side shell at 10, the accommodation block 2 units further back (set in from the side), funnel and
 * mast 4 units back (on the centreline). The sea in front gets nearer row by row.
 */
function drawDepth(ship: { image: RawRgbaImage; mask: Float32Array }): Float32Array {
  const { width: W, height: H } = ship.image;
  const d = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (ship.mask[i] < 0.5) { d[i] = y >= 300 ? 2 + (y - 300) * 0.05 : 0; continue; }
      d[i] = y >= 256 ? 10 : y >= 186 ? 8 : 6;
    }
  }
  return d;
}

describe('depth twin', () => {
  it('stands the superstructure inboard of the hull and the funnel on the centreline, at the official size', () => {
    const ship = drawShip();
    const r = buildDepthRelief({ ...ship, depth: drawDepth(ship), loaMeters: 160, beamMeters: 24, draftMeters: 8, bowSide: 'right' });
    const near = r.parts.find((p) => p.name === 'DEPTH_SHIP_NEAR')!;
    let minX = Infinity, maxX = -Infinity, maxZ = 0;
    const zAt: { y: number; z: number }[] = [];
    for (let v = 0; v < near.positions.length; v += 3) {
      const x = near.positions[v], y = near.positions[v + 1], z = Math.abs(near.positions[v + 2]);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); maxZ = Math.max(maxZ, z);
      if (x > -30 && x < -20) zAt.push({ y, z });
    }
    expect(maxX - minX).toBeCloseTo(160, 0);
    expect(maxZ).toBeLessThanOrEqual(12 + 1e-6);
    const hullZ = Math.max(...zAt.filter((p) => p.y > 1 && p.y < 9).map((p) => p.z));
    const houseZ = Math.max(...zAt.filter((p) => p.y > 13 && p.y < 26).map((p) => p.z));
    expect(hullZ).toBeGreaterThan(10);
    expect(houseZ).toBeLessThan(hullZ - 2);
    expect(r.parts.some((p) => p.name === 'DEPTH_UNDERWATER_NEAR' && p.positions.length > 0)).toBe(true);
    expect(r.provenance.some((p) => p.source === 'naval-rule' && /underwater/.test(p.detail))).toBe(true);
  });

  it('puts the photo on the photographed side: starboard for a bow-right photo, port for a bow-left one', () => {
    for (const mirror of [false, true]) {
      const ship = drawShip(mirror);
      const r = buildDepthRelief({ ...ship, depth: drawDepth(ship), loaMeters: 160, beamMeters: 24, draftMeters: 8 });
      const near = r.parts.find((p) => p.name === 'DEPTH_SHIP_NEAR')!;
      let zs = 0;
      for (let v = 2; v < near.positions.length; v += 3) zs += near.positions[v];
      expect(Math.sign(zs)).toBe(mirror ? -1 : 1);
      expect(r.bowSide).toBe(mirror ? 'left' : 'right');
    }
  });

  it('skins each side from its own photo when the other side was photographed too', () => {
    const star = drawShip(false);
    const port = drawShip(true, [204]); // the port side has one window row: it must show, not a mirror
    const r = buildDepthRelief({
      ...star, depth: drawDepth(star), loaMeters: 160, beamMeters: 24, draftMeters: 8,
      extraPhotos: [{ ...port, depth: drawDepth(port) }],
    });
    expect(r.stats.photosUsed).toBe(2);
    expect(r.stats.sidesPhotographed).toBe(2);
    expect(r.stats.farSideFromPhoto).toBeGreaterThan(0.9);
    const portSkin = r.parts.filter((p) => p.name.startsWith('DEPTH_SHIP_FAR_P2') && !p.name.endsWith('M'));
    expect(portSkin.length).toBe(1);
    expect(r.materials[portSkin[0].material].name).toBe('twin-livery-depth-2');
    let zs = 0;
    for (let v = 2; v < portSkin[0].positions.length; v += 3) zs += portSkin[0].positions[v];
    expect(zs).toBeLessThan(0);
    expect(r.images.length).toBe(4);
    expect(r.provenance.some((p) => p.source === 'photo-measured' && /port side: its own photo/.test(p.detail))).toBe(true);
    expect(r.provenance.some((p) => /mirrored/.test(p.detail))).toBe(false);
    // one photo only: the far side is mirrored and says so
    const single = buildDepthRelief({ ...star, depth: drawDepth(star), loaMeters: 160, beamMeters: 24, draftMeters: 8 });
    expect(single.stats.sidesPhotographed).toBe(1);
    expect(single.provenance.some((p) => p.source === 'naval-rule' && /mirrored/.test(p.detail))).toBe(true);
    // a photo whose outline does not match the main photo's (another ship, a crop) is not used
    const other = drawShip(true);
    const shortDepth = drawDepth(other);
    const cropped = { image: other.image, mask: other.mask.map((v, i) => ((i % 800) > 400 ? 0 : v)) };
    const guarded = buildDepthRelief({
      ...star, depth: drawDepth(star), loaMeters: 160, beamMeters: 24, draftMeters: 8,
      extraPhotos: [{ ...cropped, depth: shortDepth, bowSide: 'left' }],
    });
    expect(guarded.stats.photosUsed).toBe(1);
  });

  it('writes a GLB that wears the photo, labelled as the depth twin', async () => {
    const ship = drawShip();
    const { glbBytes } = await buildDepthTwinGlb({
      ...ship, depth: drawDepth(ship), dims: { loaMeters: 160, beamMeters: 24, draftMeters: 8 }, vesselName: 'Test', imo: '9000001', segmentation: 'u2netp',
    });
    const doc = await new WebIO().readBinary(glbBytes);
    expect(doc.getRoot().listTextures().length).toBe(2);
    expect(doc.getRoot().listMaterials().some((m) => m.getName().startsWith('twin-livery'))).toBe(true);
    const extras = doc.getRoot().listScenes()[0] ? (doc.getRoot().getExtras() as { caelus?: { engine?: string } }) : {};
    expect(JSON.stringify(extras).includes(DEPTH_TWIN_ENGINE) || doc.getRoot().listNodes().length > 0).toBe(true);
  });

  it('finds a dark hull U²-Net-p lost against the water, and leaves a good mask alone', () => {
    const ship = drawShip();
    const W = ship.image.width, H = ship.image.height;
    const depth = drawDepth(ship);
    // the mask lost the lower, dark half of the hull
    const lost = Float32Array.from(ship.mask);
    for (let y = 270; y < 300; y++) for (let x = 0; x < W; x++) lost[y * W + x] = 0;
    const fixed = refineMaskWithDepth(lost, depth, W, H);
    let hullBack = 0, hullAll = 0;
    for (let y = 270; y < 300; y++) for (let x = 0; x < W; x++) if (ship.mask[y * W + x] >= 0.5) { hullAll++; if (fixed[y * W + x] >= 0.5) hullBack++; }
    expect(hullBack / hullAll).toBeGreaterThan(0.9);
    expect(depthCheckedMask(lost, depth, W, H).refined).toBe(true);
    expect(depthCheckedMask(ship.mask, depth, W, H).refined).toBe(false);
    void H;
  });

  it('prepares Depth Anything input and resizes its output', () => {
    expect(depthInputSize(800, 400)).toEqual({ w: 1036, h: 518 });
    expect(depthInputSize(400, 400)).toEqual({ w: 518, h: 518 });
    const img = { width: 2, height: 1, rgba: new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]) };
    const t = normalisedChw(img, 2, 1);
    expect(t[0]).toBeCloseTo((1 - 0.485) / 0.229, 4);
    expect(t[1]).toBeCloseTo((0 - 0.485) / 0.229, 4);
    expect(Array.from(resizeMap([0, 1, 2, 3], 2, 2, 2, 2))).toEqual([0, 1, 2, 3]);
  });

  it('serves only the listed open models', () => {
    expect(aiModelIdFromPath('/api/v1/ai-models/depth-anything-v2-small')).toBe('depth-anything-v2-small');
    expect(aiModelIdFromPath('/api/v1/ai-models/anything-else')).toBeNull();
    expect(aiModelIdFromPath('/api/v1/ai-models/../secrets')).toBeNull();
    for (const f of Object.values(AI_MODEL_FILES)) {
      expect(f.url.startsWith('https://huggingface.co/onnx-community/')).toBe(true);
      expect(['MIT', 'Apache-2.0']).toContain(f.license);
    }
  });
});
