/**
 * Client for the Vessel Photo Agent (`GET /api/v1/fleet/vessel-photo-agent?imo=`): more real photos of
 * the SAME ship, so the depth twin can skin the side the user's photo does not show from that side's
 * own photo instead of a mirror. Only photos the agent tied to this exact ship (Wikidata, the Commons
 * `IMO <imo>` category, IMO/MMSI in the file text) are used, fetched through the app's own photo proxy.
 * Any failure (offline, no photos, slow answer) returns an empty list and the model mirrors as before.
 */

import {
  assertContract,
  ContractMismatchError,
  VesselPhotoAgentReplySchema,
} from '../contracts/fleet';

const TIMEOUT_MS = 20_000;
const MAX_PHOTO_BYTES = 12 * 1024 * 1024;

/** Evidence codes that tie a photo to THIS vessel (see functions/api/v1/fleet/_vessel_photo_agent.ts). */
const IDENTITY_EVIDENCE = new Set([
  'wikidata_p18',
  'commons_imo_category',
  'commons_ship_category',
  'text_imo',
  'text_mmsi',
  'official_api_imo',
]);

export function isIdentityVerifiedPhoto(p: { proxiedUrl?: string; evidence?: string[] } | null | undefined): boolean {
  return Boolean(p?.proxiedUrl && Array.isArray(p.evidence) && p.evidence.some((e) => IDENTITY_EVIDENCE.has(e)));
}

export interface AgentShipPhoto {
  blob: Blob;
  /** Shown with the model: who took the photo, its licence and where it lives. */
  credit: string;
  sourceUrl: string;
}

interface AgentVerifiedEntry {
  proxiedUrl?: string;
  directUrl?: string;
  pageUrl?: string | null;
  artist?: string | null;
  licenseHint?: string | null;
  sourceRegistry?: string;
  evidence?: string[];
}

/** Pure: the agent's JSON → identity-verified photo entries, best first, at most `limit`. */
export function pickAgentShipPhotos(body: unknown, limit: number): AgentVerifiedEntry[] {
  if (!body || typeof body !== 'object') return [];
  const b = body as { ok?: boolean; verified?: AgentVerifiedEntry[] };
  if (b.ok !== true || !Array.isArray(b.verified)) return [];
  return b.verified.filter((v) => isIdentityVerifiedPhoto(v) && typeof v.proxiedUrl === 'string' && v.proxiedUrl.startsWith('/api/v1/fleet/photo-proxy?')).slice(0, Math.max(0, limit));
}

export function agentPhotoCredit(v: AgentVerifiedEntry): string {
  const artist = (v.artist ?? '').replace(/<[^>]*>/g, '').trim();
  const parts = [artist ? `photo: ${artist}` : 'photo', v.licenseHint?.trim() || null, v.sourceRegistry?.trim() || null].filter(Boolean);
  return parts.join(', ');
}

export async function fetchAgentShipPhotos(params: {
  imo: string;
  vesselName?: string | null;
  vesselType?: string | null;
  limit?: number;
  fetchImpl?: typeof fetch;
}): Promise<AgentShipPhoto[]> {
  const imo = String(params.imo ?? '').replace(/\D/g, '');
  if (imo.length !== 7) return [];
  const fetchImpl = params.fetchImpl ?? fetch;
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), TIMEOUT_MS) : null;
  try {
    const q = new URLSearchParams({ imo });
    if (params.vesselName) q.set('name', params.vesselName);
    if (params.vesselType) q.set('type', params.vesselType);
    const resp = await fetchImpl(`/api/v1/fleet/vessel-photo-agent?${q.toString()}`, { signal: ctrl?.signal });
    const ct = (resp.headers?.get?.('content-type') || '').toLowerCase();
    if (!resp.ok || !ct.includes('json')) return [];
    const reply = assertContract(
      VesselPhotoAgentReplySchema,
      await resp.json(),
      'GET /api/v1/fleet/vessel-photo-agent'
    );
    const picked = pickAgentShipPhotos(reply, params.limit ?? 2);
    const out: AgentShipPhoto[] = [];
    for (const v of picked) {
      try {
        const r = await fetchImpl(v.proxiedUrl!, { signal: ctrl?.signal });
        const rct = (r.headers?.get?.('content-type') || '').toLowerCase();
        if (!r.ok || !rct.startsWith('image/')) continue;
        const blob = await r.blob();
        if (blob.size === 0 || blob.size > MAX_PHOTO_BYTES) continue;
        out.push({ blob, credit: agentPhotoCredit(v), sourceUrl: v.pageUrl || v.directUrl || v.proxiedUrl! });
      } catch {
        // one unreachable photo does not stop the others
      }
    }
    return out;
  } catch (err) {
    if (err instanceof ContractMismatchError) throw err;
    return [];
  } finally {
    if (timer) clearTimeout(timer);
  }
}
