import { fetchAssetFromContext, jsonResponse, type PagesContext } from './_shared';

interface PortIndexRow {
  unlocode?: string;
  name?: string;
  country?: string;
  lat?: number;
  lon?: number;
  [key: string]: unknown;
}

/** Lower-case and strip diacritics so "Çeşme", "cesme" and "Çesme" all match. */
export function foldPortText(v: string): string {
  return v
    .toLocaleLowerCase('tr')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i')
    .replace(/ø/g, 'o')
    .replace(/æ/g, 'ae')
    .replace(/ß/g, 'ss');
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const url = new URL(context.request.url);
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  const code = (url.searchParams.get('unlocode') || '').trim().toUpperCase();
  const country = (url.searchParams.get('country') || '').trim().toUpperCase();
  const limit = Math.max(1, Math.min(250, Number(url.searchParams.get('limit')) || 50));

  const assetResp = await fetchAssetFromContext(context, '/data/ports_index.json');
  if (!assetResp || !assetResp.ok) {
    return jsonResponse({ ports: [], total: 0, source: 'cloudflare-edge-empty' });
  }
  const ct = (assetResp.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('text/html')) {
    return jsonResponse({ ports: [], total: 0, source: 'cloudflare-edge-empty' });
  }

  const parsed = (await assetResp.json()) as { ports?: PortIndexRow[] } | PortIndexRow[];
  const all: PortIndexRow[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed.ports)
      ? parsed.ports
      : [];

  let filtered = all;
  if (code) {
    filtered = filtered.filter((p) => String(p.unlocode || '').toUpperCase() === code);
  } else {
    if (country) {
      filtered = filtered.filter((p) => String(p.country || '').toUpperCase() === country);
    }
    if (q) {
      const fq = foldPortText(q);
      filtered = filtered.filter(
        (p) =>
          foldPortText(String(p.name || '')).includes(fq) ||
          String(p.unlocode || '').toLowerCase().includes(q)
      );
      // Exact and prefix name matches first, so "izmir" lists Izmir before Izmir-area towns.
      const rank = (p: PortIndexRow) => {
        const n = foldPortText(String(p.name || ''));
        return n === fq ? 0 : n.startsWith(fq) ? 1 : 2;
      };
      filtered = [...filtered].sort((a, b) => rank(a) - rank(b));
    }
  }

  return jsonResponse({
    ports: filtered.slice(0, limit),
    total: filtered.length,
    source: 'cloudflare-edge-index',
  });
}
