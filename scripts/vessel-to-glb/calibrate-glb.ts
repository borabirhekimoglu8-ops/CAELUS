import { WebIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, dequantize, getBounds, prune, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import {
  GlbCalibrationSpecSchema,
  type GlbCalibrationSpec,
} from '../../src/contracts/glb';

export async function createCalibratedWebIO(): Promise<WebIO> {
  await MeshoptDecoder.ready;
  await MeshoptEncoder.ready;
  return new WebIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.decoder': MeshoptDecoder,
    'meshopt.encoder': MeshoptEncoder,
  });
}

export interface CalibratedGlbOutput {
  glbBytes: Uint8Array;
  measuredLoaMeters: number;
  measuredBeamMeters: number;
  measuredHeightMeters: number;
  keelMinY: number;
  waterlinePivotY: 0;
  forwardAxis: '+Z' | '+X';
}

/**
 * glTF-Transform kalibratörü:
 * - Gemi boy eksenini istenen pruva eksenine (`+Z` veya `+X`) hizalar,
 * - Tam boyu gerçek `targetLoaMeters` değerine ölçekler,
 * - Omurgayı `-targetDraftMeters` kotuna indirerek su hattı düzlemini tam `y = 0` yapar.
 */
export async function calibrateGlbWaterlineAndLoa(
  rawGlbBytes: Uint8Array,
  rawSpec: GlbCalibrationSpec
): Promise<CalibratedGlbOutput> {
  const spec = GlbCalibrationSpecSchema.parse(rawSpec);
  const io = await createCalibratedWebIO();
  const doc = await io.readBinary(rawGlbBytes);

  await doc.transform(dequantize(), dedup(), weld(), prune());

  const root = doc.getRoot();
  const scene = root.listScenes()[0];
  if (!scene) {
    throw new Error('Geçersiz .GLB: sahne düğümü bulunamadı.');
  }

  // Tüm düğüm dönüşümlerini sıfırlayıp ham tepe koordinatlarını tek bir ölçek/eksen uzayına topla
  for (const node of root.listNodes()) {
    node.setTranslation([0, 0, 0]);
    node.setRotation([0, 0, 0, 1]);
    node.setScale([1, 1, 1]);
  }

  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;

  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const el: [number, number, number] = [0, 0, 0];
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, el);
        if (el[0] < minX) minX = el[0];
        if (el[1] < minY) minY = el[1];
        if (el[2] < minZ) minZ = el[2];
        if (el[0] > maxX) maxX = el[0];
        if (el[1] > maxY) maxY = el[1];
        if (el[2] > maxZ) maxZ = el[2];
      }
    }
  }

  if (!Number.isFinite(minX)) {
    throw new Error('Geçersiz .GLB: POSITION özniteliği boş.');
  }

  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;
  const rawLength = Math.max(0.001, spanX, spanZ);
  const swapXz =
    (spec.forwardAxis === '+Z' && spanX > spanZ) ||
    (spec.forwardAxis === '+X' && spanZ > spanX);

  const scale = spec.targetLoaMeters / rawLength;
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;

  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const arr = pos.getArray();
      if (!(arr instanceof Float32Array)) continue;

      for (let i = 0; i < arr.length; i += 3) {
        const rx = (arr[i] - cx) * scale;
        const ry = (arr[i + 1] - minY) * scale - spec.targetDraftMeters;
        const rz = (arr[i + 2] - cz) * scale;

        if (swapXz) {
          arr[i] = rz;
          arr[i + 1] = ry;
          arr[i + 2] = rx;
        } else {
          arr[i] = rx;
          arr[i + 1] = ry;
          arr[i + 2] = rz;
        }
      }
      pos.setArray(arr);
    }
  }

  const outBytes = await io.writeBinary(doc);
  const verifyDoc = await io.readBinary(outBytes);
  const bounds = getBounds(verifyDoc.getRoot().listScenes()[0]);

  const outSpanX = bounds.max[0] - bounds.min[0];
  const outSpanY = bounds.max[1] - bounds.min[1];
  const outSpanZ = bounds.max[2] - bounds.min[2];

  const measuredLoaMeters = Number(
    (spec.forwardAxis === '+Z' ? outSpanZ : outSpanX).toFixed(2)
  );
  const measuredBeamMeters = Number(
    (spec.forwardAxis === '+Z' ? outSpanX : outSpanZ).toFixed(2)
  );

  return {
    glbBytes: outBytes,
    measuredLoaMeters,
    measuredBeamMeters,
    measuredHeightMeters: Number(outSpanY.toFixed(2)),
    keelMinY: Number(bounds.min[1].toFixed(2)),
    waterlinePivotY: 0,
    forwardAxis: spec.forwardAxis,
  };
}
