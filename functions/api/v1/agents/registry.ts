/**
 * CAELUS Agent Network Registry, Chained Post-Write Pipeline (Verifier -> Watch),
 * Scheduled Cron Dispatcher, and Live Dashboard Snapshot (`functions/api/v1/agents/registry.ts`).
 */
import type { D1DatabaseLike, PagesEnv } from '../../_shared';
import { ensureSeaMemorySchema } from './_schema';
import {
  getAgentSourceHealth,
  getSeaMemoryOverview,
  utcDayStartIso,
} from './_sea_memory';
import type {
  AgentDashboardEntry,
  AgentId,
  AgentRunContext,
  AgentRunStatus,
  AgentTrigger,
  CaelusAgent,
  RunReport,
  SeaMemoryOverview,
  SubjectKind,
} from './_types';
import { portAgent } from './port';
import { regulationAgent } from './regulation';
import { seaWeatherAgent } from './seaWeather';
import { trafficAgent } from './traffic';
import { verifierAgent } from './verifier';
import { vesselIdentityAgent } from './vesselIdentity';
import { watchAgent } from './watch';

export const CAELUS_AGENTS: readonly CaelusAgent[] = [
  seaWeatherAgent,
  trafficAgent,
  regulationAgent,
  portAgent,
  vesselIdentityAgent,
  verifierAgent,
  watchAgent,
];

const AGENT_BY_ID = new Map<AgentId, CaelusAgent>(CAELUS_AGENTS.map((a) => [a.id, a]));

export function getCaelusAgent(id: AgentId): CaelusAgent {
  const agent = AGENT_BY_ID.get(id);
  if (!agent) throw new Error(`UNKNOWN_CAELUS_AGENT:${id}`);
  return agent;
}

/**
 * Executes a single sensing agent and automatically chains `verifier` -> `watch`
 * whenever new facts were written (matching the Sea Memory event-driven architecture).
 */
export async function runAgentPipeline(
  ctx: AgentRunContext,
  agentId: AgentId,
  trigger: AgentTrigger,
  options: { chainPostAgents?: boolean } = {}
): Promise<{
  primary: RunReport;
  verifier: RunReport | null;
  watch: RunReport | null;
}> {
  const agent = getCaelusAgent(agentId);
  const primary = await agent.run(ctx, trigger);

  const shouldChain =
    options.chainPostAgents !== false &&
    agentId !== 'verifier' &&
    agentId !== 'watch' &&
    primary.written_keys.length > 0;

  if (!shouldChain) {
    return { primary, verifier: null, watch: null };
  }

  const batchTrigger: AgentTrigger = {
    kind: 'event',
    batchKeys: primary.written_keys,
    reason: `post_write:${agentId}:${primary.run_id}`,
  };
  const verifier = await verifierAgent.run(ctx, batchTrigger);
  const watch = await watchAgent.run(ctx, batchTrigger);
  return { primary, verifier, watch };
}

/**
 * Determines which scheduled agents are due at a given UTC timestamp on the shared 5-minute cron.
 * Staggered across 5-minute slots so a single Workers Free Plan invocation never exceeds CPU or D1 query caps:
 *   - Every 10 min (`minute % 10 === 0`): `traffic`
 *   - Hourly (`minute === 5`): `sea-weather`
 *   - 6-hourly (`hour % 6 === 0 && minute === 25`): `port`
 *   - Daily (`hour === 4 && minute === 35`): `regulation`
 */
export function selectDueScheduledAgents(nowMs: number): AgentId[] {
  const d = new Date(nowMs);
  const min = d.getUTCMinutes();
  const hour = d.getUTCHours();
  const due: AgentId[] = [];
  if (min % 10 === 0) due.push('traffic');
  if (min === 5) due.push('sea-weather');
  if (hour % 6 === 0 && min === 25) due.push('port');
  if (hour === 4 && min === 35) due.push('regulation');
  return due;
}

export interface ScheduledTickSummary {
  ok: boolean;
  ts_utc: string;
  due_agents: AgentId[];
  reports: RunReport[];
}

export async function runScheduledAgentsTick(
  env: PagesEnv,
  options: {
    nowMs?: number;
    fetchFn?: typeof fetch;
    forceAgents?: AgentId[];
  } = {}
): Promise<ScheduledTickSummary> {
  const nowMs = options.nowMs ?? Date.now();
  const due = options.forceAgents ?? selectDueScheduledAgents(nowMs);
  const reports: RunReport[] = [];

  if (!env.DB || due.length === 0) {
    return {
      ok: true,
      ts_utc: new Date(nowMs).toISOString(),
      due_agents: due,
      reports,
    };
  }

  const ctx: AgentRunContext = {
    env,
    db: env.DB,
    fetchFn: options.fetchFn,
    nowFn: () => nowMs,
  };

  const batchKeys: Array<{ subject_kind: SubjectKind; subject_id: string; predicate: string }> = [];
  for (const agentId of due) {
    const res = await runAgentPipeline(ctx, agentId, { kind: 'schedule' }, { chainPostAgents: false });
    reports.push(res.primary);
    batchKeys.push(...res.primary.written_keys);
  }

  if (batchKeys.length > 0) {
    const verReport = await verifierAgent.run(ctx, {
      kind: 'event',
      batchKeys,
      reason: 'cron_batch_verify',
    });
    reports.push(verReport);
    const watchReport = await watchAgent.run(ctx, {
      kind: 'event',
      batchKeys,
      reason: 'cron_batch_watch',
    });
    reports.push(watchReport);
  }

  return {
    ok: reports.every((r) => r.status !== 'error'),
    ts_utc: new Date(nowMs).toISOString(),
    due_agents: due,
    reports,
  };
}

interface AgentRunRow {
  id: string;
  agent_id: string;
  started_utc: string;
  ended_utc: string | null;
  status: AgentRunStatus;
  items_written: number;
  neurons_used: number;
  error: string | null;
}

interface TodayTotalsRow {
  agent_id: string;
  runs_today: number;
  items_today: number;
  neurons_today: number;
}

export async function getAgentDashboardSnapshot(
  db: D1DatabaseLike | undefined,
  nowMs: number = Date.now()
): Promise<{
  memory_backed: boolean;
  sea_memory: SeaMemoryOverview;
  sea_agents: AgentDashboardEntry[];
}> {
  const seaMemory = await getSeaMemoryOverview(db, nowMs);
  const latestByAgent = new Map<string, AgentRunRow>();
  const todayByAgent = new Map<string, TodayTotalsRow>();

  if (db) {
    await ensureSeaMemorySchema(db);
    const dayStart = utcDayStartIso(nowMs);
    const [latestRes, todayRes] = await Promise.all([
      db
        .prepare(
          // One index lookup per agent: grouping the table read every run ever recorded.
          `SELECT r.*
           FROM json_each(?) j
           CROSS JOIN agent_runs r
           WHERE r.agent_id = j.value
             AND r.started_utc = (SELECT MAX(l.started_utc) FROM agent_runs l WHERE l.agent_id = j.value)`
        )
        .bind(JSON.stringify(CAELUS_AGENTS.map((a) => a.id)))
        .all<AgentRunRow>(),
      db
        .prepare(
          `SELECT agent_id,
                  COUNT(*) AS runs_today,
                  COALESCE(SUM(items_written), 0) AS items_today,
                  COALESCE(SUM(neurons_used), 0) AS neurons_today
           FROM agent_runs
           INDEXED BY idx_agent_runs_started
           WHERE started_utc >= ?
           GROUP BY agent_id`
        )
        .bind(dayStart)
        .all<TodayTotalsRow>(),
    ]);
    for (const row of latestRes.results ?? []) latestByAgent.set(row.agent_id, row);
    for (const row of todayRes.results ?? []) todayByAgent.set(row.agent_id, row);
  }

  const seaAgents: AgentDashboardEntry[] = [];
  for (const agent of CAELUS_AGENTS) {
    const last = latestByAgent.get(agent.id) ?? null;
    const today = todayByAgent.get(agent.id) ?? null;
    const healthMap = db ? await getAgentSourceHealth(db, agent.id) : new Map();

    const sources = agent.sources.map((src) => {
      const h = healthMap.get(src.id);
      return {
        id: src.id,
        label: src.label,
        url: src.url,
        status: (h?.status ?? 'up') as 'up' | 'degraded' | 'down',
        consecutive_failures: Number(h?.consecutive_failures ?? 0),
        last_ok_utc: h?.last_ok_utc ?? null,
        last_error_utc: h?.last_error_utc ?? null,
      };
    });

    const lastDurationMs =
      last?.started_utc && last?.ended_utc
        ? Math.max(0, Date.parse(last.ended_utc) - Date.parse(last.started_utc))
        : null;

    seaAgents.push({
      id: agent.id,
      legacy_id: agent.legacySpecialistId,
      label_tr: agent.labelTr,
      label_en: agent.labelEn,
      label_el: agent.labelEl,
      label_fr: agent.labelFr,
      schedule: agent.schedule,
      model_tier: agent.modelTier,
      max_steps: agent.maxSteps,
      daily_neuron_budget: agent.dailyNeuronBudget,
      status: last ? last.status : 'idle',
      last_run_utc: last?.started_utc ?? null,
      last_ended_utc: last?.ended_utc ?? null,
      last_duration_ms: Number.isFinite(lastDurationMs) ? lastDurationMs : null,
      items_written_last: Number(last?.items_written ?? 0),
      items_written_today: Number(today?.items_today ?? 0),
      neurons_used_today: Number(today?.neurons_today ?? 0),
      runs_today: Number(today?.runs_today ?? 0),
      last_error: last?.error ?? null,
      sources,
      sources_up: sources.filter((s) => s.status === 'up').length,
      sources_down: sources.filter((s) => s.status === 'down').length,
    });
  }

  return {
    memory_backed: Boolean(db),
    sea_memory: seaMemory,
    sea_agents: seaAgents,
  };
}
