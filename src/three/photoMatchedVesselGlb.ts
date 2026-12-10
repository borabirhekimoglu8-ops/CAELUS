/**
 * Photo-matched 3D hull for ANY selected ship (map and Fleet Studio share the same edge endpoints).
 *
 * 1. Photo: the vessel's own verified photo (`/assets/ships/IMO_<imo>.webp`) when present, otherwise the
 *    edge harvester `POST /api/v1/fleet/imo/:imo/harvest-and-forge`, whose Vessel Photo Agent returns
 *    only photos tied to this exact ship (Wikidata P18, Commons `IMO <imo>` category, IMO/MMSI in the
 *    file text) and screened for an exterior hull. Photos without identity evidence are never used.
 * 2. Mesh: `POST /api/v1/fleet/image-to-3d` (Microsoft TRELLIS via sidecar / fal.ai / HF Space, edge-cached
 *    per IMO) returns a textured `.glb` reconstructed from THAT ship's photo.
 * 3. Normalise to the ship's real LOA, bow along +X and waterline at y = 0, then seal into the IMO vault
 *    (OPFS + IndexedDB) so every later load of this IMO is instant and offline.
 *
 * Without a photo or an image-to-3D engine it returns null and the caller keeps the hull-class model.
 */
import { normalizeShipGlbWaterlineAndLoa, saveImoVesselGlbToVault } from './glbVault';

export interface PhotoMatchedGlbRequest {
  imo: string;
  vesselName?: string;
  photoUrl?: string | null;
  loaMeters?: number;
  draftMeters?: number;
  /** Injected in tests; defaults to global fetch. */
  fetchImpl?: typeof fetch;
}

export interface PhotoMatchedGlbResult {
  imo: string;
  glbBytes: Uint8Array;
  photoUrl: string;
  engine: string;
  normalized: boolean;
}

const inflight = new Map<string, Promise<PhotoMatchedGlbResult | null>>();
const failedAtMs = new Map<string, number>();
/** Do not hammer the edge for a ship that just failed (no photo / engine down). */
export const PHOTO_FORGE_RETRY_AFTER_MS = 10 * 60 * 1000;

function hasGlbMagic(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength > 64 &&
    bytes[0] === 0x67 &&
    bytes[1] === 0x6c &&
    bytes[2] === 0x54 &&
    bytes[3] === 0x46
  );
}

function cleanImoDigits(imo: string): string {
  return String(imo ?? '').replace(/^IMO\s*/i, '').replace(/\D/g, '');
}

interface ResolvedShipPhotos {
  primary: string;
  /** Further identity-verified, vision-confirmed angles of the same ship (multi-view TRELLIS). */
  extras: string[];
}

interface HarvestPhotoEntry {
  proxiedUrl?: string;
  directUrl?: string;
  evidence?: string[];
}

/** Evidence codes that tie a photo to THIS vessel (see functions/api/v1/fleet/_vessel_photo_agent.ts). */
const IDENTITY_EVIDENCE = new Set([
  'wikidata_p18',
  'commons_imo_category',
  'commons_ship_category',
  'text_imo',
  'text_mmsi',
  'official_api_imo',
]);

export function isIdentityVerifiedPhoto(p: HarvestPhotoEntry | null | undefined): boolean {
  return Boolean(p?.proxiedUrl && Array.isArray(p.evidence) && p.evidence.some((e) => IDENTITY_EVIDENCE.has(e)));
}

async function resolveShipPhotos(
  imo: string,
  vesselName: string,
  ownPhotoUrl: string | null | undefined,
  fetchImpl: typeof fetch
): Promise<ResolvedShipPhotos | null> {
  const own =
    ownPhotoUrl && /^\/assets\/ships\/IMO_\d{7}\.(webp|jpe?g|png)$/i.test(ownPhotoUrl) ? ownPhotoUrl : null;
  // The ship's own vaulted photo (harvested by IMO) needs no lookup.
  if (own) return { primary: own, extras: [] };
  let verified: HarvestPhotoEntry[] = [];
  try {
    const resp = await fetchImpl(`/api/v1/fleet/imo/${imo}/harvest-and-forge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imo, vesselName }),
    });
    const ct = (resp.headers?.get?.('content-type') || '').toLowerCase();
    if (resp.ok && ct.includes('json')) {
      const data = (await resp.json()) as { ok?: boolean; photos?: HarvestPhotoEntry[] };
      if (data?.ok !== false && Array.isArray(data?.photos)) {
        // Only photos the photo agent tied to this exact ship. Anything without identity evidence
        // (e.g. an older edge build doing name searches) is ignored: no model beats a wrong model.
        verified = data.photos.filter(isIdentityVerifiedPhoto);
      }
    }
  } catch {
    verified = [];
  }
  const primary = verified[0]?.proxiedUrl || null;
  if (!primary) return null;
  // Renamed ships change livery: when photos under the CURRENT name exist, only mix those angles.
  const preferCurrentName = verified.some((p) => p.evidence?.includes('name_match'));
  const extras = verified
    .filter(
      (p) =>
        p.proxiedUrl !== primary &&
        p.evidence?.includes('vision_ship') &&
        (!preferCurrentName || p.evidence?.includes('name_match'))
    )
    .map((p) => p.proxiedUrl as string)
    .slice(0, 2);
  return { primary, extras };
}

async function forgeOnce(req: PhotoMatchedGlbRequest, imo: string): Promise<PhotoMatchedGlbResult | null> {
  const fetchImpl = req.fetchImpl ?? fetch;
  const vesselName = String(req.vesselName || `IMO ${imo}`);
  const photos = await resolveShipPhotos(imo, vesselName, req.photoUrl, fetchImpl);
  if (!photos) return null;
  const photoUrl = photos.primary;

  let raw: Uint8Array;
  let engine = 'image-to-3d';
  try {
    const resp = await fetchImpl('/api/v1/fleet/image-to-3d', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageUrl: photoUrl, imageUrls: [photoUrl, ...photos.extras], imo, vesselName }),
    });
    const ct = (resp.headers?.get?.('content-type') || '').toLowerCase();
    if (!resp.ok || !ct.includes('model/gltf-binary')) return null;
    raw = new Uint8Array(await resp.arrayBuffer());
    engine = resp.headers?.get?.('x-caelus-3d-engine') || engine;
  } catch {
    return null;
  }
  if (!hasGlbMagic(raw)) return null;

  let glbBytes = raw;
  let normalized = false;
  const loa = Number.isFinite(req.loaMeters) && (req.loaMeters as number) > 5 ? (req.loaMeters as number) : 0;
  if (loa > 0) {
    try {
      const norm = await normalizeShipGlbWaterlineAndLoa(
        raw,
        loa,
        Number.isFinite(req.draftMeters) && (req.draftMeters as number) > 0.5 ? (req.draftMeters as number) : 2.05,
        { alignLengthToX: true }
      );
      if (hasGlbMagic(norm.glbBytes)) {
        glbBytes = norm.glbBytes;
        normalized = true;
      }
    } catch (err) {
      console.warn(`[photoMatchedVesselGlb] normalisation failed for IMO ${imo}, keeping raw mesh`, err);
    }
  }

  await saveImoVesselGlbToVault(imo, glbBytes);
  return { imo, glbBytes, photoUrl, engine, normalized };
}

/**
 * Forges (once per IMO, de-duplicated across concurrent callers) a 3D hull matched to the ship's
 * real photograph and seals it into the IMO vault. Resolves null when no photo or engine is available.
 */
export function forgePhotoMatchedVesselGlb(req: PhotoMatchedGlbRequest): Promise<PhotoMatchedGlbResult | null> {
  const imo = cleanImoDigits(req.imo);
  if (imo.length !== 7) return Promise.resolve(null);
  const existing = inflight.get(imo);
  if (existing) return existing;
  const lastFail = failedAtMs.get(imo);
  if (lastFail && Date.now() - lastFail < PHOTO_FORGE_RETRY_AFTER_MS) return Promise.resolve(null);

  const job = forgeOnce(req, imo)
    .catch((err) => {
      console.warn(`[photoMatchedVesselGlb] forge failed for IMO ${imo}`, err);
      return null;
    })
    .then((res) => {
      if (!res) failedAtMs.set(imo, Date.now());
      return res;
    })
    .finally(() => {
      inflight.delete(imo);
    });
  inflight.set(imo, job);
  return job;
}

/** Test hook: forget in-flight and failure memo. */
export function resetPhotoMatchedForgeState(): void {
  inflight.clear();
  failedAtMs.clear();
}
