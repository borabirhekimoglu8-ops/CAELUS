/**
 * `GET /api/v1/core/agents`
 *
 * Returns live telemetry from D1 Sea Memory (`agent_runs`, `agent_source_health`, `facts`, `events`)
 * for all 7 CAELUS agents: last run, status, items written, neurons used today, and sources up/down.
 * Never fabricates runs or "READY" metrics: agents with no recorded runs report status `'idle'` and `last_run_utc: null`.
 */
import { jsonResponse, type PagesContext } from '../../_shared';
import { getAgentDashboardSnapshot } from '../agents/registry';
import { listRecentEvents } from '../agents/_sea_memory';

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const nowMs = Date.now();
  const db = context.env?.DB;
  const snapshot = await getAgentDashboardSnapshot(db, nowMs);
  const recentEvents = db ? await listRecentEvents(db, { limit: 10 }) : [];

  // Map each of the 7 real Sea Memory agents into the existing `agents` matrix (preserving legacy IDs for UI continuity)
  const agents = snapshot.sea_agents.map((ag) => ({
    id: ag.legacy_id,
    sea_agent_id: ag.id,
    title_tr: ag.label_tr,
    title_en: ag.label_en,
    title_el: ag.label_el,
    title_fr: ag.label_fr,
    schedule: ag.schedule,
    model_tier: ag.model_tier,
    status: ag.status.toUpperCase(),
    max_steps: ag.max_steps,
    daily_neuron_budget: ag.daily_neuron_budget,
    last_run_utc: ag.last_run_utc,
    last_duration_ms: ag.last_duration_ms,
    items_written_last: ag.items_written_last,
    items_written_today: ag.items_written_today,
    neurons_used_today: ag.neurons_used_today,
    runs_today: ag.runs_today,
    sources_up: ag.sources_up,
    sources_down: ag.sources_down,
    sources: ag.sources,
    last_error: ag.last_error,
  }));

  return jsonResponse({
    ok: true,
    core_name: 'CAELUS Core',
    agent_count: agents.length,
    max_steps_cap: 6,
    memory_backed: snapshot.memory_backed,
    sea_memory: snapshot.sea_memory,
    sea_agents: snapshot.sea_agents,
    agents,
    recent_events: recentEvents.map((e) => ({
      id: e.id,
      kind: e.kind,
      subject_kind: e.subject_kind,
      subject_id: e.subject_id,
      created_utc: e.created_utc,
    })),
    timestamp_utc: new Date(nowMs).toISOString(),
  });
}
