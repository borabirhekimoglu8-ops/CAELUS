/**
 * Browser client for the free CAELUS 3D ship queue (`/api/v1/fleet/ship3d/*`).
 *
 * Flow:
 *  1. Studio renders the in-browser engine (depth twin / digital twin / photo wrap) immediately.
 *  2. Enqueues a headless Blender job (GitHub Actions) via `POST /api/v1/fleet/ship3d/jobs` when
 *     signed into a company (idempotent per IMO + photo hash).
 *  3. Polls `GET /api/v1/fleet/ship3d/:imo` and swaps to `blender-base` when ready.
 */
import {
  assertContract,
  ContractMismatchError,
  EnqueueShip3dJobReplySchema,
  Ship3dModelStatusReplySchema,
} from '../contracts/fleet';

export type ServerShip3dProvenance = 'in-browser' | 'blender-base';
export type ServerShip3dStage = 'blender';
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
  };
}

export interface StudioShip3dProvenanceState {
  provenance: ServerShip3dProvenance;
  engineLabel: string;
  createdUtc: string | null;
  blenderStatus: ServerShip3dJobStatus | null;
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
      jobs: { blender: ServerShip3dJobSummary | null };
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

export async function downloadServerShip3dGlb(
  imo: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal
): Promise<{ ok: true; glbBytes: Uint8Array<ArrayBuffer>; createdUtc: string | null } | { ok: false; reason: string }> {
  const cleanImo = imo.replace(/\D/g, '');
  let res: Response;
  try {
    res = await fetchImpl(`/api/v1/fleet/ship3d/${cleanImo}?format=glb`, {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'model/gltf-binary' },
      signal,
    });
  } catch {
    return { ok: false, reason: 'NETWORK_ERROR' };
  }
  if (!res.ok) return { ok: false, reason: `HTTP_${res.status}` };
  return {
    ok: true,
    glbBytes: new Uint8Array(await res.arrayBuffer()),
    createdUtc: res.headers.get('X-Caelus-3D-Created-Utc') || null,
  };
}

export function formatShip3dTimestampUtc(iso: string | null): string {
  if (!iso) return '';
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(iso);
  if (m) return `${m[1]} ${m[2]} UTC`;
  return iso.slice(0, 16);
}
