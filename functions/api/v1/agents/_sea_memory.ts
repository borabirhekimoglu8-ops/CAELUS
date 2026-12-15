/**
 * CAELUS Sea Memory ("Deniz Hafızası") core persistence, freshness, multi-source confidence,
 * conflict detection, idempotent evidence hashing, neuron budget enforcement, and
 * 3-failure source fallback chain engine.
 */
import type { D1DatabaseLike } from '../../_shared';
import { sha256Hex } from '../_live_maritime_edge';
import { ensureSeaMemorySchema } from './_schema';
import type {
  AgentId,
  AgentRunStatus,
  AgentSourceDescriptor,
  FactInput,
  QueriedFact,
  SeaMemoryEvent,
  SeaMemoryOverview,
  SourceHealthState,
  StoredFact,
  SubjectKind,
} from './_types';

export const FREE_PLAN_DAILY_NEURON_LIMIT = 10_000;
/** Reserve headroom for user interactive chat; background agents never cross 2,000 neurons/day combined. */
export const AGENTS_GLOBAL_DAILY_NEURON_CEILING = 2_000;
export const SOURCE_FAILURE_SWITCH_THRESHOLD = 3;

export function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'number') return Number.isFinite(value) ? JSON.stringify(value) : 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`)
    .join(',')}}`;
}

export function normalizeSubjectId(kind: SubjectKind, rawId: string): string {
  const trimmed = String(rawId || '').trim();
  if (kind === 'port' || kind === 'country') return trimmed.toUpperCase();
  if (kind === 'strait') return trimmed.toLowerCase();
  if (kind === 'vessel') return trimmed.replace(/^IMO\s*/i, '').trim().toUpperCase();
  return trimmed;
}

export async function computeEvidenceHash(input: {
  subject_kind: SubjectKind;
  subject_id: string;
  predicate: string;
  value_json: string;
  unit: string | null;
  source_id: string;
  observed_utc: string;
}): Promise<string> {
  return sha256Hex(
    canonicalJson({
      subject_kind: input.subject_kind,
      subject_id: input.subject_id,
      predicate: input.predicate,
      value_json: input.value_json,
      unit: input.unit ?? null,
      source_id: input.source_id,
      observed_utc: input.observed_utc,
    })
  );
}

/**
 * Freshness contract: a fact is fresh strictly when `now - observed_utc < ttl_s`.
 * Stale facts are still returned, flagged with `fresh: false` and their exact `age_s`.
 */
export function evaluateFactFreshness(
  fact: StoredFact,
  nowMs: number = Date.now()
): QueriedFact {
  const obsMs = Date.parse(fact.observed_utc);
  const ageS = Number.isFinite(obsMs) ? Math.max(0, Math.floor((nowMs - obsMs) / 1000)) : Number.MAX_SAFE_INTEGER;
  const fresh = ageS < fact.ttl_s;
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(fact.value_json);
  } catch {
    parsed = fact.value_json;
  }
  return {
    ...fact,
    value: parsed,
    age_s: ageS,
    fresh,
  };
}

/**
 * Pure multi-source agreement check between two fact values for a predicate.
 * Uses maritime-domain tolerances for numeric sensor values (waves, wind, ship dimensions, coords)
 * and exact normalized comparison for identifiers/strings/booleans.
 */
export function valuesAgree(predicate: string, a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || a === undefined || b === undefined) return false;

  if (typeof a === 'number' && typeof b === 'number') {
    if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
    const diff = Math.abs(a - b);
    const scale = Math.max(Math.abs(a), Math.abs(b), 1e-6);
    if (predicate.includes('wave') || predicate.includes('swell')) {
      return diff <= Math.max(0.35, 0.2 * scale);
    }
    if (predicate.includes('wind')) {
      return diff <= Math.max(3.0, 0.18 * scale);
    }
    if (predicate.includes('visib')) {
      return diff <= Math.max(1.0, 0.25 * scale);
    }
    if (predicate.includes('loa') || predicate.includes('beam') || predicate.includes('draft')) {
      return diff <= Math.max(1.0, 0.02 * scale);
    }
    if (predicate.includes('gt') || predicate.includes('tonnage')) {
      return diff <= Math.max(50, 0.03 * scale);
    }
    return diff <= Math.max(0.05, 0.05 * scale);
  }

  if (typeof a === 'string' && typeof b === 'string') {
    return a.trim().toLowerCase() === b.trim().toLowerCase();
  }

  if (typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const objA = a as Record<string, unknown>;
    const objB = b as Record<string, unknown>;

    if (predicate === 'marine_weather') {
      const checks: Array<[string, string]> = [
        ['wave_height_m', 'wave'],
        ['wind_kn', 'wind'],
      ];
      let compared = 0;
      for (const [key, subPred] of checks) {
        if (typeof objA[key] === 'number' && typeof objB[key] === 'number') {
          compared += 1;
          if (!valuesAgree(subPred, objA[key], objB[key])) return false;
        }
      }
      return compared > 0 || canonicalJson(objA) === canonicalJson(objB);
    }

    if (predicate === 'vessel_position') {
      if (
        typeof objA.lat === 'number' &&
        typeof objB.lat === 'number' &&
        typeof objA.lon === 'number' &&
        typeof objB.lon === 'number'
      ) {
        return Math.abs(objA.lat - objB.lat) <= 0.05 && Math.abs(objA.lon - objB.lon) <= 0.05;
      }
    }

    if (predicate === 'vessel_identity') {
      // Compare non-null core identity fields that both sources supply
      const sharedFields: Array<[string, string]> = [
        ['flagIso2', 'flag'],
        ['loaM', 'loa'],
        ['beamM', 'beam'],
        ['grossTonnage', 'gt'],
        ['buildYear', 'year'],
      ];
      let compared = 0;
      for (const [k, subPred] of sharedFields) {
        if (objA[k] != null && objB[k] != null) {
          compared += 1;
          if (!valuesAgree(subPred, objA[k], objB[k])) return false;
        }
      }
      if (compared > 0) return true;
      if (typeof objA.name === 'string' && typeof objB.name === 'string') {
        return objA.name.trim().toLowerCase() === objB.name.trim().toLowerCase();
      }
    }

    return canonicalJson(objA) === canonicalJson(objB);
  }

  return canonicalJson(a) === canonicalJson(b);
}

export interface ConfidenceAssessment {
  confidence: number;
  independent_sources: number;
  agreeing_sources: number;
  conflict: boolean;
  conflict_pairs: Array<{
    source_a: string;
    source_b: string;
    url_a: string;
    url_b: string;
    value_a: unknown;
    value_b: unknown;
  }>;
}

/**
 * Pure confidence calculation over latest facts from independent sources for one (subject, predicate):
 * - 1 source = 0.60
 * - 2 agreeing independent sources = 0.85
 * - 3+ agreeing independent sources = 0.95
 * - Disagreement lowers confidence below single-source baseline and reports `conflict: true`.
 */
export function computeConfidenceFromFacts(
  predicate: string,
  facts: Array<{ source_id: string; source_url: string; value: unknown; observed_utc: string }>
): ConfidenceAssessment {
  // Keep newest fact per distinct source_id so duplicate observations from one provider never inflate confidence
  const bySource = new Map<
    string,
    { source_id: string; source_url: string; value: unknown; observed_utc: string }
  >();
  const sorted = [...facts].sort(
    (a, b) => Date.parse(b.observed_utc) - Date.parse(a.observed_utc) || a.source_id.localeCompare(b.source_id)
  );
  for (const f of sorted) {
    if (!bySource.has(f.source_id)) bySource.set(f.source_id, f);
  }

  const distinct = Array.from(bySource.values());
  const n = distinct.length;
  if (n === 0) {
    return { confidence: 0, independent_sources: 0, agreeing_sources: 0, conflict: false, conflict_pairs: [] };
  }
  if (n === 1) {
    return { confidence: 0.6, independent_sources: 1, agreeing_sources: 1, conflict: false, conflict_pairs: [] };
  }

  // Cluster independent sources by mutual agreement
  const clusters: Array<typeof distinct> = [];
  for (const item of distinct) {
    const match = clusters.find((cl) => valuesAgree(predicate, cl[0].value, item.value));
    if (match) match.push(item);
    else clusters.push([item]);
  }

  const conflictPairs: ConfidenceAssessment['conflict_pairs'] = [];
  for (let i = 0; i < distinct.length; i++) {
    for (let j = i + 1; j < distinct.length; j++) {
      if (!valuesAgree(predicate, distinct[i].value, distinct[j].value)) {
        conflictPairs.push({
          source_a: distinct[i].source_id,
          source_b: distinct[j].source_id,
          url_a: distinct[i].source_url,
          url_b: distinct[j].source_url,
          value_a: distinct[i].value,
          value_b: distinct[j].value,
        });
      }
    }
  }

  clusters.sort((a, b) => b.length - a.length);
  const largest = clusters[0].length;
  const hasConflict = conflictPairs.length > 0;

  if (!hasConflict) {
    const conf = n >= 3 ? 0.95 : 0.85;
    return {
      confidence: conf,
      independent_sources: n,
      agreeing_sources: n,
      conflict: false,
      conflict_pairs: [],
    };
  }

  // Disagreement lowers confidence strictly below the single-source baseline (0.60) when split,
  // or penalizes consensus when minority disagrees.
  const baseAgree = largest >= 3 ? 0.95 : largest === 2 ? 0.85 : 0.6;
  const ratio = largest / n;
  const lowered = Math.max(0.2, Math.min(0.55, Number((baseAgree * ratio - 0.1).toFixed(2))));
  return {
    confidence: lowered,
    independent_sources: n,
    agreeing_sources: largest,
    conflict: true,
    conflict_pairs: conflictPairs,
  };
}

export async function writeFact(
  db: D1DatabaseLike,
  input: FactInput,
  nowMs: number = Date.now()
): Promise<{ id: string; evidence_hash: string; inserted: boolean }> {
  await ensureSeaMemorySchema(db);
  const subjectId = normalizeSubjectId(input.subject_kind, input.subject_id);
  const valueJson = canonicalJson(input.value);
  const unit = input.unit ?? null;
  const fetchedUtc = input.fetched_utc ?? new Date(nowMs).toISOString();
  const evidenceHash = await computeEvidenceHash({
    subject_kind: input.subject_kind,
    subject_id: subjectId,
    predicate: input.predicate,
    value_json: valueJson,
    unit,
    source_id: input.source_id,
    observed_utc: input.observed_utc,
  });

  const existing = await db
    .prepare('SELECT id FROM facts WHERE evidence_hash = ? LIMIT 1')
    .bind(evidenceHash)
    .first<{ id: string }>();
  if (existing) {
    return { id: existing.id, evidence_hash: evidenceHash, inserted: false };
  }

  const id = `fact_${evidenceHash.slice(0, 20)}`;
  const confidence =
    typeof input.confidence === 'number' && Number.isFinite(input.confidence)
      ? Math.max(0, Math.min(1, input.confidence))
      : 0.6;

  await db
    .prepare(
      `INSERT OR IGNORE INTO facts
        (id, subject_kind, subject_id, predicate, value_json, unit, source_id, source_url, observed_utc, fetched_utc, ttl_s, confidence, agent_id, evidence_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      input.subject_kind,
      subjectId,
      input.predicate,
      valueJson,
      unit,
      input.source_id,
      input.source_url,
      input.observed_utc,
      fetchedUtc,
      Math.max(1, Math.round(input.ttl_s)),
      confidence,
      input.agent_id,
      evidenceHash
    )
    .run();

  return { id, evidence_hash: evidenceHash, inserted: true };
}

export async function queryFacts(
  db: D1DatabaseLike,
  filter: {
    subject_kind: SubjectKind;
    subject_id: string;
    predicate?: string;
    limit?: number;
  },
  nowMs: number = Date.now()
): Promise<QueriedFact[]> {
  await ensureSeaMemorySchema(db);
  const subjectId = normalizeSubjectId(filter.subject_kind, filter.subject_id);
  const limit = Math.max(1, Math.min(100, filter.limit ?? 20));
  const res = filter.predicate
    ? await db
        .prepare(
          `SELECT * FROM facts
           WHERE subject_kind = ? AND subject_id = ? AND predicate = ?
           ORDER BY observed_utc DESC, fetched_utc DESC
           LIMIT ?`
        )
        .bind(filter.subject_kind, subjectId, filter.predicate, limit)
        .all<StoredFact>()
    : await db
        .prepare(
          `SELECT * FROM facts
           WHERE subject_kind = ? AND subject_id = ?
           ORDER BY observed_utc DESC, fetched_utc DESC
           LIMIT ?`
        )
        .bind(filter.subject_kind, subjectId, limit)
        .all<StoredFact>();

  return (res.results ?? []).map((row) => evaluateFactFreshness(row, nowMs));
}

/** Returns the newest fact for `(subject_kind, subject_id, predicate)` (fresh or stale, flagged with `fresh` and `age_s`). */
export async function getLatestFact<T = unknown>(
  db: D1DatabaseLike,
  subjectKind: SubjectKind,
  subjectId: string,
  predicate: string,
  nowMs: number = Date.now()
): Promise<QueriedFact<T> | null> {
  const rows = await queryFacts(
    db,
    { subject_kind: subjectKind, subject_id: subjectId, predicate, limit: 1 },
    nowMs
  );
  return (rows[0] as QueriedFact<T> | undefined) ?? null;
}

export async function emitEvent(
  db: D1DatabaseLike,
  input: {
    kind: string;
    subject_kind: string;
    subject_id: string;
    payload: unknown;
    dedupeKey?: string;
  },
  nowMs: number = Date.now()
): Promise<{ id: string; inserted: boolean }> {
  await ensureSeaMemorySchema(db);
  const createdUtc = new Date(nowMs).toISOString();
  const payloadJson = canonicalJson(input.payload);
  const seed = input.dedupeKey
    ? `ev:${input.kind}:${input.subject_kind}:${input.subject_id}:${input.dedupeKey}`
    : `ev:${input.kind}:${input.subject_kind}:${input.subject_id}:${payloadJson}:${createdUtc}`;
  const hash = await sha256Hex(seed);
  const id = `ev_${hash.slice(0, 20)}`;

  if (input.dedupeKey) {
    const exists = await db.prepare('SELECT id FROM events WHERE id = ? LIMIT 1').bind(id).first<{ id: string }>();
    if (exists) return { id, inserted: false };
  }

  await db
    .prepare(
      `INSERT OR IGNORE INTO events (id, kind, subject_kind, subject_id, payload_json, created_utc, consumed_by)
       VALUES (?, ?, ?, ?, ?, ?, '[]')`
    )
    .bind(id, input.kind, input.subject_kind, input.subject_id, payloadJson, createdUtc)
    .run();

  return { id, inserted: true };
}

export async function listRecentEvents(
  db: D1DatabaseLike,
  opts: { kind?: string; subject_kind?: string; subject_id?: string; limit?: number } = {}
): Promise<SeaMemoryEvent[]> {
  await ensureSeaMemorySchema(db);
  const limit = Math.max(1, Math.min(100, opts.limit ?? 25));
  if (opts.kind && opts.subject_kind && opts.subject_id) {
    const r = await db
      .prepare(
        `SELECT * FROM events WHERE kind = ? AND subject_kind = ? AND subject_id = ?
         ORDER BY created_utc DESC LIMIT ?`
      )
      .bind(opts.kind, opts.subject_kind, opts.subject_id, limit)
      .all<SeaMemoryEvent>();
    return r.results ?? [];
  }
  if (opts.kind) {
    const r = await db
      .prepare('SELECT * FROM events WHERE kind = ? ORDER BY created_utc DESC LIMIT ?')
      .bind(opts.kind, limit)
      .all<SeaMemoryEvent>();
    return r.results ?? [];
  }
  const r = await db
    .prepare('SELECT * FROM events ORDER BY created_utc DESC LIMIT ?')
    .bind(limit)
    .all<SeaMemoryEvent>();
  return r.results ?? [];
}

export async function markEventConsumed(
  db: D1DatabaseLike,
  eventId: string,
  consumerAgentId: string
): Promise<void> {
  await ensureSeaMemorySchema(db);
  const row = await db
    .prepare('SELECT consumed_by FROM events WHERE id = ? LIMIT 1')
    .bind(eventId)
    .first<{ consumed_by: string }>();
  if (!row) return;
  let arr: string[] = [];
  try {
    const parsed = JSON.parse(row.consumed_by);
    if (Array.isArray(parsed)) arr = parsed.map(String);
  } catch {
    arr = [];
  }
  if (!arr.includes(consumerAgentId)) {
    arr.push(consumerAgentId);
    await db
      .prepare('UPDATE events SET consumed_by = ? WHERE id = ?')
      .bind(JSON.stringify(arr), eventId)
      .run();
  }
}

export function utcDayStartIso(nowMs: number = Date.now()): string {
  const d = new Date(nowMs);
  return `${d.toISOString().slice(0, 10)}T00:00:00.000Z`;
}

export async function getNeuronsUsedToday(
  db: D1DatabaseLike,
  agentId?: AgentId,
  nowMs: number = Date.now()
): Promise<number> {
  await ensureSeaMemorySchema(db);
  const dayStart = utcDayStartIso(nowMs);
  const row = agentId
    ? await db
        .prepare('SELECT COALESCE(SUM(neurons_used), 0) AS total FROM agent_runs WHERE agent_id = ? AND started_utc >= ?')
        .bind(agentId, dayStart)
        .first<{ total: number }>()
    : await db
        .prepare('SELECT COALESCE(SUM(neurons_used), 0) AS total FROM agent_runs WHERE started_utc >= ?')
        .bind(dayStart)
        .first<{ total: number }>();
  return Number(row?.total ?? 0);
}

export async function canSpendNeurons(
  db: D1DatabaseLike | undefined,
  agentId: AgentId,
  agentDailyBudget: number,
  requestedNeurons: number,
  nowMs: number = Date.now()
): Promise<{ allowed: boolean; agentUsed: number; globalUsed: number; remaining: number }> {
  if (agentDailyBudget <= 0 || requestedNeurons <= 0) {
    return { allowed: agentDailyBudget > 0, agentUsed: 0, globalUsed: 0, remaining: Math.max(0, agentDailyBudget) };
  }
  if (!db) {
    const allowed = requestedNeurons <= agentDailyBudget && requestedNeurons <= AGENTS_GLOBAL_DAILY_NEURON_CEILING;
    return { allowed, agentUsed: 0, globalUsed: 0, remaining: agentDailyBudget };
  }
  const [agentUsed, globalUsed] = await Promise.all([
    getNeuronsUsedToday(db, agentId, nowMs),
    getNeuronsUsedToday(db, undefined, nowMs),
  ]);
  const agentRem = Math.max(0, agentDailyBudget - agentUsed);
  const globalRem = Math.max(0, AGENTS_GLOBAL_DAILY_NEURON_CEILING - globalUsed);
  const remaining = Math.min(agentRem, globalRem);
  return {
    allowed: requestedNeurons <= remaining,
    agentUsed,
    globalUsed,
    remaining,
  };
}

let agentRunSeq = 0;

export async function beginAgentRun(
  db: D1DatabaseLike | undefined,
  agentId: AgentId,
  nowMs: number = Date.now()
): Promise<{ runId: string; startedUtc: string }> {
  agentRunSeq = (agentRunSeq + 1) >>> 0;
  const startedUtc = new Date(nowMs).toISOString();
  const suffix = (await sha256Hex(`${agentId}:${startedUtc}:${nowMs}:${agentRunSeq}`)).slice(0, 10);
  const runId = `run_${agentId}_${nowMs}_${agentRunSeq}_${suffix}`;
  if (db) {
    await ensureSeaMemorySchema(db);
    await db
      .prepare(
        `INSERT INTO agent_runs (id, agent_id, started_utc, ended_utc, status, items_written, neurons_used, error)
         VALUES (?, ?, ?, NULL, 'running', 0, 0, NULL)`
      )
      .bind(runId, agentId, startedUtc)
      .run();
  }
  return { runId, startedUtc };
}

export async function finishAgentRun(
  db: D1DatabaseLike | undefined,
  params: {
    runId: string;
    status: AgentRunStatus;
    itemsWritten: number;
    neuronsUsed: number;
    error?: string | null;
    nowMs?: number;
  }
): Promise<string> {
  const endedUtc = new Date(params.nowMs ?? Date.now()).toISOString();
  if (db) {
    await ensureSeaMemorySchema(db);
    await db
      .prepare(
        `UPDATE agent_runs
         SET ended_utc = ?, status = ?, items_written = ?, neurons_used = ?, error = ?
         WHERE id = ?`
      )
      .bind(
        endedUtc,
        params.status,
        Math.max(0, Math.round(params.itemsWritten)),
        Math.max(0, Math.round(params.neuronsUsed)),
        params.error ? params.error.slice(0, 500) : null,
        params.runId
      )
      .run();
  }
  return endedUtc;
}

export async function getAgentSourceHealth(
  db: D1DatabaseLike,
  agentId: AgentId
): Promise<Map<string, SourceHealthState>> {
  await ensureSeaMemorySchema(db);
  const res = await db
    .prepare('SELECT * FROM agent_source_health WHERE agent_id = ?')
    .bind(agentId)
    .all<SourceHealthState>();
  const map = new Map<string, SourceHealthState>();
  for (const row of res.results ?? []) map.set(row.source_id, row);
  return map;
}

/**
 * Records a source outcome and enforces the 3-consecutive-failure fallback switch rule:
 * after 3 consecutive failures on a source, marks it `down` and emits a `source_down` event.
 */
export async function recordSourceOutcome(
  db: D1DatabaseLike | undefined,
  params: {
    agentId: AgentId;
    source: AgentSourceDescriptor;
    ok: boolean;
    error?: string | null;
    nextFallbackSourceId?: string | null;
    nowMs?: number;
  }
): Promise<{ status: 'up' | 'degraded' | 'down'; consecutiveFailures: number; emittedSourceDown: boolean }> {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  if (!db) {
    return {
      status: params.ok ? 'up' : 'degraded',
      consecutiveFailures: params.ok ? 0 : 1,
      emittedSourceDown: false,
    };
  }
  await ensureSeaMemorySchema(db);

  const prev = await db
    .prepare('SELECT * FROM agent_source_health WHERE agent_id = ? AND source_id = ? LIMIT 1')
    .bind(params.agentId, params.source.id)
    .first<SourceHealthState>();

  if (params.ok) {
    await db
      .prepare(
        `INSERT INTO agent_source_health
          (agent_id, source_id, source_url, consecutive_failures, status, last_ok_utc, last_error_utc, last_error, switched_at_utc)
         VALUES (?, ?, ?, 0, 'up', ?, ?, NULL, NULL)
         ON CONFLICT(agent_id, source_id) DO UPDATE SET
           source_url = excluded.source_url,
           consecutive_failures = 0,
           status = 'up',
           last_ok_utc = excluded.last_ok_utc,
           last_error = NULL,
           switched_at_utc = NULL`
      )
      .bind(params.agentId, params.source.id, params.source.url, nowIso, prev?.last_error_utc ?? null)
      .run();
    return { status: 'up', consecutiveFailures: 0, emittedSourceDown: false };
  }

  const nextFailures = Number(prev?.consecutive_failures ?? 0) + 1;
  const reachedDown = nextFailures >= SOURCE_FAILURE_SWITCH_THRESHOLD;
  const status: 'degraded' | 'down' = reachedDown ? 'down' : 'degraded';
  const switchedAt = reachedDown ? prev?.switched_at_utc ?? nowIso : prev?.switched_at_utc ?? null;
  const errMsg = (params.error || 'SOURCE_FETCH_FAILED').slice(0, 300);

  await db
    .prepare(
      `INSERT INTO agent_source_health
        (agent_id, source_id, source_url, consecutive_failures, status, last_ok_utc, last_error_utc, last_error, switched_at_utc)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(agent_id, source_id) DO UPDATE SET
         source_url = excluded.source_url,
         consecutive_failures = excluded.consecutive_failures,
         status = excluded.status,
         last_error_utc = excluded.last_error_utc,
         last_error = excluded.last_error,
         switched_at_utc = excluded.switched_at_utc`
    )
    .bind(
      params.agentId,
      params.source.id,
      params.source.url,
      nextFailures,
      status,
      prev?.last_ok_utc ?? null,
      nowIso,
      errMsg,
      switchedAt
    )
    .run();

  let emittedSourceDown = false;
  if (nextFailures === SOURCE_FAILURE_SWITCH_THRESHOLD) {
    const ev = await emitEvent(
      db,
      {
        kind: 'source_down',
        subject_kind: 'agent',
        subject_id: params.agentId,
        payload: {
          agent_id: params.agentId,
          source_id: params.source.id,
          source_url: params.source.url,
          consecutive_failures: nextFailures,
          switched_to: params.nextFallbackSourceId ?? null,
          error: errMsg,
        },
        dedupeKey: `${params.source.id}:${nowIso.slice(0, 13)}`,
      },
      nowMs
    );
    emittedSourceDown = ev.inserted;
  }

  return { status, consecutiveFailures: nextFailures, emittedSourceDown };
}

export interface FallbackSourceCandidate<T> {
  source: AgentSourceDescriptor;
  execute: () => Promise<T | null>;
}

/**
 * Executes an ordered fallback chain of keyless data sources.
 * Sources with >= 3 consecutive failures (`status === 'down'`) are deprioritized behind healthy
 * fallbacks automatically so failing upstreams are bypassed without wasting latency.
 */
export async function executeWithFallbackChain<T>(
  db: D1DatabaseLike | undefined,
  agentId: AgentId,
  candidates: ReadonlyArray<FallbackSourceCandidate<T>>,
  nowMs: number = Date.now()
): Promise<{
  ok: boolean;
  value: T | null;
  source: AgentSourceDescriptor | null;
  attempted: string[];
  eventsEmitted: number;
  lastError: string | null;
}> {
  const healthMap = db ? await getAgentSourceHealth(db, agentId) : new Map<string, SourceHealthState>();
  const healthy: FallbackSourceCandidate<T>[] = [];
  const downed: FallbackSourceCandidate<T>[] = [];
  for (const c of candidates) {
    const h = healthMap.get(c.source.id);
    if (h && h.consecutive_failures >= SOURCE_FAILURE_SWITCH_THRESHOLD) {
      downed.push(c);
    } else {
      healthy.push(c);
    }
  }
  const ordered = [...healthy, ...downed];
  const attempted: string[] = [];
  let eventsEmitted = 0;
  let lastError: string | null = null;

  for (let i = 0; i < ordered.length; i++) {
    const cand = ordered[i];
    const nextFallback = ordered[i + 1]?.source.id ?? null;
    attempted.push(cand.source.id);
    try {
      const value = await cand.execute();
      if (value !== null && value !== undefined) {
        await recordSourceOutcome(db, {
          agentId,
          source: cand.source,
          ok: true,
          nowMs,
        });
        return { ok: true, value, source: cand.source, attempted, eventsEmitted, lastError: null };
      }
      lastError = 'EMPTY_UPSTREAM_RESPONSE';
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    const outcome = await recordSourceOutcome(db, {
      agentId,
      source: cand.source,
      ok: false,
      error: lastError,
      nextFallbackSourceId: nextFallback,
      nowMs,
    });
    if (outcome.emittedSourceDown) eventsEmitted += 1;
  }

  return { ok: false, value: null, source: null, attempted, eventsEmitted, lastError };
}

export async function getSeaMemoryOverview(
  db: D1DatabaseLike | undefined,
  nowMs: number = Date.now()
): Promise<SeaMemoryOverview> {
  if (!db) {
    return {
      total_facts: 0,
      fresh_facts: 0,
      stale_facts: 0,
      open_conflicts: 0,
      open_alerts: 0,
      sources_down: 0,
      neurons_used_today: 0,
      daily_neuron_limit: FREE_PLAN_DAILY_NEURON_LIMIT,
      free_plan_cron_count: 1,
    };
  }
  await ensureSeaMemorySchema(db);
  const dayStart = utcDayStartIso(nowMs);
  const [factsRes, conflictsRow, alertsRow, downRow, neuronsRow] = await Promise.all([
    db.prepare('SELECT observed_utc, ttl_s FROM facts').all<{ observed_utc: string; ttl_s: number }>(),
    db.prepare("SELECT COUNT(*) AS c FROM events WHERE kind = 'conflict' AND created_utc >= ?").bind(dayStart).first<{ c: number }>(),
    db.prepare("SELECT COUNT(*) AS c FROM events WHERE kind = 'watch_alert' AND created_utc >= ?").bind(dayStart).first<{ c: number }>(),
    db.prepare("SELECT COUNT(*) AS c FROM agent_source_health WHERE status = 'down'").first<{ c: number }>(),
    db.prepare('SELECT COALESCE(SUM(neurons_used), 0) AS total FROM agent_runs WHERE started_utc >= ?').bind(dayStart).first<{ total: number }>(),
  ]);

  let fresh = 0;
  let stale = 0;
  for (const row of factsRes.results ?? []) {
    const obsMs = Date.parse(row.observed_utc);
    const ageS = Number.isFinite(obsMs) ? Math.max(0, Math.floor((nowMs - obsMs) / 1000)) : Number.MAX_SAFE_INTEGER;
    if (ageS < row.ttl_s) fresh += 1;
    else stale += 1;
  }

  return {
    total_facts: fresh + stale,
    fresh_facts: fresh,
    stale_facts: stale,
    open_conflicts: Number(conflictsRow?.c ?? 0),
    open_alerts: Number(alertsRow?.c ?? 0),
    sources_down: Number(downRow?.c ?? 0),
    neurons_used_today: Number(neuronsRow?.total ?? 0),
    daily_neuron_limit: FREE_PLAN_DAILY_NEURON_LIMIT,
    free_plan_cron_count: 1,
  };
}
