import React, { useMemo, useState } from 'react';
import { useCaelus } from '../../platform/CaelusContext';
import type { CalcEvidence } from '../../platform/types';
import { modelProvenance } from '../../platform/freshness';
import {
  DataTable,
  FreshnessBadge,
  Kpis,
  Note,
  NumberField,
  Pill,
  ScreenRoot,
  Section,
  SliderField,
  fmtEur,
  fmtNum,
  fmtPct,
  fmtSignedEur,
} from '../primitives';
import {
  STUDIO_ASSUMPTION_NOTE_TR,
  evaluateBuyCharterNewbuild,
  type FinancingOptionId,
} from '../../engines/finance/npvIrr';
import { pickLocaleText, useI18n } from '../../i18n';
import { useFinding, useOnPage } from '../../screens/finding';
import { COMPANY_FINDINGS } from '../../screens/companyFindings';
import { LinesPicture } from '../../screens/horizon/Picture';
import { fmtLocaleSignedEur } from '../../screens/screenLocale';
import type { ActiveLocaleCode } from '../../i18n/activeLocale';

function localizeOptionLabel(id: FinancingOptionId, locale: ActiveLocaleCode): string {
  switch (id) {
    case 'buy':
      return pickLocaleText(
        { tr: 'İkinci El Alım', en: 'Secondhand Buy', el: 'Αγορά Μεταχειρισμένου', fr: 'Achat occasion' },
        locale
      );
    case 'charter':
      return pickLocaleText(
        { tr: 'Kiralama (TC)', en: 'Time Charter (TC)', el: 'Χρονοναύλωση (TC)', fr: 'Affrètement (TC)' },
        locale
      );
    case 'newbuild':
      return pickLocaleText(
        { tr: 'Yeni İnşa', en: 'Newbuild', el: 'Νεότευκτο', fr: 'Construction neuve' },
        locale
      );
  }
}

export const BuyCharterNewbuildStudio: React.FC = () => {
  const { t, locale } = useI18n();
  const ctx = useCaelus();
  const now = ctx.now();
  const opDays = ctx.commercial.operatingDaysPerYear;
  const opt = ctx.evalBundle.optimization;
  const annualRev = ctx.commercial.annualTotalNetRevenueEur;
  const annualOpex = Math.round(
    (opt.dailyFuelCostEur + opt.dailyEtsCarbonCostEur + opt.dailyPortDuesEur) * opDays + 420000
  );
  const annualMaint = ctx.maintenance.totalAnnualMaintenanceEur;

  const [discountRatePct, setDiscountRatePct] = useState<number>(10);
  const [loanInterestPct, setLoanInterestPct] = useState<number>(6.5);
  const [loanLtvPct, setLoanLtvPct] = useState<number>(65);
  const [secondhandPriceEur, setSecondhandPriceEur] = useState<number>(5200000);
  const [annualCharterHireEur, setAnnualCharterHireEur] = useState<number>(1150000);
  const [newbuildPriceEur, setNewbuildPriceEur] = useState<number>(11800000);
  const [newbuildSavingPct, setNewbuildSavingPct] = useState<number>(16);

  const result = useMemo(
    () =>
      evaluateBuyCharterNewbuild({
        annualNetRevenueEur: annualRev,
        annualOperatingCostEur: annualOpex,
        annualMaintenanceEur: annualMaint,
        discountRatePct,
        loanInterestPct,
        loanTermYears: 8,
        loanLtvPct,
        secondhandPriceEur,
        annualCharterHireEur,
        newbuildPriceEur,
        newbuildOpexSavingPct: newbuildSavingPct,
        midlifeRetrofitEur: 320000,
        residualPctBuy: 28,
        residualPctNewbuild: 52,
        scrapFloorEur: 280000,
      }),
    [
      annualRev,
      annualOpex,
      annualMaint,
      discountRatePct,
      loanInterestPct,
      loanLtvPct,
      secondhandPriceEur,
      annualCharterHireEur,
      newbuildPriceEur,
      newbuildSavingPct,
    ]
  );

  const assumptionNote = pickLocaleText(
    {
      tr: STUDIO_ASSUMPTION_NOTE_TR,
      en: 'Vessel acquisition/newbuild prices, charter hire, loan interest, and scrap values are CAELUS assumptions — replace with actual quotes. Calculations use pre-tax free cash flow.',
      el: 'Οι τιμές αγοράς/νεότευκτου, ναύλωσης, επιτοκίου και διάλυσης είναι παραδοχές CAELUS — αντικαταστήστε με πραγματικές προσφορές. Ελεύθερες ταμειακές ροές προ φόρων.',
      fr: 'Les prix d’acquisition/construction neuve, taux d’affrètement, intérêt et ferraille sont des hypothèses CAELUS — remplacez par vos devis. Flux libres avant impôt.',
    },
    locale
  );

  const prov = modelProvenance(
    pickLocaleText(
      {
        tr: '10 Yıllık Alım / Kiralama / Yeni İnşa Modeli',
        en: '10-Year Buy / Charter / Newbuild Model',
        el: '10-Ετές Μοντέλο Αγοράς / Ναύλωσης / Νεότευκτου',
        fr: 'Modèle 10 ans Achat / Affrètement / Construction neuve',
      },
      locale
    ),
    now,
    62
  );
  const order: FinancingOptionId[] = ['buy', 'charter', 'newbuild'];
  const best = result.options[result.bestByNpv];
  const bestLabel = localizeOptionLabel(best.id, locale);
  const say = COMPANY_FINDINGS[locale].studio;
  const onPage = useOnPage();
  const left = fmtLocaleSignedEur(best.npvEur, locale);
  useFinding(best.npvEur > 0 ? { title: say.best[best.id], lead: say.left(left) } : { title: say.none, lead: say.least(bestLabel, left) });
  const undefinedLabel = pickLocaleText(
    { tr: 'tanımsız', en: 'N/A', el: 'Μ/Δ', fr: 'N/D' },
    locale
  );
  const yrUnit = pickLocaleText({ tr: 'yıl', en: 'yr', el: 'έτη', fr: 'ans' }, locale);
  const over10Yr = pickLocaleText({ tr: '>10 yıl', en: '>10 yr', el: '>10 έτη', fr: '>10 ans' }, locale);

  const studioEvidence: CalcEvidence = {
    titleTr: pickLocaleText(
      {
        tr: '10 yıllık NPV ve IRR hesabı (vergi öncesi)',
        en: '10-year NPV & IRR calculation (pre-tax)',
        el: 'Υπολογισμός 10-ετούς NPV & IRR (προ φόρων)',
        fr: 'Calcul VAN et TRI sur 10 ans (avant impôt)',
      },
      locale
    ),
    formulaTr: 'NPV = Σ(t=0..10) CF_t / (1 + r)^t · IRR: NPV(IRR) = 0',
    inputs: [
      {
        labelTr: pickLocaleText({ tr: 'Yıllık net gelir', en: 'Annual net revenue', el: 'Ετήσια καθαρά έσοδα', fr: 'Revenu net annuel' }, locale),
        value: fmtEur(annualRev),
      },
      {
        labelTr: pickLocaleText({ tr: 'Yıllık işletme gideri', en: 'Annual operating cost', el: 'Ετήσιο λειτουργικό κόστος', fr: 'Coût d’exploitation annuel' }, locale),
        value: fmtEur(annualOpex),
      },
      {
        labelTr: pickLocaleText({ tr: 'Yıllık klas/bakım', en: 'Annual class/maintenance', el: 'Ετήσια κλάση/συντήρηση', fr: 'Classe / maintenance annuelle' }, locale),
        value: fmtEur(annualMaint),
      },
      {
        labelTr: pickLocaleText({ tr: 'İskonto oranı (r)', en: 'Discount rate (r)', el: 'Επιτόκιο προεξόφλησης (r)', fr: 'Taux d’actualisation (r)' }, locale),
        value: fmtPct(discountRatePct, 1),
      },
      {
        labelTr: pickLocaleText({ tr: 'Kredi faizi / LTV', en: 'Loan interest / LTV', el: 'Επιτόκιο δανείου / LTV', fr: 'Taux prêt / LTV' }, locale),
        value: `${fmtPct(loanInterestPct, 1)} / ${fmtPct(loanLtvPct, 0)}`,
      },
    ],
    steps: order.map((id) => ({
      labelTr: localizeOptionLabel(id, locale),
      expression: `IRR: ${result.options[id].irrPct !== null ? fmtPct(result.options[id].irrPct, 1) : undefinedLabel}`,
      value: fmtEur(result.options[id].npvEur),
    })),
    resultLabelTr: pickLocaleText(
      { tr: 'En yüksek NPV seçeneği', en: 'Highest NPV option', el: 'Επιλογή υψηλότερου NPV', fr: 'Option à VAN maximale' },
      locale
    ),
    resultValue: `${bestLabel} (${fmtEur(best.npvEur)})`,
    basisTr: assumptionNote,
  };

  const cumSeries = order.map((id) => {
    let c = 0;
    return result.options[id].cashflows.map((v) => {
      c += v;
      return c;
    });
  });
  const allVals = cumSeries.flat();
  const minY = Math.min(0, ...allVals);
  const maxY = Math.max(1, ...allVals);
  const W = 360;
  const H = 136;
  const toX = (yr: number) => 22 + (yr / 10) * (W - 36);
  const toY = (v: number) => H - 18 - ((v - minY) / Math.max(1, maxY - minY)) * (H - 32);
  const zeroY = toY(0);
  const colors: Record<FinancingOptionId, string> = {
    buy: '#e5ce9f',
    charter: '#5b8fc4',
    newbuild: '#4f9d7a',
  };

  const yearRows = Array.from({ length: 11 }, (_, y) => ({
    year: y,
    buy: result.options.buy.cashflows[y],
    charter: result.options.charter.cashflows[y],
    newbuild: result.options.newbuild.cashflows[y],
  }));

  const yearPrefix = pickLocaleText({ tr: 'Yıl', en: 'Yr', el: 'Έτος', fr: 'An' }, locale);

  return (
    <ScreenRoot testId="screen-studio">
      <Section
        title={t('ui.buyCharterStudioTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Kredi annüitesi, havuz/retrofit ve hurda/kalıntı değeriyle NPV ve IRR kıyaslaması',
            en: 'NPV and IRR comparison including loan annuity, drydock/retrofit, and residual/scrap value',
            el: 'Σύγκριση NPV και IRR με δόσεις δανείου, δεξαμενισμό/retrofit και υπολειμματική αξία',
            fr: 'Comparaison VAN et TRI incluant annuité de prêt, cale sèche/retrofit et valeur résiduelle',
          },
          locale
        )}
        right={<Pill tone="ok">{t('ui.bestPrefix')} {bestLabel}</Pill>}
      >
        <Note>{assumptionNote}</Note>
        <SliderField
          label={pickLocaleText(
            { tr: 'İskonto oranı (WACC)', en: 'Discount rate (WACC)', el: 'Επιτόκιο προεξόφλησης (WACC)', fr: 'Taux d’actualisation (WACC)' },
            locale
          )}
          value={discountRatePct}
          min={4}
          max={20}
          step={0.5}
          unit="%"
          onChange={setDiscountRatePct}
        />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <SliderField
            label={pickLocaleText({ tr: 'Kredi faizi', en: 'Loan interest', el: 'Επιτόκιο δανείου', fr: 'Taux d’intérêt' }, locale)}
            value={loanInterestPct}
            min={2}
            max={14}
            step={0.5}
            unit="%"
            onChange={setLoanInterestPct}
          />
          <SliderField
            label={pickLocaleText({ tr: 'Borçlanma (LTV)', en: 'Leverage (LTV)', el: 'Μόχλευση (LTV)', fr: 'Financement (LTV)' }, locale)}
            value={loanLtvPct}
            min={0}
            max={85}
            step={5}
            unit="%"
            onChange={setLoanLtvPct}
          />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <NumberField
            label={pickLocaleText({ tr: 'İkinci el alım (€)', en: 'Secondhand purchase (€)', el: 'Αγορά μεταχειρισμένου (€)', fr: 'Achat occasion (€)' }, locale)}
            value={secondhandPriceEur}
            min={500000}
            step={100000}
            onChange={setSecondhandPriceEur}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Yıllık kiralama (€)', en: 'Annual charter hire (€)', el: 'Ετήσια χρονοναύλωση (€)', fr: 'Affrètement annuel (€)' }, locale)}
            value={annualCharterHireEur}
            min={100000}
            step={50000}
            onChange={setAnnualCharterHireEur}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Yeni inşa bedeli (€)', en: 'Newbuild price (€)', el: 'Κόστος νεότευκτου (€)', fr: 'Prix neuf (€)' }, locale)}
            value={newbuildPriceEur}
            min={1000000}
            step={250000}
            onChange={setNewbuildPriceEur}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Yeni inşa tasarruf (%)', en: 'Newbuild opex saving (%)', el: 'Εξοικονόμηση νεότευκτου (%)', fr: 'Économie neuf (%)' }, locale)}
            value={newbuildSavingPct}
            min={0}
            max={35}
            step={1}
            onChange={setNewbuildSavingPct}
          />
        </div>
      </Section>

      <Section title={t('ui.financeSummaryNpvTitle')}>
        <div aria-live="polite" className="cx-stack-sm">
          <Kpis
            items={[
              {
                labelTr: `${localizeOptionLabel('buy', locale)} NPV`,
                value: fmtEur(result.options.buy.npvEur),
                sub: `IRR: ${result.options.buy.irrPct !== null ? fmtPct(result.options.buy.irrPct, 1) : undefinedLabel}`,
              },
              {
                labelTr: `${localizeOptionLabel('charter', locale)} NPV`,
                value: fmtEur(result.options.charter.npvEur),
                sub: pickLocaleText(
                  { tr: 'Ön sermayesiz (IRR tanımsız)', en: 'No upfront CapEx (IRR N/A)', el: 'Χωρίς αρχικό κεφάλαιο (IRR Μ/Δ)', fr: 'Sans CapEx initial (TRI N/D)' },
                  locale
                ),
              },
              {
                labelTr: `${localizeOptionLabel('newbuild', locale)} NPV`,
                value: fmtEur(result.options.newbuild.npvEur),
                sub: `IRR: ${result.options.newbuild.irrPct !== null ? fmtPct(result.options.newbuild.irrPct, 1) : undefinedLabel}`,
              },
              {
                labelTr: pickLocaleText(
                  { tr: 'Alım geri ödeme', en: 'Buy payback', el: 'Απόσβεση αγοράς', fr: 'Retour sur achat' },
                  locale
                ),
                value:
                  result.options.buy.paybackYears !== null
                    ? `${fmtNum(result.options.buy.paybackYears, 1)} ${yrUnit}`
                    : over10Yr,
                sub: `${localizeOptionLabel('newbuild', locale)}: ${
                  result.options.newbuild.paybackYears !== null
                    ? `${fmtNum(result.options.newbuild.paybackYears, 1)} ${yrUnit}`
                    : over10Yr
                }`,
              },
            ]}
          />

          {onPage ? (
            <LinesPicture
              label={t('ui.cumCashflowChartAria')}
              lines={order.map((id, i) => ({ id, name: localizeOptionLabel(id, locale), values: cumSeries[i] }))}
              from={say.now}
              to={say.later}
            />
          ) : (
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="cx-chart"
              role="img"
              aria-label={t('ui.cumCashflowChartAria')}
              style={{ background: 'var(--cx-panel)', border: '1px solid var(--cx-line)', borderRadius: 8 }}
            >
              <line x1="16" y1={zeroY} x2={W - 10} y2={zeroY} stroke="rgba(180,153,111,0.35)" strokeDasharray="3 3" />
              {order.map((id, idx) => {
                const pts = cumSeries[idx].map((v, yr) => `${toX(yr).toFixed(1)},${toY(v).toFixed(1)}`).join(' ');
                return <polyline key={id} fill="none" stroke={colors[id]} strokeWidth="2" points={pts} />;
              })}
              <text x="20" y="13" fontSize="8.5" fill="#e5ce9f">{t('ui.legendBuy')}</text>
              <text x="72" y="13" fontSize="8.5" fill="#5b8fc4">{t('ui.legendCharter')}</text>
              <text x="142" y="13" fontSize="8.5" fill="#4f9d7a">{t('ui.legendNewbuild')}</text>
              <text x="22" y={H - 4} fontSize="8" fill="#a9b0b5">{t('ui.year0')}</text>
              <text x={W - 26} y={H - 4} fontSize="8" fill="#a9b0b5">{t('ui.year10')}</text>
            </svg>
          )}
          <FreshnessBadge provenance={prov} evidence={studioEvidence} />
        </div>
      </Section>

      <Section
        title={t('ui.annualFcfTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Yıl 0: peşinat; Yıl 10: kalıntı / hurda değeri dahil',
            en: 'Year 0: down payment; Year 10: includes residual / scrap value',
            el: 'Έτος 0: προκαταβολή· Έτος 10: περιλαμβάνει υπολειμματική αξία',
            fr: 'An 0 : apport initial ; An 10 : valeur résiduelle / ferraille incluse',
          },
          locale
        )}
      >
        <DataTable
          testId="studio-cashflows-table"
          columns={[
            {
              key: 'y',
              headerTr: pickLocaleText({ tr: 'Yıl', en: 'Year', el: 'Έτος', fr: 'Année' }, locale),
              widthPct: 16,
              render: (r) => `${yearPrefix} ${r.year}`,
            },
            {
              key: 'b',
              headerTr: pickLocaleText({ tr: 'Alım', en: 'Buy', el: 'Αγορά', fr: 'Achat' }, locale),
              numeric: true,
              widthPct: 28,
              render: (r) => fmtSignedEur(r.buy),
            },
            {
              key: 'c',
              headerTr: pickLocaleText({ tr: 'Kiralama', en: 'Charter', el: 'Ναύλωση', fr: 'Affrèt.' }, locale),
              numeric: true,
              widthPct: 28,
              render: (r) => fmtSignedEur(r.charter),
            },
            {
              key: 'n',
              headerTr: pickLocaleText({ tr: 'Yeni İnşa', en: 'Newbuild', el: 'Νεότευκτο', fr: 'Neuf' }, locale),
              numeric: true,
              widthPct: 28,
              render: (r) => fmtSignedEur(r.newbuild),
            },
          ]}
          rows={yearRows}
          rowKey={(r) => String(r.year)}
          rowProvenance={() => prov}
          rowEvidence={() => studioEvidence}
        />
      </Section>
    </ScreenRoot>
  );
};
