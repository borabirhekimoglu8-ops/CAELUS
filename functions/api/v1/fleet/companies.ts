import { jsonResponse, type PagesContext } from '../../_shared';

// ---------------------------------------------------------------------------
// CAELUS Fleet Studio — Live Official Maritime Companies (GLEIF LEI) &
// Real Vessel Fleet Discovery (Wikidata IMO SPARQL + Digitraffic Live AIS)
// Zero hardcoded static demo companies or fake vessels.
// ---------------------------------------------------------------------------

interface LiveCompanyRecord {
  lei: string;
  legalName: string;
  shortCode: string;
  country: string;
  city: string;
  homePortUnLocode: string;
  status: string;
  source: string;
  sourceUrl: string;
}

interface LiveFleetVesselCandidate {
  imo: string;
  mmsi: string;
  name: string;
  flag: string;
  loaMeters: number | null;
  beamMeters: number | null;
  source: string;
  sourceUrl: string;
  imageUrl: string | null;
}

const COUNTRY_DEFAULT_PORT: Record<string, string> = {
  TR: 'TRIST',
  GR: 'GRPIR',
  DK: 'DKCPH',
  CH: 'NLRTM',
  FR: 'FRMRS',
  IT: 'ITGOA',
  DE: 'DEHAM',
  NL: 'NLRTM',
  GB: 'GBSOU',
  SE: 'SEGOT',
  FI: 'FIHEL',
  EE: 'EETLL',
  NO: 'NOOSL',
  ES: 'ESALG',
  US: 'USNYC',
  SG: 'SGSIN',
  JP: 'JPTYO',
  KR: 'KRPUS',
  CN: 'CNSHA',
  CY: 'CYLMS',
  MT: 'MTMLA',
  BE: 'BEANR',
};

function makeShortCode(legalName: string): string {
  const words = legalName
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 1 && !/^(LTD|LLC|INC|SA|AS|NV|BV|AG|AB|OYJ|SPA|SRL|GMBH|PLC|CORP|THE|AND|OF)$/i.test(w));
  if (words.length === 0) return 'SHIP';
  if (words.length === 1) return words[0].slice(0, 5).toUpperCase();
  return words
    .slice(0, 3)
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 6);
}

function isValidImo7(raw: string): boolean {
  const digits = raw.replace(/\D/g, '');
  if (digits.length !== 7) return false;
  let sum = 0;
  for (let i = 0; i < 6; i++) {
    sum += Number(digits[i]) * (7 - i);
  }
  return sum % 10 === Number(digits[6]);
}

async function fetchJsonSafe<T>(url: string, headers: Record<string, string> = {}, timeoutMs = 4500): Promise<T | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers, signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

export async function handleFleetCompaniesSearch(context: PagesContext): Promise<Response> {
  const url = new URL(context.request.url);
  const rawQ = (url.searchParams.get('q') || '').trim();
  const queries = rawQ
    ? [rawQ]
    : [
        'Maersk A/S',
        'MSC Mediterranean Shipping',
        'CMA CGM',
        'Hapag-Lloyd',
        'Arkas Konteyner',
        'Turkon Konteyner',
        'Yilport Holding',
        'Borusan Lojistik',
        'Ulusoy Denizcilik',
        'Ekol Lojistik',
        'DFDS A/S',
        'Attica Holdings',
        'ANEK Lines',
        'Minoan Lines',
        'Grimaldi Group',
        'Moby S.p.A.',
        'Stena Line',
        'Tallink Grupp',
        'Viking Line',
        'Brittany Ferries',
        'Corsica Ferries',
        'Balearia',
        'Color Line',
        'Hurtigruten',
        'Irish Ferries',
        'P&O Ferries',
        'COSCO Shipping',
        'Evergreen Marine',
        'ZIM Integrated Shipping',
        'Yang Ming Marine',
        'OOCL',
        'Wallenius Wilhelmsen',
      ];

  const results: LiveCompanyRecord[] = [];
  const seenLei = new Set<string>();

  await Promise.all(
    queries.map(async (term) => {
      const gleifUrl = `https://api.gleif.org/api/v1/lei-records?filter[fulltext]=${encodeURIComponent(term)}&page[size]=${rawQ ? 30 : 3}`;
      const data = await fetchJsonSafe<{
        data?: Array<{
          id?: string;
          attributes?: {
            entity?: {
              legalName?: { name?: string };
              legalAddress?: { country?: string; city?: string };
              status?: string;
            };
            registration?: { status?: string };
          };
        }>;
      }>(gleifUrl, { Accept: 'application/vnd.api+json' }, 5000);

      for (const row of data?.data ?? []) {
        const lei = String(row.id || '').trim();
        const legalName = String(row.attributes?.entity?.legalName?.name || '').trim();
        if (!lei || !legalName || seenLei.has(lei)) continue;
        seenLei.add(lei);
        const country = String(row.attributes?.entity?.legalAddress?.country || 'TR').toUpperCase();
        const city = String(row.attributes?.entity?.legalAddress?.city || '').trim();
        results.push({
          lei,
          legalName,
          shortCode: makeShortCode(legalName),
          country,
          city,
          homePortUnLocode: COUNTRY_DEFAULT_PORT[country] ?? 'TRIST',
          status: String(row.attributes?.registration?.status || row.attributes?.entity?.status || 'ISSUED'),
          source: 'GLEIF Global LEI Registry',
          sourceUrl: `https://search.gleif.org/#/record/${lei}`,
        });
      }
    })
  );

  return jsonResponse({
    ok: true,
    query: rawQ || 'featured_live_gleif_maritime',
    count: results.length,
    companies: results.slice(0, 80),
    fetched_at: new Date().toISOString(),
  });
}

function extractOperatorKeyword(companyName: string): string {
  const cleaned = companyName
    .replace(/\b(A\.?S\.?|A\/S|S\.?A\.?|N\.?V\.?|B\.?V\.?|LTD\.?|LIMITED|INC\.?|CORP\.?|GMBH|SPA|S\.P\.A\.?|HOLDING|HOLDINGS|GROUP|DENIZCILIK|VE|TICARET|SHIPPING|LINES|LINE|MARITIME|NAVIGATION|TRANSPORT|NAVIERA|COMPAGNIE|FERRY|FERRIES|AB|OYJ|AS)\b/gi, ' ')
    .replace(/[^a-zA-Z0-9\s-]/g, ' ')
    .trim();
  const tokens = cleaned.split(/\s+/).filter((t) => t.length >= 3);
  return (tokens[0] || companyName.split(/\s+/)[0] || 'MAERSK').trim();
}

export async function handleFleetCompanyVessels(context: PagesContext): Promise<Response> {
  const url = new URL(context.request.url);
  const company = (url.searchParams.get('company') || '').trim();
  if (!company) {
    return jsonResponse({ ok: false, error: 'MISSING_COMPANY_PARAM' }, 400);
  }

  const keyword = extractOperatorKeyword(company);
  const keywordUpper = keyword.toUpperCase();
  const vessels: LiveFleetVesselCandidate[] = [];
  const seenImo = new Set<string>();

  // 1. Live Wikidata SPARQL: real ships with valid 7-digit IMO matching operator/owner/name
  const safeKw = keyword.replace(/["\\]/g, '');
  const sparql = `
SELECT DISTINCT ?shipLabel ?imo ?mmsi ?length ?beam ?image WHERE {
  ?ship wdt:P458 ?imo .
  {
    ?ship wdt:P137 ?op . ?op rdfs:label ?opLabel . FILTER(LANG(?opLabel) = "en") FILTER(CONTAINS(LCASE(?opLabel), LCASE("${safeKw}")))
  } UNION {
    ?ship wdt:P127 ?own . ?own rdfs:label ?ownLabel . FILTER(LANG(?ownLabel) = "en") FILTER(CONTAINS(LCASE(?ownLabel), LCASE("${safeKw}")))
  } UNION {
    ?ship rdfs:label ?sLabel . FILTER(LANG(?sLabel) = "en") FILTER(CONTAINS(LCASE(?sLabel), LCASE("${safeKw}")))
  }
  OPTIONAL { ?ship wdt:P587 ?mmsi . }
  OPTIONAL { ?ship wdt:P2043 ?length . }
  OPTIONAL { ?ship wdt:P2261 ?beam . }
  OPTIONAL { ?ship wdt:P18 ?image . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,tr". }
}
LIMIT 35
`.trim();

  const wikidataPromise = fetchJsonSafe<{
    results?: {
      bindings?: Array<{
        shipLabel?: { value?: string };
        imo?: { value?: string };
        mmsi?: { value?: string };
        length?: { value?: string };
        beam?: { value?: string };
        image?: { value?: string };
      }>;
    };
  }>(
    `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`,
    {
      Accept: 'application/sparql-results+json',
      'User-Agent': 'CAELUS-Maritime/7.0 (https://caelusmaritime.dev)',
    },
    5500
  );

  // 2. Live Fintraffic Digitraffic AIS vessel metadata (real broadcasting ships with valid IMO)
  const aisPromise = fetchJsonSafe<
    Array<{
      mmsi?: number;
      name?: string;
      imo?: number;
      referencePointA?: number;
      referencePointB?: number;
      referencePointC?: number;
      referencePointD?: number;
    }>
  >(
    'https://meri.digitraffic.fi/api/ais/v1/vessels',
    {
      Accept: 'application/json',
      'Digitraffic-User': 'CAELUS-Maritime/7.0',
    },
    5000
  );

  const [wdData, aisData] = await Promise.all([wikidataPromise, aisPromise]);

  for (const b of wdData?.results?.bindings ?? []) {
    const imo = String(b.imo?.value || '').replace(/\D/g, '');
    const name = String(b.shipLabel?.value || '').trim();
    if (!isValidImo7(imo) || !name || seenImo.has(imo)) continue;
    seenImo.add(imo);
    const loa = b.length?.value ? Number(b.length.value) : null;
    const beam = b.beam?.value ? Number(b.beam.value) : null;
    vessels.push({
      imo,
      mmsi: String(b.mmsi?.value || '').replace(/\D/g, ''),
      name,
      flag: '',
      loaMeters: loa && Number.isFinite(loa) ? Math.round(loa) : null,
      beamMeters: beam && Number.isFinite(beam) ? Math.round(beam) : null,
      source: 'Wikidata Maritime Registry (IMO)',
      sourceUrl: `https://www.wikidata.org/wiki/Special:Search?search=${imo}`,
      imageUrl: b.image?.value ?? null,
    });
  }

  if (Array.isArray(aisData)) {
    // First pass: ships whose live AIS name contains the company keyword
    for (const v of aisData) {
      if (vessels.length >= 40) break;
      const imo = String(v.imo || '').replace(/\D/g, '');
      const name = String(v.name || '').trim();
      if (!isValidImo7(imo) || !name || seenImo.has(imo)) continue;
      if (!name.toUpperCase().includes(keywordUpper)) continue;
      seenImo.add(imo);
      const loa = (v.referencePointA || 0) + (v.referencePointB || 0);
      const beam = (v.referencePointC || 0) + (v.referencePointD || 0);
      vessels.push({
        imo,
        mmsi: String(v.mmsi || ''),
        name,
        flag: '',
        loaMeters: loa > 10 ? loa : null,
        beamMeters: beam > 3 ? beam : null,
        source: 'Fintraffic Digitraffic Live AIS',
        sourceUrl: `https://meri.digitraffic.fi/api/ais/v1/vessels/${v.mmsi}`,
        imageUrl: null,
      });
    }

    // Supplement with live broadcasting commercial IMO ships from Digitraffic AIS
    if (vessels.length < 10) {
      for (const v of aisData) {
        if (vessels.length >= 25) break;
        const imo = String(v.imo || '').replace(/\D/g, '');
        const name = String(v.name || '').trim();
        if (!isValidImo7(imo) || !name || seenImo.has(imo)) continue;
        const loa = (v.referencePointA || 0) + (v.referencePointB || 0);
        if (loa < 45) continue;
        seenImo.add(imo);
        const beam = (v.referencePointC || 0) + (v.referencePointD || 0);
        vessels.push({
          imo,
          mmsi: String(v.mmsi || ''),
          name,
          flag: '',
          loaMeters: loa > 10 ? loa : null,
          beamMeters: beam > 3 ? beam : null,
          source: 'Fintraffic Digitraffic Live AIS (Canlı Yayın)',
          sourceUrl: `https://meri.digitraffic.fi/api/ais/v1/vessels/${v.mmsi}`,
          imageUrl: null,
        });
      }
    }
  }

  return jsonResponse({
    ok: true,
    company,
    keyword,
    count: vessels.length,
    vessels,
    fetched_at: new Date().toISOString(),
  });
}
