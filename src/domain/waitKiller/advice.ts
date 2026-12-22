/**
 * Wait Killer (prompt 31, phase 7): "Slow to 11.2 knots; you still arrive when the berth opens."
 *
 * Puts the four steps together, in this order: queue gate, inputs, contract, safety. Any of them can
 * stop the advice, and the answer then says which one and why. Missing data is listed, never filled
 * in. Pure apart from the solver: the caller passes the time and every number with its source.
 */
import { computeJcsSha256 } from '../../core/rfc8785Jcs';
import type { runZ3ContextSession } from '../../core/z3RouteSolver';
import type { SeaTwinAreaId } from '../seaTwin/areas';
import { QUEUE_WAIT_MIN_SCORED } from '../seaTwin/queueView';
import type { WindowSample } from '../seaTwin/windows';
import { checkContract, type CharterInput, type ContractCheck, type ContractQuestion } from './contract';
import { QUEUE_MAX_AGE_MS, evaluateGate, gateCovers, type GateResult, type QueueInput } from './gate';
import { checkSafety, type SafetyVerdict } from './safety';
import { savingAgainst, scaleDown, scaleUp, speedOptions, type FuelFigures, type Saving, type Sourced, type SpeedOption } from './speedOptions';

/** A position older than this cannot carry advice. */
export const POSITION_MAX_AGE_MS = 3_600_000;
/** Longest gap between two forecast hours along the route. */
const SEA_GAP_MAX_MS = 1.5 * 3_600_000;

export interface WaitKillerInput {
  nowUtc: string;
  area: SeaTwinAreaId | null;
  /** The published queue summary (`/api/v1/sea-twin/queue`). */
  queue: QueueInput | null;
  ship: {
    imo: string | null;
    name: string | null;
    minSafeSpeedKn: Sourced<number> | null;
    maxSpeedKn: Sourced<number> | null;
    maxWaveHeightM: Sourced<number> | null;
    maxWindKn: Sourced<number> | null;
    fuel: FuelFigures;
    fuelOnBoardTonnes: Sourced<number> | null;
    fuelReserveTonnes: Sourced<number> | null;
  };
  /** Distance left by sea and speed over ground, both at the time of the position. */
  distanceNm: Sourced<number> | null;
  speedKn: Sourced<number> | null;
  /** When the ship is expected to start: a time the terminal gave, or the measured queue. */
  start: { kind: 'terminal'; at: Sourced<string> } | { kind: 'queue' };
  /** How long before the start the ship must be there. Set by a person. */
  arrivalMarginMin: number | null;
  /** Cancelling date in the charter. `unknown` is asked, not assumed away. */
  cancelling: { kind: 'none' } | { kind: 'date'; atUtc: string } | { kind: 'unknown' };
  /** Forecast along the route and at the arrival point, hour by hour. */
  sea: { route: WindowSample[]; arrival: WindowSample[]; source: string } | null;
  charter: CharterInput;
}

export type MissingInput =
  | 'now' | 'min_safe_speed' | 'max_speed' | 'max_wave' | 'max_wind' | 'distance' | 'speed' | 'terminal_time'
  | 'arrival_margin' | 'cancelling_date' | 'sea_forecast';

export type NoAdviceReason =
  | 'gate' | 'missing_input' | 'position_stale' | 'wait_not_measured' | 'no_time_to_save' | 'beyond_measured_horizon'
  | 'contract_unknown' | 'sea_forecast_incomplete' | 'no_safety_verdict' | 'unsafe' | 'no_fuel_saving';

export type AdviceLimit =
  /** Saving is unknown until the ship's own consumption is entered. */
  | 'fuel_unknown'
  | 'price_unknown'
  | 'anchor_fuel_unknown'
  | 'bunker_not_checked'
  /** The start is a typical wait minus its p90 error, measured for ships already joining the queue. */
  | 'start_is_an_estimate'
  /** Speeds are over ground; current and the ship's log are not in the sum. */
  | 'speed_over_ground'
  /** Rights of cargo owners under bills of lading are not checked. */
  | 'bills_of_lading_not_checked';

export interface CheckedOption extends SpeedOption {
  saving: Saving;
  safety: SafetyVerdict;
}

export interface WaitKillerAdvice {
  schema: 'caelus.wait-killer.advice.v1';
  madeAtUtc: string;
  /** After this the queue reading is too old: ask again. */
  validUntilUtc: string;
  ship: { imo: string | null; name: string | null };
  area: SeaTwinAreaId;
  gate: GateResult;
  start: {
    kind: 'terminal' | 'queue';
    source: string;
    expectedUtc: string;
    /** Measured p90 error of the wait, or null for a time the terminal gave. */
    errorP90Sec: number | null;
    latestArrivalUtc: string;
  };
  /** Sources of the numbers used, by input name. */
  sources: Record<string, { source: string; atUtc: string | null }>;
  keep: SpeedOption;
  /** Slower speeds, each with its own verdict. */
  options: CheckedOption[];
  recommended: CheckedOption;
  contract: Exclude<ContractCheck, { verdict: 'unknown' }>;
  /** True: show in red, and the other side's consent to this exact advice comes before acceptance. */
  needsConsent: boolean;
  limits: AdviceLimit[];
}

export type WaitKillerResult =
  | { status: 'advice'; advice: WaitKillerAdvice; adviceSha256: string }
  | {
      status: 'no_advice';
      reason: NoAdviceReason;
      gate: GateResult;
      missing: MissingInput[];
      questions: ContractQuestion[];
      /** Options already checked, when safety was what stopped it. */
      options: CheckedOption[];
    };

const positive = (s: Sourced<number> | null): s is Sourced<number> => !!s && Number.isFinite(s.value) && s.value > 0;
const known = (x: number | null): x is number => x !== null && Number.isFinite(x) && x >= 0;

/** Worst wave and wind to the arrival hour, or null when any hour of it is not known. */
function worstSea(route: readonly WindowSample[], fromMs: number, toMs: number): { wave: number; wind: number } | null {
  const rows = route
    .map((s) => ({ ...s, t: Date.parse(s.timeUtc) }))
    .filter((s) => s.t >= fromMs - SEA_GAP_MAX_MS && s.t <= toMs + SEA_GAP_MAX_MS)
    .sort((a, b) => a.t - b.t);
  if (!rows.length || rows[0].t > fromMs || rows[rows.length - 1].t < toMs) return null;
  let wave = 0;
  let wind = 0;
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    if (i > 0 && r.t - rows[i - 1].t > SEA_GAP_MAX_MS) return null;
    if (!known(r.waveHeightM) || !known(r.windKn)) return null;
    wave = Math.max(wave, r.waveHeightM);
    wind = Math.max(wind, r.windKn);
  }
  return { wave, wind };
}

export async function buildWaitKillerAdvice(input: WaitKillerInput, runSession?: typeof runZ3ContextSession): Promise<WaitKillerResult> {
  const nowMs = Date.parse(input.nowUtc);
  const gate = evaluateGate(input.queue, input.area, nowMs);
  const stop = (reason: NoAdviceReason, over: Partial<Extract<WaitKillerResult, { status: 'no_advice' }>> = {}): WaitKillerResult => ({
    status: 'no_advice', reason, gate, missing: [], questions: [], options: [], ...over,
  });
  if (!Number.isFinite(nowMs)) return stop('missing_input', { missing: ['now'] });
  if (!gate.open) return stop('gate');

  const { ship, distanceNm, speedKn, sea, start, cancelling, arrivalMarginMin: margin } = input;
  const missing: MissingInput[] = [];
  if (!positive(ship.minSafeSpeedKn)) missing.push('min_safe_speed');
  if (!positive(ship.maxSpeedKn)) missing.push('max_speed');
  if (!positive(ship.maxWaveHeightM)) missing.push('max_wave');
  if (!positive(ship.maxWindKn)) missing.push('max_wind');
  if (!positive(distanceNm)) missing.push('distance');
  if (!positive(speedKn)) missing.push('speed');
  if (start.kind === 'terminal' && !Number.isFinite(Date.parse(start.at.value))) missing.push('terminal_time');
  if (margin === null || !Number.isFinite(margin) || margin < 0) missing.push('arrival_margin');
  if (cancelling.kind === 'unknown' || (cancelling.kind === 'date' && !Number.isFinite(Date.parse(cancelling.atUtc)))) missing.push('cancelling_date');
  if (!sea) missing.push('sea_forecast');
  if (
    missing.length || !sea || margin === null || !positive(ship.minSafeSpeedKn) || !positive(ship.maxSpeedKn) ||
    !positive(ship.maxWaveHeightM) || !positive(ship.maxWindKn) || !positive(distanceNm) || !positive(speedKn)
  ) {
    return stop('missing_input', { missing });
  }

  const positionMs = Math.min(Date.parse(distanceNm.atUtc), Date.parse(speedKn.atUtc));
  if (!(nowMs - positionMs <= POSITION_MAX_AGE_MS && positionMs <= nowMs + 60_000)) return stop('position_stale');

  const distanceCnm = scaleUp(distanceNm.value, 100);
  const currentCkn = scaleDown(speedKn.value, 100);
  if (currentCkn <= 0) return stop('missing_input', { missing: ['speed'] });

  // When the ship is expected to start, and the latest it may arrive.
  let expectedStartMs: number;
  let safeStartMs: number;
  let errorP90Sec: number | null = null;
  if (start.kind === 'terminal') {
    expectedStartMs = Date.parse(start.at.value);
    safeStartMs = expectedStartMs;
  } else {
    const w = input.queue!.areas.find((a) => a.area === input.area)!.waits;
    if (w.forecastH === null || w.forecastErrorP90H === null || w.forecastErrorN < QUEUE_WAIT_MIN_SCORED) return stop('wait_not_measured');
    // Arrival at the present speed, counted from the position itself, plus the wait a ship meets there.
    const arrivalNowMs = positionMs + (distanceCnm / currentCkn) * 3_600_000;
    expectedStartMs = Math.floor(arrivalNowMs + w.forecastH * 3_600_000);
    safeStartMs = Math.floor(arrivalNowMs + Math.max(0, w.forecastH - w.forecastErrorP90H) * 3_600_000);
    errorP90Sec = Math.ceil(w.forecastErrorP90H * 3600);
  }
  const lastMs = cancelling.kind === 'date' ? Math.min(safeStartMs, Date.parse(cancelling.atUtc)) : safeStartMs;
  const latestArrivalMs = Math.floor((lastMs - margin * 60_000) / 1000) * 1000;

  const [keep, ...slower] = speedOptions({
    nowMs, distanceCnm, currentCkn, latestArrivalMs, expectedStartMs,
    minSafeCkn: scaleUp(ship.minSafeSpeedKn.value, 100),
    curve: ship.fuel.curve?.value ?? null,
  });
  if (slower.length === 0) return stop('no_time_to_save');
  // The forecast must reach the expected start, not only the ship's arrival.
  if (!gateCovers(gate, Math.max(expectedStartMs, Date.parse(slower[slower.length - 1].arrivalUtc)))) return stop('beyond_measured_horizon');

  const contract = checkContract(input.charter);
  if (contract.verdict === 'unknown') return stop('contract_unknown', { questions: contract.questions });

  const onBoard = ship.fuelOnBoardTonnes;
  const reserve = ship.fuelReserveTonnes;
  const options: CheckedOption[] = [];
  for (const o of slower) {
    const arrivalMs = Date.parse(o.arrivalUtc);
    const route = worstSea(sea.route, nowMs, arrivalMs);
    const arrival = worstSea(sea.arrival, arrivalMs, arrivalMs);
    if (!route || !arrival) return stop('sea_forecast_incomplete', { options });
    const bunker =
      o.burnKg !== null && onBoard && reserve && Number.isFinite(onBoard.value) && Number.isFinite(reserve.value)
        ? { burn: o.burnKg, on_board: scaleDown(onBoard.value, 1000), reserve: scaleUp(reserve.value, 1000) }
        : null;
    const nowSec = Math.floor(nowMs / 1000);
    const safety = await checkSafety(
      {
        speed: o.speedCkn,
        min_speed: scaleUp(ship.minSafeSpeedKn.value, 100),
        max_speed: scaleDown(ship.maxSpeedKn.value, 100),
        distance: distanceCnm,
        now: nowSec,
        sail: o.sailSec,
        arrival: nowSec + o.sailSec,
        latest_arrival: latestArrivalMs / 1000,
        route_wave: scaleUp(route.wave, 100),
        route_wind: scaleUp(route.wind, 100),
        arrival_wave: scaleUp(arrival.wave, 100),
        arrival_wind: scaleUp(arrival.wind, 100),
        max_wave: scaleDown(ship.maxWaveHeightM.value, 100),
        max_wind: scaleDown(ship.maxWindKn.value, 100),
      },
      bunker,
      runSession
    );
    options.push({ ...o, saving: savingAgainst(keep, o, ship.fuel), safety });
  }
  if (options.some((o) => o.safety.verdict === 'no_verdict')) return stop('no_safety_verdict', { options });
  const safe = options.filter((o) => o.safety.verdict === 'safe');
  if (safe.length === 0) return stop('unsafe', { options });
  // Known savings are compared; with no consumption figures the slowest safe speed is offered.
  const worth = safe.filter((o) => o.saving.totalFuelKg === null || o.saving.totalFuelKg > 0);
  if (worth.length === 0) return stop('no_fuel_saving', { options });
  const recommended = worth.reduce((best, o) =>
    best.saving.totalFuelKg !== null && o.saving.totalFuelKg !== null
      ? o.saving.totalFuelKg > best.saving.totalFuelKg ? o : best
      : o.speedCkn < best.speedCkn ? o : best
  );

  const limits: AdviceLimit[] = ['speed_over_ground'];
  if (recommended.saving.totalFuelKg === null) limits.push('fuel_unknown');
  if (ship.fuel.priceCentsPerTonne === null) limits.push('price_unknown');
  if (recommended.saving.anchorFuelKg === null) limits.push('anchor_fuel_unknown');
  if (recommended.safety.notChecked.includes('bunker_reserve')) limits.push('bunker_not_checked');
  if (start.kind === 'queue') limits.push('start_is_an_estimate');
  if (contract.verdict !== 'no_charterer') limits.push('bills_of_lading_not_checked');

  const sources: WaitKillerAdvice['sources'] = { sea: { source: sea.source, atUtc: null } };
  for (const [name, s] of Object.entries({
    distance: distanceNm,
    speed: speedKn,
    min_safe_speed: ship.minSafeSpeedKn,
    max_speed: ship.maxSpeedKn,
    max_wave: ship.maxWaveHeightM,
    max_wind: ship.maxWindKn,
    consumption: ship.fuel.curve,
    anchor_consumption: ship.fuel.anchorTonnesPerDay,
    fuel_price: ship.fuel.priceCentsPerTonne,
    fuel_on_board: onBoard,
    fuel_reserve: reserve,
  })) {
    if (s) sources[name] = { source: s.source, atUtc: s.atUtc };
  }

  const advice: WaitKillerAdvice = {
    schema: 'caelus.wait-killer.advice.v1',
    madeAtUtc: new Date(nowMs).toISOString(),
    validUntilUtc: new Date(Date.parse(gate.queueNow!.atUtc) + QUEUE_MAX_AGE_MS).toISOString(),
    ship: { imo: ship.imo, name: ship.name },
    area: input.area!,
    gate,
    start: {
      kind: start.kind,
      source: start.kind === 'terminal' ? start.at.source : 'sea_twin_queue',
      expectedUtc: new Date(expectedStartMs).toISOString(),
      errorP90Sec,
      latestArrivalUtc: new Date(latestArrivalMs).toISOString(),
    },
    sources,
    keep,
    options,
    recommended,
    contract,
    needsConsent: contract.verdict === 'needs_consent',
    limits,
  };
  return { status: 'advice', advice, adviceSha256: adviceHash(advice) };
}

export function adviceHash(advice: WaitKillerAdvice): string {
  return computeJcsSha256(advice).sha256Hex;
}

/** Text a person can copy to the other side. CAELUS never sends it. */
export function draftMessage(advice: WaitKillerAdvice): { subject: string; body: string } {
  const kn = (ckn: number) => (ckn / 100).toFixed(1);
  const utc = (iso: string) => `${iso.slice(0, 16).replace('T', ' ')} UTC`;
  const ship = advice.ship.name ?? (advice.ship.imo ? `IMO ${advice.ship.imo}` : 'the vessel');
  const r = advice.recommended;
  const lines = [
    `We propose that ${ship} reduces speed from ${kn(advice.keep.speedCkn)} to ${kn(r.speedCkn)} knots over ground.`,
    `Estimated arrival at the reduced speed: ${utc(r.arrivalUtc)}. At the present speed: ${utc(advice.keep.arrivalUtc)}.`,
    advice.start.kind === 'terminal'
      ? `Start time given by ${advice.start.source}: ${utc(advice.start.expectedUtc)}.`
      : `Expected start, estimated from the measured queue: ${utc(advice.start.expectedUtc)}. This is an estimate, not a confirmed berth time.`,
    r.saving.totalFuelKg === null ? 'Fuel saving: not known.' : `Estimated fuel saving: ${(r.saving.totalFuelKg / 1000).toFixed(1)} t.`,
  ];
  if (advice.needsConsent) {
    lines.push('Please confirm in writing that you agree to the reduced speed and the later arrival, and how the time saved is to count.');
  }
  return { subject: `${ship}: proposal to reduce speed`, body: lines.join('\n') };
}
