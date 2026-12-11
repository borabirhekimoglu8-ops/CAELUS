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
 *  - `generative`: the ship cut out in the browser goes through this app's server to its own GPU service
 *    (Microsoft TRELLIS.2, MIT), which generates the whole ship, every side included; the browser fits it
 *    to the official length and beam. When the service is not set up, busy or out of today's quota, the
 *    depth twin is built instead and the result says why (`generativeFallback`).
 */
import { buildVesselGlbFromPhoto } from '../naval/inapp3d/photoTo3dEngine';
import { buildDigitalTwinGlbFromPhoto } from '../naval/twin/digitalTwinEngine';
import { buildDepthTwinGlbFromPhoto } from '../naval/depth/depthTwinEngine';
import type { TwinPartProvenance } from '../naval/twin/twinBuilder';
import { saveImoVesselGlbToVault } from './glbVault';
import { readPhotoWithCoreVision } from '../data/photoViewAgentClient';
import { fetchAgentShipPhotos } from '../data/vesselPhotoAgentClient';
import { buildGenerativeShipGlbFromPhoto } from '../naval/gen3d/generativeShipEngine';

export type VesselModelEngine = 'generative' | 'depth' | 'twin' | 'photo';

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
  onProgress?: (stage: 'segmenting' | 'depth' | 'generating' | 'building', fraction: number) => void;
}): Promise<UploadedPhotoModelResult> {
  const dims = {
    loaMeters: Math.max(5, params.loaMeters),
    beamMeters: Math.max(1, params.beamMeters),
    draftMeters: params.draftMeters > 0.3 ? params.draftMeters : 2.05,
  };
  const engine = params.engine ?? 'depth';
  let generativeFallback: string | null = null;
  if (engine === 'generative') {
    const gen = await buildGenerativeShipGlbFromPhoto({
      photo: params.file,
      dims,
      vesselType: params.vesselType ?? null,
      flipBow: params.bowSide === 'left',
      ...(params.onProgress ? { onProgress: params.onProgress } : {}),
    });
    if (gen.ok) {
      if (/^\d{7}$/.test(params.imo)) await saveImoVesselGlbToVault(params.imo, gen.glbBytes).catch(() => undefined);
      return { ...gen, kind: 'generative', stats: { ...gen.stats } };
    }
    if (gen.reason === 'PHOTO_NOT_READABLE' || gen.reason === 'NO_VESSEL_IN_PHOTO') return gen;
    generativeFallback = gen.reason;
  }
  if (engine === 'generative' || engine === 'depth' || engine === 'twin') {
    const build = engine === 'twin' ? buildDigitalTwinGlbFromPhoto : buildDepthTwinGlbFromPhoto;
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
      ...(engine !== 'twin' && params.onProgress ? { onProgress: params.onProgress } : {}),
      // depth twin: other verified photos of this ship skin the side the uploaded photo does not show
      ...(engine !== 'twin' && params.useAgentPhotos !== false
        ? { extraPhotos: fetchAgentShipPhotos({ imo: params.imo, vesselName: params.vesselName, vesselType: params.vesselType ?? null }) }
        : {}),
    });
    if (!res.ok) return res;
    if (/^\d{7}$/.test(params.imo)) await saveImoVesselGlbToVault(params.imo, res.glbBytes).catch(() => undefined);
    const kind: VesselModelEngine = engine === 'twin' ? 'twin' : 'depth';
    return { ...res, kind, stats: { ...res.stats, ...(generativeFallback ? { generativeFallback } : {}) } };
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
