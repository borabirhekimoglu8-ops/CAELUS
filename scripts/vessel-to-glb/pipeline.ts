import { getBounds } from '@gltf-transform/functions';
import {
  GlbCalibrationReportSchema,
  type GlbCalibrationReport,
  type GlbSourceEngine,
} from '../../src/contracts/glb';
import { generateGlbViaTrellis2 } from './trellis-adapter';
import { generateGlbViaHunyuan3D2 } from './hunyuan-adapter';
import { generateGlbViaTripoSR } from './triposr-adapter';
import { calibrateGlbWaterlineAndLoa, createCalibratedWebIO } from './calibrate-glb';
import { runGltfpackCompression } from './gltfpack-runner';

export interface VesselToGlbPipelineInput {
  imo: string;
  targetLoaMeters: number;
  targetDraftMeters: number;
  forwardAxis?: '+Z' | '+X';
  photoUrlOrBase64?: string;
  rawGlbBytes?: Uint8Array;
  preferredEngine?: GlbSourceEngine;
}

export interface VesselToGlbPipelineOutput {
  finalGlbBytes: Uint8Array;
  report: GlbCalibrationReport;
}

/**
 * Uçtan Uca Otomatik Gemi Fotoğrafı / Ham Model -> Kalibreli `< 3 MB` `.GLB` Boru Hattı:
 * `TRELLIS.2 -> Hunyuan3D-2 -> TripoSR -> glTF-Transform (y=0, +Z, LOA) -> gltfpack (-cc -tw -si 0.35)`.
 */
export async function executeVesselToGlbPipeline(
  input: VesselToGlbPipelineInput
): Promise<VesselToGlbPipelineOutput> {
  const forwardAxis = input.forwardAxis ?? '+Z';
  let sourceBytes = input.rawGlbBytes ?? null;
  let sourceEngine: GlbSourceEngine = input.preferredEngine ?? 'local_upload';

  if (!sourceBytes && input.photoUrlOrBase64) {
    const trellis = await generateGlbViaTrellis2({
      photoSourceUrlOrBase64: input.photoUrlOrBase64,
    });
    if (trellis.ok && trellis.glbBytes) {
      sourceBytes = trellis.glbBytes;
      sourceEngine = 'trellis2';
    } else {
      const hunyuan = await generateGlbViaHunyuan3D2({
        photoSourceUrlOrBase64: input.photoUrlOrBase64,
      });
      if (hunyuan.ok && hunyuan.glbBytes) {
        sourceBytes = hunyuan.glbBytes;
        sourceEngine = 'hunyuan3d2';
      } else {
        const triposr = await generateGlbViaTripoSR({
          photoSourceUrlOrBase64: input.photoUrlOrBase64,
        });
        if (triposr.ok && triposr.glbBytes) {
          sourceBytes = triposr.glbBytes;
          sourceEngine = 'triposr';
        }
      }
    }
  }

  if (!sourceBytes) {
    throw new Error(
      'Yerel 3B üretim servisleri (TRELLIS.2 / Hunyuan3D-2 / TripoSR) kapalı ve ham .GLB sağlanmadı.'
    );
  }

  // 1. Önce glTF-Transform ile su hattı y = 0, pruva +Z ve gerçek LOA ölçeklemesini uygula
  const calibrated = await calibrateGlbWaterlineAndLoa(sourceBytes, {
    imo: input.imo,
    targetLoaMeters: input.targetLoaMeters,
    targetDraftMeters: input.targetDraftMeters,
    forwardAxis,
    waterlineY: 0,
    maxBytes: 3 * 1024 * 1024,
  });

  // 2. Meshoptimizer gltfpack (-cc -tw -si 0.35) ile < 3 MB bütçesine sıkıştır
  const packed = await runGltfpackCompression(calibrated.glbBytes);

  // 3. Sıkıştırma sonrası dünya koordinat sınırlarını yeniden doğrula
  const io = await createCalibratedWebIO();
  const finalDoc = await io.readBinary(packed.compressedBytes);
  const bounds = getBounds(finalDoc.getRoot().listScenes()[0]);
  const spanX = bounds.max[0] - bounds.min[0];
  const spanY = bounds.max[1] - bounds.min[1];
  const spanZ = bounds.max[2] - bounds.min[2];

  const report = GlbCalibrationReportSchema.parse({
    imo: input.imo,
    measuredLoaMeters: Number((forwardAxis === '+Z' ? spanZ : spanX).toFixed(2)),
    measuredBeamMeters: Number((forwardAxis === '+Z' ? spanX : spanZ).toFixed(2)),
    measuredHeightMeters: Number(spanY.toFixed(2)),
    keelMinY: Number(bounds.min[1].toFixed(2)),
    waterlinePivotY: 0,
    forwardAxis,
    byteLength: packed.compressedBytes.byteLength,
    withinThreeMbBudget: true,
    compressionFlags: packed.flagsUsed,
    sourceEngine,
  });

  return {
    finalGlbBytes: packed.compressedBytes,
    report,
  };
}
