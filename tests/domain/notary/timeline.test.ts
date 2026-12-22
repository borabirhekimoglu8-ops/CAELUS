// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { AisTrackPoint } from '../../../src/contracts/aisHistory';
import type { SofExtraction } from '../../../src/domain/documents/droppedDocumentExtractor';
import { localToUtc, offsetMinutesAt, resolvePortClock } from '../../../src/domain/notary/portClock';
import { eventsFromAisTrack, eventsFromConfirmedSof, eventsFromWeather } from '../../../src/domain/notary/timeline';

describe('port clock', () => {
  it('round-trips every hour of a year in zones with and without clock changes', () => {
    for (const zone of ['Europe/Istanbul', 'Europe/Amsterdam', 'America/Chicago', 'Asia/Kolkata', 'Australia/Lord_Howe', 'Pacific/Kiritimati']) {
      for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2027, 0, 1); t += 7 * 3_600_000) {
        const o = offsetMinutesAt(t, zone);
        const local = new Date(t + o * 60_000).toISOString().slice(0, 16);
        const r = localToUtc(local, zone);
        const iso = new Date(t).toISOString();
        if (r.ok) expect(r).toEqual({ ok: true, utc: iso, utc_offset_minutes: o });
        else expect(r.reason === 'REPEATED_HOUR' && r.candidates.includes(iso)).toBe(true);
      }
    }
  });

  it('reports a repeated or skipped hour instead of picking one', () => {
    expect(localToUtc('2026-10-25T02:30', 'Europe/Amsterdam')).toEqual({
      ok: false,
      reason: 'REPEATED_HOUR',
      candidates: ['2026-10-25T00:30:00.000Z', '2026-10-25T01:30:00.000Z'],
    });
    expect(localToUtc('2026-03-29T02:30', 'Europe/Amsterdam')).toMatchObject({ reason: 'SKIPPED_HOUR', candidates: [] });
    expect(localToUtc('2026-02-30T02:30', 'Europe/Amsterdam')).toMatchObject({ reason: 'INVALID_TIME' });
  });

  it('gives one offset for a port call, or says when the port changed its clocks', () => {
    expect(resolvePortClock('2026-10-20T00:00:00.000Z', '2026-10-30T00:00:00.000Z', 'Europe/Istanbul')).toEqual({ ok: true, utc_offset_minutes: 180 });
    expect(resolvePortClock('2026-10-20T00:00:00.000Z', '2026-10-30T00:00:00.000Z', 'Europe/Amsterdam')).toEqual({
      ok: false,
      reason: 'CLOCKS_CHANGE',
      before: 120,
      after: 60,
      changes_at_utc: '2026-10-25T01:00:00.000Z',
    });
  });
});

const fix = (time: string, sogKn: number | null, lat = 51.9): AisTrackPoint => ({
  bucketUtc: `2026-03-02T${time}:00.000Z`,
  observedUtc: `2026-03-02T${time}:12.000Z`,
  lat,
  lon: 4.1,
  sogKn,
  cogDeg: null,
  navStatus: null,
  source: 'openwaters',
});

describe('timeline from recorded positions', () => {
  const opts = { fromUtc: '2026-03-02T00:00:00.000Z', toUtc: '2026-03-02T12:00:00.000Z', timeZone: 'Europe/Amsterdam' };

  it('makes gaps events of their own, and says when the ship was in the same place before and after', () => {
    const events = eventsFromAisTrack([fix('09:00', 0.1), fix('00:10', 9, 51.7), fix('00:20', 8, 51.8), fix('00:30', 0.2)], opts);
    expect(events.map((e) => [e.code, e.at_utc.slice(11, 16), e.end_utc?.slice(11, 16) ?? null, e.confidence, e.detail.reading ?? null])).toEqual([
      ['ais_moving', '00:10', null, 'measured', null],
      ['ais_stopped', '00:30', null, 'measured', null],
      ['no_data', '00:30', '09:00', 'none', 'same_place_before_and_after'],
      ['no_data', '09:00', '12:00', 'none', 'unknown'],
    ]);
    expect(events[0]).toMatchObject({ time_zone: 'Europe/Amsterdam', utc_offset_minutes: 60, source: { kind: 'ais', provider: 'openwaters' } });
  });

  it('is one long gap when nothing was recorded, and reads no movement from an unknown speed', () => {
    expect(eventsFromAisTrack([], opts)).toMatchObject([{ code: 'no_data', at_utc: opts.fromUtc, end_utc: opts.toUtc }]);
    expect(eventsFromAisTrack([fix('06:00', null)], opts).every((e) => e.code === 'no_data')).toBe(true);
  });
});

describe('timeline from weather and documents', () => {
  it('reports periods over the given limit and steps without a value', () => {
    const at = (h: number) => `2026-03-02T${String(h).padStart(2, '0')}:00:00.000Z`;
    const steps = [1.1, 2.6, 2.9, 1.2, null].map((value, h) => ({ utc: at(h), value })).concat([{ utc: at(7), value: 3 }]);
    const events = eventsFromWeather(steps, { stepMinutes: 60, quantity: 'wave_height_m', limit: 2.5, provider: 'test', url: null, timeZone: 'UTC' });
    expect(events.map((e) => [e.code, e.at_utc, e.end_utc])).toEqual([
      ['weather_over_limit', at(1), at(3)],
      ['no_data', at(4), at(7)],
      ['weather_over_limit', at(7), at(8)],
    ]);
    expect(events[0].detail).toEqual({ quantity: 'wave_height_m', limit: 2.5, highest: 2.9 });
  });

  it('turns port time into UTC and asks about a time that happened twice', () => {
    const line = (code: 'NOR_TENDERED' | 'ALL_FAST' | 'OPS_COMPLETED', utc: string, localTime: boolean) => ({ code, utc, line: `synthetic ${code}`, localTime });
    const sof: SofExtraction = {
      kind: 'sof',
      imo: null,
      vesselName: null,
      unlocode: null,
      portName: null,
      events: [
        line('NOR_TENDERED', '2026-10-24T10:00:00.000Z', true),
        line('ALL_FAST', '2026-10-25T02:30:00.000Z', true),
        line('OPS_COMPLETED', '2026-10-26T10:00:00.000Z', false),
      ],
    };
    const r = eventsFromConfirmedSof(sof, { title: 'SOF', sha256: 'a'.repeat(64), timeZone: 'Europe/Amsterdam', confirmedBy: 'Test' });
    expect(r.events.map((e) => [e.code, e.at_utc, e.confidence])).toEqual([
      ['NOR_TENDERED', '2026-10-24T08:00:00.000Z', 'confirmed'],
      ['OPS_COMPLETED', '2026-10-26T10:00:00.000Z', 'confirmed'],
    ]);
    expect(r.questions).toMatchObject([{ code: 'ALL_FAST', reason: 'REPEATED_HOUR' }]);
  });
});
