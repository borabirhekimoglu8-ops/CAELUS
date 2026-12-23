/**
 * Wait Killer, step 4 (prompt 31, 7.4): the safety rules, decided by the Z3 engine CAELUS already uses
 * (src/core/z3RouteSolver.ts). There is no TypeScript fallback: an error, a timeout, `unknown` or a
 * number that is not a whole number gives `no_verdict`, and there is no advice without a verdict.
 *
 * SAFETY_RULES is the only statement of the rules. The solver runs it on one option's numbers, and
 * tests/waitKiller/safety-z3.test.ts proves over all numbers that an option that passes has THM_*.
 */
import { sha256HexSync } from '../../core/provenance';
import { runZ3ContextSession } from '../../core/z3RouteSolver';

/** Whole numbers: 0.01 kn, 0.01 nm, epoch or plain seconds, cm, kg. */
export interface SafetyFacts {
  speed: number;
  min_speed: number;
  max_speed: number;
  distance: number;
  now: number;
  sail: number;
  arrival: number;
  latest_arrival: number;
  route_wave: number;
  route_wind: number;
  arrival_wave: number;
  arrival_wind: number;
  max_wave: number;
  max_wind: number;
}

/** Present only when the ship's own figures are all known. */
export interface BunkerFacts {
  burn: number;
  on_board: number;
  reserve: number;
}

export type SafetyRuleId =
  | 'speed_not_below_minimum' | 'speed_not_above_maximum' | 'sailing_time_is_enough' | 'arrives_in_time'
  | 'route_wave' | 'route_wind' | 'arrival_wave' | 'arrival_wind' | 'bunker_reserve';

export const SAFETY_RULES: Readonly<Record<SafetyRuleId, string>> = {
  speed_not_below_minimum: '(and (> min_speed 0) (>= speed min_speed))',
  speed_not_above_maximum: '(<= speed max_speed)',
  sailing_time_is_enough: '(and (> distance 0) (> sail 0) (= arrival (+ now sail)) (>= (* sail speed) (* distance 3600)))',
  arrives_in_time: '(<= arrival latest_arrival)',
  route_wave: '(and (>= route_wave 0) (<= route_wave max_wave))',
  route_wind: '(and (>= route_wind 0) (<= route_wind max_wind))',
  arrival_wave: '(and (>= arrival_wave 0) (<= arrival_wave max_wave))',
  arrival_wind: '(and (>= arrival_wind 0) (<= arrival_wind max_wind))',
  bunker_reserve: '(and (> burn 0) (>= reserve 0) (>= on_board (+ burn reserve)))',
};

export const SAFETY_FACT_NAMES = [
  'speed', 'min_speed', 'max_speed', 'distance', 'now', 'sail', 'arrival', 'latest_arrival',
  'route_wave', 'route_wind', 'arrival_wave', 'arrival_wind', 'max_wave', 'max_wind',
] as const satisfies ReadonlyArray<keyof SafetyFacts>;
export const BUNKER_FACT_NAMES = ['burn', 'on_board', 'reserve'] as const satisfies ReadonlyArray<keyof BunkerFacts>;

export interface SafetyVerdict {
  verdict: 'safe' | 'unsafe' | 'no_verdict';
  broken: SafetyRuleId[];
  /** Rules that could not be checked because the ship's figures are missing. Always say so. */
  notChecked: SafetyRuleId[];
  solver: string | null;
  smt2Sha256: string | null;
  reason: string | null;
}

const smtInt = (n: number) => (n < 0 ? `(- ${-n})` : String(n));

function buildScript(values: Record<string, number>, rules: readonly SafetyRuleId[]): string | null {
  if (!Object.values(values).every((v) => Number.isSafeInteger(v))) return null;
  return [
    '(set-option :produce-unsat-cores true)',
    ...Object.entries(values).map(([k, v]) => `(declare-const ${k} Int)\n(assert (= ${k} ${smtInt(v)}))`),
    ...rules.map((r) => `(declare-const ok_${r} Bool)\n(assert (=> ok_${r} ${SAFETY_RULES[r]}))`),
    '',
  ].join('\n');
}

export async function checkSafety(
  facts: SafetyFacts,
  bunker: BunkerFacts | null,
  runSession: typeof runZ3ContextSession = runZ3ContextSession
): Promise<SafetyVerdict> {
  const notChecked: SafetyRuleId[] = bunker ? [] : ['bunker_reserve'];
  const rules = (Object.keys(SAFETY_RULES) as SafetyRuleId[]).filter((r) => !notChecked.includes(r));
  const values: Record<string, number> = {};
  for (const k of SAFETY_FACT_NAMES) values[k] = facts[k];
  if (bunker) for (const k of BUNKER_FACT_NAMES) values[k] = bunker[k];
  const script = buildScript(values, rules);
  const none = (reason: string): SafetyVerdict => ({
    verdict: 'no_verdict', broken: [], notChecked, solver: null, smt2Sha256: script ? sha256HexSync(script) : null, reason,
  });
  if (script === null) return none('NOT_A_WHOLE_NUMBER');
  try {
    return await runSession(async (z3) => {
      const loaded = await z3.evalSmt(script);
      if (loaded.trim() !== '') return none(`Z3_SCRIPT_ERROR:${loaded.trim()}`);
      const broken: SafetyRuleId[] = [];
      // Each core names broken rules; take them out and ask again, to report every one.
      for (let active = rules; ; ) {
        const answer = (await z3.evalSmt(`(check-sat-assuming (${active.map((r) => `ok_${r}`).join(' ')}))\n`)).trim();
        if (answer === 'sat') break;
        if (answer !== 'unsat') return none(`Z3_NO_ANSWER:${answer}`);
        const core = await z3.evalSmt('(get-unsat-core)\n');
        const named = active.filter((r) => new RegExp(`\\bok_${r}\\b`).test(core));
        if (named.length === 0) return none('Z3_EMPTY_CORE');
        broken.push(...named);
        active = active.filter((r) => !named.includes(r));
      }
      return {
        verdict: broken.length ? 'unsafe' : 'safe',
        broken: broken.sort(),
        notChecked,
        solver: z3.version,
        smt2Sha256: sha256HexSync(script),
        reason: null,
      };
    });
  } catch (err) {
    return none(`Z3_FAILED:${err instanceof Error ? err.message : String(err)}`);
  }
}
