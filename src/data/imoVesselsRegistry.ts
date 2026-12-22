/**
 * CAELUS OS — Zero-Sample Global Real IMO Vessel Registry Client & Autonomous Photo Resolver
 *
 * Strictly zero hardcoded/sample vessels and zero fabricated dimensions:
 *   - All vessel searches query the live global `/api/vessels` registry (IMO, MMSI, or name).
 *   - Every missing/unverified technical dimension (LOA, Beam, Draft, GT, capacity, speed)
 *     renders strictly as `—` via `formatVesselMetric`.
 *   - Selecting a vessel without a local `public/assets/ships/IMO_<imo>.webp` photograph triggers
 *     background autonomous non-Wikimedia photo harvesting (`/api/vessel-photo/:imo/resolve`)
 *     backed by the Anti-Junk gate, falling back cleanly to a vessel-type technical silhouette.
 */

import photoCredits from './shipPhotoCredits.json';
import { fetchJsonIfAvailable, isStaticProductionHost } from '../lib/safeJsonFetch';
import { pickLocaleText } from '../i18n/activeLocale';
import type {
  ClassificationSocietyCode,
  VesselHullCategory,
  VesselSpec,
} from '../contracts';

export type ClassificationSocietyId = Extract<
  ClassificationSocietyCode,
  'TURK_LOYDU' | 'DNV' | 'BUREAU_VERITAS' | 'LLOYDS_REGISTER' | 'RINA'
>;
export type HullArchitecture = VesselHullCategory;

export type VerifiedImoVessel = VesselSpec & {
  /** True when no source or user named the ship type, so `hullType` is only a shape to draw. */
  shipTypeUnknown?: boolean;
  /** Null when no source names it. */
  classificationSociety: ClassificationSocietyId | null;
  /** True ONLY when real principal dimensions came from a verified maritime source */
  hasVerifiedParticulars: boolean;
  photoSha256?: string | null;
  photoRegistry?: string | null;
  photoStatus?: 'idle' | 'loading' | 'loaded' | 'silhouette';
};

export interface RawApiVesselRecord {
  imo: string;
  name: string;
  flag?: string | null;
  mmsi?: string | null;
  callsign?: string | null;
  shipType?: number | null;
  loaMeters?: number | null;
  beamMeters?: number | null;
  draftMeters?: number | null;
  grossTonnage?: number | null;
  paxCapacity?: number | null;
  carCapacity?: number | null;
  serviceSpeedKnots?: number | null;
  yearBuilt?: number | null;
  operator?: string | null;
  builder?: string | null;
  photoUrl?: string | null;
  photoSha256?: string | null;
  photoRegistry?: string | null;
  photoAttribution?: string | null;
}

export interface VesselPhotoResolutionResult {
  readonly ok: boolean;
  readonly status: 'cached' | 'harvested' | 'offline' | 'not_found' | 'invalid_imo';
  readonly imo: string;
  readonly localUrl: string | null;
  readonly sha256: string | null;
  readonly width: number | null;
  readonly height: number | null;
  readonly sourceRegistry: string | null;
  readonly sourceUrl: string | null;
  readonly reason: string | null;
}

interface ShipPhotoCreditEntry {
  localUrl: string;
  sourceTitle: string;
  sourceRegistry?: string;
  sourceUrl?: string;
  sha256?: string;
  license: string;
}

const creditsMap = photoCredits as Record<string, ShipPhotoCreditEntry>;

/** Session-only runtime cache populated exclusively by live `/api/vessels` queries (starts empty). */
const runtimeResolvedVesselsByImo = new Map<string, VerifiedImoVessel>();
const runtimeResolvedPhotoByImo = new Map<string, VesselPhotoResolutionResult>();

/**
 * Resmi IMO kontrol basamağı doğrulaması (IMO Resolution A.600(15))
 */
export function validateImoNumber(imo: string): boolean {
  const clean = imo.replace(/^IMO\s*/i, '').trim();
  if (!/^\d{7}$/.test(clean)) return false;
  const d = clean.split('').map(Number);
  const check = (d[0] * 7 + d[1] * 6 + d[2] * 5 + d[3] * 4 + d[4] * 3 + d[5] * 2) % 10;
  return check === d[6];
}

/**
 * Formats an optional vessel metric cleanly: returns `'—'` when unverified or missing.
 */
export function formatVesselMetric(
  vessel: Pick<VerifiedImoVessel, 'hasVerifiedParticulars'>,
  value: number | null | undefined,
  decimals = 1,
  unit = ''
): string {
  if (
    vessel.hasVerifiedParticulars === false ||
    value === null ||
    value === undefined ||
    !Number.isFinite(value) ||
    value <= 0
  ) {
    return '—';
  }
  const formatted = decimals === 0 ? Math.round(value).toString() : value.toFixed(decimals);
  return unit ? `${formatted} ${unit}` : formatted;
}

/**
 * Infers technical hull silhouette category from AIS shipType code and/or vessel name
 * (strictly for visual silhouette rendering — never fabricates dimensions).
 */
export function inferHullCategoryFromRecord(
  name: string,
  shipType?: number | null
): VesselHullCategory {
  if (typeof shipType === 'number' && Number.isFinite(shipType)) {
    if (shipType >= 40 && shipType <= 49) return 'catamaran_hsc';
    if (shipType >= 60 && shipType <= 69) return 'monohull_ropax';
    if (shipType >= 80 && shipType <= 89) {
      return /(LNG|GAS|METHANE)/i.test(name) ? 'lng_carrier' : 'product_tanker';
    }
    if (shipType >= 70 && shipType <= 79) {
      return /(BULK|ORE|GRAIN)/i.test(name) ? 'bulk_carrier' : 'container_ulcv';
    }
  }
  const up = name.toUpperCase();
  if (/(CONTAINER|MSC |MAERSK|CMA CGM|EVER |HAPAG|COSCO|ONE |OOCL|ZIM )/.test(up)) {
    return 'container_ulcv';
  }
  if (/(LNG|LPG|GAS|METHANE)/.test(up)) return 'lng_carrier';
  if (/(TANKER|STOLT|CHEM|OIL|PETROL|PRODUCT)/.test(up)) return 'product_tanker';
  if (/(BULK|ORE|GRAIN|CARRIER)/.test(up)) return 'bulk_carrier';
  if (/(JET|CAT|CATAMARAN|FLYING|HYDRO|HSC|SPEED|IDO |İDO )/.test(up)) return 'catamaran_hsc';
  return 'monohull_ropax';
}

function positiveOrZero(v: number | null | undefined): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
}

/**
 * Maps a raw `/api/vessels` global database record into a strict `VerifiedImoVessel`
 * with zero fabricated numbers (`hasVerifiedParticulars` is true ONLY when real positive
 * LOA & Beam were returned by the source registry).
 */
export function mapApiVesselToVerifiedImoVessel(
  item: RawApiVesselRecord
): VerifiedImoVessel | null {
  const cleanImo = String(item.imo || '').replace(/^IMO\s*/i, '').trim();
  if (!validateImoNumber(cleanImo)) return null;

  const loaMeters = positiveOrZero(item.loaMeters);
  const beamMeters = positiveOrZero(item.beamMeters);
  const draftMeters = positiveOrZero(item.draftMeters);
  const grossTonnage = positiveOrZero(item.grossTonnage);
  const serviceSpeedKnots = positiveOrZero(item.serviceSpeedKnots);
  const paxCapacity = positiveOrZero(item.paxCapacity);
  const carCapacity = positiveOrZero(item.carCapacity);
  const yearBuilt = positiveOrZero(item.yearBuilt);
  const hasVerifiedParticulars = loaMeters > 0 && beamMeters > 0;

  const runtimePhoto = runtimeResolvedPhotoByImo.get(cleanImo);
  const cachedCredit = item.photoUrl === undefined ? creditsMap[cleanImo] : undefined;
  const resolvedPhotoUrl =
    (item.photoUrl && item.photoUrl.startsWith('/assets/ships/') ? item.photoUrl : '') ||
    (runtimePhoto?.ok && runtimePhoto.localUrl ? runtimePhoto.localUrl : '') ||
    (cachedCredit?.localUrl || '');
  const resolvedSha =
    item.photoSha256 ?? runtimePhoto?.sha256 ?? cachedCredit?.sha256 ?? null;
  const resolvedRegistry =
    item.photoRegistry ?? runtimePhoto?.sourceRegistry ?? cachedCredit?.sourceRegistry ?? null;
  const resolvedAttribution =
    item.photoAttribution ||
    (resolvedRegistry ? `${resolvedRegistry} · IMO ${cleanImo}` : cachedCredit?.sourceTitle || `IMO ${cleanImo}`);

  const vessel: VerifiedImoVessel = {
    imo: cleanImo,
    mmsi: item.mmsi && String(item.mmsi).trim() ? String(item.mmsi).trim() : '—',
    name: String(item.name || '').trim() || `IMO ${cleanImo}`,
    operator: item.operator && item.operator.trim() ? item.operator.trim() : '—',
    flag: item.flag && String(item.flag).trim() ? String(item.flag).trim() : '—',
    vesselClassLabel: pickLocaleText({ tr: 'IMO Sicilli Gemi', en: 'IMO-Registered Vessel' }),
    hullType: inferHullCategoryFromRecord(String(item.name || ''), item.shipType),
    yearBuilt,
    builder: item.builder && item.builder.trim() ? item.builder.trim() : '—',
    loaMeters,
    beamMeters,
    draftMeters,
    airDraftMeters: 0,
    grossTonnage,
    serviceSpeedKnots,
    maxSpeedKnots: 0,
    paxCapacity,
    carCapacity,
    propulsionSummary: '—',
    mainEngineKw: 0,
    fuelBurnKgPerHourAtService: 0,
    classificationSociety: null,
    hasVerifiedParticulars,
    photoUrl: resolvedPhotoUrl,
    photoSha256: resolvedSha,
    photoRegistry: resolvedRegistry,
    photoAttribution: resolvedAttribution,
  };

  runtimeResolvedVesselsByImo.set(cleanImo, vessel);
  return vessel;
}

export function getResolvedVesselByImo(imo: string): VerifiedImoVessel | null {
  const cleanImo = imo.replace(/^IMO\s*/i, '').replace(/\D/g, '');
  return runtimeResolvedVesselsByImo.get(cleanImo) ?? null;
}

export function clearRuntimeVesselCache(): void {
  runtimeResolvedVesselsByImo.clear();
  runtimeResolvedPhotoByImo.clear();
}

let cachedStaticVesselsPromise: Promise<RawApiVesselRecord[]> | null = null;

async function loadStaticVesselsIndex(): Promise<RawApiVesselRecord[]> {
  if (!cachedStaticVesselsPromise) {
    cachedStaticVesselsPromise = fetchJsonIfAvailable<{ vessels?: RawApiVesselRecord[] }>(
      '/data/vessels_index.json',
      { headers: { Accept: 'application/json' }, cache: 'force-cache' }
    ).then((data) => (Array.isArray(data?.vessels) ? data.vessels : []));
  }
  return cachedStaticVesselsPromise;
}

/**
 * Queries ONLY the real `/api/vessels` global vessel database (by IMO, MMSI, or vessel name),
 * falling back seamlessly on static hosting (Cloudflare Pages) to `/data/vessels_index.json`.
 */
export async function searchVerifiedImoVessels(
  query: string,
  limit = 15
): Promise<VerifiedImoVessel[]> {
  const q = query.trim();
  if (q.length < 2) {
    return [];
  }

  let rawList: RawApiVesselRecord[] | null = null;
  const apiData = isStaticProductionHost()
    ? null
    : await fetchJsonIfAvailable<{ vessels?: RawApiVesselRecord[] }>(
        `/api/vessels?q=${encodeURIComponent(q)}&limit=${limit}`,
        { headers: { Accept: 'application/json' } }
      );
  if (apiData && Array.isArray(apiData.vessels)) {
    rawList = apiData.vessels;
  } else {
    const indexRecords = await loadStaticVesselsIndex();
    const ql = q.toLowerCase();
    rawList = indexRecords
      .filter((rec) => {
        const imo = String(rec.imo || '');
        const name = String(rec.name || '').toLowerCase();
        const mmsi = String(rec.mmsi || '');
        return imo.includes(ql) || name.includes(ql) || mmsi.includes(ql);
      })
      .slice(0, limit);
  }

  const seen = new Set<string>();
  const results: VerifiedImoVessel[] = [];
  for (const raw of rawList || []) {
    const mapped = mapApiVesselToVerifiedImoVessel(raw);
    if (mapped && !seen.has(mapped.imo)) {
      seen.add(mapped.imo);
      results.push(mapped);
    }
  }
  return results;
}

/**
 * Exact 7-digit IMO lookup strictly via `/api/vessels` or static `/data/vessels_index.json`.
 */
export async function fetchVerifiedVesselByImo(imo: string): Promise<VerifiedImoVessel | null> {
  const cleanImo = imo.replace(/^IMO\s*/i, '').replace(/\D/g, '');
  if (!validateImoNumber(cleanImo)) return null;
  const cached = runtimeResolvedVesselsByImo.get(cleanImo);
  if (cached) return cached;
  const list = await searchVerifiedImoVessels(cleanImo, 8);
  return list.find((v) => v.imo === cleanImo) ?? null;
}

/**
 * Triggers the background autonomous non-Wikimedia IMO photo harvester & Anti-Junk gate
 * (`/api/vessel-photo/:imo/resolve`), falling back cleanly to static `/assets/ships/IMO_<imo>.webp` on static hosts.
 */
export async function resolveVesselPhotoAutonomous(
  imo: string,
  options: { offline?: boolean; vesselName?: string } = {}
): Promise<VesselPhotoResolutionResult> {
  const cleanImo = imo.replace(/^IMO\s*/i, '').replace(/\D/g, '');
  if (!validateImoNumber(cleanImo)) {
    return {
      ok: false,
      status: 'invalid_imo',
      imo: cleanImo,
      localUrl: null,
      sha256: null,
      width: null,
      height: null,
      sourceRegistry: null,
      sourceUrl: null,
      reason: 'INVALID_IMO_CHECK_DIGIT',
    };
  }

  const prev = runtimeResolvedPhotoByImo.get(cleanImo);
  if (prev?.ok && prev.localUrl) {
    return prev;
  }

  const result = await fetchJsonIfAvailable<VesselPhotoResolutionResult>(
    `/api/vessel-photo/${cleanImo}/resolve`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        offline: Boolean(options.offline),
        vesselName: options.vesselName || '',
      }),
    }
  );

  if (result && result.ok && result.localUrl) {
    runtimeResolvedPhotoByImo.set(cleanImo, result);
    const existing = runtimeResolvedVesselsByImo.get(cleanImo);
    if (existing) {
      runtimeResolvedVesselsByImo.set(cleanImo, {
        ...existing,
        photoUrl: result.localUrl,
        photoSha256: result.sha256,
        photoRegistry: result.sourceRegistry,
        photoAttribution: result.sourceRegistry
          ? `${result.sourceRegistry} · IMO ${cleanImo}`
          : existing.photoAttribution,
      });
    }
    return result;
  }

  try {
    const idx = await loadStaticVesselsIndex();
    const hit = idx.find(
      (r) => String(r.imo || '').replace(/\D/g, '') === cleanImo && typeof r.photoUrl === 'string' && r.photoUrl
    );
    if (hit?.photoUrl) {
      const staticRes: VesselPhotoResolutionResult = {
        ok: true,
        status: 'cached',
        imo: cleanImo,
        localUrl: hit.photoUrl,
        sha256: hit.photoSha256 ?? null,
        width: null,
        height: null,
        sourceRegistry: hit.photoRegistry ?? 'LocalVault',
        sourceUrl: null,
        reason: null,
      };
      runtimeResolvedPhotoByImo.set(cleanImo, staticRes);
      return staticRes;
    }
  } catch {
    // ignore
  }

  return {
    ok: false,
    status: 'offline',
    imo: cleanImo,
    localUrl: null,
    sha256: null,
    width: null,
    height: null,
    sourceRegistry: null,
    sourceUrl: null,
    reason: 'STATIC_HOST_OR_OFFLINE',
  };
}
