// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { WebIO } from '@gltf-transform/core';
import type { RawRgbaImage } from '../../src/naval/silhouetteExtractor';
import { measureVesselFromPhoto, STANDARD_DECK_PITCH_M, windowDeckPitch } from '../../src/naval/twin/twinMeasure';
import { buildDigitalTwinGlbFromMask, DIGITAL_TWIN_ENGINE } from '../../src/naval/twin/digitalTwinEngine';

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

const DIMS = { loaMeters: 160, beamMeters: 24, draftMeters: 8 };
const MPP = 160 / 600; // stern x = 100 … stem tip x = 700

function extents(pos: ArrayLike<number>) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let c = 0; c < 3; c++) {
    min[c] = Math.min(min[c], pos[i + c]); max[c] = Math.max(max[c], pos[i + c]);
  }
  return { min, max };
}

describe('digital twin engine', () => {
  it('measures the deck, paint, superstructure, funnel, mast and windows from the photo', () => {
    const { image, mask } = drawShip();
    const m = measureVesselFromPhoto({ image, mask, ...DIMS });
    expect(m.bowSide).toBe('right');
    expect(m.metersPerPixel).toBeCloseTo(MPP, 3);
    // main deck: 44 px of hull side above the waterline
    expect(m.deckHeight).toBeCloseTo(44 * MPP, 0);
    expect(m.topHeight).toBeCloseTo(164 * MPP, 0);

    // paint: red boot-top under a blue topside, in the photo's own colours
    expect(m.hullBands.length).toBe(2);
    const [boot, top] = m.hullBands;
    expect(boot.color[0]).toBeGreaterThan(boot.color[2] + 80);
    expect(top.color[2]).toBeGreaterThan(top.color[0] + 80);
    expect(boot.y1).toBeCloseTo(10 * MPP, 0);

    const kinds = m.blocks.map((b) => b.kind);
    expect(kinds).toContain('superstructure');
    expect(kinds).toContain('funnel');
    expect(kinds).toContain('mast');
    const house = m.blocks.find((b) => b.kind === 'superstructure')!;
    expect(house.x0).toBeCloseTo(-80 + 40 * MPP, 0);
    expect(house.x1).toBeCloseTo(-80 + 200 * MPP, 0);
    const funnel = m.blocks.find((b) => b.kind === 'funnel')!;
    expect(funnel.color[0]).toBeGreaterThan(funnel.color[2] + 100); // yellow, not white
    expect(funnel.y1).toBeCloseTo(160 * MPP, 0);
    const mast = m.blocks.find((b) => b.kind === 'mast')!;
    expect(mast.x1 - mast.x0).toBeLessThan(2);

    // 2 rows × 14 windows, all on the accommodation block
    expect(m.sides.near.windows.length).toBe(28);
    for (const w of m.sides.near.windows) {
      expect(w.x0).toBeGreaterThanOrEqual(house.x0 - 0.5);
      expect(w.x1).toBeLessThanOrEqual(house.x1 + 0.5);
    }
  });

  it('reads the same ship whichever way it faces in the photo', () => {
    const a = measureVesselFromPhoto({ ...drawShip(false), ...DIMS });
    const b = measureVesselFromPhoto({ ...drawShip(true), ...DIMS });
    expect(b.bowSide).toBe('left');
    expect(b.deckHeight).toBeCloseTo(a.deckHeight, 1);
    expect(b.blocks.map((x) => x.kind).sort()).toEqual(a.blocks.map((x) => x.kind).sort());
    const ha = a.blocks.find((x) => x.kind === 'superstructure')!;
    const hb = b.blocks.find((x) => x.kind === 'superstructure')!;
    expect(hb.x0).toBeCloseTo(ha.x0, 0); // accommodation stays aft (−X), bow at +X
  });

  it('writes a multi-part GLB at the official dimensions with real colours and a turnable radar', async () => {
    const { image, mask } = drawShip();
    const out = buildDigitalTwinGlbFromMask({ image, mask, dims: DIMS, vesselName: 'TEST TWIN', imo: '1234567', segmentation: 'u2netp' });
    expect(out.bowSide).toBe('right');
    const doc = await new WebIO().readBinary(out.glbBytes);
    const root = doc.getRoot();
    const nodes = new Map(root.listNodes().map((n) => [n.getName(), n]));
    for (const name of ['TWIN_HULL', 'TWIN_SUPERSTRUCTURE', 'TWIN_GLASS', 'TWIN_RADAR_SCANNER']) {
      expect(nodes.has(name), name).toBe(true);
    }
    // the scanner pivots about its own mast: the node carries the translation, its mesh is local
    const radar = nodes.get('TWIN_RADAR_SCANNER')!;
    expect(radar.getTranslation()[1]).toBeGreaterThan(30 * MPP + 0);
    const radarPos = radar.getMesh()!.listPrimitives()[0].getAttribute('POSITION')!.getArray()!;
    const re = extents(radarPos);
    expect(Math.abs(re.min[0] + re.max[0]) / 2).toBeLessThan(0.5);

    // whole ship: official LOA and draft, never wider than the official beam
    const all: number[] = [];
    for (const n of root.listNodes()) {
      const mesh = n.getMesh();
      if (!mesh) continue;
      const t = n.getTranslation();
      for (const prim of mesh.listPrimitives()) {
        const p = prim.getAttribute('POSITION')!.getArray()!;
        for (let i = 0; i < p.length; i += 3) all.push(p[i] + t[0], p[i + 1] + t[1], p[i + 2] + t[2]);
        expect(prim.getAttribute('COLOR_0'), `${n.getName()} has vertex colours`).toBeTruthy();
        expect(prim.getAttribute('NORMAL')).toBeTruthy();
      }
    }
    const { min, max } = extents(all);
    expect(min[0]).toBeCloseTo(-80, 0);
    expect(max[0]).toBeCloseTo(80, 0);
    expect(min[1]).toBeCloseTo(-8, 0);
    expect(max[2]).toBeLessThanOrEqual(12.0001);
    expect(min[2]).toBeGreaterThanOrEqual(-12.0001);

    // the hull wears the photo's blue, not a stock grey
    const hullCol = nodes.get('TWIN_HULL')!.getMesh()!.listPrimitives()[0].getAttribute('COLOR_0')!;
    const hc = hullCol.getArray()!;
    const comps = hullCol.getElementSize();
    let blue = 0;
    for (let i = 0; i < hc.length; i += comps) if (hc[i + 2] > hc[i] + 0.2) blue++;
    expect(blue).toBeGreaterThan(hc.length / comps / 5);

    const mats = root.listMaterials().map((m) => m.getName());
    expect(mats).toEqual(expect.arrayContaining(['twin-paint', 'twin-glass', 'twin-metal']));
    const extras = root.listScenes()[0].listChildren()[0].getExtras() as { caelus?: { engine?: string; provenance?: unknown[] } };
    const caelus = extras.caelus ?? (doc.getRoot().getExtras() as { caelus?: { engine?: string } }).caelus;
    expect(caelus?.engine).toBe(DIGITAL_TWIN_ENGINE);
  });

  it('rescales heights when the window decks stand further apart than any real deck pitch', () => {
    // four window decks 16 px apart: 4.3 m at the length scale, so the photo was taken at an angle
    const rows = [190, 206, 222, 238];
    const plain = measureVesselFromPhoto({ ...drawShip(false, rows), ...DIMS });
    expect(plain.heightCalibration).toBeDefined();
    const hc = plain.heightCalibration!;
    expect(hc.decks).toBe(4);
    expect(hc.measuredPitchM).toBeCloseTo(16 * MPP, 1);
    expect(hc.factor).toBeCloseTo(STANDARD_DECK_PITCH_M / (16 * MPP), 1);
    // every height shrinks by the same factor; the length stays the official LOA
    expect(plain.deckHeight).toBeCloseTo(44 * MPP * hc.factor, 0);
    expect(plain.topHeight).toBeCloseTo(164 * MPP * hc.factor, 0);
    expect(plain.metersPerPixel).toBeCloseTo(MPP, 3);
    const { twin } = buildDigitalTwinGlbFromMask({ ...drawShip(false, rows), dims: DIMS, vesselName: 'x', imo: '1234567', segmentation: 'u2netp' });
    expect(twin.provenance.some((p) => p.part === 'heights' && p.source === 'naval-rule')).toBe(true);
  });

  it('leaves heights alone without regular window decks or when they are a normal deck apart', () => {
    expect(measureVesselFromPhoto({ ...drawShip(), ...DIMS }).heightCalibration).toBeUndefined();
    const deck = (y: number, n = 5) => Array.from({ length: n }, (_, i) => ({ x0: i * 3, x1: i * 3 + 1.5, y0: y - 0.5, y1: y + 0.5 }));
    expect(windowDeckPitch([...deck(10), ...deck(13), ...deck(16)])!.pitch).toBeCloseTo(3, 5);
    // a deck without windows (double gap) is skipped, irregular stacks are not trusted
    expect(windowDeckPitch([...deck(10), ...deck(14), ...deck(22), ...deck(26)])!.pitch).toBeCloseTo(4, 5);
    expect(windowDeckPitch([...deck(10), ...deck(13), ...deck(17.5)])).toBeNull();
    expect(windowDeckPitch([...deck(10), ...deck(14)])).toBeNull();
    expect(windowDeckPitch([...deck(10, 2), ...deck(14, 2), ...deck(18, 2)])).toBeNull();
  });

  it('labels every part with where it came from', () => {
    const { image, mask } = drawShip();
    const { twin } = buildDigitalTwinGlbFromMask({ image, mask, dims: DIMS, vesselName: 'x', imo: '1234567', segmentation: 'u2netp' });
    const sources = new Set(twin.provenance.map((p) => p.source));
    expect(sources.has('official-record')).toBe(true);
    expect(sources.has('photo-measured')).toBe(true);
    expect(sources.has('naval-rule')).toBe(true);
    for (const p of twin.provenance) {
      expect(['official-record', 'photo-measured', 'naval-rule']).toContain(p.source);
      expect(p.detail.length).toBeGreaterThan(3);
    }
  });
});
