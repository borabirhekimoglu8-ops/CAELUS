// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebIO } from '@gltf-transform/core';
import { fitGenerativeShipGlb, parseGlb, scenePositions, writeGlb } from '../../src/naval/gen3d/generativeGlbFit';
import { encodeRgbaPngStored } from '../../src/naval/inapp3d/glbWriter';
import * as ship3d from '../../functions/api/v1/fleet/ship3d';

/** A ship-like test mesh: a hull whose plan narrows to a point at the bow, a block aft, rotated in plan. */
function shipLikeGlb(yawDeg: number, bowAtPlusX: boolean): Uint8Array {
  const pts: number[] = [];
  const L = 1, B = 0.4, H = 0.3;
  for (let i = 0; i <= 60; i++) {
    const t = i / 60; // 0 stern .. 1 bow
    const half = (B / 2) * (t > 0.7 ? Math.max(0.02, (1 - t) / 0.3) : 1);
    for (let j = 0; j <= 6; j++) {
      const y = (j / 6) * H * (t < 0.25 ? 1 : 0.45);
      for (const z of [-half, half]) pts.push((t - 0.5) * L * (bowAtPlusX ? 1 : -1), y, z);
    }
  }
  const a = (yawDeg * Math.PI) / 180;
  const pos = new Float32Array(pts.length);
  for (let i = 0; i < pts.length; i += 3) {
    pos[i] = Math.cos(a) * pts[i] - Math.sin(a) * pts[i + 2] + 0.2;
    pos[i + 1] = pts[i + 1] - 0.1;
    pos[i + 2] = Math.sin(a) * pts[i] + Math.cos(a) * pts[i + 2] - 0.3;
  }
  const count = pos.length / 3;
  const idx = new Uint32Array(Math.floor(count / 3) * 3).map((_, i) => i);
  const bin = new Uint8Array(pos.byteLength + idx.byteLength);
  bin.set(new Uint8Array(pos.buffer), 0);
  bin.set(new Uint8Array(idx.buffer), pos.byteLength);
  const mins = [Infinity, Infinity, Infinity], maxs = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) { mins[k] = Math.min(mins[k], pos[i * 3 + k]); maxs[k] = Math.max(maxs[k], pos[i * 3 + k]); }
  return writeGlb(
    {
      asset: { version: '2.0', generator: 'test' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0, translation: [0, 0, 0] }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 } as never] }],
      buffers: [{ byteLength: bin.byteLength }],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: pos.byteLength },
        { buffer: 0, byteOffset: pos.byteLength, byteLength: idx.byteLength },
      ],
      accessors: [
        { bufferView: 0, componentType: 5126, count, type: 'VEC3', min: mins, max: maxs } as never,
        { bufferView: 1, componentType: 5125, count: idx.length, type: 'SCALAR' } as never,
      ],
    },
    bin
  );
}

function bounds(glb: Uint8Array) {
  const { json, bin } = parseGlb(glb);
  const p = scenePositions(json, bin);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[i + k]); hi[k] = Math.max(hi[k], p[i + k]); }
  // half-breadth near each end, to see which end is the bow
  const near = (sign: number) => {
    let w = 0;
    for (let i = 0; i < p.length; i += 3) if (sign * p[i] > 0.35 * (hi[0] - lo[0]) && p[i + 1] < 0.5 * hi[1]) w = Math.max(w, Math.abs(p[i + 2]));
    return w;
  };
  return { lo, hi, bowHalf: near(1), sternHalf: near(-1) };
}

describe('generative ship GLB fit', () => {
  it('puts any yaw into the ship frame at the official length and beam, bow at +x', async () => {
    for (const [yaw, bowPlus] of [[0, true], [37, true], [118, false], [-71, false]] as const) {
      const fit = fitGenerativeShipGlb(shipLikeGlb(yaw, bowPlus), { loaMeters: 200, beamMeters: 32 }, { vesselType: 'container ship' });
      const b = bounds(fit.glb);
      expect(b.hi[0] - b.lo[0]).toBeCloseTo(200, 0);
      expect(b.hi[2] - b.lo[2]).toBeGreaterThan(30);
      expect(b.hi[2] - b.lo[2]).toBeLessThan(34);
      expect(Math.abs(b.hi[0] + b.lo[0])).toBeLessThan(0.5);
      expect(b.lo[1]).toBeCloseTo(0, 3);
      expect(b.bowHalf).toBeLessThan(b.sternHalf);
      expect(fit.stats.bowFrom).toBe('narrower-end');
    }
  });

  it('flips the bow on request and keeps a valid, loadable GLB', async () => {
    const fit = fitGenerativeShipGlb(shipLikeGlb(20, true), { loaMeters: 120, beamMeters: 20 }, { flipBow: true });
    const b = bounds(fit.glb);
    expect(b.bowHalf).toBeGreaterThan(b.sternHalf);
    expect(fit.stats.bowFrom).toBe('user-flip');
    const doc = await new WebIO().readBinary(fit.glb);
    expect(doc.getRoot().listNodes().some((n) => n.getName() === 'CAELUS_GENERATED_SHIP')).toBe(true);
    expect(doc.getRoot().listMeshes()).toHaveLength(1);
  });

  it('scales heights to the naval rule only when the generated top is far above it', () => {
    // generated height/length 0.3 at L=200 → 60 m top, container rule ≈ 33 m (σ 0.2) → rule applies
    const tall = fitGenerativeShipGlb(shipLikeGlb(0, true), { loaMeters: 200, beamMeters: 32 }, { vesselType: 'container ship' });
    expect(tall.stats.heightsFrom).toBe('naval-rule');
    expect(tall.stats.topHeightMeters).toBeCloseTo(0.105 * 200 + 12, 0);
    // a 40 m ferry: rule ≈ 18.8 m, generated 12 m → kept as generated
    const ferry = fitGenerativeShipGlb(shipLikeGlb(0, true), { loaMeters: 40, beamMeters: 10 }, { vesselType: 'ferry' });
    expect(ferry.stats.heightsFrom).toBe('generated-shape');
    expect(ferry.stats.topHeightMeters).toBeCloseTo(12, 0);
  });

  it('encodes an RGBA PNG that keeps transparency', () => {
    const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 0]);
    const png = encodeRgbaPngStored({ width: 2, height: 1, rgba });
    expect(Array.from(png.subarray(1, 4))).toEqual([0x50, 0x4e, 0x47]);
    expect(png[8 + 8 + 9]).toBe(6); // IHDR colour type: RGBA
  });
});

describe('ship3d route', () => {
  afterEach(() => vi.unstubAllGlobals());
  const ctx = (req: Request, env: Record<string, string> = { CAELUS_SHIP3D_URL: 'https://ws--caelus-ship3d.modal.run' }) =>
    ({ request: req, env, params: {} }) as never;

  it('answers 503 when the GPU service is not configured', async () => {
    const res = await ship3d.onRequestPost(ctx(new Request('https://x/api/v1/fleet/ship3d', { method: 'POST', body: '{}' }), {}));
    expect(res.status).toBe(503);
  });

  it('rejects anything but a PNG cutout and forwards a valid one', async () => {
    const bad = await ship3d.onRequestPost(ctx(new Request('https://x/', { method: 'POST', body: JSON.stringify({ cutoutPngBase64: '/9j/4AAQ' }) })));
    expect(bad.status).toBe(400);
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, job: 'fc-01ABCDEFGHJK', runs_today: 3, limit: 40 }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const ok = await ship3d.onRequestPost(ctx(new Request('https://x/', { method: 'POST', body: JSON.stringify({ cutoutPngBase64: 'iVBORw0KGgoAAAANSUhEUg==' }) })));
    expect(ok.status).toBe(202);
    expect(await ok.json()).toMatchObject({ ok: true, job: 'fc-01ABCDEFGHJK' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://ws--caelus-ship3d.modal.run/jobs');
    expect(JSON.parse(String(init.body))).toMatchObject({ image_png_base64: 'iVBORw0KGgoAAAANSUhEUg==', resolution: '1024' });
  });

  it('passes the GLB through and reports a running job', async () => {
    const glbBytes = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0]);
    vi.stubGlobal('fetch', vi.fn(async (u: string) =>
      u.endsWith('/jobs/fc-RUNNING00001')
        ? new Response(JSON.stringify({ ok: true, status: 'running' }), { status: 202 })
        : new Response(glbBytes, { status: 200, headers: { 'content-type': 'model/gltf-binary', 'x-caelus-seconds': '71.2' } })
    ));
    const running = await ship3d.onRequestGet(ctx(new Request('https://x/api/v1/fleet/ship3d?job=fc-RUNNING00001')));
    expect(running.status).toBe(202);
    const done = await ship3d.onRequestGet(ctx(new Request('https://x/api/v1/fleet/ship3d?job=fc-DONE00000001')));
    expect(done.status).toBe(200);
    expect(done.headers.get('X-Caelus-3D-Engine')).toBe('microsoft-trellis2-4b');
    expect(new Uint8Array(await done.arrayBuffer())).toEqual(glbBytes);
    const badJob = await ship3d.onRequestGet(ctx(new Request('https://x/api/v1/fleet/ship3d?job=../../etc')));
    expect(badJob.status).toBe(400);
  });
});

describe('generative ship engine (browser side)', () => {
  it('cuts out only the largest ship region, cropped, with transparency elsewhere', async () => {
    const { shipCutout, largestMaskRegion } = await import('../../src/naval/gen3d/generativeShipEngine');
    const W = 100, H = 60;
    const mask = new Float32Array(W * H);
    for (let y = 30; y < 50; y++) for (let x = 20; x < 90; x++) mask[y * W + x] = 0.9; // ship
    for (let y = 5; y < 9; y++) for (let x = 2; x < 8; x++) mask[y * W + x] = 0.95; // bird
    const rgba = new Uint8ClampedArray(W * H * 4).fill(200);
    const region = largestMaskRegion(mask, W, H);
    expect(region.box).toEqual([20, 30, 89, 49]);
    const cut = shipCutout({ width: W, height: H, rgba }, mask);
    expect(cut).not.toBeNull();
    const c = cut as NonNullable<typeof cut>;
    expect(c.width).toBeGreaterThanOrEqual(70);
    expect(c.width).toBeLessThan(80);
    // corners are transparent, the middle is opaque
    expect(c.rgba[3]).toBe(0);
    const mid = (Math.floor(c.height / 2) * c.width + Math.floor(c.width / 2)) * 4;
    expect(c.rgba[mid + 3]).toBeGreaterThan(200);
    expect(shipCutout({ width: W, height: H, rgba }, new Float32Array(W * H))).toBeNull();
  });

  it('submits the cutout, polls the job and returns the GLB; maps service states to reasons', async () => {
    const { generateShipGlbFromCutout } = await import('../../src/naval/gen3d/generativeShipEngine');
    const glb = new Uint8Array([0x67, 0x6c, 0x54, 0x46]);
    let polls = 0;
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return new Response(JSON.stringify({ ok: true, job: 'fc-ABCDEFGH1234' }), { status: 202 });
      polls++;
      return polls < 3
        ? new Response(JSON.stringify({ ok: true, status: 'running' }), { status: 202 })
        : new Response(glb, { status: 200, headers: { 'content-type': 'model/gltf-binary', 'x-caelus-3d-seconds': '64.0' } });
    });
    const ok = await generateShipGlbFromCutout(new Uint8Array([137, 80, 78, 71]), { fetchImpl: f as unknown as typeof fetch, pollMs: 1 });
    expect(ok).toEqual({ ok: true, glb, gpuSeconds: 64 });
    expect(polls).toBe(3);
    expect(String((f.mock.calls[1] as unknown[])[0])).toBe('/api/v1/fleet/ship3d?job=fc-ABCDEFGH1234');

    const notSet = await generateShipGlbFromCutout(new Uint8Array(4), { fetchImpl: (async () => new Response('{}', { status: 503 })) as unknown as typeof fetch, pollMs: 1 });
    expect(notSet).toEqual({ ok: false, reason: 'GENERATIVE_NOT_CONFIGURED' });
    const limit = await generateShipGlbFromCutout(new Uint8Array(4), { fetchImpl: (async () => new Response('{}', { status: 429 })) as unknown as typeof fetch, pollMs: 1 });
    expect(limit).toEqual({ ok: false, reason: 'GENERATIVE_DAILY_LIMIT' });
    let t = 0;
    const slow = await generateShipGlbFromCutout(new Uint8Array(4), {
      fetchImpl: (async (_u: string, i?: RequestInit) =>
        i?.method === 'POST' ? new Response(JSON.stringify({ job: 'fc-SLOWJOB00001' }), { status: 202 }) : new Response('{}', { status: 202 })) as unknown as typeof fetch,
      pollMs: 1,
      deadlineMs: 1000,
      now: () => (t += 600),
    });
    expect(slow).toEqual({ ok: false, reason: 'GENERATIVE_TIMEOUT' });
  });
});
