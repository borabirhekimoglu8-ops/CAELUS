/**
 * Turns a photo the user uploaded into a 3D model of THAT ship, inside the app. Nothing is sent to a server
 * or a third-party 3D service.
 *
 *  - `twin` (default): the digital twin engine (src/naval/twin) measures the ship in the photo and builds it
 *    from real parts — hull at the official dimensions, superstructure blocks, funnel, masts, windows,
 *    lifeboats, containers and an animated radar scanner — coloured from the photo.
 *  - `photo`: the photo-wrapped model (src/naval/inapp3d): the silhouette extruded at the official beam with
 *    the photo itself as its skin.
 */
import { buildVesselGlbFromPhoto } from '../naval/inapp3d/photoTo3dEngine';
import { buildDigitalTwinGlbFromPhoto } from '../naval/twin/digitalTwinEngine';
import type { TwinPartProvenance } from '../naval/twin/twinBuilder';
import { saveImoVesselGlbToVault } from './glbVault';
import { readPhotoWithCoreVision } from '../data/photoViewAgentClient';

export type VesselModelEngine = 'twin' | 'photo';

export type UploadedPhotoModelResult =
  | {
      ok: true;
      glbBytes: Uint8Array<ArrayBuffer>;
      engine: string;
      kind: VesselModelEngine;
      segmentation: 'u2netp' | 'heuristic';
      stats: { bowSide: 'left' | 'right' } & Record<string, unknown>;
      /** Where each part of a digital twin came from (twin only). */
      provenance: TwinPartProvenance[];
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
  /** Ship type from the official record, e.g. "container ship". */
  vesselType?: string | null;
  engine?: VesselModelEngine;
}): Promise<UploadedPhotoModelResult> {
  const dims = {
    loaMeters: Math.max(5, params.loaMeters),
    beamMeters: Math.max(1, params.beamMeters),
    draftMeters: params.draftMeters > 0.3 ? params.draftMeters : 2.05,
  };
  if ((params.engine ?? 'twin') === 'twin') {
    const res = await buildDigitalTwinGlbFromPhoto({
      photo: params.file,
      dims,
      vesselName: params.vesselName,
      imo: params.imo,
      bowSide: params.bowSide,
      otherSidePhoto: params.otherSideFile ?? null,
      vesselType: params.vesselType ?? null,
      // CAELUS Core vision agent reads the camera angle and bow while the photo is segmented
      coreReading: readPhotoWithCoreVision(params.file),
    });
    if (!res.ok) return res;
    if (/^\d{7}$/.test(params.imo)) await saveImoVesselGlbToVault(params.imo, res.glbBytes).catch(() => undefined);
    return { ...res, kind: 'twin', stats: res.stats };
  }
  const res = await buildVesselGlbFromPhoto({
    photo: params.file,
    dims,
    vesselName: params.vesselName,
    imo: params.imo,
    bowSide: params.bowSide,
    otherSidePhoto: params.otherSideFile ?? null,
  });
  if (!res.ok) return res;
  if (/^\d{7}$/.test(params.imo)) await saveImoVesselGlbToVault(params.imo, res.glbBytes).catch(() => undefined);
  return { ...res, kind: 'photo', stats: res.stats as unknown as { bowSide: 'left' | 'right' } & Record<string, unknown>, provenance: [] };
}
