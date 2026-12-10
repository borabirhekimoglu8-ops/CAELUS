import { useEffect, useState } from 'react';

export interface MatchedVesselPhoto {
  proxiedUrl: string;
  pageUrl: string | null;
  licenseHint: string | null;
  artist: string | null;
  evidence: string[];
}

export type VesselPhotoState =
  | { status: 'queued' }
  | { status: 'loading' }
  | { status: 'verified'; photo: MatchedVesselPhoto; count: number }
  | { status: 'none' }
  | { status: 'error' };

const cache = new Map<string, VesselPhotoState>();
const listeners = new Set<() => void>();
const queue: Array<{ imo: string; name: string }> = [];
let active = 0;
const MAX_CONCURRENCY = 3;

function publish(imo: string, state: VesselPhotoState): void {
  cache.set(imo, state);
  listeners.forEach((fn) => fn());
}

async function runOne(imo: string, name: string): Promise<void> {
  publish(imo, { status: 'loading' });
  try {
    const url = `/api/v1/fleet/vessel-photo-agent?imo=${encodeURIComponent(imo)}&name=${encodeURIComponent(name)}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(String(res.status));
    const data = (await res.json()) as { ok?: boolean; verified?: Array<Record<string, unknown>> };
    const list = Array.isArray(data.verified) ? data.verified : [];
    const first = list.find((v) => typeof v.proxiedUrl === 'string');
    if (!first) {
      publish(imo, { status: 'none' });
      return;
    }
    publish(imo, {
      status: 'verified',
      count: list.length,
      photo: {
        proxiedUrl: String(first.proxiedUrl),
        pageUrl: typeof first.pageUrl === 'string' ? first.pageUrl : null,
        licenseHint: typeof first.licenseHint === 'string' ? first.licenseHint : null,
        artist: typeof first.artist === 'string' ? first.artist : null,
        evidence: Array.isArray(first.evidence) ? first.evidence.map(String) : [],
      },
    });
  } catch {
    publish(imo, { status: 'error' });
  }
}

function pump(): void {
  while (active < MAX_CONCURRENCY && queue.length > 0) {
    const next = queue.shift();
    if (!next) break;
    active += 1;
    void runOne(next.imo, next.name).finally(() => {
      active -= 1;
      pump();
    });
  }
}

export function enqueueVesselPhoto(imo: string, name: string): void {
  const existing = cache.get(imo);
  if (existing && existing.status !== 'error') return;
  cache.set(imo, { status: 'queued' });
  queue.push({ imo, name });
  pump();
}

/** Identity-verified photo for one vessel, resolved by the Vessel Photo Agent (queued, 3 at a time). */
export function useVesselPhotoMatch(imo: string, name: string): VesselPhotoState {
  const [, tick] = useState(0);
  useEffect(() => {
    const fn = () => tick((n) => n + 1);
    listeners.add(fn);
    enqueueVesselPhoto(imo, name);
    return () => {
      listeners.delete(fn);
    };
  }, [imo, name]);
  return cache.get(imo) ?? { status: 'queued' };
}
