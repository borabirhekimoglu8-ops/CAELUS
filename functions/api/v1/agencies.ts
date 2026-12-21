import { fetchAssetFromContext, jsonResponse, type PagesContext, type PagesEnv } from '../_shared';
import { fetchJsonWithTimeout, resolvePortCoordinate, sha256Hex } from './_live_maritime_edge';
import {
  AgenciesQueryInputSchema,
  type EdgeAgenciesReply,
} from '../../../src/contracts/agencies';

/**
 * CAELUS — port agency discovery (Cloudflare Edge). `GET /api/v1/agencies?unlocode=TRMER[&country=&q=&limit=]`
 *
 * Finds firms that actually operate at the chosen port, from open, keyless or official sources
 * (no CAPTCHA or WAF bypass, no scraping of sites that forbid it):
 *  1. OpenStreetMap (Overpass): offices mapped as ship agents, shipping or logistics offices, and any
 *     office whose name carries a maritime word in the port's languages, within 30 km of the port.
 *  2. France — Annuaire des entreprises (recherche-entreprises.api.gouv.fr, official INSEE SIRENE
 *     data): active establishments with NAF 52.22Z "Services auxiliaires des transports par eau"
 *     (ship agents/consignataires, pilots, mooring, terminals) within 20 km of the port.
 *  3. United Kingdom — Companies House advanced search (SIC 52220) in the port town, when the
 *     COMPANIES_HOUSE_API_KEY Worker secret is set.
 *  4. GLEIF LEI index: maritime legal entities of the port's country; those registered in the port's
 *     city are flagged `in_port_city`, the rest are country-wide.
 * Every item carries its source and, where the source gives a position, its distance to the port.
 * Firms with only a registered address are geocoded (France: Base Adresse Nationale; UK: postcodes.io;
 * elsewhere: Photon/OSM), accepted only at street or building level and within 30 km of the port;
 * `geo_source` says how each position was obtained. Pass `geocode=0` to skip this step.
 * Unknown fields stay null; nothing is fabricated.
 */

interface GleifRecord {
  id?: string;
  attributes?: {
    lei?: string;
    entity?: {
      legalName?: { name?: string };
      legalAddress?: { addressLines?: string[]; city?: string; country?: string; postalCode?: string };
      headquartersAddress?: { city?: string };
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

interface FrEtablissement {
  adresse?: string;
  latitude?: string;
  longitude?: string;
  libelle_commune?: string;
  siret?: string;
  activite_principale?: string;
  etat_administratif?: string;
  est_siege?: boolean;
}
interface FrResult {
  siren?: string;
  nom_complet?: string;
  date_creation?: string;
  etat_administratif?: string;
  activite_principale?: string;
  matching_etablissements?: FrEtablissement[];
  siege?: FrEtablissement;
}

interface ChCompany {
  company_name?: string;
  company_number?: string;
  company_status?: string;
  date_of_creation?: string;
  registered_office_address?: { address_line_1?: string; address_line_2?: string; locality?: string; postal_code?: string };
  sic_codes?: string[];
}

export type AgencySourceId =
  | 'OPENSTREETMAP_OVERPASS_30KM'
  | 'FR_SIRENE_NAF_5222Z'
  | 'UK_COMPANIES_HOUSE_SIC_52220'
  | 'GLEIF_LEI_API_V1';

export interface AgencyItem {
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
  registry_sources: AgencySourceId[];
  founded_year: number | null;
  legal_status: string | null;
  physical_address: string | null;
  /** Great-circle distance from the port's UN/LOCODE position, when the source gives a position. */
  distance_km: number | null;
  /** True when the firm is at the port (mapped/registered nearby or in the port's city). */
  in_port_area: boolean;
  /** What the source says the firm does, in its own terms (OSM tag, NAF/SIC code). */
  activity_label: string | null;
  /** Position of the firm: from the source itself, or from geocoding its registered address. */
  lat: number | null;
  lon: number | null;
  /** `source_position` (map object / register coordinates) or `address_geocoded`; null when unplaced. */
  geo_source: 'source_position' | 'address_geocoded' | null;
  /** For geocoded firms: the geocoder used and its match level (house, street...). */
  geo_provider: string | null;
  geo_precision: string | null;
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

export function haversineKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const dLat = r(bLat - aLat);
  const dLon = r(bLon - aLon);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(dLon / 2) ** 2;
  return Math.round(6371 * 2 * Math.asin(Math.sqrt(x)) * 10) / 10;
}

/** Folds case and Turkish/European diacritics so "İSTANBUL", "Istanbul" and "istanbul" compare equal. */
export function foldName(s: string | null | undefined): string {
  return (s || '')
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Maritime words used in firm names, per country (plus English, used everywhere). */
const NAME_WORDS: Record<string, string[]> = {
  TR: ['denizcilik', 'gemi acente', 'gemi acenteligi', 'gemicilik', 'shipping agency', 'navlun', 'deniz tasimacilik', 'deniz ticaret'],
  GR: ['naftiliaki', 'shipping', 'maritime'],
  DE: ['reederei', 'schiffs', 'hafen', 'schiffahrt', 'schifffahrt', 'makler'],
  NL: ['scheepvaart', 'cargadoors', 'havens', 'rederij'],
  BE: ['scheepvaart', 'cargadoors', 'maritime'],
  FR: ['maritime', 'consignation', 'transit', 'armement'],
  IT: ['marittima', 'marittime', 'navigazione', 'agenzia', 'raccomandatari'],
  ES: ['maritima', 'consignataria', 'consignaciones', 'naviera', 'estiba'],
  PT: ['maritima', 'navegacao', 'agencia', 'transitarios'],
  NO: ['skipsagentur', 'shipping', 'havn', 'rederi'],
  SE: ['rederi', 'skeppsmakleri', 'hamn'],
  DK: ['rederi', 'skibsmægler', 'havn'],
  PL: ['morska', 'zegluga', 'agencja'],
  RO: ['maritim', 'navlosire', 'agentie'],
  BG: ['maritime', 'shipping'],
  HR: ['pomorska', 'agencija', 'brodar'],
  EG: ['shipping', 'maritime', 'navigation'],
};
const EN_WORDS = ['shipping', 'maritime', 'marine services', 'ship agency', 'ship agents', 'chartering', 'navigation', 'port services', 'stevedor', 'ship management', 'shipbroker'];

/** GLEIF full-text terms per country. */
function gleifTerms(iso2: string): string[] {
  switch (iso2) {
    case 'TR':
      return ['denizcilik', 'gemi', 'acente', 'shipping', 'liman'];
    case 'DE':
      return ['reederei', 'schiffahrt', 'shipping'];
    case 'FR':
      return ['maritime', 'consignation'];
    case 'IT':
      return ['marittima', 'navigazione', 'shipping'];
    case 'ES':
      return ['maritima', 'consignataria', 'naviera'];
    case 'NL':
    case 'BE':
      return ['scheepvaart', 'shipping', 'maritime'];
    case 'NO':
    case 'DK':
    case 'SE':
      return ['shipping', 'rederi', 'maritime'];
    case 'GR':
      return ['shipping', 'maritime', 'naftiliaki'];
    default:
      return ['shipping', 'maritime', 'marine'];
  }
}

async function queryGleif(country: string, term: string) {
  const params = new URLSearchParams();
  params.set('filter[entity.legalAddress.country]', country);
  params.set('filter[fulltext]', term);
  params.set('page[size]', '100');
  const url = `https://api.gleif.org/api/v1/lei-records?${params.toString()}`;
  const res = await fetchJsonWithTimeout<{ data?: GleifRecord[] }>(url, 7000, { Accept: 'application/vnd.api+json' }, 3600);
  return { url, records: res?.data ?? [] };
}

export function buildOverpassQuery(lat: number, lon: number, iso2: string, radiusM = 30000): string {
  const words = Array.from(new Set([...(NAME_WORDS[iso2] ?? []), ...EN_WORDS]))
    .map((w) => w.replace(/[^\p{L}\p{N} ]/gu, ''))
    .join('|');
  const a = `(around:${radiusM},${lat},${lon})`;
  return (
    `[out:json][timeout:20];(` +
    `nwr["office"~"^(shipping_agent|shipping|maritime)$"]${a};` +
    `nwr["shop"="ship_chandler"]${a};` +
    `nwr["office"]["name"~"${words}",i]${a};` +
    `nwr["shipping_agent"]${a};` +
    `);out center tags 200;`
  );
}

async function queryOverpass(lat: number, lon: number, iso2: string) {
  const q = buildOverpassQuery(lat, lon, iso2);
  const url = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(q)}`;
  const res = await fetchJsonWithTimeout<{ elements?: OverpassElement[] }>(url, 15000, {}, 3600);
  return { url, elements: res?.elements ?? [] };
}

async function queryFranceSirene(lat: number, lon: number) {
  const url =
    `https://recherche-entreprises.api.gouv.fr/near_point?lat=${lat}&long=${lon}&radius=20` +
    `&activite_principale=52.22Z&etat_administratif=A&per_page=25`;
  const pages = await Promise.all(
    [1, 2, 3].map((p) => fetchJsonWithTimeout<{ results?: FrResult[] }>(`${url}&page=${p}`, 8000, {}, 3600))
  );
  return { url, results: pages.flatMap((r) => r?.results ?? []) };
}

async function queryCompaniesHouse(env: PagesEnv, town: string) {
  const key = env.COMPANIES_HOUSE_API_KEY;
  if (!key) return { url: null as string | null, items: [] as ChCompany[] };
  const url =
    `https://api.company-information.service.gov.uk/advanced-search/companies?sic_codes=52220` +
    `&company_status=active&location=${encodeURIComponent(town)}&size=100`;
  const res = await fetchJsonWithTimeout<{ items?: ChCompany[] }>(
    url,
    8000,
    { Authorization: `Basic ${btoa(`${key}:`)}` },
    3600
  );
  return { url, items: res?.items ?? [] };
}

interface PortRow {
  unlocode?: string;
  name?: string;
  country?: string;
  lat?: number;
  lon?: number;
}

async function lookupPort(context: PagesContext, unlocode: string): Promise<PortRow | null> {
  try {
    const res = await fetchAssetFromContext(context, '/data/ports_index.json');
    if (!res || !res.ok || (res.headers.get('content-type') || '').includes('text/html')) return null;
    const parsed = (await res.json()) as { ports?: PortRow[] } | PortRow[];
    const rows = Array.isArray(parsed) ? parsed : parsed.ports ?? [];
    return rows.find((r) => String(r.unlocode || '').toUpperCase() === unlocode) ?? null;
  } catch {
    return null;
  }
}

function placed(lat: number | null, lon: number | null) {
  const ok = lat != null && lon != null && Number.isFinite(lat) && Number.isFinite(lon);
  return {
    lat: ok ? lat : null,
    lon: ok ? lon : null,
    geo_source: ok ? ('source_position' as const) : null,
    geo_provider: null,
    geo_precision: null,
  };
}

/** Radius around the port inside which a geocoded office counts as being at the port. */
export const PORT_AREA_KM = 30;
const MAX_GEOCODES = 20;
/** Photon match levels precise enough to put a marker on the map (not a city or region centroid). */
const PRECISE_PHOTON_TYPES = new Set(['house', 'street', 'building', 'other']);

export interface GeocodeHit {
  lat: number;
  lon: number;
  provider: string;
  precision: string;
}

/**
 * Geocodes one registered address with an open geocoder that suits the country:
 * France — Base Adresse Nationale (api-adresse.data.gouv.fr, official); UK — postcodes.io (ONS
 * postcode centroids); elsewhere — Photon (OpenStreetMap data). City-level matches are rejected:
 * a firm is only placed when the address resolves to a street or building.
 */
export async function geocodeAddress(address: string, iso2: string, near: { lat: number; lon: number }): Promise<GeocodeHit | null> {
  const q = address.trim();
  if (q.length < 6) return null;
  if (iso2 === 'FR') {
    const u = `https://api-adresse.data.gouv.fr/search/?q=${encodeURIComponent(q)}&limit=1&lat=${near.lat}&lon=${near.lon}`;
    const r = await fetchJsonWithTimeout<{ features?: Array<{ geometry?: { coordinates?: number[] }; properties?: { score?: number; type?: string } }> }>(u, 6000, {}, 2592000);
    const f = r?.features?.[0];
    const c = f?.geometry?.coordinates;
    const type = f?.properties?.type ?? '';
    if (!c || c.length < 2 || (f?.properties?.score ?? 0) < 0.5 || !['housenumber', 'street'].includes(type)) return null;
    return { lat: c[1], lon: c[0], provider: 'BAN api-adresse.data.gouv.fr', precision: type };
  }
  if (iso2 === 'GB') {
    const pc = q.toUpperCase().match(/\b([A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})\b/)?.[1];
    if (!pc) return null;
    const r = await fetchJsonWithTimeout<{ result?: { latitude?: number; longitude?: number } }>(
      `https://api.postcodes.io/postcodes/${encodeURIComponent(pc.replace(/\s+/g, ''))}`,
      6000,
      {},
      2592000
    );
    if (typeof r?.result?.latitude !== 'number' || typeof r?.result?.longitude !== 'number') return null;
    return { lat: r.result.latitude, lon: r.result.longitude, provider: 'postcodes.io', precision: 'postcode' };
  }
  const u = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=1&lat=${near.lat}&lon=${near.lon}`;
  const r = await fetchJsonWithTimeout<{ features?: Array<{ geometry?: { coordinates?: number[] }; properties?: { type?: string; countrycode?: string } }> }>(u, 6000, {}, 2592000);
  const f = r?.features?.[0];
  const c = f?.geometry?.coordinates;
  const type = f?.properties?.type ?? '';
  if (!c || c.length < 2 || !PRECISE_PHOTON_TYPES.has(type)) return null;
  if (f?.properties?.countrycode && f.properties.countrycode.toUpperCase() !== iso2) return null;
  return { lat: c[1], lon: c[0], provider: 'Photon (OpenStreetMap)', precision: type };
}

/**
 * Places firms that have a registered address but no position. A firm geocoded within
 * PORT_AREA_KM of the port is at the port; one geocoded further away keeps no marker near the port.
 */
async function geocodeUnplaced(items: AgencyItem[], port: { lat: number; lon: number }, iso2: string): Promise<void> {
  const todo = items
    .filter((i) => i.lat == null && i.physical_address)
    .sort((a, b) => Number(b.in_port_area) - Number(a.in_port_area))
    .slice(0, MAX_GEOCODES);
  const run = async (it: AgencyItem) => {
    try {
      const hit = await geocodeAddress(it.physical_address as string, it.iso_country_code || iso2, port);
      if (!hit) return;
      const d = haversineKm(port.lat, port.lon, hit.lat, hit.lon);
      if (d > PORT_AREA_KM) {
        // Registered elsewhere: keep it country-wide, unplaced near this port.
        if (it.in_port_area && it.registry_sources.includes('GLEIF_LEI_API_V1')) it.in_port_area = false;
        return;
      }
      it.lat = hit.lat;
      it.lon = hit.lon;
      it.geo_source = 'address_geocoded';
      it.geo_provider = hit.provider;
      it.geo_precision = hit.precision;
      it.distance_km = d;
      it.in_port_area = true;
    } catch {
      /* geocoder unreachable: firm stays unplaced */
    }
  };
  for (let i = 0; i < todo.length; i += 5) {
    // eslint-disable-next-line no-await-in-loop -- small batches keep the open geocoders' fair-use limits
    await Promise.all(todo.slice(i, i + 5).map(run));
  }
}

function osmActivity(tags: Record<string, string>): string {
  if (tags.office === 'shipping_agent' || tags.shipping_agent) return 'office=shipping_agent';
  if (tags.shop === 'ship_chandler') return 'shop=ship_chandler';
  if (tags.office) return `office=${tags.office}`;
  return 'office';
}

function osmServices(tags: Record<string, string>): string[] {
  if (tags.office === 'shipping_agent' || tags.shipping_agent) return ['PORT_AGENCY'];
  if (tags.shop === 'ship_chandler') return ['PROVISIONS_SPARES'];
  return [];
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const url = new URL(context.request.url);
  const rawQuery: Record<string, string | undefined> = {
    unlocode: url.searchParams.get('unlocode') ?? undefined,
    country: url.searchParams.get('country') ?? undefined,
    q: url.searchParams.get('q') ?? undefined,
    city: url.searchParams.get('city') ?? undefined,
    limit: url.searchParams.get('limit') ?? undefined,
    offset: url.searchParams.get('offset') ?? undefined,
    lat: url.searchParams.get('lat') ?? undefined,
    lon: url.searchParams.get('lon') ?? undefined,
    geocode: url.searchParams.get('geocode') ?? undefined,
  };
  const parsedQuery = AgenciesQueryInputSchema.safeParse(rawQuery);
  if (!parsedQuery.success) {
    return jsonResponse(
      { ok: false, error: 'INVALID_QUERY_PARAMS', issues: parsedQuery.error.issues.slice(0, 5) },
      400
    );
  }
  const limit = parsedQuery.data.limit ?? 50;
  const offset = parsedQuery.data.offset ?? 0;
  const unlocode = (parsedQuery.data.unlocode || '').trim().toUpperCase() || null;
  const countryParam = (parsedQuery.data.country || '').trim().toUpperCase();
  const q = (parsedQuery.data.q || '').trim().toLowerCase();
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

  const portRow = unlocode ? await lookupPort(context, unlocode) : null;
  const explicit = resolvePortCoordinate(url.searchParams.get('lat'), url.searchParams.get('lon'), unlocode);
  const coords =
    explicit ??
    (portRow && typeof portRow.lat === 'number' && typeof portRow.lon === 'number' ? { lat: portRow.lat, lon: portRow.lon } : null);
  const portCity = (url.searchParams.get('city') || '').trim() || portRow?.name || null;
  const portCityKey = foldName(portCity);
  const fetchedAt = new Date().toISOString();

  const [gleifSets, osm, fr, ch] = await Promise.all([
    Promise.all(gleifTerms(iso2).map((t) => queryGleif(iso2, t))),
    coords ? queryOverpass(coords.lat, coords.lon, iso2) : Promise.resolve({ url: '', elements: [] as OverpassElement[] }),
    coords && iso2 === 'FR' ? queryFranceSirene(coords.lat, coords.lon) : Promise.resolve({ url: '', results: [] as FrResult[] }),
    iso2 === 'GB' && portCity ? queryCompaniesHouse(context.env, portCity) : Promise.resolve({ url: null as string | null, items: [] as ChCompany[] }),
  ]);

  const coverage = (services: string[], email: string | null, phone: string | null) =>
    unlocode ? [{ unlocode, services, is_branch_office: false, local_ops_email: email, local_ops_phone_24_7: phone }] : [];
  const items: AgencyItem[] = [];
  const seen = new Set<string>();
  const nameKey = (n: string) => foldName(n).replace(/\b(a s|as|ltd|limited|sti|sirketi|anonim|ticaret|ve|tic|san|sas|sa|sarl|bv|gmbh|spa|srl)\b/g, '').replace(/\s+/g, ' ').trim();

  // 1. OpenStreetMap
  for (const el of osm.elements) {
    const tags = el.tags ?? {};
    const name = (tags.name || tags['name:en'] || tags.operator || '').trim();
    if (!name || el.id === undefined) continue;
    const k = nameKey(name);
    if (seen.has(k)) continue;
    seen.add(k);
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    const street = [tags['addr:street'], tags['addr:housenumber']].filter(Boolean).join(' ');
    const physical = [street, tags['addr:postcode'], tags['addr:city']].filter(Boolean).join(', ');
    const phone = tags.phone || tags['contact:phone'] || tags['contact:mobile'] || null;
    const email = tags.email || tags['contact:email'] || null;
    items.push({
      agency_id: uuidFromHex(await sha256Hex(`osm|${el.type}|${el.id}`)),
      legal_name: name,
      iso_country_code: iso2,
      headquarters_unlocode: null,
      imo_company_number: null,
      website_url: tags.website || tags['contact:website'] || tags.url || null,
      ops_email: email,
      ops_phone_24_7: phone,
      accreditations: [],
      port_coverage: coverage(osmServices(tags), email, phone),
      source_url: `https://www.openstreetmap.org/${el.type}/${el.id}`,
      verified_at_utc: fetchedAt,
      sha256_provenance: await sha256Hex(`osm|${el.type}|${el.id}|${name}|${fetchedAt.slice(0, 10)}`),
      lei_code: null,
      national_registry_id: null,
      registration_authority: null,
      registry_sources: ['OPENSTREETMAP_OVERPASS_30KM'],
      founded_year: null,
      legal_status: null,
      physical_address: physical || null,
      distance_km: coords && lat != null && lon != null ? haversineKm(coords.lat, coords.lon, lat, lon) : null,
      in_port_area: true,
      activity_label: osmActivity(tags),
      lat: lat ?? null,
      lon: lon ?? null,
      geo_source: lat != null && lon != null ? 'source_position' : null,
      geo_provider: null,
      geo_precision: null,
    });
  }

  // 2. France — SIRENE (NAF 52.22Z)
  for (const r of fr.results) {
    const name = (r.nom_complet || '').trim();
    if (!name || !r.siren) continue;
    const k = nameKey(name);
    if (seen.has(k)) continue;
    seen.add(k);
    const et = r.matching_etablissements?.[0] ?? r.siege;
    const lat = et?.latitude ? Number(et.latitude) : null;
    const lon = et?.longitude ? Number(et.longitude) : null;
    items.push({
      agency_id: uuidFromHex(await sha256Hex(`sirene|${r.siren}`)),
      legal_name: name,
      iso_country_code: 'FR',
      headquarters_unlocode: null,
      imo_company_number: null,
      website_url: null,
      ops_email: null,
      ops_phone_24_7: null,
      accreditations: [],
      port_coverage: coverage([], null, null),
      source_url: `https://annuaire-entreprises.data.gouv.fr/entreprise/${r.siren}`,
      verified_at_utc: fetchedAt,
      sha256_provenance: await sha256Hex(`sirene|${r.siren}|${name}|${fetchedAt.slice(0, 10)}`),
      lei_code: null,
      national_registry_id: `SIREN ${r.siren}`,
      registration_authority: 'INSEE SIRENE',
      registry_sources: ['FR_SIRENE_NAF_5222Z'],
      founded_year: yearOf(r.date_creation),
      legal_status: r.etat_administratif === 'A' ? 'ACTIVE' : r.etat_administratif ?? null,
      physical_address: et?.adresse ?? null,
      distance_km: coords && lat != null && lon != null && Number.isFinite(lat) && Number.isFinite(lon) ? haversineKm(coords.lat, coords.lon, lat, lon) : null,
      in_port_area: true,
      activity_label: 'NAF 52.22Z',
      ...placed(lat, lon),
    });
  }

  // 3. UK — Companies House (SIC 52220)
  for (const c of ch.items) {
    const name = (c.company_name || '').trim();
    if (!name || !c.company_number) continue;
    const k = nameKey(name);
    if (seen.has(k)) continue;
    seen.add(k);
    const a = c.registered_office_address ?? {};
    items.push({
      agency_id: uuidFromHex(await sha256Hex(`ch|${c.company_number}`)),
      legal_name: name,
      iso_country_code: 'GB',
      headquarters_unlocode: null,
      imo_company_number: null,
      website_url: null,
      ops_email: null,
      ops_phone_24_7: null,
      accreditations: [],
      port_coverage: coverage([], null, null),
      source_url: `https://find-and-update.company-information.service.gov.uk/company/${c.company_number}`,
      verified_at_utc: fetchedAt,
      sha256_provenance: await sha256Hex(`ch|${c.company_number}|${name}|${fetchedAt.slice(0, 10)}`),
      lei_code: null,
      national_registry_id: c.company_number,
      registration_authority: 'Companies House',
      registry_sources: ['UK_COMPANIES_HOUSE_SIC_52220'],
      founded_year: yearOf(c.date_of_creation),
      legal_status: c.company_status ? c.company_status.toUpperCase() : null,
      physical_address: [a.address_line_1, a.address_line_2, a.postal_code, a.locality].filter(Boolean).join(', ') || null,
      distance_km: null,
      in_port_area: true,
      activity_label: 'SIC 52220',
      ...placed(null, null),
    });
  }

  // 4. GLEIF
  const seenLei = new Set<string>();
  const gleifUrls: string[] = [];
  let gleifCount = 0;
  for (const set of gleifSets) {
    gleifUrls.push(set.url);
    gleifCount += set.records.length;
    for (const rec of set.records) {
      const lei = rec.attributes?.lei || rec.id || null;
      const name = rec.attributes?.entity?.legalName?.name?.trim();
      if (!lei || !name || seenLei.has(lei)) continue;
      seenLei.add(lei);
      const k = nameKey(name);
      if (seen.has(k)) continue;
      seen.add(k);
      const ent = rec.attributes?.entity;
      const addr = ent?.legalAddress;
      const city = addr?.city || ent?.headquartersAddress?.city || null;
      const cityKey = foldName(city);
      const inCity = Boolean(portCityKey && cityKey && (cityKey === portCityKey || cityKey.includes(portCityKey) || portCityKey.includes(cityKey)));
      const physical = [...(addr?.addressLines ?? []), addr?.postalCode, addr?.city, addr?.country].filter(Boolean).join(', ');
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
        port_coverage: inCity ? coverage([], null, null) : [],
        source_url: `https://search.gleif.org/#/record/${lei}`,
        verified_at_utc: fetchedAt,
        sha256_provenance: await sha256Hex(`gleif|${lei}|${name}|${fetchedAt.slice(0, 10)}`),
        lei_code: lei,
        national_registry_id: ent?.registeredAs || null,
        registration_authority: ent?.registeredAt?.id || null,
        registry_sources: ['GLEIF_LEI_API_V1'],
        founded_year: yearOf(ent?.creationDate) ?? yearOf(rec.attributes?.registration?.initialRegistrationDate),
        legal_status: ent?.status || null,
        physical_address: physical || null,
        distance_km: null,
        in_port_area: inCity,
        activity_label: null,
        ...placed(null, null),
      });
    }
  }

  if (coords && url.searchParams.get('geocode') !== '0') {
    await geocodeUnplaced(items, coords, iso2);
  }

  // Port-area firms first, nearest first; then country-wide registrations by name.
  items.sort((a, b) => {
    if (a.in_port_area !== b.in_port_area) return a.in_port_area ? -1 : 1;
    const da = a.distance_km ?? Number.POSITIVE_INFINITY;
    const db = b.distance_km ?? Number.POSITIVE_INFINITY;
    if (da !== db) return da - db;
    const agent = (x: AgencyItem) => (x.activity_label === 'office=shipping_agent' ? 0 : 1);
    if (agent(a) !== agent(b)) return agent(a) - agent(b);
    return a.legal_name.localeCompare(b.legal_name);
  });

  const filtered = q ? items.filter((i) => i.legal_name.toLowerCase().includes(q)) : items;
  const page = filtered.slice(offset, offset + limit);

  const reply = {
    items: page,
    next_cursor: offset + limit < filtered.length ? String(offset + limit) : null,
    count: filtered.length,
    in_port_area_count: filtered.filter((i) => i.in_port_area).length,
    placed_count: filtered.filter((i) => i.lat != null).length,
    total: filtered.length,
    limit,
    offset,
    unlocode,
    country: iso2,
    port: portRow ? { name: portRow.name ?? null, lat: coords?.lat ?? null, lon: coords?.lon ?? null } : null,
    mode: 'CANLI',
    registry_sources_queried: [
      { id: 'OPENSTREETMAP_OVERPASS_30KM', url: osm.url || null, records: osm.elements.length },
      ...(iso2 === 'FR' ? [{ id: 'FR_SIRENE_NAF_5222Z', url: fr.url || null, records: fr.results.length }] : []),
      ...(iso2 === 'GB' ? [{ id: 'UK_COMPANIES_HOUSE_SIC_52220', url: ch.url, records: ch.items.length, needs_key: !context.env.COMPANIES_HOUSE_API_KEY }] : []),
      { id: 'GLEIF_LEI_API_V1', url: gleifUrls[0] ?? null, records: gleifCount },
    ],
    note:
      filtered.length === 0
        ? 'No matching records returned by the queried registries; nothing is fabricated.'
        : 'Fields not present in a source are null. National chamber registries without a public API (e.g. UAB GABS, IMEAK DTO) are linked, not scraped.',
    zero_fake_enforced: true,
    fetched_at: fetchedAt,
    timestamp_utc: fetchedAt,
  } satisfies EdgeAgenciesReply;

  return jsonResponse(reply);
}
