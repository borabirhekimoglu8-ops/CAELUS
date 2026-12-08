import type { LaytimeInput } from './laytime';
import { pickLocaleText } from '../../i18n/activeLocale';

/**
 * Default reference scenario. None of these figures come from an actual voyage/charter-party:
 * replace cargo quantity, rates, daily demurrage, and event timestamps with your own inputs.
 * 16.11.2026 Mon 08:00 → 28.11.2026 Sat 20:00 (12.5 days gross).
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
      get labelTr() {
        return pickLocaleText({ tr: 'Yağmur — yükleme durdu', en: 'Rain — loading suspended' });
      },
      startIso: '2026-11-18T10:00',
      endIso: '2026-11-18T16:00',
      kind: 'bad_weather',
    },
    {
      id: 'ev-crane',
      get labelTr() {
        return pickLocaleText({ tr: 'Gemi vinci arızası', en: 'Ship crane breakdown' });
      },
      startIso: '2026-11-20T09:00',
      endIso: '2026-11-20T12:00',
      kind: 'excluded',
    },
    {
      id: 'ev-load',
      get labelTr() {
        return pickLocaleText({ tr: 'Yükleme (kesintisiz)', en: 'Loading (continuous)' });
      },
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
