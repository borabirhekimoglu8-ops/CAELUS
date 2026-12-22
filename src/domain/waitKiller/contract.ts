/**
 * Wait Killer, step 3 (prompt 31, 7.3): does the charter let the ship slow down?
 *
 * The reader only points at clauses; a person confirms what they mean. An unread or unconfirmed
 * contract gives `unknown`, and there is no advice on `unknown`. Without a confirmed clause that
 * allows it, the other side has to agree to this exact advice before it can be accepted. When the
 * person and the text disagree, the stricter reading wins. This is not legal advice.
 *
 * Clause names looked for (BIMCO): Virtual Arrival (2013), Just in Time Arrival (2021) and Slow
 * Steaming (2012), or wording that says the same. The clause texts are not reproduced.
 */
import { splitClauses } from '../compliance/contract-clause-diff';

export type SpeedClauseKind = 'virtual_arrival' | 'just_in_time' | 'slow_steaming' | 'despatch_duty';

export interface SpeedClauseFinding {
  kind: SpeedClauseKind;
  clauseNumber: string;
  /** Contract text: show it to the signed-in company only; it never goes into the advice or the ledger. */
  excerpt: string;
  /** The clause is named in order to exclude it. */
  excluded: boolean;
}

const PATTERNS: ReadonlyArray<[SpeedClauseKind, RegExp]> = [
  ['virtual_arrival', /virtual[\s-]+arrival|sanal\s+varış/i],
  ['just_in_time', /just[\s-]+in[\s-]+time[\s-]+arrival|\bJIT\s+arrival|tam\s+zamanında\s+varış/i],
  ['slow_steaming', /slow[\s-]+steam(?:ing)?|(?:reduce|adjust)\w*\s+(?:the\s+)?(?:vessel['’]?s\s+)?speed|yavaş\s+seyir/i],
  ['despatch_duty', /(?:utmost|due|all\s+(?:convenient|reasonable))\s+(?:despatch|dispatch)|with\s+all\s+(?:convenient\s+)?speed/i],
];
const EXCLUDED = /\b(?:not\s+(?:apply|be\s+applicable|be\s+permitted|be\s+allowed|be\s+entitled|permitted|allowed|incorporated)|not|never|no|without|deleted|excluded|deemed\s+deleted|n\/a)\b|uygulanmaz|silinmiştir|hariç/i;

function sentenceAround(text: string, at: number, length: number): string {
  const before = text.slice(0, at);
  const from = Math.max(before.lastIndexOf('.'), before.lastIndexOf(';')) + 1;
  const stop = text.slice(at + length).search(/[.;]/);
  return text.slice(from, stop < 0 ? text.length : at + length + stop);
}

export function findSpeedClauses(text: string): SpeedClauseFinding[] {
  const out: SpeedClauseFinding[] = [];
  for (const clause of splitClauses(text)) {
    for (const [kind, pattern] of PATTERNS) {
      // Every mention counts: a heading may name the clause and the next sentence exclude it.
      const sentences = [...clause.text.matchAll(new RegExp(pattern, 'gi'))].map((m) => sentenceAround(clause.text, m.index, m[0].length));
      if (sentences.length === 0) continue;
      const excluding = sentences.find((s) => EXCLUDED.test(s));
      out.push({
        kind,
        clauseNumber: clause.number,
        excerpt: (excluding ?? sentences[0]).replace(/\s+/g, ' ').trim().slice(0, 240),
        excluded: excluding !== undefined,
      });
    }
  }
  return out;
}

export interface ClauseConfirmation {
  /** Is there a virtual-arrival clause, or one that does the same? */
  present: boolean;
  clauseNumber: string | null;
  /** Many such clauses work only when the other side asks for it. Null: the person has not said. */
  needsRequestFromOtherSide: boolean | null;
  confirmedBy: string;
  confirmedAtUtc: string;
}

export interface CharterInput {
  /** `own_account`: a person confirmed that no charterer is involved. */
  kind: 'voyage' | 'time' | 'own_account' | 'unknown';
  /** Text of the charter party when it could be read; null when it was not. */
  text: string | null;
  confirmation: ClauseConfirmation | null;
}

export type ContractQuestion = 'charter_kind' | 'clause_present' | 'clause_needs_request';
export type ConsentReason = 'no_clause' | 'clause_needs_request' | 'clause_not_in_text';

export type ContractCheck =
  | { verdict: 'unknown'; questions: ContractQuestion[] }
  | { verdict: 'no_charterer' }
  | { verdict: 'clause_allows'; clauseNumber: string | null }
  /** Show in red: slowing down may break the charterer's rights. */
  | { verdict: 'needs_consent'; reason: ConsentReason; clauseNumber: string | null };

export function checkContract(c: CharterInput): ContractCheck {
  if (c.kind === 'unknown') return { verdict: 'unknown', questions: ['charter_kind'] };
  if (c.kind === 'own_account') return { verdict: 'no_charterer' };
  const p = c.confirmation;
  if (!p || !p.confirmedBy.trim() || !Number.isFinite(Date.parse(p.confirmedAtUtc))) {
    return { verdict: 'unknown', questions: ['clause_present'] };
  }
  if (!p.present) return { verdict: 'needs_consent', reason: 'no_clause', clauseNumber: null };
  if (c.text !== null && c.text.trim() !== '') {
    const supports = findSpeedClauses(c.text).some((f) => f.kind !== 'despatch_duty' && !f.excluded);
    if (!supports) return { verdict: 'needs_consent', reason: 'clause_not_in_text', clauseNumber: p.clauseNumber };
  }
  if (p.needsRequestFromOtherSide === null) return { verdict: 'unknown', questions: ['clause_needs_request'] };
  if (p.needsRequestFromOtherSide) return { verdict: 'needs_consent', reason: 'clause_needs_request', clauseNumber: p.clauseNumber };
  return { verdict: 'clause_allows', clauseNumber: p.clauseNumber };
}
