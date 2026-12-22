import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { runZ3ContextSession } from '../../src/core/z3RouteSolver';
import { adviceHash, buildWaitKillerAdvice, draftMessage, type NoAdviceReason, type WaitKillerInput } from '../../src/domain/waitKiller/advice';
import { checkContract, findSpeedClauses } from '../../src/domain/waitKiller/contract';
import { evaluateGate } from '../../src/domain/waitKiller/gate';
import { burnKg, sailSeconds, speedOptions, tonnesPerDayAt } from '../../src/domain/waitKiller/speedOptions';
import { scanTypeScriptSourceForZeroFake } from '../../scripts/zero-fake-gate';
import { H, NOW, NOW_MS, input, iso, queue } from './fixture';

const advise = async (over: Partial<WaitKillerInput> = {}) => {
  const r = await buildWaitKillerAdvice(input(over));
  if (r.status !== 'advice') throw new Error(`no advice: ${r.reason} ${r.missing.join()}`);
  return r;
};
const refusal = async (over: Partial<WaitKillerInput>, run?: typeof runZ3ContextSession) => {
  const r = await buildWaitKillerAdvice(input(over), run);
  if (r.status !== 'no_advice') throw new Error('advice was given');
  return r;
};

describe('queue gate', () => {
  const reason = (q: Parameters<typeof evaluateGate>[0], at = NOW_MS) => evaluateGate(q, 'gibraltar', at).reason;

  it('opens only when the forecast beats "nothing changes" here and in a second area', () => {
    expect(evaluateGate(queue(['gibraltar', 'suez_approaches']), 'gibraltar', NOW_MS)).toMatchObject({ open: true, horizonsH: [1, 6, 24] });
    expect(reason(queue(['gibraltar']))).toBe('too_few_areas');
    expect(reason(queue(['suez_approaches', 'singapore_malacca']))).toBe('forecast_not_better_here');
  });

  it('needs 24 scored samples even when the published file asks for fewer, and never counts one area twice', () => {
    const few = { ...queue(['gibraltar', 'suez_approaches'], 23), minSamplesToShow: 1 };
    expect(reason(few)).toBe('forecast_not_better_here');
    const one = queue(['gibraltar']);
    expect(reason({ ...one, areas: [...one.areas, one.areas.find((a) => a.area === 'gibraltar')!] })).toBe('too_few_areas');
  });

  it('counts a tie, or a better median with a worse p90, as not better', () => {
    for (const patch of [{ p50Ships: 6, p90Ships: 12 }, { p50Ships: 3, p90Ships: 13 }]) {
      const q = queue(['gibraltar', 'suez_approaches']);
      for (const a of q.areas) for (const f of a.forecasts) if (f.method === 'daily_cycle') Object.assign(f, patch);
      expect(reason(q)).toBe('forecast_not_better_here');
    }
  });

  it('stays closed without a queue, outside the measured areas and on an old reading', () => {
    expect(reason(null)).toBe('queue_unavailable');
    expect(evaluateGate(queue([]), null, NOW_MS).reason).toBe('area_not_measured');
    expect(reason(queue(['gibraltar', 'suez_approaches']), NOW_MS + 2 * H + 1)).toBe('queue_stale');
  });
});

describe('speed options and fuel', () => {
  it('never offers a speed that arrives late, is below the minimum or is not slower (2,000 cases)', () => {
    let seed = 7;
    const rnd = (lo: number, hi: number) => lo + ((seed = (seed * 48_271) % 2_147_483_647) % (hi - lo + 1));
    let offered = 0;
    for (let k = 0; k < 2000; k += 1) {
      const i = {
        nowMs: 0, distanceCnm: rnd(1, 200_000), currentCkn: rnd(50, 3000), minSafeCkn: rnd(1, 1200),
        latestArrivalMs: rnd(-10, 300_000) * 1000, expectedStartMs: 0, curve: null,
      };
      const [keep, ...slower] = speedOptions(i);
      expect(keep.speedCkn).toBe(i.currentCkn);
      for (const o of slower) {
        offered += 1;
        expect(Date.parse(o.arrivalUtc)).toBeLessThanOrEqual(i.latestArrivalMs);
        expect(o.speedCkn).toBeGreaterThanOrEqual(i.minSafeCkn);
        expect(o.speedCkn).toBeLessThan(i.currentCkn);
      }
    }
    expect(offered).toBeGreaterThan(200);
  });

  it('reads consumption between the ship\'s own figures and never outside them', () => {
    const pts = [{ speedKn: 12, tonnesPerDay: 26 }, { speedKn: 8, tonnesPerDay: 10 }];
    expect(tonnesPerDayAt(pts, 1000)).toBe(18);
    expect(tonnesPerDayAt(pts, 800)).toBe(10);
    expect(tonnesPerDayAt(pts, 790)).toBeNull();
    expect(tonnesPerDayAt(pts, 1210)).toBeNull();
    expect(tonnesPerDayAt(null, 1000)).toBeNull();
    expect(tonnesPerDayAt([...pts, { speedKn: 9, tonnesPerDay: NaN }], 1000)).toBeNull();
    expect(burnKg(pts, 800, sailSeconds(12_000, 800))).toBe(6250);
  });
});

describe('contract check', () => {
  const yes = { present: true, clauseNumber: '3', needsRequestFromOtherSide: false, confirmedBy: 'Person A', confirmedAtUtc: NOW };
  const check = (text: string | null, confirmation: typeof yes | null | (Omit<typeof yes, 'needsRequestFromOtherSide'> & { needsRequestFromOtherSide: null })) =>
    checkContract({ kind: 'voyage', text, confirmation });

  it('finds speed clauses, the duty of despatch, and clauses named only to exclude them', () => {
    const found = findSpeedClauses(
      '1. Voyage. The vessel shall proceed with utmost despatch.\n2. Virtual arrival. Virtual arrival shall not apply. Other terms stay.\n3. Speed. The Just in Time Arrival clause applies.'
    );
    expect(found.map((f) => [f.kind, f.clauseNumber, f.excluded])).toEqual([
      ['despatch_duty', '1', false],
      ['virtual_arrival', '2', true],
      ['just_in_time', '3', false],
    ]);
  });

  it('asks instead of assuming when the clause was not confirmed by a person', () => {
    expect(check('3. The Virtual Arrival clause applies.', null)).toEqual({ verdict: 'unknown', questions: ['clause_present'] });
    expect(check(null, { ...yes, needsRequestFromOtherSide: null })).toEqual({ verdict: 'unknown', questions: ['clause_needs_request'] });
    expect(checkContract({ kind: 'unknown', text: null, confirmation: yes })).toEqual({ verdict: 'unknown', questions: ['charter_kind'] });
  });

  it('takes the stricter reading when the person and the text disagree', () => {
    expect(check('3. The Virtual Arrival clause applies.', yes)).toEqual({ verdict: 'clause_allows', clauseNumber: '3' });
    expect(check('3. Virtual Arrival is not permitted.', yes)).toMatchObject({ verdict: 'needs_consent', reason: 'clause_not_in_text' });
    expect(check('3. The Virtual Arrival clause applies.', { ...yes, present: false })).toMatchObject({ verdict: 'needs_consent', reason: 'no_clause' });
    expect(check(null, { ...yes, needsRequestFromOtherSide: true })).toMatchObject({ verdict: 'needs_consent', reason: 'clause_needs_request' });
  });
});

describe('advice', () => {
  it('slows to the lowest speed that is still in time, with the saving worked out by hand', async () => {
    const { advice, adviceSha256 } = await advise();
    expect(advice.keep).toMatchObject({ speedCkn: 1200, sailSec: 36_000, burnKg: 10_834 });
    expect(advice.recommended).toMatchObject({ id: 'just_in_time', speedCkn: 800, arrivalUtc: iso(15), waitSec: 3600, burnKg: 6250 });
    // Sea 10,834 - 6,250 kg; anchor 2 t/day over 5 h; 5,000 kg at 500 USD/t.
    expect(advice.recommended.saving).toEqual({ seaFuelKg: 4584, anchorFuelKg: 416, totalFuelKg: 5000, cents: 250_000, currency: 'USD', waitingSec: 18_000 });
    expect(advice.options.map((o) => o.id)).toEqual(['halfway', 'just_in_time']);
    expect(advice.options.every((o) => o.safety.verdict === 'safe')).toBe(true);
    expect(advice.needsConsent).toBe(false);
    expect(adviceSha256).toBe(adviceHash(advice));
    expect((await advise()).adviceSha256).toBe(adviceSha256);
  }, 60_000);

  it('takes the measured p90 error off the expected wait when the start comes from the queue', async () => {
    const { advice } = await advise({ start: { kind: 'queue' } });
    // 10 h sailing + 8 h wait - 3 h error - 1 h margin = 14 h.
    expect(advice.start).toMatchObject({ kind: 'queue', expectedUtc: iso(18), latestArrivalUtc: iso(14), errorP90Sec: 10_800 });
    expect(advice.recommended.speedCkn).toBe(860);
    expect(advice.limits).toContain('start_is_an_estimate');
  }, 60_000);

  it('shows unknown fuel as unknown, never as zero, and says the reserve was not checked', async () => {
    const ship = { ...input().ship, fuel: { curve: null, anchorTonnesPerDay: null, priceCentsPerTonne: null } };
    const { advice } = await advise({ ship });
    expect(advice.recommended).toMatchObject({ burnKg: null, saving: { seaFuelKg: null, totalFuelKg: null, cents: null } });
    expect(advice.limits).toEqual(expect.arrayContaining(['fuel_unknown', 'price_unknown', 'bunker_not_checked']));
    expect(draftMessage(advice).body).toContain('Fuel saving: not known.');
  }, 60_000);

  it('marks a missing clause as needing consent and asks for it in the draft', async () => {
    const charter = input().charter;
    const { advice } = await advise({ charter: { ...charter, confirmation: { ...charter.confirmation!, present: false } } });
    expect(advice.needsConsent).toBe(true);
    expect(draftMessage(advice).body).toContain('confirm in writing');
  }, 60_000);

  it('lists each missing input by name', async () => {
    const r = await refusal({ distanceNm: null, arrivalMarginMin: null, cancelling: { kind: 'unknown' }, sea: null, ship: { ...input().ship, minSafeSpeedKn: null, maxWaveHeightM: null } });
    expect(r.reason).toBe('missing_input');
    expect(r.missing).toEqual(['min_safe_speed', 'max_wave', 'distance', 'arrival_margin', 'cancelling_date', 'sea_forecast']);
  });

  it('gives no advice, with the reason, whenever a step cannot be passed', async () => {
    const sea = input().sea!;
    const ship = input().ship;
    const charter = input().charter;
    const cases: Array<[NoAdviceReason, Partial<WaitKillerInput>]> = [
      ['gate', { queue: queue(['gibraltar']) }],
      ['position_stale', { distanceNm: { value: 120, source: 'test', atUtc: iso(-1.01) } }],
      ['no_time_to_save', { start: { kind: 'terminal', at: { value: iso(11), source: 'test', atUtc: NOW } } }],
      ['no_time_to_save', { cancelling: { kind: 'date', atUtc: iso(11) } }],
      ['beyond_measured_horizon', { start: { kind: 'terminal', at: { value: iso(25), source: 'test', atUtc: NOW } } }],
      ['contract_unknown', { charter: { ...charter, confirmation: null } }],
      ['sea_forecast_incomplete', { sea: { ...sea, route: sea.route.filter((_, i) => i < 8 || i > 9) } }],
      ['sea_forecast_incomplete', { sea: { ...sea, arrival: sea.arrival.map((s) => ({ ...s, waveHeightM: null })) } }],
      ['unsafe', { sea: { ...sea, route: sea.route.map((s, i) => (i === 5 ? { ...s, waveHeightM: 3.01 } : s)) } }],
      ['unsafe', { ship: { ...ship, fuelOnBoardTonnes: { value: 21, source: 'test', atUtc: NOW } } }],
      ['no_fuel_saving', { ship: { ...ship, fuel: { ...ship.fuel, curve: { value: [{ speedKn: 8, tonnesPerDay: 26 }, { speedKn: 12, tonnesPerDay: 26 }], source: 'test', atUtc: NOW } } } }],
    ];
    for (const [reason, over] of cases) expect((await refusal(over)).reason, reason).toBe(reason);
    const q = queue(['gibraltar', 'singapore_malacca']);
    for (const a of q.areas) a.waits.forecastErrorN = 9;
    expect((await refusal({ queue: q, start: { kind: 'queue' } })).reason).toBe('wait_not_measured');
    const broken = (async () => { throw new Error('down'); }) as unknown as typeof runZ3ContextSession;
    expect((await refusal({}, broken)).reason).toBe('no_safety_verdict');
  }, 60_000);

  it('reads no clock and no random number (the rules of the deterministic core)', () => {
    const dir = 'src/domain/waitKiller';
    for (const f of fs.readdirSync(dir)) {
      // Scanned as a core path, so the determinism rules apply to it.
      expect(scanTypeScriptSourceForZeroFake(fs.readFileSync(`${dir}/${f}`, 'utf8'), `src/naval/${f}`)).toEqual([]);
    }
  });
});
