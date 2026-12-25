/**
 * CAELUS Task 11 PR 2 — Morning Brief & Watch Alerts Endpoint (`GET` / `POST /api/v1/core/morning-brief`).
 *
 * - GET: returns live Task 05 Watch Agent events (`watch_alert`, `conflict`, `regulation_change`)
 *   from D1 Sea Memory, daily neuron quota telemetry, and any already-cached Morning Brief for today.
 * - POST: generates a 1-minute written Morning Brief once per user/role/locale per UTC day and caches it
 *   in D1 Sea Memory `facts` (TTL 24h) + isolate memory.
 * - Respects Cloudflare Workers AI's 10,000-neuron daily free quota: only invokes Western-only
 *   `@cf/meta/llama-3.1-8b-instruct-fast` when `env.AI` is bound AND `neurons_used_today < 8,000`;
 *   otherwise falls back cleanly to `buildDeterministicMorningBrief` (0 neurons, 0 external calls).
 */
import { jsonResponse, type D1DatabaseLike, type PagesContext } from '../../_shared';
import type { CaelusLocale } from '../../../../src/i18n';
import type { MenuPersonaId } from '../../../../src/domain/navigation/menuModel';
import { buildDeterministicMorningBrief } from '../../../../src/domain/today/bugunEngine';
import { sha256Hex } from '../_live_maritime_edge';
import { currentUser } from '../company/_auth';
import {
  beginAgentRun,
  finishAgentRun,
  FREE_PLAN_DAILY_NEURON_LIMIT,
  getLatestFact,
  getSeaMemoryOverview,
  listRecentEvents,
  writeFact,
} from '../agents/_sea_memory';
import type { SeaMemoryEvent } from '../agents/_types';

export const MORNING_BRIEF_AI_MODEL = '@cf/meta/llama-3.1-8b-instruct-fast';
export const MORNING_BRIEF_DAILY_NEURON_CEILING = 8_000;
const MORNING_BRIEF_ESTIMATED_NEURONS = 35;
const MORNING_BRIEF_TTL_S = 86_400;
const MORNING_BRIEF_AI_TIMEOUT_MS = 4_000;

const BANNED_OUTPUT_RE =
  /\b(asistan|assistant|komuta alanı|egemen komuta|egemen platform|yeni nesil|operasyon resmi|taktik|devrimsel|sinerji)\b/i;

export interface CachedMorningBriefRecord {
  readonly text: string;
  readonly date_utc: string;
  readonly role: MenuPersonaId;
  readonly locale: CaelusLocale;
  readonly source: 'workers_ai' | 'deterministic';
  readonly quota_fallback: boolean;
  readonly generated_utc: string;
}

const isolateBriefCache = new Map<string, CachedMorningBriefRecord>();

export function clearMorningBriefCacheForTests(): void {
  isolateBriefCache.clear();
}

function normalizeLocale(raw: unknown): CaelusLocale {
  if (raw === 'tr' || raw === 'en' || raw === 'el' || raw === 'fr') return raw;
  return 'en';
}

function normalizeRole(raw: unknown): MenuPersonaId {
  if (raw === 'captain' || raw === 'fleet_manager' || raw === 'finance' || raw === 'agent') {
    return raw;
  }
  return 'fleet_manager';
}

interface CallerCompanyScope {
  readonly userId: string | null;
  readonly companyIds: ReadonlySet<string>;
  readonly allowedVesselImos: ReadonlySet<string>;
}

interface ScopedWatchAlert {
  readonly id: string;
  readonly kind: string;
  readonly subjectKind: string;
  readonly subjectId: string;
  readonly createdUtc: string;
  readonly payload: Record<string, unknown>;
}

function normalizeImo(raw: unknown): string {
  return String(raw ?? '')
    .replace(/^IMO\s*/i, '')
    .trim()
    .toUpperCase();
}

/**
 * Resolves the caller's verified company memberships and owned vessel IMOs strictly from
 * the authenticated `caelus_sid` session cookie in D1 (`sessions` -> `memberships` -> `ships`).
 * Unauthenticated query params (`company_id`, `userKey`) NEVER grant access to any company.
 */
async function resolveCallerCompanyScope(
  db: D1DatabaseLike | undefined,
  req: Request,
  requestedCompanyId: unknown
): Promise<CallerCompanyScope> {
  const empty: CallerCompanyScope = {
    userId: null,
    companyIds: new Set<string>(),
    allowedVesselImos: new Set<string>(),
  };
  if (!db) return empty;

  let user: { id: string } | null = null;
  try {
    user = await currentUser(db, req);
  } catch {
    return empty;
  }
  if (!user) return empty;

  const authorizedCompanyIds = new Set<string>();
  try {
    const memRes = await db
      .prepare('SELECT company_id FROM memberships WHERE user_id = ?')
      .bind(user.id)
      .all<{ company_id: string }>();
    for (const row of memRes.results ?? []) {
      const cid = typeof row.company_id === 'string' ? row.company_id.trim() : '';
      if (cid) authorizedCompanyIds.add(cid);
    }
  } catch {
    return { userId: user.id, companyIds: new Set<string>(), allowedVesselImos: new Set<string>() };
  }

  // Optional `company_id` filter can ONLY narrow within the caller's already-verified memberships.
  const requested = typeof requestedCompanyId === 'string' ? requestedCompanyId.trim() : '';
  const activeCompanyIds = requested
    ? authorizedCompanyIds.has(requested)
      ? new Set<string>([requested])
      : new Set<string>()
    : authorizedCompanyIds;

  const allowedVesselImos = new Set<string>();
  if (activeCompanyIds.size > 0) {
    try {
      const ids = Array.from(activeCompanyIds);
      const placeholders = ids.map(() => '?').join(', ');
      const shipRes = await db
        .prepare(`SELECT imo FROM ships WHERE company_id IN (${placeholders})`)
        .bind(...ids)
        .all<{ imo: string }>();
      for (const row of shipRes.results ?? []) {
        const imo = normalizeImo(row.imo);
        if (imo) allowedVesselImos.add(imo);
      }
    } catch {
      // Fail closed with empty IMO set if `ships` table is unavailable
    }
  }

  return {
    userId: user.id,
    companyIds: activeCompanyIds,
    allowedVesselImos,
  };
}

function sanitizeCompanyFieldsForScope(
  payload: Record<string, unknown>,
  allowedVesselImos: ReadonlySet<string> | null
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...payload };
  if ('affected_company_ships' in out) {
    if (!allowedVesselImos || allowedVesselImos.size === 0 || !Array.isArray(out.affected_company_ships)) {
      out.affected_company_ships = [];
    } else {
      out.affected_company_ships = out.affected_company_ships.filter((imo) =>
        allowedVesselImos.has(normalizeImo(imo))
      );
    }
  }
  if ('task06_decisions' in out) {
    if (!allowedVesselImos || allowedVesselImos.size === 0 || !Array.isArray(out.task06_decisions)) {
      out.task06_decisions = [];
    } else {
      out.task06_decisions = out.task06_decisions.filter(
        (item) =>
          Boolean(item) &&
          typeof item === 'object' &&
          allowedVesselImos.has(normalizeImo((item as { imo?: unknown }).imo))
      );
    }
  }
  return out;
}

function filterAndSanitizeWatchEvent(
  ev: SeaMemoryEvent,
  scope: CallerCompanyScope
): ScopedWatchAlert | null {
  if (ev.kind !== 'watch_alert' && ev.kind !== 'conflict' && ev.kind !== 'regulation_change') {
    return null;
  }

  let rawPayload: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(ev.payload_json) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      rawPayload = parsed as Record<string, unknown>;
    }
  } catch {
    rawPayload = {};
  }

  const hasCompanyIdKey = Object.prototype.hasOwnProperty.call(rawPayload, 'company_id');
  const rawCompanyId = rawPayload.company_id;

  // Case 1: Explicitly company-scoped alert (`payload.company_id` is a non-empty string)
  if (typeof rawCompanyId === 'string') {
    const ownerCompanyId = rawCompanyId.trim();
    if (!ownerCompanyId || !scope.companyIds.has(ownerCompanyId)) {
      return null;
    }
    const sanitized = sanitizeCompanyFieldsForScope(rawPayload, scope.allowedVesselImos);
    sanitized.company_id = ownerCompanyId;
    return {
      id: ev.id,
      kind: ev.kind,
      subjectKind: ev.subject_kind,
      subjectId: ev.subject_id,
      createdUtc: ev.created_utc,
      payload: sanitized,
    };
  }

  // Case 2: Explicit public alert (`payload.company_id === null`)
  if (hasCompanyIdKey && rawCompanyId === null) {
    if (ev.subject_kind === 'company' || ev.subject_kind === 'vessel') {
      return null;
    }
    const sanitized = sanitizeCompanyFieldsForScope(rawPayload, null);
    sanitized.company_id = null;
    return {
      id: ev.id,
      kind: ev.kind,
      subjectKind: ev.subject_kind,
      subjectId: ev.subject_id,
      createdUtc: ev.created_utc,
      payload: sanitized,
    };
  }

  // Case 3: Malformed non-string / non-null `company_id` -> fail closed
  if (hasCompanyIdKey && rawCompanyId !== undefined) {
    return null;
  }

  // Case 4: Legacy pre-existing D1 row lacking `company_id` in payload
  if (ev.subject_kind === 'company') {
    if (!scope.companyIds.has(ev.subject_id)) return null;
  } else if (ev.subject_kind === 'vessel') {
    if (scope.companyIds.size === 0 || !scope.allowedVesselImos.has(normalizeImo(ev.subject_id))) {
      return null;
    }
  }

  const sanitized =
    scope.companyIds.size === 0
      ? sanitizeCompanyFieldsForScope(rawPayload, null)
      : sanitizeCompanyFieldsForScope(rawPayload, scope.allowedVesselImos);
  if (scope.companyIds.size === 0) {
    sanitized.company_id = null;
  }

  return {
    id: ev.id,
    kind: ev.kind,
    subjectKind: ev.subject_kind,
    subjectId: ev.subject_id,
    createdUtc: ev.created_utc,
    payload: sanitized,
  };
}

async function loadScopedWatchAlerts(
  db: D1DatabaseLike | undefined,
  scope: CallerCompanyScope
): Promise<ScopedWatchAlert[]> {
  if (!db) return [];
  const rawEvents = await listRecentEvents(db, { limit: 80 });
  const filtered: ScopedWatchAlert[] = [];
  for (const ev of rawEvents) {
    const safe = filterAndSanitizeWatchEvent(ev, scope);
    if (safe) {
      filtered.push(safe);
      if (filtered.length >= 10) break;
    }
  }
  return filtered;
}

async function resolveScopeKey(scope: CallerCompanyScope, explicitUserKey: unknown): Promise<string> {
  if (scope.userId) {
    const companiesPart = Array.from(scope.companyIds).sort().join(',');
    const hash = await sha256Hex(`user:${scope.userId}:co:${companiesPart}`);
    return `u_${hash.slice(0, 16)}`;
  }
  if (typeof explicitUserKey === 'string') {
    const clean = explicitUserKey.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
    if (clean) return `k_${clean}`;
  }
  return 'anon';
}

function buildCacheSubjectId(scopeKey: string, role: MenuPersonaId, locale: CaelusLocale, dateUtc: string): string {
  return `brief:${scopeKey}:${role}:${locale}:${dateUtc}`;
}

async function readCachedBrief(
  context: PagesContext,
  subjectId: string,
  nowMs: number
): Promise<CachedMorningBriefRecord | null> {
  const mem = isolateBriefCache.get(subjectId);
  if (mem) return mem;
  const db = context.env?.DB;
  if (!db) return null;
  const fact = await getLatestFact<CachedMorningBriefRecord>(db, 'company', subjectId, 'morning_brief', nowMs);
  if (fact && fact.fresh && fact.value && typeof fact.value.text === 'string' && fact.value.text.trim().length > 0) {
    isolateBriefCache.set(subjectId, fact.value);
    return fact.value;
  }
  return null;
}

async function storeCachedBrief(
  context: PagesContext,
  subjectId: string,
  record: CachedMorningBriefRecord,
  nowMs: number
): Promise<void> {
  isolateBriefCache.set(subjectId, record);
  const db = context.env?.DB;
  if (!db) return;
  await writeFact(
    db,
    {
      subject_kind: 'company',
      subject_id: subjectId,
      predicate: 'morning_brief',
      value: record,
      source_id: record.source === 'workers_ai' ? 'workers-ai-llama-3.1-8b' : 'caelus-deterministic-brief',
      source_url: 'caelus://core/morning-brief',
      observed_utc: record.generated_utc,
      ttl_s: MORNING_BRIEF_TTL_S,
      confidence: record.source === 'workers_ai' ? 0.85 : 0.95,
      agent_id: 'watch',
    },
    nowMs
  );
}

function extractAiResponseText(raw: unknown): string | null {
  if (!raw) return null;
  if (typeof raw === 'string') return raw.trim() || null;
  if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (typeof obj.response === 'string' && obj.response.trim()) return obj.response.trim();
    const choices = obj.choices;
    if (Array.isArray(choices) && choices.length > 0) {
      const first = choices[0] as Record<string, unknown>;
      const msg = first?.message as Record<string, unknown> | undefined;
      if (typeof msg?.content === 'string' && msg.content.trim()) return msg.content.trim();
    }
  }
  return null;
}

async function generateWithWorkersAi(
  context: PagesContext,
  params: {
    locale: CaelusLocale;
    role: MenuPersonaId;
    shipsAtSeaCount: number;
    fleetCount: number;
    alertCount: number;
    topHeadlines: readonly string[];
    weatherSummary: string | null;
  }
): Promise<string | null> {
  const ai = context.env?.AI;
  if (!ai) return null;

  const langLabel: Record<CaelusLocale, string> = {
    tr: 'Turkish',
    en: 'English',
    el: 'Greek',
    fr: 'French',
  };
  const systemPrompt = [
    `You are CAELUS Core, a maritime operations brief writer. Write a calm 1-minute morning brief in ${langLabel[params.locale]} (3-4 short sentences, under 100 words).`,
    'Rules: use ONLY the provided real counts and headlines. Never invent ships, ports, weather values, or alerts.',
    'Never use the words "Asistan", "Assistant", "taktik", "yeni nesil", "egemen", "devrimsel", or "sinerji".',
    'Output plain prose only (no markdown bullets, no emojis).',
  ].join(' ');

  const userPrompt = JSON.stringify({
    role: params.role,
    ships_at_sea: params.shipsAtSeaCount,
    registered_fleet: params.fleetCount,
    active_alerts: params.alertCount,
    top_situations: params.topHeadlines.slice(0, 3),
    measured_weather: params.weatherSummary,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MORNING_BRIEF_AI_TIMEOUT_MS);
  try {
    const result = await Promise.race([
      ai.run(MORNING_BRIEF_AI_MODEL, {
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        max_tokens: 200,
        temperature: 0.2,
      }),
      new Promise<never>((_, reject) => {
        controller.signal.addEventListener('abort', () => reject(new Error('AI_TIMEOUT')));
      }),
    ]);
    const text = extractAiResponseText(result);
    if (!text || text.length < 24 || text.length > 900) return null;
    if (BANNED_OUTPUT_RE.test(text)) return null;
    if (params.locale !== 'tr' && /[ğĞşŞıİ]/.test(text)) return null;
    return text.replace(/\s+/g, ' ').trim();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const nowMs = Date.now();
  const dateUtc = new Date(nowMs).toISOString().slice(0, 10);
  const url = new URL(context.request.url);
  const locale = normalizeLocale(url.searchParams.get('locale'));
  const role = normalizeRole(url.searchParams.get('role'));
  const db = context.env?.DB;
  const callerScope = await resolveCallerCompanyScope(
    db,
    context.request,
    url.searchParams.get('company_id')
  );
  const scopeKey = await resolveScopeKey(callerScope, url.searchParams.get('userKey'));
  const subjectId = buildCacheSubjectId(scopeKey, role, locale, dateUtc);

  const [overview, watchAlerts, cachedBrief] = await Promise.all([
    getSeaMemoryOverview(db, nowMs),
    loadScopedWatchAlerts(db, callerScope),
    readCachedBrief(context, subjectId, nowMs),
  ]);

  return jsonResponse(
    {
      ok: true,
      date_utc: dateUtc,
      watch_alerts: watchAlerts,
      cached_brief: cachedBrief,
      neurons_used_today: overview.neurons_used_today,
      daily_neuron_limit: overview.daily_neuron_limit || FREE_PLAN_DAILY_NEURON_LIMIT,
    },
    200,
    { Vary: 'Cookie' }
  );
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const dateUtc = nowIso.slice(0, 10);

  let body: Record<string, unknown> = {};
  try {
    const parsed = (await context.request.json()) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      body = parsed as Record<string, unknown>;
    }
  } catch {
    body = {};
  }

  const locale = normalizeLocale(body.locale);
  const role = normalizeRole(body.role);
  const db = context.env?.DB;
  const callerScope = await resolveCallerCompanyScope(db, context.request, body.company_id);
  const scopeKey = await resolveScopeKey(callerScope, body.userKey);
  const subjectId = buildCacheSubjectId(scopeKey, role, locale, dateUtc);

  const [overview, watchAlerts, existing] = await Promise.all([
    getSeaMemoryOverview(db, nowMs),
    loadScopedWatchAlerts(db, callerScope),
    readCachedBrief(context, subjectId, nowMs),
  ]);

  // 1. Once-per-day cache hit (0 neurons)
  if (existing) {
    return jsonResponse(
      {
        ok: true,
        cached: true,
        neurons_used: 0,
        neurons_used_today: overview.neurons_used_today,
        daily_neuron_limit: overview.daily_neuron_limit || FREE_PLAN_DAILY_NEURON_LIMIT,
        watch_alerts: watchAlerts,
        brief: existing,
      },
      200,
      { Vary: 'Cookie' }
    );
  }

  const shipsAtSeaCount = Math.max(0, Math.min(9999, Math.round(Number(body.shipsAtSeaCount ?? 0) || 0)));
  const fleetCount = Math.max(0, Math.min(9999, Math.round(Number(body.fleetCount ?? 0) || 0)));
  const alertCount = Math.max(0, Math.min(9999, Math.round(Number(body.alertCount ?? 0) || 0)));
  const topHeadlines = Array.isArray(body.topHeadlines)
    ? body.topHeadlines.map((h) => String(h).slice(0, 140)).filter(Boolean).slice(0, 3)
    : [];
  const weatherSummary =
    typeof body.weatherSummary === 'string' && body.weatherSummary.trim().length > 0
      ? body.weatherSummary.trim().slice(0, 120)
      : null;

  const quotaAvailable = overview.neurons_used_today < MORNING_BRIEF_DAILY_NEURON_CEILING;
  let aiText: string | null = null;
  let neuronsUsed = 0;

  // 2. Attempt Workers AI generation strictly within the 10,000-neuron daily free quota
  if (context.env?.AI && quotaAvailable) {
    const run = await beginAgentRun(db, 'watch', nowMs);
    aiText = await generateWithWorkersAi(context, {
      locale,
      role,
      shipsAtSeaCount,
      fleetCount,
      alertCount,
      topHeadlines,
      weatherSummary,
    });
    neuronsUsed = aiText ? MORNING_BRIEF_ESTIMATED_NEURONS : 0;
    await finishAgentRun(db, {
      runId: run.runId,
      status: aiText ? 'ok' : 'degraded',
      itemsWritten: aiText ? 1 : 0,
      neuronsUsed,
      error: aiText ? null : 'AI_FALLBACK_USED',
      nowMs: Date.now(),
    });
  }

  // 3. Deterministic fallback whenever AI is unbound, quota-capped, or unavailable
  const text =
    aiText ??
    buildDeterministicMorningBrief({
      locale,
      role,
      shipsAtSeaCount,
      alertCount,
      topHeadlines,
      weatherSummary,
    });

  const record: CachedMorningBriefRecord = {
    text,
    date_utc: dateUtc,
    role,
    locale,
    source: aiText ? 'workers_ai' : 'deterministic',
    quota_fallback: Boolean(context.env?.AI && !quotaAvailable),
    generated_utc: nowIso,
  };

  await storeCachedBrief(context, subjectId, record, nowMs);

  return jsonResponse(
    {
      ok: true,
      cached: false,
      neurons_used: neuronsUsed,
      neurons_used_today: overview.neurons_used_today + neuronsUsed,
      daily_neuron_limit: overview.daily_neuron_limit || FREE_PLAN_DAILY_NEURON_LIMIT,
      watch_alerts: watchAlerts,
      brief: record,
    },
    200,
    { Vary: 'Cookie' }
  );
}
