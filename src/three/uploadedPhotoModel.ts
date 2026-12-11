/**
 * Turns a photo the user uploaded into a 3D model of THAT ship, inside the app. No third-party 3D service is
 * used; the photo is only shown (downsized, not stored) to the CAELUS Core vision agent on this app's server.
 *
 *  - `depth` (default): the depth twin (src/naval/depth): open AI models in the browser cut the ship out and
 *    read the depth of every pixel; the ship is rebuilt as a solid at the official dimensions, wearing the photo.
 *    The side the photo does not show comes from the user's other-side photo or another verified photo of the
 *    same ship (Vessel Photo Agent), when its outline agrees; otherwise it is mirrored.
 *  - `twin`: the digital twin engine (src/naval/twin) measures the ship in the photo and builds it
 *    from real parts — hull at the official dimensions, superstructure blocks, funnel, masts, windows,
 *    lifeboats, containers and an animated radar scanner — coloured from the photo.
 *  - `photo`: the photo-wrapped model (src/naval/inapp3d): the silhouette extruded at the official beam with
 *    the photo itself as its skin.
 */
import { buildVesselGlbFromPhoto } from '../naval/inapp3d/photoTo3dEngine';
import { buildDigitalTwinGlbFromPhoto } from '../naval/twin/digitalTwinEngine';
import { buildDepthTwinGlbFromPhoto } from '../naval/depth/depthTwinEngine';
import type { TwinPartProvenance } from '../naval/twin/twinBuilder';
import { saveImoVesselGlbToVault } from './glbVault';
import { readPhotoWithCoreVision } from '../data/photoViewAgentClient';
import { fetchAgentShipPhotos } from '../data/vesselPhotoAgentClient';

export type VesselModelEngine = 'depth' | 'twin' | 'photo';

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
  /** Depth twin: also use the Vessel Photo Agent's verified photos of this ship (default true). */
  useAgentPhotos?: boolean;
  /** Depth twin: model download / inference progress. */
  onProgress?: (stage: 'segmenting' | 'depth' | 'building', fraction: number) => void;
}): Promise<UploadedPhotoModelResult> {
  const dims = {
    loaMeters: Math.max(5, params.loaMeters),
    beamMeters: Math.max(1, params.beamMeters),
    draftMeters: params.draftMeters > 0.3 ? params.draftMeters : 2.05,
  };
  const engine = params.engine ?? 'depth';
  if (engine === 'depth' || engine === 'twin') {
    const build = engine === 'depth' ? buildDepthTwinGlbFromPhoto : buildDigitalTwinGlbFromPhoto;
    const res = await build({
      photo: params.file,
      dims,
      vesselName: params.vesselName,
      imo: params.imo,
      bowSide: params.bowSide,
      otherSidePhoto: params.otherSideFile ?? null,
      vesselType: params.vesselType ?? null,
      // CAELUS Core vision agent reads the camera angle and bow while the photo is segmented
      coreReading: readPhotoWithCoreVision(params.file),
      ...(engine === 'depth' && params.onProgress ? { onProgress: params.onProgress } : {}),
      // depth twin: other verified photos of this ship skin the side the uploaded photo does not show
      ...(engine === 'depth' && params.useAgentPhotos !== false
        ? { extraPhotos: fetchAgentShipPhotos({ imo: params.imo, vesselName: params.vesselName, vesselType: params.vesselType ?? null }) }
        : {}),
    });
    if (!res.ok) return res;
    if (/^\d{7}$/.test(params.imo)) await saveImoVesselGlbToVault(params.imo, res.glbBytes).catch(() => undefined);
    return { ...res, kind: engine, stats: res.stats };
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
