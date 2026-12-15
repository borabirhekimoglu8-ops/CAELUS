/**
 * Source Module 4 — FONASBA National Associations & Member Directory
 * (`https://www.fonasba.com/fonasba-member/fonasba-membership-list/`)
 *
 * Parses the public FONASBA membership directory (52 full national associations in
 * 50 countries including 3 in Türkiye, plus associate/club/candidate members) and emits
 * `'association'` evidence linked directly to FONASBA's official directory page.
 */

import {
  normalizeEntityKey,
  type PortEntityRecord,
} from '../../../../../src/domain/entities/evidenceChain';
import { CAELUS_EDGE_UA } from '../../_live_maritime_edge';

export const FONASBA_DIRECTORY_URL =
  'https://www.fonasba.com/fonasba-member/fonasba-membership-list/';

export interface FonasbaMemberRow {
  country: string;
  name: string;
  website: string | null;
  email: string | null;
  phone: string | null;
}

const ISO2_TO_COUNTRY_PATTERNS: Readonly<Record<string, RegExp>> = {
  TR: /turk|t[üu]rkiye/i,
  GR: /greece|hellenic/i,
  NL: /netherlands/i,
  SG: /singapore/i,
  BR: /brazil/i,
  FI: /finland/i,
  NO: /norway/i,
  DK: /denmark/i,
  EE: /estonia/i,
  FR: /france/i,
  DE: /germany/i,
  GB: /united kingdom|great britain|\buk\b/i,
  ES: /spain/i,
  IT: /italy/i,
  US: /united states|\busa\b/i,
  AE: /united arab emirates|dubai|\buae\b/i,
  EG: /egypt/i,
  SA: /saudi arabia/i,
  BE: /belgium/i,
  PT: /portugal/i,
  SE: /sweden/i,
  PL: /poland/i,
  RO: /romania/i,
  BG: /bulgaria/i,
  HR: /croatia/i,
  CY: /cyprus/i,
  MT: /malta/i,
  JP: /japan/i,
  KR: /korea/i,
  CN: /china/i,
  AU: /australia/i,
  ZA: /south africa/i,
  AR: /argentina/i,
  CL: /chile/i,
  MX: /mexico/i,
  CA: /canada/i,
  IN: /india/i,
};

function sanitizeUrl(raw: string | null): string | null {
  if (!raw) return null;
  let cleaned = raw.trim();
  // FONASBA HTML occasionally has typos like "http://https://www.gbd.org.tr/en/"
  cleaned = cleaned.replace(/^https?:\/\/(https?:\/\/)/i, '$1');
  if (!/^https?:\/\//i.test(cleaned)) cleaned = `https://${cleaned}`;
  return cleaned;
}

export function parseFonasbaMembershipHtml(html: string): FonasbaMemberRow[] {
  if (!html) return [];
  const rows: FonasbaMemberRow[] = [];
  for (const match of html.matchAll(/<article\s+class=['"]squ-member-info['"][^>]*>([\s\S]*?)<\/article>/gi)) {
    const block = match[1];
    const country = block.match(/<h3>([\s\S]*?)<\/h3>/i)?.[1]?.replace(/<[^>]+>/g, '').trim() || '';
    const name = block.match(/<h2>([\s\S]*?)<\/h2>/i)?.[1]?.replace(/<[^>]+>/g, '').trim() || '';
    if (!country || !name) continue;
    const web = sanitizeUrl(block.match(/Web:\s*<a[^>]+href=['"]([^'"]+)['"]/i)?.[1] ?? null);
    const email = block.match(/href=['"]mailto:([^'"]+)['"]/i)?.[1]?.trim() || null;
    const phone = block.match(/Tel:\s*([^<\n]+)/i)?.[1]?.trim() || null;
    rows.push({ country, name, website: web, email, phone });
  }
  return rows;
}

let cachedAllMembers: { at: number; rows: FonasbaMemberRow[] } | null = null;
const CACHE_TTL_MS = 24 * 3_600_000;

export async function fetchFonasbaAssociationEvidence(
  countryIso2: string,
  options: { fetchFn?: typeof fetch; nowIso?: string; unlocode?: string | null } = {}
): Promise<{ ok: boolean; sourceUrl: string; members: FonasbaMemberRow[]; entities: PortEntityRecord[] }> {
  const iso2 = (countryIso2 || '').trim().toUpperCase();
  const nowIso = options.nowIso ?? new Date().toISOString();
  const fetchFn = options.fetchFn ?? fetch;

  let allRows: FonasbaMemberRow[] = [];
  if (!options.fetchFn && cachedAllMembers && Date.now() - cachedAllMembers.at < CACHE_TTL_MS) {
    allRows = cachedAllMembers.rows;
  } else {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 7000);
      try {
        const resp = await fetchFn(FONASBA_DIRECTORY_URL, {
          method: 'GET',
          signal: ctrl.signal,
          headers: { 'User-Agent': CAELUS_EDGE_UA, Accept: 'text/html' },
        });
        if (resp.ok) {
          allRows = parseFonasbaMembershipHtml(await resp.text());
          if (!options.fetchFn && allRows.length > 0) {
            cachedAllMembers = { at: Date.now(), rows: allRows };
          }
        }
      } finally {
        clearTimeout(timer);
      }
    } catch {
      allRows = [];
    }
  }

  const pattern = ISO2_TO_COUNTRY_PATTERNS[iso2];
  const matched = pattern ? allRows.filter((r) => pattern.test(r.country)) : [];

  const entities: PortEntityRecord[] = matched.map((m) => {
    const key = normalizeEntityKey(m.name);
    const isNationalAssociation = /association|chamber|federation|federa[çc][ãa]o|union|verenigde|dernegi|derne[ğg]i/i.test(
      m.name
    );
    const entityId = `fonasba:${iso2}:${key}`;
    return {
      id: entityId,
      kind: isNationalAssociation ? 'authority' : 'agent',
      name: m.name,
      country: iso2,
      unlocode: options.unlocode?.toUpperCase() ?? null,
      website: m.website,
      lei: null,
      registry_ids: { fonasba_country: m.country },
      claimed_by_company_id: null,
      evidence: [
        {
          id: `ev:fonasba:${iso2}:${key}`,
          entity_id: entityId,
          kind: 'association',
          source_url: FONASBA_DIRECTORY_URL,
          observed_utc: nowIso,
          detail: {
            association: 'FONASBA',
            member_type: isNationalAssociation ? 'national_association' : 'company_member',
            country_label: m.country,
            website: m.website,
            email: m.email,
            phone: m.phone,
          },
        },
      ],
    };
  });

  return {
    ok: allRows.length > 0,
    sourceUrl: FONASBA_DIRECTORY_URL,
    members: matched,
    entities,
  };
}
