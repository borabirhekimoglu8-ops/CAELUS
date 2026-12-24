/**
 * The ship proves itself: the built hull is held against its official record. The unseen width is
 * solved from the official tonnage, so the tonnage is not a fully independent test; it still tests,
 * because the solution has to stay within the rules of the kind.
 */
import type { BuiltShip } from './build';
import { KIND_RULES, PROOF_TOLERANCE } from './rules';
import type { ShipyardInput } from './types';

/** null: there is no record to hold it against. */
export type CheckResult = 'holds' | 'roughly' | 'fails' | null;

export type Verdict =
  /** Every rule holds. */
  | 'holds'
  /** Every rule holds, one of them roughly. */
  | 'roughly'
  /** A rule is broken: the ship does not match its record. */
  | 'fails'
  /** The official tonnage is not known, so nothing proves the volume. */
  | 'unverified';

export interface ProofChecks {
  readonly length: 'holds' | 'fails';
  readonly fullness: 'holds' | 'fails';
  readonly tonnage: CheckResult;
}

export interface Proof extends ProofChecks {
  readonly verdict: Verdict;
  readonly builtLengthM: number;
  readonly officialLengthM: number;
  readonly blockCoefficient: number;
  readonly blockRange: readonly [number, number];
  readonly builtTonnage: number;
  readonly officialTonnage: number | null;
  /** Built over official tonnage, minus one. */
  readonly tonnageGap: number | null;
  readonly underwaterVolumeM3: number;
}

const gap = (built: number, official: number): number => Math.abs(built / official - 1);

export const checkLength = (built: number, official: number): 'holds' | 'fails' =>
  gap(built, official) < PROOF_TOLERANCE.length ? 'holds' : 'fails';

export const checkFullness = (block: number, [min, max]: readonly [number, number]): 'holds' | 'fails' =>
  block >= min && block <= max ? 'holds' : 'fails';

export const checkTonnage = (built: number, official: number | null): CheckResult => {
  if (!official) return null;
  const g = gap(built, official);
  if (g <= PROOF_TOLERANCE.tonnageHolds) return 'holds';
  return g <= PROOF_TOLERANCE.tonnageRoughly ? 'roughly' : 'fails';
};

/** `tests/naval/shipyard-verdict-z3.test.ts` proves with Z3 what this may and may not answer. */
export function verdictOf({ length, fullness, tonnage }: ProofChecks): Verdict {
  if (tonnage === null) return 'unverified';
  if (length === 'fails' || fullness === 'fails' || tonnage === 'fails') return 'fails';
  return tonnage === 'roughly' ? 'roughly' : 'holds';
}

export function proveShip(input: ShipyardInput, ship: BuiltShip): Proof {
  const { lengthM, grossTonnage } = input.particulars;
  const blockRange = KIND_RULES[input.kind].block;
  const builtLengthM = ship.hull.measuredLengthM;
  const checks: ProofChecks = {
    length: checkLength(builtLengthM, lengthM),
    fullness: checkFullness(ship.blockCoefficient, blockRange),
    tonnage: checkTonnage(ship.grossTonnage, grossTonnage),
  };
  return {
    ...checks,
    verdict: verdictOf(checks),
    builtLengthM,
    officialLengthM: lengthM,
    blockCoefficient: ship.blockCoefficient,
    blockRange,
    builtTonnage: ship.grossTonnage,
    officialTonnage: grossTonnage,
    tonnageGap: grossTonnage ? ship.grossTonnage / grossTonnage - 1 : null,
    underwaterVolumeM3: ship.volumes.under,
  };
}
