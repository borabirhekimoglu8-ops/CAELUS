// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { calculateTwoSidedLaytime } from '../../../src/domain/notary/laytime';
import { LaytimeCalculationSchema, LaytimeCaseSchema, type LaytimeCase, type NotaryPosition } from '../../../src/domain/notary/schema';
import { setActiveLocale } from '../../../src/i18n/activeLocale';
import { position, read, twoSidedCase } from './fixtures';

const min = (utc: string) => Date.parse(utc) / 60_000;
const utc = (m: number) => new Date(m * 60_000).toISOString();

describe('two-sided laytime', () => {
  it('shows the minute the clocks part, the clause behind it and what it costs', () => {
    const { calculation, questions } = calculateTwoSidedLaytime(twoSidedCase());
    expect(questions).toEqual([]);
    // NOR 2 Mar 05:00 + 12 h = 17:00; 3 days allowed; completed 10 Mar 05:00 = 7.5 days later.
    expect(calculation.owner).toMatchObject({
      commenced_utc: '2026-03-02T17:00:00.000Z',
      allowed_minutes: 4320,
      expired_utc: '2026-03-05T17:00:00.000Z',
      demurrage_minutes: 6480,
      net_to_owner_cents: 6_480_000,
    });
    // Ten hours of rain do not count for the charterer.
    expect(calculation.charterer).toMatchObject({
      expired_utc: '2026-03-06T03:00:00.000Z',
      demurrage_minutes: 5880,
      net_to_owner_cents: 5_880_000,
    });
    expect(calculation.comparison).toMatchObject({ parts_at_utc: '2026-03-03T06:00:00.000Z', difference_cents: 600_000, terms: [] });
    expect(calculation.comparison!.differences).toEqual([
      {
        from_utc: '2026-03-03T06:00:00.000Z',
        to_utc: '2026-03-03T16:00:00.000Z',
        minutes: 600,
        owner: { clock: 'laytime', cause: null },
        charterer: { clock: 'off', cause: { kind: 'interruption', interruption_id: 'rain', clause_id: 'c8' } },
      },
      {
        from_utc: '2026-03-05T17:00:00.000Z',
        to_utc: '2026-03-06T03:00:00.000Z',
        minutes: 600,
        owner: { clock: 'demurrage', cause: null },
        charterer: { clock: 'laytime', cause: null },
      },
    ]);
    expect(LaytimeCalculationSchema.parse(calculation)).toEqual(calculation);
  });

  it('sees no parting when the sides agree, and names a rate they read differently', () => {
    const same = calculateTwoSidedLaytime(twoSidedCase({ charterer: position() })).calculation.comparison!;
    expect(same).toEqual({ parts_at_utc: null, differences: [], terms: [], difference_cents: 0 });
    const rate = calculateTwoSidedLaytime(twoSidedCase({ charterer: position({ demurrage_cents_per_day: read(1_000_000, 'c7') }) }));
    expect(rate.calculation.comparison).toMatchObject({ parts_at_utc: null, terms: ['demurrage_cents_per_day'], difference_cents: 1_980_000 });
  });

  it('asks for every unread or ambiguous term instead of using an engine default', () => {
    const names = Object.keys(position()).filter((n) => n !== 'interruptions') as Array<keyof NotaryPosition>;
    for (const name of names) {
      const basis = read({ kind: 'SHEX' as const, unless_used: true, windows: [{ from_dow: 6, from_time: '12:00', to_dow: 1, to_time: '08:00' }] }, 'c6');
      const owner = { ...position({ basis }), [name]: { state: 'unread' } } as NotaryPosition;
      const r = calculateTwoSidedLaytime(twoSidedCase({ owner }));
      expect(r.calculation.owner).toBeNull();
      expect(r.calculation.comparison).toBeNull();
      expect(r.questions).toEqual([{ party: 'owner', about: name, interruption_id: null, clause_id: null, reason: 'UNREAD' }]);
    }
    const unclear = calculateTwoSidedLaytime(twoSidedCase({ owner: position({ despatch_basis: { state: 'ambiguous', clause_id: 'c7' } }) }));
    expect(unclear.questions).toEqual([{ party: 'owner', about: 'despatch_basis', interruption_id: null, clause_id: 'c7', reason: 'AMBIGUOUS' }]);
  });

  it('asks about an interruption nobody read, or one that stops the clock without a clause', () => {
    expect(calculateTwoSidedLaytime(twoSidedCase({ owner: position({ interruptions: [] }) })).questions).toMatchObject([
      { about: 'interruption', interruption_id: 'rain', reason: 'UNREAD' },
    ]);
    const noClause = [{ interruption_id: 'rain', stops_laytime: true, stops_demurrage: false, clause_id: null }];
    expect(calculateTwoSidedLaytime(twoSidedCase({ owner: position({ interruptions: noClause }) })).questions).toMatchObject([
      { reason: 'CLAUSE_NOT_NAMED' },
    ]);
  });

  it('applies a reading that stops demurrage only, and does not touch laytime', () => {
    const c = twoSidedCase({
      interruptions: [{ id: 'rain', kind: 'strike', from_utc: '2026-03-05T12:00:00.000Z', to_utc: '2026-03-05T22:00:00.000Z', event_ids: [] }],
      charterer: position({ interruptions: [{ interruption_id: 'rain', stops_laytime: false, stops_demurrage: true, clause_id: 'c8' }] }),
    });
    const { owner, charterer } = calculateTwoSidedLaytime(c).calculation;
    expect(charterer!.expired_utc).toBe(owner!.expired_utc);
    expect(owner!.demurrage_minutes - charterer!.demurrage_minutes).toBe(300);
    expect(charterer!.segments.find((s) => s.state === 'demurrage_stopped')).toMatchObject({
      from_utc: '2026-03-05T17:00:00.000Z',
      to_utc: '2026-03-05T22:00:00.000Z',
      cause: { interruption_id: 'rain', clause_id: 'c8' },
    });
  });

  it('refuses a completion before the notice, and works with one side only', () => {
    const early = position({ completed_utc: read('2026-03-01T05:00:00.000Z') });
    expect(calculateTwoSidedLaytime(twoSidedCase({ owner: early })).questions).toMatchObject([{ reason: 'COMPLETED_BEFORE_NOR' }]);
    const one = calculateTwoSidedLaytime(twoSidedCase({ charterer: null }));
    expect(one.questions).toEqual([]);
    expect(one.calculation.owner).not.toBeNull();
    expect(one.calculation.comparison).toBeNull();
  });
});

// ─────────────── Properties over generated cases (fixed seed, so a failure repeats) ───────────────

function rng(seed: number) {
  let s = seed >>> 0;
  return (n: number) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return Math.floor((s / 2 ** 32) * n);
  };
}

function randomCase(r: (n: number) => number): LaytimeCase {
  const nor = min('2026-01-01T00:00:00.000Z') + r(300 * 1440);
  const length = 1440 + r(6 * 1440);
  const interruptions = Array.from({ length: r(5) }, (_, i) => {
    const from = nor + r(length);
    return { id: `i${i}`, kind: 'other' as const, from_utc: utc(from), to_utc: utc(from + 1 + r(2 * 1440)), event_ids: [] };
  });
  const side = (): NotaryPosition =>
    position({
      nor_tendered_utc: read(utc(nor)),
      completed_utc: read(utc(nor + length)),
      allowance: read({ kind: 'fixed', minutes: 1 + r(4 * 1440) }),
      commencement: read([{ kind: 'gencon94' as const }, { kind: 'immediate' as const }, { kind: 'turn_time' as const, minutes: r(1440) }][r(3)]),
      basis: read(
        r(3) === 0
          ? { kind: 'SHINC' }
          : { kind: r(2) ? 'SHEX' : 'FHEX', unless_used: r(2) === 1, windows: [{ from_dow: r(7), from_time: '17:00', to_dow: r(7), to_time: '08:00' }] }
      ),
      holidays: read(r(2) ? [utc(nor + r(length)).slice(0, 10)] : []),
      always_on_demurrage: read(r(2) === 1),
      despatch_basis: read(r(2) ? 'WTS' : 'ATS'),
      interruptions: interruptions.map((i) => ({ interruption_id: i.id, stops_laytime: r(2) === 1, stops_demurrage: r(2) === 1, clause_id: 'c8' })),
    });
  return LaytimeCaseSchema.parse(
    twoSidedCase({ utc_offset_minutes: [-600, -210, 0, 180, 345, 840][r(6)], interruptions, owner: side(), charterer: side() })
  );
}

describe('two-sided laytime: properties', () => {
  const cases = Array.from({ length: 60 }, (_, i) => randomCase(rng(i + 1)));

  it('accounts for every minute once, and each stop has a cause that covers it', () => {
    for (const c of cases) {
      const { calculation } = calculateTwoSidedLaytime(c);
      for (const party of ['owner', 'charterer'] as const) {
        const s = calculation[party]!;
        const p = c[party]!;
        const total = (states: string[]) => s.segments.filter((x) => states.includes(x.state)).reduce((n, x) => n + x.minutes, 0);
        for (let i = 0; i < s.segments.length; i++) {
          const g = s.segments[i];
          expect(min(g.to_utc) - min(g.from_utc)).toBe(g.minutes);
          if (i) expect(g.from_utc).toBe(s.segments[i - 1].to_utc);
          expect(g.cause !== null).toBe(g.state.endsWith('_stopped'));
          if (g.cause?.kind === 'interruption') {
            const cover = c.interruptions.find((x) => x.id === g.cause!.interruption_id)!;
            expect(cover.from_utc <= g.from_utc && g.to_utc <= cover.to_utc).toBe(true);
          }
          if (g.cause && g.cause.kind !== 'interruption') expect(p.basis).not.toMatchObject({ value: { kind: 'SHINC' } });
        }
        if (p.nor_tendered_utc.state === 'read' && p.completed_utc.state === 'read') {
          expect(s.segments[0].from_utc).toBe(p.nor_tendered_utc.value);
          expect(s.segments[s.segments.length - 1].to_utc).toBe(p.completed_utc.value);
        }
        expect(total(['laytime'])).toBe(s.used_minutes);
        expect(total(['demurrage'])).toBe(s.demurrage_minutes);
        expect(s.used_minutes).toBeLessThanOrEqual(s.allowed_minutes);
      }
    }
  });

  it('does not depend on the language, the order of the interruptions or which side is which', () => {
    for (const c of cases.slice(0, 20)) {
      const first = calculateTwoSidedLaytime(c).calculation;
      setActiveLocale('en');
      const english = calculateTwoSidedLaytime(c).calculation;
      setActiveLocale('tr');
      expect(english).toEqual(first);
      const reversed = calculateTwoSidedLaytime({ ...c, interruptions: c.interruptions.map((_, k, all) => all[all.length - 1 - k]) }).calculation;
      expect([reversed.owner!.net_to_owner_cents, reversed.charterer!.net_to_owner_cents]).toEqual([
        first.owner!.net_to_owner_cents,
        first.charterer!.net_to_owner_cents,
      ]);
      const swapped = calculateTwoSidedLaytime({ ...c, owner: c.charterer, charterer: c.owner }).calculation.comparison!;
      expect(swapped.difference_cents).toBe(0 - first.comparison!.difference_cents);
      expect(swapped.parts_at_utc).toBe(first.comparison!.parts_at_utc);
    }
  });

  it('gives the same answer for the same port time under another offset', () => {
    for (const c of cases.slice(0, 20)) {
      const shift = (v: unknown): unknown =>
        typeof v === 'string' && v.endsWith(':00.000Z')
          ? utc(min(v) - 60)
          : Array.isArray(v)
            ? v.map(shift)
            : v && typeof v === 'object'
              ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shift(x)]))
              : v;
      const moved = { ...(shift(c) as LaytimeCase), utc_offset_minutes: c.utc_offset_minutes === 840 ? 840 : c.utc_offset_minutes + 60 };
      if (moved.utc_offset_minutes === c.utc_offset_minutes) continue;
      expect(calculateTwoSidedLaytime(moved).calculation).toEqual(shift(calculateTwoSidedLaytime(c).calculation));
    }
  });

  it('never shortens laytime when one more interruption counts against it', () => {
    for (const c of cases) {
      const all = (stop: boolean) => ({
        ...c.owner!,
        always_on_demurrage: read(true),
        interruptions: c.owner!.interruptions.map((x) => ({ ...x, stops_laytime: stop, stops_demurrage: false })),
      });
      const { owner, charterer } = calculateTwoSidedLaytime({ ...c, owner: all(false), charterer: all(true) }).calculation;
      expect(charterer!.demurrage_minutes).toBeLessThanOrEqual(owner!.demurrage_minutes);
      expect(charterer!.used_minutes).toBeLessThanOrEqual(owner!.used_minutes);
    }
  });
});
