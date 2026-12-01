import { describe, it, expect } from 'vitest';
import { Document, WebIO } from '@gltf-transform/core';
import { executeVesselToGlbPipeline } from '../../scripts/vessel-to-glb/pipeline';
import { MAX_GLB_BYTES_LIMIT } from '../../src/contracts/glb';

async function buildSampleCurvedHullGlb(): Promise<Uint8Array> {
  const doc = new Document();
  const buf = doc.createBuffer();
  // Ham eksende X boyuna 6 birim, Y [3..7] su hattından kopuk, Z enine 1.2 birim
  const pos = new Float32Array([
    -3.0, 3.0, -0.6,
     3.0, 3.0, -0.6,
     3.0, 3.0,  0.6,
    -3.0, 3.0,  0.6,
    -2.6, 7.0, -0.5,
     2.8, 7.0, -0.5,
     2.8, 7.0,  0.5,
    -2.6, 7.0,  0.5,
  ]);
  const idx = new Uint16Array([
    0, 1, 2, 0, 2, 3,
    0, 4, 5, 0, 5, 1,
    1, 5, 6, 1, 6, 2,
    2, 6, 7, 2, 7, 3,
  ]);
  const posAcc = doc.createAccessor().setType('VEC3').setArray(pos).setBuffer(buf);
  const idxAcc = doc.createAccessor().setType('SCALAR').setArray(idx).setBuffer(buf);
  const prim = doc.createPrimitive().setAttribute('POSITION', posAcc).setIndices(idxAcc);
  const mesh = doc.createMesh('CurvedVesselHull').addPrimitive(prim);
  doc.createScene('Scene').addChild(doc.createNode('Vessel').setMesh(mesh));
  return new WebIO().writeBinary(doc);
}

describe('CARBON GATE 6 — scripts/vessel-to-glb/ Kalibrasyon (y=0, +Z, LOA) & gltfpack (< 3 MB) Doğrulaması', () => {
  it('Ham 3B modeli su hattı y=0, pruva ekseni +Z, tam boy LOA=186.5m ve < 3 MB bütçesine kalibre edip sıkıştırır', async () => {
    const rawGlb = await buildSampleCurvedHullGlb();

    const out = await executeVesselToGlbPipeline({
      imo: '9208679', // BLUE STAR MYCONOS (geçerli IMO kontrol basamağı)
      targetLoaMeters: 186.5,
      targetDraftMeters: 6.8,
      forwardAxis: '+Z',
      rawGlbBytes: rawGlb,
      preferredEngine: 'trellis2',
    });

    expect(out.finalGlbBytes.byteLength).toBeGreaterThan(100);
    expect(out.finalGlbBytes.byteLength).toBeLessThan(MAX_GLB_BYTES_LIMIT);
    expect(out.report.withinThreeMbBudget).toBe(true);
    expect(out.report.waterlinePivotY).toBe(0);
    expect(out.report.forwardAxis).toBe('+Z');
    expect(out.report.compressionFlags).toEqual(['-cc', '-tw', '-si', '0.35']);
    expect(out.report.measuredLoaMeters).toBeCloseTo(186.5, 0);
    expect(out.report.keelMinY).toBeCloseTo(-6.8, 0);
  });
});
