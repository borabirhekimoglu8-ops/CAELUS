/**
 * Turns a photo the user uploaded into a 3D hull: the photo is shrunk in the browser, sent to
 * `/api/v1/fleet/image-to-3d` (TRELLIS) and the returned mesh is scaled to the vessel's length and
 * waterline. The parametric hull is never presented as the photo's model.
 */
import { normalizeShipGlbWaterlineAndLoa, saveImoVesselGlbToVault } from './glbVault';

export type UploadedPhotoModelResult =
  | { ok: true; glbBytes: Uint8Array<ArrayBuffer>; engine: string; cacheHit: boolean; normalized: boolean }
  | { ok: false; reason: string };

const MAX_EDGE = 1280;

function hasGlbMagic(b: Uint8Array): boolean {
  return b.byteLength > 64 && b[0] === 0x67 && b[1] === 0x6c && b[2] === 0x54 && b[3] === 0x46;
}

export async function photoFileToJpegDataUrl(file: Blob): Promise<string | null> {
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') return null;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    return canvas.toDataURL('image/jpeg', 0.9);
  } catch {
    return null;
  }
}

export async function modelUploadedPhoto(params: {
  file: Blob;
  imo: string;
  vesselName: string;
  loaMeters: number;
  draftMeters: number;
  fetchImpl?: typeof fetch;
}): Promise<UploadedPhotoModelResult> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const dataUrl = await photoFileToJpegDataUrl(params.file);
  if (!dataUrl) return { ok: false, reason: 'PHOTO_NOT_READABLE' };
  let resp: Response;
  try {
    resp = await fetchImpl('/api/v1/fleet/image-to-3d', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageDataUrl: dataUrl, imo: params.imo, vesselName: params.vesselName }),
    });
  } catch {
    return { ok: false, reason: 'NETWORK_ERROR' };
  }
  const ct = (resp.headers.get('content-type') || '').toLowerCase();
  if (!resp.ok || !ct.includes('model/gltf-binary')) {
    let reason = `HTTP_${resp.status}`;
    try {
      const j = (await resp.json()) as { reason?: string; error?: string };
      reason = j.reason || j.error || reason;
    } catch {
      // keep the status code
    }
    return { ok: false, reason };
  }
  const raw = new Uint8Array(await resp.arrayBuffer());
  if (!hasGlbMagic(raw)) return { ok: false, reason: 'INVALID_GLB' };
  let glbBytes: Uint8Array<ArrayBuffer> = raw;
  let normalized = false;
  if (params.loaMeters > 5) {
    try {
      const norm = await normalizeShipGlbWaterlineAndLoa(
        raw,
        params.loaMeters,
        params.draftMeters > 0.5 ? params.draftMeters : 2.05,
        { alignLengthToX: true }
      );
      if (hasGlbMagic(norm.glbBytes)) {
        glbBytes = new Uint8Array(norm.glbBytes);
        normalized = true;
      }
    } catch {
      // keep the raw mesh
    }
  }
  await saveImoVesselGlbToVault(params.imo, glbBytes).catch(() => undefined);
  return {
    ok: true,
    glbBytes,
    engine: resp.headers.get('x-caelus-3d-engine') || 'image-to-3d',
    cacheHit: resp.headers.get('x-caelus-3d-cache') === 'HIT',
    normalized,
  };
}
