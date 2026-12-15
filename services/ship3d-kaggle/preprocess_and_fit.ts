/**
 * Permissive pre-processing (Apache-2.0 U²-Net-p cutout, zero RMBG-2.0) and post-processing
 * (official LOA/beam fit + photo side profile verification) for Stage 2 Kaggle Pixal3D outputs.
 *
 * Reuses the exact in-app modules:
 *  - `src/naval/inapp3d/u2netSegmenter.ts` (`runU2netSession`, `public/models/u2netp.onnx`)
 *  - `src/naval/gen3d/generativeShipEngine.ts` (`shipCutout`, `readPhotoSide`)
 *  - `src/naval/inapp3d/glbWriter.ts` (`encodeRgbaPngStored`)
 *  - `src/naval/gen3d/generativeGlbFit.ts` (`fitGenerativeShipGlb`)
 *  - `src/naval/gen3d/photoProfileCheck.ts` (`MIN_PROFILE_AGREEMENT`)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RawRgbaImage } from '../../src/naval/silhouetteExtractor';
import { runU2netSession, type OrtLike, type OrtSessionLike } from '../../src/naval/inapp3d/u2netSegmenter';
import { encodeRgbaPngStored } from '../../src/naval/inapp3d/glbWriter';
import { readPhotoSide, shipCutout } from '../../src/naval/gen3d/generativeShipEngine';
import { fitGenerativeShipGlb, type GenerativeFitPhoto } from '../../src/naval/gen3d/generativeGlbFit';
import { MIN_PROFILE_AGREEMENT } from '../../src/naval/gen3d/photoProfileCheck';
import { compressGlbWithGltfpack } from '../../src/three/photoToGlbBridge';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const U2NET_ONNX_PATH = path.join(REPO_ROOT, 'public', 'models', 'u2netp.onnx');
const MAX_GLB_BYTES = 5 * 1024 * 1024;

let cachedNodeU2net: Promise<{ ort: OrtLike; session: OrtSessionLike }> | null = null;

async function getNodeU2net(): Promise<{ ort: OrtLike; session: OrtSessionLike }> {
  if (!cachedNodeU2net) {
    cachedNodeU2net = (async () => {
      const ortMod = (await import('onnxruntime-web')) as unknown as OrtLike;
      const modelBytes = new Uint8Array(fs.readFileSync(U2NET_ONNX_PATH));
      const session = await ortMod.InferenceSession.create(modelBytes, {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
      });
      return { ort: ortMod, session };
    })();
  }
  return cachedNodeU2net;
}

/** Pre-segments a decoded RGBA ship photo using Apache-2.0 U²-Net-p (zero non-commercial RMBG-2.0). */
export async function buildPermissiveCutoutForPixal3d(params: {
  image: RawRgbaImage;
  loaMeters: number;
  vesselType: string | null;
}): Promise<{ pngBytes: Uint8Array; photoSide: GenerativeFitPhoto | null }> {
  const { ort, session } = await getNodeU2net();
  const mask = await runU2netSession(ort, session, params.image);
  const cutout = shipCutout(params.image, mask, 1024);
  if (!cutout) throw new Error('NO_VESSEL_IN_PHOTO');
  const photoSide = readPhotoSide(params.image, mask, params.loaMeters, params.vesselType);
  const pngBytes = encodeRgbaPngStored(cutout);
  return { pngBytes, photoSide };
}

/**
 * Fits a raw Pixal3D GLB to official LOA/beam using `generativeGlbFit.ts` rules, checks its side
 * profile against the ship photo via `photoProfileCheck.ts`, and ensures output `< 5 MB`.
 */
export async function fitAndVerifyPixal3dGlb(params: {
  rawGlb: Uint8Array;
  loaMeters: number;
  beamMeters: number;
  vesselType?: string | null;
  bowSide?: 'auto' | 'left' | 'right';
  photoSide?: GenerativeFitPhoto | null;
}): Promise<
  | {
      ok: true;
      glbBytes: Uint8Array;
      stats: ReturnType<typeof fitGenerativeShipGlb>['stats'];
    }
  | {
      ok: false;
      reason: string;
      agreement: number | null;
    }
> {
  const fit = fitGenerativeShipGlb(params.rawGlb, { loaMeters: params.loaMeters, beamMeters: params.beamMeters }, {
    vesselType: params.vesselType ?? null,
    bowSide: params.bowSide ?? 'auto',
    photo: params.photoSide ?? null,
  });

  const match = fit.stats.photoMatch;
  if (match && match.best < MIN_PROFILE_AGREEMENT) {
    return {
      ok: false,
      reason: `PHOTO_PROFILE_MISMATCH:agreement=${match.best.toFixed(3)}<${MIN_PROFILE_AGREEMENT}`,
      agreement: match.best,
    };
  }

  let finalBytes: Uint8Array = fit.glb;
  if (finalBytes.byteLength >= MAX_GLB_BYTES) {
    try {
      const packed = await compressGlbWithGltfpack(finalBytes, ['-cc', '-tw', '-si', '0.35']);
      finalBytes = packed.packedGlb;
    } catch {
      // keep fit.glb and enforce size budget below
    }
  }
  if (finalBytes.byteLength >= MAX_GLB_BYTES) {
    return {
      ok: false,
      reason: `GLB_EXCEEDS_5MB_LIMIT:${finalBytes.byteLength}`,
      agreement: match?.best ?? null,
    };
  }

  return { ok: true, glbBytes: finalBytes, stats: fit.stats };
}
