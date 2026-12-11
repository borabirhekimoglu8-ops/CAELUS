import type { PortAgentRow } from '../views/PortEntry/PortAgentList';

/** Agents at one port from the edge agency agent (map, official registers, LEI; addresses geocoded). */
export interface PortAgentsResult {
  items: PortAgentRow[];
  inPortAreaCount: number;
  placedCount: number;
  sources: Array<{ id: string; url: string | null; records: number; needs_key?: boolean }>;
  fetchedAt: string | null;
}

export async function fetchPortAgents(
  port: { unlocode: string; lat?: number | null; lon?: number | null },
  signal?: AbortSignal
): Promise<PortAgentsResult> {
  const p = new URLSearchParams({ unlocode: port.unlocode, limit: '100' });
  if (typeof port.lat === 'number' && typeof port.lon === 'number') {
    p.set('lat', String(port.lat));
    p.set('lon', String(port.lon));
  }
  const res = await fetch(`/api/v1/agencies?${p.toString()}`, { headers: { Accept: 'application/json' }, signal });
  if (!res.ok || (res.headers.get('content-type') || '').includes('text/html')) {
    return { items: [], inPortAreaCount: 0, placedCount: 0, sources: [], fetchedAt: null };
  }
  const j = (await res.json()) as {
    items?: PortAgentRow[];
    in_port_area_count?: number;
    placed_count?: number;
    registry_sources_queried?: PortAgentsResult['sources'];
    fetched_at?: string;
  };
  const items = j.items ?? [];
  return {
    items,
    inPortAreaCount: j.in_port_area_count ?? items.filter((i) => i.in_port_area).length,
    placedCount: j.placed_count ?? items.filter((i) => typeof i.lat === 'number').length,
    sources: j.registry_sources_queried ?? [],
    fetchedAt: j.fetched_at ?? null,
  };
}
