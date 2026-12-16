import { useEffect, useState } from 'react';
import { agentPhotoCredit, pickAgentShipPhotos } from './vesselPhotoAgentClient';

/**
 * Prompt 13 §5 item 1: a ship photo tied to this exact ship (Wikidata P458 IMO / P587 MMSI → P18,
 * Commons IMO category), shown with author and licence, at the Commons thumbnail steps 500/960/1280.
 * Every byte still goes through the app's own photo proxy, so the page CSP stays `img-src 'self'`.
 */

export const COMMONS_THUMB_WIDTHS = [500, 960, 1280] as const;
const COMMONS_THUMB = /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/thumb\/[0-9a-f]\/[0-9a-f]{2}\/[^/?#]+\/\d+px-[^/?#]+$/;

const proxied = (url: string) => `/api/v1/fleet/photo-proxy?url=${encodeURIComponent(url)}`;

export interface AgentShipPhotoView {
  src: string;
  srcSet: string | null;
  credit: string;
  pageUrl: string | null;
}

/** Pure: the agent's JSON → the first identity-verified photo with its credit, or null. */
export function agentShipPhotoView(body: unknown): AgentShipPhotoView | null {
  const [v] = pickAgentShipPhotos(body, 1);
  if (!v?.proxiedUrl) return null;
  const direct = v.directUrl ?? '';
  const srcSet = COMMONS_THUMB.test(direct)
    ? COMMONS_THUMB_WIDTHS.map((w) => `${proxied(direct.replace(/\/\d+px-([^/]+)$/, `/${w}px-$1`))} ${w}w`).join(', ')
    : null;
  const page = v.pageUrl ?? null;
  return {
    src: v.proxiedUrl,
    srcSet,
    credit: agentPhotoCredit(v),
    pageUrl: page && /^https:\/\/(commons\.wikimedia\.org|www\.wikidata\.org)\//.test(page) ? page : null,
  };
}

/** Looks the photo up once per IMO while `enabled`; null while loading, on failure or with no match. */
export function useAgentShipPhoto(imo: string | null | undefined, name: string | null | undefined, enabled: boolean): AgentShipPhotoView | null {
  const [view, setView] = useState<AgentShipPhotoView | null>(null);
  useEffect(() => {
    setView(null);
    const clean = String(imo ?? '').replace(/\D/g, '');
    if (!enabled || clean.length !== 7 || typeof fetch !== 'function') return;
    let cancelled = false;
    const q = new URLSearchParams({ imo: clean });
    if (name) q.set('name', name);
    fetch(`/api/v1/fleet/vessel-photo-agent?${q.toString()}`, { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok && (r.headers.get('content-type') || '').includes('json') ? r.json() : null))
      .then((body) => {
        if (!cancelled) setView(body ? agentShipPhotoView(body) : null);
      })
      .catch(() => {
        if (!cancelled) setView(null);
      });
    return () => {
      cancelled = true;
    };
  }, [imo, name, enabled]);
  return view;
}
