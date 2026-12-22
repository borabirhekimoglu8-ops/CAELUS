/**
 * Depth twin engine (default photo → 3D path in Fleet Studio): the vessel mask and a per-pixel depth
 * map from open AI models running in the browser, turned into a solid, photo-skinned ship at the
 * official dimensions by `buildDepthRelief`. Falls back to the measured digital twin when the AI
 * models cannot run (old browser, offline before the first download).
 */
import type { RawRgbaImage } from '../silhouetteExtractor';
import { decodePhotoToRgba, encodeTextureWithCanvas, type TextureEncoder, type VesselDimensions } from '../inapp3d/photoTo3dEngine';
import { encodeRgbPngStored } from '../inapp3d/glbWriter';
import { segmentVesselInBrowser } from '../inapp3d/u2netSegmenter';
import { isCatamaranType, prepareProfile } from '../inapp3d/profileReconstruction';
import { hullOutlineCheck } from '../twin/twinMeasure';
import { writeMultiPartGlb } from '../twin/multiPartGlbWriter';
import { buildDigitalTwinGlbFromPhoto, type CoreVisionReading, type DigitalTwinResult } from '../twin/digitalTwinEngine';
import { buildDepthRelief, type DepthPhoto, type DepthRelief } from './depthRelief';
import { estimateDepthInBrowser } from './depthInBrowser';
import { depthCheckedMask } from './depthMask';

export const DEPTH_TWIN_ENGINE = 'caelus-depth-twin-v1';
/** Another photo of the same ship, with its credit when someone else took it. */
export interface ExtraShipPhoto { blob: Blob; credit?: string }

/** Other photos of the ship read per model (each costs a mask and a depth run, ~4 s). */
export const MAX_EXTRA_PHOTOS = 2;

/** Pure: pixels + mask + depth + official dimensions → GLB (browser path and tests). */
export async function buildDepthTwinGlb(params: {
  image: RawRgbaImage;
  mask: Float32Array;
  depth: Float32Array;
  dims: VesselDimensions;
  vesselName: string;
  imo: string;
  bowSide?: 'auto' | 'left' | 'right';
  vesselType?: string | null;
  coreReading?: CoreVisionReading | null;
  segmentation: 'u2netp' | 'u2netp+depth' | 'heuristic';
  encodeTexture?: TextureEncoder;
  /** More photos of the same ship: the side the main photo cannot see is skinned from them. */
  extraPhotos?: DepthPhoto[];
  /** Author and licence of the main photo, kept inside the model. */
  photoCredit?: string;
}): Promise<{ glbBytes: Uint8Array<ArrayBuffer>; relief: DepthRelief }> {
  const core = params.coreReading && params.coreReading.confidence > 0 ? params.coreReading : null;
  const relief = buildDepthRelief({
    image: params.image,
    mask: params.mask,
    depth: params.depth,
    loaMeters: params.dims.loaMeters,
    beamMeters: params.dims.beamMeters,
    draftMeters: params.dims.draftMeters,
    vesselType: params.vesselType,
    bowSide: params.bowSide ?? (core?.bowSide && core.confidence >= 0.7 ? core.bowSide : 'auto'),
    viewHint: core && core.yawDeg !== null ? { yawDeg: core.yawDeg, confidence: core.confidence } : null,
    extraPhotos: params.extraPhotos,
  });
  const encode: TextureEncoder = params.encodeTexture ?? (async (img) => ({ bytes: encodeRgbPngStored(img), mimeType: 'image/png' }));
  const images = await Promise.all(relief.images.map((img) => encode(img)));
  const glbBytes = writeMultiPartGlb({
    name: params.vesselName || `IMO ${params.imo}`,
    parts: relief.parts,
    materials: relief.materials,
    images,
    extras: {
      caelus: {
        engine: DEPTH_TWIN_ENGINE,
        imo: params.imo,
        ...(params.photoCredit ? { photoCredit: params.photoCredit } : {}),
        segmentation: params.segmentation,
        depthModel: 'depth-anything-v2-small',
        loaMeters: params.dims.loaMeters,
        beamMeters: params.dims.beamMeters,
        draftMeters: params.dims.draftMeters,
        bowSide: relief.bowSide,
        cameraYawDeg: Math.round((relief.view.yawRad * 180) / Math.PI),
        provenance: relief.provenance,
        stats: relief.stats,
      },
    },
  });
  return { glbBytes, relief };
}

/** Full in-browser pipeline. Same result shape as the digital twin, so the studio treats both alike. */
export async function buildDepthTwinGlbFromPhoto(params: {
  photo: Blob;
  /** Author and licence of `photo`, when someone else took it. */
  photoCredit?: string;
  dims: VesselDimensions;
  vesselName: string;
  imo: string;
  bowSide?: 'auto' | 'left' | 'right';
  otherSidePhoto?: Blob | null;
  /** More verified photos of this ship (e.g. from the Vessel Photo Agent); only used if they agree. */
  extraPhotos?: ExtraShipPhoto[] | Promise<ExtraShipPhoto[]>;
  vesselType?: string | null;
  coreReading?: Promise<CoreVisionReading | null> | null;
  onProgress?: (stage: 'segmenting' | 'depth' | 'building', fraction: number) => void;
}): Promise<DigitalTwinResult> {
  const t0 = performance.now();
  const image = await decodePhotoToRgba(params.photo);
  if (!image) return { ok: false, reason: 'PHOTO_NOT_READABLE' };
  const fallback = (why: unknown) => {
    console.warn('[depth-twin] falling back to the measured twin', why);
    return buildDigitalTwinGlbFromPhoto({ ...params });
  };
  try {
    params.onProgress?.('segmenting', 0);
    let mask = await segmentVesselInBrowser(image);
    params.onProgress?.('depth', 0);
    const depth = await estimateDepthInBrowser(image, (f) => params.onProgress?.('depth', f));
    const L = Math.max(5, params.dims.loaMeters);
    const catamaran = isCatamaranType(params.vesselType);
    const outlineLostIn = (img: RawRgbaImage, m: Float32Array) => {
      try {
        return Boolean(hullOutlineCheck(prepareProfile(img, m, 'auto', 'right', L, { catamaran })));
      } catch {
        return true;
      }
    };
    const outlineLost = (m: Float32Array) => outlineLostIn(image, m);
    let segmentation: 'u2netp' | 'u2netp+depth' = 'u2netp';
    // Where U²-Net-p lost part of the ship (a dark hull on dark water), the depth map finds it: the ship
    // stands nearer than what is seen behind it in the same row.
    const checked = depthCheckedMask(mask, depth, image.width, image.height, outlineLost(mask));
    if (checked.refined) {
      mask = checked.mask;
      segmentation = 'u2netp+depth';
    }
    const outlineUncertain = outlineLost(mask);
    // the other photos of this ship: each gets its own mask and depth (a failure only drops that photo)
    const found = params.extraPhotos ? await Promise.resolve(params.extraPhotos).catch(() => [] as ExtraShipPhoto[]) : [];
    const extraBlobs: ExtraShipPhoto[] = [...(params.otherSidePhoto ? [{ blob: params.otherSidePhoto }] : []), ...found].slice(0, MAX_EXTRA_PHOTOS);
    const extraPhotos: DepthPhoto[] = [];
    for (let n = 0; n < extraBlobs.length; n++) {
      try {
        const img = await decodePhotoToRgba(extraBlobs[n].blob);
        if (!img) continue;
        params.onProgress?.('depth', (n + 1) / (extraBlobs.length + 1));
        const m = await segmentVesselInBrowser(img);
        const d = await estimateDepthInBrowser(img);
        const c = depthCheckedMask(m, d, img.width, img.height, outlineLostIn(img, m));
        extraPhotos.push({ image: img, mask: c.mask, depth: d, credit: extraBlobs[n].credit });
      } catch (err) {
        console.warn('[depth-twin] extra photo skipped', err);
      }
    }
    params.onProgress?.('building', 0);
    const coreReading = params.coreReading ? await params.coreReading.catch(() => null) : null;
    const { glbBytes, relief } = await buildDepthTwinGlb({
      image,
      mask,
      depth,
      dims: params.dims,
      vesselName: params.vesselName,
      imo: params.imo,
      bowSide: params.bowSide,
      vesselType: params.vesselType,
      coreReading,
      segmentation,
      encodeTexture: encodeTextureWithCanvas,
      extraPhotos,
      photoCredit: params.photoCredit,
    });
    return {
      ok: true,
      glbBytes,
      engine: DEPTH_TWIN_ENGINE,
      segmentation: 'u2netp',
      stats: {
        blocks: 0,
        funnels: 0,
        masts: 0,
        windows: 0,
        lifeboats: 0,
        containers: 0,
        hullBands: 0,
        otherSideMeasured: relief.stats.sidesPhotographed > 1,
        liverySides: relief.stats.sidesPhotographed,
        railingPosts: 0,
        triangleCount: relief.stats.triangleCount,
        topHeight: relief.stats.topHeight,
        deckHeight: relief.stats.deckHeight,
        bowSide: relief.bowSide,
        cameraYawDeg: Math.round((relief.view.yawRad * 180) / Math.PI),
        outlineUncertain,
      },
      provenance: relief.provenance,
      generationMs: Math.round(performance.now() - t0),
    };
  } catch (err) {
    return fallback(err);
  }
}
