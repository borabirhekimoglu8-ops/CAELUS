import type { ScreenGroup } from '../../platform/types';
import { CashflowWaterfall52W } from '../../ui/finance/CashflowWaterfall52W';
import { CrewStcwSeaTime } from '../../ui/operations/CrewStcwSeaTime';
import { SeasonalityHeatmap365 } from '../../ui/commercial/SeasonalityHeatmap365';
import { wave1BoardSections, wave1BriefingItems } from './board';

export const FINANCE_CREW_SEASON_GROUP: ScreenGroup = {
  modules: [
    {
      moduleId: 'finance_cash',
      screens: [
        {
          id: 'cashflow',
          titleTr: '52 Haftalık Nakit Akışı ve İşletme Sermayesi Şelalesi',
          tabLabelTr: '52H Nakit Akışı',
          focusRoles: ['executive'],
          component: CashflowWaterfall52W,
        },
      ],
    },
    {
      moduleId: 'crew_stcw',
      screens: [
        {
          id: 'matrix',
          titleTr: 'Mürettebat STCW Sertifika ve Denizde Hizmet Matrisi',
          tabLabelTr: 'STCW Matrisi',
          focusRoles: ['operations_captain', 'compliance_class'],
          component: CrewStcwSeaTime,
        },
      ],
    },
    {
      moduleId: 'season_calendar',
      screens: [
        {
          id: 'heatmap',
          titleTr: '365 Günlük Sezonluk Doluluk ve Ek Sefer Isı Haritası',
          tabLabelTr: 'Sezon Haritası',
          focusRoles: ['executive', 'operations_captain'],
          component: SeasonalityHeatmap365,
        },
      ],
    },
  ],
  boardSections: wave1BoardSections,
  briefingItems: wave1BriefingItems,
};
