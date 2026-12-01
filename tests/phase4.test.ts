import { describe, it, expect } from 'vitest';
import { Document, WebIO } from '@gltf-transform/core';
import { getBounds } from '@gltf-transform/functions';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import {
  createConfiguredWebIO,
  normalizeShipGlbWaterlineAndLoa,
} from '../src/three/glbVault';
import {
  GLTFPACK_STANDARD_FLAGS,
  PHOTO_TO_3D_ENGINES,
  processAndStoreShipGlbPipeline,
} from '../src/three/photoToGlbBridge';

async function buildSampleRawHullGlb(): Promise<Uint8Array> {
  // Rastgele ölçekli (boyu 2.0 birim, y aralığı [10, 14] kayık) örnek üçgen ağ belgesi
  const doc = new Document();
  const buffer = doc.createBuffer();

  const positions = new Float32Array([
    -1.0, 10.0, -0.25,
     1.0, 10.0, -0.25,
     1.0, 10.0,  0.25,
    -1.0, 10.0,  0.25,
    -0.8, 12.5, -0.22,
     0.9, 12.5, -0.22,
     0.9, 12.5,  0.22,
    -0.8, 12.5,  0.22,
     0.0, 14.0,  0.0,
  ]);
  const indices = new Uint16Array([
    0, 1, 2, 0, 2, 3,
    0, 4, 5, 0, 5, 1,
    1, 5, 6, 1, 6, 2,
    2, 6, 7, 2, 7, 3,
    4, 8, 5, 5, 8, 6,
    6, 8, 7, 7, 8, 4,
  ]);

  const posAcc = doc.createAccessor().setType('VEC3').setArray(positions).setBuffer(buffer);
  const idxAcc = doc.createAccessor().setType('SCALAR').setArray(indices).setBuffer(buffer);
  const mat = doc.createMaterial('HullPBR').setBaseColorFactor([0.85, 0.88, 0.92, 1.0]);
  const prim = doc
    .createPrimitive()
    .setAttribute('POSITION', posAcc)
    .setIndices(idxAcc)
    .setMaterial(mat);
  const mesh = doc.createMesh('RawPhotoHull').addPrimitive(prim);
  const node = doc.createNode('VesselRoot').setMesh(mesh);
  doc.createScene('Scene').addChild(node);

  const io = new WebIO();
  return io.writeBinary(doc);
}

describe('FAZ 4 — Otomatik Fotoğraf -> .GLB 3B Üretim, Sıkıştırma ve Su Hattı Ölçekleme Hattı', () => {
  it('1. TRELLIS.2, Hunyuan3D-2 ve TripoSR motor tanımlarını ve gltfpack (-cc -tw -si 0.35) bayraklarını içerir', () => {
    expect(PHOTO_TO_3D_ENGINES.map((e) => e.id)).toEqual([
      'trellis2',
      'hunyuan3d2',
      'triposr',
    ]);
    expect(GLTFPACK_STANDARD_FLAGS).toEqual(['-cc', '-tw', '-si', '0.35']);
  });

  it('2. İDO EGE (IMO 8607933) için ham modeli y = 0 su hattına ve gerçek 38.80 m LOA boyuna ölçekleyip gltfpack (-cc -tw -si 0.35) ile sıkıştırır', async () => {
    const rawBytes = await buildSampleRawHullGlb();

    const norm = await normalizeShipGlbWaterlineAndLoa(rawBytes, 38.8, 2.05);
    expect(norm.measuredLengthMeters).toBe(38.8);
    expect(norm.waterlinePivotY).toBe(0);
    expect(norm.minYAfterShift).toBeCloseTo(-2.05, 2);
    expect(norm.maxYAfterShift).toBeGreaterThan(15);

    const result = await processAndStoreShipGlbPipeline({
      imo: '8607933',
      rawGlbBytes: rawBytes,
      loaMeters: 38.8,
      draftMeters: 2.05,
    });

    // Geçerli ikili glTF ("glTF" 0x46546C67 sihirli başlığı) üretildiğini doğrula
    const magic = new DataView(
      result.finalGlbBytes.buffer,
      result.finalGlbBytes.byteOffset,
      4
    ).getUint32(0, true);
    expect(magic).toBe(0x46546c67);

    // EXT_meshopt_compression ile sıkıştırılmış çıktıyı geri okuyup gerçek boyutu doğrula
    const io = await createConfiguredWebIO();
    const packedDoc = await io.readBinary(result.finalGlbBytes);
    const usedExts = packedDoc
      .getRoot()
      .listExtensionsUsed()
      .map((e) => e.extensionName);
    expect(usedExts).toContain('EXT_meshopt_compression');

    const sceneBounds = getBounds(packedDoc.getRoot().listScenes()[0]);
    const worldLengthX = sceneBounds.max[0] - sceneBounds.min[0];
    const worldKeelMinY = sceneBounds.min[1];
    expect(worldLengthX).toBeCloseTo(38.8, 1);
    expect(worldKeelMinY).toBeCloseTo(-2.05, 1);
  });

  it('3. Yerel CLI boru hattı betiği (scripts/photo-to-glb-pipeline.mjs) IMO 8607933 için sıfır hatayla çalışır', () => {
    const script = path.resolve(process.cwd(), 'scripts', 'photo-to-glb-pipeline.mjs');
    const out = execFileSync(
      process.execPath,
      [script, '--imo=8607933', '--loa=38.8', '--draft=2.05'],
      { encoding: 'utf8' }
    );
    expect(out).toContain('IMO_8607933');
  });
});
