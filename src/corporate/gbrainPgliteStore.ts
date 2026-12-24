/**
 * CAELUS OS — Single-Spine Corporate Memory & Deck Logbook Repository
 *
 * Replaces duplicate in-browser Postgres (`@electric-sql/pglite`) with the V4.0
 * single-spine architecture:
 *   1. Commits SHA-256 provenance records to `caelus_daemon` (`http://127.0.0.1:8787/api/vault/ingest`)
 *      when the local daemon is reachable.
 *   2. Persists locally in `IndexedDB` (`idb-keyval`) / deterministic memory cache when running
 *      in standalone browser-only or test environments.
 */

import { createStore, get as idbGet, set as idbSet } from 'idb-keyval';
import { ingestDaemonVaultRecord } from '../core/daemonBridgeClient';
import {
  DecisionLedger,
  GENESIS_HASH,
  VAULT_ALG,
  canonicalize,
  createMemoryVaultStorage,
  generateVaultIdentity,
  sha256,
  toHex,
  type ChainVerification,
  type VaultIdentity,
} from '../domain/compliance/crypto-pqc-vault';
import {
  VesselOfficeReplica,
  signDeltaPacket,
  syncReplicaWithCarbonDaemon,
  verifyDeltaPacket,
  type CrdtDeltaPacket,
  type DaemonCrdtSyncResult,
  type MergeReport,
  type VersionVector,
} from '../domain/sync/crdt-vessel-office';

export interface CorporateDecisionRecord {
  id: number;
  decision_title: string;
  corridor_code: string;
  citation_source: string;
  expected_annual_ebitda_eur: number;
  created_at: string;
}

export interface CorporateDocumentRecord {
  id: number;
  doc_title: string;
  doc_type: string;
  vessel_imo: string;
  valid_until: string;
}

export interface MeetingActionRecord {
  id: string;
  source_channel: string;
  task_title: string;
  port_or_vessel: string;
  owner_role: string;
  deadline_text: string;
  priority: string;
  created_at: string;
}

export interface DeckLogbookPersistedRecord {
  id: string;
  seq_no: number;
  event_time: string;
  corridor_code: string;
  vessel_imo: string;
  official_row: string;
  signature_hex: string;
  recorded_at: string;
}

interface CorporateMemoryState {
  nextDecisionId: number;
  nextDocumentId: number;
  decisions: CorporateDecisionRecord[];
  documents: CorporateDocumentRecord[];
  deckLogs: DeckLogbookPersistedRecord[];
  meetingActions: MeetingActionRecord[];
}

const CORP_STORE_KEY = 'caelus_corporate_spine_state_v4';

let memoryState: CorporateMemoryState = {
  nextDecisionId: 1,
  nextDocumentId: 1,
  decisions: [],
  documents: [],
  deckLogs: [],
  meetingActions: [],
};

/** One read for every caller: whoever asks while it runs waits for the same records. */
let hydration: Promise<void> | null = null;
let cachedIdbStore: ReturnType<typeof createStore> | null = null;

const enc = new TextEncoder();
let pqcIdentityPromise: Promise<VaultIdentity> | null = null;
let pqcLedger: DecisionLedger | null = null;
let pqcSealedCount = 0;
let officeReplica = new VesselOfficeReplica('office-hq');

async function ensurePqcLedger(): Promise<{ identity: VaultIdentity; ledger: DecisionLedger }> {
  if (!pqcIdentityPromise) {
    pqcIdentityPromise = generateVaultIdentity();
  }
  const identity = await pqcIdentityPromise;
  if (!pqcLedger) {
    pqcLedger = new DecisionLedger(identity, createMemoryVaultStorage());
  }
  return { identity, ledger: pqcLedger };
}

function getCorpIdbStore(): ReturnType<typeof createStore> | null {
  if (typeof indexedDB === 'undefined') return null;
  if (!cachedIdbStore) {
    cachedIdbStore = createStore('caelus_corporate_spine_v4', 'records');
  }
  return cachedIdbStore;
}

function ensureHydrated(): Promise<void> {
  hydration ??= hydrate();
  return hydration;
}

async function hydrate(): Promise<void> {
  const isTestEnv = typeof process !== 'undefined' && Boolean((process as any).env?.VITEST);
  if (isTestEnv) return;
  const store = getCorpIdbStore();
  if (!store) return;
  try {
    const saved = await idbGet<CorporateMemoryState>(CORP_STORE_KEY, store);
    if (saved && Array.isArray(saved.decisions)) {
      memoryState = saved;
    }
  } catch {
    // Ignore headless IDB errors
  }
}

async function persistLocalMirror(): Promise<void> {
  const isTestEnv = typeof process !== 'undefined' && Boolean((process as any).env?.VITEST);
  if (isTestEnv) return;
  const store = getCorpIdbStore();
  if (!store) return;
  try {
    await idbSet(CORP_STORE_KEY, memoryState, store);
  } catch {
    // Ignore headless IDB errors
  }
}

export function resetCorporateMemoryForTests(seed?: {
  decisions?: Array<Omit<CorporateDecisionRecord, 'id'>>;
  documents?: Array<Omit<CorporateDocumentRecord, 'id'>>;
}): void {
  hydration = Promise.resolve();
  pqcIdentityPromise = null;
  pqcLedger = null;
  pqcSealedCount = 0;
  officeReplica = new VesselOfficeReplica('office-hq');
  memoryState = {
    nextDecisionId: 1,
    nextDocumentId: 1,
    decisions: [],
    documents: [],
    deckLogs: [],
    meetingActions: [],
  };
  if (seed?.decisions) {
    for (const d of seed.decisions) {
      memoryState.decisions.push({ id: memoryState.nextDecisionId++, ...d });
    }
  }
  if (seed?.documents) {
    for (const doc of seed.documents) {
      memoryState.documents.push({ id: memoryState.nextDocumentId++, ...doc });
    }
  }
}

export async function listCorporateMemorySnapshot(): Promise<{
  decisions: CorporateDecisionRecord[];
  documents: CorporateDocumentRecord[];
  totalPlannedEbitdaEur: number;
}> {
  await ensureHydrated();
  const decisions = [...memoryState.decisions].sort((a, b) => b.id - a.id);
  const documents = [...memoryState.documents].sort((a, b) => b.id - a.id);
  const totalPlannedEbitdaEur = decisions.reduce(
    (sum, d) => sum + Math.round(d.expected_annual_ebitda_eur),
    0
  );
  return {
    decisions,
    documents,
    totalPlannedEbitdaEur,
  };
}

export async function addCorporateDecisionRecord(input: {
  decisionTitle: string;
  corridorCode: string;
  citationSource: string;
  expectedAnnualEbitdaEur: number;
  createdAtIso?: string;
}): Promise<CorporateDecisionRecord[]> {
  await ensureHydrated();
  const createdAt = (input.createdAtIso ?? new Date().toISOString()).slice(0, 10);
  const rec: CorporateDecisionRecord = {
    id: memoryState.nextDecisionId++,
    decision_title: input.decisionTitle.trim(),
    corridor_code: input.corridorCode.trim(),
    citation_source: input.citationSource.trim(),
    expected_annual_ebitda_eur: Math.round(input.expectedAnnualEbitdaEur),
    created_at: createdAt,
  };
  memoryState.decisions.push(rec);
  await persistLocalMirror();

  try {
    officeReplica.setRegister(`decision:${rec.id}`, rec);
    officeReplica.addCounter('planned_ebitda_eur', rec.expected_annual_ebitda_eur);
    officeReplica.appendLog('corporate_decision', rec);
    if (typeof globalThis.crypto?.subtle !== 'undefined') {
      const { ledger } = await ensurePqcLedger();
      const inputFp = toHex(
        await sha256(
          enc.encode(
            canonicalize({
              title: rec.decision_title,
              corridor: rec.corridor_code,
              citation: rec.citation_source,
            })
          )
        )
      );
      const outDig = toHex(await sha256(enc.encode(canonicalize(rec))));
      await ledger.sealDecision({
        engine: 'corporate_decision_memory',
        decisionTr: `${rec.decision_title} (${rec.corridor_code})`,
        inputFingerprint: inputFp,
        outputDigest: outDig,
        actor: 'office-hq',
        verdict: 'APPROVED',
      });
      pqcSealedCount += 1;
    }
  } catch {
    // WebCrypto unavailable in constrained test shim; deterministic memory store remains authoritative
  }

  void ingestDaemonVaultRecord({
    entity_id: `decision-${rec.id}`,
    entity_type: 'vault_artifact',
    domain_channel: 'corporate_decisions',
    source_uri: `caelus://vault/corporate_decisions/${rec.id}`,
    source_tier: 'USER_VAULT',
    ttl_seconds: 86400 * 365,
    payload_json: { ...rec },
  });

  return [...memoryState.decisions].sort((a, b) => b.id - a.id);
}

export async function addCompanyDocumentRecord(input: {
  docTitle: string;
  docType: string;
  vesselImo: string;
  validUntil: string;
}): Promise<CorporateDocumentRecord[]> {
  await ensureHydrated();
  const rec: CorporateDocumentRecord = {
    id: memoryState.nextDocumentId++,
    doc_title: input.docTitle.trim(),
    doc_type: input.docType.trim(),
    vessel_imo: input.vesselImo.trim() || 'UNCONFIGURED_NO_VESSEL',
    valid_until: input.validUntil.trim() || 'UNVERIFIED_EXPIRY',
  };
  memoryState.documents.push(rec);
  await persistLocalMirror();

  void ingestDaemonVaultRecord({
    entity_id: `doc-${rec.id}`,
    entity_type: 'vault_artifact',
    domain_channel: 'company_documents',
    source_uri: `caelus://vault/company_documents/${rec.id}`,
    source_tier: 'USER_VAULT',
    ttl_seconds: 86400 * 365,
    payload_json: { ...rec },
  });

  return [...memoryState.documents].sort((a, b) => b.id - a.id);
}

export async function persistDeckLogbookRecord(input: {
  id: string;
  sequenceNumber: number;
  eventTimeLocal: string;
  corridorCode: string;
  vesselImo: string;
  officialLogRowTr: string;
  signatureHex: string;
  recordedAtIso: string;
}): Promise<void> {
  await ensureHydrated();
  if (!memoryState.deckLogs.some((r) => r.id === input.id)) {
    const rec: DeckLogbookPersistedRecord = {
      id: input.id,
      seq_no: input.sequenceNumber,
      event_time: input.eventTimeLocal,
      corridor_code: input.corridorCode,
      vessel_imo: input.vesselImo,
      official_row: input.officialLogRowTr,
      signature_hex: input.signatureHex,
      recorded_at: input.recordedAtIso,
    };
    memoryState.deckLogs.push(rec);
    await persistLocalMirror();

    void ingestDaemonVaultRecord({
      entity_id: rec.id,
      entity_type: 'vault_artifact',
      domain_channel: 'deck_logbook',
      source_uri: `caelus://vault/deck_logbook/${rec.id}`,
      source_tier: 'USER_VAULT',
      ttl_seconds: 86400 * 365,
      payload_json: { ...rec },
    });
  }
}

/** Deck logbook rows recorded for one ship (newest first), for the Fleet Studio ship log panel. */
export async function listDeckLogbookRecordsForImo(imo: string): Promise<DeckLogbookPersistedRecord[]> {
  await ensureHydrated();
  const key = String(imo).trim();
  if (!key) return [];
  return memoryState.deckLogs
    .filter((r) => String(r.vessel_imo).trim() === key)
    .sort((a, b) => (a.recorded_at < b.recorded_at ? 1 : a.recorded_at > b.recorded_at ? -1 : b.seq_no - a.seq_no));
}

export async function persistMeetingActionItem(input: {
  id: string;
  sourceChannel: string;
  taskTitle: string;
  portOrVessel: string;
  ownerRole: string;
  deadlineText: string;
  priority: string;
}): Promise<void> {
  await ensureHydrated();
  if (!memoryState.meetingActions.some((m) => m.id === input.id)) {
    const rec: MeetingActionRecord = {
      id: input.id,
      source_channel: input.sourceChannel,
      task_title: input.taskTitle,
      port_or_vessel: input.portOrVessel,
      owner_role: input.ownerRole,
      deadline_text: input.deadlineText,
      priority: input.priority,
      created_at: new Date().toISOString(),
    };
    memoryState.meetingActions.unshift(rec);
    await persistLocalMirror();

    void ingestDaemonVaultRecord({
      entity_id: rec.id,
      entity_type: 'vault_artifact',
      domain_channel: 'meeting_action_items',
      source_uri: `caelus://vault/meeting_actions/${rec.id}`,
      source_tier: 'USER_VAULT',
      ttl_seconds: 86400 * 90,
      payload_json: { ...rec },
    });
  }
}

export async function listMeetingActionItems(): Promise<MeetingActionRecord[]> {
  await ensureHydrated();
  return memoryState.meetingActions.slice(0, 50);
}

export interface CorporatePqcCrdtDiagnostics {
  alg: typeof VAULT_ALG;
  keyId: string | null;
  sealedCount: number;
  chainHead: string;
  verification: ChainVerification;
  crdtNodeId: string;
  crdtWatermark: VersionVector;
  crdtLogCount: number;
}

export async function getCorporatePqcCrdtDiagnostics(): Promise<CorporatePqcCrdtDiagnostics> {
  await ensureHydrated();
  const snap = officeReplica.snapshot();
  if (typeof globalThis.crypto?.subtle === 'undefined') {
    return {
      alg: VAULT_ALG,
      keyId: null,
      sealedCount: pqcSealedCount,
      chainHead: GENESIS_HASH,
      verification: { valid: true, checked: 0, brokenAt: null, reasonTr: null },
      crdtNodeId: officeReplica.nodeId,
      crdtWatermark: snap.watermark,
      crdtLogCount: snap.log.length,
    };
  }
  const { identity, ledger } = await ensurePqcLedger();
  const verification = await ledger.verify();
  return {
    alg: VAULT_ALG,
    keyId: identity.keyId,
    sealedCount: pqcSealedCount,
    chainHead: ledger.chainHead,
    verification,
    crdtNodeId: officeReplica.nodeId,
    crdtWatermark: snap.watermark,
    crdtLogCount: snap.log.length,
  };
}

export async function exportSignedCorporateCrdtDelta(
  sinceWatermark: VersionVector = {}
): Promise<CrdtDeltaPacket> {
  await ensureHydrated();
  const rawDelta = officeReplica.exportDelta(sinceWatermark);
  const { identity } = await ensurePqcLedger();
  return signDeltaPacket(rawDelta, identity.dsaSecretKey);
}

export async function applySignedCorporateCrdtDelta(
  packet: CrdtDeltaPacket,
  remoteDsaPublicKey?: Uint8Array
): Promise<MergeReport> {
  await ensureHydrated();
  const { identity } = await ensurePqcLedger();
  const verifyKey = remoteDsaPublicKey ?? identity.dsaPublicKey;
  if (!verifyDeltaPacket(packet, verifyKey)) {
    throw new Error('Invalid ML-DSA-65 CRDT delta packet signature');
  }
  return officeReplica.applyDelta(packet);
}

export async function syncCorporateCrdtWithDaemon(opts?: {
  forceDaemonProbe?: boolean;
  daemonOrigin?: string;
}): Promise<DaemonCrdtSyncResult> {
  await ensureHydrated();
  return syncReplicaWithCarbonDaemon(officeReplica, opts);
}
