/** Builds and checks the record of one port call, the thing a seal is put on. */
import { canonicalizeRfc8785Jcs, computeJcsSha256 } from '../../core/rfc8785Jcs';
import { calculateTwoSidedLaytime, type LaytimeQuestion } from './laytime';
import { NOTARY_RECORD_SCHEMA_ID, NotaryRecordSchema, type LaytimeCase, type NotaryRecord } from './schema';
import { sortEvents } from './timeline';

export type NotaryRecordProblem =
  | 'EVENTS_NOT_IN_ORDER'
  | 'EVENT_ID_REPEATED'
  | 'CLAUSE_ID_REPEATED'
  | 'INTERRUPTION_ID_REPEATED'
  | 'INTERRUPTION_READ_TWICE'
  | 'UNKNOWN_EVENT'
  | 'UNKNOWN_CLAUSE'
  | 'UNKNOWN_INTERRUPTION'
  | 'POSITION_WITHOUT_CALCULATION';

const repeated = (ids: string[]) => new Set(ids).size !== ids.length;

/** What the schema cannot say: every reference points at something in the record. Cheap enough for the server. */
export function findRecordProblems(record: NotaryRecord): NotaryRecordProblem[] {
  const out = new Set<NotaryRecordProblem>();
  const eventIds = record.events.map((e) => e.id);
  if (repeated(eventIds)) out.add('EVENT_ID_REPEATED');
  if (sortEvents(record.events).some((e, i) => e !== record.events[i])) out.add('EVENTS_NOT_IN_ORDER');
  if (!record.laytime) return [...out];

  const { case: c, calculation } = record.laytime;
  const clauses = new Set(c.clauses.map((x) => x.id));
  const interruptions = new Set(c.interruptions.map((x) => x.id));
  const events = new Set(eventIds);
  if (clauses.size !== c.clauses.length) out.add('CLAUSE_ID_REPEATED');
  if (interruptions.size !== c.interruptions.length) out.add('INTERRUPTION_ID_REPEATED');
  if (c.interruptions.some((i) => i.event_ids.some((id) => !events.has(id)))) out.add('UNKNOWN_EVENT');
  for (const party of ['owner', 'charterer'] as const) {
    const p = c[party];
    if (!p !== !calculation[party]) out.add('POSITION_WITHOUT_CALCULATION');
    if (!p) continue;
    if (repeated(p.interruptions.map((r) => r.interruption_id))) out.add('INTERRUPTION_READ_TWICE');
    for (const [name, t] of Object.entries(p)) {
      if (name === 'interruptions') continue;
      const id = (t as { clause_id?: string | null }).clause_id;
      if (id && !clauses.has(id)) out.add('UNKNOWN_CLAUSE');
    }
    for (const r of p.interruptions) {
      if (r.clause_id && !clauses.has(r.clause_id)) out.add('UNKNOWN_CLAUSE');
      if (!interruptions.has(r.interruption_id)) out.add('UNKNOWN_INTERRUPTION');
    }
  }
  return [...out];
}

export type BuildRecordResult =
  | { ok: true; record: NotaryRecord; sha256: string }
  | { ok: false; questions: LaytimeQuestion[]; problems: NotaryRecordProblem[] };

/** Orders the events, runs the calculation and refuses to finish while a question is open. */
export function buildNotaryRecord(
  draft: Omit<NotaryRecord, 'schema' | 'laytime'> & { laytime: LaytimeCase | null }
): BuildRecordResult {
  const result = draft.laytime ? calculateTwoSidedLaytime(draft.laytime) : null;
  if (result?.questions.length) return { ok: false, questions: result.questions, problems: [] };
  const record = NotaryRecordSchema.parse({
    ...draft,
    schema: NOTARY_RECORD_SCHEMA_ID,
    events: sortEvents(draft.events),
    laytime: draft.laytime && result ? { case: draft.laytime, calculation: result.calculation } : null,
  });
  const problems = findRecordProblems(record);
  if (problems.length) return { ok: false, questions: [], problems };
  return { ok: true, record, sha256: computeJcsSha256(record).sha256Hex };
}

/** Whether the amounts in a record are what its own inputs give today. */
export function recheckCalculation(record: NotaryRecord): 'none' | 'reproduced' | 'differs' {
  if (!record.laytime) return 'none';
  const again = calculateTwoSidedLaytime(record.laytime.case);
  return !again.questions.length &&
    canonicalizeRfc8785Jcs(again.calculation) === canonicalizeRfc8785Jcs(record.laytime.calculation)
    ? 'reproduced'
    : 'differs';
}
