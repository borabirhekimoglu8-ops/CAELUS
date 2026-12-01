import type { LaytimeInput } from './laytime';

/**
 * Varsayılan ÖRNEK senaryo. Hiçbiri gerçek bir sefer/charter-party'den alınmamıştır:
 * miktar, oran, günlük demurrage ve olay saatleri kullanıcının kendi verisiyle değiştirilmelidir.
 * 16.11.2026 Pazartesi 08:00 → 28.11.2026 Cumartesi 20:00 (12,5 gün brüt).
 */
export const LAYTIME_DEFAULT_SCENARIO: LaytimeInput = {
  norIso: '2026-11-16T02:00',
  noticeHours: 6,
  startMode: 'nor_plus_notice',
  completionIso: '2026-11-28T20:00',
  allowance: { mode: 'rate', quantityMt: 30000, ratePerDayMt: 3000 },
  basis: 'SHEX',
  weatherWorking: true,
  holidaysIso: [],
  events: [
    {
      id: 'ev-rain',
      labelTr: 'Yağmur — yükleme durdu',
      startIso: '2026-11-18T10:00',
      endIso: '2026-11-18T16:00',
      kind: 'bad_weather',
    },
    {
      id: 'ev-crane',
      labelTr: 'Gemi vinci arızası',
      startIso: '2026-11-20T09:00',
      endIso: '2026-11-20T12:00',
      kind: 'excluded',
    },
    {
      id: 'ev-load',
      labelTr: 'Yükleme (kesintisiz)',
      startIso: '2026-11-24T08:00',
      endIso: '2026-11-24T20:00',
      kind: 'working',
    },
  ],
  onceOnDemurrage: true,
  demurrageRateUsdPerDay: 20000,
  despatchMode: 'half',
  claim: { deadlineDays: 90, warnDays: 14, evaluationIso: '2026-12-01T00:00' },
};
