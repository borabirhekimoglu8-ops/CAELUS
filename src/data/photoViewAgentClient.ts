/**
 * Client for the CAELUS Core vision agent (`POST /api/v1/fleet/photo-view`): asks where the camera
 * stood for a ship photo and which way the bow points. The photo is sent downsized (longest edge
 * 768 px, JPEG) and is not stored. Any failure (offline, no AI binding, slow answer) returns null and
 * the in-app engine relies on its own measurements.
 */
import type { CoreVisionReading } from '../naval/twin/digitalTwinEngine';
import {
  assertContract,
  ContractMismatchError,
  PhotoViewReplySchema,
} from '../contracts/fleet';

const MAX_EDGE = 768;
const TIMEOUT_MS = 12_000;

async function photoToDataUrl(photo: Blob): Promise<string | null> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null;
  const bmp = await createImageBitmap(photo);
  const k = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bmp.width * k));
  canvas.height = Math.max(1, Math.round(bmp.height * k));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  return canvas.toDataURL('image/jpeg', 0.85);
}

/** Pure: parses a 200 `/api/v1/fleet/photo-view` JSON reply against the shared Zod contract (throws `CONTRACT_MISMATCH` on drift). */
export function parsePhotoViewReply(body: unknown): CoreVisionReading | null {
  const parsed = assertContract(PhotoViewReplySchema, body, 'POST /api/v1/fleet/photo-view');
  if (!parsed.bowSide && parsed.yawDeg === null) return null;
  return { bowSide: parsed.bowSide, yawDeg: parsed.yawDeg, confidence: parsed.confidence };
}

/** Pure: the endpoint's JSON → a reading the engine accepts, or null. */
export function toCoreVisionReading(body: unknown): CoreVisionReading | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  if (b.ok !== true) return null;
  const bowSide = b.bowSide === 'left' || b.bowSide === 'right' ? b.bowSide : null;
  const yawDeg = typeof b.yawDeg === 'number' && Number.isFinite(b.yawDeg) ? Math.max(-90, Math.min(90, b.yawDeg)) : null;
  const confidence = typeof b.confidence === 'number' && Number.isFinite(b.confidence) ? Math.max(0, Math.min(1, b.confidence)) : 0;
  if (!bowSide && yawDeg === null) return null;
  return { bowSide, yawDeg, confidence };
}

export async function readPhotoWithCoreVision(photo: Blob): Promise<CoreVisionReading | null> {
  try {
    const image = await photoToDataUrl(photo);
    if (!image) return null;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const resp = await fetch('/api/v1/fleet/photo-view', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ image }),
        signal: ctrl.signal,
      });
      if (!resp.ok) return null;
      return parsePhotoViewReply(await resp.json());
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    if (err instanceof ContractMismatchError) throw err;
    return null;
  }
}
