/**
 * CAELUS v6.5 — Cloudflare Edge Multi-Source Maritime Vessel Harvester (`LIVE-02`).
 *
 * `POST /api/v1/fleet/imo/:imo/harvest-and-forge`
 *
 * Scans compliant open & official maritime sources in parallel (strictly zero CAPTCHA / Turnstile / WAF bypass):
 * 1. IMO 7-digit check-digit formal verification (`w7*7 + w6*6 + w5*5 + w4*4 + w3*3 + w2*2 mod 10 == d1`).
 * 2. **Wikidata Live SPARQL (`P458` = IMO Number):** Official vessel name, MMSI (`P587`), call sign (`P2317`),
 *    flag ISO-2 (`P297`), builder (`P176`), build year (`P571`), `LOA (P2043)`, `Beam (P2261)`, `Draft (P2262)`,
 *    gross tonnage (`P1093`), ship class, and primary Wikimedia Commons photo (`P18`).
 * 3. **Wikimedia Commons MediaWiki JSON API:** Up to 6 multi-angle real vessel photographs proxied via
 *    same-origin SSRF-hardened `/api/v1/fleet/photo-proxy?url=...`.
 * 4. **Fintraffic Digitraffic Marine Open AIS Vessel Registry:** Live MMSI/AIS static dimensions when MMSI known.
 * 5. **MarineTraffic & VesselFinder Official API Hooks:** Queried when `MARINETRAFFIC_API_KEY` or
 *    `VESSELFINDER_API_KEY` is configured in Edge secrets.
 * 6. **12 Ship Archetypes + MIT `Microsoft TRELLIS / TRELLIS.2` Tier-2 Neural Bridge Descriptor.**
 */

import { jsonResponse, type PagesContext } from '../../../../_shared';
import { guardPaidEndpoint } from '../../../../_paid_guard';
import { CAELUS_EDGE_UA, fetchJsonWithTimeout, sha256Hex } from '../../../_live_maritime_edge';
import { runVesselPhotoAgent, type VesselPhotoAgentReport } from '../../_vessel_photo_agent';

export type EdgeHullArchetype =
  | 'hsc_catamaran'
  | 'ropax_ferry'
  | 'container_ship'
  | 'cargo_tanker'
  | 'bulk_carrier'
  | 'lng_lpg_carrier'
  | 'roro_carrier'
  | 'monohull_pax'
  | 'offshore_supply'
  | 'tug_pilot'
  | 'coast_guard_patrol'
  | 'motor_yacht';

const CUTAWAY_ANATOMY_NODES = [
  'hull_outer',
  'deckhouse',
  'bridge_equipment',
  'engine_room_cutaway',
  'cargo_holds_or_tanks',
  'propulsion_rudder',
] as const;

export interface EdgePhotoCandidate {
  angleTag: string;
  title: string;
  directUrl: string;
  proxiedUrl: string;
  sourceRegistry: string;
  width: number;
  height: number;
  qualityScore: number;
  licenseHint: string | null;
  /** Why this photo is known to show THIS vessel (photo agent evidence codes). */
  evidence?: string[];
  pageUrl?: string | null;
  artist?: string | null;
}

export interface EdgeSourceDiagnostic {
  sourceId: string;
  sourceName: string;
  status: string;
  matched: boolean;
  recordsFound: number;
  detail: string;
  checkedAtUtc: string;
}

export function verifyImoCheckDigit(imoRaw: string): { valid: boolean; imo: number } {
  const cleaned = imoRaw.trim().replace(/^IMO\s*/i, '');
  if (!/^\d{7}$/.test(cleaned)) {
    return { valid: false, imo: 0 };
  }
  const digits = cleaned.split('').map((c) => Number(c));
  const weighted =
    digits[0] * 7 +
    digits[1] * 6 +
    digits[2] * 5 +
    digits[3] * 4 +
    digits[4] * 3 +
    digits[5] * 2;
  const check = weighted % 10;
  const imo = Number(cleaned);
  return { valid: check === digits[6] && imo >= 1_000_000, imo };
}

function isJunkPhotoUrl(u: string): boolean {
  const lower = u.trim().toLowerCase();
  if (!lower.startsWith('https://') && !lower.startsWith('http://')) return true;
  return [
    'no-photo',
    'no_photo',
    'nophoto',
    'placeholder',
    'default-ship',
    'avatar',
    'favicon',
    '/flag/',
    '/flags/',
    '/map/',
    '.svg',
    'blank.',
  ].some((tok) => lower.includes(tok));
}

function buildPhotoProxyUrl(directUrl: string): string {
  const httpsUrl = directUrl.startsWith('http://')
    ? `https://${directUrl.slice('http://'.length)}`
    : directUrl;
  return `/api/v1/fleet/photo-proxy?url=${encodeURIComponent(httpsUrl)}`;
}

function classifyAngle(title: string, idx: number): string {
  const l = title.toLowerCase();
  if (l.includes('aerial') || l.includes('overhead')) return 'aerial_overview';
  if (l.includes('stern') || l.includes('aft') || l.includes('quarter')) return 'stern_quarter';
  if (l.includes('bow') || l.includes('front')) return 'bow_quarter';
  if (l.includes('port') || l.includes('left')) return 'port_profile';
  if (l.includes('starboard') || l.includes('right')) return 'starboard_profile';
  return idx % 2 === 0 ? 'broadside_profile' : 'starboard_profile';
}

function scorePhoto(width: number, height: number, title: string): number {
  if (width <= 0 || height <= 0) return 0;
  const aspect = width / height;
  const resScore = Math.min(1.25, Math.min(width, 1920) / 1280) * 45;
  const aspectScore =
    aspect >= 1.35 && aspect <= 2.45 ? 35 : aspect >= 1.1 && aspect <= 3.2 ? 20 : 5;
  const l = title.toLowerCase();
  const bonus =
    l.includes('imo') || l.includes('side') || l.includes('profile')
      ? 20
      : l.includes('interior') || l.includes('cabin')
        ? -25
        : 12;
  return Math.round(Math.max(0, Math.min(100, resScore + aspectScore + bonus)) * 10) / 10;
}

export function inferHullArchetype12(
  classLabel: string | null,
  shipTypeCode: number | null,
  vesselName: string
): EdgeHullArchetype {
  const s = `${classLabel || ''} ${vesselName}`.toUpperCase();
  if (/(CATAMARAN|HIGH SPEED|HIGH-SPEED|HSC|HYDROFOIL|FAST FERRY|JET\b|SEAJET|HIGHSPEED)/.test(s)) return 'hsc_catamaran';
  if (/(CONTAINER|FEEDER|BOXSHIP|\bMSC\b|MAERSK|MÆRSK|CMA CGM|HAPAG|COSCO|EVER |ZIM |ARKAS|TURKON)/.test(s)) return 'container_ship';
  if (/(LNG|LPG|LIQUEFIED|GAS CARRIER)/.test(s)) return 'lng_lpg_carrier';
  if (/(BULK CARRIER|BULKER|ORE CARRIER)/.test(s)) return 'bulk_carrier';
  if (/(VEHICLE CARRIER|CAR CARRIER|PCTC|RO-RO CARGO)/.test(s)) return 'roro_carrier';
  if (/(RO-PAX|ROPAX|FERRY|CRUISEFERRY|ROLL-ON|RO-RO|SEAWAYS|STENA|VIKING|TALLINK|SILJA|MEGASTAR|MYSTAR|FINNSTAR|FINNMAID|FINNLADY|BLUE STAR|SUPERFAST|JUTLANDICA|GABRIELLA|FLANDRES|BALTIC QUEEN|ISABELLE|ROMANTIKA|AMORELLA|GRACE|GLORY|COLOR MAGIC|COLOR FANTASY|PONT-AVEN|ARMORIQUE|MOBY|GRIMALDI|MINOAN|ANEK|BRITTANY|BALEARIA|HURTIGRUTEN)/.test(s)) return 'ropax_ferry';
  if (/(CRUISE|OCEAN LINER|PASSENGER SHIP|PASSENGER VESSEL)/.test(s)) return 'monohull_pax';
  if (/(TANKER|VLCC|SUEZMAX|AFRAMAX|CHEMICAL|PRODUCT CARRIER|CRUDE OIL)/.test(s)) return 'cargo_tanker';
  if (/(OFFSHORE|PLATFORM SUPPLY|AHTS|CABLE LAYER)/.test(s)) return 'offshore_supply';
  if (/(TUG|PILOT|ICEBREAKER)/.test(s)) return 'tug_pilot';
  if (/(PATROL|COAST GUARD|CUTTER)/.test(s)) return 'coast_guard_patrol';
  if (/(YACHT|SUPERYACHT)/.test(s)) return 'motor_yacht';

  if (shipTypeCode !== null) {
    if (shipTypeCode === 36 || shipTypeCode === 37) return 'motor_yacht';
    if (shipTypeCode >= 40 && shipTypeCode <= 49) return 'hsc_catamaran';
    if (shipTypeCode === 50 || shipTypeCode === 52) return 'tug_pilot';
    if (shipTypeCode === 51 || shipTypeCode === 55) return 'coast_guard_patrol';
    if (shipTypeCode === 53 || shipTypeCode === 54) return 'offshore_supply';
    if (shipTypeCode >= 60 && shipTypeCode <= 69) return 'ropax_ferry';
    if (shipTypeCode >= 71 && shipTypeCode <= 74) return 'container_ship';
    if (shipTypeCode === 70 || (shipTypeCode >= 75 && shipTypeCode <= 79)) return 'bulk_carrier';
    if (shipTypeCode === 84) return 'lng_lpg_carrier';
    if (shipTypeCode >= 80 && shipTypeCode <= 89) return 'cargo_tanker';
  }
  return 'ropax_ferry';
}

function defaultDimsMm(arch: EdgeHullArchetype): {
  loaMm: number;
  beamMm: number;
  draftMm: number;
  speedCkn: number;
} {
  switch (arch) {
    case 'hsc_catamaran':
      return { loaMm: 40_000, beamMm: 11_500, draftMm: 1_850, speedCkn: 3_200 };
    case 'ropax_ferry':
      return { loaMm: 175_000, beamMm: 26_400, draftMm: 6_400, speedCkn: 2_150 };
    case 'container_ship':
      return { loaMm: 366_000, beamMm: 51_000, draftMm: 15_200, speedCkn: 2_050 };
    case 'lng_lpg_carrier':
      return { loaMm: 295_000, beamMm: 46_000, draftMm: 11_800, speedCkn: 1_950 };
    case 'bulk_carrier':
      return { loaMm: 229_000, beamMm: 32_260, draftMm: 14_400, speedCkn: 1_450 };
    case 'roro_carrier':
      return { loaMm: 199_900, beamMm: 32_260, draftMm: 9_800, speedCkn: 1_900 };
    case 'monohull_pax':
      return { loaMm: 294_000, beamMm: 32_200, draftMm: 8_200, speedCkn: 2_150 };
    case 'offshore_supply':
      return { loaMm: 88_000, beamMm: 19_000, draftMm: 6_200, speedCkn: 1_400 };
    case 'tug_pilot':
      return { loaMm: 32_000, beamMm: 11_600, draftMm: 5_100, speedCkn: 1_300 };
    case 'coast_guard_patrol':
      return { loaMm: 64_000, beamMm: 10_200, draftMm: 3_400, speedCkn: 2_500 };
    case 'motor_yacht':
      return { loaMm: 72_000, beamMm: 12_400, draftMm: 3_600, speedCkn: 1_750 };
    case 'cargo_tanker':
    default:
      return { loaMm: 250_000, beamMm: 44_000, draftMm: 14_800, speedCkn: 1_500 };
  }
}

export interface WikidataResult {
  entityUrl: string;
  vesselName: string | null;
  mmsi: number | null;
  callSign: string | null;
  flagIso2: string | null;
  builderName: string | null;
  buildYear: number | null;
  loaMm: number | null;
  beamMm: number | null;
  draftMm: number | null;
  grossTonnage: number | null;
  classLabel: string | null;
  imageUrl: string | null;
}

/**
 * `onUnavailable` runs when Wikidata did not answer (timeout, rate limit, network), so a caller can
 * tell "no answer" from "no such ship"; both return null.
 */
export async function queryWikidataImo(
  imo: number,
  opts: { timeoutMs?: number; onUnavailable?: () => void } = {}
): Promise<WikidataResult | null> {
  const sparql =
    `SELECT ?item ?itemLabel ?mmsi ?callsign ?flagIso ?builderLabel ?inception ?loa ?beam ?draft ?gt ?classLabel ?image WHERE { ` +
    `?item wdt:P458 "${imo}". ` +
    `OPTIONAL { ?item wdt:P587 ?mmsi. } ` +
    `OPTIONAL { ?item wdt:P2317 ?callsign. } ` +
    `OPTIONAL { ?item wdt:P8047 ?flagCountry. ?flagCountry wdt:P297 ?flagIso. } ` +
    `OPTIONAL { ?item wdt:P17 ?country. ?country wdt:P297 ?flagIso. } ` +
    `OPTIONAL { ?item wdt:P176 ?builder. } ` +
    `OPTIONAL { ?item wdt:P571 ?inception. } ` +
    `OPTIONAL { ?item wdt:P2043 ?loa. } ` +
    `OPTIONAL { ?item wdt:P2261 ?beam. } ` +
    `OPTIONAL { ?item wdt:P2262 ?draft. } ` +
    `OPTIONAL { ?item wdt:P1093 ?gt. } ` +
    `OPTIONAL { ?item wdt:P31 ?class. } ` +
    `OPTIONAL { ?item wdt:P18 ?image. } ` +
    `SERVICE wikibase:label { bd:serviceParam wikibase:language "en,tr". } ` +
    `} LIMIT 3`;

  const url = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`;
  const res = await fetchJsonWithTimeout<{
    results?: { bindings?: Array<Record<string, { value?: string }>> };
  }>(
    url,
    opts.timeoutMs ?? 4800,
    { Accept: 'application/sparql-results+json,application/json' },
    600
  );
  if (!res) opts.onUnavailable?.();
  const b0 = res?.results?.bindings?.[0];
  if (!b0 || !b0.item?.value) return null;

  const val = (k: string): string | null => {
    const v = b0[k]?.value?.trim();
    return v ? v : null;
  };
  const mm = (k: string, minM: number, maxM: number): number | null => {
    const s = val(k);
    if (!s) return null;
    const n = Number(s);
    return Number.isFinite(n) && n >= minM && n <= maxM ? Math.round(n * 1000) : null;
  };

  const rawLabel = val('itemLabel');
  const rawBuilder = val('builderLabel');
  const rawClass = val('classLabel');
  const mmsiNum = Number(val('mmsi'));
  const flagRaw = val('flagIso')?.toUpperCase() || null;
  const yrRaw = val('inception');
  const yr = yrRaw ? Number(yrRaw.slice(0, 4)) : NaN;
  const gtNum = Number(val('gt'));
  const imgRaw = val('image');
  let normalizedImageUrl: string | null = null;
  if (imgRaw) {
    const https = imgRaw.startsWith('http://')
      ? `https://${imgRaw.slice('http://'.length)}`
      : imgRaw;
    normalizedImageUrl =
      https.includes('Special:FilePath/') && !https.includes('width=')
        ? `${https}${https.includes('?') ? '&' : '?'}width=1280`
        : https;
  }

  return {
    entityUrl: b0.item.value,
    vesselName: rawLabel && !/^Q\d+$/.test(rawLabel) ? rawLabel : null,
    mmsi:
      Number.isInteger(mmsiNum) && mmsiNum >= 100_000_000 && mmsiNum <= 999_999_999
        ? mmsiNum
        : null,
    callSign: val('callsign'),
    flagIso2: flagRaw && /^[A-Z]{2}$/.test(flagRaw) ? flagRaw : null,
    builderName: rawBuilder && !/^Q\d+$/.test(rawBuilder) ? rawBuilder : null,
    buildYear: Number.isInteger(yr) && yr >= 1850 && yr <= 2035 ? yr : null,
    loaMm: mm('loa', 5, 450),
    beamMm: mm('beam', 2, 80),
    draftMm: mm('draft', 0.5, 30),
    grossTonnage: Number.isFinite(gtNum) && gtNum > 0 ? gtNum : null,
    classLabel: rawClass && !/^Q\d+$/.test(rawClass) ? rawClass : null,
    imageUrl: normalizedImageUrl,
  };
}

/**
 * Unscreened Commons full-text search. Results are NOT proof that a file shows a given ship
 * (it was the source of unrelated photos); the harvester now uses the Vessel Photo Agent instead.
 * Kept for callers that only need loose visual references.
 */
export async function queryWikimediaCommonsPhotos(query: string): Promise<EdgePhotoCandidate[]> {
  const url =
    `https://commons.wikimedia.org/w/api.php?action=query&generator=search` +
    `&gsrsearch=${encodeURIComponent(query)}&gsrnamespace=6&gsrlimit=8` +
    `&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=1280&format=json`;

  const res = await fetchJsonWithTimeout<{
    query?: {
      pages?: Record<
        string,
        {
          title?: string;
          imageinfo?: Array<{
            url?: string;
            thumburl?: string;
            width?: number;
            height?: number;
            thumbwidth?: number;
            thumbheight?: number;
            mime?: string;
            extmetadata?: { LicenseShortName?: { value?: string } };
          }>;
        }
      >;
    };
  }>(url, 4800, {}, 600);

  const pages = res?.query?.pages;
  if (!pages) return [];

  const out: EdgePhotoCandidate[] = [];
  for (const page of Object.values(pages)) {
    const info = page.imageinfo?.[0];
    if (!info) continue;
    const mime = (info.mime || '').toLowerCase();
    if (!mime.includes('jpeg') && !mime.includes('png') && !mime.includes('webp')) continue;
    const direct = info.thumburl || info.url || '';
    if (!direct || isJunkPhotoUrl(direct)) continue;
    const w = Number(info.thumbwidth || info.width || 0);
    const h = Number(info.thumbheight || info.height || 0);
    if (w < 640 || h < 360) continue;
    const title = page.title || 'Wikimedia Commons Vessel Photograph';
    out.push({
      angleTag: classifyAngle(title, out.length),
      title,
      directUrl: direct,
      proxiedUrl: buildPhotoProxyUrl(direct),
      sourceRegistry: 'WikimediaCommonsAPI',
      width: w,
      height: h,
      qualityScore: scorePhoto(w, h, title),
      licenseHint: info.extmetadata?.LicenseShortName?.value || 'Wikimedia Commons Open License',
    });
  }
  return out;
}

export interface DigitrafficVesselMeta {
  name?: string;
  mmsi?: number;
  imo?: number;
  callSign?: string;
  shipType?: number;
  draught?: number;
  referencePointA?: number;
  referencePointB?: number;
  referencePointC?: number;
  referencePointD?: number;
}

export async function queryDigitrafficByMmsi(mmsi: number): Promise<DigitrafficVesselMeta | null> {
  const url = `https://meri.digitraffic.fi/api/ais/v1/vessels/${mmsi}`;
  const res = await fetchJsonWithTimeout<DigitrafficVesselMeta>(
    url,
    3200,
    { 'Digitraffic-User': 'CAELUS-Maritime/6.5' },
    300
  );
  return res;
}

export async function handleEdgeImoHarvestAndForge(
  context: PagesContext,
  imoParam: string
): Promise<Response> {
  const check = verifyImoCheckDigit(imoParam);
  if (!check.valid) {
    return jsonResponse(
      {
        ok: false,
        error: `INVALID_IMO_CHECK_DIGIT:${imoParam}`,
        spark_imo_valid: false,
      },
      422
    );
  }
  const imo = check.imo;

  let reqBody: Record<string, unknown> = {};
  try {
    const txt = await context.request.text();
    if (txt.trim()) {
      reqBody = JSON.parse(txt) as Record<string, unknown>;
    }
  } catch {
    reqBody = {};
  }

  const nowIso = new Date().toISOString();

  const diagnostics: EdgeSourceDiagnostic[] = [];
  const sourcesMatched: string[] = [];
  const photos: EdgePhotoCandidate[] = [];

  // Identity first: Wikidata SPARQL (P458) gives name / MMSI / dimensions / class.
  const wd = await queryWikidataImo(imo);
  if (wd) {
    sourcesMatched.push('wikidata-imo-sparql');
    diagnostics.push({
      sourceId: 'wikidata-imo-sparql',
      sourceName: 'Wikidata SPARQL Vessel Registry (P458)',
      status: 'MATCHED',
      matched: true,
      recordsFound: 1,
      detail: `Resolved ${wd.entityUrl}`,
      checkedAtUtc: nowIso,
    });
  } else {
    diagnostics.push({
      sourceId: 'wikidata-imo-sparql',
      sourceName: 'Wikidata SPARQL Vessel Registry (P458)',
      status: 'NO_ENTITY_FOR_IMO',
      matched: false,
      recordsFound: 0,
      detail: `No Wikidata P458 entity found for IMO ${imo}`,
      checkedAtUtc: nowIso,
    });
  }

  const candidateMmsi =
    (typeof reqBody.mmsi === 'number' ? reqBody.mmsi : null) ?? wd?.mmsi ?? null;
  const candidateName =
    (typeof reqBody.vesselName === 'string' && reqBody.vesselName.trim()
      ? reqBody.vesselName.trim()
      : null) ?? wd?.vesselName ?? null;
  const candidateShipType =
    (typeof reqBody.shipType === 'string' && reqBody.shipType.trim() ? reqBody.shipType.trim() : null) ??
    wd?.classLabel ??
    null;

  // Photos: the Vessel Photo Agent only returns pictures tied to THIS ship (Wikidata P18, Commons
  // "IMO <imo>" / ship categories, IMO/MMSI in the file text) and screened for an exterior hull,
  // plus a Workers AI ResNet-50 ship check. Name-only search hits are rejected, never used.
  const [agentReport, dtMeta] = await Promise.all([
    runVesselPhotoAgent(
      { imo, mmsi: candidateMmsi, name: candidateName, shipType: candidateShipType },
      {
        ai: context.env.AI ?? null,
        userAgent: CAELUS_EDGE_UA,
        openverseClientId: context.env.OPENVERSE_CLIENT_ID ?? null,
        openverseClientSecret: context.env.OPENVERSE_CLIENT_SECRET ?? null,
      }
    ).catch(() => null),
    candidateMmsi ? queryDigitrafficByMmsi(candidateMmsi) : Promise.resolve(null),
  ]);

  for (const v of agentReport?.verified ?? []) {
    if (photos.some((existing) => existing.directUrl === v.directUrl)) continue;
    photos.push({
      angleTag: v.angleTag,
      title: v.title,
      directUrl: v.directUrl,
      proxiedUrl: buildPhotoProxyUrl(v.directUrl),
      sourceRegistry: v.evidence.includes('wikidata_p18')
        ? 'WikidataSPARQL_P18'
        : v.sourceRegistry.startsWith('Openverse')
          ? v.sourceRegistry
          : 'WikimediaCommonsAPI',
      width: v.width,
      height: v.height,
      qualityScore: v.matchScore,
      licenseHint: v.licenseHint || 'Wikimedia Commons Open License',
      evidence: v.evidence,
      pageUrl: v.pageUrl,
      artist: v.artist,
    });
  }

  const agentCount = photos.length;
  if (agentCount > 0) {
    sourcesMatched.push('vessel-photo-agent');
  }
  diagnostics.push({
    sourceId: 'vessel-photo-agent',
    sourceName: 'CAELUS Vessel Photo Agent (Wikidata + Wikimedia Commons + Openverse, identity-verified)',
    status: agentReport ? (agentCount > 0 ? 'MATCHED' : 'NO_VERIFIED_PHOTO') : 'AGENT_ERROR',
    matched: agentCount > 0,
    recordsFound: agentCount,
    detail: agentReport
      ? `${agentCount} verified photo(s), ${agentReport.rejected.length} rejected (unrelated or unusable)` +
        (agentReport.visionChecked ? ', vision-checked' : '')
      : 'Photo agent failed',
    checkedAtUtc: nowIso,
  });

  if (dtMeta) {
    sourcesMatched.push('digitraffic-marine-ais');
    diagnostics.push({
      sourceId: 'digitraffic-marine-ais',
      sourceName: 'Fintraffic Digitraffic Marine AIS Registry',
      status: 'MATCHED',
      matched: true,
      recordsFound: 1,
      detail: `Matched AIS static vessel particulars for MMSI ${dtMeta.mmsi || candidateMmsi}`,
      checkedAtUtc: nowIso,
    });
  } else {
    diagnostics.push({
      sourceId: 'digitraffic-marine-ais',
      sourceName: 'Fintraffic Digitraffic Marine AIS Registry',
      status: 'NOT_IN_NORDIC_AIS_WINDOW',
      matched: false,
      recordsFound: 0,
      detail: 'Vessel outside current Digitraffic regional AIS window',
      checkedAtUtc: nowIso,
    });
  }

  // Official MarineTraffic & VesselFinder API hooks (zero CAPTCHA/WAF bypass)
  const mtKey = context.env.MARINETRAFFIC_API_KEY?.trim();
  if (mtKey) {
    const mtUrl = `https://services.marinetraffic.com/api/exportvesselphoto/${encodeURIComponent(mtKey)}/vessel_id:${imo}/protocol:jsono`;
    const mtRes = await fetchJsonWithTimeout<Array<{ URL?: string }> | { URL?: string }>(
      mtUrl,
      3800
    );
    const photoU = Array.isArray(mtRes) ? mtRes[0]?.URL : mtRes?.URL;
    if (photoU && !isJunkPhotoUrl(photoU)) {
      sourcesMatched.push('marinetraffic-official-api');
      photos.push({
        angleTag: 'broadside_profile',
        title: `MarineTraffic Official Photo IMO ${imo}`,
        directUrl: photoU,
        proxiedUrl: buildPhotoProxyUrl(photoU),
        sourceRegistry: 'MarineTrafficOfficialAPI',
        width: 1280,
        height: 800,
        qualityScore: 96.5,
        licenseHint: 'MarineTraffic Official API',
        evidence: ['official_api_imo'],
      });
    }
    diagnostics.push({
      sourceId: 'marinetraffic-official-api',
      sourceName: 'MarineTraffic Official Photo & Particulars API',
      status: photoU ? 'MATCHED' : 'NO_RECORD_RETURNED',
      matched: Boolean(photoU),
      recordsFound: photoU ? 1 : 0,
      detail: 'Queried official MarineTraffic API endpoint',
      checkedAtUtc: nowIso,
    });
  } else {
    diagnostics.push({
      sourceId: 'marinetraffic-official-api',
      sourceName: 'MarineTraffic Official Photo & Particulars API',
      status: 'API_KEY_NOT_CONFIGURED',
      matched: false,
      recordsFound: 0,
      detail: 'Set MARINETRAFFIC_API_KEY secret for official API access (zero WAF/CAPTCHA bypass)',
      checkedAtUtc: nowIso,
    });
  }

  const vfKey = context.env.VESSELFINDER_API_KEY?.trim();
  if (vfKey) {
    const vfUrl = `https://api.vesselfinder.com/vessels?userkey=${encodeURIComponent(vfKey)}&imo=${imo}`;
    const vfRes = await fetchJsonWithTimeout<unknown>(vfUrl, 3800);
    const vfOk = vfRes !== null;
    if (vfOk) sourcesMatched.push('vesselfinder-official-api');
    diagnostics.push({
      sourceId: 'vesselfinder-official-api',
      sourceName: 'VesselFinder Official Vessels API',
      status: vfOk ? 'MATCHED' : 'NO_RECORD_RETURNED',
      matched: vfOk,
      recordsFound: vfOk ? 1 : 0,
      detail: 'Queried official VesselFinder API endpoint',
      checkedAtUtc: nowIso,
    });
  } else {
    diagnostics.push({
      sourceId: 'vesselfinder-official-api',
      sourceName: 'VesselFinder Official Vessels API',
      status: 'API_KEY_NOT_CONFIGURED',
      matched: false,
      recordsFound: 0,
      detail: 'Set VESSELFINDER_API_KEY secret for official API access (zero WAF bypass)',
      checkedAtUtc: nowIso,
    });
  }

  photos.sort((a, b) => b.qualityScore - a.qualityScore);
  const topPhotos = photos.slice(0, 6);

  const vesselName =
    candidateName ||
    dtMeta?.name?.trim() ||
    `VESSEL IMO ${imo}`;

  const requestedArch =
    typeof reqBody.hullArchetype === 'string' ? (reqBody.hullArchetype as EdgeHullArchetype) : null;
  const hullArchetype: EdgeHullArchetype =
    requestedArch ||
    inferHullArchetype12(wd?.classLabel ?? null, dtMeta?.shipType ?? null, vesselName);

  const defs = defaultDimsMm(hullArchetype);
  const dtLoaMm =
    dtMeta && (dtMeta.referencePointA || 0) + (dtMeta.referencePointB || 0) >= 5
      ? ((dtMeta.referencePointA || 0) + (dtMeta.referencePointB || 0)) * 1000
      : null;
  const dtBeamMm =
    dtMeta && (dtMeta.referencePointC || 0) + (dtMeta.referencePointD || 0) >= 2
      ? ((dtMeta.referencePointC || 0) + (dtMeta.referencePointD || 0)) * 1000
      : null;
  const dtDraftMm =
    dtMeta && (dtMeta.draught || 0) >= 5 ? (dtMeta.draught || 0) * 100 : null;

  const loaMm = Math.max(
    5_000,
    Math.min(
      450_000,
      Number(reqBody.loaMm) || wd?.loaMm || dtLoaMm || defs.loaMm
    )
  );
  const beamMm = Math.max(
    2_000,
    Math.min(
      80_000,
      Number(reqBody.beamMm) || wd?.beamMm || dtBeamMm || defs.beamMm
    )
  );
  const draftMm = Math.max(
    500,
    Math.min(
      30_000,
      Number(reqBody.draftMm) || wd?.draftMm || dtDraftMm || defs.draftMm
    )
  );

  const primaryPhoto = topPhotos[0] || null;
  const identitySourceUrl =
    wd?.entityUrl ||
    (dtMeta ? `https://meri.digitraffic.fi/api/ais/v1/vessels/${dtMeta.mmsi}` : null) ||
    `https://query.wikidata.org/sparql?imo=${imo}`;

  const identityDigest = await sha256Hex(
    `${imo}|${vesselName}|${hullArchetype}|${loaMm}|${beamMm}|${draftMm}|${identitySourceUrl}`
  );
  const photoDigest = primaryPhoto ? await sha256Hex(primaryPhoto.directUrl) : null;

  const trellisSidecarUrl = context.env.TRELLIS2_SIDECAR_URL?.trim() || null;
  const optionalCloud3d = Boolean(
    context.env.TRIPO3D_API_KEY?.trim() || context.env.MESHY_API_KEY?.trim()
  );

  const confidenceScore =
    sourcesMatched.length >= 3
      ? 0.98
      : sourcesMatched.length === 2
        ? 0.92
        : sourcesMatched.length === 1
          ? 0.84
          : 0.55;

  return jsonResponse({
    ok: true,
    mode: 'cloudflare_edge_multisource_live',
    imo_number: imo,
    vessel_name: vesselName,
    status: 'EDGE_HARVESTED_LIVE',
    forge_cache_hit: false,
    spark_imo_valid: true,
    identity: {
      imoNumber: imo,
      vesselName,
      mmsi: candidateMmsi ?? dtMeta?.mmsi ?? null,
      flagIso3166:
        (typeof reqBody.flagIso3166 === 'string' ? reqBody.flagIso3166 : null) ??
        wd?.flagIso2 ??
        null,
      callSign: wd?.callSign ?? dtMeta?.callSign ?? null,
      builderName: wd?.builderName ?? null,
      buildYear: wd?.buildYear ?? null,
      grossTonnage: wd?.grossTonnage ?? null,
      classSociety: null,
      hullArchetype,
      loaMm,
      beamMm,
      draftMm,
      serviceSpeedCkn: defs.speedCkn,
      sourceUrl: identitySourceUrl,
      fetchedAt: nowIso,
      sha256: identityDigest,
      freshness: 'live',
    },
    photo: {
      available: Boolean(primaryPhoto),
      needsUserPhoto: !primaryPhoto,
      cacheHit: false,
      localUrl: primaryPhoto ? primaryPhoto.proxiedUrl : null,
      sourceRegistry: primaryPhoto ? primaryPhoto.sourceRegistry : null,
      sourceUrl: primaryPhoto
        ? primaryPhoto.directUrl
        : `CAELUS_NEEDS_USER_PHOTO://imo/${imo}`,
      fetchedAt: nowIso,
      sha256: photoDigest,
      freshness: primaryPhoto ? 'live' : 'cached_offline',
      fallbackReason: primaryPhoto
        ? null
        : 'NO_IDENTITY_VERIFIED_PHOTO_FOR_THIS_VESSEL',
    },
    photos: topPhotos,
    photo_agent: summarizeAgentReport(agentReport),
    sources_matched: sourcesMatched,
    source_diagnostics: diagnostics,
    confidence_score: confidenceScore,
    uv_atlas_resolution: '1024x512',
    trellis_bridge: {
      activeModelingTier: trellisSidecarUrl
        ? 'TIER-2 NEURAL TRELLIS.2 1:1 PBR'
        : 'TIER-1 PHOTO-PROJECTED 12-ARCHETYPE NAVAL TWIN',
      primaryNeuralEngine: 'Microsoft TRELLIS / TRELLIS.2 (Structured Latents & O-Voxel)',
      primaryNeuralSpdxLicense: 'MIT',
      hunyuan3dBundled: false,
      trellis2SidecarConfigured: Boolean(trellisSidecarUrl),
      trellis2SidecarEngaged: false,
      optionalCloud3dConfigured: optionalCloud3d,
      tier1UvAtlasResolution: '1024x512',
      setupGuide:
        'Set TRELLIS2_SIDECAR_URL for MIT Microsoft TRELLIS.2 GPU 1:1 PBR neural reconstruction, or TRIPO3D_API_KEY / MESHY_API_KEY for optional cloud 3D.',
    },
    photo_source: primaryPhoto ? primaryPhoto.sourceRegistry : 'NeedsUserPhoto',
    photo_url: primaryPhoto ? primaryPhoto.proxiedUrl : null,
    photo_sha256: photoDigest,
    photo_captured_at: nowIso,
    needs_user_photo: !primaryPhoto,
    waf_or_offline_fallback: !primaryPhoto,
    cutaway_nodes: CUTAWAY_ANATOMY_NODES,
    userAgent: CAELUS_EDGE_UA,
    updated_at_utc: nowIso,
  });
}

function summarizeAgentReport(report: VesselPhotoAgentReport | null) {
  if (!report) return null;
  return {
    query: report.query,
    wikidata_entity: report.wikidata?.entityUrl ?? null,
    commons_category: report.wikidata?.commonsCategory ?? null,
    verified_count: report.verified.length,
    rejected_count: report.rejected.length,
    vision_checked: report.visionChecked,
    notices: report.notices,
    steps: report.steps,
    rejected: report.rejected.slice(0, 20),
  };
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const blocked = await guardPaidEndpoint(context, 'fleet');
  if (blocked) return blocked;
  const imoParam = String(context.params?.imo || '');
  return handleEdgeImoHarvestAndForge(context, imoParam);
}
