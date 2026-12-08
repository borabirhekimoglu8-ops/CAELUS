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
  fmtPct,
  fmtSignedEur,
} from '../primitives';
import {
  FX_ASSUMPTION_NOTE_TR,
  evaluateCurrencyHedge,
  type CurrencyExposureRow,
  type FxShockPoint,
} from '../../engines/finance/currencyHedge';
import { useI18n } from '../../i18n';

export const MultiCurrencyHedge: React.FC = () => {
  const { t } = useI18n();
  const ctx = useCaelus();
  const now = ctx.now();
  const opDays = ctx.commercial.operatingDaysPerYear;
  const opt = ctx.evalBundle.optimization;
  const annualRevenue = ctx.commercial.annualTotalNetRevenueEur;
  const annualCost = Math.round(
    (opt.dailyFuelCostEur + opt.dailyEtsCarbonCostEur + opt.dailyPortDuesEur) * opDays +
      ctx.maintenance.totalAnnualMaintenanceEur +
      420000
  );

  const [eurTry, setEurTry] = useState<number>(38);
  const [eurUsd, setEurUsd] = useState<number>(1.08);
  const [eurTryShockPct, setEurTryShockPct] = useState<number>(10);
  const [usdEurShockPct, setUsdEurShockPct] = useState<number>(5);
  const [financialHedgePct, setFinancialHedgePct] = useState<number>(50);
  const [revTryPct, setRevTryPct] = useState<number>(38);
  const [costUsdPct, setCostUsdPct] = useState<number>(44);
  const [costTryPct, setCostTryPct] = useState<number>(34);

  const result = useMemo(
    () =>
      evaluateCurrencyHedge({
        annualRevenueEur: annualRevenue,
        annualCostEur: annualCost,
        revShare: { EUR: Math.max(0, 100 - revTryPct - 8), USD: 8, TRY: revTryPct },
        costShare: { EUR: Math.max(0, 100 - costUsdPct - costTryPct), USD: costUsdPct, TRY: costTryPct },
        eurTry,
        eurUsd,
        eurTryShockPct,
        usdEurShockPct,
        financialHedgePct,
        hedgeCostPct: 1.4,
      }),
    [annualRevenue, annualCost, revTryPct, costUsdPct, costTryPct, eurTry, eurUsd, eurTryShockPct, usdEurShockPct, financialHedgePct]
  );

  const prov = modelProvenance('Çoklu Kur ve Doğal Hedge Modeli', now, 60);

  const hedgeEvidence: CalcEvidence = {
    titleTr: 'Doğal hedge ve kur şoku duyarlılığı',
    formulaTr: 'Doğal hedge = min(Gelir, Gider) / max(Gelir, Gider) · Kalan açık = Net açık × (1 − Hedge%)',
    inputs: [
      { labelTr: 'Baz EUR/TRY · EUR/USD · USD/TRY', value: `${result.eurTry} · ${result.eurUsd} · ${result.usdTryCrossRate}` },
      { labelTr: 'Şoklu EUR/TRY · EUR/USD', value: `${result.shockedEurTry} · ${result.shockedEurUsd}` },
      { labelTr: 'EUR/TRY şoku', value: `${eurTryShockPct >= 0 ? '+' : ''}${eurTryShockPct}%` },
      { labelTr: 'USD/EUR şoku', value: `${usdEurShockPct >= 0 ? '+' : ''}${usdEurShockPct}%` },
      { labelTr: 'Finansal hedge koruma oranı', value: fmtPct(financialHedgePct, 0) },
      { labelTr: 'Hedge maliyeti (%1,4 yıllık)', value: fmtEur(result.hedgeCostEur) },
    ],
    resultLabelTr: 'Hedge sonrası şoklu net marj',
    resultValue: fmtEur(result.shockedHedgedMarginEur),
    basisTr: FX_ASSUMPTION_NOTE_TR,
  };

  return (
    <ScreenRoot testId="screen-hedge">
      <Section
        title={t('ui.fxHedgeDeskTitle')}
        subtitle="Gelir–gider para birimi eşleşmesi, doğal hedge oranı ve forward/opsiyon koruması"
        right={<Pill tone="info">{t('ui.naturalHedgeLabel')} {fmtPct(result.totalNaturalHedgePct, 0)}</Pill>}
      >
        <Note>{FX_ASSUMPTION_NOTE_TR}</Note>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <NumberField label="EUR/TRY varsayımı" value={eurTry} min={10} max={120} step={0.5} onChange={setEurTry} />
          <NumberField label="EUR/USD varsayımı" value={eurUsd} min={0.7} max={1.6} step={0.01} onChange={setEurUsd} />
        </div>
        <SliderField
          label="EUR/TRY şoku (+ = TL değer kaybı)"
          value={eurTryShockPct}
          min={-20}
          max={40}
          step={1}
          unit="%"
          onChange={setEurTryShockPct}
        />
        <SliderField
          label="USD güçlenme şoku (yakıt gideri)"
          value={usdEurShockPct}
          min={-15}
          max={25}
          step={1}
          unit="%"
          onChange={setUsdEurShockPct}
        />
        <SliderField
          label="Finansal hedge oranı (Forward / Opsiyon)"
          value={financialHedgePct}
          min={0}
          max={100}
          step={5}
          unit="%"
          onChange={setFinancialHedgePct}
        />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
          <NumberField label="TRY gelir %" value={revTryPct} min={0} max={90} onChange={setRevTryPct} />
          <NumberField label="USD gider %" value={costUsdPct} min={0} max={90} onChange={setCostUsdPct} />
          <NumberField label="TRY gider %" value={costTryPct} min={0} max={90} onChange={setCostTryPct} />
        </div>
      </Section>

      <Section title={t('ui.shockMarginEffectTitle')}>
        <div aria-live="polite" className="cx-stack-sm">
          <Kpis
            items={[
              { labelTr: 'Baz yıllık net marj', value: fmtEur(result.baseMarginEur) },
              {
                labelTr: 'Korumasız şok marjı',
                value: fmtEur(result.shockedUnhedgedMarginEur),
                sub: fmtSignedEur(result.shockedUnhedgedMarginEur - result.baseMarginEur),
              },
              {
                labelTr: 'Hedge sonrası marj',
                value: fmtEur(result.shockedHedgedMarginEur),
                sub: `Hedge primi: ${fmtEur(result.hedgeCostEur)}`,
              },
              { labelTr: 'Toplam doğal hedge', value: fmtPct(result.totalNaturalHedgePct, 1) },
            ]}
          />
          <FreshnessBadge provenance={prov} evidence={hedgeEvidence} />
        </div>
      </Section>

      <Section title={t('ui.fxOpenExposureTitle')}>
        <DataTable<CurrencyExposureRow>
          testId="fx-exposure-table"
          columns={[
            { key: 'c', headerTr: 'Para', widthPct: 16, render: (r) => <strong>{r.currency}</strong> },
            { key: 'n', headerTr: 'Net açık', numeric: true, widthPct: 30, render: (r) => fmtSignedEur(r.netOpenEurEq) },
            { key: 'nh', headerTr: 'Doğal hedge', numeric: true, widthPct: 24, render: (r) => fmtPct(r.naturalHedgeRatioPct, 0) },
            { key: 'res', headerTr: 'Kalan açık', numeric: true, widthPct: 30, render: (r) => fmtSignedEur(r.residualAfterFinHedgeEurEq) },
          ]}
          rows={result.exposures}
          rowKey={(r) => r.currency}
          rowProvenance={() => prov}
          rowEvidence={(r) => ({
            titleTr: `${r.currency} açık pozisyonu`,
            formulaTr: 'Net açık = Gelir − Gider; Doğal hedge = min(Gelir, Gider) / max(Gelir, Gider)',
            inputs: [
              { labelTr: 'Yıllık gelir (EUR eşdeğeri)', value: fmtEur(r.revenueEurEq) },
              { labelTr: 'Yıllık gider (EUR eşdeğeri)', value: fmtEur(r.costEurEq) },
              { labelTr: 'Doğal eşleşen tutar', value: fmtEur(r.naturalHedgeEurEq) },
            ],
            resultLabelTr: 'Finansal hedge sonrası kalan açık',
            resultValue: fmtSignedEur(r.residualAfterFinHedgeEurEq),
          })}
        />
      </Section>

      <Section title={t('ui.fxSymShockTableTitle')} subtitle="EUR/TRY ve USD/EUR eşzamanlı hareket ettiğinde">
        <DataTable<FxShockPoint>
          testId="fx-sensitivity-table"
          columns={[
            { key: 's', headerTr: 'Şok', numeric: true, widthPct: 18, render: (r) => `${r.shockPct >= 0 ? '+' : ''}${r.shockPct}%` },
            { key: 'u', headerTr: 'Korumasız', numeric: true, widthPct: 41, render: (r) => fmtEur(r.unhedgedNetMarginEur) },
            { key: 'h', headerTr: 'Hedge sonrası', numeric: true, widthPct: 41, render: (r) => fmtEur(r.hedgedNetMarginEur) },
          ]}
          rows={result.sensitivity}
          rowKey={(r) => String(r.shockPct)}
          rowProvenance={() => prov}
          rowEvidence={() => hedgeEvidence}
        />
      </Section>
    </ScreenRoot>
  );
};
