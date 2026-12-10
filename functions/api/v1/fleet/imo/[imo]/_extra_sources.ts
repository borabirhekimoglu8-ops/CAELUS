/**
 * More official, keyless sources for one IMO number (used by the identity endpoint next to Wikidata):
 *
 *  - US Coast Guard PSIX (Port State Information Exchange, cgmix.uscg.mil): every vessel the USCG has
 *    recorded, foreign ships included, keyed by their IMO number as the vessel identification number.
 *    Gives name, call sign, flag, service type, build year, length/breadth and tonnage.
 *  - Fintraffic Digitraffic AIS vessel registry (meri.digitraffic.fi): every ship seen on AIS in the
 *    Baltic, searched by IMO directly (not only through a Wikidata MMSI).
 *
 * Only exact IMO matches are returned; nothing is estimated.
 */

const PSIX_ENDPOINT = 'https://cgmix.uscg.mil/XML/PSIXData.asmx';
const PSIX_NS = 'https://cgmix.uscg.mil';
const FEET_TO_MM = 304.8;

export interface PsixVessel {
  vesselId: string;
  name: string | null;
  callSign: string | null;
  flagName: string | null;
  serviceType: string | null;
  buildYear: number | null;
  lengthMm: number | null;
  breadthMm: number | null;
  grossTonnage: number | null;
}

export interface DigitrafficImoVessel {
  mmsi: number;
  name: string | null;
  callSign: string | null;
  imo: number;
  draught: number | null;
  shipType: number | null;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function xmlEscape(s: string): string {
  return s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c] as string);
}

/** Splits the PSIX XML string result into records (one object per repeated row element). */
export function parsePsixRows(xml: string, fields: string[]): Array<Record<string, string>> {
  const inner = decodeEntities(xml);
  const rows: Array<Record<string, string>> = [];
  // Rows are the elements that contain the first field; split on its opening tags.
  const first = fields[0];
  const parts = inner.split(new RegExp(`(?=<${first}>)`));
  for (const part of parts) {
    if (!part.includes(`<${first}>`)) continue;
    const row: Record<string, string> = {};
    for (const f of fields) {
      const m = part.match(new RegExp(`<${f}>([\\s\\S]*?)</${f}>`));
      if (m) row[f] = m[1].trim();
    }
    rows.push(row);
  }
  return rows;
}

async function psixCall(
  op: string,
  params: Record<string, string>,
  fetchImpl: typeof fetch,
  timeoutMs: number
): Promise<string | null> {
  const body =
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<soap:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">' +
    `<soap:Body><${op} xmlns="${PSIX_NS}">` +
    Object.entries(params)
      .map(([k, v]) => `<${k}>${xmlEscape(v)}</${k}>`)
      .join('') +
    `</${op}></soap:Body></soap:Envelope>`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(PSIX_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: `"${PSIX_NS}/${op}"` },
      body,
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const text = await res.text();
    const m = text.match(new RegExp(`<${op}Result>([\\s\\S]*?)</${op}Result>`));
    return m ? m[1] : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const num = (v: string | undefined): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** USCG PSIX record whose identification number IS this IMO, with dimensions and gross tonnage. */
export async function queryPsixByImo(imo: string, fetchImpl: typeof fetch = fetch): Promise<PsixVessel | null> {
  const summaryXml = await psixCall(
    'getVesselSummaryXMLString',
    { VesselID: '', VesselName: '', CallSign: '', VIN: imo, HIN: '', Flag: '', Service: '', BuildYear: '' },
    fetchImpl,
    4500
  );
  if (!summaryXml) return null;
  const rows = parsePsixRows(summaryXml, [
    'VesselID',
    'VesselName',
    'Identification',
    'VesselCallSign',
    'ServiceType',
    'CountryLookupName',
    'ConstructionCompletedYear',
  ]);
  const row = rows.find((r) => (r.Identification || '').replace(/\D/g, '') === imo);
  if (!row?.VesselID) return null;

  const [dimXml, tonXml] = await Promise.all([
    psixCall('getVesselDimensionsXMLString', { VesselID: row.VesselID }, fetchImpl, 4000),
    psixCall('getVesselTonnageXMLString', { VesselID: row.VesselID }, fetchImpl, 4000),
  ]);
  let lengthMm: number | null = null;
  let breadthMm: number | null = null;
  if (dimXml) {
    for (const d of parsePsixRows(dimXml, ['VesselID', 'DimensionTypeLookupName', 'LengthInFeet', 'BreadthInFeet'])) {
      const l = num(d.LengthInFeet);
      const b = num(d.BreadthInFeet);
      // Several dimension sets may exist (registered, overall); the longest is the overall length.
      if (l && l > 0 && (lengthMm == null || l * FEET_TO_MM > lengthMm)) {
        lengthMm = Math.round(l * FEET_TO_MM);
        if (b && b > 0) breadthMm = Math.round(b * FEET_TO_MM);
      }
    }
  }
  let grossTonnage: number | null = null;
  if (tonXml) {
    for (const t of parsePsixRows(tonXml, ['VesselID', 'MeasureOfWeight', 'TonnageTypeLookupName'])) {
      if (/gross/i.test(t.TonnageTypeLookupName || '') && !/net/i.test(t.TonnageTypeLookupName || '')) {
        grossTonnage = num(t.MeasureOfWeight);
        if (grossTonnage) break;
      }
    }
  }
  return {
    vesselId: row.VesselID,
    name: row.VesselName || null,
    callSign: row.VesselCallSign || null,
    flagName: row.CountryLookupName || null,
    serviceType: row.ServiceType || null,
    buildYear: num(row.ConstructionCompletedYear),
    lengthMm,
    breadthMm,
    grossTonnage,
  };
}

/** Digitraffic AIS registry entry with exactly this IMO (the full list is edge-cached for 6 h). */
export async function queryDigitrafficByImo(
  imo: string,
  fetchImpl: typeof fetch = fetch
): Promise<DigitrafficImoVessel | null> {
  const url = 'https://meri.digitraffic.fi/api/ais/v1/vessels';
  const cache = (globalThis as { caches?: { default?: Cache } }).caches?.default;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    let res: Response | undefined = cache ? await cache.match(url).catch(() => undefined) : undefined;
    if (!res) {
      res = await fetchImpl(url, {
        headers: { 'Digitraffic-User': 'CAELUS-Maritime/6.5', Accept: 'application/json' },
        signal: ctrl.signal,
      });
      if (!res.ok) return null;
      if (cache) {
        const copy = new Response(res.clone().body, {
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=21600' },
        });
        await cache.put(url, copy).catch(() => undefined);
      }
    }
    const list = (await res.json()) as Array<Record<string, unknown>>;
    if (!Array.isArray(list)) return null;
    const want = Number(imo);
    const hit = list.find((v) => Number(v.imo) === want);
    if (!hit) return null;
    return {
      mmsi: Number(hit.mmsi),
      name: typeof hit.name === 'string' && hit.name.trim() ? hit.name.trim() : null,
      callSign: typeof hit.callSign === 'string' && hit.callSign.trim() ? hit.callSign.trim() : null,
      imo: want,
      draught: typeof hit.draught === 'number' && hit.draught > 0 ? hit.draught : null,
      shipType: typeof hit.shipType === 'number' ? hit.shipType : null,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
