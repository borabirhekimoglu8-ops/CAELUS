/**
 * Source Module 5 — Keyless Open Company Registers (NACE 52.22 & Equivalents + GLEIF LEI)
 *
 * Queries only official/public keyless registries with shipping-agency activity codes:
 *  - Norway: Brønnøysundregistrene (`data.brreg.no`, NACE 52.22)
 *  - Finland: PRH Open Data YTJ v3 (`avoindata.prh.fi`, TOL 52220)
 *  - Estonia: e-Business Register Äriregister (`ariregister.rik.ee`)
 *  - Denmark: CVR public API (`cvrapi.dk`, handles 403 rate quota gracefully)
 *  - France: Annuaire des entreprises / INSEE SIRENE (`recherche-entreprises.api.gouv.fr`, NAF 52.22Z)
 *  - Global: GLEIF LEI API v1 (`api.gleif.org`), using port local-language search queries
 *    and storing original text alongside English translation.
 */

import {
  buildLocalLanguageSearchTerms,
  normalizeEntityKey,
  type LocalizedTextRecord,
  type PortEntityRecord,
} from '../../../../../src/domain/entities/evidenceChain';
import { CAELUS_EDGE_UA } from '../../_live_maritime_edge';

export interface OpenRegistryResult {
  sourcesQueried: Array<{ id: string; url: string; records: number; ok: boolean; note?: string }>;
  localLanguageTerms: LocalizedTextRecord[];
  entities: PortEntityRecord[];
}

async function fetchJsonSafe(
  url: string,
  fetchFn: typeof fetch,
  headers: Record<string, string> = {},
  timeoutMs = 6000
): Promise<{ ok: boolean; status: number; data: unknown | null }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetchFn(url, {
      method: 'GET',
      signal: ctrl.signal,
      headers: { 'User-Agent': CAELUS_EDGE_UA, Accept: 'application/json', ...headers },
    });
    if (!resp.ok) return { ok: false, status: resp.status, data: null };
    return { ok: true, status: resp.status, data: await resp.json() };
  } catch {
    return { ok: false, status: 0, data: null };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchOpenCompanyRegistries(params: {
  countryIso2: string;
  unlocode: string;
  portName?: string | null;
  lat?: number | null;
  lon?: number | null;
  fetchFn?: typeof fetch;
  nowIso?: string;
}): Promise<OpenRegistryResult> {
  const iso2 = params.countryIso2.trim().toUpperCase();
  const unlocode = params.unlocode.trim().toUpperCase();
  const fetchFn = params.fetchFn ?? fetch;
  const nowIso = params.nowIso ?? new Date().toISOString();
  const localTerms = buildLocalLanguageSearchTerms(iso2, params.portName);
  const sourcesQueried: OpenRegistryResult['sourcesQueried'] = [];
  const entities: PortEntityRecord[] = [];
  const seenKeys = new Set<string>();

  const pushEntity = (
    name: string,
    sourceId: string,
    sourceUrl: string,
    regIdKey: string,
    regIdVal: string,
    extra: {
      website?: string | null;
      lei?: string | null;
      nace?: string | null;
      city?: string | null;
      localized?: LocalizedTextRecord;
    } = {}
  ) => {
    const clean = name.trim();
    const key = normalizeEntityKey(clean);
    if (!key || key.length < 2 || seenKeys.has(`${sourceId}:${key}`)) return;
    seenKeys.add(`${sourceId}:${key}`);
    const entityId = `reg:${iso2}:${key}`;
    entities.push({
      id: entityId,
      kind: 'agent',
      name: clean,
      country: iso2,
      unlocode,
      website: extra.website ?? null,
      lei: extra.lei ?? null,
      registry_ids: { [regIdKey]: regIdVal },
      claimed_by_company_id: null,
      evidence: [
        {
          id: `ev:${sourceId.toLowerCase()}:${iso2}:${key}`,
          entity_id: entityId,
          kind: 'registry',
          source_url: sourceUrl,
          observed_utc: nowIso,
          detail: {
            registry: sourceId,
            registry_id: regIdVal,
            nace_code: extra.nace ?? null,
            city: extra.city ?? null,
            ...(extra.localized ? { localized: extra.localized } : {}),
          },
        },
      ],
    });
  };

  // 1. Norway — Brønnøysundregistrene (NACE 52.22, keyless NLOD)
  if (iso2 === 'NO') {
    const url = 'https://data.brreg.no/enhetsregisteret/api/enheter?naeringskode=52.22&size=30';
    const res = await fetchJsonSafe(url, fetchFn);
    const rows =
      ((res.data as { _embedded?: { enheter?: Array<Record<string, unknown>> } })?._embedded
        ?.enheter ?? []);
    for (const row of rows) {
      const name = String(row.navn ?? '').trim();
      const orgnr = String(row.organisasjonsnummer ?? '').trim();
      if (!name || !orgnr) continue;
      const addr = row.forretningsadresse as { poststed?: string } | undefined;
      pushEntity(
        name,
        'NO_BRREG_NACE_5222',
        `https://data.brreg.no/enhetsregisteret/api/enheter/${orgnr}`,
        'no_orgnr',
        orgnr,
        {
          website: typeof row.hjemmeside === 'string' ? row.hjemmeside : null,
          nace: '52.22',
          city: addr?.poststed ?? null,
          localized: localTerms[0],
        }
      );
    }
    sourcesQueried.push({ id: 'NO_BRREG_NACE_5222', url, records: rows.length, ok: res.ok });
  }

  // 2. Finland — PRH Open Data YTJ v3 (TOL 52220, keyless CC BY 4.0)
  if (iso2 === 'FI') {
    const url = 'https://avoindata.prh.fi/opendata-ytj-api/v3/companies?mainBusinessLine=52220&page=1';
    const res = await fetchJsonSafe(url, fetchFn);
    const rows = ((res.data as { companies?: Array<Record<string, unknown>> })?.companies ?? []);
    for (const row of rows.slice(0, 30)) {
      const names = (row.names as Array<{ name?: string; endDate?: string | null }>) ?? [];
      const activeName = names.find((n) => !n.endDate)?.name ?? names[0]?.name ?? '';
      const bid = (row.businessId as { value?: string })?.value ?? '';
      if (!activeName || !bid) continue;
      pushEntity(
        activeName,
        'FI_PRH_TOL_52220',
        `https://avoindata.prh.fi/opendata-ytj-api/v3/companies?businessId=${encodeURIComponent(bid)}`,
        'fi_business_id',
        bid,
        { nace: '52.22', localized: localTerms[0] }
      );
    }
    sourcesQueried.push({ id: 'FI_PRH_TOL_52220', url, records: rows.length, ok: res.ok });
  }

  // 3. Estonia — Äriregister e-Business Register (keyless public autocomplete)
  if (iso2 === 'EE') {
    const url = 'https://ariregister.rik.ee/est/api/autocomplete?q=shipping';
    const res = await fetchJsonSafe(url, fetchFn);
    const rows = ((res.data as { data?: Array<Record<string, unknown>> })?.data ?? []);
    for (const row of rows.slice(0, 25)) {
      const name = String(row.name ?? '').trim();
      const regCode = String(row.reg_code ?? '').trim();
      if (!name || !regCode) continue;
      pushEntity(
        name,
        'EE_ARIREGISTER',
        `https://ariregister.rik.ee/eng/company/${regCode}`,
        'ee_reg_code',
        regCode,
        {
          city: typeof row.legal_address === 'string' ? row.legal_address : null,
          localized: localTerms[0],
        }
      );
    }
    sourcesQueried.push({ id: 'EE_ARIREGISTER', url, records: rows.length, ok: res.ok });
  }

  // 4. Denmark — CVR public API (handles IP quota 403 gracefully without throwing)
  if (iso2 === 'DK') {
    const queryTerm = params.portName ? `${params.portName} shipping` : 'shipping';
    const url = `https://cvrapi.dk/api?search=${encodeURIComponent(queryTerm)}&country=dk`;
    const res = await fetchJsonSafe(url, fetchFn);
    const rec = res.data as { vat?: number | string; name?: string; city?: string } | null;
    if (res.ok && rec?.name && rec?.vat) {
      pushEntity(
        rec.name,
        'DK_CVR_API',
        `https://datacvr.virk.dk/enhed/virksomhed/${rec.vat}`,
        'dk_cvr',
        String(rec.vat),
        { city: rec.city ?? null, localized: localTerms[0] }
      );
    }
    sourcesQueried.push({
      id: 'DK_CVR_API',
      url,
      records: res.ok && rec?.name ? 1 : 0,
      ok: res.ok,
      ...(res.status === 403 ? { note: 'Public cvrapi.dk IP quota exceeded; skipped cleanly' } : {}),
    });
  }

  // 5. France — INSEE SIRENE NAF 52.22Z near port
  if (iso2 === 'FR' && typeof params.lat === 'number' && typeof params.lon === 'number') {
    const url = `https://recherche-entreprises.api.gouv.fr/near_point?lat=${params.lat}&long=${params.lon}&radius=20&activite_principale=52.22Z&etat_administratif=A&per_page=25`;
    const res = await fetchJsonSafe(url, fetchFn);
    const rows = ((res.data as { results?: Array<Record<string, unknown>> })?.results ?? []);
    for (const row of rows) {
      const name = String(row.nom_complet ?? '').trim();
      const siren = String(row.siren ?? '').trim();
      if (!name || !siren) continue;
      pushEntity(
        name,
        'FR_SIRENE_NAF_5222Z',
        `https://annuaire-entreprises.data.gouv.fr/entreprise/${siren}`,
        'fr_siren',
        siren,
        { nace: '52.22Z', localized: localTerms[0] }
      );
    }
    sourcesQueried.push({ id: 'FR_SIRENE_NAF_5222Z', url, records: rows.length, ok: res.ok });
  }

  // 6. Global — GLEIF LEI API v1 (local-language query first, then English 'shipping' fallback if 0)
  const primaryTerm = localTerms[0];
  const gleifQuery = primaryTerm.originalText.split(/\s+/)[0] || 'shipping';
  const makeGleifUrl = (term: string) =>
    `https://api.gleif.org/api/v1/lei-records?filter%5Bentity.legalAddress.country%5D=${encodeURIComponent(iso2)}&filter%5Bfulltext%5D=${encodeURIComponent(term)}&page%5Bsize%5D=30`;
  let gleifUrl = makeGleifUrl(gleifQuery);
  let gleifRes = await fetchJsonSafe(gleifUrl, fetchFn, { Accept: 'application/vnd.api+json' });
  let gleifRows = ((gleifRes.data as { data?: Array<Record<string, unknown>> })?.data ?? []);
  if (gleifRows.length === 0 && gleifQuery.toLowerCase() !== 'shipping') {
    gleifUrl = makeGleifUrl('shipping');
    gleifRes = await fetchJsonSafe(gleifUrl, fetchFn, { Accept: 'application/vnd.api+json' });
    gleifRows = ((gleifRes.data as { data?: Array<Record<string, unknown>> })?.data ?? []);
  }
  for (const row of gleifRows) {
    const attrs = row.attributes as
      | {
          lei?: string;
          entity?: {
            legalName?: { name?: string };
            legalAddress?: { city?: string };
          };
        }
      | undefined;
    const lei = attrs?.lei || String(row.id ?? '');
    const name = attrs?.entity?.legalName?.name?.trim() || '';
    if (!lei || !name) continue;
    pushEntity(
      name,
      'GLEIF_LEI_API_V1',
      `https://search.gleif.org/#/record/${lei}`,
      'lei',
      lei,
      {
        lei,
        city: attrs?.entity?.legalAddress?.city ?? null,
        localized: primaryTerm,
      }
    );
  }
  sourcesQueried.push({
    id: 'GLEIF_LEI_API_V1',
    url: gleifUrl,
    records: gleifRows.length,
    ok: gleifRes.ok,
  });

  return {
    sourcesQueried,
    localLanguageTerms: localTerms,
    entities,
  };
}

/**
 * Cross-checks top active agents discovered in live port line-ups against keyless national
 * registries (FI PRH, NO Brønnøysund, or GLEIF LEI) to corroborate `'activity'` evidence with
 * independent `'registry'` evidence.
 */
export async function corroborateLineupAgentsInRegistries(params: {
  countryIso2: string;
  unlocode: string;
  agentNames: readonly string[];
  fetchFn?: typeof fetch;
  nowIso?: string;
}): Promise<PortEntityRecord[]> {
  const iso2 = params.countryIso2.trim().toUpperCase();
  const unlocode = params.unlocode.trim().toUpperCase();
  const fetchFn = params.fetchFn ?? fetch;
  const nowIso = params.nowIso ?? new Date().toISOString();
  const uniqueNames = Array.from(new Set(params.agentNames.map((n) => n.trim()).filter(Boolean))).slice(0, 6);
  if (uniqueNames.length === 0) return [];

  const stripBranch = (s: string) => s.split(/[,/]/)[0].trim();

  const results = await Promise.all(
    uniqueNames.map(async (rawName): Promise<PortEntityRecord | null> => {
      const baseName = stripBranch(rawName);
      const searchStem = baseName
        .replace(/\b(oyj|oy|abp|ab|ltda|sa|s\/c|epp|me|ltd|llc|bv|nv|gmbh)\b\.?/gi, '')
        .trim();
      if (searchStem.length < 3) return null;

      if (iso2 === 'FI') {
        const url = `https://avoindata.prh.fi/opendata-ytj-api/v3/companies?name=${encodeURIComponent(searchStem)}`;
        const res = await fetchJsonSafe(url, fetchFn, {}, 4500);
        const comps = ((res.data as { companies?: Array<Record<string, unknown>> })?.companies ?? []);
        const targetKey = normalizeEntityKey(baseName);
        const hit = comps.find((c) => {
          const names = (c.names as Array<{ name?: string }>) ?? [];
          return names.some((n) => {
            const k = normalizeEntityKey(n.name || '');
            return k && targetKey && (k === targetKey || k.includes(targetKey) || targetKey.includes(k));
          });
        });
        const bid = (hit?.businessId as { value?: string })?.value;
        const matchedName = ((hit?.names as Array<{ name?: string }>) ?? [])[0]?.name;
        if (bid && matchedName) {
          const entityId = `reg:${iso2}:${normalizeEntityKey(baseName)}`;
          return {
            id: entityId,
            kind: 'agent',
            name: baseName,
            country: iso2,
            unlocode,
            website: null,
            lei: null,
            registry_ids: { fi_business_id: bid },
            claimed_by_company_id: null,
            evidence: [
              {
                id: `ev:fi-prh-corrob:${bid}`,
                entity_id: entityId,
                kind: 'registry',
                source_url: `https://avoindata.prh.fi/opendata-ytj-api/v3/companies?businessId=${encodeURIComponent(bid)}`,
                observed_utc: nowIso,
                detail: { registry: 'FI_PRH_YTJ_V3', business_id: bid, matched_name: matchedName },
              },
            ],
          };
        }
        return null;
      }

      // Global GLEIF corroboration for non-FI ports (e.g. Santos, Rotterdam, Singapore)
      const shortQuery = searchStem.split(/\s+/).slice(0, 2).join(' ');
      const url = `https://api.gleif.org/api/v1/lei-records?filter%5Bentity.legalAddress.country%5D=${encodeURIComponent(iso2)}&filter%5Bfulltext%5D=${encodeURIComponent(shortQuery)}&page%5Bsize%5D=5`;
      const res = await fetchJsonSafe(url, fetchFn, { Accept: 'application/vnd.api+json' }, 4500);
      const rows = ((res.data as { data?: Array<Record<string, unknown>> })?.data ?? []);
      const targetKey = normalizeEntityKey(baseName);
      const hit = rows.find((r) => {
        const nm = (r.attributes as { entity?: { legalName?: { name?: string } } })?.entity?.legalName?.name || '';
        const k = normalizeEntityKey(nm);
        return Boolean(k && targetKey && (k === targetKey || k.includes(targetKey) || targetKey.includes(k)));
      });
      const lei = (hit?.attributes as { lei?: string })?.lei;
      const legalName = (hit?.attributes as { entity?: { legalName?: { name?: string } } })?.entity?.legalName?.name;
      if (lei && legalName) {
        const entityId = `reg:${iso2}:${normalizeEntityKey(baseName)}`;
        return {
          id: entityId,
          kind: 'agent',
          name: baseName,
          country: iso2,
          unlocode,
          website: null,
          lei,
          registry_ids: { lei },
          claimed_by_company_id: null,
          evidence: [
            {
              id: `ev:gleif-corrob:${lei}`,
              entity_id: entityId,
              kind: 'registry',
              source_url: `https://search.gleif.org/#/record/${lei}`,
              observed_utc: nowIso,
              detail: { registry: 'GLEIF_LEI_API_V1', lei, matched_name: legalName },
            },
          ],
        };
      }
      return null;
    })
  );

  return results.filter((r): r is PortEntityRecord => r !== null);
}
