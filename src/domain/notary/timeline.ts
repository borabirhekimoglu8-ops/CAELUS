/**
 * Port-call timeline (prompt 31, 6.1): events from recorded AIS positions, weather steps and documents the
 * user confirmed, each with its source, time, time zone and confidence. A stretch without a record is an
 * event of its own (`no_data`), never a guess about what happened in it.
 */
import type { AisTrackPoint } from '../../contracts/aisHistory';
import type { SofExtraction } from '../documents/droppedDocumentExtractor';
import { NotaryEventSchema, type NotaryEvent, type NotarySource } from './schema';
import { localToUtc, offsetMinutesAt, type LocalTimeResult } from './portClock';

const MIN = 60_000;
/** Same limit the AIS recorder uses to call a ship arrived (functions/api/v1/_ais_history.ts). */
export const STOPPED_MAX_KN = 0.5;
/** The recorder keeps one position per 10 minutes while a ship moves; three missed in a row is a gap. */
export const DEFAULT_GAP_MINUTES = 40;
/** The recorder leaves out positions that moved less than this, so a gap this short is no sign of lost signal. */
export const SAME_PLACE_NM = 0.05;

const toMinuteUtc = (ms: number) => new Date(Math.floor(ms / MIN) * MIN).toISOString();

function distanceNm(a: AisTrackPoint, b: AisTrackPoint): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function makeEvent(
  code: string,
  atMs: number,
  endMs: number | null,
  timeZone: string,
  source: NotarySource,
  confidence: NotaryEvent['confidence'],
  detail: NotaryEvent['detail']
): NotaryEvent {
  const at_utc = toMinuteUtc(atMs);
  const key = `${code}-${at_utc}-${source.kind}-${detail.quantity ?? ''}`.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  return NotaryEventSchema.parse({
    id: key,
    code,
    at_utc,
    end_utc: endMs === null ? null : toMinuteUtc(endMs),
    time_zone: timeZone,
    utc_offset_minutes: offsetMinutesAt(Date.parse(at_utc), timeZone),
    source,
    confidence,
    detail,
  });
}

/** Events the recorded positions support between `fromUtc` and `toUtc`: stops, departures and gaps. */
export function eventsFromAisTrack(
  points: readonly AisTrackPoint[],
  opts: { fromUtc: string; toUtc: string; timeZone: string; gapMinutes?: number }
): NotaryEvent[] {
  const from = Date.parse(opts.fromUtc);
  const to = Date.parse(opts.toUtc);
  if (!(to > from)) throw new RangeError('TIMELINE_PERIOD_INVALID');
  const gapMs = (opts.gapMinutes ?? DEFAULT_GAP_MINUTES) * MIN;
  const fixes = points
    .map((p) => ({ p, ms: Date.parse(p.observedUtc) }))
    .filter((f) => f.ms >= from && f.ms <= to)
    .sort((a, b) => a.ms - b.ms);
  const out: NotaryEvent[] = [];
  const gap = (a: number, b: number, provider: string, movedNm: number | null) => {
    if (b - a <= gapMs) return;
    // Rounded to 0.01 NM so that the sealed text does not depend on the last bits of the sine function.
    const moved = movedNm === null ? null : Math.round(movedNm * 100) / 100;
    out.push(
      makeEvent('no_data', a, b, opts.timeZone, { kind: 'ais', provider }, 'none', {
        moved_nm: moved,
        reading: movedNm !== null && movedNm <= SAME_PLACE_NM ? 'same_place_before_and_after' : 'unknown',
      })
    );
  };
  if (!fixes.length) {
    gap(from, to, 'none', null);
    return out;
  }
  gap(from, fixes[0].ms, fixes[0].p.source, null);
  let stopped: boolean | null = null;
  fixes.forEach(({ p, ms }, i) => {
    const prev = fixes[i - 1];
    if (prev) gap(prev.ms, ms, p.source, distanceNm(prev.p, p));
    if (p.sogKn === null) return;
    const now = p.sogKn < STOPPED_MAX_KN;
    if (stopped !== now) {
      out.push(
        makeEvent(now ? 'ais_stopped' : 'ais_moving', ms, null, opts.timeZone, { kind: 'ais', provider: p.source }, 'measured', {
          lat: p.lat,
          lon: p.lon,
          sog_kn: p.sogKn,
        })
      );
    }
    stopped = now;
  });
  const last = fixes[fixes.length - 1];
  gap(last.ms, to, last.p.source, null);
  return sortEvents(out);
}

export interface WeatherStep {
  /** Start of the step. */
  utc: string;
  /** null when the source had no value. */
  value: number | null;
}

/**
 * Periods in which a weather value was over the limit the user took from the charter party or the terminal,
 * and periods without a value. There is no built-in limit.
 */
export function eventsFromWeather(
  steps: readonly WeatherStep[],
  opts: { stepMinutes: number; quantity: 'wave_height_m' | 'wind_kn' | 'rain_mm_h'; limit: number; provider: string; url: string | null; timeZone: string }
): NotaryEvent[] {
  if (!(opts.stepMinutes > 0) || !Number.isFinite(opts.limit)) throw new RangeError('WEATHER_LIMIT_INVALID');
  const stepMs = opts.stepMinutes * MIN;
  const sorted = steps.map((s) => ({ ms: Date.parse(s.utc), value: s.value })).sort((a, b) => a.ms - b.ms);
  const source: NotarySource = { kind: 'weather', provider: opts.provider, url: opts.url };
  const runs: Array<{ kind: 'over' | 'none' | 'under'; from: number; to: number; max: number | null }> = [];
  for (const s of sorted) {
    const kind = s.value === null ? 'none' : s.value > opts.limit ? 'over' : 'under';
    const last = runs[runs.length - 1];
    if (last && s.ms > last.to) {
      // A missing step and a step without a value are the same thing: nothing is known.
      if (last.kind === 'none') last.to = s.ms;
      else runs.push({ kind: 'none', from: last.to, to: s.ms, max: null });
    }
    const prev = runs[runs.length - 1];
    if (prev && prev.kind === kind && prev.to >= s.ms) {
      prev.to = s.ms + stepMs;
      if (s.value !== null) prev.max = Math.max(prev.max ?? s.value, s.value);
    } else runs.push({ kind, from: s.ms, to: s.ms + stepMs, max: s.value });
  }
  return runs.flatMap((r) => {
    const detail = { quantity: opts.quantity, limit: opts.limit };
    if (r.kind === 'over') {
      return [makeEvent('weather_over_limit', r.from, r.to, opts.timeZone, source, 'measured', { ...detail, highest: r.max })];
    }
    return r.kind === 'none' ? [makeEvent('no_data', r.from, r.to, opts.timeZone, source, 'none', detail)] : [];
  });
}

export interface DocumentEvents {
  events: NotaryEvent[];
  /** Lines whose port time matches two instants or none; the user has to say which is meant. */
  questions: Array<{ code: string; line: string; reason: Extract<LocalTimeResult, { ok: false }>['reason']; candidates: string[] }>;
}

/**
 * Events of a Statement of Facts. Call it only with an extraction the user has confirmed in the review card;
 * `confirmedBy` records who did.
 */
export function eventsFromConfirmedSof(
  sof: SofExtraction,
  opts: { title: string; sha256: string; timeZone: string; confirmedBy: string }
): DocumentEvents {
  const out: DocumentEvents = { events: [], questions: [] };
  sof.events.forEach((e, i) => {
    let ms = Date.parse(e.utc);
    if (e.localTime) {
      // The extractor writes the clock reading as if it were UTC and sets localTime.
      const r = localToUtc(e.utc.slice(0, 16), opts.timeZone);
      if (!r.ok) {
        out.questions.push({ code: e.code, line: e.line, reason: r.reason, candidates: r.candidates });
        return;
      }
      ms = Date.parse(r.utc);
    }
    const event = makeEvent(
      e.code,
      ms,
      null,
      opts.timeZone,
      { kind: 'document', title: opts.title, sha256: opts.sha256, line: e.line || null },
      'confirmed',
      { confirmed_by: opts.confirmedBy }
    );
    out.events.push({ ...event, id: `sof-${opts.sha256.slice(0, 12)}-${i}` });
  });
  out.events = sortEvents(out.events);
  return out;
}

const byCodeUnits = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Time order, then id: the same events always give the same list, whatever order they arrived in. */
export function sortEvents(events: readonly NotaryEvent[]): NotaryEvent[] {
  return [...events].sort((a, b) => byCodeUnits(a.at_utc, b.at_utc) || byCodeUnits(a.id, b.id));
}
