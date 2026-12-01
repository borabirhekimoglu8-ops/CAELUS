import type { BaseContext, BoardSection, ScreenGroup } from '../../platform/types';
import { modelProvenance } from '../../platform/freshness';
import { BuyCharterNewbuildStudio } from '../../ui/finance/BuyCharterNewbuildStudio';
import { SpVesselValuation } from '../../ui/finance/SpVesselValuation';
import { CompoundShockPanel } from '../../ui/finance/CompoundShockPanel';
import { evaluateBuyCharterNewbuild } from '../../engines/finance/npvIrr';

const nf = (n: number, d = 0) =>
  n.toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });

function studioBoardSections(ctx: BaseContext): BoardSection[] {
  const now = ctx.now();
  const opDays = ctx.commercial.operatingDaysPerYear;
  const opt = ctx.evalBundle?.optimization;
  const annualOpex = Math.round(
    ((opt?.dailyFuelCostEur ?? 1840) + (opt?.dailyEtsCarbonCostEur ?? 265) + (opt?.dailyPortDuesEur ?? 980)) * opDays +
      420000
  );
  const res = evaluateBuyCharterNewbuild({
    annualNetRevenueEur: ctx.commercial.annualTotalNetRevenueEur,
    annualOperatingCostEur: annualOpex,
    annualMaintenanceEur: ctx.maintenance.totalAnnualMaintenanceEur,
    discountRatePct: 10,
    loanInterestPct: 6.5,
    loanTermYears: 8,
    loanLtvPct: 65,
    secondhandPriceEur: 5200000,
    annualCharterHireEur: 1150000,
    newbuildPriceEur: 11800000,
    newbuildOpexSavingPct: 16,
    midlifeRetrofitEur: 320000,
    residualPctBuy: 28,
    residualPctNewbuild: 52,
    scrapFloorEur: 280000,
  });

  const best = res.options[res.bestByNpv];
  // 10 yıllık nakit akışları ve formüllü iskonto (NPV() fonksiyonu yerine 1/(1+r)^t)
  const r = 0.1;
  const years = Array.from({ length: 11 }, (_, t) => t);
  const discBuy = years.map((t) => Number((res.options.buy.cashflows[t] / Math.pow(1 + r, t)).toFixed(2)));
  const discCharter = years.map((t) => Number((res.options.charter.cashflows[t] / Math.pow(1 + r, t)).toFixed(2)));

  return [
    {
      id: 'wave2-npv-studio',
      titleTr: '10 yıllık Alım vs Kiralama NPV özeti',
      summaryTr: `İskonto %10 altında en yüksek NPV: ${best.labelTr} (${nf(best.npvEur)} €).`,
      kpis: [
        { labelTr: 'İkinci El Alım NPV', valueText: `${nf(res.options.buy.npvEur)} €` },
        { labelTr: 'Kiralama (TC) NPV', valueText: `${nf(res.options.charter.npvEur)} €` },
        { labelTr: 'Yeni İnşa NPV', valueText: `${nf(res.options.newbuild.npvEur)} €` },
      ],
      table: {
        headersTr: ['Yıl', 'Alım CF (€)', 'Alım İskontolu (€)', 'Kiralama CF (€)', 'Kiralama İskontolu (€)'],
        rows: [
          ...years.map((t) => {
            const row = t + 2;
            const b = res.options.buy.cashflows[t];
            const c = res.options.charter.cashflows[t];
            const db = discBuy[t];
            const dc = discCharter[t];
            return [
              t,
              b,
              { formula: `ROUND(B${row}/((1+0.1)^A${row}),2)`, result: db },
              c,
              { formula: `ROUND(D${row}/((1+0.1)^A${row}),2)`, result: dc },
            ];
          }),
          [
            'Toplam / NPV',
            { formula: 'SUM(B2:B12)', result: res.options.buy.totalCashflowEur },
            { formula: 'SUM(C2:C12)', result: Number(discBuy.reduce((a, b) => a + b, 0).toFixed(2)) },
            { formula: 'SUM(D2:D12)', result: res.options.charter.totalCashflowEur },
            { formula: 'SUM(E2:E12)', result: Number(discCharter.reduce((a, b) => a + b, 0).toFixed(2)) },
          ],
        ],
        numericColumns: [0, 1, 2, 3, 4],
        columnFormats: { 0: '0', 1: '#,##0', 2: '#,##0.00', 3: '#,##0', 4: '#,##0.00' },
      },
      provenance: modelProvenance('10 Yıllık Alım / Kiralama / Yeni İnşa Modeli', now, 62),
    },
  ];
}

export const FINANCE_STUDIO_GROUP: ScreenGroup = {
  modules: [
    {
      moduleId: 'fleet_investment',
      screens: [
        {
          id: 'studio',
          titleTr: '10 Yıllık Alım / Kiralama / Yeni İnşa (NPV–IRR)',
          tabLabelTr: 'NPV / IRR',
          focusRoles: ['executive'],
          component: BuyCharterNewbuildStudio,
        },
        {
          id: 'valuation',
          titleTr: 'S&P İkinci El Değerleme (Charter-Free / Attached)',
          tabLabelTr: 'S&P Değerleme',
          focusRoles: ['executive'],
          component: SpVesselValuation,
        },
        {
          id: 'shock',
          titleTr: 'Bileşik Şok, Monte Carlo (P10/P50/P90) ve CII 2026–2035',
          tabLabelTr: 'Şok ve CII',
          focusRoles: ['executive', 'compliance_class'],
          component: CompoundShockPanel,
        },
      ],
    },
  ],
  boardSections: studioBoardSections,
};
