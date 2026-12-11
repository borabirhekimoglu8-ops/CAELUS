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

export const DIGITAL_TWIN_ENGINE = 'caelus-digital-twin-v1';

export type DigitalTwinResult =
  | {
      ok: true;
      glbBytes: Uint8Array<ArrayBuffer>;
      engine: string;
      segmentation: 'u2netp' | 'heuristic';
      stats: BuiltTwin['stats'] & { bowSide: 'left' | 'right' };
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
}): Promise<{ glbBytes: Uint8Array<ArrayBuffer>; twin: BuiltTwin; bowSide: 'left' | 'right' }> {
  const m = measureVesselFromPhoto({
    image: params.image,
    mask: params.mask,
    loaMeters: params.dims.loaMeters,
    beamMeters: params.dims.beamMeters,
    draftMeters: params.dims.draftMeters,
    bowSide: params.bowSide,
    otherSide: params.otherSide,
    vesselType: params.vesselType,
  });
  const twin = buildTwinGeometry(m);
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
        provenance: twin.provenance,
        stats: twin.stats,
      },
    },
  });
  return { glbBytes, twin, bowSide: m.bowSide };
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
    const { glbBytes, twin, bowSide } = await buildDigitalTwinGlbFromMask({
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
      stats: { ...twin.stats, bowSide },
      provenance: twin.provenance,
      generationMs: Math.round(performance.now() - t0),
    };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : 'TWIN_BUILD_FAILED' };
  }
}
