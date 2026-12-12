// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { RawRgbaImage } from '../../src/naval/silhouetteExtractor';
import { buildDepthRelief } from '../../src/naval/depth/depthRelief';
import { GROUP_HULL, GROUP_POST, structureHalfBreadths } from '../../src/naval/depth/structuredRelief';

/** Deterministic noise in [-1, 1]. */
function noise(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s / 0xffffffff) * 2 - 1;
  };
}

/**
 * A side-on photo of a 160 m ship (bow right, 600 px long) and Depth Anything style depth with noise:
 * side shell at 10, a house 2 units further back, the funnel and a thin mast 4 units back.
 */
function noisyShip(amp: number): { image: RawRgbaImage; mask: Float32Array; depth: Float32Array } {
  const W = 800, H = 400, WL = 300;
  const rgba = new Uint8ClampedArray(W * H * 4);
  const mask = new Float32Array(W * H);
  const depth = new Float32Array(W * H);
  const rnd = noise(7);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const stemX = 670 + ((WL - y) / 44) * 30;
      let d = -1;
      let col: [number, number, number] = y < WL ? [150, 190, 230] : [30, 70, 100];
      if (y >= 256 && y < WL && x >= 100 && x <= stemX) { d = 10; col = [24, 52, 132]; }
      else if (y >= 186 && y < 256 && x >= 140 && x <= 300) { d = 8; col = [236, 236, 236]; }
      else if (y >= 140 && y < 186 && x >= 170 && x <= 200) { d = 6; col = [232, 190, 30]; }
      else if (y >= 136 && y < 186 && x >= 270 && x <= 273) { d = 6; col = [70, 70, 70]; }
      rgba[i * 4] = col[0]; rgba[i * 4 + 1] = col[1]; rgba[i * 4 + 2] = col[2]; rgba[i * 4 + 3] = 255;
      if (d >= 0) { mask[i] = 1; depth[i] = d + amp * rnd(); }
      else depth[i] = y >= WL ? 2 + (y - WL) * 0.05 : 0;
    }
  }
  return { image: { width: W, height: H, rgba }, mask, depth };
}

/** Distinct |z| values (rounded to 1 cm) of the near skin's vertices in an x / y window. */
function zValues(r: ReturnType<typeof buildDepthRelief>, x0: number, x1: number, y0: number, y1: number): number[] {
  const near = r.parts.find((p) => p.name === 'DEPTH_SHIP_NEAR')!;
  const out: number[] = [];
  for (let v = 0; v < near.positions.length; v += 3) {
    const x = near.positions[v], y = near.positions[v + 1];
    if (x > x0 && x < x1 && y > y0 && y < y1) out.push(Math.round(Math.abs(near.positions[v + 2]) * 100) / 100);
  }
  return out;
}
const spread = (v: number[]) => Math.max(...v) - Math.min(...v);

describe('structured depth twin', () => {
  it('builds the hull from clean waterlines and the house as flat blocks, where the raw relief is wavy', () => {
    const ship = noisyShip(0.6);
    const dims = { loaMeters: 160, beamMeters: 24, draftMeters: 8, bowSide: 'right' as const };
    const raw = buildDepthRelief({ ...ship, ...dims, structured: false });
    const st = buildDepthRelief({ ...ship, ...dims });

    // side shell amidships: one clean breadth (the full beam), not the depth noise
    const hullRaw = zValues(raw, -20, 20, 1, 9), hullSt = zValues(st, -20, 20, 1, 9);
    expect(spread(hullRaw)).toBeGreaterThan(0.3);
    expect(spread(hullSt)).toBeLessThan(0.01);
    expect(Math.max(...hullSt)).toBeCloseTo(12, 2);

    // the house face: flat, set in from the hull
    const houseSt = zValues(st, -48, -32, 14, 24);
    expect(spread(houseSt)).toBeLessThan(0.01);
    expect(houseSt[0]).toBeLessThan(12 - 2);
    expect(spread(zValues(raw, -48, -32, 14, 24))).toBeGreaterThan(0.3);

    // a few levels, the mast as a slim post, the step faces present
    expect(st.stats.structureLevels).toBeGreaterThan(0);
    expect(st.stats.structureLevels).toBeLessThanOrEqual(4);
    expect(st.stats.posts).toBeGreaterThan(0);
    expect(st.parts.some((p) => p.name === 'DEPTH_SHIP_STEPS' && p.indices.length > 0)).toBe(true);
    expect(st.provenance.some((p) => p.source === 'naval-rule' && /clean waterlines/.test(p.detail))).toBe(true);
    expect(raw.stats.structureLevels).toBe(0);
    expect(raw.parts.some((p) => p.name === 'DEPTH_SHIP_STEPS')).toBe(false);
  });

  it('snaps noisy half-breadths to a few levels, votes strays into their block and keeps masts slim', () => {
    const nx = 40, ny = 12, cx = 1, B = 20, deckRows = 3;
    const occ = new Uint8Array(nx * ny), hb = new Float32Array(nx * ny);
    const rnd = noise(3);
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        if (j < deckRows) { occ[k] = 1; hb[k] = 9.5 + rnd(); }
        else if (j < 7 && i >= 5 && i < 20) { occ[k] = 1; hb[k] = 6 + 0.4 * rnd(); } // house
        else if (j >= 7 && j < 10 && i >= 8 && i < 14) { occ[k] = 1; hb[k] = 3 + 0.4 * rnd(); } // funnel
        else if (j >= 7 && i === 30) { occ[k] = 1; hb[k] = 4; } // mast
      }
    }
    hb[5 * nx + 10] = 3.1; // one stray cell in the house that reads like the funnel
    const r = structureHalfBreadths({ occ, hb, nx, ny, cx, beam: B, deckRows });
    expect(r.group[1 * nx + 20]).toBe(GROUP_HULL);
    expect(r.levels.length).toBe(2);
    expect(r.levels[0]).toBeGreaterThan(r.levels[1]);
    const house = new Set<number>(), funnel = new Set<number>();
    for (let j = 3; j < 7; j++) for (let i = 5; i < 20; i++) house.add(r.hb[j * nx + i]);
    for (let j = 7; j < 10; j++) for (let i = 8; i < 14; i++) funnel.add(r.hb[j * nx + i]);
    expect(house.size).toBe(1);
    expect(funnel.size).toBe(1);
    expect([...house][0]).toBeGreaterThan([...funnel][0] + 2);
    expect(r.group[8 * nx + 30]).toBe(GROUP_POST);
    expect(r.hb[8 * nx + 30]).toBeLessThan(1);
    expect(r.posts).toBe(1);
  });
});
