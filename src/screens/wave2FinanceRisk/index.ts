import type { BaseContext, BoardSection, ScreenGroup } from '../../platform/types';
import { modelProvenance } from '../../platform/freshness';
import { MultiCurrencyHedge } from '../../ui/finance/MultiCurrencyHedge';
import { PostVoyageAutopsy } from '../../ui/finance/PostVoyageAutopsy';
import { computePostVoyageAutopsy } from '../../engines/finance/variance';

const nf = (n: number, d = 2) =>
  n.toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });

function riskBoardSections(ctx: BaseContext): BoardSection[] {
  const now = ctx.now();
  const opt = ctx.evalBundle?.optimization;
  const paxCap = ctx.vessel?.paxCapacity ?? 449;
  const planPax = Math.round(paxCap * 2 * (ctx.params.expectedLoadFactorPct / 100));
  const planFuel = Number(((opt?.fuelPerRoundTripKg ?? 1120) / 1000).toFixed(2));
  const planOther = Math.round(
    ((opt?.dailyPortDuesEur ?? 980) + (opt?.dailyEtsCarbonCostEur ?? 265)) /
      Math.max(1, opt?.recommendedDailyRoundTrips ?? 2)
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
  const actual = {
    ...plan,
    passengers: Math.max(10, Math.round(planPax * 0.94)),
    netFareEur: Number((plan.netFareEur * 1.03).toFixed(2)),
    fuelTons: Number((planFuel * 1.08).toFixed(2)),
    fuelPriceEurPerTon: plan.fuelPriceEurPerTon + 45,
    delayCostEur: 420,
    weatherCostEur: 280,
    fxCostEur: 165,
  };
  const res = computePostVoyageAutopsy(plan, actual);
  const lastRow = res.steps.length + 1;

  return [
    {
      id: 'wave2-post-voyage-autopsy',
      titleTr: 'Sefer sonrası kâr-zarar otopsisi',
      summaryTr: `Planlanan ${nf(res.planProfitEur)} € vs gerçekleşen ${nf(res.actualProfitEur)} € (net sapma ${nf(res.totalVarianceEur)} €, 0 sent uzlaşım farkı).`,
      kpis: [
        { labelTr: 'Planlanan kâr', valueText: `${nf(res.planProfitEur)} €` },
        { labelTr: 'Gerçekleşen kâr', valueText: `${nf(res.actualProfitEur)} €` },
        { labelTr: 'Toplam sapma', valueText: `${nf(res.totalVarianceEur)} €` },
      ],
      table: {
        headersTr: ['Varyans sürücüsü', 'Etki (€)'],
        rows: [
          ...res.steps.map((s) => [s.labelTr, s.deltaEur]),
          [
            'Toplam varyans',
            { formula: `ROUND(SUM(B2:B${lastRow}),2)`, result: res.totalVarianceEur },
          ],
        ],
        numericColumns: [1],
        columnFormats: { 1: '#,##0.00' },
      },
      provenance: modelProvenance('Sefer Sonrası Kâr-Zarar Otopsisi', now, 78),
    },
  ];
}

export const FINANCE_RISK_GROUP: ScreenGroup = {
  modules: [
    {
      moduleId: 'finance_cash',
      screens: [
        {
          id: 'hedge',
          titleTr: 'Çoklu Kur (EUR / USD / TRY) Duyarlılığı ve Doğal Hedge',
          tabLabelTr: 'Kur ve Hedge',
          focusRoles: ['executive'],
          component: MultiCurrencyHedge,
        },
        {
          id: 'autopsy',
          titleTr: 'Sefer Sonrası Kâr-Zarar Otopsisi (Varyans Şelalesi)',
          tabLabelTr: 'Sefer Otopsisi',
          focusRoles: ['executive', 'operations_captain'],
          component: PostVoyageAutopsy,
        },
      ],
    },
  ],
  boardSections: riskBoardSections,
};
