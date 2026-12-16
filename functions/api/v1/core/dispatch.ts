/**
 * CAELUS Core Agent Dispatch Endpoint (`POST /api/v1/core/dispatch`).
 *
 * Dispatches real Sea Memory specialist agents deterministically on Cloudflare Workers
 * (same-origin CSRF guarded, 0 LLM neurons unless explicitly routed to `regulation` diff summary),
 * records runs in `agent_runs`, chains Verifier + Watch, and returns `CoreDispatchRunResult`.
 */
import { jsonResponse, type PagesContext } from '../../_shared';
import { isDesktopAppOrigin } from '../../_desktop_origin';
import { sha256Hex } from '../_live_maritime_edge';
import { CAELUS_AGENTS, runAgentPipeline } from '../agents/registry';
import type { AgentId, RunReport } from '../agents/_types';
import { detectRequestedPredicates, resolveQuerySubjects } from './_planner';

const LEGACY_TO_SEA_AGENT: Record<string, AgentId> = {
  'caelus-vault-voice-agent': 'sea-weather',
  'caelus-traffic-agent': 'traffic',
  'caelus-web-research-agent': 'regulation',
  'caelus-port-docs-agent': 'port',
  'caelus-vessel-harvester': 'vessel-identity',
  'caelus-spark-verifier': 'verifier',
  'caelus-finance-class-agent': 'watch',
};

function resolveRequestedAgents(requested: string[], prompt: string, subjectsCount: number): AgentId[] {
  const valid = new Set<string>(CAELUS_AGENTS.map((a) => a.id));
  const out: AgentId[] = [];
  for (const raw of requested) {
    const mapped = (LEGACY_TO_SEA_AGENT[raw] ?? raw) as AgentId;
    if (valid.has(mapped) && !out.includes(mapped)) {
      out.push(mapped);
    }
  }
  if (out.length > 0) return out.slice(0, 2);

  const preds = detectRequestedPredicates(prompt);
  if (preds.includes('marine_weather')) out.push('sea-weather');
  if (preds.includes('vessel_identity')) out.push('vessel-identity');
  if (preds.includes('port_nav_warnings')) out.push('port');
  if (preds.includes('strait_queue') || preds.includes('vessel_position')) out.push('traffic');
  if (preds.includes('country_regulations')) out.push('regulation');
  if (out.length === 0) {
    out.push(subjectsCount > 0 ? 'sea-weather' : 'watch');
  }
  return out.slice(0, 2);
}

function isSameOriginOrLocal(request: Request): boolean {
  const origin = request.headers.get('Origin');
  if (!origin || isDesktopAppOrigin(origin)) return true;
  try {
    const reqUrl = new URL(request.url);
    const origUrl = new URL(origin);
    return origUrl.origin === reqUrl.origin;
  } catch {
    return false;
  }
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  if (!isSameOriginOrLocal(context.request)) {
    return jsonResponse({ ok: false, error: 'ORIGIN_NOT_ALLOWED' }, 403);
  }

  let body: { prompt?: string; agents?: string[]; maxSteps?: number } = {};
  try {
    body = (await context.request.json()) as { prompt?: string; agents?: string[]; maxSteps?: number };
  } catch {
    return jsonResponse({ ok: false, error: 'INVALID_JSON' }, 400);
  }

  const prompt = String(body.prompt ?? '').trim().slice(0, 800);
  const requestedAgents = Array.isArray(body.agents) ? body.agents.map(String) : [];
  const maxSteps = Math.max(1, Math.min(8, Number(body.maxSteps) || 4));
  const startedMs = Date.now();
  const subjects = prompt ? resolveQuerySubjects(prompt, []) : [];
  const targetAgents = resolveRequestedAgents(requestedAgents, prompt, subjects.length);

  const allReports: RunReport[] = [];
  const origin = new URL(context.request.url).origin;

  for (const agentId of targetAgents) {
    const matchingSubject =
      agentId === 'vessel-identity'
        ? subjects.find((s) => s.kind === 'vessel')
        : agentId === 'regulation'
          ? subjects.find((s) => s.kind === 'country')
          : agentId === 'port'
            ? subjects.find((s) => s.kind === 'port')
            : subjects.find((s) => s.kind === 'route' || s.kind === 'port' || s.kind === 'strait');

    const pipe = await runAgentPipeline(
      { env: context.env, db: context.env.DB, origin },
      agentId,
      { kind: 'on_demand', subject: matchingSubject, reason: 'core_dispatch_api' }
    );
    allReports.push(pipe.primary);
    if (pipe.verifier) allReports.push(pipe.verifier);
    if (pipe.watch) allReports.push(pipe.watch);
  }

  const totalLatencyMs = Date.now() - startedMs;
  const primaryRunId = allReports[0]?.run_id ?? `run_dispatch_${startedMs}`;
  const createdAtUtc = new Date(startedMs).toISOString();
  const steps = await Promise.all(
    allReports.map(async (r, idx) => ({
      step_index: idx + 1,
      agent_id: r.agent_id,
      model_tier: r.neurons_used > 0 ? 'reasoning' : 'deterministic',
      status: r.status.toUpperCase(),
      cache_hit: r.items_written === 0 && r.status === 'ok',
      tokens_in: 0,
      tokens_out: 0,
      latency_ms: Math.max(1, Date.parse(r.ended_utc) - Date.parse(r.started_utc)),
      summary: `${r.agent_id}: ${r.status} (${r.items_written} items written, ${r.events_emitted} events)`,
      sha256: await sha256Hex(`${r.run_id}|${r.agent_id}|${r.status}|${r.items_written}`),
      timestamp_utc: r.ended_utc,
    }))
  );

  const overallStatus = allReports.every((r) => r.status === 'ok')
    ? 'COMPLETED'
    : allReports.some((r) => r.status === 'ok' || r.status === 'degraded')
      ? 'DEGRADED'
      : 'ERROR';

  return jsonResponse({
    ok: true,
    core_name: 'CAELUS Çekirdek',
    run_id: primaryRunId,
    prompt,
    status: overallStatus,
    max_steps: maxSteps,
    max_tokens: 4096,
    steps_executed: steps.length,
    total_tokens_in: 0,
    total_tokens_out: 0,
    cache_hits: steps.filter((s) => s.cache_hit).length,
    total_latency_ms: totalLatencyMs,
    steps,
    citations: [],
    answer: allReports.map((r) => `${r.agent_id}: ${r.status} (${r.items_written} kayıt)`).join(' · '),
    reports: allReports,
    created_at_utc: createdAtUtc,
  });
}
