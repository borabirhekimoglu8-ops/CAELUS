/**
 * Agent 6: Doğrulayıcı (`verifier`)
 *
 * Schedule: runs automatically on every write batch (`trigger.kind === 'event'`) + on_demand.
 * Sources: cross-checks Sea Memory `facts` across independent `source_id`s.
 * Writes:
 *   - Updates `facts.confidence`:
 *       1 independent source = 0.60
 *       2 agreeing independent sources = 0.85
 *       3+ agreeing independent sources = 0.95
 *       Disagreement lowers confidence below 0.60 and emits a `conflict` event into `events`.
 * Deterministic only (`dailyNeuronBudget = 0`).
 */
import {
  beginAgentRun,
  computeConfidenceFromFacts,
  emitEvent,
  finishAgentRun,
  queryFacts,
} from './_sea_memory';
import { ensureSeaMemorySchema } from './_schema';
import type {
  AgentRunContext,
  AgentSourceDescriptor,
  AgentTrigger,
  CaelusAgent,
  RunReport,
  SubjectKind,
} from './_types';

export const VERIFIER_SOURCES: readonly AgentSourceDescriptor[] = [
  {
    id: 'sea-memory-facts',
    label: 'Deniz Hafızası Multi-Source Cross-Check',
    url: 'caelus://sea-memory/facts',
  },
];

export const verifierAgent: CaelusAgent = {
  id: 'verifier',
  legacySpecialistId: 'caelus-spark-verifier',
  labelTr: 'Doğrulayıcı',
  labelEn: 'Verifier',
  labelEl: 'Επαληθευτής',
  labelFr: 'Vérificateur',
  schedule: 'on every write batch (event)',
  scheduleCadenceMin: null,
  modelTier: 'deterministic',
  maxSteps: 2,
  dailyNeuronBudget: 0,
  sources: VERIFIER_SOURCES,

  async run(ctx: AgentRunContext, trigger: AgentTrigger): Promise<RunReport> {
    const nowMs = (ctx.nowFn ?? Date.now)();
    const db = ctx.db ?? ctx.env.DB;
    const { runId, startedUtc } = await beginAgentRun(db, this.id, nowMs);

    const writtenKeys: Array<{ subject_kind: SubjectKind; subject_id: string; predicate: string }> = [];
    let itemsUpdated = 0;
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
          sources_used: ['sea-memory-facts'],
          events_emitted: 0,
          written_keys: [],
          error: null,
        };
      }

      await ensureSeaMemorySchema(db);

      // Deduplicate target (subject_kind, subject_id, predicate) triples from batch or recent facts
      const keyMap = new Map<string, { subject_kind: SubjectKind; subject_id: string; predicate: string }>();
      if (trigger.batchKeys && trigger.batchKeys.length > 0) {
        for (const k of trigger.batchKeys) {
          keyMap.set(`${k.subject_kind}:${k.subject_id}:${k.predicate}`, k);
        }
      } else if (trigger.subject) {
        const rows = await queryFacts(
          db,
          { subject_kind: trigger.subject.kind, subject_id: trigger.subject.id, limit: 30 },
          nowMs
        );
        for (const r of rows) {
          keyMap.set(`${r.subject_kind}:${r.subject_id}:${r.predicate}`, {
            subject_kind: r.subject_kind,
            subject_id: r.subject_id,
            predicate: r.predicate,
          });
        }
      } else {
        const recent = await db
          .prepare(
            `SELECT DISTINCT subject_kind, subject_id, predicate
             FROM facts
             ORDER BY fetched_utc DESC
             LIMIT 25`
          )
          .all<{ subject_kind: SubjectKind; subject_id: string; predicate: string }>();
        for (const r of recent.results ?? []) {
          keyMap.set(`${r.subject_kind}:${r.subject_id}:${r.predicate}`, r);
        }
      }

      for (const target of keyMap.values()) {
        const facts = await queryFacts(
          db,
          {
            subject_kind: target.subject_kind,
            subject_id: target.subject_id,
            predicate: target.predicate,
            limit: 12,
          },
          nowMs
        );
        if (facts.length === 0) continue;

        // Consider fresh facts first; if none are fresh, verify the latest available records across sources
        const freshFacts = facts.filter((f) => f.fresh);
        const pool = freshFacts.length > 0 ? freshFacts : facts;

        const assessment = computeConfidenceFromFacts(
          target.predicate,
          pool.map((f) => ({
            source_id: f.source_id,
            source_url: f.source_url,
            value: f.value,
            observed_utc: f.observed_utc,
          }))
        );

        // Update confidence on each fact in the verified pool where confidence changed
        for (const f of pool) {
          if (Math.abs(f.confidence - assessment.confidence) > 1e-4) {
            await db
              .prepare('UPDATE facts SET confidence = ? WHERE id = ?')
              .bind(assessment.confidence, f.id)
              .run();
            itemsUpdated += 1;
          }
        }
        writtenKeys.push(target);

        if (assessment.conflict) {
          const ev = await emitEvent(
            db,
            {
              kind: 'conflict',
              subject_kind: target.subject_kind,
              subject_id: target.subject_id,
              payload: {
                predicate: target.predicate,
                confidence: assessment.confidence,
                independent_sources: assessment.independent_sources,
                agreeing_sources: assessment.agreeing_sources,
                conflict_pairs: assessment.conflict_pairs.slice(0, 4),
              },
              dedupeKey: `${target.predicate}:${assessment.conflict_pairs
                .map((p) => `${p.source_a}|${p.source_b}`)
                .sort()
                .join(';')}:${new Date(nowMs).toISOString().slice(0, 13)}`,
            },
            nowMs
          );
          if (ev.inserted) eventsEmitted += 1;
        }
      }

      const endedUtc = await finishAgentRun(db, {
        runId,
        status: 'ok',
        itemsWritten: itemsUpdated,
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
        items_written: itemsUpdated,
        neurons_used: 0,
        sources_used: ['sea-memory-facts'],
        events_emitted: eventsEmitted,
        written_keys: writtenKeys,
        error: null,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const endedUtc = await finishAgentRun(db, {
        runId,
        status: 'error',
        itemsWritten: itemsUpdated,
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
        items_written: itemsUpdated,
        neurons_used: 0,
        sources_used: ['sea-memory-facts'],
        events_emitted: eventsEmitted,
        written_keys: writtenKeys,
        error: msg,
      };
    }
  },
};
