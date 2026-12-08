import { describe, it, expect } from 'vitest';
import {
  erlangC,
  mmcQueue,
  probWaitExceeds,
  recommendServers,
  computePassengerQueue,
  fluidBacklog,
} from '../src/engines/operations/queueing';
import {
  computeTurnaround,
  defaultQueueInput,
  DEFAULT_TURNAROUND_ASSUMPTIONS,
} from '../src/engines/operations/turnaround';
import {
  buildConflictFreeSchedule,
  occupanciesConflict,
  fmtClock,
  parseClock,
  type ScheduleInput,
} from '../src/engines/operations/schedule';
import {
  computeProforma,
  computeFinalAccount,
  defaultChargeCoefficients,
} from '../src/engines/operations/portCharges';
import { evaluateDiversion, type DiversionInput } from '../src/engines/operations/diversion';
import { resolveOpsVessel } from '../src/engines/operations/vessel';
import { VERIFIED_MARITIME_PORTS } from '../src/data/portsRegistry';

describe('Kuyruk — Erlang C (M/M/c)', () => {
  it('c=1 iken Erlang C = ρ ve bekleme M/M/1 formülüne eşittir', () => {
    const lambda = 0.6;
    const mu = 1;
    const q = mmcQueue(lambda, mu, 1);
    const rho = lambda / mu;
    expect(q.stable).toBe(true);
    expect(q.pWait).toBeCloseTo(rho, 12);
    // M/M/1: Wq = ρ / (μ − λ) = λ / (μ (μ − λ))
    expect(q.wqMin).toBeCloseTo(lambda / (mu * (mu - lambda)), 12);
    expect(q.lq).toBeCloseTo((rho * rho) / (1 - rho), 12);
    expect(q.wMin).toBeCloseTo(1 / (mu - lambda), 12);
  });

  it('bilinen değer: c=2, a=1 → Erlang C = 1/3', () => {
    expect(erlangC(2, 1)).toBeCloseTo(1 / 3, 12);
    const q = mmcQueue(1, 1, 2);
    expect(q.pWait).toBeCloseTo(1 / 3, 12);
    expect(q.wqMin).toBeCloseTo(1 / 3 / (2 - 1), 12);
  });

  it('ρ ≥ 1: kararsız, sonsuz bekleme; dürüst akışkan tahmini', () => {
    const q = mmcQueue(2, 1, 2);
    expect(q.rho).toBe(1);
    expect(q.stable).toBe(false);
    expect(q.wqMin).toBe(Number.POSITIVE_INFINITY);
    expect(probWaitExceeds(q, 15)).toBe(1);
    const q2 = mmcQueue(3, 1, 2);
    expect(q2.stable).toBe(false);
    const fl = fluidBacklog(3, 1, 2, 10);
    expect(fl.backlogPersons).toBeCloseTo(10, 12);
    expect(fl.clearAfterWindowMin).toBeCloseTo(5, 12);
  });

  it('hedef beklemeye göre gişe önerisi: öneri koşulu sağlar, bir eksiği sağlamaz', () => {
    const lambda = 20; // kişi/dk
    const mu = 60 / 25; // 25 sn hizmet
    const target = 5;
    const p = 0.2;
    const c = recommendServers(lambda, mu, target, p);
    expect(probWaitExceeds(mmcQueue(lambda, mu, c), target)).toBeLessThanOrEqual(p);
    const lower = mmcQueue(lambda, mu, c - 1);
    expect(!lower.stable || probWaitExceeds(lower, target) > p).toBe(true);
  });

  it('yolcu kuyruğu: yetersiz gişe → kararsız uyarısı ve gecikme > 0', () => {
    const base = defaultQueueInput({ paxCapacity: 449, loadFactorPct: 100, schengenGate: true });
    const bad = computePassengerQueue({ ...base, passportDesks: 1 });
    expect(bad.anyUnstable).toBe(true);
    expect(bad.queueDelayMin).toBeGreaterThan(0);
    const ok = computePassengerQueue({ ...base, passportDesks: 30, visaDesks: 10 });
    expect(ok.anyUnstable).toBe(false);
  });
});

describe('Dönüş süresi', () => {
  it('dönüş = max(kritik yol, asgari güvenli); kuyruk geç kalırsa slot kaçar', () => {
    const q = defaultQueueInput({ paxCapacity: 449, loadFactorPct: 68, schengenGate: false });
    const r = computeTurnaround({
      assumptions: DEFAULT_TURNAROUND_ASSUMPTIONS,
      carCount: 80,
      queue: q,
      plannedSlotMin: 20,
    });
    expect(r.turnaroundMin).toBeGreaterThanOrEqual(r.minSafeMin);
    expect(r.criticalPathMin).toBeCloseTo(
      DEFAULT_TURNAROUND_ASSUMPTIONS.berthingMin +
        r.parallelBlockMin +
        DEFAULT_TURNAROUND_ASSUMPTIONS.securityCheckMin +
        DEFAULT_TURNAROUND_ASSUMPTIONS.departurePrepMin,
      9
    );
    const slow = computeTurnaround({
      assumptions: DEFAULT_TURNAROUND_ASSUMPTIONS,
      carCount: 80,
      queue: { ...q, passportDesks: 1, paxDisembarking: 449 },
      plannedSlotMin: 20,
    });
    expect(slow.queue.queueDelayMin).toBeGreaterThan(r.queue.queueDelayMin);
    expect(slow.missedSlot).toBe(true);
    expect(slow.slotOverrunMin).toBeGreaterThan(0);
  });
});

function pairwiseConflicts(res: ReturnType<typeof buildConflictFreeSchedule>): number {
  let n = 0;
  const o = res.occupancies;
  for (let i = 0; i < o.length; i++) {
    for (let j = i + 1; j < o.length; j++) {
      if (o[i].ship === o[j].ship && o[i].kind === 'initial' && o[j].kind === 'initial') continue;
      if (occupanciesConflict(o[i], o[j], res.input.safetyGapMin)) n++;
    }
  }
  return n;
}

describe('Tarife — çakışma çözücü', () => {
  const base: ScheduleInput = {
    ships: 3,
    oneWayMin: 90,
    turnaroundMin: 30,
    firstDepartureMin: 7 * 60,
    serviceWindowStartMin: 6 * 60,
    serviceWindowEndMin: 23 * 60,
    berthSlotMin: 30,
    safetyGapMin: 10,
    targetHeadwayMin: 1,
  };

  it('ham tarife çakışır, çözücü çakışmasız tarife üretir (bağımsız kontrol)', () => {
    const r = buildConflictFreeSchedule(base);
    expect(r.rawConflicts).toBeGreaterThan(0);
    expect(r.conflictFree).toBe(true);
    expect(r.infeasibleShips).toEqual([]);
    expect(pairwiseConflicts(r)).toBe(0);
    expect(r.totalShiftMin).toBeGreaterThan(0);
    for (const p of r.proof) {
      expect(p.conflicts).toBe(0);
      expect(p.minGapMin === null || p.minGapMin >= base.safetyGapMin).toBe(true);
    }
  });

  it('eşit aralıklı tarifede kaydırma gerekmez ve aynı girdi aynı çıktıyı verir', () => {
    const input = { ...base, targetHeadwayMin: null, ships: 2, safetyGapMin: 5 };
    const a = buildConflictFreeSchedule(input);
    const b = buildConflictFreeSchedule(input);
    expect(a).toEqual(b);
    expect(a.conflictFree).toBe(true);
    expect(a.totalShiftMin).toBe(0);
  });

  it('saat biçimleri', () => {
    expect(fmtClock(615)).toBe('10:15');
    expect(fmtClock(1455)).toBe('00:15 (+1)');
    expect(parseClock('07:30')).toBe(450);
    expect(parseClock('25:00')).toBeNull();
  });
});

describe('PDA / FDA', () => {
  const ctx = { grossTonnage: 5000, paxOnBoard: 300, stayMin: 70 };

  it('toplam = kalem toplamı; kalem formülle birebir', () => {
    const coeffs = defaultChargeCoefficients(ctx);
    const pda = computeProforma(ctx.grossTonnage, coeffs);
    const sum = pda.lines.reduce((s, l) => s + l.amountEur, 0);
    expect(pda.totalEur).toBeCloseTo(sum, 9);
    for (const l of pda.lines) {
      const c = l.coefficients;
      expect(l.amountEur).toBeCloseTo(
        c.fixedEur + ctx.grossTonnage * c.gtFactor * c.perGtEur + c.units * c.perUnitEur,
        9
      );
    }
    // 70 dk → 2 saat faturalanır: rıhtım = 5000 × 2 × 0,0035
    const berth = pda.lines.find((l) => l.id === 'berth')!;
    expect(berth.amountEur).toBeCloseTo(35, 9);
  });

  it('FDA girişi → varyans, kısmi giriş dürüst, kur yoksa TRY yok', () => {
    const pda = computeProforma(ctx.grossTonnage, defaultChargeCoefficients(ctx));
    const pilot = pda.lines.find((l) => l.id === 'pilotage')!;
    const fa = computeFinalAccount(pda, { pilotage: pilot.amountEur + 50 }, null);
    expect(fa.enteredCount).toBe(1);
    expect(fa.complete).toBe(false);
    expect(fa.varianceTotalEur).toBeCloseTo(50, 9);
    expect(fa.fdaTotalTry).toBeNull();
    const row = fa.lines.find((l) => l.id === 'pilotage')!;
    expect(row.variancePct).toBeCloseTo((50 / pilot.amountEur) * 100, 9);
    const withRate = computeFinalAccount(pda, { pilotage: pilot.amountEur + 50 }, 40);
    expect(withRate.fdaTotalTry).toBeCloseTo((pilot.amountEur + 50) * 40, 6);
  });

  it('tam FDA girilince toplam varyans PDA toplamıyla tutarlı', () => {
    const pda = computeProforma(ctx.grossTonnage, defaultChargeCoefficients(ctx));
    const actuals: Record<string, number> = {};
    for (const l of pda.lines) actuals[l.id] = l.amountEur * 1.1;
    const fa = computeFinalAccount(pda, actuals);
    expect(fa.complete).toBe(true);
    expect(fa.varianceTotalEur).toBeCloseTo(pda.totalEur * 0.1, 6);
    expect(fa.variancePctTotal).toBeCloseTo(10, 6);
  });
});

describe('Alternatif liman', () => {
  const origin = VERIFIED_MARITIME_PORTS.find((p) => p.unlocode === 'TRSEF')!;
  const dest = VERIFIED_MARITIME_PORTS.find((p) => p.unlocode === 'GRSMI')!;
  const input: DiversionInput = {
    crisis: 'closure',
    affectedUnlocode: dest.unlocode,
    position: { lat: (origin.lat + dest.lat) / 2, lon: (origin.lon + dest.lon) / 2 },
    plannedDestination: dest,
    vessel: { loaMeters: 100, draftMeters: 3.5, fuelBurnKgPerHourAtService: 1200 },
    ukcMeters: 1.2,
    speedKnots: 28,
    stormSpeedFactor: 0.6,
    fuelPriceEurPerTon: 820,
    requireCustoms24h: false,
    requireSchengenGate: false,
    maxRangeNm: 150,
    remainingFuelTon: 30,
    fuelReservePct: 20,
    ports: VERIFIED_MARITIME_PORTS,
  };

  it('kriz yaşanan liman elenir, her elenenin gerekçesi vardır, sıralama skora göre', () => {
    const r = evaluateDiversion(input);
    const affected = r.eliminated.find((e) => e.port.unlocode === dest.unlocode);
    expect(affected).toBeDefined();
    expect(affected!.reasonsTr.join(' ')).toContain('Crisis');
    for (const e of r.eliminated) expect(e.reasonsTr.length).toBeGreaterThan(0);
    for (let i = 1; i < r.ranked.length; i++) {
      expect(r.ranked[i - 1].score.total).toBeGreaterThanOrEqual(r.ranked[i].score.total);
    }
    expect(r.ranked.some((c) => c.port.unlocode === dest.unlocode)).toBe(false);
    for (const c of r.ranked) expect(c.distanceFromPositionNm).toBeLessThanOrEqual(150);
  });

  it('derinlik yetersizse "Derinlik" gerekçesiyle elenir; hepsi elenirse sıralama boş', () => {
    const r = evaluateDiversion({ ...input, vessel: { ...input.vessel, draftMeters: 60 } });
    expect(r.ranked).toHaveLength(0);
    expect(r.eliminated.some((e) => e.reasonsTr.some((x) => x.startsWith('Insufficient depth')))).toBe(true);
  });

  it('yakıt ikmali: yakıt yetmeyen liman elenir', () => {
    const r = evaluateDiversion({ ...input, crisis: 'bunkering', remainingFuelTon: 0.01 });
    expect(r.ranked).toHaveLength(0);
    expect(r.eliminated.some((e) => e.reasonsTr.some((x) => x.startsWith('Insufficient bunkers')))).toBe(true);
  });
});

describe('Gemi çözümleme', () => {
  it('gemi seçilmediyse sıfır-örnek atanmamış zarf ve dürüst etiket döner', () => {
    const v = resolveOpsVessel(null);
    expect(v.isDefault).toBe(true);
    expect(v.vessel.imo).toBe('—');
    expect(v.vessel.hasVerifiedParticulars).toBe(false);
    expect(v.labelTr).toContain('No vessel selected');
  });
});
