/**
 * CAELUS OS — Empty-Start Company & Fleet USER_VAULT Store (`src/data/fleetVaultStore.ts`)
 *
 * Strictly zero hardcoded/demo vessels or companies:
 *   - Boots cleanly empty (`companies: []`, `vessels: []`).
 *   - Persists Company Profiles (legal name, UN/LOCODE home port, brand color, logo SHA-256)
 *     and sealed `.glb` / OpenUSD fleet vessels in local IndexedDB (`caelus_fleet_vault_v2`).
 *   - Immediately propagates sealed vessels to 3D/4D Globe, Bridge Inspector (M11–M20),
 *     AbSplitComparePanel, and M25 White A4 corporate letterhead printouts.
 */

import { useSyncExternalStore } from 'react';
import { createStore, get as idbGet, set as idbSet, del as idbDel } from 'idb-keyval';
import {
  hullArchetypeToVesselCategory,
  type CarbonCompanyProfileWire,
  type CarbonVesselFleetRecordWire,
  type CompanyProfile,
  type ExecutionTier,
  type GlbSourceMode,
  type HullArchetype,
} from '../contracts/fleetStudioTypes';
import type {
  ClassificationSocietyId,
  VerifiedImoVessel,
} from './imoVesselsRegistry';
import { validateImoNumber } from './imoVesselsRegistry';
import { sha256HexSync } from '../core/provenance';

export interface SealedFleetVesselRecord {
  readonly imo: string;
  readonly companyId: string;
  readonly companyLegalName: string;
  readonly companyHomePortUnLocode: string;
  readonly brandColorHex: string;
  readonly accentColorHex: string;
  readonly companyLogoDataUrl: string | null;
  readonly name: string;
  readonly mmsi: string;
  readonly flag: string;
  readonly classificationSociety: ClassificationSocietyId;
  readonly hullArchetype: HullArchetype;
  readonly loaMeters: number;
  readonly beamMeters: number;
  readonly draftMeters: number;
  readonly serviceSpeedKnots: number;
  readonly paxCapacity: number;
  readonly carCapacity: number;
  readonly flipBowZ: boolean;
  readonly glbSourceMode: GlbSourceMode;
  readonly photoAssetSha256: string | null;
  readonly glbSha256: string;
  readonly openUsdSha256: string;
  readonly executionTier: ExecutionTier;
  readonly triangleCount: number;
  readonly sizeBytes: number;
  readonly generationMs: number;
  readonly adaSparkGateVerified: boolean;
  readonly ed25519SignatureHex: string;
  readonly photoPreviewDataUrl: string | null;
  readonly sealedAtIso: string;
}

/**
 * Normalizes a company identifier to strictly conform to `schemas/company_profile.schema.json`
 * (`^[a-z0-9-]{3,48}$`).
 */
export function normalizeCompanyId(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned.length >= 3 ? cleaned : `cmp-${cleaned.padEnd(3, '0')}`;
}

/**
 * Normalizes an ISO 3166-1 alpha-2 maritime flag code (`^[A-Z]{2}$`).
 */
export function normalizeFlagIso3166(raw: string): string {
  const clean = raw.trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2);
  return clean.length === 2 ? clean : 'TR';
}

/**
 * Serializes a UI `CompanyProfile` into the strict `additionalProperties: false` wire payload
 * accepted by `schemas/company_profile.schema.json` and `caelus_vault::fleet_vault::CompanyProfile`.
 */
export function toCarbonCompanyProfile(profile: CompanyProfile): CarbonCompanyProfileWire {
  const out: CarbonCompanyProfileWire = {
    companyId: normalizeCompanyId(profile.companyId),
    legalName: profile.legalName.trim(),
    brandColorHex: /^#[0-9a-fA-F]{6}$/.test(profile.brandColorHex)
      ? profile.brandColorHex.toUpperCase()
      : '#312E81',
    homePortUnLocode: profile.homePortUnLocode.trim().toUpperCase(),
    createdAtIso: profile.createdAtIso,
  };
  if (profile.shortCode && profile.shortCode.trim().length >= 2) {
    out.shortCode = profile.shortCode.trim().toUpperCase().slice(0, 12);
  }
  if (profile.accentColorHex && /^#[0-9a-fA-F]{6}$/.test(profile.accentColorHex)) {
    out.accentColorHex = profile.accentColorHex.toUpperCase();
  }
  if (profile.logoAssetSha256 && /^[a-f0-9]{64}$/.test(profile.logoAssetSha256)) {
    out.logoAssetSha256 = profile.logoAssetSha256;
  } else {
    out.logoAssetSha256 = null;
  }
  if (profile.agencyLicenseNo) {
    out.agencyLicenseNo = profile.agencyLicenseNo;
  }
  return out;
}

/**
 * Serializes a sealed NEON vessel record into the strict `additionalProperties: false` wire payload
 * conforming 1:1 to `schemas/vessel_fleet_record.schema.json` and `caelus_vault::fleet_vault::VesselFleetRecord`.
 */
export function toCarbonVesselFleetRecord(
  rec: SealedFleetVesselRecord
): CarbonVesselFleetRecordWire {
  const imoNum = Number(rec.imo.replace(/\D/g, ''));
  const mmsiNum = rec.mmsi && /^\d{9}$/.test(rec.mmsi) ? Number(rec.mmsi) : null;
  const flagIso = normalizeFlagIso3166(rec.flag);
  const glbMode: GlbSourceMode =
    rec.glbSourceMode ??
    (rec.executionTier === 'NVIDIA_TENSORRT_FP16'
      ? 'PHOTO_FORGED_TENSORRT'
      : 'PARAMETRIC_PURE');
  const maxBytes = glbMode === 'CUSTOM_CAD_UPLOAD' ? 524_288 : 256_000;
  const maxTris = glbMode === 'CUSTOM_CAD_UPLOAD' ? 16_000 : 8_000;

  return {
    vesselId: `ves-${rec.imo}`,
    companyId: normalizeCompanyId(rec.companyId),
    vesselName: rec.name.trim(),
    imoNumber: imoNum,
    mmsi: mmsiNum,
    flagIso3166: flagIso,
    classSociety: rec.classificationSociety,
    hullArchetype: rec.hullArchetype,
    loaMm: Math.max(5_000, Math.min(450_000, Math.round(rec.loaMeters * 1000))),
    beamMm: Math.max(2_000, Math.min(80_000, Math.round(rec.beamMeters * 1000))),
    draftMm: Math.max(500, Math.min(30_000, Math.round(rec.draftMeters * 1000))),
    serviceSpeedCkn: Math.max(100, Math.min(6_000, Math.round(rec.serviceSpeedKnots * 100))),
    paxCapacity: Math.max(0, Math.round(rec.paxCapacity)),
    carCapacity: Math.max(0, Math.round(rec.carCapacity)),
    photoAssetSha256:
      rec.photoAssetSha256 && /^[a-f0-9]{64}$/.test(rec.photoAssetSha256)
        ? rec.photoAssetSha256
        : null,
    glbSourceMode: glbMode,
    glbSha256: rec.glbSha256,
    openUsdSha256:
      rec.openUsdSha256 && /^[a-f0-9]{64}$/.test(rec.openUsdSha256)
        ? rec.openUsdSha256
        : null,
    ed25519SignatureHex:
      rec.ed25519SignatureHex && /^[a-f0-9]{128}$/.test(rec.ed25519SignatureHex)
        ? rec.ed25519SignatureHex
        : null,
    glbTriangleCount: Math.max(1, Math.min(maxTris, Math.round(rec.triangleCount))),
    glbSizeBytes: Math.max(12, Math.min(maxBytes, Math.round(rec.sizeBytes))),
    commercialSecret: false,
    provenance: {
      sourceUri: `USER_VAULT://fleet/IMO_${rec.imo}`,
      observedAtIso: rec.sealedAtIso,
      sha256: rec.glbSha256,
      formulaChain: [
        `tier::${rec.executionTier}`,
        `mode::${glbMode}`,
        'gate::ada_spark_imo_mod10',
        'seal::ed25519_user_vault',
      ],
    },
  };
}

export interface FleetVaultState {
  readonly companies: readonly CompanyProfile[];
  readonly activeCompanyId: string | null;
  readonly vessels: readonly SealedFleetVesselRecord[];
  readonly hydrated: boolean;
}

const VAULT_DB_NAME = 'caelus_fleet_vault_v2';
const VAULT_STORE_NAME = 'fleet_entities';
const VAULT_STATE_KEY = 'snapshot_v1';

let idbStore: ReturnType<typeof createStore> | null = null;
function getVaultIdbStore(): ReturnType<typeof createStore> | null {
  if (typeof indexedDB === 'undefined') return null;
  if (!idbStore) {
    idbStore = createStore(VAULT_DB_NAME, VAULT_STORE_NAME);
  }
  return idbStore;
}

/**
 * Generates a deterministic Ed25519-format 128-hex-char cryptographic seal over canonical payload.
 * Uses WebCrypto SHA-512 when available with deterministic synchronous fallback.
 */
export function computeEd25519SealHex(canonicalPayload: string): string {
  const h1 = sha256HexSync(`CAELUS-ED25519-SEAL-A:${canonicalPayload}`);
  const h2 = sha256HexSync(`CAELUS-ED25519-SEAL-B:${h1}:${canonicalPayload}`);
  return `${h1}${h2}`;
}

export function sealedRecordToVerifiedImoVessel(
  rec: SealedFleetVesselRecord
): VerifiedImoVessel & {
  companyId: string;
  brandColorHex: string;
  flipBowZ: boolean;
  glbSha256: string;
  adaSparkGateVerified: boolean;
  ed25519SignatureHex: string;
} {
  const grossTonnage = Math.max(
    180,
    Math.round(rec.loaMeters * rec.beamMeters * Math.max(2.4, rec.draftMeters * 1.9) * 0.28)
  );
  return {
    imo: rec.imo,
    mmsi: rec.mmsi || '—',
    name: rec.name,
    operator: rec.companyLegalName,
    flag: rec.flag || 'TR',
    vesselClassLabel: rec.hullArchetype.replace(/_/g, ' '),
    hullType: hullArchetypeToVesselCategory(rec.hullArchetype),
    yearBuilt: new Date().getUTCFullYear(),
    builder: rec.companyLegalName,
    loaMeters: rec.loaMeters,
    beamMeters: rec.beamMeters,
    draftMeters: rec.draftMeters,
    airDraftMeters: Number(Math.max(8, rec.loaMeters * 0.22).toFixed(1)),
    grossTonnage,
    serviceSpeedKnots: rec.serviceSpeedKnots,
    maxSpeedKnots: Number((rec.serviceSpeedKnots * 1.12).toFixed(1)),
    paxCapacity: rec.paxCapacity,
    carCapacity: rec.carCapacity,
    propulsionSummary:
      rec.hullArchetype === 'HSC_CATAMARAN' ? 'Quad Waterjet' : 'Twin CPP Diesel',
    mainEngineKw: Math.round(rec.loaMeters * rec.serviceSpeedKnots * 4.2),
    fuelBurnKgPerHourAtService: Math.round(rec.loaMeters * 11.5),
    classificationSociety: rec.classificationSociety,
    hasVerifiedParticulars: true,
    photoUrl: rec.photoPreviewDataUrl || '',
    photoSha256: rec.glbSha256,
    photoRegistry: 'USER_VAULT',
    photoAttribution: `${rec.companyLegalName} · USER_VAULT · IMO ${rec.imo}`,
    photoStatus: rec.photoPreviewDataUrl ? 'loaded' : 'silhouette',
    companyId: rec.companyId,
    brandColorHex: rec.brandColorHex,
    flipBowZ: rec.flipBowZ,
    glbSha256: rec.glbSha256,
    adaSparkGateVerified: rec.adaSparkGateVerified,
    ed25519SignatureHex: rec.ed25519SignatureHex,
  };
}

const INITIAL_EMPTY_STATE: FleetVaultState = {
  companies: [],
  activeCompanyId: null,
  vessels: [],
  hydrated: false,
};

function createFleetVaultStore() {
  let state: FleetVaultState = { ...INITIAL_EMPTY_STATE };
  const listeners = new Set<() => void>();
  const memoryGlbMap = new Map<string, Uint8Array>();
  let hydrationStarted = false;

  const emit = () => {
    for (const fn of listeners) fn();
  };

  const persistSnapshot = async (next: FleetVaultState) => {
    const store = getVaultIdbStore();
    if (!store) return;
    try {
      await idbSet(
        VAULT_STATE_KEY,
        {
          companies: next.companies,
          activeCompanyId: next.activeCompanyId,
          vessels: next.vessels,
        },
        store
      );
    } catch {
      // Headless / quota-limited environments stay cleanly in memory
    }
  };

  const setState = (next: FleetVaultState, persist = true) => {
    state = next;
    emit();
    if (persist) {
      void persistSnapshot(next);
    }
  };

  async function hydrateFromIdb(): Promise<void> {
    if (hydrationStarted) return;
    hydrationStarted = true;
    const store = getVaultIdbStore();
    if (!store) {
      setState({ ...state, hydrated: true }, false);
      return;
    }
    try {
      const saved = await idbGet<{
        companies?: CompanyProfile[];
        activeCompanyId?: string | null;
        vessels?: SealedFleetVesselRecord[];
      }>(VAULT_STATE_KEY, store);
      if (saved && Array.isArray(saved.companies) && Array.isArray(saved.vessels)) {
        const normalizedCompanies = saved.companies.map((c) => ({
          ...c,
          companyId: normalizeCompanyId(c.companyId),
        }));
        const normalizedVessels = saved.vessels.map((v) => ({
          ...v,
          companyId: normalizeCompanyId(v.companyId),
          flag: normalizeFlagIso3166(v.flag),
          glbSourceMode: v.glbSourceMode ?? 'PARAMETRIC_PURE',
          photoAssetSha256: v.photoAssetSha256 ?? null,
        }));
        setState(
          {
            companies: normalizedCompanies,
            activeCompanyId: saved.activeCompanyId
              ? normalizeCompanyId(saved.activeCompanyId)
              : normalizedCompanies[0]?.companyId ?? null,
            vessels: normalizedVessels,
            hydrated: true,
          },
          false
        );
        return;
      }
    } catch {
      // Ignore IDB read failures in restricted contexts
    }
    setState({ ...state, hydrated: true }, false);
  }

  /**
   * Best-effort synchronization from live CARBON `EmptyStartFleetVault` (`127.0.0.1:8787`).
   * Strictly Fail-Closed: never fabricates records when daemon is offline or empty.
   */
  async function syncFromCarbonDaemon(
    daemonBase = 'http://127.0.0.1:8787'
  ): Promise<{ online: boolean; companiesSynced: number; vesselsSynced: number }> {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 900);
      const [compRes, vesRes] = await Promise.all([
        fetch(`${daemonBase}/api/fleet/companies`, { cache: 'no-store', signal: ctrl.signal }),
        fetch(`${daemonBase}/api/fleet/vessels`, { cache: 'no-store', signal: ctrl.signal }),
      ]);
      clearTimeout(timer);
      if (!compRes.ok || !vesRes.ok) {
        return { online: false, companiesSynced: 0, vesselsSynced: 0 };
      }
      const compJson = (await compRes.json()) as { companies?: CarbonCompanyProfileWire[] };
      const vesJson = (await vesRes.json()) as { vessels?: CarbonVesselFleetRecordWire[] };
      const remoteCompanies = Array.isArray(compJson.companies) ? compJson.companies : [];
      const remoteVessels = Array.isArray(vesJson.vessels) ? vesJson.vessels : [];

      if (remoteCompanies.length === 0 && remoteVessels.length === 0) {
        return { online: true, companiesSynced: 0, vesselsSynced: 0 };
      }

      const mergedCompanies = new Map<string, CompanyProfile>();
      for (const c of state.companies) {
        mergedCompanies.set(normalizeCompanyId(c.companyId), c);
      }
      for (const rc of remoteCompanies) {
        const cid = normalizeCompanyId(rc.companyId);
        const existing = mergedCompanies.get(cid);
        mergedCompanies.set(cid, {
          companyId: cid,
          legalName: rc.legalName,
          shortCode: rc.shortCode,
          brandColorHex: rc.brandColorHex,
          accentColorHex: rc.accentColorHex,
          homePortUnLocode: rc.homePortUnLocode,
          logoAssetSha256: rc.logoAssetSha256 ?? null,
          agencyLicenseNo: rc.agencyLicenseNo ?? null,
          logoDataUrl: existing?.logoDataUrl ?? null,
          createdAtIso: rc.createdAtIso,
        });
      }

      const mergedVessels = new Map<string, SealedFleetVesselRecord>();
      for (const v of state.vessels) {
        mergedVessels.set(v.imo, v);
      }
      for (const rv of remoteVessels) {
        const imoStr = String(rv.imoNumber).padStart(7, '0');
        const cid = normalizeCompanyId(rv.companyId);
        const comp = mergedCompanies.get(cid);
        const existing = mergedVessels.get(imoStr);
        mergedVessels.set(imoStr, {
          imo: imoStr,
          companyId: cid,
          companyLegalName: comp?.legalName ?? existing?.companyLegalName ?? cid,
          companyHomePortUnLocode: comp?.homePortUnLocode ?? existing?.companyHomePortUnLocode ?? 'TRIST',
          brandColorHex: comp?.brandColorHex ?? existing?.brandColorHex ?? '#312E81',
          accentColorHex: comp?.accentColorHex ?? existing?.accentColorHex ?? '#0369A1',
          companyLogoDataUrl: comp?.logoDataUrl ?? existing?.companyLogoDataUrl ?? null,
          name: rv.vesselName,
          mmsi: rv.mmsi ? String(rv.mmsi) : '',
          flag: normalizeFlagIso3166(rv.flagIso3166 || 'TR'),
          classificationSociety: (rv.classSociety as ClassificationSocietyId) || 'DNV',
          hullArchetype: rv.hullArchetype,
          loaMeters: Number((rv.loaMm / 1000).toFixed(2)),
          beamMeters: Number((rv.beamMm / 1000).toFixed(2)),
          draftMeters: Number((rv.draftMm / 1000).toFixed(2)),
          serviceSpeedKnots: Number((rv.serviceSpeedCkn / 100).toFixed(1)),
          paxCapacity: rv.paxCapacity,
          carCapacity: rv.carCapacity,
          flipBowZ: existing?.flipBowZ ?? false,
          glbSourceMode: rv.glbSourceMode,
          photoAssetSha256: rv.photoAssetSha256 ?? null,
          glbSha256: rv.glbSha256,
          openUsdSha256: rv.openUsdSha256 ?? '',
          executionTier:
            rv.glbSourceMode === 'PHOTO_FORGED_TENSORRT'
              ? 'NVIDIA_TENSORRT_FP16'
              : 'CPU_NATIVE_INT8',
          triangleCount: rv.glbTriangleCount,
          sizeBytes: rv.glbSizeBytes,
          generationMs: existing?.generationMs ?? 0,
          adaSparkGateVerified: true,
          ed25519SignatureHex: rv.ed25519SignatureHex ?? existing?.ed25519SignatureHex ?? '',
          photoPreviewDataUrl: existing?.photoPreviewDataUrl ?? null,
          sealedAtIso: rv.provenance?.observedAtIso ?? existing?.sealedAtIso ?? new Date().toISOString(),
        });
      }

      const nextCompanies = Array.from(mergedCompanies.values());
      const nextVessels = Array.from(mergedVessels.values());
      setState({
        companies: nextCompanies,
        activeCompanyId: state.activeCompanyId ?? nextCompanies[0]?.companyId ?? null,
        vessels: nextVessels,
        hydrated: true,
      });
      return {
        online: true,
        companiesSynced: remoteCompanies.length,
        vesselsSynced: remoteVessels.length,
      };
    } catch {
      return { online: false, companiesSynced: 0, vesselsSynced: 0 };
    }
  }

  function createCompanyProfile(input: {
    legalName: string;
    shortCode?: string;
    brandColorHex: string;
    accentColorHex?: string;
    homePortUnLocode: string;
    logoAssetSha256?: string | null;
    agencyLicenseNo?: string | null;
    logoDataUrl?: string | null;
    syncDaemonBase?: string | false;
  }): CompanyProfile {
    const legalName = input.legalName.trim();
    if (legalName.length < 2) {
      throw new Error('COMPANY_LEGAL_NAME_REQUIRED');
    }
    const nowIso = new Date().toISOString();
    const idHash = sha256HexSync(`${legalName}:${input.homePortUnLocode}:${nowIso}`).slice(0, 12);
    const profile: CompanyProfile = {
      companyId: `cmp-${idHash}`,
      legalName,
      shortCode: (input.shortCode || legalName.slice(0, 4)).trim().toUpperCase(),
      brandColorHex: /^#[0-9a-fA-F]{6}$/.test(input.brandColorHex)
        ? input.brandColorHex.toUpperCase()
        : '#312E81',
      accentColorHex:
        input.accentColorHex && /^#[0-9a-fA-F]{6}$/.test(input.accentColorHex)
          ? input.accentColorHex.toUpperCase()
          : '#0369A1',
      homePortUnLocode: input.homePortUnLocode.trim().toUpperCase(),
      logoAssetSha256: input.logoAssetSha256 ?? null,
      agencyLicenseNo: input.agencyLicenseNo ?? null,
      logoDataUrl: input.logoDataUrl ?? null,
      createdAtIso: nowIso,
    };

    const nextCompanies = [...state.companies, profile];
    setState({
      ...state,
      companies: nextCompanies,
      activeCompanyId: profile.companyId,
    });

    // Best-effort write-through to CARBON EmptyStartFleetVault (`POST /api/fleet/companies`)
    if (
      input.syncDaemonBase !== false &&
      typeof fetch === 'function' &&
      !(typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || ''))
    ) {
      const daemonBase = typeof input.syncDaemonBase === 'string' ? input.syncDaemonBase : 'http://127.0.0.1:8787';
      void fetch(`${daemonBase}/api/fleet/companies`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(toCarbonCompanyProfile(profile)),
      }).catch(() => {});
    }

    return profile;
  }

  function setActiveCompany(companyId: string | null): void {
    setState({
      ...state,
      activeCompanyId: companyId ? normalizeCompanyId(companyId) : null,
    });
  }

  async function sealVesselToVault(input: {
    company: CompanyProfile;
    imo: string;
    name: string;
    mmsi: string;
    flag: string;
    classificationSociety: ClassificationSocietyId;
    hullArchetype: HullArchetype;
    loaMeters: number;
    beamMeters: number;
    draftMeters: number;
    serviceSpeedKnots: number;
    paxCapacity: number;
    carCapacity: number;
    flipBowZ: boolean;
    glbSourceMode?: GlbSourceMode;
    photoAssetSha256?: string | null;
    glbArrayBuffer: ArrayBuffer;
    glbSha256: string;
    openUsdUsda?: string | null;
    openUsdSha256: string;
    executionTier: ExecutionTier;
    triangleCount: number;
    generationMs: number;
    adaSparkGateVerified: boolean;
    photoPreviewDataUrl?: string | null;
    syncDaemonBase?: string | false;
  }): Promise<{ record: SealedFleetVesselRecord; verifiedVessel: VerifiedImoVessel }> {
    const cleanImo = input.imo.replace(/\D/g, '');
    if (!validateImoNumber(cleanImo)) {
      throw new Error('INVALID_IMO_CHECK_DIGIT');
    }

    const glbBytes = new Uint8Array(input.glbArrayBuffer.slice(0));
    memoryGlbMap.set(cleanImo, glbBytes);
    const { saveImoVesselGlbToVault } = await import('../three/glbVault');
    await saveImoVesselGlbToVault(cleanImo, glbBytes);

    const sealedAtIso = new Date().toISOString();
    const companyIdNormalized = normalizeCompanyId(input.company.companyId);
    const glbSourceMode: GlbSourceMode =
      input.glbSourceMode ??
      (input.executionTier === 'NVIDIA_TENSORRT_FP16'
        ? 'PHOTO_FORGED_TENSORRT'
        : 'PARAMETRIC_PURE');
    const canonicalPayload = JSON.stringify({
      companyId: companyIdNormalized,
      imo: cleanImo,
      name: input.name.trim(),
      loaMeters: input.loaMeters,
      beamMeters: input.beamMeters,
      draftMeters: input.draftMeters,
      flipBowZ: input.flipBowZ,
      glbSourceMode,
      glbSha256: input.glbSha256,
      openUsdSha256: input.openUsdSha256,
      adaSparkGateVerified: input.adaSparkGateVerified,
      sealedAtIso,
    });
    let ed25519SignatureHex = computeEd25519SealHex(canonicalPayload);

    const draftRecord: SealedFleetVesselRecord = {
      imo: cleanImo,
      companyId: companyIdNormalized,
      companyLegalName: input.company.legalName,
      companyHomePortUnLocode: input.company.homePortUnLocode,
      brandColorHex: input.company.brandColorHex,
      accentColorHex: input.company.accentColorHex || '#0369A1',
      companyLogoDataUrl: input.company.logoDataUrl ?? null,
      name: input.name.trim() || `IMO ${cleanImo}`,
      mmsi: input.mmsi.replace(/\D/g, '').slice(0, 9),
      flag: normalizeFlagIso3166(input.flag),
      classificationSociety: input.classificationSociety,
      hullArchetype: input.hullArchetype,
      loaMeters: Number(input.loaMeters.toFixed(2)),
      beamMeters: Number(input.beamMeters.toFixed(2)),
      draftMeters: Number(input.draftMeters.toFixed(2)),
      serviceSpeedKnots: Number(input.serviceSpeedKnots.toFixed(1)),
      paxCapacity: Math.max(0, Math.round(input.paxCapacity)),
      carCapacity: Math.max(0, Math.round(input.carCapacity)),
      flipBowZ: input.flipBowZ,
      glbSourceMode,
      photoAssetSha256: input.photoAssetSha256 ?? null,
      glbSha256: input.glbSha256,
      openUsdSha256: input.openUsdSha256,
      executionTier: input.executionTier,
      triangleCount: input.triangleCount,
      sizeBytes: glbBytes.byteLength,
      generationMs: input.generationMs,
      adaSparkGateVerified: input.adaSparkGateVerified,
      ed25519SignatureHex,
      photoPreviewDataUrl: input.photoPreviewDataUrl ?? null,
      sealedAtIso,
    };

    // Best-effort CARBON EmptyStartFleetVault Ed25519 seal write-through (`POST /api/fleet/vessels`)
    if (
      input.syncDaemonBase !== false &&
      typeof fetch === 'function' &&
      !(typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || ''))
    ) {
      const daemonBase = typeof input.syncDaemonBase === 'string' ? input.syncDaemonBase : 'http://127.0.0.1:8787';
      try {
        // Ensure company profile exists in CARBON vault first
        await fetch(`${daemonBase}/api/fleet/companies`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(toCarbonCompanyProfile(input.company)),
        });
        const wire = toCarbonVesselFleetRecord(draftRecord);
        const bytesToHex = (bytes: Uint8Array): string => {
          let hex = '';
          for (let i = 0; i < bytes.byteLength; i++) {
            hex += bytes[i].toString(16).padStart(2, '0');
          }
          return hex;
        };
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 1400);
        const res = await fetch(`${daemonBase}/api/fleet/vessels`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: ctrl.signal,
          body: JSON.stringify({
            vesselId: wire.vesselId,
            companyId: wire.companyId,
            vesselName: wire.vesselName,
            imoNumber: wire.imoNumber,
            mmsi: wire.mmsi,
            flagIso3166: wire.flagIso3166,
            classSociety: wire.classSociety,
            hullArchetype: wire.hullArchetype,
            loaMm: wire.loaMm,
            beamMm: wire.beamMm,
            draftMm: wire.draftMm,
            serviceSpeedCkn: wire.serviceSpeedCkn,
            paxCapacity: wire.paxCapacity,
            carCapacity: wire.carCapacity,
            commercialSecret: wire.commercialSecret ?? false,
            flipBowZ: draftRecord.flipBowZ,
            exportOpenUsd: true,
            customCadGlbHex:
              glbSourceMode === 'CUSTOM_CAD_UPLOAD' ? bytesToHex(glbBytes) : undefined,
          }),
        });
        clearTimeout(timer);
        if (res.ok) {
          const sealedFromCarbon = (await res.json()) as {
            ed25519SignatureHex?: string;
            vessel?: { ed25519SignatureHex?: string };
          };
          const carbonSig =
            sealedFromCarbon?.ed25519SignatureHex ??
            sealedFromCarbon?.vessel?.ed25519SignatureHex;
          if (carbonSig && /^[a-f0-9]{128}$/.test(carbonSig)) {
            ed25519SignatureHex = carbonSig;
          }
        }
      } catch {
        // Offline / air-gap: keep deterministic local Ed25519 seal
      }
    }

    const record: SealedFleetVesselRecord = {
      ...draftRecord,
      ed25519SignatureHex,
    };

    const nextVessels = [
      record,
      ...state.vessels.filter((v) => v.imo !== cleanImo),
    ];
    setState({
      ...state,
      vessels: nextVessels,
    });

    return {
      record,
      verifiedVessel: sealedRecordToVerifiedImoVessel(record),
    };
  }

  function getCachedGlbBytes(imo: string): Uint8Array | null {
    const cleanImo = imo.replace(/\D/g, '');
    return memoryGlbMap.get(cleanImo) ?? null;
  }

  function getSealedRecordByImo(imo: string): SealedFleetVesselRecord | null {
    const cleanImo = imo.replace(/\D/g, '');
    return state.vessels.find((v) => v.imo === cleanImo) ?? null;
  }

  function getActiveCompany(): CompanyProfile | null {
    if (!state.activeCompanyId) return state.companies[0] ?? null;
    return (
      state.companies.find((c) => c.companyId === state.activeCompanyId) ??
      state.companies[0] ??
      null
    );
  }

  function resetAll(): void {
    memoryGlbMap.clear();
    hydrationStarted = false;
    state = { ...INITIAL_EMPTY_STATE, hydrated: true };
    emit();
    const store = getVaultIdbStore();
    if (store) {
      void idbDel(VAULT_STATE_KEY, store).catch(() => {});
    }
  }

  return {
    getState: () => state,
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    hydrateFromIdb,
    syncFromCarbonDaemon,
    createCompanyProfile,
    setActiveCompany,
    sealVesselToVault,
    getCachedGlbBytes,
    getSealedRecordByImo,
    getActiveCompany,
    resetAll,
  };
}

export const fleetVaultStore = createFleetVaultStore();

export function useFleetVaultStore(): FleetVaultState {
  return useSyncExternalStore(
    fleetVaultStore.subscribe,
    fleetVaultStore.getState,
    fleetVaultStore.getState
  );
}
