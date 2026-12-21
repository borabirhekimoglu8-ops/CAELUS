/**
 * Browser client for CAELUS two-stage free 3D ship pipeline (`/api/v1/fleet/ship3d/*`).
 *
 * Flow:
 *  1. Studio renders the in-browser engine (depth twin / digital twin / photo wrap) immediately.
 *  2. Enqueues Stage 1 (headless Blender on GitHub Actions) + Stage 2 (Pixal3D on Kaggle T4) via
 *     `POST /api/v1/fleet/ship3d/jobs` when signed into a company (idempotent per IMO + photo hash).
 *  3. Polls `GET /api/v1/fleet/ship3d/:imo` and swaps to `blender-base` when ready, then upgrades
 *     to `pixal3d` when Stage 2 completes — validating `pixal3d` through `fitGenerativeShipGlb` and
 *     `photoProfileCheck.ts` (`MIN_PROFILE_AGREEMENT`) first. If the Pixal3D mesh fails the photo
 *     profile check, the previous model is kept and the rejection reason is recorded.
 */
import { decodePhotoToRgba } from '../naval/inapp3d/photoTo3dEngine';
import { segmentVesselInBrowser } from '../naval/inapp3d/u2netSegmenter';
import { readPhotoSide } from '../naval/gen3d/generativeShipEngine';
import { fitGenerativeShipGlb, type GenerativeFitPhoto } from '../naval/gen3d/generativeGlbFit';
import { MIN_PROFILE_AGREEMENT } from '../naval/gen3d/photoProfileCheck';
import {
  assertContract,
  ContractMismatchError,
  EnqueueShip3dJobReplySchema,
  Ship3dModelStatusReplySchema,
} from '../contracts/fleet';

export type ServerShip3dProvenance = 'in-browser' | 'blender-base' | 'pixal3d';
export type ServerShip3dStage = 'blender' | 'pixal3d';
export type ServerShip3dJobStatus = 'queued' | 'running' | 'done' | 'failed';

export interface ServerShip3dJobSummary {
  id: string;
  imo: string;
  stage: ServerShip3dStage;
  status: ServerShip3dJobStatus;
  result_key: string | null;
  error: string | null;
  attempts: number;
  created_utc: string;
  updated_utc: string;
}

export interface Ship3dModelStatusResponse {
  ok: boolean;
  imo: string;
  available: boolean;
  provenance: ServerShip3dProvenance;
  stage: ServerShip3dStage | null;
  job_id: string | null;
  created_utc: string | null;
  bytes: number | null;
  glb_url: string | null;
  storage_configured?: boolean;
  jobs: {
    blender: ServerShip3dJobSummary | null;
    pixal3d: ServerShip3dJobSummary | null;
  };
}

export interface StudioShip3dProvenanceState {
  provenance: ServerShip3dProvenance;
  engineLabel: string;
  createdUtc: string | null;
  blenderStatus: ServerShip3dJobStatus | null;
  pixal3dStatus: ServerShip3dJobStatus | null;
  rejectionReason: string | null;
}

function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(out);
}

export async function fetchBestShip3dModel(
  imo: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal
): Promise<Ship3dModelStatusResponse | null> {
  const clean = imo.replace(/\D/g, '');
  if (!/^\d{7}$/.test(clean)) return null;
  let res: Response;
  try {
    res = await fetchImpl(`/api/v1/fleet/ship3d/${clean}`, {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      signal,
    });
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const raw: unknown = await res.json();
  return assertContract(Ship3dModelStatusReplySchema, raw, `GET /api/v1/fleet/ship3d/${clean}`);
}

export async function enqueueShip3dJob(
  params: {
    imo: string;
    companyId?: string | null;
    vesselName?: string | null;
    shipType?: string | null;
    loaMeters: number;
    beamMeters: number;
    draftMeters?: number | null;
    bowSide?: 'auto' | 'left' | 'right';
    photoView?: 'starboard' | 'port';
    photoFile?: Blob | null;
    otherSideFile?: Blob | null;
    photoKeys?: string[];
  },
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal
): Promise<
  | {
      ok: true;
      idempotent: boolean;
      jobs: { blender: ServerShip3dJobSummary | null; pixal3d: ServerShip3dJobSummary | null };
    }
  | { ok: false; offlineOrUnauthed: boolean; reason: string }
> {
  const cleanImo = params.imo.replace(/\D/g, '');
  if (!/^\d{7}$/.test(cleanImo)) {
    return { ok: false, offlineOrUnauthed: false, reason: 'INVALID_IMO' };
  }

  let photoBase64: string | undefined;
  let otherPhotoBase64: string | undefined;
  if ((!params.photoKeys || params.photoKeys.length === 0) && params.photoFile) {
    try {
      const ab = await params.photoFile.arrayBuffer();
      photoBase64 = bytesToBase64(new Uint8Array(ab));
      if (params.otherSideFile) {
        const otherAb = await params.otherSideFile.arrayBuffer();
        otherPhotoBase64 = bytesToBase64(new Uint8Array(otherAb));
      }
    } catch {
      return { ok: false, offlineOrUnauthed: false, reason: 'PHOTO_READ_FAILED' };
    }
  }

  try {
    const res = await fetchImpl('/api/v1/fleet/ship3d/jobs', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        imo: cleanImo,
        ...(params.companyId ? { company_id: params.companyId } : {}),
        vessel_name: params.vesselName ?? null,
        ship_type: params.shipType ?? null,
        loa_m: params.loaMeters,
        beam_m: params.beamMeters,
        draft_m: params.draftMeters && params.draftMeters > 0.3 ? params.draftMeters : null,
        bow_side: params.bowSide ?? 'auto',
        photo_view: params.photoView ?? 'starboard',
        ...(params.photoKeys && params.photoKeys.length > 0 ? { photo_keys: params.photoKeys } : {}),
        ...(photoBase64 ? { photo_base64: photoBase64 } : {}),
        ...(otherPhotoBase64 ? { other_photo_base64: otherPhotoBase64 } : {}),
      }),
    });
    if (res.status === 401 || res.status === 403 || res.status === 503 || res.status === 404) {
      return { ok: false, offlineOrUnauthed: true, reason: `HTTP_${res.status}` };
    }
    if (!res.ok) {
      const errData = (await res.json().catch(() => null)) as { error?: string } | null;
      return { ok: false, offlineOrUnauthed: false, reason: errData?.error ?? `HTTP_${res.status}` };
    }
    const raw: unknown = await res.json();
    const data = assertContract(EnqueueShip3dJobReplySchema, raw, 'POST /api/v1/fleet/ship3d/jobs');
    return { ok: true, idempotent: data.idempotent, jobs: data.jobs };
  } catch (err) {
    if (err instanceof ContractMismatchError) throw err;
    return { ok: false, offlineOrUnauthed: true, reason: 'NETWORK_OFFLINE' };
  }
}

export async function downloadAndValidateServerShip3dGlb(params: {
  imo: string;
  stage: ServerShip3dStage;
  jobId: string | null;
  dims: { loaMeters: number; beamMeters: number };
  vesselType?: string | null;
  bowSide?: 'auto' | 'left' | 'right';
  /** Optional photo blob for browser-side Pixal3D profile check (`photoProfileCheck.ts`). */
  photoBlob?: Blob | null;
  /** Injectable precomputed photo side profile (used by unit tests without canvas/WASM). */
  photoSide?: GenerativeFitPhoto | null;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}): Promise<
  | {
      ok: true;
      glbBytes: Uint8Array<ArrayBuffer>;
      provenance: 'blender-base' | 'pixal3d';
      createdUtc: string | null;
      profileAgreement: number | null;
    }
  | {
      ok: false;
      rejectedByProfileCheck: boolean;
      reason: string;
    }
> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const cleanImo = params.imo.replace(/\D/g, '');
  const url = `/api/v1/fleet/ship3d/${cleanImo}?format=glb&stage=${params.stage}`;
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'model/gltf-binary' },
      signal: params.signal,
    });
  } catch {
    return { ok: false, rejectedByProfileCheck: false, reason: 'NETWORK_ERROR' };
  }
  if (!res.ok) {
    return { ok: false, rejectedByProfileCheck: false, reason: `HTTP_${res.status}` };
  }

  const rawBuf = await res.arrayBuffer();
  const rawBytes = new Uint8Array(rawBuf);
  const createdUtc = res.headers.get('X-Caelus-3D-Created-Utc') || null;

  if (params.stage === 'blender') {
    return {
      ok: true,
      glbBytes: rawBytes,
      provenance: 'blender-base',
      createdUtc,
      profileAgreement: null,
    };
  }

  // Stage 2 (`pixal3d`): fit to official LOA/beam & verify side profile against the ship's real photo.
  let photoSide: GenerativeFitPhoto | null = params.photoSide ?? null;
  if (!photoSide && params.photoBlob) {
    try {
      const img = await decodePhotoToRgba(params.photoBlob);
      if (img) {
        const mask = await segmentVesselInBrowser(img);
        photoSide = readPhotoSide(img, mask, params.dims.loaMeters, params.vesselType ?? null);
      }
    } catch {
      photoSide = null;
    }
  }

  try {
    const fit = fitGenerativeShipGlb(rawBytes, params.dims, {
      vesselType: params.vesselType ?? null,
      bowSide: params.bowSide ?? 'auto',
      photo: photoSide,
    });
    const match = fit.stats.photoMatch;
    if (match && match.best < MIN_PROFILE_AGREEMENT) {
      const pct = Math.round(match.best * 100);
      const minPct = Math.round(MIN_PROFILE_AGREEMENT * 100);
      const reason = `Pixal3D side profile match ${pct}% < ${minPct}% threshold; keeping previous model`;
      if (params.jobId) {
        await fetchImpl(`/api/v1/fleet/ship3d/jobs/${encodeURIComponent(params.jobId)}/reject`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reason }),
        }).catch(() => undefined);
      }
      return { ok: false, rejectedByProfileCheck: true, reason };
    }
    return {
      ok: true,
      glbBytes: fit.glb,
      provenance: 'pixal3d',
      createdUtc,
      profileAgreement: match?.best ?? null,
    };
  } catch (err) {
    return {
      ok: false,
      rejectedByProfileCheck: false,
      reason: err instanceof Error ? err.message : 'PIXAL3D_FIT_FAILED',
    };
  }
}

export function formatShip3dTimestampUtc(iso: string | null): string {
  if (!iso) return '';
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(iso);
  if (m) return `${m[1]} ${m[2]} UTC`;
  return iso.slice(0, 16);
}
