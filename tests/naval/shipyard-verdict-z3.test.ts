// @vitest-environment node
import { init, type Context } from 'z3-solver';
import { beforeAll, describe, expect, it } from 'vitest';
import { checkFullness, checkLength, checkTonnage, verdictOf, type CheckResult } from '../../src/naval/shipyard/proof';
import { KIND_RULES, PROOF_TOLERANCE } from '../../src/naval/shipyard/rules';

/**
 * The shipyard's verdict, written as Z3 formulas over every possible measurement. `broken` leaves one
 * guard out on purpose, to show that the solver finds the hole when there is one.
 */
describe('the shipyard never calls a ship right when a rule is broken', () => {
  let Z: Context<'shipyard'>;
  beforeAll(async () => {
    Z = (await init()).Context('shipyard');
  }, 60_000);

  const model = (broken = false) => {
    const { Real, Bool, And, Or, Not, If } = Z;
    const tol = (v: number) => Z.Real.val(String(v));
    const built = Real.const('built_length');
    const official = Real.const('official_length');
    const block = Real.const('block');
    const gt = Real.const('built_gt');
    const gtOfficial = Real.const('official_gt');
    const known = Bool.const('tonnage_known');
    const [min, max] = KIND_RULES.passenger.block;

    // |a / b - 1| < t with b > 0, kept linear.
    const within = (a: typeof built, b: typeof built, t: number, strict: boolean) => {
      const lo = b.mul(tol(1).sub(tol(t)));
      const hi = b.mul(tol(1).add(tol(t)));
      return strict ? And(a.gt(lo), a.lt(hi)) : And(a.ge(lo), a.le(hi));
    };
    const lengthOk = within(built, official, PROOF_TOLERANCE.length, true);
    const blockOk = And(block.ge(tol(min)), block.le(tol(max)));
    const gtHolds = within(gt, gtOfficial, PROOF_TOLERANCE.tonnageHolds, false);
    const gtRoughly = within(gt, gtOfficial, PROOF_TOLERANCE.tonnageRoughly, false);

    // 0 unverified, 1 fails, 2 roughly, 3 holds: the order of tests in `verdictOf`.
    const fails = broken ? Or(Not(blockOk), Not(gtRoughly)) : Or(Not(lengthOk), Not(blockOk), Not(gtRoughly));
    const verdict = If(Not(known), Z.Int.val(0), If(fails, Z.Int.val(1), If(gtHolds, Z.Int.val(3), Z.Int.val(2))));
    const domain = And(built.gt(0), official.gt(0), block.gt(0), gt.gt(0), gtOfficial.gt(0));
    return { verdict, domain, known, lengthOk, blockOk, gtHolds, gtRoughly };
  };

  const solve = async (...claims: Parameters<InstanceType<typeof Z.Solver>['add']>) => {
    const s = new Z.Solver();
    s.add(...claims);
    return s.check();
  };

  it('proves: "holds" means every rule holds', async () => {
    const m = model();
    expect(await solve(m.domain, m.verdict.eq(3), Z.Not(Z.And(m.known, m.lengthOk, m.blockOk, m.gtHolds)))).toBe('unsat');
  }, 60_000);

  it('proves: "roughly" never hides a broken rule', async () => {
    const m = model();
    expect(await solve(m.domain, m.verdict.eq(2), Z.Not(Z.And(m.known, m.lengthOk, m.blockOk, m.gtRoughly)))).toBe('unsat');
  }, 60_000);

  it('proves: without an official tonnage the answer is always "unverified"', async () => {
    const m = model();
    expect(await solve(m.domain, Z.Not(m.known), m.verdict.neq(0))).toBe('unsat');
  }, 60_000);

  it('finds the counterexample when the length guard is taken out', async () => {
    const m = model(true);
    expect(await solve(m.domain, m.verdict.eq(3), Z.Not(m.lengthOk))).toBe('sat');
  }, 60_000);

  it('matches the code for every combination of results and at each limit', () => {
    const tonnages: CheckResult[] = ['holds', 'roughly', 'fails', null];
    for (const length of ['holds', 'fails'] as const) {
      for (const fullness of ['holds', 'fails'] as const) {
        for (const tonnage of tonnages) {
          const want =
            tonnage === null ? 'unverified' : length === 'fails' || fullness === 'fails' || tonnage === 'fails' ? 'fails' : tonnage;
          expect(verdictOf({ length, fullness, tonnage })).toBe(want);
        }
      }
    }
    expect(checkLength(103.9, 100)).toBe('holds');
    expect(checkLength(95.9, 100)).toBe('fails');
    expect(checkFullness(0.5, [0.5, 0.7])).toBe('holds');
    expect(checkFullness(0.71, [0.5, 0.7])).toBe('fails');
    expect(checkTonnage(1099, 1000)).toBe('holds');
    expect(checkTonnage(1199, 1000)).toBe('roughly');
    expect(checkTonnage(1201, 1000)).toBe('fails');
    expect(checkTonnage(5000, null)).toBeNull();
  });
});
