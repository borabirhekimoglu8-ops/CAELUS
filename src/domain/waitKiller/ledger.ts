/**
 * Wait Killer savings ledger (prompt 31, 7.6): the advice, the decision, and what then happened,
 * including the times CAELUS was wrong.
 *
 * Append-only. Every entry carries the SHA-256 of the one before it, and `verifyLedger` replays the
 * whole ledger through the same rules that built it, so a changed, moved or removed entry, or an
 * acceptance without consent, does not verify. A chain alone cannot show that its newest entries were
 * cut off or that all of it was rewritten: keep `ledgerHead` somewhere else and pass it in.
 *
 * The score always comes from the first recorded outcome. A correction is a new entry beside it and is
 * counted; it does not replace the score. Entries hold no contract text.
 */
import { computeJcsSha256 } from '../../core/rfc8785Jcs';
import { adviceHash, type WaitKillerAdvice } from './advice';

/** The other side's yes to one exact advice. */
export interface Consent {
  adviceSha256: string;
  party: string;
  givenBy: string;
  givenAtUtc: string;
  /** Where the written consent is, e.g. a message id. */
  evidence: string;
}

export interface DecisionBody {
  adviceSha256: string;
  choice: 'accepted' | 'declined';
  /** The person who decided. */
  decidedBy: string;
  consent: Consent | null;
}

export interface OutcomeBody {
  adviceSha256: string;
  actualArrivalUtc: string | null;
  /** When the ship could really have started. */
  actualStartUtc: string | null;
  /** Sea fuel from the time of the advice to arrival. */
  seaFuelUsedKg: number | null;
  source: string;
  /** For a correction: hash of the first outcome entry, and why. */
  corrects: { entrySha256: string; reason: string } | null;
}

export type LedgerItem =
  | { kind: 'advice'; body: WaitKillerAdvice }
  | { kind: 'decision'; body: DecisionBody }
  | { kind: 'outcome'; body: OutcomeBody };

export type LedgerEntry = LedgerItem & { seq: number; atUtc: string; prevSha256: string | null; sha256: string };

export type LedgerError =
  | 'BAD_TIME' | 'TIME_GOES_BACK' | 'DUPLICATE_ADVICE' | 'ADVICE_NOT_SAFE' | 'UNKNOWN_ADVICE' | 'ALREADY_DECIDED' | 'NO_PERSON'
  | 'ADVICE_EXPIRED' | 'CONSENT_REQUIRED' | 'CONSENT_INVALID' | 'NO_SOURCE' | 'BAD_OUTCOME' | 'OUTCOME_EXISTS' | 'BAD_CORRECTION';

const ms = (iso: string | null | undefined) => (typeof iso === 'string' ? Date.parse(iso) : NaN);

export function ledgerHead(ledger: readonly LedgerEntry[]): string | null {
  return ledger[ledger.length - 1]?.sha256 ?? null;
}

const findAdvice = (ledger: readonly LedgerEntry[], sha: string) => {
  for (const e of ledger) if (e.kind === 'advice' && adviceHash(e.body) === sha) return e.body;
  return null;
};
const findDecision = (ledger: readonly LedgerEntry[], sha: string) => {
  for (const e of ledger) if (e.kind === 'decision' && e.body.adviceSha256 === sha) return e.body;
  return null;
};
const firstOutcome = (ledger: readonly LedgerEntry[], sha: string) => {
  for (const e of ledger) if (e.kind === 'outcome' && e.body.adviceSha256 === sha && e.body.corrects === null) return { sha256: e.sha256, body: e.body };
  return null;
};

function check(ledger: readonly LedgerEntry[], item: LedgerItem, atUtc: string): LedgerError | null {
  const at = ms(atUtc);
  if (!Number.isFinite(at)) return 'BAD_TIME';
  if (ledger.length && at < ms(ledger[ledger.length - 1].atUtc)) return 'TIME_GOES_BACK';

  if (item.kind === 'advice') {
    if (item.body.recommended.safety.verdict !== 'safe' || !item.body.gate.open) return 'ADVICE_NOT_SAFE';
    if (!(at >= ms(item.body.madeAtUtc))) return 'BAD_TIME';
    return findAdvice(ledger, adviceHash(item.body)) ? 'DUPLICATE_ADVICE' : null;
  }

  const sha = item.body.adviceSha256;
  const advice = findAdvice(ledger, sha);
  if (!advice) return 'UNKNOWN_ADVICE';

  if (item.kind === 'decision') {
    const { choice, decidedBy, consent } = item.body;
    if (findDecision(ledger, sha)) return 'ALREADY_DECIDED';
    if (!decidedBy.trim()) return 'NO_PERSON';
    if (choice === 'declined') return null;
    if (!(at <= ms(advice.validUntilUtc))) return 'ADVICE_EXPIRED';
    if (!consent) return advice.needsConsent ? 'CONSENT_REQUIRED' : null;
    const given = ms(consent.givenAtUtc);
    const valid =
      consent.adviceSha256 === sha && !!consent.party.trim() && !!consent.givenBy.trim() && !!consent.evidence.trim() &&
      given >= ms(advice.madeAtUtc) && given <= at;
    return valid ? null : 'CONSENT_INVALID';
  }

  const o = item.body;
  if (!o.source.trim()) return 'NO_SOURCE';
  for (const t of [o.actualArrivalUtc, o.actualStartUtc]) if (t !== null && !(ms(t) <= at)) return 'BAD_OUTCOME';
  if (o.seaFuelUsedKg !== null && !(Number.isSafeInteger(o.seaFuelUsedKg) && o.seaFuelUsedKg >= 0)) return 'BAD_OUTCOME';
  const first = firstOutcome(ledger, sha);
  if (o.corrects === null) return first ? 'OUTCOME_EXISTS' : null;
  return first && first.sha256 === o.corrects.entrySha256 && o.corrects.reason.trim() ? null : 'BAD_CORRECTION';
}

export type AppendResult = { ok: true; ledger: LedgerEntry[]; entry: LedgerEntry } | { ok: false; error: LedgerError };

/** Adds one entry and returns a new ledger; the one passed in is not touched. */
export function appendToLedger(ledger: readonly LedgerEntry[], item: LedgerItem, atUtc: string): AppendResult {
  const error = check(ledger, item, atUtc);
  if (error) return { ok: false, error };
  const unsealed = { kind: item.kind, body: structuredClone(item.body), seq: ledger.length, atUtc, prevSha256: ledgerHead(ledger) };
  const entry = { ...unsealed, sha256: computeJcsSha256(unsealed).sha256Hex } as LedgerEntry;
  return { ok: true, ledger: [...ledger, entry], entry };
}

export type LedgerVerification = { ok: true } | { ok: false; atSeq: number; error: LedgerError | 'HASH_MISMATCH' | 'HEAD_MISMATCH' | 'MALFORMED' };

/** `expectedHead`: the head kept elsewhere; undefined when there is none to compare with. */
export function verifyLedger(entries: readonly LedgerEntry[], expectedHead?: string | null): LedgerVerification {
  let replayed: LedgerEntry[] = [];
  for (let i = 0; i < entries.length; i += 1) {
    const e = entries[i];
    if (e?.kind !== 'advice' && e?.kind !== 'decision' && e?.kind !== 'outcome') return { ok: false, atSeq: i, error: 'MALFORMED' };
    let r: AppendResult;
    try {
      r = appendToLedger(replayed, { kind: e.kind, body: e.body } as LedgerItem, e.atUtc);
    } catch {
      // A stored entry can have any shape; one the rules cannot even read does not verify.
      return { ok: false, atSeq: i, error: 'MALFORMED' };
    }
    if (!r.ok) return { ok: false, atSeq: i, error: r.error };
    if (r.entry.sha256 !== e.sha256 || r.entry.prevSha256 !== e.prevSha256 || e.seq !== i) return { ok: false, atSeq: i, error: 'HASH_MISMATCH' };
    replayed = r.ledger;
  }
  if (expectedHead !== undefined && ledgerHead(entries) !== expectedHead) return { ok: false, atSeq: entries.length, error: 'HEAD_MISMATCH' };
  return { ok: true };
}

/**
 * `too_late`: the start was open before the ship was there. `too_early`: the start came later than
 * the advice expected by more than its own error (the margin, for a time given by the terminal).
 */
export type OutcomeScore = 'right' | 'too_late' | 'too_early' | 'unknown';

export function scoreOutcome(advice: WaitKillerAdvice, accepted: boolean, outcome: Pick<OutcomeBody, 'actualArrivalUtc' | 'actualStartUtc'>): OutcomeScore {
  const start = ms(outcome.actualStartUtc);
  // Advice that was not followed is still judged, on the arrival it promised.
  const arrival = ms(accepted ? outcome.actualArrivalUtc : advice.recommended.arrivalUtc);
  if (!Number.isFinite(start) || !Number.isFinite(arrival)) return 'unknown';
  if (arrival > start) return 'too_late';
  const expected = ms(advice.start.expectedUtc);
  const bandMs = advice.start.errorP90Sec !== null ? advice.start.errorP90Sec * 1000 : Math.max(0, expected - ms(advice.start.latestArrivalUtc));
  return start - expected > bandMs ? 'too_early' : 'right';
}

export interface LedgerRow {
  adviceSha256: string;
  advice: WaitKillerAdvice;
  decision: 'accepted' | 'declined' | 'undecided';
  score: OutcomeScore;
  /** Accepted advice only: estimated burn at the old speed minus the fuel really used. Can be negative. */
  seaFuelSavedKg: number | null;
  corrections: OutcomeBody[];
}

export interface LedgerSummary {
  rows: LedgerRow[];
  accepted: number;
  declined: number;
  undecided: number;
  right: number;
  tooLate: number;
  tooEarly: number;
  /** No outcome yet, or not enough of it. Show it next to the score. */
  notKnown: number;
  corrected: number;
  /** Sum over accepted advice with a known saving, losses included; null when there is none. */
  seaFuelSavedKg: number | null;
  /** Accepted advice whose saving is not known and so is not in the sum. */
  savingNotKnown: number;
}

export function summarizeLedger(entries: readonly LedgerEntry[]): LedgerSummary {
  const rows: LedgerRow[] = [];
  for (const e of entries) {
    if (e.kind !== 'advice') continue;
    const sha = adviceHash(e.body);
    const decision = findDecision(entries, sha)?.choice ?? 'undecided';
    const outcome = firstOutcome(entries, sha)?.body ?? null;
    const used = outcome?.seaFuelUsedKg ?? null;
    rows.push({
      adviceSha256: sha,
      advice: e.body,
      decision,
      score: outcome ? scoreOutcome(e.body, decision === 'accepted', outcome) : 'unknown',
      seaFuelSavedKg: decision === 'accepted' && used !== null && e.body.keep.burnKg !== null ? e.body.keep.burnKg - used : null,
      corrections: entries.flatMap((x) => (x.kind === 'outcome' && x.body.adviceSha256 === sha && x.body.corrects ? [x.body] : [])),
    });
  }
  const count = (f: (r: LedgerRow) => boolean) => rows.filter(f).length;
  const saved = rows.flatMap((r) => (r.seaFuelSavedKg === null ? [] : [r.seaFuelSavedKg]));
  const accepted = count((r) => r.decision === 'accepted');
  return {
    rows,
    accepted,
    declined: count((r) => r.decision === 'declined'),
    undecided: count((r) => r.decision === 'undecided'),
    right: count((r) => r.score === 'right'),
    tooLate: count((r) => r.score === 'too_late'),
    tooEarly: count((r) => r.score === 'too_early'),
    notKnown: count((r) => r.score === 'unknown'),
    corrected: count((r) => r.corrections.length > 0),
    seaFuelSavedKg: saved.length ? saved.reduce((a, b) => a + b, 0) : null,
    savingNotKnown: accepted - saved.length,
  };
}
