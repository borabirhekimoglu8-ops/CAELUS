/**
 * Wait Killer, step 2 (prompt 31, 7.2): which speeds still arrive in time, and what each one burns.
 *
 * Integer units: 0.01 kn, 0.01 nm, seconds, kg, cents. Rounding always goes against the advice
 * (sailing time and fuel burnt up, saving down). Fuel comes only from the ship's own speed and
 * consumption figures, by straight line between two of them; outside their range it is unknown.
 * There is no class average and no cube law here.
 */

/** A value with where it came from and when. */
export interface Sourced<T> {
  value: T;
  source: string;
  atUtc: string;
}

export interface ConsumptionPoint {
  speedKn: number;
  tonnesPerDay: number;
}

export interface FuelFigures {
  /** The ship's own figures, e.g. from noon reports or the charter party description. */
  curve: Sourced<ConsumptionPoint[]> | null;
  anchorTonnesPerDay: Sourced<number> | null;
  priceCentsPerTonne: (Sourced<number> & { currency: string }) | null;
}

export type SpeedOptionId = 'keep' | 'halfway' | 'just_in_time';

export interface SpeedOption {
  id: SpeedOptionId;
  speedCkn: number;
  sailSec: number;
  arrivalUtc: string;
  /** From arrival to the expected start; negative would mean arriving after it. */
  waitSec: number;
  /** Null: unknown, never zero. */
  burnKg: number | null;
}

export interface Saving {
  /** Sea fuel saved against keeping the present speed; negative when slowing burns more. */
  seaFuelKg: number | null;
  /** Fuel not burnt at anchor; null when the ship's own figure is missing. */
  anchorFuelKg: number | null;
  /** seaFuelKg plus anchorFuelKg when that is known. */
  totalFuelKg: number | null;
  cents: number | null;
  currency: string | null;
  waitingSec: number;
}

const finitePositive = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0;

/** Removes binary noise (12.3 * 100 = 1230.0000000000002) before a directed rounding. */
const clean = (x: number) => Number(x.toFixed(6));
export const scaleUp = (x: number, k: number) => Math.ceil(clean(x * k));
export const scaleDown = (x: number, k: number) => Math.floor(clean(x * k));

export function sailSeconds(distanceCnm: number, speedCkn: number): number {
  return Math.ceil((distanceCnm * 3600) / speedCkn);
}

/** The ship's own consumption at a speed, or null outside the range of its figures. */
export function tonnesPerDayAt(points: readonly ConsumptionPoint[] | null | undefined, speedCkn: number): number | null {
  if (!points?.length || !points.every((p) => finitePositive(p.speedKn) && finitePositive(p.tonnesPerDay))) return null;
  const s = [...points].sort((a, b) => a.speedKn - b.speedKn);
  if (s.some((p, i) => i > 0 && p.speedKn === s[i - 1].speedKn)) return null;
  const v = speedCkn / 100;
  const exact = s.find((p) => Math.abs(p.speedKn - v) < 0.005);
  if (exact) return exact.tonnesPerDay;
  const hi = s.findIndex((p) => p.speedKn > v);
  if (hi <= 0) return null;
  const a = s[hi - 1];
  const b = s[hi];
  return a.tonnesPerDay + ((b.tonnesPerDay - a.tonnesPerDay) * (v - a.speedKn)) / (b.speedKn - a.speedKn);
}

export function burnKg(points: readonly ConsumptionPoint[] | null | undefined, speedCkn: number, sailSec: number): number | null {
  const tpd = tonnesPerDayAt(points, speedCkn);
  return tpd === null ? null : scaleUp((tpd * sailSec) / 86_400, 1000);
}

export interface OptionsInput {
  nowMs: number;
  distanceCnm: number;
  currentCkn: number;
  minSafeCkn: number;
  /** Arriving after this is not allowed. */
  latestArrivalMs: number;
  expectedStartMs: number;
  curve: readonly ConsumptionPoint[] | null;
}

/**
 * The present speed first, then slower ones. The slowest is the lowest 0.1 kn step that still
 * arrives by `latestArrivalMs` and is not below the ship's own minimum. Only `keep` comes back when
 * there is nothing to slow down for.
 */
export function speedOptions(i: OptionsInput): SpeedOption[] {
  const make = (id: SpeedOptionId, speedCkn: number): SpeedOption => {
    const sailSec = sailSeconds(i.distanceCnm, speedCkn);
    const arrivalMs = i.nowMs + sailSec * 1000;
    return {
      id,
      speedCkn,
      sailSec,
      arrivalUtc: new Date(arrivalMs).toISOString(),
      waitSec: Math.floor((i.expectedStartMs - arrivalMs) / 1000),
      burnKg: burnKg(i.curve, speedCkn, sailSec),
    };
  };
  const out = [make('keep', i.currentCkn)];
  const availableSec = Math.floor((i.latestArrivalMs - i.nowMs) / 1000);
  if (availableSec <= 0) return out;
  const step = (ckn: number) => Math.ceil(ckn / 10) * 10;
  const slowest = step(Math.max((i.distanceCnm * 3600) / availableSec, i.minSafeCkn));
  if (slowest >= i.currentCkn) return out;
  const halfway = step((slowest + i.currentCkn) / 2);
  if (halfway > slowest && halfway < i.currentCkn) out.push(make('halfway', halfway));
  out.push(make('just_in_time', slowest));
  return out;
}

export function savingAgainst(keep: SpeedOption, option: SpeedOption, fuel: FuelFigures): Saving {
  const waitingSec = option.sailSec - keep.sailSec;
  const seaFuelKg = keep.burnKg === null || option.burnKg === null ? null : keep.burnKg - option.burnKg;
  const anchor = fuel.anchorTonnesPerDay?.value;
  const anchorFuelKg = finitePositive(anchor) ? scaleDown((anchor * waitingSec) / 86_400, 1000) : null;
  const totalFuelKg = seaFuelKg === null ? null : seaFuelKg + (anchorFuelKg ?? 0);
  const price = fuel.priceCentsPerTonne;
  const priced = totalFuelKg !== null && price !== null && finitePositive(price.value);
  return {
    seaFuelKg,
    anchorFuelKg,
    totalFuelKg,
    cents: priced ? Math.floor((totalFuelKg * price.value) / 1000) : null,
    currency: priced ? price.currency : null,
    waitingSec,
  };
}
