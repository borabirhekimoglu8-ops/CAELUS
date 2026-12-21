/**
 * Prompt 27 (Part B.6 / 24.8): "what if a canal or strait closes for N days" for one voyage.
 *
 * Distances come only from the sea router (the normal route and the same router asked to avoid
 * the closed passage). Every other number is an assumption the user can see and change: closure
 * length, speed, daily running cost, fuel per sea day, fuel price, the passage toll and the fuel
 * type. Nothing is filled in for them. When an input a line needs is missing, that line stays
 * empty and says which input it waits for.
 *
 * Two answers are compared with the normal voyage:
 *  - wait: sail the normal route after the passage opens again (closure days spent waiting);
 *  - reroute: sail round the closed passage at once (longer route, no toll for that passage).
 */
import type { Passage } from 'searoute-ts';
import { FUEL_CF, type MarineFuel } from '../regulations/cii-trajectory-2035';

export type ScenarioInputKey =
  | 'closureDays'
  | 'speedKnots'
  | 'dailyRunningCostUsd'
  | 'fuelTonsPerSeaDay'
  | 'fuelPriceUsdPerTon'
  | 'passageTollUsd'
  | 'fuel';

export interface ClosureAssumptions {
  readonly closedPassage: Passage;
  readonly closureDays: number | null;
  readonly speedKnots: number | null;
  readonly dailyRunningCostUsd: number | null;
  readonly fuelTonsPerSeaDay: number | null;
  readonly fuelPriceUsdPerTon: number | null;
  /** Toll for the closed passage on the normal route (paid when the ship goes through it). */
  readonly passageTollUsd: number | null;
  readonly fuel: MarineFuel | null;
}

export type ScenarioOptionId = 'normal' | 'wait' | 'reroute';

export interface ScenarioOption {
  readonly id: ScenarioOptionId;
  readonly distanceNm: number;
  readonly seaDays: number | null;
  readonly waitDays: number;
  readonly totalDays: number | null;
  /** Days more than the normal voyage. Null when a day count is unknown. */
  readonly delayDaysVsNormal: number | null;
  readonly fuelTons: number | null;
  readonly fuelCostUsd: number | null;
  readonly runningCostUsd: number | null;
  readonly tollUsd: number | null;
  readonly totalCostUsd: number | null;
  readonly co2Tons: number | null;
  /** Inputs this option still waits for, in a fixed order. */
  readonly missing: readonly ScenarioInputKey[];
}

export interface ClosureScenarioResult {
  readonly normal: ScenarioOption;
  readonly wait: ScenarioOption | null;
  readonly reroute: ScenarioOption | null;
  /** The cheaper of wait and reroute when both totals are known; otherwise the faster when both day counts are known. */
  readonly better: { readonly id: 'wait' | 'reroute'; readonly by: 'cost' | 'time'; readonly marginUsd: number | null; readonly marginDays: number | null } | null;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;
const round0 = (n: number): number => Math.round(n);

function positive(n: number | null | undefined): number | null {
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null;
}

function nonNegative(n: number | null | undefined): number | null {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null;
}

/** Parses a number typed in any of the app's locales ("1.250,5", "1,250.5", "14"). Empty or invalid gives null. */
export function parseScenarioNumber(raw: string): number | null {
  const s = raw.trim().replace(/\s/g, '');
  if (!s) return null;
  let normal = s;
  if (s.includes(',') && s.includes('.')) {
    normal = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (s.includes(',')) {
    normal = s.replace(',', '.');
  }
  const n = Number(normal);
  return Number.isFinite(n) ? n : null;
}

function option(
  id: ScenarioOptionId,
  distanceNm: number,
  waitDays: number,
  payToll: boolean,
  a: ClosureAssumptions,
  normalTotalDays: number | null
): ScenarioOption {
  const speed = positive(a.speedKnots);
  const daily = nonNegative(a.dailyRunningCostUsd);
  const burn = nonNegative(a.fuelTonsPerSeaDay);
  const price = nonNegative(a.fuelPriceUsdPerTon);
  const toll = payToll ? nonNegative(a.passageTollUsd) : 0;

  const missing: ScenarioInputKey[] = [];
  if (speed === null) missing.push('speedKnots');
  if (daily === null) missing.push('dailyRunningCostUsd');
  if (burn === null) missing.push('fuelTonsPerSeaDay');
  if (price === null) missing.push('fuelPriceUsdPerTon');
  if (payToll && toll === null) missing.push('passageTollUsd');

  const seaDays = speed === null ? null : distanceNm / speed / 24;
  const totalDays = seaDays === null ? null : seaDays + waitDays;
  const fuelTons = seaDays === null || burn === null ? null : seaDays * burn;
  const fuelCostUsd = fuelTons === null || price === null ? null : fuelTons * price;
  const runningCostUsd = totalDays === null || daily === null ? null : totalDays * daily;
  const totalCostUsd =
    fuelCostUsd === null || runningCostUsd === null || toll === null ? null : fuelCostUsd + runningCostUsd + toll;
  const cf = a.fuel ? FUEL_CF[a.fuel] : null;
  if (fuelTons !== null && cf === null) missing.push('fuel');

  return {
    id,
    distanceNm: round1(distanceNm),
    seaDays: seaDays === null ? null : round1(seaDays),
    waitDays: round1(waitDays),
    totalDays: totalDays === null ? null : round1(totalDays),
    delayDaysVsNormal: totalDays === null || normalTotalDays === null ? null : round1(totalDays - normalTotalDays),
    fuelTons: fuelTons === null ? null : round1(fuelTons),
    fuelCostUsd: fuelCostUsd === null ? null : round0(fuelCostUsd),
    runningCostUsd: runningCostUsd === null ? null : round0(runningCostUsd),
    tollUsd: toll === null ? null : round0(toll),
    totalCostUsd: totalCostUsd === null ? null : round0(totalCostUsd),
    co2Tons: fuelTons === null || cf === null ? null : round1(fuelTons * cf),
    missing,
  };
}

/**
 * @param normalDistanceNm the router's own route, which goes through the closed passage
 * @param rerouteDistanceNm the router's route avoiding the closed passage, or null when it found none
 */
export function evaluateClosureScenario(
  normalDistanceNm: number,
  rerouteDistanceNm: number | null,
  a: ClosureAssumptions
): ClosureScenarioResult {
  const speed = positive(a.speedKnots);
  const normalTotalDays = speed === null ? null : normalDistanceNm / speed / 24;
  const normal = option('normal', normalDistanceNm, 0, true, a, normalTotalDays);
  const closure = nonNegative(a.closureDays);
  const wait = closure === null ? null : option('wait', normalDistanceNm, closure, true, a, normalTotalDays);
  const reroute =
    rerouteDistanceNm === null || !Number.isFinite(rerouteDistanceNm) || rerouteDistanceNm <= 0
      ? null
      : option('reroute', rerouteDistanceNm, 0, false, a, normalTotalDays);

  let better: ClosureScenarioResult['better'] = null;
  if (wait && reroute) {
    if (wait.totalCostUsd !== null && reroute.totalCostUsd !== null) {
      const id = reroute.totalCostUsd <= wait.totalCostUsd ? 'reroute' : 'wait';
      better = {
        id,
        by: 'cost',
        marginUsd: Math.abs(wait.totalCostUsd - reroute.totalCostUsd),
        marginDays: wait.totalDays !== null && reroute.totalDays !== null ? round1(Math.abs(wait.totalDays - reroute.totalDays)) : null,
      };
    } else if (wait.totalDays !== null && reroute.totalDays !== null) {
      better = {
        id: reroute.totalDays <= wait.totalDays ? 'reroute' : 'wait',
        by: 'time',
        marginUsd: null,
        marginDays: round1(Math.abs(wait.totalDays - reroute.totalDays)),
      };
    }
  }
  return { normal, wait, reroute, better };
}

/** The preset the prompt names: Suez closed for two weeks. Only these two inputs are set by it. */
export const SUEZ_TWO_WEEKS_PRESET = { closedPassage: 'suez' as Passage, closureDays: 14 };
