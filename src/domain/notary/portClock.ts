/**
 * Port time ↔ UTC. A document says "14:30" in port time; this turns it into an instant only when there is
 * exactly one such instant. A time that happens twice or not at all (clocks changing) is reported, not guessed.
 */

const MIN = 60_000;

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Building a formatter is slow and the same zone is asked for hundreds of times per timeline. */
function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      calendar: 'gregory',
      numberingSystem: 'latn',
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

/** Minutes east of UTC in `timeZone` at `utcMs`. Throws RangeError for an unknown zone. */
export function offsetMinutesAt(utcMs: number, timeZone: string): number {
  const parts = formatterFor(timeZone).formatToParts(utcMs);
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const wall = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second'));
  return Math.round((wall - Math.floor(utcMs / 1000) * 1000) / MIN);
}

export type LocalTimeResult =
  | { ok: true; utc: string; utc_offset_minutes: number }
  /** `candidates` holds both instants when the hour repeats; empty when the hour is skipped. */
  | { ok: false; reason: 'REPEATED_HOUR' | 'SKIPPED_HOUR' | 'INVALID_TIME'; candidates: string[] };

/** `local` is port wall time, "YYYY-MM-DDTHH:mm". */
export function localToUtc(local: string, timeZone: string): LocalTimeResult {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(local);
  const wall = m ? Date.parse(`${local}:00.000Z`) : Number.NaN;
  if (!Number.isFinite(wall) || new Date(wall).toISOString().slice(0, 16) !== local) {
    return { ok: false, reason: 'INVALID_TIME', candidates: [] };
  }
  const offsets = new Set([offsetMinutesAt(wall - 1440 * MIN, timeZone), offsetMinutesAt(wall + 1440 * MIN, timeZone)]);
  const hits = [...offsets]
    .map((o) => ({ ms: wall - o * MIN, o }))
    .filter(({ ms, o }) => offsetMinutesAt(ms, timeZone) === o)
    .sort((a, b) => a.ms - b.ms);
  if (hits.length === 1) return { ok: true, utc: new Date(hits[0].ms).toISOString(), utc_offset_minutes: hits[0].o };
  return {
    ok: false,
    reason: hits.length ? 'REPEATED_HOUR' : 'SKIPPED_HOUR',
    candidates: hits.map((h) => new Date(h.ms).toISOString()),
  };
}

export type PortClock =
  | { ok: true; utc_offset_minutes: number }
  /** The port changed its clocks in this period: the user chooses which of the two the calculation keeps. */
  | { ok: false; reason: 'CLOCKS_CHANGE'; before: number; after: number; changes_at_utc: string };

/** The single offset a laytime calculation over [fromUtc, toUtc] runs on. */
export function resolvePortClock(fromUtc: string, toUtc: string, timeZone: string): PortClock {
  const from = Date.parse(fromUtc);
  const to = Date.parse(toUtc);
  if (!(to >= from)) throw new RangeError('CLOCK_PERIOD_INVALID');
  const before = offsetMinutesAt(from, timeZone);
  // Day steps: no zone changes its clocks there and back within one day.
  for (let a = from; a < to; a += 1440 * MIN) {
    let hi = Math.min(a + 1440 * MIN, to);
    if (offsetMinutesAt(hi, timeZone) === before) continue;
    let lo = a;
    while (hi - lo > MIN) {
      const mid = lo + Math.floor((hi - lo) / 2 / MIN) * MIN;
      if (offsetMinutesAt(mid, timeZone) === before) lo = mid;
      else hi = mid;
    }
    return { ok: false, reason: 'CLOCKS_CHANGE', before, after: offsetMinutesAt(hi, timeZone), changes_at_utc: new Date(hi).toISOString() };
  }
  return { ok: true, utc_offset_minutes: before };
}
