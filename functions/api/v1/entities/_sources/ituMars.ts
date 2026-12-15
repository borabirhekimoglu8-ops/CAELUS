/**
 * Source Module 2 — ITU MARS Coast Stations (`https://mmsapp.itu.int/mmsapp/CoastStation/list`)
 *
 * Queries ITU Maritime Mobile Access and Retrieval System (MARS) politely with caching
 * for licensed coast stations, port radio, DSC watch, and VTS stations per country,
 * producing `'radio_licence'` evidence for maritime authorities.
 */

import {
  normalizeEntityKey,
  type PortEntityRecord,
} from '../../../../../src/domain/entities/evidenceChain';
import { CAELUS_EDGE_UA } from '../../_live_maritime_edge';

export const ITU_MARS_COAST_STATION_URL = 'https://mmsapp.itu.int/mmsapp/CoastStation/list';

/** Official ITU MARS `Search.GeographicalArea.SelectedId` values for key maritime states. */
export const ITU_GEO_ID_BY_ISO2: Readonly<Record<string, { id: string; ituCode: string }>> = {
  TR: { id: '228', ituCode: 'TUR' },
  GR: { id: '91', ituCode: 'GRC' },
  NL: { id: '102', ituCode: 'HOL' },
  SG: { id: '207', ituCode: 'SNG' },
  BR: { id: '24', ituCode: 'B' },
  FI: { id: '74', ituCode: 'FIN' },
  NO: { id: '164', ituCode: 'NOR' },
  DK: { id: '62', ituCode: 'DNK' },
  FR: { id: '76', ituCode: 'F' },
  DE: { id: '59', ituCode: 'D' },
  GB: { id: '82', ituCode: 'G' },
  ES: { id: '67', ituCode: 'E' },
  IT: { id: '108', ituCode: 'I' },
  US: { id: '236', ituCode: 'USA' },
  EE: { id: '71', ituCode: 'EST' },
  SE: { id: '198', ituCode: 'S' },
  EG: { id: '69', ituCode: 'EGY' },
  AE: { id: '234', ituCode: 'UAE' },
  CN: { id: '43', ituCode: 'CHN' },
  JP: { id: '112', ituCode: 'J' },
  KR: { id: '122', ituCode: 'KOR' },
  AU: { id: '16', ituCode: 'AUS' },
  SA: { id: '13', ituCode: 'ARS' },
  PA: { id: '176', ituCode: 'PNR' },
};

export interface ItuCoastStationRow {
  stationName: string;
  ituCode: string;
  mmsi: string | null;
  serviceTypes: string;
  lastUpdated: string | null;
}

export function parseItuMarsCoastStationsHtml(html: string): ItuCoastStationRow[] {
  if (!html || /Azure WAF/i.test(html)) return [];
  const rows: ItuCoastStationRow[] = [];
  for (const tr of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const tds = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((x) =>
      x[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
    );
    if (tds.length < 4 || !tds[0]) continue;
    const stationName = tds[0];
    const ituCode = tds[1] || '';
    const mmsiRaw = tds[2] || '';
    const serviceTypes = tds[3] || '';
    const lastUpdated = tds[4] || null;
    if (!/^[A-Z0-9]{1,4}$/.test(ituCode)) continue;
    rows.push({
      stationName,
      ituCode,
      mmsi: /^\d{9}$/.test(mmsiRaw) ? mmsiRaw : null,
      serviceTypes,
      lastUpdated,
    });
  }
  return rows;
}

const isolateCache = new Map<string, { at: number; rows: ItuCoastStationRow[] }>();
const CACHE_TTL_MS = 24 * 3_600_000;

export async function fetchItuMarsCoastStations(
  countryIso2: string,
  options: { fetchFn?: typeof fetch; nowIso?: string; unlocode?: string | null; portName?: string | null } = {}
): Promise<{ ok: boolean; sourceUrl: string; stations: ItuCoastStationRow[]; entities: PortEntityRecord[] }> {
  const iso2 = (countryIso2 || '').trim().toUpperCase();
  const geo = ITU_GEO_ID_BY_ISO2[iso2];
  const nowIso = options.nowIso ?? new Date().toISOString();
  const fetchFn = options.fetchFn ?? fetch;

  if (!geo) {
    return { ok: false, sourceUrl: ITU_MARS_COAST_STATION_URL, stations: [], entities: [] };
  }

  let stations: ItuCoastStationRow[] = [];
  const cached = !options.fetchFn ? isolateCache.get(iso2) : undefined;
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    stations = cached.rows;
  } else {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 7000);
      try {
        const getRes = await fetchFn(ITU_MARS_COAST_STATION_URL, {
          method: 'GET',
          signal: ctrl.signal,
          headers: { 'User-Agent': CAELUS_EDGE_UA },
        });
        if (!getRes.ok) {
          return { ok: false, sourceUrl: ITU_MARS_COAST_STATION_URL, stations: [], entities: [] };
        }
        const rawSetCookie = getRes.headers.get('set-cookie') || '';
        const cookieHeader = rawSetCookie
          .split(/,(?=[^;]+=[^;]+)/)
          .map((c) => c.split(';')[0].trim())
          .filter(Boolean)
          .join('; ');
        const html1 = await getRes.text();
        const breadcrumb = html1.match(/name="Breadcrumb"[^>]*value="([^"]*)"/i)?.[1] || '';

        const form = new URLSearchParams({
          Breadcrumb: breadcrumb,
          ScrollTopValue: '',
          'Search.Name': '',
          'Search.CallSign': '',
          'Search.MaritimeMobileServiceIdentity': '',
          'Search.GeographicalArea.SelectedId': geo.id,
          'Search.ServiceType.SelectedId': '',
          'Search.LowFrequency': 'false',
          'Search.MediumFrequency': 'false',
          'Search.HighFrequency': 'false',
          'Search.VeryHighFrequency': 'false',
          'Search.UltraHighFrequency': 'false',
          'Search.SuperHighFrequency': 'false',
          viewCommand: 'Search',
        });

        const postRes = await fetchFn(ITU_MARS_COAST_STATION_URL, {
          method: 'POST',
          signal: ctrl.signal,
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            ...(cookieHeader ? { Cookie: cookieHeader } : {}),
            'User-Agent': CAELUS_EDGE_UA,
          },
          body: form.toString(),
        });
        if (postRes.ok) {
          const html2 = await postRes.text();
          stations = parseItuMarsCoastStationsHtml(html2);
          if (!options.fetchFn && stations.length > 0) {
            isolateCache.set(iso2, { at: Date.now(), rows: stations });
          }
        }
      } finally {
        clearTimeout(timer);
      }
    } catch {
      stations = [];
    }
  }

  // Prioritize stations whose name matches the selected port if a portName is supplied
  const portKey = normalizeEntityKey(options.portName || '');
  const sorted = [...stations].sort((a, b) => {
    const aHit = portKey && normalizeEntityKey(a.stationName).includes(portKey) ? 0 : 1;
    const bHit = portKey && normalizeEntityKey(b.stationName).includes(portKey) ? 0 : 1;
    return aHit - bHit || a.stationName.localeCompare(b.stationName);
  });

  const entities: PortEntityRecord[] = sorted.slice(0, 15).map((st) => {
    const key = normalizeEntityKey(st.stationName) || st.mmsi || 'station';
    const entityId = `itu-mars:${iso2}:${key}`;
    return {
      id: entityId,
      kind: 'authority',
      name: st.stationName,
      country: iso2,
      unlocode: options.unlocode?.toUpperCase() ?? null,
      website: null,
      lei: null,
      registry_ids: {
        ...(st.mmsi ? { coast_station_mmsi: st.mmsi } : {}),
        itu_geo: st.ituCode,
      },
      claimed_by_company_id: null,
      evidence: [
        {
          id: `ev:itu-mars:${iso2}:${key}`,
          entity_id: entityId,
          kind: 'radio_licence',
          source_url: ITU_MARS_COAST_STATION_URL,
          observed_utc: nowIso,
          detail: {
            source: 'ITU MARS Coast Station List',
            itu_country_code: st.ituCode,
            coast_station_mmsi: st.mmsi,
            service_types: st.serviceTypes,
            itu_last_updated: st.lastUpdated,
          },
        },
      ],
    };
  });

  return {
    ok: stations.length > 0,
    sourceUrl: ITU_MARS_COAST_STATION_URL,
    stations,
    entities,
  };
}
