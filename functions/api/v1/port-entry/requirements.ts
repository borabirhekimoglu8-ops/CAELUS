/**
 * `GET /api/v1/port-entry/requirements?imo=9074729&unlocode=NLRTM[&gt=&type=&flag=&loa=&built=]`
 *
 * Port-entry dossier for one ship (by IMO) at one port (by UN/LOCODE):
 *  - the ship's particulars from public official records (Wikidata P458, Fintraffic Digitraffic AIS
 *    registry), each field tagged with its source; fields the user typed are tagged `manual`;
 *  - the port (UN/LOCODE index), its national maritime authority and regional PSC regime;
 *  - every certificate, document, notification and crew qualification the applicability rules attach
 *    to this ship at this port (see src/domain/portEntry/requirementsEngine.ts), with legal basis and
 *    source. Rules whose input is unknown return `unknown`, never a guess.
 *
 * Full registry records (Equasis, IMO GISIS) need a personal login and forbid automated access, so
 * they are linked for the user to check, not scraped.
 */
import { fetchAssetFromContext, jsonResponse, type PagesContext } from '../../_shared';
import {
  categorizeAisType,
  categorizeShipType,
  evaluatePortEntryRequirements,
  type PortFacts,
  type ShipCategory,
  type VesselFacts,
} from '../../../../src/domain/portEntry/requirementsEngine';
import { COUNTRY_AUTHORITIES } from '../../../../src/domain/regulations/countryAuthorities';
import {
  isRuleSourcesPack,
  RULE_PACK_URL,
  ruleSourceState,
  type RuleSourcesPack,
} from '../../../../src/domain/regulations/ruleSources';
import { withReleaseMirror } from '../_release_mirror';
import { lookupPscByIso2 } from '../../../../src/domain/regulations/pscRegimes';
import {
  queryDigitrafficByMmsi,
  queryWikidataImo,
  verifyImoCheckDigit,
} from '../fleet/imo/[imo]/harvest-and-forge';

type Src = 'wikidata' | 'digitraffic-ais' | 'manual' | 'none';
interface Fact<T> {
  value: T | null;
  source: Src;
}

const CATEGORIES: ShipCategory[] = [
  'passenger', 'oil_tanker', 'chemical_tanker', 'gas_carrier', 'tanker', 'bulk_carrier', 'container',
  'general_cargo', 'ro_ro_cargo', 'offshore', 'other_cargo',
];

function num(v: string | null, min: number, max: number): number | null {
  if (v == null || v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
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

function pscRegime(iso2: string): { name: string; url: string } | null {
  const pscRecord = lookupPscByIso2(iso2);
  if (pscRecord) {
    return { name: pscRecord.regimeLabel, url: pscRecord.sourceUrl };
  }
  const meta = COUNTRY_AUTHORITIES[iso2];
  const label = meta?.pscMou ?? null;
  if (!label) return null;
  const url = label.includes('Paris')
    ? 'https://parismou.org'
    : label.includes('Tokyo')
      ? 'https://www.tokyo-mou.org'
      : label.includes('Black Sea')
        ? 'https://www.bsmou.org'
        : label.includes('Mediterranean')
          ? 'https://www.medmou.org'
          : label.includes('USCG')
            ? 'https://www.dco.uscg.mil/Our-Organization/Assistant-Commandant-for-Prevention-Policy-CG-5P/Inspections-Compliance-CG-5PC-/Commercial-Vessel-Compliance/Foreign-Offshore-Compliance-Division/PSC/'
            : label.includes('Riyadh')
              ? 'https://www.riyadhmou.org'
              : label.includes('Indian')
                ? 'https://www.iomou.org'
                : label.includes('Viña')
                  ? 'https://www.acuerdolatino.int.ar'
                  : 'https://www.imo.org/en/OurWork/MSAS/Pages/PortStateControl.aspx';
  return { name: label, url };
}

function portFacts(unlocode: string, row: Awaited<ReturnType<typeof lookupPort>>): PortFacts {
  return {
    unlocode,
    name: row?.name ?? null,
    countryIso2: unlocode.slice(0, 2),
    lat: typeof row?.lat === 'number' ? row.lat : null,
    lon: typeof row?.lon === 'number' ? row.lon : null,
  };
}

/** The daily source check, or null when it cannot be read: every rule then says "unknown". */
async function loadRuleSources(context: PagesContext): Promise<RuleSourcesPack | null> {
  try {
    const res = await withReleaseMirror(context.env, fetch)(RULE_PACK_URL, {
      signal: AbortSignal.timeout(3_000),
      cf: { cacheTtlByStatus: { '200-299': 3600, '404': 60, '500-599': 0 }, cacheEverything: true },
    } as RequestInit);
    const body: unknown = res.ok ? await res.json() : null;
    return isRuleSourcesPack(body) ? body : null;
  } catch {
    return null;
  }
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const url = new URL(context.request.url);
  const q = url.searchParams;
  // No ship chosen yet: the port facts are still answered, the document list needs a ship.
  const portOnly = !q.has('imo');
  const check = verifyImoCheckDigit(String(q.get('imo') || ''));
  if (!portOnly && !check.valid) return jsonResponse({ ok: false, error: 'INVALID_IMO_CHECK_DIGIT' }, 422);
  const unlocode = String(q.get('unlocode') || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!/^[A-Z]{2}[A-Z0-9]{3}$/.test(unlocode)) return jsonResponse({ ok: false, error: 'INVALID_UNLOCODE' }, 422);
  const iso2 = unlocode.slice(0, 2);
  const authority = COUNTRY_AUTHORITIES[iso2] ?? null;
  const portAnswer = (row: Awaited<ReturnType<typeof lookupPort>>) => ({
    ...portFacts(unlocode, row),
    found: Boolean(row),
    source: 'UN/LOCODE (UNECE) index',
    authority: authority
      ? { name: authority.authorityName, url: authority.portalUrl, country: authority.countryName }
      : null,
    pscRegime: pscRegime(iso2),
  });
  if (portOnly) {
    return jsonResponse({
      ok: true,
      imo: null,
      vessel: null,
      port: portAnswer(await lookupPort(context, unlocode)),
      requirements: [],
      summary: null,
      fetchedAtUtc: new Date().toISOString(),
    });
  }
  const imo = check.imo;

  const [wd, portRow, ruleSources] = await Promise.all([
    queryWikidataImo(imo).catch(() => null),
    lookupPort(context, unlocode),
    loadRuleSources(context),
  ]);
  const mmsi = wd?.mmsi ?? null;
  const dtRaw = mmsi ? await queryDigitrafficByMmsi(mmsi).catch(() => null) : null;
  const dt = dtRaw && (!dtRaw.imo || dtRaw.imo === imo) ? dtRaw : null;

  // Manual values typed by the user win over nothing, never over an official value silently:
  // when both exist the official one is kept and the manual one is reported as overridden.
  const pick = <T,>(official: T | null, officialSrc: Src, manual: T | null): Fact<T> =>
    official != null ? { value: official, source: officialSrc } : manual != null ? { value: manual, source: 'manual' } : { value: null, source: 'none' };

  const manualType = String(q.get('type') || '').trim();
  const manualCat = (CATEGORIES as string[]).includes(manualType) ? (manualType as ShipCategory) : null;
  const wdCat = categorizeShipType(wd?.classLabel);
  const aisCat = categorizeAisType(dt?.shipType ?? null);
  const officialCat: ShipCategory | null = wdCat !== 'unknown' ? wdCat : aisCat !== 'unknown' ? aisCat : null;
  const officialCatSrc: Src = wdCat !== 'unknown' ? 'wikidata' : 'digitraffic-ais';
  // A manual subtype may refine an AIS-only "tanker".
  const category: Fact<ShipCategory> =
    officialCat === 'tanker' && manualCat && ['oil_tanker', 'chemical_tanker', 'gas_carrier'].includes(manualCat)
      ? { value: manualCat, source: 'manual' }
      : pick(officialCat, officialCatSrc, manualCat);

  const aisLen = dt && dt.referencePointA != null && dt.referencePointB != null ? dt.referencePointA + dt.referencePointB : null;
  const length = pick(
    wd?.loaMm ? wd.loaMm / 1000 : aisLen && aisLen > 5 ? aisLen : null,
    wd?.loaMm ? 'wikidata' : 'digitraffic-ais',
    num(q.get('loa'), 5, 500)
  );
  const grossTonnage = pick(wd?.grossTonnage ?? null, 'wikidata', num(q.get('gt'), 1, 600_000));
  const manualFlag = String(q.get('flag') || '').trim().toUpperCase();
  const flag = pick(wd?.flagIso2 ?? null, 'wikidata', /^[A-Z]{2}$/.test(manualFlag) ? manualFlag : null);
  const buildYear = pick(wd?.buildYear ?? null, 'wikidata', num(q.get('built'), 1850, 2035));
  const name = pick(wd?.vesselName ?? dt?.name ?? null, wd?.vesselName ? 'wikidata' : 'digitraffic-ais', null);

  const vessel: VesselFacts = {
    imo: String(imo),
    name: name.value,
    flagIso2: flag.value,
    grossTonnage: grossTonnage.value,
    lengthMeters: length.value,
    buildYear: buildYear.value,
    category: category.value ?? 'unknown',
  };
  const port = portFacts(unlocode, portRow);
  const now = new Date();
  const result = evaluatePortEntryRequirements({ vessel, port, today: now.toISOString().slice(0, 10) });

  const sources: Array<{ id: string; url: string }> = [];
  if (wd) sources.push({ id: 'wikidata', url: wd.entityUrl });
  if (dt && mmsi) sources.push({ id: 'digitraffic-ais', url: `https://meri.digitraffic.fi/api/ais/v1/vessels/${mmsi}` });

  return jsonResponse({
    ok: true,
    imo,
    vessel: {
      name,
      mmsi: { value: mmsi, source: mmsi ? 'wikidata' : 'none' },
      flagIso2: flag,
      grossTonnage,
      lengthMeters: length,
      buildYear,
      category,
      registryShipType: wd?.classLabel ?? null,
      aisShipType: dt?.shipType ?? null,
      sources,
    },
    port: portAnswer(portRow),
    internationalVoyage: result.internationalVoyage,
    eca: result.eca,
    notes: result.notes,
    requirements: result.items.map((item) => ({
      ...item,
      sourceCheck: ruleSourceState(item.sourceUrl, ruleSources, now.getTime()),
    })),
    summary: {
      required: result.items.filter((i) => i.status === 'required').length,
      conditional: result.items.filter((i) => i.status === 'conditional').length,
      upcoming: result.items.filter((i) => i.status === 'upcoming').length,
      unknown: result.items.filter((i) => i.status === 'unknown').length,
    },
    verifyAt: [
      { id: 'equasis', label: 'Equasis (ship record, PSC history, class, P&I)', url: 'https://www.equasis.org/EquasisWeb/public/HomePage', loginRequired: true },
      { id: 'gisis', label: 'IMO GISIS Ship and Company Particulars', url: 'https://gisis.imo.org/Public/SHIPS/Default.aspx', loginRequired: true },
      { id: 'thetis', label: 'EMSA THETIS public inspection search (Paris MoU / EU)', url: 'https://portal.emsa.europa.eu/web/thetis/inspections', loginRequired: false },
      { id: 'tokyo-apcis', label: 'Tokyo MoU APCIS inspection search', url: 'https://apcis.tmou.org/public/', loginRequired: false },
      { id: 'uscg-psix', label: 'USCG PSIX vessel search', url: 'https://cgmix.uscg.mil/PSIX/PSIXSearch.aspx', loginRequired: false },
    ],
    fetchedAtUtc: now.toISOString(),
  });
}
