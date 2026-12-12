// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { chooseBow, fitGenerativeShipGlb, parseGlb, scenePositions, writeGlb } from '../../src/naval/gen3d/generativeGlbFit';
import {
  MIN_PROFILE_AGREEMENT,
  matchProfiles,
  meshSideProfile,
  photoSideProfile,
  profileAgreement,
} from '../../src/naval/gen3d/photoProfileCheck';

const W = 400, H = 200, X0 = 50, X1 = 349, YWL = 150;

/** Side-view mask of a ship with its superstructure aft and a raked bow; a mast spike amidships. */
function shipMask(bowRight: boolean): Float32Array {
  const mask = new Float32Array(W * H);
  for (let x = X0; x <= X1; x++) {
    const t = (x - X0) / (X1 - X0);
    const ts = bowRight ? t : 1 - t; // 0 stern .. 1 bow
    const h = ts > 0.05 && ts < 0.25 ? 90 : 40;
    const bottom = ts > 0.9 ? YWL - Math.round(((ts - 0.9) / 0.1) * 30) : YWL;
    for (let y = YWL - h; y < bottom; y++) mask[y * W + x] = 0.95;
  }
  for (let y = 20; y < YWL - 40; y++) mask[y * W + 200] = 0.95;
  return mask;
}

function binOf(mask: Float32Array): Uint8Array {
  return Uint8Array.from(mask, (v) => (v >= 0.5 ? 1 : 0));
}

/** Generated-model points: superstructure aft (low along when bowAtHigh), optionally a narrower bow in plan. */
function shipPoints(bowAtHigh: boolean, narrowBow = true): number[] {
  const pts: number[] = [];
  for (let i = 0; i <= 60; i++) {
    const t = i / 60;
    const half = 0.2 * (narrowBow && t > 0.7 ? Math.max(0.02, (1 - t) / 0.3) : 1);
    for (let j = 0; j <= 6; j++) {
      const y = (j / 6) * 0.3 * (t > 0.05 && t < 0.25 ? 1 : 0.45);
      for (const z of [-half, half]) pts.push((t - 0.5) * (bowAtHigh ? 1 : -1), y, z);
    }
  }
  return pts;
}

function spherePoints(): number[] {
  const pts: number[] = [];
  for (let i = 0; i < 40; i++) for (let j = 0; j <= 40; j++) {
    const u = -1 + (2 * j) / 40, th = (2 * Math.PI * i) / 40, r = Math.sqrt(1 - u * u);
    pts.push(0.5 * r * Math.cos(th), 0.5 * u, 0.5 * r * Math.sin(th));
  }
  return pts;
}

function glbFromPoints(pts: number[]): Uint8Array<ArrayBuffer> {
  const pos = Float32Array.from(pts);
  const count = pos.length / 3;
  const idx = new Uint32Array(Math.floor(count / 3) * 3).map((_, i) => i);
  const bin = new Uint8Array(pos.byteLength + idx.byteLength);
  bin.set(new Uint8Array(pos.buffer), 0);
  bin.set(new Uint8Array(idx.buffer), pos.byteLength);
  return writeGlb(
    {
      asset: { version: '2.0', generator: 'test' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 } as never] }],
      buffers: [{ byteLength: bin.byteLength }],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: pos.byteLength },
        { buffer: 0, byteOffset: pos.byteLength, byteLength: idx.byteLength },
      ],
      accessors: [
        { bufferView: 0, componentType: 5126, count, type: 'VEC3' } as never,
        { bufferView: 1, componentType: 5125, count: idx.length, type: 'SCALAR' } as never,
      ],
    },
    bin
  );
}

function profileOf(pts: number[]): Float32Array {
  const along: number[] = [], up: number[] = [];
  for (let i = 0; i < pts.length; i += 3) { along.push(pts[i]); up.push(pts[i + 1]); }
  return meshSideProfile(along, up);
}

/** Top height of the fitted model near its stern (x < −L/4) and near its bow (x > L/4). */
function endTops(glb: Uint8Array, L: number) {
  const { json, bin } = parseGlb(glb);
  const p = scenePositions(json, bin);
  let aft = 0, fwd = 0;
  for (let i = 0; i < p.length; i += 3) {
    if (p[i] < -L / 4) aft = Math.max(aft, p[i + 1]);
    if (p[i] > L / 4) fwd = Math.max(fwd, p[i + 1]);
  }
  return { aft, fwd };
}

describe('photo side-profile check', () => {
  it('reads the photo outline left to right and ignores a thin mast', () => {
    const prof = photoSideProfile({ bin: binOf(shipMask(true)), width: W, xMin: X0, xMax: X1, yWL: YWL });
    expect(prof).toHaveLength(48);
    expect(Math.min(...prof.slice(4, 11))).toBeGreaterThan(0.95); // superstructure on the left (stern left)
    expect(Math.max(...prof.slice(22, 27))).toBeLessThan(0.5); // the mast at x=200 (station 24) does not show
  });

  it('matches a generated ship to its photo the right way round, and only that way', () => {
    const right = photoSideProfile({ bin: binOf(shipMask(true)), width: W, xMin: X0, xMax: X1, yWL: YWL });
    const left = photoSideProfile({ bin: binOf(shipMask(false)), width: W, xMin: X0, xMax: X1, yWL: YWL });
    const gen = profileOf(shipPoints(true)); // bow at the high end of along
    const m = matchProfiles(gen, right);
    expect(m.direction).toBe(1);
    expect(m.best).toBeGreaterThan(0.9);
    expect(matchProfiles(gen, left).direction).toBe(-1);
    expect(profileAgreement(gen, gen)).toBeCloseTo(1, 6);
  });

  it('scores a ball or a tower well below the bar for a ship photo', () => {
    const photo = photoSideProfile({ bin: binOf(shipMask(true)), width: W, xMin: X0, xMax: X1, yWL: YWL });
    expect(matchProfiles(profileOf(spherePoints()), photo).best).toBeLessThan(MIN_PROFILE_AGREEMENT);
    const tower: number[] = [];
    for (let i = 0; i <= 60; i++) for (let j = 0; j <= 6; j++) tower.push(i / 60, (j / 6) * (Math.abs(i / 60 - 0.5) < 0.1 ? 1 : 0.1), 0);
    expect(matchProfiles(profileOf(tower), photo).best).toBeLessThan(0.4);
  });

  it('fills gaps of a coarse mesh instead of reading them as zero height', () => {
    const prof = profileOf(shipPoints(true));
    expect(Math.min(...prof)).toBeGreaterThan(0.4);
  });
});

describe('bow choice', () => {
  const clear = { forward: 0.95, reversed: 0.6, best: 0.95, direction: 1 as const };
  it('lets a clear photo outvote a doubtful plan shape, and agree with a clear one', () => {
    expect(chooseBow({ planBowAtHigh: false, planStrength: -0.05, match: clear, bowRightScore: 1.5, requestedSide: 'auto', flipBow: false }))
      .toMatchObject({ atHigh: true, from: 'photo-profile', side: 'right' });
    expect(chooseBow({ planBowAtHigh: true, planStrength: 0.4, match: clear, bowRightScore: 1.5, requestedSide: 'auto', flipBow: false }))
      .toMatchObject({ atHigh: true, from: 'plan-and-photo', side: 'right' });
  });

  it('keeps the plan shape when the photo cues or the profile direction are weak', () => {
    expect(chooseBow({ planBowAtHigh: false, planStrength: -0.3, match: clear, bowRightScore: 0.1, requestedSide: 'auto', flipBow: false }))
      .toMatchObject({ atHigh: false, from: 'narrower-end' });
    const flat = { forward: 0.8, reversed: 0.8, best: 0.8, direction: 0 as const };
    expect(chooseBow({ planBowAtHigh: false, planStrength: -0.3, match: flat, bowRightScore: 1.5, requestedSide: 'auto', flipBow: false }))
      .toMatchObject({ atHigh: false, from: 'narrower-end' });
  });

  it('always gives the other end when the user picks the other side of the photo', () => {
    for (const match of [clear, null, { forward: 0.6, reversed: 0.95, best: 0.95, direction: -1 as const }]) {
      for (const planBowAtHigh of [true, false]) {
        const base = { planBowAtHigh, planStrength: planBowAtHigh ? 0.3 : -0.3, match, bowRightScore: 1, flipBow: false };
        const auto = chooseBow({ ...base, requestedSide: 'auto' });
        const same = chooseBow({ ...base, requestedSide: auto.side });
        const other = chooseBow({ ...base, requestedSide: auto.side === 'right' ? 'left' : 'right' });
        expect(same.atHigh).toBe(auto.atHigh);
        expect(other.atHigh).toBe(!auto.atHigh);
        expect(other.from).toBe('user-flip');
      }
    }
  });
});

describe('generative fit with the photo', () => {
  it('turns the bow to where the photo has it, even when the plan shape is symmetric', () => {
    for (const bowAtHigh of [true, false]) {
      const photo = photoSideProfile({ bin: binOf(shipMask(true)), width: W, xMin: X0, xMax: X1, yWL: YWL });
      const fit = fitGenerativeShipGlb(glbFromPoints(shipPoints(bowAtHigh, false)), { loaMeters: 200, beamMeters: 32 }, { photo: { profile: photo, bowRightScore: 1.7 } });
      const t = endTops(fit.glb, 200);
      expect(t.aft).toBeGreaterThan(t.fwd * 1.5); // superstructure aft, bow at +x
      expect(fit.stats.bowSide).toBe('right');
      expect(fit.stats.photoMatch?.best).toBeGreaterThan(0.9);
    }
  });

  it('reports the photo side, and flips on the user’s side', () => {
    const photo = photoSideProfile({ bin: binOf(shipMask(false)), width: W, xMin: X0, xMax: X1, yWL: YWL });
    const glb = glbFromPoints(shipPoints(true));
    const auto = fitGenerativeShipGlb(glb, { loaMeters: 120, beamMeters: 20 }, { photo: { profile: photo, bowRightScore: -1.7 } });
    expect(auto.stats.bowSide).toBe('left');
    expect(auto.stats.bowFrom).toBe('plan-and-photo');
    const flipped = fitGenerativeShipGlb(glb, { loaMeters: 120, beamMeters: 20 }, { photo: { profile: photo, bowRightScore: -1.7 }, bowSide: 'right' });
    expect(flipped.stats.bowFrom).toBe('user-flip');
    const a = endTops(auto.glb, 120), f = endTops(flipped.glb, 120);
    expect(a.aft).toBeGreaterThan(a.fwd);
    expect(f.fwd).toBeGreaterThan(f.aft);
  });

  it('works as before without a photo', () => {
    const fit = fitGenerativeShipGlb(glbFromPoints(shipPoints(true)), { loaMeters: 120, beamMeters: 20 });
    expect(fit.stats.photoMatch).toBeNull();
    expect(fit.stats.bowSide).toBe('right');
    expect(fit.stats.bowFrom).toBe('narrower-end');
  });
});

vi.mock('../../src/naval/inapp3d/photoTo3dEngine', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  decodePhotoToRgba: async () => ({ width: W, height: H, rgba: new Uint8ClampedArray(W * H * 4).fill(120) }),
}));
vi.mock('../../src/naval/inapp3d/u2netSegmenter', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  segmentVesselInBrowser: async () => shipMask(true),
}));

describe('generative engine with the photo check', () => {
  const serve = (glb: Uint8Array) =>
    (async (_u: string, init?: RequestInit) =>
      init?.method === 'POST'
        ? new Response(JSON.stringify({ ok: true, job: 'fc-PHOTOCHECK01' }), { status: 202 })
        : new Response(new Uint8Array(glb), { status: 200, headers: { 'content-type': 'model/gltf-binary' } })) as unknown as typeof fetch;

  it('keeps a model that matches the photo, with the bow on the photo’s side', async () => {
    const { buildGenerativeShipGlbFromPhoto } = await import('../../src/naval/gen3d/generativeShipEngine');
    const res = await buildGenerativeShipGlbFromPhoto({
      photo: new Blob([new Uint8Array([1])]),
      dims: { loaMeters: 150, beamMeters: 24, draftMeters: 8 },
      vesselType: 'tanker',
      fetchImpl: serve(glbFromPoints(shipPoints(false))),
      pollMs: 1,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.stats.bowSide).toBe('right');
    expect(res.stats.photoMatch?.best).toBeGreaterThan(0.85);
    const t = endTops(res.glbBytes, 150);
    expect(t.aft).toBeGreaterThan(t.fwd);
    expect(res.provenance.some((p) => /matches the ship in the photo/.test(p.detail))).toBe(true);
  });

  it('refuses a model that does not look like the photo’s ship', async () => {
    const { buildGenerativeShipGlbFromPhoto } = await import('../../src/naval/gen3d/generativeShipEngine');
    const res = await buildGenerativeShipGlbFromPhoto({
      photo: new Blob([new Uint8Array([2])]),
      dims: { loaMeters: 150, beamMeters: 24, draftMeters: 8 },
      fetchImpl: serve(glbFromPoints(spherePoints())),
      pollMs: 1,
    });
    expect(res).toEqual({ ok: false, reason: 'GENERATIVE_SHAPE_MISMATCH' });
  });
});
