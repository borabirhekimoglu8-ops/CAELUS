/**
 * Generative ship model: the photo's ship is cut out in the browser (U²-Net-p, the same mask the other
 * engines use), and only that cutout goes through this app's own server to its own GPU service, which runs
 * Microsoft TRELLIS.2 (MIT) and returns a complete textured 3D ship, every side included. The browser then
 * fits it to the official length and beam (src/naval/gen3d/generativeGlbFit.ts).
 *
 * The shape is the model's estimate from one photo, labelled as AI-generated; sizes come from the
 * official record. The generated ship's side elevation is then checked against the ship's outline in the
 * photo (src/naval/gen3d/photoProfileCheck.ts, no paid service): the match orients the bow, and a model
 * that does not look like the photo's ship is refused, so the depth twin is shown instead. When the GPU service is not set up, busy or out of today's quota, the caller falls
 * back to the depth twin.
 */
import type { RawRgbaImage } from '../silhouetteExtractor';
import type { TwinPartProvenance } from '../twin/twinBuilder';
import { decodePhotoToRgba } from '../inapp3d/photoTo3dEngine';
import { segmentVesselInBrowser } from '../inapp3d/u2netSegmenter';
import { encodeRgbaPngStored } from '../inapp3d/glbWriter';
import { isCatamaranType, prepareProfile } from '../inapp3d/profileReconstruction';
import { fitGenerativeShipGlb, type GenerativeFitPhoto, type GenerativeFitResult } from './generativeGlbFit';
import { MIN_PROFILE_AGREEMENT, photoSideProfile } from './photoProfileCheck';

export const GENERATIVE_SHIP_ENGINE = 'microsoft-trellis2-4b';
export const SHIP3D_ENDPOINT = '/api/v1/fleet/ship3d';
const POLL_MS = 4000;
const DEADLINE_MS = 8 * 60 * 1000;
const CUTOUT_MAX_EDGE = 1024;

export type GenerativeShipResult =
  | {
      ok: true;
      glbBytes: Uint8Array<ArrayBuffer>;
      engine: string;
      segmentation: 'u2netp';
      stats: GenerativeFitResult['stats'] & { gpuSeconds: number | null };
      provenance: TwinPartProvenance[];
      generationMs: number;
    }
  | { ok: false; reason: GenerativeFailure };

export type GenerativeFailure =
  | 'PHOTO_NOT_READABLE'
  | 'NO_VESSEL_IN_PHOTO'
  | 'GENERATIVE_NOT_CONFIGURED'
  | 'GENERATIVE_DAILY_LIMIT'
  | 'GENERATIVE_UNAVAILABLE'
  | 'GENERATIVE_TIMEOUT'
  | 'GENERATIVE_FAILED'
  /** The generated model's side outline does not match the ship in the photo. */
  | 'GENERATIVE_SHAPE_MISMATCH';

/** Keeps only the largest 4-connected region of the mask (drops a tug, a crane, a bird) and returns its box. */
export function largestMaskRegion(mask: Float32Array, width: number, height: number): { keep: Uint8Array; box: [number, number, number, number] | null } {
  const label = new Int32Array(width * height);
  const keep = new Uint8Array(width * height);
  let best = 0, bestSize = 0, cur = 0;
  const stack: number[] = [];
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] < 0.5 || label[i]) continue;
    cur++;
    let size = 0;
    label[i] = cur;
    stack.push(i);
    while (stack.length) {
      const p = stack.pop() as number;
      size++;
      const x = p % width, y = (p - x) / width;
      const nb = [x > 0 ? p - 1 : -1, x < width - 1 ? p + 1 : -1, y > 0 ? p - width : -1, y < height - 1 ? p + width : -1];
      for (const q of nb) if (q >= 0 && !label[q] && mask[q] >= 0.5) { label[q] = cur; stack.push(q); }
    }
    if (size > bestSize) { bestSize = size; best = cur; }
  }
  if (!best) return { keep, box: null };
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let i = 0; i < label.length; i++) {
    if (label[i] !== best) continue;
    keep[i] = 1;
    const x = i % width, y = (i - x) / width;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { keep, box: [x0, y0, x1, y1] };
}

/** RGBA cutout of the ship: the photo where the (largest) mask region is, transparent elsewhere, cropped with a margin. */
export function shipCutout(image: RawRgbaImage, mask: Float32Array, maxEdge = CUTOUT_MAX_EDGE): RawRgbaImage | null {
  const { keep, box } = largestMaskRegion(mask, image.width, image.height);
  if (!box) return null;
  const [bx0, by0, bx1, by1] = box;
  const bw = bx1 - bx0 + 1, bh = by1 - by0 + 1;
  if (bw * bh < 0.002 * image.width * image.height) return null;
  const pad = Math.round(0.04 * Math.max(bw, bh));
  const x0 = Math.max(0, bx0 - pad), y0 = Math.max(0, by0 - pad);
  const x1 = Math.min(image.width - 1, bx1 + pad), y1 = Math.min(image.height - 1, by1 + pad);
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const k = Math.min(1, maxEdge / Math.max(cw, ch));
  const ow = Math.max(1, Math.round(cw * k)), oh = Math.max(1, Math.round(ch * k));
  const rgba = new Uint8ClampedArray(ow * oh * 4);
  for (let y = 0; y < oh; y++) {
    const sy = Math.min(image.height - 1, y0 + Math.floor(y / k));
    for (let x = 0; x < ow; x++) {
      const sx = Math.min(image.width - 1, x0 + Math.floor(x / k));
      const s = sy * image.width + sx;
      const d = (y * ow + x) * 4;
      rgba[d] = image.rgba[s * 4];
      rgba[d + 1] = image.rgba[s * 4 + 1];
      rgba[d + 2] = image.rgba[s * 4 + 2];
      rgba[d + 3] = keep[s] ? Math.round(255 * Math.min(1, Math.max(0.5, mask[s]))) : 0;
    }
  }
  return { width: ow, height: oh, rgba };
}

async function encodeCutoutPng(cutout: RawRgbaImage): Promise<Uint8Array> {
  if (typeof OffscreenCanvas !== 'undefined') {
    try {
      const canvas = new OffscreenCanvas(cutout.width, cutout.height);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.putImageData(new ImageData(new Uint8ClampedArray(cutout.rgba), cutout.width, cutout.height), 0, 0);
        const blob = await canvas.convertToBlob({ type: 'image/png' });
        return new Uint8Array(await blob.arrayBuffer());
      }
    } catch {
      // fall through to the stored PNG encoder
    }
  }
  return encodeRgbaPngStored(cutout);
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** The GLB each photo produced, kept for this session so re-fitting (e.g. Flip Bow) never re-runs the GPU. */
const generatedByPhoto = new WeakMap<Blob, { glb: Uint8Array; gpuSeconds: number | null; photo: GenerativeFitPhoto | null }>();

/** The ship's side outline and bow cues in the photo, or null when the photo's outline cannot be read. */
export function readPhotoSide(image: RawRgbaImage, mask: Float32Array, loaMeters: number, vesselType: string | null): GenerativeFitPhoto | null {
  try {
    // 'left'/'left': keep the photo as it is (only levelled to the waterline), so left and right stay the photo's
    const prof = prepareProfile(image, mask, 'left', 'left', Math.max(5, loaMeters), { catamaran: isCatamaranType(vesselType) });
    const profile = photoSideProfile({ bin: prof.bin, width: prof.plane.width, xMin: prof.xMin, xMax: prof.xMax, yWL: prof.yWL });
    return profile.some((v) => v > 0) ? { profile, bowRightScore: prof.cues.score } : null;
  } catch {
    return null;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Sends a PNG cutout to the GPU service and waits for the GLB. */
export async function generateShipGlbFromCutout(
  png: Uint8Array,
  opts: { fetchImpl?: typeof fetch; onProgress?: (fraction: number) => void; pollMs?: number; deadlineMs?: number; now?: () => number } = {}
): Promise<{ ok: true; glb: Uint8Array; gpuSeconds: number | null } | { ok: false; reason: GenerativeFailure }> {
  const f = opts.fetchImpl ?? fetch;
  const now = opts.now ?? (() => performance.now());
  const submit = await f(SHIP3D_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cutoutPngBase64: toBase64(png), resolution: '1024' }),
  }).catch(() => null);
  if (!submit) return { ok: false, reason: 'GENERATIVE_UNAVAILABLE' };
  if (submit.status === 503) return { ok: false, reason: 'GENERATIVE_NOT_CONFIGURED' };
  if (submit.status === 429) return { ok: false, reason: 'GENERATIVE_DAILY_LIMIT' };
  const job = submit.ok ? ((await submit.json().catch(() => null)) as { job?: string } | null)?.job : null;
  if (!job) return { ok: false, reason: 'GENERATIVE_UNAVAILABLE' };
  const started = now();
  const deadline = opts.deadlineMs ?? DEADLINE_MS;
  for (;;) {
    await sleep(opts.pollMs ?? POLL_MS);
    const elapsed = now() - started;
    opts.onProgress?.(Math.min(0.95, elapsed / 120_000));
    const res = await f(`${SHIP3D_ENDPOINT}?job=${encodeURIComponent(job)}`).catch(() => null);
    if (res && res.status === 200 && (res.headers.get('content-type') || '').startsWith('model/gltf-binary')) {
      const glb = new Uint8Array(await res.arrayBuffer());
      const secs = Number(res.headers.get('x-caelus-3d-seconds'));
      return { ok: true, glb, gpuSeconds: Number.isFinite(secs) && secs > 0 ? secs : null };
    }
    if (res && res.status >= 400 && res.status < 500) return { ok: false, reason: 'GENERATIVE_FAILED' };
    if (res && res.status === 502) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      if (body?.error === 'SHIP3D_JOB_FAILED') return { ok: false, reason: 'GENERATIVE_FAILED' };
    }
    if (elapsed > deadline) return { ok: false, reason: 'GENERATIVE_TIMEOUT' };
  }
}

/** Photo → AI-generated 3D ship at the official dimensions (browser). */
export async function buildGenerativeShipGlbFromPhoto(params: {
  photo: Blob;
  dims: { loaMeters: number; beamMeters: number; draftMeters: number };
  vesselType?: string | null;
  /** `auto` lets the photo and the hull shape decide; `left`/`right` is the user's side of the photo for the bow. */
  bowSide?: 'auto' | 'left' | 'right';
  onProgress?: (stage: 'segmenting' | 'generating' | 'building', fraction: number) => void;
  fetchImpl?: typeof fetch;
  /** Poll interval for the GPU job (tests use a short one). */
  pollMs?: number;
}): Promise<GenerativeShipResult> {
  const t0 = performance.now();
  let gen = generatedByPhoto.get(params.photo) ?? null;
  if (!gen) {
    const image = await decodePhotoToRgba(params.photo);
    if (!image) return { ok: false, reason: 'PHOTO_NOT_READABLE' };
    params.onProgress?.('segmenting', 0);
    const mask = await segmentVesselInBrowser(image);
    const cutout = shipCutout(image, mask);
    if (!cutout) return { ok: false, reason: 'NO_VESSEL_IN_PHOTO' };
    const photoSide = readPhotoSide(image, mask, params.dims.loaMeters, params.vesselType ?? null);
    const png = await encodeCutoutPng(cutout);
    params.onProgress?.('generating', 0);
    const res = await generateShipGlbFromCutout(png, {
      fetchImpl: params.fetchImpl,
      ...(params.pollMs !== undefined ? { pollMs: params.pollMs } : {}),
      onProgress: (fr) => params.onProgress?.('generating', fr),
    });
    if (!res.ok) return res;
    gen = { glb: res.glb, gpuSeconds: res.gpuSeconds, photo: photoSide };
    generatedByPhoto.set(params.photo, gen);
  }
  params.onProgress?.('building', 0);
  let fit: GenerativeFitResult;
  try {
    fit = fitGenerativeShipGlb(gen.glb, params.dims, { vesselType: params.vesselType ?? null, photo: gen.photo, bowSide: params.bowSide ?? 'auto' });
  } catch {
    return { ok: false, reason: 'GENERATIVE_FAILED' };
  }
  const match = fit.stats.photoMatch;
  if (match && match.best < MIN_PROFILE_AGREEMENT) return { ok: false, reason: 'GENERATIVE_SHAPE_MISMATCH' };
  const L = params.dims.loaMeters, B = params.dims.beamMeters;
  const provenance: TwinPartProvenance[] = [
    { part: 'hull', source: 'official-record', detail: `length ${L.toFixed(1)} m and beam ${B.toFixed(1)} m from the official record` },
    {
      part: 'hull',
      source: 'ai-generated',
      detail:
        'whole-ship shape and paint generated from the photo by Microsoft TRELLIS.2 (MIT); sides the photo does not show are the model’s estimate' +
        (match ? `; its side outline matches the ship in the photo at ${Math.round(match.best * 100)} %` : ''),
    },
    { part: 'superstructure', source: 'ai-generated', detail: 'generated by TRELLIS.2 from the photo' },
    { part: 'livery', source: 'ai-generated', detail: 'textures generated by TRELLIS.2 from the photo' },
    {
      part: 'heights',
      source: fit.stats.heightsFrom === 'naval-rule' ? 'naval-rule' : 'ai-generated',
      detail: fit.stats.heightsFrom === 'naval-rule'
        ? `the generated top stood far above the rule for this type; heights scaled to ${fit.stats.topHeightMeters} m`
        : `heights from the generated shape at the length's scale (top ${fit.stats.topHeightMeters} m above the waterline)`,
    },
  ];
  return {
    ok: true,
    glbBytes: fit.glb,
    engine: GENERATIVE_SHIP_ENGINE,
    segmentation: 'u2netp',
    stats: { ...fit.stats, gpuSeconds: gen.gpuSeconds },
    provenance,
    generationMs: Math.round(performance.now() - t0),
  };
}
