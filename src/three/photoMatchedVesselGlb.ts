/**
 * Photo-matched 3D model for ANY selected ship on the map (same engine as Fleet Studio).
 *
 * 1. Photo: the vessel's own verified photo (`/assets/ships/IMO_<imo>.webp`) when present, otherwise the
 *    edge harvester `POST /api/v1/fleet/imo/:imo/harvest-and-forge`, whose Vessel Photo Agent returns
 *    only photos tied to this exact ship (Wikidata P18, Commons `IMO <imo>` category, IMO/MMSI in the
 *    file text) and screened for an exterior hull. Photos without identity evidence are never used.
 * 2. Model: the depth twin (src/naval/depth, same default as Fleet Studio) reads THAT photo's depth in
 *    the browser and builds a solid ship at the official LOA/beam/draft wearing the photo; the agent's
 *    other verified photos of the ship skin the side the first photo does not show (when their outline
 *    agrees). Without the AI models it falls back to the measured digital twin (src/naval/twin).
 * 3. The model (bow +X, waterline y = 0) is sealed into the IMO vault (OPFS + IndexedDB) so every later
 *    load of this IMO is instant and offline.
 *
 * Without a verified photo it returns null and the caller keeps the hull-class model.
 */
import { saveImoVesselGlbToVault } from './glbVault';
import { agentPhotoCredit, isIdentityVerifiedPhoto } from '../data/vesselPhotoAgentClient';
import { buildDepthTwinGlbFromPhoto, type ExtraShipPhoto } from '../naval/depth/depthTwinEngine';
import type { VesselDimensions } from '../naval/inapp3d/photoTo3dEngine';

/** Any in-app photo → GLB engine (depth twin by default; the digital twin and photo engines fit too). */
export type PhotoModelBuilder = (params: {
  photo: Blob;
  dims: VesselDimensions;
  vesselName: string;
  imo: string;
  vesselType?: string | null;
  /** Other verified photos of the same ship. */
  extraPhotos?: ExtraShipPhoto[] | Promise<ExtraShipPhoto[]>;
}) => Promise<{ ok: true; glbBytes: Uint8Array; engine: string } | { ok: false; reason: string }>;

export interface PhotoMatchedGlbRequest {
  imo: string;
  vesselName?: string;
  photoUrl?: string | null;
  loaMeters?: number;
  beamMeters?: number;
  draftMeters?: number;
  /** Registry hull category or AIS type text, e.g. container_ulcv (helps read container stacks). */
  vesselType?: string | null;
  /** Injected in tests; defaults to global fetch. */
  fetchImpl?: typeof fetch;
  /** Injected in tests; defaults to the in-app depth twin engine. */
  buildFromPhoto?: PhotoModelBuilder;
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
  /** Further identity-verified photos of the same ship, with credits. */
  others: Array<{ url: string; credit: string }>;
}

interface HarvestPhotoEntry {
  proxiedUrl?: string;
  directUrl?: string;
  evidence?: string[];
  artist?: string | null;
  licenseHint?: string | null;
  sourceRegistry?: string;
}

/** Further photos read per model (each costs a mask and a depth run in the browser). */
const MAX_OTHER_PHOTOS = 2;

export { isIdentityVerifiedPhoto };

async function resolveShipPhotos(
  imo: string,
  vesselName: string,
  ownPhotoUrl: string | null | undefined,
  fetchImpl: typeof fetch
): Promise<ResolvedShipPhotos | null> {
  const own =
    ownPhotoUrl && /^\/assets\/ships\/IMO_\d{7}\.(webp|jpe?g|png)$/i.test(ownPhotoUrl) ? ownPhotoUrl : null;
  // The ship's own vaulted photo (harvested by IMO) needs no lookup.
  if (own) return { primary: own, others: [] };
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
  const others = verified.slice(1, 1 + MAX_OTHER_PHOTOS).map((v) => ({ url: v.proxiedUrl!, credit: agentPhotoCredit(v) }));
  return primary ? { primary, others } : null;
}

async function forgeOnce(req: PhotoMatchedGlbRequest, imo: string): Promise<PhotoMatchedGlbResult | null> {
  const fetchImpl = req.fetchImpl ?? fetch;
  const vesselName = String(req.vesselName || `IMO ${imo}`);
  const photos = await resolveShipPhotos(imo, vesselName, req.photoUrl, fetchImpl);
  if (!photos) return null;
  const photoUrl = photos.primary;

  let photo: Blob;
  try {
    const resp = await fetchImpl(photoUrl);
    const ct = (resp.headers?.get?.('content-type') || '').toLowerCase();
    if (!resp.ok || !ct.startsWith('image/')) return null;
    photo = await resp.blob();
  } catch {
    return null;
  }

  const loa = Number.isFinite(req.loaMeters) && (req.loaMeters as number) > 5 ? (req.loaMeters as number) : 0;
  if (loa <= 0) return null; // without the official length the model cannot be scaled truthfully
  const beam =
    Number.isFinite(req.beamMeters) && (req.beamMeters as number) > 1 ? (req.beamMeters as number) : loa / 6.5;
  const draft =
    Number.isFinite(req.draftMeters) && (req.draftMeters as number) > 0.3 ? (req.draftMeters as number) : 2.05;
  const build: PhotoModelBuilder = req.buildFromPhoto ?? buildDepthTwinGlbFromPhoto;
  const extraPhotos = (async () => {
    const out: ExtraShipPhoto[] = [];
    for (const o of photos.others) {
      try {
        const r = await fetchImpl(o.url);
        const ct = (r.headers?.get?.('content-type') || '').toLowerCase();
        if (r.ok && ct.startsWith('image/')) out.push({ blob: await r.blob(), credit: o.credit });
      } catch {
        // an unreachable photo only means that side stays mirrored
      }
    }
    return out;
  })();
  const res = await build({
    extraPhotos,
    photo,
    dims: { loaMeters: loa, beamMeters: beam, draftMeters: draft },
    vesselName,
    imo,
    vesselType: req.vesselType ?? null,
  });
  if (!res.ok || !hasGlbMagic(res.glbBytes)) return null;

  await saveImoVesselGlbToVault(imo, res.glbBytes);
  return { imo, glbBytes: res.glbBytes, photoUrl, engine: res.engine, normalized: true };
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
