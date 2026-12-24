import type { ScreenGroup } from '../../platform/types';
import { makeLocalizedScreen } from '../screenLocale';
import { CashflowWaterfall52W } from '../../ui/finance/CashflowWaterfall52W';
import { CrewStcwSeaTime } from '../../ui/operations/CrewStcwSeaTime';
import { SeasonalityHeatmap365 } from '../../ui/commercial/SeasonalityHeatmap365';
import { wave1BoardSections, wave1BriefingItems } from './board';

export const FINANCE_CREW_SEASON_GROUP: ScreenGroup = {
  modules: [
    {
      moduleId: 'finance_cash',
      screens: [
        makeLocalizedScreen({
          id: 'cashflow',
          title: {
            tr: '52 Haftalık Nakit Akışı ve İşletme Sermayesi Şelalesi',
            en: '52-Week Cash Flow & Working Capital Waterfall',
            el: 'Ταμειακές Ροές 52 Εβδομάδων & Κεφάλαιο Κίνησης',
            fr: 'Flux de Trésorerie 52 Semaines & Fonds de Roulement',
          },
          tabLabel: {
            tr: '52H Nakit Akışı',
            en: '52W Cash Flow',
            el: 'Ταμειακές 52Ε',
            fr: 'Trésorerie 52S',
          },
          focusRoles: ['executive'],
          needsRoute: true,
          needsShip: true,
          component: CashflowWaterfall52W,
        }),
      ],
    },
    {
      moduleId: 'crew_stcw',
      screens: [
        makeLocalizedScreen({
          id: 'matrix',
          title: {
            tr: 'Mürettebat STCW Sertifika ve Denizde Hizmet Matrisi',
            en: 'Crew STCW Certificates & Sea Service Matrix',
            el: 'Πίνακας Πιστοποιητικών STCW & Θαλάσσιας Υπηρεσίας',
            fr: 'Matrice Certificats STCW & Temps de Mer',
          },
          tabLabel: {
            tr: 'STCW Matrisi',
            en: 'STCW Matrix',
            el: 'Πίνακας STCW',
            fr: 'Matrice STCW',
          },
          focusRoles: ['operations_captain', 'compliance_class'],
          component: CrewStcwSeaTime,
        }),
      ],
    },
    {
      moduleId: 'season_calendar',
      screens: [
        makeLocalizedScreen({
          id: 'heatmap',
          title: {
            tr: '365 Günlük Sezonluk Doluluk ve Ek Sefer Isı Haritası',
            en: '365-Day Seasonal Occupancy & Extra Sailing Heatmap',
            el: 'Θερμικός Χάρτης 365 Ημερών Εποχικής Πληρότητας',
            fr: 'Carte Thermique 365 Jours de Saisonnalité',
          },
          tabLabel: {
            tr: 'Sezon Haritası',
            en: 'Season Map',
            el: 'Εποχικός Χάρτης',
            fr: 'Saisonnalité',
          },
          focusRoles: ['executive', 'operations_captain'],
          component: SeasonalityHeatmap365,
        }),
      ],
    },
  ],
  boardSections: wave1BoardSections,
  briefingItems: wave1BriefingItems,
};
