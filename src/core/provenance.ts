/**
 * CAELUS OS — Zorunlu Kaynak Zarfı (ProvenanceEnvelope<T>), Deterministik SimClock,
 * Bayat Veri Kesicisi (StalenessGuard) ve Veri Soy Ağacı (LineageGraph DAG).
 *
 * Bağlayıcı Anayasa:
 *   • Çekirdekte Date.now() ve Math.random() YASAKTIR; tüm zaman okumaları SimClock üzerinden geçer.
 *   • Tüm para tutarları tamsayı sent (integer cents), oranlar baz puan (1 bp = %0,01) ile işlenir.
 *   • Eksik veya bayat kritik girdi sessiz varsayılana düşmez; tipli Result ile fail-closed döner.
 */

export type ProvenanceOrigin =
  | 'USER_VAULT'
  | 'INGEST_LIVE'
  | 'INGEST_CACHE'
  | 'COMPUTED_DETERMINISTIC';

export type ProvenanceStatus = 'FRESH' | 'STALE' | 'UNVERIFIED';

export interface ProvenanceEnvelope<T> {
  value: T;
  origin: ProvenanceOrigin;
  sourceUri: string;
  observedAtIso: string;
  ttlSeconds: number | null;
  status: ProvenanceStatus;
  sha256: string;
}

export interface SimClock {
  nowMs(): number;
  nowIso(): string;
  nowDate(): Date;
}

export function createSimClock(fixedTime: string | number | Date): SimClock {
  const ms =
    typeof fixedTime === 'number'
      ? fixedTime
      : fixedTime instanceof Date
        ? fixedTime.getTime()
        : Date.parse(fixedTime);
  if (!Number.isFinite(ms)) {
    throw new RangeError(`SimClock geçersiz başlangıç zamanı: ${String(fixedTime)}`);
  }
  const iso = new Date(ms).toISOString();
  return {
    nowMs: () => ms,
    nowIso: () => iso,
    nowDate: () => new Date(ms),
  };
}

// ───────────────────────── Saf FIPS 180-4 SHA-256 (Senkron & Deterministik) ─────────────────────────

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

const utf8Encoder = new TextEncoder();

export function sha256BytesSync(data: Uint8Array): Uint8Array {
  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const bitLen = data.byteLength * 8;
  const padLen = (((data.byteLength + 9 + 63) >> 6) << 6);
  const padded = new Uint8Array(padLen);
  padded.set(data);
  padded[data.byteLength] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padLen - 8, Math.floor(bitLen / 0x100000000), false);
  dv.setUint32(padLen - 4, bitLen >>> 0, false);

  const W = new Uint32Array(64);
  for (let offset = 0; offset < padLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      W[i] = dv.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outDv = new DataView(out.buffer);
  outDv.setUint32(0, h0, false);
  outDv.setUint32(4, h1, false);
  outDv.setUint32(8, h2, false);
  outDv.setUint32(12, h3, false);
  outDv.setUint32(16, h4, false);
  outDv.setUint32(20, h5, false);
  outDv.setUint32(24, h6, false);
  outDv.setUint32(28, h7, false);
  return out;
}

export function sha256HexSync(input: string | Uint8Array): string {
  const bytes = typeof input === 'string' ? utf8Encoder.encode(input) : input;
  const digest = sha256BytesSync(bytes);
  let hex = '';
  for (let i = 0; i < digest.length; i++) {
    hex += digest[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function canonicalSerialize(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return JSON.stringify(String(value));
    return Object.is(value, -0) ? '0' : JSON.stringify(value);
  }
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalSerialize).join(',')}]`;
  const rec = value as Record<string, unknown>;
  const keys = Object.keys(rec)
    .filter((k) => rec[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalSerialize(rec[k])}`).join(',')}}`;
}

// ───────────────────────── Zarf Oluşturma & Bayat Veri Kesicisi ─────────────────────────

export function createProvenanceEnvelope<T>(params: {
  value: T;
  origin: ProvenanceOrigin;
  sourceUri: string;
  observedAtIso?: string;
  ttlSeconds: number | null;
  status?: ProvenanceStatus;
  clock?: SimClock;
  canonicalPayloadForHash?: string;
}): ProvenanceEnvelope<T> {
  const resolvedObservedIso = params.observedAtIso ?? params.clock?.nowIso() ?? '';
  const observedMs = Date.parse(resolvedObservedIso);
  if (!Number.isFinite(observedMs)) {
    throw new RangeError(`ProvenanceEnvelope geçersiz observedAtIso: ${resolvedObservedIso}`);
  }
  let resolvedStatus: ProvenanceStatus = params.status ?? 'FRESH';
  if (resolvedStatus !== 'UNVERIFIED' && params.ttlSeconds !== null && params.clock) {
    const ageMs = params.clock.nowMs() - observedMs;
    if (ageMs > params.ttlSeconds * 1000) {
      resolvedStatus = 'STALE';
    }
  }
  const digestPayload =
    params.canonicalPayloadForHash ??
    canonicalSerialize({
      value: params.value,
      origin: params.origin,
      sourceUri: params.sourceUri,
      observedAtIso: resolvedObservedIso,
      ttlSeconds: params.ttlSeconds,
    });
  return {
    value: params.value,
    origin: params.origin,
    sourceUri: params.sourceUri,
    observedAtIso: resolvedObservedIso,
    ttlSeconds: params.ttlSeconds,
    status: resolvedStatus,
    sha256: sha256HexSync(digestPayload),
  };
}

export interface StaleWarning {
  field: string;
  sourceUri: string;
  observedAtIso: string;
  ttlSeconds: number;
  ageSeconds: number;
  messageTr: string;
}

export interface MissingInputError {
  field: string;
  code:
    | 'UNCONFIGURED_NO_VESSEL'
    | 'BLOCKED_MISSING_DATA'
    | 'BLOCKED_STALE_DATA'
    | 'INVALID_DOMAIN_RANGE';
  messageTr: string;
}

export type FailClosedStatus = 'OK' | 'UNCONFIGURED_NO_VESSEL' | 'BLOCKED_MISSING_DATA';

export type Result<T, E = MissingInputError[]> =
  | {
      ok: true;
      status: 'OK';
      value: T;
      staleWarnings: StaleWarning[];
    }
  | {
      ok: false;
      status: Exclude<FailClosedStatus, 'OK'>;
      errors: E;
      staleWarnings: StaleWarning[];
    };

export const StalenessGuard = {
  evaluate<T>(envelope: ProvenanceEnvelope<T>, clock: SimClock): {
    envelope: ProvenanceEnvelope<T>;
    staleWarning: StaleWarning | null;
  } {
    const observedMs = Date.parse(envelope.observedAtIso);
    if (envelope.status === 'UNVERIFIED') {
      return { envelope, staleWarning: null };
    }
    if (envelope.ttlSeconds !== null && Number.isFinite(observedMs)) {
      const ageSeconds = Math.floor((clock.nowMs() - observedMs) / 1000);
      if (ageSeconds > envelope.ttlSeconds) {
        const updated: ProvenanceEnvelope<T> = { ...envelope, status: 'STALE' };
        return {
          envelope: updated,
          staleWarning: {
            field: envelope.sourceUri,
            sourceUri: envelope.sourceUri,
            observedAtIso: envelope.observedAtIso,
            ttlSeconds: envelope.ttlSeconds,
            ageSeconds,
            messageTr: `Veri geçerlilik süresi (${envelope.ttlSeconds} sn) aşıldı (${ageSeconds} sn geçti): ${envelope.sourceUri}`,
          },
        };
      }
    }
    return {
      envelope: envelope.status === 'STALE' ? envelope : { ...envelope, status: 'FRESH' },
      staleWarning:
        envelope.status === 'STALE'
          ? {
              field: envelope.sourceUri,
              sourceUri: envelope.sourceUri,
              observedAtIso: envelope.observedAtIso,
              ttlSeconds: envelope.ttlSeconds ?? 0,
              ageSeconds: 0,
              messageTr: `Veri kaynakta STALE olarak işaretlenmiş: ${envelope.sourceUri}`,
            }
          : null,
    };
  },

  guardCriticalMap(
    inputs: Record<string, ProvenanceEnvelope<unknown> | null | undefined>,
    clock: SimClock,
    options: { blockOnStale?: boolean; blockOnUnverified?: boolean } = {}
  ): {
    ok: boolean;
    status: FailClosedStatus;
    errors: MissingInputError[];
    staleWarnings: StaleWarning[];
  } {
    const blockOnStale = options.blockOnStale ?? true;
    const blockOnUnverified = options.blockOnUnverified ?? false;
    const errors: MissingInputError[] = [];
    const staleWarnings: StaleWarning[] = [];

    for (const [field, env] of Object.entries(inputs)) {
      if (!env || env.value === null || env.value === undefined) {
        errors.push({
          field,
          code: 'BLOCKED_MISSING_DATA',
          messageTr: `Kritik girdi eksik: ${field}`,
        });
        continue;
      }
      if (typeof env.value === 'number' && !Number.isFinite(env.value)) {
        errors.push({
          field,
          code: 'INVALID_DOMAIN_RANGE',
          messageTr: `Kritik sayısal girdi geçersiz (NaN/Infinity): ${field}`,
        });
        continue;
      }
      const { envelope: checked, staleWarning } = StalenessGuard.evaluate(env, clock);
      if (staleWarning) {
        staleWarnings.push({ ...staleWarning, field });
        if (blockOnStale) {
          errors.push({
            field,
            code: 'BLOCKED_STALE_DATA',
            messageTr: `Kritik girdi bayat (TTL aşıldı): ${field}`,
          });
        }
      }
      if (blockOnUnverified && checked.status === 'UNVERIFIED') {
        errors.push({
          field,
          code: 'BLOCKED_MISSING_DATA',
          messageTr: `Kritik girdi doğrulanmamış (UNVERIFIED): ${field}`,
        });
      }
    }

    return {
      ok: errors.length === 0,
      status: errors.length === 0 ? 'OK' : 'BLOCKED_MISSING_DATA',
      errors,
      staleWarnings,
    };
  },
};

// ───────────────────────── Tamsayı Sent & Baz Puan Aritmetiği ─────────────────────────

/** Euro tutarını deterministik tamsayı sente (1 € = 100 sent) çevirir. */
export function eurToCents(eur: number): number {
  if (!Number.isFinite(eur)) throw new RangeError(`Geçersiz EUR tutarı: ${eur}`);
  return Math.round(eur * 100);
}

/** Tamsayı senti Euro gösterimine çevirir (yalnızca sunum sınırında kullanılır). */
export function centsToEur(cents: number): number {
  if (!Number.isInteger(cents)) throw new RangeError(`Sent tamsayı olmalıdır: ${cents}`);
  return cents / 100;
}

/** Yüzdeyi (0..100) baz puana (0..10000; 1 bp = %0,01) çevirir. */
export function pctToBasisPoints(pct: number): number {
  if (!Number.isFinite(pct)) throw new RangeError(`Geçersiz yüzde: ${pct}`);
  return Math.round(pct * 100);
}

/** Tamsayı sent × baz puan çarpımı (yarı-yukarı yuvarlamalı deterministik tamsayı sent). */
export function multiplyCentsByBp(cents: number, basisPoints: number): number {
  if (!Number.isInteger(cents) || !Number.isInteger(basisPoints)) {
    throw new RangeError('multiplyCentsByBp tamsayı sent ve baz puan gerektirir');
  }
  const prod = cents * basisPoints;
  return prod >= 0 ? Math.floor((prod + 5000) / 10_000) : -Math.floor((-prod + 5000) / 10_000);
}

// ───────────────────────── Veri Soy Ağacı (LineageGraph DAG) ─────────────────────────

export type LineageNodeKind = 'RAW_INPUT' | 'INTERMEDIATE' | 'FINAL_KPI';

export interface LineageNode {
  id: string;
  kind: LineageNodeKind;
  labelTr: string;
  formula?: string;
  unit?: string;
  origin: ProvenanceOrigin;
  sourceUri: string;
  status: ProvenanceStatus;
  sha256: string;
  parentIds: string[];
}

export interface LineageEdge {
  fromId: string;
  toId: string;
}

export interface LineageGraph {
  nodes: LineageNode[];
  edges: LineageEdge[];
  topologicalOrder: string[];
  snapshotSha256: string;
}

export class LineageGraphBuilder {
  private readonly nodeMap = new Map<string, LineageNode>();

  addEnvelopeInput<T>(id: string, labelTr: string, env: ProvenanceEnvelope<T>, unit?: string): this {
    this.nodeMap.set(id, {
      id,
      kind: 'RAW_INPUT',
      labelTr,
      unit,
      origin: env.origin,
      sourceUri: env.sourceUri,
      status: env.status,
      sha256: env.sha256,
      parentIds: [],
    });
    return this;
  }

  addDerived(params: {
    id: string;
    kind: 'INTERMEDIATE' | 'FINAL_KPI';
    labelTr: string;
    formula: string;
    value: unknown;
    unit?: string;
    parentIds: string[];
    sourceUri?: string;
  }): ProvenanceStatus {
    const uniqueParents = [...new Set(params.parentIds)].sort();
    let worstStatus: ProvenanceStatus = 'FRESH';
    for (const pid of uniqueParents) {
      const p = this.nodeMap.get(pid);
      if (!p) throw new Error(`LineageGraph bilinmeyen üst düğüm: ${pid} (alt düğüm: ${params.id})`);
      if (p.status === 'STALE') worstStatus = 'STALE';
      else if (p.status === 'UNVERIFIED' && worstStatus === 'FRESH') worstStatus = 'UNVERIFIED';
    }
    const sha256 = sha256HexSync(
      canonicalSerialize({
        id: params.id,
        formula: params.formula,
        value: params.value,
        parentHashes: uniqueParents.map((pid) => this.nodeMap.get(pid)!.sha256),
      })
    );
    this.nodeMap.set(params.id, {
      id: params.id,
      kind: params.kind,
      labelTr: params.labelTr,
      formula: params.formula,
      unit: params.unit,
      origin: 'COMPUTED_DETERMINISTIC',
      sourceUri: params.sourceUri ?? `caelus://dag/${params.id}`,
      status: worstStatus,
      sha256,
      parentIds: uniqueParents,
    });
    return worstStatus;
  }

  build(): LineageGraph {
    const nodes = [...this.nodeMap.values()].sort((a, b) => a.id.localeCompare(b.id));
    const edges: LineageEdge[] = [];
    const inDegree = new Map<string, number>();
    const children = new Map<string, string[]>();

    for (const n of nodes) {
      inDegree.set(n.id, n.parentIds.length);
      for (const pid of n.parentIds) {
        edges.push({ fromId: pid, toId: n.id });
        const list = children.get(pid) ?? [];
        list.push(n.id);
        children.set(pid, list);
      }
    }

    // Kahn topolojik sıralama + döngü denetimi (kesin DAG garantisi)
    const queue = nodes
      .filter((n) => (inDegree.get(n.id) ?? 0) === 0)
      .map((n) => n.id)
      .sort();
    const topologicalOrder: string[] = [];

    while (queue.length > 0) {
      const cur = queue.shift()!;
      topologicalOrder.push(cur);
      const nexts = (children.get(cur) ?? []).sort();
      for (const cid of nexts) {
        const deg = (inDegree.get(cid) ?? 1) - 1;
        inDegree.set(cid, deg);
        if (deg === 0) {
          queue.push(cid);
          queue.sort();
        }
      }
    }

    if (topologicalOrder.length !== nodes.length) {
      throw new Error('LineageGraph döngü içeriyor (DAG değişmezi ihlal edildi)');
    }

    const snapshotSha256 = sha256HexSync(
      canonicalSerialize({
        nodes: topologicalOrder.map((id) => this.nodeMap.get(id)!),
        edges,
      })
    );

    return { nodes, edges, topologicalOrder, snapshotSha256 };
  }
}
