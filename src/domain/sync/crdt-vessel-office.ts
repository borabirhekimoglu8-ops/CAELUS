/**
 * CAELUS OS · Dalga 2 · Modül 9b — Çevrimdışı Gemi <-> Merkez Ofis CRDT Delta Senkronu
 *
 * Mimari:
 *   • Hibrit Mantıksal Saat (HLC — Kulkarni ve ark., 2014): fiziksel duvar saati + mantıksal sayaç +
 *     düğüm kimliği ile tam deterministik sıralama ve saat kayması (clock-skew) koruması.
 *   • Durum/Delta tabanlı birleşim yarı-kafesi (δ-CRDT — Almeida ve ark., 2018):
 *       1. LWW-Element-Map : kayıtlar ve operasyonel ayarlar (son-yazan-kazanır, HLC kırılımlı)
 *       2. PN-Counter      : yakıt sarfiyatı, çalışma saati, yolcu sayacı (çift yönlü kümülatif)
 *       3. OR-Set          : açık arızalar, iş emirleri, gemideki personel (eşzamanlı ekle-sil → ekle kazanır)
 *       4. CausalLog       : öğle raporu (noon report), köprüüstü emirleri (salt-eklenir, HLC sıralı)
 *   • Bitişik önek (contiguous-prefix) sürüm vektörü: uydu/HF bağlantısında paket düşmesi,
 *     sıra dışı varış ve çift gönderimde bile boşluksuz yakınsama (birleşme, değişme, eşgüçlülük).
 *   • İsteğe bağlı NIST PQC ML-DSA-65 paket imzası (sahte ofis/gemi deltası enjeksiyonuna karşı).
 */
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { canonicalize, fromBase64, toBase64 } from '../compliance/crypto-pqc-vault';
import { CAELUS_DAEMON_ORIGIN, resolveDaemonAuthHeaders } from '../../core/daemonBridgeClient';
import { carbonDaemonStore } from '../../modules/carbonDaemonStore';
import { isTauriRuntime } from '../../platform/dataAccess';
import { syncReplicaOnDesktop } from '../../platform/desktopSync';
import { pickLocaleText } from '../../i18n/activeLocale';

// ───────────────────────── Hibrit Mantıksal Saat (HLC) ─────────────────────────

export interface Hlc {
  wallMs: number;
  logical: number;
  nodeId: string;
}

/** Maksimum kabul edilen ileri saat sapması (varsayılan 5 dakika). */
export const DEFAULT_MAX_CLOCK_DRIFT_MS = 5 * 60 * 1000;

export function compareHlc(a: Hlc, b: Hlc): number {
  if (a.wallMs !== b.wallMs) return a.wallMs - b.wallMs;
  if (a.logical !== b.logical) return a.logical - b.logical;
  return a.nodeId < b.nodeId ? -1 : a.nodeId > b.nodeId ? 1 : 0;
}

export function formatHlc(h: Hlc): string {
  return `${String(h.wallMs).padStart(15, '0')}:${String(h.logical).padStart(6, '0')}:${h.nodeId}`;
}

export function parseHlc(raw: string): Hlc {
  const m = raw.match(/^(\d{15}):(\d{6}):(.+)$/);
  if (!m) throw new RangeError(pickLocaleText({ tr: `Geçersiz HLC dizgesi: ${raw}`, en: `Invalid HLC string: ${raw}` }));
  return { wallMs: Number(m[1]), logical: Number(m[2]), nodeId: m[3] };
}

export function tickHlc(prev: Hlc, nowMs: number, nodeId = prev.nodeId): Hlc {
  if (nowMs > prev.wallMs) return { wallMs: nowMs, logical: 0, nodeId };
  return { wallMs: prev.wallMs, logical: prev.logical + 1, nodeId };
}

export function receiveHlc(
  local: Hlc,
  remote: Hlc,
  nowMs: number,
  maxDriftMs = DEFAULT_MAX_CLOCK_DRIFT_MS
): Hlc {
  if (remote.wallMs - nowMs > maxDriftMs) {
    throw new RangeError(
      pickLocaleText({
        tr: `Uzak düğüm (${remote.nodeId}) saati yerel saatten ${remote.wallMs - nowMs} ms ileride (üst sınır ${maxDriftMs} ms)`,
        en: `Remote node (${remote.nodeId}) clock is ${remote.wallMs - nowMs} ms ahead of local clock (limit ${maxDriftMs} ms)`,
      })
    );
  }
  const maxWall = Math.max(nowMs, local.wallMs, remote.wallMs);
  let logical = 0;
  if (maxWall === local.wallMs && maxWall === remote.wallMs) {
    logical = Math.max(local.logical, remote.logical) + 1;
  } else if (maxWall === local.wallMs) {
    logical = local.logical + 1;
  } else if (maxWall === remote.wallMs) {
    logical = remote.logical + 1;
  }
  return { wallMs: maxWall, logical, nodeId: local.nodeId };
}

// ───────────────────────── Nedensel Noktalar & Sürüm Vektörü ─────────────────────────

export interface CausalDot {
  nodeId: string;
  seq: number;
}

export type VersionVector = Record<string, number>;

export function dotKey(dot: CausalDot): string {
  return `${dot.nodeId}@${dot.seq}`;
}

export function parseDotKey(raw: string): CausalDot {
  const idx = raw.lastIndexOf('@');
  if (idx <= 0) throw new RangeError(pickLocaleText({ tr: `Geçersiz dot: ${raw}`, en: `Invalid dot: ${raw}` }));
  const seq = Number(raw.slice(idx + 1));
  if (!Number.isInteger(seq) || seq < 1) {
    throw new RangeError(pickLocaleText({ tr: `Geçersiz dot sıra no: ${raw}`, en: `Invalid dot sequence number: ${raw}` }));
  }
  return { nodeId: raw.slice(0, idx), seq };
}

function isDotUnseen(dot: CausalDot, since: VersionVector): boolean {
  return dot.seq > (since[dot.nodeId] ?? 0);
}

// ───────────────────────── δ-CRDT Veri Yapıları ─────────────────────────

export interface LwwEntry<T = unknown> {
  value: T | null;
  tombstoned: boolean;
  stamp: Hlc;
  dot: CausalDot;
}

export interface PnNodeSlot {
  value: number;
  seq: number;
}

export interface PnCounterState {
  inc: Record<string, PnNodeSlot>;
  dec: Record<string, PnNodeSlot>;
}

export interface OrTagRecord<T = unknown> {
  tag: string; // `${nodeId}@${seq}`
  value: T;
  dot: CausalDot;
}

export interface OrTombstoneRecord {
  tag: string;
  dot: CausalDot;
}

export interface OrSetState<T = unknown> {
  adds: Record<string, OrTagRecord<T>>; // anahtar: tag
  removes: Record<string, OrTombstoneRecord>; // anahtar: kaldırılan tag
}

export interface CausalLogEntry<T = unknown> {
  id: string; // `${nodeId}@${seq}`
  stamp: Hlc;
  dot: CausalDot;
  topic: string;
  payload: T;
}

export interface VesselOfficeSnapshot {
  registers: Record<string, unknown>;
  counters: Record<string, number>;
  sets: Record<string, unknown[]>;
  log: CausalLogEntry[];
  watermark: VersionVector;
}

export interface CrdtDeltaPacket {
  v: 1;
  senderNodeId: string;
  senderHlc: Hlc;
  senderWatermark: VersionVector;
  dotsIncluded: CausalDot[];
  registers: Record<string, LwwEntry>;
  counters: Record<string, PnCounterState>;
  sets: Record<string, OrSetState>;
  log: CausalLogEntry[];
  signature?: string;
}

export interface MergeReport {
  appliedRegisterKeys: string[];
  updatedCounters: string[];
  updatedSets: string[];
  appendedLogIds: string[];
  duplicateOrSupersededCount: number;
  watermarkAfter: VersionVector;
}

const enc = new TextEncoder();

function itemKey(value: unknown): string {
  return canonicalize(value);
}

// ───────────────────────── Çoğaltma (Replica) Motoru ─────────────────────────

export class VesselOfficeReplica {
  readonly nodeId: string;
  private hlc: Hlc;
  private localSeq = 0;
  private readonly seenSeqs = new Map<string, Set<number>>();
  private readonly contiguous = new Map<string, number>();

  private readonly registers = new Map<string, LwwEntry>();
  private readonly counters = new Map<string, PnCounterState>();
  private readonly sets = new Map<string, OrSetState>();
  private readonly log = new Map<string, CausalLogEntry>();
  private readonly wallClock: () => number;
  private readonly maxClockDriftMs: number;

  constructor(
    nodeId: string,
    options: { wallClock?: () => number; maxClockDriftMs?: number } = {}
  ) {
    if (!nodeId || /[@:\s]/.test(nodeId)) {
      throw new RangeError(
        pickLocaleText({
          tr: 'nodeId boş olamaz ve "@", ":" veya boşluk içeremez',
          en: 'nodeId cannot be empty or contain "@", ":", or whitespace',
        })
      );
    }
    this.nodeId = nodeId;
    this.wallClock = options.wallClock ?? (() => Date.now());
    this.maxClockDriftMs = options.maxClockDriftMs ?? DEFAULT_MAX_CLOCK_DRIFT_MS;
    this.hlc = { wallMs: this.wallClock(), logical: 0, nodeId };
  }

  private nextMutation(): { dot: CausalDot; stamp: Hlc } {
    this.hlc = tickHlc(this.hlc, this.wallClock(), this.nodeId);
    const seq = ++this.localSeq;
    const dot: CausalDot = { nodeId: this.nodeId, seq };
    this.markDotSeen(dot);
    return { dot, stamp: { ...this.hlc } };
  }

  private markDotSeen(dot: CausalDot): void {
    let set = this.seenSeqs.get(dot.nodeId);
    if (!set) {
      set = new Set<number>();
      this.seenSeqs.set(dot.nodeId, set);
    }
    set.add(dot.seq);
    let cur = this.contiguous.get(dot.nodeId) ?? 0;
    while (set.has(cur + 1)) cur++;
    this.contiguous.set(dot.nodeId, cur);
  }

  /** Bitişik önek (contiguous-prefix) senkron filigranı. */
  getSyncWatermark(): VersionVector {
    const out: VersionVector = {};
    for (const [node, seq] of [...this.contiguous.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      if (seq > 0) out[node] = seq;
    }
    return out;
  }

  get currentHlc(): Hlc {
    return { ...this.hlc };
  }

  // ── 1. LWW-Element-Map ──

  setRegister<T>(key: string, value: T): LwwEntry<T> {
    const { dot, stamp } = this.nextMutation();
    const entry: LwwEntry<T> = { value, tombstoned: false, stamp, dot };
    this.registers.set(key, entry);
    return entry;
  }

  deleteRegister(key: string): LwwEntry<null> {
    const { dot, stamp } = this.nextMutation();
    const entry: LwwEntry<null> = { value: null, tombstoned: true, stamp, dot };
    this.registers.set(key, entry);
    return entry;
  }

  getRegister<T = unknown>(key: string): T | undefined {
    const e = this.registers.get(key);
    if (!e || e.tombstoned) return undefined;
    return e.value as T;
  }

  // ── 2. PN-Counter ──

  addCounter(name: string, delta: number): number {
    if (!Number.isFinite(delta)) {
      throw new RangeError(pickLocaleText({ tr: 'Sayaç değişimi sonlu bir sayı olmalıdır', en: 'Counter delta must be a finite number' }));
    }
    if (delta === 0) return this.getCounter(name);
    const { dot } = this.nextMutation();
    const state = this.counters.get(name) ?? { inc: {}, dec: {} };
    if (delta > 0) {
      const prev = state.inc[this.nodeId]?.value ?? 0;
      state.inc[this.nodeId] = { value: prev + delta, seq: dot.seq };
    } else {
      const prev = state.dec[this.nodeId]?.value ?? 0;
      state.dec[this.nodeId] = { value: prev + Math.abs(delta), seq: dot.seq };
    }
    this.counters.set(name, state);
    return this.getCounter(name);
  }

  getCounter(name: string): number {
    const state = this.counters.get(name);
    if (!state) return 0;
    let inc = 0;
    let dec = 0;
    for (const s of Object.values(state.inc)) inc += s.value;
    for (const s of Object.values(state.dec)) dec += s.value;
    return inc - dec;
  }

  // ── 3. OR-Set (Add-Wins) ──

  addToSet<T>(setName: string, value: T): string {
    const { dot } = this.nextMutation();
    const tag = dotKey(dot);
    const state = this.sets.get(setName) ?? { adds: {}, removes: {} };
    state.adds[tag] = { tag, value, dot };
    this.sets.set(setName, state);
    return tag;
  }

  removeFromSet<T>(setName: string, value: T): number {
    const state = this.sets.get(setName);
    if (!state) return 0;
    const targetKey = itemKey(value);
    const matchingTags = Object.values(state.adds)
      .filter((r) => !(r.tag in state.removes) && itemKey(r.value) === targetKey)
      .map((r) => r.tag);
    if (matchingTags.length === 0) return 0;
    const { dot } = this.nextMutation();
    for (const tag of matchingTags) {
      state.removes[tag] = { tag, dot };
    }
    return matchingTags.length;
  }

  getSet<T = unknown>(setName: string): T[] {
    const state = this.sets.get(setName);
    if (!state) return [];
    const byVal = new Map<string, T>();
    const activeTags = Object.keys(state.adds)
      .filter((tag) => !(tag in state.removes))
      .sort();
    for (const tag of activeTags) {
      const rec = state.adds[tag];
      const k = itemKey(rec.value);
      if (!byVal.has(k)) byVal.set(k, rec.value as T);
    }
    return [...byVal.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v);
  }

  // ── 4. Salt-Eklenir Nedensel Günlük (CausalLog) ──

  appendLog<T>(topic: string, payload: T): CausalLogEntry<T> {
    const { dot, stamp } = this.nextMutation();
    const entry: CausalLogEntry<T> = {
      id: dotKey(dot),
      stamp,
      dot,
      topic,
      payload,
    };
    this.log.set(entry.id, entry);
    return entry;
  }

  getLog(topic?: string): CausalLogEntry[] {
    const list = [...this.log.values()].filter((e) => !topic || e.topic === topic);
    return list.sort((a, b) => compareHlc(a.stamp, b.stamp) || a.id.localeCompare(b.id));
  }

  // ── Delta Üretimi & Birleştirme ──

  exportDelta(sinceWatermark: VersionVector = {}): CrdtDeltaPacket {
    const dotsMap = new Map<string, CausalDot>();
    const rememberDot = (d: CausalDot) => dotsMap.set(dotKey(d), d);

    // Tüm yerel görülmüş noktaları da (ezilmiş yazımlar dahil) boşluk kalmaması için bildir
    for (const [nodeId, seqs] of this.seenSeqs) {
      const floor = sinceWatermark[nodeId] ?? 0;
      for (const seq of seqs) {
        if (seq > floor) rememberDot({ nodeId, seq });
      }
    }

    const registers: Record<string, LwwEntry> = {};
    for (const [k, entry] of this.registers) {
      if (isDotUnseen(entry.dot, sinceWatermark)) {
        registers[k] = structuredClone(entry);
        rememberDot(entry.dot);
      }
    }

    const counters: Record<string, PnCounterState> = {};
    for (const [name, st] of this.counters) {
      const inc: Record<string, PnNodeSlot> = {};
      const dec: Record<string, PnNodeSlot> = {};
      for (const [nodeId, slot] of Object.entries(st.inc)) {
        if (isDotUnseen({ nodeId, seq: slot.seq }, sinceWatermark)) {
          inc[nodeId] = { ...slot };
          rememberDot({ nodeId, seq: slot.seq });
        }
      }
      for (const [nodeId, slot] of Object.entries(st.dec)) {
        if (isDotUnseen({ nodeId, seq: slot.seq }, sinceWatermark)) {
          dec[nodeId] = { ...slot };
          rememberDot({ nodeId, seq: slot.seq });
        }
      }
      if (Object.keys(inc).length > 0 || Object.keys(dec).length > 0) {
        counters[name] = { inc, dec };
      }
    }

    const sets: Record<string, OrSetState> = {};
    for (const [name, st] of this.sets) {
      const adds: Record<string, OrTagRecord> = {};
      const removes: Record<string, OrTombstoneRecord> = {};
      for (const [tag, rec] of Object.entries(st.adds)) {
        if (isDotUnseen(rec.dot, sinceWatermark)) {
          adds[tag] = structuredClone(rec);
          rememberDot(rec.dot);
        }
      }
      for (const [tag, tomb] of Object.entries(st.removes)) {
        if (isDotUnseen(tomb.dot, sinceWatermark)) {
          removes[tag] = { tag, dot: { ...tomb.dot } };
          rememberDot(tomb.dot);
        }
      }
      if (Object.keys(adds).length > 0 || Object.keys(removes).length > 0) {
        sets[name] = { adds, removes };
      }
    }

    const log: CausalLogEntry[] = [];
    for (const entry of this.log.values()) {
      if (isDotUnseen(entry.dot, sinceWatermark)) {
        log.push(structuredClone(entry));
        rememberDot(entry.dot);
      }
    }
    log.sort((a, b) => compareHlc(a.stamp, b.stamp) || a.id.localeCompare(b.id));

    return {
      v: 1,
      senderNodeId: this.nodeId,
      senderHlc: { ...this.hlc },
      senderWatermark: this.getSyncWatermark(),
      dotsIncluded: [...dotsMap.values()].sort((a, b) => a.nodeId.localeCompare(b.nodeId) || a.seq - b.seq),
      registers,
      counters,
      sets,
      log,
    };
  }

  applyDelta(delta: CrdtDeltaPacket): MergeReport {
    if (delta.v !== 1) {
      throw new RangeError(
        pickLocaleText({
          tr: `Desteklenmeyen CRDT delta sürümü: ${String((delta as any)?.v)}`,
          en: `Unsupported CRDT delta version: ${String((delta as any)?.v)}`,
        })
      );
    }
    this.hlc = receiveHlc(this.hlc, delta.senderHlc, this.wallClock(), this.maxClockDriftMs);

    const appliedRegisterKeys: string[] = [];
    const updatedCounters = new Set<string>();
    const updatedSets = new Set<string>();
    const appendedLogIds: string[] = [];
    let duplicateOrSupersededCount = 0;

    for (const d of delta.dotsIncluded) this.markDotSeen(d);

    // 1. LWW-Map birleşimi: max HLC kazanır
    for (const [k, incoming] of Object.entries(delta.registers)) {
      this.markDotSeen(incoming.dot);
      const cur = this.registers.get(k);
      if (!cur || compareHlc(incoming.stamp, cur.stamp) > 0) {
        this.registers.set(k, structuredClone(incoming));
        appliedRegisterKeys.push(k);
      } else {
        duplicateOrSupersededCount++;
      }
    }

    // 2. PN-Counter birleşimi: düğüm başına monoton maksimum (eşgüçlü)
    for (const [name, incoming] of Object.entries(delta.counters)) {
      const local = this.counters.get(name) ?? { inc: {}, dec: {} };
      let changed = false;
      for (const [nodeId, slot] of Object.entries(incoming.inc)) {
        this.markDotSeen({ nodeId, seq: slot.seq });
        const cur = local.inc[nodeId];
        if (!cur || slot.value > cur.value || (slot.value === cur.value && slot.seq > cur.seq)) {
          if (!cur || slot.value !== cur.value) changed = true;
          local.inc[nodeId] = { ...slot };
        } else {
          duplicateOrSupersededCount++;
        }
      }
      for (const [nodeId, slot] of Object.entries(incoming.dec)) {
        this.markDotSeen({ nodeId, seq: slot.seq });
        const cur = local.dec[nodeId];
        if (!cur || slot.value > cur.value || (slot.value === cur.value && slot.seq > cur.seq)) {
          if (!cur || slot.value !== cur.value) changed = true;
          local.dec[nodeId] = { ...slot };
        } else {
          duplicateOrSupersededCount++;
        }
      }
      this.counters.set(name, local);
      if (changed) updatedCounters.add(name);
    }

    // 3. OR-Set birleşimi: adds ∪ incoming.adds, removes ∪ incoming.removes
    for (const [name, incoming] of Object.entries(delta.sets)) {
      const local = this.sets.get(name) ?? { adds: {}, removes: {} };
      let changed = false;
      for (const [tag, rec] of Object.entries(incoming.adds)) {
        this.markDotSeen(rec.dot);
        if (!(tag in local.adds)) {
          local.adds[tag] = structuredClone(rec);
          changed = true;
        } else {
          duplicateOrSupersededCount++;
        }
      }
      for (const [tag, tomb] of Object.entries(incoming.removes)) {
        this.markDotSeen(tomb.dot);
        if (!(tag in local.removes)) {
          local.removes[tag] = { tag, dot: { ...tomb.dot } };
          changed = true;
        } else {
          duplicateOrSupersededCount++;
        }
      }
      this.sets.set(name, local);
      if (changed) updatedSets.add(name);
    }

    // 4. Nedensel günlük birleşimi: kimliğe göre küme birleşimi
    for (const entry of delta.log) {
      this.markDotSeen(entry.dot);
      if (!this.log.has(entry.id)) {
        this.log.set(entry.id, structuredClone(entry));
        appendedLogIds.push(entry.id);
      } else {
        duplicateOrSupersededCount++;
      }
    }

    if (this.seenSeqs.has(this.nodeId)) {
      for (const s of this.seenSeqs.get(this.nodeId)!) {
        if (s > this.localSeq) this.localSeq = s;
      }
    }

    return {
      appliedRegisterKeys: appliedRegisterKeys.sort(),
      updatedCounters: [...updatedCounters].sort(),
      updatedSets: [...updatedSets].sort(),
      appendedLogIds: appendedLogIds.sort(),
      duplicateOrSupersededCount,
      watermarkAfter: this.getSyncWatermark(),
    };
  }

  snapshot(): VesselOfficeSnapshot {
    const registers: Record<string, unknown> = {};
    for (const [k, e] of [...this.registers.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      if (!e.tombstoned) registers[k] = structuredClone(e.value);
    }
    const counters: Record<string, number> = {};
    for (const name of [...this.counters.keys()].sort()) {
      counters[name] = this.getCounter(name);
    }
    const sets: Record<string, unknown[]> = {};
    for (const name of [...this.sets.keys()].sort()) {
      sets[name] = this.getSet(name);
    }
    return {
      registers,
      counters,
      sets,
      log: this.getLog(),
      watermark: this.getSyncWatermark(),
    };
  }
}

// ───────────────────────── PQC İmzalı Delta Zarfı ─────────────────────────

export function signDeltaPacket(packet: CrdtDeltaPacket, dsaSecretKey: Uint8Array): CrdtDeltaPacket {
  const { signature: _ignored, ...unsigned } = packet;
  const sig = ml_dsa65.sign(enc.encode(canonicalize(unsigned)), dsaSecretKey);
  return { ...unsigned, signature: toBase64(sig) };
}

export function verifyDeltaPacket(packet: CrdtDeltaPacket, dsaPublicKey: Uint8Array): boolean {
  if (!packet.signature) return false;
  try {
    const { signature, ...unsigned } = packet;
    return ml_dsa65.verify(fromBase64(signature), enc.encode(canonicalize(unsigned)), dsaPublicKey);
  } catch {
    return false;
  }
}

/** İki kopya arasında çift yönlü delta alışverişi yapar (test ve çevrimdışı senkron köprüsü). */
export function syncPairBidirectional(a: VesselOfficeReplica, b: VesselOfficeReplica): { aReport: MergeReport; bReport: MergeReport } {
  const wmA = a.getSyncWatermark();
  const wmB = b.getSyncWatermark();
  const deltaFromA = a.exportDelta(wmB);
  const deltaFromB = b.exportDelta(wmA);
  const bReport = b.applyDelta(deltaFromA);
  const aReport = a.applyDelta(deltaFromB);
  return { aReport, bReport };
}

export interface DaemonCrdtSyncResult {
  synced: boolean;
  /** `desktop_device`: masaüstünde cihazdaki şifreli depoda birleştirildi (`src/platform/desktopSync.ts`). */
  mode: 'carbon_daemon' | 'local_offline_crdt' | 'desktop_device';
  updatedEntries: number;
  crdtRootBlake3: string | null;
  syncedAtIso: string;
  watermark: VersionVector;
}

/**
 * CARBON Daemon `POST /api/v1/crdt/sync` uç noktasıyla Gemi–Ofis δ-CRDT senkronizasyonu yürütür.
 * Rust `PierSyncPacket` şemasıyla (`origin_pier_id`, `automerge_save_bytes`, `entries_snapshot`) %100 uyumludur;
 * daemon kapalıysa konsol hatası üretmeden yerel çevrimdışı çoğaltma özetini döner.
 */
export async function syncReplicaWithCarbonDaemon(
  replica: VesselOfficeReplica,
  opts?: { forceDaemonProbe?: boolean; daemonOrigin?: string }
): Promise<DaemonCrdtSyncResult> {
  // Masaüstü: daemon yerine cihazdaki Rust çekirdeği (aynı CRDT kodu) ve D1 bulut eşitlemesi.
  if (!opts?.daemonOrigin && isTauriRuntime()) {
    try {
      return await syncReplicaOnDesktop(replica);
    } catch {
      // Cihaz deposu yanıt vermediyse aşağıdaki yerel özet yoluna düş.
    }
  }
  const syncedAtIso = new Date().toISOString();
  const snap = replica.snapshot();
  const entriesSnapshot: Array<
    [
      'M15_CAPTAIN_MEMOS' | 'M32_AGENCY_RECORDS' | 'M42_DECISION_NOTES',
      {
        recordKey: string;
        payloadJson: string;
        hlcMs: number;
        authorPierId: string;
      },
    ]
  > = [];

  for (const [k, v] of Object.entries(snap.registers)) {
    const ns = k.startsWith('agency:')
      ? 'M32_AGENCY_RECORDS'
      : k.startsWith('memo:')
        ? 'M15_CAPTAIN_MEMOS'
        : 'M42_DECISION_NOTES';
    entriesSnapshot.push([
      ns,
      {
        recordKey: k,
        payloadJson: JSON.stringify(v),
        hlcMs: replica.currentHlc.wallMs,
        authorPierId: replica.nodeId,
      },
    ]);
  }

  if (
    typeof fetch === 'function' &&
    (opts?.forceDaemonProbe || carbonDaemonStore.getState().connected)
  ) {
    try {
      const origin = opts?.daemonOrigin ?? CAELUS_DAEMON_ORIGIN;
      const resp = await fetch(`${origin}/api/v1/crdt/sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...resolveDaemonAuthHeaders(),
        },
        body: JSON.stringify({
          origin_pier_id: replica.nodeId,
          automerge_save_bytes: [],
          entries_snapshot: entriesSnapshot,
        }),
      });
      if (resp.ok) {
        const ct = (resp.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('json')) {
          const data = (await resp.json()) as {
            updatedEntries?: number;
            crdtRootBlake3?: string;
            syncPacket?: {
              entries_snapshot?: Array<
                [string, { recordKey?: string; payloadJson?: string; hlcMs?: number }]
              >;
            };
          };
          const remoteEntries = data.syncPacket?.entries_snapshot ?? [];
          for (const [, remoteEntry] of remoteEntries) {
            if (remoteEntry?.recordKey && remoteEntry.payloadJson) {
              try {
                const parsed = JSON.parse(remoteEntry.payloadJson);
                if (replica.getRegister(remoteEntry.recordKey) === undefined) {
                  replica.setRegister(remoteEntry.recordKey, parsed);
                }
              } catch {
                // ignore non-json remote entry
              }
            }
          }
          return {
            synced: true,
            mode: 'carbon_daemon',
            updatedEntries: typeof data.updatedEntries === 'number' ? data.updatedEntries : entriesSnapshot.length,
            crdtRootBlake3: typeof data.crdtRootBlake3 === 'string' ? data.crdtRootBlake3 : null,
            syncedAtIso,
            watermark: replica.getSyncWatermark(),
          };
        }
      }
    } catch {
      // Daemon kapalıysa çevrimdışı yerel moda geç
    }
  }

  return {
    synced: true,
    mode: 'local_offline_crdt',
    updatedEntries: entriesSnapshot.length,
    crdtRootBlake3: null,
    syncedAtIso,
    watermark: replica.getSyncWatermark(),
  };
}
