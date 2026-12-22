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
import { vesselCategoryFromShipTypeText } from '../domain/onboarding/shipTypeText';
import { validateImoNumber } from './imoVesselsRegistry';
import { sha256HexSync } from '../core/provenance';
import { resolveDaemonAuthHeaders } from '../core/daemonBridgeClient';
import { carbonDaemonStore } from '../modules/carbonDaemonStore';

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
  /** Null when neither a source nor the user named it. */
  readonly classificationSociety: ClassificationSocietyId | null;
  readonly hullArchetype: HullArchetype;
  /** Ship type as a registry wrote it; null when nobody knows it; absent when the user picked the hull type. */
  readonly shipTypeText?: string | null;
  readonly loaMeters: number;
  readonly beamMeters: number;
  readonly draftMeters: number;
  /** 0 when unknown. */
  readonly serviceSpeedKnots: number;
  /** Absent or null when unknown (records sealed before these were kept have neither). */
  readonly yearBuilt?: number | null;
  readonly grossTonnage?: number | null;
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
 * Normalizes an ISO 3166-1 alpha-2 maritime flag code (`^[A-Z]{2}$`); empty when it is not known.
 */
export function normalizeFlagIso3166(raw: string): string {
  const clean = raw.trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2);
  return clean.length === 2 ? clean : '';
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
  if (!rec.classificationSociety) throw new Error('VESSEL_CLASS_UNKNOWN');
  if (!normalizeFlagIso3166(rec.flag)) throw new Error('VESSEL_FLAG_UNKNOWN');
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

/** Legacy (exportable JWK) device key slot, migrated and removed on first use. */
const VAULT_ED25519_KEYPAIR_KEY = 'ed25519_device_jwk_v1';
const VAULT_ED25519_CRYPTOKEY_KEY = 'ed25519_device_cryptokey_v2';
let cachedEd25519KeyPairPromise: Promise<LocalEd25519KeyPair> | null = null;

function uint8ToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToUint8(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.byteLength; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function decodeDataUrlBytes(dataUrl?: string | null): Uint8Array | null {
  if (!dataUrl || !dataUrl.startsWith('data:')) return null;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return null;
  const meta = dataUrl.slice(0, commaIdx);
  const body = dataUrl.slice(commaIdx + 1);
  if (!meta.includes(';base64') || !body) return null;
  try {
    if (typeof atob === 'function') {
      const bin = atob(body);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    const bufCtor = (globalThis as { Buffer?: { from(s: string, enc: string): Uint8Array } }).Buffer;
    if (bufCtor) {
      return new Uint8Array(bufCtor.from(body, 'base64'));
    }
  } catch {
    return null;
  }
  return null;
}

type LocalEd25519KeyPair = {
  privateKey: CryptoKey;
  publicKey: CryptoKey;
  publicKeyHex: string;
};

function isStoredCryptoKeyPair(value: unknown): value is LocalEd25519KeyPair {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<LocalEd25519KeyPair>;
  return (
    typeof CryptoKey !== 'undefined' &&
    v.privateKey instanceof CryptoKey &&
    v.publicKey instanceof CryptoKey &&
    typeof v.publicKeyHex === 'string' &&
    /^[a-f0-9]{64}$/.test(v.publicKeyHex)
  );
}

export interface Ed25519KeyKvAdapter {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
}

/**
 * Loads, migrates (from legacy exportable JWK), or generates a non-extractable WebCrypto Ed25519
 * device signing keypair using the provided KV storage adapter.
 */
export async function resolveOrMigrateEd25519DeviceKeyPair(
  kv: Ed25519KeyKvAdapter | null
): Promise<LocalEd25519KeyPair> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('WEBCRYPTO_SUBTLE_UNAVAILABLE_FOR_ED25519');
  }

  const persist = async (pair: LocalEd25519KeyPair): Promise<boolean> => {
    if (!kv) return false;
    try {
      await kv.set(VAULT_ED25519_CRYPTOKEY_KEY, pair);
      return true;
    } catch {
      // In-memory keypair stays active in restricted IDB contexts
      return false;
    }
  };

  if (kv) {
    try {
      const current = await kv.get<unknown>(VAULT_ED25519_CRYPTOKEY_KEY);
      if (isStoredCryptoKeyPair(current)) {
        return current;
      }
    } catch {
      // Fall through to legacy migration / regeneration
    }

    try {
      const legacy = await kv.get<{ privateJwk: JsonWebKey; publicJwk: JsonWebKey }>(
        VAULT_ED25519_KEYPAIR_KEY
      );
      if (legacy?.privateJwk && legacy?.publicJwk) {
        const privateKey = await subtle.importKey(
          'jwk',
          legacy.privateJwk,
          { name: 'Ed25519' },
          false,
          ['sign']
        );
        const publicKey = await subtle.importKey(
          'jwk',
          legacy.publicJwk,
          { name: 'Ed25519' },
          true,
          ['verify']
        );
        const rawPub = new Uint8Array(await subtle.exportKey('raw', publicKey));
        const migrated = { privateKey, publicKey, publicKeyHex: uint8ToHex(rawPub) };
        if (await persist(migrated)) {
          try {
            await kv.del(VAULT_ED25519_KEYPAIR_KEY);
          } catch {
            // Legacy copy is removed on a later start
          }
        }
        return migrated;
      }
    } catch {
      // Regenerate fresh device Ed25519 keypair below
    }
  }

  const generated = (await subtle.generateKey({ name: 'Ed25519' }, false, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  const rawPub = new Uint8Array(await subtle.exportKey('raw', generated.publicKey));
  const pair = {
    privateKey: generated.privateKey,
    publicKey: generated.publicKey,
    publicKeyHex: uint8ToHex(rawPub),
  };
  await persist(pair);
  return pair;
}

/**
 * Device signing key. The private key is a non-extractable `CryptoKey`: IndexedDB keeps the
 * key object itself, so page scripts can sign with it but can never read the key bytes out.
 * Keys saved by older builds as exportable JWK are moved to this form on first use.
 */
async function getOrCreateLocalEd25519KeyPair(): Promise<LocalEd25519KeyPair> {
  if (cachedEd25519KeyPairPromise) return cachedEd25519KeyPairPromise;
  cachedEd25519KeyPairPromise = (async () => {
    const store = getVaultIdbStore();
    const adapter: Ed25519KeyKvAdapter | null = store
      ? {
          get: <T,>(k: string) => idbGet<T>(k, store),
          set: (k: string, v: unknown) => idbSet(k, v, store),
          del: (k: string) => idbDel(k, store),
        }
      : null;
    return resolveOrMigrateEd25519DeviceKeyPair(adapter);
  })();
  return cachedEd25519KeyPairPromise;
}

/**
 * Signs a canonical UTF-8 payload with a genuine RFC 8032 WebCrypto Ed25519 private key (`crypto.subtle.sign('Ed25519', ...)`).
 */
export async function signPayloadEd25519WebCrypto(
  canonicalPayload: string
): Promise<{ signatureHex: string; publicKeyHex: string }> {
  const { privateKey, publicKeyHex } = await getOrCreateLocalEd25519KeyPair();
  const payloadBytes = new TextEncoder().encode(canonicalPayload);
  const sigBuf = await globalThis.crypto.subtle.sign({ name: 'Ed25519' }, privateKey, payloadBytes);
  return {
    signatureHex: uint8ToHex(new Uint8Array(sigBuf)),
    publicKeyHex,
  };
}

/**
 * Verifies a 64-byte (128-hex-char) RFC 8032 Ed25519 signature via WebCrypto (`crypto.subtle.verify('Ed25519', ...)`).
 */
export async function verifyEd25519SealWebCrypto(
  canonicalPayload: string,
  signatureHex: string,
  publicKeyHex?: string
): Promise<boolean> {
  try {
    if (!/^[a-f0-9]{128}$/i.test(signatureHex)) return false;
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return false;
    const pubKey = publicKeyHex
      ? await subtle.importKey('raw', hexToUint8(publicKeyHex) as BufferSource, { name: 'Ed25519' }, false, [
          'verify',
        ])
      : (await getOrCreateLocalEd25519KeyPair()).publicKey;
    return await subtle.verify(
      { name: 'Ed25519' },
      pubKey,
      hexToUint8(signatureHex) as BufferSource,
      new TextEncoder().encode(canonicalPayload) as BufferSource
    );
  } catch {
    return false;
  }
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
  return {
    imo: rec.imo,
    mmsi: rec.mmsi || '—',
    name: rec.name,
    operator: rec.companyLegalName || '—',
    flag: rec.flag || '—',
    vesselClassLabel:
      rec.shipTypeText === undefined ? rec.hullArchetype.replace(/_/g, ' ') : rec.shipTypeText ?? '—',
    shipTypeUnknown: rec.shipTypeText === null,
    hullType: vesselCategoryFromShipTypeText(rec.shipTypeText) ?? hullArchetypeToVesselCategory(rec.hullArchetype),
    // Same convention as mapApiVesselToVerifiedImoVessel: 0 or a dash when no source gives the value.
    yearBuilt: rec.yearBuilt ?? 0,
    builder: '—',
    loaMeters: rec.loaMeters,
    beamMeters: rec.beamMeters,
    draftMeters: rec.draftMeters,
    airDraftMeters: 0,
    grossTonnage: rec.grossTonnage ?? 0,
    serviceSpeedKnots: rec.serviceSpeedKnots,
    maxSpeedKnots: 0,
    paxCapacity: rec.paxCapacity,
    carCapacity: rec.carCapacity,
    propulsionSummary: '—',
    mainEngineKw: 0,
    fuelBurnKgPerHourAtService: 0,
    classificationSociety: rec.classificationSociety,
    hasVerifiedParticulars: rec.loaMeters > 0 && rec.beamMeters > 0,
    photoUrl: rec.photoPreviewDataUrl || '',
    photoSha256: rec.glbSha256,
    photoRegistry: 'USER_VAULT',
    photoAttribution: [rec.companyLegalName, 'USER_VAULT', `IMO ${rec.imo}`].filter(Boolean).join(' · '),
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
    const isRealBrowser =
      typeof window !== 'undefined' &&
      typeof navigator !== 'undefined' &&
      !/jsdom/i.test(navigator.userAgent || '');
    if (
      isRealBrowser &&
      daemonBase === 'http://127.0.0.1:8787' &&
      (!carbonDaemonStore.getState().connected ||
        Object.keys(resolveDaemonAuthHeaders()).length === 0)
    ) {
      return { online: false, companiesSynced: 0, vesselsSynced: 0 };
    }
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 900);
      const authHeaders = resolveDaemonAuthHeaders();
      const [compRes, vesRes] = await Promise.all([
        fetch(`${daemonBase}/api/fleet/companies`, {
          cache: 'no-store',
          headers: authHeaders,
          signal: ctrl.signal,
        }),
        fetch(`${daemonBase}/api/fleet/vessels`, {
          cache: 'no-store',
          headers: authHeaders,
          signal: ctrl.signal,
        }),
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
          flag: normalizeFlagIso3166(rv.flagIso3166 ?? ''),
          classificationSociety: (rv.classSociety as ClassificationSocietyId) || null,
          hullArchetype: rv.hullArchetype,
          loaMeters: Number((rv.loaMm / 1000).toFixed(2)),
          beamMeters: Number((rv.beamMm / 1000).toFixed(2)),
          draftMeters: Number((rv.draftMm / 1000).toFixed(2)),
          serviceSpeedKnots: Number((rv.serviceSpeedCkn / 100).toFixed(1)),
          yearBuilt: existing?.yearBuilt ?? null,
          grossTonnage: existing?.grossTonnage ?? null,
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
        headers: {
          'Content-Type': 'application/json',
          ...resolveDaemonAuthHeaders(),
        },
        body: JSON.stringify(toCarbonCompanyProfile(profile)),
      }).catch(() => {});
    }

    return profile;
  }

  /**
   * Mirror a server-side company profile (company ecosystem, D1) into the local vault so the
   * forge, studio scene and exports use the same company id, name, colours and logo.
   */
  function upsertCompanyProfile(profile: CompanyProfile): CompanyProfile {
    const normalized: CompanyProfile = { ...profile, companyId: normalizeCompanyId(profile.companyId) };
    const exists = state.companies.some((c) => c.companyId === normalized.companyId);
    setState({
      ...state,
      companies: exists
        ? state.companies.map((c) => (c.companyId === normalized.companyId ? { ...c, ...normalized } : c))
        : [...state.companies, normalized],
      activeCompanyId: normalized.companyId,
    });
    return normalized;
  }

  function setActiveCompany(companyId: string | null): void {
    setState({
      ...state,
      activeCompanyId: companyId ? normalizeCompanyId(companyId) : null,
    });
  }

  function updateCompanyLogo(companyId: string, logoDataUrl: string): void {
    const normId = normalizeCompanyId(companyId);
    const updated = state.companies.map((c) =>
      c.companyId === normId ? { ...c, logoDataUrl } : c
    );
    setState({
      ...state,
      companies: updated,
    });
  }

  async function sealVesselToVault(input: {
    company: CompanyProfile;
    imo: string;
    name: string;
    mmsi: string;
    flag: string;
    classificationSociety: ClassificationSocietyId | null;
    hullArchetype: HullArchetype;
    shipTypeText?: string | null;
    loaMeters: number;
    beamMeters: number;
    draftMeters: number;
    /** 0 when unknown. */
    serviceSpeedKnots: number;
    yearBuilt?: number | null;
    grossTonnage?: number | null;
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
    photoBytes?: Uint8Array | null;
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
    const localSeal = await signPayloadEd25519WebCrypto(canonicalPayload);
    let ed25519SignatureHex = localSeal.signatureHex;
    let finalGlbSha256 = input.glbSha256;
    let finalOpenUsdSha256 = input.openUsdSha256;
    let finalTriangleCount = input.triangleCount;
    let finalSizeBytes = glbBytes.byteLength;
    let finalGlbSourceMode = glbSourceMode;

    const previous = state.vessels.find((v) => v.imo === cleanImo);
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
      shipTypeText: input.shipTypeText,
      loaMeters: Number(input.loaMeters.toFixed(2)),
      beamMeters: Number(input.beamMeters.toFixed(2)),
      draftMeters: Number(input.draftMeters.toFixed(2)),
      serviceSpeedKnots: Number(input.serviceSpeedKnots.toFixed(1)),
      yearBuilt: input.yearBuilt ?? previous?.yearBuilt ?? null,
      grossTonnage: input.grossTonnage ?? previous?.grossTonnage ?? null,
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
    // Its record requires a class and a speed, so a ship without them stays in the local vault only.
    if (
      draftRecord.classificationSociety !== null &&
      draftRecord.serviceSpeedKnots > 0 &&
      input.syncDaemonBase !== false &&
      typeof fetch === 'function' &&
      !(typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || ''))
    ) {
      const daemonBase = typeof input.syncDaemonBase === 'string' ? input.syncDaemonBase : 'http://127.0.0.1:8787';
      try {
        const authHeaders = resolveDaemonAuthHeaders();
        // Ensure company profile exists in CARBON vault first
        await fetch(`${daemonBase}/api/fleet/companies`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify(toCarbonCompanyProfile(input.company)),
        });
        const wire = toCarbonVesselFleetRecord(draftRecord);
        const deterministicPhotoBytes =
          input.photoBytes ?? decodeDataUrlBytes(input.photoPreviewDataUrl);
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 1400);
        const res = await fetch(`${daemonBase}/api/fleet/vessels`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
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
            photoHex:
              deterministicPhotoBytes && deterministicPhotoBytes.byteLength > 0
                ? uint8ToHex(deterministicPhotoBytes)
                : undefined,
            customCadGlbHex:
              glbSourceMode === 'CUSTOM_CAD_UPLOAD' ? uint8ToHex(glbBytes) : undefined,
          }),
        });
        clearTimeout(timer);
        if (res.ok) {
          const sealedFromCarbon = (await res.json()) as {
            glbSha256?: string;
            openUsdSha256?: string | null;
            glbTriangleCount?: number;
            glbSizeBytes?: number;
            glbSourceMode?: GlbSourceMode;
            ed25519SignatureHex?: string;
            vessel?: {
              glbSha256?: string;
              openUsdSha256?: string | null;
              glbTriangleCount?: number;
              glbSizeBytes?: number;
              glbSourceMode?: GlbSourceMode;
              ed25519SignatureHex?: string;
            };
          };
          const carbonRec = sealedFromCarbon?.vessel ?? sealedFromCarbon;
          const carbonSig = carbonRec?.ed25519SignatureHex;
          if (carbonSig && /^[a-f0-9]{128}$/.test(carbonSig)) {
            ed25519SignatureHex = carbonSig;
          }
          if (carbonRec?.glbSha256 && /^[a-f0-9]{64}$/.test(carbonRec.glbSha256)) {
            finalGlbSha256 = carbonRec.glbSha256;
            if (typeof carbonRec.openUsdSha256 === 'string' && /^[a-f0-9]{64}$/.test(carbonRec.openUsdSha256)) {
              finalOpenUsdSha256 = carbonRec.openUsdSha256;
            }
            if (typeof carbonRec.glbTriangleCount === 'number' && carbonRec.glbTriangleCount > 0) {
              finalTriangleCount = carbonRec.glbTriangleCount;
            }
            if (typeof carbonRec.glbSizeBytes === 'number' && carbonRec.glbSizeBytes > 12) {
              finalSizeBytes = carbonRec.glbSizeBytes;
            }
            if (carbonRec.glbSourceMode) {
              finalGlbSourceMode = carbonRec.glbSourceMode;
            }
            // Pull the exact daemon-sealed .glb binary when hashes differ so client & daemon have 1:1 SHA-256 parity
            if (finalGlbSha256 !== input.glbSha256) {
              try {
                const glbRes = await fetch(`${daemonBase}/api/fleet/models/${wire.imoNumber}.glb`, {
                  headers: authHeaders,
                });
                if (glbRes.ok) {
                  const syncedGlb = new Uint8Array(await glbRes.arrayBuffer());
                  if (syncedGlb.byteLength > 12) {
                    memoryGlbMap.set(cleanImo, syncedGlb);
                    await saveImoVesselGlbToVault(cleanImo, syncedGlb);
                    finalSizeBytes = syncedGlb.byteLength;
                  }
                }
              } catch {
                // Keep existing buffer if model asset fetch fails
              }
            }
          }
        }
      } catch {
        // Offline / air-gap: keep genuine WebCrypto Ed25519 local seal
      }
    }

    const record: SealedFleetVesselRecord = {
      ...draftRecord,
      glbSha256: finalGlbSha256,
      openUsdSha256: finalOpenUsdSha256,
      triangleCount: finalTriangleCount,
      sizeBytes: finalSizeBytes,
      glbSourceMode: finalGlbSourceMode,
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
    upsertCompanyProfile,
    setActiveCompany,
    updateCompanyLogo,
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
