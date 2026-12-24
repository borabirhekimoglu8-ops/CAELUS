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
import { pickLocaleText, useI18n } from '../../i18n';
import { useFinding } from '../../screens/finding';
import { COMPANY_FINDINGS } from '../../screens/companyFindings';
import { fmtLocaleEur, fmtLocaleNum, fmtLocalePct } from '../../screens/screenLocale';

/** Rates the desk opens with until today’s are written; an assumption, not a quote. */
const BASE_EUR_TRY = 38;
const BASE_EUR_USD = 1.08;

export const MultiCurrencyHedge: React.FC = () => {
  const { t, locale } = useI18n();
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

  const [eurTry, setEurTry] = useState<number>(BASE_EUR_TRY);
  const [eurUsd, setEurUsd] = useState<number>(BASE_EUR_USD);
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

  const say = COMPANY_FINDINGS[locale].hedge;
  const change = result.shockedHedgedMarginEur - result.baseMarginEur;
  const ratesUntouched = eurTry === BASE_EUR_TRY && eurUsd === BASE_EUR_USD;
  useFinding({
    title: (change < 0 ? say.loses : say.gains)(fmtLocaleEur(Math.abs(change), locale)),
    lead: ratesUntouched ? say.assumed(fmtLocaleNum(eurTry, 0, locale), fmtLocaleNum(eurUsd, 2, locale)) : say.match(fmtLocalePct(result.totalNaturalHedgePct, 0, locale)),
  });

  const assumptionNote = pickLocaleText(
    {
      tr: FX_ASSUMPTION_NOTE_TR,
      en: 'Exchange rates, currency revenue/cost shares, and annual hedge carry (1.4%) are CAELUS FX assumptions; replace with treasury spot/forward quotes.',
      el: 'Οι συναλλαγματικές ισοτιμίες, οι κατανομές νομισμάτων και το κόστος αντιστάθμισης (1,4%) είναι παραδοχές CAELUS· αντικαταστήστε με τρέχουσες τιμές ταμείου.',
      fr: 'Les taux de change, ventilations par devise et coût de couverture annuel (1,4%) sont des hypothèses CAELUS ; remplacez par vos cotations bancaires.',
    },
    locale
  );

  const prov = modelProvenance(
    pickLocaleText(
      {
        tr: 'Çoklu Kur ve Doğal Hedge Modeli',
        en: 'Multi-Currency & Natural Hedge Model',
        el: 'Μοντέλο Πολλαπλών Νομισμάτων & Φυσικής Αντιστάθμισης',
        fr: 'Modèle multi-devises et couverture naturelle',
      },
      locale
    ),
    now,
    60
  );

  const hedgeEvidence: CalcEvidence = {
    titleTr: pickLocaleText(
      {
        tr: 'Doğal hedge ve kur şoku duyarlılığı',
        en: 'Natural hedge & FX shock sensitivity',
        el: 'Φυσική αντιστάθμιση & ευαισθησία σοκ FX',
        fr: 'Couverture naturelle et sensibilité aux chocs de change',
      },
      locale
    ),
    formulaTr: pickLocaleText(
      {
        tr: 'Doğal hedge = min(Gelir, Gider) / max(Gelir, Gider) · Kalan açık = Net açık × (1 − Hedge%)',
        en: 'Natural hedge = min(Rev, Cost) / max(Rev, Cost) · Residual open = Net open × (1 − Hedge%)',
        el: 'Φυσική αντιστάθμιση = min(Έσοδα, Έξοδα) / max(Έσοδα, Έξοδα) · Υπόλοιπο = Καθαρή έκθεση × (1 − Hedge%)',
        fr: 'Couverture naturelle = min(Rev, Coût) / max(Rev, Coût) · Résiduel = Exposition nette × (1 − Hedge%)',
      },
      locale
    ),
    inputs: [
      {
        labelTr: pickLocaleText(
          { tr: 'Baz EUR/TRY · EUR/USD · USD/TRY', en: 'Base EUR/TRY · EUR/USD · USD/TRY', el: 'Βάση EUR/TRY · EUR/USD · USD/TRY', fr: 'Base EUR/TRY · EUR/USD · USD/TRY' },
          locale
        ),
        value: `${result.eurTry} · ${result.eurUsd} · ${result.usdTryCrossRate}`,
      },
      {
        labelTr: pickLocaleText(
          { tr: 'Şoklu EUR/TRY · EUR/USD', en: 'Shocked EUR/TRY · EUR/USD', el: 'Σοκ EUR/TRY · EUR/USD', fr: 'EUR/TRY · EUR/USD choqués' },
          locale
        ),
        value: `${result.shockedEurTry} · ${result.shockedEurUsd}`,
      },
      {
        labelTr: pickLocaleText({ tr: 'EUR/TRY şoku', en: 'EUR/TRY shock', el: 'Σοκ EUR/TRY', fr: 'Choc EUR/TRY' }, locale),
        value: `${eurTryShockPct >= 0 ? '+' : ''}${eurTryShockPct}%`,
      },
      {
        labelTr: pickLocaleText({ tr: 'USD/EUR şoku', en: 'USD/EUR shock', el: 'Σοκ USD/EUR', fr: 'Choc USD/EUR' }, locale),
        value: `${usdEurShockPct >= 0 ? '+' : ''}${usdEurShockPct}%`,
      },
      {
        labelTr: pickLocaleText(
          { tr: 'Finansal hedge koruma oranı', en: 'Financial hedge coverage', el: 'Κάλυψη χρηματοοικονομικής αντιστάθμισης', fr: 'Taux de couverture financière' },
          locale
        ),
        value: fmtPct(financialHedgePct, 0),
      },
      {
        labelTr: pickLocaleText(
          { tr: 'Hedge maliyeti (%1,4 yıllık)', en: 'Hedge cost (1.4% p.a.)', el: 'Κόστος αντιστάθμισης (1,4% ετησίως)', fr: 'Coût de couverture (1,4%/an)' },
          locale
        ),
        value: fmtEur(result.hedgeCostEur),
      },
    ],
    resultLabelTr: pickLocaleText(
      { tr: 'Hedge sonrası şoklu net marj', en: 'Post-hedge shocked net margin', el: 'Καθαρό περιθώριο μετά αντιστάθμισης', fr: 'Marge nette choquée après couverture' },
      locale
    ),
    resultValue: fmtEur(result.shockedHedgedMarginEur),
    basisTr: assumptionNote,
  };

  return (
    <ScreenRoot testId="screen-hedge">
      <Section
        title={t('ui.fxHedgeDeskTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Gelir–gider para birimi eşleşmesi, doğal hedge oranı ve forward/opsiyon koruması',
            en: 'Revenue-cost currency matching, natural hedge ratio, and forward/option protection',
            el: 'Αντιστοίχιση νομισμάτων εσόδων-εξόδων, φυσική αντιστάθμιση και κάλυψη forward/options',
            fr: 'Appariement devises revenus-coûts, couverture naturelle et protection forward/options',
          },
          locale
        )}
        right={<Pill tone="info">{t('ui.naturalHedgeLabel')} {fmtPct(result.totalNaturalHedgePct, 0)}</Pill>}
      >
        <Note>{assumptionNote}</Note>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <NumberField
            label={pickLocaleText({ tr: 'EUR/TRY varsayımı', en: 'EUR/TRY assumption', el: 'Παραδοχή EUR/TRY', fr: 'Hypothèse EUR/TRY' }, locale)}
            value={eurTry}
            min={10}
            max={120}
            step={0.5}
            onChange={setEurTry}
          />
          <NumberField
            label={pickLocaleText({ tr: 'EUR/USD varsayımı', en: 'EUR/USD assumption', el: 'Παραδοχή EUR/USD', fr: 'Hypothèse EUR/USD' }, locale)}
            value={eurUsd}
            min={0.7}
            max={1.6}
            step={0.01}
            onChange={setEurUsd}
          />
        </div>
        <SliderField
          label={pickLocaleText(
            { tr: 'EUR/TRY şoku (+ = TL değer kaybı)', en: 'EUR/TRY shock (+ = TRY depreciation)', el: 'Σοκ EUR/TRY (+ = υποτίμηση TRY)', fr: 'Choc EUR/TRY (+ = dépréciation TRY)' },
            locale
          )}
          value={eurTryShockPct}
          min={-20}
          max={40}
          step={1}
          unit="%"
          onChange={setEurTryShockPct}
        />
        <SliderField
          label={pickLocaleText(
            { tr: 'USD güçlenme şoku (yakıt gideri)', en: 'USD appreciation shock (bunker cost)', el: 'Σοκ ενίσχυσης USD (κόστος καυσίμων)', fr: 'Choc appréciation USD (soute)' },
            locale
          )}
          value={usdEurShockPct}
          min={-15}
          max={25}
          step={1}
          unit="%"
          onChange={setUsdEurShockPct}
        />
        <SliderField
          label={pickLocaleText(
            { tr: 'Finansal hedge oranı (Forward / Opsiyon)', en: 'Financial hedge ratio (Forward / Option)', el: 'Ποσοστό αντιστάθμισης (Forward / Option)', fr: 'Taux couverture financière (Forward / Option)' },
            locale
          )}
          value={financialHedgePct}
          min={0}
          max={100}
          step={5}
          unit="%"
          onChange={setFinancialHedgePct}
        />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
          <NumberField
            label={pickLocaleText({ tr: 'TRY gelir %', en: 'TRY rev %', el: 'Έσοδα TRY %', fr: 'Rev. TRY %' }, locale)}
            value={revTryPct}
            min={0}
            max={90}
            onChange={setRevTryPct}
          />
          <NumberField
            label={pickLocaleText({ tr: 'USD gider %', en: 'USD cost %', el: 'Έξοδα USD %', fr: 'Coût USD %' }, locale)}
            value={costUsdPct}
            min={0}
            max={90}
            onChange={setCostUsdPct}
          />
          <NumberField
            label={pickLocaleText({ tr: 'TRY gider %', en: 'TRY cost %', el: 'Έξοδα TRY %', fr: 'Coût TRY %' }, locale)}
            value={costTryPct}
            min={0}
            max={90}
            onChange={setCostTryPct}
          />
        </div>
      </Section>

      <Section title={t('ui.shockMarginEffectTitle')}>
        <div aria-live="polite" className="cx-stack-sm">
          <Kpis
            items={[
              {
                labelTr: pickLocaleText({ tr: 'Baz yıllık net marj', en: 'Base annual net margin', el: 'Βασικό ετήσιο καθαρό περιθώριο', fr: 'Marge nette annuelle de base' }, locale),
                value: fmtEur(result.baseMarginEur),
              },
              {
                labelTr: pickLocaleText({ tr: 'Korumasız şok marjı', en: 'Unhedged shocked margin', el: 'Περιθώριο σοκ χωρίς κάλυψη', fr: 'Marge choquée non couverte' }, locale),
                value: fmtEur(result.shockedUnhedgedMarginEur),
                sub: fmtSignedEur(result.shockedUnhedgedMarginEur - result.baseMarginEur),
              },
              {
                labelTr: pickLocaleText({ tr: 'Hedge sonrası marj', en: 'Post-hedge margin', el: 'Περιθώριο μετά κάλυψης', fr: 'Marge après couverture' }, locale),
                value: fmtEur(result.shockedHedgedMarginEur),
                sub: `${pickLocaleText({ tr: 'Hedge primi', en: 'Hedge premium', el: 'Κόστος κάλυψης', fr: 'Prime couverture' }, locale)}: ${fmtEur(result.hedgeCostEur)}`,
              },
              {
                labelTr: pickLocaleText({ tr: 'Toplam doğal hedge', en: 'Total natural hedge', el: 'Συνολική φυσική αντιστάθμιση', fr: 'Couverture naturelle totale' }, locale),
                value: fmtPct(result.totalNaturalHedgePct, 1),
              },
            ]}
          />
          <FreshnessBadge provenance={prov} evidence={hedgeEvidence} />
        </div>
      </Section>

      <Section title={t('ui.fxOpenExposureTitle')}>
        <DataTable<CurrencyExposureRow>
          testId="fx-exposure-table"
          columns={[
            {
              key: 'c',
              headerTr: pickLocaleText({ tr: 'Para', en: 'CCY', el: 'Νόμ.', fr: 'Dev.' }, locale),
              widthPct: 16,
              render: (r) => <strong>{r.currency}</strong>,
            },
            {
              key: 'n',
              headerTr: pickLocaleText({ tr: 'Net açık', en: 'Net open', el: 'Καθαρή έκθεση', fr: 'Exposition' }, locale),
              numeric: true,
              widthPct: 30,
              render: (r) => fmtSignedEur(r.netOpenEurEq),
            },
            {
              key: 'nh',
              headerTr: pickLocaleText({ tr: 'Doğal hedge', en: 'Natural hedge', el: 'Φυσική κάλ.', fr: 'Couv. nat.' }, locale),
              numeric: true,
              widthPct: 24,
              render: (r) => fmtPct(r.naturalHedgeRatioPct, 0),
            },
            {
              key: 'res',
              headerTr: pickLocaleText({ tr: 'Kalan açık', en: 'Residual open', el: 'Υπόλοιπο', fr: 'Résiduel' }, locale),
              numeric: true,
              widthPct: 30,
              render: (r) => fmtSignedEur(r.residualAfterFinHedgeEurEq),
            },
          ]}
          rows={result.exposures}
          rowKey={(r) => r.currency}
          rowProvenance={() => prov}
          rowEvidence={(r) => ({
            titleTr: pickLocaleText(
              {
                tr: `${r.currency} açık pozisyonu`,
                en: `${r.currency} open exposure`,
                el: `Ανοιχτή θέση ${r.currency}`,
                fr: `Exposition ouverte ${r.currency}`,
              },
              locale
            ),
            formulaTr: pickLocaleText(
              {
                tr: 'Net açık = Gelir − Gider; Doğal hedge = min(Gelir, Gider) / max(Gelir, Gider)',
                en: 'Net open = Revenue − Cost; Natural hedge = min(Rev, Cost) / max(Rev, Cost)',
                el: 'Καθαρή έκθεση = Έσοδα − Έξοδα· Φυσική αντιστάθμιση = min / max',
                fr: 'Exposition nette = Revenu − Coût ; Couverture naturelle = min / max',
              },
              locale
            ),
            inputs: [
              {
                labelTr: pickLocaleText({ tr: 'Yıllık gelir (EUR eşdeğeri)', en: 'Annual revenue (EUR eq.)', el: 'Ετήσια έσοδα (ισοδ. EUR)', fr: 'Revenu annuel (éq. EUR)' }, locale),
                value: fmtEur(r.revenueEurEq),
              },
              {
                labelTr: pickLocaleText({ tr: 'Yıllık gider (EUR eşdeğeri)', en: 'Annual cost (EUR eq.)', el: 'Ετήσια έξοδα (ισοδ. EUR)', fr: 'Coût annuel (éq. EUR)' }, locale),
                value: fmtEur(r.costEurEq),
              },
              {
                labelTr: pickLocaleText({ tr: 'Doğal eşleşen tutar', en: 'Naturally matched volume', el: 'Φυσικά αντισταθμισμένο ποσό', fr: 'Montant couvert naturellement' }, locale),
                value: fmtEur(r.naturalHedgeEurEq),
              },
            ],
            resultLabelTr: pickLocaleText(
              { tr: 'Finansal hedge sonrası kalan açık', en: 'Residual exposure post-hedge', el: 'Υπολειπόμενη έκθεση μετά κάλυψης', fr: 'Exposition résiduelle post-couverture' },
              locale
            ),
            resultValue: fmtSignedEur(r.residualAfterFinHedgeEurEq),
          })}
        />
      </Section>

      <Section
        title={t('ui.fxSymShockTableTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'EUR/TRY ve USD/EUR eşzamanlı hareket ettiğinde',
            en: 'When EUR/TRY and USD/EUR move simultaneously',
            el: 'Όταν τα EUR/TRY και USD/EUR κινούνται ταυτόχρονα',
            fr: 'Lorsque EUR/TRY et USD/EUR évoluent simultanément',
          },
          locale
        )}
      >
        <DataTable<FxShockPoint>
          testId="fx-sensitivity-table"
          columns={[
            {
              key: 's',
              headerTr: pickLocaleText({ tr: 'Şok', en: 'Shock', el: 'Σοκ', fr: 'Choc' }, locale),
              numeric: true,
              widthPct: 18,
              render: (r) => `${r.shockPct >= 0 ? '+' : ''}${r.shockPct}%`,
            },
            {
              key: 'u',
              headerTr: pickLocaleText({ tr: 'Korumasız', en: 'Unhedged', el: 'Χωρίς κάλυψη', fr: 'Non couvert' }, locale),
              numeric: true,
              widthPct: 41,
              render: (r) => fmtEur(r.unhedgedNetMarginEur),
            },
            {
              key: 'h',
              headerTr: pickLocaleText({ tr: 'Hedge sonrası', en: 'Post-hedge', el: 'Μετά κάλυψης', fr: 'Couvert' }, locale),
              numeric: true,
              widthPct: 41,
              render: (r) => fmtEur(r.hedgedNetMarginEur),
            },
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
