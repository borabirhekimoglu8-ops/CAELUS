/**
 * CAELUS OS — Yerel Şifreli Varlık Kayıt Defteri (LocalEntityRegistry)
 *
 * Sıfır-Sahtelik Anayasası (ZERO_MOCK & ZERO_STALE_STATIC):
 *   • Üretim kodunda (`src/`) hiçbir sabit acente, rakip tarife, sertifika bitiş tarihi
 *     veya örnek tedarikçi dizisi gömülü değildir; başlangıç durumu tam boştur (`[]`).
 *   • Tüm kayıtlar kullanıcının yerel kasasından (`IndexedDB` + WebCrypto `AES-256-GCM` şifreli zarf)
 *     veya doğrulanmış içe aktarma hattından gelir ve `ProvenanceEnvelope<T>` ile mühürlenir.
 *   • Kayıt bulunmadığında sessiz uydurma yapılmaz; `{ status: 'MISSING_USER_DATA', items: [] }` döner.
 */
import { createStore, del, get, set, type UseStore } from 'idb-keyval';
import {
  canonicalSerialize,
  createProvenanceEnvelope,
  type ProvenanceEnvelope,
  type ProvenanceOrigin,
  type SimClock,
} from '../core/provenance';

export type RegistryDataStatus = 'OK' | 'MISSING_USER_DATA';

export interface RegistryQueryResult<T> {
  status: RegistryDataStatus;
  items: T[];
  envelopes: ProvenanceEnvelope<T>[];
}

export interface VaultCertificateRecord {
  certId: string;
  vesselImo?: string;
  issuedIso: string | null;
  expiryIso: string | null;
  certificateNumber?: string;
  issuingAuthority?: string;
}

export interface VaultSupplierQuoteRecord {
  id: string;
  labelTr: string;
  category:
    | 'bunkering'
    | 'towage'
    | 'mooring'
    | 'provisions'
    | 'agency'
    | 'class_survey'
    | 'shipyard'
    | 'spares';
  amount: number;
  currency: 'EUR' | 'TRY';
  paymentTermDays: number;
  leadTimeDays: number;
  qualityScore: number;
}

export interface VaultSupplierScorecardRecord {
  id: string;
  labelTr: string;
  category: VaultSupplierQuoteRecord['category'];
  onTimeDeliveryPct: number;
  qualityPct: number;
  priceVariancePct: number;
  incidentCount: number;
}

export interface VaultPortAgentRecord {
  id: string;
  unlocode: string;
  agencyName: string;
  registryBody:
    | 'IMEAK DTO & VDA'
    | 'IMEAK DTO'
    | 'YNANP (Hellenic Ministry of Maritime Affairs)'
    | 'Open Maritime Port Registry'
    | 'İMEAK DTO & VDA'
    | 'İMEAK DTO'
    | 'YNANP (Yunanistan Denizcilik Bakanlığı)'
    | 'Açık Harita Deniz Sicili';
  licenseCode: string;
  corporateDomain: string;
  quayAddress: string;
  phone: string;
  servicesTr: string[];
  isOfficialChamberMember: boolean;
  hasCorporateSslDomain: boolean;
  hasPhysicalQuayOffice: boolean;
  hasVisaManifestAuth: boolean;
  yearsActive: number;
}

export interface VaultCompetitorRecord {
  corridorKey: string;
  originUnlocode: string;
  destUnlocode: string;
  routeLabelTr: string;
  operatorName: string;
  vesselTypeTr: string;
  durationMinutes: number;
  oneWayAdultEur: number;
  sameDayReturnEur: number;
  openReturnEur: number;
  weeklyFrequency: number;
  notesTr: string;
}

export interface VaultTariffDocumentRecord {
  id: string;
  labelTr: string;
  filename: string;
  sourceFormat: 'screenshot_image' | 'pdf_brochure';
  rawText: string;
}

export interface VaultMeetingTranscriptRecord {
  id: string;
  labelTr: string;
  channel:
    | 'VHF Ch 16'
    | 'VHF Ch 12 (Port)'
    | 'Board Meeting'
    | 'Bridge Briefing'
    | 'VHF Ch 12 (Liman)'
    | 'Yönetim Kurulu Toplantısı'
    | 'Köprüüstü Brifingi';
  corridorCode: string;
  transcript: string;
}

interface EncryptedVaultBlob {
  v: 1;
  encrypted: boolean;
  ivBase64?: string;
  payload: string;
}

interface RegistryInternalStore {
  agents: ProvenanceEnvelope<VaultPortAgentRecord>[];
  competitors: ProvenanceEnvelope<VaultCompetitorRecord>[];
  certificates: Record<string, ProvenanceEnvelope<VaultCertificateRecord>>;
  supplierQuotes: ProvenanceEnvelope<VaultSupplierQuoteRecord>[];
  supplierScorecards: ProvenanceEnvelope<VaultSupplierScorecardRecord>[];
  tariffDocuments: ProvenanceEnvelope<VaultTariffDocumentRecord>[];
  meetingTranscripts: ProvenanceEnvelope<VaultMeetingTranscriptRecord>[];
}

const VAULT_IDB_DB = 'caelus_entity_vault_v1';
const VAULT_IDB_STORE = 'entities';
const VAULT_STATE_KEY = 'registry_snapshot_v1';

let idbStoreInstance: UseStore | null = null;

function getIdbStore(): UseStore | null {
  if (typeof indexedDB === 'undefined') return null;
  if (!idbStoreInstance) {
    try {
      idbStoreInstance = createStore(VAULT_IDB_DB, VAULT_IDB_STORE);
    } catch {
      idbStoreInstance = null;
    }
  }
  return idbStoreInstance;
}

function bytesToB64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function emptyStore(): RegistryInternalStore {
  return {
    agents: [],
    competitors: [],
    certificates: {},
    supplierQuotes: [],
    supplierScorecards: [],
    tariffDocuments: [],
    meetingTranscripts: [],
  };
}

export class LocalEntityRegistry {
  private state: RegistryInternalStore = emptyStore();
  private cryptoKey: CryptoKey | null = null;
  private readonly listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    for (const fn of this.listeners) {
      try {
        fn();
      } catch {
        // İzole abone hatası
      }
    }
  }

  /** Kasa şifrelemesi için WebCrypto AES-256-GCM anahtarı bağlar. */
  setEncryptionKey(key: CryptoKey | null): void {
    this.cryptoKey = key;
  }

  clear(): void {
    this.state = emptyStore();
    this.emit();
  }

  // ── Liman Acenteleri ──

  upsertPortAgents(
    records: readonly VaultPortAgentRecord[],
    meta: {
      observedAtIso: string;
      sourceUri?: string;
      origin?: ProvenanceOrigin;
      ttlSeconds?: number | null;
    }
  ): void {
    const byId = new Map(this.state.agents.map((e) => [e.value.id, e]));
    for (const rec of records) {
      byId.set(
        rec.id,
        createProvenanceEnvelope({
          value: rec,
          origin: meta.origin ?? 'USER_VAULT',
          sourceUri: meta.sourceUri ?? `caelus://vault/port-agent/${rec.id}`,
          observedAtIso: meta.observedAtIso,
          ttlSeconds: meta.ttlSeconds ?? null,
        })
      );
    }
    this.state.agents = [...byId.values()];
    this.emit();
  }

  queryPortAgents(unlocodes?: readonly string[], clock?: SimClock): RegistryQueryResult<VaultPortAgentRecord> {
    const filterSet = unlocodes?.length ? new Set(unlocodes.map((u) => u.toUpperCase())) : null;
    const matched = this.state.agents.filter((env) =>
      filterSet ? filterSet.has(env.value.unlocode.toUpperCase()) : true
    );
    const envelopes = clock
      ? matched.map((env) =>
          createProvenanceEnvelope({
            value: env.value,
            origin: env.origin,
            sourceUri: env.sourceUri,
            observedAtIso: env.observedAtIso,
            ttlSeconds: env.ttlSeconds,
            status: env.status,
            clock,
          })
        )
      : matched;
    return {
      status: envelopes.length > 0 ? 'OK' : 'MISSING_USER_DATA',
      items: envelopes.map((e) => e.value),
      envelopes,
    };
  }

  // ── Rakip Tarifeler ──

  upsertCompetitors(
    records: readonly VaultCompetitorRecord[],
    meta: {
      observedAtIso: string;
      sourceUri?: string;
      origin?: ProvenanceOrigin;
      ttlSeconds?: number | null;
    }
  ): void {
    const byKey = new Map(
      this.state.competitors.map((e) => [`${e.value.corridorKey}|${e.value.operatorName}`, e])
    );
    for (const rec of records) {
      byKey.set(
        `${rec.corridorKey}|${rec.operatorName}`,
        createProvenanceEnvelope({
          value: rec,
          origin: meta.origin ?? 'USER_VAULT',
          sourceUri: meta.sourceUri ?? `caelus://vault/competitor/${rec.corridorKey}/${encodeURIComponent(rec.operatorName)}`,
          observedAtIso: meta.observedAtIso,
          ttlSeconds: meta.ttlSeconds ?? 86_400 * 30,
        })
      );
    }
    this.state.competitors = [...byKey.values()];
    this.emit();
  }

  queryCompetitors(
    originCode?: string,
    destCode?: string,
    clock?: SimClock
  ): RegistryQueryResult<VaultCompetitorRecord> {
    const orig = originCode?.trim().toUpperCase();
    const dest = destCode?.trim().toUpperCase();
    const matched = this.state.competitors.filter((env) => {
      if (!orig || !dest) return true;
      const c = env.value;
      return (
        (c.originUnlocode === orig && c.destUnlocode === dest) ||
        (c.originUnlocode === dest && c.destUnlocode === orig) ||
        c.originUnlocode === orig ||
        c.destUnlocode === dest
      );
    });
    const envelopes = clock
      ? matched.map((env) =>
          createProvenanceEnvelope({
            value: env.value,
            origin: env.origin,
            sourceUri: env.sourceUri,
            observedAtIso: env.observedAtIso,
            ttlSeconds: env.ttlSeconds,
            status: env.status,
            clock,
          })
        )
      : matched;
    return {
      status: envelopes.length > 0 ? 'OK' : 'MISSING_USER_DATA',
      items: envelopes.map((e) => e.value),
      envelopes,
    };
  }

  // ── Gemi Klas & Yasal Sertifikalar ──

  upsertCertificates(
    records: readonly VaultCertificateRecord[],
    meta: { observedAtIso: string; sourceUri?: string }
  ): void {
    for (const rec of records) {
      this.state.certificates[rec.certId] = createProvenanceEnvelope({
        value: rec,
        origin: 'USER_VAULT',
        sourceUri: meta.sourceUri ?? `caelus://vault/certificate/${rec.certId}`,
        observedAtIso: meta.observedAtIso,
        ttlSeconds: null,
      });
    }
    this.emit();
  }

  getCertificateRecord(certId: string): ProvenanceEnvelope<VaultCertificateRecord> | undefined {
    return this.state.certificates[certId];
  }

  queryCertificates(): RegistryQueryResult<VaultCertificateRecord> {
    const envelopes = Object.values(this.state.certificates);
    return {
      status: envelopes.length > 0 ? 'OK' : 'MISSING_USER_DATA',
      items: envelopes.map((e) => e.value),
      envelopes,
    };
  }

  // ── Tedarikçi Teklifleri & Karneleri ──

  upsertSupplierQuotes(
    records: readonly VaultSupplierQuoteRecord[],
    meta: { observedAtIso: string; sourceUri?: string }
  ): void {
    const byId = new Map(this.state.supplierQuotes.map((e) => [e.value.id, e]));
    for (const rec of records) {
      byId.set(
        rec.id,
        createProvenanceEnvelope({
          value: rec,
          origin: 'USER_VAULT',
          sourceUri: meta.sourceUri ?? `caelus://vault/supplier-quote/${rec.id}`,
          observedAtIso: meta.observedAtIso,
          ttlSeconds: 86_400 * 30,
        })
      );
    }
    this.state.supplierQuotes = [...byId.values()];
    this.emit();
  }

  querySupplierQuotes(
    category?: VaultSupplierQuoteRecord['category']
  ): RegistryQueryResult<VaultSupplierQuoteRecord> {
    const envelopes = category
      ? this.state.supplierQuotes.filter((e) => e.value.category === category)
      : [...this.state.supplierQuotes];
    return {
      status: envelopes.length > 0 ? 'OK' : 'MISSING_USER_DATA',
      items: envelopes.map((e) => e.value),
      envelopes,
    };
  }

  upsertSupplierScorecards(
    records: readonly VaultSupplierScorecardRecord[],
    meta: { observedAtIso: string; sourceUri?: string }
  ): void {
    const byId = new Map(this.state.supplierScorecards.map((e) => [e.value.id, e]));
    for (const rec of records) {
      byId.set(
        rec.id,
        createProvenanceEnvelope({
          value: rec,
          origin: 'USER_VAULT',
          sourceUri: meta.sourceUri ?? `caelus://vault/supplier-scorecard/${rec.id}`,
          observedAtIso: meta.observedAtIso,
          ttlSeconds: null,
        })
      );
    }
    this.state.supplierScorecards = [...byId.values()];
    this.emit();
  }

  querySupplierScorecards(): RegistryQueryResult<VaultSupplierScorecardRecord> {
    const envelopes = [...this.state.supplierScorecards];
    return {
      status: envelopes.length > 0 ? 'OK' : 'MISSING_USER_DATA',
      items: envelopes.map((e) => e.value),
      envelopes,
    };
  }

  // ── Tarife Belgesi & Toplantı Kayıtları ──

  upsertTariffDocuments(
    records: readonly VaultTariffDocumentRecord[],
    meta: { observedAtIso: string; sourceUri?: string }
  ): void {
    const byId = new Map(this.state.tariffDocuments.map((e) => [e.value.id, e]));
    for (const rec of records) {
      byId.set(
        rec.id,
        createProvenanceEnvelope({
          value: rec,
          origin: 'USER_VAULT',
          sourceUri: meta.sourceUri ?? `caelus://vault/tariff-doc/${rec.id}`,
          observedAtIso: meta.observedAtIso,
          ttlSeconds: null,
        })
      );
    }
    this.state.tariffDocuments = [...byId.values()];
    this.emit();
  }

  queryTariffDocuments(): RegistryQueryResult<VaultTariffDocumentRecord> {
    const envelopes = [...this.state.tariffDocuments];
    return {
      status: envelopes.length > 0 ? 'OK' : 'MISSING_USER_DATA',
      items: envelopes.map((e) => e.value),
      envelopes,
    };
  }

  upsertMeetingTranscripts(
    records: readonly VaultMeetingTranscriptRecord[],
    meta: { observedAtIso: string; sourceUri?: string }
  ): void {
    const byId = new Map(this.state.meetingTranscripts.map((e) => [e.value.id, e]));
    for (const rec of records) {
      byId.set(
        rec.id,
        createProvenanceEnvelope({
          value: rec,
          origin: 'USER_VAULT',
          sourceUri: meta.sourceUri ?? `caelus://vault/meeting-transcript/${rec.id}`,
          observedAtIso: meta.observedAtIso,
          ttlSeconds: null,
        })
      );
    }
    this.state.meetingTranscripts = [...byId.values()];
    this.emit();
  }

  queryMeetingTranscripts(): RegistryQueryResult<VaultMeetingTranscriptRecord> {
    const envelopes = [...this.state.meetingTranscripts];
    return {
      status: envelopes.length > 0 ? 'OK' : 'MISSING_USER_DATA',
      items: envelopes.map((e) => e.value),
      envelopes,
    };
  }

  // ── IndexedDB Kalıcılık (İsteğe Bağlı AES-256-GCM Şifreli) ──

  async persistToIndexedDb(ivBytes?: Uint8Array): Promise<boolean> {
    const store = getIdbStore();
    if (!store) return false;
    const rawJson = canonicalSerialize(this.state);
    if (this.cryptoKey && globalThis.crypto?.subtle) {
      const iv = ivBytes ?? globalThis.crypto.getRandomValues(new Uint8Array(12));
      const ivBuf = iv.buffer.slice(iv.byteOffset, iv.byteOffset + iv.byteLength) as ArrayBuffer;
      const pt = new TextEncoder().encode(rawJson);
      const ptBuf = pt.buffer.slice(pt.byteOffset, pt.byteOffset + pt.byteLength) as ArrayBuffer;
      const ct = new Uint8Array(
        await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv: ivBuf }, this.cryptoKey, ptBuf)
      );
      const blob: EncryptedVaultBlob = {
        v: 1,
        encrypted: true,
        ivBase64: bytesToB64(iv),
        payload: bytesToB64(ct),
      };
      await set(VAULT_STATE_KEY, blob, store);
      return true;
    }
    const blob: EncryptedVaultBlob = {
      v: 1,
      encrypted: false,
      payload: rawJson,
    };
    await set(VAULT_STATE_KEY, blob, store);
    return true;
  }

  async hydrateFromIndexedDb(): Promise<RegistryDataStatus> {
    const store = getIdbStore();
    if (!store) return 'MISSING_USER_DATA';
    const blob = await get<EncryptedVaultBlob>(VAULT_STATE_KEY, store);
    if (!blob || blob.v !== 1) return 'MISSING_USER_DATA';

    let jsonText = blob.payload;
    if (blob.encrypted) {
      if (!this.cryptoKey || !blob.ivBase64 || !globalThis.crypto?.subtle) {
        throw new Error('Cannot read LocalEntityRegistry before unlocking the encrypted vault key');
      }
      const iv = b64ToBytes(blob.ivBase64);
      const ct = b64ToBytes(blob.payload);
      const ivBuf = iv.buffer.slice(iv.byteOffset, iv.byteOffset + iv.byteLength) as ArrayBuffer;
      const ctBuf = ct.buffer.slice(ct.byteOffset, ct.byteOffset + ct.byteLength) as ArrayBuffer;
      const pt = await globalThis.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: ivBuf },
        this.cryptoKey,
        ctBuf
      );
      jsonText = new TextDecoder().decode(pt);
    }

    const parsed = JSON.parse(jsonText) as RegistryInternalStore;
    this.state = {
      agents: parsed.agents ?? [],
      competitors: parsed.competitors ?? [],
      certificates: parsed.certificates ?? {},
      supplierQuotes: parsed.supplierQuotes ?? [],
      supplierScorecards: parsed.supplierScorecards ?? [],
      tariffDocuments: parsed.tariffDocuments ?? [],
      meetingTranscripts: parsed.meetingTranscripts ?? [],
    };
    this.emit();
    const hasAny =
      this.state.agents.length > 0 ||
      this.state.competitors.length > 0 ||
      Object.keys(this.state.certificates).length > 0 ||
      this.state.supplierQuotes.length > 0 ||
      this.state.supplierScorecards.length > 0;
    return hasAny ? 'OK' : 'MISSING_USER_DATA';
  }

  async wipeIndexedDb(): Promise<void> {
    this.clear();
    const store = getIdbStore();
    if (store) {
      await del(VAULT_STATE_KEY, store);
    }
  }
}

export const localEntityRegistry = new LocalEntityRegistry();
