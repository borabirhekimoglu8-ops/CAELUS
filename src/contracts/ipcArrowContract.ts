/**
 * CAELUS NEON — Read-Only Frontend IPC Arrow Contract Validator & Frame Guard
 * Strictly implements `contracts/ipc_arrow_contract.json` (CAELUS_IPC_ARROW_CONTRACT_V1):
 *   - vessel_state_4d
 *   - port_hierarchy_node
 *   - assistant_spatial_intent
 * Enforces `deny_unknown_fields: true`, canonical units, fixed binary widths,
 * freshness state coding (LIVE / STALE / 4D REPLAY), and retains the last valid frame on error.
 */

export const IPC_CONTRACT_VERSION = '1.0.0' as const;

export const VESSEL_CLASS_KEYS = [
  'ropax',
  'hsc_catamaran',
  'cargo_general',
  'tanker',
  'container',
  'offshore_tug',
  /** No usable hull type: drawn as a neutral silhouette, never as a guessed class. */
  'unknown',
] as const;

export type VesselClassKey = (typeof VESSEL_CLASS_KEYS)[number];

export type PortHierarchyNodeType =
  | 'COUNTRY'
  | 'PORT_AUTHORITY'
  | 'COASTAL_FACILITY'
  | 'BERTH_PIER';

export type Z3Verdict = 'SAT' | 'UNSAT' | 'UNKNOWN_REJECTED';

export type SpatialIntentActionType =
  | 'SCRUB_4D'
  | 'EPHEMERAL_LAYER'
  | 'CPA_VECTOR'
  | 'CRISIS_TRIAGE'
  | 'BRIEFING';

export type DataFreshnessCode = 0 | 1 | 2; // 0 = LIVE, 1 = STALE, 2 = 4D_REPLAY

export interface VesselState4D {
  readonly caelus_uid: Uint8Array;      // fixed_size_binary(16)
  readonly imo: number;                 // uint32
  readonly mmsi: number;                // uint32
  readonly vessel_class_id: number;     // uint16 (0..6, 6 = unknown)
  readonly valid_time_ms: number;       // int64 UTC epoch ms
  readonly system_time_ms: number;      // int64 UTC epoch ms
  readonly h3_res9: bigint;             // uint64
  readonly lat: number;                 // float64
  readonly lon: number;                 // float64
  readonly sog_kn: number;              // float32 (knots)
  readonly cog_deg: number;             // float32
  readonly heading_deg: number;         // float32
  readonly draft_m: number;             // float32 (meters)
  readonly nav_status_id: number;       // uint8 (0=underway, 1=anchored, 5=moored, etc.)
  readonly sanction_risk_tier: number;  // uint8 (0..3)
  readonly freshness_state: DataFreshnessCode; // uint8 (0=live, 1=stale, 2=4d)
  readonly glb_asset_hash: Uint8Array;  // fixed_size_binary(16)
}

export interface PortHierarchyNode {
  readonly caelus_uid: Uint8Array;         // fixed_size_binary(16)
  readonly parent_uid: Uint8Array | null;  // fixed_size_binary(16) nullable
  readonly node_type: PortHierarchyNodeType;
  readonly un_locode: string;
  readonly canonical_name: string;
  readonly h3_res9: bigint;                // uint64
  readonly max_draft_m: number;            // float32
  readonly dem_elevation_m: number;        // float32
}

export interface AssistantSpatialIntent {
  readonly intent_id: Uint8Array;                 // fixed_size_binary(16)
  readonly z3_verdict: Z3Verdict;
  readonly unsat_core_rule_ids: readonly string[];
  readonly cited_node_uids: readonly Uint8Array[]; // list<fixed_size_binary(16)>
  readonly action_type: SpatialIntentActionType;
  readonly target_time_start_ms: number | null;
  readonly target_time_end_ms: number | null;
  readonly payload_json: string;
  readonly ledger_sha256: Uint8Array;             // fixed_size_binary(32)
}

export interface ValidationResult<T> {
  readonly ok: boolean;
  readonly data: T | null;
  readonly errors: readonly string[];
}

const VESSEL_STATE_ALLOWED_KEYS = new Set([
  'caelus_uid',
  'imo',
  'mmsi',
  'vessel_class_id',
  'valid_time_ms',
  'system_time_ms',
  'h3_res9',
  'lat',
  'lon',
  'sog_kn',
  'cog_deg',
  'heading_deg',
  'draft_m',
  'nav_status_id',
  'sanction_risk_tier',
  'freshness_state',
  'glb_asset_hash',
]);

const PORT_NODE_ALLOWED_KEYS = new Set([
  'caelus_uid',
  'parent_uid',
  'node_type',
  'un_locode',
  'canonical_name',
  'h3_res9',
  'max_draft_m',
  'dem_elevation_m',
]);

const INTENT_ALLOWED_KEYS = new Set([
  'intent_id',
  'z3_verdict',
  'unsat_core_rule_ids',
  'cited_node_uids',
  'action_type',
  'target_time_start_ms',
  'target_time_end_ms',
  'payload_json',
  'ledger_sha256',
]);

const PORT_NODE_TYPES: readonly PortHierarchyNodeType[] = [
  'COUNTRY',
  'PORT_AUTHORITY',
  'COASTAL_FACILITY',
  'BERTH_PIER',
];

const Z3_VERDICTS: readonly Z3Verdict[] = ['SAT', 'UNSAT', 'UNKNOWN_REJECTED'];

const INTENT_ACTIONS: readonly SpatialIntentActionType[] = [
  'SCRUB_4D',
  'EPHEMERAL_LAYER',
  'CPA_VECTOR',
  'CRISIS_TRIAGE',
  'BRIEFING',
];

export function hexToFixedBytes(hexOrBytes: unknown, expectedLen: number): Uint8Array | null {
  if (hexOrBytes instanceof Uint8Array) {
    return hexOrBytes.byteLength === expectedLen ? hexOrBytes : null;
  }
  if (typeof hexOrBytes === 'string') {
    const clean = hexOrBytes.replace(/^0x/i, '').replace(/-/g, '').trim();
    if (clean.length !== expectedLen * 2 || !/^[0-9a-f]+$/i.test(clean)) return null;
    const out = new Uint8Array(expectedLen);
    for (let i = 0; i < expectedLen; i++) {
      out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  }
  return null;
}

export function fixedBytesToHex(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) {
    s += bytes[i].toString(16).padStart(2, '0');
  }
  return s;
}

function parseUint64(v: unknown): bigint | null {
  if (typeof v === 'bigint') return v >= 0n ? v : null;
  if (typeof v === 'number' && Number.isInteger(v) && v >= 0) return BigInt(v);
  if (typeof v === 'string' && /^(0x[0-9a-f]+|\d+)$/i.test(v.trim())) {
    try {
      const b = BigInt(v.trim());
      return b >= 0n ? b : null;
    } catch {
      return null;
    }
  }
  return null;
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isUintInRange(v: unknown, max: number): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max;
}

function findUnknownKeys(obj: Record<string, unknown>, allowed: Set<string>): string[] {
  const unknown: string[] = [];
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) unknown.push(key);
  }
  return unknown;
}

export function validateVesselState4D(raw: unknown): ValidationResult<VesselState4D> {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, data: null, errors: ['vessel_state_4d must be a record object'] };
  }
  const rec = raw as Record<string, unknown>;
  const unknown = findUnknownKeys(rec, VESSEL_STATE_ALLOWED_KEYS);
  if (unknown.length > 0) {
    errors.push(`deny_unknown_fields violation: ${unknown.join(', ')}`);
  }

  const caelusUid = hexToFixedBytes(rec.caelus_uid, 16);
  if (!caelusUid) errors.push('caelus_uid must be fixed_size_binary(16)');

  const glbHash = hexToFixedBytes(rec.glb_asset_hash, 16);
  if (!glbHash) errors.push('glb_asset_hash must be fixed_size_binary(16)');

  const h3 = parseUint64(rec.h3_res9);
  if (h3 === null) errors.push('h3_res9 must be uint64');

  if (!isUintInRange(rec.imo, 0xffffffff)) errors.push('imo must be uint32');
  if (!isUintInRange(rec.mmsi, 0xffffffff)) errors.push('mmsi must be uint32');
  if (!isUintInRange(rec.vessel_class_id, 0xffff)) errors.push('vessel_class_id must be uint16');
  if (!isFiniteNum(rec.valid_time_ms) || !Number.isInteger(rec.valid_time_ms)) {
    errors.push('valid_time_ms must be int64 epoch ms');
  }
  if (!isFiniteNum(rec.system_time_ms) || !Number.isInteger(rec.system_time_ms)) {
    errors.push('system_time_ms must be int64 epoch ms');
  }
  if (!isFiniteNum(rec.lat) || rec.lat < -90 || rec.lat > 90) errors.push('lat out of [-90, 90]');
  if (!isFiniteNum(rec.lon) || rec.lon < -180 || rec.lon > 180) errors.push('lon out of [-180, 180]');
  if (!isFiniteNum(rec.sog_kn) || rec.sog_kn < 0 || rec.sog_kn > 80) errors.push('sog_kn out of bounds');
  if (!isFiniteNum(rec.cog_deg) || rec.cog_deg < 0 || rec.cog_deg > 360) errors.push('cog_deg out of [0, 360]');
  if (!isFiniteNum(rec.heading_deg) || rec.heading_deg < 0 || rec.heading_deg > 360) {
    errors.push('heading_deg out of [0, 360]');
  }
  if (!isFiniteNum(rec.draft_m) || rec.draft_m <= 0 || rec.draft_m > 40) errors.push('draft_m out of (0, 40]');
  if (!isUintInRange(rec.nav_status_id, 255)) errors.push('nav_status_id must be uint8');
  if (!isUintInRange(rec.sanction_risk_tier, 255)) errors.push('sanction_risk_tier must be uint8');
  if (!isUintInRange(rec.freshness_state, 2)) errors.push('freshness_state must be 0, 1, or 2');

  if (errors.length > 0 || !caelusUid || !glbHash || h3 === null) {
    return { ok: false, data: null, errors };
  }

  return {
    ok: true,
    errors: [],
    data: {
      caelus_uid: caelusUid,
      imo: rec.imo as number,
      mmsi: rec.mmsi as number,
      vessel_class_id: rec.vessel_class_id as number,
      valid_time_ms: rec.valid_time_ms as number,
      system_time_ms: rec.system_time_ms as number,
      h3_res9: h3,
      lat: rec.lat as number,
      lon: rec.lon as number,
      sog_kn: rec.sog_kn as number,
      cog_deg: rec.cog_deg as number,
      heading_deg: rec.heading_deg as number,
      draft_m: rec.draft_m as number,
      nav_status_id: rec.nav_status_id as number,
      sanction_risk_tier: rec.sanction_risk_tier as number,
      freshness_state: rec.freshness_state as DataFreshnessCode,
      glb_asset_hash: glbHash,
    },
  };
}

export function validatePortHierarchyNode(raw: unknown): ValidationResult<PortHierarchyNode> {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, data: null, errors: ['port_hierarchy_node must be a record object'] };
  }
  const rec = raw as Record<string, unknown>;
  const unknown = findUnknownKeys(rec, PORT_NODE_ALLOWED_KEYS);
  if (unknown.length > 0) {
    errors.push(`deny_unknown_fields violation: ${unknown.join(', ')}`);
  }

  const caelusUid = hexToFixedBytes(rec.caelus_uid, 16);
  if (!caelusUid) errors.push('caelus_uid must be fixed_size_binary(16)');

  let parentUid: Uint8Array | null = null;
  if (rec.parent_uid !== null && rec.parent_uid !== undefined) {
    parentUid = hexToFixedBytes(rec.parent_uid, 16);
    if (!parentUid) errors.push('parent_uid must be fixed_size_binary(16) or null');
  }

  let nodeType: PortHierarchyNodeType | null = null;
  if (typeof rec.node_type === 'number' && rec.node_type >= 0 && rec.node_type < PORT_NODE_TYPES.length) {
    nodeType = PORT_NODE_TYPES[rec.node_type];
  } else if (typeof rec.node_type === 'string' && (PORT_NODE_TYPES as readonly string[]).includes(rec.node_type)) {
    nodeType = rec.node_type as PortHierarchyNodeType;
  } else {
    errors.push('node_type must be COUNTRY | PORT_AUTHORITY | COASTAL_FACILITY | BERTH_PIER');
  }

  if (typeof rec.un_locode !== 'string' || rec.un_locode.trim().length < 2) {
    errors.push('un_locode must be non-empty utf8');
  }
  if (typeof rec.canonical_name !== 'string' || rec.canonical_name.trim().length === 0) {
    errors.push('canonical_name must be non-empty utf8');
  }
  const h3 = parseUint64(rec.h3_res9);
  if (h3 === null) errors.push('h3_res9 must be uint64');
  if (!isFiniteNum(rec.max_draft_m) || rec.max_draft_m < 0) errors.push('max_draft_m must be >= 0 float32');
  if (!isFiniteNum(rec.dem_elevation_m)) errors.push('dem_elevation_m must be finite float32');

  if (errors.length > 0 || !caelusUid || !nodeType || h3 === null) {
    return { ok: false, data: null, errors };
  }

  return {
    ok: true,
    errors: [],
    data: {
      caelus_uid: caelusUid,
      parent_uid: parentUid,
      node_type: nodeType,
      un_locode: (rec.un_locode as string).trim(),
      canonical_name: (rec.canonical_name as string).trim(),
      h3_res9: h3,
      max_draft_m: rec.max_draft_m as number,
      dem_elevation_m: rec.dem_elevation_m as number,
    },
  };
}

export function validateAssistantSpatialIntent(raw: unknown): ValidationResult<AssistantSpatialIntent> {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, data: null, errors: ['assistant_spatial_intent must be a record object'] };
  }
  const rec = raw as Record<string, unknown>;
  const unknown = findUnknownKeys(rec, INTENT_ALLOWED_KEYS);
  if (unknown.length > 0) {
    errors.push(`deny_unknown_fields violation: ${unknown.join(', ')}`);
  }

  const intentId = hexToFixedBytes(rec.intent_id, 16);
  if (!intentId) errors.push('intent_id must be fixed_size_binary(16)');

  const ledgerSha = hexToFixedBytes(rec.ledger_sha256, 32);
  if (!ledgerSha) errors.push('ledger_sha256 must be fixed_size_binary(32)');

  if (typeof rec.z3_verdict !== 'string' || !(Z3_VERDICTS as readonly string[]).includes(rec.z3_verdict)) {
    errors.push('z3_verdict must be SAT | UNSAT | UNKNOWN_REJECTED');
  }

  if (!Array.isArray(rec.unsat_core_rule_ids) || !rec.unsat_core_rule_ids.every((s) => typeof s === 'string')) {
    errors.push('unsat_core_rule_ids must be list<utf8>');
  }

  const citedUids: Uint8Array[] = [];
  if (!Array.isArray(rec.cited_node_uids)) {
    errors.push('cited_node_uids must be list<fixed_size_binary(16)>');
  } else {
    for (const item of rec.cited_node_uids) {
      const b = hexToFixedBytes(item, 16);
      if (!b) {
        errors.push('every cited_node_uids item must be fixed_size_binary(16)');
        break;
      }
      citedUids.push(b);
    }
  }

  if (typeof rec.action_type !== 'string' || !(INTENT_ACTIONS as readonly string[]).includes(rec.action_type)) {
    errors.push('action_type must be SCRUB_4D | EPHEMERAL_LAYER | CPA_VECTOR | CRISIS_TRIAGE | BRIEFING');
  }

  if (rec.target_time_start_ms !== null && (!isFiniteNum(rec.target_time_start_ms) || !Number.isInteger(rec.target_time_start_ms))) {
    errors.push('target_time_start_ms must be int64 or null');
  }
  if (rec.target_time_end_ms !== null && (!isFiniteNum(rec.target_time_end_ms) || !Number.isInteger(rec.target_time_end_ms))) {
    errors.push('target_time_end_ms must be int64 or null');
  }
  if (typeof rec.payload_json !== 'string') {
    errors.push('payload_json must be utf8 string');
  } else {
    try {
      JSON.parse(rec.payload_json);
    } catch {
      errors.push('payload_json must contain valid JSON');
    }
  }

  if (errors.length > 0 || !intentId || !ledgerSha) {
    return { ok: false, data: null, errors };
  }

  return {
    ok: true,
    errors: [],
    data: {
      intent_id: intentId,
      z3_verdict: rec.z3_verdict as Z3Verdict,
      unsat_core_rule_ids: [...(rec.unsat_core_rule_ids as string[])],
      cited_node_uids: citedUids,
      action_type: rec.action_type as SpatialIntentActionType,
      target_time_start_ms: rec.target_time_start_ms as number | null,
      target_time_end_ms: rec.target_time_end_ms as number | null,
      payload_json: rec.payload_json as string,
      ledger_sha256: ledgerSha,
    },
  };
}

/**
 * Item 24 — Stateful Frontend IPC Contract Guard.
 * Validates incoming stream batches; on ANY schema/contract violation, rejects the malformed batch
 * and deterministically retains the last known-valid frame without tearing down the 3D viewport.
 */
export class IpcFrameGuard<T> {
  private lastValidFrame: readonly T[] = [];
  private lastValidAtMs = 0;
  private rejectedFrameCount = 0;
  private lastErrorSummary: string | null = null;

  constructor(private readonly validator: (item: unknown) => ValidationResult<T>) {}

  ingestBatch(rawItems: unknown, observedAtMs: number): {
    accepted: boolean;
    frame: readonly T[];
    rejectedCount: number;
    lastError: string | null;
  } {
    if (!Array.isArray(rawItems)) {
      this.rejectedFrameCount += 1;
      this.lastErrorSummary = 'IPC batch payload must be an array';
      return {
        accepted: false,
        frame: this.lastValidFrame,
        rejectedCount: this.rejectedFrameCount,
        lastError: this.lastErrorSummary,
      };
    }

    const validated: T[] = [];
    for (let i = 0; i < rawItems.length; i++) {
      const res = this.validator(rawItems[i]);
      if (!res.ok || !res.data) {
        this.rejectedFrameCount += 1;
        this.lastErrorSummary = `Row[${i}]: ${res.errors.join('; ')}`;
        // Retain last valid frame untouched!
        return {
          accepted: false,
          frame: this.lastValidFrame,
          rejectedCount: this.rejectedFrameCount,
          lastError: this.lastErrorSummary,
        };
      }
      validated.push(res.data);
    }

    this.lastValidFrame = validated;
    this.lastValidAtMs = observedAtMs;
    this.lastErrorSummary = null;
    return {
      accepted: true,
      frame: this.lastValidFrame,
      rejectedCount: this.rejectedFrameCount,
      lastError: null,
    };
  }

  getLastValidFrame(): readonly T[] {
    return this.lastValidFrame;
  }

  getStats(): {
    recordCount: number;
    lastValidAtMs: number;
    rejectedFrameCount: number;
    lastErrorSummary: string | null;
  } {
    return {
      recordCount: this.lastValidFrame.length,
      lastValidAtMs: this.lastValidAtMs,
      rejectedFrameCount: this.rejectedFrameCount,
      lastErrorSummary: this.lastErrorSummary,
    };
  }
}

export function vesselClassKeyFromId(classId: number): VesselClassKey {
  return VESSEL_CLASS_KEYS[classId] ?? 'unknown';
}

export function vesselClassIdFromHullCategory(hullCategory?: string | null): number {
  const norm = (hullCategory || '').toLowerCase();
  if (norm.includes('hsc') || norm.includes('catamaran') || norm.includes('fast')) return 1;
  if (norm.includes('tanker') || norm.includes('lng') || norm.includes('chem')) return 3;
  if (norm.includes('container') || norm.includes('feeder')) return 4;
  if (norm.includes('tug') || norm.includes('offshore') || norm.includes('pilot') || norm.includes('workboat')) return 5;
  if (norm.includes('cargo') || norm.includes('bulk') || norm.includes('coaster')) return 2;
  if (/ro-?pax|ro-?ro|ferry|passenger/.test(norm)) return 0;
  return VESSEL_CLASS_KEYS.indexOf('unknown');
}

export function classifyFreshnessState(
  validTimeMs: number,
  systemTimeMs: number,
  isScrubbing4D: boolean,
  staleThresholdMs = 300_000
): DataFreshnessCode {
  if (isScrubbing4D) return 2;
  return Math.abs(systemTimeMs - validTimeMs) > staleThresholdMs ? 1 : 0;
}
