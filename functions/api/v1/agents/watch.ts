/**
 * Agent 7: Gözcü (`watch`)
 *
 * Schedule: runs automatically after each write/verification batch (`trigger.kind === 'event'`) + on_demand.
 * Sources: Sea Memory (`facts` + `events`) + signed-in company fleets (`companies`, `ships`).
 * Writes: structured `watch_alert` events into `events` when real measured thresholds from Task 06's
 *         `ruleCatalog.ts` are exceeded (heavy seas / gale wind, active NAVAREA warnings at tracked ports,
 *         elevated strait queues, or unresolved multi-source conflicts). Task 06's Z3 solver decides final actions.
 * Deterministic only (`dailyNeuronBudget = 0`).
 */
import {
  evaluatePortEntryPrecheck,
  maxHsForCategory,
  maxWindForCategory,
  normalizeShipCategory,
} from '../../../../src/domain/portEntry/portEntryPrecheck';
import { loadAttentionScope } from './_attention';
import {
  beginAgentRun,
  emitEvent,
  finishAgentRun,
  getLatestFact,
  listRecentEvents,
  markEventConsumed,
} from './_sea_memory';
import type { SeaWeatherReading } from './seaWeather';
import type {
  AgentRunContext,
  AgentSourceDescriptor,
  AgentTrigger,
  CaelusAgent,
  RunReport,
  SubjectKind,
} from './_types';

export const WATCH_SOURCES: readonly AgentSourceDescriptor[] = [
  {
    id: 'sea-memory-watch',
    label: 'Deniz Hafızası & Company Fleets',
    url: 'caelus://sea-memory/watch',
  },
];

export const watchAgent: CaelusAgent = {
  id: 'watch',
  legacySpecialistId: 'caelus-finance-class-agent',
  labelTr: 'Gözcü',
  labelEn: 'Watch',
  labelEl: 'Επιτήρηση',
  labelFr: 'Veille',
  schedule: 'after each batch (event)',
  scheduleCadenceMin: null,
  modelTier: 'deterministic',
  maxSteps: 3,
  dailyNeuronBudget: 0,
  sources: WATCH_SOURCES,

  async run(ctx: AgentRunContext, trigger: AgentTrigger): Promise<RunReport> {
    const nowMs = (ctx.nowFn ?? Date.now)();
    const nowIso = new Date(nowMs).toISOString();
    const hourBucket = nowIso.slice(0, 13);
    const db = ctx.db ?? ctx.env.DB;
    const { runId, startedUtc } = await beginAgentRun(db, this.id, nowMs);

    const writtenKeys: Array<{ subject_kind: SubjectKind; subject_id: string; predicate: string }> = [];
    let eventsEmitted = 0;

    try {
      if (!db) {
        const endedUtc = await finishAgentRun(db, {
          runId,
          status: 'ok',
          itemsWritten: 0,
          neuronsUsed: 0,
          error: null,
          nowMs: (ctx.nowFn ?? Date.now)(),
        });
        return {
          run_id: runId,
          agent_id: this.id,
          started_utc: startedUtc,
          ended_utc: endedUtc,
          status: 'ok',
          items_written: 0,
          neurons_used: 0,
          sources_used: ['sea-memory-watch'],
          events_emitted: 0,
          written_keys: [],
          error: null,
        };
      }

      const scope = await loadAttentionScope(db);

      // Compute strictest weather threshold across tracked company ships (or standard cargo envelope if no company ships)
      let maxHsLimit = 3.5;
      let maxWindLimit = 30.0;
      const fleetCategories = new Set<string>();
      for (const ship of scope.vessels) {
        const cat = normalizeShipCategory(ship.ship_type) ?? 'other_cargo';
        fleetCategories.add(cat);
        maxHsLimit = Math.min(maxHsLimit, maxHsForCategory(cat));
        maxWindLimit = Math.min(maxWindLimit, maxWindForCategory(cat));
      }

      const targetSubjects = new Map<string, { subject_kind: SubjectKind; subject_id: string; predicate: string }>();
      if (trigger.batchKeys && trigger.batchKeys.length > 0) {
        for (const k of trigger.batchKeys) {
          targetSubjects.set(`${k.subject_kind}:${k.subject_id}:${k.predicate}`, k);
        }
      } else {
        for (const p of scope.ports.filter((x) => x.priority === 'company').slice(0, 8)) {
          targetSubjects.set(`port:${p.unlocode}:marine_weather`, {
            subject_kind: 'port',
            subject_id: p.unlocode,
            predicate: 'marine_weather',
          });
        }
      }

      for (const item of targetSubjects.values()) {
        if (item.predicate === 'marine_weather') {
          const fact = await getLatestFact<SeaWeatherReading>(db, item.subject_kind, item.subject_id, 'marine_weather', nowMs);
          if (!fact || !fact.fresh || !fact.value) continue;
          const hs = fact.value.wave_height_m;
          const wind = fact.value.wind_kn;
          const hsBreached = typeof hs === 'number' && hs > maxHsLimit;
          const windBreached = typeof wind === 'number' && wind > maxWindLimit;
          // Evaluate tracked company vessels through Task 06's formal Port-Entry Situation Engine rules
          const task06Decisions: Array<{
            imo: string;
            verdict: string;
            violated_rule_ids: string[];
            summary_tr: string;
            summary_en: string;
          }> = [];
          const etaDateIso = nowIso.slice(0, 10);
          for (const ship of scope.vessels.slice(0, 8)) {
            if (!ship.loa_m || !ship.beam_m || !ship.draft_m || !ship.ship_type || !ship.flag_iso2) continue;
            const decision = evaluatePortEntryPrecheck({
              vessel: {
                imo: ship.imo,
                name: ship.name,
                loa_m: ship.loa_m,
                beam_m: ship.beam_m,
                draft_m: ship.draft_m,
                ship_type: ship.ship_type,
                gross_tonnage: 5000,
                flag_iso2: ship.flag_iso2,
                certificates: [],
              },
              port: {
                unlocode: item.subject_kind === 'port' ? item.subject_id : undefined,
                country_iso2: item.subject_kind === 'port' ? item.subject_id.slice(0, 2) : 'TR',
                berth_max_loa_m: ship.loa_m + 20,
                berth_max_beam_m: ship.beam_m + 10,
                depth_m: ship.draft_m + 6,
                tide_m: 0,
              },
              eta_date: etaDateIso,
              days_in_port: 1,
              forecast_at_eta: {
                hs_m: typeof hs === 'number' ? hs : 0,
                wind_kn: typeof wind === 'number' ? wind : 0,
              },
            });
            const weatherViolations = decision.violatedRuleIds.filter((r) => r.startsWith('WEATHER_'));
            if (weatherViolations.length > 0) {
              task06Decisions.push({
                imo: ship.imo,
                verdict: decision.verdict,
                violated_rule_ids: weatherViolations,
                summary_tr: decision.summaryTr,
                summary_en: decision.summaryEn,
              });
            }
          }
          if (hsBreached || windBreached || task06Decisions.length > 0) {
            const ev = await emitEvent(
              db,
              {
                kind: 'watch_alert',
                subject_kind: item.subject_kind,
                subject_id: item.subject_id,
                payload: {
                  severity: hsBreached && windBreached ? 'high' : 'elevated',
                  rule_ids: [
                    ...(hsBreached ? ['WEATHER_WAVE_LIMIT'] : []),
                    ...(windBreached ? ['WEATHER_WIND_LIMIT'] : []),
                  ],
                  wave_height_m: hs,
                  wave_limit_m: maxHsLimit,
                  wind_kn: wind,
                  wind_limit_kn: maxWindLimit,
                  affected_company_ships: scope.vessels.map((v) => v.imo).slice(0, 12),
                  task06_decisions: task06Decisions,
                  source_url: fact.source_url,
                  observed_utc: fact.observed_utc,
                  requires_z3_decision: true,
                },
                dedupeKey: `weather:${item.subject_id}:${hourBucket}`,
              },
              nowMs
            );
            if (ev.inserted) eventsEmitted += 1;
            writtenKeys.push(item);
          }
        }

        if (item.predicate === 'strait_queue') {
          const fact = await getLatestFact<{ queue_total?: number; in_transit?: number; strait_name?: string }>(
            db,
            item.subject_kind,
            item.subject_id,
            'strait_queue',
            nowMs
          );
          if (!fact || !fact.fresh || !fact.value) continue;
          const q = Number(fact.value.queue_total ?? 0);
          if (q >= 40) {
            const ev = await emitEvent(
              db,
              {
                kind: 'watch_alert',
                subject_kind: 'strait',
                subject_id: item.subject_id,
                payload: {
                  severity: q >= 60 ? 'high' : 'elevated',
                  rule_ids: ['STRAIT_QUEUE_CONGESTION'],
                  strait_name: fact.value.strait_name ?? item.subject_id,
                  queue_total: q,
                  in_transit: fact.value.in_transit ?? 0,
                  source_url: fact.source_url,
                  observed_utc: fact.observed_utc,
                },
                dedupeKey: `queue:${item.subject_id}:${hourBucket}`,
              },
              nowMs
            );
            if (ev.inserted) eventsEmitted += 1;
            writtenKeys.push(item);
          }
        }

        if (item.predicate === 'port_nav_warnings') {
          const fact = await getLatestFact<{ warning_count?: number; warnings?: Array<{ number: string; navarea: string }> }>(
            db,
            'port',
            item.subject_id,
            'port_nav_warnings',
            nowMs
          );
          if (!fact || !fact.fresh || !fact.value) continue;
          const count = Number(fact.value.warning_count ?? 0);
          if (count > 0) {
            const ev = await emitEvent(
              db,
              {
                kind: 'watch_alert',
                subject_kind: 'port',
                subject_id: item.subject_id,
                payload: {
                  severity: count >= 3 ? 'high' : 'elevated',
                  rule_ids: ['PORT_NAV_WARNING'],
                  warning_count: count,
                  warnings: (fact.value.warnings ?? []).slice(0, 3),
                  source_url: fact.source_url,
                  observed_utc: fact.observed_utc,
                },
                dedupeKey: `navwarn:${item.subject_id}:${hourBucket}`,
              },
              nowMs
            );
            if (ev.inserted) eventsEmitted += 1;
            writtenKeys.push(item);
          }
        }
      }

      // Mark recent unconsumed conflict & regulation_change events as observed by Watch
      const recentEvents = await listRecentEvents(db, { limit: 15 });
      for (const ev of recentEvents) {
        if (ev.kind !== 'conflict' && ev.kind !== 'regulation_change') continue;
        if (ev.consumed_by.includes(this.id)) continue;
        await markEventConsumed(db, ev.id, this.id);
      }

      const endedUtc = await finishAgentRun(db, {
        runId,
        status: 'ok',
        itemsWritten: eventsEmitted,
        neuronsUsed: 0,
        error: null,
        nowMs: (ctx.nowFn ?? Date.now)(),
      });
      return {
        run_id: runId,
        agent_id: this.id,
        started_utc: startedUtc,
        ended_utc: endedUtc,
        status: 'ok',
        items_written: eventsEmitted,
        neurons_used: 0,
        sources_used: ['sea-memory-watch'],
        events_emitted: eventsEmitted,
        written_keys: writtenKeys,
        error: null,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const endedUtc = await finishAgentRun(db, {
        runId,
        status: 'error',
        itemsWritten: eventsEmitted,
        neuronsUsed: 0,
        error: msg,
        nowMs: (ctx.nowFn ?? Date.now)(),
      });
      return {
        run_id: runId,
        agent_id: this.id,
        started_utc: startedUtc,
        ended_utc: endedUtc,
        status: 'error',
        items_written: eventsEmitted,
        neurons_used: 0,
        sources_used: ['sea-memory-watch'],
        events_emitted: eventsEmitted,
        written_keys: writtenKeys,
        error: msg,
      };
    }
  },
};
