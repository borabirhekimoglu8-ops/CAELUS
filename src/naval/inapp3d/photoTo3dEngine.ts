/**
 * CAELUS in-app photo → 3D engine. Runs completely in the user's browser:
 *
 *   photo ─► U²-Net-p vessel mask (onnxruntime-web, WebAssembly)
 *         ─► silhouette-true hull + superstructure at the official LOA / beam / draft
 *         ─► the photo projected onto the mesh as its texture
 *         ─► textured .glb (X = length, bow +X, waterline y = 0)
 *
 * No server, no API key and no third-party 3D service is involved.
 */
import type { RawRgbaImage } from '../silhouetteExtractor';
import { getNavalSegmentationProvider } from '../silhouetteExtractor';
import { reconstructVesselFromProfile, type ProfileReconstructionStats } from './profileReconstruction';
import { segmentVesselInBrowser } from './u2netSegmenter';
import { encodeRgbPngStored, writeTexturedMeshGlb } from './glbWriter';

export const INAPP_PHOTO_3D_ENGINE = 'caelus-inapp-u2net-profile-v1';
const MAX_PHOTO_EDGE = 1280;
const MAX_TEXTURE_WIDTH = 2048;

export interface VesselDimensions {
  loaMeters: number;
  beamMeters: number;
  draftMeters: number;
}

export type InAppPhoto3dResult =
  | {
      ok: true;
      glbBytes: Uint8Array<ArrayBuffer>;
      engine: string;
      segmentation: 'u2netp' | 'heuristic';
      stats: ProfileReconstructionStats;
      generationMs: number;
    }
  | { ok: false; reason: string };

export interface TextureEncoder {
  (image: RawRgbaImage): Promise<{ bytes: Uint8Array; mimeType: 'image/jpeg' | 'image/png' }>;
}

/** Turns photo pixels + vessel mask into a textured GLB (pure; used by the browser path and tests). */
export async function buildVesselGlbFromMask(params: {
  image: RawRgbaImage;
  mask: Float32Array;
  dims: VesselDimensions;
  vesselName: string;
  imo: string;
  bowSide?: 'auto' | 'left' | 'right';
  encodeTexture?: TextureEncoder;
  segmentation: 'u2netp' | 'heuristic';
  otherSide?: { image: RawRgbaImage; mask: Float32Array };
}): Promise<{ glbBytes: Uint8Array<ArrayBuffer>; stats: ProfileReconstructionStats }> {
  const mesh = reconstructVesselFromProfile({
    image: params.image,
    mask: params.mask,
    loaMeters: params.dims.loaMeters,
    beamMeters: params.dims.beamMeters,
    draftMeters: params.dims.draftMeters,
    bowSide: params.bowSide ?? 'auto',
    otherSide: params.otherSide,
  });
  const encode: TextureEncoder =
    params.encodeTexture ?? (async (img) => ({ bytes: encodeRgbPngStored(img), mimeType: 'image/png' }));
  const image = await encode(mesh.texture);
  const glbBytes = writeTexturedMeshGlb({
    positions: mesh.positions,
    normals: mesh.normals,
    uvs: mesh.uvs,
    indices: mesh.indices,
    image,
    name: params.vesselName || `IMO ${params.imo}`,
    extras: {
      caelus: {
        engine: INAPP_PHOTO_3D_ENGINE,
        imo: params.imo,
        segmentation: params.segmentation,
        loaMeters: params.dims.loaMeters,
        beamMeters: params.dims.beamMeters,
        draftMeters: params.dims.draftMeters,
        bowSide: mesh.stats.bowSide,
        otherSidePhoto: mesh.stats.otherSideUsed,
        deskewDegrees: Number(mesh.stats.deskewDegrees.toFixed(2)),
        heightAboveWaterlineMeters: Number(mesh.stats.heightAboveWaterlineMeters.toFixed(2)),
      },
    },
  });
  return { glbBytes, stats: mesh.stats };
}

function makeCanvas(w: number, h: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** Decodes a photo blob to RGBA pixels, longest edge ≤ 1280 px. */
export async function decodePhotoToRgba(photo: Blob, maxEdge = MAX_PHOTO_EDGE): Promise<RawRgbaImage | null> {
  if (typeof createImageBitmap !== 'function') return null;
  try {
    const bmp = await createImageBitmap(photo);
    const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = makeCanvas(w, h);
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!ctx) return null;
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    const data = ctx.getImageData(0, 0, w, h);
    return { width: w, height: h, rgba: new Uint8ClampedArray(data.data) };
  } catch {
    return null;
  }
}

/** Browser texture encoder: JPEG through a canvas (falls back to PNG when no canvas encoder exists). */
export const encodeTextureWithCanvas: TextureEncoder = async (img) => {
  try {
    const scale = Math.min(1, MAX_TEXTURE_WIDTH / img.width);
    const src = makeCanvas(img.width, img.height);
    const sctx = src.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!sctx) throw new Error('NO_2D_CONTEXT');
    sctx.putImageData(new ImageData(new Uint8ClampedArray(img.rgba), img.width, img.height), 0, 0);
    let out: HTMLCanvasElement | OffscreenCanvas = src;
    if (scale < 1) {
      out = makeCanvas(Math.round(img.width * scale), Math.round(img.height * scale));
      const octx = out.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
      if (!octx) throw new Error('NO_2D_CONTEXT');
      octx.drawImage(src, 0, 0, out.width, out.height);
    }
    const blob =
      'convertToBlob' in out
        ? await out.convertToBlob({ type: 'image/jpeg', quality: 0.9 })
        : await new Promise<Blob | null>((resolve) => (out as HTMLCanvasElement).toBlob(resolve, 'image/jpeg', 0.9));
    if (!blob) throw new Error('JPEG_ENCODE_FAILED');
    return { bytes: new Uint8Array(await blob.arrayBuffer()), mimeType: 'image/jpeg' };
  } catch {
    return { bytes: encodeRgbPngStored(img), mimeType: 'image/png' };
  }
};

async function segment(image: RawRgbaImage): Promise<{ mask: Float32Array; kind: 'u2netp' | 'heuristic' }> {
  try {
    return { mask: await segmentVesselInBrowser(image), kind: 'u2netp' };
  } catch (err) {
    console.warn('[inapp3d] U²-Net unavailable, using the colour segmenter', err);
    const bin = await getNavalSegmentationProvider().segmentVesselMask(image);
    return { mask: Float32Array.from(bin), kind: 'heuristic' };
  }
}

/** Full in-browser pipeline: photo blob → textured, dimension-true GLB. */
export async function buildVesselGlbFromPhoto(params: {
  photo: Blob;
  dims: VesselDimensions;
  vesselName: string;
  imo: string;
  bowSide?: 'auto' | 'left' | 'right';
  /** Optional photo of the other side of the same ship. */
  otherSidePhoto?: Blob | null;
}): Promise<InAppPhoto3dResult> {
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
    const { glbBytes, stats } = await buildVesselGlbFromMask({
      image,
      mask: seg.mask,
      dims: params.dims,
      vesselName: params.vesselName,
      imo: params.imo,
      bowSide: params.bowSide,
      encodeTexture: encodeTextureWithCanvas,
      segmentation: seg.kind,
      otherSide,
    });
    const t1 = performance.now();
    return {
      ok: true,
      glbBytes,
      engine: INAPP_PHOTO_3D_ENGINE,
      segmentation: seg.kind,
      stats,
      generationMs: Math.round(t1 - t0),
    };
  } catch (err) {
    const code = err instanceof Error ? err.message : 'RECONSTRUCTION_FAILED';
    return { ok: false, reason: code };
  }
}
