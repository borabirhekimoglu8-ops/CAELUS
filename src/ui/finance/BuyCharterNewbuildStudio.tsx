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
import { useI18n } from '../../i18n';

export const BuyCharterNewbuildStudio: React.FC = () => {
  const { t } = useI18n();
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

  const prov = modelProvenance('10 Yıllık Alım / Kiralama / Yeni İnşa Modeli', now, 62);
  const order: FinancingOptionId[] = ['buy', 'charter', 'newbuild'];
  const best = result.options[result.bestByNpv];

  const studioEvidence: CalcEvidence = {
    titleTr: '10 yıllık NPV ve IRR hesabı (vergi öncesi)',
    formulaTr: 'NPV = Σ(t=0..10) CF_t / (1 + r)^t · IRR: NPV(IRR) = 0',
    inputs: [
      { labelTr: 'Yıllık net gelir', value: fmtEur(annualRev) },
      { labelTr: 'Yıllık işletme gideri', value: fmtEur(annualOpex) },
      { labelTr: 'Yıllık klas/bakım', value: fmtEur(annualMaint) },
      { labelTr: 'İskonto oranı (r)', value: fmtPct(discountRatePct, 1) },
      { labelTr: 'Kredi faizi / LTV', value: `${fmtPct(loanInterestPct, 1)} / ${fmtPct(loanLtvPct, 0)}` },
    ],
    steps: order.map((id) => ({
      labelTr: result.options[id].labelTr,
      expression: `IRR: ${result.options[id].irrPct !== null ? fmtPct(result.options[id].irrPct, 1) : 'tanımsız'}`,
      value: fmtEur(result.options[id].npvEur),
    })),
    resultLabelTr: 'En yüksek NPV seçeneği',
    resultValue: `${best.labelTr} (${fmtEur(best.npvEur)})`,
    basisTr: STUDIO_ASSUMPTION_NOTE_TR,
  };

  // Kümülatif nakit akışı SVG çizgi grafiği (Yıl 0..10)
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

  return (
    <ScreenRoot testId="screen-studio">
      <Section
        title={t('ui.buyCharterStudioTitle')}
        subtitle="Kredi annüitesi, havuz/retrofit ve hurda/kalıntı değeriyle NPV ve IRR kıyaslaması"
        right={<Pill tone="ok">{t('ui.bestPrefix')} {best.labelTr}</Pill>}
      >
        <Note>{STUDIO_ASSUMPTION_NOTE_TR}</Note>
        <SliderField
          label="İskonto oranı (WACC)"
          value={discountRatePct}
          min={4}
          max={20}
          step={0.5}
          unit="%"
          onChange={setDiscountRatePct}
        />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <SliderField label="Kredi faizi" value={loanInterestPct} min={2} max={14} step={0.5} unit="%" onChange={setLoanInterestPct} />
          <SliderField label="Borçlanma (LTV)" value={loanLtvPct} min={0} max={85} step={5} unit="%" onChange={setLoanLtvPct} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <NumberField label="İkinci el alım (€)" value={secondhandPriceEur} min={500000} step={100000} onChange={setSecondhandPriceEur} />
          <NumberField label="Yıllık kiralama (€)" value={annualCharterHireEur} min={100000} step={50000} onChange={setAnnualCharterHireEur} />
          <NumberField label="Yeni inşa bedeli (€)" value={newbuildPriceEur} min={1000000} step={250000} onChange={setNewbuildPriceEur} />
          <NumberField label="Yeni inşa tasarruf (%)" value={newbuildSavingPct} min={0} max={35} step={1} onChange={setNewbuildSavingPct} />
        </div>
      </Section>

      <Section title={t('ui.financeSummaryNpvTitle')}>
        <div aria-live="polite" className="cx-stack-sm">
          <Kpis
            items={[
              {
                labelTr: 'İkinci El Alım NPV',
                value: fmtEur(result.options.buy.npvEur),
                sub: `IRR: ${result.options.buy.irrPct !== null ? fmtPct(result.options.buy.irrPct, 1) : 'tanımsız'}`,
              },
              {
                labelTr: 'Kiralama (TC) NPV',
                value: fmtEur(result.options.charter.npvEur),
                sub: 'Ön sermayesiz (IRR tanımsız)',
              },
              {
                labelTr: 'Yeni İnşa NPV',
                value: fmtEur(result.options.newbuild.npvEur),
                sub: `IRR: ${result.options.newbuild.irrPct !== null ? fmtPct(result.options.newbuild.irrPct, 1) : 'tanımsız'}`,
              },
              {
                labelTr: 'Alım geri ödeme',
                value:
                  result.options.buy.paybackYears !== null
                    ? `${fmtNum(result.options.buy.paybackYears, 1)} yıl`
                    : '>10 yıl',
                sub: `Yeni inşa: ${
                  result.options.newbuild.paybackYears !== null
                    ? `${fmtNum(result.options.newbuild.paybackYears, 1)} yıl`
                    : '>10 yıl'
                }`,
              },
            ]}
          />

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
          <FreshnessBadge provenance={prov} evidence={studioEvidence} />
        </div>
      </Section>

      <Section title={t('ui.annualFcfTitle')} subtitle="Yıl 0: peşinat; Yıl 10: kalıntı / hurda değeri dahil">
        <DataTable
          testId="studio-cashflows-table"
          columns={[
            { key: 'y', headerTr: 'Yıl', widthPct: 16, render: (r) => `Yıl ${r.year}` },
            { key: 'b', headerTr: 'Alım', numeric: true, widthPct: 28, render: (r) => fmtSignedEur(r.buy) },
            { key: 'c', headerTr: 'Kiralama', numeric: true, widthPct: 28, render: (r) => fmtSignedEur(r.charter) },
            { key: 'n', headerTr: 'Yeni İnşa', numeric: true, widthPct: 28, render: (r) => fmtSignedEur(r.newbuild) },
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
