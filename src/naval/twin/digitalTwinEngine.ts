/**
 * CAELUS digital twin engine — runs in the browser:
 *
 *   ship photo ─► U²-Net-p vessel mask ─► measurements (outline, decks, blocks, funnel, masts, windows,
 *   lifeboats, containers, paint)  +  official LOA / beam / draft  ─► multi-part .glb
 *
 * The model is real geometry (hull, superstructure, glass, containers, lifeboats, a radar scanner node the
 * app rotates), coloured per part from the photo. Every part records where it came from: the official
 * record, a measurement in the photo, or a naval-architecture rule for what a photo cannot show.
 */
import type { RawRgbaImage } from '../silhouetteExtractor';
import { getNavalSegmentationProvider } from '../silhouetteExtractor';
import { segmentVesselInBrowser } from '../inapp3d/u2netSegmenter';
import {
  decodePhotoToRgba,
  encodeTextureWithCanvas,
  type TextureEncoder,
  type VesselDimensions,
} from '../inapp3d/photoTo3dEngine';
import { encodeRgbPngStored } from '../inapp3d/glbWriter';
import { measureVesselFromPhoto } from './twinMeasure';
import { buildTwinGeometry, type BuiltTwin, type TwinPartProvenance } from './twinBuilder';
import { writeMultiPartGlb } from './multiPartGlbWriter';
import type { PhotoView } from '../inapp3d/photoView';
import { prepareProfile, isCatamaranType } from '../inapp3d/profileReconstruction';

/** CAELUS Core vision agent's reading of the photo (see src/data/photoViewAgentClient.ts). */
export interface CoreVisionReading {
  bowSide: 'left' | 'right' | null;
  /** Degrees off the beam: + bow quarter, − stern quarter, 0 side-on; null when not read. */
  yawDeg: number | null;
  confidence: number;
}

/** Silhouette bow cues weaker than this leave the bow direction to a confident vision reading. */
export const WEAK_BOW_CUE = 0.45;

export const DIGITAL_TWIN_ENGINE = 'caelus-digital-twin-v1';

export type DigitalTwinResult =
  | {
      ok: true;
      glbBytes: Uint8Array<ArrayBuffer>;
      engine: string;
      segmentation: 'u2netp' | 'heuristic';
      stats: BuiltTwin['stats'] & { bowSide: 'left' | 'right'; cameraYawDeg: number; outlineUncertain: boolean };
      provenance: TwinPartProvenance[];
      generationMs: number;
    }
  | { ok: false; reason: string };

/** Pure: pixels + masks + official dimensions → digital twin GLB (used by the browser path and tests). */
export async function buildDigitalTwinGlbFromMask(params: {
  image: RawRgbaImage;
  mask: Float32Array;
  dims: VesselDimensions;
  vesselName: string;
  imo: string;
  bowSide?: 'auto' | 'left' | 'right';
  otherSide?: { image: RawRgbaImage; mask: Float32Array };
  segmentation: 'u2netp' | 'heuristic';
  vesselType?: string | null;
  /** Encodes the livery photo textures (default: stored PNG, so it works without a canvas). */
  encodeTexture?: TextureEncoder;
  /** CAELUS Core vision agent's reading, when it ran: a hint for the camera angle and the bow. */
  coreReading?: CoreVisionReading | null;
}): Promise<{ glbBytes: Uint8Array<ArrayBuffer>; twin: BuiltTwin; bowSide: 'left' | 'right'; view: PhotoView | null; outlineUncertain: boolean }> {
  const core = params.coreReading && params.coreReading.confidence > 0 ? params.coreReading : null;
  let bowSide = params.bowSide ?? 'auto';
  let bowFromCore = false;
  if (bowSide === 'auto' && core?.bowSide && core.confidence >= 0.7) {
    // the silhouette decides unless its cues are weak; then the vision reading does
    const prof = prepareProfile(params.image, params.mask, 'auto', 'right', Math.max(5, params.dims.loaMeters), {
      catamaran: isCatamaranType(params.vesselType),
    });
    if (Math.abs(prof.cues.score) < WEAK_BOW_CUE) {
      bowSide = core.bowSide;
      bowFromCore = core.bowSide !== prof.bowSide;
    }
  }
  const m = measureVesselFromPhoto({
    image: params.image,
    mask: params.mask,
    loaMeters: params.dims.loaMeters,
    beamMeters: params.dims.beamMeters,
    draftMeters: params.dims.draftMeters,
    bowSide,
    otherSide: params.otherSide,
    vesselType: params.vesselType,
    viewHint: core && core.yawDeg !== null ? { yawDeg: core.yawDeg, confidence: core.confidence } : null,
  });
  const twin = buildTwinGeometry(m);
  if (bowFromCore) {
    twin.provenance.push({
      part: 'camera',
      source: 'photo-measured',
      detail: `bow direction read by the CAELUS Core vision agent (the silhouette cues were too weak to decide)`,
    });
  }
  const encode: TextureEncoder =
    params.encodeTexture ?? (async (img) => ({ bytes: encodeRgbPngStored(img), mimeType: 'image/png' }));
  const images = await Promise.all(twin.images.map((img) => encode(img)));
  const glbBytes = writeMultiPartGlb({
    name: params.vesselName || `IMO ${params.imo}`,
    parts: twin.parts,
    materials: twin.materials,
    images,
    extras: {
      caelus: {
        engine: DIGITAL_TWIN_ENGINE,
        imo: params.imo,
        segmentation: params.segmentation,
        loaMeters: params.dims.loaMeters,
        beamMeters: params.dims.beamMeters,
        draftMeters: params.dims.draftMeters,
        bowSide: m.bowSide,
        cameraYawDeg: m.view ? Math.round((m.view.yawRad * 180) / Math.PI) : 0,
        provenance: twin.provenance,
        stats: twin.stats,
      },
    },
  });
  return { glbBytes, twin, bowSide: m.bowSide, view: m.view ?? null, outlineUncertain: Boolean(m.outlineWarning) };
}

async function segment(image: RawRgbaImage): Promise<{ mask: Float32Array; kind: 'u2netp' | 'heuristic' }> {
  try {
    return { mask: await segmentVesselInBrowser(image), kind: 'u2netp' };
  } catch (err) {
    console.warn('[twin] U²-Net unavailable, using the colour segmenter', err);
    const bin = await getNavalSegmentationProvider().segmentVesselMask(image);
    return { mask: Float32Array.from(bin), kind: 'heuristic' };
  }
}

/** Full in-browser pipeline: photo blob(s) + official dimensions → digital twin GLB. */
export async function buildDigitalTwinGlbFromPhoto(params: {
  photo: Blob;
  dims: VesselDimensions;
  vesselName: string;
  imo: string;
  bowSide?: 'auto' | 'left' | 'right';
  otherSidePhoto?: Blob | null;
  vesselType?: string | null;
  /** CAELUS Core vision agent's reading, started in parallel with segmentation. */
  coreReading?: Promise<CoreVisionReading | null> | null;
}): Promise<DigitalTwinResult> {
  const t0 = performance.now();
  const image = await decodePhotoToRgba(params.photo);
  if (!image) return { ok: false, reason: 'PHOTO_NOT_READABLE' };
  try {
    const seg = await segment(image);
    let otherSide: { image: RawRgbaImage; mask: Float32Array } | undefined;
    if (params.otherSidePhoto) {
      const img2 = await decodePhotoToRgba(params.otherSidePhoto);
      if (img2) otherSide = { image: img2, mask: (await segment(img2)).mask };
    }
    const coreReading = params.coreReading ? await params.coreReading.catch(() => null) : null;
    const { glbBytes, twin, bowSide, view, outlineUncertain } = await buildDigitalTwinGlbFromMask({
      coreReading,
      image,
      mask: seg.mask,
      dims: params.dims,
      vesselName: params.vesselName,
      imo: params.imo,
      bowSide: params.bowSide,
      otherSide,
      segmentation: seg.kind,
      vesselType: params.vesselType,
      encodeTexture: encodeTextureWithCanvas,
    });
    return {
      ok: true,
      glbBytes,
      engine: DIGITAL_TWIN_ENGINE,
      segmentation: seg.kind,
      stats: { ...twin.stats, bowSide, cameraYawDeg: view ? Math.round((view.yawRad * 180) / Math.PI) : 0, outlineUncertain },
      provenance: twin.provenance,
      generationMs: Math.round(performance.now() - t0),
    };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : 'TWIN_BUILD_FAILED' };
  }
}
