// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { RawRgbaImage } from '../../src/naval/silhouetteExtractor';
import { hullOutlineCheck, maxFreeboard, measureVesselFromPhoto } from '../../src/naval/twin/twinMeasure';
import { buildDigitalTwinGlbFromMask } from '../../src/naval/twin/digitalTwinEngine';
import { prepareProfile } from '../../src/naval/inapp3d/profileReconstruction';
import { estimatePhotoView, foreshortening, projectedSpan, typicalTopHeight } from '../../src/naval/inapp3d/photoView';
import { parsePhotoViewAnswer } from '../../functions/api/v1/fleet/_photo_view_agent';
import { toCoreVisionReading } from '../../src/data/photoViewAgentClient';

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
 * The same ship photographed from its bow quarter, `deg` off the beam (weak perspective): every
 * station of the near shell moves to where it shows in such a photo, heights keep their pixel scale.
 */
function photographFromBowQuarter(side: { image: RawRgbaImage; mask: Float32Array }, deg: number, L: number, B: number) {
  const { width: W, height: H } = side.image;
  let xMin = W, xMax = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (side.mask[y * W + x] > 0.5) { xMin = Math.min(xMin, x); xMax = Math.max(xMax, x); }
  const pxPerM = (xMax - xMin + 1) / L;
  const span = projectedSpan((deg * Math.PI) / 180, L, B);
  const out = new Uint8ClampedArray(W * H * 4);
  const mask = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) { const c = i / W < 300 ? SKY : SEA; out.set([c[0], c[1], c[2], 255], i * 4); }
  const x0 = 60 - span.min * pxPerM;
  for (let k = 0; k <= (xMax - xMin + 1) * 8; k++) {
    const s = k / ((xMax - xMin + 1) * 8);
    const sx = Math.min(xMax, Math.floor(xMin + s * (xMax - xMin + 1)));
    const dx = Math.round(x0 + span.near(s) * pxPerM);
    if (dx < 0 || dx >= W) continue;
    for (let y = 0; y < H; y++) {
      if (side.mask[y * W + sx] <= 0.5) continue;
      mask[y * W + dx] = 1;
      for (let c = 0; c < 4; c++) out[(y * W + dx) * 4 + c] = side.image.rgba[(y * W + sx) * 4 + c];
    }
  }
  return { image: { width: W, height: H, rgba: out }, mask };
}

describe('photo camera angle', () => {
  it('unfolds a bow-quarter photo back into true heights; read as side-on it would be far too tall', () => {
    const L = 160, B = 24, deg = 45;
    const side = drawShip();
    const truth = measureVesselFromPhoto({ ...side, loaMeters: L, beamMeters: B, draftMeters: 8, view: { yawRad: 0, source: 'side-on', foreshortening: 1, detail: '' } });
    const angled = photographFromBowQuarter(side, deg, L, B);
    const yaw = (deg * Math.PI) / 180;
    const naive = measureVesselFromPhoto({ ...angled, loaMeters: L, beamMeters: B, draftMeters: 8, view: { yawRad: 0, source: 'side-on', foreshortening: 1, detail: '' } });
    const fixed = measureVesselFromPhoto({
      ...angled,
      loaMeters: L,
      beamMeters: B,
      draftMeters: 8,
      view: { yawRad: yaw, source: 'core-vision', foreshortening: foreshortening(yaw, L, B), detail: 'test' },
    });
    expect(naive.topHeight).toBeGreaterThan(truth.topHeight * 1.25);
    expect(Math.abs(fixed.topHeight - truth.topHeight) / truth.topHeight).toBeLessThan(0.1);
    expect(Math.abs(fixed.deckHeight - truth.deckHeight)).toBeLessThan(1.5);
  });

  it('finds the angle of a bow-quarter photo from the ship type and from the CAELUS Core reading', () => {
    const L = 160, B = 24;
    const angled = photographFromBowQuarter(drawShip(), 45, L, B);
    const prof = prepareProfile(angled.image, angled.mask, 'right', 'right', L);
    const byType = estimatePhotoView({ prof, L, B, vesselType: 'container ship' });
    expect(byType.yawRad).toBeGreaterThan((20 * Math.PI) / 180);
    expect(byType.source).toBe('ship-proportions');
    const byCore = estimatePhotoView({ prof, L, B, vesselType: null, hint: { yawDeg: 45, confidence: 0.9 } });
    expect(byCore.source).toBe('core-vision');
    expect(Math.abs((byCore.yawRad * 180) / Math.PI - 45)).toBeLessThan(10);
    const stern = estimatePhotoView({ prof, L, B, vesselType: null, hint: { yawDeg: -45, confidence: 0.9 } });
    expect(stern.yawRad).toBeLessThan(0);
    // a side-on photo stays side-on
    const sideProf = prepareProfile(drawShip().image, drawShip().mask, 'right', 'right', L);
    expect(estimatePhotoView({ prof: sideProf, L, B, vesselType: null }).yawRad).toBe(0);
  });

  it('keeps the type rules in sane ranges', () => {
    expect(typicalTopHeight(100, 'chemical tanker').kind).toBe('cargo ship');
    expect(typicalTopHeight(40, 'HSC catamaran').kind).toBe('high-speed craft');
    expect(maxFreeboard(100, 6.6, 'chemical tanker')!.capM).toBeLessThan(8);
    expect(maxFreeboard(150, 6, 'ropax ferry')).toBeNull();
    expect(maxFreeboard(150, 6, null)).toBeNull();
  });

  it('holds a main deck read too high at the freeboard a hull of that type can have, and says so', async () => {
    const ship = drawShip();
    const untyped = measureVesselFromPhoto({ ...ship, loaMeters: 120, beamMeters: 18, draftMeters: 9 });
    const tanker = measureVesselFromPhoto({ ...ship, loaMeters: 120, beamMeters: 18, draftMeters: 9, vesselType: 'chemical tanker' });
    const cap = maxFreeboard(120, 9, 'chemical tanker')!.capM;
    expect(untyped.deckHeight).toBeGreaterThan(cap);
    expect(tanker.deckHeight).toBeCloseTo(cap, 5);
    expect(tanker.deckRule?.measuredM).toBeCloseTo(untyped.deckHeight, 5);
    const built = await buildDigitalTwinGlbFromMask({ ...ship, dims: { loaMeters: 120, beamMeters: 18, draftMeters: 9 }, vesselName: 'T', imo: '9000001', segmentation: 'u2netp', vesselType: 'chemical tanker' });
    expect(built.twin.provenance.some((p) => p.source === 'naval-rule' && /main deck held at/.test(p.detail))).toBe(true);
  });

  it('flags a photo where the hull merged with the water', () => {
    const ship = drawShip();
    const ok = prepareProfile(ship.image, ship.mask, 'right', 'right', 160);
    expect(hullOutlineCheck(ok)).toBeNull();
    // keep only a short stretch of the hull in the mask: the band above the waterline is much shorter than the ship above it
    const W = ship.image.width;
    const lost = Float32Array.from(ship.mask);
    for (let y = 256; y < 300; y++) for (let x = 0; x < W; x++) if (x < 300 || x > 560) lost[y * W + x] = 0;
    for (let y = 200; y < 256; y++) for (let x = 100; x < 700; x++) lost[y * W + x] = 1;
    const bad = prepareProfile(ship.image, lost, 'right', 'right', 160);
    expect(hullOutlineCheck(bad)).not.toBeNull();
  });

  it('builds with the CAELUS Core reading and records the camera angle', async () => {
    const L = 160, B = 24;
    const angled = photographFromBowQuarter(drawShip(), 45, L, B);
    const built = await buildDigitalTwinGlbFromMask({
      ...angled,
      dims: { loaMeters: L, beamMeters: B, draftMeters: 8 },
      vesselName: 'Test',
      imo: '9000001',
      bowSide: 'right',
      segmentation: 'u2netp',
      coreReading: { bowSide: 'right', yawDeg: 45, confidence: 0.9 },
    });
    expect(built.view?.source).toBe('core-vision');
    expect(built.twin.provenance.some((p) => p.part === 'camera' && /bow quarter/.test(p.detail))).toBe(true);
  });
});

describe('CAELUS Core vision agent answers', () => {
  it('reads JSON from text or objects and maps views to a signed yaw', () => {
    expect(parsePhotoViewAnswer({ response: 'Sure: {"bow_side":"left","view":"bow-quarter","angle_deg":35,"confidence":0.8}' })).toEqual({
      bowSide: 'left', view: 'bow-quarter', yawDeg: 35, confidence: 0.8,
    });
    expect(parsePhotoViewAnswer({ response: { bow_side: 'right', view: 'stern quarter', angle_deg: 50, confidence: 0.7 } })?.yawDeg).toBe(-50);
    expect(parsePhotoViewAnswer({ response: '{"bow_side":"right","view":"side","confidence":0.9}' })?.yawDeg).toBe(0);
    expect(parsePhotoViewAnswer({ response: 'no idea' })).toBeNull();
    expect(parsePhotoViewAnswer({ response: '{"view":"aerial"}' })).toBeNull();
  });

  it('turns the endpoint answer into an engine reading, or nothing', () => {
    expect(toCoreVisionReading({ ok: true, bowSide: 'left', yawDeg: 30, confidence: 0.8 })).toEqual({ bowSide: 'left', yawDeg: 30, confidence: 0.8 });
    expect(toCoreVisionReading({ ok: false, error: 'AI_BINDING_MISSING' })).toBeNull();
    expect(toCoreVisionReading({ ok: true, bowSide: 'up', yawDeg: 'x' })).toBeNull();
  });
});
