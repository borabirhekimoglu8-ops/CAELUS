import { describe, expect, it } from 'vitest';
import {
  calculateLaytime,
  combineReversible,
  computeLaytimeCommencement,
  fromMinutes,
  type LaytimeInput,
} from '../../src/domain/compliance/laytime-demurrage';

describe('Dalga 2 · Modül 7: Otomatik Laytime & Demurrage (Dakika Hassasiyetli)', () => {
  it('GENCON 1994 Kl. 6(c) kurallarını (≤ 12:00 → 13:00, > 12:00 → sonraki çalışma günü 06:00) tam uygular', () => {
    // 2026-05-04 Pazartesi 10:30 NOR ⇒ aynı gün 13:00
    const monMorning = computeLaytimeCommencement({
      norTendered: '2026-05-04T10:30',
      commencement: { kind: 'gencon94' },
      terms: 'SHEX_UU',
    });
    expect(fromMinutes(monMorning)).toBe('2026-05-04T13:00');

    // 2026-05-08 Cuma 14:15 NOR (SHEX) ⇒ Cumartesi/Pazar atlanır ⇒ Pazartesi 2026-05-11 06:00
    const friAfternoon = computeLaytimeCommencement({
      norTendered: '2026-05-08T14:15',
      commencement: { kind: 'gencon94' },
      terms: 'SHEX_UU',
    });
    expect(fromMinutes(friAfternoon)).toBe('2026-05-11T06:00');
  });

  it('SHEX EIU ile SHEX UU arasındaki hafta sonu fiilî çalışma farkını dakika hassasiyetinde hesaplar', () => {
    const base: LaytimeInput = {
      vesselName: 'M/V AEGEAN TRADER',
      portName: 'İzmir Alsancak',
      operation: 'loading',
      cargoQuantityMt: 12_000,
      allowance: { kind: 'rate', tonsPerDay: 4000 }, // 3 gün = 4320 dk
      norTendered: '2026-05-07T09:00', // Perşembe 09:00 → başlangıç 13:00
      commencement: { kind: 'gencon94' },
      completed: '2026-05-12T13:00', // Salı 13:00
      terms: 'SHEX_EIU',
      workedDuringExcepted: [{ from: '2026-05-09T08:00', to: '2026-05-09T18:00' }], // Cumartesi 10 saat = 600 dk
      demurrageRatePerDay: 14_400, // dakikası tam 10 USD
      currency: 'USD',
    };

    // SHEX EIU: Per 13:00–Cum 24:00 = 35 sa (2100 dk) + Pzt 00:00–Sal 13:00 = 37 sa (2220 dk) ⇒ tam 4320 dk (Cumartesi 600 dk sayılmaz)
    const eiu = calculateLaytime(base);
    expect(eiu.laytimeUsedMinutes).toBe(4320);
    expect(eiu.onDemurrage).toBe(false);
    expect(eiu.demurrageMinutes).toBe(0);

    // SHEX UU: Cumartesi çalışılan 600 dk sayılır ⇒ laytime Salı 03:00'te biter ⇒ 10 saat (600 dk) sürastarya = 6000 USD
    const uu = calculateLaytime({ ...base, terms: 'SHEX_UU' });
    expect(uu.onDemurrage).toBe(true);
    expect(uu.laytimeExpired).toBe('2026-05-12T03:00');
    expect(uu.demurrageMinutes).toBe(600);
    expect(uu.demurrageAmount).toBe(6000);
  });

  it('WWD hava kesintisi, shifting istisnası ve "once on demurrage, always on demurrage" kuralını uygular', () => {
    const res = calculateLaytime({
      vesselName: 'M/V MARMARA STAR',
      portName: 'Bandırma',
      operation: 'discharging',
      cargoQuantityMt: 5000,
      allowance: { kind: 'fixed', hours: 24 }, // 1440 dk
      norTendered: '2026-06-01T08:00', // Pzt → 13:00 başlar
      commencement: { kind: 'gencon94' },
      completed: '2026-06-03T19:00',
      terms: 'SHINC',
      // Laytime içinde 3 saat yağmur + 2 saat shifting = 300 dk düşülür
      // Sürastarya başladıktan sonraki yağmur (once on demurrage) DÜŞÜLMEZ, ama armatör vinç arızası (appliesOnDemurrage) DÜŞÜLÜR
      weatherInterruptions: [
        { from: '2026-06-01T16:00', to: '2026-06-01T19:00' }, // 180 dk (laytime içi)
        { from: '2026-06-03T01:00', to: '2026-06-03T04:00' }, // 180 dk (sürastarya içi → saymaya devam eder!)
      ],
      exceptions: [
        { from: '2026-06-02T08:00', to: '2026-06-02T10:00', kind: 'shifting', reason: 'Rıhtım değişimi' }, // 120 dk
        { from: '2026-06-03T10:00', to: '2026-06-03T12:00', kind: 'breakdown_owner', reason: 'Gemi kreyn arızası', appliesOnDemurrage: true }, // 120 dk
      ],
      demurrageRatePerDay: 14_400, // 10 USD/dk
      currency: 'USD',
    });

    // Başlangıç 06-01 13:00; +24 sa + 5 sa istisna = 06-02 18:00 laytime biter.
    expect(res.laytimeExpired).toBe('2026-06-02T18:00');
    // 06-02 18:00 → 06-03 19:00 = 25 sa (1500 dk) brüt sürastarya; 120 dk gemi arızası düşülür ⇒ 1380 dk = 13.800 USD
    expect(res.demurrageMinutes).toBe(1380);
    expect(res.demurrageAmount).toBe(13_800);
  });

  it('erken tahliyede WTS/ATS despatch ve tersinir (reversible) laytime havuzunu hesaplar', () => {
    const loadPort = calculateLaytime({
      vesselName: 'M/V SMYRNA',
      portName: 'Çeşme',
      operation: 'loading',
      cargoQuantityMt: 6000,
      allowance: { kind: 'fixed', hours: 48 }, // 2880 dk
      norTendered: '2026-05-08T06:00',
      commencement: { kind: 'immediate' },
      completed: '2026-05-08T18:00', // Cuma 18:00'de tamamlandı (720 dk kullanıldı, 2160 dk WTS kaldı)
      terms: 'SHEX_UU',
      demurrageRatePerDay: 10_000,
      despatchBasis: 'ATS', // Cumartesi+Pazar 2880 dk tatil de ATS'ye girer ⇒ 2160 + 2880 = 5040 dk
      currency: 'EUR',
    });
    expect(loadPort.onDemurrage).toBe(false);
    expect(loadPort.timeSavedMinutes).toBe(5040);
    expect(loadPort.netAmountDueToOwner).toBeLessThan(0); // Kiracıya despatch ödenir

    const dischPort = calculateLaytime({
      vesselName: 'M/V SMYRNA',
      portName: 'Lavrio',
      operation: 'discharging',
      cargoQuantityMt: 6000,
      allowance: { kind: 'fixed', hours: 24 }, // 1440 dk
      norTendered: '2026-05-12T06:00',
      commencement: { kind: 'immediate' },
      completed: '2026-05-13T18:00', // 36 saat = 2160 dk (720 dk aşım)
      terms: 'SHINC',
      demurrageRatePerDay: 10_000,
      currency: 'EUR',
    });

    const rev = combineReversible([loadPort, dischPort], 10_000);
    // Toplam izin: 2880 + 1440 = 4320 dk; toplam kullanım: 720 + 2160 = 2880 dk ⇒ 1440 dk (1 tam gün) kazanım!
    expect(rev.demurrageMinutes).toBe(0);
    expect(rev.savedMinutes).toBe(1440);
    expect(rev.despatchAmount).toBe(5000);
  });
});
