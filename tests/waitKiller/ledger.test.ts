import { beforeAll, describe, expect, it } from 'vitest';
import {
  adviceHash, appendToLedger, buildWaitKillerAdvice, ledgerHead, scoreOutcome, summarizeLedger, verifyLedger,
  type DecisionBody, type LedgerEntry, type LedgerItem, type OutcomeBody, type WaitKillerAdvice,
} from '../../src/domain/waitKiller';
import { computeJcsSha256 } from '../../src/core/rfc8785Jcs';
import { NOW, input, iso } from './fixture';

let free: WaitKillerAdvice;
let needsYes: WaitKillerAdvice;
beforeAll(async () => {
  const charter = input().charter;
  const a = await buildWaitKillerAdvice(input());
  const b = await buildWaitKillerAdvice(input({ charter: { ...charter, confirmation: { ...charter.confirmation!, present: false } } }));
  if (a.status !== 'advice' || b.status !== 'advice') throw new Error('fixture gives no advice');
  free = a.advice;
  needsYes = b.advice;
}, 60_000);

const add = (l: LedgerEntry[], item: LedgerItem, at: string) => {
  const r = appendToLedger(l, item, at);
  if (!r.ok) throw new Error(r.error);
  return r.ledger;
};
const error = (l: LedgerEntry[], item: LedgerItem, at: string) => {
  const r = appendToLedger(l, item, at);
  return r.ok ? null : r.error;
};
const decide = (a: WaitKillerAdvice, over: Partial<DecisionBody> = {}): LedgerItem => ({
  kind: 'decision', body: { adviceSha256: adviceHash(a), choice: 'accepted', decidedBy: 'Person A', consent: null, ...over },
});
const outcome = (a: WaitKillerAdvice, over: Partial<OutcomeBody> = {}): LedgerItem => ({
  kind: 'outcome',
  body: { adviceSha256: adviceHash(a), actualArrivalUtc: iso(15), actualStartUtc: iso(16), seaFuelUsedKg: 6300, source: 'test', corrects: null, ...over },
});
const full = () => add(add(add([], { kind: 'advice', body: free }, NOW), decide(free), iso(0.5)), outcome(free), iso(20));

describe('savings ledger', () => {
  it('keeps advice, decision and outcome, and adds up what was really saved', () => {
    const l = full();
    expect(verifyLedger(l, ledgerHead(l))).toEqual({ ok: true });
    expect(verifyLedger(JSON.parse(JSON.stringify(l)))).toEqual({ ok: true });
    expect(summarizeLedger(l)).toMatchObject({ accepted: 1, right: 1, tooLate: 0, notKnown: 0, seaFuelSavedKg: 10_834 - 6300, savingNotKnown: 0 });
  });

  it('takes no acceptance without the consent of the other side to this exact advice', () => {
    const l = add([], { kind: 'advice', body: needsYes }, NOW);
    const consent = { adviceSha256: adviceHash(needsYes), party: 'Charterer', givenBy: 'Person B', givenAtUtc: iso(0.4), evidence: 'message 1' };
    expect(error(l, decide(needsYes), iso(0.5))).toBe('CONSENT_REQUIRED');
    for (const bad of [{ adviceSha256: adviceHash(free) }, { givenAtUtc: iso(0.6) }, { givenAtUtc: iso(-1) }, { givenBy: ' ' }, { evidence: '' }]) {
      expect(error(l, decide(needsYes, { consent: { ...consent, ...bad } }), iso(0.5))).toBe('CONSENT_INVALID');
    }
    expect(error(l, decide(needsYes, { consent }), iso(0.5))).toBeNull();
    expect(error(l, decide(needsYes, { choice: 'declined' }), iso(0.5))).toBeNull();
  });

  it('refuses a late, repeated or nameless decision, and an outcome without a source or from the future', () => {
    const l = add([], { kind: 'advice', body: free }, NOW);
    expect(error(l, decide(free), iso(2.1))).toBe('ADVICE_EXPIRED');
    expect(error(l, decide(free, { decidedBy: '' }), iso(0.5))).toBe('NO_PERSON');
    expect(error(l, decide(needsYes), iso(0.5))).toBe('UNKNOWN_ADVICE');
    expect(error(l, { kind: 'advice', body: free }, iso(0.5))).toBe('DUPLICATE_ADVICE');
    expect(error(l, outcome(free, { source: '' }), iso(20))).toBe('NO_SOURCE');
    expect(error(l, outcome(free), iso(10))).toBe('BAD_OUTCOME');
    expect(error(full(), decide(free, { choice: 'declined' }), iso(21))).toBe('ALREADY_DECIDED');
    expect(error(full(), outcome(free), iso(19))).toBe('TIME_GOES_BACK');
  });

  it('notices any edit, removal or reordering, and a cut tail when the head is known', () => {
    const l = full();
    const copy = () => JSON.parse(JSON.stringify(l)) as LedgerEntry[];
    const walk = (node: unknown, path: Array<string | number> = []): Array<Array<string | number>> =>
      node && typeof node === 'object' ? Object.entries(node).flatMap(([k, v]) => walk(v, [...path, k])) : [path];
    // Every single value in the ledger, changed one at a time.
    const paths = walk(copy());
    expect(paths.length).toBeGreaterThan(100);
    for (const path of paths) {
      const c = copy();
      let at = c as unknown as Record<string, unknown>;
      for (const k of path.slice(0, -1)) at = at[k] as Record<string, unknown>;
      const last = path[path.length - 1];
      const v = at[last];
      at[last] = typeof v === 'number' ? v + 1 : typeof v === 'boolean' ? !v : v === null ? 'x' : `${String(v)}x`;
      expect(verifyLedger(c).ok, path.join('.')).toBe(false);
    }
    expect(verifyLedger([l[0], l[2]]).ok).toBe(false);
    expect(verifyLedger([l[1], l[0], l[2]]).ok).toBe(false);
    expect(verifyLedger(l.slice(0, 2)).ok).toBe(true);
    expect(verifyLedger(l.slice(0, 2), ledgerHead(l))).toMatchObject({ ok: false, error: 'HEAD_MISMATCH' });
  });

  it('rejects a consent removed from an acceptance even when the hashes were made again', () => {
    const l = add([], { kind: 'advice', body: needsYes }, NOW);
    const forged = { kind: 'decision', body: (decide(needsYes) as { body: DecisionBody }).body, seq: 1, atUtc: iso(0.5), prevSha256: ledgerHead(l) };
    const entry = { ...forged, sha256: computeJcsSha256(forged).sha256Hex } as LedgerEntry;
    expect(verifyLedger([...l, entry])).toEqual({ ok: false, atSeq: 1, error: 'CONSENT_REQUIRED' });
  });

  it('scores the times CAELUS was wrong, whether or not the advice was followed', () => {
    const o = (arr: number | null, start: number | null) => ({ actualArrivalUtc: arr === null ? null : iso(arr), actualStartUtc: start === null ? null : iso(start) });
    expect(scoreOutcome(free, true, o(15, 16))).toBe('right');
    expect(scoreOutcome(free, true, o(15, 14.9))).toBe('too_late');
    expect(scoreOutcome(free, true, o(15, 17))).toBe('right');
    expect(scoreOutcome(free, true, o(15, 17.1))).toBe('too_early');
    expect(scoreOutcome(free, true, o(null, 16))).toBe('unknown');
    expect(scoreOutcome(free, false, o(10, 14))).toBe('too_late');
  });

  it('keeps the first score when an outcome is corrected, and shows the correction', () => {
    const l = add(add([], { kind: 'advice', body: free }, NOW), decide(free), iso(0.5));
    const wrong = add(l, outcome(free, { actualStartUtc: iso(14), seaFuelUsedKg: 11_000 }), iso(20));
    expect(error(wrong, outcome(free), iso(21))).toBe('OUTCOME_EXISTS');
    expect(error(wrong, outcome(free, { corrects: { entrySha256: 'x', reason: 'typing error' } }), iso(21))).toBe('BAD_CORRECTION');
    const fixed = add(wrong, outcome(free, { corrects: { entrySha256: ledgerHead(wrong)!, reason: 'typing error' } }), iso(21));
    expect(summarizeLedger(fixed)).toMatchObject({ tooLate: 1, right: 0, corrected: 1, seaFuelSavedKg: 10_834 - 11_000 });
  });

  it('counts advice with no outcome as not known, and an unknown saving as unknown', () => {
    const l = add(add([], { kind: 'advice', body: free }, NOW), decide(free), iso(0.5));
    expect(summarizeLedger(l)).toMatchObject({ accepted: 1, notKnown: 1, seaFuelSavedKg: null, savingNotKnown: 1 });
  });
});
