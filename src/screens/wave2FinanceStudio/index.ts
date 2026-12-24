import { getActiveIntlLocale, pickLocaleText } from '../../i18n/activeLocale';
import type { BaseContext, BoardSection, ScreenGroup } from '../../platform/types';
import { modelProvenance } from '../../platform/freshness';
import { BuyCharterNewbuildStudio } from '../../ui/finance/BuyCharterNewbuildStudio';
import { SpVesselValuation } from '../../ui/finance/SpVesselValuation';
import { CompoundShockPanel } from '../../ui/finance/CompoundShockPanel';
import { evaluateBuyCharterNewbuild } from '../../engines/finance/npvIrr';
import { localizeNpvOption, makeLocalizedScreen } from '../screenLocale';

const nf = (n: number, d = 0) =>
  n.toLocaleString(getActiveIntlLocale(), { minimumFractionDigits: d, maximumFractionDigits: d });

function studioBoardSections(ctx: BaseContext): BoardSection[] {
  const now = ctx.now();
  const opt = ctx.evalBundle?.optimization;
  if (!ctx.vessel || !opt) {
    return [];
  }
  const v = ctx.vessel;
  const opDays = ctx.commercial.operatingDaysPerYear;
  const crewOverheadEur = Math.round(Math.max(180_000, v.loaMeters * 8_500 + v.paxCapacity * 180));
  const annualOpex = Math.round(
    (opt.dailyFuelCostEur + opt.dailyEtsCarbonCostEur + opt.dailyPortDuesEur) * opDays +
      crewOverheadEur
  );
  const estimatedNewbuildEur = Math.round(
    Math.max(2_500_000, v.grossTonnage * 12_500 + v.mainEngineKw * 1_150 + v.paxCapacity * 3_800)
  );
  const ageYears = Math.max(1, new Date(now).getUTCFullYear() - (v.yearBuilt || 2015));
  const depFactor = Math.max(0.28, Math.pow(0.955, ageYears));
  const estimatedSecondhandEur = Math.round(estimatedNewbuildEur * depFactor);
  const estimatedCharterHireEur = Math.round(estimatedSecondhandEur * 0.21);
  const midlifeRetrofitEur = Math.round(estimatedSecondhandEur * 0.06);
  const scrapFloorEur = Math.round(Math.max(90_000, v.grossTonnage * 420));

  const res = evaluateBuyCharterNewbuild({
    annualNetRevenueEur: ctx.commercial.annualTotalNetRevenueEur,
    annualOperatingCostEur: annualOpex,
    annualMaintenanceEur: ctx.maintenance.totalAnnualMaintenanceEur,
    discountRatePct: 10,
    loanInterestPct: 6.5,
    loanTermYears: 8,
    loanLtvPct: 65,
    secondhandPriceEur: estimatedSecondhandEur,
    annualCharterHireEur: estimatedCharterHireEur,
    newbuildPriceEur: estimatedNewbuildEur,
    newbuildOpexSavingPct: 16,
    midlifeRetrofitEur,
    residualPctBuy: 28,
    residualPctNewbuild: 52,
    scrapFloorEur,
  });

  const best = res.options[res.bestByNpv];
  const bestLabel = localizeNpvOption(res.bestByNpv);
  // 10-year cash flows with explicit 1/(1+r)^t Excel formulas
  const r = 0.1;
  const years = Array.from({ length: 11 }, (_, t) => t);
  const discBuy = years.map((t) => Number((res.options.buy.cashflows[t] / Math.pow(1 + r, t)).toFixed(2)));
  const discCharter = years.map((t) =>
    Number((res.options.charter.cashflows[t] / Math.pow(1 + r, t)).toFixed(2))
  );

  return [
    {
      id: 'wave2-npv-studio',
      titleTr: pickLocaleText({
        tr: '10 yıllık Alım vs Kiralama NPV özeti',
        en: '10-year Buy vs. Charter NPV summary',
      }),
      summaryTr: pickLocaleText({
        tr: `İskonto %10 altında en yüksek NPV: ${bestLabel} (${nf(best.npvEur)} €).`,
        en: `Highest NPV at 10% discount rate: ${bestLabel} (${nf(best.npvEur)} €).`,
      }),
      kpis: [
        {
          labelTr: pickLocaleText({ tr: 'İkinci El Alım NPV', en: 'Secondhand Purchase NPV' }),
          valueText: `${nf(res.options.buy.npvEur)} €`,
        },
        {
          labelTr: pickLocaleText({ tr: 'Kiralama (TC) NPV', en: 'Time Charter (TC) NPV' }),
          valueText: `${nf(res.options.charter.npvEur)} €`,
        },
        {
          labelTr: pickLocaleText({ tr: 'Yeni İnşa NPV', en: 'Newbuild NPV' }),
          valueText: `${nf(res.options.newbuild.npvEur)} €`,
        },
      ],
      table: {
        headersTr: [
          pickLocaleText({ tr: 'Yıl', en: 'Year' }),
          pickLocaleText({ tr: 'Alım CF (€)', en: 'Buy CF (€)' }),
          pickLocaleText({ tr: 'Alım İskontolu (€)', en: 'Buy Discounted (€)' }),
          pickLocaleText({ tr: 'Kiralama CF (€)', en: 'Charter CF (€)' }),
          pickLocaleText({ tr: 'Kiralama İskontolu (€)', en: 'Charter Discounted (€)' }),
        ],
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
            pickLocaleText({ tr: 'Toplam / NPV', en: 'Total / NPV' }),
            { formula: 'SUM(B2:B12)', result: res.options.buy.totalCashflowEur },
            { formula: 'SUM(C2:C12)', result: Number(discBuy.reduce((a, b) => a + b, 0).toFixed(2)) },
            { formula: 'SUM(D2:D12)', result: res.options.charter.totalCashflowEur },
            {
              formula: 'SUM(E2:E12)',
              result: Number(discCharter.reduce((a, b) => a + b, 0).toFixed(2)),
            },
          ],
        ],
        numericColumns: [0, 1, 2, 3, 4],
        columnFormats: { 0: '0', 1: '#,##0', 2: '#,##0.00', 3: '#,##0', 4: '#,##0.00' },
      },
      provenance: modelProvenance(
        pickLocaleText({
          tr: '10 Yıllık Alım / Kiralama / Yeni İnşa Modeli',
          en: '10-Year Buy / Charter / Newbuild Model',
        }),
        now,
        62
      ),
    },
  ];
}

export const FINANCE_STUDIO_GROUP: ScreenGroup = {
  modules: [
    {
      moduleId: 'fleet_investment',
      screens: [
        makeLocalizedScreen({
          id: 'studio',
          title: {
            tr: '10 Yıllık Alım / Kiralama / Yeni İnşa (NPV–IRR)',
            en: '10-Year Buy / Charter / Newbuild Studio (NPV–IRR)',
            el: '10ετής Αγορά / Ναύλωση / Νεότευκτο (NPV–IRR)',
            fr: 'Studio Achat / Affrètement / Construction Neuve 10 Ans (VAN–TRI)',
          },
          tabLabel: { tr: 'NPV / IRR', en: 'NPV / IRR', el: 'NPV / IRR', fr: 'VAN / TRI' },
          focusRoles: ['executive'],
          needsRoute: true,
          needsShip: true,
          component: BuyCharterNewbuildStudio,
        }),
        makeLocalizedScreen({
          id: 'valuation',
          title: {
            tr: 'S&P İkinci El Değerleme (Charter-Free / Attached)',
            en: 'S&P Secondhand Valuation (Charter-Free / Attached)',
            el: 'Αποτίμηση S&P Μεταχειρισμένου (Charter-Free / Attached)',
            fr: 'Valorisation S&P Occasion (Charter-Free / Attached)',
          },
          tabLabel: {
            tr: 'S&P Değerleme',
            en: 'S&P Valuation',
            el: 'Αποτίμηση S&P',
            fr: 'Valorisation S&P',
          },
          focusRoles: ['executive'],
          needsShip: true,
          component: SpVesselValuation,
        }),
        makeLocalizedScreen({
          id: 'shock',
          title: {
            tr: 'Bileşik Şok, Monte Carlo (P10/P50/P90) ve CII 2026–2035',
            en: 'Compound Shock, Monte Carlo (P10/P50/P90) & CII 2026–2035',
            el: 'Σύνθετο Σοκ, Monte Carlo (P10/P50/P90) & CII 2026–2035',
            fr: 'Choc Composé, Monte Carlo (P10/P50/P90) & CII 2026–2035',
          },
          tabLabel: {
            tr: 'Şok ve CII',
            en: 'Shock & CII',
            el: 'Σοκ & CII',
            fr: 'Chocs & CII',
          },
          focusRoles: ['executive', 'compliance_class'],
          needsRoute: true,
          needsShip: true,
          component: CompoundShockPanel,
        }),
      ],
    },
  ],
  boardSections: studioBoardSections,
};
