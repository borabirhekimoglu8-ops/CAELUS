import { jsonResponse, type PagesContext } from '../_shared';
import { fetchJsonWithTimeout, resolvePortCoordinate, sha256Hex } from './_live_maritime_edge';

/**
 * CAELUS v6.5 — Multi-registry regional ship agency discovery (Cloudflare Edge).
 *
 * Sources (all keyless, official/open, no CAPTCHA or WAF bypass):
 *  1. GLEIF Global LEI Index API v1 — legal entity name, LEI, national registry id, status, registration dates.
 *  2. OpenStreetMap Overpass API — physically mapped shipping agents within 25 km of the selected port.
 *
 * Unverified fields stay `null`; nothing is fabricated.
 */

interface GleifRecord {
  id?: string;
  attributes?: {
    lei?: string;
    entity?: {
      legalName?: { name?: string };
      legalAddress?: { addressLines?: string[]; city?: string; country?: string; postalCode?: string };
      status?: string;
      registeredAs?: string;
      registeredAt?: { id?: string };
      creationDate?: string;
    };
    registration?: { initialRegistrationDate?: string; status?: string };
  };
}

interface OverpassElement {
  type?: string;
  id?: number;
  lat?: number;
  lon?: number;
  center?: { lat?: number; lon?: number };
  tags?: Record<string, string>;
}

interface AgencyItem {
  agency_id: string;
  legal_name: string;
  iso_country_code: string;
  headquarters_unlocode: string | null;
  imo_company_number: string | null;
  website_url: string | null;
  ops_email: string | null;
  ops_phone_24_7: string | null;
  accreditations: string[];
  port_coverage: Array<{
    unlocode: string;
    services: string[];
    is_branch_office: boolean;
    local_ops_email: string | null;
    local_ops_phone_24_7: string | null;
  }>;
  source_url: string;
  verified_at_utc: string;
  sha256_provenance: string;
  lei_code: string | null;
  national_registry_id: string | null;
  registration_authority: string | null;
  registry_sources: string[];
  founded_year: number | null;
  legal_status: string | null;
  physical_address: string | null;
}

function uuidFromHex(hex: string): string {
  const h = hex.slice(0, 32).split('');
  h[12] = '5';
  h[16] = ['8', '9', 'a', 'b'][parseInt(h[16], 16) % 4];
  const s = h.join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20, 32)}`;
}

function yearOf(iso: string | undefined | null): number | null {
  if (!iso) return null;
  const y = Number(iso.slice(0, 4));
  return Number.isFinite(y) && y > 1800 && y < 2100 ? y : null;
}

async function queryGleif(country: string, fulltext: string, city: string | null, limit: number) {
  const params = new URLSearchParams();
  params.set('filter[entity.legalAddress.country]', country);
  params.set('filter[fulltext]', fulltext);
  if (city) params.set('filter[entity.legalAddress.city]', city);
  params.set('page[size]', String(limit));
  const url = `https://api.gleif.org/api/v1/lei-records?${params.toString()}`;
  const res = await fetchJsonWithTimeout<{ data?: GleifRecord[] }>(
    url,
    6000,
    { Accept: 'application/vnd.api+json' },
    600
  );
  return { url, records: res?.data ?? [] };
}

async function queryOverpass(lat: number, lon: number) {
  const q =
    `[out:json][timeout:12];(` +
    `nwr["office"="shipping_agent"](around:25000,${lat},${lon});` +
    `nwr["office"="shipping"](around:25000,${lat},${lon});` +
    `nwr["shop"="ship_chandler"](around:25000,${lat},${lon});` +
    `);out center tags 40;`;
  const url = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(q)}`;
  const res = await fetchJsonWithTimeout<{ elements?: OverpassElement[] }>(url, 9000, {}, 600);
  return { url, elements: res?.elements ?? [] };
}

function gleifTermsForCountry(iso2: string): [string, string] {
  switch (iso2) {
    case 'TR':
      return ['denizcilik', 'liman'];
    case 'DE':
      return ['reederei', 'shipping'];
    case 'FR':
      return ['maritime', 'armement'];
    case 'IT':
      return ['marittima', 'navigazione'];
    case 'ES':
      return ['maritima', 'naviera'];
    case 'NL':
    case 'BE':
      return ['maritime', 'shipping'];
    case 'NO':
    case 'DK':
    case 'SE':
      return ['shipping', 'maritime'];
    default:
      return ['shipping', 'maritime'];
  }
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const url = new URL(context.request.url);
  const limit = Math.max(1, Math.min(200, Number(url.searchParams.get('limit')) || 50));
  const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
  const unlocode = (url.searchParams.get('unlocode') || '').trim().toUpperCase() || null;
  const countryParam = (url.searchParams.get('country') || '').trim().toUpperCase();
  const city = (url.searchParams.get('city') || '').trim() || null;
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  const iso2 = /^[A-Z]{2}$/.test(countryParam)
    ? countryParam
    : unlocode && /^[A-Z]{2}/.test(unlocode)
      ? unlocode.slice(0, 2)
      : null;

  if (!iso2) {
    return jsonResponse(
      { ok: false, error: 'COUNTRY_OR_UNLOCODE_REQUIRED', message: 'Provide ?unlocode=TRIST or ?country=TR.' },
      400
    );
  }

  const coords = resolvePortCoordinate(url.searchParams.get('lat'), url.searchParams.get('lon'), unlocode);
  const fetchedAt = new Date().toISOString();
  const [termA, termB] = gleifTermsForCountry(iso2);

  const [gleifA, gleifB, osm] = await Promise.all([
    queryGleif(iso2, termA, city, 25),
    queryGleif(iso2, termB, city, 25),
    coords ? queryOverpass(coords.lat, coords.lon) : Promise.resolve({ url: '', elements: [] as OverpassElement[] }),
  ]);

  const items: AgencyItem[] = [];
  const seenLei = new Set<string>();

  for (const rec of [...gleifA.records, ...gleifB.records]) {
    const lei = rec.attributes?.lei || rec.id || null;
    const name = rec.attributes?.entity?.legalName?.name?.trim();
    if (!lei || !name || seenLei.has(lei)) continue;
    seenLei.add(lei);
    const ent = rec.attributes?.entity;
    const addr = ent?.legalAddress;
    const physical = [...(addr?.addressLines ?? []), addr?.postalCode, addr?.city, addr?.country]
      .filter(Boolean)
      .join(', ');
    const prov = await sha256Hex(`gleif|${lei}|${name}|${fetchedAt.slice(0, 10)}`);
    items.push({
      agency_id: uuidFromHex(await sha256Hex(`agency|${lei}`)),
      legal_name: name,
      iso_country_code: (addr?.country || iso2).slice(0, 2).toUpperCase(),
      headquarters_unlocode: null,
      imo_company_number: null,
      website_url: null,
      ops_email: null,
      ops_phone_24_7: null,
      accreditations: [],
      port_coverage: unlocode
        ? [{ unlocode, services: [], is_branch_office: false, local_ops_email: null, local_ops_phone_24_7: null }]
        : [],
      source_url: `https://search.gleif.org/#/record/${lei}`,
      verified_at_utc: fetchedAt,
      sha256_provenance: prov,
      lei_code: lei,
      national_registry_id: ent?.registeredAs || null,
      registration_authority: ent?.registeredAt?.id || null,
      registry_sources: ['GLEIF_LEI_API_V1'],
      founded_year: yearOf(ent?.creationDate) ?? yearOf(rec.attributes?.registration?.initialRegistrationDate),
      legal_status: ent?.status || null,
      physical_address: physical || null,
    });
  }

  for (const el of osm.elements) {
    const tags = el.tags ?? {};
    const name = (tags.name || tags['name:en'] || '').trim();
    if (!name || el.id === undefined) continue;
    const prov = await sha256Hex(`osm|${el.type}|${el.id}|${name}|${fetchedAt.slice(0, 10)}`);
    const street = [tags['addr:street'], tags['addr:housenumber']].filter(Boolean).join(' ');
    const physical = [street, tags['addr:postcode'], tags['addr:city']].filter(Boolean).join(', ');
    items.push({
      agency_id: uuidFromHex(await sha256Hex(`osm|${el.type}|${el.id}`)),
      legal_name: name,
      iso_country_code: iso2,
      headquarters_unlocode: null,
      imo_company_number: null,
      website_url: tags.website || tags['contact:website'] || null,
      ops_email: tags.email || tags['contact:email'] || null,
      ops_phone_24_7: tags.phone || tags['contact:phone'] || null,
      accreditations: [],
      port_coverage: unlocode
        ? [
            {
              unlocode,
              services: [tags.office === 'shipping_agent' ? 'PORT_AGENCY' : tags.shop === 'ship_chandler' ? 'PROVISIONS_SPARES' : 'PORT_AGENCY'],
              is_branch_office: false,
              local_ops_email: tags.email || tags['contact:email'] || null,
              local_ops_phone_24_7: tags.phone || tags['contact:phone'] || null,
            },
          ]
        : [],
      source_url: `https://www.openstreetmap.org/${el.type}/${el.id}`,
      verified_at_utc: fetchedAt,
      sha256_provenance: prov,
      lei_code: null,
      national_registry_id: null,
      registration_authority: null,
      registry_sources: ['OPENSTREETMAP_OVERPASS_25KM'],
      founded_year: null,
      legal_status: null,
      physical_address: physical || null,
    });
  }

  const filtered = q ? items.filter((i) => i.legal_name.toLowerCase().includes(q)) : items;
  const page = filtered.slice(offset, offset + limit);

  return jsonResponse({
    items: page,
    next_cursor: offset + limit < filtered.length ? String(offset + limit) : null,
    count: filtered.length,
    total: filtered.length,
    limit,
    offset,
    unlocode,
    country: iso2,
    mode: 'CANLI',
    registry_sources_queried: [
      { id: 'GLEIF_LEI_API_V1', url: gleifA.url, records: gleifA.records.length + gleifB.records.length },
      { id: 'OPENSTREETMAP_OVERPASS_25KM', url: osm.url || null, records: osm.elements.length },
    ],
    note:
      filtered.length === 0
        ? 'No matching records returned by the queried registries; nothing is fabricated.'
        : 'Fields not present in an official registry are null. National chamber registries (UAB GABS, IMEAK DTO, VDAD) have no public API and are not scraped.',
    zero_fake_enforced: true,
    fetched_at: fetchedAt,
    timestamp_utc: fetchedAt,
  });
}
