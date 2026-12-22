/** The ship's real photo, tied to its IMO number by the photo agent, with its author and licence. */
import { agentShipPhotoView, type AgentShipPhotoView } from '../../data/agentShipPhotoView';

export type ShipPhoto = { readonly status: 'found'; readonly photo: AgentShipPhotoView } | { readonly status: 'none' } | { readonly status: 'unread' };

/** "No photo" only when the agent answered so; anything else is unread. */
export async function fetchShipPhoto(imo: string, name: string | null, signal?: AbortSignal): Promise<ShipPhoto> {
  try {
    const query = new URLSearchParams({ imo, ...(name ? { name } : {}) });
    const r = await fetch(`/api/v1/fleet/vessel-photo-agent?${query}`, { headers: { Accept: 'application/json' }, signal });
    const body = r.ok ? ((await r.json()) as { ok?: unknown; verified?: unknown } | null) : null;
    if (body?.ok !== true || !Array.isArray(body.verified)) return { status: 'unread' };
    const photo = agentShipPhotoView(body);
    return photo ? { status: 'found', photo } : { status: 'none' };
  } catch {
    return { status: 'unread' };
  }
}
