import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { Document, WebIO } from '@gltf-transform/core';
import {
  forgePhotoMatchedVesselGlb,
  resetPhotoMatchedForgeState,
} from '../../src/three/photoMatchedVesselGlb';
import {
  loadImoVesselGlbWithSource,
  normalizeShipGlbWaterlineAndLoa,
} from '../../src/three/glbVault';
import {
  createSilhouetteOutlineOverlay,
  createWaterlineSelectionRing,
  installMapSceneVesselLights,
  makeHullMaterialsDoubleSided,
} from '../../src/three/vesselMotionAndLights';

const MODELS_DIR = path.resolve(__dirname, '../../public/assets/models');

/** A box-ish hull 10 units long along Z, 2 wide along X, 3 tall: the "wrong" orientation. */
async function buildZLongHullGlb(): Promise<Uint8Array> {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const positions = new Float32Array([
    -1, 0, -5, 1, 0, -5, 1, 0, 5, -1, 0, 5,
    -1, 3, -5, 1, 3, -5, 1, 3, 5, -1, 3, 5,
  ]);
  const normals = new Float32Array(8 * 3);
  for (let i = 0; i < 8; i++) normals[i * 3] = 1; // all +X
  const indices = new Uint16Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 0, 4, 7, 0, 7, 3]);
  const prim = doc
    .createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(positions).setBuffer(buffer))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(normals).setBuffer(buffer))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(indices).setBuffer(buffer));
  const node = doc.createNode('Hull').setMesh(doc.createMesh('Hull').addPrimitive(prim));
  doc.createScene('Scene').addChild(node);
  return new WebIO().writeBinary(doc);
}

function jsonResp(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
}

describe('photo-matched 3D hull for every selected ship', () => {
  beforeEach(() => resetPhotoMatchedForgeState());
  afterEach(() => vi.unstubAllGlobals());

  it('harvests the ship photo, builds the model from it in the app and seals it into the IMO vault', async () => {
    const forged = new Uint8Array(await buildZLongHullGlb());
    const calls: string[] = [];
    const photoBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url === '/api/v1/fleet/imo/9208679/harvest-and-forge') {
        return jsonResp({
          ok: true,
          photo_url: '/api/v1/fleet/photo-proxy?url=https%3A%2F%2Fupload.wikimedia.org%2Fship.jpg',
          photos: [
            {
              proxiedUrl: '/api/v1/fleet/photo-proxy?url=https%3A%2F%2Fupload.wikimedia.org%2Fship.jpg',
              evidence: ['commons_imo_category', 'vision_ship'],
            },
          ],
        });
      }
      if (url.includes('upload.wikimedia.org%2Fship.jpg')) {
        return new Response(photoBytes, { status: 200, headers: { 'content-type': 'image/jpeg' } });
      }
      return new Response('nope', { status: 404 });
    }) as unknown as typeof fetch;
    const built: Array<{ size: number; loa: number; beam: number; draft: number }> = [];
    const buildFromPhoto = vi.fn(async (p: { photo: Blob; dims: { loaMeters: number; beamMeters: number; draftMeters: number } }) => {
      built.push({ size: p.photo.size, loa: p.dims.loaMeters, beam: p.dims.beamMeters, draft: p.dims.draftMeters });
      return {
        ok: true as const,
        glbBytes: forged,
        engine: 'caelus-inapp-u2net-profile-v1',
        segmentation: 'u2netp' as const,
        stats: {} as never,
        generationMs: 5,
      };
    });

    const res = await forgePhotoMatchedVesselGlb({
      imo: '9208679',
      vesselName: 'Blue Star Myconos',
      loaMeters: 141,
      beamMeters: 21.5,
      draftMeters: 5.6,
      fetchImpl,
      buildFromPhoto: buildFromPhoto as never,
    });
    expect(res).not.toBeNull();
    expect(res!.engine).toBe('caelus-inapp-u2net-profile-v1');
    // no server-side 3D engine is called: only the harvester and THIS ship's photo
    expect(calls).toEqual([
      '/api/v1/fleet/imo/9208679/harvest-and-forge',
      '/api/v1/fleet/photo-proxy?url=https%3A%2F%2Fupload.wikimedia.org%2Fship.jpg',
    ]);
    expect(built).toEqual([{ size: photoBytes.byteLength, loa: 141, beam: 21.5, draft: 5.6 }]);

    // Next load of this IMO comes from its own sealed model, not the shared hull-class model
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    const loaded = await loadImoVesselGlbWithSource('9208679', null);
    expect(loaded?.source).toBe('imo_vault');
    expect(loaded?.bytes.byteLength).toBe(res!.glbBytes.byteLength);
  });

  it("uses the ship's own verified photo without calling the harvester", async () => {
    const forged = new Uint8Array(await buildZLongHullGlb());
    const urls: string[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      urls.push(String(input));
      return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'image/webp' } });
    }) as unknown as typeof fetch;
    const buildFromPhoto = vi.fn(async () => ({
      ok: true as const,
      glbBytes: forged,
      engine: 'caelus-inapp-u2net-profile-v1',
      segmentation: 'u2netp' as const,
      stats: {} as never,
      generationMs: 5,
    }));
    const res = await forgePhotoMatchedVesselGlb({
      imo: '9161560',
      photoUrl: '/assets/ships/IMO_9161560.webp',
      loaMeters: 60,
      fetchImpl,
      buildFromPhoto: buildFromPhoto as never,
    });
    expect(res).not.toBeNull();
    expect(urls).toEqual(['/assets/ships/IMO_9161560.webp']);
    // beam unknown on the map: a ship-like LOA/6.5 is used, never an unscaled mesh
    expect((buildFromPhoto.mock.calls[0] as unknown as [{ dims: { beamMeters: number } }])[0].dims.beamMeters).toBeCloseTo(60 / 6.5, 5);
  });

  it('returns null (keeps the class model) when no photo exists, and does not retry right away', async () => {
    const fetchImpl = vi.fn(async () => jsonResp({ ok: true, photo_url: null, photos: [] })) as unknown as typeof fetch;
    expect(await forgePhotoMatchedVesselGlb({ imo: '9003304', fetchImpl })).toBeNull();
    expect(await forgePhotoMatchedVesselGlb({ imo: '9003304', fetchImpl })).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('never models from a photo that has no identity evidence for this ship', async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes('harvest')
        ? jsonResp({
            ok: true,
            photo_url: '/api/v1/fleet/photo-proxy?url=unrelated',
            photos: [
              { proxiedUrl: '/api/v1/fleet/photo-proxy?url=unrelated' },
              { proxiedUrl: '/api/v1/fleet/photo-proxy?url=name-only', evidence: ['name_match'] },
            ],
          })
        : new Response('should not be called', { status: 500 })
    ) as unknown as typeof fetch;
    expect(await forgePhotoMatchedVesselGlb({ imo: '9074389', loaMeters: 100, fetchImpl })).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('rejects a photo URL that does not return an image', async () => {
    const buildFromPhoto = vi.fn();
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes('harvest')
        ? jsonResp({ ok: true, photos: [{ proxiedUrl: '/api/v1/fleet/photo-proxy?url=x', evidence: ['wikidata_p18'] }] })
        : new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } })
    ) as unknown as typeof fetch;
    expect(
      await forgePhotoMatchedVesselGlb({ imo: '9035266', loaMeters: 100, fetchImpl, buildFromPhoto: buildFromPhoto as never })
    ).toBeNull();
    expect(buildFromPhoto).not.toHaveBeenCalled();
  });

  it('rejects a non-GLB answer from the in-app engine', async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes('harvest')
        ? jsonResp({ ok: true, photos: [{ proxiedUrl: '/api/v1/fleet/photo-proxy?url=x', evidence: ['wikidata_p18'] }] })
        : new Response(new Uint8Array([1, 2]), { status: 200, headers: { 'content-type': 'image/jpeg' } })
    ) as unknown as typeof fetch;
    const buildFromPhoto = vi.fn(async () => ({
      ok: true as const,
      glbBytes: new Uint8Array(new ArrayBuffer(10)),
      engine: 'x',
      segmentation: 'u2netp' as const,
      stats: {} as never,
      generationMs: 1,
    }));
    expect(
      await forgePhotoMatchedVesselGlb({ imo: '9035267', loaMeters: 100, fetchImpl, buildFromPhoto: buildFromPhoto as never })
    ).toBeNull();
  });

  it('de-duplicates concurrent forges of the same IMO', async () => {
    const forged = new Uint8Array(await buildZLongHullGlb());
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes('harvest')
        ? jsonResp({ ok: true, photos: [{ proxiedUrl: '/api/v1/fleet/photo-proxy?url=x', evidence: ['wikidata_p18'] }] })
        : new Response(new Uint8Array([1, 2]), { status: 200, headers: { 'content-type': 'image/jpeg' } })
    ) as unknown as typeof fetch;
    const buildFromPhoto = vi.fn(async () => ({
      ok: true as const,
      glbBytes: forged,
      engine: 'caelus-inapp-u2net-profile-v1',
      segmentation: 'u2netp' as const,
      stats: {} as never,
      generationMs: 1,
    }));
    const [a, b] = await Promise.all([
      forgePhotoMatchedVesselGlb({ imo: '9053701', loaMeters: 90, fetchImpl, buildFromPhoto: buildFromPhoto as never }),
      forgePhotoMatchedVesselGlb({ imo: '9053701', loaMeters: 90, fetchImpl, buildFromPhoto: buildFromPhoto as never }),
    ]);
    expect(a).toBe(b);
    expect(fetchImpl).toHaveBeenCalledTimes(2); // one harvest + one photo download
    expect(buildFromPhoto).toHaveBeenCalledTimes(1);
  });
});

describe('normalising photo->3D meshes', () => {
  it('turns a hull that is long along Z so its length runs along +X, at the real LOA', async () => {
    const raw = await buildZLongHullGlb();
    const out = await normalizeShipGlbWaterlineAndLoa(raw, 120, 4, { alignLengthToX: true });
    const doc = await new WebIO().readBinary(out.glbBytes);
    const pos = doc.getRoot().listMeshes()[0].listPrimitives()[0].getAttribute('POSITION')!;
    const nrm = doc.getRoot().listMeshes()[0].listPrimitives()[0].getAttribute('NORMAL')!;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    const v = [0, 0, 0];
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, v);
      minX = Math.min(minX, v[0]); maxX = Math.max(maxX, v[0]);
      minZ = Math.min(minZ, v[2]); maxZ = Math.max(maxZ, v[2]);
    }
    expect(maxX - minX).toBeCloseTo(120, 3);
    expect(maxZ - minZ).toBeCloseTo(24, 3);
    nrm.getElement(0, v);
    expect(v[0]).toBeCloseTo(0, 5);
    expect(v[2]).toBeCloseTo(-1, 5); // normals rotated with the mesh
  });

  it('keeps the old behaviour when alignment is not requested', async () => {
    const raw = await buildZLongHullGlb();
    const out = await normalizeShipGlbWaterlineAndLoa(raw, 120, 4);
    const doc = await new WebIO().readBinary(out.glbBytes);
    const pos = doc.getRoot().listMeshes()[0].listPrimitives()[0].getAttribute('POSITION')!;
    const v = [0, 0, 0];
    let maxZ = -Infinity;
    for (let i = 0; i < pos.getCount(); i++) { pos.getElement(i, v); maxZ = Math.max(maxZ, v[2]); }
    expect(maxZ).toBeCloseTo(60, 3);
  });
});

describe('map rendering of ship hulls (no black hulls, no blue blobs)', () => {
  it('lights the plugin map scene once, from above (Z-up)', () => {
    const lights = new THREE.Group();
    const added: THREE.Object3D[] = [];
    const scene = { lights, addLight: (l: THREE.Object3D) => { added.push(l); lights.add(l); } };
    expect(installMapSceneVesselLights(scene)).toBe(true);
    expect(installMapSceneVesselLights(scene)).toBe(false); // idempotent
    expect(added).toHaveLength(1);
    const kinds: string[] = [];
    added[0].traverse((o) => { if ((o as THREE.Light).isLight) kinds.push(o.type); });
    expect(kinds).toContain('HemisphereLight');
    expect(kinds).toContain('DirectionalLight');
    const sun = added[0].children.find((o) => o.type === 'DirectionalLight')!;
    expect(sun.position.z).toBeGreaterThan(0);
  });

  it('draws a waterline selection ring sized to the hull, flat on y = 0', () => {
    const ring = createWaterlineSelectionRing(140, 24);
    ring.geometry.computeBoundingBox();
    const bb = ring.geometry.boundingBox!;
    expect(bb.max.x - bb.min.x).toBeGreaterThan(140);
    expect(bb.max.z - bb.min.z).toBeGreaterThan(24);
    expect(bb.max.y - bb.min.y).toBeLessThan(1e-6);
  });

  it('makes hollow class-hull materials double sided', async () => {
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial());
    const root = new THREE.Group().add(mesh);
    makeHullMaterialsDoubleSided(root);
    expect((mesh.material as THREE.Material).side).toBe(THREE.DoubleSide);
  });

  it('keeps the studio outline opaque and centred on each part (no offset translucent overlay)', () => {
    const geo = new THREE.BoxGeometry(10, 2, 2).translate(50, 0, 0); // part far from its pivot
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial());
    const root = new THREE.Group().add(mesh);
    const outline = createSilhouetteOutlineOverlay(root, '#0369A1', 1.1);
    const clone = outline.children[0] as THREE.Mesh;
    const mat = clone.material as THREE.MeshBasicMaterial;
    expect(mat.transparent).toBe(false);
    expect(mat.depthWrite).toBe(true);
    const box = new THREE.Box3().setFromObject(clone);
    expect(box.getCenter(new THREE.Vector3()).x).toBeCloseTo(50, 5);
    expect(box.max.x - box.min.x).toBeCloseTo(11, 5);
  });

  it('class models on disk are valid GLBs', () => {
    for (const k of ['ropax', 'tanker', 'container']) {
      const b = readFileSync(path.join(MODELS_DIR, `${k}.glb`));
      expect(b.subarray(0, 4).toString('latin1')).toBe('glTF');
    }
  });
});
