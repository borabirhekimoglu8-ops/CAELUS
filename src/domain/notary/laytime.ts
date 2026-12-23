/**
 * Two-sided laytime (prompt 31, 6.2). Owner and charterer each read the same charter party; the existing
 * engine (compliance/laytime-demurrage.ts) runs once per side, and the two clocks are compared minute by minute.
 *
 * The engine has defaults for terms it is not given (excepted days, despatch at half demurrage, once on
 * demurrage always on demurrage). None of them is used here: a missing term comes back as a question.
 */
import { calculateLaytime, computeLaytimeCommencement, fromMinutes, type LaytimeInput } from '../compliance/laytime-demurrage';
import type {
  LaytimeCalculation,
  LaytimeCase,
  LaytimeComparison,
  LaytimeSegment,
  NotaryParty,
  NotaryPosition,
  SideCalculation,
} from './schema';

/** Longest period one calculation covers; the engine walks it minute by minute. */
export const MAX_LAYTIME_MINUTES = 200 * 1440;

type TermName = Exclude<keyof NotaryPosition, 'interruptions'>;

export interface LaytimeQuestion {
  party: NotaryParty;
  /** The term, or `interruption` with its id. */
  about: TermName | 'interruption';
  interruption_id: string | null;
  clause_id: string | null;
  reason: 'UNREAD' | 'AMBIGUOUS' | 'CLAUSE_NOT_NAMED' | 'COMPLETED_BEFORE_NOR' | 'PERIOD_TOO_LONG' | 'ALLOWANCE_BELOW_ONE_MINUTE';
}

export interface TwoSidedResult {
  /** A side is null while its position is missing or has open questions. */
  calculation: LaytimeCalculation;
  questions: LaytimeQuestion[];
}

const minutesOf = (utc: string) => Date.parse(utc) / 60_000;
const utcOf = (min: number) => new Date(min * 60_000).toISOString();

type Values = { [K in TermName]: Extract<NotaryPosition[K], { state: 'read' }>['value'] };

function readPosition(c: LaytimeCase, party: NotaryParty, p: NotaryPosition): { values: Values | null; questions: LaytimeQuestion[] } {
  const questions: LaytimeQuestion[] = [];
  const ask = (about: LaytimeQuestion['about'], reason: LaytimeQuestion['reason'], clause_id: string | null = null, interruption_id: string | null = null) =>
    questions.push({ party, about, interruption_id, clause_id, reason });

  const basis = p.basis.state === 'read' ? p.basis.value : null;
  const needsHolidays = !basis || basis.kind !== 'SHINC' || p.commencement.state !== 'read' || p.commencement.value.kind === 'gencon94';
  const needsWorked = !basis || (basis.kind !== 'SHINC' && basis.unless_used);
  const values: Record<string, unknown> = { holidays: [], worked_in_excepted: [] };
  for (const name of Object.keys(p) as Array<keyof NotaryPosition>) {
    if (name === 'interruptions') continue;
    if (name === 'holidays' && !needsHolidays) continue;
    if (name === 'worked_in_excepted' && !needsWorked) continue;
    const t = p[name];
    if (t.state === 'read') values[name] = t.value;
    else if (t.state === 'ambiguous') ask(name, 'AMBIGUOUS', t.clause_id);
    else ask(name, 'UNREAD');
  }
  for (const i of c.interruptions) {
    const r = p.interruptions.find((x) => x.interruption_id === i.id);
    if (!r) ask('interruption', 'UNREAD', null, i.id);
    else if ((r.stops_laytime || r.stops_demurrage) && r.clause_id === null) ask('interruption', 'CLAUSE_NOT_NAMED', null, i.id);
  }
  if (questions.length) return { values: null, questions };

  const v = values as Values;
  const span = minutesOf(v.completed_utc) - minutesOf(v.nor_tendered_utc);
  if (span < 0) ask('completed_utc', 'COMPLETED_BEFORE_NOR');
  if (span > MAX_LAYTIME_MINUTES) ask('completed_utc', 'PERIOD_TOO_LONG');
  if (v.allowance.kind === 'rate') {
    const allowed = Math.round((v.cargo_kg / v.allowance.kg_per_day) * 1440);
    if (allowed < 1) ask('allowance', 'ALLOWANCE_BELOW_ONE_MINUTE');
    if (allowed > MAX_LAYTIME_MINUTES) ask('allowance', 'PERIOD_TOO_LONG');
  }
  return { values: questions.length ? null : v, questions };
}

function calculateSide(c: LaytimeCase, p: NotaryPosition, v: Values): SideCalculation {
  const local = (utc: string) => fromMinutes(minutesOf(utc) + c.utc_offset_minutes);
  const back = (ldt: string) => utcOf(minutesOf(`${ldt}:00.000Z`) - c.utc_offset_minutes);
  const readings = c.interruptions.map((i) => ({ i, r: p.interruptions.find((x) => x.interruption_id === i.id)! }));
  const stopping = readings.filter(({ r }) => r.stops_laytime);
  // A reading that stops demurrage only is applied by the engine as an exception of that phase; see below.
  const demurrageOnly = readings.filter(({ r }) => !r.stops_laytime && r.stops_demurrage);

  const base: LaytimeInput = {
    vesselName: '',
    portName: '',
    operation: c.operation,
    cargoQuantityMt: v.cargo_kg / 1000,
    allowance:
      v.allowance.kind === 'rate'
        ? { kind: 'rate', tonsPerDay: v.allowance.kg_per_day / 1000 }
        : { kind: 'fixed', hours: v.allowance.minutes / 60 },
    norTendered: local(v.nor_tendered_utc),
    commencement: v.commencement.kind === 'turn_time' ? { kind: 'turn_time', hours: v.commencement.minutes / 60 } : v.commencement,
    completed: local(v.completed_utc),
    terms: v.basis.kind === 'SHINC' ? 'SHINC' : `${v.basis.kind}_${v.basis.unless_used ? 'UU' : 'EIU'}`,
    exceptedWindows:
      v.basis.kind === 'SHINC'
        ? []
        : v.basis.windows.map((w) => ({ fromDow: w.from_dow, fromTime: w.from_time, toDow: w.to_dow, toTime: w.to_time })),
    holidays: v.holidays,
    workedDuringExcepted: v.worked_in_excepted.map((w) => ({ from: local(w.from_utc), to: local(w.to_utc) })),
    exceptions: stopping.map(({ i, r }) => ({
      kind: i.kind === 'weather' ? 'other' : i.kind,
      reason: i.id,
      from: local(i.from_utc),
      to: local(i.to_utc),
      appliesOnDemurrage: r.stops_demurrage,
    })),
    demurrageRatePerDay: v.demurrage_cents_per_day / 100,
    despatchRatePerDay: v.despatch_cents_per_day / 100,
    currency: c.currency,
    demurrageBasis: v.demurrage_basis,
    despatchBasis: v.despatch_basis,
    onceOnDemurrageAlwaysOnDemurrage: v.always_on_demurrage,
  };
  let result = calculateLaytime(base);
  if (demurrageOnly.length && result.laytimeExpired) {
    // Laytime ran out at the same minute either way, so these can be added from that minute on.
    const expiry = result.laytimeExpired;
    result = calculateLaytime({
      ...base,
      exceptions: [
        ...(base.exceptions ?? []),
        ...demurrageOnly
          .filter(({ i }) => local(i.to_utc) > expiry)
          .map(({ i }) => ({
            kind: 'other' as const,
            reason: i.id,
            from: local(i.from_utc) > expiry ? local(i.from_utc) : expiry,
            to: local(i.to_utc),
            appliesOnDemurrage: true,
          })),
      ],
    });
  }

  const basisClause = p.basis.state === 'read' ? p.basis.clause_id : null;
  const holidayClause = p.holidays.state === 'read' ? (p.holidays.clause_id ?? basisClause) : basisClause;
  const segments: LaytimeSegment[] = result.statementOfFacts.flatMap((line) => {
    const onDemurrage = line.status === 'demurrage' || line.status === 'demurrage_excepted';
    const state: LaytimeSegment['state'] =
      line.status === 'notice_time'
        ? 'notice'
        : line.status === 'counting'
          ? 'laytime'
          : line.status === 'demurrage'
            ? 'demurrage'
            : onDemurrage
              ? 'demurrage_stopped'
              : 'laytime_stopped';
    const whole = { from_utc: back(line.from), to_utc: back(line.to), minutes: line.minutes, state };
    if (state !== 'laytime_stopped' && state !== 'demurrage_stopped') return [{ ...whole, cause: null }];
    // The cause is worked out from the inputs, not from the engine's sentence, which changes with the language.
    const applies = readings.filter(({ r }) =>
      onDemurrage ? r.stops_demurrage || (r.stops_laytime && !v.always_on_demurrage) : r.stops_laytime
    );
    return splitByCause(whole, (min) => {
      const hit = applies.find(({ i }) => min >= minutesOf(i.from_utc) && min < minutesOf(i.to_utc));
      if (hit) return { kind: 'interruption', interruption_id: hit.i.id, clause_id: hit.r.clause_id };
      const day = fromMinutes(min + c.utc_offset_minutes).slice(0, 10);
      return v.holidays.includes(day)
        ? { kind: 'holiday', interruption_id: null, clause_id: holidayClause }
        : { kind: 'excepted_period', interruption_id: null, clause_id: basisClause };
    });
  });

  const cents = (amount: number) => Math.round(amount * 100);
  const demurrage_cents = cents(result.demurrageAmount);
  const despatch_cents = cents(result.despatchAmount);
  return {
    commenced_utc: utcOf(computeLaytimeCommencement(base) - c.utc_offset_minutes),
    allowed_minutes: result.laytimeAllowedMinutes,
    used_minutes: result.laytimeUsedMinutes,
    expired_utc: result.laytimeExpired ? back(result.laytimeExpired) : null,
    demurrage_minutes: result.demurrageMinutes,
    saved_minutes: result.timeSavedMinutes,
    demurrage_cents,
    despatch_cents,
    net_to_owner_cents: demurrage_cents - despatch_cents,
    segments,
  };
}

/** Cuts a stopped stretch wherever its cause changes. */
function splitByCause(
  whole: Omit<LaytimeSegment, 'cause'>,
  causeAt: (min: number) => NonNullable<LaytimeSegment['cause']>
): LaytimeSegment[] {
  const out: LaytimeSegment[] = [];
  const end = minutesOf(whole.to_utc);
  let lastKey = '';
  for (let t = minutesOf(whole.from_utc); t < end; t++) {
    const cause = causeAt(t);
    const key = `${cause.kind}|${cause.interruption_id}`;
    const last = out[out.length - 1];
    if (last && key === lastKey) {
      last.minutes++;
      last.to_utc = utcOf(t + 1);
    } else out.push({ from_utc: utcOf(t), to_utc: utcOf(t + 1), minutes: 1, state: whole.state, cause });
    lastKey = key;
  }
  return out;
}

type Clock = LaytimeComparison['differences'][number]['owner'];

function clockOf(segment: LaytimeSegment | undefined): Clock {
  if (segment?.state === 'laytime' || segment?.state === 'demurrage') return { clock: segment.state, cause: null };
  return { clock: 'off', cause: segment?.cause ?? null };
}

function compare(c: LaytimeCase, owner: SideCalculation, charterer: SideCalculation): LaytimeComparison {
  const cuts = [...new Set([...owner.segments, ...charterer.segments].flatMap((s) => [s.from_utc, s.to_utc]))].sort();
  const at = (side: SideCalculation, utc: string) => side.segments.find((s) => s.from_utc <= utc && utc < s.to_utc);
  const differences: LaytimeComparison['differences'] = [];
  for (let k = 0; k + 1 < cuts.length; k++) {
    const [from_utc, to_utc] = [cuts[k], cuts[k + 1]];
    const o = clockOf(at(owner, from_utc));
    const h = clockOf(at(charterer, from_utc));
    if (o.clock === h.clock) continue;
    const last = differences[differences.length - 1];
    if (last && last.to_utc === from_utc && JSON.stringify([last.owner, last.charterer]) === JSON.stringify([o, h])) {
      last.to_utc = to_utc;
      last.minutes = minutesOf(to_utc) - minutesOf(last.from_utc);
    } else differences.push({ from_utc, to_utc, minutes: minutesOf(to_utc) - minutesOf(from_utc), owner: o, charterer: h });
  }
  const value = (p: NotaryPosition, name: TermName) => {
    const t = p[name];
    return t.state === 'read' ? JSON.stringify(t.value) : t.state;
  };
  const terms = c.owner && c.charterer
    ? (Object.keys(c.owner) as Array<keyof NotaryPosition>)
        .filter((n): n is TermName => n !== 'interruptions' && value(c.owner!, n as TermName) !== value(c.charterer!, n as TermName))
        .sort()
    : [];
  return {
    parts_at_utc: differences[0]?.from_utc ?? null,
    differences,
    terms,
    difference_cents: owner.net_to_owner_cents - charterer.net_to_owner_cents,
  };
}

/** Same case, same answer: reads no clock, no locale and no time-zone table. */
export function calculateTwoSidedLaytime(c: LaytimeCase): TwoSidedResult {
  const questions: LaytimeQuestion[] = [];
  const side = (party: NotaryParty): SideCalculation | null => {
    const p = c[party];
    if (!p) return null;
    const read = readPosition(c, party, p);
    questions.push(...read.questions);
    return read.values ? calculateSide(c, p, read.values) : null;
  };
  const owner = side('owner');
  const charterer = side('charterer');
  return {
    calculation: { owner, charterer, comparison: owner && charterer ? compare(c, owner, charterer) : null },
    questions,
  };
}
