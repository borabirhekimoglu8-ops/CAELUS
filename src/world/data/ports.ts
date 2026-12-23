/**
 * The ports of the world (tek dünya Phase 2.7): the shipped UN/LOCODE index, searchable by name
 * or code.
 */

export interface Port {
  readonly unlocode: string;
  readonly name: string;
  readonly country: string;
  readonly lat: number;
  readonly lon: number;
}

export function parsePorts(body: unknown): readonly Port[] {
  const rows = (body as { ports?: unknown } | null)?.ports;
  if (!Array.isArray(rows)) return [];
  return (rows as Port[]).filter(
    (p) => typeof p?.unlocode === 'string' && typeof p.name === 'string' && Number.isFinite(p.lat) && Number.isFinite(p.lon)
  );
}

export async function fetchPorts(signal?: AbortSignal): Promise<readonly Port[]> {
  try {
    const r = await fetch('/data/ports_index.json', { signal, cache: 'force-cache' });
    return r.ok ? parsePorts(await r.json()) : [];
  } catch {
    return [];
  }
}

/** The port's name with its code, or the code alone when the index has no name for it. */
export const portLabel = (ports: readonly Port[], unlocode: string): string => {
  const name = ports.find((p) => p.unlocode === unlocode)?.name;
  return name ? `${name} (${unlocode})` : unlocode;
};

/** Lower case without accents, so that "izmir" finds "İzmir" and "goteborg" finds "Göteborg". */
export const fold = (text: string) =>
  text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/ı/g, 'i').trim();

/** Exact code first, then names starting with the query, then names containing it. */
export function searchPorts(ports: readonly Port[], query: string, limit = 20): Port[] {
  const q = fold(query);
  if (q.length < 2) return [];
  const code: Port[] = [];
  const start: Port[] = [];
  const inside: Port[] = [];
  for (const port of ports) {
    const name = fold(port.name);
    if (port.unlocode.toLowerCase() === q.replace(/\s/g, '')) code.push(port);
    else if (name.startsWith(q)) start.push(port);
    else if (name.includes(q)) inside.push(port);
  }
  return [...code, ...start, ...inside].slice(0, limit);
}
