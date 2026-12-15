import type { D1DatabaseLike, PagesEnv } from '../../_shared';

export type SubjectKind = 'vessel' | 'port' | 'strait' | 'route' | 'country' | 'company';

export type AgentId =
  | 'sea-weather'
  | 'traffic'
  | 'regulation'
  | 'port'
  | 'vessel-identity'
  | 'verifier'
  | 'watch';

export interface Subject {
  kind: SubjectKind;
  id: string;
  label?: string;
  lat?: number;
  lon?: number;
  country?: string;
}

export interface AgentTrigger {
  kind: 'schedule' | 'event' | 'on_demand';
  subject?: Subject;
  batchKeys?: Array<{ subject_kind: SubjectKind; subject_id: string; predicate: string }>;
  eventIds?: string[];
  reason?: string;
}

export type AgentRunStatus = 'running' | 'ok' | 'degraded' | 'budget_stopped' | 'error';

export interface RunReport {
  run_id: string;
  agent_id: AgentId;
  started_utc: string;
  ended_utc: string;
  status: AgentRunStatus;
  items_written: number;
  neurons_used: number;
  sources_used: string[];
  events_emitted: number;
  written_keys: Array<{ subject_kind: SubjectKind; subject_id: string; predicate: string }>;
  error: string | null;
}

export interface AgentSourceDescriptor {
  id: string;
  label: string;
  url: string;
}

export interface AgentRunContext {
  env: PagesEnv;
  db?: D1DatabaseLike;
  fetchFn?: typeof fetch;
  nowFn?: () => number;
  origin?: string;
  /** Optional custom AI invoker override for deterministic offline tests. */
  aiRun?: (model: string, input: Record<string, unknown>) => Promise<unknown>;
}

/**
 * Unified contract shared by all 7 CAELUS Sea Memory agents.
 * Executed via Cloudflare Cron Trigger + D1 state today (zero Durable Object quota),
 * and directly compatible with Cloudflare Agents SDK SQLite Durable Objects if needed later.
 */
export interface CaelusAgent {
  readonly id: AgentId;
  /** Paired legacy specialist ID kept visible in the CAELUS Core UI matrix (zero deletions). */
  readonly legacySpecialistId: string;
  readonly labelTr: string;
  readonly labelEn: string;
  readonly labelEl: string;
  readonly labelFr: string;
  readonly schedule: string;
  readonly scheduleCadenceMin: number | null;
  readonly modelTier: 'deterministic' | 'fast_local' | 'reasoning';
  readonly maxSteps: number;
  readonly dailyNeuronBudget: number;
  readonly sources: readonly AgentSourceDescriptor[];
  run(ctx: AgentRunContext, trigger: AgentTrigger): Promise<RunReport>;
}

export interface FactInput {
  subject_kind: SubjectKind;
  subject_id: string;
  predicate: string;
  value: unknown;
  unit?: string | null;
  source_id: string;
  source_url: string;
  observed_utc: string;
  fetched_utc?: string;
  ttl_s: number;
  confidence?: number;
  agent_id: AgentId | string;
}

export interface StoredFact {
  id: string;
  subject_kind: SubjectKind;
  subject_id: string;
  predicate: string;
  value_json: string;
  unit: string | null;
  source_id: string;
  source_url: string;
  observed_utc: string;
  fetched_utc: string;
  ttl_s: number;
  confidence: number;
  agent_id: string;
  evidence_hash: string;
}

export interface QueriedFact<T = unknown> extends StoredFact {
  value: T;
  age_s: number;
  fresh: boolean;
}

export interface SeaMemoryEvent {
  id: string;
  kind: string;
  subject_kind: string;
  subject_id: string;
  payload_json: string;
  created_utc: string;
  consumed_by: string;
}

export interface SourceHealthState {
  agent_id: string;
  source_id: string;
  source_url: string;
  consecutive_failures: number;
  status: 'up' | 'degraded' | 'down';
  last_ok_utc: string | null;
  last_error_utc: string | null;
  last_error: string | null;
  switched_at_utc: string | null;
}

export interface AgentDashboardEntry {
  id: AgentId;
  legacy_id: string;
  label_tr: string;
  label_en: string;
  label_el: string;
  label_fr: string;
  schedule: string;
  model_tier: 'deterministic' | 'fast_local' | 'reasoning';
  max_steps: number;
  daily_neuron_budget: number;
  status: AgentRunStatus | 'idle';
  last_run_utc: string | null;
  last_ended_utc: string | null;
  last_duration_ms: number | null;
  items_written_last: number;
  items_written_today: number;
  neurons_used_today: number;
  runs_today: number;
  last_error: string | null;
  sources: Array<{
    id: string;
    label: string;
    url: string;
    status: 'up' | 'degraded' | 'down';
    consecutive_failures: number;
    last_ok_utc: string | null;
    last_error_utc: string | null;
  }>;
  sources_up: number;
  sources_down: number;
}

export interface SeaMemoryOverview {
  total_facts: number;
  fresh_facts: number;
  stale_facts: number;
  open_conflicts: number;
  open_alerts: number;
  sources_down: number;
  neurons_used_today: number;
  daily_neuron_limit: number;
  free_plan_cron_count: number;
}
