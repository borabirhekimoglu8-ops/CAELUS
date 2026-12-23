import { describe, expect, it } from 'vitest';
import { runZ3ContextSession } from '../../src/core/z3RouteSolver';
import { BUNKER_FACT_NAMES, SAFETY_FACT_NAMES, SAFETY_RULES, checkSafety, type SafetyRuleId } from '../../src/domain/waitKiller/safety';
import { safeFacts } from './fixture';

const bunker = { burn: 6000, on_board: 100_000, reserve: 20_000 };
const ALL = Object.keys(SAFETY_RULES) as SafetyRuleId[];

/** What must hold for every option that passes, said without the rules' own sailing time. */
const THEOREMS: Record<string, { invariant: string; guard: SafetyRuleId }> = {
  // The distance is covered between now and the latest arrival at this speed.
  THM_WAIT_NOT_LATE: { invariant: '(>= (* (- latest_arrival now) speed) (* distance 3600))', guard: 'arrives_in_time' },
  THM_WAIT_SPEED_LIMITS: { invariant: '(and (> speed 0) (<= min_speed speed max_speed))', guard: 'speed_not_below_minimum' },
  THM_WAIT_WEATHER: { invariant: '(and (<= route_wave max_wave) (<= arrival_wave max_wave) (<= route_wind max_wind) (<= arrival_wind max_wind))', guard: 'arrival_wave' },
  THM_WAIT_BUNKER_RESERVE: { invariant: '(>= (- on_board burn) reserve)', guard: 'bunker_reserve' },
};

function prove(invariant: string, rules: SafetyRuleId[]): Promise<string> {
  const script = [
    ...[...SAFETY_FACT_NAMES, ...BUNKER_FACT_NAMES].map((n) => `(declare-const ${n} Int)`),
    ...rules.map((r) => `(assert ${SAFETY_RULES[r]})`),
    `(assert (not ${invariant}))`,
    '(check-sat)',
  ].join('\n');
  return runZ3ContextSession(async (z3) => (await z3.evalSmt(script)).trim(), 20_000);
}

describe('Wait Killer safety rules in Z3', () => {
  for (const [name, t] of Object.entries(THEOREMS)) {
    it(`${name}: no option that passes can break it (unsat), and it breaks without its rule (sat)`, async () => {
      expect(await prove(t.invariant, ALL)).toBe('unsat');
      expect(await prove(t.invariant, ALL.filter((r) => r !== t.guard))).toBe('sat');
    }, 60_000);
  }

  it('passes a safe option and names every broken rule of an unsafe one', async () => {
    const ok = await checkSafety(safeFacts, bunker);
    expect(ok).toMatchObject({ verdict: 'safe', broken: [], notChecked: [], reason: null });
    expect(ok.solver).toMatch(/5\.\d/);
    const bad = await checkSafety({ ...safeFacts, speed: 500, route_wave: 301, latest_arrival: 1_053_999 }, { ...bunker, on_board: 25_999 });
    expect(bad.verdict).toBe('unsafe');
    // 500 is also too slow to cover the distance in the claimed sailing time.
    expect(bad.broken).toEqual(['arrives_in_time', 'bunker_reserve', 'route_wave', 'sailing_time_is_enough', 'speed_not_below_minimum']);
  }, 60_000);

  it('says that the fuel reserve was not checked when the figures are missing', async () => {
    expect(await checkSafety(safeFacts, null)).toMatchObject({ verdict: 'safe', notChecked: ['bunker_reserve'] });
  }, 60_000);

  it('gives no verdict on a solver failure, an unknown answer or a number that is not whole', async () => {
    const answering = (answer: string) =>
      ((fn: (z: unknown) => unknown) => fn({ version: 'x', evalSmt: async (s: string) => (s.includes('check-sat') ? answer : '') })) as unknown as typeof runZ3ContextSession;
    const failing = (async () => { throw new Error('Z3_TIMEOUT'); }) as unknown as typeof runZ3ContextSession;
    expect((await checkSafety(safeFacts, null, failing)).verdict).toBe('no_verdict');
    expect((await checkSafety(safeFacts, null, answering('unknown'))).verdict).toBe('no_verdict');
    expect((await checkSafety(safeFacts, null, answering(''))).verdict).toBe('no_verdict');
    for (const bad of [NaN, Infinity, 1.5]) expect((await checkSafety({ ...safeFacts, route_wave: bad }, null)).verdict).toBe('no_verdict');
  });
});
