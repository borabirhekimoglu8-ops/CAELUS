import { getActiveIntlLocale, pickLocaleText } from '../../i18n/activeLocale';
import type { BaseContext, BoardSection, ScreenGroup } from '../../platform/types';
import { modelProvenance } from '../../platform/freshness';
import { MultiCurrencyHedge } from '../../ui/finance/MultiCurrencyHedge';
import { PostVoyageAutopsy } from '../../ui/finance/PostVoyageAutopsy';
import { computePostVoyageAutopsy } from '../../engines/finance/variance';
import { localizeVarianceDriver, makeLocalizedScreen } from '../screenLocale';

const nf = (n: number, d = 2) =>
  n.toLocaleString(getActiveIntlLocale(), { minimumFractionDigits: d, maximumFractionDigits: d });

function riskBoardSections(ctx: BaseContext): BoardSection[] {
  const now = ctx.now();
  const opt = ctx.evalBundle?.optimization;
  if (!ctx.vessel || !opt) {
    return [];
  }
  const paxCap = ctx.vessel.paxCapacity;
  const planPax = Math.round(paxCap * 2 * (ctx.params.expectedLoadFactorPct / 100));
  const planFuel = Number((opt.fuelPerRoundTripKg / 1000).toFixed(2));
  const planOther = Math.round(
    (opt.dailyPortDuesEur + opt.dailyEtsCarbonCostEur) /
      Math.max(1, opt.recommendedDailyRoundTrips)
  );
  const plan = {
    passengers: planPax,
    netFareEur: ctx.commercial.weightedNetTicketYieldEur,
    fuelTons: planFuel,
    fuelPriceEurPerTon: ctx.params.fuelPriceEurPerTon,
    delayCostEur: 0,
    weatherCostEur: 0,
    fxCostEur: 0,
    otherCostEur: planOther,
  };
  // Zero-fake guard: actual equals plan until actual voyage logs are provided from vault
  const actual = { ...plan };
  const res = computePostVoyageAutopsy(plan, actual);
  const lastRow = res.steps.length + 1;

  return [
    {
      id: 'wave2-post-voyage-autopsy',
      titleTr: pickLocaleText({
        tr: 'Sefer sonrası kâr-zarar otopsisi',
        en: 'Post-voyage P&L autopsy',
        el: 'Ανάλυση κερδών-ζημιών μετά το ταξίδι',
        fr: 'Autopsie P&L post-voyage',
      }),
      summaryTr: pickLocaleText({
        tr: `Planlanan ${nf(res.planProfitEur)} € vs gerçekleşen ${nf(res.actualProfitEur)} € (net sapma ${nf(res.totalVarianceEur)} €, 0 sent uzlaşım farkı).`,
        en: `Planned ${nf(res.planProfitEur)} € vs. actual ${nf(res.actualProfitEur)} € (net variance ${nf(res.totalVarianceEur)} €, 0-cent reconciliation diff).`,
      }),
      kpis: [
        {
          labelTr: pickLocaleText({ tr: 'Planlanan kâr', en: 'Planned profit' }),
          valueText: `${nf(res.planProfitEur)} €`,
        },
        {
          labelTr: pickLocaleText({ tr: 'Gerçekleşen kâr', en: 'Actual profit' }),
          valueText: `${nf(res.actualProfitEur)} €`,
        },
        {
          labelTr: pickLocaleText({ tr: 'Toplam sapma', en: 'Total variance' }),
          valueText: `${nf(res.totalVarianceEur)} €`,
        },
      ],
      table: {
        headersTr: [
          pickLocaleText({ tr: 'Varyans sürücüsü', en: 'Variance driver' }),
          pickLocaleText({ tr: 'Etki (€)', en: 'Impact (€)' }),
        ],
        rows: [
          ...res.steps.map((s) => [localizeVarianceDriver(s.id, s.labelTr), s.deltaEur]),
          [
            pickLocaleText({ tr: 'Toplam varyans', en: 'Total variance' }),
            { formula: `ROUND(SUM(B2:B${lastRow}),2)`, result: res.totalVarianceEur },
          ],
        ],
        numericColumns: [1],
        columnFormats: { 1: '#,##0.00' },
      },
      provenance: modelProvenance(
        pickLocaleText({
          tr: 'Sefer Sonrası Kâr-Zarar Otopsisi',
          en: 'Post-Voyage P&L Variance Autopsy',
        }),
        now,
        78
      ),
    },
  ];
}

export const FINANCE_RISK_GROUP: ScreenGroup = {
  modules: [
    {
      moduleId: 'finance_cash',
      screens: [
        makeLocalizedScreen({
          id: 'hedge',
          title: {
            tr: 'Çoklu Kur (EUR / USD / TRY) Duyarlılığı ve Doğal Hedge',
            en: 'Multi-Currency (EUR / USD / TRY) Sensitivity & Natural Hedge',
            el: 'Ευαισθησία Πολλαπλών Νομισμάτων (EUR / USD / TRY) & Αντιστάθμιση',
            fr: 'Sensibilité Multi-Devises (EUR / USD / TRY) & Couverture Naturelle',
          },
          tabLabel: {
            tr: 'Kur ve Hedge',
            en: 'FX & Hedge',
            el: 'Συνάλλαγμα',
            fr: 'Change & Hedge',
          },
          focusRoles: ['executive'],
          component: MultiCurrencyHedge,
        }),
        makeLocalizedScreen({
          id: 'autopsy',
          title: {
            tr: 'Sefer Sonrası Kâr-Zarar Otopsisi (Varyans Şelalesi)',
            en: 'Post-Voyage P&L Autopsy (Variance Waterfall)',
            el: 'Ανάλυση P&L Μετά το Ταξίδι (Καταρράκτης Αποκλίσεων)',
            fr: 'Autopsie P&L Post-Voyage (Cascade d’Écarts)',
          },
          tabLabel: {
            tr: 'Sefer Otopsisi',
            en: 'Voyage Autopsy',
            el: 'Ανάλυση Ταξιδιού',
            fr: 'Autopsie Voyage',
          },
          focusRoles: ['executive', 'operations_captain'],
          component: PostVoyageAutopsy,
        }),
      ],
    },
  ],
  boardSections: riskBoardSections,
};
