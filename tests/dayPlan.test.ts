import { describe, expect, it } from 'vitest';
import { lastDecisionToday, openVoyagesForToday, weatherFlags } from '../src/voyage/dayPlan';
import { addVoyageDecision, createVoyage, setVoyageStatus } from '../src/voyage/voyageStore';

const T0 = '2026-12-13T06:00:00.000Z';
const T1 = '2026-12-13T07:00:00.000Z';
const T2 = '2026-12-13T08:00:00.000Z';

describe('gün planı', () => {
  it('yalnız eşiği aşan hava değerleri uyarı verir, eksik değer uyarı üretmez', () => {
    expect(weatherFlags(null)).toEqual([]);
    expect(weatherFlags({ windKnots: 12, waveMeters: 0.8, visibilityNm: 8 })).toEqual([]);
    expect(weatherFlags({ windKnots: 25, waveMeters: 2.5, visibilityNm: 0.5 })).toEqual(['wind', 'wave', 'visibility']);
    expect(weatherFlags({ windKnots: Number.NaN, waveMeters: 3 })).toEqual(['wave']);
  });

  it('raporlanmış seferler gün planına girmez; izlenenler önce gelir', () => {
    let list = createVoyage([], 'TRIST', 'GRSMI', T0).list;
    list = createVoyage(list, 'TRCES', 'GRCHI', T1).list;
    list = createVoyage(list, 'TRBOD', 'GRKOS', T2).list;
    const [kos, chios, samos] = list;
    list = setVoyageStatus(list, samos.id, 'monitor', T2);
    list = setVoyageStatus(list, kos.id, 'monitor', T2);
    list = setVoyageStatus(list, kos.id, 'report', T2);
    const ids = openVoyagesForToday(list).map((v) => v.id);
    expect(ids).toEqual([samos.id, chios.id]);
  });

  it('bugünkü son karar gösterilir, önceki günün kararı gösterilmez', () => {
    const { list, voyage } = createVoyage([], 'TRIST', 'GRSMI', T0);
    const withOld = addVoyageDecision(list, voyage.id, 'Dünkü not', '2026-12-11T10:00:00.000Z');
    expect(lastDecisionToday(withOld[0], new Date('2026-12-13T09:00:00.000Z'))).toBe(null);
    const withNew = addVoyageDecision(withOld, voyage.id, '09:30 kalkış', T1);
    expect(lastDecisionToday(withNew[0], new Date('2026-12-13T09:00:00.000Z'))).toBe('09:30 kalkış');
  });
});
