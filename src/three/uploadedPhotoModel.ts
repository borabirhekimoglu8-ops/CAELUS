/**
 * Turns a photo the user uploaded into a 3D model of THAT ship, inside the app: the in-app engine
 * (src/naval/inapp3d) segments the vessel, builds a silhouette-true hull at the official dimensions,
 * wraps the photo on it and writes a .glb. Nothing is sent to a server or a third-party 3D service.
 */
import { buildVesselGlbFromPhoto } from '../naval/inapp3d/photoTo3dEngine';
import type { ProfileReconstructionStats } from '../naval/inapp3d/profileReconstruction';
import { saveImoVesselGlbToVault } from './glbVault';

export type UploadedPhotoModelResult =
  | {
      ok: true;
      glbBytes: Uint8Array<ArrayBuffer>;
      engine: string;
      segmentation: 'u2netp' | 'heuristic';
      stats: ProfileReconstructionStats;
      generationMs: number;
    }
  | { ok: false; reason: string };

export async function modelUploadedPhoto(params: {
  file: Blob;
  imo: string;
  vesselName: string;
  loaMeters: number;
  beamMeters: number;
  draftMeters: number;
  /** `auto` detects the bow from the photo; `left`/`right` is the user's correction. */
  bowSide?: 'auto' | 'left' | 'right';
  /** Optional photo of the ship's other side. */
  otherSideFile?: Blob | null;
}): Promise<UploadedPhotoModelResult> {
  const res = await buildVesselGlbFromPhoto({
    photo: params.file,
    dims: {
      loaMeters: Math.max(5, params.loaMeters),
      beamMeters: Math.max(1, params.beamMeters),
      draftMeters: params.draftMeters > 0.3 ? params.draftMeters : 2.05,
    },
    vesselName: params.vesselName,
    imo: params.imo,
    bowSide: params.bowSide,
    otherSidePhoto: params.otherSideFile ?? null,
  });
  if (!res.ok) return res;
  await saveImoVesselGlbToVault(params.imo, res.glbBytes).catch(() => undefined);
  return res;
}
